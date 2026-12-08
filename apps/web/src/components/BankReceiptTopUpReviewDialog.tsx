import { confirmationText } from '@barghsa/i18n/confirmation';
import { FinancialConfirmDialog, FinancialReviewSummary } from '@barghsa/ui';
import type { BankReceiptTopUpReview } from '@barghsa/shared/finance';
import { t } from '@barghsa/i18n/workspace';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { ReceiptDepositDate } from './ReceiptDepositDate.js';
import { FinancialReviewDisclosure } from './FinancialReviewDisclosure.js';
import { receiptReviewDetails } from '../lib/receipt-review-text.js';
import type { ReactNode } from 'react';

export default function BankReceiptTopUpReviewDialog({
  review,
  destination,
  locale,
  loading,
  onCancel,
  onConfirm,
}: {
  review: BankReceiptTopUpReview;
  destination: ReactNode;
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
      pinConfirmation
      scope={review}
      acknowledgement={confirmationText('acknowledge', locale)}
      onCancel={onCancel}
      onConfirm={onConfirm}
      title={t('wallet.page.receiptReviewTitle', locale)}
      description={t('wallet.page.receiptReviewDescription', locale)}
      confirmLabel={t('wallet.page.receiptReviewConfirm', locale)}
      cancelLabel={t('wallet.page.reviewCancel', locale)}
      loading={loading}
    >
      <FinancialReviewSummary
        compact
        totalFirst
        title={t('wallet.page.reviewSummary', locale)}
        rows={[
          {
            id: 'destination',
            label: t('wallet.page.reviewDestination', locale),
            value: destination,
          },
          {
            id: 'date',
            label: t('wallet.page.receiptDateLabel', locale),
            value: <ReceiptDepositDate value={review.data.paymentDate} locale={locale} />,
          },
          {
            id: 'reference',
            label: t('wallet.page.receiptPayerRefLabel', locale),
            value: review.data.payerReference,
          },
          {
            id: 'file',
            label: t('wallet.page.receiptFileLabel', locale),
            value: review.data.fileName,
          },
        ]}
        total={{
          label: t('wallet.page.receiptAmountLabel', locale),
          value: numbers.reviewMoney(review.data.amountIrR),
        }}
        notice={<p>{t('wallet.page.receiptReviewCreditRule', locale)}</p>}
      >
        <FinancialReviewDisclosure
          label={receiptReviewDetails[locale]}
          rows={[
            ...(review.data.bankName
              ? [
                  {
                    id: 'bank',
                    label: t('invoices.activity.bankName', locale),
                    value: review.data.bankName,
                  },
                ]
              : []),
            ...(review.data.customerNote
              ? [
                  {
                    id: 'note',
                    label: t('wallet.page.receiptNoteLabel', locale),
                    value: (
                      <span dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                        {review.data.customerNote}
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </FinancialReviewSummary>
    </FinancialConfirmDialog>
  );
}
