import { useState } from 'react';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { tSolar } from '@barghsa/i18n/solar';
import { useLocale } from '../hooks/useLocale.js';

type PreviewComponent = typeof import('./SolarGuidancePreview.js').default;

export function SolarGuidancePreviewDisclosure({ postal = false }: { postal?: boolean }) {
  const locale = useLocale();
  const [Preview, setPreview] = useState<PreviewComponent | 'loading' | 'unavailable' | null>(null);
  const title = tSolarStaffRecord('guidancePreview', locale);
  return (
    <details
      className="mx-4 my-2 min-w-0 sm:mx-6"
      onToggle={(event) => {
        if (Preview || !event.currentTarget.open) return;
        setPreview('loading');
        void import('./SolarGuidancePreview.js').then(
          (module) => setPreview(() => module.default),
          () => setPreview('unavailable')
        );
      }}
    >
      <summary className="min-h-11 w-fit cursor-pointer content-center rounded-md px-2 text-sm font-medium text-primary hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        {title}
      </summary>
      <div className="pb-2 pt-1">
        {typeof Preview === 'function' ? (
          <Preview locale={locale} postal={postal} title={title} />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {Preview === 'unavailable'
              ? tSolarStaffRecord('guidancePreviewFailed', locale)
              : tSolar('loading', locale)}
          </p>
        )}
      </div>
    </details>
  );
}
