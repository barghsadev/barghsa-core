import type { Ref } from 'react';
import { Field, FieldLabel, Textarea } from '@barghsa/ui';
import { documentText } from '@barghsa/i18n/documents';
import { RecordNoteHelp } from './RecordEditorLayout.js';

export const documentGovernanceNoteLimit = 1000;

export function DocumentGovernanceNote({
  id,
  inputRef,
  locale,
  label,
  example,
  value,
  onChange,
  invalid,
}: {
  id: string;
  inputRef: Ref<HTMLTextAreaElement>;
  locale: 'en' | 'fa';
  label: string;
  example: string;
  value: string;
  onChange: (value: string) => void;
  invalid: boolean;
}) {
  const length = value.trim().length;
  const error =
    length > documentGovernanceNoteLimit
      ? 'legalReasonTooLong'
      : invalid
        ? 'legalReasonLength'
        : null;

  return (
    <Field className="max-w-prose gap-1.5" data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        ref={inputRef}
        value={value}
        rows={2}
        dir="auto"
        className="max-h-40 min-h-14 resize-y"
        onChange={(event) => onChange(event.target.value)}
        required
        aria-required="true"
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error ${id}-help` : `${id}-help`}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {documentText(error, locale)}
        </p>
      )}
      <RecordNoteHelp
        id={`${id}-help`}
        length={length}
        maxLength={documentGovernanceNoteLimit}
        locale={locale}
      >
        {example}
      </RecordNoteHelp>
    </Field>
  );
}
