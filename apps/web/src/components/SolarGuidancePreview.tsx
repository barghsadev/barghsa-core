import { useState } from 'react';
import { tSolar } from '@barghsa/i18n/solar';
import { solarGuidancePreviewText } from '@barghsa/i18n/solar-guidance-preview';
import { useFormContext, useWatch } from '@barghsa/ui/form';
import type { SolarGuidanceDraft } from '../lib/solar-document-form.js';
import type { PostalGuidanceDraft } from '../lib/solar-postal-form.js';

type GuidancePreviewDraft = SolarGuidanceDraft &
  Partial<Pick<PostalGuidanceDraft, 'destinationAddress' | 'contactDetails'>>;

export default function SolarGuidancePreview({
  locale,
  postal,
  title,
}: {
  locale: 'fa' | 'en';
  postal: boolean;
  title: string;
}) {
  const [previewLanguage, setPreviewLanguage] = useState<'fa' | 'en'>(locale);
  const { control } = useFormContext<GuidancePreviewDraft>();
  const [fa, en, items, address, contact] = useWatch({
    control,
    name: ['fa', 'en', 'items', 'destinationAddress', 'contactDetails'],
  });
  const instructions = (previewLanguage === 'fa' ? fa : en)?.trim();
  const documents = items?.map((item) => item[previewLanguage].trim()).filter(Boolean) ?? [];
  const destination = postal ? address?.trim() : undefined;
  const contactDetails = postal ? contact?.trim() : undefined;

  return (
    <section aria-label={title} className="space-y-2.5">
      <div
        role="group"
        aria-label={solarGuidancePreviewText('language', locale)}
        className="inline-flex gap-1 rounded-lg bg-muted p-1"
      >
        {(
          [
            ['fa', 'فارسی'],
            ['en', 'English'],
          ] as const
        ).map(([language, name]) => (
          <button
            key={language}
            type="button"
            aria-pressed={previewLanguage === language}
            onClick={() => setPreviewLanguage(language)}
            lang={language}
            className="min-h-10 cursor-pointer rounded-md border border-transparent px-3 text-xs font-medium text-muted-foreground hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-border aria-pressed:bg-background aria-pressed:text-foreground"
          >
            {name}
          </button>
        ))}
      </div>
      {instructions || documents.length > 0 || destination || contactDetails ? (
        <div
          lang={previewLanguage}
          dir={previewLanguage === 'fa' ? 'rtl' : 'ltr'}
          className="space-y-3 rounded-lg border bg-background px-3 py-3 text-sm wrap-anywhere sm:px-4"
        >
          {instructions && <p className="leading-relaxed whitespace-pre-wrap">{instructions}</p>}
          {(destination || contactDetails) && (
            <dl className="grid gap-3 sm:grid-cols-2">
              {destination && (
                <div>
                  <dt className="font-semibold">{tSolar('postalDestination', previewLanguage)}</dt>
                  <dd dir="auto" className="mt-1 whitespace-pre-wrap text-muted-foreground">
                    {destination}
                  </dd>
                </div>
              )}
              {contactDetails && (
                <div>
                  <dt className="font-semibold">{tSolar('postalContact', previewLanguage)}</dt>
                  <dd dir="auto" className="mt-1 whitespace-pre-wrap text-muted-foreground">
                    {contactDetails}
                  </dd>
                </div>
              )}
            </dl>
          )}
          {documents.length > 0 && (
            <div className="space-y-1 border-t pt-2.5">
              <h3 className="font-semibold">
                {tSolar(postal ? 'postalOriginals' : 'suggestedDocuments', previewLanguage)}
              </h3>
              <ul className="list-disc space-y-1.5 ps-5">
                {documents.map((name, index) => (
                  <li key={index} dir="auto" className="whitespace-pre-wrap">
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{solarGuidancePreviewText('empty', locale)}</p>
      )}
    </section>
  );
}
