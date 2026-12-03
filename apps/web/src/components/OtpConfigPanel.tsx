import { SettingsValueSkeleton } from './CatalogueEditorFeedback.js';
import { CommandFeedback } from './CommandFeedback.js';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { TeamAction } from './TeamActionDialog.js';
import { verificationConfigText } from '@barghsa/i18n/verification-config';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import {
  validOtpConfig,
  otpBasis,
  invalidOtpFields,
  type OtpConfig,
  type OtpDraft,
} from '../lib/verification-settings-form.js';
import { LoadingStatus, Alert, Button, Label, ListRefreshButton } from '@barghsa/ui';
import { CatalogueFieldFeedback, catalogueRootMessage } from './CatalogueEditorFeedback.js';
import { SettingsFormSection } from './SettingsFormSection.js';
import { parseRecordNumber } from '../lib/record-number.js';
import { RecordNumberInput } from './RecordNumberInput.js';
import { AuditLogViewer } from './AuditLogViewer.js';
import { otpExpiryReviewText } from './otp-expiry-review-text.js';
const TeamActionDialog = lazy(() =>
  import('./TeamActionDialog.js').then((module) => ({ default: module.TeamActionDialog }))
);
type ExpiryAction = TeamAction & {
  body: { ttlSeconds: number; expectedVersion: number };
  savedSeconds: number;
};

