import { t } from '@barghsa/i18n/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { tWalletInvoicePayment as walletText } from '@barghsa/i18n/wallet-invoice-payment';
import { openHistoryFilters, applyHistoryFilters } from './history-filter-reset';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { scanCriticalDialog } from './critical-accessibility';
import { formatCurrencyIrr, formatToman } from '@barghsa/i18n/numbers';
import { ErrorCodes } from '@barghsa/shared/errors';
import { createHash } from 'node:crypto';
import type { WalletPaymentReview, WalletPaymentReviewData } from '@barghsa/shared/finance';
const invoiceId = '11111111-1111-7111-8111-111111111111',
  profileId = '22222222-2222-7222-8222-222222222222',
  transactionId = '33333333-3333-7333-8333-333333333333';
function financialReview(
  amount: string,
  balance: string,
  paid = '0',
  ruleRevision = 1
): WalletPaymentReview {
  const remaining = (BigInt(amount) - BigInt(paid)).toString();
  const data: WalletPaymentReviewData = {
    currency: 'IRR',
    profile: { id: profileId, title: 'Customer profile', type: 'LEGAL' },
    invoice: {
      id: invoiceId,
      state: paid === amount ? 'Paid' : 'Unpaid',
      orderId: null,
      serviceType: 'electricity',
      issuedAt: '2026-09-01T10:00:00.000Z',
      payableFrom: '2026-09-01T10:00:00.000Z',
      dueAt: '2026-09-25T09:00:00.000Z',
      totalAmount: amount,
      paidAmount: paid,
      remainingAmount: remaining,
    },
    lines: [
      {
        id: transactionId,
        description: 'Electricity',
        quantity: 1,
        unitPrice: amount,
        discount: '0',
        subtotal: amount,
        vatRate: 0,
        vatAmount: '0',
        taxable: false,
      },
    ],
    totals: { subtotal: amount, discount: '0', vat: '0' },
    payment: {
      source: 'wallet',
      availableBefore: balance,
      availableAfter: (BigInt(balance) - BigInt(remaining)).toString(),
    },
    contracts: [
      {
        id: profileId,
        versionId: transactionId,
        state: 'Accepted',
        serviceType: 'electricity',
        ruleRevision,
        signatureRequired: false,
        paymentRequired: true,
        initialInvoice: true,
        serviceStartRequired: false,
        serviceStartsAt: null,
        serviceEndsAt: null,
        cancellationRefund: 'full_wallet',
      },
    ],
    cancellation: 'separate_review_required',
  };
  return {
    schemaVersion: 1,
    scope: { action: 'invoice.wallet-payment', profileId, resourceId: invoiceId },
    data,
    hash: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
  };
}

