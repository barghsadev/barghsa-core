import { RecordTextPreview } from './RecordEditorLayout.js';

export function SavingAgreementTerms({
  title,
  body,
  bodyLabel,
  previewLabel,
  className = '',
}: {
  title?: string;
  body: string;
  bodyLabel: string;
  previewLabel?: string;
  className?: string;
}) {
  return (
    <div className={`space-y-2 text-sm ${className}`}>
      {title && (
        <p dir="auto" className="font-medium wrap-anywhere">
          {title}
        </p>
      )}
      {body && <RecordTextPreview label={previewLabel ?? (title || bodyLabel)} text={body} />}
    </div>
  );
}
