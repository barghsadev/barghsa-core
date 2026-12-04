import { confirmationText } from '@barghsa/i18n/confirmation';
import { FinancialConfirmDialog, FinancialReviewSummary } from '@barghsa/ui';
import type { ReactNode } from 'react';
import type { InvoiceBankReceiptSubmissionReview } from '@barghsa/shared/finance';
import { t } from '@barghsa/i18n/workspace';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { ReceiptDepositDate } from './ReceiptDepositDate.js';

export default function InvoiceBankReceiptSubmissionReviewDialog({
  review,
  allocation,
  locale,
  loading,
  onCancel,
  onConfirm,
}: {
  review: InvoiceBankReceiptSubmissionReview;
  allocation: ReactNode;
  locale: 'fa' | 'en';
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const numbers = useFinancialFormatting(locale);
  return (
    <FinancialConfirmDialog
      open
      focusTitle
      scope={review}
      acknowledgement={confirmationText('acknowledge', locale)}
      onCancel={onCancel}
      onConfirm={onConfirm}
      title={t('invoices.details.receiptReviewTitle', locale)}
      description={t('invoices.details.receiptReviewDescription', locale)}
      confirmLabel={t('invoices.details.receiptReviewConfirm', locale)}
      cancelLabel={t('invoices.details.receiptReviewCancel', locale)}
      loading={loading}
    >
      {allocation}
      <FinancialReviewSummary
        compact
        totalFirst
        title={t('invoices.details.receiptReviewSummary', locale)}
        rows={[
          {
            id: 'remaining',
            label: t('invoices.details.receiptReviewRemaining', locale),
            value: numbers.reviewMoney(review.data.invoiceRemainingIrR),
          },
          {
            id: 'date',
            label: t('invoices.details.receiptDateLabel', locale),
            value: <ReceiptDepositDate value={review.data.paymentDate} locale={locale} />,
          },
          {
            id: 'reference',
            label: t('invoices.details.receiptPayerRefLabel', locale),
            value: review.data.payerReference,
          },
          ...(review.data.bankName
            ? [
                {
                  id: 'bank',
                  label: t('invoices.details.receiptBankNameLabel', locale),
                  value: review.data.bankName,
                },
              ]
            : []),
          {
            id: 'file',
            label: t('invoices.details.receiptFileLabel', locale),
            value: review.data.fileName,
          },
          ...(review.data.customerNote
            ? [
                {
                  id: 'note',
                  label: t('invoices.details.receiptNoteLabel', locale),
                  value: (
                    <span dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                      {review.data.customerNote}
                    </span>
                  ),
                },
              ]
            : []),
          {
            id: 'total',
            label: t('invoices.details.receiptReviewTotal', locale),
            value: numbers.reviewMoney(review.data.invoiceTotalIrR),
          },
          {
            id: 'paid',
            label: t('invoices.details.receiptReviewPaid', locale),
            value: numbers.reviewMoney(review.data.invoicePaidIrR),
          },
          {
            id: 'invoice',
            label: t('invoices.details.receiptReviewInvoice', locale),
            value: review.data.invoiceId,
          },
          {
            id: 'profile',
            label: t('invoices.details.receiptReviewProfile', locale),
            value: review.data.profileId,
          },
        ]}
        total={{
          label: t('invoices.details.receiptAmountLabel', locale),
          value: numbers.reviewMoney(review.data.amountIrR),
        }}
      />
    </FinancialConfirmDialog>
  );
}
