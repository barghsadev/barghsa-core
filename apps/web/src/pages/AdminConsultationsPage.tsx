import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { Eye as TableEyeIcon } from 'lucide-react';
import {
  RecordCharacterCount,
  RecordEditorActions,
  RecordEditorDisclosure,
  RecordEditorSection,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';
import { RecordDateTimeField } from '../components/RecordDateTimeField.js';
import { CompactFieldFeedback } from '../components/CompactFieldFeedback.js';
import { formatToman } from '@barghsa/i18n/numbers';
import { normalizeIrrAmountField } from '../lib/irr-amount-field.js';
import { TableActionIcon } from '../components/TableActionIcon.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useOwnedFinancialRead } from '../hooks/useOwnedFinancialRead.js';
import { useOwnedStaffServiceRead } from '../hooks/useOwnedStaffServiceRead.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { historyContextText } from '../lib/history-context.js';
import { OperationalQueueTable } from '../components/OperationalQueueTable.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import { t as appText } from '@barghsa/i18n/app';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import {
  LoadingStatus,
  Button,
  buttonVariants,
  Alert,
  FinancialReviewSummary,
  Label,
  Input,
  Textarea,
  ListPage,
  ListRefreshButton,
  StatusBadge,
  DateCell,
  TextCell,
  StatusTimeline,
  type StatusTone,
} from '@barghsa/ui';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { QueueEmptyState } from '../components/QueueEmptyState.js';
import { ClipboardCheckIcon, SearchIcon } from 'lucide-react';
import { Form, FormControl, FormField, FormItem, FormLabel, useZodForm } from '@barghsa/ui/form';
import { tConsultationFee } from '@barghsa/i18n/consultation-fee';
import { tConsultationResolution } from '@barghsa/i18n/consultation-resolution';
import {
  matchedConsultationResolutionReview,
  matchedConsultationResolutionReceipt,
  type ConsultationResolutionIntent,
  type ConsultationResolutionSource,
} from '../lib/consultation-resolution-form.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { useAccountUser } from '../hooks/useAccountUser.js';
import {
  emptyConsultationFee,
  consultationFeeAmount,
  consultationFeeTerms,
  consultationFeeFields,
  matchedConsultationFeeReview,
  matchedConsultationFeeReceipt,
  publicConsultationFeeError,
  definitiveConsultationFeeRejection,
  type ConsultationFeeDraft,
  type ConsultationFeeSource,
  type ConsultationFeeReviewValue,
} from '../lib/consultation-fee-form.js';
import { tStaffConsultation } from '@barghsa/i18n/consultation-staff';
import type { ConsultationPaidResolutionReview } from '@barghsa/shared/finance';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { offerInputFromInstant } from '../lib/consultation-offer-time.js';
import type { TeamAction } from '../components/TeamActionDialog.js';
import { withCsrf } from '../lib/csrf.js';
import { staffOrderId } from '../lib/staff-order-list-query.js';
import type { ConsultationFilters, ConsultationListQuery } from '../lib/support-list-query.js';
import { consultationReceipt, type ConsultationReasonDraft } from '../lib/consultation-form.js';
import {
  consultationDecisions,
  consultationDecisionPath,
  type ConsultationDecision,
} from '../lib/consultation-decision-route.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { toast } from '../lib/toast-api.js';

const ConsultationTeamPicker = lazy(() => import('../components/ConsultationTeamPicker.js'));
const ConsultationFeeReviewSummary = lazy(
  () => import('../components/ConsultationFeeReviewSummary.js')
);
const TeamActionDialog = lazy(() =>
  import('../components/TeamActionDialog.js').then((module) => ({
    default: module.TeamActionDialog,
  }))
);

interface RequestRow {
  id: string;
  profile_id: string;
  profile_name: string;
  status: string;
  product_snapshot: { title: { fa: string; en: string } };
  staff_owner_id: string | null;
  staff_owner_name?: string | null;
  staff_team: string | null;
  submitted_at: string;
  priority: 'high' | 'normal';
}
interface Detail {
  request: Omit<RequestRow, 'priority'> & {
    scope: string | null;
    deliverables: string | null;
    fee: string | null;
    invoice_id: string | null;
    invoice_state: string | null;
    has_paid_invoice: boolean;
    uncovered_credit: string;
    offer_valid_until: string | null;
    expected_next_step: string | null;
  };
  history: Array<{
    status: string;
    actor_type: 'staff' | 'customer' | 'unknown';
    actor_name?: string | null;
    reason: string | null;
    created_at: string;
  }>;
}

const statuses = [
  'submitted',
  'under_review',
  'awaiting_customer_info',
  'offer_pending',
  'offer_accepted',
  'offer_declined',
  'completed',
  'rejected',
  'cancelled',
] as const;

type ReasonIntent = Exclude<ConsultationDecision, 'recover-refund'> | 'recover_refund';
const feeDraftFields = Object.keys(emptyConsultationFee) as Array<keyof ConsultationFeeDraft>;
const reasonLabels = {
  'request-info': 'requestInfo',
  complete: 'complete',
  reject: 'reject',
  cancel: 'cancel',
  'recover-refund': 'recoverRefund',
} satisfies Record<ConsultationDecision, string>;