function ExpiryComparison({ saved, proposed }: { saved: number; proposed?: number | undefined }) {
  const locale = useLocale();
  const { number } = useNumberFormatting(locale);
  const copy = otpExpiryReviewText[locale];
  return (
    <dl className={proposed === undefined ? 'min-w-0' : 'grid min-w-0 grid-cols-2 gap-2'}>
      {(
        [
          ['saved', saved],
          ['proposed', proposed],
        ] as const
      ).map(([kind, duration]) => {
        if (duration === undefined) return null;
        const minutes = Math.floor(duration / 60);
        const seconds = duration % 60;
        const formatted = (seconds ? copy.minutesSeconds : copy.minutes)
          .replace('{minutes}', number(minutes))
          .replace('{seconds}', number(seconds));
        return (
          <div
            key={kind}
            className={
              kind === 'proposed'
                ? 'min-w-0 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2'
                : 'min-w-0 rounded-lg border bg-muted/35 px-3 py-2'
            }
          >
            <dt className="text-xs text-muted-foreground">{copy[kind]}</dt>
            <dd className="mt-1 space-y-0.5">
              <data value={duration} className="block text-sm font-semibold tabular-nums">
                {formatted}
              </data>
              <span className="block text-xs tabular-nums text-muted-foreground">
                {copy.actualSeconds.replace('{seconds}', number(duration))}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function OtpConfigPanel({ onReadDenied }: { onReadDenied?: () => void }) {
  const locale = useLocale(),
    numbers = useNumberFormatting(locale);
  const text = (key: Parameters<typeof verificationConfigText>[0]) =>
    verificationConfigText(key, locale);
  const form = useWizardForm<OtpDraft>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema({ ttlSeconds: text('invalidLifetime') }, invalidOtpFields);
    },
    () => ({ ttlSeconds: '' }),
    text('formUnavailable')
  );
  const fieldErrors = useActionFieldErrors(
    form.form,
    { ttlSeconds: text('invalidLifetime') },
    text('invalid')
  );
  const resetForm = form.form.reset;
  const reset = useCallback(
    (value: OtpConfig | null) => {
      resetForm({ ttlSeconds: value ? String(value.ttlSeconds) : '' });
      setSaved(false);
    },
    [resetForm]
  );
  const [action, setAction] = useState<ExpiryAction | null>(null),
    [saved, setSaved] = useState(false),
    [pending, setPending] = useState(false);
  const saveRef = useRef<HTMLButtonElement>(null),
    actionRef = useRef<ExpiryAction | null>(null),
    generation = useRef(0),
    validating = useRef(false),
    commandPending = useRef(false);
  const onPendingChange = useCallback((value: boolean) => {
    commandPending.current = value;
    setPending(value);
  }, []);
  const withdraw = useCallback(() => {
    generation.current++;
    validating.current = false;
    form.setValidationPending(false);
    actionRef.current = null;
    setAction(null);
    onPendingChange(false);
  }, [form.setValidationPending, onPendingChange]);
  const state = useSettingsSnapshot(
    '/api/admin/config/otp',
    validOtpConfig,
    otpBasis,
    reset,
    withdraw,
    onReadDenied
  );
  useEffect(
    () => () => {
      generation.current++;
      actionRef.current = null;
    },
    []
  );
  const blocked = !state.ready || state.changed || state.uncertain;
  const busy = form.pending || !!action;
  const candidate = parseRecordNumber(form.values.ttlSeconds);
  const proposed =
    !blocked && candidate !== state.current?.ttlSeconds && !invalidOtpFields(form.values).length
      ? candidate
      : undefined;
  function refresh() {
    if (commandPending.current) return;
    if (validating.current || state.uncertain) withdraw();
    setSaved(false);
    state.refresh();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = state.current;
    if (blocked || !saved || validating.current || actionRef.current) return;
    const epoch = generation.current;
    validating.current = true;
    form.setValidationPending(true);
    setSaved(false);
    try {
      let body: { ttlSeconds: number; expectedVersion: number } | undefined;
      await form.form.handleSubmit((value) => {
        const ttlSeconds = parseRecordNumber(value.ttlSeconds);
        if (ttlSeconds !== saved.ttlSeconds) body = { ttlSeconds, expectedVersion: saved.version };
      })();
      if (!body || epoch !== generation.current || state.scope.denied) return;
      const next: ExpiryAction = {
        title: text('otpReview'),
        description: text('otpDescription'),
        path: '/api/admin/config/otp',
        method: 'PUT',
        body,
        savedSeconds: saved.ttlSeconds,
        successStatus: 200,
        requiresPassword: true,
        conflictMessage: text('otpConflict'),
        forbiddenMessage: text('forbidden'),
      };
      actionRef.current = next;
      setAction(next);
    } finally {
      if (epoch === generation.current) {
        validating.current = false;
        form.setValidationPending(false);
      }
    }
  }
  const completionGeneration = generation.current;
  const feedback = (
    <>
      {state.scope.denied && <Alert variant="destructive">{text('forbidden')}</Alert>}
      {state.resource.loading &&
        (state.current ? (
          <LoadingStatus>{text('otpLoading')}</LoadingStatus>
        ) : (
          <SettingsValueSkeleton label={text('otpLoading')} count={1} />
        ))}
      {state.resource.error && <Alert variant="destructive">{text('otpLoadFailed')}</Alert>}
      {(state.changed || state.uncertain) && (
        <Alert variant="destructive">{text(state.uncertain ? 'unverified' : 'changedDraft')}</Alert>
      )}
      {(state.changed || state.uncertain) && (
        <Button
          type="button"
          variant="outline"
          disabled={busy || !state.ready || (state.uncertain && !state.recovered)}
          onClick={state.resetSaved}
        >
          {text('resetSaved')}
        </Button>
      )}
      {catalogueRootMessage(form.errors) && (
        <Alert variant="destructive">{catalogueRootMessage(form.errors)}</Alert>
      )}
    </>
  );
  return (
    <>
      <SettingsFormSection
        title={text('otpTitle')}
        headingId="otp-config-title"
        description={text('otpDescription')}
        className="max-w-xl"
        noValidate
        aria-busy={form.pending || undefined}
        onSubmit={(event) => void submit(event)}
        actions={
          <>
            <ListRefreshButton
              label={text('otpReload')}
              refreshing={state.resource.loading}
              disabled={pending}
              onClick={refresh}
            />
            <Button
              ref={saveRef}
              type="submit"
              disabled={blocked || busy || candidate === state.current?.ttlSeconds}
              aria-busy={form.pending || undefined}
            >
              {form.pending && (
                <span
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                />
              )}
              {text('otpReview')}
            </Button>
          </>
        }
      >
        {feedback}
        <CommandFeedback message={saved ? text('otpSaved') : null} />
        <fieldset disabled={blocked || busy} className="m-0 min-w-0 space-y-1 border-0 p-0">
          <legend className="sr-only">{text('otpTitle')}</legend>
          <Label htmlFor="otp-lifetime">{text('otpLabel')}</Label>
          <RecordNumberInput
            {...form.bind('ttlSeconds')}
            className="w-28 min-w-0"
            id="otp-lifetime"
            locale={locale}
            min={60}
            max={900}
            step={1}
            required
            aria-required="true"
            value={form.values.ttlSeconds}
            aria-describedby={[form.bind('ttlSeconds')['aria-describedby'], 'otp-lifetime-hint']
              .filter(Boolean)
              .join(' ')}
            onChange={(value) => {
              form.field('ttlSeconds')[1](value);
              setSaved(false);
            }}
          />
          <p id="otp-lifetime-hint" className="text-sm text-muted-foreground">
            {text('otpRange')
              .replace('{min}', numbers.number(60))
              .replace('{max}', numbers.number(900))}
          </p>
          <CatalogueFieldFeedback
            id={form.errorId('ttlSeconds')}
            error={form.errors.ttlSeconds}
            message={text('invalidLifetime')}
            compact
          />
        </fieldset>
        {state.current && (
          <div className="mt-3">
            <ExpiryComparison saved={state.current.ttlSeconds} proposed={proposed} />
          </div>
        )}
      </SettingsFormSection>
      {state.current && (
        <AuditLogViewer
          scope="otp"
          refreshKey={state.current.version}
          onDenied={onReadDenied ?? state.scope.deny}
        />
      )}
      {action && (
        <Suspense fallback={<p role="status">{text('loading')}</p>}>
          <TeamActionDialog
            finalFocus={saveRef}
            action={action}
            onClose={withdraw}
            onDenied={state.denyCommand}
            onPendingChange={onPendingChange}
            onUnconfirmed={state.unconfirmed}
            onValidationError={fieldErrors}
            confirmationDisabled={blocked}
            summary={
              <div className="min-w-0 space-y-2.5">
                <ExpiryComparison saved={action.savedSeconds} proposed={action.body.ttlSeconds} />
                <Button
                  type="button"
                  variant="outline"
                  disabled={state.resource.loading || pending}
                  onClick={refresh}
                >
                  {text('otpReload')}
                </Button>
              </div>
            }
            onSuccess={async (raw) => {
              if (
                completionGeneration !== generation.current ||
                actionRef.current !== action ||
                state.scope.denied
              )
                return;
              const body = action.body;
              if (
                !validOtpConfig(raw) ||
                raw.ttlSeconds !== body.ttlSeconds ||
                raw.version !== body.expectedVersion + 1
              )
                throw new Error('Unconfirmed OTP configuration');
              if (!state.accept(raw)) throw new Error('Obsolete OTP receipt');
              withdraw();
              setSaved(true);
              state.resource.retry();
            }}
          />
        </Suspense>
      )}
    </>
  );
}
