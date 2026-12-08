import { approveVisibleConfirmation } from '../test/confirmation.js';
import { ConfirmationTestProvider as QueryProvider } from '../test/confirmation.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes } from '@barghsa/shared/errors';
import AdminWalletReceiptsPage from './AdminWalletReceiptsPage.js';
import type { BankReceiptConfirmationReview } from '@barghsa/shared/finance';
import { tWalletReceipts as text } from '@barghsa/i18n/wallet-receipts';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { AccountUserProvider } from '../hooks/useAccountUser.js';

const TX_A = 'aaaaaaaa-aaaa-7aaa-8aaa-aaaaaaaaaaaa';
const TX_B = 'bbbbbbbb-bbbb-7bbb-8bbb-bbbbbbbbbbbb';
const INVOICE_ID = '11111111-1111-7111-8111-111111111111';
const CSRF = 'csrf-wallet-receipt';
const REVIEW_HASH = 'a'.repeat(64);

function reviewDto(
  transactionId: string,
  invoiceId: string | null = null
): BankReceiptConfirmationReview {
  const profile = { id: INVOICE_ID, title: 'Customer profile', type: 'LEGAL' };
  return {
    schemaVersion: 1,
    hash: REVIEW_HASH,
    scope: {
      action: 'wallet.bank-receipt-confirmation',
      profileId: INVOICE_ID,
      resourceId: transactionId,
    },
    data: {
      currency: 'IRR',
      profile,
      receipt: {
        id: transactionId,
        amount: '250000',
        paymentDate: '2026-08-15',
        payerReference: 'TRK',
        attachmentKey: null,
        customerNote: null,
        submittedAt: '2026-09-01T10:00:00.000Z',
      },
      invoice: invoiceId
        ? {
            currency: 'IRR',
            profile,
            invoice: {
              id: invoiceId,
              state: 'Unpaid',
              orderId: null,
              serviceType: null,
              issuedAt: null,
              payableFrom: null,
              dueAt: null,
              totalAmount: '100000',
              paidAmount: '0',
              remainingAmount: '100000',
            },
            lines: [],
            totals: null,
            contracts: [],
            cancellation: 'separate_review_required',
          }
        : null,
      allocation: {
        invoiceAmount: invoiceId ? '100000' : '0',
        walletCredit: invoiceId ? '150000' : '250000',
      },
      wallet: { availableBefore: '0', availableAfter: invoiceId ? '150000' : '250000' },
      approval: { required: false, thresholdAmount: null },
      source: 'bank_receipt',
    },
  };
}

function receiptDto(transactionId: string, overrides: Record<string, unknown> = {}) {
  return {
    reviewHash: REVIEW_HASH,
    transactionId,
    walletId: '11111111-1111-7111-8111-111111111111',
    amount: '250000',
    currency: 'IRR',
    state: 'Pending',
    paymentDate: '2026-08-15',
    payerReference: `TRK-${transactionId.slice(0, 4)}`,
    attachmentKey: 'uploads/document/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf',
    attachmentUrl: null,
    customerNote: 'Branch transfer',
    submittedAt: '2026-09-01T10:00:00.000Z',
    canDecide: true,
    staffDecision: null,
    creditTransactionId: null,
    ...overrides,
  };
}

function stepUpForbidden(): Response {
  return {
    ok: false,
    status: 403,
    json: async () => ({
      error: { code: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code, message: 'Re-verify your identity' },
    }),
  } as Response;
}

async function defaultFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  const method = (init?.method ?? 'GET').toUpperCase();
  const reviewMatch = url.match(/bank-receipt-top-ups\/([^/]+)\/review(?:\?|$)/);
  if (reviewMatch && method === 'GET')
    return new Response(
      JSON.stringify(
        reviewDto(reviewMatch[1]!, new URL(url, 'http://localhost').searchParams.get('invoiceId'))
      )
    );
  if (url.endsWith('/api/user/settings/timezone'))
    return new Response(JSON.stringify({ timezone: 'America/Los_Angeles' }));
  if (url.endsWith('/api/admin/config/wallet-top-up-limit') && method === 'GET') {
    return { ok: true, json: async () => ({ limitIrR: 2_000_000_000, version: 0 }) } as Response;
  }
  if (url.endsWith('/api/admin/wallet/bank-receipt-top-ups') && method === 'GET') {
    return {
      ok: true,
      json: async () => ({ items: [receiptDto(TX_A), receiptDto(TX_B)] }),
    } as Response;
  }
  if (url.endsWith(`/api/admin/wallet/bank-receipt-top-ups/${TX_A}`) && method === 'GET') {
    return { ok: true, json: async () => receiptDto(TX_A) } as Response;
  }
  if (url.endsWith(`/api/admin/wallet/bank-receipt-top-ups/${TX_B}`) && method === 'GET') {
    return { ok: true, json: async () => receiptDto(TX_B) } as Response;
  }
  if (url.endsWith(`/${TX_A}/confirm`) && method === 'POST') {
    return {
      ok: true,
      json: async () =>
        receiptDto(TX_A, {
          state: 'Released',
          canDecide: false,
          creditTransactionId: 'credit-1',
        }),
    } as Response;
  }
  if (url.endsWith(`/${TX_A}/reject`) && method === 'POST') {
    return {
      ok: true,
      json: async () =>
        receiptDto(TX_A, {
          state: 'Rejected',
          canDecide: false,
        }),
    } as Response;
  }
  return { ok: false, status: 404, json: async () => ({ message: 'not found' }) } as Response;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  const prompt = document.querySelector('[role=dialog]');
  if (prompt?.querySelector('[data-slot=financial-confirmation]')) {
    await approveVisibleConfirmation(prompt);
    const confirm = [...prompt.querySelectorAll<HTMLButtonElement>('button')].find((v) =>
      ['Confirm', 'تأیید'].includes(v.textContent?.trim() ?? '')
    )!;
    expect(confirm).toBeDefined();
    await act(async () => confirm.click());
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  }
}

