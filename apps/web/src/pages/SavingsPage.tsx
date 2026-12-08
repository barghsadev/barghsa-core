import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { tSaving } from '@barghsa/i18n/saving';
import { SavingAgreementTerms } from '../components/SavingAgreementTerms.js';
import {
  Badge,
  Button,
  Card,
  CardContent,
  ListPage,
  ListRefreshButton,
  PageHeader,
  Skeleton,
  buttonVariants,
} from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useManualServerRead } from '../hooks/useServerQuery.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { queryKeys } from '../lib/query-keys.js';
import { ServerQueryError } from '../lib/server-query-client.js';
import {
  parseSavingCatalogue,
  type SavingPlan,
  type SavingProduct,
} from '../lib/customer-saving-catalogue.js';

export function SavingsPage() {
  const locale = useLocale();
  const accountId = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const read = useManualServerRead();
  const numbers = useNumberFormatting(locale);
  const copy = (key: string) => tSaving(key, locale);
  const [plans, setPlans] = useState<SavingPlan[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'denied'>('loading');
  const [revision, setRevision] = useState(0);
  const title = (product: SavingProduct) =>
    product.title[locale] || product.title.en || product.title.fa;
  const description = (product: SavingProduct) =>
    product.description?.[locale] || product.description?.en || product.description?.fa || '';
  const price = (value: string | null) =>
    value && BigInt(value) > 0n ? numbers.money(value) : copy('unpriced');

  useEffect(() => {
    const controller = new AbortController();
    setState('loading');
    const path = '/api/saving/plans';
    const key = queryKeys.saving.list(
      { context: 'account', ownerId: accountId ?? 'session', accountId, revision: profileRevision },
      new URLSearchParams({ endpoint: path })
    );
    void read(key, controller.signal, async (signal) => {
      const response = await fetch(path, { credentials: 'include', signal });
      if (!response.ok) throw new ServerQueryError(response.status);
      const plans = parseSavingCatalogue(await response.json());
      if (!plans) throw new Error('Invalid saving catalogue');
      return plans;
    })
      .then((validatedPlans) => {
        if (!controller.signal.aborted) {
          setPlans(validatedPlans);
          setState('ready');
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ServerQueryError && (cause.status === 401 || cause.status === 403)) {
          setPlans([]);
          setState('denied');
        } else setState('error');
      });
    return () => controller.abort();
  }, [revision, profileRevision, accountId, read]);

  return (
    <div
      className="mx-auto flex w-full max-w-5xl flex-col gap-6"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      <PageHeader
        title={copy('title')}
        description={copy('introduction')}
        actions={
          <Link to="/savings/orders" className={buttonVariants({ variant: 'outline' })}>
            {copy('orders')}
          </Link>
        }
      />
      <ListPage>
        <ListPage.Toolbar
          actions={
            <ListRefreshButton
              label={copy('refresh')}
              disabled={state === 'loading'}
              onClick={() => setRevision((value) => value + 1)}
            />
          }
        />
        <ListPage.Content
          loading={state === 'loading'}
          error={state === 'error' || state === 'denied'}
          empty={!plans.length}
          retainContent={!!plans.length && state !== 'denied'}
          loadingView={
            <div role="status" aria-label={copy('loading')} data-slot="saving-catalogue-skeleton">
              <span className="sr-only">{copy('loading')}</span>
              <div aria-hidden="true" className="grid gap-5 lg:grid-cols-2">
                {[1, 2].map((card) => (
                  <div key={card} className="space-y-4 rounded-xl border bg-card p-5">
                    <div className="flex items-start justify-between gap-4">
                      <Skeleton className="h-5 w-2/3 max-w-52" />
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </div>
                    <Skeleton className="h-4 w-3/4" />
                    <div className="space-y-2 border-t pt-4">
                      <Skeleton className="h-3 w-24" />
                      <Skeleton className="h-6 w-36" />
                    </div>
                    <Skeleton className="h-24 rounded-lg" />
                    <Skeleton className="h-11 w-32" />
                  </div>
                ))}
              </div>
            </div>
          }
          errorView={
            state === 'denied' ? (
              <p role="alert">{copy('catalogueDenied')}</p>
            ) : (
              <div className="space-y-2">
                <p role="alert">{copy('error')}</p>
                <Button variant="outline" onClick={() => setRevision((value) => value + 1)}>
                  {copy('retry')}
                </Button>
              </div>
            )
          }
          emptyView={<p>{copy('empty')}</p>}
        >
          <div className="grid gap-5 lg:grid-cols-2">
            {plans.map((plan) => (
              <Card key={plan.id}>
                <CardContent className="space-y-5 pt-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-semibold">{title(plan)}</h2>
                      {description(plan) && (
                        <p className="mt-1 text-sm text-muted-foreground">{description(plan)}</p>
                      )}
                    </div>
                    <Badge variant={plan.available ? 'success' : 'outline'}>
                      {copy(plan.available ? 'available' : 'unavailable')}
                    </Badge>
                  </div>
                  <dl className="border-t pt-4">
                    <dt className="text-sm text-muted-foreground">{copy('planPrice')}</dt>
                    <dd className="text-lg font-semibold">
                      <bdi>{price(plan.price)}</bdi>
                    </dd>
                  </dl>
                  <section className="space-y-2">
                    <h3 className="font-medium">{copy('equipment')}</h3>
                    <ul className="divide-y rounded-md border px-3">
                      {plan.hardware.map((item) => (
                        <li key={item.id} className="py-3">
                          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                            <span className="font-medium">{title(item)}</span>
                            <bdi>{price(item.price)}</bdi>
                          </div>
                          {description(item) && (
                            <p className="mt-1 text-sm text-muted-foreground">
                              {description(item)}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap gap-2">
                            {item.status !== 'active' && (
                              <Badge variant="outline">{copy('inactive')}</Badge>
                            )}
                            <Badge variant="outline">
                              {item.stock_tracking
                                ? (item.available_count ?? 0) > 0
                                  ? copy('inStock')
                                  : copy('outOfStock')
                                : copy('subjectToConfirmation')}
                            </Badge>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                  {plan.agreement ? (
                    <details className="rounded-md border p-3">
                      <summary className="cursor-pointer font-medium wrap-anywhere pointer-coarse:min-h-11 pointer-coarse:py-2">
                        {copy('agreement')}: <bdi>{plan.agreement.title}</bdi>
                      </summary>
                      <SavingAgreementTerms
                        body={plan.agreement.body}
                        bodyLabel={plan.agreement.title}
                        className="mt-3"
                      />
                    </details>
                  ) : (
                    <p className="text-sm text-muted-foreground">{copy('noAgreement')}</p>
                  )}
                  {state === 'ready' && plan.available && (
                    <Link
                      to="/savings/orders/new"
                      search={{ plan: plan.id }}
                      className="touch-action inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-primary-foreground hover:shadow-md"
                    >
                      {copy('startOrder')}
                    </Link>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </ListPage.Content>
      </ListPage>
    </div>
  );
}
