import { test, expect } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import AxeBuilder from '@axe-core/playwright';
import { providerText, smsProviderText } from '@barghsa/i18n/providers';
import { smsProviderEventLabel } from '@barghsa/i18n/provider-forms';
import { formNavigationText } from '@barghsa/i18n/form-navigation';

test.use({ viewport: { width: 390, height: 844 } });
const email = {
  id: 'email',
  transport: 'resend',
  label: 'Saved provider',
  status: 'draft',
  lastTestStatus: 'passed',
  maskedConfig: { api_key: '********test', from_email: 'sender@example.test' },
};
const sms = {
  id: 'sms',
  transport: 'smsir',
  label: 'Saved provider',
  status: 'draft',
  lastTestStatus: 'passed',
  createdAt: '2026-10-01T00:00:00Z',
  maskedConfig: {
    api_key: '********test',
    sender: '3000',
    timeout: 15,
    throughput_limit: 100,
    low_credit_threshold: 0,
    template_mappings: [{ event_key: 'auth.otp', template_id: '42', variables: { code: 'CODE' } }],
  },
};
for (const locale of ['en', 'fa'] as const) {
  test(`provider routes reopen the saved editor and preview (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
    const emailText = (key: string) => providerText(`admin.providers.${key}`, locale);
    await page.route('**/api/admin/email-providers', (route) => route.fulfill({ json: [email] }));
    await page.route('**/api/admin/sms-providers', (route) => route.fulfill({ json: [sms] }));
    await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
      route.fulfill({ json: ['auth.otp'] })
    );
    await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
      route.fulfill({ json: [{ eventKey: 'auth.otp', locale, variables: ['code'] }] })
    );
    await page.goto('/admin/providers');
    await expect(page).toHaveURL(/\/admin\/providers\/email$/);
    await page.getByRole('link', { name: emailText('new'), exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/providers\/email\/new$/);
    await expect(page.locator('#email-provider-label')).toBeVisible();
    await page.goBack();
    await page.getByRole('link', { name: email.label, exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/providers\/email\/email$/);
    await expect(page.getByRole('heading', { name: email.label, exact: true })).toBeVisible();
    await page.getByRole('link', { name: emailText('update.title'), exact: true }).click();
    const emailLabel = page.locator('#email-provider-label');
    const apiKey = page.getByLabel(emailText('field.apiKey'), { exact: false });
    await expect(page).toHaveURL(/\/admin\/providers\/email\/email\/edit$/);
    await emailLabel.fill('Unsaved label');
    await apiKey.fill('temporary-secret');
    page.once('dialog', async (dialog) => {
      expect(dialog.type()).toBe('beforeunload');
      await dialog.accept();
    });
    await page.reload();
    await expect(emailLabel).toHaveValue(email.label);
    await expect(apiKey).toHaveValue('');
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/providers\/email\/email$/);

    await page.goto('/admin/providers?channel=sms&panel=preview&selected=sms');
    await expect(page).toHaveURL(/\/admin\/providers\/sms\/sms\/test$/);
    const recipient = page.getByLabel(text('testRecipient'), { exact: true });
    await recipient.fill('+989121234567');
    await page.reload();
    await expect(recipient).toHaveValue('');
    await page.getByRole('link', { name: emailText('backToDetail'), exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/providers\/sms\/sms$/);
    await expect(page.getByRole('link', { name: text('preview'), exact: true })).toBeVisible();
  });

  test(`an authorized empty SMS catalogue shows its next action (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
    await page.route('**/api/admin/email-providers', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
      route.fulfill({ json: ['auth.otp'] })
    );
    await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
      route.fulfill({ json: [{ eventKey: 'auth.otp', locale, variables: ['code'] }] })
    );
    let reads = 0;
    let failFirstRead!: () => void;
    const firstRead = new Promise<void>((resolve) => {
      failFirstRead = resolve;
    });
    await page.route('**/api/admin/sms-providers', async (route) => {
      if (++reads === 1) {
        await firstRead;
        return route.fulfill({ status: 503, json: {} });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto('/admin/providers');
    const emailTab = page.getByRole('tab', { name: text('email'), exact: true });
    const smsTab = page.getByRole('tab', { name: text('sms'), exact: true });
    await emailTab.focus();
    await emailTab.press(locale === 'fa' ? 'ArrowLeft' : 'ArrowRight');
    await expect(smsTab).toBeFocused();
    await expect(emailTab).toHaveAttribute('aria-selected', 'true');
    expect(reads).toBe(0);
    await smsTab.press('Enter');
    const panel = page.getByRole('region', { name: text('title'), exact: true });
    const content = panel.locator('[data-slot="list-content"]');
    const empty = content.getByText(text('empty'), { exact: true });
    const create = panel
      .getByRole('button', { name: text('new'), exact: true })
      .or(panel.getByRole('link', { name: text('new'), exact: true }));
    await expect.poll(() => reads).toBe(1);
    try {
      await expect(content).toHaveAttribute('aria-busy', 'true');
      await expect(content.getByRole('status')).toBeVisible();
      await expect(empty).toHaveCount(0);
      await expect(create).toBeDisabled();
    } finally {
      failFirstRead();
    }
    await expect(content.getByRole('alert')).toHaveText(text('loadFailed'));
    await expect(empty).toHaveCount(0);
    await expect(create).toBeDisabled();
    await panel.getByRole('button', { name: text('retry'), exact: true }).click();
    await expect(create).toBeEnabled();
    await expect(content.getByRole('alert')).toHaveCount(0);
    expect(reads).toBe(2);
    await expect(empty).toBeVisible();
  });

  test(`configuration pauses remain visible on both provider tabs (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/email-providers', (route) =>
      route.fulfill({
        json: [
          {
            ...email,
            status: 'active',
            degraded: true,
            degradedReason: 'provider_configuration_pause',
            breakerCooldownUntil: null,
          },
        ],
      })
    );
    await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
      route.fulfill({ json: ['auth.otp'] })
    );
    await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
      route.fulfill({ json: [{ eventKey: 'auth.otp', locale, variables: ['code'] }] })
    );
    await page.route('**/api/admin/sms-providers', (route) =>
      route.fulfill({
        json: [
          {
            ...sms,
            status: 'active',
            degraded: true,
            degradedReason: 'provider_configuration_pause',
            breakerCooldownUntil: null,
          },
        ],
      })
    );
    await page.goto('/admin/providers');
    await expect(
      page
        .getByText(providerText('admin.providers.health.configuration', locale), { exact: true })
        .filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByText(providerText('admin.providers.health.probe', locale), { exact: true })
    ).toHaveCount(0);
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    await expect(
      page
        .getByText(smsProviderText('healthConfiguration', locale), { exact: true })
        .filter({ visible: true })
    ).toBeVisible();
    await expect(
      page.getByText(smsProviderText('healthProbe', locale), { exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { level: 2, name: smsProviderText('title', locale), exact: true })
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      providerText('admin.providers.overview', locale)
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await expect
      .poll(async () => (await new AxeBuilder({ page }).analyze()).violations)
      .toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`barghsa-provider-configuration-pause-${locale}.png`),
      fullPage: true,
    });
  });
}
for (const locale of ['en', 'fa'] as const)
  for (const theme of ['light', 'dark'] as const) {
    test(`email draft and recipient recover without loss (${locale}, ${theme})`, async ({
      page,
    }) => {
      await crmShell(page, locale);
      await page.route('**/api/public/branding/config', (route) =>
        route.fulfill({
          json: {
            appTitle: 'Delivery',
            appTitleFa: 'ارسال',
            supportEmail: 'support@example.test',
            supportPhone: '+982112345678',
            supportMobile: '+989121234567',
            backgroundColor: '#f6f7f4',
            darkBackgroundColor: '#15201c',
            fontFamily: 'vazirmatn',
            borderRadiusRem: 0.75,
            spacingScale: 1,
            numberStyle: 'locale',
            slogan: '',
            primaryColor: '#2563eb',
            secondaryColor: '#64748b',
            accentColor: '#f59e0b',
            logoUrl: null,
            faviconUrl: null,
            darkMode: theme === 'dark',
          },
        })
      );
      let fail = false,
        changed = false;
      await page.route('**/api/admin/email-providers', (route) =>
        route.fulfill({
          status: fail ? 503 : 200,
          json: [{ ...email, label: changed ? 'Changed remotely' : email.label }],
        })
      );
      await page.goto('/admin/providers');
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark).*$/);
      const text = (key: string) => providerText(`admin.providers.${key}`, locale);
      await page.getByRole('link', { name: email.label, exact: true }).click();
      const recipient = page.getByRole('textbox', { name: text('test.recipient'), exact: true });
      const edit = page.getByRole('link', { name: text('update.title'), exact: true });
      await recipient.fill('staff@example.test');
      await edit.click();
      await page.locator('#email-provider-label').fill('Local draft');
      await page.getByLabel(text('field.apiKey'), { exact: false }).fill('synthetic-secret');
      fail = true;
      await page.getByRole('button', { name: text('refresh'), exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: text('error.load') })).toBeVisible();
      await expect(page.getByLabel(text('field.apiKey'), { exact: false })).toHaveValue(
        'synthetic-secret'
      );
      await expect(page.locator('form button[type=submit]')).toBeDisabled();
      fail = false;
      await page.getByRole('button', { name: text('retry'), exact: true }).click();
      await expect(page.locator('form button[type=submit]')).toBeEnabled();
      await page.getByRole('link', { name: text('backToDetail'), exact: true }).click();
      await page
        .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await expect(recipient).toHaveValue('staff@example.test');
      await edit.click();
      await page.locator('#email-provider-label').fill('Local draft');
      changed = true;
      await page.getByRole('button', { name: text('refresh'), exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: text('stale') })).toBeVisible();
      await expect(page.locator('#email-provider-label')).toHaveValue('Local draft');
      await expect(page.locator('form button[type=submit]')).toBeDisabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: test.info().outputPath(`barghsa-provider-email-${locale}-${theme}.png`),
        fullPage: true,
      });
    });
    test(`SMS mappings and OTP recover through independent reads (${locale}, ${theme})`, async ({
      page,
    }) => {
      await crmShell(page, locale);
      await page.route('**/api/public/branding/config', (route) =>
        route.fulfill({
          json: {
            appTitle: 'Delivery',
            appTitleFa: 'ارسال',
            supportEmail: 'support@example.test',
            supportPhone: '+982112345678',
            supportMobile: '+989121234567',
            backgroundColor: '#f6f7f4',
            darkBackgroundColor: '#15201c',
            fontFamily: 'vazirmatn',
            borderRadiusRem: 0.75,
            spacingScale: 1,
            numberStyle: 'locale',
            slogan: '',
            primaryColor: '#2563eb',
            secondaryColor: '#64748b',
            accentColor: '#f59e0b',
            logoUrl: null,
            faviconUrl: null,
            darkMode: theme === 'dark',
          },
        })
      );
      let fail = false,
        lists = 0,
        eventReads = 0;
      await page.route('**/api/admin/email-providers', (route) => route.fulfill({ json: [] }));
      await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
        route.fulfill({
          json: [
            { eventKey: 'auth.otp', locale: 'en', variables: ['code'] },
            { eventKey: 'auth.otp', locale: 'fa', variables: ['code'] },
          ],
        })
      );
      await page.route('**/api/admin/sms-providers/template-event-keys', (route) => {
        eventReads++;
        return route.fulfill({ status: fail ? 503 : 200, json: ['auth.otp'] });
      });
      await page.route('**/api/admin/sms-providers', (route) => {
        lists++;
        return route.fulfill({ json: [sms] });
      });
      await page.route('**/api/admin/sms-providers/sms', (route) =>
        route.fulfill({ status: 403, json: { requiresStepUp: true } })
      );
      await page.goto('/admin/providers');
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark).*$/);
      await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
      const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
      await page.getByRole('link', { name: sms.label, exact: true }).click();
      await page.getByRole('link', { name: text('edit'), exact: true }).click();
      await page.locator('details:has(#sms-timeout) > summary').click();
      const bounds = await page.locator('form').boundingBox();
      for (const selector of ['#sms-label', '#sms-key', '#sms-sender', '#sms-timeout']) {
        const field = await page.locator(selector).boundingBox();
        expect(field!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(field!.x + field!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      }
      const eventField = page.getByRole('combobox', { name: `${text('event')} 1`, exact: true });
      const language = page.getByRole('combobox', { name: `${text('language')} 1`, exact: true });
      const template = page.getByRole('textbox', { name: `${text('template')} 1`, exact: true });
      for (const control of [eventField, language, template]) {
        const field = await control.boundingBox();
        expect(field!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(field!.x + field!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
        expect(field!.width).toBeGreaterThanOrEqual(120);
      }
      await eventField.focus();
      await page.keyboard.press('Tab');
      await expect(language).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(template).toBeFocused();
      await page.locator('#sms-key').fill('synthetic-secret');
      await page.locator('#sms-label').fill('Local draft');
      fail = true;
      await page.getByRole('button', { name: text('retryEvents'), exact: true }).click();
      await expect(page.getByRole('alert').filter({ hasText: text('eventsFailed') })).toBeVisible();
      await expect(eventField).toHaveValue(smsProviderEventLabel('auth.otp', locale));
      await expect(eventField).toBeDisabled();
      await expect(page.locator('#sms-key')).toHaveValue('synthetic-secret');
      await expect(page.locator('form button[type=submit]')).toBeDisabled();
      fail = false;
      await page.getByRole('button', { name: text('retryEvents'), exact: true }).click();
      await expect(eventField).toBeEnabled();
      await expect(page.locator('form button[type=submit]')).toBeEnabled();
      await page.locator('form button[type=submit]').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await page.route('**/api/auth/step-up/otp/send', (route) =>
        route.fulfill({
          json: {
            challengeId: '00000000-0000-4000-8000-000000000001',
            expiresAt: new Date(Date.now() + 300000).toISOString(),
            channel: 'sms',
          },
        })
      );
      await dialog
        .getByRole('button', {
          name: locale === 'en' ? 'Send verification code' : 'ارسال کد تأیید',
          exact: true,
        })
        .click();
      await dialog.locator('input[autocomplete=one-time-code]').fill('123456');
      fail = true;
      await dialog.getByRole('button', { name: text('retryEvents'), exact: true }).click();
      await expect(
        dialog.getByRole('alert').filter({ hasText: text('eventsFailed') })
      ).toBeVisible();
      await expect(dialog.locator('input[autocomplete=one-time-code]')).toHaveValue('123456');
      await expect(dialog.locator('button[type=submit]')).toBeDisabled();
      fail = false;
      await dialog.getByRole('button', { name: text('retryEvents'), exact: true }).click();
      await expect(dialog.locator('button[type=submit]')).toBeEnabled();
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await expect(page.locator('#sms-key')).toHaveValue('synthetic-secret');
      expect(lists).toBe(1);
      expect(eventReads).toBe(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({
        path: test.info().outputPath(`barghsa-provider-sms-${locale}-${theme}.png`),
        fullPage: true,
      });
    });
  }
