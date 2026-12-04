import { RecordListSkeleton } from './RecordListSkeleton.js';
import { sendToast, toast } from '../lib/toast-api.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { Alert, AlertDescription, Badge, Button, buttonVariants, PageHeader } from '@barghsa/ui';
import { t } from '@barghsa/i18n/app';
import { lifecycleFormText } from '@barghsa/i18n/profile-lifecycle-forms';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import {
  getProfileContextRevision,
  useProfileContextRevision,
  useWorkspaceActiveProfile,
} from '../lib/profile-context.js';
import { withCsrf } from '../lib/csrf.js';
import { formatRelativeTime } from '../lib/relative-time.js';
import {
  lifecyclePreview,
  lifecycleRequestReceipt,
  lifecycleExportReceipt,
  type LifecycleBlocker,
  type LifecyclePreview,
  type LifecycleType,
} from '../lib/profile-lifecycle-form.js';
import { JobProgress } from './jobs/JobProgress.js';
import { profileName } from './ProfileIdentity.js';
import {
  RecordEditorActions,
  RecordEditorSection,
  recordEditorSurface,
} from './RecordEditorLayout.js';

const closureDestinations: Partial<
  Record<LifecycleBlocker['code'], { href: string; label: Parameters<typeof lifecycleFormText>[0] }>
> = {
  unpaidInvoice: { href: '/invoices', label: 'viewClosureInvoices' },
  walletBalance: { href: '/wallet', label: 'viewClosureWallet' },
  activeContract: { href: '/contracts', label: 'viewClosureContracts' },
};

