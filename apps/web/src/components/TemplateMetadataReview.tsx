import { documentTemplateText } from '@barghsa/i18n/document-templates';
import { useLocale } from '../hooks/useLocale.js';

type MetadataRow = {
  label: string;
  proposed: string;
  saved?: string;
  hint?: string;
};

export function TemplateMetadataReview({
  rows,
  note,
}: {
  rows: readonly MetadataRow[];
  note?: string;
}) {
  const locale = useLocale();
  return (
    <div data-testid="template-metadata-review" className="min-w-0 space-y-3 text-sm">
      <dl className="divide-y rounded-lg border bg-muted/25 px-3">
        {rows.map(({ label, proposed, saved, hint }) => (
          <div key={label} className="min-w-0 space-y-1 py-2.5">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="min-w-0 space-y-1.5">
              {saved !== undefined && saved !== proposed ? (
                <dl className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['previousValue', saved],
                      ['proposedValue', proposed],
                    ] as const
                  ).map(([key, value]) => (
                    <div
                      key={key}
                      className={`min-w-0 rounded-md px-2 py-1.5 ${key === 'proposedValue' ? 'bg-primary/5' : 'bg-background/60'}`}
                    >
                      <dt className="text-xs text-muted-foreground">
                        {documentTemplateText(key, locale)}
                      </dt>
                      <dd className="whitespace-pre-wrap wrap-anywhere" dir="auto">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <span className="block whitespace-pre-wrap wrap-anywhere" dir="auto">
                  {proposed}
                </span>
              )}
              {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
            </dd>
          </div>
        ))}
      </dl>
      {note && <p className="text-muted-foreground">{note}</p>}
    </div>
  );
}