function consultationDecisionAvailable(decision: ConsultationDecision, request: Detail['request']) {
  switch (decision) {
    case 'request-info':
      return request.status === 'under_review';
    case 'complete':
      return request.status === 'offer_accepted';
    case 'cancel':
    case 'reject':
      return !['completed', 'rejected', 'cancelled', 'offer_declined'].includes(request.status);
    case 'recover-refund':
      return BigInt(request.uncovered_credit) > 0n;
  }
}
interface FeeCommand {
  action: TeamAction;
  source: ConsultationFeeSource;
  review: ConsultationFeeReviewValue;
  scope: string;
  generation: number;
  attempted: boolean;
  uncertain: boolean;
  rejected: boolean;
}
interface ResolutionCommand {
  action: TeamAction;
  source: ConsultationResolutionSource;
  review: ConsultationPaidResolutionReview;
  scope: string;
  generation: number;
  attempted: boolean;
  uncertain: boolean;
  rejected: boolean;
}
interface StaffCommandSource {
  requestId: string;
  profileId: string;
  expectedStatus: string;
  history: Detail['history'];
}
type StaffCommand = StaffCommandSource &
  (
    | { kind: 'reason'; reason: string; paid: boolean }
    | { kind: 'review'; reason: null }
    | {
        kind: 'assignment';
        reason: string;
        staffOwnerId: string | null;
        staffTeam: string | null;
      }
  );
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function optionalText(value: unknown): boolean {
  return value == null || typeof value === 'string';
}
function timestamp(value: unknown): boolean {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function amount(value: unknown): boolean {
  return typeof value === 'string' && /^\d+$/.test(value);
}
function validRequestContext(value: unknown): boolean {
  if (!record(value) || !record(value.product_snapshot) || !record(value.product_snapshot.title))
    return false;
  return (
    !!staffOrderId(value.id) &&
    !!staffOrderId(value.profile_id) &&
    typeof value.profile_name === 'string' &&
    typeof value.status === 'string' &&
    typeof value.product_snapshot.title.fa === 'string' &&
    typeof value.product_snapshot.title.en === 'string' &&
    [value.staff_owner_id, value.staff_owner_name, value.staff_team].every(optionalText) &&
    timestamp(value.submitted_at)
  );
}
function validRequestRow(value: unknown): value is RequestRow {
  return (
    record(value) &&
    (value.priority === 'normal' || value.priority === 'high') &&
    validRequestContext(value)
  );
}
function validDetail(value: unknown, selectedId: string): value is Detail {
  if (!record(value) || !record(value.request) || !validRequestContext(value.request)) return false;
  const { request } = value;
  return (
    request.id === selectedId &&
    typeof request.has_paid_invoice === 'boolean' &&
    amount(request.uncovered_credit) &&
    (request.fee === null || amount(request.fee)) &&
    [
      request.scope,
      request.deliverables,
      request.invoice_id,
      request.invoice_state,
      request.expected_next_step,
    ].every(optionalText) &&
    (request.offer_valid_until == null || timestamp(request.offer_valid_until)) &&
    validHistory(value.history)
  );
}
function validHistory(value: unknown): value is Detail['history'] {
  return (
    Array.isArray(value) &&
    value.every(
      (event) =>
        event &&
        typeof event === 'object' &&
        !Array.isArray(event) &&
        typeof event.status === 'string' &&
        typeof event.actor_type === 'string' &&
        (event.reason === null || typeof event.reason === 'string') &&
        timestamp(event.created_at) &&
        (event.actor_name === undefined ||
          event.actor_name === null ||
          typeof event.actor_name === 'string')
    )
  );
}
function matchedStaffCommand(result: unknown, command: StaffCommand) {
  if (!consultationReceipt(result, command.requestId, command.expectedStatus)) return false;
  if (command.kind !== 'assignment') return true;
  const receipt = result as { staffOwnerId?: unknown; staffTeam?: unknown };
  return receipt.staffOwnerId === command.staffOwnerId && receipt.staffTeam === command.staffTeam;
}
function savedStaffCommand(detail: Detail, command: StaffCommand) {
  const stable = (event: Detail['history'][number]) =>
    JSON.stringify([event.status, event.actor_type, event.reason, event.created_at]);
  return (
    detail.request.id === command.requestId &&
    detail.request.profile_id === command.profileId &&
    (command.kind !== 'assignment' ||
      (detail.request.staff_owner_id === command.staffOwnerId &&
        detail.request.staff_team === command.staffTeam)) &&
    Array.isArray(detail.history) &&
    detail.history.length > command.history.length &&
    command.history.every((event, index) => {
      const saved = detail.history[index];
      return saved !== undefined && stable(event) === stable(saved);
    }) &&
    detail.history
      .slice(command.history.length)
      .some(
        (event) =>
          event.actor_type === 'staff' &&
          event.status === command.expectedStatus &&
          event.reason === command.reason &&
          typeof event.created_at === 'string' &&
          Number.isFinite(Date.parse(event.created_at))
      )
  );
}

const statusTones: Record<(typeof statuses)[number], StatusTone> = {
  submitted: 'info',
  under_review: 'warning',
  awaiting_customer_info: 'warning',
  offer_pending: 'warning',
  offer_accepted: 'success',
  offer_declined: 'destructive',
  completed: 'default',
  rejected: 'destructive',
  cancelled: 'destructive',
};
function consultationStatus(status: string, copy: (key: string) => string) {
  return Object.hasOwn(statusTones, status)
    ? { label: copy(`status_${status}`), tone: statusTones[status as keyof typeof statusTones] }
    : { label: copy('status_unknown'), tone: 'default' as const };
}
function consultationStaffNextStep(request: Detail['request']): string {
  switch (request.status) {
    case 'submitted':
      return 'staffNextReview';
    case 'under_review':
      return 'staffNextPrepare';
    case 'awaiting_customer_info':
      return 'staffNextCustomerInfo';
    case 'offer_pending':
      return request.invoice_state === 'PaymentUnderReview'
        ? 'paymentUnderReview'
        : 'staffNextOffer';
    case 'offer_accepted':
      return request.invoice_id && request.invoice_state !== 'Paid'
        ? 'acceptedAwaitingPayment'
        : 'staffNextDeliver';
    case 'completed':
    case 'cancelled':
    case 'rejected':
    case 'offer_declined':
      return BigInt(request.uncovered_credit) > 0n ? 'staffNextRefund' : 'staffNextClosed';
    default:
      return 'staffNextUnavailable';
  }
}
function ConsultationAssignment({
  request,
  copy,
}: {
  request: Omit<RequestRow, 'priority'>;
  copy: (key: string) => string;
}) {
  const team = request.staff_team?.trim();
  const owner = request.staff_owner_id
    ? request.staff_owner_name?.trim() || copy('assignedStaff')
    : team
      ? copy('awaitingOwner')
      : copy('unassigned');
  return (
    <span
      data-slot="consultation-assignment"
      className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground"
    >
      <span>
        {copy('owner')}: <bdi className="break-words">{owner}</bdi>
      </span>
      {team && (
        <span>
          {copy('team')}: <bdi className="break-words">{team}</bdi>
        </span>
      )}
    </span>
  );
}

export function AdminConsultationsPage(
  props: Parameters<typeof OwnedAdminConsultationsPage>[0] = {}
) {
  const profileRevision = useProfileContextRevision();
  return <OwnedAdminConsultationsPage key={profileRevision} {...props} />;
}
interface ConsultationWorkspaceProps {
  queries?: ConsultationListQuery;
  recordSearch?: ConsultationFilters;
  requestId?: string;
  feeEditor?: boolean;
  decision?: ConsultationDecision | undefined;
}
function OwnedAdminConsultationsPage({
  queries,
  recordSearch,
  requestId,
  feeEditor = false,
  decision,
}: ConsultationWorkspaceProps = {}) {
  const showQueue = !requestId;
  const showDetail = !!requestId || !recordSearch;
  const routedEditor = feeEditor || !!decision;
  const decisionLabel = decision ? reasonLabels[decision] : null;
  const ReasonActions = decision ? StickyRecordEditorActions : RecordEditorActions;
  const pageSearch = useSearch({ strict: false });
  const initialAssignment =
    'assignment' in pageSearch && typeof pageSearch.assignment === 'string'
      ? pageSearch.assignment
      : 'all';
  const readActor = useAccountUser();
  const readProfileRevision = useProfileContextRevision();
  const readStaff = useOwnedStaffServiceRead(readActor, readProfileRevision);
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const actor = useAccountUser();
  const time = useAccountTime(locale);
  const copy = (key: string) => tStaffConsultation(key, locale);
  const feeCopy = (key: string) => tConsultationFee(key, locale);
  const resolutionCopy = (key: string) => tConsultationResolution(key, locale);
  const [accepted, setAccepted] = useState<{
    criteria: string;
    cursor: string | null;
    rows: RequestRow[];
    nextAfter: string | null;
  } | null>(null);
  const [localAfter, setLocalAfter] = useState<string | null>(null);
  const after = queries ? queries.queue.query.cursor || null : localAfter;
  const setAfter = (value: string | null) =>
    queries ? queries.queue.setQuery({ cursor: value ?? '' }) : setLocalAfter(value);
  const [queueLoading, setQueueLoading] = useState(true);
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const selectedId = requestId ?? (queries ? queries.selected : localSelected);
  const setSelectedId = (id: string | null, replace = false) =>
    queries ? queries.select?.(id, replace) : setLocalSelected(id);
  const [loadedDetail, setDetail] = useState<Detail | null>(null);
  const detailScope = useRef('');
  const [status, setStatus] = useState('');
  const [assignment, setAssignment] = useState(initialAssignment ?? 'all');
  const [priority, setPriority] = useState('all');
  const [minAgeDays, setMinAgeDays] = useState('0');
  const appliedStatus = queries ? queries.queue.query.filters.status || '' : status;
  const appliedAssignment = queries ? queries.queue.query.filters.assignment || 'all' : assignment;
  const appliedPriority = queries ? queries.queue.query.filters.priority || 'all' : priority;
  const appliedMinAgeDays = queries ? queries.queue.query.filters.minAgeDays || '0' : minAgeDays;
  const additionalFilters = [
    appliedAssignment !== 'all',
    appliedPriority !== 'all',
    appliedMinAgeDays !== '0',
  ].filter(Boolean).length;
  const criteria = JSON.stringify([
    appliedStatus,
    appliedAssignment,
    appliedPriority,
    appliedMinAgeDays,
    actor,
  ]);
  const rows = accepted?.criteria === criteria ? accepted.rows : [];
  const nextAfter = accepted?.criteria === criteria ? accepted.nextAfter : null;
  const queueScope = JSON.stringify([criteria, after]);
  const currentQueueScope = useRef(queueScope);
  currentQueueScope.current = queueScope;
  const workScope = JSON.stringify([requestId ? actor : criteria, selectedId]);
  const detail =
    loadedDetail?.request.id === selectedId && detailScope.current === workScope
      ? loadedDetail
      : null;
  const readFinancial = useOwnedFinancialRead(
    readActor,
    readProfileRevision,
    JSON.stringify([workScope, detail?.request])
  );
  const work = useRef({ scope: workScope, generation: 0 });
  if (work.current.scope !== workScope)
    work.current = { scope: workScope, generation: work.current.generation + 1 };
  const [team, setTeam] = useState('');
  const [teamPicker, setTeamPicker] = useState<'closed' | 'opening' | 'ready'>('closed');
  const [teamNames, setTeams] = useState<string[]>([]);
  const [teamsActor, setTeamsActor] = useState<string | null>(null);
  const teams = teamsActor === actor ? teamNames : [];
  const canAssignTeam = !!team.trim() && teams.includes(team);
  const reasonPaidRef = useRef(false);
  const [reasonPaid, setReasonPaid] = useState(false);
  const decisionPaid =
    decision === 'recover-refund' ||
    ((decision === 'reject' || decision === 'cancel') && !!detail?.request.has_paid_invoice);
  const reasonForm = useZodForm<ConsultationReasonDraft>(
    async () => {
      const generation = work.current.generation;
      const schemas = await import('../lib/consultation-form-schemas.js');
      // Touched validation uses the intent selected while the schema was loading.
      const paid = decision ? decisionPaid : reasonPaidRef.current;
      return generation === work.current.generation
        ? schemas.reasonSchema(
            copy(paid ? 'paidReasonInvalid1000' : 'reasonInvalid2000'),
            paid ? 1000 : 2000
          )
        : schemas.inactiveReasonSchema;
    },
    { defaultValues: { reason: '' }, validationUnavailableMessage: copy('validationUnavailable') }
  );
  const displayedReason = useRef<ConsultationDecision | null>(null);
  const otherReasons = useRef(new Map<ConsultationDecision, string>());
  const [recordedDecision, setRecordedDecision] = useState<ConsultationDecision | null>(null);
  const { getValues: getReason, reset: resetReason } = reasonForm;
  const decisionNote = decision ? reasonForm.watch('reason') : '';
  useEffect(() => {
    if (!decision || displayedReason.current === decision) return;
    if (displayedReason.current)
      otherReasons.current.set(displayedReason.current, getReason('reason'));
    displayedReason.current = decision;
    resetReason({ reason: otherReasons.current.get(decision) ?? '' });
    otherReasons.current.delete(decision);
  }, [decision, getReason, resetReason]);
  const reasonFields = useActionFieldErrors(
    reasonForm,
    { reason: copy('reasonInvalid2000') },
    copy('actionError')
  );
  const paidReasonFields = useActionFieldErrors(
    reasonForm,
    { reason: copy('paidReasonInvalid1000') },
    copy('actionError')
  );
  const feeSource = useRef<Detail['request'] | null>(null);
  feeSource.current = detail?.request ?? null;
  const feeZone = useRef<string | null>(null);
  feeZone.current = time.status === 'ready' ? time.timezone : null;
  const feeMessages = {
    fee: feeCopy(detail?.request.status === 'offer_accepted' ? 'paidFeeInvalid' : 'feeInvalid'),
    scope: feeCopy('scopeInvalid'),
    deliverables: feeCopy('deliverablesInvalid'),
    validUntil: feeCopy('deadlineInvalid'),
    reason: feeCopy(
      detail?.request.status === 'offer_accepted' ? 'paidReasonInvalid' : 'replacementReasonInvalid'
    ),
  };
  const feeForm: ReturnType<typeof useZodForm<ConsultationFeeDraft>> =
    useZodForm<ConsultationFeeDraft>(
      async () => {
        // RHF owns touched-field values; command preparation separately fences edited drafts.
        const generation = work.current.generation;
        const source = feeSource.current;
        const zone = feeZone.current;
        const schemas = await import('../lib/consultation-fee-form-schemas.js');
        return source &&
          work.current.scope === workScope &&
          generation === work.current.generation &&
          source === feeSource.current &&
          zone === feeZone.current
          ? schemas.consultationFeeSchema(source, zone, feeMessages)
          : schemas.inactiveConsultationFeeSchema;
      },
      {
        defaultValues: emptyConsultationFee,
        validationUnavailableMessage: feeCopy('validationUnavailable'),
      }
    );
  const feeFields = useActionFieldErrors(feeForm, feeMessages, copy('actionError'));
  const savedFeeFields = useRef(emptyConsultationFee);
  function applySavedFeeFields(fields: Partial<ConsultationFeeDraft>) {
    savedFeeFields.current = { ...savedFeeFields.current, ...fields };
    for (const name of feeDraftFields) {
      const value = fields[name];
      if (value !== undefined) feeForm.setValue(name, value);
    }
  }
  function hasFeeDraft(values = feeForm.getValues(), fields = feeDraftFields) {
    return fields.some((name) => values[name] !== savedFeeFields.current[name]);
  }
  const feeDraft = feeEditor ? feeForm.watch() : null;
  const feeCommand = useRef<FeeCommand | null>(null);
  const [feeUncertain, setFeeUncertain] = useState(false);
  const resolutionCommand = useRef<ResolutionCommand | null>(null);
  const [resolutionUncertain, setResolutionUncertain] = useState(false);
  const readGeneration = useRef(0);
  const detailAbort = useRef<AbortController | null>(null);
  const queueAbort = useRef<AbortController | null>(null);
  function invalidateFeeReads() {
    ++readGeneration.current;
    detailAbort.current?.abort();
    queueAbort.current?.abort();
    setQueueLoading(false);
  }
  function feeActive(command: FeeCommand) {
    return (
      work.current.scope === workScope &&
      feeCommand.current === command &&
      command.scope === work.current.scope &&
      command.generation === work.current.generation
    );
  }
  function feeUnknown(command: FeeCommand) {
    if (!feeActive(command)) return;
    command.uncertain = true;
    setFeeUncertain(true);
    commandPendingRef.current = false;
    setCommandPending(false);
    actionRef.current = null;
    setAction(null);
  }
  function feeRelease(command: FeeCommand) {
    if (!feeActive(command)) return;
    feeCommand.current = null;
    setFeeUncertain(false);
    clearAction();
  }
  function showFeeFields(value: unknown, source: ConsultationFeeSource) {
    const error = definitiveConsultationFeeRejection(value);
    if (error?.code !== ErrorCodes.VALIDATION_INPUT_INVALID.code || !Array.isArray(error.fields))
      return false;
    const fields = consultationFeeFields(error.fields, source);
    return !!fields && feeFields(fields);
  }
  function decorateFeeAction(command: FeeCommand, ownedAction: TeamAction) {
    ownedAction.errorMessages = Object.fromEntries(
      [
        ErrorCodes.VALIDATION_INPUT_INVALID.code,
        'VALIDATION:INPUT_INVALID',
        ErrorCodes.CONFLICT_STATE.code,
        ErrorCodes.CONFLICT_VERSION.code,
        ErrorCodes.NOT_FOUND_RESOURCE.code,
      ].map((code) => [
        code,
        (result: unknown) => {
          if (
            !feeActive(command) ||
            command.action !== ownedAction ||
            actionRef.current !== ownedAction
          )
            return copy('actionError');
          if (publicConsultationFeeError(result)?.code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
            denyAction();
            return copy('actionError');
          }
          if (definitiveConsultationFeeRejection(result)) {
            command.rejected = true;
            if (!command.uncertain && showFeeFields(result, command.source)) feeRelease(command);
          }
          return copy('actionError');
        },
      ])
    );
  }
  function retryFee() {
    const command = feeCommand.current;
    if (!command || !feeActive(command) || commandPendingRef.current) return;
    const next = { ...command.action };
    command.action = next;
    decorateFeeAction(command, next);
    actionRef.current = next;
    setAction(next);
    actionScope.current = workScope;
    actionGeneration.current = work.current.generation;
  }
  const offerDirty = useRef(false);
  const [offerKey, setOfferKey] = useState(() => crypto.randomUUID());
  const [revision, setRevision] = useState(0);
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [teamsRevision, setTeamsRevision] = useState(0);
  const [queueError, setQueueError] = useState(false);
  const [queueDenied, setQueueDenied] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [teamsError, setTeamsError] = useState(false);
  const reviewRequest = useRef(0);
  const [error, setError] = useState(false);
  const [action, setAction] = useState<TeamAction | null>(null);
  const actionRef = useRef<TeamAction | null>(null);
  const actionScope = useRef(workScope);
  const actionGeneration = useRef(0);
  const staffCommand = useRef<StaffCommand | null>(null);
  const recoveringCommand = useRef<StaffCommand | null>(null);
  const unconfirmedRef = useRef(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const preparingRef = useRef(false);
  const commandPendingRef = useRef(false);
  const [commandPending, setCommandPending] = useState(false);
  const [feeReview, setFeeReview] = useState<ConsultationFeeReviewValue | null>(null);
  const [resolutionReview, setResolutionReview] = useState<ConsultationPaidResolutionReview | null>(
    null
  );
  const [reviewLoading, setReviewLoading] = useState(false);
  const accessGeneration = useRef(0);
  function busy() {
    return (
      !!feeCommand.current ||
      !!resolutionCommand.current ||
      feeForm.isSubmissionPending() ||
      !!actionRef.current ||
      preparingRef.current ||
      commandPendingRef.current ||
      reasonForm.isSubmissionPending() ||
      unconfirmedRef.current
    );
  }
  function navigationBlocked() {
    return (
      commandPendingRef.current ||
      !!feeCommand.current ||
      !!resolutionCommand.current ||
      (recoveringCommand.current !== null && recoveringCommand.current.kind !== 'reason') ||
      (!!decision && (!!actionRef.current || reasonForm.isSubmissionPending())) ||
      (reasonPaidRef.current && preparingRef.current)
    );
  }
  function hasDecisionDraft(option: ConsultationDecision) {
    return !!(option === displayedReason.current
      ? getReason('reason')
      : otherReasons.current.get(option));
  }
  function resetDecisionNote() {
    if (busy()) return;
    resetReason({ reason: '' });
    requestAnimationFrame(() => reasonForm.setFocus('reason'));
  }
  function resetFeeDraft() {
    if (!detail || busy()) return;
    const { request } = detail;
    const date =
      time.status === 'ready'
        ? offerInputFromInstant(request.offer_valid_until, time.timezone)
        : savedFeeFields.current.validUntil;
    const fields = {
      fee: request.fee ?? '',
      validUntil: date,
      reason: '',
      ...(request.status === 'offer_accepted'
        ? {}
        : { scope: request.scope ?? '', deliverables: request.deliverables ?? '' }),
    };
    savedFeeFields.current = { ...savedFeeFields.current, ...fields };
    const next = { ...feeForm.getValues(), ...fields };
    feeForm.reset(next);
    offerDirty.current = hasFeeDraft(next);
    requestAnimationFrame(() => feeForm.setFocus('fee'));
  }
  function clearAction() {
    actionRef.current = null;
    setAction(null);
    staffCommand.current = null;
    setFeeReview(null);
    setResolutionReview(null);
    commandPendingRef.current = false;
    setCommandPending(false);
  }
  function denyAction() {
    accessGeneration.current += 1;
    reviewRequest.current += 1;
    work.current.generation += 1;
    clearAction();
    feeCommand.current = null;
    setFeeUncertain(false);
    resolutionCommand.current = null;
    setResolutionUncertain(false);
    savedFeeFields.current = emptyConsultationFee;
    feeForm.reset(emptyConsultationFee);
    invalidateFeeReads();
    recoveringCommand.current = null;
    unconfirmedRef.current = false;
    setUnconfirmed(false);
    setAccepted(null);
    setSelectedId(null, true);
    setDetail(null);
    setQueueDenied(true);
    otherReasons.current.clear();
    setRecordedDecision(null);
    reasonForm.reset({ reason: '' });
  }
  useEffect(
    () => () => {
      work.current.generation += 1;
    },
    []
  );
  function resetQueue(clearSelection = false) {
    setAccepted(null);
    setAfter(null);
    if (clearSelection) setSelectedId(null);
  }
  function refresh() {
    if (navigationBlocked()) return;
    if (showQueue) resetQueue();
    setRevision((value) => value + 1);
  }
  function changeQueueStatus(next: string) {
    if (navigationBlocked() || work.current.scope !== workScope) return;
    if (queries) queries.setFilters({ status: next });
    else {
      resetQueue(true);
      setStatus(next);
    }
  }

  useEffect(() => {
    if (!showDetail) return;
    const controller = new AbortController();
    const capturedAccess = accessGeneration.current;
    const capturedRead = readGeneration.current;
    setTeamsError(false);
    void readStaff('catalogue', 'detail', '/api/admin/consultations/teams', controller.signal)
      .then(async (response) => {
        if (!response.ok) throw new Error('teams');
        const result = await response.json();
        if (
          !record(result) ||
          !Array.isArray(result.teams) ||
          !result.teams.every((team: unknown) => record(team) && typeof team.name === 'string')
        )
          throw new Error('Invalid consultation teams');
        return result.teams.map((team: { name: string }) => team.name);
      })
      .then((names) => {
        if (
          !controller.signal.aborted &&
          capturedAccess === accessGeneration.current &&
          capturedRead === readGeneration.current
        ) {
          setTeams(names);
          setTeamsActor(actor);
        }
      })
      .catch(() => {
        if (
          !controller.signal.aborted &&
          capturedRead === readGeneration.current &&
          capturedAccess === accessGeneration.current
        )
          setTeamsError(true);
      });
    return () => controller.abort();
  }, [revision, teamsRevision, readStaff, showDetail]);

  useEffect(() => {
    if (!showQueue) return;
    const controller = new AbortController();
    const capturedAccess = accessGeneration.current;
    const capturedRead = readGeneration.current;
    queueAbort.current = controller;
    setQueueError(false);
    setQueueDenied(false);
    setQueueLoading(true);
    const query = new URLSearchParams({
      assignment: appliedAssignment,
      priority: appliedPriority,
      minAgeDays: appliedMinAgeDays,
    });
    if (appliedStatus) query.set('status', appliedStatus);
    if (after) query.set('after', after);
    void readStaff(
      'consultations',
      'list',
      `/api/admin/consultations/requests?${query}`,
      controller.signal
    )
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const result = await response.json();
        if (
          !record(result) ||
          !Array.isArray(result.requests) ||
          !result.requests.every(validRequestRow) ||
          (result.nextAfter !== null && !staffOrderId(result.nextAfter))
        )
          throw new Error('Invalid consultation queue');
        return { requests: result.requests, nextAfter: staffOrderId(result.nextAfter) || null };
      })
      .then((result) => {
        if (
          !controller.signal.aborted &&
          capturedAccess === accessGeneration.current &&
          capturedRead === readGeneration.current &&
          currentQueueScope.current === queueScope
        ) {
          setAccepted((current) => {
            const extending =
              !!after &&
              current?.criteria === criteria &&
              current.nextAfter === after &&
              current.cursor !== after;
            const previous = extending ? current.rows : [];
            const shown = new Set(previous.map((request) => request.id));
            return {
              criteria,
              cursor: after,
              rows: [...previous, ...result.requests.filter((request) => !shown.has(request.id))],
              nextAfter: result.nextAfter,
            };
          });
        }
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          capturedAccess !== accessGeneration.current ||
          capturedRead !== readGeneration.current ||
          currentQueueScope.current !== queueScope
        )
          return;
        if (error instanceof Error && ['401', '403'].includes(error.message)) {
          denyAction();
          setReviewLoading(false);
        } else setQueueError(true);
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          capturedRead === readGeneration.current &&
          currentQueueScope.current === queueScope
        )
          setQueueLoading(false);
      });
    return () => controller.abort();
  }, [
    appliedStatus,
    appliedAssignment,
    appliedPriority,
    appliedMinAgeDays,
    criteria,
    after,
    queueScope,
    revision,
    listRevision,
    readStaff,
    showQueue,
  ]);

  useEffect(() => {
    feeCommand.current = null;
    setFeeUncertain(false);
    resolutionCommand.current = null;
    setResolutionUncertain(false);
    savedFeeFields.current = emptyConsultationFee;
    feeForm.reset(emptyConsultationFee);
    clearAction();
    preparingRef.current = false;
    staffCommand.current = null;
    otherReasons.current.clear();
    setRecordedDecision(null);
    reasonForm.reset({ reason: '' });
    reasonPaidRef.current = false;
    setReasonPaid(false);
    recoveringCommand.current = null;
    unconfirmedRef.current = false;
    setUnconfirmed(false);
    setTeam('');
    setTeamPicker('closed');
    offerDirty.current = false;
    setOfferKey(crypto.randomUUID());
    setError(false);
  }, [workScope]);

  useEffect(() => {
    if (feeCommand.current || resolutionCommand.current) return;
    reviewRequest.current += 1;
    setFeeReview(null);
    setResolutionReview(null);
    clearAction();
    preparingRef.current = false;
    setReviewLoading(false);
    setDetailError(false);
    if (!selectedId) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    detailAbort.current = controller;
    const capturedRead = readGeneration.current;
    const capturedGeneration = work.current.generation;
    const recoveryAtRead = recoveringCommand.current;
    setDetail(null);
    void readStaff(
      'consultations',
      'detail',
      `/api/admin/consultations/requests/${encodeURIComponent(selectedId)}`,
      controller.signal
    )
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const result = await response.json();
        if (
          !validDetail(result, selectedId) ||
          (recoveryAtRead && result.request.profile_id !== recoveryAtRead.profileId)
        )
          throw new Error('detail');
        return result;
      })
      .then((result) => {
        if (
          !controller.signal.aborted &&
          capturedGeneration === work.current.generation &&
          capturedRead === readGeneration.current
        ) {
          detailScope.current = workScope;
          setDetail(result);
          const command = recoveringCommand.current;
          if (
            command &&
            command === recoveryAtRead &&
            !commandPendingRef.current &&
            savedStaffCommand(result, command)
          ) {
            recoveringCommand.current = null;
            unconfirmedRef.current = false;
            setUnconfirmed(false);
            if (command.kind === 'reason') {
              setRecordedDecision(displayedReason.current);
              reasonForm.reset({ reason: '' });
            } else {
              toast.success(confirmationText('recorded', locale));
              setListRevision((value) => value + 1);
            }
          }
          if (!offerDirty.current) {
            // Paid revisions consume amount/deadline/reason, preserving hidden ordinary-offer drafts.
            applySavedFeeFields({
              fee: result.request.fee ?? '',
              reason: '',
              ...(result.request.has_paid_invoice
                ? {}
                : {
                    scope: result.request.scope ?? '',
                    deliverables: result.request.deliverables ?? '',
                  }),
            });
          }
        }
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          capturedGeneration !== work.current.generation ||
          capturedRead !== readGeneration.current
        )
          return;
        if (error instanceof Error && ['401', '403', '404'].includes(error.message)) denyAction();
        else setDetailError(true);
      });
    return () => controller.abort();
  }, [selectedId, criteria, revision, detailRevision, workScope, readStaff]);

  useEffect(() => {
    if (
      detail &&
      time.status === 'ready' &&
      !offerDirty.current &&
      !feeCommand.current &&
      !resolutionCommand.current
    ) {
      applySavedFeeFields({
        validUntil: offerInputFromInstant(detail.request.offer_valid_until, time.timezone),
      });
    }
  }, [detail, time.status, time.timezone]);

  function prepareStaffWork(intent: 'review' | 'self' | 'team', title: string) {
    if (!detail || busy() || work.current.scope !== workScope) return;
    const teamName = team.trim();
    if ((intent === 'self' && !actor) || (intent === 'team' && !canAssignTeam)) return;
    const source: StaffCommandSource = {
      requestId: detail.request.id,
      profileId: detail.request.profile_id,
      expectedStatus:
        intent === 'review' || (intent === 'self' && detail.request.status === 'submitted')
          ? 'under_review'
          : detail.request.status,
      history: detail.history.map((event) => ({ ...event })),
    };
    if (intent === 'review') {
      staffCommand.current = { ...source, kind: 'review', reason: null };
      propose('review', title);
    } else {
      staffCommand.current = {
        ...source,
        kind: 'assignment',
        staffOwnerId: intent === 'self' ? actor : null,
        staffTeam: intent === 'team' ? teamName : null,
        reason: intent === 'team' ? `Assigned to team ${teamName}` : 'Assigned to staff',
      };
      propose(
        'assign',
        title,
        intent === 'team' ? { assignTo: 'team', team: teamName } : { assignTo: 'self' }
      );
    }
  }
  function propose(path: string, title: string, body: Record<string, unknown> = {}) {
    if (
      !selectedId ||
      work.current.scope !== workScope ||
      actionRef.current ||
      commandPendingRef.current ||
      unconfirmedRef.current
    )
      return;
    const next: TeamAction = {
      title,
      ...(['cancel', 'reject'].includes(path) ? { risk: 'destructive' as const } : {}),
      description: `${detail?.request.profile_name ?? ''} · ${title}`,
      path: `/api/admin/consultations/requests/${selectedId}/${path}`,
      method: 'POST',
      ...(staffCommand.current?.kind !== 'reason' ? { successStatus: 200 } : {}),
      body,
      forbiddenMessage: copy('actionError'),
    };
    actionScope.current = workScope;
    actionGeneration.current = work.current.generation;
    actionRef.current = next;
    setAction(next);
  }
  function prepareReason(intent: ReasonIntent, title: string, paid = false) {
    if (work.current.scope !== workScope || !selectedId || !detail || busy()) return;
    reasonPaidRef.current = paid;
    setReasonPaid(paid);
    reasonForm.clearErrors();
    const generation = work.current.generation;
    const captured = detail;
    const raw = reasonForm.getValues().reason;
    if (paid) {
      preparingRef.current = true;
      invalidateFeeReads();
    }
    void reasonForm
      .handleSubmit(async (draft) => {
        if (
          generation !== work.current.generation ||
          work.current.scope !== workScope ||
          captured.request !== feeSource.current ||
          raw !== reasonForm.getValues().reason
        )
          return;
        const reason = draft.reason.trim();
        staffCommand.current = {
          kind: 'reason',
          requestId: captured.request.id,
          profileId: captured.request.profile_id,
          reason,
          expectedStatus:
            intent === 'request-info'
              ? 'awaiting_customer_info'
              : intent === 'complete'
                ? 'completed'
                : intent === 'reject'
                  ? 'rejected'
                  : intent === 'cancel'
                    ? 'cancelled'
                    : captured.request.status,
          history: captured.history.map((event) => ({ ...event })),
          paid,
        };
        if (paid)
          await preparePaidResolution(
            intent as ConsultationResolutionIntent,
            title,
            reason,
            raw,
            captured.request,
            generation
          );
        else propose(intent, title, { reason });
      })()
      .finally(() => {
        if (paid && generation === work.current.generation && work.current.scope === workScope) {
          preparingRef.current = false;
          setReviewLoading(false);
        }
      });
  }

  function prepareFeeOffer() {
    prepareFee(false);
  }
  function preparePaidFee() {
    prepareFee(true);
  }
  function prepareFee(paid: boolean) {
    if (work.current.scope !== workScope || !selectedId || !detail || !feeZone.current || busy())
      return;
    const capturedSource = detail.request;
    const capturedZone = feeZone.current;
    const generation = work.current.generation;
    const request = ++reviewRequest.current;
    const raw = JSON.stringify(feeForm.getValues());
    preparingRef.current = true;
    setReviewLoading(true);
    setError(false);
    feeForm.clearErrors();
    void feeForm
      .handleSubmit(async (draft) => {
        if (
          work.current.scope !== workScope ||
          generation !== work.current.generation ||
          request !== reviewRequest.current ||
          capturedSource !== feeSource.current ||
          capturedZone !== feeZone.current ||
          raw !== JSON.stringify(feeForm.getValues()) ||
          !capturedZone
        )
          return;
        const terms = consultationFeeTerms(draft, capturedSource, capturedZone);
        if (!terms) return;
        try {
          const response = await readFinancial(
            `/api/admin/consultations/requests/${encodeURIComponent(selectedId)}/${paid ? 'paid-fee-review' : 'fee-review'}`,
            {
              method: 'POST',
              credentials: 'include',
              headers: withCsrf({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(terms),
            },
            true
          );
          const value = await response.json().catch(() => null);
          if (
            work.current.scope !== workScope ||
            generation !== work.current.generation ||
            request !== reviewRequest.current ||
            capturedSource !== feeSource.current ||
            capturedZone !== feeZone.current
          )
            return;
          if ([401, 403, 404].includes(response.status)) {
            denyAction();
            return;
          }
          if (raw !== JSON.stringify(feeForm.getValues())) return;
          if (!response.ok) {
            if (response.status === 400 && showFeeFields(value, capturedSource)) return;
            throw new Error('fee-review');
          }
          const review =
            response.status === 200
              ? matchedConsultationFeeReview(value, capturedSource, terms)
              : null;
          if (!review) throw new Error('fee-review');
          const path = paid ? 'paid-fee' : 'fee';
          const next: TeamAction = {
            risk: 'financial',
            title: copy(
              paid ? 'adjustPaidFee' : capturedSource.invoice_id ? 'replaceFee' : 'issueFee'
            ),
            description: `${capturedSource.profile_name} · ${copy(paid ? 'adjustPaidFee' : 'feeOffer')}`,
            path: `/api/admin/consultations/requests/${selectedId}/${path}`,
            method: 'POST',
            responseDeadline: true,
            successStatus: 200,
            body: { ...terms, idempotencyKey: offerKey, expectedReviewHash: review.hash },
            forbiddenMessage: copy('actionError'),
          };
          const command: FeeCommand = {
            action: next,
            source: capturedSource,
            review,
            scope: workScope,
            generation,
            attempted: false,
            uncertain: false,
            rejected: false,
          };
          decorateFeeAction(command, next);
          invalidateFeeReads();
          feeCommand.current = command;
          setFeeReview(review);
          actionScope.current = workScope;
          actionGeneration.current = generation;
          actionRef.current = next;
          setAction(next);
        } catch {
          if (
            work.current.scope === workScope &&
            generation === work.current.generation &&
            request === reviewRequest.current &&
            raw === JSON.stringify(feeForm.getValues())
          )
            setError(true);
        }
      })()
      .finally(() => {
        if (
          work.current.scope === workScope &&
          generation === work.current.generation &&
          request === reviewRequest.current
        ) {
          preparingRef.current = false;
          setReviewLoading(false);
        }
      });
  }

  function resolutionActive(command: ResolutionCommand) {
    return (
      work.current.scope === workScope &&
      resolutionCommand.current === command &&
      command.scope === work.current.scope &&
      command.generation === work.current.generation
    );
  }
  function resolutionUnknown(command: ResolutionCommand) {
    if (!resolutionActive(command)) return;
    command.uncertain = true;
    setResolutionUncertain(true);
    commandPendingRef.current = false;
    setCommandPending(false);
    actionRef.current = null;
    setAction(null);
  }
  function resolutionRelease(command: ResolutionCommand) {
    if (!resolutionActive(command)) return;
    resolutionCommand.current = null;
    setResolutionUncertain(false);
    clearAction();
  }
  function showResolutionFields(value: unknown) {
    const error = definitiveConsultationFeeRejection(value);
    return (
      error?.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
      Array.isArray(error.fields) &&
      error.fields.length > 0 &&
      error.fields.every((field) => field === 'reason') &&
      paidReasonFields(error.fields)
    );
  }
  function decorateResolutionAction(command: ResolutionCommand, ownedAction: TeamAction) {
    ownedAction.errorMessages = Object.fromEntries(
      [
        ErrorCodes.VALIDATION_INPUT_INVALID.code,
        'VALIDATION:INPUT_INVALID',
        ErrorCodes.CONFLICT_STATE.code,
        ErrorCodes.CONFLICT_VERSION.code,
        ErrorCodes.NOT_FOUND_RESOURCE.code,
      ].map((code) => [
        code,
        (result: unknown) => {
          if (
            !resolutionActive(command) ||
            command.action !== ownedAction ||
            actionRef.current !== ownedAction
          )
            return copy('actionError');
          if (publicConsultationFeeError(result)?.code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
            denyAction();
            return copy('actionError');
          }
          if (definitiveConsultationFeeRejection(result)) {
            command.rejected = true;
            if (!command.uncertain && showResolutionFields(result)) resolutionRelease(command);
          }
          return copy('actionError');
        },
      ])
    );
  }
  function retryResolution() {
    const command = resolutionCommand.current;
    if (!command || !resolutionActive(command) || commandPendingRef.current) return;
    const next = { ...command.action };
    command.action = next;
    decorateResolutionAction(command, next);
    setResolutionReview(command.review);
    actionScope.current = workScope;
    actionGeneration.current = work.current.generation;
    actionRef.current = next;
    setAction(next);
  }
  async function preparePaidResolution(
    intent: ConsultationResolutionIntent,
    title: string,
    reason: string,
    raw: string,
    source: ConsultationResolutionSource,
    generation: number
  ) {
    if (
      work.current.scope !== workScope ||
      generation !== work.current.generation ||
      source !== feeSource.current ||
      raw !== reasonForm.getValues().reason
    )
      return;
    const request = ++reviewRequest.current;
    setReviewLoading(true);
    setError(false);
    try {
      const response = await readFinancial(
        `/api/admin/consultations/requests/${encodeURIComponent(source.id)}/paid-resolution-review`,
        {
          method: 'POST',
          credentials: 'include',
          headers: withCsrf({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ action: intent, reason }),
        },
        true
      );
      const value = await response.json().catch(() => null);
      if (
        work.current.scope !== workScope ||
        generation !== work.current.generation ||
        request !== reviewRequest.current ||
        source !== feeSource.current
      )
        return;
      if ([401, 403, 404].includes(response.status)) {
        denyAction();
        return;
      }
      if (raw !== reasonForm.getValues().reason) return;
      if (!response.ok) {
        if (response.status === 400 && showResolutionFields(value)) return;
        throw new Error('paid-resolution-review');
      }
      const review =
        response.status === 200
          ? matchedConsultationResolutionReview(value, source, intent, reason)
          : null;
      if (!review) throw new Error('paid-resolution-review');
      const next: TeamAction = {
        risk: 'both',
        title,
        description: `${source.profile_name} · ${title}`,
        path: `/api/admin/consultations/requests/${source.id}/${intent === 'recover_refund' ? 'refund-recovery' : `paid-${intent}`}`,
        method: 'POST',
        responseDeadline: true,
        successStatus: 200,
        body: { idempotencyKey: crypto.randomUUID(), reason, expectedReviewHash: review.hash },
        forbiddenMessage: copy('actionError'),
      };
      const command: ResolutionCommand = {
        action: next,
        source,
        review,
        scope: workScope,
        generation,
        attempted: false,
        uncertain: false,
        rejected: false,
      };
      decorateResolutionAction(command, next);
      resolutionCommand.current = command;
      invalidateFeeReads();
      setResolutionReview(review);
      actionScope.current = workScope;
      actionGeneration.current = generation;
      actionRef.current = next;
      setAction(next);
    } catch {
      if (
        work.current.scope === workScope &&
        request === reviewRequest.current &&
        generation === work.current.generation &&
        raw === reasonForm.getValues().reason
      )
        setError(true);
    }
  }

  const current = detail?.request;
  const availableDecisions = current
    ? consultationDecisions.filter((option) => consultationDecisionAvailable(option, current))
    : [];
  const canUseDecision = !!decision && availableDecisions.includes(decision);
  const showPaidReason = decision ? decisionPaid : reasonPaid;
  const reasonLimit = showPaidReason ? 1000 : 2000;
  const decisionReview = staffCommand.current?.kind === 'reason' ? staffCommand.current : null;
  const canEditFee =
    current?.status === 'under_review' ||
    (current?.status === 'offer_pending' && !current.has_paid_invoice) ||
    current?.status === 'offer_accepted';
  const feeEditorTitle = copy(
    !canEditFee
      ? 'feeEditorTitle'
      : current?.status === 'offer_accepted'
        ? 'feeEditorAdjustment'
        : current?.invoice_id
          ? 'feeEditorReplacement'
          : 'feeEditorInitial'
  );
  const editorTitle = decisionLabel ? copy(decisionLabel) : feeEditorTitle;
  const customerBrief = detail?.history.find(
    (event) =>
      event.actor_type === 'customer' && event.status === 'submitted' && event.reason?.trim()
  );
  const customerResponse =
    detail &&
    [...detail.history]
      .reverse()
      .find(
        (event) =>
          event.actor_type === 'customer' && event.status !== 'submitted' && event.reason?.trim()
      );
  const editorMessages =
    routedEditor && (customerBrief?.reason || customerResponse?.reason) ? (
      <RecordEditorDisclosure label={copy('decisionCustomerMessages')}>
        <dl className="divide-y rounded-lg border bg-card px-3">
          {(
            [
              ['customerResponse', customerResponse],
              ['customerBrief', customerBrief],
            ] as const
          ).map(
            ([key, message]) =>
              message?.reason && (
                <div key={key} className="space-y-1 py-2.5 text-sm">
                  <dt className="font-medium">{copy(key)}</dt>
                  <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                    {message.reason}
                  </dd>
                  <dd className="text-xs text-muted-foreground">
                    <time dateTime={message.created_at}>{time.format(message.created_at)}</time>
                  </dd>
                </div>
              )
          )}
        </dl>
      </RecordEditorDisclosure>
    ) : null;
  const detailHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (requestId && current?.id) detailHeading.current?.focus();
  }, [requestId, current?.id, feeEditor, decision]);
  const Content = showQueue ? ListPage : 'div';
  const SectionHeading = requestId ? 'h2' : 'h3';
  const editorLocked =
    !!action ||
    !!feeCommand.current ||
    !!resolutionCommand.current ||
    reviewLoading ||
    commandPending ||
    reasonForm.formState.isSubmitting;
  const currentAction = () =>
    work.current.scope === workScope &&
    actionRef.current === action &&
    actionScope.current === work.current.scope &&
    actionGeneration.current === work.current.generation;
  function feeField(name: keyof ConsultationFeeDraft, id: string, label: string, help: string) {
    const note = name === 'scope' || name === 'deliverables' || name === 'reason';
    const paid = current?.status === 'offer_accepted';
    const paidFee = name === 'fee' && paid ? consultationFeeAmount(current.fee) : null;
    const disabled =
      !!action ||
      !!feeCommand.current ||
      !!resolutionCommand.current ||
      commandPending ||
      reasonForm.formState.isSubmitting ||
      unconfirmed ||
      feeUncertain;
    return (
      <FormField
        control={feeForm.control}
        name={name}
        render={({ field, fieldState }) => {
          const noteLimit = name === 'reason' ? (paid ? 1000 : 2000) : 4000;
          const amount = name === 'fee' ? consultationFeeAmount(field.value) : null;
          const difference = amount !== null && paidFee !== null ? amount - paidFee : 0n;
          const change = (value: string) => {
            offerDirty.current = true;
            field.onChange(value);
          };
          const deadlineZone =
            name === 'validUntil' && time.status === 'ready' ? time.timezone : null;
          const savedDeadline = name === 'validUntil' ? current?.offer_valid_until : null;
          const savedDeadlineInput =
            savedDeadline && deadlineZone ? offerInputFromInstant(savedDeadline, deadlineZone) : '';
          const savedDeadlineExpired = !!savedDeadline && Date.parse(savedDeadline) <= Date.now();
          const showSavedDeadline =
            !!savedDeadlineInput && (savedDeadlineExpired || savedDeadlineInput !== field.value);
          return (
            <FormItem id={id} className="space-y-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <FormLabel>{label}</FormLabel>
                {note && field.value.trim().length > 0 && (
                  <bdi
                    aria-hidden="true"
                    className="font-normal text-xs tabular-nums text-muted-foreground"
                  >
                    {numbers.number(field.value.trim().length)} / {numbers.number(noteLimit)}
                  </bdi>
                )}
              </div>
              <FormControl>
                {note ? (
                  <Textarea
                    {...field}
                    rows={2}
                    dir="auto"
                    aria-required="true"
                    disabled={disabled}
                    onChange={(event) => change(event.target.value)}
                    className="max-h-56 min-h-14"
                  />
                ) : name === 'validUntil' ? (
                  <RecordDateTimeField
                    {...field}
                    label={label}
                    locale={locale}
                    timezone={time.status === 'ready' ? time.timezone : null}
                    after={Date.now()}
                    aria-required="true"
                    disabled={disabled}
                    onChange={change}
                  />
                ) : (
                  <Input
                    {...field}
                    dir="ltr"
                    aria-required="true"
                    inputMode="numeric"
                    disabled={disabled}
                    onChange={(event) => change(normalizeIrrAmountField(event.currentTarget))}
                    className="min-w-0"
                  />
                )}
              </FormControl>
              <CompactFieldFeedback
                help={
                  deadlineZone ? (
                    <>
                      {feeCopy('deadlineZone')} · <bdi>{deadlineZone}</bdi>
                    </>
                  ) : amount === null ? (
                    feeCopy(help)
                  ) : (
                    <span data-testid="consultation-fee-exact-amount">
                      <bdi className="font-medium text-foreground tabular-nums wrap-anywhere">
                        {numbers.money(amount)}
                      </bdi>
                      {locale === 'fa' && (
                        <>
                          {' '}
                          (
                          <bdi>
                            {formatToman(amount, locale, { numberStyle: numbers.numberStyle })}
                          </bdi>{' '}
                          {workspaceText('currency.toman', locale)})
                        </>
                      )}
                      {difference !== 0n && (
                        <span className="block">
                          {feeCopy(difference > 0n ? 'increase' : 'decrease')}{' '}
                          <bdi className="tabular-nums wrap-anywhere">
                            {numbers.money(difference > 0n ? difference : -difference)}
                          </bdi>
                        </span>
                      )}
                    </span>
                  )
                }
                validationMessage={feeMessages[name]}
                invalid={!!fieldState.error?.message}
              />
              {showSavedDeadline && savedDeadline && (
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>
                    {feeCopy(savedDeadlineExpired ? 'expiredDeadline' : 'savedDeadline')} ·{' '}
                    <time dateTime={savedDeadline}>
                      <bdi>{time.format(savedDeadline)}</bdi>
                    </time>
                  </span>
                  {!savedDeadlineExpired && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      disabled={disabled}
                      className="px-0 pointer-coarse:min-h-11"
                      onClick={() => {
                        change(savedDeadlineInput);
                        requestAnimationFrame(() => feeForm.setFocus('validUntil'));
                      }}
                    >
                      {feeCopy('restoreDeadline')}
                    </Button>
                  )}
                </div>
              )}
            </FormItem>
          );
        }}
      />
    );
  }
  return (
    <div
      className={routedEditor ? 'mx-auto max-w-3xl space-y-3' : 'space-y-6'}
      data-slot="consultation-workspace"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {requestId && (
        <div className="flex flex-wrap items-center justify-between gap-3" data-toast-anchor>
          <RecordDraftGuard
            dirty={() => hasFeeDraft() || consultationDecisions.some(hasDecisionDraft)}
            saving={navigationBlocked}
            keepsDraft={(next) =>
              next.pathname.startsWith('/admin/consultations/') &&
              'requestId' in next.params &&
              next.params.requestId === requestId
            }
            locale={locale}
          />
          <Link
            to={routedEditor ? '/admin/consultations/$requestId' : '/admin/consultations'}
            params={routedEditor ? { requestId } : {}}
            search={recordSearch ?? {}}
            activeOptions={{ exact: true }}
            aria-disabled={navigationBlocked() || undefined}
            onClick={(event) => {
              if (navigationBlocked()) event.preventDefault();
            }}
            className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
          >
            {copy(routedEditor ? 'backToFeeRequest' : 'backToStaffRequests')}
          </Link>
          <ListRefreshButton
            label={copy('refresh')}
            onClick={refresh}
            disabled={navigationBlocked()}
          />
        </div>
      )}
      {!requestId && (
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">{copy('staffTitle')}</h1>
            <p className="text-muted-foreground">{copy('staffIntro')}</p>
          </div>
        </header>
      )}
      {time.notice}
      <Content className="space-y-5">
        {showQueue && (
          <ListPage.Toolbar
            sort={
              <label className="space-y-1 text-sm">
                <span>{copy('filterStatus')}</span>
                <select
                  className="h-11 min-w-11 w-full rounded-md border bg-background p-2"
                  value={appliedStatus}
                  disabled={navigationBlocked()}
                  onChange={(event) => changeQueueStatus(event.target.value)}
                >
                  <option value="">{copy('openRequests')}</option>
                  {statuses.map((item) => (
                    <option key={item} value={item}>
                      {copy(`status_${item}`)}
                    </option>
                  ))}
                </select>
              </label>
            }
            moreFilters={{
              label: workspaceText('historyFilters.label', locale),
              count: additionalFilters ? numbers.number(additionalFilters) : undefined,
              children: (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="space-y-1 text-sm">
                    <span>{copy('filterAssignment')}</span>
                    <select
                      className="h-11 min-w-11 w-full rounded-md border bg-background p-2"
                      value={appliedAssignment}
                      disabled={navigationBlocked()}
                      onChange={(event) => {
                        if (navigationBlocked() || work.current.scope !== workScope) return;
                        if (queries) queries.setFilters({ assignment: event.target.value });
                        else {
                          resetQueue(true);
                          setAssignment(event.target.value);
                        }
                      }}
                    >
                      <option value="all">{copy('all')}</option>
                      <option value="mine">{copy('mine')}</option>
                      <option value="unassigned">{copy('unassigned')}</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-sm">
                    <span>{copy('priority')}</span>
                    <select
                      className="h-11 min-w-11 w-full rounded-md border bg-background p-2"
                      value={appliedPriority}
                      disabled={navigationBlocked()}
                      onChange={(event) => {
                        if (navigationBlocked() || work.current.scope !== workScope) return;
                        if (queries) queries.setFilters({ priority: event.target.value });
                        else {
                          resetQueue(true);
                          setPriority(event.target.value);
                        }
                      }}
                    >
                      <option value="all">{copy('all')}</option>
                      <option value="high">{copy('high')}</option>
                      <option value="normal">{copy('normal')}</option>
                    </select>
                  </label>
                  <label className="space-y-1 text-sm">
                    <span>{copy('age')}</span>
                    <select
                      className="h-11 min-w-11 w-full rounded-md border bg-background p-2"
                      value={appliedMinAgeDays}
                      disabled={navigationBlocked()}
                      onChange={(event) => {
                        if (navigationBlocked() || work.current.scope !== workScope) return;
                        if (queries) queries.setFilters({ minAgeDays: event.target.value });
                        else {
                          resetQueue(true);
                          setMinAgeDays(event.target.value);
                        }
                      }}
                    >
                      <option value="0">{copy('all')}</option>
                      <option value="1">{copy('oneDay')}</option>
                      <option value="7">{copy('sevenDays')}</option>
                    </select>
                  </label>
                </div>
              ),
            }}
            refresh={
              <ListRefreshButton
                label={copy('refresh')}
                onClick={() => {
                  if (!navigationBlocked()) refresh();
                }}
                refreshing={queueLoading}
                disabled={navigationBlocked()}
              />
            }
          />
        )}
        {teamsError && (
          <div className="space-y-2" role="alert">
            <p>{copy('teamsLoadError')}</p>
            <Button variant="outline" onClick={() => setTeamsRevision((value) => value + 1)}>
              {copy('retry')}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {copy('loadError')}
          </p>
        )}
        {feeUncertain && (
          <div role="alert" className="space-y-2">
            <p>{feeCopy('uncertain')}</p>
            <Button
              data-testid="consultation-fee-retry"
              variant="outline"
              disabled={commandPending}
              onClick={retryFee}
            >
              {feeCopy('retryCaptured')}
            </Button>
          </div>
        )}
        {resolutionUncertain && (
          <div role="alert" className="space-y-2">
            <p>{resolutionCopy('uncertain')}</p>
            <Button
              data-testid="consultation-resolution-retry"
              variant="outline"
              disabled={commandPending}
              onClick={retryResolution}
            >
              {resolutionCopy('retryCaptured')}
            </Button>
          </div>
        )}
        {unconfirmed && (
          <div role="alert" className="space-y-2">
            <p>{copy('actionUnconfirmed')}</p>
            <Button
              variant="outline"
              disabled={commandPending || reviewLoading || reasonForm.formState.isSubmitting}
              onClick={() => {
                if (!commandPendingRef.current) setDetailRevision((value) => value + 1);
              }}
            >
              {copy('retry')}
            </Button>
          </div>
        )}
        <div
          className={
            showQueue && showDetail
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'
              : 'min-w-0'
          }
        >
          {showQueue && (
            <section aria-label={copy('staffTitle')} className="min-w-0 space-y-2">
              <ListPage.Content
                loading={queueLoading}
                error={queueError || queueDenied}
                empty={rows.length === 0}
                retainContent={rows.length > 0 && !queueDenied}
                loadingView={
                  <>
                    <div className="hidden md:block">
                      <RecordListSkeleton
                        label={copy('loading')}
                        view="table"
                        headings={[
                          copy('queueRequest'),
                          workspaceText('recordTable.progress', locale),
                          copy('submittedAt'),
                          copy('queueAssignment'),
                          copy('queueActions'),
                        ]}
                      />
                    </div>
                    <div className="md:hidden">
                      <RecordListSkeleton label={copy('loading')} view="card" headings={[]} />
                    </div>
                  </>
                }
                errorView={
                  queueDenied ? (
                    <p role="alert">{copy('queueForbidden')}</p>
                  ) : (
                    <div className="space-y-2">
                      <p role="alert">{copy('loadError')}</p>
                      <Button
                        variant="outline"
                        onClick={() => setListRevision((value) => value + 1)}
                      >
                        {copy('retry')}
                      </Button>
                    </div>
                  )
                }
                emptyView={
                  after ? (
                    <p>{copy('noWork')}</p>
                  ) : (
                    <QueueEmptyState
                      locale={locale}
                      message={copy('noWork')}
                      status={
                        appliedStatus ? copy(`status_${appliedStatus}`) : copy('openRequests')
                      }
                      alternatives={['', 'offer_declined', 'completed', 'rejected', 'cancelled']
                        .filter((value) => value !== appliedStatus)
                        .map((value) => {
                          const params = new URLSearchParams({
                            assignment: appliedAssignment,
                            priority: appliedPriority,
                            minAgeDays: appliedMinAgeDays,
                          });
                          if (value) params.set('status', value);
                          return {
                            value,
                            label: value ? copy(`status_${value}`) : copy('openRequests'),
                            path: `/api/admin/consultations/requests?${params}`,
                          };
                        })}
                      hasResults={(body, value) =>
                        record(body) &&
                        Array.isArray(body.requests) &&
                        body.requests.some(
                          (row) => validRequestRow(row) && (!value || row.status === value)
                        )
                      }
                      select={changeQueueStatus}
                      disabled={navigationBlocked()}
                    />
                  )
                }
              >
                <OperationalQueueTable
                  locale={locale}
                  rows={rows}
                  caption={copy('queueCatalogue')}
                  scrollLabel={copy('queueCatalogue')}
                  nameHeader={copy('queueRequest')}
                  renderName={(row) => (
                    <>
                      <TextCell value={row.profile_name} />
                      <span className="block text-sm font-normal text-muted-foreground">
                        <TextCell value={row.product_snapshot.title[locale]} />
                      </span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        <bdi dir="ltr" className="wrap-anywhere">
                          {row.id}
                        </bdi>
                      </span>
                    </>
                  )}
                  fields={[
                    {
                      id: 'status',
                      label: copy('status'),
                      render: (row) => (
                        <StatusBadge state={row.status} {...consultationStatus(row.status, copy)} />
                      ),
                    },
                    {
                      id: 'priority',
                      label: copy('priority'),
                      render: (row) => <TextCell value={copy(row.priority)} />,
                    },
                    {
                      id: 'submittedAt',
                      label: copy('submittedAt'),
                      render: (row) => (
                        <DateCell
                          value={row.submitted_at}
                          format={(value) =>
                            time.format(value, {
                              year: 'numeric',
                              month: '2-digit',
                              day: '2-digit',
                            })
                          }
                        />
                      ),
                    },
                    {
                      id: 'assignment',
                      label: copy('queueAssignment'),
                      render: (row) => <ConsultationAssignment request={row} copy={copy} />,
                    },
                  ]}
                  actionHeader={copy('queueActions')}
                  renderActions={(row) =>
                    recordSearch ? (
                      <Link
                        to="/admin/consultations/$requestId"
                        params={{ requestId: row.id }}
                        search={recordSearch}
                        className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                        data-table-action-tooltip={copy('openRequest')}
                      >
                        <TableActionIcon icon={TableEyeIcon}>{copy('openRequest')}</TableActionIcon>
                        <span className="sr-only">
                          : {row.product_snapshot.title[locale]} · {row.profile_name} · {row.id}
                        </span>
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={navigationBlocked()}
                        onClick={() => {
                          if (
                            work.current.scope !== workScope ||
                            navigationBlocked() ||
                            row.id === selectedId
                          )
                            return;
                          setSelectedId(row.id);
                          setDetail(null);
                          reasonForm.reset({ reason: '' });
                          setOfferKey(crypto.randomUUID());
                        }}
                        aria-pressed={selectedId === row.id}
                        className={
                          selectedId === row.id
                            ? 'min-h-11 border-primary ring-1 ring-primary'
                            : 'min-h-11'
                        }
                        data-table-action-tooltip={copy('openRequest')}
                      >
                        <TableActionIcon icon={TableEyeIcon}>{copy('openRequest')}</TableActionIcon>
                        <span className="sr-only">
                          : {row.product_snapshot.title[locale]} · {row.profile_name} · {row.id}
                        </span>
                      </Button>
                    )
                  }
                  cardHeading="h2"
                  loading={queueLoading}
                  emptyMessage={copy('noWork')}
                  tableClassName="min-w-[42rem]"
                  fieldGroups={[
                    {
                      label: workspaceText('recordTable.progress', locale),
                      fields: ['status', 'priority'],
                      icon: ClipboardCheckIcon,
                    },
                  ]}
                />
              </ListPage.Content>
              <ListPage.Pagination
                kind="cursor"
                hasMore={
                  !!nextAfter &&
                  !navigationBlocked() &&
                  !queueError &&
                  !queueDenied &&
                  ((accepted?.cursor !== after && accepted?.nextAfter === after) ||
                    queueLoading ||
                    (queries ? queries.queue.canAdvance(nextAfter) : nextAfter !== after))
                }
                loading={queueLoading}
                onNext={() => {
                  if (!nextAfter || navigationBlocked() || work.current.scope !== workScope) return;
                  if (nextAfter === after && accepted?.cursor !== after)
                    setListRevision((value) => value + 1);
                  else if (queries) queries.queue.next(nextAfter);
                  else setAfter(nextAfter);
                }}
                previous={{
                  enabled:
                    !queueDenied && !navigationBlocked() && (queries?.queue.hasPrevious ?? false),
                  onClick: () => {
                    if (!navigationBlocked() && work.current.scope === workScope)
                      queries?.queue.previous();
                  },
                  label: appText('historyPagination.previous', locale),
                }}
                label={appText('historyPagination.label', locale)}
                nextLabel={copy('moreWork')}
              />
            </section>
          )}
          {showDetail && (
            <section
              className={
                routedEditor ? 'space-y-4' : 'space-y-5 rounded-xl border bg-card p-4 sm:p-6'
              }
              aria-label={routedEditor ? editorTitle : copy('details')}
            >
              {requestId && !current && (
                <h1 className="text-2xl font-semibold">
                  {routedEditor ? editorTitle : copy('details')}
                </h1>
              )}
              {!selectedId && <p className="text-muted-foreground">{copy('selectRequest')}</p>}
              {requestId && queueDenied && <p role="alert">{copy('requestUnavailable')}</p>}
              {selectedId &&
                !current &&
                !detailError &&
                !queueDenied &&
                (routedEditor ? (
                  <LoadingStatus>{copy('loading')}</LoadingStatus>
                ) : (
                  <RecordDetailSkeleton label={copy('loading')} layout="order" />
                ))}
              {selectedId && detailError && (
                <div role="alert" className="space-y-2">
                  <p>{copy('detailLoadError')}</p>
                  <Button variant="outline" onClick={() => setDetailRevision((value) => value + 1)}>
                    {copy('retry')}
                  </Button>
                </div>
              )}
              {current && (
                <>
                  {routedEditor ? (
                    <header className="space-y-1" data-toast-anchor>
                      <h1
                        ref={detailHeading}
                        tabIndex={-1}
                        className="text-2xl font-semibold tracking-tight"
                      >
                        {editorTitle}
                      </h1>
                      <p className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <bdi>{current.product_snapshot.title[locale]}</bdi>
                        <span aria-hidden="true">·</span>
                        <bdi>{current.profile_name}</bdi>
                        {decision && (
                          <StatusBadge
                            state={current.status}
                            {...consultationStatus(current.status, copy)}
                          />
                        )}
                      </p>
                    </header>
                  ) : (
                    <div
                      className={
                        requestId
                          ? 'grid gap-4 border-b pb-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(16rem,1fr)]'
                          : undefined
                      }
                    >
                      <div className="min-w-0 space-y-2" data-toast-anchor>
                        {requestId ? (
                          <h1
                            ref={detailHeading}
                            tabIndex={-1}
                            className="text-2xl font-semibold tracking-tight sm:text-3xl"
                            dir="auto"
                          >
                            {current.product_snapshot.title[locale]}
                          </h1>
                        ) : (
                          <h2 className="text-xl font-semibold" dir="auto">
                            {current.product_snapshot.title[locale]}
                          </h2>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <bdi className="text-sm text-muted-foreground">
                            {current.profile_name}
                          </bdi>
                          <StatusBadge
                            state={current.status}
                            {...consultationStatus(current.status, copy)}
                          />
                        </div>
                        <ConsultationAssignment request={current} copy={copy} />
                        {requestId && (
                          <p className="text-sm text-muted-foreground">
                            {copy('submittedAt')}{' '}
                            <time dateTime={current.submitted_at}>
                              {time.format(current.submitted_at)}
                            </time>
                          </p>
                        )}
                      </div>
                      {requestId && (
                        <div className="self-start rounded-xl border bg-muted/40 p-4">
                          <h2 className="font-semibold">{copy('nextStep')}</h2>
                          <p className="mt-1 text-sm">{copy(consultationStaffNextStep(current))}</p>
                        </div>
                      )}
                    </div>
                  )}
                  {!routedEditor && current.expected_next_step && (
                    <p>
                      {copy(requestId ? 'customerInstructions' : 'nextStep')}:{' '}
                      <span dir="auto">{current.expected_next_step}</span>
                    </p>
                  )}
                  {requestId &&
                    !routedEditor &&
                    (
                      [
                        ['customerBrief', customerBrief],
                        ['customerResponse', customerResponse],
                      ] as const
                    ).map(
                      ([key, message]) =>
                        message?.reason && (
                          <section
                            key={key}
                            className="space-y-2 rounded-lg border p-4"
                            aria-labelledby={key}
                          >
                            <h2 id={key} className="font-semibold">
                              {copy(key)}
                            </h2>
                            <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                              {message.reason}
                            </p>
                            <time
                              className="text-xs text-muted-foreground"
                              dateTime={message.created_at}
                            >
                              {time.format(message.created_at)}
                            </time>
                          </section>
                        )
                    )}
                  {feeEditor && current.fee && (
                    <section
                      className="space-y-3 rounded-xl border bg-card p-4 text-sm sm:px-6"
                      aria-label={copy('savedOffer')}
                    >
                      <h2 className="font-semibold">{copy('savedOffer')}</h2>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                        <div className="col-span-2 min-w-0 rounded-lg bg-muted/50 p-3 sm:col-span-1">
                          <dt className="text-muted-foreground">{feeCopy('currentFee')}</dt>
                          <dd className="text-xl font-semibold wrap-anywhere tabular-nums">
                            {numbers.money(current.fee)}
                          </dd>
                        </div>
                        {current.offer_valid_until && (
                          <div className="min-w-0">
                            <dt className="text-muted-foreground">{copy('offerValidUntil')}</dt>
                            <dd>
                              <time dateTime={current.offer_valid_until}>
                                {time.format(current.offer_valid_until)}
                              </time>
                            </dd>
                          </div>
                        )}
                        {current.invoice_id && (
                          <div className="min-w-0">
                            <dt className="text-muted-foreground">{copy('invoiceStatus')}</dt>
                            <dd>
                              {current.invoice_state
                                ? copy(`invoice_state_${current.invoice_state}`)
                                : copy('unknownInvoiceStatus')}{' '}
                              <a
                                className="touch-action text-primary underline underline-offset-2"
                                href={`/admin/invoices/${encodeURIComponent(current.invoice_id)}`}
                              >
                                {copy('viewInvoice')}
                              </a>
                            </dd>
                          </div>
                        )}
                      </dl>
                      {current.status === 'offer_accepted' &&
                        (current.scope || current.deliverables) && (
                          <details className="border-t pt-2">
                            <summary className="touch-action cursor-pointer font-medium">
                              {copy('feeEditorSavedTerms')}
                            </summary>
                            <dl className="mt-2 grid min-w-0 gap-2.5 sm:grid-cols-2">
                              {current.scope && (
                                <div className="min-w-0">
                                  <dt className="font-medium">{copy('scope')}</dt>
                                  <dd dir="auto" className="whitespace-pre-line wrap-anywhere">
                                    {current.scope}
                                  </dd>
                                </div>
                              )}
                              {current.deliverables && (
                                <div className="min-w-0">
                                  <dt className="font-medium">{copy('deliverables')}</dt>
                                  <dd dir="auto" className="whitespace-pre-line wrap-anywhere">
                                    {current.deliverables}
                                  </dd>
                                </div>
                              )}
                            </dl>
                          </details>
                        )}
                    </section>
                  )}
                  {!routedEditor && current.fee && (
                    <section
                      className="space-y-2 rounded-lg border bg-card p-4"
                      aria-label={copy('savedOffer')}
                    >
                      <SectionHeading className="font-semibold">
                        {copy('savedOffer')}
                      </SectionHeading>
                      <p>
                        {feeCopy('currentFee')} <bdi>{numbers.money(current.fee)}</bdi>
                      </p>
                      {current.scope && (
                        <p>
                          {copy('scope')}:{' '}
                          <span dir="auto" className="wrap-anywhere">
                            {current.scope}
                          </span>
                        </p>
                      )}
                      {current.deliverables && (
                        <p>
                          {copy('deliverables')}:{' '}
                          <span dir="auto" className="wrap-anywhere">
                            {current.deliverables}
                          </span>
                        </p>
                      )}
                      {current.offer_valid_until && (
                        <p>
                          {copy('offerValidUntil')}:{' '}
                          <time dateTime={current.offer_valid_until}>
                            {time.format(current.offer_valid_until)}
                          </time>
                        </p>
                      )}
                      {current.invoice_id && (
                        <p>
                          {copy('invoiceStatus')}:{' '}
                          {current.invoice_state
                            ? copy(`invoice_state_${current.invoice_state}`)
                            : copy('unknownInvoiceStatus')}{' '}
                          <a
                            className="text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
                            href={`/admin/invoices/${encodeURIComponent(current.invoice_id)}`}
                          >
                            {copy('viewInvoice')}
                          </a>
                        </p>
                      )}
                    </section>
                  )}
                  {canEditFee && requestId && !routedEditor && (
                    <Link
                      to="/admin/consultations/$requestId/fee"
                      params={{ requestId }}
                      search={recordSearch ?? {}}
                      className={buttonVariants({ variant: 'default' })}
                      disabled={editorLocked || unconfirmed}
                    >
                      {feeEditorTitle}
                      {hasFeeDraft() && (
                        <span className="text-xs font-normal">{feeCopy('draft')}</span>
                      )}
                    </Link>
                  )}
                  {canEditFee && (feeEditor || !requestId) && (
                    <Form {...feeForm}>
                      <form
                        data-testid="consultation-fee-form"
                        noValidate
                        className={recordEditorFormSurface}
                        onFocus={keepRecordFieldVisible}
                        aria-label={copy(
                          current.status === 'offer_accepted' ? 'adjustPaidFee' : 'feeOffer'
                        )}
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (current.status === 'offer_accepted') preparePaidFee();
                          else prepareFeeOffer();
                        }}
                      >
                        {(!feeEditor ||
                          current.status === 'offer_accepted' ||
                          current.invoice_id) && (
                          <div className="space-y-1 border-b bg-muted/25 px-4 py-3 sm:px-6">
                            {!feeEditor && (
                              <SectionHeading className="text-base font-semibold">
                                {copy(
                                  current.status === 'offer_accepted' ? 'adjustPaidFee' : 'feeOffer'
                                )}
                              </SectionHeading>
                            )}
                            {current.status === 'offer_accepted' && (
                              <p className="text-sm text-muted-foreground">
                                {copy('adjustPaidFeeHelp')}
                              </p>
                            )}
                            {current.status !== 'offer_accepted' && current.invoice_id && (
                              <p className="text-sm text-muted-foreground">
                                {feeCopy('replacementHelp')}
                              </p>
                            )}
                          </div>
                        )}
                        {feeEditor && editorMessages && (
                          <div className="border-b">{editorMessages}</div>
                        )}
                        <RecordEditorSection title={feeCopy('feeAndDeadline')}>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {feeField(
                              'fee',
                              'consultation-fee',
                              current.fee ? feeCopy('revisedFee') : copy('feeIrr'),
                              'feeHelp'
                            )}
                            {feeField(
                              'validUntil',
                              'consultation-valid-until',
                              copy('offerValidUntil'),
                              'deadlineHelp'
                            )}
                          </div>
                        </RecordEditorSection>
                        {current.status !== 'offer_accepted' && (
                          <RecordEditorSection title={feeCopy('workAndDeliverables')}>
                            <div className="grid gap-3 sm:grid-cols-2">
                              {feeField('scope', 'consultation-scope', copy('scope'), 'scopeHelp')}
                              {feeField(
                                'deliverables',
                                'consultation-deliverables',
                                copy('deliverables'),
                                'deliverablesHelp'
                              )}
                            </div>
                          </RecordEditorSection>
                        )}
                        {(current.status === 'offer_accepted' || current.invoice_id) && (
                          <div className="px-4 py-4 sm:px-6">
                            {feeField(
                              'reason',
                              'consultation-offer-reason',
                              copy(
                                current.status === 'offer_accepted'
                                  ? 'adjustmentReason'
                                  : 'replaceReason'
                              ),
                              current.status === 'offer_accepted' ? 'paidReasonHelp' : 'reasonHelp'
                            )}
                          </div>
                        )}
                        {(feeForm.formState.errors.root || reviewLoading) && (
                          <div className="space-y-2 px-4 py-3 sm:px-6">
                            {feeForm.formState.errors.root && (
                              <Alert variant="destructive">
                                {feeCopy('validationUnavailable')}
                              </Alert>
                            )}
                            {reviewLoading && <LoadingStatus>{feeCopy('checking')}</LoadingStatus>}
                          </div>
                        )}
                        <StickyRecordEditorActions>
                          {feeDraft &&
                            hasFeeDraft(
                              feeDraft,
                              current.status === 'offer_accepted'
                                ? ['fee', 'validUntil', 'reason']
                                : feeDraftFields
                            ) &&
                            !editorLocked &&
                            !unconfirmed &&
                            !feeUncertain && (
                              <Button type="button" variant="ghost" onClick={resetFeeDraft}>
                                {feeCopy('resetDraft')}
                              </Button>
                            )}
                          <Button
                            type="submit"
                            loading={reviewLoading || feeForm.formState.isSubmitting}
                            disabled={
                              editorLocked || unconfirmed || feeUncertain || time.status !== 'ready'
                            }
                          >
                            {feeCopy('reviewFee')}
                          </Button>
                        </StickyRecordEditorActions>
                      </form>
                    </Form>
                  )}
                  {!decision && current.status === 'offer_pending' && current.has_paid_invoice && (
                    <p className="rounded-lg border p-4 text-sm">{copy('paidAdjustmentPending')}</p>
                  )}
                  {feeEditor &&
                    !canEditFee &&
                    !(current.status === 'offer_pending' && current.has_paid_invoice) && (
                      <p role="status" className="rounded-lg border bg-card p-4 text-sm">
                        {copy('feeEditorUnavailable')}
                      </p>
                    )}
                  {editorMessages && (!feeEditor || !canEditFee) && (
                    <div className={recordEditorSurface}>{editorMessages}</div>
                  )}
                  {!routedEditor && (
                    <>
                      {current.status === 'submitted' && (
                        <div className="flex">
                          <Button
                            disabled={editorLocked || unconfirmed}
                            onClick={() => prepareStaffWork('review', copy('startReview'))}
                          >
                            {copy('startReview')}
                          </Button>
                        </div>
                      )}
                      <section
                        aria-labelledby="consultation-assignment-heading"
                        className="min-w-0 space-y-2 rounded-xl border bg-card p-3 sm:p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-3">
                          <SectionHeading
                            id="consultation-assignment-heading"
                            className="text-sm font-semibold"
                          >
                            {copy('assignmentHeading')}
                          </SectionHeading>
                          <Button
                            variant="ghost"
                            className="min-h-11 px-3 text-primary"
                            disabled={!actor || editorLocked || unconfirmed}
                            onClick={() => prepareStaffWork('self', copy('assignSelf'))}
                          >
                            {copy('assignSelf')}
                          </Button>
                        </div>
                        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                          <div className="min-w-0 space-y-1">
                            <Label htmlFor="consultation-team">{copy('team')}</Label>
                            {teamPicker !== 'closed' ? (
                              <Suspense
                                fallback={
                                  <div className="flex min-h-11 items-center">
                                    <LoadingStatus>{copy('loading')}</LoadingStatus>
                                  </div>
                                }
                              >
                                <ConsultationTeamPicker
                                  locale={locale}
                                  teams={teams}
                                  selected={team}
                                  disabled={editorLocked || unconfirmed}
                                  openOnMount={teamPicker === 'opening'}
                                  onInitialOpen={() => setTeamPicker('ready')}
                                  clearLabel={copy('clearTeam')}
                                  labels={{
                                    search: copy('searchTeams'),
                                    noMatches: copy('noMatchingTeams'),
                                    empty: copy('noAvailableTeams'),
                                    unavailable: copy('teamChoiceUnavailable'),
                                  }}
                                  onChange={setTeam}
                                />
                              </Suspense>
                            ) : (
                              <Button
                                id="consultation-team"
                                type="button"
                                variant="outline"
                                aria-haspopup="listbox"
                                className="min-h-11 w-full justify-start gap-2"
                                disabled={editorLocked || unconfirmed}
                                onClick={() => setTeamPicker('opening')}
                              >
                                <SearchIcon aria-hidden="true" className="size-4" />
                                {copy('selectTeam')}
                              </Button>
                            )}
                          </div>
                          <Button
                            variant="outline"
                            className="min-h-11"
                            disabled={!canAssignTeam || editorLocked || unconfirmed}
                            onClick={() => prepareStaffWork('team', copy('assignTeam'))}
                          >
                            {copy('assignTeam')}
                          </Button>
                        </div>
                      </section>
                      {requestId && availableDecisions.length > 0 && (
                        <section className="space-y-3 border-t pt-4">
                          <SectionHeading className="text-base font-semibold">
                            {copy('decisionActions')}
                          </SectionHeading>
                          <div className="flex flex-wrap gap-2">
                            {availableDecisions.map((option) => (
                              <Link
                                key={option}
                                to={consultationDecisionPath}
                                params={{ requestId, decision: option }}
                                search={recordSearch ?? {}}
                                className={buttonVariants({ variant: 'outline' })}
                                disabled={editorLocked || unconfirmed}
                              >
                                {copy(reasonLabels[option])}
                                {hasDecisionDraft(option) && (
                                  <span className="text-xs font-normal text-muted-foreground">
                                    {copy('decisionDraft')}
                                  </span>
                                )}
                              </Link>
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                  {decision && !canUseDecision && !unconfirmed && (
                    <p role="status" className="rounded-lg border bg-card p-4 text-sm">
                      {recordedDecision === decision
                        ? confirmationText('recorded', locale)
                        : copy('decisionUnavailable')}
                    </p>
                  )}
                  {(canUseDecision || (decision && unconfirmed) || !requestId) && (
                    <Form {...reasonForm}>
                      <form
                        aria-label={copy('reasonFormTitle')}
                        className={decision ? recordEditorFormSurface : recordEditorSurface}
                        onFocus={decision ? keepRecordFieldVisible : undefined}
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (decision && decisionLabel && canUseDecision)
                            prepareReason(
                              decision === 'recover-refund' ? 'recover_refund' : decision,
                              copy(decisionLabel),
                              decisionPaid
                            );
                        }}
                        noValidate
                      >
                        {!decision && (
                          <div className="border-b bg-muted/25 px-4 py-3 sm:px-6">
                            <SectionHeading className="text-base font-semibold">
                              {copy('reasonFormTitle')}
                            </SectionHeading>
                          </div>
                        )}
                        <div className="space-y-4 px-4 py-4 sm:px-6">
                          {reasonForm.formState.errors.root && (
                            <Alert variant="destructive">{copy('validationUnavailable')}</Alert>
                          )}
                          {decisionPaid && decision !== 'recover-refund' && (
                            <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                              {copy('paidClosureHelp')}
                            </p>
                          )}
                          {(decision === 'recover-refund' || !decision) &&
                            BigInt(current.uncovered_credit) > 0n && (
                              <p role="status" className="text-sm text-destructive">
                                {copy('uncoveredCredit')}{' '}
                                <bdi className="font-semibold">
                                  {new Intl.NumberFormat(locale).format(
                                    BigInt(current.uncovered_credit)
                                  )}{' '}
                                  IRR
                                </bdi>
                              </p>
                            )}
                          <FormField
                            control={reasonForm.control}
                            name="reason"
                            render={({ field, fieldState }) => (
                              <FormItem id="consultation-reason">
                                <FormLabel>
                                  {copy(decisionLabel ? decisionLabel + 'Field' : 'note')}
                                </FormLabel>
                                {decisionLabel && (
                                  <div className="space-y-1">
                                    <p
                                      id="consultation-reason-prompt"
                                      className="text-sm text-muted-foreground"
                                    >
                                      {copy(decisionLabel + 'Prompt')}
                                    </p>
                                    <p
                                      id="consultation-reason-visibility"
                                      className="flex items-start gap-2 rounded-md bg-muted/50 px-2.5 py-2 text-xs font-medium"
                                    >
                                      <TableEyeIcon
                                        aria-hidden="true"
                                        className="size-4 shrink-0"
                                      />
                                      {copy('decisionCustomerHistory')}
                                    </p>
                                  </div>
                                )}
                                <FormControl>
                                  <Textarea
                                    {...field}
                                    rows={2}
                                    dir="auto"
                                    aria-required="true"
                                    aria-describedby={
                                      decisionLabel
                                        ? 'consultation-reason-prompt consultation-reason-visibility'
                                        : undefined
                                    }
                                    disabled={
                                      !!action ||
                                      !!feeCommand.current ||
                                      !!resolutionCommand.current ||
                                      commandPending ||
                                      unconfirmed
                                    }
                                    className="max-h-56 min-h-14 resize-y"
                                  />
                                </FormControl>
                                <div className="flex min-w-0 items-baseline gap-x-3">
                                  <div className="min-w-0 flex-1">
                                    <CompactFieldFeedback
                                      help={
                                        decisionLabel ? (
                                          <>
                                            <span className="text-xs">
                                              {copy(decisionLabel + 'Example')}
                                            </span>
                                            <span className="sr-only">
                                              {' '}
                                              {copy(
                                                showPaidReason
                                                  ? 'decisionPaidLimit'
                                                  : 'decisionLimit'
                                              )}
                                            </span>
                                          </>
                                        ) : (
                                          copy(showPaidReason ? 'paidReasonHelp' : 'reasonHelp')
                                        )
                                      }
                                      validationMessage={copy(
                                        showPaidReason
                                          ? 'paidReasonInvalid1000'
                                          : 'reasonInvalid2000'
                                      )}
                                      invalid={!!fieldState.error?.message}
                                    />
                                  </div>
                                  {decisionLabel && field.value.trim().length > 0 && (
                                    <RecordCharacterCount
                                      length={field.value.trim().length}
                                      maxLength={reasonLimit}
                                      locale={locale}
                                    />
                                  )}
                                </div>
                              </FormItem>
                            )}
                          />
                          {!decision && current.has_paid_invoice && (
                            <p className="text-sm text-muted-foreground">
                              {copy('paidClosureHelp')}
                            </p>
                          )}
                        </div>
                        <ReasonActions
                          {...(!decision ? { className: 'max-sm:justify-start' } : {})}
                        >
                          {decisionNote && !editorLocked && !unconfirmed && (
                            <Button type="button" variant="ghost" onClick={resetDecisionNote}>
                              {copy('resetDecisionNote')}
                            </Button>
                          )}
                          {decisionLabel ? (
                            <Button
                              type="submit"
                              loading={reasonForm.formState.isSubmitting || reviewLoading}
                              disabled={!canUseDecision || editorLocked || unconfirmed}
                            >
                              {copy('reviewDecision')}
                            </Button>
                          ) : (
                            availableDecisions.map((option) => (
                              <Button
                                key={option}
                                type="button"
                                variant={option === 'complete' ? 'default' : 'outline'}
                                loading={reasonForm.formState.isSubmitting || reviewLoading}
                                disabled={editorLocked || unconfirmed}
                                onClick={() =>
                                  prepareReason(
                                    option === 'recover-refund' ? 'recover_refund' : option,
                                    copy(reasonLabels[option]),
                                    option === 'recover-refund' ||
                                      ((option === 'reject' || option === 'cancel') &&
                                        current.has_paid_invoice)
                                  )
                                }
                              >
                                {copy(reasonLabels[option])}
                              </Button>
                            ))
                          )}
                        </ReasonActions>
                      </form>
                    </Form>
                  )}
                  {!routedEditor && (
                    <section className="space-y-2">
                      <SectionHeading className="font-semibold">{copy('history')}</SectionHeading>
                      <StatusTimeline
                        label={copy('history')}
                        items={detail.history.map((event, index) => {
                          const presentation = consultationStatus(event.status, copy);
                          return {
                            id: `${event.created_at}-${index}`,
                            title: presentation.label,
                            tone: presentation.tone,
                            state: event.status,
                            dateTime: event.created_at,
                            dateLabel: time.format(event.created_at),
                            actorLabel: [
                              ['staff', 'customer', 'unknown'].includes(event.actor_type)
                                ? event.actor_name
                                : null,
                              historyContextText(event.actor_type, locale),
                            ]
                              .filter(Boolean)
                              .join(' · '),
                            description: event.reason ?? undefined,
                          };
                        })}
                      />
                    </section>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      </Content>
      {action && actionScope.current === workScope && (
        <Suspense fallback={<LoadingStatus>{feeCopy('checking')}</LoadingStatus>}>
          <TeamActionDialog
            action={action}
            focusSummary={Boolean(resolutionReview || feeReview)}
            confirmationDisabled={unconfirmed}
            onPendingChange={(pending) => {
              if (!currentAction()) return;
              if (pending && (resolutionCommand.current || feeCommand.current))
                invalidateFeeReads();
              commandPendingRef.current = pending;
              setCommandPending(pending);
            }}
            onCommandDispatch={(dispatched) => {
              const command = feeCommand.current ?? resolutionCommand.current;
              if (command && currentAction()) command.attempted = dispatched || command.uncertain;
            }}
            onValidationError={(fields) =>
              currentAction() &&
              !resolutionCommand.current &&
              staffCommand.current?.kind === 'reason' &&
              fields.length > 0 &&
              fields.every((field) => field === 'reason') &&
              reasonFields(fields)
            }
            onUnconfirmed={() => {
              if (!currentAction()) return;
              if (feeCommand.current) {
                feeUnknown(feeCommand.current);
                return;
              }
              if (resolutionCommand.current) {
                resolutionUnknown(resolutionCommand.current);
                return;
              }
              const command = staffCommand.current;
              if (!command || (command.kind === 'reason' && command.paid)) return;
              recoveringCommand.current = command;
              unconfirmedRef.current = true;
              setUnconfirmed(true);
            }}
            onDenied={() => {
              if (currentAction()) denyAction();
            }}
            summary={
              resolutionReview ? (
                <FinancialReviewSummary
                  compact
                  title={copy('paidResolutionReviewTitle')}
                  rows={[
                    {
                      id: 'profile',
                      label: copy('customer'),
                      value: resolutionReview.data.profileName,
                    },
                    {
                      id: 'service',
                      label: copy('details'),
                      value: resolutionReview.data.serviceTitle[locale],
                    },
                    {
                      id: 'status',
                      label: copy('status'),
                      value: copy(`status_${resolutionReview.data.currentStatus}`),
                    },
                    {
                      id: 'outcome',
                      label: copy('nextStep'),
                      value: copy(`status_${resolutionReview.data.resultingStatus}`),
                    },
                    ...(resolutionReview.data.currentInvoice
                      ? [
                          {
                            id: 'invoice',
                            label: copy('paidFeeReviewInvoice'),
                            value: resolutionReview.data.currentInvoice.id,
                          },
                          {
                            id: 'invoiceState',
                            label: copy('invoiceStatus'),
                            value: copy(
                              `invoice_state_${resolutionReview.data.currentInvoice.state}`
                            ),
                          },
                          {
                            id: 'invoicePaid',
                            label: copy('decisionReviewAlreadyPaid'),
                            value: `${new Intl.NumberFormat(locale).format(BigInt(resolutionReview.data.currentInvoice.paidAmount))} IRR`,
                          },
                        ]
                      : []),
                    ...(resolutionReview.data.cancelInvoiceId
                      ? [
                          {
                            id: 'cancelInvoice',
                            label: copy('paidResolutionCancelInvoice'),
                            value: resolutionReview.data.cancelInvoiceId,
                          },
                        ]
                      : []),
                    { id: 'reason', label: copy('reason'), value: resolutionReview.data.reason },
                    ...(resolutionReview.data.totalCredit !== '0'
                      ? [
                          {
                            id: 'credit',
                            label: copy('creditAdjustment'),
                            value: `${new Intl.NumberFormat(locale).format(BigInt(resolutionReview.data.totalCredit))} IRR`,
                          },
                        ]
                      : []),
                    ...resolutionReview.data.refundAllocations.map((allocation) => ({
                      id: `refund-${allocation.invoiceId}`,
                      label: copy('paidFeeReviewRefundInvoice'),
                      value: `${allocation.invoiceId} · ${new Intl.NumberFormat(locale).format(BigInt(allocation.amount))} IRR`,
                    })),
                  ]}
                  total={{
                    label: copy('paidResolutionRefundTotal'),
                    value: `${new Intl.NumberFormat(locale).format(BigInt(resolutionReview.data.totalRefund))} IRR`,
                  }}
                  notice={copy(
                    resolutionReview.data.action === 'recover_refund'
                      ? 'paidResolutionRecoveryOutcome'
                      : 'paidResolutionCloseOutcome'
                  )}
                />
              ) : feeReview && feeCommand.current ? (
                <ConsultationFeeReviewSummary
                  review={feeReview}
                  source={feeCommand.current.source}
                  formatDate={time.format}
                />
              ) : decisionReview && !decisionReview.paid ? (
                <div className="space-y-3 rounded-lg border bg-muted/25 p-4">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm text-muted-foreground">{copy('decisionOutcome')}</span>
                    <StatusBadge
                      state={decisionReview.expectedStatus}
                      {...consultationStatus(decisionReview.expectedStatus, copy)}
                    />
                  </div>
                  <div className="space-y-1.5 border-t pt-3">
                    <h3 className="text-sm font-semibold">
                      {copy(decisionLabel ? decisionLabel + 'Field' : 'reason')}
                    </h3>
                    <p className="text-sm whitespace-pre-line wrap-anywhere" dir="auto">
                      {decisionReview.reason}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {copy('decisionCustomerHistory')}
                    </p>
                  </div>
                </div>
              ) : undefined
            }
            onClose={() => {
              if (!currentAction()) return;
              const command = feeCommand.current;
              if (command) {
                if (command.uncertain || (command.attempted && !command.rejected))
                  feeUnknown(command);
                else feeRelease(command);
              } else if (resolutionCommand.current) {
                const resolution = resolutionCommand.current;
                if (resolution.uncertain || (resolution.attempted && !resolution.rejected))
                  resolutionUnknown(resolution);
                else resolutionRelease(resolution);
              } else clearAction();
            }}
            onSuccess={async (result) => {
              if (!currentAction()) return;
              const feeCaptured = feeCommand.current;
              if (feeCaptured) {
                if (
                  !feeActive(feeCaptured) ||
                  !matchedConsultationFeeReceipt(result, feeCaptured.review)
                )
                  throw new Error('Consultation fee receipt did not match');
                feeCommand.current = null;
                setFeeUncertain(false);
                offerDirty.current = false;
                setOfferKey(crypto.randomUUID());
                const { fee, validUntil, scope, deliverables } = feeForm.getValues();
                applySavedFeeFields({
                  fee,
                  validUntil,
                  reason: '',
                  ...(feeCaptured.source.status === 'offer_accepted'
                    ? {}
                    : { scope, deliverables }),
                });
                setFeeReview(null);
                clearAction();
                refresh();
                return confirmationText('recorded', locale);
              }
              const resolutionCaptured = resolutionCommand.current;
              if (resolutionCaptured) {
                if (
                  !resolutionActive(resolutionCaptured) ||
                  !matchedConsultationResolutionReceipt(result, resolutionCaptured.review)
                )
                  throw new Error('Consultation resolution receipt did not match');
                resolutionCommand.current = null;
                setResolutionUncertain(false);
                setRecordedDecision(displayedReason.current);
                reasonForm.reset({ reason: '' });
                offerDirty.current = true;
                clearAction();
                refresh();
                return confirmationText('recorded', locale);
              }
              if (
                (feeReview || resolutionReview) &&
                (result as { financialReview?: { hash?: string } } | null)?.financialReview
                  ?.hash !== (feeReview ?? resolutionReview)?.hash
              )
                throw new Error('Consultation fee confirmation did not match the review');
              const command = staffCommand.current;
              if (
                command &&
                !(command.kind === 'reason' && command.paid) &&
                !matchedStaffCommand(result, command)
              )
                throw new Error('Consultation staff receipt did not match');
              if (command) {
                if (command.kind === 'reason') {
                  setRecordedDecision(displayedReason.current);
                  reasonForm.reset({ reason: '' });
                }
                recoveringCommand.current = null;
                unconfirmedRef.current = false;
                setUnconfirmed(false);
              } else if (feeReview) {
                offerDirty.current = false;
              }
              if (feeReview || resolutionReview) setOfferKey(crypto.randomUUID());
              setFeeReview(null);
              setResolutionReview(null);
              clearAction();
              refresh();
              return (command && !(command.kind === 'reason' && command.paid)) ||
                feeReview ||
                resolutionReview
                ? confirmationText('recorded', locale)
                : undefined;
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