for (const locale of ['en', 'fa'] as const) {
  test(`wallet opens only the selected top-up method and restores its history filters (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale, false, '100000', () => '15000');
    let limit: number | null = 100_000;
    await page.route(`**/api/wallet/${profileId}`, (route) =>
      route.fulfill({
        json: {
          balance: '15000',
          currency: 'IRR',
          ...(limit === null ? {} : { onlineTopUpLimit: limit, configVersion: 1 }),
        },
      })
    );
    await page.route(`**/api/wallet/${profileId}/transactions?*`, (route) =>
      route.fulfill({ json: { transactions: [], nextCursor: null } })
    );
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && request.url().includes('/api/wallet/'))
        writes.push(request.url());
    });
    await page.goto('/wallet?history_q=receipt');
    const online = page.getByRole('link', {
      name: t('wallet.page.onlineTitle', locale),
      exact: true,
    });
    const bank = page.getByRole('link', {
      name: t('wallet.page.receiptTitle', locale),
      exact: true,
    });
    const back = page.getByRole('link', {
      name: t('wallet.page.backToWallet', locale),
      exact: true,
    });
    await expect(page.getByTestId('wallet-amount')).toHaveCount(0);
    await expect(page.getByTestId('wallet-receipt-form')).toHaveCount(0);
    await online.click();
    await expect(page).toHaveURL(/\/wallet\/top-up\/online\?history_q=receipt$/);
    const amount = page.getByTestId('wallet-amount');
    await expect(amount).toBeVisible();
    await amount.fill('1e4');
    await expect(page.getByTestId('wallet-toman')).toHaveCount(0);
    await amount.fill(locale === 'fa' ? '۱۲٬۵۰۱' : '12,501');
    await expect(amount).toHaveValue('12501');
    await expect(page.getByTestId('wallet-toman')).toContainText(formatToman('12501', locale));
    await expect(amount).toHaveAttribute('aria-describedby', /top-up-amount-preview/);
    await expect(page.getByTestId('wallet-receipt-form')).toHaveCount(0);
    await back.click();
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(amount).toHaveValue('12501');
    await back.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await bank.click();
    await expect(page).toHaveURL(/\/wallet\/top-up\/bank-receipt\?history_q=receipt$/);
    await expect(page.getByTestId('wallet-receipt-form')).toBeVisible();
    await expect(page.getByTestId('wallet-amount')).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('wallet-receipt-form')).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/\/wallet\?history_q=receipt$/);
    await expect(
      page.getByRole('heading', { name: t('wallet.history.title', locale), exact: true })
    ).toBeVisible();
    const invoiceTopUp = `/wallet/top-up/online?returnInvoiceId=${invoiceId}&history_q=receipt`;
    limit = 0;
    await page.goto(invoiceTopUp);
    await expect(amount).toHaveCount(0);
    await expect(page.getByTestId('wallet-submit')).toHaveCount(0);
    await bank.click();
    const destination = new URL(page.url());
    expect(destination.pathname).toBe('/wallet/top-up/bank-receipt');
    expect(destination.searchParams.get('returnInvoiceId')).toBe(invoiceId);
    expect(destination.searchParams.get('history_q')).toBe('receipt');
    await expect(page.getByTestId('wallet-receipt-form')).toBeVisible();

    limit = null;
    await page.goto(invoiceTopUp);
    await expect(page.locator('#top-up-amount-hint')).toHaveText(
      t('wallet.page.amountHintUnavailable', locale)
    );
    await amount.fill('12501');
    await amount.press('Enter');
    await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
    limit = 100_000;
    await page
      .getByTestId('wallet-page')
      .getByRole('button', { name: t('wallet.page.retry', locale), exact: true })
      .click();
    await expect(page.getByTestId('wallet-submit')).toBeEnabled();
    await expect(amount).toHaveValue('12501');
    expect(writes).toEqual([]);
  });
}

test('wallet gateway return restores only the invoice bound to its top-up', async ({ page }) => {
  await shell(page, 'en', false, '100000', () => '0');
  await page.route(`**/api/wallet/${profileId}`, (route) =>
    route.fulfill({
      json: { balance: '0', currency: 'IRR', onlineTopUpLimit: 0, configVersion: 1 },
    })
  );
  await page.route(`**/api/wallet/${profileId}/transactions?*`, (route) =>
    route.fulfill({ json: { transactions: [], nextCursor: null } })
  );
  await page.goto('/wallet');
  await expect(
    page.getByRole('heading', { name: t('wallet.history.title', 'en'), exact: true })
  ).toBeVisible();
  await page.evaluate(
    ({ topUpId, invoice }) => {
      window.sessionStorage.setItem(
        `barghsa.wallet.invoice-return.${topUpId}`,
        JSON.stringify({ invoiceId: invoice, savedAt: Date.now() })
      );
    },
    { topUpId: transactionId, invoice: invoiceId }
  );
  await page.goto(`/wallet?paymentOrderId=${transactionId}&paymentAuthority=auth-return`);
  const returnLink = page.getByRole('link', { name: 'Return to invoice' });
  await expect(returnLink).toHaveAttribute('href', `/invoices/${invoiceId}`);
  await openHistoryFilters(page, 'en');
  await page
    .getByRole('dialog')
    .getByRole('searchbox', { name: t('historySearch.label', 'en'), exact: true })
    .fill('receipt');
  await applyHistoryFilters(page, 'en');
  const search = new URL(page.url()).searchParams;
  expect(search.get('paymentOrderId')).toBe(transactionId);
  expect(search.get('paymentAuthority')).toBe('auth-return');
  expect(search.get('history_q')).toBe('receipt');
  await expect(returnLink).toHaveAttribute('href', `/invoices/${invoiceId}`);
  await page.reload();
  await expect(returnLink).toHaveAttribute('href', `/invoices/${invoiceId}`);
  await page.goto(
    `/wallet?paymentOrderId=44444444-4444-7444-8444-444444444444&paymentAuthority=auth-return`
  );
  await expect(returnLink).toHaveCount(0);
});
async function shell(
  page: Page,
  locale: 'fa' | 'en',
  darkMode: boolean,
  amount: string,
  readPaid: () => string
) {
  await page.addInitScript((locale) => {
    const apply = () => {
      if (document.documentElement.lang !== locale) document.documentElement.lang = locale;
      const direction = locale === 'fa' ? 'rtl' : 'ltr';
      if (document.documentElement.dir !== direction) document.documentElement.dir = direction;
    };
    if (document.documentElement) apply();
    new MutationObserver(apply).observe(document, {
      childList: true,
      attributes: true,
      attributeFilter: ['lang', 'dir'],
      subtree: true,
    });
  }, locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: { isStaff: false, userId: 'buyer', requiresTosAcceptance: false },
    })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [{ id: profileId, profileType: 'LEGAL', title: 'Customer profile' }],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/profiles/verification-status', (route) =>
    route.fulfill({
      json: {
        activeProfileId: profileId,
        profileStatus: 'ACTIVE',
        verificationRequired: true,
        isVerified: true,
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        appTitleFa: 'مالی',
        slogan: '',
        supportEmail: 'support@example.test',
        supportPhone: '+982188888888',
        supportMobile: '+989121234567',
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
  await page.route(`**/api/invoices/${invoiceId}`, (route) => {
    const paid = readPaid();
    const invoice = {
      invoiceId,
      role: 'original',
      state: paid === amount ? 'Paid' : paid === '0' ? 'Unpaid' : 'PartiallyFunded',
      totalAmount: amount,
      paidAmount: paid,
      refundedAmount: '0',
      accountingAmount: amount,
      adjustmentKind: null,
      issuedAt: '2026-09-01T10:00:00.000Z',
      payableFrom: '2026-09-01T10:00:00.000Z',
      dueAt: '2026-09-25T09:00:00.000Z',
      cancelledAt: null,
      createdAt: '2026-09-01T10:00:00.000Z',
      replacesInvoiceId: null,
      adjustmentForInvoiceId: null,
      explanation: null,
      lines: [
        {
          description: 'Electricity',
          quantity: 1,
          unitPrice: amount,
          lineTotal: amount,
          vatRate: 0,
          vatAmount: '0',
          isTaxable: false,
        },
      ],
    };
    return route.fulfill({
      json: { viewedInvoiceId: invoiceId, originalInvoiceId: invoiceId, invoice, chain: [invoice] },
    });
  });
}
for (const locale of ['fa', 'en'] as const) {
  test(
    `wallet payment review dialog is accessible (${locale})`,
    { tag: '@a11y-critical' },
    async ({ page }, info) => {
      const amount = '1250000';
      const balance = '2000000';
      await shell(page, locale, locale === 'fa', amount, () => '0');
      const writes: string[] = [];
      await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
        if (route.request().method() !== 'GET') {
          writes.push(route.request().method());
          return route.fulfill({ status: 409, json: {} });
        }
        return route.fulfill({
          json: {
            invoiceId,
            profileId,
            remainingAmount: amount,
            availableBalance: balance,
            canPay: true,
            review: financialReview(amount, balance),
          },
        });
      });
      await page.goto(`/invoices/${invoiceId}`);
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
      const trigger = page.getByRole('button', {
        name: walletText('pay', locale),
        exact: true,
      });
      await expect(trigger).toBeEnabled();
      await trigger.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(
        formatCurrencyIrr(amount, locale, {
          numberStyle: locale === 'fa' ? 'persian' : 'western',
        })
      );
      await expect(dialog).toContainText('Customer profile');
      for (const key of ['paymentTotal', 'after'] as const) {
        await expect(dialog.getByText(walletText(key, locale), { exact: true })).toBeInViewport();
      }
      const details = dialog.locator('summary').filter({
        hasText: walletText('invoiceReviewDetails', locale),
      });
      const reviewedInvoice = dialog.getByText(invoiceId, { exact: true });
      await expect(reviewedInvoice).toBeHidden();
      await details.press('Enter');
      await expect(reviewedInvoice).toBeVisible();
      await expect(dialog.getByRole('checkbox')).toBeInViewport({ ratio: 0.99 });
      await details.press('Enter');
      await expect(reviewedInvoice).toBeHidden();
      await expect(
        dialog.getByRole('button', { name: t('team.confirm', locale), exact: true })
      ).toBeDisabled();
      await scanCriticalDialog(page);
      if (locale === 'fa' && info.project.name === 'chromium')
        await dialog.screenshot({ path: info.outputPath('wallet-payment-review-fa.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: walletText('pay', locale), exact: true })
      ).toBeFocused();
      expect(writes).toEqual([]);
    }
  );
}

for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true])
    test(`wallet payment keeps exact confirmation across verification and ambiguous retry (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      const fa = locale === 'fa',
        amount = '10000000000000001',
        balance = '10000000000010001';
      let paid = '0';
      await shell(page, locale, darkMode, amount, () => paid);
      const requests: Array<Record<string, unknown>> = [];
      let quoteStage: 'error' | 'insufficient' | 'funded' = 'error';
      let verifications = 0;
      await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, async (route) => {
        if (route.request().method() === 'GET') {
          if (quoteStage === 'error') return route.fulfill({ status: 503, json: {} });
          const available = quoteStage === 'insufficient' ? '500' : balance;
          return route.fulfill({
            json: {
              invoiceId,
              profileId,
              remainingAmount: amount,
              availableBalance: available,
              canPay: quoteStage === 'funded',
              review: financialReview(amount, available),
            },
          });
        }
        expect(route.request().headers()['x-csrf-token']).toBe('wallet-payment-csrf');
        const body = route.request().postDataJSON() as Record<string, unknown>;
        requests.push(body);
        if (requests.length === 1)
          return route.fulfill({
            status: 403,
            json: { error: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code },
          });
        if (requests.length === 2 && !darkMode) return route.fulfill({ status: 503, json: {} });
        if (requests.length >= 3) paid = amount;
        return route.fulfill({
          json: {
            ...body,
            invoiceId,
            profileId,
            state: 'Paid',
            amount: requests.length === 2 ? '999' : amount,
            walletTransactionId: transactionId,
            reviewHash: body.expectedReviewHash,
          },
        });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verifications++;
        return route.fulfill({ json: { verified: true } });
      });
      await page.goto(`/invoices/${invoiceId}`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      await page
        .context()
        .addCookies([
          { name: 'barghsa_csrf', value: 'wallet-payment-csrf', url: new URL(page.url()).origin },
        ]);
      const panel = page.locator('#wallet-invoice-payment');
      const summary = page.locator('#invoice-payment-summary');
      const money = formatCurrencyIrr(amount, locale, { numberStyle: fa ? 'persian' : 'western' });
      await expect(panel.getByRole('alert')).toBeVisible();
      await expect(summary.locator('dl').first()).toContainText(money);
      await expect(summary.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
      const refresh = panel.getByRole('button', {
        name: fa ? 'بررسی مبلغ فعلی' : 'Review latest amount',
        exact: true,
        includeHidden: true,
      });
      const pay = panel.getByRole('button', {
        name: fa ? 'بررسی پرداخت از کیف پول' : 'Review wallet payment',
        exact: true,
      });
      quoteStage = 'insufficient';
      await refresh.click();
      await expect(pay).toBeDisabled();
      await expect(panel).toContainText(fa ? 'در حال حاضر پرداخت' : 'cannot be paid');
      const onlineFunding = panel.getByRole('link', {
        name: t('wallet.page.onlineTitle', locale),
        exact: true,
      });
      const bankFunding = panel.getByRole('link', {
        name: t('wallet.page.receiptTitle', locale),
        exact: true,
      });
      await expect(onlineFunding).toHaveAttribute(
        'href',
        `/wallet/top-up/online?returnInvoiceId=${invoiceId}`
      );
      await expect(bankFunding).toHaveAttribute(
        'href',
        `/wallet/top-up/bank-receipt?returnInvoiceId=${invoiceId}`
      );
      await expect(panel).toContainText(
        formatCurrencyIrr((BigInt(amount) - 500n).toString(), locale, {
          numberStyle: fa ? 'persian' : 'western',
        })
      );
      quoteStage = 'funded';
      await refresh.click();
      await expect(pay).toBeEnabled();
      await expect(onlineFunding).toHaveCount(0);
      await expect(bankFunding).toHaveCount(0);
      await expect(panel).toContainText(money);
      await expect(panel.getByText(walletText('reviewTitle', locale), { exact: true })).toHaveCount(
        0
      );
      await pay.hover();
      await pay.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((a) => a.finished.catch(() => {})));
      });
      expect(
        (
          await new AxeBuilder({ page })
            .include('#invoice-payment-summary')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations
      ).toEqual([]);
      await pay.click();
      let dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(money);
      await expect(dialog).toContainText(invoiceId);
      if (fa && !darkMode && ['chromium', 'mobile-chrome'].includes(test.info().project.name))
        await page.screenshot({
          path: test.info().outputPath('wallet-financial-review-fa.png'),
        });
      await expect(dialog).toContainText('Customer profile');
      await expect(dialog).toContainText(fa ? 'مالیات بر ارزش افزوده' : 'VAT');
      const reviewViewport = dialog.getByRole('region', {
        name: walletText('confirm', locale),
        exact: true,
      });
      const cancel = dialog.getByRole('button', { name: fa ? 'انصراف' : 'Cancel', exact: true });
      const confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
      await expect(confirm).toBeInViewport({ ratio: 0.99 });
      await expect(dialog.getByRole('checkbox')).toBeInViewport({ ratio: 0.99 });
      await reviewViewport.focus();
      await expect(reviewViewport).toBeFocused();
      await reviewViewport.press('End');
      await expect(
        dialog.getByText(
          fa
            ? 'لغو و استرداد وجه به بررسی جداگانه نیاز دارند.'
            : 'Cancellation and refunds require a separate review.',
          { exact: false }
        )
      ).toBeInViewport();
      await expect(dialog).toContainText(
        fa ? 'موجودی قابل استفاده پس از پرداخت' : 'Available balance after payment'
      );
      await expect(refresh).toBeDisabled();
      await expect(confirm).toBeInViewport({ ratio: 0.99 });
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      const password = dialog.getByLabel(
        fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password'
      );
      await expect(password).toBeFocused();
      await expect(cancel).toBeInViewport({ ratio: 0.99 });
      await expect(confirm).toBeInViewport({ ratio: 0.99 });
      await password.fill('test-only');
      await confirm.click();
      await expect(dialog.getByRole('alert')).toBeVisible();
      await cancel.click();
      await expect(dialog).not.toBeVisible();
      await panel
        .getByRole('button', {
          name: fa ? 'تلاش مجدد برای همین پرداخت' : 'Retry this payment',
          exact: true,
        })
        .click();
      dialog = page.getByRole('dialog');
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      await expect(dialog).not.toBeVisible();
      await expect(panel.getByRole('status')).toContainText(transactionId);
      await expect(panel.getByRole('status')).toContainText(money);
      await expect(page.getByTestId(`invoice-card-${invoiceId}`)).toContainText(
        fa ? 'پرداخت‌شده' : 'Paid'
      );
      await expect(summary.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
      expect(requests).toHaveLength(3);
      expect(requests[1]).toEqual(requests[0]);
      expect(requests[2]).toEqual(requests[0]);
      expect(Object.keys(requests[0]!).sort()).toEqual([
        'expectedRemainingAmount',
        'expectedReviewHash',
        'idempotencyKey',
      ]);
      expect(requests[0]!.expectedRemainingAmount).toBe(amount);
      expect(requests[0]!.expectedReviewHash).toBe(financialReview(amount, balance).hash);
      expect(verifications).toBe(1);
    });

for (const locale of ['en', 'fa'] as const)
  test(`wallet payment retrieves the same receipt after a lost response (${locale})`, async ({
    page,
  }) => {
    const amount = '1000000',
      balance = '1200000';
    let paid = '0';
    await shell(page, locale, false, amount, () => paid);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes: unknown[] = [];
    let debits = 0;
    await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, async (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: {
            invoiceId,
            profileId,
            remainingAmount: amount,
            availableBalance: balance,
            canPay: true,
            review: financialReview(amount, balance),
          },
        });
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 1) {
        debits++;
        paid = amount;
        await held;
        return route.abort().catch(() => {});
      }
      expect(body).toEqual(writes[0]);
      return route.fulfill({
        json: {
          invoiceId,
          profileId,
          state: 'Paid',
          amount,
          walletTransactionId: transactionId,
          idempotencyKey: body.idempotencyKey,
          reviewHash: body.expectedReviewHash,
        },
      });
    });
    await page.goto(`/invoices/${invoiceId}`);
    const panel = page.locator('#wallet-invoice-payment');
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
    await panel.getByRole('button', { name: walletText('pay', locale), exact: true }).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await page.clock.install();
    await confirm.click();
    await expect.poll(() => writes.length).toBe(1);
    await page.clock.runFor(15_100);
    const warning = dialog.getByRole('alert');
    await expect(warning).toBeVisible();
    await expect(warning).toHaveText(confirmationText('unconfirmed', locale));
    expect(writes).toHaveLength(1);
    await expect(panel.getByRole('status')).toHaveCount(0);
    release();
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await panel.getByRole('button', { name: walletText('retry', locale), exact: true }).click();
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm.click();
    await expect(panel.getByRole('status')).toContainText(transactionId);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(debits).toBe(1);
  });

