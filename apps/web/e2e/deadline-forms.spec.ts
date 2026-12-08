import {
  expectManualRecordDateTime,
  fillManualRecordDateTime,
  manualRecordDateTime,
} from './record-date-time-fixture';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { fullNavigation } from './navigation-fixture';
import { t } from '../../../packages/i18n/src/admin-ui';
import { tDuePeriods } from '../../../packages/i18n/src/invoice-due-periods';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { tWorkspace as staffText } from '@barghsa/i18n/workspace-admin';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { defaultReminderOffsetToggles } from '@barghsa/shared/finance';
import { invoiceToolsText } from '../src/pages/invoice-tools-text';
import { invoiceReference } from '../src/lib/invoice-choice-reference';
const invoiceId = '11111111-1111-4111-8111-111111111111';
const source = {
  invoiceId,
  state: 'Unpaid',
  issuedAt: '2026-09-01T10:00:00.000Z',
  payableFrom: '2026-09-01T10:00:00.000Z',
  dueAt: '2026-09-12T10:00:00.000Z',
  canOverride: true,
  dueAtOverride: null,
};
const periods = ['electricity', 'saving_plan', 'consultation', 'manual'].map((serviceType) => ({
  serviceType,
  defaultDays: 7,
  periodId: null,
  effectiveFrom: null,
  effectiveUntil: null,
}));
async function setup(page: Page, locale: 'fa' | 'en', darkMode: boolean) {
  await page.addInitScript((locale) => localStorage.setItem('barghsa.locale', locale), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        operatingContext: 'staff',
        canSwitchContext: true,
        requiresTosAcceptance: false,
        navigation: fullNavigation('staff'),
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        appTitleFa: 'امور مالی',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode,
        numberStyle: locale === 'fa' ? 'persian' : 'western',
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/admin/config/invoice-due-periods', (route) =>
    route.fulfill({ json: periods })
  );
}

test('invoice tools start with searchable recent invoices and preserve manual entry', async ({
  page,
}) => {
  await setup(page, 'en', false);
  const settings = '/admin/invoices/tools';
  const draftId = '22222222-2222-4222-8222-222222222222';
  const listedId = 'abcdef01-1111-4111-8111-111111111111';
  let reads = 0;
  let status = 503;
  const writes: string[] = [];
  await page.route('**/api/admin/invoices/ledger', (route) => {
    reads++;
    return route.fulfill({
      status,
      json:
        status === 200
          ? {
              items: [
                {
                  invoiceId: listedId,
                  createdAt: source.issuedAt,
                  totalAmount: '14850000',
                  state: 'Unpaid',
                },
              ],
            }
          : {},
    });
  });
  await page.route(`**/api/admin/invoices/${listedId}/due-at`, (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().method());
    return route.fulfill({ json: { ...source, invoiceId: listedId } });
  });
  await page.goto(settings);
  const region = page.getByRole('region', { name: 'Open an invoice', exact: true });
  const manual = region.locator('#tools-invoice-id');
  const action = region.locator('#tools-invoice-action');
  const choices = region.locator('#tools-recent-invoice');
  const browse = region.getByRole('button', { name: 'Choose a recent invoice', exact: true });
  const enter = region.getByRole('button', { name: 'Enter invoice ID', exact: true });
  const retry = region.getByRole('button', { name: 'Try again', exact: true });
  const open = region.getByRole('button', { name: 'Continue', exact: true });

  await expect(manual).toHaveCount(0);
  await expect(region.getByRole('alert')).toHaveText('Recent invoices could not be loaded.');
  await expect(open).toBeDisabled();
  expect(reads).toBe(1);
  await action.selectOption('deadline');
  status = 200;
  await retry.click();
  await expect(choices).toBeFocused();
  await expect(choices).toHaveAccessibleName('Recent invoices');
  await choices.click();
  await choices.fill('14850000');
  await expect(region.locator('button[type=submit]')).toBeDisabled();
  const invoiceOption = page.getByRole('option', { name: /ABCDEF01/ });
  await expect(invoiceOption).toBeVisible();
  await expect(invoiceOption).toHaveAccessibleDescription(/Unpaid/);
  await invoiceOption.click();
  await expect(choices).toHaveValue(/ABCDEF01/);
  await expect(action).toHaveValue('deadline');
  await choices.click();
  await choices.fill('No matching reference');
  await expect(
    page.getByText('No recent invoices match your search.', { exact: true })
  ).toBeVisible();
  await choices.press('Enter');
  await expect(page).toHaveURL(settings);
  await expect(choices).toHaveValue(/ABCDEF01/);
  await expect(action).toHaveValue('deadline');
  await enter.click();
  await expect(manual).toBeFocused();
  await manual.fill(draftId);
  await browse.click();
  await expect(choices).toBeFocused();
  await enter.click();
  await expect(manual).toHaveValue(draftId);
  await expect(action).toHaveValue('deadline');
  await browse.click();
  await expect(choices).toBeFocused();
  await expect(choices).toHaveValue(/ABCDEF01/);
  await open.click();
  await expect(page).toHaveURL(`/admin/invoices/${listedId}/deadline`);
  await expect(page.locator('#invoice-deadline-panel')).toBeVisible();
  expect(reads).toBe(2);
  expect(writes).toEqual([]);

  status = 403;
  await page.goto(settings);
  await expect(region.getByRole('alert')).toHaveText(
    'You do not have permission to view invoices.'
  );
  await expect(choices).toBeDisabled();
  await expect(choices).toHaveAttribute('aria-expanded', 'false');
  await expect(retry).toHaveCount(0);
  await expect(open).toBeDisabled();
  await enter.click();
  await expect(manual).toBeVisible();
});

