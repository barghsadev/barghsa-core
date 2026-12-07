import { useEffect, useRef, useState, type AriaAttributes, type RefCallback } from 'react';
import { Button, DatePicker, Input, datePickerCalendarDate } from '@barghsa/ui';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import { recordDateInputValue } from '../lib/record-date-input.js';

export function RecordDateField({
  id,
  name,
  label,
  placeholder,
  locale,
  timezone = 'UTC',
  numerals,
  minDate,
  maxDate,
  startInManualMode = false,
  clearLabel,
  value,
  disabled,
  inputRef,
  onBlur,
  onChange,
  ...feedback
}: Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby' | 'aria-required'> & {
  id: string;
  name: string;
  label: string;
  placeholder?: string;
  locale: 'fa' | 'en';
  timezone?: string;
  numerals?: 'arabext' | 'latn';
  minDate?: string | undefined;
  maxDate?: string;
  startInManualMode?: boolean;
  clearLabel?: string;
  value: string;
  disabled: boolean;
  inputRef?: RefCallback<HTMLElement>;
  onBlur?: () => void;
  onChange: (value: string) => void;
}) {
  const [manual, setManual] = useState(startInManualMode);
  const focusDate = useRef(false);
  const copy = settingsDateEntryText[locale];
  const modeAction = manual ? copy.calendar : copy.manual;
  useEffect(() => {
    if (!focusDate.current) return;
    focusDate.current = false;
    document.getElementById(id)?.focus();
  }, [id, manual]);

  return (
    <>
      {manual ? (
        <Input
          {...feedback}
          id={id}
          name={name}
          ref={inputRef}
          type="date"
          dir="ltr"
          lang="en"
          min={minDate}
          max={maxDate}
          className="min-h-11"
          value={value}
          disabled={disabled}
          onBlur={onBlur}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <DatePicker
          id={id}
          label={label}
          {...(placeholder ? { placeholder } : {})}
          locale={locale}
          timezone={timezone}
          {...(numerals ? { numerals } : {})}
          compactLabel
          showYearSelect
          disabled={disabled}
          className="min-h-11"
          value={datePickerCalendarDate(value, timezone)}
          minDate={minDate ? datePickerCalendarDate(minDate, timezone) : undefined}
          maxDate={maxDate ? datePickerCalendarDate(maxDate, timezone) : undefined}
          triggerProps={{ ...feedback, name, ref: inputRef }}
          {...(onBlur ? { onBlur } : {})}
          onChange={(date) => onChange(recordDateInputValue(date, timezone))}
        />
      )}
      <div className="flex flex-wrap gap-x-3">
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0 pointer-coarse:min-h-11"
          disabled={disabled}
          aria-label={`${label} · ${modeAction}`}
          onClick={() => {
            focusDate.current = true;
            setManual(!manual);
          }}
        >
          {modeAction}
        </Button>
        {value && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="px-0 pointer-coarse:min-h-11"
            disabled={disabled}
            aria-label={clearLabel ?? `${label} · ${copy.clear}`}
            onClick={() => {
              onChange('');
              document.getElementById(id)?.focus();
            }}
          >
            {clearLabel ?? copy.clear}
          </Button>
        )}
      </div>
    </>
  );
}
