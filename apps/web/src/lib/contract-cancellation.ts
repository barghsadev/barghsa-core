import { normalizeIrrAmountDigits } from './irr-amount-input.js';

export interface CancellationRefund {
  invoiceId: string;
  amount: string;
  destination: 'wallet' | 'external_bank';
}
export interface CancellationStatus {
  contractId: string;
  state: string;
  cancelledAt: string | null;
  financialStatus:
    'not_cancelled' | 'unverified' | 'needs_attention' | 'closed' | 'refunds_pending';
  financiallyClosed: boolean;
  refundAmount: string;
  returnedAmount: string;
  canCancel?: boolean;
  canReject?: boolean;
  canChooseRefund?: boolean;
  refunds: Array<
    CancellationRefund & { id: string; state: string; transactionState: string | null }
  >;
}
export interface CancellationPreview {
  terminalAction?: 'reject';
  contractId: string;
  profileId: string;
  versionId: string;
  fingerprint: string;
  serviceType: string;
  refundableAmount: string;
  blockers: string[];
  invoices: Array<{
    id: string;
    paidAmount: string;
    refundedAmount: string;
    availableRefundAmount: string;
    refundableAmount: string;
  }>;
}
export interface CancellationIntent {
  terminalAction?: 'cancel' | 'reject';
  contractId: string;
  id: string;
  customerRequestId?: string | null;
  versionId: string;
  reason: string;
  financialFingerprint: string;
  status: 'ready' | 'awaiting_approval' | 'rejected' | 'executed';
  approvalRequestId: string | null;
  refundDecision: { mode: 'full_wallet' | 'custom'; refunds: CancellationRefund[] };
}
export function validCancellationAmount(raw: string, available: string) {
  const amount = normalizeIrrAmountDigits(raw);
  return (
    /^(0|[1-9][0-9]{0,18})$/.test(amount) &&
    BigInt(amount) <= BigInt(available) &&
    BigInt(amount) <= 9223372036854775807n
  );
}

export function cancellationRefundTotals(
  invoices: CancellationPreview['invoices'],
  lines: Record<string, Pick<CancellationRefund, 'amount' | 'destination'>>
) {
  const totals = { wallet: 0n, external_bank: 0n };
  for (const invoice of invoices) {
    const line = lines[invoice.id];
    if (
      !line ||
      (line.destination !== 'wallet' && line.destination !== 'external_bank') ||
      !validCancellationAmount(line.amount, invoice.availableRefundAmount)
    )
      return null;
    totals[line.destination] += BigInt(normalizeIrrAmountDigits(line.amount));
  }
  return totals;
}
export type ContractCancellationView =
  | { action: 'request' | 'cancel' | 'reject' }
  | { action: 'review-cancellation' | 'decline-cancellation'; requestId: string };
