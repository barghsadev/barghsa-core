import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { TableCellDetails } from '../components/HistoryTable.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, Link, Navigate, notFound } from '@tanstack/react-router';
import { queryKeys } from '../lib/query-keys.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import { CompactFieldFeedback } from '../components/CompactFieldFeedback.js';
import {
  RecordEditorActions,
  RecordEditorDisclosure,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';
import { SavingFulfillmentSite } from '../components/SavingFulfillmentSite.js';
import { SavingTextCount } from '../components/SavingTextCount.js';
import { SavingFulfillmentHistory } from '../components/SavingFulfillmentProgress.js';
import type { SavingFulfillmentEvent } from '../lib/saving-fulfillment.js';
import { LoadingStatus, ListPage, ListRefreshButton } from '@barghsa/ui';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  Button,
  buttonVariants,
  Card,
  CardContent,
  FinancialReviewSummary,
  Input,
  Textarea,
  StatusBadge,
  statusTone,
} from '@barghsa/ui';
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingStaffReview } from '@barghsa/i18n/saving-staff-review';
import { tSavingChange } from '@barghsa/i18n/saving-change';
import type {
  SavingOperationEditorDraft,
  SavingOperationReview,
} from '../lib/saving-staff-operation-form.js';
import {
  savingOrderEditor,
  savingOperationPath,
  savingOperationRoute,
  savingOperations,
  type SavingOperationRoute,
  type SavingOrderEditor,
} from '../lib/saving-operation-route.js';
import { tSavingOperations } from '@barghsa/i18n/saving-operations';
import type {
  SavingHardwareDraftCache,
  SavingHardwareOption,
  SavingHardwareOwner,
} from '../lib/saving-hardware-form.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { Form, FormControl, FormField, FormItem, FormLabel, useZodForm } from '@barghsa/ui/form';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useOwnedFinancialRead } from '../hooks/useOwnedFinancialRead.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { sameFormData } from '../lib/form-receipt.js';
import {
  matchedSavingAddressReceipt,
  publicSavingAddressError,
  definitiveSavingAddressRejection,
  type SavingAddressDraft,
} from '../lib/saving-address-amendment-form.js';
import { t } from '@barghsa/i18n/workspace';
import {
  parseSavingAddressAmendmentReview,
  type SavingAddressAmendmentReview,
} from '@barghsa/shared/finance';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { withCsrf } from '../lib/csrf.js';
import {
  staffOrderId,
  type SavingQueueFilters,
  type StaffOrderListQuery,
} from '../lib/staff-order-list-query.js';
import { useLocale } from '../hooks/useLocale.js';
import { QueueEmptyState } from '../components/QueueEmptyState.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { OrderDiscussionSection } from '../components/OrderDiscussionSection.js';
import { SavingOrderDocuments } from '../components/SavingOrderDocuments.js';
import {
  SavingOrderRevisionHistory,
  type SavingOrderRevision,
} from '../components/SavingOrderRevisionHistory.js';
import {
  SavingAddressAmendmentHistory,
  type SavingAddressAmendment,
} from '../components/SavingAddressAmendmentHistory.js';
import {
  SavingHardwareAmendmentHistory,
  type SavingHardwareAmendment,
} from '../components/SavingHardwareAmendmentHistory.js';
import { ContractCancellationRequestQueue } from '../components/ContractCancellationRequestQueue.js';
import {
  SavingHardwareUpgradeHistory,
  canCancelSavingHardwareUpgrade,
  type SavingHardwareUpgrade,
} from '../components/SavingHardwareUpgradeHistory.js';

type StageName =
  | 'request_confirmation'
  | 'product_delivery'
  | 'installation_and_document_upload'
  | 'equipment_handover'
  | 'process_completion';

