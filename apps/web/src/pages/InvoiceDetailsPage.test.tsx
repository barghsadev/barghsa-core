import { QueryProvider } from '../test/query-provider.js';
import type * as RouterModule from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InvoiceDetailsPage } from './InvoiceDetailsPage.js';
import { InvoiceBankReceiptUploadForm } from './InvoiceBankReceiptUploadForm.js';
import type { CustomerInvoiceDetails } from '../lib/customer-invoices.js';

const ORIGINAL_ID = '22222222-2222-7222-8222-222222222222';
const REPLACEMENT_ID = '33333333-3333-7333-8333-333333333333';
const ADJUSTMENT_ID = '44444444-4444-7444-8444-444444444444';

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof RouterModule>()),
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
    const path = Object.entries(params ?? {})
      .reduce((path, [key, value]) => path.replace(`$${key}`, encodeURIComponent(value)), to)
      .replace(/\/\{-\$[^}]+\}/g, '');
    const href = search ? `${path}?${new URLSearchParams(search)}` : path;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

function node(overrides: Partial<CustomerInvoiceDetails['invoice']> & { invoiceId: string }) {
  return {
    role: 'original' as const,
    state: 'Unpaid',
    totalAmount: '100000',
    paidAmount: '0',
    refundedAmount: '0',
    accountingAmount: '100000',
    adjustmentKind: null,
    issuedAt: '2026-08-01T10:00:00.000Z',
    payableFrom: '2026-08-01T10:00:00.000Z',
    dueAt: '2026-08-08T10:00:00.000Z',
    cancelledAt: null,
    createdAt: '2026-08-01T10:00:00.000Z',
    replacesInvoiceId: null,
    adjustmentForInvoiceId: null,
    explanation: null,
    lines: [
      {
        description: 'Usage',
        quantity: 1,
        unitPrice: '100000',
        lineTotal: '100000',
        vatRate: 0,
        vatAmount: '0',
        isTaxable: false,
      },
    ],
    ...overrides,
  };
}

function replacementPayload(): CustomerInvoiceDetails {
  const original = node({
    invoiceId: ORIGINAL_ID,
    state: 'Cancelled',
    cancelledAt: '2026-08-02T10:00:00.000Z',
  });
  const replacement = node({
    invoiceId: REPLACEMENT_ID,
    role: 'replacement',
    totalAmount: '200000',
    replacesInvoiceId: ORIGINAL_ID,
    explanation: 'Quantity was billed as 1 instead of 2',
    lines: [
      {
        description: 'Corrected usage',
        quantity: 2,
        unitPrice: '100000',
        lineTotal: '200000',
        vatRate: 0,
        vatAmount: '0',
        isTaxable: false,
      },
    ],
  });
  return {
    viewedInvoiceId: REPLACEMENT_ID,
    originalInvoiceId: ORIGINAL_ID,
    invoice: replacement,
    chain: [original, replacement],
  };
}

function adjustmentPayload(): CustomerInvoiceDetails {
  const original = node({
    invoiceId: ORIGINAL_ID,
    state: 'Paid',
    paidAmount: '100000',
  });
  const adjustment = node({
    invoiceId: ADJUSTMENT_ID,
    role: 'adjustment_charge',
    totalAmount: '50000',
    adjustmentKind: 'charge',
    adjustmentForInvoiceId: ORIGINAL_ID,
    explanation: 'Post-payment quantity increase',
    lines: [
      {
        description: 'Post-payment quantity increase',
        quantity: 1,
        unitPrice: '50000',
        lineTotal: '50000',
        vatRate: 0,
        vatAmount: '0',
        isTaxable: false,
      },
    ],
  });
  return {
    viewedInvoiceId: ORIGINAL_ID,
    originalInvoiceId: ORIGINAL_ID,
    invoice: original,
    chain: [original, adjustment],
  };
}

