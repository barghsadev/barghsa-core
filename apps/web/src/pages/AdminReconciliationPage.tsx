import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { useCompactRecords } from '../hooks/useCompactRecords.js';
import { CommandFeedback } from '../components/CommandFeedback.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import {
  RecordCharacterCount,
  RecordEditorActions,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import { RecordSummaryDisclosure } from '../components/RecordSummaryDisclosure.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';
import { OperationalQueueTable } from '../components/OperationalQueueTable.js';
import { RecordDateTimeField } from '../components/RecordDateTimeField.js';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import {
  ClipboardCheckIcon,
  SearchCheckIcon,
  CheckIcon,
  ArchiveIcon,
  ChevronDownIcon,
} from 'lucide-react';
import { QueueEmptyState, statusAlternatives } from '../components/QueueEmptyState.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';
import { t } from '@barghsa/i18n/admin-ui';
import { confirmationText } from '@barghsa/i18n/confirmation';
import {
  LoadingStatus,
  Button,
  buttonVariants,
  ListPage,
  ListRefreshButton,
  NativeSelect,
  DateCell,
  TextCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  StatusBadge,
} from '@barghsa/ui';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { formatRelativeTime } from '../lib/relative-time.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useManualServerRead } from '../hooks/useServerQuery.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { queryKeys } from '../lib/query-keys.js';
import { ServerQueryError } from '../lib/server-query-client.js';
import {
  Form,
  FormTextarea,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormSubmit,
  useFormContext,
  useWatch,
  useZodForm,
} from '@barghsa/ui/form';
import {
  reconciliationApiQuery,
  reconciliationLocalTime,
  reconciliationBounds,
  reconciliationFilterErrors,
  reconciliationNoteErrors,
  reconciliationNoteMaxLength,
  reconciliationAllowed,
  isReconciliationItem,
  matchesReconciliationReceipt,
  reconciliationLinks,
  type ReconciliationItem as Item,
  type ReconciliationVerb,
  type ReconciliationFilterDraft,
  type ReconciliationNoteDraft,
} from '../lib/reconciliation-form.js';
const statuses = ['open', 'investigating', 'resolved', 'closed'];
const severities = ['low', 'medium', 'high', 'critical'];
const pageSize = 25;
const endpoint = '/api/admin/reconciliation/items';
async function reconciliationRead(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, { signal, cache: 'no-store' });
  if (!response.ok) throw new ServerQueryError(response.status);
  return response.json();
}
const readDenied = (error: unknown) =>
  error instanceof ServerQueryError && [401, 403].includes(error.status);

interface ReconciliationProps {
  queries?: ListQueryBinding;
  recordId?: string;
  recordVerb?: 'resolve' | 'close' | undefined;
  recordSearch?: Record<string, unknown>;
}

export default function AdminReconciliationPage(props: ReconciliationProps = {}) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return (
    <OwnedReconciliation
      key={JSON.stringify([actor, revision, props.recordId, props.recordVerb])}
      {...props}
    />
  );
}
function ReconciliationNavigationGuard({ shouldBlock }: { shouldBlock: () => boolean }) {
  useBlocker({ shouldBlockFn: shouldBlock, enableBeforeUnload: shouldBlock });
  return null;
}

function ReconciliationNoteGuidance({ locale, help }: { locale: 'en' | 'fa'; help: string }) {
  const { control } = useFormContext<ReconciliationNoteDraft>();
  const note = useWatch({ control, name: 'note' });
  const length = note.trim().length;
  const overLimit = length > reconciliationNoteMaxLength;
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <span className={`min-w-0 grow basis-48${overLimit ? ' text-destructive' : ''}`}>
        {overLimit ? t('admin.reconciliation.noteOverflow', locale) : help}
      </span>
      <RecordCharacterCount
        length={length}
        maxLength={reconciliationNoteMaxLength}
        locale={locale}
      />
    </span>
  );
}

