import { ArrowLeft, ArrowRight, Eye as TableEyeIcon } from 'lucide-react';
import { TableActionIcon } from '../components/TableActionIcon.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useOwnedStaffServiceRead } from '../hooks/useOwnedStaffServiceRead.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { getRouteApi, Link, Navigate, notFound, useRouterState } from '@tanstack/react-router';
import { ElectricityRejectionPanel } from '../components/ElectricityRejectionPanel.js';
import { ElectricityRawDraftDisclosure } from '../components/ElectricityRawDraftDisclosure.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import { OperationalQueueTable } from '../components/OperationalQueueTable.js';
import { RecordDraftGuard, RecordDraftPrompt } from '../components/RecordDraftGuard.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { CompactFieldFeedback } from '../components/CompactFieldFeedback.js';
import {
  RecordCharacterCount,
  RecordEditorActions,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '@barghsa/i18n/admin-ui';
import { electricityStaffDecisionText } from '@barghsa/i18n/electricity-staff-decision';
import {
  LoadingStatus,
  Alert,
  AlertDescription,
  Textarea,
  Button,
  buttonVariants,
  Card,
  CardContent,
  DualStatusDisplay,
  FinancialReviewSummary,
  Input,
  Label,
  ListPage,
  ListRefreshButton,
  PageHeader,
  ScrollArea,
  StatusBadge,
  StatusTimeline,
  TextCell,
  DateCell,
  NumberCell,
  CurrencyCell,
  StatusCell,
} from '@barghsa/ui';
import { t as appText } from '@barghsa/i18n/app';
import { type ElectricityStaffDecisionReview } from '@barghsa/shared/finance';
import { ErrorCodes } from '@barghsa/shared/errors';
import { Form, FormControl, FormField, FormItem, FormLabel, useZodForm } from '@barghsa/ui/form';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import {
  boundStaffDecisionReview,
  confirmedStaffDecision,
  definitiveStaffDecisionRejection,
  staffReasonLimit,
  type StaffReasonDraft,
} from '../lib/electricity-staff-reason-form.js';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { useLocale } from '../hooks/useLocale.js';
import { QueueEmptyState } from '../components/QueueEmptyState.js';
import { ClipboardCheckIcon, GaugeIcon } from 'lucide-react';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { OrderDiscussionSection } from '../components/OrderDiscussionSection.js';
import {
  commercialStatusTone,
  financialStatusTone,
  electricityStatusKey,
} from '../lib/electricity-status-tone.js';
import { electricityTimelineKey, electricityTimelineState } from '../lib/electricity-timeline.js';
import { withCsrf } from '../lib/csrf.js';
import {
  staffOrderId,
  type ElectricityQueueFilters,
  type StaffOrderListQuery,
} from '../lib/staff-order-list-query.js';
import { readWithDeadline } from '../lib/server-query-client.js';

interface ReviewOrder {
  orderId: string;
  profileId: string;
  contractId: string | null;
  contractState: string | null;
  invoiceId: string;
  invoiceState: string;
  customerName: string;
  commercialStatus: string;
  financialStatus: string;
  nextAction: string;
  submittedAt: string;
  periodStart: string;
  periodEnd: string;
  totalKwh: string;
  pricingSnapshot: Record<string, unknown>;
  settingsSnapshot: Record<string, unknown>;
  fullAddress: string;
  contractSnapshot: Record<string, unknown>;
  versionId: string;
  totalIrR: string;
  paidIrR: string;
  ageHours?: number;
  priority?: string;
  latestCommentAt?: string;
  timeline?: Array<{
    id: string;
    event: string;
    at: string;
    actor: string | null;
    actorName?: string | null;
    reason: string | null;
    comment: string | null;
  }>;
  revisionReview?: {
    versionNumber: number;
    staffReason: string | null;
    customerResponse: string | null;
    before: ReviewFacts;
    after: ReviewFacts;
  } | null;
}

interface ReviewFacts {
  periodStart: string | null;
  periodEnd: string | null;
  totalKwh: string | null;
  totalIrR: string | null;
  fullAddress: string | null;
  invoiceId: string | null;
  lines: Array<{ systemKey: string; quantityKwh: string }>;
}

type Decision = 'approve' | 'request-changes' | 'reject';
type ReasonDecision = Exclude<Decision, 'approve'>;
const reasonDecisions = ['request-changes', 'reject'] as const;
function canReviewOrder(decision: Decision, status: string) {
  return decision === 'reject'
    ? ['draft', 'submitted', 'awaiting_staff_review', 'changes_requested', 'approved'].includes(
        status
      )
    : status === 'awaiting_staff_review';
}
interface CapturedDecision {
  action: TeamAction;
  review: ElectricityStaffDecisionReview;
  request: number;
  scope: string;
  attempted: boolean;
  rejected: boolean;
  unconfirmed: boolean;
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function pricingLines(snapshot: Record<string, unknown>) {
  if (!Array.isArray(snapshot.lines)) return [];
  return snapshot.lines.filter(
    (
      line
    ): line is {
      systemKey: string;
      quantityKwh: string;
      unitPriceIrR: string;
      subtotalIrR?: string;
      discountIrR?: string;
      netIrR: string;
      vatIrR: string;
    } =>
      typeof line === 'object' &&
      line !== null &&
      typeof line.systemKey === 'string' &&
      typeof line.quantityKwh === 'string' &&
      typeof line.unitPriceIrR === 'string' &&
      typeof line.netIrR === 'string' &&
      typeof line.vatIrR === 'string'
  );
}

function contractTemplate(snapshot: Record<string, unknown>) {
  const value = snapshot.template;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const template = value as Record<string, unknown>;
  if (
    typeof template.name !== 'string' ||
    typeof template.versionNumber !== 'number' ||
    !Number.isInteger(template.versionNumber) ||
    typeof template.text !== 'string'
  )
    return null;
  return { name: template.name, versionNumber: template.versionNumber, text: template.text };
}

export function ElectricityOrderRecord() {
  const route = getRouteApi('/admin/electricity-orders/$orderId');
  const params = route.useParams();
  const search = route.useSearch();
  const action = useRouterState({
    select: (state) => state.matches.at(-1)?.params.decision,
  });
  const orderId = staffOrderId(params.orderId).toLowerCase();
  const reasonDecision = reasonDecisions.find((decision) => decision === action);
  if (!orderId || (action && !reasonDecision)) throw notFound();
  if (params.orderId !== orderId)
    return reasonDecision ? (
      <Navigate
        to="/admin/electricity-orders/$orderId/decisions/$decision"
        params={{ orderId, decision: reasonDecision }}
        search={search}
        replace
      />
    ) : (
      <Navigate
        to="/admin/electricity-orders/$orderId"
        params={{ orderId }}
        search={search}
        replace
      />
    );
  return (
    <AdminElectricityOrdersPage
      key={orderId}
      recordId={orderId}
      queueSearch={search}
      reasonDecision={reasonDecision}
    />
  );
}

export default function AdminElectricityOrdersPage(
  props: Parameters<typeof OwnedAdminElectricityOrdersPage>[0] = {}
) {
  const profileRevision = useProfileContextRevision();
  const actor = useAccountUser();
  return (
    <OwnedAdminElectricityOrdersPage key={JSON.stringify([actor, profileRevision])} {...props} />
  );
}
function OwnedAdminElectricityOrdersPage({
  queries,
  recordId,
  queueSearch,
  reasonDecision,
}: {
  queries?: StaffOrderListQuery;
  recordId?: string;
  queueSearch?: ElectricityQueueFilters;
  reasonDecision?: ReasonDecision | undefined;
} = {}) {
  const readActor = useAccountUser();
  const readProfileRevision = useProfileContextRevision();
  const readStaff = useOwnedStaffServiceRead(readActor, readProfileRevision);
  const locale = useLocale();
  const actor = useAccountUser();
  const formCopy = (key: string) => appText(`electricity.staffReasonForm.${key}`, locale);
  const reasonText = electricityStaffDecisionText(locale);
  const time = useAccountTime(locale);
  const numbers = useNumberFormatting(locale);
  const copy = (key: string) => t(`admin.electricityOrders.${key}`, locale);
  const statusLabel = (status: string, kind: 'commercial' | 'financial') => {
    const key = `${kind}.${status}`;
    const label = copy(key);
    return label === `admin.electricityOrders.${key}`
      ? appText(electricityStatusKey(status, kind), locale)
      : label;
  };
  const periodText = (start: string, end: string) => {
    const day = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;
    return `${time.format(start, day)} – ${time.format(new Date(new Date(end).getTime() - 1), day)}`;
  };
  const [accepted, setAccepted] = useState<{
    criteria: string;
    actor: string | null;
    cursor: string | null;
    orders: ReviewOrder[];
    nextAfter: string | null;
  } | null>(null);
  const [localAfter, setLocalAfter] = useState<string | null>(null);
  const after = queries ? queries.queue.query.cursor || null : localAfter;
  const setAfter = (value: string | null) =>
    queries ? queries.queue.setQuery({ cursor: value ?? '' }) : setLocalAfter(value);
  const [localSelected, setLocalSelected] = useState<string | null>(
    () => staffOrderId(new URLSearchParams(window.location.search).get('orderId')) || null
  );
  const selectedId =
    recordId ?? (queries ? queries.selected : localSelected)?.toLowerCase() ?? null;
  const setSelectedId = (id: string | null, replace = false) => {
    if (recordId) return;
    if (queries) queries.select(id, replace);
    else setLocalSelected(id);
  };
  const [lookupId, setLookupId] = useState(
    () => new URLSearchParams(window.location.search).get('orderId') ?? ''
  );
  const [lookupInvalid, setLookupInvalid] = useState(false);
  const [localView, setLocalView] = useState<'review' | 'conversations'>('review');
  const queueView = queries?.queue.query.filters.view || queueSearch?.view || localView;
  const otherView = queueView === 'review' ? 'conversations' : 'review';
  function changeQueueView(view: 'review' | 'conversations') {
    if (queueView === view || pending.current || action || uncertain) return;
    if (queries) queries.changeLane(view);
    else {
      setLocalView(view);
      setLocalAfter(null);
      setSelectedId(null);
    }
  }
  const showQueue = !recordId;
  const orders =
    accepted?.criteria === queueView && accepted.actor === actor ? accepted.orders : [];
  const nextAfter =
    accepted?.criteria === queueView && accepted.actor === actor ? accepted.nextAfter : null;
  const [loadedDetail, setDetail] = useState<ReviewOrder | null>(null);
  const [detailScope, setDetailScope] = useState('');
  const scope = JSON.stringify([actor, selectedId, recordId ? null : queueView]);
  const detail =
    loadedDetail?.orderId === selectedId && detailScope === scope ? loadedDetail : null;
  const [detailError, setDetailError] = useState(false);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [decisionReview, setDecisionReview] = useState<ElectricityStaffDecisionReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const reviewRequest = useRef(0);
  const previewAbort = useRef<AbortController | null>(null);
  const currentScope = useRef(scope);
  const currentActor = useRef(actor);
  const accessDenied = useRef(false);
  if (currentActor.current !== actor) {
    currentActor.current = actor;
    accessDenied.current = false;
  }
  if (currentScope.current !== scope) {
    currentScope.current = scope;
    ++reviewRequest.current;
  }
  const schemaRequest = reviewRequest.current;
  const form = useZodForm<StaffReasonDraft>(
    async () => {
      const schemas = await import('../lib/electricity-staff-reason-form-schemas.js');
      return schemaRequest === reviewRequest.current
        ? schemas.staffReasonSchema(formCopy('invalid'), reasonText.reasonTooLong)
        : schemas.inactiveStaffReasonSchema;
    },
    {
      defaultValues: { reason: '' },
      validationUnavailableMessage: formCopy('validationUnavailable'),
    }
  );
  const draftOwner = useRef(reasonDecision);
  const otherReasons = useRef<Partial<Record<ReasonDecision, string>>>({});
  const activeDecision = useRef(reasonDecision);
  activeDecision.current = reasonDecision;
  const [recordedDecision, setRecordedDecision] = useState<ReasonDecision>();
  const [refreshDraftOpen, setRefreshDraftOpen] = useState(false);
  const reasonFields = useActionFieldErrors(
    form,
    { reason: formCopy('invalid') },
    copy('reviewError')
  );
  const preparing = useRef(false);
  const pending = useRef(false);
  const captured = useRef<CapturedDecision | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      previewAbort.current?.abort();
      ++reviewRequest.current;
    };
  }, []);
  function live(command: CapturedDecision) {
    return (
      mounted.current &&
      !accessDenied.current &&
      captured.current === command &&
      command.request === reviewRequest.current &&
      command.scope === currentScope.current
    );
  }
  function navigationBlocked() {
    return pending.current || !!action || uncertain;
  }
  function locked() {
    return preparing.current || form.isSubmissionPending() || navigationBlocked();
  }
  function hasDecisionDraft() {
    return (
      !!form.getValues('reason').trim() ||
      reasonDecisions.some((decision) => !!otherReasons.current[decision]?.trim())
    );
  }
  function invalidate() {
    ++reviewRequest.current;
    previewAbort.current?.abort();
    captured.current = null;
    preparing.current = false;
    pending.current = false;
    setAction(null);
    setDecisionReview(null);
    setReviewLoading(false);
    setUncertain(false);
    setReviewError(false);
  }
  function deny() {
    accessDenied.current = true;
    invalidate();
    form.reset({ reason: '' });
    otherReasons.current = {};
    setRecordedDecision(undefined);
    setDenied(true);
    setLoading(false);
    setAccepted(null);
    setSelectedId(null, true);
    setDetail(null);
    setDetailError(false);
  }
  function missing() {
    invalidate();
    form.reset({ reason: '' });
    otherReasons.current = {};
    setRecordedDecision(undefined);
    setDetail(null);
    setDetailScope('');
    setDetailError(true);
    // A missing selection withdraws its private data while other authorized queue work remains.
    setAccepted((current) =>
      current
        ? { ...current, orders: current.orders.filter((order) => order.orderId !== selectedId) }
        : current
    );
  }
  function unconfirmed(command: CapturedDecision) {
    if (!live(command)) return;
    command.unconfirmed = true;
    pending.current = false;
    setUncertain(true);
    setAction(null);
    setDecisionReview(null);
  }
  function decorateAction(command: CapturedDecision, ownedAction: TeamAction) {
    ownedAction.errorMessages = Object.fromEntries(
      [
        ErrorCodes.VALIDATION_INPUT_INVALID.code,
        ErrorCodes.CONFLICT_STATE.code,
        ErrorCodes.CONFLICT_VERSION.code,
        ErrorCodes.NOT_FOUND_RESOURCE.code,
      ].map((code) => [
        code,
        (result: unknown) => {
          if (live(command) && command.action === ownedAction) {
            if (code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
              missing();
              return copy('detailError');
            }
            if (definitiveStaffDecisionRejection(result)) {
              command.rejected = true;
              const fields = (result as { error: { fields?: unknown[] } }).error.fields;
              if (
                code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
                !command.unconfirmed &&
                command.review.data.action !== 'approve' &&
                Array.isArray(fields) &&
                reasonFields(fields)
              )
                closeDecision(command, ownedAction);
            }
          }
          return code.startsWith('CONFLICT:') ? copy('conflict') : copy('reviewError');
        },
      ])
    );
  }
  function closeDecision(command: CapturedDecision, ownedAction: TeamAction) {
    if (!live(command) || command.action !== ownedAction) return;
    if (command.unconfirmed || (command.attempted && !command.rejected)) unconfirmed(command);
    else captured.current = null;
    pending.current = false;
    setAction(null);
    setDecisionReview(null);
  }
  const [revision, setRevision] = useState(0);
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [denied, setDenied] = useState(false);

  function refreshQueue() {
    invalidate();
    if (recordId) {
      setDetailRevision((value) => value + 1);
      return;
    }
    setAccepted(null);
    setAfter(null);
    setRevision((value) => value + 1);
  }
  function requestRecordRefresh() {
    if (locked()) return;
    if (hasDecisionDraft()) setRefreshDraftOpen(true);
    else refreshQueue();
  }

  function selectOrder(id: string) {
    if (pending.current || action || uncertain) return;
    invalidate();
    setSelectedId(id);
    setLookupId(id);
    setLookupInvalid(false);
    setDetailError(false);
    form.reset({ reason: '' });
    setReviewError(false);
    setDecisionReview(null);
    setReviewLoading(false);
    if (!queries) {
      const url = new URL(window.location.href);
      url.searchParams.set('orderId', id);
      window.history.replaceState(window.history.state, '', url.toString());
    }
    if (id === selectedId) setDetailRevision((value) => value + 1);
  }

  function lookupOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = lookupId.trim().toLowerCase();
    if (!UUID_RE.test(id)) {
      setLookupInvalid(true);
      return;
    }
    selectOrder(id);
  }

  useEffect(() => {
    if (!showQueue) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    if (accessDenied.current) return () => controller.abort();
    setDenied(false);
    const url = after
      ? `/api/staff/electricity/orders${queueView === 'conversations' ? '/conversations' : ''}?after=${encodeURIComponent(after)}`
      : `/api/staff/electricity/orders${queueView === 'conversations' ? '/conversations' : ''}`;
    void readStaff('orders', 'list', url, controller.signal)
      .then(async (response) => {
        if (controller.signal.aborted || currentActor.current !== actor || accessDenied.current)
          return null;
        if (response.status === 401 || response.status === 403) {
          deny();
          return null;
        }
        if (!response.ok) throw new Error('Queue unavailable');
        const value = (await response.json()) as {
          orders: ReviewOrder[];
          nextAfter: string | null;
        };
        if (
          !Array.isArray(value?.orders) ||
          value.orders.some((order) => !staffOrderId(order?.orderId))
        )
          throw new Error('Invalid electricity order queue');
        return value;
      })
      .then((value) => {
        if (
          !controller.signal.aborted &&
          value &&
          currentActor.current === actor &&
          !accessDenied.current
        ) {
          setAccepted((current) => {
            const extending =
              !!after &&
              current?.criteria === queueView &&
              current.actor === actor &&
              current.nextAfter === after &&
              current.cursor !== after;
            const previous = extending ? current.orders : [];
            const shown = new Set(previous.map((order) => order.orderId));
            return {
              criteria: queueView,
              actor,
              cursor: after,
              orders: [...previous, ...value.orders.filter((order) => !shown.has(order.orderId))],
              nextAfter: staffOrderId(value.nextAfter) || null,
            };
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && currentActor.current === actor && !accessDenied.current)
          setError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted && currentActor.current === actor && !accessDenied.current)
          setLoading(false);
      });
    return () => controller.abort();
  }, [after, revision, queueView, listRevision, actor, readStaff, showQueue]);

  useEffect(() => {
    setLookupId(selectedId ?? '');
    setLookupInvalid(false);
    form.reset({ reason: '' });
    otherReasons.current = {};
    setRecordedDecision(undefined);
  }, [scope]);

  useEffect(() => {
    if (preparing.current) invalidate();
    setReviewError(false);
    if (!reasonDecision || draftOwner.current === reasonDecision) return;
    if (draftOwner.current) otherReasons.current[draftOwner.current] = form.getValues('reason');
    draftOwner.current = reasonDecision;
    form.reset({ reason: otherReasons.current[reasonDecision] ?? '' });
    delete otherReasons.current[reasonDecision];
  }, [reasonDecision]);

  useEffect(() => {
    invalidate();
    form.reset({ reason: '' });
    const request = reviewRequest.current;
    if (!selectedId || accessDenied.current) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setDetail(null);
    setDetailError(false);
    void readStaff(
      'orders',
      'detail',
      `/api/staff/electricity/orders/${encodeURIComponent(selectedId)}`,
      controller.signal
    )
      .then(async (response) => {
        if (
          controller.signal.aborted ||
          currentScope.current !== scope ||
          request !== reviewRequest.current
        )
          return null;
        if ([401, 403].includes(response.status)) {
          deny();
          return null;
        }
        if (response.status === 404) {
          missing();
          return null;
        }
        if (!response.ok) throw new Error('Detail unavailable');
        const value = (await response.json()) as ReviewOrder | null;
        if (value?.orderId !== selectedId) throw new Error('Invalid electricity order detail');
        return value;
      })
      .then((value) => {
        if (
          !controller.signal.aborted &&
          value &&
          currentScope.current === scope &&
          request === reviewRequest.current &&
          !accessDenied.current
        ) {
          setDetail(value);
          setDetailScope(scope);
        }
      })
      .catch(() => {
        if (
          !controller.signal.aborted &&
          currentScope.current === scope &&
          request === reviewRequest.current &&
          !accessDenied.current
        )
          setDetailError(true);
      });
    return () => controller.abort();
  }, [scope, revision, detailRevision, readStaff]);

  function choose(decision: Decision) {
    if (
      !detail ||
      !canReviewOrder(decision, detail.commercialStatus) ||
      locked() ||
      captured.current ||
      accessDenied.current
    )
      return;
    const order = detail;
    const request = reviewRequest.current;
    const rawReason = form.getValues('reason');
    preparing.current = true;
    setReviewLoading(true);
    setReviewError(false);
    const fresh = () =>
      mounted.current &&
      !accessDenied.current &&
      request === reviewRequest.current &&
      currentScope.current === scope &&
      activeDecision.current === reasonDecision &&
      (decision === 'approve' || form.getValues('reason') === rawReason);
    async function prepare(decisionReason: string) {
      if (!fresh()) return;
      const previewController = new AbortController();
      previewAbort.current = previewController;
      try {
        const { response, value } = await readWithDeadline(
          previewController.signal,
          async (signal) => {
            const response = await fetch(
              `/api/staff/electricity/orders/${encodeURIComponent(order.orderId)}/financial-review`,
              {
                signal,
                method: 'POST',
                credentials: 'include',
                headers: withCsrf({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ action: decision, reason: decisionReason }),
              }
            );
            const value: unknown = [401, 403, 404].includes(response.status)
              ? null
              : await response.json().catch(() => null);
            return { response, value };
          }
        );
        if (!fresh()) return;
        if ([401, 403].includes(response.status)) {
          deny();
          return;
        }
        if (response.status === 404) {
          missing();
          return;
        }
        if (
          response.status === 400 &&
          decision !== 'approve' &&
          value &&
          typeof value === 'object'
        ) {
          const error = (value as { error?: { code?: string; fields?: unknown[] } }).error;
          if (
            error?.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
            Array.isArray(error.fields) &&
            reasonFields(error.fields)
          )
            return;
        }
        if (!response.ok) throw new Error('Review unavailable');
        const review = boundStaffDecisionReview(value, order, decision, decisionReason);
        if (!review) throw new Error('Review mismatch');
        const command: CapturedDecision = {
          request,
          scope,
          review,
          attempted: false,
          rejected: false,
          unconfirmed: false,
          action: {
            risk: decision === 'approve' ? 'financial' : 'both',
            title: copy(decision),
            description: copy('confirm'),
            path: `/api/staff/electricity/orders/${encodeURIComponent(order.orderId)}/${decision}`,
            method: 'POST',
            responseDeadline: true,
            successStatus: 200,
            body: {
              idempotencyKey: crypto.randomUUID(),
              expectedVersionId: review.data.versionId,
              expectedReviewHash: review.hash,
              ...(decision === 'approve' ? {} : { reason: decisionReason }),
            },
            conflictMessage: copy('conflict'),
            forbiddenMessage: copy('forbidden'),
          },
        };
        decorateAction(command, command.action);
        captured.current = command;
        setDecisionReview(review);
        setAction(command.action);
      } catch {
        if (fresh()) {
          setReviewError(true);
          setDecisionReview(null);
        }
      } finally {
        if (previewAbort.current === previewController) previewAbort.current = null;
      }
    }
    const operation =
      decision === 'approve'
        ? prepare('')
        : form.handleSubmit(async (draft) => {
            if (draft.reason === rawReason) await prepare(draft.reason.trim());
          })();
    void operation.finally(() => {
      if (request === reviewRequest.current && mounted.current) {
        preparing.current = false;
        setReviewLoading(false);
      }
    });
  }

  const canApprove = detail && canReviewOrder('approve', detail.commercialStatus);
  const availableDecisions = detail
    ? reasonDecisions.filter((decision) => canReviewOrder(decision, detail.commercialStatus))
    : [];
  const canUseReason = !!reasonDecision && availableDecisions.includes(reasonDecision);
  const decisionCopy = reasonDecision && reasonText[reasonDecision];
  const decisionEditor = detail && (
    <Form {...form}>
      <form
        data-testid="electricity-staff-reason-form"
        className={reasonDecision ? recordEditorSurface : undefined}
        aria-label={copy(reasonDecision ?? 'orderDecision')}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (reasonDecision) choose(reasonDecision);
        }}
      >
        <div className={reasonDecision ? 'space-y-4 px-4 py-4 sm:px-6' : undefined}>
          {reasonDecision && (
            <section
              aria-labelledby="electricity-decision-terms"
              className="space-y-2 rounded-lg bg-muted/50 p-3"
            >
              <h2 id="electricity-decision-terms" className="text-sm font-semibold">
                {appText('recordTable.orderTerms', locale)}
              </h2>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,0.65fr)_minmax(0,1.35fr)]">
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{copy('period')}</dt>
                  <dd className="font-medium wrap-anywhere">
                    {periodText(detail.periodStart, detail.periodEnd)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{copy('quantity')}</dt>
                  <dd className="font-medium wrap-anywhere">
                    <bdi>{numbers.irrDigits(detail.totalKwh)} kWh</bdi>
                  </dd>
                </div>
                <div className="col-span-full min-w-0 sm:col-span-1">
                  <dt className="text-xs text-muted-foreground">{copy('address')}</dt>
                  <dd className="font-medium wrap-anywhere">
                    <bdi>{detail.fullAddress}</bdi>
                  </dd>
                </div>
              </dl>
              <p className="border-t pt-2 text-sm text-muted-foreground">{decisionCopy?.outcome}</p>
            </section>
          )}
          <FormField
            control={form.control}
            name="reason"
            render={({ field, fieldState }) => {
              const length = field.value.trim().length;
              const tooLong = length > staffReasonLimit;
              const immediateMessage = tooLong ? reasonText.reasonTooLong : undefined;
              return (
                <FormItem id="electricity-review-reason" className="max-w-prose">
                  <FormLabel>{decisionCopy?.field ?? copy('reason')}</FormLabel>
                  {reasonDecision && (
                    <p
                      id="electricity-review-reason-prompt"
                      className="text-sm text-muted-foreground"
                    >
                      {decisionCopy?.prompt}
                    </p>
                  )}
                  <FormControl>
                    <Textarea
                      {...field}
                      rows={2}
                      dir="auto"
                      aria-invalid={tooLong || undefined}
                      aria-describedby={
                        reasonDecision ? 'electricity-review-reason-prompt' : undefined
                      }
                      aria-required={
                        !!reasonDecision ||
                        detail.commercialStatus !== 'awaiting_staff_review' ||
                        undefined
                      }
                      disabled={reviewLoading || form.formState.isSubmitting || navigationBlocked()}
                      className="min-h-14 max-h-36 resize-y"
                    />
                  </FormControl>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                    <CompactFieldFeedback
                      help={reasonDecision ? reasonText.reasonAudience : formCopy('help')}
                      validationMessage={immediateMessage ?? formCopy('invalid')}
                      invalid={tooLong || !!fieldState.error?.message}
                      immediateMessage={immediateMessage}
                    />
                    {reasonDecision && (
                      <RecordCharacterCount
                        length={length}
                        maxLength={staffReasonLimit}
                        locale={locale}
                      />
                    )}
                  </div>
                </FormItem>
              );
            }}
          />
        </div>
        {reasonDecision && (
          <RecordEditorActions
            secondary={
              reasonDecision === 'reject' && (
                <p className="max-w-prose text-xs text-muted-foreground">
                  {reasonText.rejectNotice}
                </p>
              )
            }
          >
            <Button
              type="submit"
              disabled={!canUseReason || locked()}
              loading={reviewLoading || form.formState.isSubmitting}
            >
              {decisionCopy?.review}
            </Button>
          </RecordEditorActions>
        )}
      </form>
    </Form>
  );
  const decisionFeedback = (
    <>
      {form.formState.errors.root && (
        <Alert variant="destructive">
          <AlertDescription>{formCopy('validationUnavailable')}</AlertDescription>
        </Alert>
      )}
      {uncertain && (
        <Alert data-toast-anchor>
          <AlertDescription>{formCopy('uncertain')}</AlertDescription>
          <Button
            variant="outline"
            disabled={pending.current || !!action}
            onClick={() => {
              const command = captured.current;
              if (!command || !live(command) || pending.current || action) return;
              command.attempted = false;
              command.rejected = false;
              // The original hash, body and idempotency key are required to retry.
              command.action = { ...command.action };
              decorateAction(command, command.action);
              setDecisionReview(command.review);
              setAction(command.action);
            }}
          >
            {formCopy('retry')}
          </Button>
        </Alert>
      )}
      {reviewLoading && <LoadingStatus>{copy('reviewLoading')}</LoadingStatus>}
      {reviewError && <p role="alert">{copy('reviewError')}</p>}
    </>
  );
  const selectedTemplate = detail ? contractTemplate(detail.contractSnapshot) : null;
  const recordHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (recordId) recordHeading.current?.focus();
  }, [recordId, reasonDecision]);
  const Content = showQueue ? ListPage : 'div';
  const queueHeadings = [
    copy('customer'),
    appText('recordTable.progress', locale),
    appText('recordTable.orderTerms', locale),
    appText('invoices.payment.title', locale),
    appText('recordTable.activity', locale),
    copy('actions'),
  ];

  return (
    <section
      data-slot={recordId ? 'electricity-staff-order' : undefined}
      className={`mx-auto min-w-0 space-y-4 ${reasonDecision ? 'max-w-3xl' : 'max-w-6xl'}`}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {recordId ? (
        <>
          <RecordDraftGuard
            locale={locale}
            dirty={hasDecisionDraft}
            saving={navigationBlocked}
            keepsDraft={({ pathname }) => {
              const orderPath = `/admin/electricity-orders/${recordId}`;
              const path = pathname.replace(/\/$/, '');
              return (
                path === orderPath ||
                reasonDecisions.some((decision) => path === `${orderPath}/decisions/${decision}`)
              );
            }}
            onLeaveAttempt={() => {
              if (preparing.current) invalidate();
            }}
          />
          {refreshDraftOpen && (
            <RecordDraftPrompt
              locale={locale}
              title={reasonText.refreshDraftTitle}
              description={reasonText.refreshDraftDescription}
              onKeep={() => setRefreshDraftOpen(false)}
              onDiscard={() => {
                setRefreshDraftOpen(false);
                otherReasons.current = {};
                form.reset({ reason: '' });
                refreshQueue();
              }}
            />
          )}
          <header className="space-y-3">
            <Link
              to={
                reasonDecision ? '/admin/electricity-orders/$orderId' : '/admin/electricity-orders'
              }
              params={reasonDecision ? { orderId: recordId } : {}}
              search={queueSearch ?? {}}
              className="touch-action inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline underline-offset-4"
              aria-disabled={navigationBlocked() || undefined}
              onClick={(event) => {
                if (navigationBlocked()) event.preventDefault();
              }}
            >
              <ArrowLeft className="size-4 rtl:hidden" aria-hidden="true" />
              <ArrowRight className="hidden size-4 rtl:block" aria-hidden="true" />
              {copy(reasonDecision ? 'backToOrder' : 'backToQueue')}
            </Link>
            <div
              className={
                reasonDecision
                  ? 'flex flex-wrap items-start justify-between gap-3'
                  : 'flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4 sm:p-6'
              }
            >
              <div className="min-w-0 space-y-1" data-toast-anchor={uncertain ? undefined : true}>
                <h1
                  ref={recordHeading}
                  tabIndex={-1}
                  className="w-fit text-2xl leading-tight font-semibold sm:text-3xl"
                >
                  {copy(reasonDecision ?? 'recordTitle')}
                </h1>
                {detail && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm wrap-anywhere text-muted-foreground">
                    <bdi>{detail.customerName}</bdi>
                    {reasonDecision ? (
                      <StatusBadge
                        state={detail.commercialStatus}
                        label={statusLabel(detail.commercialStatus, 'commercial')}
                        tone={commercialStatusTone(detail.commercialStatus)}
                      />
                    ) : (
                      <bdi dir="ltr">{detail.orderId}</bdi>
                    )}
                  </div>
                )}
              </div>
              {detail && (
                <ListRefreshButton
                  label={copy('refresh')}
                  onClick={requestRecordRefresh}
                  disabled={locked()}
                />
              )}
            </div>
            {!reasonDecision && (canApprove || availableDecisions.length > 0) && (
              <section aria-label={copy('orderDecision')} className="flex flex-wrap gap-2">
                {canApprove && (
                  <Button disabled={locked()} onClick={() => choose('approve')}>
                    {copy('approve')}
                  </Button>
                )}
                {availableDecisions.map((decision) => (
                  <Link
                    key={decision}
                    to="/admin/electricity-orders/$orderId/decisions/$decision"
                    params={{ orderId: recordId, decision }}
                    search={queueSearch ?? {}}
                    className={buttonVariants({ variant: 'outline' })}
                    disabled={locked()}
                  >
                    {copy(decision)}
                  </Link>
                ))}
              </section>
            )}
          </header>
        </>
      ) : (
        <PageHeader
          title={copy('title')}
          actions={
            <ListRefreshButton
              label={copy('refresh')}
              onClick={() => {
                if (!locked()) refreshQueue();
              }}
              disabled={loading || locked()}
            />
          }
        />
      )}
      <Content>
        {showQueue && (
          <ListPage.Toolbar
            className="rounded-xl border bg-card p-3"
            filters={
              <div className="space-y-3">
                <nav className="flex flex-wrap gap-2" aria-label={copy('views')}>
                  <Button
                    variant={queueView === 'review' ? 'secondary' : 'ghost'}
                    aria-pressed={queueView === 'review'}
                    disabled={pending.current || !!action || uncertain}
                    onClick={() => changeQueueView('review')}
                  >
                    {copy('reviewView')}
                  </Button>
                  <Button
                    variant={queueView === 'conversations' ? 'secondary' : 'ghost'}
                    aria-pressed={queueView === 'conversations'}
                    disabled={pending.current || !!action || uncertain}
                    onClick={() => changeQueueView('conversations')}
                  >
                    {copy('conversationView')}
                  </Button>
                </nav>
                <form className="flex flex-wrap items-end gap-3" onSubmit={lookupOrder}>
                  <div className="min-w-0 flex-1 basis-64 space-y-2">
                    <Label htmlFor="electricity-order-lookup">{copy('lookupOrderId')}</Label>
                    <Input
                      id="electricity-order-lookup"
                      dir="ltr"
                      value={lookupId}
                      onChange={(event) => {
                        setLookupId(event.target.value);
                        setLookupInvalid(false);
                      }}
                      aria-invalid={lookupInvalid}
                      aria-describedby={
                        lookupInvalid ? 'electricity-order-lookup-error' : undefined
                      }
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={pending.current || !!action || uncertain}
                  >
                    {copy('lookup')}
                  </Button>
                  {lookupInvalid ? (
                    <p id="electricity-order-lookup-error" role="alert" className="w-full text-sm">
                      {copy('invalidOrderId')}
                    </p>
                  ) : null}
                </form>
              </div>
            }
          />
        )}
        {time.notice}
        <div className="grid min-w-0 gap-5">
          {showQueue && (
            <div
              className="min-w-0 space-y-3"
              aria-label={copy(queueView === 'conversations' ? 'conversationView' : 'queue')}
            >
              <ListPage.Content
                loading={loading}
                error={error || denied}
                empty={orders.length === 0 && !selectedId}
                retainContent={orders.length > 0 && !denied}
                loadingView={
                  orders.length && !denied ? (
                    <p role="status" className="sr-only">
                      {copy('loading')}
                    </p>
                  ) : (
                    <>
                      <div className="md:hidden">
                        <RecordListSkeleton
                          label={copy('loading')}
                          view="card"
                          headings={queueHeadings}
                        />
                      </div>
                      <div className="hidden md:block">
                        <RecordListSkeleton
                          label={copy('loading')}
                          view="table"
                          headings={queueHeadings}
                        />
                      </div>
                    </>
                  )
                }
                errorView={
                  denied ? (
                    <p role="alert">{copy('forbidden')}</p>
                  ) : (
                    <div className="space-y-2">
                      <p role="alert">{copy('error')}</p>
                      <Button
                        variant="outline"
                        onClick={() => setListRevision((value) => value + 1)}
                      >
                        {appText('historyPagination.retry', locale)}
                      </Button>
                    </div>
                  )
                }
                emptyView={
                  after ? (
                    <p>{copy(queueView === 'conversations' ? 'emptyConversations' : 'empty')}</p>
                  ) : (
                    <QueueEmptyState
                      locale={locale}
                      message={copy(queueView === 'conversations' ? 'emptyConversations' : 'empty')}
                      alternatives={[
                        {
                          value: otherView,
                          label: copy(
                            otherView === 'conversations' ? 'conversationView' : 'reviewView'
                          ),
                          path: `/api/staff/electricity/orders${otherView === 'conversations' ? '/conversations' : ''}`,
                        },
                      ]}
                      hasResults={(body) => {
                        const items = (body as { orders?: unknown } | null)?.orders;
                        return (
                          Array.isArray(items) &&
                          items.some((order) => staffOrderId(order?.orderId))
                        );
                      }}
                      select={() => changeQueueView(otherView)}
                      disabled={locked()}
                    />
                  )
                }
              >
                {orders.length > 0 && (
                  <OperationalQueueTable
                    locale={locale}
                    rows={orders.map((order) => ({ ...order, id: order.orderId }))}
                    caption={copy(
                      queueView === 'conversations' ? 'conversationDirectory' : 'reviewDirectory'
                    )}
                    scrollLabel={copy(
                      queueView === 'conversations' ? 'conversationDirectory' : 'reviewDirectory'
                    )}
                    nameHeader={copy('customer')}
                    fieldGroups={[
                      {
                        label: appText('recordTable.progress', locale),
                        fields: ['commercial', 'financial'],
                        icon: ClipboardCheckIcon,
                      },
                      {
                        label: appText('recordTable.orderTerms', locale),
                        fields: ['period', 'quantity'],
                        icon: GaugeIcon,
                      },
                      {
                        label: appText('invoices.payment.title', locale),
                        fields: ['total', 'paid'],
                      },
                      {
                        label: appText('recordTable.activity', locale),
                        fields: ['priority', 'age', 'comment', 'submitted'],
                      },
                    ]}
                    renderName={(order) => (
                      <>
                        <TextCell value={order.customerName} />
                        <span className="block text-xs font-normal text-muted-foreground">
                          <TextCell value={order.orderId} />
                        </span>
                      </>
                    )}
                    fields={[
                      {
                        id: 'commercial',
                        label: copy('commercial'),
                        render: (order) =>
                          order.commercialStatus ? (
                            <StatusCell
                              state={order.commercialStatus}
                              label={statusLabel(order.commercialStatus, 'commercial')}
                              tone={commercialStatusTone(order.commercialStatus)}
                            />
                          ) : (
                            <TextCell value={null} />
                          ),
                      },
                      {
                        id: 'financial',
                        label: copy('financial'),
                        render: (order) =>
                          order.financialStatus ? (
                            <StatusCell
                              state={order.financialStatus}
                              label={statusLabel(order.financialStatus, 'financial')}
                              tone={financialStatusTone(order.financialStatus)}
                            />
                          ) : (
                            <TextCell value={null} />
                          ),
                      },
                      {
                        id: 'period',
                        label: copy('period'),
                        render: (order) => (
                          <TextCell
                            value={
                              order.periodStart && order.periodEnd
                                ? periodText(order.periodStart, order.periodEnd)
                                : null
                            }
                          />
                        ),
                      },
                      {
                        id: 'quantity',
                        label: copy('quantity'),
                        render: (order) => (
                          <TextCell
                            value={
                              order.totalKwh ? `${numbers.irrDigits(order.totalKwh)} kWh` : null
                            }
                          />
                        ),
                      },
                      {
                        id: 'total',
                        label: copy('price'),
                        render: (order) => (
                          <CurrencyCell amount={order.totalIrR} format={numbers.money} />
                        ),
                      },
                      {
                        id: 'paid',
                        label: copy('paid'),
                        render: (order) => (
                          <CurrencyCell amount={order.paidIrR} format={numbers.money} />
                        ),
                      },
                      ...(queueView === 'conversations'
                        ? [
                            {
                              id: 'comment',
                              label: copy('latestComment'),
                              render: (order: ReviewOrder) => (
                                <DateCell
                                  value={order.latestCommentAt}
                                  format={(value) => time.format(value)}
                                />
                              ),
                            },
                          ]
                        : [
                            {
                              id: 'priority',
                              label: copy('priorityLabel'),
                              render: (order: ReviewOrder) => (
                                <TextCell value={copy(`priority.${order.priority ?? 'normal'}`)} />
                              ),
                            },
                            {
                              id: 'age',
                              label: copy('ageLabel'),
                              render: (order: ReviewOrder) => (
                                <NumberCell
                                  value={order.ageHours}
                                  locale={locale}
                                  numerals={
                                    numbers.numberStyle === 'western'
                                      ? 'latn'
                                      : numbers.numberStyle === 'persian'
                                        ? 'arabext'
                                        : locale === 'fa'
                                          ? 'arabext'
                                          : 'latn'
                                  }
                                />
                              ),
                            },
                          ]),
                      {
                        id: 'submitted',
                        label: copy('submitted'),
                        render: (order) => (
                          <DateCell
                            value={order.submittedAt}
                            format={(value) => time.format(value)}
                          />
                        ),
                      },
                    ]}
                    actionHeader={copy('actions')}
                    renderActions={(order) => {
                      const text = (
                        <>
                          {copy('openOrder')}
                          <span className="sr-only">
                            : {order.customerName} · {order.orderId}
                          </span>
                        </>
                      );
                      return queueSearch ? (
                        <Link
                          to="/admin/electricity-orders/$orderId"
                          params={{ orderId: order.orderId }}
                          search={queueSearch}
                          className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                          data-table-action-tooltip={copy('openOrder')}
                        >
                          <TableActionIcon icon={TableEyeIcon}>{text}</TableActionIcon>
                        </Link>
                      ) : (
                        <Button
                          variant={selectedId === order.orderId ? 'secondary' : 'outline'}
                          className="min-h-11"
                          disabled={pending.current || !!action || uncertain}
                          aria-pressed={selectedId === order.orderId}
                          onClick={() => selectOrder(order.orderId)}
                          data-table-action-tooltip={copy('openOrder')}
                        >
                          <TableActionIcon icon={TableEyeIcon}>{text}</TableActionIcon>
                        </Button>
                      );
                    }}
                    cardHeading="h2"
                    loading={loading}
                    emptyMessage={copy(
                      queueView === 'conversations' ? 'emptyConversations' : 'empty'
                    )}
                    tableClassName="min-w-[56rem]"
                  />
                )}
              </ListPage.Content>
              <ListPage.Pagination
                kind="cursor"
                hasMore={
                  !!nextAfter &&
                  !error &&
                  !denied &&
                  !pending.current &&
                  !action &&
                  !uncertain &&
                  (loading || (queries ? queries.queue.canAdvance(nextAfter) : nextAfter !== after))
                }
                loading={loading}
                onNext={() => {
                  if (!nextAfter || pending.current || action || uncertain) return;
                  if (queries) queries.queue.next(nextAfter);
                  else setAfter(nextAfter);
                }}
                previous={{
                  enabled:
                    !denied &&
                    !pending.current &&
                    !action &&
                    !uncertain &&
                    (queries?.queue.hasPrevious ?? false),
                  onClick: () => {
                    if (!pending.current && !action && !uncertain) queries?.queue.previous();
                  },
                  label: appText('historyPagination.previous', locale),
                }}
                label={appText('historyPagination.label', locale)}
                nextLabel={copy('more')}
              />
              <ElectricityRawDraftDisclosure />
            </div>
          )}
          {recordId && denied && <p role="alert">{copy('forbidden')}</p>}
          {selectedId &&
            !detail &&
            !detailError &&
            !denied &&
            (reasonDecision ? (
              <LoadingStatus>{copy('loadingDetail')}</LoadingStatus>
            ) : (
              <RecordDetailSkeleton label={copy('loadingDetail')} layout="order" />
            ))}
          {detailError ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>{copy('detailError')}</p>
              <Button variant="outline" onClick={() => setDetailRevision((value) => value + 1)}>
                {copy('retryDetail')}
              </Button>
            </div>
          ) : null}
          {recordId && decisionFeedback}
          {reasonDecision &&
            detail &&
            (canUseReason || uncertain ? (
              decisionEditor
            ) : (
              <p role="status" className="rounded-lg border bg-card p-4 text-sm">
                {recordedDecision === reasonDecision
                  ? confirmationText('recorded', locale)
                  : copy('decisionUnavailable')}
              </p>
            ))}
          {detail && !reasonDecision ? (
            <Card>
              <CardContent className="space-y-5 pt-6">
                <h2 className="text-lg font-semibold">
                  {copy(recordId ? 'reviewEvidence' : 'detail')}
                </h2>
                {recordId && canApprove && (
                  <p className="text-sm text-muted-foreground">{copy('reviewNext')}</p>
                )}
                <DualStatusDisplay
                  commercialLabel={copy('commercial')}
                  commercialStatus={statusLabel(detail.commercialStatus, 'commercial')}
                  commercialTone={commercialStatusTone(detail.commercialStatus)}
                  financialLabel={copy('financial')}
                  financialStatus={statusLabel(detail.financialStatus, 'financial')}
                  financialTone={financialStatusTone(detail.financialStatus)}
                />
                <div className="grid gap-x-6 gap-y-4 border-y py-4 lg:grid-cols-2">
                  <section className="min-w-0 space-y-3">
                    <h3 className="font-medium">{appText('invoices.payment.title', locale)}</h3>
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      <div className="col-span-full">
                        <dt className="text-muted-foreground">{copy('price')}</dt>
                        <dd className="mt-1 text-xl font-semibold tabular-nums wrap-anywhere">
                          <bdi>{numbers.money(detail.totalIrR)}</bdi>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{copy('paid')}</dt>
                        <dd className="font-medium wrap-anywhere">
                          <bdi>{numbers.money(detail.paidIrR)}</bdi>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{copy('revision.invoice')}</dt>
                        <dd>
                          <a
                            className="touch-action font-medium text-primary underline underline-offset-2"
                            href={`/admin/invoices/${encodeURIComponent(detail.invoiceId)}`}
                          >
                            {copy('openInvoice')}
                          </a>
                        </dd>
                      </div>
                    </dl>
                  </section>
                  <section className="min-w-0 space-y-3">
                    <h3 className="font-medium">{appText('recordTable.orderTerms', locale)}</h3>
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      {!recordId && (
                        <div>
                          <dt className="text-muted-foreground">{copy('customer')}</dt>
                          <dd className="wrap-anywhere">
                            <bdi>{detail.customerName}</bdi>
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt className="text-muted-foreground">{copy('period')}</dt>
                        <dd>{periodText(detail.periodStart, detail.periodEnd)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{copy('quantity')}</dt>
                        <dd>
                          <bdi>{numbers.irrDigits(detail.totalKwh)} kWh</bdi>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{copy('submitted')}</dt>
                        <dd>
                          <time dateTime={detail.submittedAt}>
                            {time.format(detail.submittedAt)}
                          </time>
                        </dd>
                      </div>
                      {detail.contractId && (
                        <div>
                          <dt className="text-muted-foreground">{copy('contract')}</dt>
                          <dd>
                            <a
                              className="touch-action font-medium text-primary underline underline-offset-2"
                              href={`/admin/contracts/${encodeURIComponent(detail.contractId)}`}
                            >
                              {copy('openContract')}
                            </a>
                          </dd>
                        </div>
                      )}
                      <div className="col-span-full">
                        <dt className="text-muted-foreground">{copy('address')}</dt>
                        <dd className="wrap-anywhere">
                          <bdi>{detail.fullAddress}</bdi>
                        </dd>
                      </div>
                    </dl>
                  </section>
                </div>
                <h3 className="font-medium">{copy('products')}</h3>
                <ScrollArea
                  scrollbarOrientation="horizontal"
                  role="region"
                  aria-label={copy('products')}
                >
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-start">
                        <th scope="col" className="p-2 text-start">
                          {copy('product')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('quantity')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('unitPrice')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('subtotal')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('discount')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('lineTotal')}
                        </th>
                        <th scope="col" className="p-2 text-start">
                          {copy('vat')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pricingLines(detail.pricingSnapshot).map((line) => (
                        <tr key={line.systemKey} className="border-b">
                          <td className="p-2">{copy(`product.${line.systemKey}`)}</td>
                          <td className="p-2">{line.quantityKwh} kWh</td>
                          <td className="p-2">{numbers.money(line.unitPriceIrR)}</td>
                          <td className="p-2">
                            {typeof line.subtotalIrR === 'string'
                              ? numbers.money(line.subtotalIrR)
                              : '—'}
                          </td>
                          <td className="p-2">
                            {typeof line.discountIrR === 'string'
                              ? numbers.money(line.discountIrR)
                              : '—'}
                          </td>
                          <td className="p-2">{numbers.money(line.netIrR)}</td>
                          <td className="p-2">{numbers.money(line.vatIrR)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollArea>
                <section className="space-y-3">
                  <h3 className="font-medium">{copy('timeline')}</h3>
                  {detail.timeline?.length ? (
                    <StatusTimeline
                      label={copy('timeline')}
                      items={detail.timeline.map((event) => ({
                        id: event.id,
                        title: appText(electricityTimelineKey(event.event), locale),
                        state: electricityTimelineState(event.event),
                        dateTime: event.at,
                        dateLabel: time.format(event.at),
                        actorLabel: event.actorName ?? undefined,
                        description: [event.reason, event.comment].filter(Boolean).join(' · '),
                      }))}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">{copy('emptyTimeline')}</p>
                  )}
                </section>
                {detail.revisionReview ? (
                  <section
                    className="space-y-3 rounded-md border p-4"
                    aria-label={copy('revision.title')}
                  >
                    <h3 className="font-semibold">
                      {copy('revision.title')} #{detail.revisionReview.versionNumber}
                    </h3>
                    {detail.revisionReview.staffReason ? (
                      <p>
                        <strong>{copy('revision.staffReason')}:</strong>{' '}
                        {detail.revisionReview.staffReason}
                      </p>
                    ) : null}
                    {detail.revisionReview.customerResponse ? (
                      <p>
                        <strong>{copy('revision.customerResponse')}:</strong>{' '}
                        {detail.revisionReview.customerResponse}
                      </p>
                    ) : null}
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b">
                            <th scope="col" className="p-2 text-start">
                              {copy('revision.field')}
                            </th>
                            <th scope="col" className="p-2 text-start">
                              {copy('revision.previous')}
                            </th>
                            <th scope="col" className="p-2 text-start">
                              {copy('revision.current')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {(
                            [
                              ['quantity', 'totalKwh'],
                              ['price', 'totalIrR'],
                              ['address', 'fullAddress'],
                              ['revision.invoice', 'invoiceId'],
                            ] as const
                          ).map(([label, field]) => (
                            <tr key={field} className="border-b">
                              <th scope="row" className="p-2 text-start font-medium">
                                {copy(label)}
                              </th>
                              <td className="p-2">
                                {field === 'totalIrR'
                                  ? detail.revisionReview!.before[field]
                                    ? numbers.money(detail.revisionReview!.before[field]!)
                                    : '—'
                                  : (detail.revisionReview!.before[field] ?? '—')}
                              </td>
                              <td className="p-2">
                                {field === 'totalIrR'
                                  ? detail.revisionReview!.after[field]
                                    ? numbers.money(detail.revisionReview!.after[field]!)
                                    : '—'
                                  : (detail.revisionReview!.after[field] ?? '—')}
                              </td>
                            </tr>
                          ))}
                          <tr className="border-b">
                            <th scope="row" className="p-2 text-start font-medium">
                              {copy('products')}
                            </th>
                            {(
                              [detail.revisionReview.before, detail.revisionReview.after] as const
                            ).map((facts, index) => (
                              <td key={index} className="p-2">
                                {facts.lines.length
                                  ? facts.lines
                                      .map(
                                        (line) =>
                                          `${copy(`product.${line.systemKey}`)}: ${line.quantityKwh} kWh`
                                      )
                                      .join(', ')
                                  : '—'}
                              </td>
                            ))}
                          </tr>
                          <tr className="border-b">
                            <th scope="row" className="p-2 text-start font-medium">
                              {copy('period')}
                            </th>
                            <td className="p-2">
                              {detail.revisionReview.before.periodStart &&
                              detail.revisionReview.before.periodEnd
                                ? periodText(
                                    detail.revisionReview.before.periodStart,
                                    detail.revisionReview.before.periodEnd
                                  )
                                : '—'}
                            </td>
                            <td className="p-2">
                              {detail.revisionReview.after.periodStart &&
                              detail.revisionReview.after.periodEnd
                                ? periodText(
                                    detail.revisionReview.after.periodStart,
                                    detail.revisionReview.after.periodEnd
                                  )
                                : '—'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </section>
                ) : null}
                <section
                  className="flex flex-col gap-3 rounded-md border p-4"
                  aria-label={copy('contractPreview')}
                >
                  <h3 className="font-semibold">{copy('contractPreview')}</h3>
                  {selectedTemplate ? (
                    <>
                      <p className="text-sm text-muted-foreground">
                        {selectedTemplate.name} · {copy('templateVersion')}{' '}
                        {selectedTemplate.versionNumber}
                      </p>
                      <p className="whitespace-pre-wrap break-words text-sm" dir="auto">
                        {selectedTemplate.text}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">{copy('noContractTemplate')}</p>
                  )}
                </section>
                <details className="rounded-md border p-3 text-sm">
                  <summary className="min-h-11 min-w-11 cursor-pointer content-center font-medium">
                    {copy('snapshots')}
                  </summary>
                  <h3 className="mt-3 font-semibold">{copy('pricingSnapshot')}</h3>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(detail.pricingSnapshot, null, 2)}
                  </pre>
                  <h3 className="mt-3 font-semibold">{copy('settingsSnapshot')}</h3>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(detail.settingsSnapshot, null, 2)}
                  </pre>
                  <h3 className="mt-3 font-semibold">{copy('contractSnapshot')}</h3>
                  <pre className="overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(detail.contractSnapshot, null, 2)}
                  </pre>
                </details>
                <OrderWalletBalance
                  profileId={detail.profileId}
                  total={
                    ['rejected', 'cancelled', 'completed'].includes(detail.commercialStatus) ||
                    detail.invoiceState === 'PaymentUnderReview'
                      ? '0'
                      : detail.totalIrR
                  }
                  paid={detail.paidIrR}
                  invoiceId={detail.invoiceId}
                  scopeKey={JSON.stringify([scope, detail.orderId, detail.versionId])}
                  staff
                />
                <OrderDiscussionSection
                  kind="electricity"
                  key={detail.orderId}
                  orderId={detail.orderId}
                  profileId={detail.profileId}
                  sourceVersion={JSON.stringify([scope, detail.versionId])}
                  staff
                  formatTimestamp={time.format}
                />
                {!recordId && canReviewOrder('reject', detail.commercialStatus) && (
                  <div id="electricity-order-decision" className="space-y-3 border-t pt-4">
                    {decisionEditor}
                    {decisionFeedback}
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!canApprove || locked()} onClick={() => choose('approve')}>
                        {copy('approve')}
                      </Button>
                      {reasonDecisions.map((decision) => (
                        <Button
                          key={decision}
                          variant={decision === 'reject' ? 'destructive' : 'outline'}
                          disabled={!canReviewOrder(decision, detail.commercialStatus) || locked()}
                          onClick={() => choose(decision)}
                        >
                          {copy(decision)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {detail.contractId &&
                [
                  'draft',
                  'submitted',
                  'awaiting_staff_review',
                  'changes_requested',
                  'approved',
                ].includes(detail.commercialStatus) ? (
                  <ElectricityRejectionPanel
                    key={JSON.stringify([scope, detail.versionId])}
                    contractId={detail.contractId}
                    unavailable={reviewLoading || !!action || uncertain || pending.current}
                    onChanged={() => {
                      if (recordId) refreshQueue();
                      else {
                        setSelectedId(null);
                        setDetail(null);
                      }
                    }}
                  />
                ) : null}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </Content>
      {action && decisionReview && captured.current && live(captured.current) ? (
        <TeamActionDialog
          action={action}
          summary={
            <FinancialReviewSummary
              title={copy('reviewTitle')}
              rows={[
                {
                  id: 'customer',
                  label: copy('customer'),
                  value: decisionReview.data.customerName,
                },
                {
                  id: 'period',
                  label: copy('period'),
                  value: periodText(decisionReview.data.periodStart, decisionReview.data.periodEnd),
                },
                {
                  id: 'quantity',
                  label: copy('quantity'),
                  value: `${decisionReview.data.totalKwh} kWh`,
                },
                {
                  id: 'contract',
                  label: copy('reviewContractVersion'),
                  value: numbers.number(decisionReview.data.versionNumber),
                },
                {
                  id: 'invoice',
                  label: copy('reviewInvoiceState'),
                  value: appText(`invoices.state.${decisionReview.data.invoiceState}`, locale),
                },
                {
                  id: 'paid',
                  label: copy('paid'),
                  value: numbers.money(decisionReview.data.paidAmount),
                },
                {
                  id: 'outcome',
                  label: copy('reviewOutcome'),
                  value: copy(`reviewOutcome.${decisionReview.data.outcome}`),
                },
                ...pricingLines(decisionReview.data.pricingSnapshot).map((line, index) => ({
                  id: `product-${index}`,
                  label: `${copy(`product.${line.systemKey}`)} · ${line.quantityKwh} kWh`,
                  value: (
                    <span className="space-y-1 text-sm">
                      <span className="block">
                        {copy('unitPrice')}: {numbers.money(line.unitPriceIrR)}
                      </span>
                      {line.discountIrR ? (
                        <span className="block">
                          {copy('discount')}: {numbers.money(line.discountIrR)}
                        </span>
                      ) : null}
                      <span className="block">
                        {copy('vat')}: {numbers.money(line.vatIrR)}
                      </span>
                      <span className="block">
                        {copy('lineTotal')}: {numbers.money(line.netIrR)}
                      </span>
                    </span>
                  ),
                })),
                ...(decisionReview.data.refundAmount !== '0'
                  ? [
                      {
                        id: 'refund',
                        label: copy('reviewRefund'),
                        value: numbers.money(decisionReview.data.refundAmount),
                      },
                    ]
                  : []),
                ...(decisionReview.data.releasesGiftCode
                  ? [
                      {
                        id: 'gift-code',
                        label: copy('reviewGiftCode'),
                        value: copy('reviewGiftCodeRelease'),
                      },
                    ]
                  : []),
              ]}
              total={{
                label: copy('price'),
                value: numbers.money(decisionReview.data.invoiceTotal),
              }}
              notice={
                <div className="space-y-2">
                  <p>{decisionReview.data.reason || copy('reviewNotice')}</p>
                  {contractTemplate(decisionReview.data.contractSnapshot)?.text ? (
                    <p className="whitespace-pre-wrap break-words" dir="auto">
                      {contractTemplate(decisionReview.data.contractSnapshot)!.text}
                    </p>
                  ) : null}
                </div>
              }
            />
          }
          onClose={() => {
            const command = captured.current;
            if (command) closeDecision(command, action);
          }}
          onDenied={() => {
            const command = captured.current;
            if (command && live(command) && command.action === action) deny();
          }}
          onPendingChange={(value) => {
            const command = captured.current;
            if (!command || !live(command) || command.action !== action) return;
            pending.current = value;
          }}
          onCommandDispatch={(dispatched) => {
            const command = captured.current;
            if (command && live(command) && command.action === action)
              command.attempted = dispatched || command.unconfirmed;
          }}
          onUnconfirmed={() => {
            const command = captured.current;
            if (command && command.action === action) unconfirmed(command);
          }}
          // Projection needs the complete rejection envelope, handled by errorMessages above.
          onValidationError={() => false}
          onSuccess={async (result) => {
            const command = captured.current;
            if (!command || !live(command) || command.action !== action) return;
            if (!confirmedStaffDecision(result, command.review))
              throw new Error('Unconfirmed decision');
            setRecordedDecision(reasonDecision);
            form.reset({ reason: '' });
            refreshQueue();
            return confirmationText('recorded', locale);
          }}
        />
      ) : null}
    </section>
  );
}
