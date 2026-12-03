import { tSolar } from '@barghsa/i18n/solar';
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
  const guidanceText = guidance.trim() && (
    <p className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">{guidance}</p>
  );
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
            {requested.length > 0 ? (
              <>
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
                {guidanceText && (
                  <details>
                    <summary className="touch-action min-h-11 w-fit cursor-pointer rounded-sm py-2.5 font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring">
                      {copy('documentGuidance')}
                    </summary>
                    {guidanceText}
                  </details>
                )}
              </>
            ) : (
              <>
                {guidanceText}
                {suggested.length > 0 && (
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
              </>
            )}
          </div>
        }
        onUploaded={onUploaded}
      />
    </div>
  );
}
