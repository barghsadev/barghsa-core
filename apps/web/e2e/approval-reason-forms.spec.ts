import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import { ErrorCodes } from '@barghsa/shared/errors';
import { t } from '@barghsa/i18n/admin-ui';
import { t as appText } from '@barghsa/i18n/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tInvoiceCorrections } from '@barghsa/i18n/invoice-corrections';
import { APPROVAL_REVIEW_REASON_MAX_LENGTH } from '@barghsa/shared/finance';
import { test, expect, type Page } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';

const first = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const second = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const base = '/api/admin/approval-requests';
function request(id = first) {
  return {
    id,
    actionType: 'bank_payment_confirmation',
    amountIrR: '250000',
    initiatorId: 'finance-1',
    initiatorUsername: 'Finance',
    reason: 'Bank evidence reviewed',
    status: 'pending',
    reviewerId: null,
    reviewerUsername: null,
    reviewReason: null,
    details: { entityType: 'wallet_bank_receipt' },
  };
}
async function shell(page: Page, locale: 'en' | 'fa', darkMode: boolean) {
  await crmShell(page, locale);
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        appTitleFa: 'امور مالی',
        slogan: '',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode,
      },
    })
  );
  await page.route('**/api/admin/config/dual-approval-threshold', (route) =>
    route.fulfill({ json: { thresholdIrR: 100000, version: 0 } })
  );
}
for (const locale of ['en', 'fa'] as const) {
  test(`approval rejection keeps its draft within the request and confirms leaving (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await shell(page, locale, locale === 'fa');
    const copy = (key: string) => t(`admin.approvals.${key}`, locale);
    const queue = '/admin/approval-requests';
    const record = `${queue}/${first}`;
    const search = '?page=2';
    const requestRow = { ...request(), details: { ...request().details, receiptId: second } };
    await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
      route.fulfill({ json: [requestRow] })
    );
    await page.route(`**${base}/${first}`, (route) => route.fulfill({ json: requestRow }));
    let writes = 0;
    await page.route(`**${base}/${first}/reject`, (route) => {
      writes++;
      return route.fulfill({ status: 409 });
    });
    await page.goto(`${record}/reject${search}`);
    const main = page.getByRole('main');
    const form = main.locator(`#decision-${first}`);
    const field = form.locator(`#reason-${first}`);
    const reason =
      locale === 'fa'
        ? 'شماره مرجع در رسید ثبت نشده است.'
        : 'The receipt is missing its reference number.';
    const backToDecision = form.getByRole('link', { name: copy('cancelRejection'), exact: true });
    const backToQueue = main.getByRole('link', { name: copy('backToQueue'), exact: true });
    const resume = form.getByRole('link', { name: copy('continueRejection'), exact: true });
    const dialog = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const stay = dialog.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    const discard = dialog.getByRole('button', {
      name: formNavigationText('discardDraft', locale),
      exact: true,
    });
    await field.fill(reason);
    await expect(backToDecision).toBeInViewport();
    await backToDecision.click();
    await expect(page).toHaveURL(record + search);
    await expect(dialog).toHaveCount(0);
    await expect(form.getByRole('status')).toHaveText(copy('rejectionDraftRetained'));

    await backToQueue.click();
    await expect(stay).toBeFocused();
    await stay.press('Enter');
    await expect(dialog).toHaveCount(0);
    await resume.click();
    await expect(field).toHaveValue(reason);
    const related = main.getByRole('link', { name: copy('walletReceipts'), exact: true });
    await expect(related).toHaveAttribute('href', `/admin/wallet-receipts/${second}`);
    await related.click();
    await expect(stay).toBeFocused();
    await stay.click();
    await expect(field).toHaveValue(reason);

    await backToDecision.click();
    await backToQueue.click();
    await discard.click();
    await expect(page).toHaveURL(queue + search);
    await expect(main.getByRole('heading', { name: copy('title'), exact: true })).toBeVisible();
    await expect(
      main.getByRole('link', { name: `${copy('openRequest')} · ${first}`, exact: true })
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(record + search);
    await form.getByRole('link', { name: copy('reject'), exact: true }).click();
    await expect(field).toHaveValue('');
    await backToDecision.click();
    await backToQueue.click();
    await expect(page).toHaveURL(queue + search);
    await expect(dialog).toHaveCount(0);
    expect(writes).toBe(0);
  });
}

