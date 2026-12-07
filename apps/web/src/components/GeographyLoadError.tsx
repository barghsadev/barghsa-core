import { t, type Locale } from '@barghsa/i18n/app';
import { Button } from '@barghsa/ui';
import { useEffect, useId, useRef } from 'react';

export function GeographyLoadError({
  error,
  retry,
  message,
  locale,
  testId,
  fieldId,
  ready,
  disabled,
  retryLabel,
}: {
  error: boolean;
  retry: () => void;
  message: string;
  locale: Locale;
  testId: string;
  fieldId?: string;
  ready?: boolean;
  disabled?: boolean;
  retryLabel?: string;
}) {
  const generatedId = useId();
  const messageId = fieldId ? `${fieldId}-lookup-error` : generatedId;
  const retryButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!fieldId || !restoreFocus.current || (!ready && !error)) return;
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false;
      if (disabled || document.activeElement !== document.body) return;
      if (ready) document.getElementById(fieldId)?.focus();
      else retryButton.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [disabled, error, fieldId, ready]);
  return error ? (
    <div className="flex flex-wrap items-center gap-x-2">
      <p id={messageId} role="alert" className="min-w-0 grow basis-36 text-xs text-destructive">
        {message}
      </p>
      <Button
        ref={retryButton}
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 px-2 text-primary"
        aria-describedby={messageId}
        disabled={disabled}
        onClick={() => {
          restoreFocus.current = document.activeElement === retryButton.current;
          retry();
        }}
        data-testid={testId}
      >
        {retryLabel ?? t('onboarding.draft.retry', locale)}
      </Button>
    </div>
  ) : null;
}
