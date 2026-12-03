import type { ComponentProps } from 'react';
import { FinancialReviewSummary } from '@barghsa/ui';
import { tStaffConsultation } from '@barghsa/i18n/consultation-staff';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import type {
  ConsultationFeeReviewValue,
  ConsultationFeeSource,
} from '../lib/consultation-fee-form.js';
import { OrderWalletBalance } from './OrderWalletBalance.js';
import { RecordChangeReview, type ChangeReviewRow } from './RecordChangeReview.js';

const labels = {
  en: { saved: 'Current', proposed: 'Proposed', terms: 'Offer terms' },
  fa: { saved: 'فعلی', proposed: 'پیشنهادی', terms: 'شرایط پیشنهاد' },
};

function reviewTerm(label: string, proposed: string, saved?: string | null): ChangeReviewRow {
  return saved ? { label, proposed, saved } : { label, proposed };
}

export default function ConsultationFeeReviewSummary({
  review,
  source,
  formatDate,
}: {
  review: ConsultationFeeReviewValue;
  source: ConsultationFeeSource;
  formatDate: (date: string) => string;
}) {
  const locale = useLocale();
  const { money } = useNumberFormatting(locale);
  const copy = (key: string) => tStaffConsultation(key, locale);
  const { data } = review;
  const paid = 'revisedFee' in data ? data : null;
  const previousInvoice = 'previousInvoice' in data ? data.previousInvoice : null;
  const charge = paid?.outcome === 'charge_invoice';
  const amount = 'fee' in data ? data.fee : data.adjustmentAmount;
  const savedTerms = paid || previousInvoice ? source : null;
  const outcome = paid
    ? charge
      ? 'paidFeeReviewChargeOutcome'
      : 'paidFeeReviewCreditOutcome'
    : previousInvoice
      ? 'feeReviewReplaceOutcome'
      : 'feeReviewIssueOutcome';

  const rows: ComponentProps<typeof FinancialReviewSummary>['rows'] = [
    { id: 'profile', label: copy('customer'), value: data.profileName },
    { id: 'service', label: copy('details'), value: data.serviceTitle[locale] },
  ];
  if (paid) {
    rows.push(
      { id: 'previous-fee', label: copy('paidFeeReviewPrevious'), value: money(paid.previousFee) },
      { id: 'revised-fee', label: copy('paidFeeReviewRevised'), value: money(paid.revisedFee) },
      { id: 'paid-invoice', label: copy('paidFeeReviewInvoice'), value: paid.paidInvoice.id },
      ...paid.refundPlan.map((refund) => ({
        id: `refund-${refund.invoiceId}`,
        label: copy('paidFeeReviewRefundInvoice'),
        value: (
          <>
            <bdi>{money(refund.amount)}</bdi>
            <bdi dir="ltr" className="block wrap-anywhere text-xs text-muted-foreground">
              {refund.invoiceId}
            </bdi>
          </>
        ),
      }))
    );
  } else if (previousInvoice) {
    rows.push(
      {
        id: 'previous-invoice',
        label: copy('feeReviewPreviousInvoice'),
        value: previousInvoice.id,
      },
      {
        id: 'previous-amount',
        label: copy('feeReviewPreviousAmount'),
        value: money(previousInvoice.totalAmount),
      }
    );
  }

  const scope = [
    reviewTerm(copy('scope'), data.scope, savedTerms?.scope),
    reviewTerm(copy('deliverables'), data.deliverables, savedTerms?.deliverables),
  ];
  const terms = [
    reviewTerm(
      copy('offerValidUntil'),
      formatDate(data.validUntil),
      savedTerms?.offer_valid_until ? formatDate(savedTerms.offer_valid_until) : undefined
    ),
    ...(data.reason ? [{ label: copy('reason'), proposed: data.reason }] : []),
  ];

  return (
    <div data-testid="consultation-fee-review-summary" className="min-w-0 space-y-3">
      <FinancialReviewSummary
        compact
        totalFirst
        title={copy(paid ? 'paidFeeReviewTitle' : 'feeReviewTitle')}
        rows={rows}
        total={{
          label: copy(paid ? (charge ? 'chargeAdjustment' : 'creditAdjustment') : 'fee'),
          value: money(amount),
        }}
        notice={copy(outcome)}
      />
      <section aria-label={labels[locale].terms}>
        <RecordChangeReview copy={labels[locale]} rows={paid ? terms : [...scope, ...terms]} />
        {paid && (
          <details className="mt-2 text-sm">
            <summary className="touch-action min-h-11 cursor-pointer py-2.5 font-medium text-primary">
              {copy('feeEditorSavedTerms')}
            </summary>
            <RecordChangeReview copy={labels[locale]} rows={scope} />
          </details>
        )}
      </section>
      <OrderWalletBalance
        profileId={review.scope.profileId}
        total={!paid || charge ? amount : '0'}
        scopeKey={review.hash}
        staff
      />
    </div>
  );
}