test('a changed invoice amount needs a new review and a newly captured request', async ({
  page,
}) => {
  let paid = '0';
  await shell(page, 'en', false, '100000', () => paid);
  const requests: Array<Record<string, unknown>> = [];
  await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          invoiceId,
          profileId,
          remainingAmount: (100000n - BigInt(paid)).toString(),
          availableBalance: '150000',
          canPay: paid !== '100000',
          review: financialReview('100000', '150000', paid),
        },
      });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    requests.push(body);
    if (requests.length === 1) {
      paid = '20000';
      return route.fulfill({ status: 409, json: {} });
    }
    paid = '100000';
    return route.fulfill({
      json: {
        ...body,
        invoiceId,
        profileId,
        state: 'Paid',
        amount: '80000',
        walletTransactionId: transactionId,
        reviewHash: body.expectedReviewHash,
      },
    });
  });
  await page.goto(`/invoices/${invoiceId}`);
  const panel = page.locator('#wallet-invoice-payment');
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true });
  await panel.getByRole('button', { name: 'Review wallet payment', exact: true }).click();
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
    'review the latest amount'
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await panel.getByRole('button', { name: 'Review latest amount', exact: true }).click();
  await expect(panel).toContainText('IRR 80,000');
  await panel.getByRole('button', { name: 'Review wallet payment', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('IRR 80,000');
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText('IRR 80,000');
  expect(requests[1]!.expectedRemainingAmount).toBe('80000');
  expect(requests[1]!.idempotencyKey).not.toBe(requests[0]!.idempotencyKey);
});

