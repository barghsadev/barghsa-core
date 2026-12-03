import { useOwnedContractRead } from '../hooks/useOwnedContractRead.js';
import { RecordListSkeleton } from './RecordListSkeleton.js';
import { HistoryTable, TableCellDetails, type HistoryColumn } from './HistoryTable.js';
import { useListView } from '../hooks/useListView.js';
import { ContractCancellationRequestQueue } from './ContractCancellationRequestQueue.js';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
  type SyntheticEvent,
} from 'react';
import { Link } from '@tanstack/react-router';
import {
  Alert,
  AlertDescription,
  Button,
  EmptyState,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  NativeSelect,
  PageHeader,
  StatusBadge,
  ListViewToggle,
  ListPage,
  ListRefreshButton,
  buttonVariants,
} from '@barghsa/ui';
import { contractText } from '@barghsa/i18n/contracts';
import { tWorkspace as adminText } from '@barghsa/i18n/workspace-admin';
import { t as appText } from '@barghsa/i18n/workspace';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { DocumentRequestError } from '../lib/documents.js';
import {
  contractBase,
  contractStates,
  parseContractCommercialValue,
  type ContractSummary,
} from '../lib/contracts.js';
import { ContractDetailLoader } from './ContractDetailLoader.js';
import { ContractDraftEditor } from './ContractDraftEditor.js';
import { ContractCommercialValueText } from './ContractCommercialValueText.js';
import {
  CustomerContractFilters,
  type CustomerContractHistoryControls,
} from './CustomerContractFilters.js';
import { DEFAULT_CONTRACT_LIST_SORT } from '@barghsa/shared/validation';
import { useCursorHistory } from '../hooks/useCursorHistory.js';
import { useCursorPageRows } from '../hooks/useCursorPageRows.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { QueueEmptyState } from './QueueEmptyState.js';
import type { ContractFormCoordination } from '../lib/contract-review-signature-form.js';
import { staffOrderId } from '../lib/staff-order-list-query.js';
import type { RecordListQuery } from '../lib/record-list-query.js';
import {
  contractActions,
  customerContractId,
  type CustomerContractSearch,
} from '../lib/customer-contract-search.js';

function validContractSummary(item: ContractSummary) {
  return (
    !!item &&
    typeof item.id === 'string' &&
    typeof item.versionId === 'string' &&
    Number.isSafeInteger(item.versionNumber) &&
    contractStates.includes(item.state) &&
    ['electricity', 'savings', 'solar'].includes(item.serviceType) &&
    [
      item.contractNumber,
      item.profileTitle,
      item.acceptedParty?.name,
      item.changeDescription,
      item.orderId,
      item.savingOrderId,
      item.initialInvoiceId,
      item.initialInvoiceState,
      item.linkedOrderStatus,
    ].every((value) => value == null || typeof value === 'string') &&
    [item.publishedAt, item.acceptedAt, item.serviceStartsAt, item.serviceEndsAt].every(
      (value) => value == null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))
    ) &&
    (item.initialInvoiceAmount == null ||
      (typeof item.initialInvoiceAmount === 'string' && /^\d+$/.test(item.initialInvoiceAmount))) &&
    (item.commercialValue == null || !!parseContractCommercialValue(item.commercialValue))
  );
}

