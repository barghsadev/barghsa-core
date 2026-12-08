import {
  expectManualRecordDateTime,
  fillManualRecordDateTime,
  manualRecordDateTime,
  selectRecordDateTime,
} from './record-date-time-fixture';
import AxeBuilder from '@axe-core/playwright';
import { ErrorCodes } from '@barghsa/shared/errors';
import { tWorkspace as workspaceText } from '@barghsa/i18n/workspace-admin';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { accountTimeInputText } from '@barghsa/i18n/account-time-input';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { test, expect } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';

const invoiceId = '11111111-1111-7111-8111-111111111111';
const otherId = '22222222-2222-7222-8222-222222222222';
const initial = {
  invoiceId,
  state: 'Unpaid',
  issuedAt: '2026-09-01T10:00:00.000Z',
  payableFrom: '2026-09-01T10:00:00.000Z',
  dueAt: '2026-09-12T10:00:00.000Z',
  canOverride: true,
  dueAtOverride: null,
};

for (const locale of ['en', 'fa'] as const) {
  test(`deadline editor preserves the date and explanation when staying (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await crmShell(page, locale);
    const base = `/admin/invoices/${invoiceId}`;
    const search = '?state=Unpaid';
    const editor = `${base}/deadline${search}`;
    let writes = 0;
    await page.route(`**/api${base}/due-at`, (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: initial });
      writes++;
      return route.fulfill({ status: 409 });
    });
    await page.route(`**/api/admin/invoices/ledger/${invoiceId}`, (route) =>
      route.fulfill({
        json: {
          ...initial,
          profileId: otherId,
          type: 'manual',
          totalAmount: '1650000',
          paidAmount: '0',
          refundedAmount: '0',
          createdAt: initial.issuedAt,
          lines: [],
          activity: { payments: [], bankReceipts: [], refunds: [] },
        },
      })
    );
    await page.goto(editor);
    const panel = page.locator('#invoice-deadline-panel');
    const cancel = panel.getByRole('link', {
      name: confirmationText('cancel', locale),
      exact: true,
    });
    const back = page.getByRole('main').getByRole('link', {
      name: adminText('admin.invoices.ledger.backToInvoice', locale),
      exact: true,
    });
    const field = panel.locator('#override-reason');
    const dialog = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const stay = dialog.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });

    await expect(cancel).toHaveAttribute('href', base + search);
    await page.locator('#due-at-time').fill('');
    await back.click();
    await expect(stay).toBeFocused();
    await stay.press('Enter');
    await expect(page.locator('#due-at-time')).toHaveValue('');
    await page.locator('#due-at-time').fill('13:30');
    await cancel.click();
    await expect(page).toHaveURL(base + search);
    await expect(panel).toHaveCount(0);
    await expect(dialog).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(editor);
    await fillManualRecordDateTime(page, 'due-at', '2026-09-25T12:30');
    const reason =
      locale === 'fa' ? 'تمدید مهلت پرداخت طبق توافق' : 'Extend the payment window as agreed.';
    await field.fill(reason);
    await expect(cancel).toBeInViewport();
    await cancel.click();
    await expect(stay).toBeFocused();
    await stay.click();
    await expect(field).toHaveValue(reason);
    await expectManualRecordDateTime(page, 'due-at', '2026-09-25T12:30');
    await cancel.click();
    await dialog
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL(base + search);
    await expect(panel).toHaveCount(0);
    await page.goBack();
    await expect(field).toHaveValue('');
    await manualRecordDateTime(page, 'due-at');
    await expectManualRecordDateTime(page, 'due-at', '2026-09-12T13:30');
    expect(writes).toBe(0);
  });
}

for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true])
    test(`deadline change retains its target through step-up (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      const fa = locale === 'fa';
      await page.addInitScript((locale) => {
        localStorage.setItem('barghsa.locale', locale);
        const apply = () => {
          document.documentElement.lang = locale;
          document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
        };
        if (document.documentElement) apply();
        new MutationObserver(apply).observe(document, { childList: true });
      }, locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: { isStaff: true, operatingContext: 'staff', canSwitchContext: true },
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
          },
        })
      );
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      await page.route('**/api/admin/config/invoice-reminder-offsets', (route) =>
        route.fulfill({ json: [] })
      );
      const attempts: Array<{ dueAt: string; reason: string }> = [];
      await page.route(`**/api/admin/invoices/${invoiceId}/due-at`, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: initial });
        expect(route.request().headers()['x-csrf-token']).toBe('deadline-csrf');
        const body = route.request().postDataJSON() as { dueAt: string; reason: string };
        attempts.push(body);
        if (attempts.length === 1)
          return route.fulfill({
            status: 403,
            json: { error: { code: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code } },
          });
        return route.fulfill({
          json: {
            ...initial,
            dueAt: body.dueAt,
            dueAtOverride: { dueAt: body.dueAt, reason: body.reason, customerVisible: true },
          },
        });
      });
      await page.route('**/api/auth/step-up', (route) => {
        expect(route.request().headers()['x-csrf-token']).toBe('deadline-csrf');
        return route.fulfill({ json: { success: true } });
      });
      await page.goto(`/admin/invoices/${invoiceId}/deadline`);
      await page.locator('html').evaluate((element, language) => {
        element.lang = language;
        element.dir = language === 'fa' ? 'rtl' : 'ltr';
      }, locale);
      await page
        .context()
        .addCookies([
          { name: 'barghsa_csrf', value: 'deadline-csrf', url: new URL(page.url()).origin },
        ]);
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*dark)/);
      const panel = page.locator('#invoice-deadline-panel');
      const timeField = panel.locator('#due-at-time');
      const preview = panel.locator('#due-at-preview time');
      const newDeadline = '2026-09-25T09:00:00.000Z';
      await expect(timeField).toHaveValue('13:30');
      await expect(preview).toHaveCount(0);
      await selectRecordDateTime(page, 'due-at', '2026-09-25T12:30', locale);
      await expect(preview).toHaveAttribute('datetime', newDeadline);
      const localDeadline = await page.evaluate(
        ({ locale, newDeadline }) =>
          new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: 'Asia/Tehran',
          }).format(new Date(newDeadline)),
        { locale, newDeadline }
      );
      await expect(preview).toHaveText(localDeadline);
      await timeField.fill('');
      await expect(preview).toHaveCount(0);
      const dateField = await manualRecordDateTime(page, 'due-at');
      await expect(dateField).toBeFocused();
      await expectManualRecordDateTime(page, 'due-at', '2026-09-25T');
      await timeField.fill('12:30');
      await expectManualRecordDateTime(page, 'due-at', '2026-09-25T12:30');
      await expect(preview).toHaveAttribute('datetime', newDeadline);
      await dateField.fill('');
      await page.locator('button[aria-controls="date-time-entry-due-at"]').click();
      await expect(timeField).toHaveValue('12:30');
      await manualRecordDateTime(page, 'due-at');
      await expectManualRecordDateTime(page, 'due-at', 'T12:30');
      await expect(preview).toHaveCount(0);
      await fillManualRecordDateTime(page, 'due-at', '2026-08-31T12:30');
      await expect(preview).toHaveCount(0);
      await fillManualRecordDateTime(page, 'due-at', '2026-09-25T12:30');
      const reason = fa ? 'تمدید مهلت به درخواست مشتری' : 'Customer requested more time';
      const reasonField = panel.locator('#override-reason');
      await reasonField.fill(reason);
      await expect(reasonField).toHaveAccessibleDescription(
        `${workspaceText('admin.invoices.reasonHint', locale)} ${workspaceText('admin.invoices.deadlineReasonExample', locale)}`
      );
      expect(
        (await new AxeBuilder({ page }).include('#invoice-deadline-panel').analyze()).violations
      ).toEqual([]);
      const submit = panel.getByRole('button', {
        name: fa ? 'اعمال تغییر سررسید' : 'Apply due-date override',
        exact: true,
      });
      await reasonField.fill('');
      const pastedReason = `${'x'.repeat(1998)} INV-0417`;
      await page.keyboard.insertText(pastedReason);
      await expect(reasonField).toHaveValue(pastedReason);
      await expect(reasonField).toHaveAttribute('aria-invalid', 'true');
      await expect(reasonField).toHaveAccessibleDescription(
        `${workspaceText('admin.invoices.reasonHint', locale)} ${workspaceText('admin.invoices.deadlineReasonExample', locale)} ${workspaceText('admin.invoices.deadlineReasonTooLong', locale)}`
      );
      await submit.click();
      await expect(reasonField).toBeFocused();
      expect(attempts).toEqual([]);
      await reasonField.fill(reason);
      await timeField.fill('');
      await submit.click();
      await expect(timeField).toBeFocused();
      await expect(timeField).toHaveAttribute('aria-invalid', 'true');
      await expect(dateField).not.toHaveAttribute('aria-invalid', 'true');
      const incomplete = panel.getByText(accountTimeInputText('complete', locale), { exact: true });
      await expect(incomplete).toBeVisible();
      await expectManualRecordDateTime(page, 'due-at', '2026-09-25T');
      expect(attempts).toEqual([]);

      await timeField.fill('12:30');
      await dateField.fill('');
      await submit.click();
      await expect(dateField).toBeFocused();
      await expect(dateField).toHaveAttribute('aria-invalid', 'true');
      await expect(timeField).not.toHaveAttribute('aria-invalid', 'true');
      await expect(incomplete).toBeVisible();
      await expectManualRecordDateTime(page, 'due-at', 'T12:30');
      expect(attempts).toEqual([]);
      await fillManualRecordDateTime(page, 'due-at', '2026-09-25T12:30');
      await submit.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(
        panel.getByRole('button', {
          name: fa ? 'بارگذاری' : 'Load',
          exact: true,
          includeHidden: true,
        })
      ).toBeDisabled();
      await expect(panel.locator('#due-at')).toBeDisabled();
      await expect(panel.locator('#override-reason')).toBeDisabled();
      const cancel = panel
        .locator('.record-editor-sticky-actions')
        .getByText(confirmationText('cancel', locale), { exact: true });
      await expect(cancel).toBeDisabled();
      const password = dialog.getByLabel(
        fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password'
      );
      await expect(password).toBeFocused();
      await password.fill('test-only');
      await expect(
        dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      ).toBeEnabled();
      await dialog.evaluate(async (element) => {
        await Promise.all(
          element.getAnimations({ subtree: true }).map((animation) => animation.finished)
        );
      });
      expect(
        (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations
      ).toEqual([]);
      await dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(
        panel.getByText(fa ? 'سررسید با موفقیت تغییر کرد' : 'Due date overridden', { exact: true })
      ).toBeVisible();
      await expect(submit).toBeFocused();
      await expect(preview).toHaveCount(0);
      expect(attempts).toEqual([
        { dueAt: newDeadline, reason },
        { dueAt: newDeadline, reason },
      ]);
      await expect(panel.locator('[data-testid="loaded-invoice-id"]')).toHaveText(invoiceId);
      await cancel.click();
      await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}$`));
      await expect(panel).toHaveCount(0);

      // A mismatched successful lookup cannot expose a form for another invoice.
      await page.route(`**/api/admin/invoices/${otherId}/due-at`, (route) =>
        route.fulfill({ json: initial })
      );
      await page.goto(`/admin/invoices/${otherId}/deadline`);
      await expect(panel.getByRole('alert')).toBeVisible();
      await expect(panel.locator('#due-at')).toHaveCount(0);
    });
