import type { ComponentProps, ReactNode } from 'react';
import { Check, Circle, Clock3, AlertCircle, Minus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Badge } from './badge';
import { Alert, AlertDescription, AlertTitle } from './alert';
import { Skeleton } from './skeleton';

export type StatusTone = 'default' | 'success' | 'warning' | 'destructive' | 'info' | 'purple';

/** Unknown states stay neutral; a color is never an authorization or lifecycle decision. */
export function statusTone(state?: string): StatusTone {
  const value = typeof state === 'string' ? state.toLowerCase().replace(/[\s_-]+/g, '') : '';
  if (
    /^(pending|waiting|awaiting)/.test(value) ||
    [
      'underreview',
      'paymentunderreview',
      'partiallyfunded',
      'partiallypaid',
      'unpaid',
      'refundpending',
      'partiallyrefunded',
      'changesrequested',
    ].includes(value)
  )
    return 'warning';
  if (['active', 'approved', 'paid', 'signed', 'refunded'].includes(value)) return 'success';
  if (['rejected', 'cancelled', 'canceled', 'failed'].includes(value)) return 'destructive';
  if (['draft', 'submitted'].includes(value)) return 'info';
  return 'default';
}

/** Labels are mandatory: color never carries the only meaning. */
export function StatusBadge({
  label,
  tone,
  state,
  dot = true,
  variant = 'default',
  title,
  className,
  ...props
}: {
  label: string;
  tone?: StatusTone;
  state?: string;
  dot?: boolean;
  variant?: 'default' | 'dot';
} & Omit<ComponentProps<typeof Badge>, 'variant' | 'children'>) {
  return (
    <Badge
      variant={tone ?? statusTone(state)}
      title={title || label}
      className={cn(variant === 'dot' && 'min-h-0 size-3 rounded-full p-0', className)}
      {...props}
    >
      {dot || variant === 'dot' ? (
        <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      ) : null}
      {variant === 'dot' ? <span className="sr-only">{label}</span> : label}
    </Badge>
  );
}

