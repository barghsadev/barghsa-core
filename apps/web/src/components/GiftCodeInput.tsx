import { useId, useState, type ComponentProps } from 'react';
import { giftCodePasteText } from '@barghsa/i18n/electricity-correction-fields';
import { Input } from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';

const maxLength = 100;

export function GiftCodeInput({
  value,
  className,
  onChange,
  'aria-describedby': describedBy,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onPaste' | 'maxLength'> & { value: string }) {
  const locale = useLocale();
  const pasteErrorId = useId();
  const [rejectedForValue, setRejectedForValue] = useState<string | null>(null);
  const rejected = rejectedForValue === value;

  return (
    <div className={className}>
      <Input
        {...props}
        value={value}
        maxLength={maxLength}
        aria-describedby={
          [describedBy, rejected && pasteErrorId].filter(Boolean).join(' ') || undefined
        }
        onChange={(event) => {
          setRejectedForValue(null);
          onChange?.(event);
        }}
        onPaste={(event) => {
          const { value, selectionStart, selectionEnd } = event.currentTarget;
          const text = event.clipboardData.getData('text/plain').replace(/[\r\n]/g, '');
          const selectedLength = (selectionEnd ?? 0) - (selectionStart ?? 0);
          const overflow = value.length - selectedLength + text.length > maxLength;
          if (overflow) event.preventDefault();
          setRejectedForValue(overflow ? value : null);
        }}
      />
      {rejected && (
        <p id={pasteErrorId} role="alert" className="mt-1 text-xs text-destructive">
          {giftCodePasteText[locale]}
        </p>
      )}
    </div>
  );
}
