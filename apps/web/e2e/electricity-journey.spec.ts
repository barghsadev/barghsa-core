import { selectAddressLocation } from './address-location-fixture';
import { randomUUID } from 'node:crypto';
import { test, expect } from './upload-fixture';
import { t } from '@barghsa/i18n/app';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import { electricityPaymentReview } from './electricity-payment-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { fullNavigation } from './navigation-fixture';
import {
  bankJourneyReceipt,
  bankRefundReason,
  runElectricityBankRefund,
  type BankJourneyOrder,
  type BankJourneyStage,
} from './electricity-bank-refund-fixture';

const profileId = '11111111-1111-4111-8111-111111111111';
const orderId = '66666666-6666-4666-8666-666666666666';
const contractId = '77777777-7777-4777-8777-777777777777';
const invoiceId = '88888888-8888-4888-8888-888888888888';
const versionId = '99999999-9999-4999-8999-999999999999';
const transactionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const submittedAt = '2026-09-23T10:00:00.000Z';
const address = {
  id: '22222222-2222-4222-8222-222222222222',
  profileId,
  provinceId: '33333333-3333-4333-8333-333333333333',
  cityId: '44444444-4444-4444-8444-444444444444',
  fullAddress: 'Electricity Street',
  postalCode: '1234567890',
  mainAddress: true,
  createdAt: submittedAt,
  updatedAt: submittedAt,
};
const addedAddress = {
  ...address,
  id: '99999999-9999-4999-8999-999999999999',
  fullAddress: 'New Power Street',
  postalCode: '9876543210',
  mainAddress: false,
};
const products = (['thermal', 'green', 'free_market', 'energy_saving'] as const).map(
  (systemKey, index) => ({
    id: `${index + 5}5555555-5555-4555-8555-555555555555`,
    systemKey,
    title: { en: systemKey, fa: `برق ${systemKey}` },
    description: null,
    status: 'active',
    price: String((index + 1) * 100000),
    orderable: true,
    simpleOrderable: index === 0,
    simpleOrderBlockReasons: [],
    limits: { minKwh: '0', maxKwh: '10000' },
  })
);