test('changed contract conditions require a new review even when the amount is unchanged', async ({
  page,
}) => {
  await shell(page, 'en', false, '100000', () => '0');
  let revision = 1;
  const requests: Array<Record<string, unknown>> = [];
  await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
    const review = financialReview('100000', '150000', '0', revision);
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          invoiceId,
          profileId,
          remainingAmount: '100000',
          availableBalance: '150000',
          canPay: true,
          review,
        },
      });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    requests.push(body);
    if (requests.length === 1) {
      revision = 2;
      return route.fulfill({ status: 409, json: {} });
    }
    expect(body.expectedReviewHash).toBe(review.hash);
    return route.fulfill({
      json: {
        ...body,
        invoiceId,
        profileId,
        state: 'Paid',
        amount: '100000',
        walletTransactionId: transactionId,
        reviewHash: review.hash,
      },
    });
  });
  await page.goto(`/invoices/${invoiceId}`);
  const panel = page.locator('#wallet-invoice-payment');
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true });
  await panel.getByRole('button', { name: 'Review wallet payment', exact: true }).click();
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await panel.getByRole('button', { name: 'Review latest amount', exact: true }).click();
  await panel.getByRole('button', { name: 'Review wallet payment', exact: true }).click();
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText(transactionId);
  expect(requests[1]!.expectedRemainingAmount).toBe(requests[0]!.expectedRemainingAmount);
  expect(requests[1]!.expectedReviewHash).not.toBe(requests[0]!.expectedReviewHash);
  expect(requests[1]!.idempotencyKey).not.toBe(requests[0]!.idempotencyKey);
});

