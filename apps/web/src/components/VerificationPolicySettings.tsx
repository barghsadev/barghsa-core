import { CatalogueDraftRecovery, SettingsValueSkeleton } from './CatalogueEditorFeedback.js';
import { CommandFeedback } from './CommandFeedback.js';
import { useCallback, useRef, useState } from 'react';
import { LoadingStatus, Alert, Button, Input, Label } from '@barghsa/ui';
import { RecordListSkeleton } from './RecordListSkeleton.js';
import {
  DEFAULT_VERIFICATION_POLICY,
  VERIFICATION_DOCUMENT_TYPES,
  VERIFICATION_PROFILE_TYPES,
  isVerificationPolicyView,
  isVerificationPolicy,
  verificationPolicyBasis,
  type VerificationPolicy,
  type VerificationPolicyView,
} from '@barghsa/shared/verification';
import { verificationConfigText as copy } from '@barghsa/i18n/verification-config';
import { useLocale } from '../hooks/useLocale.js';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot.js';
import { useCatalogueResource } from '../hooks/useCatalogueResource.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { CONFIG_AUDIT_ID } from '@barghsa/shared/admin';
import { boundedCatalogueInteger } from '../lib/catalogue-form.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { ConfigPreviewCard } from './ConfigPreviewCard.js';
import { RecordEditorDisclosure, recordEditorGrid } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';

const path = '/api/admin/config/profile-verification-policy';
type Revision = { id: string; version: number; policy: VerificationPolicy };
type History = { items: Revision[]; nextBeforeVersion: number | null };
type PolicyCommand = { expectedVersion: number } & (
  | { action: 'draft' | 'activate'; policy: VerificationPolicy }
  | { action: 'restore'; sourceId: string }
);
type Review = TeamAction & {
  body: PolicyCommand;
  policy: VerificationPolicy;
  baseline: VerificationPolicy;
  baselineLabel: 'policyActiveReview' | 'policyDraftReview';
};
const historyVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
function isHistory(value: unknown): value is History {
  if (!value || typeof value !== 'object') return false;
  const { items, nextBeforeVersion } = value as Partial<History>;
  return (
    Array.isArray(items) &&
    items.length <= 20 &&
    items.every(
      (entry: Revision) =>
        entry &&
        typeof entry.id === 'string' &&
        CONFIG_AUDIT_ID.test(entry.id) &&
        historyVersion(entry.version) &&
        isVerificationPolicy(entry.policy)
    ) &&
    (nextBeforeVersion === null || historyVersion(nextBeforeVersion))
  );
}
const basis = (value: VerificationPolicyView) =>
  JSON.stringify([
    value.version,
    verificationPolicyBasis(value.active),
    value.draft && verificationPolicyBasis(value.draft),
  ]);
function parseExpiryDays(raw: string) {
  const value = raw.trim();
  return value === '' ? null : (boundedCatalogueInteger(value, 1, 3650) ?? undefined);
}
const savedPolicy = (view: VerificationPolicyView) => view.draft ?? view.active;

