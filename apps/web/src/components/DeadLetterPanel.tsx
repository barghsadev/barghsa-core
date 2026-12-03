import { RecordDetailSkeleton } from './RecordSkeleton.js';
import { RecordListSkeleton } from './RecordListSkeleton.js';
import {
  Check as TableCheckIcon,
  RotateCw as TableRotateCwIcon,
  X as TableXIcon,
} from 'lucide-react';
import { TableActionIcon } from './TableActionIcon.js';
import { Link } from '@tanstack/react-router';
import { SendIcon } from 'lucide-react';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import { CommandFeedback } from './CommandFeedback.js';
import { OperationalQueueTable, QueueRecordDetails } from './OperationalQueueTable.js';
import {
  OperationalCommandChecks,
  OperationalCommandRecords,
  OperationalCommandReview,
  OperationalFailureDetails,
} from './OperationalCommandReview.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useCallback, useState, useEffect, useId, useRef, useMemo } from 'react';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import {
  Button,
  Badge,
  DateCell,
  TextCell,
  ListPage,
  ListRefreshButton,
  NativeSelect,
  buttonVariants,
} from '@barghsa/ui';
import type { Locale } from '@barghsa/i18n/app';
import { NotificationDeliveryHistory } from './NotificationDeliveryHistory.js';

import { useOperationalQueue } from '../hooks/useOperationalQueue.js';
import { QueueEmptyState, statusAlternatives } from './QueueEmptyState.js';
import { useNavigation } from '../hooks/useNavigation.js';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import { failedNotificationsSearch } from '../lib/notification-panel-query.js';
/**
 * Admin dead-letter queue panel (E-05, T-05.01.06).
 *
 * Lists dead-lettered notification deliveries written by the outbox worker
 * when a job exhausts its retry budget, and exposes the three triage actions:
 * Retry (re-queue with the same idempotency key), Resolve (mark final), and
 * Dismiss (acknowledge/remove from the active view).
 *
 * Reads /api/admin/failed-notifications and posts to the per-record
 * action endpoints. Open items default to the front; a toggle reveals all
 * statuses.
 */

