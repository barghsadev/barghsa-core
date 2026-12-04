import type { RefObject } from 'react';
import { RecordDraftGuard } from './RecordDraftGuard.js';

export function GeographyDraftGuard({
  dirty,
  locale,
  inFlight,
  completed,
}: {
  dirty: boolean;
  locale: 'en' | 'fa';
  inFlight: RefObject<boolean>;
  completed: RefObject<boolean>;
}) {
  return (
    <RecordDraftGuard
      locale={locale}
      dirty={() => dirty && !completed.current}
      saving={() => inFlight.current && !completed.current}
    />
  );
}
