import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { bankReceiptReview } from '../src/test/bank-receipt-review-fixture';
import { tWalletReceipts as text } from '@barghsa/i18n/wallet-receipts';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { crmShell } from './crm-shell-fixture';
import { confirmFinancialReview } from './confirmation-fixture';

const first = 'aaaaaaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa';
const second = 'bbbbbbbb-bbbb-7bbb-8bbb-bbbbbbbbbbbb';
const base = '/api/admin/wallet/bank-receipt-top-ups';
const receipt = (transactionId: string) => ({
  transactionId,
  reviewHash: 'a'.repeat(64),
  walletId: first,
  amount: '250000',
  currency: 'IRR',
  state: 'Pending',
  paymentDate: '2026-09-01',
  payerReference: transactionId === first ? 'RECEIPT-A' : 'RECEIPT-B',
  attachmentKey: null,
  attachmentUrl: null,
  customerNote: null,
  submittedAt: '2026-09-01T10:00:00Z',
  canDecide: true,
  staffDecision: null,
  creditTransactionId: null,
  canEmergencyOverride: true,
  dualApproval: { requestId: transactionId, initiatorId: 'finance-1', invoiceId: null },
});

for (const locale of ['en', 'fa'] as const) {
  test(`emergency confirmation retains receipt, reason and focus through step-up (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/config/wallet-top-up-limit', (route) =>
      route.fulfill({ json: { limitIrR: 2000000, version: 0 } })
    );
    await page.route(`**${base}`, (route) =>
      route.fulfill({ json: { items: [receipt(first), receipt(second)] } })
    );
    for (const id of [first, second])
      await page.route(`**${base}/${id}`, (route) => route.fulfill({ json: receipt(id) }));
    for (const id of [first, second])
      await page.route(`**${base}/${id}/review`, (route) => {
        const review = bankReceiptReview(id, null, first);
        review.data.approval = { required: true, thresholdAmount: '100000' };
        return route.fulfill({ json: review });
      });
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const actions: { url: string; body: unknown }[] = [];
    await page.route(`**${base}/*/confirm`, async (route) => {
      actions.push({
        url: new URL(route.request().url()).pathname,
        body: route.request().postDataJSON(),
      });
      if (actions.length === 1) {
        await waiting;
        await route.fulfill({ status: 403, json: { requiresStepUp: true } });
      } else
        await route.fulfill({
          json: { ...receipt(first), state: 'Released', canDecide: false, dualApproval: null },
        });
    });
    await page.route('**/api/auth/step-up', (route) => route.fulfill({ json: { verified: true } }));
    await page.goto(`/admin/wallet-receipts/${first}/emergency`);
    const action = page.getByTestId('wallet-receipt-emergency-confirm');
    await expect(action).toBeEnabled();
    await expect(action).toHaveAccessibleName(text('admin.walletReceipts.emergencyReview', locale));
    await expect(page.getByTestId('admin-wallet-receipts-page')).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    const reason = page.getByLabel(
      locale === 'en' ? 'Emergency override reason (required)' : 'دلیل تأیید اضطراری (الزامی)'
    );
    await action.click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('alert')).toContainText(
      text('admin.walletReceipts.error.emergencyReason', locale)
    );
    const example = receiptEditorMessages[locale].emergencyReasonExample;
    await expect(page.getByText(example, { exact: true })).toBeVisible();
    await expect(reason).toHaveAccessibleDescription(
      `${text('admin.walletReceipts.emergencyHint', locale)} ${example} ${text('admin.walletReceipts.error.emergencyReason', locale)}`
    );
    const counter = reason.locator('..').locator('bdi');
    await expect(counter).toHaveText(/^[0۰٠] \/ /);
    expect(actions).toEqual([]);
    const longReason = `${'x'.repeat(1999)} settlement reference`;
    await page.keyboard.insertText(longReason);
    await expect(reason).toHaveValue(longReason);
    await expect(reason).toHaveAccessibleDescription(
      `${text('admin.walletReceipts.emergencyHint', locale)} ${example} ${receiptEditorMessages[locale].reasonTooLong}`
    );
    await action.click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveValue(longReason);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(actions).toEqual([]);
    const capturedReason = 'Bank deadline; second reviewer unavailable';
    await reason.fill(`  ${capturedReason}  `);
    await expect(counter).not.toHaveText(/^[0۰٠] \/ /);
    await expect(reason).toHaveAccessibleDescription(
      `${text('admin.walletReceipts.emergencyHint', locale)} ${example}`
    );
    expect(
      (
        await new AxeBuilder({ page })
          .include('[data-testid="admin-wallet-receipts-page"]')
          .analyze()
      ).violations
    ).toEqual([]);
    const dialog = page.getByRole('dialog');
    await action.press('Enter');
    await expect(dialog.getByText(capturedReason, { exact: true })).toBeVisible();
    await expect(dialog).toContainText(
      text('admin.walletReceipts.review.emergencyOverride', locale)
    );
    const details = dialog.locator('summary').filter({
      hasText: text('admin.walletReceipts.review.receiptDetails', locale),
    });
    await details.press('Enter');
    await expect(dialog.getByRole('checkbox')).toBeInViewport();
    await details.press('Enter');
    expect(actions).toEqual([]);
    await dialog.getByRole('button', { name: confirmationText('cancel', locale) }).click();
    await expect(dialog).toBeHidden();
    await expect(action).toBeFocused();
    await expect(reason).toHaveValue(`  ${capturedReason}  `);
    expect(actions).toEqual([]);
    await action.click();
    await confirmFinancialReview(page, locale);
    await expect.poll(() => actions.length).toBe(1);
    await expect(page.getByText('RECEIPT-B', { exact: true })).toHaveCount(0);
    await page
      .getByTestId('wallet-receipt-back-to-review')
      .evaluate((link: HTMLAnchorElement) => link.click());
    await expect(page).toHaveURL(new RegExp(`/admin/wallet-receipts/${first}/emergency$`));
    await expect(reason).toBeDisabled();
    release();
    const password = page.getByTestId('wallet-receipt-step-up-password');
    await expect(password).toBeFocused();
    await expect(page.getByTestId('wallet-receipt-step-up-dialog')).toContainText(
      text('admin.walletReceipts.review.emergencyOverride', locale)
    );
    await password.fill('Test-password-123!');
    await page.getByTestId('wallet-receipt-step-up-submit').click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page
        .getByTestId('admin-wallet-receipts-page')
        .getByRole('status')
        .filter({
          hasText:
            locale === 'en'
              ? 'Receipt settled with emergency override.'
              : 'رسید با تأیید اضطراری تسویه شد.',
        })
    ).toBeFocused();
    expect(actions).toEqual(
      Array(2).fill({
        url: `${base}/${first}/confirm`,
        body: {
          expectedReviewHash: 'a'.repeat(64),
          emergencyOverrideReason: capturedReason,
        },
      })
    );
  });
}
