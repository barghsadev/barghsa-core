import { tPreferenceSettingsForms } from '@barghsa/i18n/preference-settings-forms';
import { test, expect } from './coverage-fixture';

for (const locale of ['en', 'fa'] as const) {
  test(`timezone load, keyboard selection and failed save remain recoverable (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    let failLoad = true;
    let failSave = true;
    let saved = 'Asia/Tehran';
    const writes: unknown[] = [];
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: { userId: 'timezone-owner', isStaff: false, requiresTosAcceptance: false },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [{ id: 'profile', isDefault: true }],
          activeProfileId: 'profile',
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill(failLoad ? { status: 503, json: {} } : { json: { timezone: saved } });
      }
      const body = route.request().postDataJSON();
      writes.push(body);
      if (failSave)
        return route.fulfill({ status: 503, json: fa ? { message: { invalid: true } } : {} });
      saved = body.timezone;
      return route.fulfill({ json: { timezone: saved } });
    });
    await page.goto('/settings/timezone');
    const main = page.locator('main[data-area=dashboard]');
    const save = main.getByRole('button', {
      name: fa ? 'ذخیره تغییرات' : 'Save Changes',
      exact: true,
    });
    await expect(save).toBeDisabled();
    await expect(main.getByRole('alert')).toContainText(
      fa ? 'خطا در بارگذاری منطقه زمانی' : 'Failed to load timezone'
    );
    failLoad = false;
    await main.getByRole('button', { name: fa ? 'تلاش دوباره' : 'Try again' }).click();
    const zone = main.getByRole('combobox', {
      name: tPreferenceSettingsForms('timezoneZoneLabel', locale),
      exact: true,
    });
    const preview = main.getByRole('region', {
      name: tPreferenceSettingsForms('timezonePreview', locale),
      includeHidden: true,
    });
    const zones = page.getByRole('listbox');
    const tehran = fa ? 'تهران' : 'Tehran';
    const istanbul = fa ? 'استانبول' : 'Istanbul';
    await expect(zone).toHaveValue(tehran);
    await expect(zone).toHaveAttribute('aria-required', 'true');
    await expect(zone).toHaveAccessibleDescription(
      tPreferenceSettingsForms('timezoneSearchExample', locale)
    );
    await zone.fill(' New York ');
    await expect(zones.getByRole('option').filter({ hasText: 'America/New_York' })).toHaveCount(1);
    await expect(preview).toContainText('Asia/Tehran');
    await zone.fill(fa ? 'استانبول' : 'Europe/Istanbul');
    await expect(zones.getByRole('option').filter({ hasText: 'Europe/Istanbul' })).toHaveCount(1);
    await zone.press('Enter');
    await expect(zones).toBeHidden();
    await expect(zone).toHaveValue(istanbul);
    await expect(preview).toContainText('Europe/Istanbul');
    await expect(main.getByText(fa ? 'منطقه زمانی ذخیره‌شده' : 'Saved time zone')).toContainText(
      'Asia/Tehran'
    );
    await zone.fill('No matching city');
    await expect(
      page.getByText(tPreferenceSettingsForms('timezoneNoMatches', locale), { exact: true })
    ).toBeVisible();
    await expect(zones.getByRole('option')).toHaveCount(0);
    await zone.press('Enter');
    await expect(zone).toBeFocused();
    expect(writes).toEqual([]);
    await zone.press('Escape');
    await expect(zones).toBeHidden();
    await expect(zone).toHaveValue(istanbul);
    await save.click();
    await expect(
      page.getByText(fa ? 'خطا در ذخیره تنظیمات منطقه زمانی' : 'Failed to save timezone settings', {
        exact: true,
      })
    ).toBeVisible();
    await expect(zone).toHaveValue(istanbul);
    await main
      .getByRole('button', {
        name: locale === 'fa' ? 'بررسی تنظیمات ذخیره‌شده' : 'Check saved settings',
        exact: true,
      })
      .click();
    await main
      .getByRole('button', {
        name: locale === 'fa' ? 'بازگشت به ویرایش' : 'Return to editing',
        exact: true,
      })
      .click();
    await expect(save).toBeEnabled();
    failSave = false;
    await save.click();
    await expect.poll(() => saved).toBe('Europe/Istanbul');
    await expect(zone).toHaveValue(istanbul);
    expect(writes).toEqual([{ timezone: 'Europe/Istanbul' }, { timezone: 'Europe/Istanbul' }]);
    await page.reload();
    await expect(zone).toHaveValue(istanbul);
    await expect(preview).toContainText('Europe/Istanbul');
  });
}
