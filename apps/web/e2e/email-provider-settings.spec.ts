import { crmShell } from './crm-shell-fixture';
import { test, expect } from './coverage-fixture';
import { providerFormText } from '@barghsa/i18n/provider-forms';
import { providerText } from '@barghsa/i18n/providers';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { emailProviderEntryText } from '@barghsa/i18n/email-provider-entry';

for (const locale of ['en', 'fa'] as const) {
  const text = (key: string) => providerText(`admin.providers.${key}`, locale);
  test(`active email breaker state is visible to staff (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/email-providers', (route) =>
      route.fulfill({
        json: [
          {
            id: 'email-active',
            label: 'Active email',
            transport: 'resend',
            status: 'active',
            lastTestStatus: 'passed',
            degraded: true,
            breakerCooldownUntil: '2099-09-24T12:00:00Z',
            lastFailureAt: '2026-09-24T12:00:00Z',
            healthMetrics: {
              lastSuccessfulTestAt: '2026-09-22T12:00:00Z',
              attemptCount: 4,
              failureCount: 1,
              averageLatencyMs: 120,
              p50LatencyMs: 100,
              p95LatencyMs: 240,
              p99LatencyMs: 270,
              queueDepth: 2,
              oldestQueuedAt: '2026-09-24T12:00:00Z',
            },
            alertHistory: [
              { kind: 'circuit_open', createdAt: '2026-09-24T12:00:00Z' },
              { kind: 'permanent_failure', createdAt: '2026-09-23T12:00:00Z' },
            ],
            maskedConfig: { api_key: '********live', from_email: 'mail@example.test' },
          },
        ],
      })
    );
    await page.route('**/api/admin/sms-providers', (route) => route.fulfill({ json: [] }));
    await page.goto('/admin/providers');

    const row = page
      .locator('table:visible tbody tr, ol[role=list]:visible > li')
      .filter({ hasText: 'Active email' });
    await expect(page.getByRole('link', { name: text('runbook') })).toHaveAttribute(
      'href',
      `https://github.com/barghsadev/barghsa-core/blob/main/kanban/runbooks/provider-delivery${locale === 'fa' ? '.fa' : ''}.md`
    );
    await expect(row).toContainText(text('health.paused'));
    await expect(row).toContainText(text('health.lastFailure'));
    await expect(row).toContainText(text('health.lastSuccessfulTest'));
    await expect(row.locator('time[datetime="2026-09-22T12:00:00.000Z"]')).toBeVisible();
    await expect(row).toContainText(text('health.failureRate'));
    await expect(row).toContainText(text('health.latencyPercentiles'));
    await expect(row).toContainText(text('health.queueDepth'));
    await expect(row).toContainText(text('health.alertHistory'));
    await expect(row).toContainText(text('health.alert.circuit_open'));
  });
  for (const transport of ['smtp', 'resend'] as const) {
    test(`email ${transport} draft preserves saved configuration and write-only credentials (${locale})`, async ({
      page,
      baseURL,
    }) => {
      await page
        .context()
        .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'email-config-test' }]);
      const config = {
        from_email: 'mail@example.test',
        from_name: 'Saved sender',
        reply_to: 'reply@example.test',
        ...(transport === 'smtp'
          ? {
              host: 'smtp.example.test',
              port: 465,
              security: 'TLS',
              username: 'saved-user',
              connection_timeout: 27,
              command_timeout: 43,
            }
          : { sending_domain: 'example.test' }),
      };
      let row = {
        id: 'saved-email',
        label: 'Saved email',
        transport,
        status: 'draft',
        lastTestStatus: 'pending',
        maskedConfig: {
          ...config,
          [transport === 'smtp' ? 'password' : 'api_key']: '********secret',
        },
      };
      let writes = 0;
      await crmShell(page, locale);
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      await page.route('**/api/admin/email-providers', (route) => route.fulfill({ json: [row] }));
      await page.route('**/api/admin/email-providers/saved-email', (route) => {
        writes++;
        expect(route.request().method()).toBe('PUT');
        expect(route.request().postDataJSON()).toEqual({
          label: 'Renamed email',
          config: { ...config, ...(transport === 'smtp' ? { connection_timeout: 31 } : {}) },
        });
        if (writes === 1) return route.fulfill({ status: 503, json: {} });
        row = {
          ...row,
          label: 'Renamed email',
          lastTestStatus: 'pending',
          maskedConfig: { ...row.maskedConfig, ...route.request().postDataJSON().config },
        };
        return route.fulfill({ json: row });
      });
      await page.route('**/api/admin/email-providers/saved-email/test-connection', (route) => {
        expect(route.request().postDataJSON()).toEqual({ recipient: 'staff@example.test' });
        row = { ...row, lastTestStatus: 'passed' };
        return route.fulfill({ json: { ...row, test: { ok: true, error: null } } });
      });
      await page.goto('/admin/providers');

      await page.getByRole('link', { name: 'Saved email', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/providers\/email\/saved-email$/);
      const detail = page.getByRole('main');
      const send = detail.getByRole('button', { name: text('test.run'), exact: false });
      await expect(send).toBeDisabled();
      const recipient = detail.getByLabel(text('test.recipient'), { exact: true });
      await recipient.fill('staff@example');
      await recipient.press('Tab');
      await expect(recipient).toHaveAttribute('aria-invalid', 'true');
      await expect(recipient).toHaveAccessibleDescription(
        `${text('test.recipientHint')} ${text('test.recipientInvalid')}`
      );
      await expect(send).toBeDisabled();
      await recipient.fill('staff@example.test');
      await expect(recipient).toHaveAccessibleDescription(text('test.recipientHint'));
      await expect(send).toBeEnabled();
      await recipient.press('Enter');
      const testForm = detail.getByRole('form', { name: text('test.title'), exact: true });
      await expect(testForm.getByRole('status')).toHaveText(text('test.passed'));
      await recipient.fill('other@example.test');
      await expect(testForm.getByRole('status')).toHaveCount(0);
      const edit = () =>
        detail.getByRole('link', { name: text('update.title'), exact: true }).click();
      await edit();
      const form = page.locator('form').filter({ has: page.locator('#email-provider-label') });
      const timeouts = form.locator('details:has(#email-provider-connectionTimeout)');
      const openTimeouts = () => timeouts.locator('summary').click();
      await expect(form.getByLabel(text('field.fromEmail'), { exact: false })).toHaveValue(
        config.from_email
      );
      await expect(form.getByLabel(text('field.fromName'), { exact: false })).toHaveValue(
        config.from_name
      );
      await expect(form.getByLabel(text('field.replyTo'), { exact: false })).toHaveValue(
        config.reply_to
      );
      const preview = form.getByRole('region', {
        name: emailProviderEntryText('emailSenderPreview', locale),
        exact: true,
      });
      await expect(preview.getByText(config.from_name, { exact: true })).toBeVisible();
      await expect(preview.getByText(config.from_email, { exact: true })).toBeVisible();
      await expect(preview.getByText(config.reply_to, { exact: true })).toBeVisible();
      await expect(preview.getByText('example.test', { exact: true })).toHaveCount(
        transport === 'resend' ? 1 : 0
      );
      await expect(form.locator('input[type=password]')).toHaveValue('');
      await expect(form).not.toContainText('********secret');
      if (transport === 'smtp') {
        await expect(form.getByLabel(text('field.host'), { exact: false })).toHaveValue(
          'smtp.example.test'
        );
        const port = form.locator('#email-provider-port');
        await expect(port).toHaveAccessibleName(text('field.port'));
        await expect(port).toHaveValue('465');
        await expect(port).toHaveAttribute('aria-required', 'true');
        await expect(form.getByLabel(text('field.security'), { exact: false })).toHaveValue('TLS');
        await expect(form.getByLabel(text('field.username'), { exact: false })).toHaveValue(
          'saved-user'
        );
        await expect(form.locator('#email-provider-connectionTimeout')).toBeHidden();
        await openTimeouts();
        await expect(
          form.getByLabel(text('field.connectionTimeout'), { exact: false })
        ).toHaveValue('27');
        await expect(form.getByLabel(text('field.commandTimeout'), { exact: false })).toHaveValue(
          '43'
        );
      } else
        await expect(form.getByLabel(text('field.sendingDomain'), { exact: false })).toHaveValue(
          'example.test'
        );
      await form.locator('#email-provider-label').fill('Cancelled edit');
      await form.getByRole('button', { name: text('cancel'), exact: true }).click();
      await page
        .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await edit();
      await expect(form.locator('#email-provider-label')).toHaveValue('Saved email');
      await form.locator('#email-provider-label').fill('Renamed email');
      if (transport === 'smtp') {
        await openTimeouts();
        await form
          .getByLabel(text('field.connectionTimeout'), { exact: false })
          .fill(locale === 'fa' ? '۳۱' : '31');
      }
      await form.locator('button[type=submit]').click();
      await expect(page.getByRole('alert').filter({ hasText: text('error.save') })).toBeVisible();
      await expect(form.locator('#email-provider-label')).toHaveValue('Renamed email');
      await expect(form.locator('button[type=submit]')).toBeDisabled();
      await page.getByRole('button', { name: text('refresh'), exact: true }).click();
      await page
        .getByRole('button', { name: providerFormText('reset', locale), exact: true })
        .click();
      await form.locator('#email-provider-label').fill('Renamed email');
      if (transport === 'smtp')
        await form
          .getByLabel(text('field.connectionTimeout'), { exact: false })
          .fill(locale === 'fa' ? '۳۱' : '31');
      await form.locator('button[type=submit]').click();
      await expect(form).toHaveCount(0);
      await expect(
        detail.getByRole('heading', { name: 'Renamed email', exact: true })
      ).toBeVisible();
      await expect(page.getByText(text('test.passed'), { exact: true })).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: text('activate'), exact: true })
      ).toBeDisabled();
      expect(writes).toBe(2);
    });
  }

  test(`email draft refuses missing or malformed saved configuration instead of overwriting defaults (${locale})`, async ({
    page,
  }) => {
    let config: unknown = null;
    await crmShell(page, locale);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/admin/email-providers', (route) =>
      route.fulfill({
        json: [
          {
            id: 'bad-email',
            label: 'Bad email',
            transport: 'smtp',
            status: 'draft',
            lastTestStatus: 'pending',
            maskedConfig: config,
          },
        ],
      })
    );
    await page.goto('/admin/providers/email/bad-email/edit');

    for (const bad of [
      null,
      { host: 'smtp.example.test', from_email: 'mail@example.test', port: '465' },
    ]) {
      config = bad;
      const alert = page.getByRole('alert').filter({ hasText: text('error.load') });
      await expect(alert).toBeVisible();
      await expect(page.locator('#email-provider-label')).toHaveCount(0);
      config =
        bad === null
          ? { host: 'smtp.example.test', from_email: 'mail@example.test', port: '465' }
          : { host: 'smtp.example.test', from_email: 'mail@example.test', port: 465 };
      await alert.getByRole('button', { name: text('retry'), exact: true }).click();
    }
    await expect(page.locator('#email-provider-label')).toHaveValue('Bad email');
  });
}