for (const locale of ['en', 'fa'] as const) {
  test(`invoice tools retain the selection while loading older invoices (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, false);
    const recentId = '01912a81-2000-7000-8000-111111111111';
    const olderId = '01912a81-1000-7000-8000-111111111111';
    const stamp = '2026-09-01T10:00:00.123456Z';
    const item = { createdAt: stamp, totalAmount: '14850000', state: 'Unpaid' };
    const text = (key: Parameters<typeof invoiceToolsText>[0]) => invoiceToolsText(key, locale);
    const calls: URLSearchParams[] = [];
    let olderStatus = 503;
    let deniedRead: Route | undefined;
    await page.route('**/api/admin/invoices/ledger**', (route) => {
      const query = new URL(route.request().url()).searchParams;
      calls.push(query);
      if (!query.size) {
        return route.fulfill({
          json: {
            items: [{ ...item, invoiceId: recentId }],
            nextCursor: { beforeAt: stamp, beforeId: recentId },
          },
        });
      }
      expect(Object.fromEntries(query)).toEqual({ beforeAt: stamp, beforeId: recentId });
      if (olderStatus === 403) {
        deniedRead = route;
        return;
      }
      return route.fulfill({
        status: olderStatus,
        json: { items: [{ ...item, invoiceId: olderId }], nextCursor: null },
      });
    });
    await page.route(`**/api/admin/invoices/${olderId}/due-at`, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({ json: { ...source, invoiceId: olderId } });
    });
    await page.goto('/admin/invoices/tools');
    const picker = page.locator('#tools-recent-invoice');
    const manual = page.locator('#tools-invoice-id');
    const enter = page.getByRole('button', { name: text('enterId'), exact: true });
    const browse = page.getByRole('button', { name: text('browseRecent'), exact: true });
    const loadOlder = page.getByRole('button', { name: text('loadOlder'), exact: true });
    const retry = page.getByRole('button', { name: text('retryRecent'), exact: true });
    const action = page.locator('#tools-invoice-action');
    const open = page.locator('form').filter({ has: action }).locator('button[type=submit]');
    await action.selectOption('deadline');
    await picker.click();
    await page.getByRole('option', { name: /01912A81…111111111111/ }).click();
    await loadOlder.click();
    await expect(
      page.getByRole('alert').filter({ hasText: text('olderUnavailable') })
    ).toBeVisible();
    await expect(retry).toBeFocused();
    await expect(picker).toHaveValue(/01912A81…111111111111/);
    await expect(open).toBeEnabled();

    olderStatus = 200;
    await retry.click();
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue(new RegExp(recentId, 'i'));
    await expect(action).toHaveValue('deadline');
    await picker.click();
    await picker.fill('14850000');
    await expect(page.getByRole('option', { name: new RegExp(recentId, 'i') })).toBeVisible();
    await page.getByRole('option', { name: new RegExp(olderId, 'i') }).click();
    await enter.press('Enter');
    await expect(manual).toBeFocused();
    await expect(picker).toHaveCount(0);
    await browse.press('Enter');
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue(invoiceReference(olderId, true));
    const amount = formatCurrencyIrr(item.totalAmount, locale);
    await expect(page.locator('#tools-recent-invoice-selection')).toContainText(amount);
    await expect(picker).toHaveAccessibleDescription(
      `${staffText('admin.invoices.ledger.amount', locale)} ${amount}`
    );
    await expect(loadOlder).toHaveCount(0);
    await open.click();
    await expect(page).toHaveURL(`/admin/invoices/${olderId}/deadline`);
    await expect(page.getByTestId('loaded-invoice-id')).toHaveText(olderId);
    expect(calls).toHaveLength(3);

    olderStatus = 403;
    await page.goto('/admin/invoices/tools');
    await picker.click();
    await page.getByRole('option', { name: /01912A81…111111111111/ }).click();
    await loadOlder.click();
    await expect.poll(() => !!deniedRead).toBe(true);
    await enter.press('Enter');
    await expect(manual).toBeFocused();
    await deniedRead!.fulfill({ status: 403, json: {} });
    await browse.press('Enter');
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: staffText('admin.invoices.ledger.forbidden', locale) })
    ).toBeVisible();
    await expect(picker).toHaveValue('');
    await expect(picker).toBeDisabled();
    await expect(page.locator('#tools-recent-invoice-selection')).toHaveCount(0);
    await expect(open).toBeDisabled();
  });
}

for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true]) {
    const text = (key: string) => t('admin.invoices.' + key, locale),
      dueText = (key: Parameters<typeof tDuePeriods>[0]) => tDuePeriods(key, locale);
    test(`deadline forms: touched feedback, owned errors and unchanged recovery (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await setup(page, locale, darkMode);
      let readStatus = 200,
        deadlineWrites = 0,
        settingWrites = 0;
      await page.route(`**/api/admin/invoices/${invoiceId}/due-at`, (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({ status: readStatus, json: source });
        deadlineWrites++;
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDATION:INPUT:INVALID',
              fields: ['reason'],
              message: 'private backend text',
            },
          },
        });
      });
      await page.route('**/api/admin/config/invoice-due-periods', (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({ status: readStatus, json: periods });
        settingWrites++;
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDATION:INPUT:INVALID',
              fields: ['defaultDays'],
              message: 'private backend text',
            },
          },
        });
      });
      await page.goto('/admin/invoices/tools');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*dark)/);
      await page.getByRole('button', { name: invoiceToolsText('enterId', locale) }).click();
      const locator = page.locator('form').filter({ has: page.locator('#tools-invoice-id') });
      const lookup = locator.locator('#tools-invoice-id');
      const open = locator.locator('button[type=submit]');
      await lookup.fill('invalid');
      await lookup.blur();
      await expect(lookup).toHaveAttribute('aria-invalid', 'true');
      await open.click();
      await expect(lookup).toBeFocused();
      await locator.locator('select').selectOption('deadline');
      await lookup.fill(invoiceId);
      await open.click();
      await expect(page).toHaveURL(`/admin/invoices/${invoiceId}/deadline`);
      const deadline = page.locator('#invoice-deadline-panel');
      const due = await manualRecordDateTime(page, 'due-at'),
        reason = deadline.locator('#override-reason');
      await expectManualRecordDateTime(page, 'due-at', '2026-09-12T13:30');
      await reason.fill(' raw reason ');
      const submit = deadline.getByRole('button', { name: text('submit'), exact: true });
      await submit.click();
      await expect(due).toBeFocused();
      expect(deadlineWrites).toBe(0);
      await fillManualRecordDateTime(page, 'due-at', '2026-09-20T13:30');
      await submit.click();
      await expect(reason).toBeFocused();
      await expect(reason).toHaveAttribute('aria-invalid', 'true');
      await expect(reason).toHaveValue(' raw reason ');
      await expect(deadline).not.toContainText('private backend text');
      readStatus = 503;
      await deadline.getByRole('button', { name: text('load'), exact: true }).click();
      await expect(deadline.getByText(text('error.load'), { exact: true })).toBeVisible();
      await expect(reason).toHaveValue(' raw reason ');
      await expect(submit).toBeDisabled();
      readStatus = 200;
      await deadline.getByRole('button', { name: text('load'), exact: true }).click();
      await expect(submit).toBeEnabled();
      await expect(reason).toHaveValue(' raw reason ');
      expect(
        (await new AxeBuilder({ page }).include('#invoice-deadline-panel').analyze()).violations
      ).toEqual([]);
      readStatus = 403;
      await deadline.getByRole('button', { name: text('load'), exact: true }).click();
      await expect(reason).toHaveCount(0);
      readStatus = 200;
      await deadline.getByRole('button', { name: text('load'), exact: true }).click();
      await expect(reason).toHaveValue('');
      await page.goto('/admin/invoices/tools/due-periods/electricity');
      const panel = page.locator('#invoice-due-periods'),
        days = panel.locator('#due-period-days');
      await days.fill('0');
      await days.blur();
      await expect(days).toHaveAttribute('aria-invalid', 'true');
      const save = panel.getByRole('button', { name: dueText('save'), exact: true });
      await save.click();
      await expect(days).toBeFocused();
      expect(settingWrites).toBe(0);
      await days.fill(locale === 'fa' ? '۱۴' : '14');
      await save.click();
      await expect(days).toBeFocused();
      await expect(days).toHaveAttribute('aria-invalid', 'true');
      await expect(panel).not.toContainText('private backend text');
      readStatus = 503;
      await panel.getByRole('button', { name: dueText('load'), exact: true }).click();
      await expect(days).toBeDisabled();
      await expect(days).toHaveValue(locale === 'fa' ? '۱۴' : '14');
      readStatus = 200;
      await panel.getByRole('button', { name: dueText('load'), exact: true }).click();
      await expect(save).toBeEnabled();
      await expect(days).toHaveValue(locale === 'fa' ? '۱۴' : '14');
      expect(
        (await new AxeBuilder({ page }).include('#invoice-due-periods').analyze()).violations
      ).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      if (locale === 'fa' && darkMode && test.info().project.name === 'mobile-safari') {
        await panel.scrollIntoViewIfNeeded();
        await page.screenshot({ path: '/tmp/barghsa-deadline-forms-fa-dark-mobile.png' });
      }
      readStatus = 403;
      await panel.getByRole('button', { name: dueText('load'), exact: true }).click();
      await expect(days).toHaveCount(0);
      readStatus = 200;
      await panel.getByRole('button', { name: dueText('load'), exact: true }).click();
      await expect(days).toHaveValue('7');
    });
  }
