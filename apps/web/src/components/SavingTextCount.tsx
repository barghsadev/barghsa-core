import type { Locale } from '@barghsa/i18n/app';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { SAVING_REASON_MAX_LENGTH } from '../lib/saving-order-input.js';

export function SavingTextCount({
  id,
  value,
  locale,
}: {
  id: string;
  value: string;
  locale: Locale;
}) {
  const { number } = useNumberFormatting(locale);
  const length = value.trim().length;

  return (
    <bdi
      data-reason-count=""
      id={id}
      dir="ltr"
      className={`shrink-0 text-xs tabular-nums ${length > SAVING_REASON_MAX_LENGTH ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      {number(length)}/{number(SAVING_REASON_MAX_LENGTH)}
    </bdi>
  );
}
