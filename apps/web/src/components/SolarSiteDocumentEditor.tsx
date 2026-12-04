import { tSolar } from '@barghsa/i18n/solar';
import { ChevronDown } from 'lucide-react';
import { useLocale } from '../hooks/useLocale.js';
import type { BusinessDocument } from '../lib/documents.js';
import { RelatedDocumentEditor } from './RelatedDocumentEditor.js';

export function SolarSiteDocumentEditor({
  requestId,
  profileId,
  replacementId,
  siteAddress,
  guidance,
  requested,
  suggested,
  onUploaded,
}: {
  requestId: string;
  profileId: string;
  replacementId: string | null;
  siteAddress: string | null;
  guidance: string;
  requested: Array<{ id: string; description: string }>;
  suggested: string[];
  onUploaded: (document: BusinessDocument) => void;
}) {
  const locale = useLocale();
  const copy = (key: string) => tSolar(key, locale);
  const title = copy(replacementId ? 'siteDocumentReplace' : 'siteDocumentNew');
  const hasGuidance = !!guidance.trim();
  const showSuggestions = requested.length === 0 && suggested.length > 0;
  return (
    <div data-slot="solar-document-editor">
      <RelatedDocumentEditor
        context={{ kind: 'solar_request', id: requestId }}
        profileId={profileId}
        replacementId={replacementId}
        title={title}
        recordContext={
          siteAddress && (
            <dl className="mt-2 rounded-lg bg-muted/40 px-3 py-2.5 text-sm">
              <dt className="text-xs text-muted-foreground">{copy('address')}</dt>
              <dd className="wrap-anywhere font-medium" dir="auto">
                {siteAddress}
              </dd>
            </dl>
          )
        }
        recordHelp={
          <div className="mt-2 space-y-2 text-sm">
            {requested.length > 0 && (
              <div className="space-y-1 rounded-lg border border-primary/15 bg-primary/5 px-3 py-2">
                <p className="font-medium">{copy('requestedDocuments')}</p>
                <ul className="list-disc space-y-0.5 ps-5 text-muted-foreground">
                  {requested.map((item) => (
                    <li key={item.id} className="wrap-anywhere">
                      <bdi>{item.description}</bdi>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(hasGuidance || showSuggestions) && (
              <details className="group space-y-2">
                <summary className="touch-action flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-sm py-2.5 font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  <ChevronDown
                    className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden
                  />
                  {copy('documentGuidance')}
                </summary>
                {hasGuidance && (
                  <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                    {guidance}
                  </p>
                )}
                {showSuggestions && (
                  <div className="space-y-1">
                    <p className="font-medium">{copy('suggestedDocuments')}</p>
                    <ul className="list-disc space-y-0.5 ps-5 text-muted-foreground">
                      {suggested.map((item, index) => (
                        <li key={index} className="wrap-anywhere">
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </details>
            )}
          </div>
        }
        onUploaded={onUploaded}
      />
    </div>
  );
}