export function ContractsWorkspace({
  staff = false,
  initialState,
  customerHistory,
  selection,
  recordSearch,
  staffRecordSearch,
  queries,
}: {
  staff?: boolean;
  initialState?: 'Active' | undefined;
  customerHistory?: CustomerContractHistoryControls | undefined;
  selection?: Pick<RecordListQuery, 'selected' | 'select'> | undefined;
  recordSearch?: CustomerContractSearch | undefined;
  staffRecordSearch?: Record<string, unknown> | undefined;
  queries?: RecordListQuery | undefined;
}) {
  const revision = useProfileContextRevision();
  const actor = useAccountUser();
  return (
    <Workspace
      key={`${staff}:${revision}:${actor}`}
      staff={staff}
      initialState={initialState}
      customerHistory={customerHistory}
      selection={selection}
      recordSearch={recordSearch}
      staffRecordSearch={staffRecordSearch}
      queries={queries}
    />
  );
}
function Workspace({
  staff,
  initialState,
  customerHistory,
  selection,
  recordSearch,
  staffRecordSearch,
  queries,
}: {
  staff: boolean;
  initialState?: 'Active' | undefined;
  customerHistory?: CustomerContractHistoryControls | undefined;
  selection?: Pick<RecordListQuery, 'selected' | 'select'> | undefined;
  recordSearch?: CustomerContractSearch | undefined;
  staffRecordSearch?: Record<string, unknown> | undefined;
  queries?: RecordListQuery | undefined;
}) {
  const owner = useRef<object | null>(null),
    [locked, setLocked] = useState(false);
  const readAbort = useRef<AbortController | null>(null),
    readEpoch = useRef(0);
  const coordination = useRef<ContractFormCoordination>({
    blocked: () => !!owner.current,
    revision: () => readEpoch.current,
    acquire: (claim) => {
      if (owner.current) return false;
      owner.current = claim;
      setLocked(true);
      ++readEpoch.current;
      readAbort.current?.abort();
      return true;
    },
    release: (claim) => {
      if (owner.current === claim) {
        owner.current = null;
        setLocked(false);
      }
    },
  }).current;
  const locale = useLocale();
  const word = (key: string) => contractText(key, locale);
  const routeFilters = {
    contractNumber: queries?.queue.query.filters.contractNumber || '',
    profileId: queries?.queue.query.filters.profileId || '',
    state: queries?.queue.query.filters.state || '',
    serviceType: queries?.queue.query.filters.serviceType || '',
  };
  const basis = JSON.stringify(routeFilters);
  const [filters, setFilters] = useState(routeFilters);
  const [localQuery, setQuery] = useState(initialState ? 'state=Active' : '');
  const query = queries
    ? new URLSearchParams(Object.entries(routeFilters).filter(([, value]) => value)).toString()
    : localQuery;
  useEffect(() => {
    if (!queries) return;
    setFilters(routeFilters);
    setInvalid(false);
    setInvalidNumber(false);
  }, [basis]);
  const [generation, setGeneration] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [invalidNumber, setInvalidNumber] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const customerParams = new URLSearchParams();
  if (initialState) customerParams.set('state', initialState);
  if (customerHistory) {
    if (customerHistory.query.q) customerParams.set('q', customerHistory.query.q);
    if (customerHistory.query.serviceType)
      customerParams.set('serviceType', customerHistory.query.serviceType);
    if (customerHistory.query.sort !== DEFAULT_CONTRACT_LIST_SORT)
      customerParams.set('sort', customerHistory.query.sort);
    if (customerHistory.statuses.length)
      customerParams.set('statuses', customerHistory.statuses.join(','));
    if (customerHistory.dateRange.from) customerParams.set('from', customerHistory.dateRange.from);
    if (customerHistory.dateRange.to) customerParams.set('to', customerHistory.dateRange.to);
  }
  function apply(event: FormEvent) {
    event.preventDefault();
    if (coordination.blocked()) return;
    if (
      filters.profileId &&
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(filters.profileId)
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (
      filters.contractNumber &&
      (!/^[1-9][0-9]{0,18}$/.test(filters.contractNumber) ||
        BigInt(filters.contractNumber) > 9_223_372_036_854_775_807n)
    ) {
      setInvalidNumber(true);
      return;
    }
    setInvalidNumber(false);
    setCreatedId(null);
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    if (queries) {
      queries.apply('', filters);
      if (JSON.stringify(filters) === basis) setGeneration((value) => value + 1);
    } else {
      setQuery(params.toString());
      setGeneration((value) => value + 1);
    }
  }
  function blockCompanion(event: SyntheticEvent) {
    if (coordination.blocked()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  const actionView = recordSearch?.statuses === contractActions && !initialState;
  const tabClass =
    'touch-action rounded-md px-3 py-2 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:bg-sidebar-active aria-[current=page]:text-sidebar-active-foreground';
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6" dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      <PageHeader
        title={word(staff ? 'staffTitle' : 'title')}
        description={word(staff ? 'staffDescription' : 'description')}
      />
      {!staff ? (
        <nav
          className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b pb-2 text-sm"
          aria-label={word('title')}
        >
          {recordSearch && (
            <Link
              to="/contracts"
              search={{ statuses: contractActions }}
              activeOptions={{ exact: true }}
              className={tabClass}
              aria-current={actionView ? 'page' : undefined}
            >
              {word('needsAction')}
            </Link>
          )}
          <Link
            onClick={(event) => {
              if (coordination.blocked()) event.preventDefault();
            }}
            aria-disabled={locked}
            to="/contracts"
            search={{ state: undefined }}
            activeOptions={{ exact: true }}
            className={tabClass}
            aria-current={!initialState && !actionView ? 'page' : undefined}
          >
            {word('all')}
          </Link>
          <Link
            onClick={(event) => {
              if (coordination.blocked()) event.preventDefault();
            }}
            aria-disabled={locked}
            to="/contracts"
            search={{ state: 'Active' }}
            activeOptions={{ exact: true }}
            className={tabClass}
            aria-current={initialState ? 'page' : undefined}
          >
            {word('Active')}
          </Link>
        </nav>
      ) : null}
      {staff ? (
        <form onSubmit={apply} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <fieldset disabled={locked} className="contents">
            <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field>
                <FieldLabel htmlFor="contracts-number">{word('contractNumber')}</FieldLabel>
                <Input
                  id="contracts-number"
                  dir="ltr"
                  inputMode="numeric"
                  value={filters.contractNumber}
                  onChange={(e) =>
                    setFilters({ ...filters, contractNumber: e.target.value.trim() })
                  }
                  aria-invalid={invalidNumber}
                  aria-describedby={invalidNumber ? 'contracts-number-error' : undefined}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="contracts-profile">{word('profile')}</FieldLabel>
                <Input
                  id="contracts-profile"
                  dir="ltr"
                  value={filters.profileId}
                  onChange={(e) => setFilters({ ...filters, profileId: e.target.value.trim() })}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? 'contracts-profile-error' : undefined}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="contracts-state">{word('state')}</FieldLabel>
                <NativeSelect
                  id="contracts-state"
                  value={filters.state}
                  onChange={(e) => setFilters({ ...filters, state: e.target.value })}
                >
                  <option value="">{word('all')}</option>
                  {contractStates.map((state) => (
                    <option key={state} value={state}>
                      {word(state)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="contracts-service">{word('serviceType')}</FieldLabel>
                <NativeSelect
                  id="contracts-service"
                  value={filters.serviceType}
                  onChange={(e) => setFilters({ ...filters, serviceType: e.target.value })}
                >
                  <option value="">{word('all')}</option>
                  {['electricity', 'savings', 'solar'].map((type) => (
                    <option key={type} value={type}>
                      {word(type)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </FieldGroup>
          </fieldset>
          {invalid ? (
            <p id="contracts-profile-error" role="alert">
              {word('invalidProfile')}
            </p>
          ) : null}
          {invalidNumber ? (
            <p id="contracts-number-error" role="alert">
              {word('invalidContractNumber')}
            </p>
          ) : null}
          <Button type="submit" className="self-start" disabled={locked}>
            {word('apply')}
          </Button>
        </form>
      ) : null}
      {staffRecordSearch ? (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/admin/contracts/new"
            search={staffRecordSearch}
            className={buttonVariants({ className: 'min-h-11' })}
            aria-disabled={locked || undefined}
            onClick={blockCompanion}
          >
            {word('draftCreate')}
          </Link>
          <Link
            to="/admin/contracts/refunds"
            search={staffRecordSearch}
            className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
            aria-disabled={locked || undefined}
            onClick={blockCompanion}
          >
            {word('contractRefunds')}
          </Link>
          <Link
            to="/admin/contracts/$contractId/{-$action}/{-$item}"
            params={{ contractId: 'activation-rules' }}
            search={staffRecordSearch}
            className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
            aria-disabled={locked || undefined}
            onClick={blockCompanion}
          >
            {word('activationRules')}
          </Link>
        </div>
      ) : staff ? (
        <ContractDraftEditor
          coordination={coordination}
          onSaved={(id) => {
            if (coordination.blocked()) return;
            if (queries) queries.select(id, { resetCursor: true });
            else setCreatedId(id);
            setGeneration((value) => value + 1);
          }}
        />
      ) : null}
      <ContractResults
        key={generation}
        staff={staff}
        query={staff ? query : customerParams.toString()}
        customerHistory={customerHistory}
        selection={selection}
        recordSearch={recordSearch}
        staffRecordSearch={staffRecordSearch}
        queries={queries}
        initialSelected={
          recordSearch || staffRecordSearch
            ? null
            : (createdId ?? new URLSearchParams(window.location.search).get('contractId'))
        }
        coordination={coordination}
        locked={locked}
        readAbort={readAbort}
        readEpoch={readEpoch}
      />
      {staff ? (
        <fieldset
          disabled={locked}
          className="contents"
          onClickCapture={blockCompanion}
          onSubmitCapture={blockCompanion}
        >
          <ContractCancellationRequestQueue recordSearch={staffRecordSearch} />
        </fieldset>
      ) : null}
    </div>
  );
}
function ContractResults({
  staff,
  customerHistory,
  query,
  initialSelected,
  selection,
  recordSearch,
  staffRecordSearch,
  queries,
  coordination,
  locked,
  readAbort,
  readEpoch,
}: {
  staff: boolean;
  query: string;
  customerHistory?: CustomerContractHistoryControls | undefined;
  selection?: Pick<RecordListQuery, 'selected' | 'select'> | undefined;
  recordSearch?: CustomerContractSearch | undefined;
  staffRecordSearch?: Record<string, unknown> | undefined;
  initialSelected: string | null;
  coordination: ContractFormCoordination;
  locked: boolean;
  readAbort: MutableRefObject<AbortController | null>;
  readEpoch: MutableRefObject<number>;
  queries?: RecordListQuery | undefined;
}) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const readContract = useOwnedContractRead(
    actor,
    revision,
    undefined,
    JSON.stringify([staff, query])
  );
  const { view, setView } = useListView('contracts');
  const locale = useLocale();
  const time = useAccountTime(locale);
  const numbers = useNumberFormatting(locale);
  const word = (key: string) => contractText(key, locale);
  const hasHistoryFilters = !!(
    customerHistory?.query.q ||
    customerHistory?.query.serviceType ||
    customerHistory?.statuses.length ||
    customerHistory?.dateRange.from ||
    customerHistory?.dateRange.to
  );
  const clearHistoryFilters = customerHistory?.onClear;
  const [reload, setReload] = useState(0);
  const [retryRevision, setRetryRevision] = useState(0);
  const legacy = useCursorHistory<ContractSummary>(`${staff}:${query}`);
  const clearLegacy = legacy.clear;
  const cursor = queries ? queries.queue.query.cursor : legacy.before;
  const allStatuses = new URLSearchParams(query);
  const filteredStatus = allStatuses.get('state');
  const filteredByStatus = Boolean(filteredStatus || allStatuses.has('statuses'));
  allStatuses.delete('state');
  allStatuses.delete('statuses');
  const clearStatuses =
    staff && queries
      ? () => queries.queue.setQuery({ filters: { state: '' } })
      : customerHistory?.onClearStatuses;
  const urlRows = useCursorPageRows<ContractSummary>(`${staff}:${query}`, cursor || '');
  const [denied, setDenied] = useState(false);
  const rows = denied ? [] : queries ? urlRows.rows : legacy.items;
  const pending = (item: ContractSummary) =>
    item.state === 'AwaitingCustomerAcceptance' ||
    item.state === 'AwaitingSignature' ||
    item.pendingAmendmentState === 'AwaitingCustomerAcceptance' ||
    item.pendingAmendmentState === 'AwaitingSignature';
  const items =
    recordSearch && !hasHistoryFilters && !recordSearch.sort && !recordSearch.state
      ? [...rows.filter(pending), ...rows.filter((item) => !pending(item))]
      : rows;
  const next = denied ? null : queries ? urlRows.next : legacy.nextBefore;
  const acceptPage = queries ? urlRows.acceptPage : legacy.acceptPage;
  const loadMore = () => {
    if (coordination.blocked() || !next) return;
    if (queries) queries.queue.next(next);
    else legacy.loadMore();
  };
  const requestKey = JSON.stringify([staff, query, cursor, reload, retryRevision, locked]);
  const [settled, setSettled] = useState<{ key: string; error: boolean } | null>(null);
  if (settled && settled.key !== requestKey) setSettled(null);
  const loading = settled?.key !== requestKey;
  const error = !loading && settled.error;
  const [localSelected, setLocalSelected] = useState<string | null>(initialSelected);
  const queryRef = useRef(queries);
  queryRef.current = queries;
  const selectionQuery = queries ?? selection;
  const selectionRef = useRef(selectionQuery);
  selectionRef.current = selectionQuery;
  const offeredSelection = denied ? null : selectionQuery ? selectionQuery.selected : localSelected;
  const acceptedSelection = useRef(offeredSelection);
  if (!coordination.blocked()) acceptedSelection.current = offeredSelection;
  const selected = acceptedSelection.current;
  const setSelected = (id: string | null, replace = false) => {
    if (coordination.blocked()) return;
    if (selectionRef.current) selectionRef.current.select(id, { replace });
    else setLocalSelected(id);
  };
  useEffect(() => {
    if (coordination.blocked()) {
      setSettled({ key: requestKey, error: false });
      return;
    }
    const controller = new AbortController();
    readAbort.current = controller;
    const epoch = ++readEpoch.current;
    const fresh = () =>
      !controller.signal.aborted && epoch === readEpoch.current && !coordination.blocked();
    const params = new URLSearchParams(query);
    if (cursor) params.set('before', cursor);
    let failed = false;
    void readContract<{ contracts: ContractSummary[]; nextBefore: string | null }>(
      `${contractBase(staff)}?${params}`,
      { signal: controller.signal }
    )
      .then((page) => {
        if (!fresh()) return;
        if (
          !Array.isArray(page.contracts) ||
          !page.contracts.every(validContractSummary) ||
          (page.nextBefore !== null && typeof page.nextBefore !== 'string')
        )
          throw new Error('Invalid contract list');
        setDenied(false);
        acceptPage(
          page.contracts,
          queries ? staffOrderId(page.nextBefore) || null : page.nextBefore
        );
      })
      .catch((reason: unknown) => {
        if (!fresh()) return;
        failed = true;
        if (reason instanceof DocumentRequestError && [401, 403].includes(reason.status)) {
          setDenied(true);
          clearLegacy();
          urlRows.discard();
          setSelected(null, true);
        }
      })
      .finally(() => {
        if (fresh()) setSettled({ key: requestKey, error: failed });
      });
    return () => controller.abort();
  }, [staff, query, cursor, requestKey, acceptPage, clearLegacy, locked, readContract]);
  function refresh() {
    if (coordination.blocked()) return;
    if (queryRef.current) queryRef.current.queue.setQuery({ cursor: '' });
    else legacy.reset(true);
    setReload((value) => value + 1);
  }
  const rowSearch = staff ? staffRecordSearch : recordSearch;
  const renderIdentity = (item: ContractSummary) => {
    const label = `${word(item.serviceType)} · ${word('version')} ${item.versionNumber.toLocaleString(locale)}`;
    return (
      <>
        {rowSearch ? (
          customerContractId(item.id) ? (
            <Link
              to={
                staff
                  ? '/admin/contracts/$contractId/{-$action}/{-$item}'
                  : '/contracts/$contractId/{-$action}'
              }
              params={{ contractId: item.id }}
              search={rowSearch}
              aria-disabled={locked || undefined}
              onClick={(event) => {
                if (coordination.blocked()) event.preventDefault();
              }}
              className={buttonVariants({
                variant: 'link',
                className: 'min-h-11 h-auto max-w-full px-0 whitespace-normal text-start',
              })}
            >
              {label}
            </Link>
          ) : (
            <span>{label}</span>
          )
        ) : (
          <Button variant="link" disabled={locked} onClick={() => setSelected(item.id)}>
            {label}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          {word(item.contractNumber ? 'contractNumber' : 'contractReference')}:{' '}
          <bdi dir="ltr" className="break-all">
            {item.contractNumber ?? item.id}
          </bdi>
        </p>
      </>
    );
  };
  const renderParty = (item: ContractSummary) => (
    <>
      {item.profileType ? (
        <p className="text-sm text-muted-foreground">
          {word(item.acceptedParty ? 'acceptedParty' : 'account')}:{' '}
          {(item.acceptedParty ? item.acceptedParty.name : item.profileTitle) ||
            word('draftUnnamedProfile')}{' '}
          ·{' '}
          {word(
            (item.acceptedParty?.profileType ?? item.profileType) === 'LEGAL'
              ? 'draftLegal'
              : 'draftIndividual'
          )}
        </p>
      ) : null}
    </>
  );
  const renderLinked = (item: ContractSummary) => (
    <>
      {item.serviceType === 'electricity' && item.linkedOrderStatus ? (
        <p className="text-sm text-muted-foreground">
          {word('linkedOrderStatus')}:{' '}
          {appText(`electricity.order.status.${item.linkedOrderStatus}`, locale)}
        </p>
      ) : null}
    </>
  );
  const renderHistory = (item: ContractSummary) => (
    <>
      {item.changeDescription ? (
        <p className="text-sm text-muted-foreground">{item.changeDescription}</p>
      ) : null}
      {!staff && item.publishedAt ? (
        <p className="text-sm text-muted-foreground">
          {word('publishedAt')}: {time.format(item.publishedAt)}
        </p>
      ) : null}
      {!staff && item.acceptedAt ? (
        <p className="text-sm text-muted-foreground">
          {word('acceptedAt')}: {time.format(item.acceptedAt)}
        </p>
      ) : null}
    </>
  );
  const renderActivity = (item: ContractSummary) => (
    <>
      {item.initialInvoiceId ? (
        <p className="text-sm text-muted-foreground">
          {item.initialInvoiceAmount !== null && item.initialInvoiceAmount !== undefined
            ? `${word('initialInvoiceAmount')}: ${numbers.money(item.initialInvoiceAmount)}`
            : word('initialInvoiceLinked')}
          {item.initialInvoiceState
            ? ` · ${appText(`invoices.state.${item.initialInvoiceState}`, locale)}`
            : ''}
          {staff ? (
            <>
              {' · '}
              <a
                href={`/admin/invoices/${encodeURIComponent(item.initialInvoiceId)}`}
                className="touch-action text-primary underline underline-offset-4"
              >
                {word('openInitialInvoice')}
              </a>
            </>
          ) : (
            <>
              {' · '}
              <Link
                to="/invoices/$invoiceId"
                params={{ invoiceId: item.initialInvoiceId }}
                className="touch-action text-primary underline underline-offset-4"
              >
                {word('openInitialInvoice')}
              </Link>
            </>
          )}
        </p>
      ) : null}
      {!staff && item.serviceType === 'electricity' && item.orderId ? (
        <Link
          to="/electricity/orders/$orderId"
          params={{ orderId: item.orderId }}
          className="touch-action text-sm text-primary underline underline-offset-4"
        >
          {word('openLinkedOrder')}
        </Link>
      ) : null}
      {staff && item.serviceType === 'electricity' && item.orderId ? (
        <a
          href={`/admin/electricity-orders/${encodeURIComponent(item.orderId)}`}
          className="touch-action text-sm text-primary underline underline-offset-4"
        >
          {word('openLinkedOrder')}
        </a>
      ) : null}
      {!staff && item.serviceType === 'savings' && item.savingOrderId ? (
        <Link
          to="/savings/orders/$orderId"
          params={{ orderId: item.savingOrderId }}
          className="touch-action text-sm text-primary underline underline-offset-4"
        >
          {word('openLinkedSavingOrder')}
        </Link>
      ) : null}
      {staff && item.serviceType === 'electricity' ? (
        <a
          className="touch-action text-sm text-primary underline"
          href={`/admin/electricity-price-adjustments/${encodeURIComponent(item.id)}`}
        >
          {adminText('admin.electricityPrice.title', locale)}
        </a>
      ) : null}
    </>
  );
  const renderStatus = (item: ContractSummary) => (
    <>
      <div className="flex flex-wrap gap-2">
        <StatusBadge state={item.state} label={word(item.state)} />
        {item.pendingAmendmentState ? (
          <StatusBadge
            tone="warning"
            label={
              item.pendingAmendmentState === 'Draft'
                ? `${word('amendmentPending')} · ${word('Draft')}`
                : item.pendingAmendmentState === 'AwaitingCustomerAcceptance'
                  ? staff
                    ? `${word('amendmentPending')} · ${word('AwaitingCustomerAcceptance')}`
                    : word('amendmentAwaitingAcceptance')
                  : word('amendmentAwaitingSignature')
            }
          />
        ) : null}
      </div>
    </>
  );
  const renderTerms = (item: ContractSummary) => {
    const fields = [
      {
        id: 'from',
        label: word('serviceStartsAt'),
        value: item.serviceStartsAt && time.format(item.serviceStartsAt),
      },
      {
        id: 'to',
        label: word('serviceEndsAt'),
        value: item.serviceEndsAt && time.format(item.serviceEndsAt),
      },
    ].filter((field) => field.value);
    return fields.length ? <TableCellDetails fields={fields} /> : '—';
  };
  const renderValue = (item: ContractSummary) =>
    item.commercialValue ? <ContractCommercialValueText value={item.commercialValue} /> : '—';
  const columns: (HistoryColumn<ContractSummary> & { label: string })[] = [
    {
      id: 'reference',
      label: word('contractNumber'),
      render: (item) => (
        <div className="min-w-0 space-y-1">
          {renderIdentity(item)}
          {renderParty(item)}
        </div>
      ),
    },
    { id: 'state', label: word('state'), render: renderStatus },
    { id: 'service', label: word('servicePeriod'), render: renderTerms },
    { id: 'value', label: word('statedContractValue'), render: renderValue },
    {
      id: 'activity',
      label: appText('historyView.activity', locale),
      render: (item) => (
        <div className="min-w-40 space-y-2">
          {renderActivity(item)}
          {renderLinked(item)}
        </div>
      ),
    },
  ];
  return (
    <ListPage role="region" aria-label={word(staff ? 'staffTitle' : 'title')}>
      {!staff && time.notice}
      <ListPage.Toolbar
        filters={
          !staff && customerHistory ? (
            <fieldset
              disabled={locked}
              onChangeCapture={(event) => {
                if (coordination.blocked()) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onSubmitCapture={(event) => {
                if (coordination.blocked()) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
            >
              <CustomerContractFilters history={customerHistory} />
            </fieldset>
          ) : undefined
        }
        actions={
          <>
            {!staff && (
              <ListViewToggle
                value={view}
                onChange={setView}
                labels={{
                  group: appText('historyView.group', locale),
                  table: appText('historyView.table', locale),
                  card: appText('historyView.card', locale),
                }}
              />
            )}
            <ListRefreshButton
              label={word('refresh')}
              className="self-start"
              onClick={refresh}
              disabled={loading || locked}
            />
          </>
        }
      />
      {selected ? (
        <ContractDetailLoader
          key={selected}
          id={selected}
          staff={staff}
          onClose={() => setSelected(null)}
          onChanged={refresh}
          refreshRevision={reload}
          coordination={coordination}
          onWithdrawal={() => setSelected(null, true)}
        />
      ) : null}
      <ListPage.Content
        loading={loading}
        error={error}
        empty={items.length === 0}
        retainContent={items.length > 0}
        loadingView={
          <RecordListSkeleton
            label={word('loading')}
            view={staff ? 'card' : view}
            headings={columns.map((column) => column.label)}
          />
        }
        errorView={
          <div className="space-y-2">
            <Alert variant="destructive">
              <AlertDescription>{word(denied ? 'denied' : 'error')}</AlertDescription>
            </Alert>
            {!denied && (
              <Button variant="outline" onClick={() => setRetryRevision((value) => value + 1)}>
                {appText('historyPagination.retry', locale)}
              </Button>
            )}
          </div>
        }
        emptyView={
          filteredByStatus && !cursor && clearStatuses ? (
            <QueueEmptyState
              locale={locale}
              message={appText('historyDates.empty', locale)}
              {...(filteredStatus ? { status: word(filteredStatus) } : {})}
              alternatives={[
                {
                  value: 'all',
                  label: appText('listStatus.all', locale),
                  path: `${contractBase(staff)}?${allStatuses}`,
                },
              ]}
              hasResults={(body) => {
                const contracts = (body as { contracts?: unknown } | null)?.contracts;
                return (
                  Array.isArray(contracts) &&
                  contracts.some((contract) => validContractSummary(contract))
                );
              }}
              all={() => {
                if (!coordination.blocked()) clearStatuses();
              }}
              disabled={locked}
            />
          ) : (
            <EmptyState
              title={word('empty')}
              description={
                hasHistoryFilters || (staff && query)
                  ? appText('historyDates.empty', locale)
                  : word(staff ? 'staffEmptyHint' : 'emptyHint')
              }
              action={
                hasHistoryFilters && clearHistoryFilters ? (
                  <Button
                    variant="outline"
                    disabled={locked}
                    onClick={(event) => {
                      if (coordination.blocked()) return;
                      event.currentTarget.closest('main')?.focus();
                      clearHistoryFilters();
                    }}
                  >
                    {appText('historyFilters.clearAll', locale)}
                  </Button>
                ) : undefined
              }
            />
          )
        }
      >
        {items.length ? (
          !staff && view === 'table' ? (
            <HistoryTable
              caption={word('title')}
              items={items}
              columns={columns}
              rowKey={(item) => item.id}
            />
          ) : (
            <ul className="grid gap-3">
              {items.map((item) => (
                <li key={item.id} className="min-w-0 space-y-3 rounded-xl border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      {renderIdentity(item)}
                      {renderParty(item)}
                    </div>
                    {renderStatus(item)}
                  </div>
                  {(item.serviceStartsAt || item.serviceEndsAt || item.commercialValue) && (
                    <div className="flex flex-wrap gap-x-8 gap-y-3 border-t pt-3 text-sm">
                      {(item.serviceStartsAt || item.serviceEndsAt) && renderTerms(item)}
                      {item.commercialValue && (
                        <div>
                          <p className="text-xs text-muted-foreground">
                            {word('statedContractValue')}
                          </p>
                          <p className="mt-1 font-semibold">{renderValue(item)}</p>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="space-y-2 text-sm">
                    {renderActivity(item)}
                    {renderLinked(item)}
                    {renderHistory(item)}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </ListPage.Content>
      <ListPage.Pagination
        kind="cursor"
        hasMore={
          !locked &&
          !!next &&
          !error &&
          !denied &&
          (loading || (queries ? queries.queue.canAdvance(next) : true))
        }
        loading={loading}
        onNext={loadMore}
        previous={{
          enabled: !locked && !denied && (queries?.queue.hasPrevious ?? false),
          onClick: () => {
            if (!coordination.blocked()) queries?.queue.previous();
          },
          label: appText('historyPagination.previous', locale),
        }}
        label={appText('historyPagination.label', locale)}
        nextLabel={word('next')}
      />
    </ListPage>
  );
}