export function ProfileLifecyclePanel() {
  const actor = useAccountUser(),
    revision = useProfileContextRevision(),
    current = useRef(actor);
  current.current = actor;
  return (
    <LifecyclePanel
      key={String(actor) + ':' + revision}
      authorized={() =>
        !!actor && current.current === actor && getProfileContextRevision() === revision
      }
    />
  );
}
interface Command {
  type: LifecycleType;
  profileId: string;
  body: { type: LifecycleType; idempotencyKey: string; locale: 'fa' | 'en' } | null;
  ticketId: string | null;
  jobId: string | null;
  stage: 'request' | 'export' | 'read';
  warned?: boolean;
}
function LifecyclePanel({ authorized }: { authorized: () => boolean }) {
  const client = useQueryClient();
  const actor = useAccountUser();
  const workspaceProfile = useWorkspaceActiveProfile();
  const revision = useProfileContextRevision();
  const reader = useId();
  const outstandingTitle = useId();
  const supportTitle = useId();
  const readSequence = useRef(0);
  const reads = useRef(new Set<AbortController>());
  const locale = useLocale(),
    numbers = useNumberFormatting(locale);
  const [preview, setPreview] = useState<LifecyclePreview | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'ownerOnly'>('loading');
  const [submitting, setSubmitting] = useState<LifecycleType | null>(null);
  const [submitError, setSubmitError] = useState(false),
    [pending, setPending] = useState(false);
  const command = useRef<Command | null>(null),
    busy = useRef(false),
    alive = useRef(true);
  const commandRequest = useRef<AbortController | null>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const closureLink = useRef<HTMLAnchorElement>(null);
  const focusClosureTicket = useRef<string | null>(null);
  const exportLink = useRef<HTMLAnchorElement>(null);
  const focusExportTicket = useRef<string | null>(null);
  const closureRequest = preview?.requests.find(
    (request) =>
      request.type === 'closure' && request.status !== 'resolved' && request.status !== 'closed'
  );
  const permitted = () => alive.current && authorized();
  function denied(response: Response) {
    if (![401, 403].includes(response.status) || !permitted()) return false;
    command.current = null;
    setPending(false);
    setPreview(null);
    setState('ownerOnly');
    return true;
  }
  async function refresh(signal?: AbortSignal): Promise<LifecyclePreview | null> {
    const controller = new AbortController();
    const attempt = ++readSequence.current;
    const key = queryKeys.tickets.detail(
      { context: 'account', ownerId: actor ?? 'current-session', accountId: actor, revision },
      JSON.stringify([reader, 'lifecycle-preview', attempt])
    );
    const cancel = () => void client.cancelQueries({ queryKey: key, exact: true });
    const abort = () => controller.abort();
    controller.signal.addEventListener('abort', cancel, { once: true });
    signal?.addEventListener('abort', abort, { once: true });
    reads.current.add(controller);
    try {
      if (!permitted() || signal?.aborted) throw new Error('Obsolete preview');
      const { response, raw } = await client.fetchQuery({
        queryKey: key,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal: querySignal }) =>
          readWithDeadline(querySignal, async (transport) => {
            const response = await fetch('/api/tickets/lifecycle-preview', {
              credentials: 'include',
              signal: transport,
            });
            return { response, raw: response.ok ? ((await response.json()) as unknown) : null };
          }),
      });
      if (controller.signal.aborted || readSequence.current !== attempt) return null;
      if (!permitted() || signal?.aborted) return null;
      if (denied(response)) return null;
      if (!response.ok) throw new Error('Preview unavailable');
      const data = lifecyclePreview(raw);
      if (!permitted() || signal?.aborted) return null;
      if (!data || (command.current && data.profileId !== command.current.profileId))
        throw new Error('Invalid preview');
      setPreview(data);
      setState('ready');
      return data;
    } finally {
      controller.signal.removeEventListener('abort', cancel);
      signal?.removeEventListener('abort', abort);
      reads.current.delete(controller);
    }
  }
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    if (!authorized()) setState('ownerOnly');
    else
      void refresh(controller.signal).catch(() => {
        if (!controller.signal.aborted && permitted()) setState('error');
      });
    return () => {
      alive.current = false;
      controller.abort();
      commandRequest.current?.abort();
      for (const read of reads.current) read.abort();
      reads.current.clear();
    };
  }, []);
  useEffect(() => {
    if (submitError && !submitting) retryButton.current?.focus();
  }, [submitError, submitting]);
  useEffect(() => {
    if (submitting || pending || !focusClosureTicket.current) return;
    if (focusClosureTicket.current === closureRequest?.ticketId) closureLink.current?.focus();
    focusClosureTicket.current = null;
  }, [submitting, pending, closureRequest?.ticketId]);
  useEffect(() => {
    if (submitting || pending || !focusExportTicket.current) return;
    exportLink.current?.focus();
    focusExportTicket.current = null;
  }, [submitting, pending]);
  async function run(next?: Command) {
    if (busy.current || !permitted() || (next && (command.current || state !== 'ready'))) return;
    if (next) command.current = next;
    const captured = command.current;
    if (!captured) return;
    const request = new AbortController();
    commandRequest.current = request;
    const post = (path: string, status: number, body?: string) =>
      readWithDeadline(request.signal, async (signal) => {
        const response = await fetch(path, {
          method: 'POST',
          credentials: 'include',
          signal,
          headers:
            body === undefined ? withCsrf() : withCsrf({ 'Content-Type': 'application/json' }),
          ...(body === undefined ? {} : { body }),
        });
        const receipt: unknown = response.status === status ? await response.json() : null;
        return { response, receipt };
      });
    busy.current = true;
    setSubmitting(captured.type);
    setSubmitError(false);
    try {
      if (captured.stage === 'request') {
        const { response, receipt } = await post(
          '/api/tickets/lifecycle-requests',
          201,
          JSON.stringify(captured.body)
        );
        if (!permitted() || denied(response)) return;
        if (response.status !== 201) throw new Error('Request failed');
        if (!lifecycleRequestReceipt(receipt, captured.profileId, captured.type))
          throw new Error('Invalid receipt');
        captured.ticketId = receipt.ticketId;
        captured.stage = captured.type === 'export' ? 'export' : 'read';
      }
      if (captured.stage === 'export') {
        const { response, receipt } = await post(
          `/api/tickets/lifecycle-requests/${captured.ticketId}/export`,
          202
        );
        if (!permitted() || denied(response)) return;
        if (response.status !== 202) throw new Error('Export could not be queued');
        if (!lifecycleExportReceipt(receipt, captured.ticketId!))
          throw new Error('Invalid export receipt');
        captured.jobId = receipt.jobId;
        captured.stage = 'read';
      }
      const data = await refresh(request.signal);
      if (!permitted() || !data) return;
      if (
        !data.requests.some(
          (r) =>
            r.ticketId === captured.ticketId &&
            r.type === captured.type &&
            (!captured.jobId || r.exportJobId === captured.jobId)
        )
      )
        throw new Error('Request not visible');
      command.current = null;
      if (captured.type === 'closure') focusClosureTicket.current = captured.ticketId;
      else focusExportTicket.current = captured.ticketId;
      setPending(false);
      toast.success(confirmationText('recorded', locale));
    } catch {
      if (permitted()) {
        setPending(true);
        setSubmitError(true);
        if (!captured.warned) {
          captured.warned = true;
          sendToast('warning', lifecycleFormText('uncertain', locale));
        }
      }
    } finally {
      commandRequest.current = null;
      busy.current = false;
      if (permitted()) setSubmitting(null);
    }
  }
  function request(type: LifecycleType) {
    if (!preview || command.current || busy.current || !permitted()) return;
    if (type === 'closure' && closureRequest) return;
    void run({
      type,
      profileId: preview.profileId,
      body: { type, idempotencyKey: crypto.randomUUID(), locale },
      ticketId: null,
      jobId: null,
      stage: 'request',
    });
  }
  function startExport(ticketId: string) {
    if (
      !preview ||
      command.current ||
      busy.current ||
      !permitted() ||
      !preview.requests.some(
        (r) => r.ticketId === ticketId && r.type === 'export' && !r.exportJobId
      )
    )
      return;
    void run({
      type: 'export',
      profileId: preview.profileId,
      body: null,
      ticketId,
      jobId: null,
      stage: 'export',
    });
  }
  const blockers = preview?.blockers.filter((blocker) => blocker.count > 0) ?? [];
  const outstanding = blockers.filter((blocker) => blocker.nextStep !== 'staffReview');
  const supportChecks = blockers.filter((blocker) => blocker.nextStep === 'staffReview');
  const clearChecks = preview?.blockers.filter((blocker) => blocker.count === 0) ?? [];
  const blockerCount = (count: number, variant: 'warning' | 'secondary') => (
    <Badge variant={variant} className="tabular-nums">
      <span className="sr-only">
        {t('settings.privacy.blocked', locale).replace('{count}', numbers.number(count))}
      </span>
      <span aria-hidden="true">{numbers.number(count)}</span>
    </Badge>
  );
  return (
    <div
      data-slot="profile-lifecycle"
      className="mx-auto flex max-w-5xl flex-col gap-4 sm:gap-5"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      <PageHeader title={t('settings.privacy.profileRequests', locale)} />
      {state === 'loading' && (
        <RecordListSkeleton
          label={t('settings.privacy.loading', locale)}
          view="card"
          headings={[]}
        />
      )}
      {state === 'error' && (
        <Alert variant="destructive">
          <AlertDescription>{t('settings.privacy.error', locale)}</AlertDescription>
          <Button
            type="button"
            variant="outline"
            disabled={submitting !== null}
            onClick={() => {
              if (busy.current || !permitted()) return;
              busy.current = true;
              setState('loading');
              setSubmitting('closure');
              void refresh()
                .catch(() => {
                  if (permitted()) setState('error');
                })
                .finally(() => {
                  busy.current = false;
                  if (permitted()) setSubmitting(null);
                });
            }}
          >
            {lifecycleFormText('refresh', locale)}
          </Button>
        </Alert>
      )}
      {state === 'ownerOnly' && (
        <Alert>
          <AlertDescription>{t('settings.privacy.ownerOnly', locale)}</AlertDescription>
        </Alert>
      )}
      {state === 'ready' && preview && (
        <>
          <div className="min-w-0 rounded-lg border bg-card px-4 py-3">
            <dl className="min-w-0">
              <dt className="text-xs text-muted-foreground">
                {lifecycleFormText('activeProfile', locale)}
              </dt>
              <dd className="text-sm font-medium [overflow-wrap:anywhere]">
                {workspaceProfile?.id === preview.profileId ? (
                  <bdi>{profileName(workspaceProfile, locale)}</bdi>
                ) : (
                  <bdi dir="ltr">{preview.profileId.slice(-8)}</bdi>
                )}
              </dd>
            </dl>
          </div>
          {pending && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/25 bg-warning-soft px-4 py-3">
              {submitError && (
                <p role="alert" className="text-sm text-destructive">
                  {lifecycleFormText('uncertain', locale)}
                </p>
              )}
              <Button
                ref={retryButton}
                type="button"
                variant="outline"
                loading={submitting !== null}
                onClick={() => void run()}
              >
                {lifecycleFormText('retry', locale)}
              </Button>
            </div>
          )}
          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:grid-rows-[max-content_1fr]">
            <div className={`${recordEditorSurface} md:col-start-1 md:row-start-1`}>
              <RecordEditorSection title={t('settings.privacy.requests', locale)}>
                {preview.requests.length ? (
                  <ul className="grid gap-3">
                    {preview.requests.map((item) => (
                      <li
                        key={item.ticketId}
                        className="min-w-0 space-y-2 rounded-lg border bg-card p-3"
                      >
                        <a
                          ref={
                            item.type === 'export' && item.ticketId === focusExportTicket.current
                              ? exportLink
                              : undefined
                          }
                          className="touch-action flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-sm"
                          href={`/tickets/${encodeURIComponent(item.ticketId)}`}
                        >
                          <span className="grid min-w-0 gap-0.5">
                            <span className="text-sm font-semibold text-primary underline underline-offset-4">
                              {t(`settings.privacy.${item.type}.title`, locale)}
                            </span>
                            <time
                              dateTime={item.createdAt}
                              className="text-xs text-muted-foreground"
                            >
                              {formatRelativeTime(item.createdAt, locale) ||
                                lifecycleFormText('submittedNow', locale)}
                            </time>
                          </span>
                          {(item.type !== 'export' || !item.exportJobId) && (
                            <Badge>{t(`tickets.${item.status}`, locale)}</Badge>
                          )}
                        </a>
                        {item.type === 'export' &&
                          item.exportJobId &&
                          (item.exportExpiresAt &&
                          new Date(item.exportExpiresAt).getTime() <= Date.now() ? (
                            <p className="text-sm text-muted-foreground">
                              {t('settings.privacy.export.expired', locale)}
                            </p>
                          ) : (
                            <JobProgress
                              jobId={item.exportJobId}
                              compact
                              labels={{
                                queued: lifecycleFormText('exportQueued', locale),
                                processing: lifecycleFormText('exportPreparing', locale),
                                completed: lifecycleFormText('exportReady', locale),
                                openResult: lifecycleFormText('downloadExport', locale),
                                unavailableResult: lifecycleFormText('exportUnavailable', locale),
                                estimateUnavailable: lifecycleFormText('exportReturnLater', locale),
                              }}
                            />
                          ))}
                        {item.type === 'export' && !item.exportJobId && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={submitting !== null || pending}
                            loading={
                              submitting === 'export' &&
                              !pending &&
                              command.current?.body === null &&
                              command.current.ticketId === item.ticketId
                            }
                            onClick={() => startExport(item.ticketId)}
                          >
                            {t('settings.privacy.export.prepare', locale)}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {lifecycleFormText('noRequests', locale)}
                  </p>
                )}
              </RecordEditorSection>
            </div>
            <div className={`${recordEditorSurface} md:col-start-1 md:row-start-2`}>
              <div>
                <RecordEditorSection
                  title={t('settings.privacy.export.title', locale)}
                  description={lifecycleFormText('exportNext', locale)}
                >
                  <p className="text-sm text-muted-foreground">
                    {lifecycleFormText('downloadBeforeClosure', locale)}
                  </p>
                </RecordEditorSection>
              </div>
              <RecordEditorActions>
                <Button
                  type="button"
                  disabled={submitting !== null || pending}
                  loading={submitting === 'export' && !pending && !!command.current?.body}
                  onClick={() => request('export')}
                >
                  <ArrowDownToLine aria-hidden="true" />
                  {t('settings.privacy.export.action', locale)}
                </Button>
              </RecordEditorActions>
            </div>
            <div className={`${recordEditorSurface} md:col-start-2 md:row-span-2 md:row-start-1`}>
              <div>
                <RecordEditorSection
                  title={t('settings.privacy.closure.title', locale)}
                  description={lifecycleFormText('closureNext', locale)}
                >
                  {closureRequest && (
                    <p className="text-sm text-muted-foreground">
                      {lifecycleFormText('closureSubmitted', locale)}
                    </p>
                  )}
                  {outstanding.length > 0 ? (
                    <section aria-labelledby={outstandingTitle} className="space-y-2">
                      <h3
                        id={outstandingTitle}
                        className="flex items-center gap-2 text-sm font-semibold"
                      >
                        <TriangleAlert
                          aria-hidden="true"
                          className="size-4 shrink-0 text-warning"
                        />
                        {lifecycleFormText('outstandingClosureItems', locale)}
                      </h3>
                      {!closureRequest && (
                        <p className="text-sm text-muted-foreground">
                          {t('settings.privacy.closure.description', locale)}
                        </p>
                      )}
                      <ul className="divide-y rounded-lg border px-3">
                        {outstanding.map((blocker) => {
                          const destination = closureDestinations[blocker.code];
                          return (
                            <li key={blocker.code} className="space-y-1 py-2.5 text-sm">
                              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                                <strong className="font-semibold">
                                  {t(`settings.privacy.blocker.${blocker.code}`, locale)}
                                </strong>
                                {blockerCount(blocker.count, 'warning')}
                              </div>
                              <p>{t(`settings.privacy.step.${blocker.nextStep}`, locale)}</p>
                              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                                <p className="text-xs text-muted-foreground">
                                  {t(`settings.privacy.owner.${blocker.owner}`, locale)}
                                </p>
                                {destination && (
                                  <a
                                    href={destination.href}
                                    className="touch-action inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                                  >
                                    {lifecycleFormText(destination.label, locale)}
                                    <ArrowUpRight
                                      className="size-3.5 shrink-0 rtl:-scale-x-100"
                                      aria-hidden="true"
                                    />
                                  </a>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ) : (
                    <p className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
                      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
                      {lifecycleFormText('noClosureItems', locale)}
                    </p>
                  )}
                  {supportChecks.length > 0 && (
                    <section
                      aria-labelledby={supportTitle}
                      className="space-y-2 rounded-lg border bg-muted/25 px-3 py-2.5"
                    >
                      <h3
                        id={supportTitle}
                        className="flex items-center gap-2 text-sm font-semibold"
                      >
                        <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        {lifecycleFormText('supportClosureChecks', locale)}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {t('settings.privacy.step.staffReview', locale)}
                      </p>
                      <ul className="divide-y border-t text-sm">
                        {supportChecks.map((check) => (
                          <li
                            key={check.code}
                            className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 py-2 last:pb-0"
                          >
                            <span>{t(`settings.privacy.blocker.${check.code}`, locale)}</span>
                            {(check.code !== 'securityReview' || check.count !== 1) &&
                              blockerCount(check.count, 'secondary')}
                            <span className="basis-full text-xs text-muted-foreground">
                              {t(`settings.privacy.owner.${check.owner}`, locale)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {clearChecks.length > 0 && (
                    <details className="text-sm">
                      <summary className="min-h-11 cursor-pointer rounded-md px-2 py-2.5 font-medium hover:bg-muted/45">
                        {lifecycleFormText('clearChecks', locale).replace(
                          '{count}',
                          numbers.number(clearChecks.length)
                        )}
                      </summary>
                      <ul className="divide-y border-t px-2">
                        {clearChecks.map((blocker) => (
                          <li key={blocker.code} className="py-2 text-muted-foreground">
                            {t(`settings.privacy.blocker.${blocker.code}`, locale)}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </RecordEditorSection>
              </div>
              <RecordEditorActions
                secondary={
                  closureRequest && <Badge>{t(`tickets.${closureRequest.status}`, locale)}</Badge>
                }
              >
                {closureRequest ? (
                  <a
                    ref={closureLink}
                    href={`/tickets/${encodeURIComponent(closureRequest.ticketId)}`}
                    className={buttonVariants({
                      variant: 'outline',
                      className: 'h-auto min-h-11 whitespace-normal',
                    })}
                  >
                    {lifecycleFormText('openClosureRequest', locale)}
                  </a>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting !== null || pending}
                    loading={submitting === 'closure' && !pending}
                    onClick={() => request('closure')}
                  >
                    {t('settings.privacy.closure.action', locale)}
                  </Button>
                )}
              </RecordEditorActions>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
