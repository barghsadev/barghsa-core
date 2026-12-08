import { SettingsValueSkeleton } from './CatalogueEditorFeedback.js';
import { lazy, Suspense, useCallback, useRef, useState, type FormEvent } from 'react';
import { verificationConfigText } from '@barghsa/i18n/verification-config';
import {
  securityRateLimitPolicies,
  securityRateLimitPolicyKeys,
  type SecurityRateLimitPolicy,
} from '@barghsa/shared/rate-limit';
import {
  Alert,
  Button,
  Label,
  ListRefreshButton,
  LoadingStatus,
  NativeSelect,
  Textarea,
} from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot.js';
import { CommandFeedback } from './CommandFeedback.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { SettingsFormSection } from './SettingsFormSection.js';
import { parseRecordNumber } from '../lib/record-number.js';
import { RecordNumberInput } from './RecordNumberInput.js';
import { RecordNoteHelp, recordEditorField, recordEditorGrid } from './RecordEditorLayout.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import {
  effectiveRequestCap,
  SecurityRateLimitReview,
  type RateLimitCaps,
} from './SecurityRateLimitReview.js';

const path = '/api/admin/config/security-rate-limits';
const minReasonLength = 10;
const maxReasonLength = 300;
const SecurityRateLimitRecovery = lazy(() => import('./SecurityRateLimitRecovery.js'));
type Emergency = {
  limit: number;
  owner: string;
  reason: string;
  expiresAt: string;
  active: boolean;
};
type Policy = {
  policy: SecurityRateLimitPolicy;
  windowMs: number;
  ceiling: number;
  version: number;
  limit: number;
  emergency: Emergency | null;
};
type Config = { policies: Policy[] };
type EmergencyOperation =
  | { operation: 'keep' }
  | { operation: 'clear'; reason: string }
  | { operation: 'set'; limit: number; minutes: number; reason: string };
type Change = {
  policy: Policy['policy'];
  limit: number;
  expectedVersion: number;
  emergency: EmergencyOperation;
};
type RateLimitAction = TeamAction & {
  body: Change;
  stored: RateLimitCaps;
  proposed: RateLimitCaps;
  previousEmergency: number | null;
  windowMinutes: number;
};

function newDraft(): {
  limit: string | null;
  operation: EmergencyOperation['operation'];
  emergencyLimit: string;
  minutes: string;
  reason: string;
} {
  return { limit: null, operation: 'keep', emergencyLimit: '', minutes: '30', reason: '' };
}

function record(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function inRange(raw: unknown, min: number, max: number): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= min && raw <= max;
}

function validPolicy(raw: unknown): raw is Policy {
  if (
    !record(raw) ||
    typeof raw.policy !== 'string' ||
    !Object.hasOwn(securityRateLimitPolicies, raw.policy)
  )
    return false;
  const { ceiling, windowMs } = securityRateLimitPolicies[raw.policy as Policy['policy']];
  if (
    raw.ceiling !== ceiling ||
    raw.windowMs !== windowMs ||
    !inRange(raw.version, 0, 2147483647) ||
    !inRange(raw.limit, 1, ceiling)
  )
    return false;
  const emergency = raw.emergency;
  if (raw.version === 0) return emergency === null && raw.limit === ceiling;
  return (
    emergency === null ||
    (record(emergency) &&
      inRange(emergency.limit, 1, ceiling) &&
      typeof emergency.owner === 'string' &&
      emergency.owner.length > 0 &&
      typeof emergency.reason === 'string' &&
      inRange(emergency.reason.length, minReasonLength, maxReasonLength) &&
      typeof emergency.expiresAt === 'string' &&
      Number.isFinite(Date.parse(emergency.expiresAt)) &&
      typeof emergency.active === 'boolean')
  );
}

