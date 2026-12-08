import { confirmationText } from '@barghsa/i18n/confirmation';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { RefreshCw } from 'lucide-react';
import { LoadingStatus, Button, Textarea } from '@barghsa/ui';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@barghsa/ui/form';
import { ErrorCodes } from '@barghsa/shared/errors';
import { tSaving } from '@barghsa/i18n/saving';
import { t } from '@barghsa/i18n/app';
import { tOrderComments } from '@barghsa/i18n/order-comments';
import type { TeamAction } from './TeamActionDialog.js';
import { MessageAudience } from './MessageAudience.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { RecordCharacterCount } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { readAsyncResponse } from '../hooks/useAsyncData.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import {
  commentUuid,
  orderCommentBodyLimit,
  parseCommentPage,
  prependCommentPage,
  matchedCommentReceipt,
  publicCommentError,
  definitiveCommentRejection,
  type CommentDraft,
  type CommentKind,
  type OrderComment,
} from '../lib/order-comment-form.js';
import { readWithDeadline, ServerQueryError } from '../lib/server-query-client.js';
import { announceReadRetry } from '../lib/read-retry-feedback.js';

interface CommentProps {
  orderId: string;
  profileId: string;
  sourceVersion?: string | null | undefined;
  staff?: boolean;
  formatTimestamp: (value: string) => string;
}
interface CapturedComment {
  action: TeamAction;
  body: string;
  visibility: string;
  generation: number;
  attempted: boolean;
  uncertain: boolean;
  rejected: boolean;
}
const emptyDraft: CommentDraft = { body: '', visibility: '' };
type Audience = 'public' | 'internal';
const TeamActionDialog = lazy(() =>
  import('./TeamActionDialog.js').then((module) => ({ default: module.TeamActionDialog }))
);
function OrderComments(props: CommentProps & { kind: CommentKind }) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const locale = useLocale();
  const scope = JSON.stringify([
    actor,
    props.profileId,
    props.orderId,
    props.kind,
    !!props.staff,
    props.sourceVersion,
    profileRevision,
  ]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  if (!actor || !commentUuid(props.profileId) || !commentUuid(props.orderId))
    return <p role="alert">{tOrderComments('forbidden', locale)}</p>;
  return (
    <CommentWorkspace
      key={scope}
      {...props}
      actor={actor}
      scope={scope}
      currentScope={currentScope}
    />
  );
}
function CommentWorkspace({
  orderId,
  staff = false,
  kind,
  formatTimestamp,
  actor,
  scope,
  currentScope,
}: CommentProps & {
  kind: CommentKind;
  actor: string;
  scope: string;
  currentScope: RefObject<string>;
}) {
  const client = useQueryClient();
  const reader = useId();
  const profileRevision = useProfileContextRevision();
  const querySequence = useRef(0);
  const locale = useLocale();
  const electricityCopy = (key: string) => t(`electricity.comments.${key}`, locale);
  const copy = (key: string) => (kind === 'saving' ? tSaving(key, locale) : electricityCopy(key));
  const formCopy = (key: string) => tOrderComments(key, locale);
  const staffVisibility = kind === 'electricity' && staff;
  const fixedAudience = staff && !staffVisibility;
  const base = `${staff ? '/api/staff' : '/api'}/${kind}/orders/${encodeURIComponent(orderId)}/comments`;
  const mounted = useRef(false);
  const generation = useRef(0);
  const readGeneration = useRef(0);
  const readAbort = useRef<AbortController | null>(null);
  const reading = useRef(false);
  const preparing = useRef(false);
  const pending = useRef(false);
  const denied = useRef(false);
  const captured = useRef<CapturedComment | null>(null);
  const inactiveBodies = useRef<Record<Audience, string>>({ public: '', internal: '' });
  const acceptedComments = useRef<OrderComment[]>([]);
  const [comments, setComments] = useState<OrderComment[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'load' | 'network' | 'forbidden' | 'missing' | null>(null);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const history = useRef<HTMLOListElement>(null);
  const previousLast = useRef<string | undefined>(undefined);
  const firstId = comments[0]?.id;
  const lastId = comments.at(-1)?.id;
  useLayoutEffect(() => {
    const list = history.current;
    if (list) list.scrollTop = lastId === previousLast.current ? 0 : list.scrollHeight;
    previousLast.current = lastId;
  }, [firstId, lastId]);
  const messages = { body: formCopy('bodyInvalid'), visibility: formCopy('visibilityInvalid') };
  const form: ReturnType<typeof useZodForm<CommentDraft>> = useZodForm<CommentDraft>(
    async () => {
      const raw = JSON.stringify(form.getValues());
      const version = generation.current;
      const schemas = await import('../lib/order-comment-form-schemas.js');
      return currentScope.current === scope &&
        version === generation.current &&
        raw === JSON.stringify(form.getValues())
        ? schemas.commentFormSchema(staffVisibility, messages)
        : schemas.inactiveCommentSchema;
    },
    { defaultValues: emptyDraft, validationUnavailableMessage: formCopy('validationUnavailable') }
  );
  const audience = staffVisibility ? form.watch('visibility') : 'public';
  const otherAudience = audience === 'internal' ? 'public' : 'internal';
  const bodyGuidance = formCopy(
    audience === 'internal'
      ? 'staffInternalPrompt'
      : audience === 'public'
        ? `${kind}${staff ? 'StaffPrompt' : 'CustomerPrompt'}`
        : 'bodyPrompt'
  );
  const applyFields = useActionFieldErrors(
    form,
    staffVisibility ? messages : { body: messages.body },
    copy('commentError')
  );
  const active = () => mounted.current && currentScope.current === scope;
  const locked = () =>
    preparing.current || pending.current || !!captured.current || form.isSubmissionPending();
  function selectAudience(next: Audience) {
    const previous = form.getValues('visibility');
    if (locked() || previous === next) return;
    if (previous === 'public' || previous === 'internal') {
      inactiveBodies.current[previous] = form.getValues('body');
      form.setValue('body', inactiveBodies.current[next]);
      inactiveBodies.current[next] = '';
      form.clearErrors('body');
    }
    form.setValue('visibility', next);
    form.clearErrors('visibility');
  }
  function resetMessage() {
    if (locked()) return;
    form.setValue('body', '');
    form.clearErrors('body');
    form.setFocus('body');
  }
  function release() {
    ++generation.current;
    captured.current = null;
    preparing.current = false;
    pending.current = false;
    setBusy(false);
    setAction(null);
    setUncertain(false);
  }
  function withdraw(reason: 'forbidden' | 'missing') {
    ++readGeneration.current;
    readAbort.current?.abort();
    reading.current = false;
    denied.current = reason === 'forbidden';
    release();
    acceptedComments.current = [];
    setComments([]);
    setBefore(null);
    inactiveBodies.current = { public: '', internal: '' };
    form.reset(emptyDraft);
    setLoading(false);
    setError(reason);
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      ++generation.current;
      ++readGeneration.current;
      readAbort.current?.abort();
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    readAbort.current = controller;
    const request = ++readGeneration.current;
    reading.current = true;
    setLoading(true);
    setError(null);
    const fresh = () =>
      active() && !controller.signal.aborted && request === readGeneration.current;
    const key = queryKeys.orders.list(
      {
        context: staff ? 'staff' : 'customer',
        ownerId: orderId,
        accountId: actor,
        revision: profileRevision,
      },
      new URLSearchParams({ base, scope, before: cursor ?? '' }),
      ++querySequence.current
    );
    const queryKey = [...key, reader, 'comments'] as const;
    const cancel = () => void client.cancelQueries({ queryKey, exact: true });
    controller.signal.addEventListener('abort', cancel, { once: true });
    void client
      .fetchQuery({
        queryKey,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal: querySignal }) =>
          readWithDeadline(querySignal, async (signal) => {
            const response = await readAsyncResponse(
              cursor ? `${base}?before=${encodeURIComponent(cursor)}` : base,
              signal
            );
            return {
              ok: response.ok,
              status: response.status,
              data: response.ok ? ((await response.json()) as unknown) : null,
            };
          }),
      })
      .then(async (response) => {
        if (!fresh()) return;
        if ([401, 403].includes(response.status)) {
          withdraw('forbidden');
          return;
        }
        if (response.status === 404) {
          withdraw('missing');
          return;
        }
        if (!response.ok) throw new Error('comments');
        const value: unknown = response.data;
        if (!fresh()) return;
        const page = parseCommentPage(value, kind, orderId, staff);
        if (!page) throw new Error('comments');
        const rows = cursor
          ? prependCommentPage(page.comments, acceptedComments.current)
          : page.comments;
        if (!rows) throw new Error('comments');
        denied.current = false;
        acceptedComments.current = rows;
        setComments(rows);
        setBefore(page.nextBefore);
      })
      .catch((reason: unknown) => {
        if (fresh())
          setError(reason instanceof ServerQueryError && reason.status === 0 ? 'network' : 'load');
      })
      .finally(() => {
        if (fresh()) {
          reading.current = false;
          setLoading(false);
        }
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
    };
  }, [base, cursor, revision, scope, client, actor, orderId, staff, profileRevision, reader]);
  function retryPage() {
    if (error === 'network') announceReadRetry(locale);
    setRevision((value) => value + 1);
  }
  function reload() {
    if (!active() || locked() || reading.current || denied.current) return;
    if (error !== 'load' && error !== 'network') setCursor(null);
    retryPage();
  }
  function live(command: CapturedComment, ownedAction: TeamAction) {
    return (
      active() &&
      !denied.current &&
      captured.current === command &&
      command.action === ownedAction &&
      command.generation === generation.current
    );
  }
  function unconfirmed(command: CapturedComment, ownedAction: TeamAction) {
    if (!live(command, ownedAction)) return;
    command.uncertain = true;
    pending.current = false;
    setUncertain(true);
    setAction(null);
  }
  function close(command: CapturedComment, ownedAction: TeamAction) {
    if (!live(command, ownedAction) || pending.current) return;
    if (command.uncertain || (command.attempted && !command.rejected))
      unconfirmed(command, ownedAction);
    else release();
  }
  function decorate(command: CapturedComment, ownedAction: TeamAction) {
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
          if (!live(command, ownedAction)) return copy('commentError');
          if (publicCommentError(value)?.code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
            withdraw('missing');
            return formCopy('missing');
          }
          const rejection = definitiveCommentRejection(value);
          if (rejection) {
            command.rejected = true;
            if (
              !command.uncertain &&
              rejection.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              Array.isArray(rejection.fields) &&
              applyFields(rejection.fields)
            ) {
              pending.current = false;
              close(command, ownedAction);
            }
          }
          return copy(code.startsWith('CONFLICT:') ? 'staffConflict' : 'commentError');
        },
      ])
    );
  }
  function reviewMessage() {
    if (!active() || locked() || reading.current || loading || error || denied.current) return;
    preparing.current = true;
    setBusy(true);
    const version = ++generation.current;
    const raw = JSON.stringify(form.getValues());
    const fresh = () =>
      active() && version === generation.current && raw === JSON.stringify(form.getValues());
    void form
      .handleSubmit((draft) => {
        if (!fresh() || JSON.stringify(draft) !== raw) return;
        const command: CapturedComment = {
          generation: version,
          body: draft.body.trim(),
          visibility: draft.visibility,
          attempted: false,
          uncertain: false,
          rejected: false,
          action: {
            title: formCopy('reviewMessage'),
            description: copy('confirmComment'),
            confirmLabel:
              staffVisibility && draft.visibility === 'internal'
                ? formCopy('postInternalNote')
                : electricityCopy('sendComment'),
            path: base,
            method: 'POST',
            successStatus: 200,
            body: {
              idempotencyKey: crypto.randomUUID(),
              body: draft.body.trim(),
              ...(staffVisibility ? { visibility: draft.visibility } : {}),
            },
            conflictMessage: copy('staffConflict'),
            forbiddenMessage: copy('staffForbidden'),
          },
        };
        captured.current = command;
        decorate(command, command.action);
        setAction(command.action);
      })()
      .finally(() => {
        if (active() && generation.current === version) {
          preparing.current = false;
          setBusy(false);
        }
      });
  }
  function retryCaptured() {
    const command = captured.current;
    if (
      !active() ||
      !command ||
      !live(command, command.action) ||
      !command.uncertain ||
      pending.current ||
      action
    )
      return;
    const retry = { ...command.action };
    command.action = retry;
    decorate(command, retry);
    setAction(retry);
  }
  const command = captured.current;
  const frozen = !!command || pending.current || uncertain;
  return (
    <section
      className="min-w-0 space-y-3"
      aria-label={copy('comments')}
      data-testid="order-comments"
    >
      <RecordDraftGuard
        dirty={() =>
          Boolean(
            form.getValues('body') ||
            inactiveBodies.current.public ||
            inactiveBodies.current.internal
          )
        }
        saving={() => pending.current}
        locale={locale}
      />
      <header className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{copy('comments')}</h2>
        {error !== 'forbidden' && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="order-comment-reload"
            aria-label={formCopy('retryLoad')}
            title={formCopy('retryLoad')}
            disabled={loading || locked()}
            onClick={reload}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        )}
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 px-3 py-2 text-sm text-destructive"
        >
          {error === 'load' || error === 'network' ? copy('commentError') : formCopy(error)}
        </p>
      )}
      {loading && <LoadingStatus>{copy('staffLoading')}</LoadingStatus>}
      {uncertain && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-sm"
        >
          <p>{formCopy('uncertain')}</p>
          <Button
            type="button"
            variant="outline"
            data-testid="order-comment-retry"
            disabled={pending.current || !!action}
            onClick={retryCaptured}
          >
            {formCopy('retryCaptured')}
          </Button>
        </div>
      )}
      {error !== 'forbidden' && error !== 'missing' && (
        <Form {...form}>
          <form
            noValidate
            data-testid="order-comment-form"
            className={recordEditorFormSurface}
            onFocus={keepRecordFieldVisible}
            onSubmit={(event) => {
              event.preventDefault();
              reviewMessage();
            }}
          >
            {(fixedAudience || staffVisibility) && (
              <div className="border-b bg-muted/25 px-4 py-3 sm:px-6">
                {fixedAudience && (
                  <p id="saving-comment-audience" className="text-sm text-muted-foreground">
                    {formCopy('staffPublicVisibility')}
                  </p>
                )}
                {staffVisibility && (
                  <FormField
                    control={form.control}
                    name="visibility"
                    render={({ field }) => (
                      <FormItem id="electricity-comment-visibility">
                        <FormControl>
                          <MessageAudience
                            {...field}
                            onChange={selectAudience}
                            required
                            disabled={frozen}
                            legend={copy('visibility')}
                            publicLabel={copy('public')}
                            internalLabel={copy('internal')}
                            showLegend
                          />
                        </FormControl>
                        <FormDescription className="text-xs" aria-live="polite">
                          {formCopy(
                            audience === 'public' ? 'staffPublicVisibility' : 'visibilityHelp'
                          )}
                        </FormDescription>
                        <FormMessage className="text-xs" />
                        {inactiveBodies.current[otherAudience] && (
                          <p role="status" className="text-xs text-muted-foreground">
                            {formCopy('otherDraft').replace('{audience}', copy(otherAudience))}
                          </p>
                        )}
                      </FormItem>
                    )}
                  />
                )}
              </div>
            )}
            <FormField
              control={form.control}
              name="body"
              render={({ field }) => (
                <>
                  <FormItem
                    id={`${kind}-comment-${staff ? 'staff' : 'customer'}`}
                    className="px-4 py-3 sm:px-6"
                  >
                    <FormLabel>{copy('writeComment')}</FormLabel>
                    <FormControl>
                      <Textarea
                        {...field}
                        aria-required="true"
                        aria-describedby={fixedAudience ? 'saving-comment-audience' : undefined}
                        disabled={frozen}
                        dir="auto"
                        rows={2}
                        className="max-h-40 min-h-14 resize-none overflow-y-auto bg-background"
                      />
                    </FormControl>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <FormDescription className="min-w-0 grow basis-36 text-xs">
                        {bodyGuidance} <span className="sr-only">{formCopy('bodyHelp')}</span>
                      </FormDescription>
                      {field.value.trim().length > 0 && (
                        <RecordCharacterCount
                          length={field.value.trim().length}
                          maxLength={orderCommentBodyLimit}
                          locale={locale}
                        />
                      )}
                    </div>
                    <FormMessage className="text-xs" />
                    {form.formState.errors.root?.validation && (
                      <p role="alert">{formCopy('validationUnavailable')}</p>
                    )}
                  </FormItem>
                  <StickyRecordEditorActions>
                    {busy && (
                      <p role="status" className="me-auto text-xs text-muted-foreground">
                        {formCopy('checking')}
                      </p>
                    )}
                    {field.value && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={frozen || busy}
                        onClick={resetMessage}
                      >
                        {formCopy('resetChanges')}
                      </Button>
                    )}
                    <Button
                      type="submit"
                      disabled={loading || !!error || frozen || busy}
                      aria-busy={busy || undefined}
                    >
                      {busy && (
                        <span
                          aria-hidden="true"
                          className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                        />
                      )}
                      {formCopy('reviewMessage')}
                    </Button>
                  </StickyRecordEditorActions>
                </>
              )}
            />
          </form>
        </Form>
      )}
      {comments.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h3 className="text-sm font-medium">{formCopy('history')}</h3>
            {before && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loading || locked()}
                onClick={() => {
                  if (active() && !locked() && !reading.current) {
                    if (cursor === before) retryPage();
                    else setCursor(before);
                  }
                }}
              >
                {copy('olderComments')}
              </Button>
            )}
          </div>
          <ol
            ref={history}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll message history.
            tabIndex={0}
            aria-label={formCopy('history')}
            className="max-h-64 divide-y overflow-y-auto rounded-lg border sm:max-h-80"
          >
            {comments.map((comment) => (
              <li key={comment.id} className="space-y-1 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong>
                      {comment.authorName} · {copy(comment.authorRole)}
                    </strong>
                    {kind === 'electricity' && comment.visibility === 'internal' && (
                      <span className="rounded bg-muted px-1.5 text-muted-foreground">
                        {copy('internal')}
                      </span>
                    )}
                  </div>
                  <time dateTime={comment.createdAt} className="text-muted-foreground">
                    {formatTimestamp(comment.createdAt)}
                  </time>
                </div>
                <p className="whitespace-pre-wrap wrap-anywhere text-sm">{comment.body}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
      {!loading && !error && !comments.length && (
        <p className="text-sm text-muted-foreground">{copy('noComments')}</p>
      )}
      {action && command && live(command, action) && (
        <Suspense fallback={<LoadingStatus>{formCopy('checking')}</LoadingStatus>}>
          <TeamActionDialog
            action={action}
            focusSummary
            summary={
              <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
                <div
                  data-testid="order-message-audience"
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-b bg-muted/45 px-3 py-2.5 text-sm"
                >
                  <span className="text-muted-foreground">{electricityCopy('visibility')}</span>
                  <strong className="font-semibold">
                    {electricityCopy(
                      staffVisibility && command.visibility === 'internal' ? 'internal' : 'public'
                    )}
                  </strong>
                </div>
                <div
                  role="region"
                  aria-label={copy('writeComment')}
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to review long messages.
                  tabIndex={0}
                  dir="auto"
                  className="max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {command.body}
                </div>
              </div>
            }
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
                ++readGeneration.current;
                readAbort.current?.abort();
                reading.current = false;
                setLoading(false);
                command.attempted = true;
              }
            }}
            onSuccess={async (value) => {
              if (!live(command, action)) return;
              if (
                !matchedCommentReceipt(value, {
                  kind,
                  orderId,
                  actor,
                  staff,
                  body: command.body,
                  visibility: command.visibility,
                })
              ) {
                unconfirmed(command, action);
                return;
              }
              release();
              const other = command.visibility === 'internal' ? 'public' : 'internal';
              form.reset(
                inactiveBodies.current[other]
                  ? { ...emptyDraft, visibility: command.visibility }
                  : emptyDraft
              );
              setCursor(null);
              setRevision((value) => value + 1);
              return confirmationText('recorded', locale);
            }}
          />
        </Suspense>
      )}
    </section>
  );
}
export function SavingOrderComments(props: CommentProps) {
  return <OrderComments {...props} kind="saving" />;
}
export function ElectricityOrderComments(props: CommentProps) {
  return <OrderComments {...props} kind="electricity" />;
}
