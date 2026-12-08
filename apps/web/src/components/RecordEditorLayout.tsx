import { useId, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { cn } from '@barghsa/ui';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export const recordEditorSurface = 'min-w-0 overflow-hidden rounded-xl border bg-card';
export const recordEditorField = 'min-w-0 space-y-1';
export const recordEditorGrid = 'grid min-w-0 gap-x-5 gap-y-1.5 sm:grid-cols-2';
export const recordFilePicker =
  'flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-dashed bg-muted/25 px-3 py-2.5';
export const recordFilePickerAction =
  'h-auto min-h-11 max-w-full gap-2 whitespace-normal border-border bg-card px-3 py-2';
export const recordFilePickerHelp =
  'min-w-0 grow basis-20 text-xs text-muted-foreground [overflow-wrap:anywhere]';

export function RecordCharacterCount({
  length,
  maxLength,
  locale,
}: {
  length: number;
  maxLength: number;
  locale: 'en' | 'fa';
}) {
  const { number } = useNumberFormatting(locale);
  return (
    <bdi
      dir="ltr"
      className={cn(
        'shrink-0 text-xs tabular-nums',
        length > maxLength ? 'text-destructive' : 'text-muted-foreground'
      )}
    >
      {number(length)} / {number(maxLength)}
    </bdi>
  );
}

export function RecordNoteHelp({
  id,
  children,
  length,
  maxLength,
  locale,
  invalid = false,
}: {
  id: string;
  children: ReactNode;
  length: number;
  maxLength: number;
  locale: 'en' | 'fa';
  invalid?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <p
        id={id}
        role={invalid ? 'alert' : undefined}
        className={cn('min-w-0 grow basis-40', invalid && 'text-sm text-destructive')}
      >
        {children}
      </p>
      <RecordCharacterCount length={length} maxLength={maxLength} locale={locale} />
    </div>
  );
}

export function RecordEditorSection({
  title,
  description,
  children,
  anchorId,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  anchorId?: string;
}) {
  const generatedId = useId();
  const titleId = anchorId ?? generatedId;
  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 space-y-2.5 border-b px-4 py-4 last:border-b-0 sm:px-6"
    >
      <div className="space-y-1">
        <h2
          id={titleId}
          tabIndex={anchorId ? -1 : undefined}
          className="w-fit scroll-mt-4 rounded-sm text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {title}
        </h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function RecordEditorActions({
  children,
  secondary,
  className,
}: {
  children: ReactNode;
  secondary?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center justify-end gap-2 border-t bg-muted/35 px-4 py-3 sm:px-6',
        className
      )}
    >
      {secondary && <div className="me-auto">{secondary}</div>}
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function RecordEditorDisclosure({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn('group mx-4 my-2 min-w-0 sm:mx-6', className)}>
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-2 text-sm font-medium text-primary hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      <div className="pb-2 pt-1">{children}</div>
    </details>
  );
}

export function RecordTextPreview({ label, text }: { label: string; text: string }) {
  return (
    <section
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll long records.
      tabIndex={0}
      className="max-h-72 overflow-y-auto rounded-md bg-muted/30 p-4 text-start text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <p dir="auto" className="whitespace-break-spaces wrap-anywhere">
        {text}
      </p>
    </section>
  );
}

export function RecordTextDisclosure({ label, text }: { label: string; text: string }) {
  return (
    <RecordEditorDisclosure label={label} className="m-0 sm:mx-0">
      <RecordTextPreview label={label} text={text} />
    </RecordEditorDisclosure>
  );
}
