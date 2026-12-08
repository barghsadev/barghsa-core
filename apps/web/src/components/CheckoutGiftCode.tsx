import { Button } from '@barghsa/ui';
import { t } from '@barghsa/i18n/workspace';
import { ChevronDownIcon } from 'lucide-react';
import { useId, useRef } from 'react';
import { CatalogueFieldFeedback } from './CatalogueEditorFeedback.js';
import { GiftCodeInput } from './GiftCodeInput.js';
import { useLocale } from '../hooks/useLocale.js';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';

const automaticQuote = {
  en: 'The price updates automatically when you change the code.',
  fa: 'با تغییر کد، قیمت به‌طور خودکار به‌روز می‌شود.',
} as const;

export function CheckoutGiftCode({
  disclosureId,
  inputId,
  summary,
  label,
  application,
  field,
  value,
  onChange,
  disabled,
  focusOnOpen = false,
  rejected = false,
  quotedDiscount,
}: {
  disclosureId?: string;
  inputId?: string;
  summary: string;
  label: string;
  application?: {
    applied: string;
    label: string;
    quoteReady: boolean;
    apply: (value: string) => void;
  };
  field: WizardFieldBinding;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  focusOnOpen?: boolean;
  rejected?: boolean;
  quotedDiscount?: string | undefined;
}) {
  const locale = useLocale();
  const generatedId = useId();
  const summaryRef = useRef<HTMLElement>(null);
  const id = inputId ?? generatedId;
  const hintId = `${id}-pending`;
  const previewId = `${id}-preview`;
  const discountId = `${id}-discount`;
  const rejectionId = `${id}-rejected`;
  const code = value.trim();
  const appliedCode = application?.applied ?? '';
  const changed = !!application && code !== appliedCode;
  const showRejection = rejected && !changed;
  const canApply = !disabled && changed && Boolean(code);
  const hasCode = Boolean(value || appliedCode);
  const preview = changed ? code : code || appliedCode;
  const discount =
    preview && !changed && !showRejection && (!application || application.quoteReady)
      ? quotedDiscount
      : undefined;
  const discountLabel = t('electricity.order.discount', locale);
  const pendingMessage =
    !appliedCode || rejected
      ? 'electricity.order.applyGiftFirst'
      : code
        ? 'electricity.order.replacePendingGiftCode'
        : 'electricity.order.clearPendingGiftCode';
  const focusCode = () => {
    const input = document.getElementById(id);
    if (input?.closest('details')?.open) input.focus();
    else summaryRef.current?.focus();
  };
  const clearButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      className="ms-auto min-h-8 px-2 text-muted-foreground pointer-coarse:min-h-11"
      onClick={() => {
        onChange('');
        if (application?.applied) application.apply('');
        focusCode();
      }}
    >
      {t('electricity.order.clearGiftCode', locale)}
    </Button>
  );
  return (
    <div className="space-y-1">
      <details
        ref={(node) => {
          if (node && !application && field['aria-invalid']) node.open = true;
        }}
        onToggle={(event) => {
          if (focusOnOpen && event.currentTarget.open)
            event.currentTarget.querySelector('input')?.focus();
        }}
        className="group min-w-0 rounded-lg border"
      >
        <summary
          ref={summaryRef}
          id={disclosureId}
          aria-label={summary}
          aria-describedby={
            [
              preview && previewId,
              discount && discountId,
              changed && hintId,
              showRejection && rejectionId,
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
          className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
        >
          <span className="min-w-0">
            <span className="block">{summary}</span>
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs">
              {preview && (
                <span
                  id={previewId}
                  className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-muted-foreground group-open:hidden"
                >
                  <bdi className="min-w-0 max-w-full truncate">{preview}</bdi>
                  {changed && <span>{t('electricity.order.pendingGiftCode', locale)}</span>}
                </span>
              )}
              {discount && (
                <span id={discountId} className="min-w-0 font-medium text-foreground">
                  {discountLabel} <bdi className="tabular-nums wrap-anywhere">{discount}</bdi>
                </span>
              )}
            </span>
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
          />
        </summary>
        <div className="space-y-2 px-3 pb-3">
          <label htmlFor={id} className="sr-only">
            {label}
          </label>
          <div className="flex flex-wrap items-start gap-2">
            <GiftCodeInput
              {...field}
              id={id}
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 basis-28"
              value={value}
              disabled={disabled}
              aria-invalid={showRejection || (!application && field['aria-invalid']) || undefined}
              aria-describedby={
                [
                  !application && field['aria-describedby'],
                  (!application || changed) && hintId,
                  showRejection && rejectionId,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              onChange={(event) => onChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (canApply) application?.apply(code);
              }}
            />
            {application ? (
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                disabled={!canApply}
                onClick={() => application.apply(code)}
              >
                {application.label}
              </Button>
            ) : (
              hasCode &&
              !showRejection && <div className="pt-1.5 pointer-coarse:pt-0">{clearButton}</div>
            )}
          </div>
          {!application && (
            <p id={hintId} className="text-xs text-muted-foreground">
              {automaticQuote[locale]}
            </p>
          )}
          {application && hasCode && !showRejection && (
            <div className="flex justify-end">{clearButton}</div>
          )}
        </div>
      </details>
      <p role="status" className="sr-only">
        {discount && `${discountLabel} ${discount}`}
      </p>
      {showRejection && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <div className="min-w-0 flex-1 basis-40">
            <CatalogueFieldFeedback
              compact
              id={rejectionId}
              error={{}}
              message={t('electricity.order.giftQuoteRejected', locale)}
            />
          </div>
          {clearButton}
        </div>
      )}
      {changed && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          <div
            id={hintId}
            role="status"
            className="min-w-0 flex-1 basis-40 space-y-0.5 text-xs text-muted-foreground"
          >
            <p>{t(pendingMessage, locale)}</p>
            {appliedCode && application?.quoteReady && (
              <p className="flex flex-wrap items-baseline gap-x-1.5">
                <span>{t('electricity.order.currentQuoteGiftCode', locale)}</span>
                <bdi className="min-w-0 font-medium text-foreground wrap-anywhere">
                  {appliedCode}
                </bdi>
              </p>
            )}
          </div>
          {appliedCode && !rejected && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              className="min-h-8 px-2 text-primary pointer-coarse:min-h-11"
              onClick={() => {
                onChange(appliedCode);
                focusCode();
              }}
            >
              {t('electricity.order.keepAppliedGiftCode', locale)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
