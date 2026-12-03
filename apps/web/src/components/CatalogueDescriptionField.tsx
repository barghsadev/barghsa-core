import { Label, Textarea } from '@barghsa/ui';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import { CatalogueFieldFeedback } from './CatalogueEditorFeedback.js';
import { recordEditorField } from './RecordEditorLayout.js';
import { RecordSummaryDisclosure } from './RecordSummaryDisclosure.js';

export function CatalogueDescriptionField({
  id,
  label,
  hint,
  binding,
  errorId,
  error,
  message,
  value,
  onChange,
  maxLength,
}: {
  id: string;
  label: string;
  hint: string;
  binding: WizardFieldBinding;
  errorId: string;
  error: { message?: string | undefined } | undefined;
  message: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
}) {
  const preview = value.trim();
  return (
    <RecordSummaryDisclosure
      title={label}
      summary={
        <span className="block group-open:hidden">
          {preview ? <bdi className="block truncate">{preview}</bdi> : hint}
        </span>
      }
      invalid={!!error}
    >
      <div className={recordEditorField}>
        <Label htmlFor={id} className="sr-only">
          {label}
        </Label>
        <Textarea
          {...binding}
          id={id}
          aria-describedby={errorId}
          dir="auto"
          rows={2}
          className="max-h-40 min-h-14 resize-y"
          maxLength={maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <CatalogueFieldFeedback compact id={errorId} error={error} message={message} hint={hint} />
      </div>
    </RecordSummaryDisclosure>
  );
}
