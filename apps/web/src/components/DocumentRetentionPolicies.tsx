import { CommandFeedback } from './CommandFeedback.js';
import { useOwnedDocumentRead } from '../hooks/useOwnedDocumentRead.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Field,
  FieldLabel,
  NativeSelect,
  buttonVariants,
} from '@barghsa/ui';
import { documentRetentionText } from '@barghsa/i18n/document-retention';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { DocumentRequestError } from '../lib/documents.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { DocumentGovernanceNote, documentGovernanceNoteLimit } from './DocumentGovernanceNote.js';
import {
  RecordEditorActions,
  RecordEditorSection,
  recordEditorSurface,
} from './RecordEditorLayout.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from './StickyRecordEditorActions.js';
import { parseRecordNumber } from '../lib/record-number.js';
import { RecordNumberInput } from './RecordNumberInput.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

type Policy = {
  id: string;
  businessRecordType: string;
  retentionYears: number;
  legalHold: boolean;
  approvalNote: string;
  effectiveDate: string;
};
type PoliciesResponse = { canManage: boolean; policies: Policy[] };
type PolicyChange = TeamAction & {
  kind: string;
  previous: Pick<Policy, 'id' | 'retentionYears' | 'legalHold'> | undefined;
  body: Pick<Policy, 'retentionYears' | 'legalHold' | 'approvalNote'>;
};
type PolicyDraft = {
  base: Policy | undefined;
  years: string;
  held: boolean;
  note: string;
};
export const retentionKinds = [
  'contract',
  'invoice',
  'payment',
  'refund',
  'signed_document',
  'order',
  'solar_request',
  'standalone',
] as const;

function retentionPolicyHelp(kind: string) {
  if (kind === 'standalone') return 'retentionStandaloneHelp';
  if (kind === 'solar_request') return 'retentionSolarHelp';
  return ['contract', 'invoice', 'order'].includes(kind)
    ? 'retentionPermanentHelp'
    : 'retentionNoDeadlineHelp';
}

function validPolicy(value: unknown): value is Policy {
  if (!value || typeof value !== 'object') return false;
  const policy = value as Policy;
  return (
    typeof policy.id === 'string' &&
    !!policy.id.trim() &&
    retentionKinds.some((kind) => kind === policy.businessRecordType) &&
    Number.isInteger(policy.retentionYears) &&
    policy.retentionYears >= 1 &&
    policy.retentionYears <= 100 &&
    typeof policy.legalHold === 'boolean' &&
    typeof policy.approvalNote === 'string' &&
    typeof policy.effectiveDate === 'string' &&
    Number.isFinite(Date.parse(policy.effectiveDate))
  );
}

type Location = { recordId?: string | undefined; search: Record<string, unknown> };

