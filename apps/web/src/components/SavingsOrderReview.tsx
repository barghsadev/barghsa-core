import { Button } from '@barghsa/ui';
import { t } from '@barghsa/i18n/app';
import { tSaving } from '@barghsa/i18n/saving';
import type { ReactNode } from 'react';
import { useLocale } from '../hooks/useLocale.js';
import type { SavingQuote } from '../pages/SavingsOrderPage.js';
import { SavingReviewPrice } from './SavingReviewPrice.js';
import { SavingAgreementTerms } from './SavingAgreementTerms.js';
import { StepReviewPage, type ReviewSection } from './StepReviewPage.js';

interface Props {
  quote: SavingQuote | null;
  profileId: string;
  quoting: boolean;
  quoteError: boolean;
  giftQuoteRejected: boolean;
  retryQuote: () => void;
  plan: Pick<SavingQuote['plan'], 'title'> | undefined;
  hardware: Pick<SavingQuote['hardware'], 'title'> | undefined;
  billIdentifier: string;
  address: { fullAddress: string; postalCode: string } | undefined;
  appliedGiftCode: string;
  paymentControls: ReactNode;
  agreementConsent: ReactNode;
  onEdit: (step: number) => void;
  editDisabled: boolean;
}

const appliedGiftLabel = { en: 'Applied gift code', fa: 'کد هدیه اعمال‌شده' } as const;

export default function SavingsOrderReview({
  quote,
  profileId,
  quoting,
  quoteError,
  giftQuoteRejected,
  retryQuote,
  plan,
  hardware,
  billIdentifier,
  address,
  appliedGiftCode,
  paymentControls,
  agreementConsent,
  onEdit,
  editDisabled,
}: Props) {
  const locale = useLocale();
  const copy = (key: string) => tSaving(key, locale);
  const productTitle = (product: Props['plan']) =>
    product?.title[locale] || product?.title.en || product?.title.fa;
  const subtitleStyle = 'text-sm font-medium whitespace-pre-wrap wrap-anywhere';
  const fullAddress = quote?.address.full_address ?? address?.fullAddress;
  const postalCode = quote?.address.postal_code ?? address?.postalCode;
  const sections: ReviewSection[] = [
    {
      id: 'price',
      title: t('electricity.order.step3', locale),
      content: quote ? (
        <SavingReviewPrice quote={quote} profileId={profileId} />
      ) : giftQuoteRejected ? (
        <p className="text-sm text-muted-foreground">
          {t('electricity.order.giftQuoteNeedsCorrection', locale)}
        </p>
      ) : quoteError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-destructive/5 px-4 py-2 text-sm"
        >
          <p>{copy('quoteError')}</p>
          <Button type="button" variant="outline" onClick={retryQuote}>
            {copy('retry')}
          </Button>
        </div>
      ) : quoting ? (
        <p role="status" className="text-sm text-muted-foreground">
          {copy('loading')}
        </p>
      ) : null,
      following: (
        <>
          {paymentControls}
          {appliedGiftCode && (
            <dl
              data-review-section="gift"
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg border bg-muted/25 px-3 py-2 text-xs"
            >
              <dt className="text-muted-foreground">{appliedGiftLabel[locale]}</dt>
              <dd className="min-w-0 font-medium wrap-anywhere">
                <bdi>{appliedGiftCode}</bdi>
              </dd>
            </dl>
          )}
        </>
      ),
    },
    {
      id: 'plan',
      title: copy('stepPlan'),
      step: 1,
      content: (
        <p className={subtitleStyle} dir="auto">
          {productTitle(quote?.plan ?? plan) || '—'}
        </p>
      ),
    },
    {
      id: 'hardware',
      title: copy('stepHardware'),
      step: 1,
      content: (
        <p className={subtitleStyle} dir="auto">
          {productTitle(quote?.hardware ?? hardware) || '—'}
        </p>
      ),
    },
    {
      id: 'bill',
      title: copy('stepBill'),
      step: 2,
      content: (
        <p className="text-sm font-medium tabular-nums">
          <bdi dir="ltr">{(quote?.billIdentifier ?? billIdentifier) || '—'}</bdi>
        </p>
      ),
    },
    {
      id: 'address',
      title: copy('stepAddress'),
      step: 2,
      content: (
        <div className="space-y-1 text-sm">
          <p className={subtitleStyle} dir="auto">
            {fullAddress || '—'}
          </p>
          {postalCode && (
            <dl className="flex flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{t('electricity.order.postalCode', locale)}</dt>
              <dd className="tabular-nums">
                <bdi dir="ltr">{postalCode}</bdi>
              </dd>
            </dl>
          )}
        </div>
      ),
    },
    {
      id: 'agreement',
      title: copy('stepAgreement'),
      content: quote ? (
        <SavingAgreementTerms
          title={quote.agreement.title}
          body={quote.agreement.body}
          bodyLabel={copy('stepAgreement')}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{copy('agreementAfterQuote')}</p>
      ),
      following: agreementConsent,
    },
  ];
  return (
    <div className="min-[375px]:[&>section]:grid min-[375px]:[&>section]:grid-cols-2 min-[375px]:[&>section]:gap-3 min-[375px]:[&>section]:space-y-0 min-[375px]:[&>section>div]:col-span-full lg:[&>section]:grid-cols-4 [&_[data-review-section=price]]:bg-card lg:[&_[data-review-group=price]]:col-span-2 lg:[&_[data-review-group=price]]:row-span-2 [&_[data-review-section=address]]:max-sm:col-span-full [&_[data-review-section=bill]]:max-sm:col-span-full [&_[data-review-group=agreement]]:space-y-0 [&_[data-review-group=agreement]]:rounded-lg [&_[data-review-group=agreement]]:border [&_[data-review-group=agreement]]:bg-muted/25 [&_[data-review-section=agreement]]:border-0 [&_[data-review-section=agreement]]:bg-transparent">
      <StepReviewPage
        compact
        title={copy('stepReview')}
        editLabel={t('electricity.order.edit', locale)}
        disabled={editDisabled}
        onEdit={onEdit}
        sections={sections}
      />
    </div>
  );
}