function savingStaffCopy(locale: ReturnType<typeof useLocale>) {
  return (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
}

const SavingHardwareCommandForm = lazy(() =>
  import('../components/SavingHardwareCommandForm.js').then((module) => ({
    default: module.SavingHardwareCommandForm,
  }))
);
const SavingStaffOperationForm = lazy(() =>
  import('../components/SavingStaffOperationForm.js').then((module) => ({
    default: module.SavingStaffOperationForm,
  }))
);
const SavingInstallationAddressPicker = lazy(() =>
  import('../components/SavingInstallationAddressPicker.js').then((module) => ({
    default: module.SavingInstallationAddressPicker,
  }))
);
interface Order {
  id: string;
  orderId: string;
  profileId: string;
  customerName: string;
  agreementSnapshot: string;
  refundedIrR: string;
  pendingRefundIrR: string;
  status: string;
  financialStatus: string;
  submittedAt: string;
  billIdentifier: string;
  addressSnapshot: { full_address?: string; [key: string]: unknown };
  installationAddressId: string;
  hardwareProductId: string;
  hardwareTitle: { fa: string; en: string };
  pricingSnapshot: { plan?: { title?: { fa: string; en: string } } };
  versionId: string;
  invoiceId: string;
  invoiceState: string;
  contractId: string;
  contractState: string;
  totalIrR: string;
  paidIrR: string;
}
interface Stage {
  stage: StageName;
  status: string;
  completed_at: string | null;
  explanation: string | null;
  handover_description: string | null;
}
interface Detail extends Order {
  stages: Stage[];
  events: SavingFulfillmentEvent[];
  eventsTruncated?: boolean;
  revisions: SavingOrderRevision[];
  addressAmendments: SavingAddressAmendment[];
  hardwareAmendments: SavingHardwareAmendment[];
  hardwareUpgrades: SavingHardwareUpgrade[];
  addressOptions: Array<{ id: string; fullAddress: string; postalCode: string }>;
  hardwareOptions: SavingHardwareOption[];
  canAmendAddress: boolean;
  canAmendHardware: boolean;
}

function stagePrerequisites(stage: StageName, order: Detail) {
  const reasons: Array<
    'staffPaymentRequired' | 'staffActiveContractRequired' | 'staffUpgradePaymentRequired'
  > = [];
  if (
    (stage === 'product_delivery' || stage === 'process_completion') &&
    order.invoiceState !== 'Paid'
  )
    reasons.push('staffPaymentRequired');
  if (
    stage === 'product_delivery' &&
    order.hardwareUpgrades?.some((upgrade) => upgrade.status === 'awaiting_payment')
  )
    reasons.push('staffUpgradePaymentRequired');
  if (stage === 'process_completion' && !['Active', 'Completed'].includes(order.contractState))
    reasons.push('staffActiveContractRequired');
  return reasons;
}

function reviewPriceLines(snapshot: Record<string, unknown>) {
  return Array.isArray(snapshot.lines)
    ? snapshot.lines.filter(
        (
          line
        ): line is {
          title: { fa: string; en: string };
          amountIrR: string;
          discountIrR: string;
          netIrR: string;
          vatIrR: string;
        } =>
          !!line &&
          typeof line === 'object' &&
          !!line.title &&
          typeof line.title.fa === 'string' &&
          typeof line.title.en === 'string' &&
          ['amountIrR', 'discountIrR', 'netIrR', 'vatIrR'].every(
            (key) => typeof line[key] === 'string'
          )
      )
    : [];
}

export function SavingOrderRecord() {
  const orderRoute = getRouteApi(savingOperationPath);
  const params = orderRoute.useParams();
  const search = orderRoute.useSearch();
  const orderId = staffOrderId(params.orderId).toLowerCase();
  const editor = savingOrderEditor(params.operation, params.upgradeId);
  if (!orderId || ((params.operation || params.upgradeId) && !editor)) throw notFound();
  const upgradeId = editor?.kind === 'cancel-upgrade' ? editor.upgradeId : undefined;
  if (params.orderId !== orderId || params.upgradeId !== upgradeId)
    return (
      <Navigate
        to={savingOperationPath}
        params={{ ...params, orderId, upgradeId }}
        search={search}
        replace
      />
    );
  return (
    <AdminSavingOrdersPage key={orderId} recordId={orderId} queueSearch={search} editor={editor} />
  );
}

export default function AdminSavingOrdersPage({
  queries,
  recordId,
  queueSearch,
  editor,
}: {
  queries?: StaffOrderListQuery;
  recordId?: string;
  queueSearch?: SavingQueueFilters;
  editor?: SavingOrderEditor | undefined;
} = {}) {
  const operation = editor?.kind === 'operation' ? editor.operation : undefined;
  const client = useQueryClient();
  const reader = useId();
  const readSequence = useRef(0);
  const locale = useLocale();
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const time = useAccountTime(locale);
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  const statusLabel = (value: string) =>
    copy(
      value === 'awaiting_staff_review'
        ? 'staffReview'
        : value === 'in_progress'
          ? 'inProgress'
          : value
    );
  const [accepted, setAccepted] = useState<{
    criteria: string;
    actor: string | null;
    profileRevision: number;
    cursor: string | null;
    orders: Order[];
    nextAfter: string | null;
  } | null>(null);
  const [localLane, setLocalLane] = useState<'review' | 'fulfillment'>('review');
  const lane = queries?.queue.query.filters.lane || queueSearch?.lane || localLane;
  const otherLane = lane === 'review' ? 'fulfillment' : 'review';
  const showQueue = !recordId;
  const acceptedCurrent =
    accepted?.criteria === lane &&
    accepted.actor === actor &&
    accepted.profileRevision === profileRevision;
  const orders = acceptedCurrent ? accepted.orders : [];
  const nextAfter = acceptedCurrent ? accepted.nextAfter : null;
  const [localAfter, setLocalAfter] = useState<string | null>(null);
  const after = queries ? queries.queue.query.cursor || null : localAfter;
  const setAfter = (value: string | null) =>
    queries ? queries.queue.setQuery({ cursor: value ?? '' }) : setLocalAfter(value);
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const selected = recordId ?? (queries ? queries.selected : localSelected)?.toLowerCase() ?? null;
  const setSelected = (id: string | null, replace = false) => {
    if (recordId) return;
    if (queries) queries.select(id, replace);
    else setLocalSelected(id);
  };
  const [loadedDetail, setDetail] = useState<Detail | null>(null);
  const sourceScope = JSON.stringify([actor, profileRevision, selected, recordId ? null : lane]);
  const currentScope = useRef(sourceScope);
  currentScope.current = sourceScope;
  const withdrawnDraftScope = useRef<string | null>(null);
  const currentDraftScope = useRef(sourceScope);
  currentDraftScope.current = withdrawnDraftScope.current === sourceScope ? '' : sourceScope;
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const currentProfileRevision = useRef(profileRevision);
  currentProfileRevision.current = profileRevision;
  const currentLane = useRef(lane);
  currentLane.current = lane;
  const [detailScope, setDetailScope] = useState('');
  const detail = loadedDetail?.id === selected && detailScope === sourceScope ? loadedDetail : null;
  const addressOwner = useRef<SavingAddressOwner | null>(null);
  const addressDraft = useRef<SavingAddressDraftCache | null>(null);
  if (addressDraft.current && addressDraft.current.baseScope !== sourceScope)
    addressDraft.current = null;
  const addressScope = JSON.stringify([
    sourceScope,
    detail?.profileId,
    detail?.versionId,
    detail?.installationAddressId,
  ]);
  const addressCurrentScope = useRef(addressScope);
  addressCurrentScope.current = addressScope;
  const [, setAddressLockRevision] = useState(0);
  const hardwareDrafts = useRef(new Map<string, SavingHardwareDraftCache>());
  for (const [id, draft] of hardwareDrafts.current) {
    if (draft.baseScope !== sourceScope) hardwareDrafts.current.delete(id);
  }
  const hardwareScope = JSON.stringify([
    sourceScope,
    detail?.profileId,
    detail?.versionId,
    detail?.hardwareProductId,
    detail?.hardwareTitle,
    detail?.billIdentifier,
    detail?.customerName,
    detail?.agreementSnapshot,
    detail?.refundedIrR,
    detail?.pendingRefundIrR,
    detail?.canAmendHardware,
    detail?.contractId,
    detail?.contractState,
    detail?.invoiceId,
    detail?.invoiceState,
    detail?.totalIrR,
    detail?.paidIrR,
    detail?.addressSnapshot,
    detail?.hardwareOptions,
    detail?.hardwareUpgrades,
  ]);
  const hardwareCurrentScope = useRef(hardwareScope);
  hardwareCurrentScope.current = hardwareScope;
  const operationScope = JSON.stringify([
    hardwareScope,
    detail?.status,
    detail?.pricingSnapshot,
    detail?.stages,
  ]);
  const operationCurrentScope = useRef(operationScope);
  operationCurrentScope.current = operationScope;
  const readEpoch = useRef(0);
  const queueAbort = useRef<AbortController | null>(null);
  const detailAbort = useRef<AbortController | null>(null);
  const recordNavigationLocked = () =>
    !!addressOwner.current?.attempted || !!addressOwner.current?.uncertain;
  const navigationLocked = () => !!addressOwner.current?.kind || recordNavigationLocked();

  const [note, setNote] = useState('');
  const [handover, setHandover] = useState('');
  const operationDrafts = useRef<Partial<Record<SavingOperationRoute, SavingOperationEditorDraft>>>(
    {}
  );
  function hasOrderDraft() {
    const address = addressDraft.current?.value;
    if (address?.addressId || address?.reason) return true;
    if (
      Array.from(hardwareDrafts.current.values()).some(
        ({ value }) => !!(value.hardwareProductId || value.reason)
      )
    )
      return true;
    return Object.entries(operationDrafts.current).some(([route, draft]) => {
      const stage = savingOperationRoute(route);
      const editable =
        stage === 'reject'
          ? detail?.status === 'awaiting_staff_review'
          : stage &&
            detail?.stages.some(
              (item) => item.stage === savingOperations[stage] && item.status === 'in_progress'
            );
      return editable && !!(draft.note || draft.handover || draft.skipHandover);
    });
  }
  const [revision, setRevision] = useState(0);
  const [listRevision, setListRevision] = useState(0);
  const [detailRevision, setDetailRevision] = useState(0);
  const [detailError, setDetailError] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'forbidden'>('loading');

  function refreshQueue() {
    if (navigationLocked()) return;
    if (recordId) {
      setDetailRevision((value) => value + 1);
      return;
    }
    setAfter(null);
    setRevision((value) => value + 1);
  }

  function changeLane(value: 'review' | 'fulfillment') {
    if (navigationLocked() || value === lane) return;
    if (queries) queries.changeLane(value);
    else {
      setLocalLane(value);
      setLocalAfter(null);
      setSelected(null);
    }
  }

  function withdrawSelected(reason: 'forbidden' | 'missing', id: string) {
    withdrawnDraftScope.current = sourceScope;
    ++readEpoch.current;
    queueAbort.current?.abort();
    detailAbort.current?.abort();
    addressDraft.current = null;
    hardwareDrafts.current.clear();
    operationDrafts.current = {};
    setDetail(null);
    setDetailError(true);
    setNote('');
    setHandover('');
    if (reason === 'forbidden') {
      setAccepted(null);
      setState('forbidden');
      setSelected(null, true);
    } else {
      setAccepted((current) =>
        current ? { ...current, orders: current.orders.filter((row) => row.id !== id) } : null
      );
      setState(acceptedCurrent ? 'ready' : 'error');
    }
  }

  useEffect(() => {
    if (!showQueue) return;
    const controller = new AbortController();
    queueAbort.current = controller;
    const epoch = readEpoch.current;
    const fresh = () =>
      !controller.signal.aborted &&
      epoch === readEpoch.current &&
      currentActor.current === actor &&
      currentProfileRevision.current === profileRevision &&
      currentLane.current === lane;
    setState('loading');
    const params = new URLSearchParams({ lane });
    if (after) params.set('after', after);
    const key = queryKeys.saving.list(
      {
        context: 'staff',
        ownerId: actor ?? 'staff-session',
        accountId: actor,
        revision: profileRevision,
      },
      params,
      ++readSequence.current
    );
    const queryKey = [...key, reader, 'staff-queue'] as const;
    const cancel = () => void client.cancelQueries({ queryKey, exact: true });
    controller.signal.addEventListener('abort', cancel, { once: true });
    void client
      .fetchQuery({
        queryKey,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal }) =>
          readWithDeadline(signal, async (transport) => {
            const response = await fetch(`/api/staff/saving/orders?${params}`, {
              credentials: 'include',
              signal: transport,
            });
            return {
              ok: response.ok,
              status: response.status,
              data: response.ok
                ? ((await response.json()) as { orders: Order[]; nextAfter: string | null })
                : null,
            };
          }),
      })
      .then(async (response) => {
        if (!fresh()) return null;
        if (response.status === 401 || response.status === 403) {
          if (fresh()) {
            setAccepted(null);
            setSelected(null, true);
            setDetail(null);
            setState('forbidden');
          }
          return null;
        }
        if (!response.ok) throw new Error('queue');
        const value = response.data;
        if (
          !Array.isArray(value?.orders) ||
          value.orders.some((order) => !staffOrderId(order?.id) || !order.pricingSnapshot)
        )
          throw new Error('Invalid saving order queue');
        return value;
      })
      .then((value) => {
        if (fresh() && value) {
          setAccepted((current) => {
            const extending =
              !!after &&
              current?.criteria === lane &&
              current.actor === actor &&
              current.profileRevision === profileRevision &&
              current.nextAfter === after &&
              current.cursor !== after;
            const previous = extending ? current.orders : [];
            const shown = new Set(previous.map((order) => order.id));
            return {
              criteria: lane,
              actor,
              profileRevision,
              cursor: after,
              orders: [...previous, ...value.orders.filter((order) => !shown.has(order.id))],
              nextAfter: staffOrderId(value.nextAfter) || null,
            };
          });
          setState('ready');
        }
      })
      .catch(() => {
        if (fresh()) setState('error');
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
    };
  }, [after, lane, revision, listRevision, actor, profileRevision, client, reader, showQueue]);

  useEffect(() => {
    setNote('');
    setHandover('');
    operationDrafts.current = {};
  }, [sourceScope]);

  useEffect(() => {
    setDetailError(false);
    if (!selected) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    detailAbort.current = controller;
    const epoch = readEpoch.current;
    const fresh = () =>
      !controller.signal.aborted &&
      epoch === readEpoch.current &&
      currentScope.current === sourceScope;
    setDetail(null);
    const key = queryKeys.saving.detail(
      {
        context: 'staff',
        ownerId: actor ?? 'staff-session',
        accountId: actor,
        revision: profileRevision,
      },
      JSON.stringify([selected, lane, reader, ++readSequence.current])
    );
    const cancel = () => void client.cancelQueries({ queryKey: key, exact: true });
    controller.signal.addEventListener('abort', cancel, { once: true });
    void client
      .fetchQuery({
        queryKey: key,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal }) =>
          readWithDeadline(signal, async (transport) => {
            const response = await fetch(
              `/api/staff/saving/orders/${encodeURIComponent(selected)}`,
              {
                credentials: 'include',
                signal: transport,
              }
            );
            return {
              ok: response.ok,
              status: response.status,
              data: response.ok ? ((await response.json()) as Detail) : null,
            };
          }),
      })
      .then(async (response) => {
        if (!fresh()) return null;
        if (response.status === 401 || response.status === 403) {
          withdrawSelected('forbidden', selected);
          return null;
        }
        if (response.status === 404) {
          withdrawSelected('missing', selected);
          return null;
        }
        if (!response.ok) throw new Error('detail');
        const value = response.data;
        if (value?.id !== selected) throw new Error('Invalid saving order detail');
        return value;
      })
      .then((value) => {
        if (fresh() && value) {
          withdrawnDraftScope.current = null;
          setDetail(value);
          setDetailScope(sourceScope);
        }
      })
      .catch(() => {
        if (fresh()) setDetailError(true);
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
    };
  }, [sourceScope, revision, detailRevision, client, reader, actor, profileRevision]);

  function beginCommand() {
    ++readEpoch.current;
    queueAbort.current?.abort();
    detailAbort.current?.abort();
    if (accepted) setState('ready');
  }
  function addressForm(order: Detail, dedicated = false) {
    return (
      <Suspense fallback={<LoadingStatus>{copy('staffLoading')}</LoadingStatus>}>
        <PaidSavingAddressForm
          dedicated={dedicated}
          key={addressScope}
          order={order}
          owner={addressOwner}
          scope={addressScope}
          currentScope={addressCurrentScope}
          draftCache={addressDraft}
          baseScope={sourceScope}
          currentBaseScope={currentDraftScope}
          blocked={() => !!addressOwner.current}
          notify={() => setAddressLockRevision((value) => value + 1)}
          onPending={beginCommand}
          onSuccess={refreshQueue}
          onWithdraw={(reason) => withdrawSelected(reason, order.id)}
        />
      </Suspense>
    );
  }
  function hardwareForm(order: Detail, upgrade?: SavingHardwareUpgrade, dedicated = false) {
    return (
      <Suspense fallback={<LoadingStatus>{copy('staffLoading')}</LoadingStatus>}>
        <SavingHardwareCommandForm
          dedicated={dedicated}
          key={`${hardwareScope}:${upgrade?.id ?? 'hardware'}`}
          {...(upgrade ? { upgrade } : {})}
          order={order}
          owner={addressOwner}
          scope={hardwareScope}
          currentScope={hardwareCurrentScope}
          draftCache={hardwareDrafts}
          baseScope={sourceScope}
          currentBaseScope={currentDraftScope}
          blocked={() => !!addressOwner.current}
          notify={() => setAddressLockRevision((value) => value + 1)}
          onPending={beginCommand}
          onSuccess={refreshQueue}
          onWithdraw={(reason) => withdrawSelected(reason, order.id)}
        />
      </Suspense>
    );
  }
  const editorKind = editor?.kind;
  const upgradeId = editor?.kind === 'cancel-upgrade' ? editor.upgradeId : undefined;
  const selectedUpgrade = upgradeId
    ? detail?.hardwareUpgrades?.find((entry) => entry.id === upgradeId)
    : undefined;
  const upgrade =
    selectedUpgrade && canCancelSavingHardwareUpgrade(selectedUpgrade)
      ? selectedUpgrade
      : undefined;
  const recordHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (recordId) recordHeading.current?.focus();
  }, [recordId, operation, editorKind, upgradeId]);
  const title = copy(
    operation
      ? operation === 'reject'
        ? 'staffReject'
        : savingOperations[operation]
      : editorKind === 'installation-address'
        ? 'staffAmendAddress'
        : editorKind === 'hardware'
          ? 'staffAmendHardware'
          : editorKind === 'cancel-upgrade'
            ? 'staffUpgradeCancellationTitle'
            : 'staffRecordTitle'
  );
  const formUnavailable =
    detail &&
    ((editorKind === 'installation-address' && !detail.canAmendAddress) ||
      (editorKind === 'hardware' && !detail.canAmendHardware) ||
      (editorKind === 'cancel-upgrade' && !upgrade));
  const operationForm = detail && (!editor || operation) && (
    <Suspense fallback={<LoadingStatus>{copy('staffLoading')}</LoadingStatus>}>
      <SavingStaffOperationForm
        key={operationScope}
        order={detail}
        workflow={
          recordId ? { orderId: recordId, search: queueSearch ?? {}, operation } : undefined
        }
        draft={
          recordId
            ? (operation && operationDrafts.current[operation]) || { note: '', handover: '' }
            : { note, handover }
        }
        onDraft={(value) => {
          if (operationCurrentScope.current !== operationScope) return;
          if (operation) operationDrafts.current[operation] = value;
          else if (!recordId) {
            setNote(value.note);
            setHandover(value.handover);
          }
        }}
        owner={addressOwner}
        scope={operationScope}
        currentScope={operationCurrentScope}
        notify={() => setAddressLockRevision((value) => value + 1)}
        onPending={() => {
          ++readEpoch.current;
          queueAbort.current?.abort();
          detailAbort.current?.abort();
          setState(acceptedCurrent ? 'ready' : 'error');
        }}
        onSuccess={refreshQueue}
        onWithdraw={(reason) => withdrawSelected(reason, detail.id)}
        prerequisites={(stage) => stagePrerequisites(stage, detail).map((reason) => copy(reason))}
        summary={(review) => <SavingStaffOperationSummary review={review} />}
      />
    </Suspense>
  );
  const Content = showQueue ? ListPage : 'div';
  return (
    <section
      data-slot={recordId ? 'saving-staff-order' : undefined}
      className={editor ? 'mx-auto max-w-3xl space-y-4' : 'space-y-5'}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {recordId ? (
        <>
          <RecordDraftGuard
            locale={locale}
            saving={recordNavigationLocked}
            dirty={hasOrderDraft}
            keepsDraft={({ pathname }) => {
              const orderPath = `/admin/saving-orders/${recordId}`;
              const path = pathname.replace(/\/$/, '');
              if (path === orderPath) return true;
              if (!path.startsWith(`${orderPath}/`)) return false;
              const segments = path.slice(orderPath.length + 1).split('/');
              return segments.length <= 2 && !!savingOrderEditor(segments[0], segments[1]);
            }}
            onLeaveAttempt={() => addressOwner.current?.abandonReview?.()}
          />
          <header className="space-y-3">
            <Link
              to={editor ? savingOperationPath : '/admin/saving-orders'}
              params={
                editor ? { orderId: recordId, operation: undefined, upgradeId: undefined } : {}
              }
              search={queueSearch ?? {}}
              className="touch-action text-sm text-primary underline underline-offset-4"
              aria-disabled={recordNavigationLocked() || undefined}
              onClick={(event) => {
                if (recordNavigationLocked()) event.preventDefault();
              }}
            >
              {editor ? tSavingOperations('backToOrder', locale) : copy('staffBackToQueue')}
            </Link>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h1 ref={recordHeading} tabIndex={-1} className="text-2xl font-semibold">
                  {title}
                </h1>
                {editor && detail && (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <bdi>{detail.customerName}</bdi>
                    <StatusBadge
                      state={detail.status}
                      label={statusLabel(detail.status)}
                      tone={statusTone(detail.status)}
                    />
                  </div>
                )}
              </div>
              {detail && (
                <ListRefreshButton
                  label={copy('staffRefresh')}
                  onClick={refreshQueue}
                  disabled={navigationLocked()}
                />
              )}
            </div>
            {detail && !editor && (detail.canAmendAddress || detail.canAmendHardware) && (
              <nav aria-label={copy('staffOrderSections')} className="flex flex-wrap gap-2">
                {detail.canAmendAddress && (
                  <Link
                    to={savingOperationPath}
                    params={{ orderId: recordId, operation: 'installation-address' }}
                    search={queueSearch ?? {}}
                    disabled={navigationLocked()}
                    className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                  >
                    {copy('staffAmendAddress')}
                  </Link>
                )}
                {detail.canAmendHardware && (
                  <Link
                    to={savingOperationPath}
                    params={{ orderId: recordId, operation: 'hardware' }}
                    search={queueSearch ?? {}}
                    disabled={navigationLocked()}
                    className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                  >
                    {copy('staffAmendHardware')}
                  </Link>
                )}
              </nav>
            )}
          </header>
        </>
      ) : (
        <h1 className="text-3xl font-semibold">{copy('staffTitle')}</h1>
      )}
      {time.notice}
      <Content>
        {showQueue && (
          <ListPage.Toolbar
            filters={
              <div className="flex flex-wrap gap-2" aria-label={copy('staffQueue')}>
                <Button
                  variant={lane === 'review' ? 'secondary' : 'outline'}
                  aria-pressed={lane === 'review'}
                  disabled={navigationLocked()}
                  onClick={() => changeLane('review')}
                >
                  {copy('staffReviewLane')}
                </Button>
                <Button
                  variant={lane === 'fulfillment' ? 'secondary' : 'outline'}
                  aria-pressed={lane === 'fulfillment'}
                  disabled={navigationLocked()}
                  onClick={() => changeLane('fulfillment')}
                >
                  {copy('staffFulfillmentLane')}
                </Button>
              </div>
            }
            actions={
              <ListRefreshButton
                label={copy('staffRefresh')}
                onClick={refreshQueue}
                disabled={state === 'loading' || navigationLocked()}
              />
            }
          />
        )}
        {showQueue && (
          <ContractCancellationRequestQueue
            service="savings"
            onOpenSavingOrder={(id) => {
              if (navigationLocked()) return;
              setSelected(id);
              setNote('');
              setHandover('');
            }}
          />
        )}
        <div
          className={
            recordId || queueSearch
              ? 'min-w-0 space-y-5'
              : 'grid gap-5 xl:grid-cols-[minmax(16rem,1fr)_minmax(24rem,2fr)]'
          }
        >
          {showQueue && (
            <div className="space-y-2" aria-label={copy('staffQueue')}>
              <ListPage.Content
                loading={state === 'loading'}
                error={state === 'error' || state === 'forbidden'}
                empty={orders.length === 0}
                retainContent={orders.length > 0 && state !== 'forbidden'}
                loadingView={
                  <RecordListSkeleton label={copy('staffLoading')} view="card" headings={[]} />
                }
                errorView={
                  state === 'forbidden' ? (
                    <p role="alert">{copy('staffForbidden')}</p>
                  ) : (
                    <div className="space-y-2">
                      <p role="alert">{copy('staffError')}</p>
                      <Button
                        variant="outline"
                        disabled={navigationLocked()}
                        onClick={() => {
                          if (!navigationLocked()) setListRevision((value) => value + 1);
                        }}
                      >
                        {t('historyPagination.retry', locale)}
                      </Button>
                    </div>
                  )
                }
                emptyView={
                  after ? (
                    <p>{copy(lane === 'review' ? 'staffReviewEmpty' : 'staffFulfillmentEmpty')}</p>
                  ) : (
                    <QueueEmptyState
                      locale={locale}
                      message={copy(
                        lane === 'review' ? 'staffReviewEmpty' : 'staffFulfillmentEmpty'
                      )}
                      alternatives={[
                        {
                          value: otherLane,
                          label: copy(
                            otherLane === 'review' ? 'staffReviewLane' : 'staffFulfillmentLane'
                          ),
                          path: `/api/staff/saving/orders?lane=${otherLane}`,
                        },
                      ]}
                      hasResults={(body) => {
                        const items = (body as { orders?: unknown } | null)?.orders;
                        return (
                          Array.isArray(items) &&
                          items.some((order) => staffOrderId(order?.id) && order.pricingSnapshot)
                        );
                      }}
                      select={() => changeLane(otherLane)}
                      disabled={navigationLocked()}
                    />
                  )
                }
              >
                {orders.map((order) => {
                  const className =
                    'h-auto min-h-11 w-full justify-start whitespace-normal rounded-xl bg-card p-4 text-start';
                  const text = (
                    <span className="min-w-0 w-full space-y-2">
                      <span className="flex flex-wrap items-start justify-between gap-2">
                        <strong className="wrap-anywhere" dir="auto">
                          {order.customerName}
                        </strong>
                        <StatusBadge
                          state={order.status}
                          label={statusLabel(order.status)}
                          tone={statusTone(order.status)}
                        />
                      </span>
                      <span
                        className="block wrap-anywhere text-sm text-muted-foreground"
                        dir="auto"
                      >
                        {order.pricingSnapshot.plan?.title?.[locale] ?? order.id}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {copy('staffBill')} <bdi>{order.billIdentifier}</bdi>
                      </span>
                    </span>
                  );
                  return queueSearch ? (
                    <Link
                      key={order.id}
                      to={savingOperationPath}
                      params={{ orderId: order.id }}
                      search={queueSearch}
                      className={buttonVariants({ variant: 'outline', className })}
                    >
                      {text}
                    </Link>
                  ) : (
                    <Button
                      key={order.id}
                      variant={selected === order.id ? 'secondary' : 'outline'}
                      className={className}
                      disabled={navigationLocked()}
                      onClick={() => {
                        if (navigationLocked()) return;
                        setSelected(order.id);
                        setNote('');
                        setHandover('');
                      }}
                    >
                      {text}
                    </Button>
                  );
                })}
              </ListPage.Content>
              <ListPage.Pagination
                kind="cursor"
                hasMore={
                  !navigationLocked() &&
                  !!nextAfter &&
                  state !== 'error' &&
                  state !== 'forbidden' &&
                  (state === 'loading' ||
                    (nextAfter === after && accepted?.cursor !== after) ||
                    (queries ? queries.queue.canAdvance(nextAfter) : nextAfter !== after))
                }
                loading={state === 'loading'}
                onNext={() => {
                  if (navigationLocked() || !nextAfter) return;
                  if (after === nextAfter && accepted?.cursor !== after)
                    setListRevision((value) => value + 1);
                  else if (queries) queries.queue.next(nextAfter);
                  else setAfter(nextAfter);
                }}
                previous={{
                  enabled:
                    !navigationLocked() &&
                    state !== 'forbidden' &&
                    (queries?.queue.hasPrevious ?? false),
                  onClick: () => {
                    if (!navigationLocked()) queries?.queue.previous();
                  },
                  label: t('historyPagination.previous', locale),
                }}
                label={t('historyPagination.label', locale)}
                nextLabel={copy('staffMoreOrders')}
              />
            </div>
          )}
          {recordId && state === 'forbidden' && <p role="alert">{copy('staffForbidden')}</p>}
          {selected &&
            !detail &&
            !detailError &&
            (editor ? (
              <LoadingStatus>{copy('staffLoading')}</LoadingStatus>
            ) : (
              <div data-slot="record-detail-skeleton" className="rounded-xl border bg-card p-4">
                <LoadingStatus>{copy('staffLoading')}</LoadingStatus>
              </div>
            ))}
          {selected && detailError && !(recordId && state === 'forbidden') && (
            <div role="alert" className="space-y-2">
              <p>{copy('staffError')}</p>
              <Button
                variant="outline"
                disabled={navigationLocked()}
                onClick={() => {
                  if (!navigationLocked()) setDetailRevision((value) => value + 1);
                }}
              >
                {t('historyPagination.retry', locale)}
              </Button>
            </div>
          )}
          {editor && operationForm}
          {formUnavailable && (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm">
              {selectedUpgrade?.status === 'cancelled'
                ? copy('hardwareUpgrade.cancelled')
                : tSavingOperations('actionUnavailable', locale)}
            </p>
          )}
          {detail?.canAmendAddress &&
            editorKind === 'installation-address' &&
            addressForm(detail, true)}
          {detail?.canAmendHardware &&
            editorKind === 'hardware' &&
            hardwareForm(detail, undefined, true)}
          {detail && upgrade && hardwareForm(detail, upgrade, true)}
          {detail && !editor && (
            <Card>
              <CardContent className="space-y-5 pt-6">
                <div className="flex flex-wrap justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="wrap-anywhere text-xl font-semibold" dir="auto">
                      {detail.customerName}
                    </h2>
                    {recordId && detail.pricingSnapshot.plan?.title?.[locale] && (
                      <p dir="auto">{detail.pricingSnapshot.plan.title[locale]}</p>
                    )}
                    <p className="wrap-anywhere text-xs text-muted-foreground">
                      <bdi>{detail.id}</bdi>
                    </p>
                  </div>
                  <StatusBadge
                    state={detail.status}
                    label={statusLabel(detail.status)}
                    tone={statusTone(detail.status)}
                  />
                </div>
                <div className="grid items-start gap-4 border-y py-4 lg:grid-cols-2">
                  <div className="text-sm">
                    <TableCellDetails
                      fields={[
                        { id: 'bill', label: copy('staffBill'), value: detail.billIdentifier },
                        {
                          id: 'equipment',
                          label: copy('stepHardware'),
                          value: detail.hardwareTitle[locale],
                        },
                        {
                          id: 'address',
                          label: copy('staffAddress'),
                          value: detail.addressSnapshot.full_address,
                        },
                      ]}
                    />
                  </div>
                  <div className="space-y-3 rounded-lg bg-muted/40 p-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <p>{copy('staffInvoice')}</p>
                      <StatusBadge state={detail.invoiceState} label={copy(detail.invoiceState)} />
                    </div>
                    <TableCellDetails
                      fields={[
                        {
                          id: 'total',
                          label: copy('staffTotal'),
                          value: money.money(detail.totalIrR),
                        },
                        {
                          id: 'paid',
                          label: copy('staffPaid'),
                          value: money.money(detail.paidIrR),
                        },
                        {
                          id: 'contract',
                          label: copy('staffContract'),
                          value: copy(detail.contractState),
                        },
                      ]}
                    />
                  </div>
                </div>
                {operationForm}
                <OrderWalletBalance
                  profileId={detail.profileId}
                  total={
                    ['rejected', 'cancelled', 'completed'].includes(detail.status) ||
                    detail.invoiceState === 'PaymentUnderReview'
                      ? '0'
                      : detail.totalIrR
                  }
                  paid={detail.paidIrR}
                  invoiceId={detail.invoiceId}
                  scopeKey={JSON.stringify([sourceScope, detail.id, detail.versionId])}
                  staff
                />
                <SavingOrderRevisionHistory
                  revisions={detail.revisions ?? []}
                  formatTimestamp={time.format}
                />
                <SavingAddressAmendmentHistory
                  amendments={detail.addressAmendments ?? []}
                  formatTimestamp={time.format}
                />
                <SavingHardwareAmendmentHistory
                  amendments={detail.hardwareAmendments ?? []}
                  formatTimestamp={time.format}
                />
                <SavingHardwareUpgradeHistory
                  upgrades={detail.hardwareUpgrades ?? []}
                  renderCancel={(upgrade) =>
                    recordId ? (
                      <Link
                        to={savingOperationPath}
                        params={{
                          orderId: recordId,
                          operation: 'cancel-upgrade',
                          upgradeId: upgrade.id,
                        }}
                        search={queueSearch ?? {}}
                        disabled={navigationLocked()}
                        className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                      >
                        {copy('hardwareUpgradeCancel')}
                      </Link>
                    ) : (
                      hardwareForm(detail, upgrade)
                    )
                  }
                />
                {!recordId && detail.canAmendAddress && addressForm(detail)}
                {!recordId && detail.canAmendHardware && hardwareForm(detail)}
                <SavingFulfillmentHistory
                  events={detail.events}
                  truncated={detail.eventsTruncated}
                  locale={locale}
                  formatTimestamp={time.format}
                />
                <SavingOrderDocuments
                  orderId={detail.orderId}
                  recordId={detail.id}
                  profileId={detail.profileId}
                  status={detail.status}
                  staff
                  search={queueSearch}
                  disabled={navigationLocked()}
                  blocked={navigationLocked}
                />
                <OrderDiscussionSection
                  kind="saving"
                  key={detail.id}
                  orderId={detail.id}
                  profileId={detail.profileId}
                  sourceVersion={JSON.stringify([recordId ? null : lane, detail.versionId])}
                  staff
                  formatTimestamp={time.format}
                />
              </CardContent>
            </Card>
          )}
        </div>
      </Content>
    </section>
  );
}

