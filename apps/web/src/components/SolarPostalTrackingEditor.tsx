import { RefreshCw } from 'lucide-react';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { SolarUpdateTextCount } from './SolarUpdateTextCount.js';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type AriaAttributes,
  type ComponentProps,
  type FormEvent,
} from 'react';
import {
  Alert,
  AlertDescription,
  Button,
  DatePicker,
  Input,
  Textarea,
  datePickerCalendarDate,
} from '@barghsa/ui';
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
import { tSolar } from '@barghsa/i18n/solar';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { withCsrf } from '../lib/csrf.js';
import { postalCalendarDate, postalDateInput } from '../lib/solar-postal-tracking.js';
import {
  confirmedSolarTracking,
  definitiveSolarTrackingRejection,
  emptySolarTracking,
  solarTrackingCommand,
  solarTrackingDraft,
  solarTrackingReview,
  solarTrackingSnapshot,
  type SolarTrackingCommand,
  type SolarTrackingDraft,
  type SolarTrackingReview,
  type SolarTrackingSnapshot,
} from '../lib/solar-tracking-form.js';
import { SolarPostalTrackingSummary } from './SolarPostalTrackingSummary.js';
import { RecordChangeReview } from './RecordChangeReview.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';
import { readWithDeadline } from '../lib/server-query-client.js';

import { RecordEditorSection, recordEditorField, recordEditorGrid } from './RecordEditorLayout.js';

function TrackingDateControl({
  id,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<typeof DatePicker> & Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby'>) {
  return (
    <DatePicker
      {...props}
      {...(id ? { id } : {})}
      triggerProps={{
        ...props.triggerProps,
        'aria-invalid': invalid,
        'aria-describedby': describedBy,
      }}
    />
  );
}
interface Proposal {
  review: SolarTrackingReview;
  action: TeamAction;
  snapshot: SolarTrackingSnapshot;
  body: SolarTrackingCommand;
  generation: number;
  attempted: boolean;
  settled: boolean;
  unconfirmed: boolean;
}

function ShipmentReference({
  parcel,
  locale,
}: {
  parcel: Pick<SolarTrackingSnapshot, 'courier' | 'trackingNumber' | 'sendDate'>;
  locale: ReturnType<typeof useLocale>;
}) {
  const copy = (key: string) => tSolar(key, locale);
  const missing = copy('postalNotRecorded');
  return (
    <dl
      data-slot="postal-shipment-reference"
      className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5 text-sm sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]"
    >
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <dt className="text-xs text-muted-foreground">{copy('postalTracking')}</dt>
        <dd className="font-medium wrap-anywhere">
          <bdi>{parcel.trackingNumber ?? missing}</bdi>
        </dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{copy('postalCourier')}</dt>
        <dd className="font-medium wrap-anywhere" dir="auto">
          {parcel.courier ?? missing}
        </dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{copy('postalSendDate')}</dt>
        <dd className="font-medium tabular-nums">
          {postalCalendarDate(parcel.sendDate, locale) ?? missing}
        </dd>
      </div>
    </dl>
  );
}

function TrackingReview({
  review,
  locale,
}: {
  review: SolarTrackingReview;
  locale: ReturnType<typeof useLocale>;
}) {
  const copy = (key: string) => tSolar(key, locale);
  const data = review.data;
  const missing = copy('postalNotRecorded');
  const estimateText = (date: string | null) =>
    postalCalendarDate(date, locale) ?? copy('postalNoEstimate');
  return (
    <div className="min-w-0 space-y-3">
      <div className="rounded-lg bg-muted/45 px-3 py-2.5">
        <ShipmentReference parcel={data} locale={locale} />
      </div>
      <RecordChangeReview
        copy={{
          saved: copy('postalTrackingSavedValue'),
          proposed: copy('postalTrackingProposedValue'),
        }}
        rows={[
          {
            label: copy('postalArrivalEstimate'),
            saved: estimateText(data.previousEstimatedArrivalDate),
            proposed: estimateText(data.estimatedArrivalDate),
          },
          {
            label: copy('postalTrackingUrl'),
            saved: data.previousTrackingUrl ?? missing,
            proposed: data.trackingUrl ?? missing,
          },
          {
            label: copy('postalTrackingNote'),
            saved: data.previousNote ?? missing,
            proposed: data.note ?? missing,
          },
        ]}
      />
    </div>
  );
}