test('wallet confirmation shares loaded dates and blocks payment while timezone recovery is needed', async ({
  page,
}) => {
  await shell(page, 'en', false, '100000', () => '0');
  let timezoneFails = true,
    timezoneReads = 0,
    payments = 0;
  await page.route('**/api/user/settings/timezone', (route) => {
    timezoneReads++;
    return route.fulfill({
      status: timezoneFails ? 503 : 200,
      json: timezoneFails ? {} : { timezone: 'Asia/Tehran' },
    });
  });
  const review = financialReview('100000', '150000');
  await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          invoiceId,
          profileId,
          remainingAmount: '100000',
          availableBalance: '150000',
          canPay: true,
          review,
        },
      });
    payments++;
    return route.fulfill({
      json: {
        ...route.request().postDataJSON(),
        invoiceId,
        profileId,
        state: 'Paid',
        amount: '100000',
        walletTransactionId: transactionId,
        reviewHash: review.hash,
      },
    });
  });
  await page.goto(`/invoices/${invoiceId}`);
  const panel = page.locator('#wallet-invoice-payment');
  const open = panel.getByRole('button', { name: 'Review wallet payment', exact: true });
  await expect(panel.getByRole('alert')).toContainText('Failed to load timezone');
  await expect(open).toBeDisabled();
  timezoneFails = false;
  await panel.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(open).toBeEnabled();
  const readsBeforeDialog = timezoneReads;
  await open.click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Confirm', exact: true });
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await expect(confirm).toBeEnabled();
  await expect(dialog).not.toContainText('Time unavailable');
  expect(timezoneReads).toBe(readsBeforeDialog);
  timezoneFails = true;
  await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
  await expect(dialog.getByRole('alert')).toContainText('Failed to load timezone');
  await expect(confirm).toBeDisabled();
  await dialog.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
  expect(payments).toBe(0);
  timezoneFails = false;
  await dialog.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(confirm).toBeEnabled();
  await expect(dialog).not.toContainText('Time unavailable');
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText(transactionId);
  expect(payments).toBe(1);
});

