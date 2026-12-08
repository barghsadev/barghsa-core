import { cookieResponse } from './cookie-response';
import { crmShell } from './crm-shell-fixture';
import { test, expect } from './coverage-fixture';
import { verificationConfigText } from '@barghsa/i18n/verification-config';
import { formNavigationText } from '@barghsa/i18n/form-navigation';

for (const locale of ['en', 'fa'] as const) {
  const fa = locale === 'fa';
  test(`reconciles a mode selection with a newer saved revision (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    const text = (key: Parameters<typeof verificationConfigText>[0]) =>
      verificationConfigText(key, locale);
    let config = { mode: 'MANUAL', draft: null as string | null, version: 4 };
    const writes: unknown[] = [];
    await page.route('**/api/admin/config/profile-verification-mode', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: config });
      const body = route.request().postDataJSON();
      writes.push(body);
      config = { ...config, draft: body.mode, version: config.version + 1 };
      return route.fulfill({ json: config });
    });
    await page.goto('/admin/verification');
    const form = page.getByRole('form', { name: text('title'), exact: true });
    const selection = form.locator('#verification-mode-DISABLED');
    const refresh = form.getByRole('button', { name: text('reload'), exact: true });
    const save = form.getByRole('button', { name: text('save'), exact: true });
    const activate = form.getByRole('button', { name: text('activate'), exact: true });
    const recovery = form.getByRole('alert').filter({
      hasText: formNavigationText('savedSettingsChanged', locale),
    });
    await selection.check();
    config = { ...config, draft: 'MANUAL', version: 5 };
    await refresh.click();
    await expect(recovery).toBeVisible();
    await expect(selection).toBeChecked();
    await expect(save).toBeDisabled();
    await expect(activate).toBeDisabled();
    await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
    expect(writes).toEqual([]);
    const keep = recovery.getByRole('button', { name: formNavigationText('keepChanges', locale) });
    config = { ...config, version: 6 };
    const reread = page.waitForResponse(
      (response) =>
        response.url().endsWith('/profile-verification-mode') &&
        response.request().method() === 'GET'
    );
    await refresh.click();
    await reread;
    await keep.click();
    await expect(selection).toBeChecked();
    await expect(activate).toBeDisabled();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(activate).toBeEnabled();
    expect(writes).toEqual([{ action: 'draft', mode: 'DISABLED', expectedVersion: 6 }]);
    expect(config).toEqual({ mode: 'MANUAL', draft: 'DISABLED', version: 7 });
  });

  test(`verification draft timeout requires a fresh version before activation (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/config/otp', (route) =>
      route.fulfill({ json: { ttlSeconds: 300, version: 0 } })
    );
    const text = (key: Parameters<typeof verificationConfigText>[0]) =>
      verificationConfigText(key, locale);
    const button = (key: Parameters<typeof text>[0]) =>
      page.getByRole('button', { name: text(key), exact: true });
    let config = { mode: 'DISABLED', draft: null as string | null, version: 4 };
    let failRead = false;
    let reads = 0;
    const writes: unknown[] = [];
    await page.route('**/api/admin/config/profile-verification-mode', (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({ status: failRead ? 503 : 200, json: config });
      }
      writes.push(route.request().postDataJSON());
      config = { ...config, draft: 'MANUAL', version: 5 };
      failRead = true;
    });
    await page.goto('/admin/verification');
    const mode = page.locator('#verification-mode-MANUAL');
    await mode.check();
    await page.clock.install();
    await button('save').click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(button('reload')).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(page.getByText(text('unverified'), { exact: true })).toBeVisible();
    await expect(
      page.getByRole('alert').filter({ hasText: text('loadFailed'), has: button('retry') })
    ).toBeVisible();
    expect(reads).toBe(2);
    await expect(mode).toBeChecked();
    await expect(mode).toBeDisabled();
    await expect(button('resetSaved')).toBeDisabled();
    await expect(page.getByText(text('saved'), { exact: true })).toHaveCount(0);
    failRead = false;
    await button('reload').click();
    await expect(button('resetSaved')).toBeEnabled();
    expect(reads).toBe(3);
    await expect(button('activate')).toBeDisabled();
    await button('resetSaved').click();
    await expect(mode).toBeChecked();
    await expect(button('save')).toBeDisabled();
    await expect(button('activate')).toBeEnabled();
    expect(writes).toEqual([{ action: 'draft', mode: 'MANUAL', expectedVersion: 4 }]);
    expect(config).toEqual({ mode: 'DISABLED', draft: 'MANUAL', version: 5 });
  });

  test(`verification draft requires exact confirmation and recovers activation conflicts (${locale})`, async ({
    page,
  }) => {
    const text = (key: Parameters<typeof verificationConfigText>[0]) =>
      verificationConfigText(key, locale);
    await crmShell(page, locale);
    await page.route('**/api/admin/config/otp', (r) =>
      r.fulfill({ json: { ttlSeconds: 300, version: 0 } })
    );
    await page.route('**/api/auth/step-up', (r) => {
      expect(r.request().postDataJSON()).toEqual({ password: 'Settings-password-123!' });
      return cookieResponse(r, {
        json: { verified: true },
        headers: { 'Set-Cookie': 'barghsa_csrf=verification-fresh; Path=/; SameSite=Lax' },
      });
    });
    let config: { mode: string; draft: string | null; version: number } = {
      mode: 'DISABLED',
      draft: null,
      version: 0,
    };
    let activations = 0;
    await page.route('**/api/admin/config/profile-verification-mode', (r) => {
      if (r.request().method() === 'GET') return r.fulfill({ json: config });
      const change = r.request().postDataJSON();
      if (change.action === 'draft') {
        expect(change).toEqual({ action: 'draft', mode: 'MANUAL', expectedVersion: 0 });
        config = { mode: 'DISABLED', draft: 'MANUAL', version: 1 };
      } else {
        activations++;
        expect(r.request().headers()['x-csrf-token']).toBe('verification-fresh');
        expect(change).toEqual({
          action: 'activate',
          mode: 'MANUAL',
          expectedVersion: activations === 1 ? 1 : 2,
        });
        if (activations === 1) {
          config = { ...config, version: 2 };
          return r.fulfill({ status: 409, json: {} });
        }
        config = { mode: 'MANUAL', draft: null, version: 3 };
      }
      return r.fulfill({ json: config });
    });
    await page.goto('/admin/verification');
    await page.locator('#verification-mode-MANUAL').check();
    await page
      .getByRole('button', { name: fa ? 'ذخیره پیش‌نویس' : 'Save draft', exact: true })
      .click();
    await expect(
      page
        .locator('main[data-area=admin]')
        .getByRole('status')
        .filter({
          hasText: fa ? 'روش فعال احراز هویت تغییر نکرده' : 'Active verification mode is unchanged',
        })
    ).toContainText(
      fa ? 'روش فعال احراز هویت تغییر نکرده' : 'Active verification mode is unchanged'
    );
    expect(config.mode).toBe('DISABLED');
    await page.reload();
    await expect(page.locator('#verification-mode-MANUAL')).toBeChecked();
    const activate = page.getByRole('button', {
      name: fa ? 'فعال‌سازی پیش‌نویس' : 'Activate draft',
      exact: true,
    });
    await expect(page.getByText(text('modeReadyToActivate'), { exact: true })).toBeVisible();
    await page.locator('#verification-mode-DISABLED').check();
    await expect(page.getByText(text('modeSaveBeforeActivate'), { exact: true })).toBeVisible();
    await expect(activate).toBeDisabled();
    await page.locator('#verification-mode-MANUAL').check();
    await activate.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(fa ? 'بر همه پروفایل‌ها اثر' : 'will affect all profiles');
    const comparison = dialog.getByLabel(text('modeComparison'), { exact: true });
    await expect(comparison.locator('dt')).toHaveText([
      text('activeMode'),
      text('modeAfterActivation'),
    ]);
    await expect(comparison.locator('dd')).toHaveText([text('DISABLED'), text('MANUAL')]);
    const confirm = dialog.locator('button[type=submit]');
    await expect(confirm).toBeDisabled();
    expect(activations).toBe(0);
    await page.keyboard.press('Escape');
    expect(activations).toBe(0);
    await activate.click();
    await dialog
      .getByLabel(fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Settings-password-123!');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText(
      fa ? 'تنظیمات تغییر کرده' : 'Settings changed'
    );
    expect(config.mode).toBe('DISABLED');
    await page.keyboard.press('Escape');
    await page
      .getByRole('button', {
        name: fa ? 'بارگذاری دوباره تنظیمات احراز هویت' : 'Reload verification settings',
        exact: true,
      })
      .click();
    await page
      .getByRole('button', {
        name: fa ? 'بازنشانی به تنظیمات ذخیره‌شده' : 'Reset to saved settings',
        exact: true,
      })
      .click();
    await expect(activate).toBeEnabled();
    await activate.click();
    await dialog
      .getByLabel(fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Settings-password-123!');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page
        .locator('main[data-area=admin]')
        .getByRole('status')
        .filter({
          hasText: fa ? 'روش احراز هویت فعال شد' : 'Verification mode activated',
        })
    ).toContainText(fa ? 'روش احراز هویت فعال شد' : 'Verification mode activated');
    await page.reload();
    await expect(page.locator('#verification-mode-MANUAL')).toBeChecked();
    await expect(activate).toHaveCount(0);
  });
}
