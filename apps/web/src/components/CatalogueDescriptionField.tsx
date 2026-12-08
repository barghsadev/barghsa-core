import { Label, Textarea } from '@barghsa/ui';
import { useCallback, type RefCallback } from 'react';
import { useLocale } from '../hooks/useLocale.js';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import { CatalogueFieldFeedback } from './CatalogueEditorFeedback.js';
import { RecordCharacterCount, recordEditorField } from './RecordEditorLayout.js';
import { RecordDescriptionDisclosure } from './RecordSummaryDisclosure.js';

export function CatalogueDescriptionField({
  id,
  label,
  hint,
  binding,
  register,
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
  register: (name: 'description') => { ref: RefCallback<Pick<HTMLElement, 'focus'>> };
  errorId: string;
  error: { message?: string | undefined } | undefined;
  message: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
}) {
  const locale = useLocale();
  const countId = `${id}-count`;
  const tooLong = value.length > maxLength;
  const descriptionRef = useCallback(
    (element: HTMLTextAreaElement | null) =>
      register('description').ref(
        element
          ? {
              focus: () => {
                const disclosure = element.closest('details');
                if (disclosure) disclosure.open = true;
                element.focus();
              },
            }
          : null
      ),
    [register]
  );
  return (
    <RecordDescriptionDisclosure
      title={label}
      value={value}
      hint={hint}
      warning={error?.message ?? (error || tooLong ? message : undefined)}
      invalid={false}
    >
      <div className={recordEditorField}>
        <Label htmlFor={id} className="sr-only">
          {label}
        </Label>
        <Textarea
          {...binding}
          ref={descriptionRef}
          id={id}
          aria-invalid={tooLong || binding['aria-invalid']}
          aria-describedby={`${errorId} ${countId}`}
          dir="auto"
          rows={2}
          className="max-h-40 min-h-14 resize-y"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
          <CatalogueFieldFeedback
            compact
            id={errorId}
            error={error ?? (tooLong ? { message } : undefined)}
            message={message}
            hint={hint}
          />
          <span id={countId}>
            <RecordCharacterCount length={value.length} maxLength={maxLength} locale={locale} />
          </span>
        </div>
      </div>
    </RecordDescriptionDisclosure>
  );
}