for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true])
    test(`deadline forms return owned feedback after captured step-up (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await setup(page, locale, darkMode);
      const attempts: Record<string, unknown[]> = { deadline: [], period: [] };
      for (const [kind, path, result, fields] of [
        ['deadline', `/api/admin/invoices/${invoiceId}/due-at`, source, ['reason']],
        ['period', '/api/admin/config/invoice-due-periods', periods, ['defaultDays']],
      ] as const)
        await page.route('**' + path, (route) => {
          if (route.request().method() === 'GET') return route.fulfill({ json: result });
          attempts[kind]!.push(route.request().postDataJSON());
          return route.fulfill(
            attempts[kind]!.length === 1
              ? { status: 403, json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } } }
              : {
                  status: 400,
                  json: {
                    error: {
                      code: 'VALIDATION:INPUT:INVALID',
                      fields,
                      message: 'private backend text',
                    },
                  },
                }
          );
        });
      await page.route('**/api/auth/step-up', (route) =>
        route.fulfill({ json: { success: true } })
      );
      await page.goto(`/admin/invoices/${invoiceId}/deadline`);
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*dark)/);
      const deadline = page.locator('#invoice-deadline-panel');
      await fillManualRecordDateTime(page, 'due-at', '2026-09-20T13:30');
      await deadline.locator('#override-reason').fill(' raw reason ');
      await deadline
        .getByRole('button', { name: t('admin.invoices.submit', locale), exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.locator('#team-step-up-password').fill('test-only');
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(deadline.locator('#override-reason')).toBeFocused();
      await expect(deadline.locator('#override-reason')).toHaveValue(' raw reason ');
      expect(attempts.deadline).toEqual([
        { dueAt: '2026-09-20T10:00:00.000Z', reason: 'raw reason' },
        { dueAt: '2026-09-20T10:00:00.000Z', reason: 'raw reason' },
      ]);
      await page.goto('/admin/invoices/tools/due-periods/electricity');
      const panel = page.locator('#invoice-due-periods');
      await panel.locator('#due-period-days').fill(locale === 'fa' ? '۱۴' : '14');
      await panel.getByRole('button', { name: tDuePeriods('save', locale), exact: true }).click();
      await expect(dialog).toBeVisible();
      await dialog.locator('#team-step-up-password').fill('test-only');
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(panel.locator('#due-period-days')).toBeFocused();
      await expect(panel.locator('#due-period-days')).toHaveValue(locale === 'fa' ? '۱۴' : '14');
      expect(attempts.period).toEqual([
        { serviceType: 'electricity', defaultDays: 14, expectedPeriodId: null },
        { serviceType: 'electricity', defaultDays: 14, expectedPeriodId: null },
      ]);
      await expect(page.locator('body')).not.toContainText('private backend text');
    });
for (const locale of ['fa', 'en'] as const)
  test(`default due period requires an authoritative reload after a stalled save (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, false);
    await page.clock.install();
    const protectedSave = locale === 'fa';
    const commands: unknown[] = [];
    let unavailable = false;
    let saved = false;
    await page.route('**/api/admin/config/invoice-due-periods', (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({
          status: unavailable ? 503 : 200,
          json: saved
            ? periods.map((period) =>
                period.serviceType === 'electricity'
                  ? {
                      ...period,
                      defaultDays: 14,
                      periodId: invoiceId,
                      effectiveFrom: source.issuedAt,
                    }
                  : period
              )
            : periods,
        });
      commands.push(route.request().postDataJSON());
      if (protectedSave && commands.length === 1)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      saved = true;
    });
    await page.route('**/api/auth/step-up', (route) => route.fulfill({ json: { success: true } }));
    await page.goto('/admin/invoices/tools/due-periods/electricity');
    const back = page
      .locator('#main-content')
      .getByText(staffText('admin.invoices.tools.duePeriods', locale), { exact: true });
    const panel = page.locator('#invoice-due-periods');
    const days = panel.locator('#due-period-days');
    const raw = protectedSave ? '۱۴' : '14';
    await days.fill(raw);
    await panel.getByRole('button', { name: tDuePeriods('save', locale), exact: true }).click();
    const dialog = page.getByRole('dialog');
    if (protectedSave) {
      await dialog.locator('#team-step-up-password').fill('test-only');
      await dialog.getByRole('button', { name: 'تأیید', exact: true }).click();
    }
    await expect.poll(() => saved).toBe(true);
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await page.clock.fastForward(15_001);
    await expect(panel.getByText(tDuePeriods('error', locale), { exact: true })).toBeVisible();
    if (protectedSave) {
      await expect(dialog.locator('button[type=submit]')).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
    await expect(back).not.toHaveAttribute('aria-disabled', 'true');
    await expect(days).toBeDisabled();
    await expect(days).toHaveValue(raw);
    const reload = panel.getByRole('button', { name: tDuePeriods('load', locale), exact: true });
    unavailable = true;
    await reload.click();
    await expect(panel.getByText(tDuePeriods('error', locale), { exact: true })).toBeVisible();
    await expect(days).toBeDisabled();
    unavailable = false;
    await reload.click();
    await expect(days).toBeEnabled();
    await expect(days).toHaveValue('14');
    await expect(panel.getByText(tDuePeriods('saved', locale), { exact: true })).toHaveCount(0);
    expect(commands).toEqual(
      Array(protectedSave ? 2 : 1).fill({
        serviceType: 'electricity',
        defaultDays: 14,
        expectedPeriodId: null,
      })
    );
  });