interface DeadLetterRow {
  id: string;
  outboxId: string;
  jobId: string;
  channel: 'in_app' | 'email' | 'sms';
  eventKey: string;
  severity: 'error' | 'critical';
  recipientKey: string | null;
  data: Record<string, unknown> | null;
  cause: string | null;
  errorCategory: string | null;
  attempts: number;
  maxAttempts: number;
  status: 'open' | 'retried' | 'resolved' | 'dismissed';
  resolvedAt: string | null;
  resolvedById: string | null;
  createdAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isDeadLetterRow(value: unknown): value is DeadLetterRow {
  if (!isRecord(value)) return false;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const nullableText = (item: unknown) => item === null || typeof item === 'string';
  const date = (item: unknown) => typeof item === 'string' && Number.isFinite(Date.parse(item));
  return (
    ['id', 'outboxId', 'jobId'].every(
      (key) => typeof value[key] === 'string' && uuid.test(value[key])
    ) &&
    typeof value.eventKey === 'string' &&
    value.eventKey.length > 0 &&
    typeof value.channel === 'string' &&
    ['in_app', 'email', 'sms'].includes(value.channel) &&
    typeof value.severity === 'string' &&
    ['error', 'critical'].includes(value.severity) &&
    typeof value.status === 'string' &&
    ['open', 'retried', 'resolved', 'dismissed'].includes(value.status) &&
    [value.recipientKey, value.cause, value.errorCategory, value.resolvedById].every(
      nullableText
    ) &&
    (value.data === null || isRecord(value.data)) &&
    Number.isSafeInteger(value.attempts) &&
    Number(value.attempts) >= 0 &&
    Number.isSafeInteger(value.maxAttempts) &&
    Number(value.maxAttempts) > 0 &&
    date(value.createdAt) &&
    (value.resolvedAt === null || date(value.resolvedAt))
  );
}

const deadLetterIdentity = (row: DeadLetterRow) =>
  JSON.stringify([row.id, row.outboxId, row.jobId, row.channel]);
function channelLabel(channel: DeadLetterRow['channel'], uiLocale: Locale): string {
  const key = `admin.notifications.deadLetter.channel${
    channel === 'email' ? 'Email' : channel === 'sms' ? 'Sms' : 'InApp'
  }` as const;
  return t(key, uiLocale);
}

function statusLabel(status: DeadLetterRow['status'], uiLocale: Locale): string {
  const key = `admin.notifications.deadLetter.status${
    status === 'open'
      ? 'Open'
      : status === 'retried'
        ? 'Retried'
        : status === 'resolved'
          ? 'Resolved'
          : 'Dismissed'
  }` as const;
  return t(key, uiLocale);
}

export default function DeadLetterPanel({
  uiLocale,
  queries,
  historyQueries,
  historySearch,
  recordId,
  recordHistory = false,
  headingLevel = 2,
}: {
  uiLocale: Locale;
  headingLevel?: 1 | 2;
  queries?: ListQueryBinding | undefined;
  historyQueries?: ListQueryBinding | undefined;
  historySearch?: Record<string, unknown> | undefined;
  recordId?: string | undefined;
  recordHistory?: boolean | undefined;
}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const canOpenJob = useNavigation()?.paths.includes('/admin/failed-jobs');
  const time = useAccountTime(uiLocale);
  const numbers = useNumberFormatting(uiLocale);
  const filterId = useId();
  const label = (key: string) => t(`admin.notifications.deadLetter.${key}`, uiLocale);
  const [localStatus, setStatus] = useState('open');
  const [localChannel, setChannel] = useState('');
  const [localSeverity, setSeverity] = useState('');
  const [localOffset, setOffset] = useState(0);
  const status = queries
    ? queries.query.filters.status === 'all'
      ? ''
      : queries.query.filters.status
    : localStatus;
  const channel = queries ? queries.query.filters.channel || '' : localChannel;
  const severity = queries ? queries.query.filters.severity || '' : localSeverity;
  const offset = queries ? (queries.query.page - 1) * 25 : localOffset;
  const actionGeneration = useRef(0);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const toggleDetails = (id: string) =>
    setExpanded((current) => ({ ...current, [id]: !current[id] }));
  const [history, setHistory] = useState<DeadLetterRow | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const [action, setAction] = useState<
    | (TeamAction & {
        row: DeadLetterRow;
        trigger: HTMLElement | null;
        kind: 'retry' | 'resolve' | 'dismiss';
      })
    | null
  >(null);
  const [notice, setNotice] = useState<'retry' | 'resolve' | 'dismiss' | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<NonNullable<typeof action> | null>(null);
  const reviewRows = useMemo(() => (unconfirmed ? [unconfirmed.row] : []), [unconfirmed]);
  const [pending, setPending] = useState(false);
  const [reviewReload, setReviewReload] = useState(false);
  const owned = useRef(false);
  const sending = useRef(false);
  const reloadBase = useRef<object | null>(null);
  const locked = pending || !!unconfirmed || reviewReload;
  const savedTrigger = useRef<HTMLElement | null>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const clearPrivate = useCallback(() => {
    actionGeneration.current++;
    owned.current = false;
    sending.current = false;
    reloadBase.current = null;
    setUnconfirmed(null);
    setPending(false);
    setReviewReload(false);
    setHistory(null);
    setExpanded({});
    setAllHistory(false);
    setAction(null);
    setNotice(null);
    savedTrigger.current = null;
  }, []);
  const criteria = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(channel ? { channel } : {}),
    ...(severity ? { severity } : {}),
  }).toString();
  const queue = useOperationalQueue(
    '/api/admin/failed-notifications',
    criteria,
    offset,
    isDeadLetterRow,
    clearPrivate,
    recordId
  );
  const { access, loading, error } = queue;
  const rows = queue.data?.rows ?? [],
    hasMore = queue.data?.hasMore ?? false;
  function changeStatus(value: string) {
    if (locked) return;
    if (queries) queries.setQuery({ filters: { status: value || 'all' } });
    else {
      setStatus(value);
      setOffset(0);
    }
  }
  useEffect(() => {
    if (reviewReload && queue.ready && queue.data !== reloadBase.current) {
      reloadBase.current = null;
      owned.current = false;
      setReviewReload(false);
    }
  }, [reviewReload, queue.ready, queue.data]);
  function returnToQueue() {
    ++actionGeneration.current;
    savedTrigger.current = unconfirmed?.trigger ?? refreshButton.current;
    setUnconfirmed(null);
    setAction(null);
    reloadBase.current = queue.data;
    setReviewReload(true);
    queue.refresh();
  }
  const historyMode = historyQueries?.query.filters.mode;
  const historyId = historyQueries?.query.filters.notificationId || '';
  const historyChannel = historyQueries?.query.filters.channel || '';
  const historyEvent = rows.find(
    (row) => row.outboxId === historyId && row.channel === historyChannel
  )?.eventKey;
  const historyTarget = useMemo(
    () =>
      historyMode === 'target'
        ? { outboxId: historyId, channel: historyChannel, eventKey: historyEvent ?? historyId }
        : undefined,
    [historyMode, historyId, historyChannel, historyEvent]
  );
  const closeHistory = () => {
    if (historyQueries) historyQueries.setQuery({ filters: { mode: '' } });
    else {
      setHistory(null);
      setAllHistory(false);
    }
  };
  function denyHistory() {
    historyQueries?.setQuery(
      { filters: { mode: '', notificationId: '', channel: '', status: '' }, page: 1 },
      true
    );
    queue.deny();
  }
  const actionScope = `${criteria}:${offset}`;
  const previousCriteria = useRef(actionScope);
  if (previousCriteria.current !== actionScope) {
    previousCriteria.current = actionScope;
    actionGeneration.current++;
  }
  const receiptGeneration = actionGeneration.current;
  useEffect(
    () => () => {
      actionGeneration.current++;
    },
    []
  );
  const basis = (row: DeadLetterRow) =>
    JSON.stringify([
      row.id,
      row.outboxId,
      row.jobId,
      row.channel,
      row.eventKey,
      row.recipientKey,
      row.severity,
      row.status,
      row.cause,
      row.attempts,
      row.maxAttempts,
    ]);
  useEffect(() => {
    setAction(null);
    setUnconfirmed(null);
    setPending(false);
    setReviewReload(false);
    owned.current = false;
    sending.current = false;
    reloadBase.current = null;
    setNotice(null);
    savedTrigger.current = null;
  }, [criteria, offset]);
  useEffect(() => {
    if (!queue.data || loading || error || unconfirmed) return;
    if (action && !queue.data.rows.some((row) => basis(row) === basis(action.row))) {
      ++actionGeneration.current;
      owned.current = false;
      setAction(null);
    }
    const latest = history && queue.data.rows.find((row) => row.id === history.id);
    if (latest && (latest.outboxId !== history?.outboxId || latest.channel !== history?.channel))
      setHistory(null);
  }, [queue.data, loading, error, action, history, unconfirmed]);
  useEffect(() => {
    if (access.data && !access.data.canRetry && !unconfirmed) {
      ++actionGeneration.current;
      setAction(null);
      setPending(false);
      sending.current = false;
      owned.current = false;
    }
  }, [access.data, unconfirmed]);
  useEffect(() => {
    if (!queue.ready || action || !savedTrigger.current) return;
    const target = savedTrigger.current;
    const frame = requestAnimationFrame(() => {
      if (savedTrigger.current !== target) return;
      savedTrigger.current = null;
      if (
        target.isConnected &&
        target.getClientRects().length > 0 &&
        !target.hasAttribute('disabled')
      )
        target.focus();
      else refreshButton.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [queue.ready, action]);
  const recovery = (
    <>
      {(error || access.error) && (
        <p role="alert" className="text-sm">
          {label('loadFailed')}
        </p>
      )}
      <OperationalCommandChecks locale={uiLocale}>
        <Button type="button" variant="outline" disabled={access.loading} onClick={access.retry}>
          {t('admin.jobs.accessRetry', uiLocale)}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={loading || !queue.canView}
          onClick={queue.retry}
        >
          {t('admin.jobs.queueRetry', uiLocale)}
        </Button>
      </OperationalCommandChecks>
    </>
  );
  const renderNotification = (row: DeadLetterRow, available: boolean) => (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold">
          <bdi>{row.eventKey}</bdi>
        </p>
        {available && <Badge variant="outline">{statusLabel(row.status, uiLocale)}</Badge>}
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{channelLabel(row.channel, uiLocale)}</span>
        {row.recipientKey && <bdi>{row.recipientKey}</bdi>}
        {available && (
          <span>
            {label('attempts')}{' '}
            <bdi dir="ltr">
              {numbers.number(row.attempts)} / {numbers.number(row.maxAttempts)}
            </bdi>
          </span>
        )}
      </p>
      {available && (
        <OperationalFailureDetails
          locale={uiLocale}
          category={row.errorCategory}
          message={row.cause}
        />
      )}
    </>
  );
  function act(row: DeadLetterRow, kind: 'retry' | 'resolve' | 'dismiss') {
    if (!queue.canRetry || owned.current || row.status !== 'open') return;
    owned.current = true;
    ++actionGeneration.current;
    savedTrigger.current = null;
    setNotice(null);
    setAction({
      row: structuredClone(row),
      trigger: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      kind,
      ...(kind === 'dismiss' ? { risk: 'destructive' as const } : {}),
      title: label(kind),
      description: label(`${kind}Confirm`),
      path: `/api/admin/failed-notifications/${row.id}/${kind}`,
      method: 'POST',
      responseDeadline: true,
      successStatus: 200,
      conflictMessage: label('conflict'),
      forbiddenMessage: label('accessDenied'),
    });
  }

  const recordActions = (row: DeadLetterRow) => (
    <>
      {row.status === 'open' && access.data?.canRetry ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => act(row, 'retry')}
            disabled={action !== null || locked || !queue.canRetry}
            aria-label={`${t('admin.notifications.deadLetter.retry', uiLocale)} ${row.eventKey}`}
            data-table-action-tooltip={t('admin.notifications.deadLetter.retry', uiLocale)}
          >
            <TableActionIcon icon={TableRotateCwIcon}>
              {t('admin.notifications.deadLetter.retry', uiLocale)}
            </TableActionIcon>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => act(row, 'resolve')}
            disabled={action !== null || locked || !queue.canRetry}
            aria-label={`${t('admin.notifications.deadLetter.resolve', uiLocale)} ${row.eventKey}`}
            data-table-action-tooltip={t('admin.notifications.deadLetter.resolve', uiLocale)}
          >
            <TableActionIcon icon={TableCheckIcon}>
              {t('admin.notifications.deadLetter.resolve', uiLocale)}
            </TableActionIcon>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => act(row, 'dismiss')}
            disabled={action !== null || locked || !queue.canRetry}
            aria-label={`${t('admin.notifications.deadLetter.dismiss', uiLocale)} ${row.eventKey}`}
            data-table-action-tooltip={t('admin.notifications.deadLetter.dismiss', uiLocale)}
          >
            <TableActionIcon icon={TableXIcon}>
              {t('admin.notifications.deadLetter.dismiss', uiLocale)}
            </TableActionIcon>
          </Button>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      )}
    </>
  );
  const record = recordId ? rows[0] : undefined;
  const detailSearch = historySearch ?? {};
  return (
    <section className="space-y-3" dir={uiLocale === 'fa' ? 'rtl' : 'ltr'}>
      {time.notice}
      {recordId && !locked && !action && (
        <Link
          to={
            recordHistory
              ? '/admin/failed-notifications/$deliveryId/{-$section}'
              : '/admin/failed-notifications'
          }
          params={recordHistory ? { deliveryId: recordId, section: undefined } : {}}
          search={detailSearch}
          className="touch-action text-sm text-primary underline underline-offset-4"
        >
          {label(recordHistory ? 'recordTitle' : 'title')}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Heading
          className={
            headingLevel === 1
              ? 'text-2xl font-semibold [overflow-wrap:anywhere]'
              : 'text-lg font-semibold'
          }
        >
          {record ? record.eventKey : label(recordId ? 'recordTitle' : 'title')}
        </Heading>
        {!recordId && queue.canView && historySearch ? (
          <Link
            to="/admin/failed-notifications/history"
            search={historySearch}
            className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
          >
            {t('admin.notifications.history.browse', uiLocale)}
          </Link>
        ) : (
          !recordId &&
          queue.canView && (
            <Button
              variant="outline"
              onClick={() =>
                historyQueries
                  ? historyQueries.setQuery({
                      filters: {
                        mode: 'all',
                        ...(historyMode === 'target'
                          ? { notificationId: '', channel: '', status: '' }
                          : {}),
                      },
                      page: 1,
                    })
                  : setAllHistory(true)
              }
            >
              {t('admin.notifications.history.browse', uiLocale)}
            </Button>
          )
        )}
        {recordId && (
          <Button
            variant="outline"
            disabled={pending || !!unconfirmed || loading || access.loading}
            ref={refreshButton}
            onClick={queue.refresh}
          >
            {t('admin.jobs.refresh', uiLocale)}
          </Button>
        )}
      </div>
      <CommandFeedback message={notice ? label(`${notice}Notice`) : null} />
      <ListPage>
        {!recordId && (
          <ListPage.Toolbar
            refresh={
              <ListRefreshButton
                label={t('admin.jobs.refresh', uiLocale)}
                refreshing={loading || access.loading}
                disabled={pending || !!unconfirmed}
                ref={refreshButton}
                onClick={queue.refresh}
              />
            }
          >
            <div className="flex flex-wrap gap-3">
              <div className="space-y-1">
                <label htmlFor={`${filterId}-status`}>{label('status')}</label>
                <NativeSelect
                  id={`${filterId}-status`}
                  disabled={locked}
                  value={status}
                  onChange={(event) => changeStatus(event.target.value)}
                >
                  <option value="">{label('all')}</option>
                  {(['open', 'retried', 'resolved', 'dismissed'] as const).map((value) => (
                    <option key={value} value={value}>
                      {statusLabel(value, uiLocale)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${filterId}-channel`}>{label('channel')}</label>
                <NativeSelect
                  id={`${filterId}-channel`}
                  disabled={locked}
                  value={channel}
                  onChange={(e) => {
                    if (queries) queries.setQuery({ filters: { channel: e.target.value } });
                    else {
                      setChannel(e.target.value);
                      setOffset(0);
                    }
                  }}
                >
                  <option value="">{label('all')}</option>
                  {(['in_app', 'email', 'sms'] as const).map((value) => (
                    <option key={value} value={value}>
                      {channelLabel(value, uiLocale)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label htmlFor={`${filterId}-severity`}>{label('severity')}</label>
                <NativeSelect
                  id={`${filterId}-severity`}
                  disabled={locked}
                  value={severity}
                  onChange={(e) => {
                    if (queries) queries.setQuery({ filters: { severity: e.target.value } });
                    else {
                      setSeverity(e.target.value);
                      setOffset(0);
                    }
                  }}
                >
                  <option value="">{label('all')}</option>
                  <option value="error">{label('severityError')}</option>
                  <option value="critical">{label('severityCritical')}</option>
                </NativeSelect>
              </div>
            </div>
          </ListPage.Toolbar>
        )}
        {queue.denied && <p role="alert">{label('accessDenied')}</p>}
        <ListPage.Content
          loading={loading || access.loading}
          error={error || access.error}
          retainContent={queue.data !== null && rows.length > 0}
          empty={queue.ready && !rows.length}
          emptyView={
            !recordId && offset === 0 && status ? (
              <QueueEmptyState
                locale={uiLocale}
                message={label('empty')}
                status={statusLabel(status as DeadLetterRow['status'], uiLocale)}
                alternatives={statusAlternatives(
                  ['open', 'retried', 'resolved', 'dismissed'],
                  status,
                  (value) => statusLabel(value as DeadLetterRow['status'], uiLocale),
                  '/api/admin/failed-notifications',
                  criteria
                )}
                hasResults={(body, value) =>
                  Array.isArray(body) &&
                  body.some((row) => isDeadLetterRow(row) && row.status === value)
                }
                select={changeStatus}
                all={() => changeStatus('')}
                disabled={locked}
              />
            ) : (
              <p>{label('empty')}</p>
            )
          }
          loadingView={
            recordId ? (
              <RecordDetailSkeleton label={label('loading')} />
            ) : (
              <RecordListSkeleton label={label('loading')} view="card" headings={[]} />
            )
          }
          errorView={
            <div role="alert">
              <p>{label(queue.missing ? 'recordUnavailable' : 'loadFailed')}</p>
              <Button onClick={queue.refresh}>{t('admin.jobs.reload', uiLocale)}</Button>
            </div>
          }
        >
          {record && !recordHistory && (
            <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <Badge variant="outline">{statusLabel(record.status, uiLocale)}</Badge>
                <span className="text-sm text-muted-foreground">
                  {channelLabel(record.channel, uiLocale)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {label('attempts')}{' '}
                  <bdi>
                    {numbers.number(record.attempts)} / {numbers.number(record.maxAttempts)}
                  </bdi>
                </span>
              </div>
              <section aria-labelledby="delivery-cause">
                <h2 id="delivery-cause" className="mb-2 font-semibold">
                  {label('cause')}
                </h2>
                <p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">
                  {record.cause ?? '—'}
                </p>
              </section>
              <dl className="grid gap-4 border-t pt-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{label('recipient')}</dt>
                  <dd>
                    <bdi className="break-all">{record.recipientKey ?? '—'}</bdi>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{label('date')}</dt>
                  <dd>
                    <DateCell value={record.createdAt} format={(stamp) => time.format(stamp)} />
                  </dd>
                </div>
                {record.resolvedAt && (
                  <div>
                    <dt className="text-muted-foreground">{label('actedBy')}</dt>
                    <dd>
                      <DateCell value={record.resolvedAt} format={(stamp) => time.format(stamp)} />
                      {record.resolvedById && (
                        <bdi className="ms-2 break-all">{record.resolvedById}</bdi>
                      )}
                    </dd>
                  </div>
                )}
              </dl>
              {record.data && (
                <details className="rounded-lg border p-3">
                  <summary className="touch-action cursor-pointer font-medium">
                    {label('details')}
                  </summary>
                  <pre dir="ltr" className="mt-1 whitespace-pre-wrap break-all text-sm">
                    {JSON.stringify(record.data, null, 2)}
                  </pre>
                </details>
              )}
              {!locked && !action && (
                <div className="flex flex-wrap justify-start gap-x-4">
                  <Link
                    to="/admin/failed-notifications/$deliveryId/{-$section}"
                    params={{ deliveryId: record.id, section: 'history' }}
                    search={failedNotificationsSearch(detailSearch)}
                    className="touch-action text-sm text-primary underline underline-offset-4"
                  >
                    {t('admin.notifications.history.title', uiLocale)}
                  </Link>
                  {canOpenJob && (
                    <Link
                      to="/admin/failed-jobs/$jobId"
                      params={{ jobId: record.jobId }}
                      className="touch-action text-sm text-primary underline underline-offset-4"
                    >
                      {t('admin.jobs.recordTitle', uiLocale)}
                    </Link>
                  )}
                </div>
              )}
              {recordActions(record)}
            </section>
          )}
          {!recordId && queue.data && (
            <OperationalQueueTable
              tableClassName="min-w-[48rem]"
              fieldGroups={[
                {
                  label: workspaceText('recordTable.delivery', uiLocale),
                  fields: ['channel', 'attempts', 'date'],
                  icon: SendIcon,
                },
              ]}
              locale={uiLocale}
              rows={rows}
              caption={label('title')}
              scrollLabel={label('table')}
              cardHeading={headingLevel === 1 ? 'h2' : 'h3'}
              loading={loading}
              emptyMessage={label('empty')}
              nameHeader={label('eventKey')}
              renderName={(row) => (
                <>
                  <span className="font-mono text-xs">
                    {historySearch && !locked && !action ? (
                      <Link
                        to="/admin/failed-notifications/$deliveryId/{-$section}"
                        params={{ deliveryId: row.id, section: undefined }}
                        search={detailSearch}
                        className="touch-action font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {row.eventKey}
                      </Link>
                    ) : (
                      <TextCell value={row.eventKey} />
                    )}
                  </span>
                </>
              )}

              fields={[
                {
                  id: 'channel',
                  label: label('channel'),
                  render: (row) => <>{channelLabel(row.channel, uiLocale)}</>,
                },
                {
                  id: 'severity',
                  label: label('severity'),
                  render: (row) => (
                    <>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                          row.severity === 'critical'
                            ? 'bg-danger-soft text-destructive'
                            : 'bg-warning-soft text-warning'
                        }`}
                      >
                        {row.severity === 'critical'
                          ? t('admin.notifications.deadLetter.severityCritical', uiLocale)
                          : t('admin.notifications.deadLetter.severityError', uiLocale)}
                      </span>
                      {row.status !== 'open' && (
                        <span className="block text-xs text-muted-foreground mt-1">
                          {statusLabel(row.status, uiLocale)}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  id: 'cause',
                  label: label('cause'),
                  render: (row) => (
                    <div className="max-w-md [overflow-wrap:anywhere]">
                      <TextCell value={row.cause ?? '—'} />
                      {!historySearch && (
                        <QueueRecordDetails
                          open={!!expanded[row.id]}
                          onToggle={() => toggleDetails(row.id)}
                          label={label('details')}
                        >
                          <p>
                            {label('recipient')}: <bdi>{row.recipientKey ?? '—'}</bdi>
                          </p>
                          {row.resolvedById && (
                            <p>
                              {label('actedBy')}: <bdi>{row.resolvedById}</bdi>
                            </p>
                          )}
                          <pre
                            dir="ltr"
                            className="max-w-sm overflow-auto whitespace-pre-wrap break-words"
                          >
                            {JSON.stringify(row.data, null, 2)}
                          </pre>
                          <Button
                            variant="outline"
                            onClick={() =>
                              historyQueries
                                ? historyQueries.setQuery({
                                    filters: {
                                      mode: 'target',
                                      notificationId: row.outboxId,
                                      channel: row.channel,
                                      status: '',
                                    },
                                    page: 1,
                                  })
                                : setHistory(row)
                            }
                          >
                            {t('admin.notifications.history.title', uiLocale)}
                          </Button>
                        </QueueRecordDetails>
                      )}
                    </div>
                  ),
                },
                {
                  id: 'attempts',
                  label: label('attempts'),
                  render: (row) => (
                    <bdi dir="ltr" className="whitespace-nowrap">
                      {numbers.number(row.attempts)}/{numbers.number(row.maxAttempts)}
                    </bdi>
                  ),
                },
                {
                  id: 'date',
                  label: label('date'),
                  render: (row) => (
                    <>
                      <DateCell value={row.createdAt} format={(stamp) => time.format(stamp)} />
                    </>
                  ),
                },
              ]}
              actionHeader={label('actions')}
              renderActions={recordActions}
            />
          )}
        </ListPage.Content>
        {!recordId && queue.canView && (
          <nav aria-label={label('pagination')} className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={locked || !queue.canView || loading || error || offset === 0}
              onClick={() =>
                queries
                  ? queries.setQuery({ page: Math.max(1, queries.query.page - 1) })
                  : setOffset((v) => Math.max(0, v - 25))
              }
            >
              {t('admin.jobs.previous', uiLocale)}
            </Button>
            <span aria-current="page">
              {t('admin.jobs.page', uiLocale).replace(
                '{page}',
                numbers.number((queue.data?.offset ?? offset) / 25 + 1)
              )}
            </span>
            <Button
              variant="outline"
              disabled={
                locked || !queue.canView || loading || error || !hasMore || offset >= 1_000_000
              }
              onClick={() =>
                queries
                  ? queries.setQuery({ page: queries.query.page + 1 })
                  : setOffset((v) => v + 25)
              }
            >
              {t('admin.jobs.next', uiLocale)}
            </Button>
          </nav>
        )}
      </ListPage>
      {recordHistory && record && queue.canView && (
        <NotificationDeliveryHistory
          standalone
          target={record}
          locale={uiLocale}
          queries={historyQueries}
          onDenied={denyHistory}
        />
      )}
      {!recordId && historyQueries && historyMode && queue.canView && (
        <NotificationDeliveryHistory
          locale={uiLocale}
          target={historyTarget}
          queries={historyQueries}
          onClose={closeHistory}
          onDenied={denyHistory}
        />
      )}
      {!historyQueries && allHistory && queue.canView && (
        <NotificationDeliveryHistory
          locale={uiLocale}
          onClose={() => setAllHistory(false)}
          onDenied={denyHistory}
        />
      )}
      {!historyQueries && history && queue.canView && (
        <NotificationDeliveryHistory
          key={history.id}
          target={history}
          locale={uiLocale}
          onClose={() => setHistory(null)}
          onDenied={denyHistory}
        />
      )}
      {unconfirmed && !queue.denied && (
        <OperationalCommandReview
          locale={uiLocale}
          endpoint="/api/admin/failed-notifications"
          rows={reviewRows}
          validate={isDeadLetterRow}
          identity={deadLetterIdentity}
          onDenied={queue.deny}
          onReviewed={returnToQueue}
          renderRecord={renderNotification}
        />
      )}
      {action && !queue.denied && (
        <TeamActionDialog
          action={action}
          focusSummary
          onDenied={queue.deny}
          confirmationDisabled={!queue.canRetry}
          summary={
            <>
              <OperationalCommandRecords
                locale={uiLocale}
                rows={[action.row]}
                render={(row) => renderNotification(row, true)}
              />
              {recovery}
            </>
          }
          finalFocus={() =>
            action.trigger?.isConnected &&
            action.trigger.getClientRects().length > 0 &&
            !action.trigger.hasAttribute('disabled')
              ? action.trigger
              : refreshButton.current
          }
          onPendingChange={(value) => {
            if (receiptGeneration !== actionGeneration.current) return;
            sending.current = value;
            setPending(value);
          }}
          onUnconfirmed={() => {
            if (receiptGeneration !== actionGeneration.current) return;
            ++actionGeneration.current;
            setUnconfirmed(action);
            setAction(null);
            setNotice(null);
            sending.current = false;
            setPending(false);
          }}
          onClose={() => {
            if (receiptGeneration !== actionGeneration.current) return;
            ++actionGeneration.current;
            owned.current = false;
            sending.current = false;
            setPending(false);
            setAction(null);
          }}
          onSuccess={async (result) => {
            if (receiptGeneration !== actionGeneration.current) return;
            const expectedStatus = { retry: 'retried', resolve: 'resolved', dismiss: 'dismissed' }[
              action.kind
            ];
            if (
              !isDeadLetterRow(result) ||
              result.id !== action.row.id ||
              result.outboxId !== action.row.outboxId ||
              result.jobId !== action.row.jobId ||
              result.channel !== action.row.channel ||
              result.status !== expectedStatus
            )
              throw new Error('Invalid action acknowledgment');
            setNotice(action.kind);
            savedTrigger.current = action.trigger;
            queue.refresh();
          }}
        />
      )}
    </section>
  );
}
