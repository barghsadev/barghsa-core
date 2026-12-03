import { test, expect } from './coverage-fixture';
import { en, fa } from '../../../packages/i18n/src/admin-ui';
import { t as appText } from '../../../packages/i18n/src/app';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import { contractText } from '@barghsa/i18n/contracts';
import { refundDecisionReviewFixture, refundReviewFixture } from './refund-review-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { refundEditorMessages } from '@barghsa/i18n/refund-editor';

const invoiceId = '11111111-1111-4111-8111-111111111111';
const refundId = '22222222-2222-4222-8222-222222222222';

for (const locale of ['en', 'fa'] as const)
  test(`${locale}: finance requests, processes and reopens a manual wallet refund`, async ({
    page,
  }) => {
    const copy = locale === 'fa' ? fa : en;
    const word = (key: string) => copy[`admin.invoices.walletRefunds.${key}`]!;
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
    let state: 'none' | 'Requested' | 'Approved' | 'Completed' = 'none';
    const actions: string[] = [];
    await page.route(/\/api\/admin\/wallet-refunds\?/, (route) =>
      route.fulfill({
        json: {
          invoice: {
            invoiceId,
            profileId: '33333333-3333-4333-8333-333333333333',
            state: state === 'Completed' ? 'PartiallyRefunded' : 'Paid',
            paidAmount: '100',
            refundedAmount: state === 'Completed' ? '40' : '0',
            reservedAmount: state === 'Requested' || state === 'Approved' ? '40' : '0',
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
                    destination: 'wallet',
                    bankReference: null,
                    reconciliationStatus: null,
                    approvalRequestId: null,
                    retry: null,
                  },
                ],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/admin/wallet-refunds/review', (route) => {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ invoiceId, amount: '40', reason: 'Customer return' });
      return route.fulfill({ json: refundReviewFixture(invoiceId, 'wallet', '40', body.reason) });
    });
    await page.route('**/api/admin/wallet-refunds', (route) => {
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
          destination: 'wallet',
          state,
          bankReference: null,
          reconciliationStatus: null,
        },
      });
    });
    await page.route(`**/api/admin/wallet-refunds/${refundId}/approve`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ expectedReviewHash: 'b'.repeat(64) });
      state = 'Approved';
      actions.push('approve');
      return route.fulfill({
        json: {
          id: refundId,
          invoiceId,
          amount: '40',
          destination: 'wallet',
          state,
          bankReference: null,
          reconciliationStatus: null,
        },
      });
    });
    await page.route(`**/api/admin/wallet-refunds/${refundId}/process`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ expectedReviewHash: 'b'.repeat(64) });
      state = 'Completed';
      actions.push('process');
      return route.fulfill({
        json: {
          id: refundId,
          invoiceId,
          amount: '40',
          destination: 'wallet',
          state,
          bankReference: null,
          reconciliationStatus: null,
        },
      });
    });
    for (const operation of ['approve', 'process'] as const)
      await page.route(`**/api/admin/wallet-refunds/${refundId}/${operation}/review`, (route) => {
        expect(route.request().postDataJSON()).toEqual({});
        return route.fulfill({
          json: refundDecisionReviewFixture(invoiceId, refundId, 'wallet', state, operation),
        });
      });

    const editor = refundEditorMessages[locale];
    const openBankRefund = tWorkspace('admin.invoices.refunds.newBankRefund', locale);
    const openWalletRefund = tWorkspace('admin.invoices.refunds.newWalletRefund', locale);
    await page.goto(`/admin/invoices/${invoiceId}/refunds`);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByRole('link', { name: openBankRefund, exact: true })).toBeVisible();
    await expect(page.locator('#wallet-refunds-panel, #external-refunds-panel')).toHaveCount(0);
    await page.getByRole('link', { name: openWalletRefund, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}/refunds/wallet/new$`));
    const panel = page.getByRole('region', { name: word('title'), exact: true });
    await expect(panel.getByText(word('available'), { exact: true })).toBeVisible();
    await expect(page.locator('#external-refunds-panel')).toHaveCount(0);
    await panel.getByRole('button', { name: editor.useAvailable, exact: true }).click();
    await expect(panel.getByLabel(word('requestAmount'))).toHaveValue('100');
    await panel.getByLabel(word('requestAmount')).fill('40');
    await panel.getByLabel(word('reason'), { exact: true }).fill('Customer return');
    await panel.getByRole('button', { name: word('request'), exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText(word('review'));
    await expect(page.getByTestId('invoice-refund-view-requests')).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    const confirm = async () => {
      await approveRiskConfirmation(page, locale, 'financial');
      await page
        .getByRole('dialog')
        .getByRole('button', { name: appText('team.confirm', locale), exact: true })
        .click();
    };
    await confirm();
    await page.getByTestId('invoice-refund-view-requests').click();
    await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}/refunds/wallet$`));
    await expect(panel.getByText(refundId)).toBeVisible();
    await page.getByTestId(`invoice-refund-approve-${refundId}`).click();
    await expect(page).toHaveURL(new RegExp(`/refunds/wallet/${refundId}/approve$`));
    await panel.getByRole('button', { name: word('approve') }).click();
    await expect(page.getByRole('dialog')).toContainText(word('targetState'));
    await confirm();
    await page.getByTestId(`invoice-refund-process-${refundId}`).click();
    const walletDestination = contractText('cancellation.wallet', locale);
    await expect(panel.getByText(walletDestination, { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: word('process') }).click();
    await expect(
      page.getByRole('dialog').getByText(walletDestination, { exact: true })
    ).toBeVisible();
    expect(actions).toEqual(['request', 'approve']);
    await confirm();
    await expect(panel.getByText(word('state.Completed'))).toBeVisible();
    expect(actions).toEqual(['request', 'approve', 'process']);
    await page.getByTestId('invoice-refund-back-to-history').click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(
      page.getByRole('region', { name: word('title') }).getByText(refundId)
    ).toBeVisible();
  });