export function VerificationPolicySettings({ onReadDenied }: { onReadDenied?: () => void }) {
  const locale = useLocale(),
    text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
  const numbers = useNumberFormatting(locale);
  const [draft, setDraft] = useState<VerificationPolicy>(
    structuredClone(DEFAULT_VERIFICATION_POLICY)
  );
  const [expiry, setExpiry] = useState({ INDIVIDUAL: '', LEGAL: '' });
  const [showExpiryErrors, setShowExpiryErrors] = useState(false),
    [saved, setSaved] = useState(false);
  const [action, setAction] = useState<Review | null>(null),
    [pending, setPending] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [beforeVersion, setBeforeVersion] = useState<number | null>(null);
  const draftBase = useRef<VerificationPolicy>(DEFAULT_VERIFICATION_POLICY);
  const epoch = useRef(0),
    capturedEpoch = useRef(0),
    actionRef = useRef(action);
  const expiryInputs = useRef<Partial<Record<'INDIVIDUAL' | 'LEGAL', HTMLInputElement>>>({});
  actionRef.current = action;
  const withdraw = useCallback(() => {
    epoch.current++;
    setAction(null);
    setPending(false);
  }, []);
  const reset = useCallback((view: VerificationPolicyView | null) => {
    const policy = view ? savedPolicy(view) : structuredClone(DEFAULT_VERIFICATION_POLICY);
    draftBase.current = policy;
    setDraft(policy);
    setExpiry({
      INDIVIDUAL: String(policy.INDIVIDUAL.expiryDays ?? ''),
      LEGAL: String(policy.LEGAL.expiryDays ?? ''),
    });
    setShowExpiryErrors(false);
    setSaved(false);
  }, []);
  const state = useSettingsSnapshot(
    path,
    isVerificationPolicyView,
    basis,
    reset,
    withdraw,
    onReadDenied
  );
  const blocked = !state.ready || state.changed || state.uncertain;
  const busy = pending || !!action;
  const { deny } = state.scope;
  const denyHistory = useCallback(
    (status?: 401 | 403) => {
      deny(status);
      onReadDenied?.();
    },
    [deny, onReadDenied]
  );
  const history = useCatalogueResource(
    { ...state.scope, deny: denyHistory },
    showHistory
      ? `${path}/history${beforeVersion === null ? '' : `?beforeVersion=${beforeVersion}`}`
      : null,
    isHistory
  );
  const currentVersion = state.current?.version ?? 0;
  const olderPage = history.data?.nextBeforeVersion ?? null;
  const expiryDays = {
    INDIVIDUAL: parseExpiryDays(expiry.INDIVIDUAL),
    LEGAL: parseExpiryDays(expiry.LEGAL),
  };
  const proposed =
    expiryDays.INDIVIDUAL === undefined || expiryDays.LEGAL === undefined
      ? null
      : {
          ...draft,
          INDIVIDUAL: { ...draft.INDIVIDUAL, expiryDays: expiryDays.INDIVIDUAL },
          LEGAL: { ...draft.LEGAL, expiryDays: expiryDays.LEGAL },
        };
  const base = draftBase.current;
  const hasEdits = !proposed || verificationPolicyBasis(proposed) !== verificationPolicyBasis(base);
  const recoveringDraft = state.changed && !state.uncertain && hasEdits;
  const comparingDraft = recoveringDraft && state.ready && !busy;
  function keepDraft() {
    state.keepDraft((view) => {
      const current = savedPolicy(view);
      const keep = <Value,>(before: Value, edited: Value, saved: Value) =>
        before === edited ? saved : edited;
      const nextPolicy: VerificationPolicy = {
        ...current,
        autoVerifyStaff: keep(base.autoVerifyStaff, draft.autoVerifyStaff, current.autoVerifyStaff),
        allowManualOverride: keep(
          base.allowManualOverride,
          draft.allowManualOverride,
          current.allowManualOverride
        ),
      };
      const nextExpiry = { ...expiry };
      for (const type of VERIFICATION_PROFILE_TYPES) {
        const before = base[type];
        const edited = draft[type];
        const saved = current[type];
        nextPolicy[type] = {
          ...saved,
          required: keep(before.required, edited.required, saved.required),
          documents: VERIFICATION_DOCUMENT_TYPES.filter((doc) =>
            keep(
              before.documents.includes(doc),
              edited.documents.includes(doc),
              saved.documents.includes(doc)
            )
          ),
        };
        if (expiryDays[type] === before.expiryDays) {
          nextExpiry[type] = String(saved.expiryDays ?? '');
        }
      }
      reset(view);
      setDraft(nextPolicy);
      setExpiry(nextExpiry);
    });
  }
  function prepare(command: 'draft' | 'activate' | Revision) {
    if (blocked || busy || !state.current) return;
    const kind = typeof command === 'string' ? command : 'restore';
    const policy = typeof command === 'string' ? proposed : command.policy;
    if (!policy) {
      setShowExpiryErrors(true);
      const invalidType = VERIFICATION_PROFILE_TYPES.find((type) => expiryDays[type] === undefined);
      if (invalidType) expiryInputs.current[invalidType]?.focus();
      return;
    }
    if (
      kind === 'activate' &&
      (!state.current.draft ||
        verificationPolicyBasis(policy) !== verificationPolicyBasis(state.current.draft))
    )
      return;
    setShowExpiryErrors(false);
    setSaved(false);
    capturedEpoch.current = epoch.current;
    const expectedVersion = state.current.version;
    const savedDraft = kind === 'activate' ? null : state.current.draft;
    setAction({
      path,
      method: 'PUT',
      requiresPassword: kind === 'activate',
      title: text(kind === 'restore' ? 'policyRestore' : kind === 'activate' ? 'activate' : 'save'),
      description: text(
        kind === 'restore'
          ? 'policyRestoreReview'
          : kind === 'activate'
            ? 'policyActivateNotice'
            : 'policyDraftNotice'
      ),
      body:
        typeof command === 'string'
          ? { action: command, policy, expectedVersion }
          : { action: 'restore', sourceId: command.id, expectedVersion },
      policy,
      baseline: savedDraft ?? state.current.active,
      baselineLabel: savedDraft ? 'policyDraftReview' : 'policyActiveReview',
      forbiddenMessage: text('forbidden'),
      conflictMessage: text('conflict'),
    });
  }
  function edit(value: VerificationPolicy) {
    setDraft(value);
    setSaved(false);
  }
  const enabledLabel = (value: boolean) => text(value ? 'yes' : 'no');
  const expiryLabel = (days: number | null) =>
    days === null
      ? text('noExpiry')
      : text('days').replace('{days}', numbers.number(days, { useGrouping: false }));
  const documentsLabel = (documents: VerificationPolicy['INDIVIDUAL']['documents']) =>
    VERIFICATION_DOCUMENT_TYPES.filter((doc) => documents.includes(doc))
      .map((doc) => text(doc))
      .join(' · ') || text('noDocuments');
  const summary = (policy: VerificationPolicy) => (
    <div className="space-y-3">
      {VERIFICATION_PROFILE_TYPES.map((type) => (
        <div key={type}>
          <p className="font-medium">
            {text(type)}: {enabledLabel(policy[type].required)}
          </p>
          <p>{documentsLabel(policy[type].documents)}</p>
          <p>{expiryLabel(policy[type].expiryDays)}</p>
        </div>
      ))}
      <p>
        {text('policyStaff')}: {enabledLabel(policy.autoVerifyStaff)}
      </p>
      <p>
        {text('policyOverride')}: {enabledLabel(policy.allowManualOverride)}
      </p>
    </div>
  );
  const changes = action
    ? [
        ...VERIFICATION_PROFILE_TYPES.map((type) => {
          const before = action.baseline[type],
            after = action.policy[type];
          return {
            group: text(type),
            rows: [
              [text('policyRequired'), enabledLabel(before.required), enabledLabel(after.required)],
              [
                text('policyDocuments'),
                documentsLabel(before.documents),
                documentsLabel(after.documents),
              ],
              [text('policyExpiry'), expiryLabel(before.expiryDays), expiryLabel(after.expiryDays)],
            ],
          };
        }),
        {
          group: text('policyStaffSettings'),
          rows: [
            [
              text('policyStaff'),
              enabledLabel(action.baseline.autoVerifyStaff),
              enabledLabel(action.policy.autoVerifyStaff),
            ],
            [
              text('policyOverride'),
              enabledLabel(action.baseline.allowManualOverride),
              enabledLabel(action.policy.allowManualOverride),
            ],
          ],
        },
      ]
        .map(({ group, rows }) => ({
          group,
          rows: rows.filter(([, before, after]) => before !== after),
        }))
        .filter(({ rows }) => rows.length > 0)
    : [];
  const matchesDraft =
    !!proposed &&
    !!state.current?.draft &&
    verificationPolicyBasis(proposed) === verificationPolicyBasis(state.current.draft);
  const needsReset = (state.changed || state.uncertain) && !recoveringDraft;
  const compareLabel = text(
    recoveringDraft && state.current?.draft ? 'policyCompareSaved' : 'policyCompare'
  );
  const comparison = state.current && proposed && (
    <RecordEditorDisclosure label={compareLabel}>
      <ConfigPreviewCard
        title={compareLabel}
        hideTitle
        current={summary(recoveringDraft ? savedPolicy(state.current) : state.current.active)}
        {...(recoveringDraft
          ? {
              currentLabel: text(state.current.draft ? 'policyDraftReview' : 'policyActiveReview'),
              draftLabel: text('policyProposedReview'),
            }
          : {})}
        draft={summary(proposed)}
      />
    </RecordEditorDisclosure>
  );
  return (
    <section
      className="space-y-4"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      aria-label={text('policyTitle')}
    >
      <h2 className="text-xl font-semibold">{text('policyTitle')}</h2>
      <p className="text-sm text-muted-foreground">{text('policyWarning')}</p>
      {state.resource.loading &&
        (state.current ? (
          <LoadingStatus>{text('loading')}</LoadingStatus>
        ) : (
          <SettingsValueSkeleton label={text('loading')} count={2} />
        ))}
      {state.resource.error && <Alert variant="destructive">{text('loadFailed')}</Alert>}
      {state.scope.denied && <Alert variant="destructive">{text('forbidden')}</Alert>}
      <CommandFeedback message={saved ? text('policySaved') : null} />
      {needsReset && (
        <Alert variant="destructive">{text(state.uncertain ? 'unverified' : 'changedDraft')}</Alert>
      )}
      {needsReset && (
        <Button
          type="button"
          disabled={busy || !state.ready || (state.uncertain && !state.recovered)}
          onClick={state.resetSaved}
        >
          {text('resetSaved')}
        </Button>
      )}
      {state.current && !state.scope.denied && (
        <form
          noValidate
          aria-label={text('policyTitle')}
          onFocus={keepRecordFieldVisible}
          onSubmit={(event) => {
            event.preventDefault();
            prepare('draft');
          }}
          className={recordEditorFormSurface}
        >
          <CatalogueDraftRecovery
            locale={locale}
            stale={recoveringDraft}
            draftRecoveryDisabled={!comparingDraft}
            keepDraft={keepDraft}
            resetToCurrent={state.resetSaved}
          />
          {recoveringDraft && comparison}
          <fieldset
            disabled={(blocked || busy) && !comparingDraft}
            className="m-0 min-w-0 space-y-3 border-0 px-4 py-4 sm:px-6"
          >
            <div className={`${recordEditorGrid} gap-y-3`}>
              {VERIFICATION_PROFILE_TYPES.map((type) => {
                const invalid = showExpiryErrors && expiryDays[type] === undefined;
                const expiryHintId = `verification-expiry-${type}-help`;
                return (
                  <fieldset
                    key={type}
                    className="m-0 min-w-0 space-y-2 rounded-lg border bg-muted/30 px-3 pb-3"
                  >
                    <legend className="px-1 text-sm font-semibold">{text(type)}</legend>
                    <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        disabled={comparingDraft}
                        checked={draft[type].required}
                        onChange={(e) =>
                          edit({ ...draft, [type]: { ...draft[type], required: e.target.checked } })
                        }
                      />
                      {text('policyRequired')}
                    </label>
                    <fieldset className="m-0 min-w-0 space-y-1 border-0 p-0">
                      <legend className="text-sm font-medium">{text('policyDocuments')}</legend>
                      {VERIFICATION_DOCUMENT_TYPES.map((doc) => (
                        <label
                          key={doc}
                          className="touch-label flex cursor-pointer items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            disabled={comparingDraft}
                            checked={draft[type].documents.includes(doc)}
                            onChange={(e) =>
                              edit({
                                ...draft,
                                [type]: {
                                  ...draft[type],
                                  documents: e.target.checked
                                    ? [...draft[type].documents, doc]
                                    : draft[type].documents.filter((value) => value !== doc),
                                },
                              })
                            }
                          />
                          {text(doc)}
                        </label>
                      ))}
                    </fieldset>
                    <Label htmlFor={`verification-expiry-${type}`}>{text('policyExpiry')}</Label>
                    <Input
                      ref={(node) => {
                        if (node) expiryInputs.current[type] = node;
                        else delete expiryInputs.current[type];
                      }}
                      id={`verification-expiry-${type}`}
                      className="max-w-32"
                      inputMode="numeric"
                      dir="ltr"
                      readOnly={comparingDraft}
                      value={expiry[type]}
                      onChange={(e) => {
                        setExpiry({ ...expiry, [type]: e.target.value });
                        setSaved(false);
                      }}
                      aria-describedby={expiryHintId}
                      aria-invalid={invalid || undefined}
                    />
                    <p
                      id={expiryHintId}
                      role={invalid ? 'alert' : undefined}
                      className={`text-xs ${invalid ? 'text-destructive' : 'text-muted-foreground'}`}
                    >
                      {text(invalid ? 'policyInvalidExpiry' : 'policyExpiryHelp')}
                    </p>
                  </fieldset>
                );
              })}
            </div>
            <p className="text-sm text-muted-foreground">{text('policyExpiryEffect')}</p>
            <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={comparingDraft}
                checked={draft.autoVerifyStaff}
                onChange={(e) => edit({ ...draft, autoVerifyStaff: e.target.checked })}
              />
              {text('policyStaff')}
            </label>
            <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={comparingDraft}
                checked={draft.allowManualOverride}
                onChange={(e) => edit({ ...draft, allowManualOverride: e.target.checked })}
              />
              {text('policyOverride')}
            </label>
            <p className="text-sm">{text('policyOverrideHelp')}</p>
          </fieldset>
          {!recoveringDraft && comparison}
          <StickyRecordEditorActions>
            <Button
              type="button"
              variant="outline"
              disabled={blocked || busy || !matchesDraft}
              onClick={() => prepare('activate')}
            >
              {text('activate')}
            </Button>
            <Button type="submit" disabled={blocked || busy}>
              {text('save')}
            </Button>
          </StickyRecordEditorActions>
        </form>
      )}
      {state.current && !state.scope.denied && (
        <Button
          type="button"
          variant="outline"
          aria-expanded={showHistory}
          disabled={busy}
          onClick={() => {
            setShowHistory(!showHistory);
            setBeforeVersion(null);
          }}
        >
          {text('policyHistory')}
        </Button>
      )}
      {showHistory && state.current && !state.scope.denied && (
        <section aria-label={text('policyHistory')} className="space-y-3 border-t pt-4">
          {history.loading && (
            <RecordListSkeleton label={text('loading')} view="card" headings={[]} />
          )}
          {history.error && <Alert variant="destructive">{text('loadFailed')}</Alert>}
          {history.error && (
            <Button type="button" variant="outline" onClick={history.retry}>
              {text('policyReload')}
            </Button>
          )}
          {!history.loading && !history.error && history.data && (
            <>
              {history.data.items.length === 0 && <p>{text('policyHistoryEmpty')}</p>}
              {history.data.items.length > 0 && (
                <ul className="divide-y">
                  {history.data.items.map((revision) => (
                    <li
                      key={revision.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2"
                    >
                      <span>
                        {text('rateRecoveryVersion').replace(
                          '{version}',
                          numbers.number(revision.version, { useGrouping: false })
                        )}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={blocked || busy || revision.version > currentVersion}
                        onClick={() => prepare(revision)}
                      >
                        {text('policyRestore')}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {beforeVersion !== null && (
                <Button type="button" variant="ghost" onClick={() => setBeforeVersion(null)}>
                  {text('rateRecoveryLatest')}
                </Button>
              )}
              {olderPage !== null && (
                <Button type="button" variant="ghost" onClick={() => setBeforeVersion(olderPage)}>
                  {text('rateRecoveryOlder')}
                </Button>
              )}
            </>
          )}
        </section>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={pending || state.resource.loading}
        onClick={() => {
          withdraw();
          state.refresh();
        }}
      >
        {text('policyReload')}
      </Button>
      {action && (
        <TeamActionDialog
          action={action}
          focusSummary
          summary={
            changes.length ? (
              <div className="space-y-3">
                <div className="space-y-3 rounded-lg border bg-muted/25 p-3 text-sm">
                  <div
                    aria-hidden="true"
                    className="grid grid-cols-2 gap-3 border-b pb-2 text-xs text-muted-foreground"
                  >
                    <span>{text(action.baselineLabel)}</span>
                    <span>{text('policyProposedReview')}</span>
                  </div>
                  {changes.map(({ group, rows }) => (
                    <section key={group} className="space-y-1.5">
                      <h3 className="font-semibold">{group}</h3>
                      <dl className="divide-y">
                        {rows.map(([field, before, after]) => (
                          <div key={field} className="space-y-1 py-1.5">
                            <dt className="text-xs text-muted-foreground">{field}</dt>
                            <dd className="grid grid-cols-2 gap-3 wrap-anywhere">
                              <span>
                                <span className="sr-only">{text(action.baselineLabel)}: </span>
                                <span>{before}</span>
                              </span>
                              <span className="font-medium">
                                <span className="sr-only">{text('policyProposedReview')}: </span>
                                <span>{after}</span>
                              </span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  ))}
                </div>
                {action.body.action === 'activate' &&
                  VERIFICATION_PROFILE_TYPES.some(
                    (type) => action.policy[type].expiryDays !== action.baseline[type].expiryDays
                  ) && (
                    <p className="text-xs text-muted-foreground">{text('policyExpiryEffect')}</p>
                  )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{text('policyNoChanges')}</p>
            )
          }
          onClose={withdraw}
          onDenied={state.denyCommand}
          onPendingChange={setPending}
          onUnconfirmed={state.unconfirmed}
          confirmationDisabled={blocked}
          onSuccess={async (result) => {
            if (
              capturedEpoch.current !== epoch.current ||
              actionRef.current !== action ||
              state.scope.denied
            )
              return;
            const { body, policy } = action;
            if (
              !isVerificationPolicyView(result) ||
              result.version !== body.expectedVersion + 1 ||
              (body.action !== 'activate'
                ? !result.draft ||
                  verificationPolicyBasis(result.draft) !== verificationPolicyBasis(policy) ||
                  verificationPolicyBasis(result.active) !==
                    verificationPolicyBasis(state.current!.active)
                : result.draft !== null ||
                  verificationPolicyBasis(result.active) !== verificationPolicyBasis(policy))
            ) {
              state.unconfirmed();
              throw new Error('Unconfirmed verification policy');
            }
            if (!state.accept(result)) return;
            if (body.action === 'activate' && showHistory) history.retry();
            setSaved(true);
            withdraw();
          }}
        />
      )}
    </section>
  );
}