function validConfig(raw: unknown): raw is Config {
  if (
    !record(raw) ||
    !Array.isArray(raw.policies) ||
    raw.policies.length !== securityRateLimitPolicyKeys.length
  )
    return false;
  return (
    raw.policies.every(validPolicy) &&
    new Set(raw.policies.map((row) => row.policy)).size === raw.policies.length
  );
}

function configBasis(value: Config) {
  return value.policies.map(({ policy, version }) => `${policy}:${version}`).join(',');
}

function sameEmergency(left: Emergency | null, right: Emergency | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.limit === right.limit &&
      left.reason === right.reason &&
      left.owner === right.owner &&
      left.expiresAt === right.expiresAt)
  );
}

export default function SecurityRateLimitPanel({
  onReadDenied,
}: {
  onReadDenied?: (status?: 401 | 403) => void;
}) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const text = (key: Parameters<typeof verificationConfigText>[0]) =>
    verificationConfigText(key, locale);
  const [selected, select] = useState<Policy['policy']>('otpDestinationHour');
  const [draft, setDraft] = useState(newDraft);
  const { limit, operation, emergencyLimit, minutes, reason } = draft;
  const [action, setAction] = useState<RateLimitAction | null>(null);
  const [reviewAttempted, setReviewAttempted] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const save = useRef<HTMLButtonElement>(null);
  const recoveryToggle = useRef<HTMLButtonElement>(null);
  const captured = useRef<typeof action>(null);
  const withdraw = useCallback(() => {
    captured.current = null;
    setAction(null);
    setPending(false);
  }, []);
  const reset = useCallback(() => {
    setDraft(newDraft());
    setReviewAttempted(false);
    setSaved(false);
    setShowRecovery(false);
  }, []);
  const state = useSettingsSnapshot(path, validConfig, configBasis, reset, withdraw, onReadDenied);
  const policy = state.current?.policies.find((row) => row.policy === selected);
  const emergency = policy?.emergency;
  const blocked = !state.ready || state.changed || state.uncertain || !policy;
  const editorDisabled = blocked || !!action || showRecovery;
  const nextLimit = parseRecordNumber(limit ?? String(policy?.limit ?? ''));
  const temporaryLimit = parseRecordNumber(emergencyLimit);
  const duration = parseRecordNumber(minutes);
  const message = reason.trim();
  const regularValid = !!policy && inRange(nextLimit, 1, policy.ceiling);
  const temporaryInvalid =
    operation === 'set' && regularValid && !inRange(temporaryLimit, 1, nextLimit - 1);
  const durationInvalid = operation === 'set' && !inRange(duration, 5, 1440);
  const reasonInvalid =
    operation !== 'keep' && !inRange(message.length, minReasonLength, maxReasonLength);
  const reasonTooLong = message.length > maxReasonLength;
  const showReasonError = reasonTooLong || (reviewAttempted && reasonInvalid);
  const range = (min: number, max: number) =>
    text('otpRange').replace('{min}', numbers.number(min)).replace('{max}', numbers.number(max));
  const storedTemporary = emergency?.active ? emergency.limit : null;
  const proposedTemporary =
    operation === 'keep' ? storedTemporary : operation === 'set' ? temporaryLimit : null;
  const validLimits = regularValid && !temporaryInvalid && !durationInvalid;
  const expiryFormatter = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || showRecovery || !policy || captured.current) return;
    if (!validLimits || reasonInvalid) {
      setReviewAttempted(true);
      const invalidFields = [
        [!regularValid, '#security-rate-value'],
        [temporaryInvalid, '#security-rate-emergency-value'],
        [durationInvalid, '#security-rate-emergency-minutes'],
        [reasonInvalid, '#security-rate-reason'],
      ] as const;
      const firstInvalid = invalidFields.find(([invalid]) => invalid);
      const field = firstInvalid && event.currentTarget.querySelector<HTMLElement>(firstInvalid[1]);
      requestAnimationFrame(() => field && field.focus());
      return;
    }
    const change: EmergencyOperation =
      operation === 'set'
        ? { operation, limit: temporaryLimit, minutes: duration, reason: message }
        : operation === 'clear'
          ? { operation, reason: message }
          : { operation };
    const command: RateLimitAction = {
      title: text('rateLimitSave'),
      description: text('rateLimitDescription'),
      path,
      method: 'PUT',
      requiresPassword: true,
      successStatus: 200,
      conflictMessage: text('conflict'),
      forbiddenMessage: text('forbidden'),
      stored: { regular: policy.limit, temporary: storedTemporary },
      proposed: { regular: nextLimit, temporary: proposedTemporary },
      previousEmergency: emergency?.limit ?? null,
      windowMinutes: policy.windowMs / 60_000,
      body: {
        policy: selected,
        limit: nextLimit,
        expectedVersion: policy.version,
        emergency: change,
      },
    };
    setReviewAttempted(false);
    setSaved(false);
    captured.current = command;
    setAction(command);
  }

  return (
    <SettingsFormSection
      headingId="security-rate-limits-heading"
      title={text('rateLimitTitle')}
      description={text('rateLimitDescription')}
      noValidate
      onSubmit={submit}
      actions={
        <>
          <ListRefreshButton
            label={text('reload')}
            onClick={state.refresh}
            refreshing={state.resource.loading}
            disabled={pending}
          />
          <Button
            ref={save}
            type="submit"
            disabled={
              blocked ||
              showRecovery ||
              !!action ||
              (nextLimit === policy?.limit && operation === 'keep')
            }
          >
            {text('rateLimitSave')}
          </Button>
        </>
      }
    >
      {state.resource.loading &&
        (state.current ? (
          <LoadingStatus>{text('loading')}</LoadingStatus>
        ) : (
          <SettingsValueSkeleton label={text('loading')} count={3} />
        ))}
      {state.scope.denied && <Alert variant="destructive">{text('forbidden')}</Alert>}
      {state.resource.error && <Alert variant="destructive">{text('loadFailed')}</Alert>}
      {(state.changed || state.uncertain) && (
        <>
          <Alert variant="destructive">
            {text(state.uncertain ? 'unverified' : 'changedDraft')}
          </Alert>
          <Button
            type="button"
            variant="outline"
            onClick={state.resetSaved}
            disabled={!state.ready || (state.uncertain && !state.recovered)}
          >
            {text('resetSaved')}
          </Button>
        </>
      )}
      <CommandFeedback message={saved ? text('rateLimitSaved') : null} />
      {policy && (
        <fieldset className="m-0 min-w-0 space-y-3 border-0 p-0" disabled={editorDisabled}>
          <legend className="sr-only">{text('rateLimitTitle')}</legend>
          <div className={recordEditorField}>
            <Label htmlFor="security-rate-action">{text('rateLimitAction')}</Label>
            <CatalogueChoicePicker
              id="security-rate-action"
              locale={locale}
              selected={selected}
              disabled={editorDisabled}
              labels={{
                search: text('rateLimitActionSearch'),
                noMatches: text('rateLimitActionNoMatches'),
                empty: text('loadFailed'),
                unavailable: text('loadFailed'),
              }}
              options={securityRateLimitPolicyKeys.map((key) => {
                const title = text(key);
                return {
                  id: key,
                  title,
                  detail: text('rateLimitWindowShort').replace(
                    '{count}',
                    numbers.number(securityRateLimitPolicies[key].windowMs / 60_000)
                  ),
                  searchText: `${key} ${title.replaceAll('-', ' ')}`,
                };
              })}
              onChange={(key) => {
                if (key === selected) return;
                select(key as Policy['policy']);
                reset();
              }}
            />
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 px-3 py-2.5 text-sm">
            <div>
              <dt className="text-muted-foreground">{text('rateLimitWindow')}</dt>
              <dd className="font-medium tabular-nums">
                {numbers.number(policy.windowMs / 60_000)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{text('rateLimitVersion')}</dt>
              <dd className="font-medium tabular-nums">{numbers.number(policy.version)}</dd>
            </div>
          </dl>
          <div className={recordEditorField}>
            <Label htmlFor="security-rate-value">{text('rateLimitValue')}</Label>
            <div className="flex min-w-0 items-center gap-3">
              <RecordNumberInput
                id="security-rate-value"
                className="w-28 min-w-0"
                locale={locale}
                min={1}
                max={policy.ceiling}
                step={1}
                required
                aria-invalid={(reviewAttempted && !regularValid) || undefined}
                aria-describedby="security-rate-range security-rate-current"
                value={limit ?? String(policy.limit)}
                onChange={(value) => {
                  setDraft({ ...draft, limit: value });
                  setSaved(false);
                }}
              />
              <p
                id="security-rate-current"
                className="min-w-0 border-s ps-3 text-sm text-muted-foreground"
              >
                {text('rateLimitCurrent').replace('{count}', numbers.number(policy.limit))}
              </p>
            </div>
            <p
              id="security-rate-range"
              className={
                reviewAttempted && !regularValid
                  ? 'text-sm text-destructive'
                  : 'text-sm text-muted-foreground'
              }
            >
              {range(1, policy.ceiling)}
            </p>
          </div>
          <div className="space-y-2 rounded-lg border bg-muted/35 p-3">
            {emergency && (
              <div className="space-y-2 rounded-md border bg-card p-3 text-sm">
                <p className="font-semibold">{text('rateLimitSavedRule')}</p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 [overflow-wrap:anywhere] sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {text('rateLimitEmergencyValue')}
                    </dt>
                    <dd>{numbers.number(emergency.limit)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{text('rateLimitOwner')}</dt>
                    <dd>
                      <bdi>{emergency.owner}</bdi>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{text('rateLimitExpiry')}</dt>
                    <dd>
                      <time dateTime={emergency.expiresAt}>
                        {expiryFormatter.format(Date.parse(emergency.expiresAt))}
                      </time>
                      {!emergency.active && ` · ${text('rateLimitExpired')}`}
                    </dd>
                  </div>
                  <div className="col-span-full">
                    <dt className="text-xs text-muted-foreground">
                      {text('rateLimitSavedReason')}
                    </dt>
                    <dd dir="auto">{emergency.reason}</dd>
                  </div>
                </dl>
              </div>
            )}
            <div className={recordEditorField}>
              <Label htmlFor="security-rate-emergency">{text('rateLimitEmergency')}</Label>
              <NativeSelect
                id="security-rate-emergency"
                className="w-full"
                value={operation}
                onChange={(event) => {
                  setDraft({
                    ...draft,
                    operation: event.target.value as EmergencyOperation['operation'],
                  });
                  setReviewAttempted(false);
                  setSaved(false);
                }}
              >
                <option value="keep">{text('rateLimitKeep')}</option>
                <option value="set" disabled={nextLimit <= 1}>
                  {text('rateLimitSet')}
                </option>
                {emergency && <option value="clear">{text('rateLimitClear')}</option>}
              </NativeSelect>
            </div>
            {operation === 'set' && (
              <div className={recordEditorGrid}>
                <div className={recordEditorField}>
                  <Label htmlFor="security-rate-emergency-value">
                    {text('rateLimitEmergencyValue')}
                  </Label>
                  <RecordNumberInput
                    id="security-rate-emergency-value"
                    locale={locale}
                    min={1}
                    max={Number.isFinite(nextLimit) ? nextLimit - 1 : undefined}
                    step={1}
                    required
                    aria-invalid={(reviewAttempted && temporaryInvalid) || undefined}
                    aria-describedby="security-rate-emergency-value-help"
                    value={emergencyLimit}
                    onChange={(value) => setDraft({ ...draft, emergencyLimit: value })}
                  />
                  <p
                    id="security-rate-emergency-value-help"
                    className={
                      reviewAttempted && temporaryInvalid
                        ? 'text-sm text-destructive'
                        : 'text-xs text-muted-foreground'
                    }
                  >
                    {regularValid
                      ? nextLimit > 1
                        ? range(1, nextLimit - 1)
                        : text('rateLimitTemporaryRequiresHigherRegular')
                      : text('rateLimitBelowRegular')}
                  </p>
                </div>
                <div className={recordEditorField}>
                  <Label htmlFor="security-rate-emergency-minutes">
                    {text('rateLimitMinutes')}
                  </Label>
                  <RecordNumberInput
                    id="security-rate-emergency-minutes"
                    locale={locale}
                    min={5}
                    max={1440}
                    step={1}
                    required
                    aria-invalid={(reviewAttempted && durationInvalid) || undefined}
                    aria-describedby="security-rate-emergency-minutes-help"
                    value={minutes}
                    onChange={(value) => setDraft({ ...draft, minutes: value })}
                  />
                  <p
                    id="security-rate-emergency-minutes-help"
                    className={
                      reviewAttempted && durationInvalid
                        ? 'text-sm text-destructive'
                        : 'text-xs text-muted-foreground'
                    }
                  >
                    {range(5, 1440)}
                  </p>
                </div>
              </div>
            )}
            {validLimits &&
              (operation !== 'keep' ||
                (storedTemporary !== null && nextLimit !== policy.limit)) && (
                <div className="space-y-1 rounded-lg border bg-card px-3 py-2 text-sm">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>{text('rateLimitEffectiveAfterSave')}</span>
                    <bdi className="font-semibold tabular-nums">
                      {numbers.number(
                        effectiveRequestCap({ regular: nextLimit, temporary: proposedTemporary })
                      )}
                    </bdi>
                  </p>
                  {proposedTemporary !== null && (
                    <p className="text-xs text-muted-foreground">
                      {text('rateLimitAfterExpiry').replace('{count}', numbers.number(nextLimit))}
                    </p>
                  )}
                </div>
              )}
            {operation !== 'keep' && (
              <div className={recordEditorField}>
                <Label htmlFor="security-rate-reason">{text('rateLimitReason')}</Label>
                <Textarea
                  id="security-rate-reason"
                  required
                  minLength={minReasonLength}
                  dir="auto"
                  rows={2}
                  className="min-h-14 max-h-36 resize-y bg-card"
                  aria-invalid={showReasonError || undefined}
                  aria-describedby="security-rate-reason-help"
                  value={reason}
                  onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
                />
                <RecordNoteHelp
                  id="security-rate-reason-help"
                  locale={locale}
                  length={message.length}
                  maxLength={maxReasonLength}
                  invalid={showReasonError}
                >
                  {reasonTooLong
                    ? text('rateLimitReasonMaximum').replace(
                        '{count}',
                        numbers.number(maxReasonLength)
                      )
                    : `${text(operation === 'clear' ? 'rateLimitClearReasonHelp' : 'rateLimitSetReasonHelp')} ${text('rateLimitReasonMinimum').replace('{count}', numbers.number(minReasonLength))}`}
                </RecordNoteHelp>
              </div>
            )}
          </div>
        </fieldset>
      )}
      {policy && (
        <Button
          ref={recoveryToggle}
          type="button"
          variant="outline"
          className="mt-4"
          aria-expanded={showRecovery}
          aria-controls={showRecovery && !blocked ? 'security-rate-limit-recovery' : undefined}
          disabled={blocked || !!action}
          onClick={() => setShowRecovery((open) => !open)}
        >
          {text('rateRecoveryHistory')}
        </Button>
      )}
      {showRecovery && !blocked && policy && (
        <div id="security-rate-limit-recovery">
          <Suspense fallback={<LoadingStatus>{text('loading')}</LoadingStatus>}>
            <SecurityRateLimitRecovery
              key={`${selected}:${policy.version}`}
              policy={selected}
              version={policy.version}
              ceiling={policy.ceiling}
              savedCaps={{ regular: policy.limit, temporary: storedTemporary }}
              windowMinutes={policy.windowMs / 60_000}
              scope={state.scope}
              toggle={recoveryToggle}
              onDenied={state.denyCommand}
              onUnconfirmed={() => {
                setShowRecovery(false);
                state.unconfirmed();
              }}
              onActivated={(raw, expected) => {
                if (
                  !state.current ||
                  state.scope.denied ||
                  !record(raw) ||
                  raw.draftId !== expected.id ||
                  !validPolicy(raw.current) ||
                  raw.current.policy !== selected ||
                  raw.current.version !== expected.baseVersion + 1 ||
                  raw.current.limit !== expected.limit ||
                  !sameEmergency(policy.emergency, raw.current.emergency)
                )
                  return false;
                const current = raw.current;
                if (
                  !state.accept({
                    policies: state.current.policies.map((row) =>
                      row.policy === selected ? current : row
                    ),
                  })
                )
                  return false;
                setSaved(true);
                state.resource.retry();
                return true;
              }}
            />
          </Suspense>
        </div>
      )}
      {action && (
        <TeamActionDialog
          action={action}
          focusSummary
          finalFocus={save}
          onClose={withdraw}
          onDenied={state.denyCommand}
          onPendingChange={setPending}
          onUnconfirmed={state.unconfirmed}
          confirmationDisabled={blocked}
          summary={
            <SecurityRateLimitReview
              policy={action.body.policy}
              saved={action.stored}
              proposed={action.proposed}
              windowMinutes={action.windowMinutes}
              details={
                action.body.emergency.operation === 'keep'
                  ? []
                  : [
                      {
                        label: text('rateLimitEmergency'),
                        proposed: text(
                          action.body.emergency.operation === 'set'
                            ? 'rateLimitSet'
                            : 'rateLimitClear'
                        ),
                      },
                      {
                        label: text('rateLimitEmergencyValue'),
                        ...(action.previousEmergency !== null && {
                          saved: numbers.number(action.previousEmergency),
                        }),
                        proposed:
                          action.body.emergency.operation === 'set'
                            ? numbers.number(action.body.emergency.limit)
                            : text('rateLimitNoTemporary'),
                      },
                      ...(action.body.emergency.operation === 'set'
                        ? [
                            {
                              label: text('rateLimitMinutes'),
                              proposed: numbers.number(action.body.emergency.minutes),
                            },
                          ]
                        : []),
                      { label: text('rateLimitReason'), proposed: action.body.emergency.reason },
                    ]
              }
            />
          }
          onSuccess={async (raw) => {
            if (captured.current !== action || state.scope.denied || !state.current || !policy)
              return;
            const change = action.body;
            if (
              !validPolicy(raw) ||
              raw.policy !== change.policy ||
              raw.limit !== change.limit ||
              raw.version !== change.expectedVersion + 1 ||
              (change.emergency.operation === 'keep' &&
                !sameEmergency(policy.emergency, raw.emergency)) ||
              (change.emergency.operation === 'clear' && raw.emergency !== null) ||
              (change.emergency.operation === 'set' &&
                (!raw.emergency?.active ||
                  raw.emergency.limit !== change.emergency.limit ||
                  raw.emergency.reason !== change.emergency.reason))
            ) {
              throw new Error('Unconfirmed rate-limit configuration');
            }
            if (
              !state.accept({
                policies: state.current.policies.map((row) =>
                  row.policy === raw.policy ? raw : row
                ),
              })
            )
              throw new Error('Obsolete rate-limit receipt');
            withdraw();
            setSaved(true);
            state.resource.retry();
          }}
        />
      )}
    </SettingsFormSection>
  );
}
