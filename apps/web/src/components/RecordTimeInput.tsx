import type { ComponentProps } from 'react';
import { Input } from '@barghsa/ui';
import { accountTimeInputText } from '@barghsa/i18n/account-time-input';
import { normalizeProfileDigits } from '../lib/profile-digits.js';

type RecordTimeInputProps = Omit<ComponentProps<typeof Input>, 'type' | 'value' | 'onChange'> & {
  locale: 'en' | 'fa';
  value: string;
  onChange: (value: string) => void;
};

export function RecordTimeInput({
  locale,
  value,
  onChange,
  onBlur,
  onKeyDown,
  ...inputProps
}: RecordTimeInputProps) {
  const localEntry = locale === 'fa';
  function completeShortTime() {
    if (localEntry && /^[1-9]\d{2}$/.test(value)) onChange(`0${value[0]}:${value.slice(1)}`);
  }
  return (
    <Input
      type={localEntry ? 'text' : 'time'}
      inputMode={localEntry ? 'numeric' : undefined}
      placeholder={localEntry ? '۰۰:۰۰' : undefined}
      autoComplete="off"
      dir="ltr"
      aria-description={localEntry ? accountTimeInputText('time24', locale) : undefined}
      {...inputProps}
      value={value}
      onBlur={(event) => {
        completeShortTime();
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) completeShortTime();
        onKeyDown?.(event);
      }}
      onChange={(event) => {
        const raw = event.target.value;
        if (!localEntry) {
          onChange(raw);
          return;
        }
        const typed = normalizeProfileDigits(raw).replace(/[：٫]/g, ':').trim();
        if (!/^(?:\d{0,4}|\d{1,2}:\d{0,2})$/.test(typed)) return;
        const separated = typed
          .replace(/^(\d{2})(\d{2})$/, '$1:$2')
          .replace(/^(0\d)(\d)$/, '$1:$2');
        onChange(/^\d:\d{2}$/.test(separated) ? `0${separated}` : separated);
      }}
    />
  );
}
