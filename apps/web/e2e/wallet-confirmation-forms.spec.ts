import { checkFinancialAcknowledgement, confirmFinancialReview } from './confirmation-fixture';
import { clickOrTap } from './route-presentation';
import AxeBuilder from '@axe-core/playwright';
import { ErrorCodes } from '@barghsa/shared/errors';
import { tWalletReceipts as text } from '@barghsa/i18n/wallet-receipts';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { test, expect, type Page } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { bankReceiptReview } from '../src/test/bank-receipt-review-fixture';
import { invoiceReference } from '../src/lib/invoice-choice-reference';
import {
  enterWalletReceiptInvoiceId,
  openWalletReceiptAction,
} from './wallet-receipt-action-navigation';

const receiptId = 'abcdefab-0000-4000-8000-000000000001';
const invoiceId = 'abcdefab-0000-4000-8000-000000000002';
const profileId = 'abcdefab-0000-4000-8000-000000000003';
const base = '/api/admin/wallet/bank-receipt-top-ups';
function receipt(emergency: boolean) {
  return {
    transactionId: receiptId,
    walletId: profileId,
    amount: '250000',
    currency: 'IRR',
    state: 'Pending',
    paymentDate: '2026-08-15',
    payerReference: 'TRK',
    bankName: null,
    attachmentKey: null,
    attachmentUrl: null,
    customerNote: null,
    submittedAt: '2026-09-01T10:00:00Z',
    canDecide: true,
    staffDecision: null,
    creditTransactionId: null,
    canEmergencyOverride: emergency,
    dualApproval: emergency ? { requestId: receiptId, initiatorId: 'finance-1', invoiceId } : null,
  };
}
async function shell(page: Page, locale: 'en' | 'fa', darkMode: boolean, emergency: boolean) {
  await crmShell(page, locale);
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
        numberStyle: 'locale',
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
  await page.route('**/api/admin/config/wallet-top-up-limit', (route) =>
    route.fulfill({ json: { limitIrR: 2000000, version: 0 } })
  );
  await page.route(`**${base}`, (route) =>
    route.fulfill({ json: { items: [receipt(emergency)], nextCursor: null } })
  );
  await page.route(`**${base}/${receiptId}`, (route) =>
    route.fulfill({ json: receipt(emergency) })
  );
}

for (const locale of ['en', 'fa'] as const)
  test(`wallet retries a stalled allocation review without approving it (${locale})`, async ({
    page,
  }) => {
    await page.clock.install();
    await shell(page, locale, false, false);
    const reviewed: Array<string | null> = [];
    let writes = 0;
    const copy = receiptEditorMessages[locale];
    await page.route('**/api/admin/invoices/ledger?**', (route) =>
      route.fulfill({
        json: {
          items: [
            {
              invoiceId,
              profileId,
              state: 'Unpaid',
              totalAmount: '100000',
              paidAmount: '0',
              createdAt: '2026-09-01T10:00:00Z',
            },
          ],
          nextCursor: null,
        },
      })
    );
    await page.route(`**${base}/${receiptId}/review*`, (route) => {
      const invoice = new URL(route.request().url()).searchParams.get('invoiceId');
      reviewed.push(invoice);
      if (invoice && reviewed.length === 2) return;
      return route.fulfill({ json: bankReceiptReview(receiptId, invoice, profileId) });
    });
    await page.route(`**${base}/${receiptId}/confirm`, (route) => {
      writes++;
      return route.fulfill({ status: 500 });
    });
    await page.goto(`/admin/wallet-receipts/${receiptId}`);
    await openWalletReceiptAction(page, 'reject', clickOrTap);
    await page.locator('#reject-reason').fill('Keep this separate draft');
    await openWalletReceiptAction(page, 'confirm', clickOrTap);
    await enterWalletReceiptInvoiceId(page, locale, clickOrTap);
    const confirm = page.getByTestId('wallet-receipt-confirm');
    const invoice = page.locator('#apply-invoice-id');
    const rejection = page.locator('#reject-reason');
    await expect(invoice).toBeFocused();
    await expect(confirm).toBeEnabled();
    const input = ` ${invoiceId.toUpperCase()} `;
    await invoice.fill(input);
    await expect.poll(() => reviewed).toEqual([null, invoiceId]);
    await expect(confirm).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(
      page.getByRole('alert').filter({ hasText: text('admin.walletReceipts.review.error', locale) })
    ).toBeVisible();
    await expect(confirm).toBeDisabled();
    await clickOrTap(
      page.getByRole('button', {
        name: text('admin.walletReceipts.review.refresh', locale),
        exact: true,
      })
    );
    await expect(confirm).toBeEnabled();
    await expect(invoice).toHaveValue(input);
    expect(reviewed).toEqual([null, invoiceId, invoiceId]);
    const picker = page.getByRole('combobox', { name: copy.invoiceDestination });
    await page.getByRole('button', { name: copy.chooseInvoice, exact: true }).press('Enter');
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue(invoiceReference(invoiceId));
    await expect(picker).toHaveAccessibleDescription(locale === 'fa' ? /۱۰۰٬۰۰۰/ : /100,000/);
    await page.getByRole('button', { name: copy.useInvoiceId, exact: true }).press('Enter');
    await expect(invoice).toBeFocused();
    await expect(invoice).toHaveValue(input);
    expect(reviewed).toEqual([null, invoiceId, invoiceId]);
    await openWalletReceiptAction(page, 'reject', clickOrTap);
    await expect(rejection).toHaveValue('Keep this separate draft');
    expect(writes).toBe(0);
  });

