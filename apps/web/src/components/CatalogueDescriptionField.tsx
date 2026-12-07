import { Label, Textarea } from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import { CatalogueFieldFeedback } from './CatalogueEditorFeedback.js';
import { RecordCharacterCount, recordEditorField } from './RecordEditorLayout.js';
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
  allowOverLimit = false,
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
  maxLength: number;
  allowOverLimit?: boolean;
}) {
  const locale = useLocale();
  const countId = `${id}-count`;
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
          aria-describedby={`${errorId} ${countId}`}
          dir="auto"
          rows={2}
          className="max-h-40 min-h-14 resize-y"
          maxLength={allowOverLimit ? undefined : maxLength}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
          <CatalogueFieldFeedback
            compact
            id={errorId}
            error={error}
            message={message}
            hint={hint}
          />
          <span id={countId}>
            <RecordCharacterCount length={value.length} maxLength={maxLength} locale={locale} />
          </span>
        </div>
      </div>
    </RecordSummaryDisclosure>
  );
}