test('invoice deadline keeps the edit locked until the selected invoice is reloaded', async ({
  page,
}) => {
  const locale = 'en';
  await setup(page, locale, false);
  const commands: unknown[] = [];
  let readFailed = false;
  await page.route(`**/api/admin/invoices/${invoiceId}/due-at`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        status: readFailed ? 503 : 200,
        json: commands.length
          ? {
              ...source,
              dueAt: '2026-09-20T10:00:00.000Z',
              dueAtOverride: { reason: 'New deadline' },
            }
          : source,
      });
    commands.push(route.request().postDataJSON());
  });
  await page.goto(`/admin/invoices/${invoiceId}/deadline`);
  const panel = page.locator('#invoice-deadline-panel');
  const load = panel.getByRole('button', { name: t('admin.invoices.load', locale), exact: true });
  const save = panel.getByRole('button', { name: t('admin.invoices.submit', locale), exact: true });
  const reason = panel.locator('#override-reason');
  await fillManualRecordDateTime(page, 'due-at', '2026-09-20T13:30');
  await reason.fill(' New deadline ');
  await save.click();
  await expect.poll(() => commands.length).toBe(1);
  await expect(
    panel.getByText(confirmationText('unconfirmed', locale), { exact: true })
  ).toBeVisible({ timeout: 20_000 });
  await expect(save).toBeDisabled();
  await expect(reason).toHaveValue(' New deadline ');
  readFailed = true;
  await load.click();
  await expect(
    panel.getByText(t('admin.invoices.error.load', locale), { exact: true })
  ).toBeVisible();
  await expect(save).toBeDisabled();
  readFailed = false;
  await load.click();
  await expect(reason).toBeEnabled();
  await expect(reason).toHaveValue('');
  await expect(panel.getByText('New deadline', { exact: true })).toBeVisible();
  await manualRecordDateTime(page, 'due-at');
  await expectManualRecordDateTime(page, 'due-at', '2026-09-20T13:30');
  await expect(panel.getByText(t('admin.invoices.saved', locale), { exact: true })).toHaveCount(0);
  expect(commands).toEqual([{ dueAt: '2026-09-20T10:00:00.000Z', reason: 'New deadline' }]);
});

