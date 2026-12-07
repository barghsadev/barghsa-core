import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';
import { bankReceiptReview } from '../src/test/bank-receipt-review-fixture';
import { confirmFinancialReview } from './confirmation-fixture';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import {
  enterWalletReceiptInvoiceId,
  openWalletReceiptAction,
} from './wallet-receipt-action-navigation';

const receiptId = 'aaaaaaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa';
const profileId = '11111111-1111-7111-8111-111111111111';
const invoiceId = '22222222-2222-7222-8222-222222222222';
const base = '/api/admin/wallet/bank-receipt-top-ups';
const receipt = {
  transactionId: receiptId,
  walletId: profileId,
  amount: '250000',
  currency: 'IRR',
  state: 'Pending',
  paymentDate: '2026-08-15',
  payerReference: 'TRK',
  attachmentKey: null,
  attachmentUrl: null,
  customerNote: null,
  submittedAt: '2026-09-01T10:00:00.000Z',
  canDecide: true,
  staffDecision: null,
  creditTransactionId: null,
};
async function shell(page: Page, locale: 'en' | 'fa') {
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'finance',
        isStaff: true,
        operatingContext: 'staff',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/admin/config/wallet-top-up-limit', (route) =>
    route.fulfill({ json: { limitIrR: 2000000, version: 0 } })
  );
  await page.route(`**${base}`, (route) => route.fulfill({ json: { items: [receipt] } }));
  await page.route(`**${base}/${receiptId}`, (route) => route.fulfill({ json: receipt }));
}
for (const locale of ['en', 'fa'] as const) {
  test(`receipt review rejects changed details, refreshes and confirms the displayed allocation (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const copy = receiptEditorMessages[locale];
    const candidate = {
      invoiceId,
      profileId: receipt.walletId,
      state: 'PartiallyFunded',
      totalAmount: '120000',
      paidAmount: '20000',
      createdAt: '2026-09-01T10:00:00Z',
      dueAt: '2026-09-08T10:00:00Z',
    };
    const foreignInvoiceId = '11111111-1111-7111-8111-111111111119';
    const otherInvoiceId = '33333333-3333-7333-8333-333333333333';
    let listReads = 0;
    await page.route('**/api/admin/invoices/ledger?*', (route) => {
      expect(new URL(route.request().url()).searchParams.get('profileId')).toBe(receipt.walletId);
      if (++listReads === 1) return route.fulfill({ status: 503, json: { message: 'private' } });
      return route.fulfill({
        json: {
          items: [
            candidate,
            { ...candidate, invoiceId: otherInvoiceId, totalAmount: '270000' },
            { ...candidate, invoiceId: foreignInvoiceId, profileId: foreignInvoiceId },
          ],
          nextCursor: null,
        },
      });
    });
    let hash = 'a'.repeat(64);
    const reviewed: Array<string | null> = [];
    await page.route(`**${base}/${receiptId}/review**`, (route) => {
      const id = new URL(route.request().url()).searchParams.get('invoiceId');
      reviewed.push(id);
      const review = bankReceiptReview(receiptId, id);
      review.hash = hash;
      return route.fulfill({ json: review });
    });
    const bodies: unknown[] = [];
    await page.route(`**${base}/${receiptId}/confirm`, (route) => {
      bodies.push(route.request().postDataJSON());
      if (bodies.length === 1) {
        hash = 'b'.repeat(64);
        return route.fulfill({ status: 409, json: { message: 'Changed' } });
      }
      return route.fulfill({
        json: { ...receipt, state: 'Released', canDecide: false, reviewHash: hash },
      });
    });
    await page.goto(`/admin/wallet-receipts/${receiptId}`);
    await openWalletReceiptAction(page, 'confirm');
    const confirm = page.getByTestId('wallet-receipt-confirm');
    const selection = page.getByRole('combobox', { name: copy.invoiceDestination });
    const destination = page.getByTestId('wallet-receipt-destination');
    await expect(confirm).toBeEnabled();
    await expect(destination.getByText(copy.walletCredit, { exact: true })).toBeVisible();
    await expect(destination.getByText('Customer profile', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('alert').filter({ hasText: copy.invoiceChoiceError })
    ).toBeVisible();
    await page.getByRole('button', { name: copy.retryInvoices, exact: true }).click();
    await expect(selection).toBeFocused();
    expect(listReads).toBe(2);
    expect(bodies).toHaveLength(0);
    await selection.click();
    const option = page.getByRole('option', { name: /222222222222/ });
    const other = page.getByRole('option', { name: /333333333333/ });
    await expect(option).toBeVisible();
    await expect(option).toHaveAccessibleDescription(new RegExp(copy.invoiceChoiceDue));
    await expect(other).toBeVisible();
    await expect(page.getByRole('option', { name: /111111111119/ })).toHaveCount(0);
    const reviewCount = reviewed.length;
    await selection.fill(locale === 'fa' ? '۱۰۰۰۰۰' : '100000');
    await expect(other).toHaveCount(0);
    await expect(option).toBeVisible();
    const outstanding = formatCurrencyIrr('100000', locale);
    await selection.fill(outstanding);
    await expect(option).toBeVisible();
    await expect(other).toHaveCount(0);
    expect(reviewed).toHaveLength(reviewCount);
    await option.click();
    await expect(selection).toHaveValue(/222222222222/);
    const selectedBalance = page
      .locator('[id$="-selection"]')
      .filter({ hasText: copy.invoiceChoiceBalance });
    await expect(selectedBalance.getByText(outstanding, { exact: true })).toBeVisible();
    await expect(selection).toHaveAccessibleDescription(
      `${copy.invoiceChoiceBalance} ${outstanding} ${copy.invoiceChoiceHelp}`
    );
    await expect(confirm).toBeEnabled();
    await expect(destination.getByText(invoiceId, { exact: true })).toBeVisible();
    await expect(destination.getByText(copy.walletCredit, { exact: true })).toHaveCount(0);
    const selectedReviewCount = reviewed.length;
    await selection.fill('000000000000');
    await expect(page.getByText(copy.invoiceChoiceNoMatches, { exact: true })).toBeVisible();
    await selection.press('Enter');
    await expect(selection).toHaveValue(/222222222222/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(reviewed).toHaveLength(selectedReviewCount);
    await expect(page.getByTestId('admin-wallet-receipts-page')).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    const reviewDetails = page.locator('details').filter({ hasText: copy.fullPaymentReview });
    await reviewDetails.locator('summary').click();
    await expect(reviewDetails.getByText('Customer profile')).toBeVisible();
    expect(
      (
        await new AxeBuilder({ page })
          .include('[data-testid="admin-wallet-receipts-page"]')
          .analyze()
      ).violations
    ).toEqual([]);
    await confirm.click();
    await expect(page.getByRole('dialog', { name: copy.confirmTitle })).toBeVisible();
    await confirmFinancialReview(page, locale);
    await expect(confirm).toBeDisabled();
    await expect(destination).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(locale === 'en' ? 'changed' : 'تغییر');
    await page
      .getByRole('button', {
        name: locale === 'en' ? 'Review latest details' : 'بررسی آخرین اطلاعات',
      })
      .click();
    await expect(confirm).toBeEnabled();
    await expect(destination.getByText(invoiceId, { exact: true })).toBeVisible();
    await expect(selection).toHaveValue(/222222222222/);
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await confirmFinancialReview(page, locale);
    await expect(confirm).toHaveCount(0);
    expect(bodies).toEqual([
      { invoiceId, expectedReviewHash: 'a'.repeat(64) },
      { invoiceId, expectedReviewHash: 'b'.repeat(64) },
    ]);
  });
}
test('malformed receipt reviews block confirmation and an exact payment reports the invoice destination', async ({
  page,
}) => {
  await shell(page, 'en');
  let valid = false;
  await page.route(`**${base}/${receiptId}/review**`, (route) => {
    const target = new URL(route.request().url()).searchParams.get('invoiceId');
    const review = bankReceiptReview(receiptId, target);
    if (!valid) review.data.wallet.availableAfter = '999';
    if (review.data.invoice) {
      review.data.invoice.invoice.totalAmount = receipt.amount;
      review.data.invoice.invoice.remainingAmount = receipt.amount;
      review.data.allocation = { invoiceAmount: receipt.amount, walletCredit: '0' };
      review.data.wallet.availableAfter = review.data.wallet.availableBefore;
    }
    return route.fulfill({ json: review });
  });
  await page.route(`**${base}/${receiptId}/confirm`, (route) => {
    expect(route.request().postDataJSON()).toEqual({
      invoiceId,
      expectedReviewHash: 'a'.repeat(64),
    });
    return route.fulfill({
      json: { ...receipt, state: 'Released', canDecide: false, reviewHash: 'a'.repeat(64) },
    });
  });
  await page.goto(`/admin/wallet-receipts/${receiptId}/confirm`);
  const confirm = page.getByTestId('wallet-receipt-confirm');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeDisabled();
  await expect(page.getByTestId('wallet-receipt-destination')).toHaveCount(0);
  valid = true;
  await page.getByRole('button', { name: 'Review latest details' }).click();
  await expect(confirm).toBeEnabled();
  await enterWalletReceiptInvoiceId(page, 'en');
  await page.locator('#apply-invoice-id').fill(invoiceId);
  const destination = page.getByTestId('wallet-receipt-destination');
  await expect(destination.getByText(invoiceId, { exact: true })).toBeVisible();
  await expect(confirm).toHaveText('Review payment');
  await confirm.click();
  await confirmFinancialReview(page, 'en');
  await expect(
    page.getByText('Payment applied to the invoice.', { exact: true }).first()
  ).toBeVisible();
});

test('a direct emergency URL cannot open an ineligible receipt action', async ({ page }) => {
  await shell(page, 'en');
  let reviews = 0;
  await page.route(`**${base}/${receiptId}/review*`, (route) => {
    reviews++;
    return route.fulfill({ json: bankReceiptReview(receiptId) });
  });
  await page.goto(`/admin/wallet-receipts/${receiptId}/emergency`);
  await expect(
    page.getByText(receiptEditorMessages.en.actionUnavailable, { exact: true })
  ).toBeVisible();
  await expect(page.getByTestId('wallet-receipt-emergency-confirm')).toHaveCount(0);
  expect(reviews).toBe(0);
  await page.getByTestId('wallet-receipt-back-to-review').click();
  await expect(page.getByTestId('wallet-receipt-open-emergency')).toHaveCount(0);
  await expect(page.getByTestId('wallet-receipt-open-confirm')).toBeVisible();
});
