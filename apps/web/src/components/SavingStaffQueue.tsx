import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import {
  Button,
  ListPage,
  ListRefreshButton,
  StatusBadge,
  buttonVariants,
  statusTone,
} from '@barghsa/ui';
import { t } from '@barghsa/i18n/workspace';
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingStaffReview } from '@barghsa/i18n/saving-staff-review';
import { useLocale } from '../hooks/useLocale.js';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import { queryKeys } from '../lib/query-keys.js';
import { staffOrderId, type SavingQueueFilters } from '../lib/staff-order-list-query.js';
import {
  mergeSavingQueuePage,
  readSavingQueue,
  type SavingQueueLane,
  type SavingQueueOrder,
  type SavingQueuePage,
} from '../lib/saving-staff-queue-data.js';
import { savingOperationPath } from '../lib/saving-operation-route.js';
import { RecordListSkeleton } from './RecordListSkeleton.js';
import { QueueEmptyState } from './QueueEmptyState.js';

export function savingStaffCopy(locale: ReturnType<typeof useLocale>) {
  return (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
}

export function savingStaffStatus(value: string) {
  if (value === 'awaiting_staff_review') return 'staffReview';
  if (value === 'in_progress') return 'inProgress';
  return value;
}

export function useSavingStaffQueue({
  actor,
  profileRevision,
  lane,
  after,
}: {
  actor: string | null;
  profileRevision: number;
  lane: SavingQueueLane;
  after: string | null;
}) {
  const client = useQueryClient();
  const reader = useId();
  const readSequence = useRef(0);
  const currentScope = useRef({ actor, profileRevision, lane });
  currentScope.current = { actor, profileRevision, lane };
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'forbidden'>('loading');
  const [accepted, setAccepted] = useState<SavingQueuePage<SavingQueueOrder> | null>(null);
  const acceptedCurrent =
    accepted?.criteria === lane &&
    accepted.actor === actor &&
    accepted.profileRevision === profileRevision;

  useEffect(() => {
    const controller = new AbortController();
    const fresh = () =>
      !controller.signal.aborted &&
      currentScope.current.actor === actor &&
      currentScope.current.profileRevision === profileRevision &&
      currentScope.current.lane === lane;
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
        queryFn: ({ signal }) => readSavingQueue<SavingQueueOrder>(params, signal),
      })
      .then(({ status, data }) => {
        if (!fresh()) return;
        if (status === 401 || status === 403) {
          setAccepted(null);
          setState('forbidden');
          return;
        }
        if (!data) throw new Error('queue');
        setAccepted((current) =>
          mergeSavingQueuePage(current, data, {
            actor,
            profileRevision,
            criteria: lane,
            cursor: after,
          })
        );
        setState('ready');
      })
      .catch(() => {
        if (fresh()) setState('error');
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
    };
  }, [actor, profileRevision, lane, after, attempt, client, reader]);

  return {
    state,
    accepted,
    orders: acceptedCurrent ? accepted.orders : [],
    nextAfter: acceptedCurrent ? accepted.nextAfter : null,
    retry: () => setAttempt((value) => value + 1),
  };
}

export function SavingQueueToolbar({
  lane,
  loading,
  changeLane,
  refresh,
}: {
  lane: SavingQueueLane;
  loading: boolean;
  changeLane: (lane: SavingQueueLane) => void;
  refresh: () => void;
}) {
  const copy = savingStaffCopy(useLocale());
  return (
    <ListPage.Toolbar
      filters={
        <div
          role="group"
          aria-label={copy('staffQueue')}
          className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted/60 p-1"
        >
          {(['review', 'fulfillment'] as const).map((item) => (
            <Button
              key={item}
              size="sm"
              variant="ghost"
              className="whitespace-normal aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs pointer-coarse:min-h-11"
              aria-pressed={lane === item}
              onClick={() => changeLane(item)}
            >
              {copy(item === 'review' ? 'staffReviewLane' : 'staffFulfillmentLane')}
            </Button>
          ))}
        </div>
      }
      actions={
        <ListRefreshButton label={copy('staffRefresh')} onClick={refresh} disabled={loading} />
      }
    />
  );
}