function SavingStageSummary({
  review,
}: {
  review: Extract<SavingOperationReview, { kind: 'stage' }>;
}) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  const stage = review.value.data;
  return (
    <section aria-label={copy('staffStageReviewTitle')} className={recordEditorSurface}>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
          <div className="min-w-0 space-y-1">
            <dt className="text-muted-foreground">{copy('staffStageReviewStage')}</dt>
            <dd className="font-medium">{copy(stage.stage)}</dd>
          </div>
          <div className="min-w-0 space-y-1 border-s ps-3">
            <dt className="text-muted-foreground">
              {copy(stage.nextStage ? 'staffStageReviewNext' : 'staffStageReviewOrderStatus')}
            </dt>
            <dd className="font-semibold">{copy(stage.nextStage ?? stage.commercialStatus)}</dd>
          </div>
          <div className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t pt-2">
            <dt className="text-muted-foreground">{copy('staffStageReviewTransition')}</dt>
            <dd className="font-medium">
              {copy(stage.currentStatus === 'in_progress' ? 'inProgress' : stage.currentStatus)}
              {locale === 'fa' ? ' ← ' : ' → '}
              {copy(stage.nextStatus)}
            </dd>
          </div>
        </dl>
        <SavingFulfillmentSite site={stage} />
        <dl className="space-y-3 text-sm">
          <div className="min-w-0 space-y-1">
            <dt className="text-muted-foreground">{copy('staffStageReviewNote')}</dt>
            <dd className="whitespace-pre-wrap wrap-anywhere text-start" dir="auto">
              {stage.explanation}
            </dd>
          </div>
          {stage.handoverDescription && (
            <div className="min-w-0 space-y-1">
              <dt className="text-muted-foreground">{copy('staffHandover')}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere text-start" dir="auto">
                {stage.handoverDescription}
              </dd>
            </div>
          )}
        </dl>
        <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-2 text-sm tabular-nums">
          {(
            [
              ['staffStageInvoiceTotal', stage.invoiceTotalIrR],
              ['staffStagePaidAmount', stage.paidAmountIrR],
            ] as const
          ).map(([label, amount]) => (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2" key={label}>
              <dt className="text-muted-foreground">{copy(label)}</dt>
              <dd className="font-medium">
                <bdi>{money.money(amount)}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-t">
        <RecordEditorDisclosure label={copy('staffStageReviewDetails')}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {(
              [
                ['customer', stage.customerName],
                ['staffReviewProfile', stage.profileName],
                ['staffContract', copy(stage.contractState)],
                ['staffInvoice', t(`invoices.state.${stage.invoiceState}`, locale)],
              ] as const
            ).map(([label, value]) => (
              <div className="min-w-0 space-y-1" key={label}>
                <dt className="text-muted-foreground">{copy(label)}</dt>
                <dd className="wrap-anywhere text-start" dir="auto">
                  {value}
                </dd>
              </div>
            ))}
            <div className="col-span-2 min-w-0 space-y-1 border-t pt-3">
              <dt className="text-muted-foreground">{copy('staffStageReviewAgreement')}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere text-start" dir="auto">
                {stage.agreementSnapshot}
              </dd>
            </div>
          </dl>
        </RecordEditorDisclosure>
      </div>
    </section>
  );
}

function SavingStaffOperationSummary({ review }: { review: SavingOperationReview }) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  if (review.kind === 'stage') return <SavingStageSummary review={review} />;
  const decision = review.value.data;
  const row = (id: string, value: ReactNode) => ({ id, label: copy(id), value });
  const note = (value: string) => (
    <span dir="auto" className="whitespace-pre-wrap wrap-anywhere">
      {value}
    </span>
  );
  const rows = [
    row('customer', decision.customerName),
    row('staffReviewProfile', decision.profileName),
    row('staffBill', decision.billIdentifier),
    row('stepHardware', decision.hardwareTitle[locale]),
    row('staffAddress', String(decision.addressSnapshot.full_address ?? '')),
    row('staffReviewContractVersion', money.number(decision.versionNumber)),
    row('staffInvoice', t(`invoices.state.${decision.invoiceState}`, locale)),
    row('staffPaid', money.money(decision.paidAmount)),
    ...(decision.refundedAmount !== '0'
      ? [row('staffReviewRefunded', money.money(decision.refundedAmount))]
      : []),
    ...(decision.pendingRefundAmount !== '0'
      ? [row('staffReviewPendingRefund', money.money(decision.pendingRefundAmount))]
      : []),
    row('staffReviewOutcome', copy(`staffReviewOutcome.${decision.outcome}`)),
    ...reviewPriceLines(decision.pricingSnapshot).map((line, index) => ({
      id: `price-${index}`,
      label: line.title[locale],
      value: (
        <span className="space-y-1 text-sm">
          {(
            [
              ['staffPrice', line.amountIrR],
              ['discount', line.discountIrR],
              ['staffReviewNet', line.netIrR],
              ['vat', line.vatIrR],
            ] as const
          ).map(([label, amount]) => (
            <span className="block" key={label}>
              {copy(label)}: {money.money(amount)}
            </span>
          ))}
        </span>
      ),
    })),
    ...(decision.refundAmount !== '0'
      ? [row('staffReviewRefund', money.money(decision.refundAmount))]
      : []),
    ...(decision.releasesGiftCode ? [row('giftCode', copy('staffReviewGiftRelease'))] : []),
  ];
  return (
    <FinancialReviewSummary
      title={copy('staffReviewTitle')}
      rows={rows}
      total={{
        label: copy('staffTotal'),
        value: money.money(decision.invoiceTotal),
      }}
      notice={
        <>
          {decision.reason && <p className="mb-2">{note(decision.reason)}</p>}
          <p className="whitespace-pre-wrap break-words" dir="auto">
            {decision.agreementSnapshot}
          </p>
        </>
      }
    />
  );
}

function SavingAddressCard({
  label,
  postalLabel,
  address,
}: {
  label: string;
  postalLabel: string;
  address: { full_address?: unknown; postal_code?: unknown };
}) {
  return (
    <dl className="min-w-0 space-y-1 rounded-lg border p-3 text-sm">
      <div>
        <dt className="font-semibold">{label}</dt>
        <dd className="wrap-anywhere" dir="auto">
          {String(address.full_address ?? '')}
        </dd>
      </div>
      <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        <dt>{postalLabel}</dt>
        <dd>
          <bdi dir="ltr">{String(address.postal_code ?? '')}</bdi>
        </dd>
      </div>
    </dl>
  );
}

function SavingAddressReviewSummary({
  addressReview,
}: {
  addressReview: SavingAddressAmendmentReview;
}) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  const data = addressReview.data;
  return (
    <div className="space-y-3">
      <section
        aria-label={copy('staffAddressReviewTitle')}
        data-slot="saving-address-comparison"
        className="space-y-3 rounded-xl border bg-card p-4 text-sm"
      >
        <h3 className="font-semibold">{copy('staffAddressReviewTitle')}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <SavingAddressCard
            label={copy('staffAddressReviewCurrent')}
            postalLabel={copy('staffAddressReviewPostal')}
            address={data.previousAddress}
          />
          <SavingAddressCard
            label={copy('staffAddressReviewReplacement')}
            postalLabel={copy('staffAddressReviewPostal')}
            address={data.replacementAddress}
          />
        </div>
        <dl className="space-y-1">
          <dt className="font-semibold">{copy('staffAmendReason')}</dt>
          <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
            {data.reason}
          </dd>
        </dl>
        <p className="text-muted-foreground">{copy('staffAddressReviewOutcome')}</p>
      </section>
      <FinancialReviewSummary
        compact
        title={copy('staffReviewTitle')}
        rows={(
          [
            ['customer', data.customerName],
            ['staffReviewProfile', data.profileName],
            ['staffBill', data.billIdentifier],
            ['stepHardware', data.hardwareTitle[locale]],
            ['staffReviewContractVersion', money.number(data.versionNumber)],
            ['staffInvoice', t(`invoices.state.${data.invoiceState}`, locale)],
            ['staffPaid', money.money(data.paidAmountIrR)],
          ] as const
        ).map(([id, value]) => ({ id, label: copy(id), value }))}
        total={{
          label: copy('staffTotal'),
          value: money.money(data.invoiceTotalIrR),
        }}
        notice={
          <p className="whitespace-pre-wrap break-words" dir="auto">
            {data.agreementSnapshot}
          </p>
        }
      />
    </div>
  );
}

