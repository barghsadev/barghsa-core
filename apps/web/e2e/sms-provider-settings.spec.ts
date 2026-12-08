import {
  providerOtpSend,
  startProviderOtp,
  providerOtpProof,
  pressProviderControl,
} from './provider-otp-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { providerFormText, smsProviderEventLabel } from '@barghsa/i18n/provider-forms';
import { crmShell } from './crm-shell-fixture';
import { cookieResponse } from './cookie-response';
import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { providerText, smsProviderText } from '@barghsa/i18n/providers';
test.use({ viewport: { width: 390, height: 844 } });

async function pickSmsEvent(page: Page, field: Locator, event: string, locale: 'en' | 'fa') {
  await field.click();
  await field.fill(event);
  const option = page.getByRole('option', {
    name: smsProviderEventLabel(event, locale),
    exact: true,
  });
  await option.click();
}

function provider(id = 'sms-draft', status = 'draft') {
  return {
    id,
    transport: 'smsir',
    label: id,
    status,
    lastTestStatus: 'pending',
    createdAt: '2026-09-01T12:00:00Z',
    maskedConfig: {
      api_key: '********live',
      sender: '3000',
      timeout: 15,
      throughput_limit: 100,
      low_credit_threshold: 0,
      template_mappings: [
        { event_key: 'auth.otp', template_id: '42', variables: { code: 'CODE' } },
      ],
    },
  };
}
async function shell(page: Page, locale: 'en' | 'fa', baseURL: string) {
  await page.context().addCookies([{ url: baseURL, name: 'barghsa_csrf', value: 'sms-initial' }]);
  await crmShell(page, locale);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/admin/email-providers', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
    route.fulfill({
      json: [
        { eventKey: 'auth.otp', locale: 'en', variables: ['code'] },
        { eventKey: 'auth.otp', locale: 'fa', variables: ['code'] },
      ],
    })
  );
  await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
    route.fulfill({ json: ['auth.otp', 'invoice.created', 'custom.reminder'] })
  );
  await page.goto('/admin/providers');
}
async function openDraft(page: Page) {
  await page.getByRole('link', { name: 'sms-draft', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/providers\/sms\/sms-draft$/);
}
for (const locale of ['en', 'fa'] as const) {
  const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
  test(`active SMS breaker state is visible to staff (${locale})`, async ({ page, baseURL }) => {
    await shell(page, locale, baseURL!);
    await page.route('**/api/admin/sms-providers', (route) =>
      route.fulfill({
        json: [
          {
            ...provider('sms-active', 'active'),
            activatedAt: '2026-09-20T12:00:00Z',
            degraded: true,
            breakerCooldownUntil: '2099-09-24T12:00:00Z',
            lastFailureAt: '2026-09-24T12:00:00Z',
            healthMetrics: {
              lastSuccessfulTestAt: '2026-09-22T12:00:00Z',
              attemptCount: 2,
              failureCount: 1,
              averageLatencyMs: 210,
              p50LatencyMs: 210,
              p95LatencyMs: 300,
              p99LatencyMs: 310,
              queueDepth: 3,
              oldestQueuedAt: '2026-09-24T12:00:00Z',
            },
            alertHistory: [{ kind: 'circuit_recovered', createdAt: '2026-09-24T12:00:00Z' }],
            lowCreditBalance: 50,
            creditCheckedAt: '2026-09-24T12:00:00Z',
            lowCreditAlertActive: true,
          },
        ],
      })
    );
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    const row = page
      .locator('table:visible tbody tr, ol[role=list]:visible > li')
      .filter({ hasText: 'sms-active' });
    await expect(row).toContainText(providerText('admin.providers.meta.activatedAt', locale));
    await expect(row.locator('time[datetime="2026-09-20T12:00:00.000Z"]')).toBeVisible();
    await expect(row).toContainText(text('healthPaused'));
    await expect(row).toContainText(text('healthLastFailure'));
    await expect(row).toContainText(
      providerText('admin.providers.health.lastSuccessfulTest', locale)
    );
    await expect(row.locator('time[datetime="2026-09-22T12:00:00.000Z"]')).toBeVisible();
    await expect(row).toContainText(providerText('admin.providers.health.failureRate', locale));
    await expect(row).toContainText(providerText('admin.providers.health.queueDepth', locale));
    await expect(row).toContainText(providerText('admin.providers.health.alertHistory', locale));
    await expect(row).toContainText(
      providerText('admin.providers.health.alert.circuit_recovered', locale)
    );
    await expect(row).toContainText(text('creditBalance'));
    await expect(row).toContainText(text('creditLow'));
  });
  test(`SMS locale mappings survive save and cannot be silently dropped (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale, baseURL!);
    let row = provider(),
      writes = 0;
    await page.route('**/api/admin/sms-providers', (route) => route.fulfill({ json: [row] }));
    await page.route('**/api/admin/sms-providers/sms-draft', (route) => {
      const body = route.request().postDataJSON();
      expect(body.config).not.toHaveProperty('api_key');
      expect(body.config.template_mappings).toEqual([
        { event_key: 'auth.otp', locale: 'fa', template_id: '42', variables: { code: 'CODE' } },
        { event_key: 'auth.otp', locale: 'en', template_id: '43', variables: { code: 'CODE' } },
      ]);
      writes++;
      if (writes === 1)
        return route.fulfill({
          json: {
            ...row,
            maskedConfig: {
              ...body.config,
              api_key: '********live',
              template_mappings: body.config.template_mappings.map(
                (m: {
                  event_key: string;
                  template_id: string;
                  variables: Record<string, string>;
                }) => ({
                  event_key: m.event_key,
                  template_id: m.template_id,
                  variables: m.variables,
                })
              ),
            },
          },
        });
      row = { ...row, maskedConfig: { ...body.config, api_key: '********live' } };
      return route.fulfill({ json: row });
    });
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    await openDraft(page);
    const panel = page.getByRole('main');
    await panel.getByRole('link', { name: text('edit'), exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/providers\/sms\/sms-draft\/edit$/);
    const firstMappingEvent = page.getByRole('combobox', {
      name: `${text('event')} 1`,
      exact: true,
    });
    const otpLabel = locale === 'fa' ? 'کد یک‌بارمصرف تأیید' : 'One-time verification code';
    await expect(firstMappingEvent).toHaveValue(otpLabel);
    await expect(firstMappingEvent).toHaveAccessibleDescription(/auth\.otp/);
    await firstMappingEvent.click();
    await expect(page.getByRole('option', { name: 'custom.reminder', exact: true })).toBeVisible();
    await firstMappingEvent.fill('no matching event');
    await expect(page.getByText(providerFormText('noMatchingEvents', locale))).toBeVisible();
    await firstMappingEvent.fill(otpLabel.slice(0, 5));
    await expect(page.getByRole('option', { name: otpLabel, exact: true })).toBeVisible();
    await firstMappingEvent.press('Escape');
    await expect(firstMappingEvent).toHaveValue(otpLabel);
    await page
      .getByRole('combobox', { name: `${text('language')} 1`, exact: true })
      .selectOption('fa');
    await panel.getByRole('button', { name: text('addMapping'), exact: true }).click();
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 2`, exact: true }),
      'auth.otp',
      locale
    );
    await page
      .getByRole('combobox', { name: `${text('language')} 2`, exact: true })
      .selectOption('en');
    await page.getByRole('textbox', { name: `${text('template')} 2`, exact: true }).fill('43');
    await panel.getByRole('button', { name: `${text('addVariable')} code`, exact: true }).click();
    await expect(
      page.getByRole('combobox', { name: `${text('variable')} 2.1`, exact: true })
    ).toHaveValue('code');
    const parameter = page.getByRole('textbox', { name: `${text('parameter')} 2.1`, exact: true });
    await expect(parameter).toBeFocused();
    await expect(parameter).toHaveValue('');
    await parameter.fill('CODE');
    await expect(parameter).toHaveAccessibleDescription(
      providerFormText('smsParameterHint', locale)
    );
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(panel.getByRole('alert').filter({ hasText: text('unavailable') })).toBeVisible();
    await expect(
      page.getByRole('combobox', { name: `${text('language')} 2`, exact: true })
    ).toHaveValue('en');
    await expect(panel.locator('form button[type=submit]')).toBeDisabled();
    await panel.getByRole('button', { name: text('refresh'), exact: true }).click();
    await panel
      .getByRole('button', { name: providerFormText('reset', locale), exact: true })
      .click();
    await page
      .getByRole('combobox', { name: `${text('language')} 1`, exact: true })
      .selectOption('fa');
    await panel.getByRole('button', { name: text('addMapping'), exact: true }).click();
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 2`, exact: true }),
      'auth.otp',
      locale
    );
    await page
      .getByRole('combobox', { name: `${text('language')} 2`, exact: true })
      .selectOption('en');
    await page.getByRole('textbox', { name: `${text('template')} 2`, exact: true }).fill('43');
    await page.getByRole('combobox', { name: `${text('variable')} 2.1`, exact: true }).fill('code');
    await page.getByRole('textbox', { name: `${text('parameter')} 2.1`, exact: true }).fill('CODE');
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(panel.getByRole('status').filter({ hasText: text('saved') })).toBeVisible();
    await panel.getByRole('link', { name: text('preview'), exact: true }).click();
    const testEvent = page.locator('#sms-test-event');
    await testEvent.click();
    await expect(page.getByRole('option')).toHaveCount(1);
    await testEvent.press('Escape');
    await panel
      .locator('summary')
      .filter({ hasText: text('testMappingSamples') })
      .click();
    await expect(panel.getByRole('heading', { level: 3, name: otpLabel, exact: true })).toHaveCount(
      2
    );
    await panel
      .getByRole('link', { name: providerText('admin.providers.backToDetail', locale) })
      .click();
    await panel.getByRole('link', { name: text('edit'), exact: true }).click();
    const mappingCards = panel
      .getByRole('region', { name: text('mappings'), exact: true })
      .locator('details > summary');
    await expect(mappingCards).toHaveCount(2);
    await mappingCards.nth(0).click();
    await mappingCards.nth(1).click();
    await expect(
      page.getByRole('combobox', { name: `${text('language')} 1`, exact: true })
    ).toHaveValue('fa');
    await expect(
      page.getByRole('combobox', { name: `${text('language')} 2`, exact: true })
    ).toHaveValue('en');
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  });
  test(`SMS saved settings recover reads, preserve edits and never echo the stored key (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale, baseURL!);
    let row = provider(),
      reads = 0,
      writes = 0;
    await page.route('**/api/admin/sms-providers', (route) => {
      reads++;
      return route.fulfill({ json: reads === 1 ? null : [row] });
    });
    await page.route('**/api/admin/sms-providers/sms-draft', (route) => {
      writes++;
      const body = route.request().postDataJSON();
      expect(body.config).not.toHaveProperty('api_key');
      expect(body.config).toMatchObject({
        sender: '3000',
        timeout: 25,
        throughput_limit: 100,
        low_credit_threshold: 0,
      });
      expect(body.config.template_mappings).toEqual([
        { event_key: 'auth.otp', template_id: '42', variables: { code: 'CODE' } },
        { event_key: 'invoice.created', template_id: '43', variables: { amount: 'AMOUNT' } },
      ]);
      if (writes === 1) return route.fulfill({ json: { ...row, id: 'wrong-provider' } });
      row = {
        ...row,
        label: body.label,
        maskedConfig: { ...body.config, api_key: '********live' },
      };
      return route.fulfill({ json: row });
    });
    expect(reads).toBe(0);
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    const panel = page.getByRole('main');
    await expect(panel.getByRole('alert')).toContainText(text('loadFailed'));
    await expect(panel.getByRole('button', { name: text('new'), exact: true })).toBeDisabled();
    await panel.getByRole('button', { name: text('retry'), exact: true }).click();
    await openDraft(page);
    await panel.getByRole('link', { name: text('edit'), exact: true }).click();
    await expect(page.locator('#sms-key')).toHaveValue('');
    await expect(page.locator('#sms-sender')).toHaveValue('3000');
    await expect(page.locator('#sms-key-hint')).toHaveText(text('keyHint'));
    await page.locator('details:has(#sms-timeout) > summary').click();
    await page.locator('#sms-timeout').fill('25');
    await panel.getByRole('button', { name: text('addMapping'), exact: true }).click();
    await expect(panel.getByText(text('eventsChanged'), { exact: true })).toHaveCount(0);
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 2`, exact: true }),
      'invoice.created',
      locale
    );
    await page.getByRole('textbox', { name: `${text('template')} 2`, exact: true }).fill('43');
    await page
      .getByRole('combobox', { name: `${text('variable')} 2.1`, exact: true })
      .fill('amount');
    await page
      .getByRole('textbox', { name: `${text('parameter')} 2.1`, exact: true })
      .fill('AMOUNT');
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(panel.getByRole('alert').filter({ hasText: text('unavailable') })).toBeVisible();
    await expect(page.locator('#sms-timeout')).toHaveValue('25');
    await expect(panel.locator('form button[type=submit]')).toBeDisabled();
    await panel.getByRole('button', { name: text('refresh'), exact: true }).click();
    await panel
      .getByRole('button', { name: providerFormText('reset', locale), exact: true })
      .click();
    await page.locator('#sms-timeout').fill('25');
    await panel.getByRole('button', { name: text('addMapping'), exact: true }).click();
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 2`, exact: true }),
      'invoice.created',
      locale
    );
    await page.getByRole('textbox', { name: `${text('template')} 2`, exact: true }).fill('43');
    await page
      .getByRole('combobox', { name: `${text('variable')} 2.1`, exact: true })
      .fill('amount');
    await page
      .getByRole('textbox', { name: `${text('parameter')} 2.1`, exact: true })
      .fill('AMOUNT');
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(page.locator('#sms-key')).toHaveCount(0);
    await expect(panel.getByRole('status').filter({ hasText: text('saved') })).toHaveText(
      text('saved')
    );
    await panel.getByRole('link', { name: text('preview'), exact: true }).click();
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'invoice.created', locale);
    await expect(panel).toContainText('test-amount');
    await expect(panel).not.toContainText('********live');
    expect(writes).toBe(2);
  });

  test(`SMS draft creation keeps entered credentials on failure and clears them after a verified save (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale, baseURL!);
    let rows: ReturnType<typeof provider>[] = [],
      writes = 0;
    await page.route('**/api/admin/sms-providers', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: rows });
      writes++;
      const body = route.request().postDataJSON();
      expect(body.config.api_key).toBe('new-test-secret');
      if (writes === 1) return route.fulfill({ status: 503, json: {} });
      const row = {
        ...provider('created-sms'),
        label: body.label,
        maskedConfig: { ...body.config, api_key: '********cret' },
      };
      rows = [row];
      return route.fulfill({ status: 201, json: row });
    });
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    const panel = page.getByRole('main');
    await panel.getByRole('link', { name: text('new'), exact: true }).click();
    await expect(page.locator('#sms-key')).toHaveAttribute('aria-required', 'true');
    await page.locator('#sms-label').fill('Created SMS');
    await page.locator('#sms-sender').fill('3001');
    await page.locator('#sms-key').fill('new-test-secret');
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 1`, exact: true }),
      'auth.otp',
      locale
    );
    await page.getByRole('textbox', { name: `${text('template')} 1`, exact: true }).fill('42');
    const firstVariable = page.getByRole('combobox', {
      name: `${text('variable')} 1.1`,
      exact: true,
    });
    await panel.getByRole('button', { name: text('addVariable'), exact: true }).click();
    await expect(firstVariable).toBeFocused();
    await expect(
      page.getByRole('textbox', { name: `${text('parameter')} 1.2`, exact: true })
    ).toHaveCount(0);
    await firstVariable.fill('code');
    await page.getByRole('textbox', { name: `${text('parameter')} 1.1`, exact: true }).fill('CODE');
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(panel.getByRole('alert').filter({ hasText: text('unavailable') })).toBeVisible();
    await expect(page.locator('#sms-key')).toHaveValue('new-test-secret');
    await expect(panel.locator('form button[type=submit]')).toBeDisabled();
    await panel.getByRole('button', { name: text('refresh'), exact: true }).click();
    await panel
      .getByRole('button', { name: providerFormText('reset', locale), exact: true })
      .click();
    await page.locator('#sms-label').fill('Created SMS');
    await page.locator('#sms-sender').fill('3001');
    await page.locator('#sms-key').fill('new-test-secret');
    await pickSmsEvent(
      page,
      page.getByRole('combobox', { name: `${text('event')} 1`, exact: true }),
      'auth.otp',
      locale
    );
    await page.getByRole('textbox', { name: `${text('template')} 1`, exact: true }).fill('42');
    await page.getByRole('combobox', { name: `${text('variable')} 1.1`, exact: true }).fill('code');
    await page.getByRole('textbox', { name: `${text('parameter')} 1.1`, exact: true }).fill('CODE');
    await panel.getByRole('button', { name: text('save'), exact: true }).click();
    await expect(page.locator('#sms-key')).toHaveCount(0);
    await expect(panel.getByRole('status').filter({ hasText: text('saved') })).toHaveText(
      text('saved')
    );
    await expect(panel).not.toContainText('new-test-secret');
    expect(writes).toBe(2);
  });

  test(`SMS previews every test and guards activation, recovery and rollback acknowledgements (${locale})`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    const press = (control: Locator) => pressProviderControl(control, isMobile);
    await shell(page, locale, baseURL!);
    let row = provider(),
      verified = false,
      tests = 0,
      activations = 0,
      rollbacks = 0;
    row.maskedConfig.template_mappings.push({
      event_key: 'invoice.created',
      template_id: '43',
      variables: { code: 'INVOICE_CODE' },
    });
    await page.route('**/api/admin/sms-providers', (route) => route.fulfill({ json: [row] }));
    await providerOtpSend(page);
    await page.route('**/api/auth/step-up/otp/verify', (route) => {
      if (route.request().postDataJSON().code !== '123456')
        return route.fulfill({ status: 401, json: {} });
      verified = true;
      return cookieResponse(route, {
        json: providerOtpProof(),
        headers: { 'set-cookie': 'barghsa_csrf=sms-current; Path=/; SameSite=Strict' },
      });
    });
    await page.route('**/api/admin/sms-providers/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('template-variable-choices'))
        return route.fulfill({
          json: [{ eventKey: 'auth.otp', locale: 'en', variables: ['code'] }],
        });
      if (path.endsWith('template-event-keys'))
        return route.fulfill({ json: ['auth.otp', 'invoice.created'] });
      if (path.endsWith('/test-connection')) {
        expect(route.request().postDataJSON()).toEqual({
          eventKey: 'invoice.created',
          recipient: '+989121234567',
        });
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        expect(route.request().headers()['x-csrf-token']).toBe('sms-current');
        tests++;
        row = { ...row, lastTestStatus: tests === 1 ? 'failed' : 'passed' };
        return route.fulfill({
          json: {
            ...row,
            test: { ok: tests > 1, error: tests === 1 ? 'redacted test failure' : null },
          },
        });
      }
      if (path.endsWith('/activate')) {
        activations++;
        if (activations === 1) return route.fulfill({ json: { ...row, status: 'draft' } });
        row = { ...row, status: 'active' };
      }
      if (path.endsWith('/disable'))
        return route.fulfill({
          status: 409,
          json: { error: 'CONFLICT:STATE', message: 'Recovery required' },
        });
      if (path.endsWith('/rollback')) {
        rollbacks++;
        if (rollbacks === 1) return route.fulfill({ json: { ...row, status: 'active' } });
        row = { ...row, id: 'rollback-version', status: 'draft', lastTestStatus: 'pending' };
      }
      return route.fulfill({ json: row });
    });
    await press(page.getByRole('tab', { name: 'SMS.ir', exact: true }));
    await openDraft(page);
    const panel = page.getByRole('main');
    const backToDetail = panel.getByRole('link', {
      name: providerText('admin.providers.backToDetail', locale),
    });
    const previewLink = panel.getByRole('link', { name: text('preview'), exact: true });
    await expect(panel.getByRole('button', { name: text('activate'), exact: true })).toBeDisabled();
    await press(previewLink);
    await expect(page).toHaveURL(/\/admin\/providers\/sms\/sms-draft\/test$/);
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'invoice.created', locale);
    const preview = page.locator('section[aria-labelledby="sms-preview-title"]');
    await expect(
      panel.getByRole('button', { name: text('retryVariables'), exact: true })
    ).toHaveCount(0);
    await expect(panel.getByRole('button', { name: text('retryEvents'), exact: true })).toHaveCount(
      0
    );
    await expect(page.locator('#sms-test-event')).toHaveAccessibleDescription(/invoice\.created/);
    await expect(preview).toContainText(
      text('testNotice').replace('{count}', new Intl.NumberFormat(locale).format(2))
    );
    const samples = preview.locator('details').filter({ hasText: text('testMappingSamples') });
    const sampleToggle = samples.locator('summary');
    await expect(samples).not.toHaveAttribute('open');
    await expect(preview.getByLabel(text('testRecipient'), { exact: true })).toBeVisible();
    await press(sampleToggle);
    await expect(preview.getByRole('heading', { level: 3 }).first()).toContainText(
      locale === 'fa' ? 'ایجاد صورتحساب' : 'Invoice created'
    );
    const orderedTests = preview.getByRole('list', { name: text('testMappingSamples') });
    await expect(orderedTests.getByRole('listitem').first()).toContainText('INVOICE_CODE');
    await expect(orderedTests.getByRole('listitem').nth(1)).toContainText('test-code');
    await press(sampleToggle);
    const sendTest = preview.getByRole('button', { name: text('test'), exact: true });
    const recipient = preview.getByLabel(text('testRecipient'), { exact: true });
    await expect(sendTest).toBeDisabled();
    await expect(recipient).toHaveAccessibleDescription(/\+989XXXXXXXXX/);
    await recipient.fill(locale === 'fa' ? '+۹۸٩١۲' : '+98912');
    await recipient.press('Tab');
    await expect(recipient).toHaveAttribute('aria-invalid', 'true');
    await expect(sendTest).toBeDisabled();
    const enteredRecipient = locale === 'fa' ? '+۹۸٩١۲١۲۳۴۵٦۷' : '+989121234567';
    await recipient.fill(enteredRecipient);
    await expect(recipient).not.toHaveAttribute('aria-invalid', 'true');
    await expect(recipient).toHaveValue(enteredRecipient);
    await recipient.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('+989121234567');
    await expect(dialog).toContainText(smsProviderEventLabel('invoice.created', locale));
    await startProviderOtp(page, locale, isMobile);
    await dialog.locator('input[autocomplete=one-time-code]').fill('000000');
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect(tests).toBe(0);
    await dialog.locator('input[autocomplete=one-time-code]').fill('123456');
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog).toHaveCount(0);
    await expect(preview.getByRole('alert')).toContainText(text('failed'));
    await press(backToDetail);
    await expect(panel.getByRole('button', { name: text('activate'), exact: true })).toBeDisabled();
    await press(previewLink);
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'invoice.created', locale);
    await preview.getByLabel(text('testRecipient'), { exact: true }).fill('+989121234567');
    await press(preview.getByRole('button', { name: text('test'), exact: true }));
    const outcome = preview.getByRole('status').filter({ hasText: text('passed') });
    await expect(outcome).toHaveText(text('passed'));
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'auth.otp', locale);
    await expect(outcome).toHaveCount(0);
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'invoice.created', locale);
    await expect(outcome).toBeVisible();
    await recipient.fill('+989121234568');
    await expect(outcome).toHaveCount(0);
    expect(tests).toBe(2);
    await press(backToDetail);
    const activate = panel.getByRole('button', { name: text('activate'), exact: true });
    const refresh = panel.getByRole('button', { name: text('refresh'), exact: true });
    const reviewed = panel.getByRole('button', { name: providerFormText('reviewChange', locale) });
    await press(activate);
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(activate).toBeDisabled();
    await expect(reviewed).toBeDisabled();
    await press(refresh);
    await expect(reviewed).toBeEnabled();
    expect(activations).toBe(1);
    await press(reviewed);
    await press(activate);
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog).toHaveCount(0);
    await press(panel.getByRole('button', { name: text('disable'), exact: true }));
    const disable = dialog.locator('button[type=submit]');
    await expect(disable).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await press(disable);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await page.keyboard.press('Escape');
    row = { ...row, status: 'superseded' };
    await press(refresh);
    await press(panel.getByRole('button', { name: text('rollback'), exact: true }));
    await expect(dialog).toContainText(text('rollbackNotice'));
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(reviewed).toBeDisabled();
    await press(refresh);
    await expect(reviewed).toBeEnabled();
    expect(rollbacks).toBe(1);
    await press(reviewed);
    await press(panel.getByRole('button', { name: text('rollback'), exact: true }));
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole('status').filter({ hasText: text('restoredDraft') })).toHaveText(
      text('restoredDraft')
    );
    await expect(activate).toBeDisabled();
    expect(tests).toBe(2);
    expect(activations).toBe(2);
    expect(rollbacks).toBe(2);
    await press(previewLink);
    await pickSmsEvent(page, page.locator('#sms-test-event'), 'invoice.created', locale);
    await expect(preview.getByLabel(text('testRecipient'), { exact: true })).toHaveValue('');
    await preview.getByLabel(text('testRecipient'), { exact: true }).fill('+989121234567');
    await press(preview.getByRole('button', { name: text('test'), exact: true }));
    await expect(panel.getByRole('status').filter({ hasText: text('passed') })).toBeVisible();
    await press(backToDetail);
    await expect(activate).toBeEnabled();
    await press(activate);
    await press(dialog.locator('button[type=submit]'));
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole('button', { name: text('disable'), exact: true })).toBeVisible();
    expect(tests).toBe(3);
    expect(activations).toBe(3);
  });

  test(`SMS editor supports mobile, direction and accessible controls (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale, baseURL!);
    await page.route('**/api/admin/sms-providers', (route) =>
      route.fulfill({ json: [provider()] })
    );
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    await openDraft(page);
    const panel = page.getByRole('main').locator('section[dir]');
    await panel.getByRole('link', { name: text('edit'), exact: true }).click();
    expect(await panel.evaluate((el) => getComputedStyle(el).direction)).toBe(
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    for (const dark of [false, true]) {
      await page.evaluate(async (value) => {
        document.documentElement.classList.toggle('dark', value);
        await Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
            .map((animation) => animation.finished.catch(() => {}))
        );
      }, dark);
      await expect
        .poll(() =>
          panel.evaluate(
            (element) =>
              getComputedStyle(element.querySelector('#sms-label')!).color ===
              getComputedStyle(element).color
          )
        )
        .toBe(true);
      const result = await new AxeBuilder({ page })
        .include('main')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(result.violations).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`SMS variable suggestions follow locale and recover without losing private draft (${locale})`, async ({
    page,
    baseURL,
  }) => {
    const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
    await shell(page, locale, baseURL!);
    let failed = false,
      withdrawn = false,
      denied = false,
      reads = 0,
      lists = 0;
    await page.route('**/api/admin/sms-providers', (route) => {
      lists++;
      return route.fulfill({ json: [provider()] });
    });
    await page.route('**/api/admin/sms-providers/template-variable-choices', (route) => {
      reads++;
      return route.fulfill({
        status: denied ? 403 : failed ? 503 : 200,
        json: [
          {
            eventKey: 'auth.otp',
            locale: 'en',
            variables: withdrawn ? ['englishOnly'] : ['code', 'englishOnly'],
          },
          {
            eventKey: 'auth.otp',
            locale: 'fa',
            variables: withdrawn ? ['persianOnly'] : ['code', 'persianOnly'],
          },
        ],
      });
    });
    await page.getByRole('tab', { name: 'SMS.ir', exact: true }).click();
    await openDraft(page);
    await page.getByRole('link', { name: text('edit'), exact: true }).click();
    const variable = page.getByRole('combobox', { name: `${text('variable')} 1.1`, exact: true });
    const language = page.getByRole('combobox', { name: `${text('language')} 1`, exact: true });
    const options = async () =>
      page
        .locator(`datalist[id="${await variable.getAttribute('list')}"] option`)
        .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value));
    expect(await options()).toEqual(['code']);
    await language.selectOption('en');
    expect(await options()).toEqual(['code', 'englishOnly']);
    await language.selectOption('fa');
    expect(await options()).toEqual(['code', 'persianOnly']);
    await variable.focus();
    await expect(variable).toBeFocused();
    await variable.fill('persianOnly');
    await page.locator('#sms-key').fill('synthetic-private-draft');
    failed = true;
    await page.getByRole('button', { name: text('retryVariables'), exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: text('variablesFailed') })
    ).toBeVisible();
    await expect(variable).toHaveValue('persianOnly');
    expect(await options()).toEqual(['code', 'persianOnly']);
    failed = false;
    withdrawn = true;
    await page.getByRole('button', { name: text('retryVariables'), exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: text('variablesFailed') })).toHaveCount(
      0
    );
    await expect.poll(options).toEqual(['persianOnly']);
    await language.selectOption('all');
    expect(await options()).toEqual([]);
    await expect(variable).toHaveValue('persianOnly');
    await expect(page.locator('#sms-key')).toHaveValue('synthetic-private-draft');
    expect(lists).toBe(1);
    expect(reads).toBe(3);
    await variable.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: test.info().outputPath(`sms-variable-${locale}.png`),
      fullPage: true,
    });
    denied = true;
    await page.getByRole('button', { name: text('retryVariables'), exact: true }).click();
    await expect(page.locator('#sms-key')).toHaveCount(0);
    await expect(
      page.getByRole('combobox', { name: `${text('variable')} 1.1`, exact: true })
    ).toHaveCount(0);
    await expect(page.locator('datalist')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('sms-draft');
  });
}