function OwnedReconciliation({ queries, recordId, recordVerb, recordSearch }: ReconciliationProps) {
  const accountId = useAccountUser();
  const scope = {
    context: 'staff' as const,
    ownerId: accountId ?? 'staff-session',
    accountId,
    revision: useProfileContextRevision(),
  };
  const read = useManualServerRead();
  const time = useAccountTime();
  const detailTrigger = useRef<HTMLElement | null>(null);
  const decisionTrigger = useRef<HTMLElement | null>(null);
  const noteNeedsFocus = useRef(false);
  const invalidNoteNeedsFocus = useRef(false);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const compact = useCompactRecords();
  const locale = useLocale(),
    label = (key: string) => t(`admin.reconciliation.${key}`, locale);
  const numbers = useNumberFormatting(locale);
  const initialFilters = useRef(queries?.query.filters).current;
  const filters = useZodForm<ReconciliationFilterDraft>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema<ReconciliationFilterDraft>(
        {
          status: label('invalidChoice'),
          severity: label('invalidChoice'),
          from: label('invalidDates'),
          before: label('invalidDates'),
        },
        (value) => reconciliationFilterErrors(value, time.timezone, initialFilters)
      );
    },
    {
      defaultValues: {
        status: initialFilters?.status === 'all' ? '' : initialFilters?.status || 'open',
        severity: initialFilters?.severity || '',
        from: '',
        before: '',
      },
      validationUnavailableMessage: label('validationUnavailable'),
    }
  );
  const notes = useZodForm<ReconciliationNoteDraft>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema<ReconciliationNoteDraft>(
        { note: label('invalidNote') },
        reconciliationNoteErrors
      );
    },
    { defaultValues: { note: '' }, validationUnavailableMessage: label('validationUnavailable') }
  );
  const [validating, setValidating] = useState<'filter' | 'note' | null>(null);
  const owned = useRef<'filter' | 'note' | 'command' | 'uncertain' | null>(null);
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [fresh, setFresh] = useState<Item | null>(null);
  const [freshState, setFreshState] = useState<'loading' | 'ready' | 'error'>('ready');
  const [freshRevision, setFreshRevision] = useState(0);
  const refreshOnDismiss = useRef(false);
  const captured = useRef<{
    before: Item;
    verb: ReconciliationVerb;
    note: string;
    generation: number;
  } | null>(null);
  const [query, setQuery] = useState(
      initialFilters ? reconciliationApiQuery(initialFilters) : 'status=open'
    ),
    [localOffset, setOffset] = useState(0),
    [revision, setRevision] = useState(0);
  const offset = queries ? (queries.query.page - 1) * pageSize : localOffset;
  const appliedFilters = new URLSearchParams(query);
  const appliedStatus = appliedFilters.get('status');
  const appliedSeverity = appliedFilters.get('severity');
  const appliedFrom = appliedFilters.get('createdFrom');
  const appliedBefore = appliedFilters.get('createdBefore');
  const filterSummary = [
    { label: label('status'), value: label(appliedStatus ?? 'all') },
    { label: label('severity'), value: appliedSeverity && label(appliedSeverity) },
    { label: label('from'), value: appliedFrom && time.format(appliedFrom) },
    { label: label('before'), value: appliedBefore && time.format(appliedBefore) },
  ].filter(({ value }) => value);
  const filtered = appliedStatus !== 'open' || appliedSeverity || appliedFrom || appliedBefore;
  function changeQueueStatus(value: string) {
    if (owned.current || !accessValid.current) return;
    setSaved(false);
    if (queries) {
      queries.setQuery({ filters: { status: value || 'all' }, page: 1 });
    } else {
      const params = new URLSearchParams(query);
      if (value) params.set('status', value);
      else params.delete('status');
      filters.setValue('status', value);
      clearWork();
      setOffset(0);
      setQuery(params.toString());
    }
  }
  const hydratedZone = useRef<string | null>(null);
  useEffect(() => {
    if (!initialFilters || time.status !== 'ready' || hydratedZone.current === time.timezone)
      return;
    hydratedZone.current = time.timezone;
    filters.setValue(
      'from',
      reconciliationLocalTime(initialFilters.createdFrom || '', time.timezone)
    );
    filters.setValue(
      'before',
      reconciliationLocalTime(initialFilters.createdBefore || '', time.timezone)
    );
  }, [initialFilters, time.status, time.timezone]);
  const [items, setItems] = useState<Item[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false);
  const [canView, setCanView] = useState(false),
    [canResolve, setCanResolve] = useState(false);
  const [selected, setSelected] = useState<Item | null>(null),
    [action, setAction] = useState<TeamAction | null>(null),
    [saved, setSaved] = useState(false);
  const [accessLoading, setAccessLoading] = useState(true),
    [accessError, setAccessError] = useState(false),
    [accessRevision, setAccessRevision] = useState(0),
    [accessVersion, setAccessVersion] = useState(0),
    [acceptedScope, setAcceptedScope] = useState('');
  const accessValid = useRef(false);
  const resolveAllowed = useRef(false);
  const workGeneration = useRef(0);
  const commandGeneration = useRef(0);
  const previousOffset = useRef(offset);
  if (previousOffset.current !== offset) {
    previousOffset.current = offset;
    ++workGeneration.current;
  }
  useEffect(() => {
    clearWork();
    setSaved(false);
  }, [offset]);
  useEffect(() => {
    if (recordId) listHeading.current?.focus({ preventScroll: true });
  }, [recordId]);
  const reviewed = useRef<Item | null>(null);
  const visibleItems = acceptedScope === query ? items : [];
  const locked = validating !== null || !!action || uncertain;
  const { errors: noteErrors, isSubmitting: noteSubmitting, isDirty: noteDirty } = notes.formState;
  const noteError = noteErrors.note;
  useEffect(() => {
    if (locked || noteSubmitting || !noteError || !invalidNoteNeedsFocus.current) return;
    invalidNoteNeedsFocus.current = false;
    notes.setFocus('note');
  }, [locked, noteSubmitting, noteError, notes]);

  function clearWork() {
    ++workGeneration.current;
    reviewed.current = null;
    invalidNoteNeedsFocus.current = false;
    setSelected(null);
    notes.reset({ note: '' });
    setAction(null);
    owned.current = null;
    sending.current = false;
    setPending(false);
    captured.current = null;
    refreshOnDismiss.current = false;
    setUncertain(false);
    setFresh(null);
    setValidating(null);
  }
  function denyAccess() {
    detailTrigger.current = null;
    accessValid.current = false;
    resolveAllowed.current = false;
    setCanView(false);
    setCanResolve(false);
    setItems([]);
    setSaved(false);
    clearWork();
  }
  useEffect(
    () => () => {
      ++workGeneration.current;
    },
    []
  );
  useEffect(() => {
    const controller = new AbortController();
    accessValid.current = false;
    setAccessLoading(true);
    setAccessError(false);
    void (async () => {
      try {
        const path = endpoint + '/access';
        const permission = (await read(
          queryKeys.profiles.authority(scope, path),
          controller.signal,
          (signal) => reconciliationRead(path, signal)
        )) as { canView: boolean; canResolve: boolean };
        if (controller.signal.aborted) return;
        if (typeof permission.canView !== 'boolean' || typeof permission.canResolve !== 'boolean')
          throw new Error('Invalid access');
        if (!permission.canView) {
          denyAccess();
          return;
        }
        accessValid.current = true;
        resolveAllowed.current = permission.canResolve;
        setCanView(true);
        setCanResolve(permission.canResolve);
        if (!permission.canResolve && reviewed.current) clearWork();
        setAccessVersion((v) => v + 1);
      } catch (failure) {
        if (!controller.signal.aborted) {
          if (readDenied(failure)) denyAccess();
          else setAccessError(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setAccessLoading(false);
          setLoading(false);
        }
      }
    })();
    return () => controller.abort();
  }, [accessRevision, read]);
  useEffect(() => {
    if (!canView || !accessValid.current || accessLoading) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    void (async () => {
      try {
        if (recordId) {
          const path = `${endpoint}/${encodeURIComponent(recordId)}`;
          const key = queryKeys.operations.detail(
            scope,
            JSON.stringify([path, accessVersion, revision])
          );
          const row = await read(key, controller.signal, (signal) =>
            reconciliationRead(path, signal)
          );
          if (!isReconciliationItem(row) || row.id !== recordId)
            throw new Error('Invalid reconciliation case');
          if (controller.signal.aborted || !accessValid.current) return;
          if (reviewed.current && JSON.stringify(reviewed.current) !== JSON.stringify(row))
            clearWork();
          reviewed.current = row;
          setSelected(row);
          return;
        }
        const search = `${query}&limit=${pageSize}&offset=${offset}`;
        const key = queryKeys.operations.queue(
          scope,
          endpoint,
          new URLSearchParams(search),
          accessVersion,
          revision
        );
        const rows = await read(key, controller.signal, (signal) =>
          reconciliationRead(`${endpoint}?${search}`, signal)
        );
        if (!Array.isArray(rows) || !rows.every(isReconciliationItem))
          throw new Error('Invalid list');
        if (controller.signal.aborted || !accessValid.current) return;
        if (
          reviewed.current &&
          !sending.current &&
          owned.current !== 'uncertain' &&
          !rows.some((row) => JSON.stringify(row) === JSON.stringify(reviewed.current))
        )
          clearWork();
        setAcceptedScope(query);
        setItems(rows);
      } catch (failure) {
        if (!controller.signal.aborted) {
          if (readDenied(failure)) denyAccess();
          else setError(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [query, offset, revision, canView, accessVersion, accessLoading, recordId, read]);
  function refreshAccess() {
    if (
      sending.current ||
      owned.current === 'filter' ||
      owned.current === 'note' ||
      owned.current === 'uncertain'
    )
      return;
    accessValid.current = false;
    setAccessLoading(true);
    setAccessError(false);
    setAccessRevision((v) => v + 1);
  }
  async function filter(event: FormEvent) {
    event.preventDefault();
    if (owned.current || time.status !== 'ready') return;
    owned.current = 'filter';
    setValidating('filter');
    const current = workGeneration.current;
    try {
      await filters.handleSubmit((value) => {
        if (current !== workGeneration.current) return;
        const bounds = reconciliationBounds(value, time.timezone, initialFilters);
        setSaved(false);
        const params = new URLSearchParams();
        if (value.status) params.set('status', value.status);
        if (value.severity) params.set('severity', value.severity);
        if (bounds.from) params.set('createdFrom', bounds.from.toISOString());
        if (bounds.before) params.set('createdBefore', bounds.before.toISOString());
        const nextQuery = params.toString();
        if (queries) {
          queries.setQuery({
            filters: {
              status: value.status || 'all',
              severity: value.severity,
              createdFrom: bounds.from?.toISOString() || '',
              createdBefore: bounds.before?.toISOString() || '',
            },
            page: 1,
          });
          if (nextQuery === query && offset === 0) setRevision((v) => v + 1);
        } else {
          setOffset(0);
          if (nextQuery !== query) clearWork();
          setQuery(nextQuery);
          setRevision((v) => v + 1);
        }
      })(event);
    } finally {
      if (owned.current === 'filter' && current === workGeneration.current) {
        owned.current = null;
        setValidating(null);
      }
    }
  }
  async function prepare(verb: ReconciliationVerb, event?: FormEvent) {
    event?.preventDefault();
    if (
      !selected ||
      owned.current ||
      loading ||
      error ||
      accessLoading ||
      accessError ||
      !accessValid.current ||
      !resolveAllowed.current ||
      !reconciliationAllowed(selected.status, verb)
    )
      return;
    owned.current = 'note';
    decisionTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    noteNeedsFocus.current = false;
    invalidNoteNeedsFocus.current = false;
    setValidating('note');
    const current = workGeneration.current;
    const capture = (value: ReconciliationNoteDraft) => {
      if (current !== workGeneration.current || !accessValid.current || !resolveAllowed.current)
        return;
      commandGeneration.current = ++workGeneration.current;
      const note = verb === 'investigate' ? '' : value.note.trim();
      captured.current = {
        before: structuredClone(selected),
        verb,
        note,
        generation: commandGeneration.current,
      };
      reviewed.current = selected;
      owned.current = 'command';
      setValidating(null);
      setAction({
        title: label(verb),
        description: label('confirm'),
        path: `/api/admin/reconciliation/items/${selected.id}/${verb}`,
        method: 'POST',
        responseDeadline: true,
        body: verb === 'investigate' ? {} : { note },
        successStatus: 200,
        conflictMessage: label(recordId ? 'changedCase' : 'changed'),
        forbiddenMessage: label('denied'),
      });
    };
    try {
      if (verb === 'investigate') capture({ note: '' });
      else
        await notes.handleSubmit(capture, (errors) => {
          if (current === workGeneration.current) invalidNoteNeedsFocus.current = !!errors.note;
        })(event);
    } finally {
      if (owned.current === 'note' && current === workGeneration.current) {
        owned.current = null;
        setValidating(null);
      }
    }
  }
  function closeAction() {
    setAction(null);
    sending.current = false;
    setPending(false);
    if (!uncertain) {
      owned.current = null;
      captured.current = null;
    }
  }
  function dismiss() {
    const refresh = refreshOnDismiss.current;
    clearWork();
    if (refresh) setRevision((v) => v + 1);
  }
  useEffect(() => {
    if (!uncertain || !selected) return;
    const controller = new AbortController();
    const current = workGeneration.current;
    setFreshState('loading');
    setFresh(null);
    const path = `${endpoint}/${selected.id}`;
    const key = queryKeys.operations.detail(scope, JSON.stringify([path, accessVersion]));
    void read(key, controller.signal, (signal) => reconciliationRead(path, signal))
      .then((value) => {
        if (!isReconciliationItem(value) || value.id !== selected.id)
          throw new Error('Invalid saved exception');
        if (controller.signal.aborted || current !== workGeneration.current || !accessValid.current)
          return;
        refreshOnDismiss.current = true;
        setFresh(value);
        setFreshState('ready');
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || current !== workGeneration.current) return;
        if (readDenied(reason)) denyAccess();
        else setFreshState('error');
      });
    return () => controller.abort();
  }, [uncertain, selected?.id, freshRevision, read]);
  const recoveryView = (accessError || error) && (
    <div role="alert" className="space-y-2">
      <p>{label(accessError ? 'accessError' : 'error')}</p>
      <Button
        variant="outline"
        onClick={accessError ? refreshAccess : () => setRevision((v) => v + 1)}
      >
        {label(accessError ? 'accessRetry' : 'retry')}
      </Button>
    </div>
  );
  const date = (value: string) => <DateCell value={value} format={(stamp) => time.format(stamp)} />;
  const decisionAvailable =
    selected && recordVerb && reconciliationAllowed(selected.status, recordVerb);
  const closing = recordVerb === 'close' || selected?.status === 'resolved';
  const showDecisionEditor =
    selected && canResolve && (decisionAvailable || (!recordId && selected.status !== 'closed'));
  const showDecisionEvidence = !!(recordVerb && showDecisionEditor);
  const showResolutionInForm = showDecisionEvidence && closing;
  const closingWithoutResolution = recordVerb === 'close' && !selected?.resolutionNote;
  const noteExample = label(
    closingWithoutResolution ? 'closureOpenExample' : closing ? 'closureExample' : 'noteExample'
  );
  const noteHelp = label(
    recordVerb === 'resolve'
      ? 'resolutionHelp'
      : closing
        ? closingWithoutResolution
          ? 'closureOpenHelp'
          : 'closureHelp'
        : 'decisionHelp'
  );
  const recoveryCompletesAction =
    fresh && recordVerb && !reconciliationAllowed(fresh.status, recordVerb);
  const readPending = loading || error || accessLoading || accessError;
  const noteLabel = (verb: ReconciliationVerb) =>
    label(verb === 'close' ? 'closureReason' : 'resolutionNote');
  const DecisionActions = recordVerb ? StickyRecordEditorActions : RecordEditorActions;
  function balanceReview(item: Item | null, collapsed = false) {
    const balanceEvidence = item?.details?.walletId
      ? (['posted', 'reserved'] as const).flatMap((kind) => {
          const fields =
            kind === 'posted'
              ? ['postedBalance', 'ledgerPostedSum', 'postedDelta']
              : ['reservedBalance', 'ledgerReservedSum', 'reservedDelta'];
          const values = fields.map((key) => item?.details?.[key]);
          if (
            !values.every(
              (value): value is string => typeof value === 'string' && /^-?\d{1,19}$/.test(value)
            )
          )
            return [];
          return [{ kind, wallet: values[0]!, ledger: values[1]!, difference: values[2]! }];
        })
      : [];
    if (!balanceEvidence.length) return null;
    const balanceCards = (
      <div className="@container">
        <div className="grid gap-3 @min-[32rem]:grid-cols-2">
          {balanceEvidence.map(({ kind, wallet, ledger, difference }) => (
            <section
              key={kind}
              className="min-w-0 space-y-2 rounded-lg border bg-muted/30 p-3 text-sm"
            >
              <h3 className="font-semibold">{label(kind)}</h3>
              <dl className="space-y-2 tabular-nums">
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>{label('walletAmount')}</dt>
                  <dd className="min-w-0 wrap-anywhere">
                    <bdi>{numbers.money(wallet)}</bdi>
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt>{label('ledgerAmount')}</dt>
                  <dd className="min-w-0 wrap-anywhere">
                    <bdi>{numbers.money(ledger)}</bdi>
                  </dd>
                </div>
                <div className="flex flex-wrap justify-between gap-2 border-t pt-2 font-medium">
                  <dt>{label('difference')}</dt>
                  <dd className="min-w-0 wrap-anywhere">
                    <bdi>{numbers.money(difference)}</bdi>
                  </dd>
                </div>
              </dl>
            </section>
          ))}
        </div>
      </div>
    );
    if (!collapsed) return balanceCards;
    return (
      <details className="group min-w-0 rounded-lg border bg-muted/25 text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 rounded-lg px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 space-y-1">
            <span className="block font-medium">{label('balanceEvidence')}</span>
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs group-open:hidden">
              {balanceEvidence.map(({ kind, difference }) => (
                <span key={kind} className="flex min-w-0 flex-wrap gap-x-1">
                  <span className="text-muted-foreground">
                    {label(kind === 'posted' ? 'postedDifference' : 'reservedDifference')}
                  </span>
                  <bdi className="font-medium tabular-nums [overflow-wrap:anywhere]">
                    {numbers.money(difference)}
                  </bdi>
                </span>
              ))}
            </span>
          </span>
          <ChevronDownIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="px-3 pb-3">{balanceCards}</div>
      </details>
    );
  }
  const resolutionText = selected?.resolutionNote;
  const resolutionPreview = resolutionText?.trim().replace(/\s+/g, ' ');
  const resolutionContent = resolutionText && (
    <div className="space-y-1 text-sm">
      <p dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {resolutionText}
      </p>
      {selected?.resolvedByUsername && (
        <p className="text-xs text-muted-foreground">
          <bdi>{selected.resolvedByUsername}</bdi>
        </p>
      )}
    </div>
  );
  const recordedResolution = resolutionContent && (
    <div className="space-y-1 rounded-lg border bg-muted/25 p-3 text-sm">
      <h3 className="font-medium">{label('resolution')}</h3>
      {resolutionContent}
    </div>
  );
  const recordContent = selected ? (
    <>
      {recordId ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge state={selected.status} label={label(selected.status)} />
            <StatusBadge
              tone={
                selected.severity === 'critical'
                  ? 'destructive'
                  : selected.severity === 'high'
                    ? 'warning'
                    : 'default'
              }
              label={label(selected.severity)}
            />
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/30 p-3 text-sm">
            <div>
              <dt className="text-muted-foreground">{label('assigned')}</dt>
              <dd className="[overflow-wrap:anywhere]">
                <bdi>{selected.assignedToUsername ?? label('unassigned')}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{label('created')}</dt>
              <dd>{date(selected.createdAt)}</dd>
            </div>
          </dl>
          {!showDecisionEvidence && balanceReview(selected, !!recordVerb)}
        </>
      ) : (
        <>
          <p>
            {label(selected.status)} · {label(selected.severity)}
          </p>
          <details className="rounded-lg border p-3">
            <summary className="touch-action cursor-pointer font-medium">
              {label('details')}
            </summary>
            <pre dir="ltr" className="mt-2 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(selected.details ?? {}, null, 2)}
            </pre>
          </details>
        </>
      )}
      {!showResolutionInForm && recordedResolution}
      {recoveryView}
      {reconciliationLinks(selected.details).length > 0 && (
        <nav aria-label={label('related')} className="flex flex-wrap gap-3">
          {reconciliationLinks(selected.details).map((link) => (
            <a key={link.href} className="underline underline-offset-4" href={link.href}>
              {label(link.label)}
            </a>
          ))}
        </nav>
      )}
      {uncertain && (
        <div role="alert" className="space-y-3">
          <p>{label('unconfirmed')}</p>
          {freshState === 'loading' && <LoadingStatus>{label('reviewLoading')}</LoadingStatus>}
          {freshState === 'error' && (
            <>
              <p>{label('reviewError')}</p>
              <Button variant="outline" onClick={() => setFreshRevision((v) => v + 1)}>
                {label('reviewRetry')}
              </Button>
            </>
          )}
          {fresh && (
            <p>
              {label('savedStatus')}: <strong>{label(fresh.status)}</strong>
              {fresh.resolutionNote && <> · {fresh.resolutionNote}</>}
            </p>
          )}
          <Button
            variant="outline"
            disabled={freshState !== 'ready' || !fresh || !accessValid.current}
            onClick={() => {
              if (!fresh || freshState !== 'ready' || !accessValid.current) return;
              ++workGeneration.current;
              reviewed.current = fresh;
              setSelected(fresh);
              captured.current = null;
              owned.current = null;
              setUncertain(false);
              if (recoveryCompletesAction) notes.reset({ note: '' });
              else notes.clearErrors();
            }}
          >
            {label(recoveryCompletesAction ? 'reviewedStatus' : 'returnToEditing')}
          </Button>
        </div>
      )}
      {recordId && recordVerb && !uncertain && !saved && (!canResolve || !decisionAvailable) && (
        <p role="status" className="rounded-lg border bg-muted/25 p-3 text-sm">
          {label(canResolve ? 'actionUnavailable' : 'denied')}
        </p>
      )}
      {recordId &&
        canResolve &&
        !uncertain &&
        !decisionAvailable &&
        selected.status !== 'closed' && (
          <section aria-labelledby="reconciliation-actions" className="space-y-3 border-t pt-4">
            <h3 id="reconciliation-actions" className="text-base font-semibold">
              {label('decision')}
            </h3>
            <div className="flex flex-wrap gap-2">
              {(['resolve', 'close'] as const).map((verb) => {
                if (!reconciliationAllowed(selected.status, verb)) return null;
                const Icon = verb === 'resolve' ? CheckIcon : ArchiveIcon;
                return (
                  <Link
                    key={verb}
                    to="/admin/reconciliation/$caseId/{-$verb}"
                    params={{ caseId: recordId, verb }}
                    search={recordSearch ?? {}}
                    disabled={locked || readPending}
                    className={buttonVariants({
                      variant:
                        verb === 'resolve' || selected.status === 'resolved'
                          ? 'default'
                          : 'outline',
                      className: 'min-h-11 aria-disabled:opacity-60',
                    })}
                  >
                    <Icon aria-hidden="true" />
                    {label(verb)}
                  </Link>
                );
              })}
              {!recordVerb && selected.status === 'open' && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={locked || readPending}
                  onClick={() => void prepare('investigate')}
                >
                  <SearchCheckIcon aria-hidden="true" />
                  {label('investigate')}
                </Button>
              )}
            </div>
          </section>
        )}
      {showDecisionEditor && (
        <Form {...notes}>
          <form
            noValidate
            onSubmit={(event) => {
              const submitter = (event.nativeEvent as SubmitEvent).submitter;
              const verb =
                submitter instanceof HTMLButtonElement && submitter.value === 'close'
                  ? 'close'
                  : selected.status === 'resolved'
                    ? 'close'
                    : 'resolve';
              void prepare(recordVerb ?? verb, event);
            }}
            onChangeCapture={(event) => {
              if (owned.current) {
                event.preventDefault();
                event.stopPropagation();
              }
            }}
            className={recordVerb ? recordEditorFormSurface : recordEditorSurface}
            onFocus={recordVerb ? keepRecordFieldVisible : undefined}
            aria-label={label(recordVerb ?? 'decision')}
          >
            <fieldset disabled={locked} className="min-w-0">
              <div className="space-y-2.5 px-4 py-3 sm:px-6">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-3">
                    <h3 className="text-base font-semibold">
                      {label(
                        recordVerb === 'resolve'
                          ? 'resolutionDecision'
                          : closing
                            ? 'closureDecision'
                            : 'decision'
                      )}
                    </h3>
                    {!recordVerb && selected.status === 'open' && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-primary"
                        disabled={locked || loading || error || accessLoading || accessError}
                        onClick={() => void prepare('investigate')}
                      >
                        {label('investigate')}
                      </Button>
                    )}
                  </div>
                </div>
                {showDecisionEvidence && balanceReview(selected, true)}
                {showResolutionInForm && resolutionContent && resolutionPreview && (
                  <RecordSummaryDisclosure
                    title={label('resolution')}
                    summary={
                      <span dir="auto" className="line-clamp-2 group-open:hidden">
                        {resolutionPreview.length > 160
                          ? `${resolutionPreview.slice(0, 160).trimEnd()}…`
                          : resolutionPreview}
                      </span>
                    }
                    invalid={false}
                  >
                    {resolutionContent}
                  </RecordSummaryDisclosure>
                )}
                <FormTextarea
                  control={notes.control}
                  name="note"
                  id="rex-note"
                  label={recordVerb ? noteLabel(recordVerb) : label('note')}
                  description={
                    <ReconciliationNoteGuidance
                      locale={locale}
                      help={`${noteHelp} ${noteExample}`}
                    />
                  }
                  // Blur validation can run between pointer down and click on the review action.
                  itemClassName={'max-w-prose [&_[data-slot=form-message]]:min-h-[1lh]'}
                  inputProps={{
                    rows: 2,
                    dir: 'auto',
                    className: 'min-h-14 max-h-56 resize-y',
                    'aria-required': true,
                  }}
                />
                {notes.formState.errors.root?.validation?.message && (
                  <p role="alert">{notes.formState.errors.root.validation.message}</p>
                )}
              </div>
              <DecisionActions
                secondary={
                  recordId &&
                  recordVerb && (
                    <Link
                      to="/admin/reconciliation/$caseId/{-$verb}"
                      params={{ caseId: recordId, verb: undefined }}
                      search={recordSearch ?? {}}
                      disabled={locked}
                      className={buttonVariants({ variant: 'ghost' })}
                    >
                      {confirmationText('cancel', locale)}
                    </Link>
                  )
                }
              >
                {recordVerb !== 'close' && reconciliationAllowed(selected.status, 'resolve') && (
                  <FormSubmit
                    name="decision"
                    value="resolve"
                    loading={validating === 'note'}
                    disabled={locked || loading || error || accessLoading || accessError}
                  >
                    {label(recordVerb ? 'reviewResolution' : 'resolve')}
                  </FormSubmit>
                )}
                {recordVerb !== 'resolve' && (
                  <FormSubmit
                    name="decision"
                    value="close"
                    variant={recordVerb || selected.status === 'resolved' ? 'default' : 'outline'}
                    loading={validating === 'note'}
                    disabled={locked || loading || error || accessLoading || accessError}
                  >
                    {label(recordVerb ? 'reviewClosure' : 'close')}
                  </FormSubmit>
                )}
              </DecisionActions>
            </fieldset>
          </form>
        </Form>
      )}
      {recordId && selected.details && (
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{label('diagnostics')}</summary>
          <pre
            dir="ltr"
            className="mt-3 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs"
          >
            {JSON.stringify(selected.details, null, 2)}
          </pre>
        </details>
      )}
    </>
  ) : null;
  const actionGeneration = commandGeneration.current;
  const command = captured.current;
  const resultStatus =
    command?.verb === 'investigate'
      ? 'investigating'
      : command?.verb === 'resolve'
        ? 'resolved'
        : 'closed';
  return (
    <section
      className={
        recordVerb
          ? 'mx-auto max-w-3xl space-y-4'
          : recordId
            ? 'mx-auto max-w-4xl space-y-5'
            : 'space-y-5'
      }
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {recordId &&
        (recordVerb ? (
          <RecordDraftGuard
            locale={locale}
            dirty={() => Boolean(showDecisionEditor) && noteDirty}
            saving={() => Boolean(owned.current)}
          />
        ) : (
          <ReconciliationNavigationGuard shouldBlock={() => Boolean(owned.current)} />
        ))}
      {time.notice}
      <header className="space-y-3">
        {recordId && recordVerb ? (
          <Link
            to="/admin/reconciliation/$caseId/{-$verb}"
            params={{ caseId: recordId, verb: undefined }}
            search={recordSearch ?? {}}
            disabled={locked}
            className="touch-action text-sm text-primary underline underline-offset-4 aria-disabled:opacity-60"
          >
            {label('backToCase')}
          </Link>
        ) : (
          recordId && (
            <Link
              to="/admin/reconciliation"
              search={recordSearch ?? {}}
              className="touch-action text-sm text-primary underline underline-offset-4"
            >
              {label('backToQueue')}
            </Link>
          )
        )}
        <h1
          ref={listHeading}
          tabIndex={-1}
          className={`${recordVerb ? 'text-2xl' : 'text-3xl'} leading-snug font-semibold focus-visible:shadow-none! focus-visible:outline-hidden!`}
        >
          {label(recordVerb ?? (recordId ? 'reviewTitle' : 'title'))}
        </h1>
      </header>
      {recordId && (
        <>
          <CommandFeedback message={saved ? label('saved') : null} />
          {!selected &&
            (accessLoading || loading ? (
              recordVerb ? (
                <LoadingStatus>{label('loading')}</LoadingStatus>
              ) : (
                <RecordDetailSkeleton label={label('loading')} layout="payment" />
              )
            ) : (
              recoveryView || (!canView && <p role="alert">{label('forbidden')}</p>)
            ))}
          {selected && (
            <article
              data-testid="reconciliation-record"
              className={
                recordVerb
                  ? 'min-w-0 space-y-3'
                  : 'min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-6'
              }
            >
              <header className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-lg font-semibold">{label(selected.exceptionType)}</h2>
                  <p dir="auto" className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {selected.description}
                  </p>
                </div>
                <ListRefreshButton
                  label={label('refresh')}
                  disabled={locked || loading || accessLoading}
                  onClick={refreshAccess}
                />
              </header>
              {recordContent}
            </article>
          )}
        </>
      )}
      {!recordId && (
        <ListPage>
          <ListPage.Toolbar
            className="items-center [&>div[id]]:order-last"
            refresh={
              <ListRefreshButton
                label={label('refresh')}
                disabled={loading || accessLoading || validating !== null || pending || uncertain}
                onClick={() => {
                  if (queries) queries.setQuery({ page: 1 });
                  else setOffset(0);
                  refreshAccess();
                }}
              />
            }
            moreFilters={{
              label: label('filters'),
              children: (
                <Form {...filters}>
                  <form
                    onSubmit={filter}
                    noValidate
                    onChangeCapture={(event) => {
                      if (owned.current) {
                        event.preventDefault();
                        event.stopPropagation();
                      }
                    }}
                    className="min-w-0"
                  >
                    <fieldset disabled={locked} className="min-w-0">
                      <div className="grid min-w-0 grid-cols-2 gap-3">
                        {(['status', 'severity'] as const).map((name) => (
                          <FormField
                            key={name}
                            control={filters.control}
                            name={name}
                            render={({ field }) => (
                              <FormItem id={`rex-${name}`} className="min-w-0">
                                <FormLabel>{label(name)}</FormLabel>
                                <FormControl>
                                  <NativeSelect {...field} className="w-full min-w-0">
                                    <option value="">{label('all')}</option>
                                    {(name === 'status' ? statuses : severities).map((value) => (
                                      <option key={value} value={value}>
                                        {label(value)}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        ))}
                        {(['from', 'before'] as const).map((name) => (
                          <FormField
                            key={name}
                            control={filters.control}
                            name={name}
                            render={({ field }) => (
                              <FormItem
                                id={`rex-${name}`}
                                className="col-span-2 min-w-0 sm:col-span-1"
                              >
                                <FormLabel>{label(name)}</FormLabel>
                                <FormControl>
                                  <RecordDateTimeField
                                    {...field}
                                    label={label(name)}
                                    locale={locale}
                                    timezone={time.status === 'ready' ? time.timezone : null}
                                    disabled={locked}
                                    clearable
                                  />
                                </FormControl>
                                <FormMessage reserveSpace className="min-h-[1lh]" />
                              </FormItem>
                            )}
                          />
                        ))}
                      </div>
                      {filters.formState.errors.root?.validation?.message && (
                        <p role="alert" className="mt-2 text-sm text-destructive">
                          {filters.formState.errors.root.validation.message}
                        </p>
                      )}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-3">
                        <p className="text-xs text-muted-foreground">
                          {time.status === 'ready' &&
                            label('timeHint').replace('{zone}', time.timezone)}
                        </p>
                        <FormSubmit
                          loading={validating === 'filter'}
                          disabled={locked || time.status !== 'ready'}
                          className="ms-auto"
                        >
                          {label('apply')}
                        </FormSubmit>
                      </div>
                    </fieldset>
                  </form>
                </Form>
              ),
            }}
          >
            <ul
              aria-label={label('appliedFilters')}
              className="order-1 flex basis-full flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground sm:order-none sm:min-w-0 sm:basis-auto sm:grow"
            >
              {filterSummary.map(({ label: name, value }) => (
                <li key={name} className="min-w-0 break-words">
                  {name} <bdi className="font-medium text-foreground">{value}</bdi>
                </li>
              ))}
            </ul>
            {queries && filtered && (
              <Link
                to="/admin/reconciliation"
                search={{}}
                disabled={locked}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                {label('resetFilters')}
              </Link>
            )}
          </ListPage.Toolbar>
          {accessError && (
            <div role="alert" className="space-y-2">
              <p>{label('accessError')}</p>
              <Button variant="outline" onClick={refreshAccess}>
                {label('accessRetry')}
              </Button>
            </div>
          )}
          <CommandFeedback message={saved ? label('saved') : null} />
          <ListPage.Content
            loading={loading || accessLoading}
            error={error || (!accessLoading && !accessError && !canView)}
            empty={!visibleItems.length}
            retainContent={!!visibleItems.length && canView}
            loadingView={
              <RecordListSkeleton
                label={label('loading')}
                view={compact ? 'card' : 'table'}
                headings={[label('details'), label('status'), label('assigned')]}
              />
            }
            errorView={
              <div role="alert" className="space-y-2">
                <p>{label(canView ? 'error' : 'forbidden')}</p>
                {canView && (
                  <Button variant="outline" onClick={() => setRevision((v) => v + 1)}>
                    {label('retry')}
                  </Button>
                )}
              </div>
            }
            emptyView={
              !accessError &&
              (offset === 0 && appliedStatus ? (
                <QueueEmptyState
                  locale={locale}
                  message={label('empty')}
                  status={label(appliedStatus)}
                  alternatives={statusAlternatives(statuses, appliedStatus, label, endpoint, query)}
                  hasResults={(body, value) =>
                    Array.isArray(body) &&
                    body.some((row) => isReconciliationItem(row) && row.status === value)
                  }
                  select={changeQueueStatus}
                  all={() => changeQueueStatus('')}
                  disabled={Boolean(validating || pending || uncertain)}
                />
              ) : (
                <p>{label('empty')}</p>
              ))
            }
          >
            <OperationalQueueTable
              locale={locale}
              cardHeading="h2"
              rows={visibleItems}
              caption={label('title')}
              scrollLabel={label('tableTitle')}
              loading={loading || accessLoading}
              emptyMessage={label('empty')}
              tableClassName="min-w-[40rem]"
              fieldGroups={[
                {
                  label: label('status'),
                  fields: ['status', 'severity'],
                  icon: ClipboardCheckIcon,
                },
                { label: label('assigned'), fields: ['assigned', 'created'] },
              ]}
              nameHeader={label('details')}
              renderName={(item) => (
                <>
                  {recordSearch &&
                  !locked &&
                  !error &&
                  !accessError &&
                  !loading &&
                  !accessLoading ? (
                    <Link
                      to="/admin/reconciliation/$caseId/{-$verb}"
                      params={{ caseId: item.id, verb: undefined }}
                      search={recordSearch}
                      className="touch-action font-medium text-primary underline underline-offset-4"
                    >
                      <TextCell value={item.description} />
                    </Link>
                  ) : (
                    <Button
                      variant="link"
                      className="h-auto max-w-full whitespace-normal text-start"
                      disabled={
                        locked ||
                        Boolean(recordSearch && (error || accessError || loading || accessLoading))
                      }
                      onClick={(event) => {
                        if (owned.current) return;
                        detailTrigger.current = event.currentTarget;
                        ++workGeneration.current;
                        reviewed.current = item;
                        setSelected(item);
                        notes.reset({ note: '' });
                        setSaved(false);
                      }}
                    >
                      <TextCell value={item.description} />
                    </Button>
                  )}
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {label(item.exceptionType)}
                  </span>
                </>
              )}
              fields={[
                {
                  id: 'severity',
                  label: label('severity'),
                  render: (item) => (
                    <StatusBadge
                      tone={
                        item.severity === 'critical'
                          ? 'destructive'
                          : item.severity === 'high'
                            ? 'warning'
                            : 'default'
                      }
                      label={label(item.severity)}
                    />
                  ),
                },
                {
                  id: 'status',
                  label: label('status'),
                  render: (item) => <StatusBadge state={item.status} label={label(item.status)} />,
                },
                {
                  id: 'created',
                  label: label('created'),
                  render: (item) => (
                    <>
                      {recordSearch
                        ? formatRelativeTime(item.createdAt, locale) || date(item.createdAt)
                        : date(item.createdAt)}
                    </>
                  ),
                },
                {
                  id: 'assigned',
                  label: label('assigned'),
                  render: (item) => (
                    <TextCell value={item.assignedToUsername ?? label('unassigned')} />
                  ),
                },
              ]}
            />
          </ListPage.Content>
          <ListPage.Pagination
            kind="cursor"
            label={label('pages')}
            loading={loading || accessLoading || locked}
            hasMore={
              canView &&
              !error &&
              !accessError &&
              visibleItems.length >= pageSize &&
              (!queries || queries.query.page < 1_000_000)
            }
            nextLabel={label('next')}
            onNext={() =>
              queries
                ? queries.setQuery({ page: queries.query.page + 1 })
                : setOffset((v) => v + pageSize)
            }
            previous={{
              enabled: canView && !error && !accessError && offset > 0,
              label: label('previous'),
              onClick: () =>
                queries
                  ? queries.setQuery({ page: Math.max(1, queries.query.page - 1) })
                  : setOffset((v) => Math.max(0, v - pageSize)),
            }}
          />
        </ListPage>
      )}
      {!recordId && selected && !action && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && owned.current !== 'filter' && owned.current !== 'note') dismiss();
          }}
        >
          <DialogContent
            className="max-h-[85dvh] overflow-y-auto"
            finalFocus={() =>
              detailTrigger.current?.isConnected &&
              detailTrigger.current.getClientRects().length > 0 &&
              !detailTrigger.current.hasAttribute('disabled')
                ? detailTrigger.current
                : listHeading.current
            }
            initialFocus={
              notes.formState.errors.note ? () => document.getElementById('rex-note') : undefined
            }
            dir={locale === 'fa' ? 'rtl' : 'ltr'}
          >
            <DialogHeader>
              <DialogTitle>{label('details')}</DialogTitle>
              <DialogDescription>{selected.description}</DialogDescription>
            </DialogHeader>
            {recordContent}
            <Button variant="outline" disabled={validating !== null} onClick={dismiss}>
              {label('dismiss')}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {action && (
        <TeamActionDialog
          action={action}
          toastErrors={!recordId}
          {...(recordId
            ? {
                finalFocus: () => {
                  if (noteNeedsFocus.current) return document.getElementById('rex-note');
                  const trigger = decisionTrigger.current;
                  return trigger?.isConnected && !trigger.hasAttribute('disabled')
                    ? trigger
                    : listHeading.current;
                },
              }
            : {})}
          summary={
            <div className="min-w-0 space-y-3">
              {command && (
                <>
                  <dl className="space-y-2 rounded-lg border bg-muted/25 p-3 text-sm">
                    <div className="space-y-1">
                      <dt className="text-muted-foreground">{label('details')}</dt>
                      <dd dir="auto" className="font-medium wrap-anywhere">
                        {command.before.description}
                      </dd>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <dt className="text-muted-foreground">{label('status')}</dt>
                      <dd className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          state={command.before.status}
                          label={label(command.before.status)}
                        />
                        <span className="text-muted-foreground rtl:rotate-180">→</span>
                        <StatusBadge state={resultStatus} label={label(resultStatus)} />
                      </dd>
                    </div>
                  </dl>
                  {command.verb !== 'investigate' && (
                    <>
                      {balanceReview(command.before, true)}
                      <dl className="space-y-2 rounded-lg border p-3 text-sm">
                        <div className="space-y-1">
                          <dt className="font-medium">
                            {recordVerb ? noteLabel(recordVerb) : label('note')}
                          </dt>
                          <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                            {command.note}
                          </dd>
                        </div>
                        {command.verb === 'close' && command.before.resolutionNote && (
                          <div className="space-y-1 border-t pt-2">
                            <dt className="font-medium">{label('retainedResolution')}</dt>
                            <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                              {command.before.resolutionNote}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </>
                  )}
                </>
              )}
              {recoveryView}
            </div>
          }
          confirmationDisabled={loading || error || accessLoading || accessError || !canResolve}
          onPendingChange={(value) => {
            if (actionGeneration !== workGeneration.current) return;
            sending.current = value;
            setPending(value);
          }}
          onClose={() => {
            if (actionGeneration === workGeneration.current) closeAction();
          }}
          onDenied={denyAccess}
          onValidationError={(fields) => {
            if (actionGeneration !== workGeneration.current || !fields.includes('note'))
              return false;
            noteNeedsFocus.current = true;
            notes.setError('note', { type: 'server', message: label('invalidNote') });
            return true;
          }}
          onUnconfirmed={() => {
            if (actionGeneration !== workGeneration.current || !captured.current) return;
            owned.current = 'uncertain';
            sending.current = false;
            setPending(false);
            setAction(null);
            setUncertain(true);
            setSaved(false);
            setFresh(null);
          }}
          onSuccess={async (data) => {
            if (
              actionGeneration !== workGeneration.current ||
              !accessValid.current ||
              !resolveAllowed.current
            )
              return;
            const command = captured.current;
            if (
              !command ||
              !matchesReconciliationReceipt(data, command.before, command.verb, command.note)
            )
              throw new Error('Unconfirmed reconciliation receipt');
            clearWork();
            setSaved(true);
            if (recordId && isReconciliationItem(data)) {
              setSelected(data);
              reviewed.current = data;
            } else setRevision((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}