for (const linked of [false, true]) {
  for (const locale of ['en', 'fa'] as const) {
    for (const darkMode of [false, true]) {
      test(`approval ${linked ? 'handoff' : 'queue'} rejection retains captured reasons through correction and retries (${locale}, ${darkMode ? 'dark' : 'light'})`, async ({
        page,
      }) => {
        await shell(page, locale, darkMode);
        const approval = linked
          ? {
              ...request(),
              actionType: 'manual_adjustment',
              details: {
                invoiceId: second,
                adjustmentAmount: '-250000',
                invoiceAdjustment: { originalInvoiceId: second },
              },
            }
          : request();
        let resolved = false;
        let recoveryAvailable = true;
        await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
          route.fulfill(
            recoveryAvailable
              ? {
                  json: [
                    resolved ? { ...approval, status: 'rejected' } : approval,
                    request(second),
                  ],
                }
              : { status: 503, json: {} }
          )
        );
        await page.route(`**${base}/${first}`, (route) =>
          route.fulfill(
            recoveryAvailable
              ? { json: resolved ? { ...approval, status: 'rejected' } : approval }
              : { status: 503, json: {} }
          )
        );
        let verified = false;
        let verifications = 0;
        await page.route('**/api/auth/step-up', (route) => {
          verifications++;
          if (verifications === 1) return route.fulfill({ status: 401, json: {} });
          verified = true;
          return route.fulfill({ json: { verified: true } });
        });
        let mode: 'owned' | 'mixed' | 'service' | 'mismatch' | 'success' = 'owned';
        const writes: unknown[] = [];
        await page.route(`**${base}/${first}/reject`, (route) => {
          writes.push(route.request().postDataJSON());
          if (!verified)
            return route.fulfill({
              status: 403,
              json: { error: { code: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code } },
            });
          if (mode === 'owned' || mode === 'mixed')
            return route.fulfill({
              status: 400,
              json: {
                error: {
                  code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
                  fields: mode === 'owned' ? ['reason'] : ['reason', 'reviewerId'],
                },
                message: 'private-approval-diagnostic',
              },
            });
          if (mode === 'service') {
            recoveryAvailable = false;
            return route.fulfill({ status: 503, json: { message: 'private-approval-diagnostic' } });
          }
          if (mode === 'mismatch')
            return route.fulfill({ json: { ...request(second), status: 'rejected' } });
          resolved = true;
          return route.fulfill({
            json: { ...approval, status: 'rejected', reviewReason: 'Evidence mismatch' },
          });
        });
        await page.goto(`/admin/approval-requests${linked ? `?requestId=${first}` : ''}`);
        if (!linked) {
          await page
            .getByRole('link', {
              name: `${t('admin.approvals.openRequest', locale)} · ${first}`,
              exact: true,
            })
            .click();
        }
        await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${first}$`));
        await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
        const region = page.getByRole('region', {
          name: t('admin.approvals.rejectRequest', locale),
          exact: true,
          includeHidden: true,
        });
        const field = page.locator(`#reason-${first}`);
        const companion = page.locator(`#reason-${second}`);
        const form = page.locator(`#decision-${first}`);
        const reject = form.getByRole('button', {
          name: t('admin.approvals.reviewRejection', locale),
          exact: true,
          includeHidden: true,
        });
        const openRejection = page.getByRole('link', {
          name: t('admin.approvals.reject', locale),
          exact: true,
        });
        await expect(field).toHaveCount(0);
        await expect(companion).toHaveCount(0);
        await openRejection.click();
        await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${first}/reject$`));
        await expect(
          page.getByRole('heading', { name: t('admin.approvals.rejectRequest', locale) })
        ).toBeFocused();
        await expect(reject).toBeEnabled();
        await reject.click();
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(region.getByRole('alert')).toHaveText(
          t('admin.approvals.invalidReason', locale)
        );
        expect(writes).toEqual([]);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        const tooLong = 'a'.repeat(APPROVAL_REVIEW_REASON_MAX_LENGTH) + ' retained ending';
        await field.fill(tooLong);
        await expect(field).toHaveValue(tooLong);
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await reject.click();
        await expect(field).toBeFocused();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(writes).toEqual([]);
        const raw = '  Evidence mismatch  ';
        await field.fill(raw);
        const digits = new Intl.NumberFormat(locale);
        await expect(
          form.getByText(
            `${digits.format(raw.length)} / ${digits.format(APPROVAL_REVIEW_REASON_MAX_LENGTH)}`
          )
        ).toBeVisible();
        await expect(field).toHaveAccessibleDescription(
          `${t('admin.approvals.rejectionHelp', locale)} ${t('admin.approvals.rejectExample', locale)}`
        );
        await expect(field).not.toHaveAttribute('aria-invalid', 'true');
        await form
          .getByRole('link', { name: t('admin.approvals.cancelRejection', locale), exact: true })
          .click();
        await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${first}$`));
        await expect(
          page.getByRole('heading', { name: t('admin.approvals.decisionTitle', locale) })
        ).toBeFocused();
        await expect(field).toHaveCount(0);
        await form
          .getByRole('link', { name: t('admin.approvals.continueRejection', locale), exact: true })
          .click();
        await expect(field).toHaveValue(raw);
        await reject.evaluate((node: HTMLButtonElement) => {
          node.click();
          node.click();
        });
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(t('admin.approvals.confirmRejection', locale))).toBeVisible();
        await expect(dialog.getByText(t('admin.approvals.confirm', locale))).toHaveCount(0);
        await expect(dialog.getByText(tInvoiceCorrections('approvalEffect', locale)!)).toHaveCount(
          0
        );
        await expect(dialog.locator('dt').first()).toHaveText(t('admin.approvals.amount', locale));
        await expect(dialog).toContainText(first);
        await expect(dialog).toContainText(raw.trim());
        await expect(field).toBeDisabled();
        await expect(reject).toHaveAttribute('aria-busy', 'true');
        await expect(companion).toHaveCount(0);
        const confirm = () =>
          dialog.getByRole('button', { name: appText('team.confirm', locale), exact: true });
        await expect(confirm()).toBeDisabled();
        await approveRiskConfirmation(page, locale, 'both');
        await confirm().evaluate((node: HTMLButtonElement) => {
          node.click();
          node.click();
        });
        await expect.poll(() => writes.length).toBe(1);
        const password = dialog.getByLabel(appText('team.password', locale));
        await password.fill('Test-password-123!');
        await confirm().click();
        await expect(dialog.getByRole('alert')).toHaveText(appText('team.passwordError', locale));
        expect(writes).toHaveLength(1);
        await password.fill('Test-password-123!');
        await confirm().click();
        await expect(dialog).toHaveCount(0);
        await expect(field).toBeFocused();
        await expect(field).toBeEnabled();
        await expect(field).toHaveValue(raw);
        await expect(companion).toHaveCount(0);
        await expect(region.getByRole('alert')).toHaveText(
          t('admin.approvals.invalidReason', locale)
        );
        expect(await region.getByRole('alert').getAttribute('id')).toBe(
          await field.getAttribute('aria-describedby')
        );
        await expect(region).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
        expect(
          (
            await new AxeBuilder({ page })
              .include('[aria-labelledby="approval-requests-title"]')
              .analyze()
          ).violations
        ).toEqual([]);
        const bounds = await field.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
        if (
          !linked &&
          locale === 'fa' &&
          darkMode &&
          test.info().project.name === 'mobile-safari'
        ) {
          await field.scrollIntoViewIfNeeded();
          await page.screenshot({
            path: test.info().outputPath('approval-rejection-validation-fa-dark-mobile.png'),
          });
        }
        mode = 'mixed';
        await reject.click();
        await expect(dialog).toBeVisible();
        await expect(confirm()).toBeDisabled();
        await approveRiskConfirmation(page, locale, 'both');
        await confirm().click();
        await expect(dialog.getByRole('alert')).toHaveText(appText('team.error', locale));
        await expect(field).toHaveValue(raw);
        await expect(page.getByText('private-approval-diagnostic')).toHaveCount(0);
        mode = 'service';
        await confirm().click();
        await expect.poll(() => writes.length).toBe(4);
        await expect(dialog).toHaveCount(0);
        await expect(
          region.getByText(confirmationText('unconfirmed', locale), { exact: true })
        ).toBeVisible();
        await expect(reject).toBeDisabled();
        await expect(field).toHaveValue(raw);
        recoveryAvailable = true;
        await region
          .getByRole('button', { name: t('admin.approvals.retry', locale), exact: true })
          .click();
        await reject.click();
        await expect(confirm()).toBeDisabled();
        await expect(dialog).toContainText(raw.trim());
        await approveRiskConfirmation(page, locale, 'both');
        mode = 'mismatch';
        await confirm().click();
        await expect.poll(() => writes.length).toBe(5);
        await expect(dialog).toHaveCount(0);
        await expect(
          region.getByText(confirmationText('unconfirmed', locale), { exact: true })
        ).toBeVisible();
        await expect(field).toHaveValue(raw);
        await reject.click();
        await expect(confirm()).toBeDisabled();
        await expect(dialog).toContainText(raw.trim());
        await approveRiskConfirmation(page, locale, 'both');
        mode = 'success';
        await confirm().click();
        await expect(dialog).toHaveCount(0);
        await expect(field).toHaveCount(0);
        await expect(
          region.getByRole('status').filter({ hasText: t('admin.approvals.saved', locale) })
        ).toBeVisible();
        await expect(companion).toHaveCount(0);
        expect(writes).toEqual(Array.from({ length: 6 }, () => ({ reason: raw.trim() })));
        expect(verifications).toBe(2);
        await page.reload();
        await expect(
          region.getByText(t('admin.approvals.rejectionUnavailable', locale))
        ).toBeVisible();
        await expect(field).toHaveCount(0);
        expect(writes).toHaveLength(6);
      });
    }
  }
  for (const status of [401, 403]) {
    test(`approval ${linked ? 'handoff' : 'queue'} denial ${status} clears private drafts before recovery`, async ({
      page,
    }) => {
      await shell(page, 'en', false);
      await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
        route.fulfill({ json: [request(), request(second)] })
      );
      await page.route(`**${base}/${first}`, (route) => route.fulfill({ json: request() }));
      let writes = 0;
      await page.route(`**${base}/${first}/reject`, (route) => {
        writes++;
        return route.fulfill({
          status,
          json: { error: { code: ErrorCodes.AUTHZ_FORBIDDEN.code } },
        });
      });
      await page.goto(`/admin/approval-requests${linked ? `?requestId=${first}` : ''}`);
      if (!linked) {
        await page
          .getByRole('link', {
            name: `${t('admin.approvals.openRequest', 'en')} · ${first}`,
            exact: true,
          })
          .click();
      }
      await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${first}$`));
      const field = page.locator(`#reason-${first}`);
      await page.getByRole('link', { name: 'Reject', exact: true }).click();
      const region = page.getByRole('region', {
        name: t('admin.approvals.rejectRequest', 'en'),
        exact: true,
      });
      const reject = region.getByRole('button', { name: 'Review rejection', exact: true });
      await field.fill('Private reason');
      await expect(page.locator(`#reason-${second}`)).toHaveCount(0);
      await reject.click();
      const confirm = page
        .getByRole('dialog')
        .getByRole('button', { name: 'Confirm', exact: true });
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, 'en', 'both');
      await confirm.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(field).toHaveCount(0);
      await expect(page.getByText('Private reason')).toHaveCount(0);
      await expect(region.getByRole('alert')).toContainText(
        t('admin.approvals.loadForbidden', 'en')
      );
      await region.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(field).toHaveValue('');
      await expect(page.locator(`#reason-${second}`)).toHaveCount(0);
      expect(writes).toBe(1);
    });
  }
}