test('reminder recovery waits for overlapping writes and rejects a partial matrix', async ({
  page,
}) => {
  const locale = 'fa';
  await setup(page, locale, false);
  await page.clock.install();
  const commands: { serviceType: string; offset: number; enabled: boolean }[] = [];
  let readMode: 'initial' | 'partial' | 'complete' = 'initial';
  let acknowledgeSibling!: () => void;
  const sibling = new Promise<void>((resolve) => {
    acknowledgeSibling = resolve;
  });
  const initial = defaultReminderOffsetToggles();
  const matrix = initial.map((row) =>
    row.serviceType === 'electricity' && (row.offset === -7 || row.offset === 0)
      ? { ...row, enabled: false }
      : row
  );
  await page.route('**/api/admin/config/invoice-reminder-offsets', async (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: readMode === 'initial' ? initial : readMode === 'partial' ? [] : matrix,
      });
    commands.push(route.request().postDataJSON());
    if (commands.length === 2) {
      await sibling;
      return route.fulfill({ json: matrix });
    }
  });
  await page.goto('/admin/invoices/tools/reminders/electricity');
  const back = page
    .locator('#main-content')
    .getByText(staffText('admin.invoices.tools.reminders', locale), { exact: true });
  const first = page.getByTestId('reminder-toggle-electricity--7');
  const second = page.getByTestId('reminder-toggle-electricity-0');
  await first.click();
  await expect.poll(() => commands.length).toBe(1);
  await page.clock.fastForward(5_000);
  await second.click();
  await expect.poll(() => commands.length).toBe(2);
  await page.clock.fastForward(10_001);
  const reload = page.getByRole('button', {
    name: staffText('admin.invoices.reminders.reload', locale),
    exact: true,
  });
  await expect(reload).toBeDisabled();
  await expect(back).toHaveAttribute('aria-disabled', 'true');
  await expect(first).toBeChecked();
  await expect(second).not.toBeChecked();
  acknowledgeSibling();
  await expect(reload).toBeEnabled();
  await expect(back).not.toHaveAttribute('aria-disabled', 'true');
  await expect(second).not.toBeChecked();
  readMode = 'partial';
  await reload.click();
  await expect(
    page.getByText(staffText('admin.invoices.reminders.loadFailed', locale), { exact: true })
  ).toBeVisible();
  await expect(first).toBeDisabled();
  readMode = 'complete';
  await reload.click();
  await expect(first).toBeEnabled();
  await expect(first).not.toBeChecked();
  await expect(second).not.toBeChecked();
  expect(commands).toEqual([
    { serviceType: 'electricity', offset: -7, enabled: false },
    { serviceType: 'electricity', offset: 0, enabled: false },
  ]);
});

