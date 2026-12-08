import { useId, type ComponentProps, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { cn } from '@barghsa/ui';

export function RecordSummaryDisclosure({
  title,
  summary,
  invalid,
  children,
  className,
  initiallyOpen,
}: {
  title: string;
  summary: ReactNode;
  invalid: boolean;
  children: ReactNode;
  className?: string;
  initiallyOpen?: boolean;
}) {
  const summaryId = useId();
  return (
    <details
      open={initiallyOpen}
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

export function RecordDescriptionDisclosure({
  value,
  hint,
  warning,
  ...props
}: Omit<ComponentProps<typeof RecordSummaryDisclosure>, 'summary'> & {
  value: string;
  hint: string;
  warning?: string | undefined;
}) {
  const description = value.trim();
  // Bound the first-line preview for both the visual summary and its accessible description.
  const firstLine = description.match(/^.{1,100}/u)?.[0] ?? '';
  const preview = firstLine.length < description.length ? `${firstLine.trimEnd()}…` : firstLine;
  return (
    <RecordSummaryDisclosure
      {...props}
      summary={
        <span className="block group-open:hidden">
          {warning ? (
            <span className="text-destructive">{warning}</span>
          ) : preview ? (
            <bdi className="block truncate">{preview}</bdi>
          ) : (
            hint
          )}
        </span>
      }
    />
  );
}
