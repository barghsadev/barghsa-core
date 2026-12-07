import { staffOrderId } from './staff-order-list-query.js';
import { readWithDeadline } from './server-query-client.js';

export type SavingQueueLane = 'review' | 'fulfillment';
export interface SavingQueueOrder {
  id: string;
  customerName: string;
  status: string;
  billIdentifier: string;
  pricingSnapshot: { plan?: { title?: { fa: string; en: string } } };
}

type QueueBody<T extends SavingQueueOrder> = { orders: T[]; nextAfter: string | null };
export type SavingQueuePage<T extends SavingQueueOrder> = QueueBody<T> & {
  criteria: string;
  actor: string | null;
  profileRevision: number;
  cursor: string | null;
};

export async function readSavingQueue<T extends SavingQueueOrder>(
  params: URLSearchParams,
  signal: AbortSignal
) {
  return readWithDeadline(signal, async (transport) => {
    const response = await fetch(`/api/staff/saving/orders?${params}`, {
      credentials: 'include',
      signal: transport,
    });
    if (!response.ok) return { status: response.status, data: null };
    const data = (await response.json()) as QueueBody<T> | null;
    if (
      !Array.isArray(data?.orders) ||
      data.orders.some((order) => !staffOrderId(order?.id) || !order.pricingSnapshot)
    )
      throw new Error('Invalid saving order queue');
    return { status: response.status, data };
  });
}

export function mergeSavingQueuePage<T extends SavingQueueOrder>(
  current: SavingQueuePage<T> | null,
  next: QueueBody<T>,
  scope: Omit<SavingQueuePage<T>, keyof QueueBody<T>>
): SavingQueuePage<T> {
  const extending =
    !!scope.cursor &&
    current?.criteria === scope.criteria &&
    current.actor === scope.actor &&
    current.profileRevision === scope.profileRevision &&
    current.nextAfter === scope.cursor &&
    current.cursor !== scope.cursor;
  const previous = extending ? current.orders : [];
  const shown = new Set(previous.map((order) => order.id));
  return {
    ...scope,
    orders: [...previous, ...next.orders.filter((order) => !shown.has(order.id))],
    nextAfter: staffOrderId(next.nextAfter) || null,
  };
}