type SavingAddressOwner = SavingHardwareOwner;
interface SavingAddressDraftCache {
  baseScope: string;
  scope: string;
  value: SavingAddressDraft;
}
interface SavingAddressCommand {
  action: TeamAction;
  review: SavingAddressAmendmentReview;
  owner: SavingAddressOwner;
  rejected: boolean;
}
function PaidSavingAddressForm({
  order,
  dedicated = false,
  owner,
  scope,
  currentScope,
  draftCache,
  baseScope,
  currentBaseScope,
  blocked,
  notify,
  onPending,
  onSuccess,
  onWithdraw,
}: {
  order: Detail;
  dedicated?: boolean;
  owner: RefObject<SavingAddressOwner | null>;
  scope: string;
  currentScope: RefObject<string>;
  draftCache: RefObject<SavingAddressDraftCache | null>;
  baseScope: string;
  currentBaseScope: RefObject<string>;
  blocked: () => boolean;
  notify: () => void;
  onPending: () => void;
  onSuccess: () => void;
  onWithdraw: (reason: 'forbidden' | 'missing') => void;
}) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const readFinancial = useOwnedFinancialRead(
    actor,
    profileRevision,
    JSON.stringify([scope, order])
  );
  const locale = useLocale();
  const copy = savingStaffCopy(locale);
  const formCopy = (key: string) => tSavingChange(key, locale);
  const mounted = useRef(false);
  const request = useRef(0);
  const preparing = useRef(false);
  const pending = useRef(false);
  const captured = useRef<SavingAddressCommand | null>(null);
  const operationOwner = useRef<SavingAddressOwner | null>(null);
  const privateWithdrawn = useRef(false);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [review, setReview] = useState<SavingAddressAmendmentReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const messages = {
    addressId: formCopy('staffAddressInvalid'),
    reason: formCopy('staffReasonInvalid'),
  };
  const form: ReturnType<typeof useZodForm<SavingAddressDraft>> = useZodForm<SavingAddressDraft>(
    async () => {
      const raw = JSON.stringify(form.getValues());
      const schemas = await import('../lib/saving-address-amendment-form-schemas.js');
      // Blur and submit can wait on the same import for the same address draft.
      return mounted.current &&
        !privateWithdrawn.current &&
        currentScope.current === scope &&
        raw === JSON.stringify(form.getValues())
        ? schemas.savingAddressSchema(
            order.installationAddressId,
            order.addressOptions.map((option) => option.id),
            messages
          )
        : schemas.inactiveSavingAddressSchema;
    },
    {
      defaultValues:
        draftCache.current?.scope === scope
          ? draftCache.current.value
          : { addressId: dedicated ? '' : order.installationAddressId, reason: '' },
      validationUnavailableMessage: formCopy('validationUnavailable'),
    }
  );
  const applyFields = useActionFieldErrors(form, messages, copy('staffReviewError'));
  const active = () =>
    mounted.current && currentScope.current === scope && !privateWithdrawn.current;
  function rememberDraft(field: keyof SavingAddressDraft, value: string) {
    if (!dedicated || !active()) return;
    draftCache.current = {
      baseScope,
      scope,
      value: { ...form.getValues(), [field]: value },
    };
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      if (!privateWithdrawn.current && currentBaseScope.current === baseScope)
        draftCache.current = { baseScope, scope, value: form.getValues() };
      mounted.current = false;
      ++request.current;
      if (owner.current === operationOwner.current) {
        owner.current = null;
        notify();
      }
    };
  }, []);
  function release() {
    ++request.current;
    preparing.current = false;
    pending.current = false;
    captured.current = null;
    if (owner.current === operationOwner.current) owner.current = null;
    operationOwner.current = null;
    setAction(null);
    setReview(null);
    setBusy(false);
    setUncertain(false);
    notify();
  }
  function withdraw(reason: 'forbidden' | 'missing') {
    if (!active()) return;
    privateWithdrawn.current = true;
    draftCache.current = null;
    form.reset({ addressId: '', reason: '' });
    release();
    onWithdraw(reason);
  }
  function live(command: SavingAddressCommand, ownedAction: TeamAction) {
    return (
      active() &&
      captured.current === command &&
      command.action === ownedAction &&
      owner.current === command.owner
    );
  }
  function unconfirmed(command: SavingAddressCommand, ownedAction: TeamAction) {
    if (!live(command, ownedAction)) return;
    command.owner.uncertain = true;
    pending.current = false;
    setUncertain(true);
    setAction(null);
    setReview(null);
    notify();
  }
  function close(command: SavingAddressCommand, ownedAction: TeamAction) {
    if (!live(command, ownedAction) || pending.current) return;
    if (command.owner.uncertain || (command.owner.attempted && !command.rejected))
      unconfirmed(command, ownedAction);
    else release();
  }
  function decorate(command: SavingAddressCommand, ownedAction: TeamAction) {
    ownedAction.errorMessages = Object.fromEntries(
      [
        ErrorCodes.VALIDATION_INPUT_INVALID.code,
        'VALIDATION:INPUT_INVALID',
        ErrorCodes.CONFLICT_STATE.code,
        ErrorCodes.CONFLICT_VERSION.code,
        ErrorCodes.NOT_FOUND_RESOURCE.code,
      ].map((code) => [
        code,
        (value: unknown) => {
          if (!live(command, ownedAction)) return copy('staffReviewError');
          if (publicSavingAddressError(value)?.code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
            withdraw('missing');
            return formCopy('staffMissing');
          }
          const rejection = definitiveSavingAddressRejection(value);
          if (rejection) {
            command.rejected = true;
            if (
              !command.owner.uncertain &&
              rejection.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              Array.isArray(rejection.fields) &&
              applyFields(rejection.fields)
            ) {
              pending.current = false;
              close(command, ownedAction);
            }
          }
          return copy(code.startsWith('CONFLICT:') ? 'staffConflict' : 'staffReviewError');
        },
      ])
    );
  }
  function prepare() {
    if (
      !active() ||
      preparing.current ||
      pending.current ||
      captured.current ||
      owner.current ||
      blocked() ||
      form.isSubmissionPending() ||
      !order.canAmendAddress
    )
      return;
    const token = { attempted: false, uncertain: false, abandonReview: release };
    owner.current = token;
    operationOwner.current = token;
    preparing.current = true;
    setBusy(true);
    setError(false);
    notify();
    const generation = ++request.current;
    const raw = JSON.stringify(form.getValues());
    const authorized = () => active() && request.current === generation && owner.current === token;
    const fresh = () => authorized() && raw === JSON.stringify(form.getValues());
    void form
      .handleSubmit(async (draft) => {
        if (!fresh() || JSON.stringify(draft) !== raw) return;
        const body = {
          expectedVersionId: order.versionId,
          expectedAddressId: order.installationAddressId,
          addressId: draft.addressId,
          reason: draft.reason.trim(),
        };
        try {
          const response = await readFinancial(
            `/api/staff/saving/orders/${encodeURIComponent(order.id)}/amend-address-review`,
            {
              method: 'POST',
              credentials: 'include',
              headers: withCsrf({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(body),
            },
            true
          );
          if (!authorized()) return;
          if ([401, 403].includes(response.status)) {
            withdraw('forbidden');
            return;
          }
          if (response.status === 404) {
            withdraw('missing');
            return;
          }
          const value: unknown = await response.json().catch(() => null);
          if (!fresh()) return;
          if (response.status === 400 && definitiveSavingAddressRejection(value)) {
            const fields = publicSavingAddressError(value)?.fields;
            if (Array.isArray(fields) && applyFields(fields)) return;
          }
          if (response.status !== 200) throw new Error('review');
          const financialReview = parseSavingAddressAmendmentReview(value);
          const replacementOption = order.addressOptions.find(
            (option) => option.id === body.addressId
          );
          if (
            !financialReview ||
            financialReview.scope.profileId !== order.profileId ||
            financialReview.scope.resourceId !== order.id ||
            financialReview.data.orderId !== order.orderId ||
            financialReview.data.billIdentifier !== order.billIdentifier ||
            financialReview.data.contractId !== order.contractId ||
            financialReview.data.contractState !== order.contractState ||
            financialReview.data.versionId !== order.versionId ||
            financialReview.data.invoiceId !== order.invoiceId ||
            financialReview.data.invoiceState !== order.invoiceState ||
            financialReview.data.previousAddressId !== order.installationAddressId ||
            !sameFormData(financialReview.data.previousAddress, order.addressSnapshot) ||
            financialReview.data.replacementAddressId !== body.addressId ||
            financialReview.data.replacementAddress.full_address !==
              replacementOption?.fullAddress ||
            financialReview.data.replacementAddress.postal_code !== replacementOption?.postalCode ||
            financialReview.data.reason !== body.reason ||
            financialReview.data.invoiceTotalIrR !== order.totalIrR ||
            financialReview.data.paidAmountIrR !== order.paidIrR
          )
            throw new Error('review mismatch');
          const ownedAction: TeamAction = {
            title: copy('staffAmendAddress'),
            description: copy('staffAddressReviewConfirm'),
            method: 'POST',
            path: `/api/staff/saving/orders/${order.id}/amend-address`,
            successStatus: 201,
            body: {
              ...body,
              idempotencyKey: crypto.randomUUID(),
              expectedReviewHash: financialReview.hash,
            },
            conflictMessage: copy('staffConflict'),
            forbiddenMessage: copy('staffForbidden'),
          };
          const command = {
            action: ownedAction,
            review: financialReview,
            owner: token,
            rejected: false,
          };
          captured.current = command;
          decorate(command, ownedAction);
          setReview(financialReview);
          setAction(ownedAction);
        } catch {
          if (fresh()) setError(true);
        }
      })()
      .finally(() => {
        if (active() && request.current === generation) {
          preparing.current = false;
          setBusy(false);
          if (!captured.current && owner.current === token) {
            owner.current = null;
            operationOwner.current = null;
            notify();
          }
        }
      });
  }
  function retry() {
    const command = captured.current;
    if (
      !active() ||
      !command ||
      !live(command, command.action) ||
      !command.owner.uncertain ||
      pending.current ||
      action
    )
      return;
    const next = { ...command.action };
    command.action = next;
    decorate(command, next);
    setReview(command.review);
    setAction(next);
  }
  const frozen = !!captured.current || pending.current || uncertain;
  const command = captured.current;
  const EditorActions = dedicated ? StickyRecordEditorActions : RecordEditorActions;
  return (
    <div className="space-y-3" data-testid="saving-staff-address-form">
      <Form {...form}>
        <form
          noValidate
          className={dedicated ? recordEditorFormSurface : recordEditorSurface}
          aria-label={copy('staffAmendAddress')}
          onFocus={dedicated ? keepRecordFieldVisible : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            prepare();
          }}
        >
          <div className="space-y-4 px-4 py-4 sm:px-6">
            {!dedicated && <h3 className="font-semibold">{copy('staffAmendAddress')}</h3>}
            <div
              className={dedicated ? 'grid min-w-0 items-start gap-3 sm:grid-cols-2' : undefined}
            >
              {dedicated && (
                <SavingAddressCard
                  label={formCopy('staffCurrentAddress')}
                  postalLabel={copy('staffAddressReviewPostal')}
                  address={order.addressSnapshot}
                />
              )}
              <FormField
                control={form.control}
                name="addressId"
                render={({ field, fieldState }) => (
                  <FormItem id="saving-amend-address">
                    <FormLabel>
                      {dedicated ? formCopy('staffReplacementAddress') : copy('stepAddress')}
                    </FormLabel>
                    <FormControl>
                      <SavingInstallationAddressPicker
                        id={field.name}
                        field={field}
                        locale={locale}
                        addresses={order.addressOptions.filter(
                          (address) => !dedicated || address.id !== order.installationAddressId
                        )}
                        selected={field.value}
                        disabled={frozen}
                        unavailable={messages.addressId}
                        onChange={(value) => {
                          rememberDraft('addressId', value);
                          field.onChange(value);
                        }}
                      />
                    </FormControl>
                    <CompactFieldFeedback
                      help={formCopy('staffAddressHelp')}
                      validationMessage={messages.addressId}
                      invalid={!!fieldState.error?.message}
                    />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="reason"
              render={({ field, fieldState }) => (
                <FormItem id="saving-amend-reason">
                  <FormLabel>{copy('staffAmendReason')}</FormLabel>
                  {dedicated && (
                    <p id="saving-amend-reason-prompt" className="text-sm text-muted-foreground">
                      {formCopy('staffAddressReasonPrompt')}
                    </p>
                  )}
                  <FormControl>
                    {dedicated ? (
                      <Textarea
                        {...field}
                        onChange={(event) => {
                          rememberDraft('reason', event.target.value);
                          field.onChange(event);
                        }}
                        onBlur={undefined}
                        dir="auto"
                        rows={2}
                        className="min-h-14 max-h-36 resize-y"
                        aria-required="true"
                        aria-describedby="saving-amend-reason-prompt address-reason-count"
                        disabled={frozen}
                      />
                    ) : (
                      <Input
                        {...field}
                        aria-required="true"
                        aria-describedby="address-reason-count"
                        disabled={frozen}
                      />
                    )}
                  </FormControl>
                  <div className="flex items-baseline justify-between gap-2">
                    <CompactFieldFeedback
                      help={formCopy('staffReasonHelp')}
                      validationMessage={messages.reason}
                      invalid={!!fieldState.error?.message}
                    />
                    <SavingTextCount
                      id="address-reason-count"
                      value={field.value}
                      locale={locale}
                    />
                  </div>
                </FormItem>
              )}
            />
            <p className="text-sm text-muted-foreground">
              {dedicated ? formCopy('staffAddressOutcome') : copy('staffAmendAddressHelp')}
            </p>
            {error && <p role="alert">{copy('staffReviewError')}</p>}
            {form.formState.errors.root?.validation && (
              <p role="alert">{formCopy('validationUnavailable')}</p>
            )}
          </div>
          <EditorActions>
            <Button type="submit" disabled={frozen || busy || blocked()} loading={busy}>
              {dedicated ? formCopy('staffReviewAddressChange') : copy('staffAmendAddress')}
            </Button>
          </EditorActions>
          {busy && (
            <p className="sr-only" role="status">
              {formCopy('staffChecking')}
            </p>
          )}
        </form>
      </Form>
      {uncertain && (
        <div role="alert" className="space-y-2">
          <p>{formCopy('staffUncertain')}</p>
          <Button
            type="button"
            variant="outline"
            data-testid="saving-staff-address-retry"
            disabled={pending.current || !!action}
            onClick={retry}
          >
            {formCopy('staffRetryCaptured')}
          </Button>
        </div>
      )}
      {action && command && live(command, action) && (
        <TeamActionDialog
          action={action}
          summary={review ? <SavingAddressReviewSummary addressReview={review} /> : undefined}
          onClose={() => close(command, action)}
          onValidationError={() => false}
          onDenied={() => {
            if (live(command, action)) withdraw('forbidden');
          }}
          onUnconfirmed={() => unconfirmed(command, action)}
          onPendingChange={(value) => {
            if (!live(command, action)) return;
            pending.current = value;
            if (value) {
              command.owner.attempted = true;
              onPending();
              notify();
            }
          }}
          onSuccess={async (value) => {
            if (!live(command, action)) return;
            if (!matchedSavingAddressReceipt(value, command.review)) {
              unconfirmed(command, action);
              return;
            }
            privateWithdrawn.current = true;
            draftCache.current = null;
            form.reset({ addressId: command.review.data.replacementAddressId, reason: '' });
            release();
            onSuccess();
            return confirmationText('recorded', locale);
          }}
        />
      )}
    </div>
  );
}