for (const locale of ['fa', 'en'] as const) {
  test(`reminder verification keeps focus, touch targets and password feedback accessible (${locale})`, async ({
    page,
  }, info) => {
    await setup(page, locale, locale === 'fa');
    const word = (key: string) => staffText(`admin.invoices.reminders.stepUp.${key}`, locale);
    const commands: unknown[] = [];
    const serviceType = locale === 'fa' ? 'electricity' : 'consultation';
    let verifications = 0;
    let needsVerification = true;
    let toggles = defaultReminderOffsetToggles();
    await page.route('**/api/admin/config/invoice-reminder-offsets', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: toggles });
      commands.push(route.request().postDataJSON());
      if (needsVerification)
        return route.fulfill({
          status: 403,
          json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } },
        });
      toggles = toggles.map((entry) =>
        entry.serviceType === serviceType && entry.offset === -7
          ? { ...entry, enabled: false }
          : entry
      );
      return route.fulfill({ json: toggles });
    });
    await page.route('**/api/auth/step-up', (route) => {
      verifications++;
      return route.fulfill({
        status: 422,
        json: { error: { code: 'AUTH:LOGIN_INVALID_CREDENTIALS' } },
      });
    });
    const index = '/admin/invoices/tools/reminders';
    await page.goto(index);
    const list = page.getByRole('region', {
      name: staffText('admin.invoices.reminders.serviceCol', locale),
    });
    const service = list.locator(`a[href="${index}/${serviceType}"]`);
    const count = (active: number) =>
      staffText('admin.invoices.reminders.activeCount', locale)
        .replace('{count}', active.toLocaleString(locale))
        .replace('{total}', (6).toLocaleString(locale));
    await expect(list.getByRole('link')).toHaveCount(4);
    await expect(service).toContainText(count(6));
    await service.click();
    await expect(page).toHaveURL(new RegExp(`${index}/${serviceType}$`));
    const toggle = page.getByTestId(`reminder-toggle-${serviceType}--7`);
    await expect(toggle).toBeChecked();
    const schedule = page.getByRole('region', {
      name: staffText('admin.invoices.reminders.schedule', locale),
    });
    const before = schedule.getByRole('region', {
      name: staffText('admin.invoices.reminders.group.before', locale),
    });
    const dueAndOverdue = schedule.getByRole('region', {
      name: staffText('admin.invoices.reminders.group.dueAndOverdue', locale),
    });
    await expect(before.getByRole('switch')).toHaveCount(3);
    await expect(before.getByTestId(`reminder-toggle-${serviceType}--7`)).toBeChecked();
    await expect(dueAndOverdue.getByRole('switch')).toHaveCount(3);
    await expect(dueAndOverdue.getByTestId(`reminder-toggle-${serviceType}-0`)).toBeChecked();
    expect(await schedule.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await toggle.focus();
    await toggle.press('Space');
    const dialog = page.getByRole('dialog', { name: word('title'), exact: true });
    const password = dialog.getByLabel(word('passwordLabel'), { exact: true });
    const cancel = dialog.getByRole('button', { name: word('cancel'), exact: true });
    const submit = dialog.getByRole('button', { name: word('submit'), exact: true });
    await expect(password).toBeFocused();
    await expect(password).toHaveAttribute('aria-required', 'true');
    await expect(submit).toBeDisabled();
    await expect(dialog).toHaveAccessibleDescription(word('description'));
    await expect(dialog.getByRole('list')).toContainText(
      staffText('admin.invoices.reminders.offset.m7', locale)
    );
    const comparison = dialog.locator('dl > div');
    await expect(
      comparison.filter({ hasText: staffText('admin.settings.current', locale) }).locator('dd')
    ).toHaveText(staffText('admin.invoices.reminders.enabled', locale));
    await expect(comparison.filter({ hasText: word('requested') }).locator('dd')).toHaveText(
      staffText('admin.invoices.reminders.disabled', locale)
    );
    for (const control of [password, cancel, submit]) {
      const { width, height } = await control.evaluate((node: HTMLElement) => ({
        width: node.offsetWidth,
        height: node.offsetHeight,
      }));
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
    }
    await password.press('Shift+Tab');
    await expect(cancel).toBeFocused();
    await cancel.press('Tab');
    await expect(password).toBeFocused();
    expect(
      (await new AxeBuilder({ page }).include('[data-testid="reminder-step-up-dialog"]').analyze())
        .violations
    ).toEqual([]);
    if (locale === 'fa' && info.project.name === 'mobile-safari')
      await dialog
        .locator('form')
        .screenshot({ path: info.outputPath('reminder-verification.png') });
    await password.fill('invalid-fixture-password');
    await password.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(word('failed'));
    await expect(password).toHaveAccessibleDescription(word('failed'));
    await password.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeFocused();
    expect(verifications).toBe(1);
    expect(commands).toEqual([{ serviceType, offset: -7, enabled: false }]);
    needsVerification = false;
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(schedule.getByRole('status')).not.toBeEmpty();
    await page.locator(`main header a[href="${index}"]`).click();
    await expect(service).toContainText(count(5));
    await service.click();
    await expect(toggle).not.toBeChecked();
    expect(commands).toEqual(Array(2).fill({ serviceType, offset: -7, enabled: false }));
  });
}

