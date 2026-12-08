import { FinancialReviewSummary } from '@barghsa/ui';
import type { BankReceiptConfirmationReview } from '@barghsa/shared/finance';
import { tWalletReceipts as t } from '@barghsa/i18n/wallet-receipts';
import { tWorkspace as adminText } from '@barghsa/i18n/workspace-admin';
import { t as appText } from '@barghsa/i18n/workspace';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { FinancialReviewAmounts } from './FinancialReviewAmounts.js';
import { RecordEditorDisclosure } from './RecordEditorLayout.js';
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
  expandedDetails = false,
}: {
  review: BankReceiptConfirmationReview;
  formatDate: (value: string) => string;
  formatPaymentDate: (value: string | null) => string;
  emergency?: boolean;
  expandedDetails?: boolean;
}) {
  const locale = useLocale();
  const numbers = useFinancialFormatting(locale);
  const { invoice, profile, receipt, allocation, wallet, approval } = review.data;
  const text = (key: string) => t(`admin.walletReceipts.${key}`, locale);
  const receiptTotal = {
    id: 'receipt-total',
    label: text('review.total'),
    value: numbers.reviewMoney(receipt.amount),
  };
  const details = [
    ...(!invoice ? [receiptTotal] : []),
    { id: 'source', label: text('review.source'), value: text('review.bank') },
    {
      id: 'deposit-date',
      label: text('paymentDate'),
      value: formatPaymentDate(receipt.paymentDate),
    },
    ...(receipt.bankName
      ? [
          {
            id: 'bank-name',
            label: adminText('admin.invoiceReceipts.bankName', locale),
            value: receipt.bankName,
          },
        ]
      : []),
    { id: 'submitted', label: text('submittedAt'), value: formatDate(receipt.submittedAt) },
    ...(receipt.state
      ? [
          {
            id: 'receipt-state',
            label: adminText('admin.invoiceReceipts.state', locale),
            value: appText(`invoices.activity.state.${receipt.state}`, locale),
          },
        ]
      : []),
    {
      id: 'before',
      label: text('review.before'),
      value: numbers.reviewMoney(wallet.availableBefore),
    },
    ...(invoice
      ? [
          {
            id: 'after',
            label: text('review.after'),
            value: numbers.reviewMoney(wallet.availableAfter),
          },
          ...invoiceFinancialReviewRows(invoice, locale, numbers, formatDate).filter(
            ({ id }) => id !== 'profile'
          ),
        ]
      : []),
    ...(approval.thresholdAmount === null
      ? []
      : [
          {
            id: 'threshold',
            label: text('review.threshold'),
            value: numbers.reviewMoney(approval.thresholdAmount),
          },
        ]),
  ];
  const detailRows = (
    <dl className="divide-y px-1 text-sm">
      {details.map(({ id, label, value }) => (
        <div key={id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
          <dt className="min-w-0 text-muted-foreground wrap-anywhere">{label}</dt>
          <dd className="min-w-0 text-end font-medium wrap-anywhere">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );

  return (
    <FinancialReviewSummary
      title={text('review.title')}
      compact
      totalFirst
      totalContent={
        <FinancialReviewAmounts
          amounts={
            invoice
              ? [
                  {
                    label: text('invoiceAllocation'),
                    value: numbers.reviewMoney(allocation.invoiceAmount),
                  },
                  {
                    label: text('overpaymentCredit'),
                    value: numbers.reviewMoney(allocation.walletCredit),
                  },
                ]
              : [
                  {
                    label: text('review.walletCredit'),
                    value: numbers.reviewMoney(allocation.walletCredit),
                  },
                  {
                    label: text('review.after'),
                    value: numbers.reviewMoney(wallet.availableAfter),
                  },
                ]
          }
        />
      }
      rows={[
        {
          id: 'approval',
          label: text('review.approval'),
          value: emergency
            ? text('review.emergencyOverride')
            : text(approval.required ? 'review.twoPeople' : 'review.onePerson'),
        },
        ...(invoice ? [receiptTotal] : []),
        { id: 'profile', label: text('review.profile'), value: profile.title || profile.id },
        {
          id: 'reference',
          label: text('payerReference'),
          value: receipt.payerReference ?? text('none'),
        },
        ...(approval.overrideReason
          ? [
              {
                id: 'override-reason',
                label: adminText('admin.invoiceReceipts.overrideReason', locale),
                value: (
                  <span dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                    {approval.overrideReason}
                  </span>
                ),
              },
            ]
          : []),
      ]}
      notice={
        <>
          {invoice && BigInt(allocation.walletCredit) > 0n && (
            <p className="mb-1.5">{text('overpaymentPreview')}</p>
          )}
          <p>{text('review.notice')}</p>
        </>
      }
    >
      <div className="border-t">
        {expandedDetails ? (
          <div className="px-4">{detailRows}</div>
        ) : (
          <RecordEditorDisclosure
            label={text('review.receiptDetails')}
            className="mx-3 my-0 sm:mx-4"
          >
            {detailRows}
          </RecordEditorDisclosure>
        )}
      </div>
    </FinancialReviewSummary>
  );
}