export function SavingQueueEntries({
  queue,
  lane,
  after,
  binding,
  search,
  changeLane,
  onNext,
}: {
  queue: ReturnType<typeof useSavingStaffQueue>;
  lane: SavingQueueLane;
  after: string | null;
  binding: ListQueryBinding;
  search: SavingQueueFilters;
  changeLane: (lane: SavingQueueLane) => void;
  onNext: (cursor: string) => void;
}) {
  const locale = useLocale();
  const copy = savingStaffCopy(locale);
  const { accepted, nextAfter, orders, state, retry } = queue;
  const otherLane = lane === 'review' ? 'fulfillment' : 'review';
  const empty = copy(lane === 'review' ? 'staffReviewEmpty' : 'staffFulfillmentEmpty');
  return (
    <div className="space-y-2" aria-label={copy('staffQueue')}>
      <ListPage.Content
        loading={state === 'loading'}
        error={state === 'error' || state === 'forbidden'}
        empty={orders.length === 0}
        retainContent={orders.length > 0 && state !== 'forbidden'}
        loadingView={<RecordListSkeleton label={copy('staffLoading')} view="card" headings={[]} />}
        errorView={
          state === 'forbidden' ? (
            <p role="alert">{copy('staffForbidden')}</p>
          ) : (
            <div className="space-y-2">
              <p role="alert">{copy('staffError')}</p>
              <Button variant="outline" onClick={retry}>
                {t('historyPagination.retry', locale)}
              </Button>
            </div>
          )
        }
        emptyView={
          after ? (
            <p>{empty}</p>
          ) : (
            <QueueEmptyState
              locale={locale}
              message={empty}
              alternatives={[
                {
                  value: otherLane,
                  label: copy(otherLane === 'review' ? 'staffReviewLane' : 'staffFulfillmentLane'),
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
            />
          )
        }
      >
        {orders.map((order) => {
          const className =
            'h-auto min-h-11 w-full justify-start gap-3 whitespace-normal rounded-xl bg-card p-4 text-start';
          const content = (
            <>
              <span className="min-w-0 flex-1 space-y-1.5">
                <span className="flex flex-wrap items-start justify-between gap-2">
                  <strong className="wrap-anywhere" dir="auto">
                    {order.customerName}
                  </strong>
                  <StatusBadge
                    state={order.status}
                    label={copy(savingStaffStatus(order.status))}
                    tone={statusTone(order.status)}
                  />
                </span>
                <span className="block wrap-anywhere text-sm text-muted-foreground" dir="auto">
                  {order.pricingSnapshot.plan?.title?.[locale] ?? order.id}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {copy('staffBill')} <bdi>{order.billIdentifier}</bdi>
                </span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="size-4 shrink-0 text-primary rtl:rotate-180"
              />
            </>
          );
          return (
            <Link
              key={order.id}
              to={savingOperationPath}
              params={{ orderId: order.id }}
              search={search}
              className={buttonVariants({ variant: 'outline', className })}
            >
              {content}
            </Link>
          );
        })}
      </ListPage.Content>
      <ListPage.Pagination
        kind="cursor"
        hasMore={
          !!nextAfter &&
          state !== 'error' &&
          state !== 'forbidden' &&
          (state === 'loading' ||
            (nextAfter === after && accepted?.cursor !== after) ||
            binding.canAdvance(nextAfter))
        }
        loading={state === 'loading'}
        onNext={() => {
          if (!nextAfter) return;
          if (after === nextAfter && accepted?.cursor !== after) retry();
          else onNext(nextAfter);
        }}
        previous={{
          enabled: state !== 'forbidden' && binding.hasPrevious,
          onClick: binding.previous,
          label: t('historyPagination.previous', locale),
        }}
        label={t('historyPagination.label', locale)}
        nextLabel={copy('staffMoreOrders')}
      />
    </div>
  );
}
