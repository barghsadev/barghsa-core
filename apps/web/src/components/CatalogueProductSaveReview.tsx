import { ChevronDown } from 'lucide-react';
import { tCatalogue } from '@barghsa/i18n/catalogue';
import type { ProductType } from '../lib/catalogue-form.js';
import { useLocale } from '../hooks/useLocale.js';

export type CatalogueProductReview = {
  type: ProductType;
  product: string | null;
  rows: {
    label: string;
    value: string;
    previous?: string | undefined;
    language?: 'fa' | 'en';
    longText?: boolean;
  }[];
};

export function CatalogueProductSaveReview({
  review,
  hasLimits,
}: {
  review: CatalogueProductReview;
  hasLimits: boolean;
}) {
  const locale = useLocale();
  const label = (key: string) => tCatalogue(key, locale);
  return (
    <div
      data-testid="catalogue-save-review"
      className="min-w-0 overflow-hidden rounded-lg border text-sm"
    >
      <div className="space-y-0.5 border-b bg-muted/30 px-3 py-2.5">
        <p className="text-xs text-muted-foreground">{label(review.type)}</p>
        <p className="font-medium wrap-anywhere">
          {review.product === null ? label('launchStatus') : <bdi>{review.product}</bdi>}
        </p>
      </div>
      <dl className="divide-y px-3">
        {review.rows.map(({ label: key, value, previous, language, longText }) => {
          const dir = language === 'fa' ? 'rtl' : language === 'en' ? 'ltr' : 'auto';
          const values = (
            <div className={previous === undefined ? '' : 'grid gap-2 min-[420px]:grid-cols-2'}>
              {previous !== undefined && (
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">{label('reviewSavedValue')}</p>
                  <p className="whitespace-pre-wrap wrap-anywhere">
                    {previous.trim() ? (
                      <bdi lang={language} dir={dir}>
                        {previous}
                      </bdi>
                    ) : (
                      label('reviewEmpty')
                    )}
                  </p>
                </div>
              )}
              <div className="min-w-0">
                {previous !== undefined && (
                  <p className="text-xs text-muted-foreground">{label('reviewProposedValue')}</p>
                )}
                <p className="font-medium whitespace-pre-wrap wrap-anywhere">
                  {value.trim() ? (
                    <bdi lang={language} dir={dir}>
                      {value}
                    </bdi>
                  ) : (
                    label('reviewEmpty')
                  )}
                </p>
              </div>
            </div>
          );
          return (
            <div key={key} className="space-y-1.5 py-2.5">
              <dt className="font-medium">{label(key)}</dt>
              <dd>
                {longText && Math.max(previous?.length ?? 0, value.length) > 200 ? (
                  <details className="group space-y-2">
                    <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 font-medium text-primary hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                      <ChevronDown
                        aria-hidden="true"
                        className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
                      />
                      {label('reviewFullText')}
                    </summary>
                    {values}
                  </details>
                ) : (
                  values
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {review.rows.length === 0 && !hasLimits && (
        <p className="px-3 py-2.5 text-muted-foreground">{label('reviewNoChanges')}</p>
      )}
    </div>
  );
}
