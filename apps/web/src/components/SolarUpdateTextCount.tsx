import type { Locale } from '@barghsa/i18n/app';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { SOLAR_UPDATE_NOTE_LIMIT } from '../lib/solar-update-note.js';

export function SolarUpdateTextCount({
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
      className={`shrink-0 text-xs tabular-nums ${length > SOLAR_UPDATE_NOTE_LIMIT ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      {number(length)}/{number(SOLAR_UPDATE_NOTE_LIMIT)}
    </bdi>
  );
}