for (const emergency of [false, true]) {
  for (const locale of ['en', 'fa'] as const) {
    for (const darkMode of [false, true]) {
      test(`wallet ${emergency ? 'emergency' : 'allocation'} retains reviewed drafts and owned feedback (${locale}, ${darkMode ? 'dark' : 'light'})`, async ({
        page,
      }) => {
        await shell(page, locale, darkMode, emergency);
        let reviewFailure = !emergency;
        const reviews: string[] = [];
        await page.route(`**${base}/${receiptId}/review*`, (route) => {
          const invoice = new URL(route.request().url()).searchParams.get('invoiceId');
          reviews.push(invoice ?? '');
          if (invoice && reviewFailure)
            return route.fulfill({
              status: 400,
              json: {
                error: { code: ErrorCodes.VALIDATION_INPUT_INVALID.code, fields: ['invoiceId'] },
                message: 'private-review-diagnostic',
              },
            });
          const review = bankReceiptReview(receiptId, invoice, profileId);
          if (emergency) review.data.approval = { required: true, thresholdAmount: '100000' };
          return route.fulfill({ json: review });
        });
        let verified = false;
        let verifies = 0;
        await page.route('**/api/auth/step-up', (route) => {
          verifies++;
          if (verifies === 1) return route.fulfill({ status: 401, json: {} });
          verified = true;
          return route.fulfill({ json: { verified: true } });
        });
        let mode: 'owned' | 'mixed' | 'service' | 'success' = 'owned';
        const writes: unknown[] = [];
        const fieldName = emergency ? 'emergencyOverrideReason' : 'invoiceId';
        await page.route(`**${base}/${receiptId}/confirm`, (route) => {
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
                  fields:
                    mode === 'owned'
                      ? [fieldName]
                      : [fieldName, emergency ? 'invoiceId' : 'expectedReviewHash'],
                },
                message: 'private-confirmation-diagnostic',
              },
            });
          if (mode === 'service')
            return route.fulfill({
              status: 503,
              json: { message: 'private-confirmation-diagnostic' },
            });
          return route.fulfill({
            json: {
              ...receipt(emergency),
              state: 'Released',
              canDecide: false,
              dualApproval: null,
              reviewHash: 'a'.repeat(64),
              overpayment: {
                invoiceId,
                remainingBefore: '100000',
                invoiceAllocation: '100000',
                walletCreditAmount: '150000',
                overpaymentCreditTransactionId: receiptId,
              },
            },
          });
        });
        await page.goto(`/admin/wallet-receipts/${receiptId}`);
        await openWalletReceiptAction(page, 'reject', clickOrTap);
        await page.locator('#reject-reason').fill('Keep a valid companion draft');
        await openWalletReceiptAction(page, emergency ? 'emergency' : 'confirm', clickOrTap);
        if (!emergency) await enterWalletReceiptInvoiceId(page, locale, clickOrTap);
        await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
        const region = page.getByTestId('admin-wallet-receipts-page');
        const invoice = page.locator('#apply-invoice-id');
        const field = emergency ? page.locator('#receipt-emergency-reason') : invoice;
        const button = page.getByTestId(
          emergency ? 'wallet-receipt-emergency-confirm' : 'wallet-receipt-confirm'
        );
        const rejection = page.locator('#reject-reason');
        await expect(button).toBeEnabled();
        await expect
          .poll(() =>
            button.evaluate((node: HTMLButtonElement) => {
              const actions = node.parentElement;
              return actions ? actions.scrollWidth - actions.clientWidth : 0;
            })
          )
          .toBeLessThanOrEqual(1);
        if (emergency) await expect(invoice).toHaveCount(0);
        await field.fill(emergency ? ' ' : 'bad-invoice');
        await clickOrTap(button);
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        const message = text(
          emergency
            ? 'admin.walletReceipts.error.emergencyReason'
            : 'admin.walletReceipts.error.invoiceId',
          locale
        );
        await expect(region.getByRole('alert')).toHaveText(message);
        expect(writes).toEqual([]);
        if (!emergency) expect(reviews.some((value) => value === 'bad-invoice')).toBe(false);
        const raw = emergency
          ? '  Urgent bank deadline; second reviewer unavailable  '
          : ` ${invoiceId.toUpperCase()} `;
        await field.fill(raw);
        if (!emergency) {
          const refresh = region.getByRole('button', {
            name: text('admin.walletReceipts.review.refresh', locale),
            exact: true,
          });
          await expect.poll(() => reviews.filter((value) => value === invoiceId).length).toBe(1);
          await expect(refresh).toBeEnabled();
          await expect(field).toBeFocused();
          await expect(field).toHaveAttribute('aria-invalid', 'true');
          await expect(region.getByRole('alert')).toHaveText(message);
          await expect(button).toBeDisabled();
          await expect(field).toHaveValue(raw);
          await expect(page.getByText('private-review-diagnostic')).toHaveCount(0);
          reviewFailure = false;
          await clickOrTap(refresh);
          await expect.poll(() => reviews.filter((value) => value === invoiceId).length).toBe(2);
          await expect(field).not.toHaveAttribute('aria-invalid', 'true');
        }
        await expect(button).toBeEnabled();
        await button.evaluate((node: HTMLButtonElement) => {
          node.click();
          node.click();
        });
        await confirmFinancialReview(page, locale, {
          check: checkFinancialAcknowledgement,
          activate: clickOrTap,
        });
        await expect.poll(() => writes.length).toBe(1);
        await expect(field).toBeDisabled();
        await expect(rejection).toHaveCount(0);
        await expect(page.getByTestId('wallet-receipt-back-to-review')).toHaveAttribute(
          'aria-disabled',
          'true'
        );
        await expect(button).toHaveAttribute('aria-busy', 'true');
        const dialog = page.getByRole('dialog');
        const password = page.getByTestId('wallet-receipt-step-up-password');
        const submit = page.getByTestId('wallet-receipt-step-up-submit');
        const cancel = page.getByTestId('wallet-receipt-step-up-cancel');
        await expect(password).toBeFocused();
        await expect(submit).toBeDisabled();
        for (const control of [password, submit, cancel]) {
          const target = (await control.boundingBox())!;
          expect(target.width).toBeGreaterThanOrEqual(44);
          expect(target.height).toBeGreaterThanOrEqual(44);
        }
        await password.press('Tab');
        await expect(cancel).toBeFocused();
        await cancel.press('Shift+Tab');
        await expect(password).toBeFocused();
        const heading = dialog.getByRole('heading', {
          name: text('admin.walletReceipts.stepUp.title', locale),
          exact: true,
        });
        await expect
          .poll(() =>
            heading.evaluate((node) => {
              const box = node.getBoundingClientRect();
              return node.contains(
                document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
              );
            })
          )
          .toBe(true);
        if (
          !emergency &&
          locale === 'fa' &&
          darkMode &&
          test.info().project.name === 'mobile-safari'
        ) {
          await dialog.locator('form').screenshot({
            path: test.info().outputPath('wallet-receipt-verification.png'),
          });
        }
        await password.fill('Test-password-123!');
        await clickOrTap(page.getByTestId('wallet-receipt-step-up-submit'));
        await expect(dialog.getByRole('alert')).toHaveText(
          text('admin.walletReceipts.stepUp.failed', locale)
        );
        expect(writes).toHaveLength(1);
        await clickOrTap(page.getByTestId('wallet-receipt-step-up-submit'));
        await expect(dialog).toHaveCount(0);
        await expect(field).toBeFocused();
        await expect(field).toBeEnabled();
        await expect(field).toHaveValue(raw);
        if (!emergency) await expect(invoice).toHaveValue(raw);
        await expect(region.getByRole('alert')).toHaveText(message);
        const ids = (await field.getAttribute('aria-describedby'))!.split(' ');
        expect(await region.getByRole('alert').getAttribute('id')).toBe(ids.at(-1));
        await expect(region).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
        expect(
          (
            await new AxeBuilder({ page })
              .include('[data-testid="admin-wallet-receipts-page"]')
              .analyze()
          ).violations
        ).toEqual([]);
        const bounds = await field.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
        if (locale === 'fa' && darkMode && test.info().project.name === 'mobile-safari') {
          await field.scrollIntoViewIfNeeded();
          await page.screenshot({
            path: `/tmp/barghsa-wallet-${emergency ? 'emergency' : 'allocation'}-validation-fa-dark-mobile.png`,
          });
        }
        mode = 'mixed';
        await clickOrTap(button);
        await confirmFinancialReview(page, locale, {
          check: checkFinancialAcknowledgement,
          activate: clickOrTap,
        });
        await expect(region.getByRole('alert')).toHaveText(
          text('admin.walletReceipts.error.save', locale)
        );
        await expect(field).toHaveValue(raw);
        await openWalletReceiptAction(page, 'reject', clickOrTap);
        await expect(rejection).toHaveValue('Keep a valid companion draft');
        await openWalletReceiptAction(page, emergency ? 'emergency' : 'confirm', clickOrTap);
        await expect(field).toHaveValue(raw);
        await expect(page.getByText('private-confirmation-diagnostic')).toHaveCount(0);
        mode = 'service';
        await clickOrTap(button);
        await confirmFinancialReview(page, locale, {
          check: checkFinancialAcknowledgement,
          activate: clickOrTap,
        });
        await expect.poll(() => writes.length).toBe(4);
        await expect(button).toBeEnabled();
        await expect(field).toHaveValue(raw);
        mode = 'success';
        await clickOrTap(button);
        await confirmFinancialReview(page, locale, {
          check: checkFinancialAcknowledgement,
          activate: clickOrTap,
        });
        await expect.poll(() => writes.length).toBe(5);
        await expect(field).toHaveCount(0);
        await expect(region).toContainText(
          text(
            emergency
              ? 'admin.walletReceipts.emergencyConfirmed'
              : 'admin.walletReceipts.overpaymentConfirmed',
            locale
          )
        );
        expect(writes).toEqual(
          Array.from({ length: 5 }, () => ({
            expectedReviewHash: 'a'.repeat(64),
            invoiceId,
            ...(emergency ? { emergencyOverrideReason: raw.trim() } : {}),
          }))
        );
      });
    }
  }
  for (const status of [401, 403]) {
    test(`wallet ${emergency ? 'emergency' : 'allocation'} denial ${status} clears private drafts`, async ({
      page,
    }) => {
      await shell(page, 'en', false, emergency);
      await page.route(`**${base}/${receiptId}/review*`, (route) =>
        route.fulfill({
          json: bankReceiptReview(
            receiptId,
            new URL(route.request().url()).searchParams.get('invoiceId'),
            profileId
          ),
        })
      );
      let writes = 0;
      await page.route(`**${base}/${receiptId}/confirm`, (route) => {
        writes++;
        return route.fulfill({
          status,
          json: { error: { code: ErrorCodes.AUTHZ_FORBIDDEN.code } },
        });
      });
      await page.goto(`/admin/wallet-receipts/${receiptId}`);
      await openWalletReceiptAction(page, 'reject', clickOrTap);
      await page.locator('#reject-reason').fill('Private rejection draft');
      await openWalletReceiptAction(page, emergency ? 'emergency' : 'confirm', clickOrTap);
      if (!emergency) await enterWalletReceiptInvoiceId(page, 'en', clickOrTap);
      const button = page.getByTestId(
        emergency ? 'wallet-receipt-emergency-confirm' : 'wallet-receipt-confirm'
      );
      await expect(button).toBeEnabled();
      await page
        .locator(emergency ? '#receipt-emergency-reason' : '#apply-invoice-id')
        .fill(emergency ? 'Private emergency draft' : invoiceId);
      await expect(button).toBeEnabled();
      await clickOrTap(button);
      await confirmFinancialReview(page, 'en', {
        check: checkFinancialAcknowledgement,
        activate: clickOrTap,
      });
      await expect(page.locator('#apply-invoice-id')).toHaveCount(0);
      await expect(page.locator('#receipt-emergency-reason')).toHaveCount(0);
      await expect(page.locator('#reject-reason')).toHaveCount(0);
      await expect(page.getByText('Private rejection draft')).toHaveCount(0);
      expect(writes).toBe(1);
    });
  }
}
