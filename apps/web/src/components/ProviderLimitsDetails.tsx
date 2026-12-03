import { useId, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { cn } from '@barghsa/ui';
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
    <ProviderOptionsDetails
      title={title}
      summary={summary}
      invalid={invalid}
      className="mx-4 my-3 sm:mx-6"
    >
      {children}
    </ProviderOptionsDetails>
  );
}

export function ProviderOptionsDetails({
  title,
  summary,
  invalid,
  children,
  className,
}: {
  title: string;
  summary: ReactNode;
  invalid: boolean;
  children: ReactNode;
  className?: string;
}) {
  const summaryId = useId();
  return (
    <details
      className={cn('group min-w-0 rounded-lg border bg-muted/25', className)}
      ref={(node) => {
        // Reveal errors before the form moves focus to the invalid input.
        if (node && invalid) node.open = true;
      }}
    >
      <summary
        aria-label={title}
        aria-describedby={summaryId}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium">{title}</span>
          <span
            id={summaryId}
            className="block text-xs text-muted-foreground [overflow-wrap:anywhere]"
          >
            {summary}
          </span>
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="rounded-b-lg border-t bg-card p-3">{children}</div>
    </details>
  );
}
