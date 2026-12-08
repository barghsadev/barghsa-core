import { confirmationText } from '@barghsa/i18n/confirmation';
import { formatToman } from '@barghsa/i18n/numbers';
import { FinancialConfirmDialog, FinancialReviewSummary } from '@barghsa/ui';
import type { OnlineTopUpReview } from '@barghsa/shared/finance';
import { t } from '@barghsa/i18n/workspace';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { FinancialReviewDisclosure } from './FinancialReviewDisclosure.js';

export default function OnlineTopUpReviewDialog({
  review,
  destinationName,
  locale,
  loading,
  onCancel,
  onConfirm,
}: {
  review: OnlineTopUpReview;
  destinationName: string | null;
  locale: 'fa' | 'en';
  loading: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const numbers = useFinancialFormatting(locale);
  const amount = numbers.money(review.data.amountIrR);
  const destinationId = (
    <bdi dir="ltr" className="wrap-anywhere">
      {review.data.profileId}
    </bdi>
  );
  return (
    <FinancialConfirmDialog
      open
      focusTitle
      pinConfirmation
      scope={review}
      acknowledgement={confirmationText('acknowledge', locale)}
      onCancel={onCancel}
      onConfirm={onConfirm}
      title={t('wallet.page.reviewTitle', locale)}
      description={t('wallet.page.reviewCreditRule', locale)}
      confirmLabel={t('wallet.page.confirmPayment', locale)}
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
            value: destinationName ?? destinationId,
          },
        ]}
        total={{
          label: t('wallet.page.reviewAmount', locale),
          value: (
            <span className="inline-flex flex-wrap items-baseline gap-x-2">
              <bdi>{amount}</bdi>
              {amount !== '—' && (
                <bdi className="text-sm font-normal text-muted-foreground">
                  {formatToman(review.data.amountIrR, locale, { numberStyle: numbers.numberStyle })}{' '}
                  {confirmationText('toman', locale)}
                </bdi>
              )}
            </span>
          ),
        }}
      >
        <FinancialReviewDisclosure
          label={t('wallet.page.reviewDetails', locale)}
          rows={[
            ...(destinationName
              ? [
                  {
                    id: 'profile',
                    label: t('wallet.page.reviewProfileId', locale),
                    value: destinationId,
                  },
                ]
              : []),
            {
              id: 'source',
              label: t('wallet.page.reviewSource', locale),
              value: t('wallet.page.reviewGateway', locale),
            },
            {
              id: 'limit',
              label: t('wallet.page.reviewLimit', locale),
              value: numbers.reviewMoney(review.data.onlineTopUpLimitIrR),
            },
          ]}
        />
      </FinancialReviewSummary>
    </FinancialConfirmDialog>
  );
}
