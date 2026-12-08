import { FinancialReviewSummary } from '@barghsa/ui';
import type { WalletPaymentReview } from '@barghsa/shared/finance';
import { tWalletInvoicePayment as t } from '@barghsa/i18n/wallet-invoice-payment';
import { invoiceFinancialReviewRows } from './InvoiceFinancialReviewRows.js';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { FinancialReviewAmounts } from './FinancialReviewAmounts.js';
import { RecordEditorDisclosure } from './RecordEditorLayout.js';

export function WalletPaymentReviewSummary({
  review,
  formatDate,
}: {
  review: WalletPaymentReview;
  formatDate: (value: string) => string;
}) {
  const locale = useLocale(),
    numbers = useFinancialFormatting(locale);
  const text = (key: Parameters<typeof t>[0]) => t(key, locale);
  const data = review.data;
  const details = invoiceFinancialReviewRows(data, locale, numbers, formatDate).filter(
    ({ id }) => id !== 'profile' && id !== 'breakdown'
  );
  return (
    <FinancialReviewSummary
      title={text('reviewTitle')}
      compact
      totalFirst
      totalContent={
        <FinancialReviewAmounts
          amounts={[
            {
              label: text('paymentTotal'),
              value: numbers.reviewMoney(data.invoice.remainingAmount),
            },
            { label: text('after'), value: numbers.reviewMoney(data.payment.availableAfter) },
          ]}
        />
      }
      rows={[
        { id: 'profile', label: text('profile'), value: data.profile.title || data.profile.id },
        {
          id: 'available',
          label: text('available'),
          value: numbers.reviewMoney(data.payment.availableBefore),
        },
      ]}
      notice={
        <>
          {!data.totals && <p className="mb-2">{text('legacyBreakdown')}</p>}
          <p>{text('cancellationNotice')}</p>
        </>
      }
    >
      <div className="border-t">
        <RecordEditorDisclosure label={text('invoiceReviewDetails')} className="mx-3 my-0 sm:mx-4">
          <dl className="divide-y px-1 text-sm">
            {details.map(({ id, label, value }) => (
              <div key={id} className="flex flex-wrap gap-x-4 gap-y-1 py-2 sm:justify-between">
                <dt className="min-w-0 text-muted-foreground wrap-anywhere">{label}</dt>
                <dd className="min-w-0 font-medium wrap-anywhere sm:text-end">
                  <bdi>{value}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </RecordEditorDisclosure>
      </div>
    </FinancialReviewSummary>
  );
}
