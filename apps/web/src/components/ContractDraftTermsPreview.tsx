import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
import {
  RecordEditorDisclosure,
  RecordTextPreview,
  recordEditorField,
  recordEditorGrid,
} from './RecordEditorLayout.js';

export function ContractDraftTermsPreview({
  title,
  terms,
  savedTerms = '',
  description,
  locale,
}: {
  title: string;
  terms: string;
  savedTerms?: string;
  description?: string | undefined;
  locale: 'en' | 'fa';
}) {
  const compare = !!savedTerms.trim() && terms !== savedTerms;
  if (!terms.trim() && !compare) return null;
  const copy = (key: string) => tContractAuthoring(key, locale);
  return (
    <RecordEditorDisclosure label={copy('previewDraftTerms')} className="m-0 sm:mx-0">
      {description && <p className="mb-2 text-sm text-muted-foreground">{description}</p>}
      {title.trim() && (
        <p dir="auto" className="mb-3 text-start font-semibold whitespace-pre-wrap wrap-anywhere">
          {title}
        </p>
      )}
      <div className={compare ? recordEditorGrid : undefined}>
        {compare && (
          <div className={recordEditorField}>
            <p className="text-sm font-medium">{copy('savedTerms')}</p>
            <RecordTextPreview label={copy('savedTerms')} text={savedTerms} />
          </div>
        )}
        <div className={recordEditorField}>
          {compare && <p className="text-sm font-medium">{copy('proposedTerms')}</p>}
          {terms.trim() ? (
            <RecordTextPreview label={copy('proposedTerms')} text={terms} />
          ) : (
            <p className="rounded-md bg-muted/30 p-4 text-sm text-muted-foreground">
              {copy('emptyDraftText')}
            </p>
          )}
        </div>
      </div>
    </RecordEditorDisclosure>
  );
}