export function DocumentRetentionPolicies({ location }: { location?: Location } = {}) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return (
    <OwnedDocumentRetentionPolicies
      key={JSON.stringify([actor, revision, location?.recordId])}
      location={location}
    />
  );
}
function OwnedDocumentRetentionPolicies({ location }: { location?: Location | undefined }) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const readDocument = useOwnedDocumentRead(
    actor,
    revision,
    true,
    undefined,
    'DocumentRetentionPolicies'
  );
  const locale = useLocale();
  const word = (key: string) => documentRetentionText(key, locale);
  const time = useAccountTime();
  const numbers = useNumberFormatting(locale);
  const yearsInput = useRef<HTMLInputElement>(null);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<PoliciesResponse | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [reload, setReload] = useState(0);
  const [kind, setKind] = useState(location?.recordId ?? 'contract');
  const [draft, setDraft] = useState<PolicyDraft | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saved, setSaved] = useState(false);
  const [action, setAction] = useState<PolicyChange | null>(null);
  const current = data?.policies.find((item) => item.businessRecordType === kind);
  const hasDraft =
    draft !== null &&
    (parseRecordNumber(draft.years) !== (draft.base?.retentionYears ?? 10) ||
      draft.held !== (draft.base?.legalHold ?? false) ||
      !!draft.note.trim());
  const versionChanged =
    draft !== null &&
    (draft.base?.id !== current?.id ||
      draft.base?.retentionYears !== current?.retentionYears ||
      draft.base?.legalHold !== current?.legalHold);
  const needsLatestReview = hasDraft && versionChanged;
  const editor =
    draft && (!versionChanged || hasDraft)
      ? draft
      : {
          base: current,
          years: String(current?.retentionYears ?? 10),
          held: current?.legalHold ?? false,
          note: '',
        };
  const { years: yearsDraft, held, note } = editor;
  const years = parseRecordNumber(yearsDraft);
  const validYears = Number.isInteger(years) && years >= 1 && years <= 100;
  const noteLength = note.trim().length;
  const validNote = noteLength >= 3 && noteLength <= documentGovernanceNoteLimit;
  const directory = location && !location.recordId;
  const editing = !!location?.recordId;
  const EditorActions = editing ? StickyRecordEditorActions : RecordEditorActions;
  const Wrapper = location ? 'section' : 'details';
  const duration = (years: number) =>
    word('retentionDuration').replace('{years}', numbers.number(years));
  const holdStatus = (held: boolean) => word(held ? 'policyHoldOn' : 'policyHoldOff');
  const draftChanged =
    (validYears && years !== current?.retentionYears) || held !== current?.legalHold;
  const reviewLabel = needsLatestReview ? 'reviewLatestRetention' : 'reviewRetention';

  function clearDraft() {
    setDraft(null);
    setAttempted(false);
  }

  function changeDraft(change: Partial<Omit<PolicyDraft, 'base'>>) {
    setDraft({ ...editor, ...change });
    setSaved(false);
  }

  function versionComparison(
    previous: PolicyChange['previous'],
    proposed: { retentionYears: number | null; legalHold: boolean }
  ) {
    return (
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {(
          [
            ['retentionSavedVersion', previous],
            ['retentionSettings', proposed],
          ] as const
        ).map(([key, policy]) => (
          <div key={key} className="min-w-0 rounded-md border bg-muted/25 p-2">
            <dt className="text-xs font-medium text-muted-foreground">{word(key)}</dt>
            <dd className="break-words">
              {policy ? (
                <>
                  {policy.retentionYears !== null && <p>{duration(policy.retentionYears)}</p>}
                  <p className="text-xs text-muted-foreground">{holdStatus(policy.legalHold)}</p>
                </>
              ) : (
                word('noRetentionVersion')
              )}
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void readDocument<PoliciesResponse>('/api/admin/document-retention/policies', {
      signal: controller.signal,
    })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (
          typeof response.canManage !== 'boolean' ||
          !Array.isArray(response.policies) ||
          !response.policies.every(validPolicy)
        )
          throw new Error('Invalid retention policy list');
        if (!response.canManage) clearDraft();
        setData(response);
        setError(false);
        setUnconfirmed(false);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          if (failure instanceof DocumentRequestError && [401, 403].includes(failure.status)) {
            clearDraft();
            setData(null);
          }
          setError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload, readDocument]);
  function select(next: string) {
    clearDraft();
    setKind(next);
    setSaved(false);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!data?.canManage || loading || error || unconfirmed || action) return;
    if (!validYears || !validNote) {
      setAttempted(true);
      if (!validYears) yearsInput.current?.focus();
      else noteInput.current?.focus();
      return;
    }
    setAttempted(false);
    setSaved(false);
    setAction({
      kind,
      previous: current,
      title: word('savePolicy'),
      description: word('retentionChangeWarning'),
      path: `/api/admin/document-retention/policies/${kind}`,
      method: 'PUT',
      body: { retentionYears: years, legalHold: held, approvalNote: note.trim() },
      forbiddenMessage: word('denied'),
    });
  }
  return (
    <Wrapper
      className={editing ? 'min-w-0' : 'group rounded-xl border bg-card'}
      aria-label={location ? word('retentionPolicies') : undefined}
    >
      {editing && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => !!data?.canManage && hasDraft}
          saving={() => !!action}
        />
      )}
      {!location && (
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-2.5 font-semibold hover:bg-muted/35 [&::-webkit-details-marker]:hidden">
          {word('retentionPolicies')}
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
      )}
      <div className={editing ? 'space-y-3' : `space-y-3 p-4 ${location ? '' : 'border-t'}`}>
        {!location?.recordId && (
          <p className="text-sm text-muted-foreground">{word('retentionDescription')}</p>
        )}
        {loading && <p role="status">{word('loading')}</p>}
        {error || unconfirmed ? (
          <Alert variant="destructive">
            <AlertDescription>
              {unconfirmed ? confirmationText('unconfirmed', locale) : word('error')}
            </AlertDescription>
            <Button
              variant="outline"
              disabled={loading}
              onClick={() => setReload((value) => value + 1)}
            >
              {unconfirmed ? confirmationText('checkStatus', locale) : word('refresh')}
            </Button>
          </Alert>
        ) : null}
        {directory && data && !error && (
          <ul className="divide-y">
            {retentionKinds.map((kind) => {
              const policy = data.policies.find((entry) => entry.businessRecordType === kind);
              return (
                <li key={kind} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-medium">{word(kind)}</h2>
                    <p className="text-xs text-muted-foreground">
                      {policy
                        ? `${duration(policy.retentionYears)} · ${holdStatus(policy.legalHold)}`
                        : word('noRetentionVersion')}
                    </p>
                  </div>
                  {data.canManage && (
                    <Link
                      to="/admin/documents/$documentId/{-$section}/{-$action}/{-$holdId}"
                      params={{ documentId: 'governance', section: 'retention', action: kind }}
                      search={location.search}
                      className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                        className: 'min-h-10',
                      })}
                      aria-label={word('editRetentionFor').replace('{kind}', word(kind))}
                    >
                      {word(policy ? 'editRetention' : 'setRetention')}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {location?.recordId && <h2 className="font-medium">{word(kind)}</h2>}
        {!location && (
          <Field className="max-w-sm gap-1.5">
            <FieldLabel htmlFor="retention-kind">{word('kind')}</FieldLabel>
            <NativeSelect
              id="retention-kind"
              className="w-full"
              aria-required="true"
              value={kind}
              disabled={unconfirmed || !!action}
              onChange={(event) => select(event.target.value)}
            >
              {retentionKinds.map((option) => (
                <option key={option} value={option}>
                  {word(option)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {!directory && current ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg border bg-muted/25 px-3 py-2.5 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{word('currentRetention')}</dt>
              <dd className="font-medium">
                <bdi>{numbers.number(current.retentionYears)}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{word('policyEffective')}</dt>
              <dd>{time.format(current.effectiveDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{word('legalHolds')}</dt>
              <dd>{holdStatus(current.legalHold)}</dd>
            </div>
          </dl>
        ) : null}
        {location?.recordId && data && !data.canManage && (
          <p className="text-sm text-muted-foreground">{word(retentionPolicyHelp(kind))}</p>
        )}
        {!directory && data?.canManage ? (
          <form
            aria-label={word('retentionSettings')}
            noValidate
            onSubmit={submit}
            onFocus={editing ? keepRecordFieldVisible : undefined}
            className={editing ? recordEditorFormSurface : recordEditorSurface}
          >
            <RecordEditorSection title={word('retentionSettings')}>
              {needsLatestReview && (
                <Alert className="gap-1">
                  <AlertTitle>{word('retentionVersionChanged')}</AlertTitle>
                  <AlertDescription>{word('retentionReviewLatestHelp')}</AlertDescription>
                  <div className="mt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-8 whitespace-normal"
                      disabled={loading || error || unconfirmed || !!action}
                      onClick={() => {
                        clearDraft();
                        yearsInput.current?.focus();
                      }}
                    >
                      {formNavigationText('discardDraft', locale)}
                    </Button>
                  </div>
                </Alert>
              )}
              <p id="retention-duration-help" className="text-sm text-muted-foreground">
                {word(retentionPolicyHelp(kind))}
              </p>
              <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,10rem)_1fr]">
                <Field className="gap-1.5" data-invalid={(attempted && !validYears) || undefined}>
                  <FieldLabel htmlFor="retention-years">{word('retentionYears')}</FieldLabel>
                  <RecordNumberInput
                    id="retention-years"
                    ref={yearsInput}
                    className="max-w-28"
                    locale={locale}
                    min={1}
                    max={100}
                    required
                    aria-required="true"
                    aria-invalid={(attempted && !validYears) || undefined}
                    aria-describedby={
                      attempted && !validYears
                        ? 'retention-years-error retention-duration-help'
                        : 'retention-duration-help'
                    }
                    value={yearsDraft}
                    onChange={(value) => changeDraft({ years: value })}
                  />
                  {attempted && !validYears && (
                    <p id="retention-years-error" role="alert" className="text-sm text-destructive">
                      {word('retentionYearsError')}
                    </p>
                  )}
                </Field>
                <div className="space-y-1 rounded-lg border bg-muted/25 px-3 py-2 sm:mt-5">
                  <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={held}
                      aria-describedby="retention-hold-help"
                      onChange={(event) => changeDraft({ held: event.target.checked })}
                    />
                    {word('policyHold')}
                  </label>
                  <p id="retention-hold-help" className="text-xs text-muted-foreground">
                    {word('policyHoldHelp')}
                  </p>
                </div>
                {(draftChanged || needsLatestReview) && (
                  <section aria-label={word('reviewRetention')} className="sm:col-span-2">
                    {versionComparison(current, {
                      retentionYears: validYears ? years : null,
                      legalHold: held,
                    })}
                  </section>
                )}
                <div className="sm:col-span-2">
                  <DocumentGovernanceNote
                    id="retention-note"
                    inputRef={noteInput}
                    locale={locale}
                    label={word('approvalNote')}
                    example={word('policyExample')}
                    value={note}
                    invalid={attempted && !validNote}
                    onChange={(value) => changeDraft({ note: value })}
                  />
                </div>
              </div>
            </RecordEditorSection>
            <EditorActions
              secondary={
                editing &&
                location && (
                  <Link
                    to="/admin/documents/$documentId/{-$section}/{-$action}/{-$holdId}"
                    params={{ documentId: 'governance', section: 'retention', action: undefined }}
                    search={location.search}
                    className={buttonVariants({ variant: 'ghost' })}
                  >
                    {word('cancel')}
                  </Link>
                )
              }
            >
              <Button type="submit" disabled={loading || error || unconfirmed || !!action}>
                {word(location || needsLatestReview ? reviewLabel : 'savePolicy')}
              </Button>
            </EditorActions>
          </form>
        ) : null}
        <CommandFeedback message={saved ? word('policyUpdated') : null} />
      </div>
      {action ? (
        <TeamActionDialog
          action={action}
          summary={
            (location || needsLatestReview) && (
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <p className="font-medium">{word(action.kind)}</p>
                <p className="text-muted-foreground">{word(retentionPolicyHelp(action.kind))}</p>
                {versionComparison(action.previous, action.body)}
                <div>
                  <p className="text-muted-foreground">{word('approvalNote')}</p>
                  <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                    {action.body.approvalNote}
                  </p>
                </div>
              </div>
            )
          }
          onClose={() => setAction(null)}
          onDenied={() => {
            setAction(null);
            clearDraft();
            setData(null);
            setError(true);
          }}
          onUnconfirmed={() => {
            setAction(null);
            setUnconfirmed(true);
          }}
          onSuccess={async (receipt) => {
            if (
              !validPolicy(receipt) ||
              receipt.id === action.previous?.id ||
              receipt.businessRecordType !== action.kind ||
              receipt.retentionYears !== action.body.retentionYears ||
              receipt.legalHold !== action.body.legalHold ||
              receipt.approvalNote !== action.body.approvalNote
            )
              throw new Error('Retention policy receipt mismatch');
            clearDraft();
            setData(
              (previous) =>
                previous && {
                  ...previous,
                  policies: [
                    ...previous.policies.filter(
                      (policy) => policy.businessRecordType !== action.kind
                    ),
                    receipt,
                  ],
                }
            );
            setSaved(true);
            setReload((value) => value + 1);
          }}
        />
      ) : null}
    </Wrapper>
  );
}