describe('InvoiceDetailsPage (T-04.1.05.04)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    document.documentElement.lang = 'en';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['en', 'fa'] as const)(
    'shows localized activity, exact amounts and safe receipt text in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const payload = adjustmentPayload();
      payload.invoice.periodStart = '2026-10-01T00:00:00Z';
      payload.invoice.periodEnd = '2026-11-01T00:00:00Z';
      payload.payments = [
        {
          id: 'payment',
          source: 'wallet',
          amount: '9007199254740993',
          state: 'Completed',
          createdAt: '2026-09-01T12:00:00Z',
        },
      ];
      const receiptId = '77777777-7777-4777-8777-777777777777';
      payload.bankReceipts = ['Submitted', 'UnderReview', 'Confirmed', 'Rejected'].map((state) => ({
        id: state === 'Submitted' ? receiptId : state,
        amount: '200',
        state,
        paymentDate: '2026-09-01',
        payerReference: '<img src=x>',
        bankName: 'Bank Mellat',
        customerNote: 'Customer note',
        rejectionReason: state === 'Rejected' ? 'Unreadable' : null,
        confirmedAt: state === 'Confirmed' ? '2026-09-02T12:00:00Z' : null,
        createdAt: '2026-09-01T12:00:00Z',
      }));
      payload.refunds = [
        'Requested',
        'Approved',
        'Processing',
        'Completed',
        'Failed',
        'Rejected',
        'Cancelled',
      ].map((state) => ({
        id: state,
        amount: '100',
        state,
        destination: state === 'Processing' ? 'external_bank' : 'wallet',
        createdAt: '2026-09-01T12:00:00Z',
        updatedAt: '2026-09-02T12:00:00Z',
      }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).endsWith(`/api/invoices/${ORIGINAL_ID}`)
            ? { ok: true, status: 200, json: async () => payload }
            : { ok: false, status: 404, json: async () => ({}) }
        )
      );
      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
          </QueryProvider>
        );
      });
      const activity = container.querySelector('[data-testid="invoice-activity"]')!;
      expect(activity.querySelectorAll('li')).toHaveLength(12);
      expect(activity.querySelector('img')).toBeNull();
      expect(activity.textContent).toContain('<img src=x>');
      expect(activity.textContent).toContain('Unreadable');
      expect(activity.textContent).toContain('Bank Mellat');
      expect(activity.textContent).not.toContain('invoices.activity.');
      expect(activity.textContent).toContain(locale === 'en' ? 'Bank receipts' : 'رسیدهای بانکی');
      expect(container.textContent).toContain(
        locale === 'en' ? 'Electricity service period' : 'دوره تأمین برق'
      );
      expect(container.textContent).toContain(
        locale === 'en' ? 'Invoice reference' : 'شناسه فاکتور'
      );
      expect(container.textContent).toContain(ORIGINAL_ID);
      const receiptLink = activity.querySelector<HTMLAnchorElement>(
        `a[href="/api/invoices/${ORIGINAL_ID}/bank-receipts/${receiptId}/attachment"]`
      );
      expect(receiptLink?.textContent).toBe(
        locale === 'en' ? 'View receipt attachment' : 'مشاهده فایل رسید'
      );
      expect(receiptLink?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(activity.textContent).toContain(locale === 'en' ? 'Receipt ID' : 'شناسه رسید');
      expect(activity.textContent).toContain(locale === 'en' ? 'Confirmed at:' : 'زمان تأیید:');
      expect(activity.textContent).toContain(
        locale === 'en' ? '9,007,199,254,740,993' : '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳'
      );
      expect(container.querySelector('[dir]')?.getAttribute('dir')).toBe(
        locale === 'fa' ? 'rtl' : 'ltr'
      );
    }
  );

  it.each(['en', 'fa'] as const)('shows receipt review events in %s', async (locale) => {
    document.documentElement.lang = locale;
    const payload = replacementPayload();
    payload.bankReceipts = [
      {
        id: 'receipt-1',
        amount: '500',
        state: 'Rejected',
        paymentDate: '2026-09-01',
        payerReference: 'bank-reference',
        bankName: null,
        customerNote: null,
        rejectionReason: 'Unreadable',
        confirmedAt: null,
        createdAt: '2026-09-01T12:00:00Z',
        statusHistory: [
          { state: 'Submitted', occurredAt: '2026-09-01T12:00:00Z', backfilled: false },
          { state: 'UnderReview', occurredAt: '2026-09-02T12:00:00Z', backfilled: false },
          { state: 'Rejected', occurredAt: '2026-09-03T12:00:00Z', backfilled: true },
        ],
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }))
    );
    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
        </QueryProvider>
      );
    });
    const timeline = container.querySelector('section[aria-label] ol');
    expect(timeline?.querySelectorAll('li')).toHaveLength(3);
    expect(timeline?.getAttribute('data-slot')).toBe('status-timeline');
    expect(
      [...timeline!.querySelectorAll('[data-tone]')].map((node) => node.getAttribute('data-tone'))
    ).toEqual(['info', 'warning', 'destructive']);
    expect(timeline?.textContent).toContain(locale === 'en' ? 'Under review' : 'در حال بررسی');
    expect(timeline?.textContent).toContain(
      locale === 'en' ? 'Time recovered from an older receipt' : 'زمان ثبت‌شده برای رسید قدیمی'
    );
    expect(container.textContent).not.toContain('invoices.activity.');
  });

  it('scrolls to the receipt selected from the cross-invoice list', async () => {
    const payload = replacementPayload();
    const receiptId = '77777777-7777-4777-8777-777777777777';
    payload.bankReceipts = [
      {
        id: receiptId,
        amount: '500',
        state: 'Submitted',
        paymentDate: '2026-09-01',
        payerReference: 'reference',
        bankName: null,
        customerNote: null,
        rejectionReason: null,
        confirmedAt: null,
        createdAt: '2026-09-01T12:00:00Z',
      },
    ];
    const scroll = vi.fn();
    const originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });
    window.history.replaceState(null, '', `#bank-receipt-${receiptId}`);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }))
    );
    try {
      await act(async () =>
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        )
      );
      expect(container.querySelector(`#bank-receipt-${receiptId}`)).not.toBeNull();
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    } finally {
      window.history.replaceState(null, '', window.location.pathname);
      if (originalScroll)
        Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScroll);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it.each(['en', 'fa'] as const)(
    'links a published invoice to its contract in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const payload = replacementPayload();
      payload.contractId = 'contract-1';
      payload.contractState = 'AwaitingCustomerAcceptance';
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }))
      );
      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        );
      });
      const link = container.querySelector('a[href="/contracts/contract-1"]');
      expect(link?.textContent).toBe(locale === 'en' ? 'Open contract' : 'مشاهده قرارداد');
      expect(container.textContent).toContain(
        locale === 'en'
          ? 'Contract status: Awaiting your acceptance'
          : 'وضعیت قرارداد: در انتظار پذیرش مشتری'
      );
    }
  );

  it.each(['en', 'fa'] as const)(
    'links a saving invoice back to its order in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const payload = replacementPayload();
      payload.savingOrderId = 'saving-order-1';
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }))
      );
      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        );
      });
      const link = container.querySelector('a[href="/savings/orders/saving-order-1"]');
      expect(link?.textContent).toBe(
        locale === 'en' ? 'Back to saving order' : 'بازگشت به سفارش صرفه‌جویی'
      );
    }
  );

  it.each(['en', 'fa'] as const)(
    'links a solar invoice back to its request in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const payload = replacementPayload();
      payload.solarRequestId = 'solar-request-1';
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, status: 200, json: async () => payload }))
      );
      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        );
      });
      const link = container.querySelector('a[href="/solar/requests/solar-request-1"]');
      expect(link?.textContent).toBe(
        locale === 'en' ? 'Back to solar request' : 'بازگشت به درخواست نیروگاه خورشیدی'
      );
    }
  );

  it('retries an initial load failure and displays empty history', async () => {
    let requests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith(`/api/invoices/${ORIGINAL_ID}`)) {
          requests++;
          return {
            ok: requests > 1,
            status: requests > 1 ? 200 : 500,
            json: async () => adjustmentPayload(),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );
    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
        </QueryProvider>
      );
    });
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    await act(async () => {
      (
        container.querySelector('[data-testid="invoice-load-error"] button') as HTMLButtonElement
      ).click();
    });
    expect(requests).toBe(2);
    expect(container.textContent).toContain('No payments recorded.');
    expect(container.textContent).toContain('No bank receipts submitted.');
    expect(container.textContent).toContain('No refunds requested.');
  });

  it('scrolls overflowing invoice lines with the arrow keys', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => adjustmentPayload() }))
    );
    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
        </QueryProvider>
      );
    });
    const region = container
      .querySelector(`[data-testid="invoice-card-${ORIGINAL_ID}"] table`)!
      .closest<HTMLElement>('[role="region"]')!;
    const scrollBy = vi.fn();
    Object.defineProperties(region, {
      clientWidth: { value: 320 },
      scrollWidth: { value: 576, configurable: true },
      scrollBy: { value: scrollBy },
    });
    const press = (target: Element, key: string) =>
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    expect(press(region.querySelector('td')!, 'ArrowRight')).toBe(true);
    expect(press(region, 'Tab')).toBe(true);
    expect(scrollBy).not.toHaveBeenCalled();
    expect(press(region, 'ArrowLeft')).toBe(false);
    expect(press(region, 'ArrowRight')).toBe(false);
    expect(scrollBy.mock.calls).toEqual([[{ left: -40 }], [{ left: 40 }]]);
    Object.defineProperty(region, 'scrollWidth', { value: 320 });
    expect(press(region, 'ArrowRight')).toBe(true);
    expect(scrollBy).toHaveBeenCalledTimes(2);
  });

  it('shows the original invoice and the replacement with its explanation', async () => {
    const payload = replacementPayload();
    payload.chain[0]!.dueAtOverrideReason = '<strong>Extra time requested</strong>';
    payload.chain[0]!.periodStart = '2026-10-01T07:00:00Z';
    payload.chain[0]!.periodEnd = '2026-11-01T07:00:00Z';
    payload.invoice.periodStart = '2026-11-01T07:00:00Z';
    payload.invoice.periodEnd = '2026-12-01T08:00:00Z';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/user/settings/timezone'))
          return new Response(JSON.stringify({ timezone: 'America/Los_Angeles' }));
        if (url.endsWith(`/api/invoices/${REPLACEMENT_ID}`)) {
          return { ok: true, status: 200, json: async () => payload };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
        </QueryProvider>
      );
    });

    expect(container.querySelector(`[data-testid="invoice-card-${ORIGINAL_ID}"]`)).toBeTruthy();
    expect(container.querySelector(`[data-testid="invoice-card-${REPLACEMENT_ID}"]`)).toBeTruthy();
    expect(
      container.querySelector(`[data-testid="invoice-explanation-${REPLACEMENT_ID}"]`)?.textContent
    ).toContain('Quantity was billed as 1 instead of 2');
    expect(container.textContent).toContain('Original invoice');
    expect(container.textContent).toContain('Replacement');
    expect(container.textContent).toContain('Corrected usage');
    expect(container.textContent).toContain('Aug 1, 2026, 3:00 AM');
    expect(container.textContent).toContain('Aug 8, 2026, 3:00 AM');
    expect(
      container.querySelector(`[data-testid="invoice-card-${ORIGINAL_ID}"]`)?.textContent
    ).toContain('Electricity service period');
    expect(
      container.querySelector(`[data-testid="invoice-card-${REPLACEMENT_ID}"]`)?.textContent
    ).toContain('Electricity service period');
    const reason = container.querySelector(`[data-testid="invoice-due-reason-${ORIGINAL_ID}"]`);
    expect(reason?.textContent).toContain('<strong>Extra time requested</strong>');
    expect(reason?.querySelector('strong')).toBeNull();
    expect(
      container.querySelector(`[data-testid="invoice-due-reason-${REPLACEMENT_ID}"]`)
    ).toBeNull();
  });

  it.each(['en', 'fa'] as const)(
    'shows unit price and VAT for each invoice line in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const payload = replacementPayload();
      payload.invoice.lines = [
        {
          description: 'Solar work',
          quantity: 2,
          unitPrice: '50000',
          lineTotal: '100000',
          vatRate: 900,
          vatAmount: '9000',
          isTaxable: true,
        },
      ];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) =>
          String(input).endsWith(`/api/invoices/${REPLACEMENT_ID}`)
            ? { ok: true, status: 200, json: async () => payload }
            : { ok: false, status: 404, json: async () => ({}) }
        )
      );

      await act(async () =>
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        )
      );

      const card = container.querySelector(`[data-testid="invoice-card-${REPLACEMENT_ID}"]`)!;
      const headings = Array.from(card.querySelectorAll('thead th')).map(
        (cell) => cell.textContent
      );
      expect(headings).toEqual(
        locale === 'en'
          ? ['Description', 'Qty', 'Unit price', 'Line total', 'VAT']
          : ['شرح', 'تعداد', 'قیمت واحد', 'جمع خط', 'مالیات']
      );
      const cells = Array.from(card.querySelectorAll('tbody tr td')).map(
        (cell) => cell.textContent
      );
      expect(cells[0]).toBe('Solar work');
      expect(cells[1]).toContain(locale === 'en' ? '2' : '۲');
      expect(cells[2]).toContain(locale === 'en' ? '50,000' : '۵۰٬۰۰۰');
      expect(cells[3]).toContain(locale === 'en' ? '100,000' : '۱۰۰٬۰۰۰');
      expect(cells[4]).toContain(locale === 'en' ? '9,000' : '۹٬۰۰۰');
    }
  );

  it('shows linked post-payment adjustments with explanations', async () => {
    const payload = adjustmentPayload();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => payload,
      }))
    );

    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
        </QueryProvider>
      );
    });

    expect(
      container.querySelector(`[data-testid="invoice-explanation-${ADJUSTMENT_ID}"]`)?.textContent
    ).toContain('Post-payment quantity increase');
    expect(container.textContent).toContain('Adjustment — additional charge');
  });

  it('shows a not-found message when the API returns 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 404,
        json: async () => ({ message: 'not found' }),
      }))
    );

    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
        </QueryProvider>
      );
    });

    expect(container.textContent).toContain('Invoice not found');
  });

  it.each(['Unpaid', 'Overdue'] as const)(
    'links to the bank-receipt editor for a %s invoice',
    async (state) => {
      const payload = replacementPayload();
      payload.chain[1]!.state = state;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.endsWith(`/api/invoices/${REPLACEMENT_ID}`)) {
            return { ok: true, status: 200, json: async () => payload };
          }
          if (url.endsWith('/api/profiles')) {
            return { ok: true, status: 200, json: async () => ({ activeProfileId: ORIGINAL_ID }) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage invoiceId={REPLACEMENT_ID} />
          </QueryProvider>
        );
      });

      expect(container.querySelector('[data-testid="invoice-receipt-form"]')).toBeNull();
      expect(
        container.querySelector(`a[href="/invoices/${REPLACEMENT_ID}/receipts/new"]`)
      ).toBeTruthy();
      expect(container.textContent).toContain('Submit a bank receipt');
    }
  );

  it('hides the bank-receipt action for a paid invoice', async () => {
    const payload = adjustmentPayload();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => payload,
      }))
    );

    await act(async () => {
      root.render(
        <QueryProvider>
          <InvoiceDetailsPage invoiceId={ORIGINAL_ID} />
        </QueryProvider>
      );
    });

    expect(container.querySelector('a[href$="/receipts/new"]')).toBeNull();
  });

  it.each(['0', '12.5'])(
    'retains invalid exact receipt amount %s and blocks submission with linked feedback',
    async (value) => {
      const payload = replacementPayload();
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith(`/api/invoices/${REPLACEMENT_ID}`) && (init?.method ?? 'GET') === 'GET') {
          return { ok: true, status: 200, json: async () => payload };
        }
        if (url.endsWith('/api/profiles')) {
          return { ok: true, status: 200, json: async () => ({ activeProfileId: ORIGINAL_ID }) };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });
      vi.stubGlobal('fetch', fetchMock);
      await act(async () =>
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage
              invoiceId={REPLACEMENT_ID}
              ReceiptForm={InvoiceBankReceiptUploadForm}
            />
          </QueryProvider>
        )
      );
      const amount = container.querySelector<HTMLInputElement>(
        '[data-testid="invoice-receipt-amount"]'
      )!;
      const date = container.querySelector<HTMLInputElement>(
        '[data-testid="invoice-receipt-date"]'
      )!;
      const payer = container.querySelector<HTMLInputElement>(
        '[data-testid="invoice-receipt-payer-ref"]'
      )!;
      const form = container.querySelector<HTMLFormElement>(
        '[data-testid="invoice-receipt-form"]'
      )!;
      const nativeInput = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!;
      await act(async () => {
        for (const [input, text] of [
          [amount, value],
          [date, '2026-08-15'],
          [payer, 'TRK-1'],
        ] as const) {
          nativeInput.call(input, text);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      await act(async () =>
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      );
      await vi.waitFor(() => expect(amount.getAttribute('aria-invalid')).toBe('true'));
      await act(
        async () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          )
      );
      expect(amount.value).toBe(value);
      expect(date.value).toBe('2026-08-15');
      expect(payer.value).toBe('TRK-1');
      const descriptions = amount.getAttribute('aria-describedby')!.split(/\s+/);
      expect(
        descriptions.some((id) =>
          document.getElementById(id)?.textContent?.includes('positive integer')
        )
      ).toBe(true);
      expect(document.activeElement).toBe(amount);
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            (String(url).includes('/bank-receipts') || String(url).includes('/api/upload/')) &&
            (init?.method ?? 'GET') === 'POST'
        )
      ).toBe(false);
    }
  );

  it.each(['success', 'retry', 'denied'] as const)(
    'preserves a saved receipt and handles history refresh (%s)',
    async (outcome) => {
      const failRefresh = outcome !== 'success';
      let detailReads = 0;
      let finishRetry!: () => void;
      const retryBody = new Promise<void>((resolve) => {
        finishRetry = resolve;
      });
      const payload = replacementPayload();
      const attachmentKey = 'uploads/document/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf';
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith(`/api/invoices/${REPLACEMENT_ID}`) && method === 'GET') {
          detailReads++;
          if (failRefresh && detailReads === 2)
            return { ok: false, status: 500, json: async () => ({}) };
          if (failRefresh && detailReads === 3) {
            if (outcome === 'denied') {
              await retryBody;
              return { ok: false, status: 403, json: async () => ({}) };
            }
            return {
              ok: true,
              status: 200,
              json: async () => {
                await retryBody;
                return payload;
              },
            };
          }
          return { ok: true, status: 200, json: async () => payload };
        }
        if (url.endsWith('/api/profiles') && method === 'GET') {
          return { ok: true, status: 200, json: async () => ({ activeProfileId: ORIGINAL_ID }) };
        }
        if (url.endsWith('/api/upload/presigned-url') && method === 'POST') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ key: attachmentKey, presignedUrl: 'https://s3.test/put' }),
          };
        }
        if (url === 'https://s3.test/put' && method === 'PUT') {
          return { ok: true, status: 200, json: async () => ({}) };
        }
        if (url.includes('/verify') && method === 'POST') {
          return { ok: true, status: 200, json: async () => ({ status: 'confirmed' }) };
        }
        if (
          url === `/api/upload/${encodeURIComponent(attachmentKey)}/record` &&
          method === 'POST'
        ) {
          return Response.json({ key: attachmentKey, status: 'recorded' });
        }
        if (
          url.endsWith(`/api/invoices/${REPLACEMENT_ID}/bank-receipts/review`) &&
          method === 'POST'
        ) {
          const body = JSON.parse(String(init?.body));
          return {
            ok: true,
            status: 200,
            json: async () => ({
              schemaVersion: 1,
              scope: {
                action: 'invoice.bank-receipt-submission',
                profileId: ORIGINAL_ID,
                resourceId: REPLACEMENT_ID,
              },
              data: {
                invoiceId: REPLACEMENT_ID,
                profileId: ORIGINAL_ID,
                invoiceState: 'Issued',
                invoiceTotalIrR: '250000',
                invoicePaidIrR: '0',
                invoiceRemainingIrR: '250000',
                amountIrR: body.amount,
                paymentDate: body.paymentDate,
                payerReference: body.payerReference,
                bankName: null,
                attachmentKey: body.attachmentKey,
                fileName: 'receipt.pdf',
                fileSizeBytes: '17',
                customerNote: null,
                stateAfterSubmission: 'Submitted',
                settlementRule: 'after_finance_confirmation',
                excessRule: 'confirmed_excess_to_wallet',
              },
              hash: 'a'.repeat(64),
            }),
          };
        }
        if (url.endsWith(`/api/invoices/${REPLACEMENT_ID}/bank-receipts`) && method === 'POST') {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              ok: true,
              receiptId: 'cccccccc-cccc-7ccc-8ccc-cccccccccccc',
              amount: '250000',
              state: 'Submitted',
              attachmentKey,
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      });
      vi.stubGlobal('fetch', fetchMock);

      await act(async () => {
        root.render(
          <QueryProvider>
            <InvoiceDetailsPage
              invoiceId={REPLACEMENT_ID}
              ReceiptForm={InvoiceBankReceiptUploadForm}
            />
          </QueryProvider>
        );
      });
      await act(async () => {
        await Promise.resolve();
      });

      const amount = container.querySelector(
        '[data-testid="invoice-receipt-amount"]'
      ) as HTMLInputElement;
      const date = container.querySelector(
        '[data-testid="invoice-receipt-date"]'
      ) as HTMLInputElement;
      const payer = container.querySelector(
        '[data-testid="invoice-receipt-payer-ref"]'
      ) as HTMLInputElement;
      const fileInput = container.querySelector(
        '[data-testid="invoice-receipt-file"]'
      ) as HTMLInputElement;
      const form = container.querySelector(
        '[data-testid="invoice-receipt-form"]'
      ) as HTMLFormElement;

      const nativeInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
        nativeInput?.call(amount, '250000');
        amount.dispatchEvent(new Event('input', { bubbles: true }));
        nativeInput?.call(date, '2026-08-15');
        date.dispatchEvent(new Event('input', { bubbles: true }));
        nativeInput?.call(payer, 'TRK-998877');
        payer.dispatchEvent(new Event('input', { bubbles: true }));
        const file = new File(['%PDF-1.4 receipt'], 'receipt.pdf', { type: 'application/pdf' });
        Object.defineProperty(fileInput, 'files', { configurable: true, value: [file] });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      for (let i = 0; i < 100 && !document.querySelector('[role="dialog"]'); i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
      }
      const confirm = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
      ].find((button) => button.textContent?.includes('Confirm and submit receipt'));
      expect(confirm, document.body.textContent ?? '').toBeDefined();
      expect(confirm!.disabled).toBe(true);
      const acknowledgement = document.querySelector<HTMLElement>(
        '[role="dialog"] [role="checkbox"]'
      );
      expect(acknowledgement).not.toBeNull();
      await act(async () => acknowledgement!.click());
      expect(acknowledgement!.getAttribute('aria-checked')).toBe('true');
      expect(confirm!.disabled).toBe(false);
      await act(async () => confirm!.click());
      for (let i = 0; i < 100; i++) {
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10));
        });
        if (container.querySelector('[data-testid="invoice-receipt-success"]')) break;
      }

      const submitCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url).endsWith(`/api/invoices/${REPLACEMENT_ID}/bank-receipts`) &&
          (init as RequestInit | undefined)?.method === 'POST'
      );
      expect(submitCall).toBeTruthy();
      expect(JSON.parse(String((submitCall![1] as RequestInit).body))).toEqual({
        amount: '250000',
        paymentDate: '2026-08-15',
        payerReference: 'TRK-998877',
        attachmentKey,
        expectedReviewHash: 'a'.repeat(64),
      });
      expect(
        container.querySelector('[data-testid="invoice-receipt-success"]')?.textContent
      ).toContain('pending finance confirmation');
      expect(detailReads).toBe(2);
      if (failRefresh) {
        const alert = Array.from(container.querySelectorAll('[role="alert"]')).find((element) =>
          element.textContent?.includes('Receipt saved, but history')
        )!;
        expect(alert).toBeTruthy();
        expect(container.querySelector('[data-testid="invoice-receipt-error"]')).toBeNull();
        const retry = alert.parentElement!.querySelector('button')!;
        await act(async () => {
          retry.click();
          retry.click();
        });
        expect(detailReads).toBe(3);
        expect(retry.disabled).toBe(true);
        expect(
          Array.from(container.querySelectorAll('[role="status"]')).some(
            (status) => status.textContent === 'Loading receipts…'
          )
        ).toBe(true);
        expect(container.querySelector('[data-testid="invoice-receipt-success"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="invoice-activity"]')).not.toBeNull();
        expect(container.textContent).not.toContain('Receipt saved, but history');
        await act(async () => finishRetry());
        expect(retry.isConnected).toBe(false);
        expect(container.textContent).not.toContain('Loading receipts…');
        expect(container.textContent).not.toContain('Receipt saved, but history');
        if (outcome === 'denied') {
          const unavailable = container.querySelector('[data-testid="invoice-load-error"]');
          expect(unavailable?.querySelector('h2')?.textContent).toBe('Invoice not found');
          expect(unavailable?.querySelector('a')?.getAttribute('href')).toBe('/invoices');
          expect(unavailable?.querySelector('button')).toBeNull();
          expect(container.querySelector('[data-testid="invoice-activity"]')).toBeNull();
          expect(container.querySelector('[data-testid="invoice-receipt-form"]')).toBeNull();
        }
        expect(
          fetchMock.mock.calls.filter(
            ([url, init]) => String(url).endsWith('/bank-receipts') && init?.method === 'POST'
          )
        ).toHaveLength(1);
      }
    }
  );
});
