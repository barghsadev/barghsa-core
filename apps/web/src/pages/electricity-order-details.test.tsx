import type * as RouterModule from '@tanstack/react-router';
import { electricityCancellationText } from '@barghsa/i18n/electricity-cancellation-customer';
import { approveVisibleConfirmation } from '../test/confirmation.js';
import { QueryProvider } from '../test/query-provider.js';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ElectricityOrderDetailsPage } from './ElectricityOrderDetailsPage.js';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import { t } from '@barghsa/i18n/app';
import { fireEvent, within } from '@testing-library/react';

async function exerciseCancellation(
  outcome: 'confirmed' | 'retry' | 'already-cancelled' | 'step-up required'
) {
  const uncertain = outcome === 'retry' || outcome === 'already-cancelled';
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const orderId = '11111111-1111-7111-8111-111111111111';
  const profileId = '22222222-2222-7222-8222-222222222222';
  const contractId = '33333333-3333-7333-8333-333333333333';
  const versionId = '44444444-4444-7444-8444-444444444444';
  const invoiceId = '55555555-5555-7555-8555-555555555555';
  const periodStart = '2026-09-23T00:00:00.000Z';
  const periodEnd = '2026-09-30T00:00:00.000Z';
  const detail = {
    orderId,
    profileId,
    profileName: 'Buyer Company',
    mode: 'simple',
    commercialStatus: 'PENDING',
    electricityStatus: 'awaiting_staff_review',
    financialStatus: 'partially_funded',
    nextAction: 'await_review',
    periodStart,
    periodEnd,
    totalKwh: '10',
    fullAddress: 'Electricity Street',
    postalCode: '1234567890',
    provinceId: '66666666-6666-7666-8666-666666666666',
    cityId: '77777777-7777-7777-8777-777777777777',
    contractId,
    contractState: 'AwaitingStaffReview',
    versionId,
    invoiceId,
    invoiceState: 'PartiallyFunded',
    totalIrR: '1000',
    paidIrR: '500',
    refundedIrR: '0',
    lines: [
      {
        productId: '88888888-8888-7888-8888-888888888888',
        systemKey: 'thermal',
        title: { en: 'Thermal' },
        quantityKwh: '10',
        unitPriceIrR: '100',
        lineTotalIrR: '1000',
      },
    ],
    pricingSnapshot: {
      lines: [
        {
          productId: '88888888-8888-7888-8888-888888888888',
          subtotalIrR: '1000',
          discountIrR: '100',
          netIrR: '800',
          vatIrR: '1876',
        },
      ],
    },
  };
  const pricingLine = {
    systemKey: 'thermal',
    quantityKwh: '10',
    unitPriceIrR: '100',
    discountIrR: '100',
    netIrR: '900',
    vatIrR: '100',
  };
  const review = {
    schemaVersion: 1,
    scope: { action: 'electricity.customer-cancel', profileId, resourceId: orderId },
    data: {
      reason: 'No longer needed',
      profileName: 'Buyer Company',
      commercialStatus: 'awaiting_staff_review',
      contractId,
      contractState: 'AwaitingStaffReview',
      versionId,
      contractSnapshot: {},
      invoiceId,
      invoiceState: 'PartiallyFunded',
      invoiceTotal: '1000',
      paidAmount: '500',
      refundedAmount: '0',
      pendingRefundAmount: '0',
      periodStart,
      periodEnd,
      totalKwh: '10',
      pricingSnapshot: {
        lines: [
          pricingLine,
          null,
          'PRIVATE_MALFORMED_LINE',
          ...Object.keys(pricingLine).map((field) => ({
            ...pricingLine,
            systemKey: 'PRIVATE_MALFORMED_LINE',
            [field]: null,
          })),
        ],
      },
      outcome: 'refund_obligation',
      refundAmount: '500',
      releasesGiftCode: false,
    },
    hash: 'c'.repeat(64),
  };
  let reviewAttempts = 0;
  let statusChecks = 0;
  let releaseReceipt!: (value: unknown) => void;
  const firstReceipt = new Promise((resolve) => {
    releaseReceipt = resolve;
  });
  const cancellationReceipt = {
    orderId,
    status: 'cancelled',
    refundId: 'f1000000-0000-4000-8000-000000000001',
  };
  const cancellationWrites: Array<RequestInit | undefined> = [];
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('/cancel-review') && ++reviewAttempts === 1)
      return new Promise<Response>(() => {});
    if (url.endsWith('/cancel')) {
      cancellationWrites.push(_init);
      if (outcome === 'step-up required') return new Response(null, { status: 403 });
      const response = Response.json(cancellationReceipt);
      if (uncertain && cancellationWrites.length === 1) response.json = () => firstReceipt;
      return response;
    }
    if (url === `/api/electricity/orders/${orderId}` && cancellationWrites.length === 1) {
      statusChecks++;
      if (outcome === 'retry') {
        if (statusChecks === 1) return new Response(null, { status: 503 });
        if (statusChecks === 2) return Response.json({ ...detail, electricityStatus: null });
      }
      if (outcome === 'already-cancelled')
        return Response.json({ ...detail, electricityStatus: 'cancelled' });
    }
    return new Response(
      JSON.stringify(
        url === '/api/user/settings/timezone'
          ? { timezone: 'Asia/Tehran' }
          : url.endsWith('/cancel-review')
            ? review
            : url.includes('/comments')
              ? { comments: [], nextBefore: null }
              : detail
      ),
      { headers: { 'Content-Type': 'application/json' } }
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          <ElectricityOrderDetailsPage orderId={orderId} />
        </QueryProvider>
      )
    );
    expect(container.textContent).toContain('Thermal · 10 kWh');
    expect(container.textContent).not.toContain('1876');
    expect(container.querySelector('a[href$="/cancel"]')).not.toBeNull();
    await act(async () =>
      root.render(
        <QueryProvider>
          <ElectricityOrderDetailsPage key="cancel" orderId={orderId} cancel />
        </QueryProvider>
      )
    );
    const label = [...container.querySelectorAll('label')].find(
      (item) => item.textContent === 'Cancellation reason'
    );
    const reason = label?.control as HTMLTextAreaElement;
    expect(reason.required).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        reason,
        'No longer needed'
      );
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    const prepare = () =>
      act(async () =>
        reason
          .closest('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await prepare();
    expect(reviewAttempts).toBe(1);
    const pendingReview = fetchMock.mock.calls.find(([url]) => url.endsWith('/cancel-review'))!;
    expect(pendingReview[1]?.signal?.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(15_001));
    vi.useRealTimers();
    expect(pendingReview[1]?.signal?.aborted).toBe(true);
    expect(document.body.textContent).toContain(electricityCancellationText('cancelFailed', 'en'));
    expect(reason.value).toBe('No longer needed');
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/cancel'))).toBe(false);
    await prepare();
    expect(reviewAttempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/electricity/orders/${orderId}/cancel-review`,
      expect.objectContaining({ body: JSON.stringify({ reason: 'No longer needed' }) })
    );
    expect(document.body.textContent).toContain('Start wallet refund');
    expect(document.body.textContent).toContain('500');
    const dialog = document.body.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Thermal electricity · 10 kWh');
    expect(dialog.textContent).toContain('After discount:');
    expect(dialog.textContent).toContain('900');
    expect(dialog.textContent).not.toContain('PRIVATE_MALFORMED_LINE');
    const confirm = [...document.body.querySelectorAll('button')].find(
      (button) => button.closest('[role="dialog"]') && button.textContent === 'Cancel order'
    );
    await approveVisibleConfirmation();
    if (uncertain) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => confirm!.click());
    const mutation = fetchMock.mock.calls.find(([url]) => url.endsWith('/cancel'));
    expect(mutation).toBeDefined();
    expect(JSON.parse((mutation![1] as RequestInit).body as string)).toMatchObject({
      expectedReviewHash: review.hash,
      expectedVersionId: versionId,
      reason: 'No longer needed',
    });
    if (outcome === 'step-up required') {
      expect(cancellationWrites).toHaveLength(1);
      expect(statusChecks).toBe(0);
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
      const alert = [...container.querySelectorAll('[role="alert"]')].find((item) =>
        item.textContent?.includes(electricityCancellationText('cancelStepUp', 'en'))
      );
      expect(alert?.querySelector('a')?.getAttribute('href')).toBe('/settings/security');
      expect(reason.value).toBe('No longer needed');
    }
    if (uncertain) {
      await act(async () => vi.advanceTimersByTimeAsync(15_001));
      vi.useRealTimers();
      expect(mutation![1]?.signal?.aborted).toBe(true);
      expect(statusChecks).toBe(0);
      expect(dialog.textContent).toContain('The outcome is unconfirmed');
      expect(confirm?.disabled).toBe(true);
      await act(async () => releaseReceipt(cancellationReceipt));
      expect(document.body.querySelector('[role="dialog"]')).toBe(dialog);
      const checkStatus = [...dialog.querySelectorAll('button')].find(
        (button) => button.textContent === 'Check current status'
      )!;
      await act(async () => checkStatus.click());
      expect(cancellationWrites).toHaveLength(1);
      if (outcome === 'already-cancelled') {
        expect(statusChecks).toBe(1);
        expect(document.body.querySelector('[role="dialog"]')).toBeNull();
        expect(container.textContent).toContain(t('electricity.order.status.cancelled', 'en'));
        return;
      }
      expect(statusChecks).toBe(1);
      expect(confirm?.disabled).toBe(true);
      await act(async () => checkStatus.click());
      expect(statusChecks).toBe(2);
      expect(confirm?.disabled).toBe(true);
      await act(async () => checkStatus.click());
      expect(statusChecks).toBe(3);
      expect(confirm?.disabled).toBe(true);
      await approveVisibleConfirmation();
      await act(async () => confirm!.click());
      expect(cancellationWrites).toHaveLength(2);
      expect(cancellationWrites[1]?.body).toBe(cancellationWrites[0]?.body);
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    }
  } finally {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
}

it.each(['confirmed', 'retry', 'already-cancelled', 'step-up required'] as const)(
  'reviews the exact cancellation refund and handles its %s outcome',
  exerciseCancellation
);

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { interpolatePath, useRouter } = await importOriginal<typeof RouterModule>();
  return {
    useRouter,
    useBlocker: vi.fn(),
    Link: ({
      children,
      to,
      params,
      search,
      ...rest
    }: {
      children: ReactNode;
      to: string;
      params?: Record<string, string>;
      search?: Record<string, string>;
    }) => {
      const { interpolatedPath: path } = interpolatePath({ path: to, params: params ?? {} });
      const query = search ? `?${new URLSearchParams(search)}` : '';
      return (
        <a href={`${path}${query}`} {...rest}>
          {children}
        </a>
      );
    },
  };
});

vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({ money: String, irrDigits: String, number: String }),
}));

it.each([
  { giftCode: 'ENERGY', requiredGreenKwh: '5', title: { en: 'Thermal' }, label: 'Thermal' },
  { giftCode: null, requiredGreenKwh: '0', title: undefined, label: 'thermal' },
])('shows stored pricing and order references for gift code $giftCode', async (pricing) => {
  const { giftCode, requiredGreenKwh, title, label } = pricing;
  const hasGreen = requiredGreenKwh !== '0';
  const thermalQuantity = hasGreen ? '5' : '10';
  const thermalSubtotal = hasGreen ? '1250000' : '2500000';
  const thermalVat = hasGreen ? '50000' : '100000';
  const greenLine = {
    productId: '99999999-9999-7999-8999-999999999999',
    systemKey: 'green',
    title: { en: 'Green' },
    quantityKwh: '5',
    unitPriceIrR: '250000',
    lineTotalIrR: '1250000',
  };
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const request = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes('/comments')
            ? {
                comments: [
                  {
                    id: '89000000-0000-4000-8000-000000000001',
                    orderId: '11111111-1111-7111-8111-111111111111',
                    authorUserId: 'reviewer',
                    authorName: 'Reviewer',
                    authorRole: 'staff',
                    visibility: 'public',
                    body: 'We are checking delivery.',
                    createdAt: '2026-09-23T00:00:00.000Z',
                  },
                ],
                nextBefore: null,
              }
            : {
                orderId: '11111111-1111-7111-8111-111111111111',
                profileId: '22222222-2222-7222-8222-222222222222',
                profileName: 'Customer Company',
                mode: 'simple',
                submittedAt: '2026-09-23T08:30:00Z',
                commercialStatus: 'PENDING',
                electricityStatus: 'awaiting_staff_review',
                financialStatus: 'unpaid',
                nextAction: 'await_review',
                periodStart: '2026-09-23T00:00:00Z',
                periodEnd: '2026-09-30T00:00:00Z',
                totalKwh: '10',
                fullAddress: 'Electricity Street',
                postalCode: '1234567890',
                contractId: '33333333-3333-7333-8333-333333333333',
                contractState: 'AwaitingStaffReview',
                versionId: '44444444-4444-7444-8444-444444444444',
                invoiceId: '55555555-5555-7555-8555-555555555555',
                invoiceState: 'Unpaid',
                totalIrR: '2500000',
                paidIrR: '0',
                refundedIrR: '0',
                giftCode,
                giftDiscountIrR: '100000',
                greenRuleApplied: hasGreen,
                pricingSnapshot: {
                  requiredGreenKwh,
                  subtotalIrR: '2500000',
                  vatIrR: '100000',
                  lines: [
                    null,
                    {
                      productId: '88888888-8888-7888-8888-888888888888',
                      subtotalIrR: thermalSubtotal,
                      discountIrR: '100000',
                      netIrR: hasGreen ? '1150000' : '2400000',
                      vatIrR: thermalVat,
                    },
                    ...(hasGreen
                      ? [
                          {
                            productId: greenLine.productId,
                            subtotalIrR: greenLine.lineTotalIrR,
                            discountIrR: '0',
                            netIrR: greenLine.lineTotalIrR,
                            vatIrR: '50000',
                          },
                        ]
                      : []),
                  ],
                },
                lines: [
                  {
                    productId: '88888888-8888-7888-8888-888888888888',
                    systemKey: 'thermal',
                    title,
                    quantityKwh: thermalQuantity,
                    unitPriceIrR: '250000',
                    lineTotalIrR: thermalSubtotal,
                  },
                  ...(hasGreen ? [greenLine] : []),
                ],
                timeline: [
                  {
                    id: 'event-1',
                    event: 'electricity.order_submitted',
                    at: '2026-09-23T00:00:00Z',
                    actor: 'buyer',
                    reason: null,
                    comment: null,
                  },
                ],
              }
        ),
        { headers: { 'Content-Type': 'application/json' } }
      )
  );
  vi.stubGlobal('fetch', request);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          <AccountUserProvider value="buyer">
            <ElectricityOrderDetailsPage orderId="11111111-1111-7111-8111-111111111111" />
          </AccountUserProvider>
        </QueryProvider>
      )
    );
    expect(request).toHaveBeenCalledWith(
      '/api/electricity/orders/11111111-1111-7111-8111-111111111111',
      expect.any(Object)
    );
    expect(container.textContent).toContain('2500000');
    const thermal = [...container.querySelectorAll('div')].find(
      (node) => node.firstElementChild?.textContent === `${label} · ${thermalQuantity} kWh`
    );
    expect(thermal?.textContent).toContain(`VAT: ${thermalVat}`);
    const summaries = [...container.querySelectorAll('p')].map((item) => item.textContent);
    const gift = t('electricity.order.detail.giftDiscount', 'en');
    expect(summaries).toContain(`${gift}${giftCode ? ` (${giftCode})` : ''}: 100000`);
    expect(summaries).toContain(`${t('electricity.order.detail.subtotal', 'en')}: 2500000`);
    expect(summaries).toContain('VAT: 100000');
    const greenKwh = t('electricity.order.detail.greenKwh', 'en');
    const greenRule = t('electricity.order.detail.greenRule', 'en');
    if (!hasGreen) {
      expect(summaries).not.toContain(greenRule);
      expect(summaries.some((summary) => summary?.startsWith(greenKwh))).toBe(false);
    } else {
      expect(summaries).toContain(greenRule);
      expect(summaries).toContain(`${greenKwh}: ${requiredGreenKwh} kWh`);
      expect(container.textContent).toContain(`Green · ${requiredGreenKwh} kWh`);
    }
    expect(container.textContent).toContain('Awaiting staff review');
    expect(container.querySelector('[data-slot="dual-status-display"]')?.textContent).toContain(
      'Commercial statusAwaiting staff review'
    );
    expect(container.textContent).toContain('Who acts next');
    expect(container.textContent).toContain('Financial status');
    expect(container.textContent).toContain('Order method');
    expect(container.textContent).toContain('Simple');
    expect(container.textContent).toContain('Submitted');
    expect(container.textContent).toContain('Customer Company');
    expect(container.textContent).toContain('Postal Code');
    expect(container.textContent).toContain('1234567890');
    expect(container.querySelector('time[datetime="2026-09-23T08:30:00Z"]')).not.toBeNull();
    const statuses = [...container.querySelectorAll('dl')].find(
      (item) => item.querySelector('dt')?.textContent === 'Commercial status'
    );
    expect([...statuses!.querySelectorAll('dt')].map((item) => item.textContent)).toEqual([
      'Commercial status',
      'Financial status',
    ]);
    expect([...statuses!.querySelectorAll('dd')].map((item) => item.textContent)).toEqual([
      'Awaiting staff review',
      'Unpaid',
    ]);
    expect(container.textContent).toContain('Contract draft awaiting publication');
    expect(container.textContent).toContain('Energy mix and price');
    expect(container.textContent).toContain('Order submitted');
    expect(container.textContent).toContain('We are checking delivery.');
    expect(container.querySelector('a[href="/tickets"]')).not.toBeNull();
    expect(container.querySelector('a[href="/contracts"]')).toBeNull();
    expect(
      container.querySelector('a[href="/invoices/55555555-5555-7555-8555-555555555555"]')
    ).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it.each([
  {
    status: 'cancelled',
    paidIrR: '600000',
    refundedIrR: '200000',
    refundStatus: 'pending',
    refundReason: 'Cancelled after payment',
    financiallyClosed: false,
    expected: 'Refund remaining400000',
    settlement: 'Financial settlement remains open until the refund completes.',
  },
  {
    status: 'rejected',
    paidIrR: '600000',
    refundedIrR: '600000',
    refundStatus: 'completed',
    refundReason: 'Rejected after review',
    financiallyClosed: true,
    expected: 'Financial settlement completed.',
    settlement: 'Financial settlement completed.',
  },
  {
    status: 'cancelled',
    paidIrR: '0',
    refundedIrR: '0',
    financiallyClosed: true,
    expected: 'No payment was collected; no refund is due.',
    settlement: 'No payment was collected; no refund is due.',
  },
])(
  'shows the correct financial outcome for a $status order with $paidIrR paid',
  async ({
    status,
    paidIrR,
    refundedIrR,
    refundStatus,
    refundReason,
    financiallyClosed,
    expected,
    settlement,
  }) => {
    document.documentElement.lang = 'en';
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              orderId: '11111111-1111-7111-8111-111111111111',
              profileId: '22222222-2222-7222-8222-222222222222',
              electricityStatus: status,
              financialStatus: financiallyClosed ? 'refunded' : 'refund_pending',
              nextAction: financiallyClosed ? 'none' : 'await_refund',
              periodStart: '2026-09-23T00:00:00Z',
              periodEnd: '2026-09-30T00:00:00Z',
              totalKwh: '10',
              fullAddress: 'Electricity Street',
              contractId: '33333333-3333-7333-8333-333333333333',
              contractState: 'Cancelled',
              versionId: '44444444-4444-7444-8444-444444444444',
              invoiceId: '55555555-5555-7555-8555-555555555555',
              totalIrR: '2500000',
              paidIrR,
              refundedIrR,
              refundStatus,
              refundReason,
              financiallyClosed,
            }),
            { headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <QueryProvider>
            <ElectricityOrderDetailsPage orderId="11111111-1111-7111-8111-111111111111" />
          </QueryProvider>
        )
      );
      expect(container.textContent).toContain(expected);
      expect(container.textContent).toContain(settlement);
      if (refundStatus) {
        const refund = t('electricity.order.detail.refund', 'en');
        const refundState = t(`electricity.order.refund.${refundStatus}`, 'en');
        expect(container.textContent).toContain(`${refund}: ${refundState} · ${refundReason}`);
      }
      expect(container.textContent).not.toContain('Amount remaining');
      if (refundedIrR === paidIrR) expect(container.textContent).not.toContain('Refund remaining');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  }
);

it.each([
  {
    action: 'pay_invoice',
    status: 'approved',
    financialStatus: 'unpaid',
    contractState: 'AwaitingCustomerAcceptance',
    href: '/invoices/55555555-5555-7555-8555-555555555555',
    message: 'Review and pay',
  },
  {
    action: 'accept_contract',
    status: 'approved',
    financialStatus: 'paid',
    contractState: 'AwaitingCustomerAcceptance',
    href: '/contracts/33333333-3333-7333-8333-333333333333',
    message: 'Review and accept',
  },
  {
    action: 'await_payment_review',
    status: 'approved',
    financialStatus: 'payment_under_review',
    contractState: 'AwaitingCustomerAcceptance',
    href: '/invoices/55555555-5555-7555-8555-555555555555',
    message: 'payment is under review',
  },
  {
    action: 'await_refund',
    status: 'rejected',
    financialStatus: 'refund_pending',
    contractState: 'Rejected',
    href: '/invoices/55555555-5555-7555-8555-555555555555',
    message: 'refund is being processed',
  },
  {
    action: 'resubmit_changes',
    status: 'changes_requested',
    financialStatus: 'unpaid',
    contractState: 'ChangesRequested',
    href: '/electricity/orders/11111111-1111-7111-8111-111111111111/edit',
    message: 'resubmit your order',
  },
])(
  'links the $action callout to the relevant next step',
  async ({ action, status, financialStatus, contractState, href, message }) => {
    document.documentElement.lang = 'en';
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              orderId: '11111111-1111-7111-8111-111111111111',
              profileId: '22222222-2222-7222-8222-222222222222',
              electricityStatus: status,
              financialStatus,
              nextAction: action,
              periodStart: '2026-09-23T00:00:00Z',
              periodEnd: '2026-09-30T00:00:00Z',
              totalKwh: '10',
              fullAddress: 'Electricity Street',
              postalCode: '1234567890',
              contractId: '33333333-3333-7333-8333-333333333333',
              contractState,
              versionId: '44444444-4444-7444-8444-444444444444',
              invoiceId: '55555555-5555-7555-8555-555555555555',
              invoiceState: 'Unpaid',
              totalIrR: '2500000',
              paidIrR: '0',
              refundedIrR: '0',
            }),
            { headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <QueryProvider>
            <ElectricityOrderDetailsPage orderId="11111111-1111-7111-8111-111111111111" />
          </QueryProvider>
        )
      );
      const actionLink = Array.from(container.querySelectorAll('a')).find((link) =>
        link.textContent?.includes(message)
      );
      expect(actionLink?.getAttribute('href')).toBe(href);
      if (action === 'resubmit_changes')
        expect(container.querySelector('#electricity-order-correction')).toBeNull();
      else if (status === 'approved')
        expect(
          container.querySelector('a[href="/contracts/33333333-3333-7333-8333-333333333333"]')
        ).not.toBeNull();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  }
);

it('reviews amended electricity terms before submitting a replacement invoice', async () => {
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  let revised = false;
  const revisionQuote = {
    reviewDigest: 'a'.repeat(64),
    periodStart: '2026-09-23T00:00:00Z',
    periodEnd: '2026-09-30T00:00:00Z',
    durationHours: '168',
    averagePowerKw: '0.071428571',
    greenRuleApplies: false,
    totalKwh: '12',
    subtotalIrR: '3000000',
    discountIrR: '0',
    vatIrR: '0',
    totalIrR: '3000000',
    lines: [
      {
        productId: '88888888-8888-7888-8888-888888888888',
        systemKey: 'thermal',
        quantityKwh: '12',
        unitPriceIrR: '250000',
        subtotalIrR: '3000000',
        discountIrR: '0',
        vatRateBasisPoints: 0,
        vatIrR: '0',
        totalIrR: '3000000',
      },
    ],
  };
  const requests: Array<{ url: string; body?: Record<string, unknown> }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined;
      requests.push({ url, ...(body ? { body } : {}) });
      if (url === '/api/geography/provinces')
        return new Response(
          JSON.stringify([
            { id: '66666666-6666-7666-8666-666666666666', nameFa: 'استان', nameEn: 'Province' },
          ]),
          { status: 200 }
        );
      if (url === '/api/geography/provinces/66666666-6666-7666-8666-666666666666/cities')
        return new Response(
          JSON.stringify([
            {
              id: '77777777-7777-7777-8777-777777777777',
              provinceId: '66666666-6666-7666-8666-666666666666',
              nameFa: 'شهر یک',
              nameEn: 'City one',
            },
            {
              id: '77777777-7777-7777-8777-777777777778',
              provinceId: '66666666-6666-7666-8666-666666666666',
              nameFa: 'شهر دو',
              nameEn: 'City two',
            },
          ]),
          { status: 200 }
        );
      if (url.endsWith('/periods/simple'))
        return new Response(
          JSON.stringify({
            periods: [
              { key: 'next_week', start: '2026-09-23T00:00:00Z', end: '2026-09-30T00:00:00Z' },
            ],
          }),
          { status: 200 }
        );
      if (url.endsWith('/revision-preview'))
        return new Response(
          JSON.stringify({
            ...revisionQuote,
          }),
          { status: 200 }
        );
      if (url.endsWith('/resubmit')) {
        revised = true;
        return Response.json({
          orderId: '11111111-1111-7111-8111-111111111111',
          contractId: '33333333-3333-7333-8333-333333333333',
          versionId: '44444444-4444-7444-8444-444444444445',
          invoiceId: '55555555-5555-7555-8555-555555555556',
          status: 'awaiting_staff_review',
          ...revisionQuote,
        });
      }
      if (url.includes('/comments'))
        return new Response(JSON.stringify({ comments: [], nextBefore: null }), { status: 200 });
      return new Response(
        JSON.stringify({
          orderId: '11111111-1111-7111-8111-111111111111',
          profileId: '22222222-2222-7222-8222-222222222222',
          mode: 'simple',
          electricityStatus: revised ? 'awaiting_staff_review' : 'changes_requested',
          financialStatus: 'unpaid',
          nextAction: revised ? 'await_review' : 'resubmit_changes',
          periodStart: '2026-09-23T00:00:00Z',
          periodEnd: '2026-09-30T00:00:00Z',
          totalKwh: '10',
          fullAddress: 'Electricity Street',
          postalCode: '1234567890',
          provinceId: '66666666-6666-7666-8666-666666666666',
          cityId: '77777777-7777-7777-8777-777777777777',
          contractId: '33333333-3333-7333-8333-333333333333',
          contractState: revised ? 'AwaitingStaffReview' : 'ChangesRequested',
          versionId: revised
            ? '44444444-4444-7444-8444-444444444445'
            : '44444444-4444-7444-8444-444444444444',
          invoiceId: revised
            ? '55555555-5555-7555-8555-555555555556'
            : '55555555-5555-7555-8555-555555555555',
          invoiceState: 'Unpaid',
          totalIrR: revised ? '3000000' : '2500000',
          paidIrR: '0',
          refundedIrR: '0',
          lines: [
            {
              systemKey: 'thermal',
              title: { en: 'Thermal' },
              quantityKwh: '10',
              productId: '88888888-8888-7888-8888-888888888888',
              unitPriceIrR: '250000',
              lineTotalIrR: '2500000',
            },
          ],
        }),
        { status: 200 }
      );
    })
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await import('./ElectricityOrderRevisionForm.js');
    await act(async () =>
      root.render(
        <QueryProvider>
          <ElectricityOrderDetailsPage orderId="11111111-1111-7111-8111-111111111111" edit />
        </QueryProvider>
      )
    );
    await vi.waitFor(
      () => expect(container.textContent).toContain('Change period, quantity or price'),
      { timeout: 5000 }
    );
    const form = container.querySelector('[data-testid="electricity-revision-form"]')!;
    const quantity = form.querySelector('#revision-quantity') as HTMLInputElement;
    const note = form.querySelector<HTMLTextAreaElement>('#revision-note')!;
    const city = form.querySelector<HTMLInputElement>('#revision-city')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        quantity,
        '12'
      );
      quantity.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        note,
        'Quantity corrected'
      );
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => city.focus());
    fireEvent.keyDown(city, { key: 'ArrowDown' });
    const option = await within(document.body).findByRole('option', { name: 'City two' });
    await act(async () => fireEvent.click(option));
    await approveVisibleConfirmation();
    await act(async () =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    await vi.waitFor(() =>
      expect(requests.find((request) => request.url.endsWith('/revision-preview'))).toBeDefined()
    );
    const review = await within(container).findByTestId('electricity-revision-review');
    const revisedTotal = within(review).getByText('Revised order total').nextElementSibling;
    expect(revisedTotal?.querySelector('bdi')?.textContent).toBe('3000000');
    expect(revisedTotal?.textContent).toContain('300,000 toman');
    expect(
      requests.find((request) => request.url.endsWith('/revision-preview'))?.body
    ).toMatchObject({
      profileId: '22222222-2222-7222-8222-222222222222',
      period: 'next_week',
      totalKwh: '12',
      expectedVersionId: '44444444-4444-7444-8444-444444444444',
    });
    expect(within(review).getByText('Current order total').nextElementSibling?.textContent).toBe(
      '2500000'
    );
    const submit = Array.from(review.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Resubmit for review')
    )!;
    await approveVisibleConfirmation();
    await act(async () => submit.click());
    expect(requests.find((request) => request.url.endsWith('/resubmit'))?.body).toMatchObject({
      totalKwh: '12',
      expectedQuoteDigest: 'a'.repeat(64),
      address: {
        provinceId: '66666666-6666-7666-8666-666666666666',
        cityId: '77777777-7777-7777-8777-777777777778',
      },
      responseNote: 'Quantity corrected',
    });
    expect(revised).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it.each(['en', 'fa'] as const)(
  'shows a cancelled retained draft without inventing a submission date in %s',
  async (locale) => {
    document.documentElement.lang = locale;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const orderId = '11111111-1111-7111-8111-111111111111';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(
            JSON.stringify(
              url === '/api/user/settings/timezone'
                ? { timezone: 'Asia/Tehran' }
                : url.includes('/comments')
                  ? { comments: [], nextBefore: null }
                  : {
                      orderId,
                      profileId: '22222222-2222-7222-8222-222222222222',
                      profileName: 'Retained draft',
                      mode: 'simple',
                      submittedAt: null,
                      commercialStatus: 'CANCELLED',
                      electricityStatus: 'cancelled',
                      financialStatus: 'refunded',
                      nextAction: 'none',
                      periodStart: '2026-09-23T00:00:00.000Z',
                      periodEnd: '2026-09-30T00:00:00.000Z',
                      totalKwh: '10',
                      fullAddress: 'Draft address',
                      postalCode: '1234567890',
                      contractId: '33333333-3333-7333-8333-333333333333',
                      contractState: 'Cancelled',
                      versionId: '44444444-4444-7444-8444-444444444444',
                      invoiceId: '55555555-5555-7555-8555-555555555555',
                      invoiceState: 'Refunded',
                      totalIrR: '1000',
                      paidIrR: '500',
                      refundedIrR: '500',
                      financiallyClosed: true,
                      lines: [],
                      timeline: [],
                    }
            ),
            { headers: { 'Content-Type': 'application/json' } }
          )
      )
    );
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <QueryProvider>
            <ElectricityOrderDetailsPage orderId={orderId} />
          </QueryProvider>
        )
      );
      expect(host.textContent).toContain('Retained draft');
      expect(host.textContent).not.toContain('1970');
      expect([...host.querySelectorAll('time')].every((el) => !!el.getAttribute('dateTime'))).toBe(
        true
      );
      expect(
        [...host.querySelectorAll('dt,span')].some(
          (el) => el.textContent === (locale === 'en' ? 'Submitted' : 'زمان ثبت سفارش')
        )
      ).toBe(false);
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
      document.documentElement.lang = 'en';
    }
  }
);