test('an incomplete or foreign financial review cannot enable payment', async ({ page }) => {
  await shell(page, 'en', false, '100000', () => '0');
  let foreign = false;
  await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
    expect(route.request().method()).toBe('GET');
    const review = financialReview('100000', '150000');
    if (foreign) review.scope.profileId = transactionId;
    return route.fulfill({
      json: {
        invoiceId,
        profileId,
        remainingAmount: '100000',
        availableBalance: '150000',
        canPay: true,
        ...(foreign ? { review } : {}),
      },
    });
  });
  await page.goto(`/invoices/${invoiceId}`);
  const panel = page.locator('#wallet-invoice-payment');
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Review wallet payment', exact: true })
  ).toBeDisabled();
  foreign = true;
  await panel.getByRole('button', { name: 'Review latest amount', exact: true }).click();
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Review wallet payment', exact: true })
  ).toBeDisabled();
});

test('legacy invoice reviews disclose missing breakdowns and remaining contract prerequisites', async ({
  page,
}) => {
  await shell(page, 'en', false, '100000', () => '0');
  const review = financialReview('100000', '150000');
  review.data.lines = [];
  review.data.totals = null;
  review.data.profile.title = '';
  review.data.invoice.serviceType = null;
  Object.assign(review.data.contracts[0]!, {
    serviceType: 'solar',
    state: 'Signed',
    initialInvoice: false,
    paymentRequired: false,
    signatureRequired: true,
    serviceStartRequired: true,
    serviceStartsAt: '2026-10-01T00:00:00.000Z',
    serviceEndsAt: '2027-10-01T00:00:00.000Z',
    cancellationRefund: 'staff_decision',
  });
  review.hash = createHash('sha256').update(JSON.stringify(review.data)).digest('hex');
  await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          invoiceId,
          profileId,
          remainingAmount: '100000',
          availableBalance: '150000',
          canPay: true,
          review,
        },
      });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(body.expectedReviewHash).toBe(review.hash);
    return route.fulfill({
      json: {
        ...body,
        invoiceId,
        profileId,
        state: 'Paid',
        amount: '100000',
        walletTransactionId: transactionId,
        reviewHash: review.hash,
      },
    });
  });
  await page.goto(`/invoices/${invoiceId}`);
  const panel = page.locator('#wallet-invoice-payment');
  await expect(panel).toContainText('no stored item breakdown');
  await panel.getByRole('button', { name: 'Review wallet payment', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('no stored item breakdown');
  await expect(dialog).toContainText('Signature is required');
  await expect(dialog).toContainText('start date must be reached');
  await expect(dialog).toContainText('Refunds on cancellation require a staff decision');
  const confirm = dialog.getByRole('button', { name: 'Confirm', exact: true });
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, 'en', 'financial');
  await confirm.click();
  await expect(panel.getByRole('status')).toContainText(transactionId);
});