for (const locale of ['fa', 'en'] as const)
  test(`deadline validators fail safely when their module is unavailable (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, false);
    const manifest = (await productionManifest()) as Record<string, { file: string }>;
    await page.route('**/' + manifest['src/lib/deadline-form-schemas.ts']!.file, (route) =>
      route.abort()
    );
    let writes = 0;
    await page.route(`**/api/admin/invoices/${invoiceId}/due-at`, (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: source });
      writes++;
      return route.fulfill({ json: {} });
    });
    await page.route('**/api/admin/config/invoice-due-periods', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: periods });
      writes++;
      return route.fulfill({ json: [] });
    });
    await page.goto(`/admin/invoices/${invoiceId}/deadline`);
    const deadline = page.locator('#invoice-deadline-panel');
    await fillManualRecordDateTime(page, 'due-at', '2026-09-20T13:30');
    await deadline.locator('#override-reason').fill(' kept reason ');
    await deadline
      .getByRole('button', { name: t('admin.invoices.submit', locale), exact: true })
      .click();
    await expect(
      deadline.getByText(t('admin.invoices.validationUnavailable', locale), { exact: true })
    ).toBeVisible();
    await expect(deadline.locator('#override-reason')).toHaveValue(' kept reason ');
    await page.goto('/admin/invoices/tools/due-periods/electricity');
    const period = page.locator('#invoice-due-periods');
    await period.locator('#due-period-days').fill('14');
    await period.getByRole('button', { name: tDuePeriods('save', locale), exact: true }).click();
    await expect(
      period.getByText(tDuePeriods('validationUnavailable', locale), { exact: true })
    ).toBeVisible();
    await expect(period.locator('#due-period-days')).toHaveValue('14');
    expect(writes).toBe(0);
  });
