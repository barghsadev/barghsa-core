import type { RefundDecisionReview, RefundRequestReview } from '@barghsa/shared/finance';
import { contractText } from '@barghsa/i18n/contracts';
import { tInvoiceFinancialReview } from '@barghsa/i18n/invoice-financial-review';
import { FinancialReviewSummary } from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { FinancialReviewAmounts } from './FinancialReviewAmounts.js';
import { FinancialReviewDisclosure } from './FinancialReviewDisclosure.js';
import { invoiceFinancialReviewRows } from './InvoiceFinancialReviewRows.js';

const reviewCopy = {
  en: {
    availableAfterDecision: 'Available to refund after this action',
    details: 'Invoice and refund details',
  },
  fa: {
    availableAfterDecision: 'مانده قابل بازپرداخت پس از این اقدام',
    details: 'جزئیات فاکتور و بازپرداخت',
  },
};

export default function RefundFinancialReviewSummary({
  review,
  word,
}: {
  review: RefundDecisionReview | RefundRequestReview;
  word: (key: string) => string;
}) {
  const locale = useLocale();
  const numbers = useFinancialFormatting(locale);
  const decision = 'decision' in review.data ? review.data.decision : null;
  const refund = review.data.refund;
  const date = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const invoiceDetails = invoiceFinancialReviewRows(review.data, locale, numbers, (value) =>
    date.format(new Date(value))
  ).filter(({ id }) => id !== 'profile');
  return (
    <FinancialReviewSummary
      title={word('review')}
      compact
      totalFirst
      totalContent={
        <FinancialReviewAmounts
          amounts={[
            { label: word('requestAmount'), value: numbers.reviewMoney(refund.amount) },
            {
              label: decision ? reviewCopy[locale].availableAfterDecision : word('availableAfter'),
              value: numbers.reviewMoney(refund.availableAfter),
            },
          ]}
        />
      }
      rows={[
        {
          id: 'destination',
          label: contractText('cancellationDestination', locale),
          value: contractText(`cancellation.${refund.destination}`, locale),
        },
        {
          id: 'profile',
          label: tInvoiceFinancialReview('profile', locale),
          value: review.data.profile.title || review.data.profile.id,
        },
        ...(decision?.bankReference
          ? [{ id: 'bank', label: word('bankReference'), value: decision.bankReference }]
          : []),
        ...('state' in refund
          ? [{ id: 'state', label: word('state'), value: word(`state.${refund.state}`) }]
          : []),
        ...(decision
          ? [
              {
                id: 'target',
                label: word('targetState'),
                value: word(`state.${decision.targetState}`),
              },
            ]
          : []),
        {
          id: 'approval',
          label: word('approvalRule'),
          value: word(
            refund.approvalRequired === null
              ? 'approvalNotApplicable'
              : refund.approvalRequired
                ? 'approvalRequired'
                : 'approvalNotRequired'
          ),
        },
        ...('reason' in refund
          ? [{ id: 'reason', label: word('reason'), value: refund.reason }]
          : decision?.reason
            ? [{ id: 'reason', label: word('reason'), value: decision.reason }]
            : []),
      ]}
    >
      <FinancialReviewDisclosure
        label={reviewCopy[locale].details}
        rows={[
          ...invoiceDetails,
          {
            id: 'refunded',
            label: word('refunded'),
            value: numbers.reviewMoney(refund.refundedBefore),
          },
          {
            id: 'reserved',
            label: word('reserved'),
            value: numbers.reviewMoney(refund.reservedBefore),
          },
          {
            id: 'available',
            label: word('available'),
            value: numbers.reviewMoney(refund.availableBefore),
          },
        ]}
      />
    </FinancialReviewSummary>
  );
}
