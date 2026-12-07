import { ListPage } from '@barghsa/ui';
import { ContractCancellationRequestQueue } from '../components/ContractCancellationRequestQueue.js';
import {
  SavingQueueEntries,
  SavingQueueToolbar,
  savingStaffCopy,
  useSavingStaffQueue,
} from '../components/SavingStaffQueue.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useLocale } from '../hooks/useLocale.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import type { SavingQueueFilters, StaffOrderListQuery } from '../lib/staff-order-list-query.js';

export default function AdminSavingOrderQueuePage({
  queries,
  queueSearch,
}: {
  queries: StaffOrderListQuery;
  queueSearch: SavingQueueFilters;
}) {
  const locale = useLocale();
  const copy = savingStaffCopy(locale);
  const { queue, changeLane, select } = queries;
  const lane = queueSearch.lane ?? 'review';
  const after = queueSearch.cursor ?? null;
  const orders = useSavingStaffQueue({
    actor: useAccountUser(),
    profileRevision: useProfileContextRevision(),
    lane,
    after,
  });
  return (
    <section className="space-y-5" dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      <h1 className="text-3xl font-semibold">{copy('staffTitle')}</h1>
      <ListPage>
        <SavingQueueToolbar
          lane={lane}
          loading={orders.state === 'loading'}
          changeLane={changeLane}
          refresh={() => {
            queue.setQuery({ cursor: '' });
            orders.retry();
          }}
        />
        <ContractCancellationRequestQueue service="savings" onOpenSavingOrder={select} />
        <SavingQueueEntries
          queue={orders}
          lane={lane}
          after={after}
          binding={queue}
          search={queueSearch}
          changeLane={changeLane}
          onNext={queue.next}
        />
      </ListPage>
    </section>
  );
}