for (const [locale, funding] of [
  ['en', 'wallet'],
  ['fa', 'wallet'],
  ['fa', 'bank'],
] as const) {
  const title =
    funding === 'bank'
      ? 'advanced electricity confirms a bank receipt and refunds the rejected order'
      : 'advanced electricity journey follows a localized bundle through payment and contract tracking';
  test(`${title} (${locale})`, async ({ page, uploadReceiver }) => {
    if (funding === 'bank') test.setTimeout(60_000);
    const bank = {
      stage: 'unsubmitted' as BankJourneyStage,
      context: 'customer' as 'customer' | 'staff',
    };
    await page.clock.setFixedTime(new Date('2026-09-23T10:00:00.000Z'));
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          isStaff: bank.context === 'staff',
          userId: bank.context === 'staff' ? 'finance-reviewer' : 'buyer',
          requiresTosAcceptance: false,
          ...(funding === 'bank'
            ? { operatingContext: bank.context, navigation: fullNavigation(bank.context, 'LEGAL') }
            : {}),
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            {
              id: profileId,
              profileType: 'LEGAL',
              title: 'Buyer',
              isDefault: true,
              status: 'ACTIVE',
              firstName: null,
              lastName: null,
              nationalId: null,
            },
          ],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/profiles/verification-status', (route) =>
      route.fulfill({
        json: {
          activeProfileId: profileId,
          activeProfileName: 'Advanced Buyer Ltd',
          profileStatus: 'ACTIVE',
          verificationRequired: true,
          isVerified: true,
        },
      })
    );
    await page.route('**/api/products/electricity', (route) => route.fulfill({ json: products }));
    await page.route('**/api/electricity/periods/advanced', (route) =>
      route.fulfill({
        json: {
          limits: { leadTimeDays: 0, maxContractDuration: 24 },
          mandatoryGreenEnabled: true,
        },
      })
    );
    const savedAddresses = [address];
    await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId, canEdit: true } })
    );
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (route.request().method() === 'POST') {
        savedAddresses.push(addedAddress);
        return route.fulfill({ status: 201, json: addedAddress });
      }
      return route.fulfill({ json: { addresses: savedAddresses } });
    });
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({
        json: [{ id: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' }],
      })
    );
    await page.route(`**/api/geography/provinces/${address.provinceId}/cities`, (route) =>
      route.fulfill({
        json: [
          {
            id: address.cityId,
            provinceId: address.provinceId,
            nameFa: 'تهران',
            nameEn: 'Tehran',
          },
        ],
      })
    );
    const drafts: Array<Record<string, unknown>> = [];
    let draftRevision: string | null = null;
    let reviewComplete = false;
    let paid = false;
    const bankSettled = () => ['confirmed', 'processing', 'completed'].includes(bank.stage);
    const invoiceState = () =>
      bank.stage === 'completed'
        ? 'Refunded'
        : bank.stage === 'submitted'
          ? 'PaymentUnderReview'
          : paid || bankSettled()
            ? 'Paid'
            : 'Unpaid';
    await page.route('**/api/electricity/drafts/advanced/guarded?*', (route) =>
      route.fulfill({
        json: {
          ...(drafts.at(-1) ?? { currentStep: 1, data: null, updatedAt: null }),
          revision: draftRevision,
        },
      })
    );
    await page.route('**/api/electricity/drafts/advanced/guarded', (route) => {
      expect(route.request().headers()['x-draft-revision']).toBe(draftRevision ?? 'initial');
      drafts.push(route.request().postDataJSON());
      draftRevision = randomUUID();
      return route.fulfill({
        json: { ...drafts.at(-1), updatedAt: '2026-09-23T10:00:00.000Z', revision: draftRevision },
      });
    });
    const previews: Array<Record<string, unknown>> = [];
    let reviewedTotal = '0';
    let reviewedQuantity = '0';
    let reviewedPricing: BankJourneyOrder['pricingSnapshot'] | undefined;
    const paymentReview = () =>
      electricityPaymentReview({
        profileId,
        orderId,
        invoiceId,
        contractId,
        versionId,
        transactionId,
        amount: reviewedTotal,
        availableBalance: '3000000',
        submittedAt,
      });
    await page.route('**/api/electricity/preview/advanced', (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      previews.push(body);
      const quantities = body.quantities as Record<string, string>;
      const thermal = Number(quantities.thermal);
      const green = Math.ceil(thermal / 24);
      const totalKwh =
        thermal + green + Number(quantities.free_market) + Number(quantities.energy_saving);
      const lines = (
        [
          ['thermal', thermal, '100000'],
          ['green', green, '200000'],
          ['free_market', Number(quantities.free_market), '300000'],
          ['energy_saving', Number(quantities.energy_saving), '400000'],
        ] as const
      )
        .filter((line) => Number(line[1]) > 0)
        .map(([systemKey, quantityKwh, unitPriceIrR]) => ({
          systemKey,
          quantityKwh: String(quantityKwh),
          unitPriceIrR,
          subtotalIrR: String(Number(quantityKwh) * Number(unitPriceIrR)),
          discountIrR: '0',
          vatIrR: '0',
          totalIrR: String(Number(quantityKwh) * Number(unitPriceIrR)),
        }));
      const total = lines.reduce((sum, line) => sum + Number(line.subtotalIrR), 0);
      reviewedTotal = String(total);
      reviewedQuantity = String(totalKwh);
      reviewedPricing = {
        subtotalIrR: reviewedTotal,
        discountIrR: '0',
        vatIrR: '0',
        lines: lines.map((line) => ({
          ...line,
          productId: products.find((product) => product.systemKey === line.systemKey)!.id,
          vatRateBasisPoints: 0,
          netIrR: line.subtotalIrR,
        })),
      };
      return route.fulfill({
        json: {
          reviewDigest: 'a'.repeat(64),
          periodStart: body.startAt,
          periodEnd: body.endAt,
          durationHours: String(
            (new Date(body.endAt as string).getTime() -
              new Date(body.startAt as string).getTime()) /
              3_600_000
          ),
          totalKwh: String(totalKwh),
          averagePowerKw: '0.02',
          greenRuleApplies: thermal > 0,
          mandatoryGreenEnabled: true,
          walletBalanceIrR: '3000000',
          lines,
          subtotalIrR: String(total),
          discountIrR: '0',
          vatIrR: '0',
          totalIrR: String(total),
        },
      });
    });
    const submissions: Array<Record<string, unknown>> = [];
    await page.route('**/api/electricity/orders/advanced', (route) => {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({
        status: 201,
        json: { orderId, contractId, invoiceId },
      });
    });

    await page.route(`**/api/electricity/orders/${orderId}`, (route) => {
      const rejected = bank.stage === 'processing' || bank.stage === 'completed';
      return route.fulfill({
        json: {
          orderId,
          profileId,
          commercialStatus: rejected ? 'CANCELLED' : reviewComplete ? 'CONFIRMED' : 'PENDING',
          electricityStatus: rejected
            ? 'rejected'
            : reviewComplete
              ? 'approved'
              : 'awaiting_staff_review',
          financialStatus:
            bank.stage === 'completed'
              ? 'refunded'
              : bank.stage === 'processing'
                ? 'refund_pending'
                : bank.stage === 'submitted'
                  ? 'payment_under_review'
                  : paid || bankSettled()
                    ? 'paid'
                    : 'unpaid',
          nextAction:
            bank.stage === 'completed'
              ? 'none'
              : bank.stage === 'processing'
                ? 'await_refund'
                : bank.stage === 'submitted'
                  ? 'await_payment_review'
                  : paid || bankSettled()
                    ? 'accept_contract'
                    : reviewComplete
                      ? 'pay_invoice'
                      : 'await_review',
          periodStart: previews.at(-1)?.startAt,
          periodEnd: previews.at(-1)?.endAt,
          totalKwh: '14',
          fullAddress: address.fullAddress,
          postalCode: address.postalCode,
          contractId,
          contractState: rejected
            ? 'Rejected'
            : paid || bankSettled()
              ? 'AwaitingCustomerAcceptance'
              : reviewComplete
                ? 'AwaitingPayment'
                : 'AwaitingStaffReview',
          versionId,
          invoiceId,
          invoiceState: invoiceState(),
          totalIrR: reviewedTotal,
          paidIrR: paid || bankSettled() ? reviewedTotal : '0',
          refundedIrR: bank.stage === 'completed' ? reviewedTotal : '0',
          ...(rejected
            ? {
                refundStatus: bank.stage,
                refundReason: bankRefundReason,
                financiallyClosed: bank.stage === 'completed',
              }
            : {}),
          lines: [
            {
              productId: products[0]!.id,
              systemKey: 'thermal',
              title: products[0]!.title,
              quantityKwh: '10',
              unitPriceIrR: '100000',
              lineTotalIrR: '1000000',
            },
            {
              productId: products[1]!.id,
              systemKey: 'green',
              title: products[1]!.title,
              quantityKwh: '1',
              unitPriceIrR: '200000',
              lineTotalIrR: '200000',
            },
            {
              productId: products[2]!.id,
              systemKey: 'free_market',
              title: products[2]!.title,
              quantityKwh: '3',
              unitPriceIrR: '300000',
              lineTotalIrR: '900000',
            },
          ],
          timeline: [],
        },
      });
    });
    await page.route(`**/api/invoices/${invoiceId}`, (route) => {
      const invoice = {
        invoiceId,
        role: 'original',
        state: invoiceState(),
        totalAmount: reviewedTotal,
        paidAmount: paid || bankSettled() ? reviewedTotal : '0',
        refundedAmount: bank.stage === 'completed' ? reviewedTotal : '0',
        accountingAmount: reviewedTotal,
        adjustmentKind: null,
        issuedAt: submittedAt,
        payableFrom: submittedAt,
        dueAt: '2026-09-30T10:00:00.000Z',
        dueAtOverrideReason: null,
        cancelledAt: null,
        createdAt: submittedAt,
        replacesInvoiceId: null,
        adjustmentForInvoiceId: null,
        explanation: null,
        lines: [],
      };
      return route.fulfill({
        json: {
          viewedInvoiceId: invoiceId,
          originalInvoiceId: invoiceId,
          electricityOrderId: orderId,
          consultationId: null,
          invoice,
          chain: [invoice],
          payments: [],
          bankReceipts: bankJourneyReceipt(bank.stage, reviewedTotal, submittedAt),
          refunds: [],
        },
      });
    });
    const payments: Array<Record<string, unknown>> = [];
    await page.route(`**/api/invoices/${invoiceId}/wallet-payment`, (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: {
            invoiceId,
            profileId,
            remainingAmount: reviewedTotal,
            availableBalance: '3000000',
            canPay: !paid && bank.stage === 'unsubmitted',
            review: paymentReview(),
          },
        });
      const body = route.request().postDataJSON() as Record<string, unknown>;
      payments.push(body);
      paid = true;
      return route.fulfill({
        json: {
          ...body,
          invoiceId,
          profileId,
          state: 'Paid',
          amount: reviewedTotal,
          walletTransactionId: transactionId,
          reviewHash: paymentReview().hash,
        },
      });
    });
    const contractVersion = () => ({
      id: versionId,
      versionNumber: 1,
      content: { text: 'Published advanced electricity terms', price: reviewedTotal },
      changeDescription: 'Initial electricity contract',
      createdAt: submittedAt,
      createdBy: 'staff-reviewer',
      acceptedAt: null,
    });
    await page.route('**/api/contracts?*', (route) =>
      route.fulfill({
        json: {
          contracts: [
            {
              id: contractId,
              serviceType: 'electricity',
              state: 'AwaitingCustomerAcceptance',
              versionId,
              versionNumber: 1,
            },
          ],
          nextBefore: null,
        },
      })
    );
    await page.route(`**/api/contracts/${contractId}`, (route) =>
      route.fulfill({
        json: {
          id: contractId,
          profileId,
          serviceType: 'electricity',
          state: 'AwaitingCustomerAcceptance',
          version: contractVersion(),
          canAccept: true,
        },
      })
    );
    await page.route(`**/api/contracts/${contractId}/signature?*`, (route) =>
      route.fulfill({
        json: {
          contractId,
          versionId,
          state: 'AwaitingCustomerAcceptance',
          isCurrent: true,
          isAmendment: false,
          canRequest: false,
          canRecord: false,
          request: null,
          signature: null,
        },
      })
    );
    await page.route(`**/api/contracts/${contractId}/activation?*`, (route) =>
      route.fulfill({
        json: {
          contractId,
          versionId,
          state: 'AwaitingCustomerAcceptance',
          isCurrent: true,
          ready: false,
          ruleRevision: 1,
          initialInvoiceId: invoiceId,
          serviceStartsAt: null,
          serviceEndsAt: null,
          evaluatedAt: submittedAt,
          checks: [],
        },
      })
    );
    await page.route(`**/api/contracts/${contractId}/versions`, (route) =>
      route.fulfill({ json: { versions: [contractVersion()], nextBefore: null } })
    );

    await page.goto('/electricity');
    await page
      .getByRole('link', {
        name: locale === 'fa' ? 'سفارش پیشرفته' : 'Advanced order',
        exact: true,
      })
      .click();
    await expect(
      page.getByRole('heading', {
        name: locale === 'fa' ? 'سفارش پیشرفته برق' : 'Advanced electricity order',
      })
    ).toBeVisible();
    const wizard = page.locator('main [dir]').first();
    await expect(wizard).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
    const next = page.getByRole('button', {
      name: locale === 'fa' ? 'ادامه' : 'Continue',
      exact: true,
    });
    await next.click();
    await page.locator('#advanced-thermal').fill('10');
    await page.locator('#advanced-free_market').fill('3');
    await expect(page.locator('#advanced-green')).toBeDisabled();
    await expect(page.locator('#advanced-green')).toHaveValue('1');
    await expect(next).toBeEnabled();
    await next.click();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\/advanced\?step=4$/);
    const deliveryStart = wizard.locator('time').first();
    await expect(deliveryStart).toHaveAttribute('datetime', String(previews.at(-1)?.startAt));
    await expect(deliveryStart).toContainText(locale === 'fa' ? 'مهر' : 'Mehr');
    await expect(wizard).toContainText(locale === 'fa' ? 'موجودی کیف پول' : 'Wallet balance');
    const deliveryBreakdown = wizard.getByText(t('electricity.order.detail.lines', locale), {
      exact: true,
    });
    const deliveryLine = wizard.getByText(locale === 'fa' ? /جمع قلم/ : /Line total/).first();
    await expect(deliveryLine).toBeHidden();
    await deliveryBreakdown.press('Enter');
    await expect(deliveryLine).toBeVisible();
    await deliveryBreakdown.press('Enter');
    await wizard
      .locator('details')
      .filter({ has: page.locator('#advanced-gift') })
      .locator('summary')
      .press('Enter');
    await page
      .getByRole('textbox', {
        name: locale === 'fa' ? 'کد هدیه (اختیاری)' : 'Gift code (optional)',
      })
      .fill('POWER');
    await expect.poll(() => previews.at(-1)?.giftCode).toBe('POWER');
    await expect(wizard).toContainText(address.fullAddress);
    // The fixed-date fixture can leave draft notifications over the mobile form footer.
    for (const dismiss of await page.locator('[data-sonner-toast] [data-close-button]').all())
      await dismiss.click();

    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
      })
      .click();
    await expect(page).toHaveURL(/\/settings\/addresses\/new\?/);
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-1'),
      locale === 'fa' ? 'تهران' : 'Tehran'
    );
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-2'),
      locale === 'fa' ? 'تهران' : 'Tehran'
    );
    await page.locator('#addresses-field-3').fill(addedAddress.fullAddress);
    await page.locator('#addresses-field-4').fill(addedAddress.postalCode);
    // The journey freezes Date/timers; expire the prior success toast as production would.
    await page.clock.runFor(5_000);
    await page
      .getByRole('button', { name: addressWorkspaceText('saveAndReturn', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\/advanced\?step=4$/);
    await expect(wizard).toContainText(addedAddress.fullAddress);
    await expect(
      wizard.getByRole('radiogroup', {
        name: t('electricity.order.selectAddress', locale),
        exact: true,
      })
    ).toHaveAttribute('aria-required', 'true');
    await page.locator('input[name="addressId"]').nth(1).check();
    await next.click();
    await expect(wizard.getByText('Advanced Buyer Ltd', { exact: true })).toBeVisible();
    const finalPrice = wizard.locator('[data-review-section=price]');
    const lineTotal = finalPrice.getByText(locale === 'fa' ? /جمع قلم/ : /Line total/).first();
    await expect(
      finalPrice.getByText(t('electricity.order.total', locale), { exact: true })
    ).toBeVisible();
    await expect(lineTotal).toBeHidden();
    await finalPrice
      .getByText(t('electricity.order.detail.lines', locale), { exact: true })
      .press('Enter');
    await expect(lineTotal).toBeVisible();
    const submit = page.getByRole('button', {
      name: locale === 'fa' ? 'ثبت سفارش' : 'Submit Order',
      exact: true,
    });
    await expect(submit).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
    await submit.click();
    await expect(page).toHaveURL(/\/electricity\/orders\/66666666-/);
    await expect(
      page.locator('[data-sonner-toast][data-type=success]').filter({
        hasText: t('electricity.order.success.create', locale),
      })
    ).toBeVisible();
    await expect(page.locator(`a[href="/invoices/${invoiceId}"]`)).toBeVisible();
    expect(drafts.map((draft) => draft.currentStep)).toEqual([2, 4, 4, 5]);
    expect(submissions).toHaveLength(1);
    expect(submissions[0]).toMatchObject({
      profileId,
      expectedQuoteDigest: 'a'.repeat(64),
      quantities: { thermal: '10', green: '0', free_market: '3', energy_saving: '0' },
      giftCode: 'POWER',
      address: {
        provinceId: addedAddress.provinceId,
        cityId: addedAddress.cityId,
        fullAddress: addedAddress.fullAddress,
        postalCode: addedAddress.postalCode,
      },
    });
    await expect(page.getByText(products[1]!.title[locale])).toBeVisible();
    await expect(page.getByText(products[2]!.title[locale])).toBeVisible();

    // Staff approval is verified in the API suite; resume the customer journey after it.
    reviewComplete = true;
    await page.reload();
    await expect(page.getByRole('region', { name: t('workflow.summary', locale) })).toContainText(
      t('electricity.order.nextAction.pay_invoice', locale)
    );
    await page
      .getByRole('region', { name: t('workflow.summary', locale) })
      .getByRole('link', { name: t('electricity.order.nextAction.pay_invoice', locale) })
      .click();
    if (funding === 'bank') {
      expect(reviewedPricing).toBeDefined();
      await runElectricityBankRefund(
        page,
        locale,
        {
          orderId,
          profileId,
          contractId,
          versionId,
          invoiceId,
          amount: reviewedTotal,
          totalKwh: reviewedQuantity,
          pricingSnapshot: reviewedPricing!,
          periodStart: previews.at(-1)!.startAt as string,
          periodEnd: previews.at(-1)!.endAt as string,
          submittedAt,
        },
        bank,
        uploadReceiver
      );
      expect(payments).toHaveLength(0);
      return;
    }
    const wallet = page.locator('#wallet-invoice-payment');
    await wallet
      .getByRole('button', {
        name: locale === 'fa' ? 'بررسی پرداخت از کیف پول' : 'Review wallet payment',
        exact: true,
      })
      .click();
    const pay = page.getByRole('dialog').getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await expect(pay).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
    await pay.click();
    await expect(wallet.getByRole('status')).toContainText(transactionId);
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      expectedRemainingAmount: reviewedTotal,
      expectedReviewHash: paymentReview().hash,
    });
    await page
      .getByRole('link', { name: t('invoices.details.backToElectricityOrder', locale) })
      .click();
    await expect(page.getByRole('region', { name: t('workflow.summary', locale) })).toContainText(
      t('electricity.order.nextAction.accept_contract', locale)
    );
    await page
      .getByRole('link', { name: t('electricity.order.nextAction.accept_contract', locale) })
      .click();
    await expect(page).toHaveURL(new RegExp(`/contracts/${contractId}$`));
    await expect(page.getByText('Published advanced electricity terms')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Published advanced electricity terms')).toBeVisible();
    if (locale === 'fa' && process.env.BARGHSA_SCREENSHOT_DIR) {
      const previousViewport = page.viewportSize()!;
      await page.setViewportSize({ width: 1280, height: 1800 });
      const main = await page.locator('main').boundingBox();
      const acceptance = await page
        .getByRole('link', { name: 'بررسی و پذیرش', exact: true })
        .boundingBox();
      expect(main).not.toBeNull();
      expect(acceptance).not.toBeNull();
      await page.screenshot({
        path: `${process.env.BARGHSA_SCREENSHOT_DIR}/customer-contract-link-fa.png`,
        clip: {
          x: main!.x,
          y: main!.y,
          width: main!.width,
          height: acceptance!.y + acceptance!.height - main!.y + 32,
        },
      });
      await page.setViewportSize(previousViewport);
    }
    await page
      .getByRole('link', {
        name: locale === 'fa' ? 'بازگشت به قراردادها' : 'Back to contracts',
        exact: true,
      })
      .click();
    await expect(page).toHaveURL('/contracts');
    await expect(page.getByText('Published advanced electricity terms')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/contracts/${contractId}$`));
    await expect(page.getByText('Published advanced electricity terms')).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL('/contracts');
    await expect(page.getByText('Published advanced electricity terms')).toHaveCount(0);
  });
}

test('electricity order, paid invoice and published contract keep the selected language', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('barghsa.locale', 'en'));
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({ json: { isStaff: false, userId: 'buyer', requiresTosAcceptance: false } })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          {
            id: profileId,
            profileType: 'LEGAL',
            title: 'Buyer',
            isDefault: true,
            status: 'ACTIVE',
            firstName: null,
            lastName: null,
            nationalId: null,
          },
        ],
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
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/electricity/orders?*', (route) =>
    route.fulfill({
      json: {
        orders: [
          {
            orderId,
            electricityStatus: 'approved',
            financialStatus: 'paid',
            nextAction: 'accept_contract',
            submittedAt: '2026-09-23T10:00:00.000Z',
            periodStart: '2026-10-01T00:00:00.000Z',
            periodEnd: '2026-10-08T00:00:00.000Z',
            totalKwh: '10',
            totalIrR: '1000000',
          },
        ],
        nextBefore: null,
      },
    })
  );
  const invoice = {
    invoiceId,
    role: 'original',
    state: 'Paid',
    totalAmount: '1000000',
    paidAmount: '1000000',
    refundedAmount: '0',
    accountingAmount: '1000000',
    adjustmentKind: null,
    issuedAt: '2026-09-23T10:00:00.000Z',
    payableFrom: '2026-09-23T10:00:00.000Z',
    dueAt: '2026-09-30T10:00:00.000Z',
    dueAtOverrideReason: null,
    cancelledAt: null,
    createdAt: '2026-09-23T10:00:00.000Z',
    replacesInvoiceId: null,
    adjustmentForInvoiceId: null,
    explanation: null,
    lines: [],
  };
  await page.route(`**/api/invoices/${invoiceId}`, (route) =>
    route.fulfill({
      json: {
        viewedInvoiceId: invoiceId,
        originalInvoiceId: invoiceId,
        electricityOrderId: orderId,
        consultationId: null,
        invoice,
        chain: [invoice],
        payments: [],
        bankReceipts: [],
        refunds: [],
      },
    })
  );
  await page.route(`**/api/electricity/orders/${orderId}`, (route) =>
    route.fulfill({
      json: {
        orderId,
        profileId,
        commercialStatus: 'CONFIRMED',
        electricityStatus: 'approved',
        financialStatus: 'paid',
        nextAction: 'accept_contract',
        periodStart: '2026-10-01T00:00:00.000Z',
        periodEnd: '2026-10-08T00:00:00.000Z',
        totalKwh: '10',
        fullAddress: address.fullAddress,
        postalCode: address.postalCode,
        contractId,
        contractState: 'AwaitingCustomerAcceptance',
        versionId: '99999999-9999-4999-8999-999999999999',
        invoiceId,
        invoiceState: 'Paid',
        totalIrR: '1000000',
        paidIrR: '1000000',
        refundedIrR: '0',
        lines: [],
        timeline: [],
      },
    })
  );

  await page.goto('/electricity/orders');
  await expect(page.getByRole('heading', { name: 'Electricity orders' })).toBeVisible();
  await page.getByRole('link', { name: new RegExp(orderId) }).click();
  await expect(page).toHaveURL(new RegExp(`/electricity/orders/${orderId}$`));
  await page.getByRole('link', { name: new RegExp(invoiceId) }).click();
  await expect(page.getByRole('heading', { name: 'Invoice details' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to electricity order' }).click();
  await expect(page).toHaveURL(new RegExp(`/electricity/orders/${orderId}$`));
  await expect(page.getByRole('region', { name: 'Status and next action' })).toContainText(
    'Review and accept the published contract'
  );
  await expect(
    page.getByRole('link', { name: 'Review and accept the published contract.' })
  ).toHaveAttribute('href', `/contracts/${contractId}`);
  await page.getByRole('link', { name: 'Review and accept the published contract.' }).click();
  await expect(page).toHaveURL(new RegExp(`/contracts/${contractId}$`));
  await expect(page.getByRole('heading', { name: 'Contracts' })).toBeVisible();
});
