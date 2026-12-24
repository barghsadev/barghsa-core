import { guidanceErrorPaths, SOLAR_GUIDANCE_LIMITS } from '../lib/solar-document-form.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useOwnedStaffServiceRead } from '../hooks/useOwnedStaffServiceRead.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { tSolar } from '@barghsa/i18n/solar';
import {
  LoadingStatus,
  Alert,
  AlertDescription,
  Badge,
  Button,
  buttonVariants,
  FinancialReviewSummary,
  ListPage,
  ListRefreshButton,
  Textarea,
  NativeSelect,
} from '@barghsa/ui';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useFieldArray,
  useZodForm,
} from '@barghsa/ui/form';
import { ErrorCodes } from '@barghsa/shared/errors';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import {
  confirmedPostalDecision,
  confirmedPostalGuidance,
  emptyPostalGuidance,
  postalGuidanceBody,
  postalGuidanceDraft,
  SOLAR_POSTAL_REASON_MAX_LENGTH,
  validPostalGuidance,
  type PostalGuidanceDraft,
} from '../lib/solar-postal-form.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useLocale } from '../hooks/useLocale.js';
import { QueueEmptyState } from '../components/QueueEmptyState.js';
import { FinancialReviewDisclosure } from '../components/FinancialReviewDisclosure.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import {
  RecordEditorActions,
  RecordEditorSection,
  RecordNoteHelp,
  recordEditorField,
  recordEditorGrid,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { SolarPostalTrackingEditor } from '../components/SolarPostalTrackingEditor.js';
import { SolarPostalReceiptPreview } from '../components/SolarPostalReceiptPreview.js';
import { postalCalendarDate } from '../lib/solar-postal-tracking.js';
import { SolarGuidanceField, SolarGuidanceItems } from '../components/SolarGuidanceFields.js';
import { SolarStaffRecordHeader } from '../components/SolarStaffRecordHeader.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { withCsrf } from '../lib/csrf.js';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import {
  availablePostalDecision,
  solarPostalDecisions,
  type SolarPostalOperation,
} from '../lib/solar-postal-decisions.js';

const DocumentDetail = lazy(() =>
  import('../components/DocumentDetail.js').then(({ DocumentDetail }) => ({
    default: DocumentDetail,
  }))
);
const SolarContractForm = lazy(() =>
  import('../components/SolarContractForm.js').then(({ SolarContractForm }) => ({
    default: SolarContractForm,
  }))
);

interface Guidance {
  fa: string;
  en: string;
  destinationAddress: string;
  contactDetails: string;
  originals: Array<{ fa: string; en: string }>;
}
interface Row {
  id: string;
  profile_id: string;
  profile_name: string;
  request_status: string;
  postal_status: string;
  courier: string | null;
  tracking_number: string | null;
  send_date: string | null;
  receipt_image_id: string | null;
  staff_notes: string | null;
  created_at: string;
  tracking_revision?: number;
}

type PostalLane = 'needs_staff' | 'waiting_customer' | 'all';
type FinalDecision = 'approve' | 'reject' | 'close-no-contract';
interface FinalReview {
  requestId: string;
  currentStatus: string;
  postalStatus: string | null;
  trackingNumber: string | null;
  reason: string | null;
  outcome: string;
}
interface PostalReview {
  requestId: string;
  currentRequestStatus: string;
  currentPostalStatus: string;
  courier: string | null;
  trackingNumber: string | null;
  sendDate: string | null;
  receiptImageId: string | null;
  reason: string | null;
  postalOutcome: string;
  requestOutcome: string;
}

