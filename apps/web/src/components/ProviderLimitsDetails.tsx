import type { ReactNode } from 'react';
import { RecordSummaryDisclosure } from './RecordSummaryDisclosure.js';
import { providerFormText } from '@barghsa/i18n/provider-forms';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export function ProviderLimitsDetails({
  locale,
  kind,
  values,
  invalid,
  children,
}: {
  locale: 'en' | 'fa';
  kind: 'smtp' | 'sms';
  values: Record<string, string>;
  invalid: boolean;
  children: ReactNode;
}) {
  const { number } = useNumberFormatting(locale);
  const title = providerFormText(kind === 'smtp' ? 'timeouts' : 'limits', locale);
  const summary = providerFormText(
    kind === 'smtp' ? 'smtpLimitsSummary' : 'smsLimitsSummary',
    locale
  ).replace(/\{(\w+)\}/g, (_placeholder, key: string) => {
    const raw = values[key]?.trim();
    const parsed = Number(raw);
    return raw && Number.isSafeInteger(parsed) ? number(parsed) : '—';
  });

  return (
    <RecordSummaryDisclosure
      title={title}
      summary={summary}
      invalid={invalid}
      className="mx-4 my-3 sm:mx-6"
    >
      {children}
    </RecordSummaryDisclosure>
  );
}