/** Keep service and payment progress visible as separate, named states. */
export function DualStatusDisplay({
  commercialLabel,
  commercialStatus,
  commercialTone = 'default',
  financialLabel,
  financialStatus,
  financialTone = 'default',
}: {
  commercialLabel: string;
  commercialStatus: string;
  commercialTone?: StatusTone;
  financialLabel: string;
  financialStatus: string;
  financialTone?: StatusTone;
}) {
  return (
    <dl data-slot="dual-status-display" className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
      <div className="flex items-center gap-2">
        <dt className="text-muted-foreground">{commercialLabel}</dt>
        <dd>
          <StatusBadge
            label={commercialStatus}
            tone={commercialTone}
            title={`${commercialLabel}: ${commercialStatus}`}
          />
        </dd>
      </div>
      <div className="flex items-center gap-2">
        <dt className="text-muted-foreground">{financialLabel}</dt>
        <dd>
          <StatusBadge
            label={financialStatus}
            tone={financialTone}
            title={`${financialLabel}: ${financialStatus}`}
          />
        </dd>
      </div>
    </dl>
  );
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-2 text-xs font-medium text-muted-foreground">{eyebrow}</p>
        ) : null}
        <h1 className="text-3xl leading-snug font-semibold text-foreground">{title}</h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export interface ProgressStep {
  id: string;
  label: string;
  description?: ReactNode;
  state: 'complete' | 'current' | 'pending' | 'skipped';
  /** Localized state text for assistive technology. */
  stateLabel: string;
  /** Optional localized ordinal for form wizards; other workflows retain their icons. */
  number?: string;
}
/** Read-only progress. Navigation and validation stay with the owning workflow. */
export function ProgressStepper({
  steps,
  label,
  compactOnMobile = false,
}: {
  steps: ProgressStep[];
  label: string;
  compactOnMobile?: boolean;
}) {
  return (
    <ol
      data-slot="progress-stepper"
      aria-label={label}
      className={cn('flex sm:flex-row', compactOnMobile ? 'flex-row' : 'flex-col')}
    >
      {steps.map((step, index) => (
        <li
          key={step.id}
          aria-current={step.state === 'current' ? 'step' : undefined}
          data-state={step.state}
          className={cn(
            'relative flex min-w-0 flex-1 items-start gap-3 pb-5 last:pb-0 sm:flex-col sm:gap-2 sm:pb-0 sm:pe-4 sm:last:pe-0',
            compactOnMobile && 'max-sm:pb-0 max-sm:last:flex-none'
          )}
        >
          {index < steps.length - 1 && (
            <span
              aria-hidden="true"
              className={cn(
                'absolute start-4 top-8 bottom-0 w-px sm:start-8 sm:top-4 sm:-end-4 sm:bottom-auto sm:h-px sm:w-auto',
                compactOnMobile &&
                  'max-sm:start-7 max-sm:top-3.5 max-sm:end-0 max-sm:bottom-auto max-sm:h-px max-sm:w-auto',
                step.state === 'complete' ? 'bg-success' : 'bg-border'
              )}
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              'relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border',
              compactOnMobile && 'max-sm:size-7 max-sm:text-xs',
              step.state === 'complete'
                ? 'border-success/20 bg-success-soft text-success'
                : step.state === 'current'
                  ? 'border-info bg-info-soft text-info'
                  : 'border-border bg-muted text-muted-foreground',
              step.state === 'current' && step.number === undefined && 'motion-safe:animate-pulse'
            )}
          >
            {step.number !== undefined ? (
              step.number
            ) : step.state === 'complete' ? (
              <Check className="size-4" />
            ) : step.state === 'skipped' ? (
              <Minus className="size-4" />
            ) : (
              <Circle className="size-3" />
            )}
          </span>
          <span
            className={cn(
              'relative z-10 min-w-0 pt-1 text-sm sm:pt-0',
              compactOnMobile && 'max-sm:sr-only'
            )}
          >
            <span
              className={cn('block', step.state === 'current' ? 'font-semibold' : 'font-medium')}
            >
              {step.label}
              <span className="sr-only"> · {step.stateLabel}</span>
            </span>
            {step.description ? (
              <span className="mt-1 block text-xs text-muted-foreground">{step.description}</span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export interface TimelineEntry {
  id: string;
  title: string;
  description?: ReactNode;
  dateTime: string;
  dateLabel: string;
}
export interface StatusTimelineEntry extends TimelineEntry {
  state?: string | undefined;
  tone?: StatusTone | undefined;
  /** Only supply an actor name or role approved for this audience; never an internal ID. */
  actorLabel?: string | undefined;
}
export function StatusTimeline({ items, label }: { items: StatusTimelineEntry[]; label: string }) {
  return (
    <ol data-slot="status-timeline" aria-label={label} className="flex flex-col ps-2">
      {items.map((item) => (
        <li
          key={item.id}
          className="relative min-w-0 border-s border-border pb-6 ps-6 break-words last:border-transparent last:pb-0"
        >
          <span
            aria-hidden="true"
            data-tone={item.tone ?? statusTone(item.state)}
            className={cn(
              'absolute -start-1 top-1.5 size-2 rounded-full ring-4 ring-card',
              {
                default: 'bg-input',
                success: 'bg-success',
                warning: 'bg-warning',
                destructive: 'bg-destructive',
                info: 'bg-info',
                purple: 'bg-purple',
              }[item.tone ?? statusTone(item.state)]
            )}
          />
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{item.title}</p>
            <time dateTime={item.dateTime} className="text-xs text-muted-foreground">
              {item.dateLabel}
            </time>
          </div>
          {item.actorLabel ? (
            <p className="mt-1 text-xs text-muted-foreground">
              <bdi>{item.actorLabel}</bdi>
            </p>
          ) : null}
          {item.description ? (
            <div dir="auto" className="mt-1 text-sm text-muted-foreground">
              {item.description}
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
/** Compatibility for display timelines without state or actor metadata. */
export function Timeline(props: { items: TimelineEntry[]; label: string }) {
  return <StatusTimeline {...props} />;
}

/** Display-only rows must come from an authoritative server preview, never client totals. */
export function FinancialReviewSummary({
  title,
  rows,
  total,
  totalContent,
  notice,
  heading: Heading = 'h3',
  compact = false,
  totalFirst = false,
  children,
}: {
  title: string;
  rows: { id: string; label: string; value: ReactNode }[];
  notice?: ReactNode;
  heading?: 'h2' | 'h3';
  compact?: boolean;
  totalFirst?: boolean;
  children?: ReactNode;
} & (
  | { total: { label: string; value: ReactNode }; totalContent?: never }
  | { total?: never; totalContent: ReactNode }
)) {
  const totalRow = total ? (
    <dl
      className={cn(
        totalFirst ? 'border-b' : 'border-t',
        'bg-muted px-5 py-4',
        compact && 'px-4 py-2.5'
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <dt className="text-sm font-semibold">{total.label}</dt>
        <dd className="break-words text-xl font-semibold tabular-nums">
          <bdi>{total.value}</bdi>
        </dd>
      </div>
    </dl>
  ) : (
    totalContent
  );
  return (
    <section aria-label={title} className="overflow-hidden rounded-xl border bg-card">
      <Heading className={cn('border-b px-5 py-4 text-sm font-semibold', compact && 'px-4 py-2.5')}>
        {title}
      </Heading>
      {totalFirst && totalRow}
      <dl className={cn('divide-y divide-border px-5', compact && 'px-4')}>
        {rows.map((row) => (
          <div
            key={row.id}
            className={cn(
              'flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3 text-sm',
              compact && 'py-2'
            )}
          >
            <dt className="text-foreground">{row.label}</dt>
            <dd className="min-w-0 break-words text-end font-medium tabular-nums">
              <bdi>{row.value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      {!totalFirst && totalRow}
      {notice ? (
        <div className={cn('border-t px-5 py-3 text-xs text-foreground', compact && 'px-4 py-2.5')}>
          {notice}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function WaitingForBarghsa({
  title,
  description,
  submittedAt,
  update,
  expectedResponse,
  help,
}: {
  title: string;
  description: string;
  submittedAt: ReactNode;
  update?: ReactNode;
  expectedResponse?: ReactNode;
  help: ReactNode;
}) {
  return (
    <Alert variant="info" role="status">
      <Clock3 aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        <div className="flex flex-col gap-2">
          <span>{submittedAt}</span>
          {update}
          {expectedResponse}
          {help}
        </div>
      </AlertDescription>
    </Alert>
  );
}
export function NoDeadEndBanner({
  title,
  description,
  responsibleTeam,
  action,
  help,
}: {
  title: string;
  description: string;
  responsibleTeam: string;
  action: ReactNode;
  help: ReactNode;
}) {
  return (
    <Alert variant="warning">
      <AlertCircle aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        <p>{responsibleTeam}</p>
        <div className="flex flex-wrap items-center gap-3">
          {action}
          {help}
        </div>
      </AlertDescription>
    </Alert>
  );
}

export function LoadingSkeleton({
  label,
  variant = 'detail',
}: {
  label: string;
  variant?: 'detail' | 'form' | 'table' | 'cards';
}) {
  return (
    <div role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div
        aria-hidden="true"
        className={cn('grid gap-4', variant === 'cards' ? 'sm:grid-cols-2 lg:grid-cols-3' : '')}
      >
        {Array.from(
          { length: variant === 'detail' ? 3 : variant === 'cards' ? 6 : 5 },
          (_, index) => (
            <Skeleton
              key={index}
              className={cn(
                variant === 'cards'
                  ? 'h-32'
                  : variant === 'table'
                    ? 'h-12'
                    : variant === 'form'
                      ? 'h-11'
                      : index === 2
                        ? 'h-48'
                        : 'h-6',
                variant === 'detail' && index === 0 ? 'w-1/3' : 'w-full'
              )}
            />
          )
        )}
      </div>
    </div>
  );
}

/** Explicit empty state avoids treating valid values such as 0 as missing data. */
export function AsyncView({
  loading,
  error,
  empty,
  loadingView,
  errorView,
  emptyView,
  children,
}: {
  loading: boolean;
  error: boolean;
  empty: boolean;
  loadingView: ReactNode;
  errorView: ReactNode;
  emptyView: ReactNode;
  children: ReactNode;
}) {
  return <>{loading ? loadingView : error ? errorView : empty ? emptyView : children}</>;
}
