import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { en, fa } from '../../../packages/i18n/src/admin-ui';
import { t as appText } from '../../../packages/i18n/src/app';
import { refundEditorMessages } from '../../../packages/i18n/src/refund-editor';
import { refundDecisionReviewFixture, refundReviewFixture } from './refund-review-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';

const invoiceId = '11111111-1111-4111-8111-111111111111';
const refundId = '22222222-2222-4222-8222-222222222222';
const bankReference = 'BANK-RETURN-40';

for (const locale of ['en', 'fa'] as const)
  test(`${locale}: finance records and reconciles an external refund`, async ({ page }) => {
    const copy = locale === 'fa' ? fa : en;
    const word = (key: string) => copy[`admin.invoices.externalRefunds.${key}`]!;
    const shared = (key: string) => copy[`admin.invoices.walletRefunds.${key}`]!;
    const editor = refundEditorMessages[locale];
    await page.addInitScript(
      (language) => localStorage.setItem('barghsa.locale', language),
      locale
    );
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({ json: { isStaff: true, operatingContext: 'staff', canSwitchContext: true } })
    );
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Finance',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          logoUrl: null,
          faviconUrl: null,
          darkMode: false,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/admin/config/invoice-reminder-offsets', (route) =>
      route.fulfill({ json: [] })
    );
    let state: 'none' | 'Requested' | 'Approved' | 'Processing' | 'Completed' = 'none';
    const actions: string[] = [];
    await page.route(/\/api\/admin\/external-refunds\?/, (route) =>
      route.fulfill({
        json: {
          invoice: {
            invoiceId,
            profileId: '33333333-3333-4333-8333-333333333333',
            state: state === 'Completed' ? 'PartiallyRefunded' : 'Paid',
            paidAmount: '100',
            refundedAmount: state === 'Completed' ? '40' : '0',
            reservedAmount: state !== 'none' && state !== 'Completed' ? '40' : '0',
            availableAmount: state === 'none' ? '100' : '60',
            requestable: true,
          },
          refunds:
            state === 'none'
              ? []
              : [
                  {
                    id: refundId,
                    invoiceId,
                    amount: '40',
                    state,
                    destination: 'external_bank',
                    bankReference:
                      state === 'Processing' || state === 'Completed' ? bankReference : null,
                    reconciliationStatus:
                      state === 'Processing'
                        ? 'Pending'
                        : state === 'Completed'
                          ? 'Confirmed'
                          : null,
                    approvalRequestId: null,
                    retry: null,
                  },
                ],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/admin/external-refunds/review', (route) => {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ invoiceId, amount: '40', reason: 'Customer return' });
      return route.fulfill({
        json: refundReviewFixture(invoiceId, 'external_bank', '40', body.reason),
      });
    });
    await page.route('**/api/admin/external-refunds', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        invoiceId,
        amount: '40',
        reason: 'Customer return',
        idempotencyKey: expect.any(String),
        expectedReviewHash: 'a'.repeat(64),
      });
      state = 'Requested';
      actions.push('request');
      return route.fulfill({
        status: 201,
        json: {
          id: refundId,
          invoiceId,
          amount: '40',
          destination: 'external_bank',
          state,
          bankReference: state === 'Processing' || state === 'Completed' ? bankReference : null,
          reconciliationStatus:
            state === 'Processing' ? 'Pending' : state === 'Completed' ? 'Confirmed' : null,
        },
      });
    });
    for (const [operation, next] of [
      ['approve', 'Approved'],
      ['record-transfer', 'Processing'],
      ['reconcile', 'Completed'],
    ] as const)
      await page.route(`**/api/admin/external-refunds/${refundId}/${operation}`, (route) => {
        expect(route.request().postDataJSON()).toEqual(
          operation === 'approve'
            ? { expectedReviewHash: 'b'.repeat(64) }
            : { bankReference, expectedReviewHash: 'b'.repeat(64) }
        );
        state = next;
        actions.push(operation);
        return route.fulfill({
          json: {
            id: refundId,
            invoiceId,
            amount: '40',
            destination: 'external_bank',
            state,
            bankReference: state === 'Processing' || state === 'Completed' ? bankReference : null,
            reconciliationStatus:
              state === 'Processing' ? 'Pending' : state === 'Completed' ? 'Confirmed' : null,
          },
        });
      });
    for (const operation of ['approve', 'record-transfer', 'reconcile'] as const)
      await page.route(`**/api/admin/external-refunds/${refundId}/${operation}/review`, (route) => {
        expect(route.request().postDataJSON()).toEqual(
          operation === 'approve' ? {} : { bankReference }
        );
        return route.fulfill({
          json: refundDecisionReviewFixture(
            invoiceId,
            refundId,
            'external_bank',
            state,
            operation,
            operation === 'approve' ? null : bankReference
          ),
        });
      });

    await page.goto(`/admin/invoices/${invoiceId}/refunds#external-refunds-panel`);
    await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}/refunds/bank$`));
    await page.getByTestId('invoice-refund-new').click();
    await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}/refunds/bank/new$`));
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    const panel = page.getByRole('region', { name: word('title'), exact: true });
    await expect(panel.getByText(shared('available'), { exact: true })).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include('#external-refunds-panel').analyze()).violations
    ).toEqual([]);
    const amountField = panel.getByLabel(shared('requestAmount'));
    await panel.getByRole('button', { name: editor.useAvailable, exact: true }).click();
    await expect(amountField).toHaveValue('100');
    await amountField.fill(locale === 'fa' ? '۴۱' : '41');
    await expect(amountField).toHaveAccessibleDescription(
      editor.tomanEquivalent.replace('{amount}', locale === 'fa' ? '۴٫۱' : '4.1')
    );
    await amountField.fill('40');
    await panel.getByLabel(shared('reason'), { exact: true }).fill('Customer return');
    await panel.getByRole('button', { name: word('request'), exact: true }).click();
    const confirm = async () => {
      await approveRiskConfirmation(page, locale, 'financial');
      await page
        .getByRole('dialog')
        .getByRole('button', { name: appText('team.confirm', locale), exact: true })
        .click();
    };
    await confirm();
    await page.getByTestId('invoice-refund-view-requests').click();
    await expect(panel.getByText(refundId)).toBeVisible();
    await page.getByTestId(`invoice-refund-approve-${refundId}`).click();
    await panel.getByRole('button', { name: shared('approve') }).click();
    await confirm();
    await page.getByTestId(`invoice-refund-record-transfer-${refundId}`).click();
    await expect(panel.getByLabel(word('bankReference'))).toHaveAccessibleDescription(
      editor.recordTransferHelp
    );
    await panel.getByLabel(word('bankReference')).fill(bankReference);
    await panel.getByRole('button', { name: editor.reviewTransfer }).click();
    await confirm();
    const exactRead = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        request.method() === 'GET' &&
        url.pathname === '/api/admin/external-refunds' &&
        url.searchParams.get('invoiceId') === invoiceId &&
        url.searchParams.get('refundId') === refundId &&
        !url.searchParams.has('before')
      );
    });
    await page.getByTestId(`invoice-refund-reconcile-${refundId}`).click();
    await expect(page).toHaveURL(new RegExp(`/refunds/bank/${refundId}/reconcile$`));
    await page.reload();
    await exactRead;
    await expect(panel.getByText(word('secondReviewer'))).toBeVisible();
    const reconcileReference = panel.getByLabel(editor.reconcileReference);
    await expect(reconcileReference).toHaveValue('');
    const recordedReference = panel.locator('form dd').filter({ hasText: bankReference });
    await expect(recordedReference).toHaveText(bankReference);
    const referenceId = await reconcileReference.getAttribute('id');
    expect(
      await recordedReference.evaluate((reference, id) => {
        const input = id && document.getElementById(id);
        return (
          !!input && !!(reference.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING)
        );
      }, referenceId)
    ).toBe(true);
    await expect(reconcileReference).toHaveAccessibleDescription(word('secondReviewer'));
    await reconcileReference.fill(bankReference);
    await panel.getByRole('button', { name: editor.reviewReconciliation }).click();
    await confirm();
    await expect(panel.getByText(shared('state.Completed'))).toBeVisible();
    expect(actions).toEqual(['request', 'approve', 'record-transfer', 'reconcile']);
    await page.reload();
    await expect(
      panel.getByRole('button', { name: editor.reviewReconciliation, exact: true })
    ).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      page.getByRole('region', { name: word('title') }).getByText(bankReference)
    ).toBeVisible();
    // A mismatched response must not display the reference or make another refund actionable.
    const otherRefundId = '91000000-0000-4000-8000-000000000009';
    await page.goto(`/admin/invoices/${invoiceId}/refunds/bank/${otherRefundId}/reconcile`);
    await expect(panel.getByText(shared('error'), { exact: true })).toBeVisible();
    await expect(panel.getByText(bankReference)).toHaveCount(0);
    await expect(
      panel.getByRole('button', { name: editor.reviewReconciliation, exact: true })
    ).toHaveCount(0);
  });
