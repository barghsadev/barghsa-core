import { FinancialReviewSummary } from '@barghsa/ui';
import type { BankReceiptConfirmationReview } from '@barghsa/shared/finance';
import { tWalletReceipts as t } from '@barghsa/i18n/wallet-receipts';
import { tWorkspace as adminText } from '@barghsa/i18n/workspace-admin';
import { t as appText } from '@barghsa/i18n/workspace';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { invoiceFinancialReviewRows } from './InvoiceFinancialReviewRows.js';

export function BankReceiptRejectionSummary({
  amount,
  receiptId,
  reference,
  reason,
}: {
  amount: string;
  receiptId: string;
  reference: string | null;
  reason: string;
}) {
  const locale = useLocale();
  const numbers = useFinancialFormatting(locale);
  return (
    <FinancialReviewSummary
      title={receiptEditorMessages[locale].rejectionDetails}
      compact
      totalFirst
      total={{
        label: adminText('admin.invoiceReceipts.amount', locale),
        value: numbers.reviewMoney(amount),
      }}
      rows={[
        {
          id: 'receipt',
          label: reference
            ? adminText('admin.invoiceReceipts.reference', locale)
            : adminText('admin.invoiceReceipts.receipt', locale),
          value: <span className="wrap-anywhere">{reference || receiptId}</span>,
        },
        {
          id: 'reason',
          label: adminText('admin.invoiceReceipts.reason', locale),
          value: <span className="whitespace-pre-wrap wrap-anywhere">{reason}</span>,
        },
      ]}
    />
  );
}

export function BankReceiptFinancialReview({
  review,
  formatDate,
  formatPaymentDate,
  emergency = false,
}: {
  review: BankReceiptConfirmationReview;
  formatDate: (value: string) => string;
  formatPaymentDate: (value: string | null) => string;
  emergency?: boolean;
}) {
  const locale = useLocale(),
    numbers = useFinancialFormatting(locale),
    data = review.data;
  const text = (key: string) => t(`admin.walletReceipts.${key}`, locale);
  return (
    <FinancialReviewSummary
      title={text('review.title')}
      rows={[
        ...(data.invoice
          ? invoiceFinancialReviewRows(data.invoice, locale, numbers, formatDate)
          : [
              {
                id: 'profile',
                label: text('review.profile'),
                value: data.profile.title || data.profile.id,
              },
            ]),
        { id: 'source', label: text('review.source'), value: text('review.bank') },
        {
          id: 'receipt',
          label: text('paymentDate'),
          value: formatPaymentDate(data.receipt.paymentDate),
        },
        {
          id: 'reference',
          label: text('payerReference'),
          value: data.receipt.payerReference ?? text('none'),
        },
        ...(data.receipt.bankName
          ? [
              {
                id: 'bank-name',
                label: adminText('admin.invoiceReceipts.bankName', locale),
                value: data.receipt.bankName,
              },
            ]
          : []),
        {
          id: 'submitted',
          label: text('submittedAt'),
          value: formatDate(data.receipt.submittedAt),
        },
        ...(data.receipt.state
          ? [
              {
                id: 'receipt-state',
                label: adminText('admin.invoiceReceipts.state', locale),
                value: appText(`invoices.activity.state.${data.receipt.state}`, locale),
              },
            ]
          : []),
        {
          id: 'invoiceAllocation',
          label: text('invoiceAllocation'),
          value: numbers.reviewMoney(data.allocation.invoiceAmount),
        },
        {
          id: 'walletCredit',
          label: text(data.invoice ? 'overpaymentCredit' : 'review.walletCredit'),
          value: numbers.reviewMoney(data.allocation.walletCredit),
        },
        {
          id: 'before',
          label: text('review.before'),
          value: numbers.reviewMoney(data.wallet.availableBefore),
        },
        {
          id: 'after',
          label: text('review.after'),
          value: numbers.reviewMoney(data.wallet.availableAfter),
        },
        {
          id: 'approval',
          label: text('review.approval'),
          value: emergency
            ? text('review.emergencyOverride')
            : text(data.approval.required ? 'review.twoPeople' : 'review.onePerson'),
        },
        ...(data.approval.overrideReason
          ? [
              {
                id: 'override-reason',
                label: adminText('admin.invoiceReceipts.overrideReason', locale),
                value: data.approval.overrideReason,
              },
            ]
          : []),
        ...(data.approval.thresholdAmount === null
          ? []
          : [
              {
                id: 'threshold',
                label: text('review.threshold'),
                value: numbers.reviewMoney(data.approval.thresholdAmount),
              },
            ]),
      ]}
      total={{ label: text('review.total'), value: numbers.reviewMoney(data.receipt.amount) }}
      notice={`${data.invoice && BigInt(data.allocation.walletCredit) > 0n ? text('overpaymentPreview') + ' ' : ''}${text('review.notice')}`}
    />
  );
}