export function AdminSolarPostalPage(props: Parameters<typeof AdminSolarPostalWorkspace>[0] = {}) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return <AdminSolarPostalWorkspace key={JSON.stringify([actor, revision])} {...props} />;
}
function AdminSolarPostalWorkspace({
  queries,
  recordId,
  queueSearch,
  guidanceEditor = false,
  guidancePreview,
  decisionEditor,
  recordEditor,
}: {
  queries?: ListQueryBinding;
  recordId?: string;
  queueSearch?: Record<string, unknown>;
  guidanceEditor?: boolean;
  guidancePreview?: ReactNode;
  decisionEditor?: SolarPostalOperation | undefined;
  recordEditor?: 'create-contract' | 'tracking' | undefined;
} = {}) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const readStaff = useOwnedStaffServiceRead(actor, profileRevision);
  const locale = useLocale();
  const time = useAccountTime(locale);
  const copy = (key: string) => tSolar(key, locale);
  const [rows, setRows] = useState<Row[]>([]);
  const [localLane, setLane] = useState<PostalLane>('needs_staff');
  const lane = (queries?.query.filters.lane || localLane) as PostalLane;
  const otherLane = lane === 'needs_staff' ? 'waiting_customer' : 'needs_staff';
  function changeLane(next: string) {
    if (contractOwner.current || preparingRef.current || commandPendingRef.current) return;
    if (queries) {
      queries.setQuery({ filters: { lane: next } });
      return;
    }
    invalidateReview();
    setRows([]);
    setBefore(null);
    setNextBefore(null);
    setSelected(null);
    setLane(next as PostalLane);
  }
  const [acceptedLane, setAcceptedLane] = useState(lane);
  const visibleRows = acceptedLane === lane ? rows : [];
  const [guidance, setGuidance] = useState<Guidance | null>(null);
  const reasonForm = useZodForm<{ reason: string }>(
    async () =>
      (await import('../lib/solar-postal-form-schemas.js')).postalReasonSchema(
        copy('postalReasonInvalid')
      ),
    {
      defaultValues: { reason: '' },
      validationUnavailableMessage: copy('documentValidationUnavailable'),
    }
  );
  const reasonFields = useActionFieldErrors(
    reasonForm,
    { reason: copy('postalReasonInvalid') },
    copy('postalError')
  );
  const guidanceMessages = {
    fa: copy('documentGuidanceInvalid'),
    en: copy('documentGuidanceInvalid'),
    destinationAddress: copy('postalAddressInvalid'),
    contactDetails: copy('postalContactInvalid'),
    items: tSolarStaffRecord('guidancePairInvalid', locale),
  };
  const guidanceForm = useZodForm<PostalGuidanceDraft>(
    async () =>
      (await import('../lib/solar-postal-form-schemas.js')).postalGuidanceSchema(guidanceMessages),
    {
      defaultValues: emptyPostalGuidance,
      validationUnavailableMessage: copy('documentValidationUnavailable'),
    }
  );
  const guidanceItems = useFieldArray({ control: guidanceForm.control, name: 'items' });
  const guidanceFields = useActionFieldErrors(
    guidanceForm,
    {
      ...guidanceMessages,
      'items.0.fa': guidanceMessages.items,
      'items.0.en': guidanceMessages.items,
    },
    copy('postalError')
  );
  const guidanceDirty = useRef(false);
  guidanceDirty.current = guidanceForm.formState.isDirty;
  const [guidanceUnconfirmed, setGuidanceUnconfirmed] = useState(false);
  const [guidanceDenied, setGuidanceDenied] = useState(false);
  const [decisionUnconfirmed, setDecisionUnconfirmed] = useState(false);
  const [decisionRecorded, setDecisionRecorded] = useState(false);
  const [commandPending, setCommandPending] = useState(false);
  const commandPendingRef = useRef(false),
    preparingRef = useRef(false);
  const queueRead = useRef(0),
    guidanceRead = useRef(0),
    decisionRecoverAfter = useRef(0),
    guidanceRecoverAfter = useRef(0);
  const contractOwner = useRef<object | null>(null);
  const [contractLocked, setContractLocked] = useState(false);
  const queueAbort = useRef<AbortController | null>(null);
  const currentQueryScope = useRef('');
  const [selection, setSelected] = useState<string | null>(null);
  const selected = recordId ?? selection;
  const showQueue = !recordId && !guidanceEditor;
  const loadGuidance = guidanceEditor || (showQueue && queueSearch === undefined);
  const [preview, setPreview] = useState<string | null>(null);

  const [action, setAction] = useState<
    (TeamAction & { finalReview?: FinalReview; postalReview?: PostalReview }) | null
  >(null);
  const actionRef = useRef<typeof action>(null);
  const [preparingDecision, setPreparingDecision] = useState(false);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [queueRevision, setQueueRevision] = useState(0);
  const [guidanceRevision, setGuidanceRevision] = useState(0);
  const [queueError, setQueueError] = useState(false);
  const [queueDenied, setQueueDenied] = useState(false);
  const trackingAccessDenied = useRef(false);
  const [guidanceError, setGuidanceError] = useState(false);
  const reviewRequest = useRef(0);
  const previewAbort = useRef<AbortController | null>(null);
  const commandGeneration = useRef(0);
  function busy() {
    return (
      !!contractOwner.current ||
      !!actionRef.current ||
      commandPendingRef.current ||
      preparingRef.current ||
      reasonForm.isSubmissionPending() ||
      guidanceForm.isSubmissionPending()
    );
  }
  function propose(next: NonNullable<typeof action>) {
    if (contractOwner.current || actionRef.current || commandPendingRef.current) return;
    commandGeneration.current = ++reviewRequest.current;
    preparingRef.current = false;
    setPreparingDecision(false);
    actionRef.current = next;
    setAction(next);
  }
  function invalidateReview() {
    reviewRequest.current += 1;
    previewAbort.current?.abort();
    commandPendingRef.current = false;
    setCommandPending(false);
    actionRef.current = null;
    setAction(null);
    preparingRef.current = false;
    setPreparingDecision(false);
  }
  const [localBefore, setBefore] = useState<string | null>(null);
  const before = queries ? queries.query.cursor || null : localBefore;
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const acceptedCursor = useRef<string | null>(null);
  const extendingCursor = useRef<string | null>(null);
  const queryScope = JSON.stringify([lane, before]);
  currentQueryScope.current = queryScope;
  const previousScope = useRef(queryScope);
  if (previousScope.current !== queryScope) {
    previousScope.current = queryScope;
    ++reviewRequest.current;
  }
  useEffect(() => {
    invalidateReview();
    if (!before || extendingCursor.current !== before) {
      setSelected(null);
      setPreview(null);
      reasonForm.reset({ reason: '' });
      setError(false);
    }
    extendingCursor.current = null;
  }, [queryScope]);
  useEffect(
    () => () => {
      ++reviewRequest.current;
      previewAbort.current?.abort();
    },
    []
  );
  const [queueLoading, setQueueLoading] = useState(true);
  const [createdContractId, setCreatedContractId] = useState<string | null>(null);
  const refresh = () => {
    if (contractOwner.current) return;
    invalidateReview();
    if (recordId) setQueueRevision((value) => value + 1);
    else if (queries) {
      queries.setQuery({ cursor: '' });
      if (!before) setQueueRevision((value) => value + 1);
    } else {
      setBefore(null);
      setRevision((value) => value + 1);
    }
  };
  useEffect(() => {
    if (guidanceEditor) return;
    const controller = new AbortController();
    const read = ++queueRead.current;
    queueAbort.current = controller;
    const fresh = () =>
      !controller.signal.aborted &&
      read === queueRead.current &&
      currentQueryScope.current === queryScope &&
      !contractOwner.current;
    trackingAccessDenied.current = false;
    setQueueLoading(true);
    setQueueError(false);
    setQueueDenied(false);
    const query = new URLSearchParams({ lane });
    if (before) query.set('before', before);
    const path = recordId
      ? `/api/admin/solar/requests/${encodeURIComponent(recordId)}/postal`
      : `/api/admin/solar/postal-queue?${query}`;
    void readStaff('solar', recordId ? 'detail' : 'list', path, controller.signal)
      .then(async (response) => {
        if (!fresh()) return null;
        if (!response.ok) throw new Error(String(response.status));
        if (!recordId)
          return response.json() as Promise<{ requests: Row[]; nextBefore: string | null }>;
        const record = (await response.json()) as Row | null;
        if (record?.id !== recordId || typeof record.profile_id !== 'string')
          throw new Error('Invalid postal record');
        return { requests: [record], nextBefore: null };
      })
      .then((value) => {
        if (!fresh() || trackingAccessDenied.current || !value) return;
        const extending =
          !!before &&
          nextBefore === before &&
          acceptedCursor.current !== before &&
          acceptedLane === lane;
        setRows((current) => {
          if (!extending) return value.requests;
          const shown = new Set(current.map((request) => request.id));
          return [...current, ...value.requests.filter((request) => !shown.has(request.id))];
        });
        if (read >= decisionRecoverAfter.current) setDecisionUnconfirmed(false);
        acceptedCursor.current = before;
        setAcceptedLane(lane);
        setNextBefore(value.nextBefore);
      })
      .catch((cause: unknown) => {
        if (!fresh()) return;
        if (
          cause instanceof Error &&
          ['401', '403', ...(recordId ? ['404'] : [])].includes(cause.message)
        ) {
          invalidateReview();
          setRows([]);
          setNextBefore(null);
          setSelected(null);
          setPreview(null);
          setDecisionUnconfirmed(false);
          setQueueDenied(true);
        } else setQueueError(true);
      })
      .finally(() => {
        if (fresh()) setQueueLoading(false);
      });
    return () => controller.abort();
  }, [before, lane, revision, queueRevision, readStaff, recordId, guidanceEditor]);
  useEffect(() => {
    if (!loadGuidance) return;
    const controller = new AbortController();
    const read = ++guidanceRead.current;
    setGuidanceError(false);
    void readStaff('catalogue', 'detail', '/api/admin/solar/postal-guidance', controller.signal)
      .then(async (response) => {
        if (!response.ok) throw new Error('guidance');
        return response.json() as Promise<Guidance>;
      })
      .then((value) => {
        if (controller.signal.aborted) return;
        if (!validPostalGuidance(value)) throw new Error('guidance');
        setGuidance(value);
        guidanceForm.reset(
          postalGuidanceDraft(value),
          guidanceDirty.current
            ? { keepValues: true, keepErrors: true, keepTouched: true }
            : undefined
        );
        if (read >= guidanceRecoverAfter.current) setGuidanceUnconfirmed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setGuidanceError(true);
      });
    return () => controller.abort();
  }, [guidanceRevision, readStaff, loadGuidance]);
  const row = visibleRows.find((item) => item.id === selected);
  function saveGuidance(event: FormEvent<HTMLFormElement>) {
    if (!guidance || busy() || guidanceUnconfirmed || guidanceDenied) {
      event.preventDefault();
      return;
    }
    const generation = reviewRequest.current;
    void guidanceForm.handleSubmit((draft) => {
      if (generation !== reviewRequest.current) return;
      propose({
        title: copy('postalSaveGuidance'),
        description: tSolarStaffRecord('postalGuidanceAudience', locale),
        path: '/api/admin/solar/postal-guidance',
        method: 'PUT',
        body: postalGuidanceBody(draft),
      });
    })(event);
  }
  function prepareDecision(options: {
    requestId: string;
    required: boolean;
    decision: string;
    previewPath: string;
    path: string;
    title: string;
    conflict: string;
    kind: 'postal' | 'final';
  }) {
    if (busy() || decisionUnconfirmed) return;
    const generation = reviewRequest.current;
    const prepare = async (reason: string) => {
      if (generation !== reviewRequest.current) return;
      const request = ++reviewRequest.current;
      preparingRef.current = true;
      setPreparingDecision(true);
      setError(false);
      const body = options.required ? { reason: reason.trim() } : {};
      const previewController = new AbortController();
      previewAbort.current = previewController;
      try {
        const { response, value } = await readWithDeadline(
          previewController.signal,
          async (signal) => {
            const response = await fetch(options.previewPath, {
              signal,
              method: 'POST',
              credentials: 'include',
              headers: withCsrf({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ decision: options.decision, ...body }),
            });
            const value = await response.json().catch(() => null);
            return { response, value };
          }
        );
        if (request !== reviewRequest.current) return;
        if (!response.ok) {
          if (
            options.required &&
            response.status === 400 &&
            value?.error?.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
            Array.isArray(value.error.fields) &&
            value.error.fields.length &&
            value.error.fields.every((field: unknown) => field === 'reason') &&
            reasonFields(['reason'])
          )
            return;
          throw new Error('review');
        }
        if (
          !value ||
          typeof value.hash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(value.hash) ||
          value.data?.requestId !== options.requestId
        )
          throw new Error('review');
        if (decisionEditor) {
          const reviewed = value.data;
          const outcome =
            options.kind === 'postal'
              ? { status: reviewed.postalOutcome, requestStatus: reviewed.requestOutcome }
              : { status: reviewed.outcome };
          if (
            reviewed.reason !== (body.reason ?? null) ||
            !confirmedPostalDecision(outcome, options.path)
          )
            throw new Error('review');
        }
        propose({
          ...(['reject', 'close-no-contract'].includes(options.decision)
            ? { risk: 'destructive' as const }
            : {}),
          title: options.title,
          description: copy('solarFinalNoFinancialChange'),
          path: options.path,
          method: 'POST',
          body: { ...body, expectedReviewHash: value.hash },
          conflictMessage: options.conflict,
          ...(options.kind === 'postal'
            ? { postalReview: value.data as PostalReview }
            : { finalReview: value.data as FinalReview }),
        });
      } catch {
        if (request === reviewRequest.current) setError(true);
      } finally {
        if (previewAbort.current === previewController) previewAbort.current = null;
        if (request === reviewRequest.current) {
          preparingRef.current = false;
          setPreparingDecision(false);
        }
      }
    };
    if (options.required) void reasonForm.handleSubmit((draft) => prepare(draft.reason))();
    else void prepare('');
  }
  function decide(decision: 'confirm-received' | 'mark-incomplete' | 'mark-not-received') {
    if (!row) return;
    const path = `/api/admin/solar/requests/${encodeURIComponent(row.id)}/postal`;
    prepareDecision({
      requestId: row.id,
      required: decision !== 'confirm-received',
      decision: {
        'confirm-received': 'received',
        'mark-incomplete': 'incomplete',
        'mark-not-received': 'not_received',
      }[decision],
      previewPath: `${path}/review`,
      path: `${path}/${decision}`,
      title: copy(solarPostalDecisions[decision].title),
      conflict: copy('postalReviewChanged'),
      kind: 'postal',
    });
  }
  function prepareFinalDecision(decision: FinalDecision, requestId: string) {
    const path = `/api/admin/solar/requests/${encodeURIComponent(requestId)}`;
    const operation = decision === 'close-no-contract' ? decision : (`final-${decision}` as const);
    prepareDecision({
      requestId,
      required: decision !== 'approve',
      decision,
      previewPath: `${path}/final-decision/review`,
      path: `${path}/${operation}`,
      title: copy(solarPostalDecisions[operation].title),
      conflict: copy('solarFinalReviewChanged'),
      kind: 'final',
    });
  }
  const actionGeneration = commandGeneration.current;
  const viewGeneration = reviewRequest.current;
  const decision = decisionEditor && solarPostalDecisions[decisionEditor];
  const reason = decision && 'reason' in decision ? decision : undefined;
  const finalReview = action?.finalReview;
  const postalReview = action?.postalReview;
  const editorTitle =
    recordEditor === 'create-contract'
      ? copy('solarCreateContract')
      : recordEditor === 'tracking'
        ? tSolarStaffRecord('editTracking', locale)
        : undefined;
  const canDecide = !!(decisionEditor && row && availablePostalDecision(decisionEditor, row));
  const requestStatusLabel = row && copy(`status_${row.request_status}`);
  const shipmentStatusLabel = row && copy(`postal_${row.postal_status}`);
  const backToQueue =
    !!createdContractId ||
    (decisionRecorded &&
      (decisionEditor === 'final-reject' || decisionEditor === 'close-no-contract'));
  const guidanceAction = action?.path === '/api/admin/solar/postal-guidance';
  const editorLocked =
    contractLocked ||
    !!action ||
    commandPending ||
    preparingDecision ||
    reasonForm.formState.isSubmitting ||
    guidanceForm.formState.isSubmitting;
  const navigationBlocked = () =>
    commandPendingRef.current ||
    !!actionRef.current ||
    decisionUnconfirmed ||
    !!contractOwner.current;

  const reasonError = reasonForm.formState.errors.reason;
  const focusReason = reasonForm.setFocus;
  useEffect(() => {
    if (!decisionEditor || editorLocked || !reasonError) return;
    const frame = requestAnimationFrame(() => focusReason('reason'));
    return () => cancelAnimationFrame(frame);
  }, [decisionEditor, editorLocked, reasonError, focusReason]);

  function reasonField(label: string, example: string, required: boolean, disabled: boolean) {
    return (
      <FormField
        control={reasonForm.control}
        name="reason"
        render={({ field }) => (
          <FormItem id="solar-postal-reason" className={recordEditorField}>
            <FormLabel>{label}</FormLabel>
            <FormControl>
              <Textarea
                {...field}
                onBlur={undefined}
                dir="auto"
                rows={2}
                required={required}
                aria-required={required || undefined}
                aria-describedby="solar-postal-reason-example"
                disabled={disabled}
                className="min-h-14 max-h-36 resize-y"
              />
            </FormControl>
            {!decisionEditor && <FormDescription>{copy('postalReasonHelp')}</FormDescription>}
            <RecordNoteHelp
              id="solar-postal-reason-example"
              locale={locale}
              length={field.value.trim().length}
              maxLength={SOLAR_POSTAL_REASON_MAX_LENGTH}
            >
              {example}
            </RecordNoteHelp>
            <FormMessage />
          </FormItem>
        )}
      />
    );
  }

  function startFinalReview() {
    if (!row || busy() || decisionUnconfirmed) return;
    propose({
      title: copy('solarStartFinalReview'),
      description: copy('solarFinalNoFinancialChange'),
      path: `/api/admin/solar/requests/${row.id}/start-final-review`,
      method: 'POST',
      finalReview: {
        requestId: row.id,
        currentStatus: row.request_status,
        postalStatus: row.postal_status,
        trackingNumber: row.tracking_number,
        reason: null,
        outcome: 'final_review',
      },
    });
  }

  function runPostalDecision(operation: SolarPostalOperation) {
    if (!row) return;
    switch (operation) {
      case 'start-final-review':
        startFinalReview();
        break;
      case 'final-approve':
        prepareFinalDecision('approve', row.id);
        break;
      case 'final-reject':
        prepareFinalDecision('reject', row.id);
        break;
      case 'close-no-contract':
        prepareFinalDecision('close-no-contract', row.id);
        break;
      case 'confirm-received':
      case 'mark-incomplete':
      case 'mark-not-received':
        decide(operation);
        break;
    }
  }

  function submitPostalDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decisionEditor || !canDecide || decisionRecorded || queueLoading || queueError) return;
    runPostalDecision(decisionEditor);
  }

  const availableDecisions = row
    ? (Object.keys(solarPostalDecisions) as SolarPostalOperation[]).filter((operation) =>
        availablePostalDecision(operation, row)
      )
    : [];
  const primaryDecision = (operation: SolarPostalOperation) =>
    operation === 'confirm-received' ||
    operation === 'start-final-review' ||
    operation === 'final-approve';
  const decisionLoading = preparingDecision || reasonForm.formState.isSubmitting;
  const reasonValidationError = reasonForm.formState.errors.root && (
    <Alert variant="destructive">
      <AlertDescription>{copy('documentValidationUnavailable')}</AlertDescription>
    </Alert>
  );

  const queueRow = 'block w-full rounded-xl border bg-card p-4 text-start hover:border-primary';
  function rowLabel(item: Row) {
    return (
      <>
        <span className="flex flex-wrap items-start justify-between gap-2">
          <bdi className="min-w-0 wrap-anywhere font-semibold">{item.profile_name}</bdi>
          <Badge variant="secondary" className="h-auto whitespace-normal">
            {copy(`postal_${item.postal_status}`)}
          </Badge>
        </span>
        <span className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2 text-xs text-muted-foreground">
          <span className="wrap-anywhere">
            <bdi dir="ltr">{item.id}</bdi>
          </span>
          <time dateTime={item.created_at}>
            {time.format(item.created_at, { dateStyle: 'medium' })}
          </time>
        </span>
      </>
    );
  }

  const trackingEditor = row?.tracking_revision !== undefined && (
    <SolarPostalTrackingEditor
      key={recordEditor ? row.id : `${row.id}:${row.tracking_revision}`}
      requestId={row.id}
      standalone={!!recordEditor}
      editorPage={!!recordEditor}
      onSaved={refresh}
      onDenied={() => {
        trackingAccessDenied.current = true;
        invalidateReview();
        setRows([]);
        setNextBefore(null);
        setSelected(null);
        setPreview(null);
        setQueueDenied(true);
      }}
    />
  );
  const contractEditor = row?.request_status === 'approved' && !createdContractId && (
    <SolarContractForm
      key={row.id}
      requestId={row.id}
      profileId={row.profile_id}
      editorPage={!!recordEditor}
      scopeKey={JSON.stringify([queryScope, row])}
      coordination={{
        blocked: () => busy() || decisionUnconfirmed || guidanceUnconfirmed || guidanceDenied,
        acquire: (owner) => {
          if (
            viewGeneration !== reviewRequest.current ||
            busy() ||
            decisionUnconfirmed ||
            guidanceUnconfirmed ||
            guidanceDenied
          )
            return false;
          contractOwner.current = owner;
          setContractLocked(true);
          ++queueRead.current;
          queueAbort.current?.abort();
          setQueueLoading(false);
          return true;
        },
        release: (owner) => {
          if (contractOwner.current !== owner) return;
          contractOwner.current = null;
          setContractLocked(false);
        },
      }}
      onDenied={() => {
        if (viewGeneration !== reviewRequest.current) return;
        ++queueRead.current;
        queueAbort.current?.abort();
        invalidateReview();
        setRows((current) => current.filter((item) => item.id !== row.id));
        setSelected(null);
        setPreview(null);
        reasonForm.reset({ reason: '' });
        setQueueError(true);
        setQueueLoading(false);
      }}
      onCreated={(contractId) => {
        if (viewGeneration !== reviewRequest.current) return;
        setCreatedContractId(contractId);
        setSelected(null);
        refresh();
      }}
    />
  );
  return (
    <div
      data-slot={
        guidanceEditor ? 'solar-staff-guidance' : recordId ? 'solar-staff-postal' : undefined
      }
      className={recordId || guidanceEditor ? 'mx-auto max-w-3xl space-y-3' : 'space-y-6 px-4 py-8'}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {recordId || guidanceEditor ? (
        <SolarStaffRecordHeader
          stage="postal"
          {...(guidanceEditor && { headingText: tSolarStaffRecord('editPostalGuidance', locale) })}
          {...(decision && { headingText: copy(decision.title) })}
          {...(editorTitle && { headingText: editorTitle })}
          backLink={
            !backToQueue && (decision || recordEditor) && recordId ? (
              <Link
                to="/admin/solar-requests/$requestId/postal/{-$operation}"
                params={{ requestId: recordId, operation: undefined }}
                search={queueSearch ?? {}}
                className="touch-action text-sm text-primary underline underline-offset-4"
                aria-disabled={navigationBlocked() || undefined}
                onClick={(event) => {
                  if (navigationBlocked()) event.preventDefault();
                }}
              >
                {tSolarStaffRecord('backToShipmentReview', locale)}
              </Link>
            ) : undefined
          }
          search={queueSearch ?? {}}
          blocked={navigationBlocked}
          draft={
            guidanceEditor
              ? { dirty: () => guidanceDirty.current, onLeaveAttempt: invalidateReview }
              : reason
                ? {
                    dirty: () => !decisionRecorded && !!reasonForm.getValues('reason'),
                    onLeaveAttempt: invalidateReview,
                  }
                : undefined
          }
          reference={
            guidanceEditor
              ? tSolarStaffRecord('postalGuidanceAudience', locale)
              : !decision &&
                row && (
                  <>
                    <bdi>{row.profile_name}</bdi>
                    <bdi dir="ltr">{row.id}</bdi>
                  </>
                )
          }
          action={
            !decision &&
            !recordEditor &&
            row && (
              <ListRefreshButton
                label={tSolarStaffRecord('refresh', locale)}
                disabled={editorLocked || decisionUnconfirmed}
                onClick={refresh}
              />
            )
          }
        />
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-2" data-toast-anchor>
          <h1 className="text-3xl font-semibold">{copy('postalStaffTitle')}</h1>
          {queueSearch !== undefined && (
            <Link
              to="/admin/solar-requests/$requestId/postal/{-$operation}"
              params={{ requestId: 'guidance', operation: undefined }}
              search={queueSearch}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {tSolarStaffRecord('editPostalGuidance', locale)}
            </Link>
          )}
        </header>
      )}
      {time.notice}
      {recordId && row && !decision && !recordEditor && (
        <Link
          to="/admin/solar-requests/$requestId/{-$operation}/{-$documentId}"
          params={{ requestId: recordId, operation: undefined, documentId: undefined }}
          className="touch-action text-sm text-primary underline underline-offset-4"
          aria-disabled={navigationBlocked() || undefined}
          onClick={(event) => {
            if (navigationBlocked()) event.preventDefault();
          }}
        >
          {tSolarStaffRecord('openDocuments', locale)}
        </Link>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {copy(decisionUnconfirmed ? 'postalDecisionUnconfirmed' : 'postalError')}
          </AlertDescription>
        </Alert>
      )}
      {decisionUnconfirmed && (
        <Button
          type="button"
          variant="outline"
          disabled={editorLocked}
          onClick={() => {
            if (!contractOwner.current) setQueueRevision((value) => value + 1);
          }}
        >
          {copy('postalDecisionReload')}
        </Button>
      )}
      {createdContractId && (
        <p role="status">
          {copy('solarContractCreated')}{' '}
          <a
            className="underline"
            href={`/admin/contracts/${encodeURIComponent(createdContractId)}`}
          >
            {copy('solarViewContract')}
          </a>
          {recordId && (
            <Link
              to="/admin/solar-requests/$requestId/construction/{-$operation}"
              params={{ requestId: recordId }}
              className="touch-action ms-3 text-primary underline underline-offset-4"
            >
              {tSolarStaffRecord('openConstruction', locale)}
            </Link>
          )}
        </p>
      )}
      {showQueue && (
        <section className="space-y-3 rounded-xl border p-5">
          <h2 className="text-xl font-semibold">{copy('postalStaffQueue')}</h2>
          <ListPage>
            <ListPage.Toolbar
              filters={
                <div className="max-w-xs space-y-1">
                  <label htmlFor="solar-postal-lane">{copy('postalLane')}</label>
                  <NativeSelect
                    id="solar-postal-lane"
                    className="w-full"
                    value={lane}
                    disabled={commandPending || contractLocked}
                    onChange={(event) => changeLane(event.target.value)}
                  >
                    <option value="needs_staff">{copy('postalLaneAction')}</option>
                    <option value="waiting_customer">{copy('postalLaneWaiting')}</option>
                    <option value="all">{copy('postalLaneAll')}</option>
                  </NativeSelect>
                </div>
              }
            />
            <ListPage.Content
              loading={queueLoading || contractLocked}
              error={queueError || queueDenied}
              empty={!visibleRows.length}
              retainContent={!!visibleRows.length && !queueDenied}
              loadingView={<RecordListSkeleton label={copy('loading')} view="card" headings={[]} />}
              errorView={
                queueDenied ? (
                  <p role="alert">{copy('staffQueueForbidden')}</p>
                ) : (
                  <div className="space-y-2">
                    <p role="alert">{copy('staffQueueLoadError')}</p>
                    <Button
                      variant="outline"
                      disabled={contractLocked}
                      onClick={() => {
                        if (!contractOwner.current) setQueueRevision((v) => v + 1);
                      }}
                    >
                      {copy('retry')}
                    </Button>
                  </div>
                )
              }
              emptyView={
                lane === 'all' || before ? (
                  <p>{copy('postalStaffEmptyAll')}</p>
                ) : (
                  <QueueEmptyState
                    locale={locale}
                    message={copy(
                      lane === 'waiting_customer' ? 'postalStaffEmptyWaiting' : 'postalStaffEmpty'
                    )}
                    alternatives={[
                      {
                        value: otherLane,
                        label: copy(
                          otherLane === 'waiting_customer'
                            ? 'postalLaneWaiting'
                            : 'postalLaneAction'
                        ),
                        path: `/api/admin/solar/postal-queue?lane=${otherLane}`,
                      },
                    ]}
                    hasResults={(body) => {
                      const requests = (body as { requests?: unknown } | null)?.requests;
                      return (
                        Array.isArray(requests) &&
                        requests.some(
                          (row) => typeof row?.id === 'string' && typeof row.profile_id === 'string'
                        )
                      );
                    }}
                    select={changeLane}
                    all={() => changeLane('all')}
                    disabled={commandPending || contractLocked}
                  />
                )
              }
            >
              <ul className="space-y-3">
                {visibleRows.map((item) => (
                  <li key={item.id}>
                    {queueSearch ? (
                      <Link
                        to="/admin/solar-requests/$requestId/postal/{-$operation}"
                        params={{ requestId: item.id, operation: undefined }}
                        search={queueSearch}
                        className={queueRow}
                      >
                        {rowLabel(item)}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={commandPending || contractLocked}
                        className={`${queueRow} ${selected === item.id ? 'border-primary' : ''}`}
                        onClick={() => {
                          if (
                            contractOwner.current ||
                            (preparingRef.current && !reasonForm.isSubmissionPending()) ||
                            commandPendingRef.current
                          )
                            return;
                          invalidateReview();
                          setSelected(item.id);
                          setPreview(null);
                          reasonForm.reset({ reason: '' });
                        }}
                      >
                        {rowLabel(item)}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </ListPage.Content>
            <ListPage.Pagination
              kind="cursor"
              hasMore={
                !!nextBefore &&
                !queueError &&
                !queueDenied &&
                (acceptedCursor.current !== before ||
                  (nextBefore !== before && (!queries || queries.canAdvance(nextBefore))))
              }
              loading={queueLoading || contractLocked}
              label={copy('postalStaffQueue')}
              nextLabel={copy('moreRequests')}
              onNext={() => {
                if (contractOwner.current || commandPendingRef.current || preparingRef.current)
                  return;
                if (nextBefore === before && acceptedCursor.current !== before) {
                  setQueueRevision((value) => value + 1);
                  return;
                }
                extendingCursor.current = nextBefore;
                if (queries && nextBefore) queries.next(nextBefore);
                else setBefore(nextBefore);
              }}
            />
          </ListPage>
        </section>
      )}
      {recordId &&
        !decisionRecorded &&
        !createdContractId &&
        (!row && queueLoading ? (
          <RecordDetailSkeleton label={copy('loading')} />
        ) : queueDenied ? (
          <p role="alert">{copy('staffQueueForbidden')}</p>
        ) : queueError ? (
          <div role="alert" className="space-y-2">
            <p>{tSolarStaffRecord('postalLoadError', locale)}</p>
            <Button variant="outline" onClick={() => setQueueRevision((v) => v + 1)}>
              {copy('retry')}
            </Button>
          </div>
        ) : null)}
      {decisionRecorded && (
        <p role="status" className="rounded-xl border bg-card px-4 py-3 text-sm font-medium">
          {confirmationText('recorded', locale)}
        </p>
      )}
      {row && decision && !decisionRecorded && (
        <Form {...reasonForm}>
          <form
            aria-label={copy(decision.title)}
            onSubmit={submitPostalDecision}
            onFocus={keepRecordFieldVisible}
            noValidate
            className={recordEditorFormSurface}
          >
            <RecordEditorSection title={tSolarStaffRecord('shipmentContext', locale)}>
              <div className="space-y-2.5 rounded-lg bg-muted/50 p-3">
                <p className="wrap-anywhere font-medium" dir="auto">
                  {row.profile_name}
                </p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-sm sm:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">
                      {copy('solarFinalCurrentStatus')}
                    </dt>
                    <dd>{requestStatusLabel}</dd>
                  </div>
                  {shipmentStatusLabel !== requestStatusLabel && (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{copy('postalStatus')}</dt>
                      <dd>{shipmentStatusLabel}</dd>
                    </div>
                  )}
                  {row.tracking_number && (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{copy('postalTracking')}</dt>
                      <dd className="wrap-anywhere">
                        <bdi dir="ltr">{row.tracking_number}</bdi>
                      </dd>
                    </div>
                  )}
                  {decisionEditor === 'confirm-received' && row.courier && (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{copy('postalCourier')}</dt>
                      <dd className="wrap-anywhere">
                        <bdi>{row.courier}</bdi>
                      </dd>
                    </div>
                  )}
                  {decisionEditor === 'confirm-received' && row.send_date && (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{copy('postalSendDate')}</dt>
                      <dd>{postalCalendarDate(row.send_date, locale)}</dd>
                    </div>
                  )}
                </dl>
              </div>
              {canDecide && row.receipt_image_id && (
                <SolarPostalReceiptPreview
                  requestId={row.id}
                  profileId={row.profile_id}
                  receiptId={row.receipt_image_id}
                  staff
                  disabled={editorLocked || decisionUnconfirmed}
                />
              )}
              {!reason && canDecide && (
                <div className="space-y-1 border-s-2 border-primary/40 ps-3 text-sm">
                  <p className="font-medium">{tSolarStaffRecord('decisionOutcome', locale)}</p>
                  <p className="text-muted-foreground">
                    {tSolarStaffRecord(decision.help, locale)}
                  </p>
                </div>
              )}
            </RecordEditorSection>
            <div className="min-w-0 space-y-2.5 px-4 py-3 empty:hidden sm:px-6">
              {canDecide ? (
                <>
                  {reason && (
                    <p className="text-sm text-muted-foreground">
                      {tSolarStaffRecord(decision.help, locale)}
                    </p>
                  )}
                  {reasonValidationError}
                  {reason &&
                    reasonField(
                      tSolarStaffRecord(reason.reason, locale),
                      tSolarStaffRecord(reason.example, locale),
                      true,
                      commandPending || decisionUnconfirmed
                    )}
                </>
              ) : (
                <p role="alert" className="text-sm">
                  {tSolarStaffRecord('decisionUnavailable', locale)}
                </p>
              )}
            </div>
            {canDecide && (
              <StickyRecordEditorActions>
                {reason &&
                  reasonForm.formState.isDirty &&
                  !editorLocked &&
                  !decisionUnconfirmed && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        reasonForm.reset({ reason: '' });
                        setError(false);
                        requestAnimationFrame(() => reasonForm.setFocus('reason'));
                      }}
                    >
                      {tSolarStaffRecord('clearNote', locale)}
                    </Button>
                  )}
                <Button
                  type="submit"
                  disabled={editorLocked || decisionUnconfirmed || queueLoading || queueError}
                  loading={decisionLoading}
                >
                  {tSolarStaffRecord('reviewDecision', locale)}
                </Button>
              </StickyRecordEditorActions>
            )}
          </form>
        </Form>
      )}
      {recordEditor === 'tracking' && trackingEditor}
      {recordEditor === 'create-contract' && contractEditor && (
        <Suspense fallback={<LoadingStatus>{copy('loading')}</LoadingStatus>}>
          {contractEditor}
        </Suspense>
      )}
      {row &&
        !queueError &&
        !queueDenied &&
        recordEditor &&
        !createdContractId &&
        !(recordEditor === 'tracking' ? trackingEditor : contractEditor) && (
          <p role="alert" className="rounded-lg border bg-card px-4 py-3 text-sm">
            {tSolarStaffRecord(
              recordEditor === 'tracking' ? 'trackingUnavailable' : 'contractUnavailable',
              locale
            )}
          </p>
        )}
      {row && !decision && !recordEditor && (
        <section role="group" aria-label={copy('postalShipment')} className="space-y-3">
          <div className={recordEditorSurface}>
            <RecordEditorSection title={copy('postalShipment')}>
              <dl className="flex flex-wrap gap-x-8 gap-y-3 rounded-lg bg-muted/40 p-3">
                <div className="min-w-0 space-y-1">
                  <dt className="text-sm text-muted-foreground">{copy('postalStatus')}</dt>
                  <dd>
                    <Badge variant="secondary" className="h-auto whitespace-normal">
                      {shipmentStatusLabel}
                    </Badge>
                  </dd>
                </div>
                {recordId && (
                  <div className="min-w-0 space-y-1">
                    <dt className="text-sm text-muted-foreground">
                      {copy('solarFinalCurrentStatus')}
                    </dt>
                    <dd className="text-sm font-medium">{requestStatusLabel}</dd>
                  </div>
                )}
              </dl>
              <dl className={recordEditorGrid}>
                {row.courier && (
                  <div>
                    <dt className="text-sm text-muted-foreground">{copy('postalCourier')}</dt>
                    <dd>{row.courier}</dd>
                  </div>
                )}
                {row.tracking_number && (
                  <div>
                    <dt className="text-sm text-muted-foreground">{copy('postalTracking')}</dt>
                    <dd className="wrap-anywhere">
                      <bdi dir="ltr">{row.tracking_number}</bdi>
                    </dd>
                  </div>
                )}
                {row.send_date && (
                  <div>
                    <dt className="text-sm text-muted-foreground">{copy('postalSendDate')}</dt>
                    <dd>{postalCalendarDate(row.send_date, locale)}</dd>
                  </div>
                )}
                {row.staff_notes && (
                  <div className="sm:col-span-2">
                    <dt className="text-sm text-muted-foreground">{copy('postalStaffNotes')}</dt>
                    <dd className="wrap-anywhere">{row.staff_notes}</dd>
                  </div>
                )}
              </dl>
              {row.receipt_image_id && (
                <button
                  type="button"
                  className="underline"
                  onClick={() => setPreview(row.receipt_image_id)}
                >
                  {copy('preview')}
                </button>
              )}
              {preview && (!recordId || row.receipt_image_id === preview) && (
                <Suspense fallback={<LoadingStatus>{copy('loading')}</LoadingStatus>}>
                  <DocumentDetail
                    id={preview}
                    staff
                    onClose={() => setPreview(null)}
                    onChanged={refresh}
                    onPrevious={setPreview}
                    onReplace={() => {}}
                    allowReplacement={false}
                  />
                </Suspense>
              )}
            </RecordEditorSection>
          </div>
          {!recordId && trackingEditor}
          {recordId &&
            (row.tracking_revision !== undefined || row.request_status === 'approved') && (
              <div className="flex flex-wrap gap-2">
                {row.tracking_revision !== undefined && (
                  <Link
                    to="/admin/solar-requests/$requestId/postal/{-$operation}"
                    params={{ requestId: recordId, operation: 'tracking' }}
                    search={queueSearch ?? {}}
                    className={buttonVariants({ variant: 'outline', size: 'sm' })}
                    aria-disabled={navigationBlocked() || undefined}
                    onClick={(event) => {
                      if (navigationBlocked()) event.preventDefault();
                    }}
                  >
                    {tSolarStaffRecord('editTracking', locale)}
                  </Link>
                )}
                {row.request_status === 'approved' && (
                  <Link
                    to="/admin/solar-requests/$requestId/postal/{-$operation}"
                    params={{ requestId: recordId, operation: 'create-contract' }}
                    search={queueSearch ?? {}}
                    className={buttonVariants({
                      size: 'sm',
                      className: 'h-auto min-h-9 whitespace-normal',
                    })}
                    aria-disabled={navigationBlocked() || undefined}
                    onClick={(event) => {
                      if (navigationBlocked()) event.preventDefault();
                    }}
                  >
                    {copy('solarCreateContract')}
                  </Link>
                )}
              </div>
            )}
          {recordId
            ? Object.keys(solarPostalDecisions).some((key) =>
                availablePostalDecision(key as SolarPostalOperation, row)
              ) && (
                <div className={recordEditorSurface}>
                  <RecordEditorSection
                    title={tSolarStaffRecord(
                      row.postal_status === 'shipped' ? 'shipmentDecision' : 'finalDecision',
                      locale
                    )}
                  >
                    <div className="flex flex-wrap gap-2">
                      {availableDecisions.map((operation) => (
                        <Link
                          key={operation}
                          to="/admin/solar-requests/$requestId/postal/{-$operation}"
                          params={{ requestId: recordId, operation }}
                          search={queueSearch ?? {}}
                          className={buttonVariants({
                            variant: primaryDecision(operation) ? 'default' : 'outline',
                            size: 'sm',
                            className: 'h-auto min-h-9 max-w-full whitespace-normal',
                          })}
                          aria-disabled={navigationBlocked() || undefined}
                          onClick={(event) => {
                            if (navigationBlocked()) event.preventDefault();
                          }}
                        >
                          {copy(solarPostalDecisions[operation].title)}
                        </Link>
                      ))}
                    </div>
                  </RecordEditorSection>
                </div>
              )
            : (row.postal_status === 'shipped' ||
                ['postal_documents_received', 'final_review', 'approved'].includes(
                  row.request_status
                )) && (
                <div className={recordEditorSurface}>
                  <RecordEditorSection
                    title={tSolarStaffRecord(
                      row.postal_status === 'shipped' ? 'shipmentDecision' : 'finalDecision',
                      locale
                    )}
                  >
                    {(row.postal_status === 'shipped' ||
                      row.request_status !== 'postal_documents_received') && (
                      <Form {...reasonForm}>
                        {reasonValidationError}
                        {reasonField(
                          copy('reason'),
                          tSolarStaffRecord(
                            row.postal_status === 'shipped'
                              ? 'shipmentNoteExample'
                              : 'finalNoteExample',
                            locale
                          ),
                          row.request_status === 'approved',
                          editorLocked || decisionUnconfirmed
                        )}
                      </Form>
                    )}
                  </RecordEditorSection>
                  <RecordEditorActions>
                    {availableDecisions.map((operation) => (
                      <Button
                        key={operation}
                        type="button"
                        variant={
                          primaryDecision(operation)
                            ? 'default'
                            : operation === 'final-reject'
                              ? 'destructive'
                              : 'outline'
                        }
                        loading={operation !== 'start-final-review' && decisionLoading}
                        disabled={editorLocked || decisionUnconfirmed}
                        onClick={() => runPostalDecision(operation)}
                      >
                        {copy(solarPostalDecisions[operation].title)}
                      </Button>
                    ))}
                  </RecordEditorActions>
                </div>
              )}
          {!recordId && contractEditor && (
            <Suspense fallback={<LoadingStatus>{copy('loading')}</LoadingStatus>}>
              {contractEditor}
            </Suspense>
          )}
        </section>
      )}
      {guidanceEditor && !guidance && !guidanceError && (
        <LoadingStatus>{copy('loading')}</LoadingStatus>
      )}
      {guidanceError && (
        <div role="alert" className="space-y-2">
          <p>{copy('staffGuidanceLoadError')}</p>
          <Button
            variant="outline"
            disabled={contractLocked}
            onClick={() => {
              if (!contractOwner.current) setGuidanceRevision((v) => v + 1);
            }}
          >
            {copy('retry')}
          </Button>
        </div>
      )}
      {guidance && (
        <Form {...guidanceForm}>
          <div
            role="group"
            aria-label={copy('postalGuidance')}
            className="mx-auto w-full max-w-3xl"
          >
            <form
              className={recordEditorFormSurface}
              onSubmit={saveGuidance}
              onFocus={keepRecordFieldVisible}
              noValidate
            >
              {(!guidanceEditor ||
                guidanceForm.formState.errors.root ||
                guidanceUnconfirmed ||
                guidanceDenied) && (
                <div className="space-y-2 border-b px-4 py-3 sm:px-6">
                  {!guidanceEditor && (
                    <h2 className="text-base font-semibold">{copy('postalGuidance')}</h2>
                  )}
                  {guidanceForm.formState.errors.root && (
                    <Alert variant="destructive">
                      <AlertDescription>{copy('documentValidationUnavailable')}</AlertDescription>
                    </Alert>
                  )}
                  {(guidanceUnconfirmed || guidanceDenied) && (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {copy(
                          guidanceDenied ? 'postalGuidanceForbidden' : 'postalGuidanceUnconfirmed'
                        )}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
              <RecordEditorSection
                title={tSolarStaffRecord('customerInstructions', locale)}
                description={
                  <span id="solar-postal-guidance-limits">{copy('documentGuidanceHelp')}</span>
                }
              >
                <div className={recordEditorGrid}>
                  <SolarGuidanceField
                    form={guidanceForm}
                    name="fa"
                    id="solar-postal-guidance-fa"
                    label={copy('postalGuidance_fa')}
                    maxLength={SOLAR_GUIDANCE_LIMITS.instructions}
                    direction="rtl"
                    descriptionId="solar-postal-guidance-limits"
                    disabled={editorLocked || guidanceDenied}
                    required
                  />
                  <SolarGuidanceField
                    form={guidanceForm}
                    name="en"
                    id="solar-postal-guidance-en"
                    label={copy('postalGuidance_en')}
                    maxLength={SOLAR_GUIDANCE_LIMITS.instructions}
                    direction="ltr"
                    descriptionId="solar-postal-guidance-limits"
                    disabled={editorLocked || guidanceDenied}
                    required
                  />
                </div>
              </RecordEditorSection>
              <RecordEditorSection title={tSolarStaffRecord('postalDestination', locale)}>
                <div className={recordEditorGrid}>
                  <SolarGuidanceField
                    form={guidanceForm}
                    name="destinationAddress"
                    id="solar-postal-guidance-destination-address"
                    label={copy('postalGuidance_destinationAddress')}
                    maxLength={SOLAR_GUIDANCE_LIMITS.destinationAddress}
                    direction="auto"
                    help={copy('postalAddressHelp')}
                    disabled={editorLocked || guidanceDenied}
                  />
                  <SolarGuidanceField
                    form={guidanceForm}
                    name="contactDetails"
                    id="solar-postal-guidance-contact-details"
                    label={copy('postalGuidance_contactDetails')}
                    maxLength={SOLAR_GUIDANCE_LIMITS.contactDetails}
                    direction="auto"
                    help={copy('postalContactHelp')}
                    disabled={editorLocked || guidanceDenied}
                  />
                </div>
              </RecordEditorSection>
              <SolarGuidanceItems
                title={tSolarStaffRecord('requiredOriginals', locale)}
                rows={guidanceItems.fields}
                disabled={editorLocked || guidanceDenied}
                error={
                  guidanceForm.formState.errors.items?.root?.message ??
                  guidanceForm.formState.errors.items?.message
                }
                onAdd={() =>
                  guidanceItems.append(
                    { fa: '', en: '' },
                    { focusName: `items.${guidanceItems.fields.length}.${locale}` }
                  )
                }
                onMove={guidanceItems.move}
                onRemove={guidanceItems.remove}
                renderField={(index, language, label) => (
                  <SolarGuidanceField
                    form={guidanceForm}
                    name={`items.${index}.${language}`}
                    id={`solar-postal-guidance-item-${index}-${language}`}
                    label={label}
                    maxLength={SOLAR_GUIDANCE_LIMITS.documentName}
                    direction={language === 'fa' ? 'rtl' : 'ltr'}
                    disabled={editorLocked || guidanceDenied}
                    required
                  />
                )}
              />
              {guidancePreview}
              <StickyRecordEditorActions>
                {guidanceDirty.current && !guidanceUnconfirmed && !guidanceDenied && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={editorLocked}
                    onClick={() => {
                      if (busy()) return;
                      guidanceForm.reset(postalGuidanceDraft(guidance));
                      requestAnimationFrame(() => guidanceForm.setFocus(locale));
                    }}
                  >
                    {tSolarStaffRecord('restoreSavedGuidance', locale)}
                  </Button>
                )}
                <Button
                  type="submit"
                  loading={guidanceForm.formState.isSubmitting}
                  disabled={editorLocked || guidanceUnconfirmed || guidanceDenied}
                >
                  {copy('postalSaveGuidance')}
                </Button>
                {(guidanceUnconfirmed || guidanceDenied) && (
                  <Button
                    id="solar-postal-guidance-reload"
                    type="button"
                    variant="outline"
                    disabled={editorLocked}
                    onClick={() => {
                      if (!contractOwner.current) setGuidanceRevision((value) => value + 1);
                    }}
                  >
                    {copy('postalGuidanceReload')}
                  </Button>
                )}
              </StickyRecordEditorActions>
            </form>
          </div>
        </Form>
      )}
      {action && (
        <TeamActionDialog
          action={action}
          focusSummary={Boolean(finalReview || postalReview)}
          finalFocus={
            decisionEditor || (guidanceEditor && guidanceAction)
              ? () =>
                  document.querySelector<HTMLElement>(
                    decisionEditor
                      ? '#solar-postal-reason[aria-invalid="true"]'
                      : '[data-slot="solar-staff-guidance"] [aria-invalid="true"]'
                  ) ?? true
              : undefined
          }
          confirmationDisabled={
            guidanceAction ? guidanceUnconfirmed || guidanceDenied : decisionUnconfirmed
          }
          onPendingChange={(pending) => {
            if (actionGeneration === reviewRequest.current) {
              commandPendingRef.current = pending;
              setCommandPending(pending);
            }
          }}
          onValidationError={(fields) => {
            if (actionGeneration !== reviewRequest.current) return false;
            return guidanceAction
              ? guidanceFields(
                  guidanceErrorPaths(fields, 'originals', !!guidanceItems.fields.length)
                )
              : !!(action.body as { reason?: string } | undefined)?.reason &&
                  !!fields.length &&
                  fields.every((field) => field === 'reason') &&
                  reasonFields(['reason']);
          }}
          onUnconfirmed={() => {
            if (actionGeneration !== reviewRequest.current) return;
            if (guidanceAction) {
              guidanceRecoverAfter.current = guidanceRead.current + 1;
              setGuidanceUnconfirmed(true);
            } else {
              decisionRecoverAfter.current = queueRead.current + 1;
              setDecisionUnconfirmed(true);
              setError(true);
            }
          }}
          onDenied={() => {
            if (actionGeneration !== reviewRequest.current) return;
            if (guidanceAction) setGuidanceDenied(true);
            else {
              trackingAccessDenied.current = true;
              invalidateReview();
              setRows([]);
              setSelected(null);
              setPreview(null);
              setQueueDenied(true);
            }
          }}
          onClose={() => {
            if (actionGeneration === reviewRequest.current) invalidateReview();
          }}
          summary={
            finalReview ? (
              <FinancialReviewSummary
                title={copy('solarFinalReviewTitle')}
                compact
                totalFirst
                total={{
                  label: copy('solarFinalOutcome'),
                  value: copy(`status_${finalReview.outcome}`),
                }}
                rows={[
                  {
                    id: 'postal',
                    label: copy('postalStatus'),
                    value: finalReview.postalStatus
                      ? copy(`postal_${finalReview.postalStatus}`)
                      : copy('solarFinalNotAvailable'),
                  },
                  ...(finalReview.trackingNumber
                    ? [
                        {
                          id: 'tracking',
                          label: copy('postalTracking'),
                          value: <bdi dir="ltr">{finalReview.trackingNumber}</bdi>,
                        },
                      ]
                    : []),
                  ...(finalReview.reason
                    ? [
                        {
                          id: 'reason',
                          label: reason ? tSolarStaffRecord(reason.reason, locale) : copy('reason'),
                          value: (
                            <span
                              dir="auto"
                              className="inline-block whitespace-pre-wrap text-start wrap-anywhere"
                            >
                              {finalReview.reason}
                            </span>
                          ),
                        },
                      ]
                    : []),
                ]}
              >
                <FinancialReviewDisclosure
                  label={copy('details')}
                  rows={[
                    {
                      id: 'request',
                      label: copy('staffRequest'),
                      value: finalReview.requestId,
                    },
                    {
                      id: 'status',
                      label: copy('solarFinalCurrentStatus'),
                      value: copy(`status_${finalReview.currentStatus}`),
                    },
                  ]}
                />
              </FinancialReviewSummary>
            ) : postalReview ? (
              <FinancialReviewSummary
                title={copy('postalReviewTitle')}
                compact
                totalFirst
                total={{
                  label: copy('solarFinalOutcome'),
                  value: copy(`status_${postalReview.requestOutcome}`),
                }}
                rows={[
                  {
                    id: 'postal-outcome',
                    label: copy('postalReviewOutcome'),
                    value: copy(`postal_${postalReview.postalOutcome}`),
                  },
                  {
                    id: 'courier',
                    label: copy('postalCourier'),
                    value: postalReview.courier ?? copy('solarFinalNotAvailable'),
                  },
                  {
                    id: 'tracking',
                    label: copy('postalTracking'),
                    value: postalReview.trackingNumber ? (
                      <bdi dir="ltr">{postalReview.trackingNumber}</bdi>
                    ) : (
                      copy('solarFinalNotAvailable')
                    ),
                  },
                  {
                    id: 'send-date',
                    label: copy('postalSendDate'),
                    value:
                      (typeof postalReview.sendDate === 'string'
                        ? postalCalendarDate(postalReview.sendDate, locale)
                        : null) ?? copy('solarFinalNotAvailable'),
                  },
                ]}
                notice={
                  !postalReview.receiptImageId ? (
                    copy('postalNoReceipt')
                  ) : typeof postalReview.receiptImageId === 'string' &&
                    row?.id === postalReview.requestId ? (
                    <SolarPostalReceiptPreview
                      requestId={postalReview.requestId}
                      profileId={row.profile_id}
                      receiptId={postalReview.receiptImageId}
                      staff
                      disabled={commandPending || decisionUnconfirmed}
                    />
                  ) : undefined
                }
              >
                {postalReview.reason && (
                  <dl className="space-y-1 border-t px-4 py-3 text-sm">
                    <dt className="font-medium">
                      {reason ? tSolarStaffRecord(reason.reason, locale) : copy('reason')}
                    </dt>
                    <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                      {postalReview.reason}
                    </dd>
                  </dl>
                )}
                <FinancialReviewDisclosure
                  label={copy('details')}
                  rows={[
                    {
                      id: 'request',
                      label: copy('staffRequest'),
                      value: postalReview.requestId,
                    },
                    {
                      id: 'request-status',
                      label: copy('solarFinalCurrentStatus'),
                      value: copy(`status_${postalReview.currentRequestStatus}`),
                    },
                    {
                      id: 'postal-status',
                      label: copy('postalStatus'),
                      value: copy(`postal_${postalReview.currentPostalStatus}`),
                    },
                    ...(postalReview.receiptImageId
                      ? [
                          {
                            id: 'receipt',
                            label: copy('postalReceipt'),
                            value: postalReview.receiptImageId,
                          },
                        ]
                      : []),
                  ]}
                />
              </FinancialReviewSummary>
            ) : undefined
          }
          onSuccess={async (receipt) => {
            if (actionGeneration !== reviewRequest.current) return;
            if (guidanceAction) {
              const expected = action.body as Guidance;
              if (!confirmedPostalGuidance(receipt, expected)) throw new Error('guidance receipt');
              setGuidance(expected);
              guidanceForm.reset(postalGuidanceDraft(expected));
              setGuidanceUnconfirmed(false);
              invalidateReview();
            } else {
              if (!confirmedPostalDecision(receipt, action.path)) throw new Error('postal receipt');
              if (decisionEditor) setDecisionRecorded(true);
              setError(false);
              refresh();
              reasonForm.reset({ reason: '' });
            }
            return confirmationText('recorded', locale);
          }}
        />
      )}
    </div>
  );
}