export function SolarPostalTrackingEditor(
  props: Parameters<typeof OwnedSolarPostalTrackingEditor>[0]
) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  return (
    <OwnedSolarPostalTrackingEditor key={JSON.stringify([actor, profileRevision])} {...props} />
  );
}
function OwnedSolarPostalTrackingEditor({
  requestId,
  onSaved,
  onDenied,
  standalone,
  editorPage = false,
}: {
  requestId: string;
  onSaved: () => void;
  onDenied: () => void;
  standalone?: boolean;
  editorPage?: boolean;
}) {
  const client = useQueryClient();
  const reader = useId();
  const profileRevision = useProfileContextRevision();
  const readSequence = useRef(0);
  const locale = useLocale();
  const time = useAccountTime(locale);
  const actor = useAccountUser();
  const copy = (key: string) => tSolar(key, locale);
  const scopeKey = JSON.stringify([actor, requestId]);
  const scope = useRef(scopeKey);
  const generation = useRef(0);
  const previewAbort = useRef<AbortController | null>(null);
  if (scope.current !== scopeKey) {
    scope.current = scopeKey;
    ++generation.current;
  }
  const callbacks = useRef({ onSaved, onDenied });
  callbacks.current = { onSaved, onDenied };
  const [detail, setDetail] = useState<SolarTrackingSnapshot | null>(null);
  const [acceptedScope, setAcceptedScope] = useState<string | null>(null);
  const shownDetail = acceptedScope === scopeKey ? detail : null;
  const detailRef = useRef(detail);
  detailRef.current = shownDetail;
  const profile = useRef<string | null>(null);
  const messages = {
    estimatedArrivalDate: copy('postalArrivalInvalid'),
    trackingUrl: copy('postalTrackingUrlInvalid'),
    note: copy('postalTrackingNoteInvalid'),
  };
  const form = useZodForm<SolarTrackingDraft>(
    async () => {
      const capturedGeneration = generation.current;
      const sendDate = detailRef.current?.sendDate ?? null;
      const schemas = await import('../lib/solar-tracking-form-schemas.js');
      return capturedGeneration === generation.current
        ? schemas.solarTrackingSchema(messages, sendDate)
        : schemas.inactiveSolarTrackingSchema;
    },
    {
      defaultValues: emptySolarTracking,
      validationUnavailableMessage: copy('progressValidationUnavailable'),
    }
  );
  const fieldErrors = useActionFieldErrors(form, messages, copy('postalTrackingSaveError'));
  const dirty = useRef(false);
  dirty.current = form.formState.isDirty;
  const [error, setError] = useState<'load' | 'save' | null>(null);
  const [revision, setRevision] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const [commandPending, setCommandPending] = useState(false);
  const commandPendingRef = useRef(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const proposalRef = useRef<Proposal | null>(null);
  const recovering = useRef<Proposal | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const path = `/api/admin/solar/requests/${encodeURIComponent(requestId)}/postal/tracking`;
  function closeProposal() {
    const current = proposalRef.current;
    if (
      current &&
      current.generation === generation.current &&
      current.attempted &&
      (!current.settled || current.unconfirmed)
    ) {
      recovering.current = current;
      setUnconfirmed(true);
    }
    proposalRef.current = null;
    setProposal(null);
    commandPendingRef.current = false;
    setCommandPending(false);
  }
  function deny() {
    ++generation.current;
    previewAbort.current?.abort();
    detailRef.current = null;
    setDetail(null);
    setAcceptedScope(null);
    recovering.current = null;
    setUnconfirmed(false);
    closeProposal();
    dirty.current = false;
    form.reset(emptySolarTracking);
    setError('load');
    callbacks.current.onDenied();
  }
  useEffect(() => {
    profile.current = null;
    detailRef.current = null;
    setDetail(null);
    setAcceptedScope(null);
    recovering.current = null;
    setUnconfirmed(false);
    closeProposal();
    dirty.current = false;
    form.reset(emptySolarTracking);
    setError(null);
    preparingRef.current = false;
    setPreparing(false);
    return () => {
      ++generation.current;
      previewAbort.current?.abort();
    };
  }, [scopeKey]);
  useEffect(() => {
    const controller = new AbortController();
    const token = generation.current;
    const recoveryAtRead = commandPendingRef.current ? null : recovering.current;
    detailRef.current = null;
    setDetail(null);
    setError(null);
    const key = queryKeys.solar.detail(
      { context: 'staff', ownerId: requestId, accountId: actor, revision: profileRevision },
      JSON.stringify([requestId, 'postal-tracking', reader, ++readSequence.current])
    );
    const cancel = () => void client.cancelQueries({ queryKey: key, exact: true });
    controller.signal.addEventListener('abort', cancel, { once: true });
    void client
      .fetchQuery({
        queryKey: key,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal: querySignal }) =>
          readWithDeadline(querySignal, async (signal) => {
            const response = await fetch(path, { credentials: 'include', signal });
            return {
              ok: response.ok,
              status: response.status,
              data: response.ok ? ((await response.json()) as unknown) : null,
            };
          }),
      })
      .then(async (response) => {
        if (controller.signal.aborted || token !== generation.current) return null;
        if ([401, 403, 404].includes(response.status)) {
          deny();
          return null;
        }
        if (!response.ok) throw new Error('tracking');
        const value: unknown = response.data;
        if (controller.signal.aborted || token !== generation.current) return null;
        if (
          !solarTrackingSnapshot(value) ||
          value.requestId !== requestId ||
          typeof value.canEdit !== 'boolean'
        )
          throw new Error('tracking');
        return value;
      })
      .then((value) => {
        if (controller.signal.aborted || token !== generation.current || !value) return;
        if (profile.current && profile.current !== value.profileId) {
          ++generation.current;
          recovering.current = null;
          setUnconfirmed(false);
          dirty.current = false;
        }
        profile.current = value.profileId;
        detailRef.current = value;
        setAcceptedScope(scopeKey);
        setDetail(value);
        if (
          recoveryAtRead &&
          recoveryAtRead === recovering.current &&
          !commandPendingRef.current &&
          confirmedSolarTracking(value, recoveryAtRead.snapshot, recoveryAtRead.body)
        ) {
          recovering.current = null;
          setUnconfirmed(false);
          dirty.current = false;
          form.reset(solarTrackingDraft(value));
          callbacks.current.onSaved();
        } else if (!recovering.current) {
          form.reset(
            solarTrackingDraft(value),
            dirty.current ? { keepValues: true, keepErrors: true, keepTouched: true } : undefined
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && token === generation.current) {
          detailRef.current = null;
          setDetail(null);
          setError('load');
        }
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
    };
  }, [path, scopeKey, revision, client, profileRevision, reader]);
  function reload() {
    if (commandPendingRef.current) return;
    closeProposal();
    ++generation.current;
    previewAbort.current?.abort();
    preparingRef.current = false;
    setPreparing(false);
    detailRef.current = null;
    setDetail(null);
    setRevision((value) => value + 1);
  }
  async function review(event: FormEvent) {
    event.preventDefault();
    const captured = detailRef.current;
    if (
      !captured?.canEdit ||
      preparingRef.current ||
      commandPendingRef.current ||
      proposalRef.current ||
      recovering.current ||
      form.isSubmissionPending()
    )
      return;
    const token = generation.current;
    const raw = { ...form.getValues() };
    preparingRef.current = true;
    setPreparing(true);
    setError(null);
    const previewController = new AbortController();
    previewAbort.current = previewController;
    try {
      await form.handleSubmit(
        async () => {
          if (
            previewController.signal.aborted ||
            token !== generation.current ||
            captured !== detailRef.current ||
            !detailRef.current?.canEdit ||
            JSON.stringify(raw) !== JSON.stringify(form.getValues())
          )
            return;
          const body = solarTrackingCommand(raw, captured.revision, crypto.randomUUID());
          const { response, value } = await readWithDeadline(
            previewController.signal,
            async (signal) => {
              const response = await fetch(`${path}/review`, {
                signal,
                method: 'POST',
                credentials: 'include',
                headers: withCsrf({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(body),
              });
              const value: unknown = await response.json().catch(() => null);
              return { response, value };
            }
          );
          if (previewController.signal.aborted || token !== generation.current) return;
          if ([401, 403, 404].includes(response.status)) {
            deny();
            return;
          }
          if (!response.ok) {
            const data = value as { error?: { code?: unknown; fields?: unknown[] } } | null;
            if (
              response.status === 400 &&
              data?.error?.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              Array.isArray(data.error.fields) &&
              fieldErrors(data.error.fields)
            )
              return;
            throw new Error('review');
          }
          if (!solarTrackingReview(value, captured, body)) throw new Error('review');
          const next: Proposal = {
            review: value,
            snapshot: { ...captured },
            body,
            generation: token,
            attempted: false,
            settled: false,
            unconfirmed: false,
            action: {
              title: copy('postalTrackingReviewTitle'),
              description: copy('postalTrackingReviewDescription'),
              path,
              method: 'POST',
              responseDeadline: true,
              successStatus: 200,
              body: { ...body, expectedReviewHash: value.hash },
              conflictMessage: copy('postalTrackingChanged'),
              errorMessages: Object.fromEntries(
                [
                  ErrorCodes.VALIDATION_INPUT_INVALID.code,
                  ErrorCodes.CONFLICT_STATE.code,
                  ErrorCodes.CONFLICT_VERSION.code,
                  ErrorCodes.NOT_FOUND_RESOURCE.code,
                ].map((code) => [
                  code,
                  (error: unknown) => {
                    const current = proposalRef.current;
                    if (
                      current?.action === next.action &&
                      current.generation === generation.current &&
                      definitiveSolarTrackingRejection(error)
                    ) {
                      current.settled = true;
                      if (code === ErrorCodes.NOT_FOUND_RESOURCE.code) deny();
                    }
                    return code.startsWith('CONFLICT:')
                      ? copy('postalTrackingChanged')
                      : copy('postalTrackingSaveError');
                  },
                ])
              ),
            },
          };
          proposalRef.current = next;
          setProposal(next);
        },
        () => {
          if (token === generation.current) {
            preparingRef.current = false;
            setPreparing(false);
          }
        }
      )();
    } catch {
      if (!previewController.signal.aborted && token === generation.current) setError('save');
    } finally {
      if (previewAbort.current === previewController) previewAbort.current = null;
      if (token === generation.current) {
        preparingRef.current = false;
        setPreparing(false);
      }
    }
  }
  const locked =
    preparing || commandPending || form.formState.isSubmitting || !!proposal || unconfirmed;
  const estimate = form.watch('estimatedArrivalDate');
  const Heading = editorPage ? 'h2' : 'h3';
  const message = (name: keyof SolarTrackingDraft) =>
    editorPage ? (
      <FormMessage />
    ) : (
      <div className="grid">
        <p aria-hidden="true" className="invisible col-start-1 row-start-1 text-sm">
          {messages[name]}
        </p>
        <FormMessage className="col-start-1 row-start-1" />
      </div>
    );
  return (
    <section className="space-y-3" aria-label={copy('postalTrackingUpdate')}>
      {standalone && (
        <RecordDraftGuard
          dirty={() => dirty.current}
          saving={() => commandPendingRef.current || !!recovering.current || !!proposalRef.current}
          onLeaveAttempt={() => previewAbort.current?.abort()}
          locale={locale}
        />
      )}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <Heading className="text-base font-semibold">
          {editorPage ? tSolarStaffRecord('shipmentContext', locale) : copy('postalTrackingUpdate')}
        </Heading>
        <Button
          id="postal-tracking-reload"
          type="button"
          variant="ghost"
          size="icon"
          aria-label={copy('postalTrackingReload')}
          title={copy('postalTrackingReload')}
          disabled={commandPending}
          onClick={reload}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </header>
      {!detail && !error && <p role="status">{copy('loading')}</p>}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {copy(error === 'load' ? 'postalTrackingLoadError' : 'postalTrackingSaveError')}
          </AlertDescription>
        </Alert>
      )}
      {unconfirmed && (
        <Alert variant="destructive">
          <AlertDescription>{copy('postalTrackingUnconfirmed')}</AlertDescription>
        </Alert>
      )}
      {unconfirmed && shownDetail && recovering.current && (
        <Button
          type="button"
          variant="outline"
          disabled={commandPending || !!proposal || preparing}
          onClick={() => {
            if (commandPendingRef.current || proposalRef.current || !recovering.current) return;
            const next = { ...recovering.current, generation: generation.current };
            recovering.current = next;
            proposalRef.current = next;
            setProposal(next);
          }}
        >
          {copy('postalTrackingRetry')}
        </Button>
      )}
      {shownDetail && (
        <>
          {editorPage && shownDetail.canEdit ? (
            <div className="space-y-2 rounded-lg bg-muted/45 p-3">
              <ShipmentReference parcel={shownDetail} locale={locale} />
              <details className="border-t pt-1">
                <summary className="w-fit cursor-pointer rounded px-1 py-1.5 text-sm text-primary focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11">
                  {copy('postalTrackingPrevious')}
                </summary>
                <SolarPostalTrackingSummary tracking={shownDetail} />
              </details>
            </div>
          ) : (
            <SolarPostalTrackingSummary tracking={shownDetail} />
          )}
          {!shownDetail.canEdit && <p>{copy('postalTrackingBlocked')}</p>}
          {shownDetail.canEdit && (
            <Form {...form}>
              <form
                id="postal-tracking-form"
                noValidate
                className={recordEditorFormSurface}
                aria-label={copy('postalTrackingReview')}
                onSubmit={(event) => void review(event)}
                onFocus={keepRecordFieldVisible}
              >
                <RecordEditorSection title={tSolarStaffRecord('trackingDetails', locale)}>
                  {form.formState.errors.root && (
                    <Alert variant="destructive">
                      <AlertDescription>{copy('progressValidationUnavailable')}</AlertDescription>
                    </Alert>
                  )}
                  <div className={recordEditorGrid}>
                    <FormField
                      control={form.control}
                      name="estimatedArrivalDate"
                      render={({ field }) => (
                        <FormItem id="postal-arrival-estimate" className={recordEditorField}>
                          <FormLabel id="postal-arrival-estimate-label">
                            {copy('postalArrivalEstimate')}
                          </FormLabel>
                          <FormControl>
                            <TrackingDateControl
                              locale={locale}
                              timezone={time.timezone}
                              disabled={locked || time.status !== 'ready'}
                              {...(field.value
                                ? { value: datePickerCalendarDate(field.value, time.timezone) }
                                : {})}
                              {...(shownDetail.sendDate
                                ? {
                                    minDate: datePickerCalendarDate(
                                      shownDetail.sendDate,
                                      time.timezone
                                    ),
                                  }
                                : {})}
                              triggerProps={{
                                ref: field.ref,
                                name: field.name,
                                'aria-labelledby': 'postal-arrival-estimate-label',
                              }}
                              onBlur={field.onBlur}
                              onChange={(value) => {
                                field.onChange(postalDateInput(value, time.timezone));
                              }}
                            />
                          </FormControl>
                          {estimate && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={locked}
                              onClick={() => {
                                form.setValue('estimatedArrivalDate', '', {
                                  shouldDirty: true,
                                  shouldTouch: true,
                                  shouldValidate: true,
                                });
                              }}
                            >
                              {copy('postalClearEstimate')}
                            </Button>
                          )}
                          <FormDescription>{copy('postalEstimateHelp')}</FormDescription>
                          {message('estimatedArrivalDate')}
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="trackingUrl"
                      render={({ field }) => (
                        <FormItem id="postal-tracking-url" className={recordEditorField}>
                          <FormLabel>{copy('postalTrackingUrl')}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type="url"
                              dir="ltr"
                              placeholder="https://"
                              disabled={locked}
                            />
                          </FormControl>
                          <FormDescription>{copy('postalTrackingUrlHelp')}</FormDescription>
                          {message('trackingUrl')}
                        </FormItem>
                      )}
                    />
                  </div>
                </RecordEditorSection>
                <RecordEditorSection title={tSolarStaffRecord('trackingUpdateNote', locale)}>
                  <FormField
                    control={form.control}
                    name="note"
                    render={({ field }) => (
                      <FormItem id="postal-tracking-note" className={recordEditorField}>
                        <FormLabel>{copy('postalTrackingNote')}</FormLabel>
                        <p id="tracking-note-example" className="text-sm text-muted-foreground">
                          {tSolarStaffRecord('trackingNoteExample', locale)}
                        </p>
                        <FormControl>
                          <Textarea
                            {...field}
                            aria-required="true"
                            aria-describedby="tracking-note-example tracking-note-count"
                            disabled={locked}
                            dir="auto"
                            rows={2}
                            className="min-h-14 max-h-56 resize-y"
                          />
                        </FormControl>
                        <div className="flex items-baseline justify-between gap-2">
                          <FormDescription>{copy('postalTrackingNoteHelp')}</FormDescription>
                          <SolarUpdateTextCount
                            id="tracking-note-count"
                            value={field.value}
                            locale={locale}
                          />
                        </div>
                        {message('note')}
                      </FormItem>
                    )}
                  />
                </RecordEditorSection>
                <StickyRecordEditorActions>
                  {dirty.current && !unconfirmed && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={locked}
                      onClick={() => {
                        if (
                          preparingRef.current ||
                          commandPendingRef.current ||
                          proposalRef.current ||
                          recovering.current
                        )
                          return;
                        form.reset(solarTrackingDraft(shownDetail));
                        setError(null);
                        requestAnimationFrame(() => form.setFocus('trackingUrl'));
                      }}
                    >
                      {tSolarStaffRecord('restoreSavedTracking', locale)}
                    </Button>
                  )}
                  <Button
                    type="submit"
                    loading={preparing}
                    disabled={locked || time.status !== 'ready'}
                  >
                    {copy('postalTrackingReview')}
                  </Button>
                </StickyRecordEditorActions>
              </form>
            </Form>
          )}
        </>
      )}
      {proposal && proposal.generation === generation.current && (
        <TeamActionDialog
          action={proposal.action}
          focusSummary
          toastErrors={!editorPage}
          onClose={() => {
            if (proposalRef.current === proposal && proposal.generation === generation.current)
              closeProposal();
          }}
          onPendingChange={(pending) => {
            if (proposalRef.current !== proposal || proposal.generation !== generation.current)
              return;
            commandPendingRef.current = pending;
            setCommandPending(pending);
          }}
          onCommandDispatch={(dispatched) => {
            if (proposalRef.current === proposal && proposal.generation === generation.current)
              proposal.attempted = dispatched || proposal.unconfirmed;
          }}
          onDenied={() => {
            if (proposalRef.current === proposal && proposal.generation === generation.current)
              deny();
          }}
          onValidationError={(fields) => {
            if (proposalRef.current !== proposal || proposal.generation !== generation.current)
              return false;
            if (!fieldErrors(fields)) return false;
            proposal.settled = true;
            return true;
          }}
          onUnconfirmed={() => {
            if (proposalRef.current !== proposal || proposal.generation !== generation.current)
              return;
            recovering.current = proposal;
            proposal.unconfirmed = true;
            setUnconfirmed(true);
          }}
          onSuccess={async (value) => {
            if (proposalRef.current !== proposal || proposal.generation !== generation.current)
              return;
            if (!confirmedSolarTracking(value, proposal.snapshot, proposal.body))
              throw new Error('receipt');
            proposal.settled = true;
            proposal.unconfirmed = false;
            recovering.current = null;
            setUnconfirmed(false);
            dirty.current = false;
            form.reset(solarTrackingDraft(value));
            detailRef.current = { ...value, canEdit: proposal.snapshot.canEdit === true };
            setDetail(detailRef.current);
            callbacks.current.onSaved();
            return confirmationText('recorded', locale);
          }}
          summary={<TrackingReview review={proposal.review} locale={locale} />}
        />
      )}
    </section>
  );
}