describe('AdminWalletReceiptsPage (T-04.2.02.04)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.documentElement.lang = 'en';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    document.cookie = `barghsa_csrf=${CSRF}; path=/`;
    vi.stubGlobal('fetch', vi.fn(defaultFetch));
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('withdraws an unanswered financial approval when the staff account changes', async () => {
    const render = (actor: string) =>
      act(async () =>
        root.render(
          <QueryProvider>
            <AccountUserProvider value={actor}>
              <AdminWalletReceiptsPage />
            </AccountUserProvider>
          </QueryProvider>
        )
      );
    await render('staff-one');
    await flush();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid=wallet-receipt-confirm]')!.click()
    );
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(
      document.querySelector('[role=dialog] [data-slot=financial-confirmation]')
    ).not.toBeNull();
    await render('staff-two');
    expect(document.querySelector('[role=dialog]')).toBeNull();
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  });

  it('changes views without clearing invoice/rejection drafts or refetching review data', async () => {
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    const invoice = container.querySelector<HTMLInputElement>('#apply-invoice-id')!;
    const reason = container.querySelector<HTMLTextAreaElement>('#reject-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        invoice,
        INVOICE_ID
      );
      invoice.dispatchEvent(new Event('input', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        reason,
        'Keep this bank investigation'
      );
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    const count = vi.mocked(fetch).mock.calls.length;
    for (const label of ['Table', 'Cards']) {
      const toggle = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
        (button) => button.textContent === label
      )!;
      await approveVisibleConfirmation();
      await act(async () => toggle.click());
      await flush();
      expect(invoice.value).toBe(INVOICE_ID);
      expect(reason.value).toBe('Keep this bank investigation');
      expect(container.querySelector('nav button[aria-current="true"]')).not.toBeNull();
      expect(vi.mocked(fetch).mock.calls.length).toBe(count);
    }
  });

  it('renders pending receipts and confirms the selected one', async () => {
    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    expect(container.textContent).toContain('Staff wallet receipt review');
    expect(container.querySelector('[data-testid="wallet-receipt-emergency-confirm"]')).toBeNull();
    expect(container.textContent).toContain('TRK-aaaa');
    expect(container.textContent).toContain('15 Aug 2026');
    expect(container.textContent).toContain('Sep 1, 2026, 3:00 AM');
    expect(container.textContent).toContain('250,000');
    expect(
      container.querySelector('[data-testid="admin-wallet-receipts-page"]')?.getAttribute('dir')
    ).toBe('ltr');

    const confirm = container.querySelector(
      '[data-testid="wallet-receipt-confirm"]'
    ) as HTMLButtonElement | null;
    expect(confirm).toBeTruthy();
    await approveVisibleConfirmation();
    await act(async () => {
      confirm!.click();
    });
    await flush();

    const fetchMock = vi.mocked(fetch);
    const confirmCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith(`/${TX_A}/confirm`) &&
        (init as RequestInit | undefined)?.method === 'POST'
    );
    expect(confirmCall).toBeTruthy();
    expect(JSON.parse(String((confirmCall?.[1] as RequestInit).body))).toEqual({
      expectedReviewHash: REVIEW_HASH,
    });
    expect(new Headers((confirmCall?.[1] as RequestInit).headers).get('X-CSRF-Token')).toBe(CSRF);
    expect(container.textContent).toContain('Receipt confirmed and wallet credited');
  });

  it.each(['en', 'fa'] as const)(
    'keeps a pending approval visible and preserves its invoice in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      let parked = false;
      const bound = receiptDto(TX_A, {
        dualApproval: { requestId: 'approval-1', initiatorId: 'finance-1', invoiceId: INVOICE_ID },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.endsWith(`/${TX_A}/confirm`)) {
            parked = true;
            return { ok: true, json: async () => bound } as Response;
          }
          if (parked && url.endsWith(`/bank-receipt-top-ups/${TX_A}`))
            return { ok: true, json: async () => bound } as Response;
          return defaultFetch(input, init);
        })
      );
      await act(async () => {
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
      });
      await flush();
      await approveVisibleConfirmation();
      await act(async () => {
        (
          container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement
        ).click();
      });
      await flush();
      expect(container.textContent).toContain(
        locale === 'en'
          ? 'Waiting for a different finance reviewer'
          : 'رسید در انتظار تأیید کارشناس مالی دیگری است'
      );
      expect(container.textContent).not.toContain(
        locale === 'en'
          ? 'Receipt confirmed and wallet credited'
          : 'رسید تأیید شد و کیف پول شارژ گردید'
      );
      const invoice = container.querySelector('input[name="invoiceId"]') as HTMLInputElement;
      expect(invoice.value).toBe(INVOICE_ID);
      expect(invoice.readOnly).toBe(true);
      expect(container.querySelector('[data-testid="wallet-receipt-confirm"]')).toBeTruthy();
    }
  );

  it.each(['en', 'fa'] as const)(
    'captures a permitted emergency reason through step-up in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      const pending = receiptDto(TX_A, {
        canEmergencyOverride: true,
        dualApproval: { requestId: 'approval-1', initiatorId: 'finance-1', invoiceId: null },
      });
      let verified = false;
      const bodies: unknown[] = [];
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = String(input);
        if (url.endsWith(`/bank-receipt-top-ups/${TX_A}`))
          return new Response(JSON.stringify(pending));
        if (url.endsWith(`/${TX_A}/confirm`)) {
          bodies.push(JSON.parse(String(init?.body)));
          if (!verified) return stepUpForbidden();
        }
        if (url.endsWith('/api/auth/step-up')) {
          verified = true;
          return new Response('{}');
        }
        return defaultFetch(input, init);
      });
      await act(async () => {
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
      });
      await flush();
      const button = container.querySelector(
        '[data-testid="wallet-receipt-emergency-confirm"]'
      ) as HTMLButtonElement;
      expect(button).toBeTruthy();
      expect(button.disabled).toBe(false);
      const reason = container.querySelector('#receipt-emergency-reason') as HTMLTextAreaElement;
      await approveVisibleConfirmation();
      await act(async () => button.click());
      await flush();
      await vi.waitFor(() => expect(document.activeElement).toBe(reason));
      expect(reason.getAttribute('aria-invalid')).toBe('true');
      expect(bodies).toEqual([]);
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
          reason,
          '  Bank deadline; second reviewer unavailable  '
        );
        reason.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await approveVisibleConfirmation();
      await act(async () => {
        button.click();
      });
      await flush();
      expect(reason.disabled).toBe(true);
      await approveVisibleConfirmation();
      await act(async () => {
        (
          document.querySelector(
            '[data-testid="wallet-receipt-step-up-cancel"]'
          ) as HTMLButtonElement
        ).click();
      });
      await flush();
      expect(document.activeElement).toBe(button);
      await approveVisibleConfirmation();
      await act(async () => {
        button.click();
      });
      await flush();
      const password = document.querySelector('[data-testid="wallet-receipt-step-up-password"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          password,
          'secret'
        );
        password.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await approveVisibleConfirmation();
      await act(async () => {
        (
          document.querySelector(
            '[data-testid="wallet-receipt-step-up-submit"]'
          ) as HTMLButtonElement
        ).click();
      });
      await flush();
      expect(bodies).toEqual(
        Array(3).fill({
          expectedReviewHash: REVIEW_HASH,
          emergencyOverrideReason: 'Bank deadline; second reviewer unavailable',
        })
      );
      expect(container.textContent).toContain(
        locale === 'en'
          ? 'Receipt settled with emergency override.'
          : 'رسید با تأیید اضطراری تسویه شد.'
      );
    }
  );

  it('requires a rejection reason before posting reject', async () => {
    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const form = container.querySelector('#reject-reason')?.closest('form');
    expect(form).toBeTruthy();
    await approveVisibleConfirmation();
    await act(async () => {
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(container.textContent).toContain(
      'Enter a customer-visible reason of 1–2000 characters without control characters.'
    );
    expect(container.querySelector('#reject-reason')?.getAttribute('aria-invalid')).toBe('true');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/reject'))).toBe(false);
  });

  async function editReason(value: string) {
    const input = container.querySelector<HTMLTextAreaElement>('#reject-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        value
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return input;
  }
  async function submitReason() {
    await approveVisibleConfirmation();
    await act(async () => {
      container
        .querySelector('#reject-reason')!
        .closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
  }

  it.each(['   ', 'bad\u0000reason', 'x'.repeat(2001)])(
    'validates rejection on blur and retains invalid text: %j',
    async (reason) => {
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      const input = await editReason(reason);
      await act(async () => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.value).toBe(reason);
      expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/reject'))).toBe(
        false
      );
      await editReason('Corrected bank investigation');
      await vi.waitFor(() => expect(input.getAttribute('aria-invalid')).not.toBe('true'));
    }
  );

  it.each([{ fields: ['reason'] }, { fields: ['reason', 'transactionId'] }, { fields: [] }])(
    'retains draft and localizes server validation fields $fields',
    async ({ fields }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          if (String(input).endsWith('/reject'))
            return new Response(
              JSON.stringify({
                error: {
                  code: 'VALIDATION:INPUT:INVALID',
                  fields,
                  message: 'Private server diagnostic',
                },
              }),
              { status: 400 }
            );
          return defaultFetch(input, init);
        })
      );
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      const invoice = container.querySelector<HTMLInputElement>('#apply-invoice-id')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          invoice,
          INVOICE_ID
        );
        invoice.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await flush();
      const input = await editReason('  Preserve this bank investigation  ');
      await submitReason();
      expect(input.value).toBe('  Preserve this bank investigation  ');
      expect(invoice.value).toBe(INVOICE_ID);
      expect(container.textContent).not.toContain('Private server diagnostic');
      if (fields.length === 1) {
        await act(
          async () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            )
        );
        await vi.waitFor(() => expect(document.activeElement).toBe(input));
        expect(input.getAttribute('aria-invalid')).toBe('true');
        const errorId = input.getAttribute('aria-describedby')!.split(' ')[0]!;
        expect(document.getElementById(errorId)?.textContent).toContain('1–2000');
      } else {
        expect(input.getAttribute('aria-invalid')).not.toBe('true');
        expect(container.querySelector('[role="alert"]')?.textContent).toContain(
          'Failed to save the decision'
        );
      }
    }
  );

  it('clears private rejection work after an explicit permission denial', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/reject'))
          return new Response(
            JSON.stringify({ error: { code: ErrorCodes.AUTHZ_FORBIDDEN.code } }),
            { status: 403 }
          );
        return defaultFetch(input, init);
      })
    );
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    await editReason('Clear this private investigation');
    await submitReason();
    expect(container.querySelector('#reject-reason')).toBeNull();
    expect(container.textContent).not.toContain('TRK-aaaa');
    expect(container.textContent).toContain('You cannot view these receipts.');
  });

  it('locks validation and a pending rejection before duplicate submits and retains the draft after network failure', async () => {
    let fail!: () => void;
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/reject'))
        return new Promise<Response>((_, reject) => {
          fail = () => reject(new Error('network'));
        });
      return defaultFetch(input, init);
    });
    vi.stubGlobal('fetch', fetcher);
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    const input = await editReason('Keep this investigation');
    await approveVisibleConfirmation();
    await act(async () => {
      const form = input.closest('form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith('/reject'))).toHaveLength(1);
    expect(input.disabled).toBe(true);
    const button = container.querySelector<HTMLButtonElement>(
      '[data-testid="wallet-receipt-reject"]'
    )!;
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.querySelector('.animate-spin')).not.toBeNull();
    await act(async () => fail());
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('Keep this investigation');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      confirmationText('unconfirmed', 'en')
    );
  });

  it('rejects with a customer-visible reason and never posts confirm', async () => {
    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const textarea = container.querySelector('#reject-reason') as HTMLTextAreaElement | null;
    expect(textarea).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, '  Illegible scan  ');
      textarea!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      container
        .querySelector('[data-testid="wallet-receipt-reject"]')
        ?.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
      textarea!
        .closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    const fetchMock = vi.mocked(fetch);
    const rejectCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith(`/${TX_A}/reject`) &&
        (init as RequestInit | undefined)?.method === 'POST'
    );
    expect(rejectCall).toBeTruthy();
    expect((rejectCall?.[1] as RequestInit).body).toBe(
      JSON.stringify({ reason: 'Illegible scan' })
    );
    expect(new Headers((rejectCall?.[1] as RequestInit).headers).get('X-CSRF-Token')).toBe(CSRF);
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/confirm') && (init as RequestInit | undefined)?.method === 'POST'
      )
    ).toBe(false);
    expect(container.textContent).toContain('Receipt rejected; balance unchanged');
  });

  it('previews overpayment and confirms with the invoice id', async () => {
    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const invoiceInput = container.querySelector('#apply-invoice-id') as HTMLInputElement | null;
    expect(invoiceInput).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(invoiceInput, INVOICE_ID);
      invoiceInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await flush();

    expect(container.textContent).toContain('The receipt exceeds the invoice remaining');
    expect(container.textContent).toContain('Excess credited to wallet');
    expect(
      (container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement)
        .textContent
    ).toContain('Review payment');
    expect(
      (container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement)
        .disabled
    ).toBe(false);

    await approveVisibleConfirmation();
    await act(async () => {
      (
        container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    const fetchMock = vi.mocked(fetch);
    const confirmCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).endsWith(`/${TX_A}/confirm`) &&
        (init as RequestInit | undefined)?.method === 'POST'
    );
    expect(confirmCall).toBeTruthy();
    expect(JSON.parse(String((confirmCall?.[1] as RequestInit).body))).toEqual({
      expectedReviewHash: REVIEW_HASH,
      invoiceId: INVOICE_ID,
    });
  });

  it('does not confirm against an invoice when allocation preview fails', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes(`/${TX_A}/review?`) && method === 'GET') {
        return {
          ok: false,
          status: 409,
          json: async () => ({
            message: "Invoice in state 'Cancelled' cannot receive a bank-receipt allocation",
          }),
        } as Response;
      }
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const invoiceInput = container.querySelector('#apply-invoice-id') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(invoiceInput, INVOICE_ID);
      invoiceInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await flush();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      text('admin.walletReceipts.error.allocation', 'en')
    );
    expect(container.textContent).not.toContain('cannot receive a bank-receipt allocation');
    expect(invoiceInput.value).toBe(INVOICE_ID);
    const confirm = container.querySelector(
      '[data-testid="wallet-receipt-confirm"]'
    ) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/confirm') && (init as RequestInit | undefined)?.method === 'POST'
      )
    ).toBe(false);
  });

  it('retries step-up confirm with the invoice id captured at first click', async () => {
    let confirmCalls = 0;
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith(`/${TX_A}/confirm`) && method === 'POST') {
        confirmCalls += 1;
        expect(JSON.parse(String(init?.body))).toEqual({
          expectedReviewHash: REVIEW_HASH,
          invoiceId: INVOICE_ID,
        });
        if (confirmCalls === 1) return stepUpForbidden();
        return {
          ok: true,
          json: async () =>
            receiptDto(TX_A, {
              state: 'Released',
              canDecide: false,
              overpayment: {
                invoiceId: INVOICE_ID,
                remainingBefore: '100000',
                invoiceAllocation: '100000',
                walletCreditAmount: '150000',
                overpaymentCreditTransactionId: 'credit-overpay',
              },
            }),
        } as Response;
      }
      if (url.endsWith('/api/auth/step-up') && method === 'POST') {
        return { ok: true, json: async () => ({ message: 'ok' }) } as Response;
      }
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const invoiceInput = container.querySelector('#apply-invoice-id') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(invoiceInput, INVOICE_ID);
      invoiceInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await flush();

    await approveVisibleConfirmation();
    await act(async () => {
      (
        container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(confirmCalls).toBe(1);
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).not.toBeNull();

    const password = document.querySelector(
      '[data-testid="wallet-receipt-step-up-password"]'
    ) as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(password, 'secret');
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      (
        document.querySelector('[data-testid="wallet-receipt-step-up-submit"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(confirmCalls).toBe(2);
    expect(container.textContent).toContain('the excess was credited to the wallet');
  });

  it.each(['confirm', 'reject'] as const)(
    'keeps a delayed %s step-up bound to the receipt originally reviewed',
    async (decision) => {
      let release!: (response: Response) => void;
      const delayed = new Promise<Response>((resolve) => {
        release = resolve;
      });
      const targets: string[] = [];
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = String(input);
        if (init?.method === 'POST' && url.endsWith(`/${decision}`)) {
          targets.push(url);
          if (targets.length === 1) return delayed;
        }
        if (url.endsWith('/api/auth/step-up')) {
          return new Response(JSON.stringify({ message: 'ok' }));
        }
        return defaultFetch(input, init);
      });
      await act(async () => {
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
      });
      await flush();
      if (decision === 'reject') {
        const reason = container.querySelector('textarea')!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
            reason,
            'Receipt does not match'
          );
          reason.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      await approveVisibleConfirmation();
      await act(async () => {
        (
          container.querySelector(`[data-testid="wallet-receipt-${decision}"]`) as HTMLButtonElement
        ).click();
      });
      await flush();
      await act(async () => {
        Array.from(container.querySelectorAll('nav button'))
          .find((button) => button.getAttribute('aria-label')?.endsWith('TRK-bbbb'))!
          .dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      await act(async () => {
        release(stepUpForbidden());
      });
      await flush();
      const password = document.querySelector('[data-testid="wallet-receipt-step-up-password"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          password,
          'secret'
        );
        password.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await approveVisibleConfirmation();
      await act(async () => {
        (
          document.querySelector(
            '[data-testid="wallet-receipt-step-up-submit"]'
          ) as HTMLButtonElement
        ).click();
      });
      await flush();
      expect(targets).toEqual([
        `/api/admin/wallet/bank-receipt-top-ups/${TX_A}/${decision}`,
        `/api/admin/wallet/bank-receipt-top-ups/${TX_A}/${decision}`,
      ]);
      expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    }
  );

  it('opens a step-up challenge on confirm, then retries after verification', async () => {
    let confirmCalls = 0;
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith(`/${TX_A}/confirm`) && method === 'POST') {
        confirmCalls += 1;
        if (confirmCalls === 1) return stepUpForbidden();
        return {
          ok: true,
          json: async () =>
            receiptDto(TX_A, {
              state: 'Released',
              canDecide: false,
              creditTransactionId: 'credit-1',
            }),
        } as Response;
      }
      if (url.endsWith('/api/auth/step-up') && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ password: 'secret' });
        return { ok: true, json: async () => ({ message: 'ok' }) } as Response;
      }
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    await approveVisibleConfirmation();
    await act(async () => {
      (
        container.querySelector('[data-testid="wallet-receipt-confirm"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(confirmCalls).toBe(1);
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).not.toBeNull();
    expect(
      document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')?.textContent
    ).toContain('Verification required');

    const password = document.querySelector(
      '[data-testid="wallet-receipt-step-up-password"]'
    ) as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(password, 'secret');
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      (
        document.querySelector('[data-testid="wallet-receipt-step-up-submit"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(confirmCalls).toBe(2);
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    expect(container.textContent).toContain('Receipt confirmed and wallet credited');
  });

  it('restores focus to confirm when the step-up dialog is cancelled', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith(`/${TX_A}/confirm`) && method === 'POST') return stepUpForbidden();
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const confirm = container.querySelector(
      '[data-testid="wallet-receipt-confirm"]'
    ) as HTMLButtonElement;
    await approveVisibleConfirmation();
    await act(async () => {
      confirm.click();
    });
    await flush();
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).not.toBeNull();

    await approveVisibleConfirmation();
    await act(async () => {
      (
        document.querySelector('[data-testid="wallet-receipt-step-up-cancel"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    expect(document.activeElement).toBe(confirm);
  });

  it('opens a step-up challenge on reject, then retries after verification', async () => {
    let rejectCalls = 0;
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith(`/${TX_A}/reject`) && method === 'POST') {
        rejectCalls += 1;
        if (rejectCalls === 1) return stepUpForbidden();
        return {
          ok: true,
          json: async () =>
            receiptDto(TX_A, {
              state: 'Rejected',
              canDecide: false,
            }),
        } as Response;
      }
      if (url.endsWith('/api/auth/step-up') && method === 'POST') {
        expect(JSON.parse(String(init?.body))).toEqual({ password: 'secret' });
        return { ok: true, json: async () => ({ message: 'ok' }) } as Response;
      }
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const textarea = container.querySelector('#reject-reason') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, 'Illegible scan');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      textarea
        .closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(rejectCalls).toBe(1);
    const dialog = document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-describedby')).toBe('wallet-receipt-step-up-description');
    expect(
      document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')?.textContent
    ).toContain('Verification required');

    const password = document.querySelector(
      '[data-testid="wallet-receipt-step-up-password"]'
    ) as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(password, 'secret');
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      (
        document.querySelector('[data-testid="wallet-receipt-step-up-submit"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(rejectCalls).toBe(2);
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    expect(container.textContent).toContain('Receipt rejected; balance unchanged');
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/confirm') && (init as RequestInit | undefined)?.method === 'POST'
      )
    ).toBe(false);
  });

  it('restores focus to reject when the step-up dialog is cancelled', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith(`/${TX_A}/reject`) && method === 'POST') return stepUpForbidden();
      return defaultFetch(input, init);
    });

    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();

    const textarea = container.querySelector('#reject-reason') as HTMLTextAreaElement;
    const reject = container.querySelector(
      '[data-testid="wallet-receipt-reject"]'
    ) as HTMLButtonElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textarea, 'Payer name does not match');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await approveVisibleConfirmation();
    await act(async () => {
      textarea
        .closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).not.toBeNull();

    await approveVisibleConfirmation();
    await act(async () => {
      (
        document.querySelector('[data-testid="wallet-receipt-step-up-cancel"]') as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    expect(document.activeElement).toBe(reject);
  });

  it('renders Persian copy when the document language is fa', async () => {
    document.documentElement.lang = 'fa';
    await act(async () => {
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>);
    });
    await flush();
    expect(container.textContent).toContain('بررسی رسید شارژ کیف پول');
    expect(container.textContent).toContain('بررسی پرداخت');
    expect(container.textContent).toContain('رد رسید');
    expect(
      container.querySelector('[data-testid="admin-wallet-receipts-page"]')?.getAttribute('dir')
    ).toBe('rtl');
  });
  it.each([
    { body: null },
    { body: 'denied' },
    { body: {} },
    { body: { message: 'Policy denied' } },
    { body: { error: 'Policy denied' } },
    { body: { error: { message: 'Policy denied' } } },
    { body: { error: { code: 12, message: '' } } },
    { body: { error: 12 } },
    { body: { error: { code: 'OTHER' } } },
  ])('keeps a failed receipt decision available for correction %#', async ({ body }) => {
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input).endsWith(`/${TX_A}/confirm`)
        ? new Response(JSON.stringify(body), { status: 403 })
        : defaultFetch(input, init)
    );
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    await approveVisibleConfirmation();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-confirm"]')!.click()
    );
    await flush();
    expect(container.querySelector('[role=alert]')?.textContent).toBeTruthy();
    expect(container.textContent).toContain('TRK-aaaa');
    expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-confirm"]')?.disabled
    ).toBe(false);
  });
  it.each(['server message', 'invalid-json', 'network', 'non-error'] as const)(
    'shows a safe local retry for receipt queue failure %s without granting decision controls',
    async (kind) => {
      let failQueue = true;
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (failQueue && String(input).endsWith('/bank-receipt-top-ups')) {
          if (kind === 'network') throw new Error('Queue unavailable');
          if (kind === 'non-error') throw 'offline';
          if (kind === 'server message')
            return Response.json({ message: 'private-receipt-diagnostic' }, { status: 503 });
          return new Response('not json', { status: 503 });
        }
        return defaultFetch(input, init);
      });
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      expect(container.querySelector('[role=alert]')?.textContent).toContain(
        'Failed to load receipts'
      );
      expect(container.textContent).not.toMatch(/private-receipt-diagnostic|Queue unavailable/);
      expect(container.querySelector('[data-testid="wallet-receipt-confirm"]')).toBeNull();
      const retry = [...container.querySelectorAll('button')].find(
        (button) => button.textContent === 'Retry receipt queue'
      )!;
      failQueue = false;
      await act(async () => retry.click());
      await flush();
      expect(container.querySelector('[role=alert]')).toBeNull();
      expect(container.textContent).toContain('TRK-aaaa');
      expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    }
  );
  it.each(['network', 'denied', 'expired-again'] as const)(
    'keeps failed step-up %s open without crediting the receipt',
    async (kind) => {
      let confirms = 0;
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith(`/${TX_A}/confirm`)) {
          confirms++;
          return new Response(JSON.stringify({ requiresStepUp: true }), { status: 403 });
        }
        if (String(input).endsWith('/auth/step-up')) {
          if (kind === 'network') throw new Error('offline');
          return new Response('{}', { status: kind === 'denied' ? 403 : 200 });
        }
        return defaultFetch(input, init);
      });
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      await approveVisibleConfirmation();
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-confirm"]')!
          .click()
      );
      await flush();
      const password = document.querySelector<HTMLInputElement>(
        '[data-testid="wallet-receipt-step-up-password"]'
      )!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          password,
          'secret'
        );
        password.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await approveVisibleConfirmation();
      await act(async () =>
        document
          .querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-step-up-submit"]')!
          .click()
      );
      await flush();
      expect(confirms).toBe(kind === 'expired-again' ? 2 : 1);
      const dialog = document.querySelector<HTMLElement>(
        '[data-testid="wallet-receipt-step-up-dialog"]'
      )!;
      expect(dialog.querySelector('[role=alert]')?.textContent).toBeTruthy();
      await act(async () =>
        dialog.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, shiftKey: true })
        )
      );
      expect(dialog.contains(document.activeElement)).toBe(true);
      await act(async () =>
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
      );
      expect(document.activeElement).toBe(password);
      await act(async () =>
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      );
      expect(document.querySelector('[data-testid="wallet-receipt-step-up-dialog"]')).toBeNull();
    }
  );

  it.each(['receipt.png', 'receipt.pdf', 'receipt.txt'])(
    'requests the private preview for %s without embedding the original',
    async (key) => {
      const dto = receiptDto(TX_A, {
        attachmentKey: key,
        attachmentUrl: 'https://files.example.com/receipt',
        paymentDate: null,
        payerReference: null,
        customerNote: null,
        submittedAt: null,
      });
      vi.mocked(fetch).mockImplementation(async (input, init) =>
        String(input).endsWith('/bank-receipt-top-ups')
          ? new Response(JSON.stringify({ items: [dto] }))
          : String(input).endsWith('/' + TX_A)
            ? new Response(JSON.stringify(dto))
            : defaultFetch(input, init)
      );
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        `/api/admin/wallet/bank-receipt-top-ups/${TX_A}/attachment-preview`
      );
      expect(container.querySelector('iframe,object,embed')).toBeNull();
      expect(container.querySelector('a[href="https://files.example.com/receipt"]')).not.toBeNull();
      expect(container.textContent).not.toContain('Invalid Date');
    }
  );
  it.each(['network', 'invalid-json'] as const)(
    'keeps the queue snapshot when detail read fails: %s',
    async (kind) => {
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith('/' + TX_A)) {
          if (kind === 'network') throw new Error('offline');
          return new Response('not json');
        }
        return defaultFetch(input, init);
      });
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      expect(container.textContent).toContain('TRK-aaaa');
      expect(container.querySelector('[data-testid="wallet-receipt-confirm"]')).not.toBeNull();
    }
  );
  it.each(['network', 'server', 'invalid-json', 'invalid-credit'] as const)(
    'preserves the selected receipt after uncertain decision %s',
    async (kind) => {
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith(`/${TX_A}/confirm`)) {
          if (kind === 'network') throw new Error('offline');
          if (kind === 'server') return new Response(null, { status: 503 });
          if (kind === 'invalid-credit')
            return Response.json({
              ...receiptDto(TX_A, { state: 'Released', canDecide: false }),
              reviewHash: REVIEW_HASH,
              overpayment: { walletCreditAmount: 'malformed' },
            });
          return new Response('not json');
        }
        return defaultFetch(input, init);
      });
      await act(async () =>
        root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
      );
      await flush();
      await approveVisibleConfirmation();
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-confirm"]')!
          .click()
      );
      await flush();
      expect(container.querySelector('[role=alert]')?.textContent).toContain(
        confirmationText('unconfirmed', 'en')
      );
      expect(
        vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith(`/${TX_A}/confirm`))
      ).toHaveLength(1);
      expect(container.textContent).toContain('TRK-aaaa');
    }
  );
  async function editConfirmationField(id: string, value: string) {
    const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    await act(async () => {
      const prototype =
        field instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    return field;
  }
  function feedback(field: HTMLElement) {
    return field
      .getAttribute('aria-describedby')
      ?.split(' ')
      .map((id) => document.getElementById(id))
      .find((node) => node?.getAttribute('role') === 'alert');
  }
  function confirmNode(emergency = false) {
    return container.querySelector<HTMLButtonElement>(
      `[data-testid="wallet-receipt-${emergency ? 'emergency-confirm' : 'confirm'}"]`
    )!;
  }
  async function renderConfirmation(emergency = false) {
    if (emergency) {
      const existing = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockImplementation((input, init) =>
        String(input).endsWith(`/bank-receipt-top-ups/${TX_A}`)
          ? Promise.resolve(
              Response.json(
                receiptDto(TX_A, {
                  canEmergencyOverride: true,
                  dualApproval: {
                    requestId: 'approval-1',
                    initiatorId: 'finance-1',
                    invoiceId: INVOICE_ID,
                  },
                })
              )
            )
          : existing(input, init)
      );
    }
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    await vi.waitFor(() => expect(confirmNode(emergency)?.disabled).toBe(false));
  }
  async function submitConfirmation(emergency = false, times = 1) {
    await approveVisibleConfirmation();
    await act(async () => {
      for (let index = 0; index < times; index++)
        confirmNode(emergency)
          .closest('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
  }

  it.each(['bad', '11111111-1111', 'invalid-private-invoice'])(
    'retains and focuses invalid invoice input %j without asking for a review or writing money',
    async (raw) => {
      await renderConfirmation();
      const reason = await editConfirmationField('reject-reason', 'Retain rejection draft');
      const field = await editConfirmationField('apply-invoice-id', raw);
      expect(field.getAttribute('aria-invalid')).toBeNull();
      expect(confirmNode().disabled).toBe(false);
      await submitConfirmation();
      await vi.waitFor(() => expect(document.activeElement).toBe(field));
      expect(feedback(field)?.textContent).toBe(text('admin.walletReceipts.error.invoiceId', 'en'));
      expect((field as HTMLInputElement).value).toBe(raw);
      expect((reason as HTMLTextAreaElement).value).toBe('Retain rejection draft');
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(
            ([url, init]) => String(url).includes('/review?') || init?.method === 'POST'
          )
      ).toBe(false);
    }
  );

  it.each(['en', 'fa'] as const)(
    'corrects touched invoice feedback and reviews canonical UUIDs in %s',
    async (locale) => {
      document.documentElement.lang = locale;
      await renderConfirmation();
      const field = await editConfirmationField('apply-invoice-id', 'bad');
      await act(async () => {
        field.focus();
        field.blur();
      });
      await vi.waitFor(() =>
        expect(feedback(field)?.textContent).toBe(
          text('admin.walletReceipts.error.invoiceId', locale)
        )
      );
      const invoice = 'abcdefab-1111-7111-8111-111111111111';
      const raw = ` ${invoice.toUpperCase()} `;
      await editConfirmationField('apply-invoice-id', raw);
      await vi.waitFor(() => expect(confirmNode().disabled).toBe(false));
      expect(feedback(field)).toBeUndefined();
      expect((field as HTMLInputElement).value).toBe(raw);
      expect(
        vi
          .mocked(fetch)
          .mock.calls.some(([url]) => String(url).endsWith(`/review?invoiceId=${invoice}`))
      ).toBe(true);
      await submitConfirmation();
      const write = vi
        .mocked(fetch)
        .mock.calls.find(
          ([url, init]) => String(url).endsWith('/confirm') && init?.method === 'POST'
        );
      expect(JSON.parse(String(write?.[1]?.body))).toEqual({
        expectedReviewHash: REVIEW_HASH,
        invoiceId: invoice,
      });
    }
  );

  it.each([
    { name: 'empty', raw: '', message: text('admin.walletReceipts.error.emergencyReason', 'en') },
    {
      name: 'whitespace',
      raw: '  ',
      message: text('admin.walletReceipts.error.emergencyReason', 'en'),
    },
    {
      name: 'over the limit',
      raw: 'x'.repeat(2001),
      message: receiptEditorMessages.en.reasonTooLong,
    },
  ])(
    'retains and focuses invalid emergency reason without writing: $name',
    async ({ raw, message }) => {
      await renderConfirmation(true);
      const field = await editConfirmationField('receipt-emergency-reason', raw);
      await submitConfirmation(true);
      await vi.waitFor(() => expect(document.activeElement).toBe(field));
      expect(feedback(field)?.textContent).toBe(message);
      expect((field as HTMLTextAreaElement).value).toBe(raw);
      expect(container.querySelector<HTMLInputElement>('#apply-invoice-id')?.value).toBe(
        INVOICE_ID
      );
      expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    }
  );

  it.each([
    { emergency: false, fields: ['invoiceId'], owned: true },
    { emergency: false, fields: ['invoiceId', 'expectedReviewHash'], owned: false },
    { emergency: false, fields: ['emergencyOverrideReason'], owned: false },
    { emergency: true, fields: ['emergencyOverrideReason'], owned: true },
    { emergency: true, fields: ['invoiceId'], owned: false },
    { emergency: true, fields: ['invoiceId', 'emergencyOverrideReason'], owned: false },
    { emergency: true, fields: ['emergencyOverrideReason', 'actorUserId'], owned: false },
  ])('maps only editable confirmation metadata %#', async ({ emergency, fields, owned }) => {
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).endsWith('/confirm')
        ? Promise.resolve(
            Response.json(
              {
                error: { code: ErrorCodes.VALIDATION_INPUT_INVALID.code, fields },
                message: 'private-finance-diagnostic',
              },
              { status: 400 }
            )
          )
        : defaultFetch(input, init)
    );
    await renderConfirmation(emergency);
    const invoiceRaw = ` ${INVOICE_ID} `;
    if (!emergency) await editConfirmationField('apply-invoice-id', invoiceRaw);
    const rejection = await editConfirmationField('reject-reason', 'Keep rejection investigation');
    const raw = '  Keep emergency investigation  ';
    if (emergency) await editConfirmationField('receipt-emergency-reason', raw);
    await vi.waitFor(() => expect(confirmNode(emergency).disabled).toBe(false));
    await submitConfirmation(emergency);
    const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      emergency ? '#receipt-emergency-reason' : '#apply-invoice-id'
    )!;
    if (owned) {
      await vi.waitFor(() => expect(document.activeElement).toBe(field));
      expect(feedback(field)?.textContent).toBe(
        text(
          emergency
            ? 'admin.walletReceipts.error.emergencyReason'
            : 'admin.walletReceipts.error.invoiceId',
          'en'
        )
      );
    } else {
      await vi.waitFor(() =>
        expect(container.querySelector('[role="alert"]')?.textContent).toBe(
          text('admin.walletReceipts.error.save', 'en')
        )
      );
      expect(feedback(field)).toBeUndefined();
    }
    expect(field.disabled).toBe(false);
    expect(field.value).toBe(emergency ? raw : invoiceRaw);
    expect((rejection as HTMLTextAreaElement).value).toBe('Keep rejection investigation');
    expect(container.querySelector<HTMLInputElement>('#apply-invoice-id')?.readOnly).toBe(
      emergency
    );
    expect(container.textContent).not.toContain('private-finance-diagnostic');
  });

  it.each([false, true])(
    'locks all receipt drafts and duplicate confirmation before the write settles (emergency=%s)',
    async (emergency) => {
      let finish!: (response: Response) => void;
      const bodies: unknown[] = [];
      vi.mocked(fetch).mockImplementation((input, init) => {
        if (String(input).endsWith('/confirm')) {
          bodies.push(JSON.parse(String(init?.body)));
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        }
        return defaultFetch(input, init);
      });
      await renderConfirmation(emergency);
      if (!emergency) await editConfirmationField('apply-invoice-id', INVOICE_ID);
      if (emergency)
        await editConfirmationField('receipt-emergency-reason', '  Urgent bank deadline  ');
      await vi.waitFor(() => expect(confirmNode(emergency).disabled).toBe(false));
      await submitConfirmation(emergency, 2);
      expect(bodies).toHaveLength(1);
      expect(container.querySelector<HTMLInputElement>('#apply-invoice-id')?.disabled).toBe(true);
      expect(container.querySelector<HTMLTextAreaElement>('#reject-reason')?.disabled).toBe(true);
      expect(confirmNode(emergency).getAttribute('aria-busy')).toBe('true');
      expect(confirmNode(emergency).querySelector('.animate-spin')).not.toBeNull();
      await submitConfirmation(emergency, 2);
      expect(bodies).toHaveLength(1);
      await act(async () =>
        finish(Response.json({ message: 'private-finance-diagnostic' }, { status: 503 }))
      );
      await vi.waitFor(() => expect(confirmNode(emergency).disabled).toBe(false));
      expect(container.textContent).not.toContain('private-finance-diagnostic');
      expect(container.querySelector<HTMLInputElement>('#apply-invoice-id')?.value).toBe(
        INVOICE_ID
      );
      if (emergency)
        expect(
          container.querySelector<HTMLTextAreaElement>('#receipt-emergency-reason')?.value
        ).toBe('  Urgent bank deadline  ');
    }
  );

  it('ignores late owned-field failures after the receipt workspace is replaced', async () => {
    let finish!: (response: Response) => void;
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).endsWith('/confirm')
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : defaultFetch(input, init)
    );
    await renderConfirmation();
    await submitConfirmation();
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage key="replacement" />}</QueryProvider>)
    );
    await flush();
    const field = await editConfirmationField('apply-invoice-id', INVOICE_ID);
    await act(async () =>
      finish(
        Response.json(
          { error: { code: ErrorCodes.VALIDATION_INPUT_INVALID.code, fields: ['invoiceId'] } },
          { status: 400 }
        )
      )
    );
    expect((field as HTMLInputElement).value).toBe(INVOICE_ID);
    expect(feedback(field)).toBeUndefined();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('retains invoice and rejection drafts through owned review errors and clears feedback after an explicit fresh review', async () => {
    let failure = true;
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).includes('/review?') && failure
        ? Promise.resolve(
            Response.json(
              {
                error: { code: ErrorCodes.VALIDATION_INPUT_INVALID.code, fields: ['invoiceId'] },
                message: 'private-review-diagnostic',
              },
              { status: 400 }
            )
          )
        : defaultFetch(input, init)
    );
    await renderConfirmation();
    await editConfirmationField('reject-reason', 'Keep valid rejection reason');
    const field = await editConfirmationField('apply-invoice-id', ` ${INVOICE_ID} `);
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    expect(feedback(field)?.textContent).toBe(text('admin.walletReceipts.error.invoiceId', 'en'));
    expect(confirmNode().disabled).toBe(true);
    expect(container.textContent).not.toContain('private-review-diagnostic');
    await act(async () => {
      field.focus();
      field.blur();
    });
    await flush();
    expect(feedback(field)?.textContent).toBe(text('admin.walletReceipts.error.invoiceId', 'en'));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    failure = false;
    const refresh = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === text('admin.walletReceipts.review.refresh', 'en')
    )!;
    await approveVisibleConfirmation();
    await act(async () => refresh.click());
    await flush();
    await vi.waitFor(() => expect(confirmNode().disabled).toBe(false));
    expect(feedback(field)).toBeUndefined();
    expect((field as HTMLInputElement).value).toBe(` ${INVOICE_ID} `);
    expect(container.querySelector<HTMLTextAreaElement>('#reject-reason')?.value).toBe(
      'Keep valid rejection reason'
    );
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('does not enable an invoice confirmation when the allocation request disconnects', async () => {
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes('/review?')) throw new Error('offline');
      return defaultFetch(input, init);
    });
    await act(async () =>
      root.render(<QueryProvider>{<AdminWalletReceiptsPage />}</QueryProvider>)
    );
    await flush();
    const input = container.querySelector<HTMLInputElement>('#apply-invoice-id')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        INVOICE_ID
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(
      container.querySelector<HTMLButtonElement>('[data-testid="wallet-receipt-confirm"]')?.disabled
    ).toBe(true);
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });
});
