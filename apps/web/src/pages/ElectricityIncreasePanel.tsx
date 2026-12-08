import { toast } from '../lib/toast-api.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import { useServerDetailQuery } from '../hooks/useServerQuery.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '@barghsa/i18n/electricity-increase-customer';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import {
  LoadingStatus,
  Button,
  Card,
  CardContent,
  FinancialReviewSummary,
  Input,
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
  type UseFormReturn,
} from '@barghsa/ui/form';
import { ErrorCodes } from '@barghsa/shared/errors';
import type { ElectricityIncreaseSigningReview } from '@barghsa/shared/finance';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { withCsrf } from '../lib/csrf.js';
import {
  increaseQuantityBounds,
  maximumIncreaseQuantity,
  normalizeElectricityQuantity,
  validIncreaseQuantity,
} from '../lib/electricity-quantity.js';
import { increaseSigningText } from './electricity-increase-signing-text.js';
import {
  boundIncreaseSigningReview,
  confirmedIncreaseRequest,
  confirmedIncreaseSignature,
  definitiveIncreaseRejection,
  increaseRecord,
  increaseState,
  type ElectricityIncreaseDraft,
  type ElectricityIncreaseState,
} from '../lib/electricity-increase-form.js';

interface CapturedIncreaseAttempt {
  kind: 'request' | 'sign';
  body: string;
  generation: number;
  uncertain: boolean;
  snapshot: ElectricityIncreaseState;
  quantity?: string;
  review?: ElectricityIncreaseSigningReview;
}
export function ElectricityIncreasePanel({
  contractId,
  versionId,
  profileId,
  formatTimestamp,
  requestAction,
  actionNavigation,
  signAction,
  signing = false,
  onRequestComplete,
}: {
  contractId: string;
  versionId: string;
  profileId: string;
  formatTimestamp?: (value: string) => string;
  requestAction?: ReactNode;
  actionNavigation?: (
    blocked: () => boolean,
    disabled: boolean,
    hasDraft: () => boolean
  ) => ReactNode;
  signAction?: (label: string) => ReactNode;
  signing?: boolean;
  onRequestComplete?: () => void;
}) {
  const locale = useLocale();
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const scopeKey = JSON.stringify([actor, profileRevision, profileId, contractId, versionId]);
  const reader = useId();
  const client = useQueryClient();
  const readOwner = useRef({ scopeKey, epoch: 0 });
  if (readOwner.current.scopeKey !== scopeKey)
    readOwner.current = { scopeKey, epoch: readOwner.current.epoch + 1 };
  const scope = useRef(scopeKey);
  const generation = useRef(0);
  if (scope.current !== scopeKey) {
    scope.current = scopeKey;
    ++generation.current;
  }
  const timestamp =
    formatTimestamp ?? ((value: string) => formatInTimezone(value, 'Asia/Tehran', locale));
  const numbers = useNumberFormatting(locale);
  const [loadedData, setData] = useState<ElectricityIncreaseState | null>(null);
  const [acceptedScope, setAcceptedScope] = useState<string | null>(null);
  const data = acceptedScope === scopeKey ? loadedData : null;
  const dataRef = useRef(data);
  dataRef.current = data;
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState<'load' | 'stepup' | 'save' | null>(null);
  const [agreed, setAgreed] = useState(false);
  const attempt = useRef<CapturedIncreaseAttempt | null>(null);
  const [captured, setCaptured] = useState<CapturedIncreaseAttempt | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const copy = (key: string) => t(`electricity.increaseForm.${key}`, locale);
  const messages = { requestedKwh: copy('quantityInvalid') };
  const form: UseFormReturn<ElectricityIncreaseDraft> = useZodForm<ElectricityIncreaseDraft>(
    async () => {
      const token = generation.current;
      const current = dataRef.current;
      const raw = form.getValues().requestedKwh;
      const schemas = await import('../lib/electricity-increase-form-schemas.js');
      if (
        token !== generation.current ||
        !current ||
        current !== dataRef.current ||
        raw !== form.getValues().requestedKwh
      )
        return schemas.inactiveIncreaseSchema;
      const minimum = BigInt(current.originalKwh) + 1n;
      const maximum = maximumIncreaseQuantity(current.originalKwh, current.maxPercentage);
      return schemas.electricityIncreaseSchema(
        {
          format: copy('quantityInvalid'),
          below: copy('quantityTooLow').replace('{min}', numbers.irrDigits(minimum)),
          above: copy('quantityTooHigh').replace('{max}', numbers.irrDigits(maximum)),
        },
        current.originalKwh,
        maximum
      );
    },
    {
      defaultValues: { requestedKwh: '' },
      validationUnavailableMessage: copy('validationUnavailable'),
    }
  );
  const fieldErrors = useActionFieldErrors(
    form,
    messages,
    t('electricity.increase.failed', locale)
  );
  const defaultQuantity = useRef('');
  function resetQuantity(requestedKwh = '') {
    defaultQuantity.current = requestedKwh;
    form.reset({ requestedKwh });
  }
  const transport = useRef<AbortController | null>(null);
  function clearAttempt() {
    attempt.current = null;
    setCaptured(null);
    setUnconfirmed(false);
  }
  function withdraw() {
    ++generation.current;
    transport.current?.abort();
    clearAttempt();
    dataRef.current = null;
    setData(null);
    setAcceptedScope(null);
    resetQuantity();
    setAgreed(false);
    pending.current = false;
    setSaving(false);
    setLoading(false);
    setError('load');
  }
  function refresh() {
    if (scope.current !== scopeKey || pending.current || attempt.current) return;
    ++generation.current;
    dataRef.current = null;
    setData(null);
    setAcceptedScope(null);
    setAgreed(false);
    setLoading(true);
    setRetry((value) => value + 1);
  }
  useEffect(() => {
    clearAttempt();
    pending.current = false;
    setSaving(false);
    setAgreed(false);
    resetQuantity();
    setError(null);
    return () => {
      ++generation.current;
      transport.current?.abort();
    };
  }, [scopeKey]);
  const queryKey = queryKeys.contracts.detail(
    {
      context: 'customer',
      ownerId: profileId.trim() ? profileId : reader,
      accountId: actor,
      revision: profileRevision,
    },
    JSON.stringify([reader, 'increase', contractId, versionId, readOwner.current.epoch, retry])
  );
  const query = useServerDetailQuery<{ status: number; value: unknown }>({
    queryKey,
    enabled: false,
    manual: true,
    read: async (signal) => {
      const response = await fetch(
        `/api/electricity/contracts/${encodeURIComponent(contractId)}/increase`,
        { credentials: 'include', signal }
      );
      if ([401, 403, 404].includes(response.status))
        return { status: response.status, value: null };
      if (!response.ok) throw new Error('Increase unavailable');
      return { status: response.status, value: (await response.json()) as unknown };
    },
  });
  useEffect(() => {
    const controller = new AbortController();
    const token = generation.current;
    dataRef.current = null;
    setData(null);
    setLoading(true);
    setError(null);
    setAgreed(false);
    void query
      .refetch()
      .then((reply) => {
        if (controller.signal.aborted || token !== generation.current) return null;
        if (!reply.isSuccess || !reply.data) throw new Error('Increase unavailable');
        if ([401, 403, 404].includes(reply.data.status)) {
          withdraw();
          return null;
        }
        const value: unknown = reply.data.value;
        if (!increaseState(value)) throw new Error('Increase malformed');
        if (
          value.request &&
          (value.request.contractId !== contractId ||
            value.request.profileId !== profileId ||
            value.request.versionId !== versionId ||
            value.request.originalKwh !== value.originalKwh)
        ) {
          withdraw();
          return null;
        }
        return value;
      })
      .then((value) => {
        if (value && !controller.signal.aborted && token === generation.current) {
          if (
            !signing &&
            !requestAction &&
            form.getValues('requestedKwh') === defaultQuantity.current
          ) {
            const limits =
              value.canRequest && !value.request
                ? increaseQuantityBounds(value.originalKwh, value.maxPercentage)
                : null;
            const onlyTotal =
              limits && limits.minimum.toString() === limits.maximum ? limits.maximum : '';
            if (onlyTotal !== defaultQuantity.current) resetQuantity(onlyTotal);
          }
          dataRef.current = value;
          setData(value);
          setAcceptedScope(scopeKey);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && token === generation.current) setError('load');
      })
      .finally(() => {
        if (!controller.signal.aborted && token === generation.current) setLoading(false);
      });
    return () => {
      controller.abort();
      void client.cancelQueries({ queryKey, exact: true });
    };
  }, [scopeKey, contractId, retry]);
  const bounds = data && increaseQuantityBounds(data.originalKwh, data.maxPercentage);
  const canRequest = !!data?.canRequest && !!bounds;
  const confirmedReview = data
    ? boundIncreaseSigningReview(data, contractId, versionId, profileId)
    : null;
  async function send(retrying: boolean) {
    if (scope.current !== scopeKey) return;
    const current = attempt.current;
    if (!current || current.generation !== generation.current) return;
    const controller = new AbortController();
    transport.current = controller;
    try {
      const { response, value } = await readWithDeadline(controller.signal, async (signal) => {
        const response = await fetch(
          `/api/electricity/contracts/${encodeURIComponent(contractId)}/increase${current.kind === 'sign' ? '/sign' : ''}`,
          {
            method: 'POST',
            credentials: 'include',
            headers: withCsrf({ 'Content-Type': 'application/json' }),
            body: current.body,
            signal,
          }
        );
        const value: unknown = await response.json().catch(() => null);
        return { response, value };
      });
      if (current !== attempt.current || current.generation !== generation.current) return;
      if (
        response.status === 403 &&
        increaseRecord(value) &&
        increaseRecord(value.error) &&
        value.error.code === ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code
      ) {
        setError('stepup');
        return;
      }
      if ([401, 403, 404].includes(response.status)) {
        withdraw();
        return;
      }
      if (!response.ok) {
        if (
          !retrying &&
          response.status >= 400 &&
          response.status < 500 &&
          definitiveIncreaseRejection(value, response.status)
        ) {
          clearAttempt();
          if (
            current.kind === 'request' &&
            response.status === 400 &&
            increaseRecord(value) &&
            increaseRecord(value.error) &&
            value.error.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
            Array.isArray(value.error.fields) &&
            fieldErrors(value.error.fields)
          )
            return;
          setError('save');
          return;
        }
        throw new Error('Increase unconfirmed');
      }
      const proven =
        current.kind === 'request'
          ? confirmedIncreaseRequest(value, {
              contractId,
              versionId,
              profileId,
              actor,
              originalKwh: current.snapshot.originalKwh,
              requestedKwh: current.quantity!,
            })
          : !!current.snapshot.request &&
            !!current.review &&
            confirmedIncreaseSignature(value, current.snapshot.request, current.review, actor);
      if (response.status !== 201 || !proven) throw new Error('Increase receipt unconfirmed');
      clearAttempt();
      pending.current = false;
      setSaving(false);
      setError(null);
      if (current.kind === 'request') resetQuantity();
      setAgreed(false);
      toast.success(confirmationText('recorded', locale));
      if (current.kind === 'request' && onRequestComplete) onRequestComplete();
      else refresh();
    } catch {
      if (current === attempt.current && current.generation === generation.current) {
        current.uncertain = true;
        setUnconfirmed(true);
        setError('save');
      }
    } finally {
      if (transport.current === controller) transport.current = null;
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const source = dataRef.current;
    if (
      scope.current !== scopeKey ||
      !source?.canRequest ||
      source.request ||
      pending.current ||
      attempt.current
    )
      return;
    const token = generation.current;
    const raw = form.getValues().requestedKwh;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      await form.handleSubmit(async () => {
        if (
          token !== generation.current ||
          source !== dataRef.current ||
          raw !== form.getValues().requestedKwh
        )
          return;
        const quantity = raw.trim();
        const command: CapturedIncreaseAttempt = {
          kind: 'request',
          body: JSON.stringify({
            requestedKwh: quantity,
            expectedVersionId: versionId,
            idempotencyKey: crypto.randomUUID(),
          }),
          generation: token,
          uncertain: false,
          snapshot: source,
          quantity,
        };
        attempt.current = command;
        setCaptured(command);
        await send(false);
      })();
    } catch {
      if (token === generation.current) setError('save');
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setSaving(false);
      }
    }
  }
  async function sign() {
    const source = dataRef.current;
    if (
      scope.current !== scopeKey ||
      pending.current ||
      attempt.current ||
      !source?.request?.amendmentSha256 ||
      source.request.status !== 'awaiting_signature' ||
      !source.quote ||
      !confirmedReview ||
      !agreed
    )
      return;
    const token = generation.current;
    pending.current = true;
    setSaving(true);
    setError(null);
    const command: CapturedIncreaseAttempt = {
      kind: 'sign',
      body: JSON.stringify({
        expectedAmendmentSha256: source.request.amendmentSha256,
        expectedAdjustmentIrR: source.quote.adjustmentIrR,
        expectedReviewHash: confirmedReview.hash,
        idempotencyKey: crypto.randomUUID(),
      }),
      generation: token,
      uncertain: false,
      snapshot: source,
      review: confirmedReview,
    };
    attempt.current = command;
    setCaptured(command);
    try {
      await send(false);
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setSaving(false);
      }
    }
  }
  async function retryCaptured() {
    if (scope.current !== scopeKey || pending.current || !attempt.current) return;
    const token = generation.current;
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      await send(true);
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setSaving(false);
      }
    }
  }
  const signingReview =
    data?.request?.status === 'awaiting_signature' ? confirmedReview?.data : undefined;
  const dedicated = signing || !!onRequestComplete;
  const writing = () => pending.current || !!attempt.current;
  const hasDraft = () => {
    if (signing || requestAction || !canRequest || data?.request) return false;
    const quantity = form.getValues('requestedKwh');
    return !!quantity.trim() && quantity !== defaultQuantity.current;
  };
  if (!dedicated && !loading && !error && data && !canRequest && !data.request) return null;
  return (
    <>
      {dedicated && (
        <header className="space-y-2" data-toast-anchor>
          {actionNavigation?.(writing, saving || !!captured, hasDraft)}
          <h1 className="text-2xl font-semibold">
            {signing
              ? increaseSigningText('title', locale)
              : t('electricity.increase.title', locale)}
          </h1>
        </header>
      )}
      <Card size="sm">
        <CardContent className="space-y-3 text-sm">
          {!dedicated && (
            <h2 className="text-base font-semibold">{t('electricity.increase.title', locale)}</h2>
          )}
          {loading ? (
            <LoadingStatus>{t('electricity.increase.loading', locale)}</LoadingStatus>
          ) : null}
          {error === 'load' ? (
            <Button
              data-testid="electricity-increase-refresh"
              variant="outline"
              onClick={refresh}
              disabled={saving || !!captured}
            >
              {t('electricity.increase.retry', locale)}
            </Button>
          ) : null}
          {onRequestComplete && !loading && error !== 'load' && (!canRequest || data?.request) && (
            <p role="status">
              {copy(data?.canRequest && !bounds ? 'limitTooSmall' : 'requestUnavailable')}
            </p>
          )}
          {signing && !loading && error !== 'load' && !data?.request && (
            <p role="status">{increaseSigningText('unavailable', locale)}</p>
          )}
          {!onRequestComplete && data?.request ? (
            <div className="space-y-2">
              <p>
                {t('electricity.increase.requested', locale)}:{' '}
                {numbers.irrDigits(data.request.requestedKwh)} kWh
              </p>
              <p>{t(`electricity.increase.status.${data.request.status}`, locale)}</p>
              {data.request.reviewReason ? (
                <p>
                  {t('electricity.increase.reason', locale)}: {data.request.reviewReason}
                </p>
              ) : null}
              {data.request.amendmentDocument && !signingReview ? (
                <section
                  className="rounded-md border p-3"
                  aria-label={t('electricity.increase.amendment', locale)}
                >
                  <h3 className="font-semibold">{t('electricity.increase.amendment', locale)}</h3>
                  <p>
                    {t('electricity.increase.increment', locale)}:{' '}
                    {numbers.irrDigits(data.request.amendmentDocument.incrementalKwh)} kWh
                  </p>
                  <p>
                    {t('electricity.increase.earliest', locale)}:{' '}
                    {timestamp(data.request.amendmentDocument.earliestEffectiveFrom)}
                  </p>
                  <p>
                    {t('electricity.increase.end', locale)}:{' '}
                    {timestamp(data.request.amendmentDocument.periodEnd)}
                  </p>
                  <p>{t('electricity.increase.priceRule', locale)}</p>
                  <p>{t('electricity.increase.activationRule', locale)}</p>
                  {data.request.amendmentSha256 && (
                    <details className="mt-2 text-xs text-muted-foreground">
                      <summary className="cursor-pointer">{copy('documentFingerprint')}</summary>
                      <bdi dir="ltr" className="block break-all">
                        SHA-256: {data.request.amendmentSha256}
                      </bdi>
                    </details>
                  )}
                </section>
              ) : null}
              {signingReview && confirmedReview ? (
                signAction ? (
                  signAction(increaseSigningText('open', locale))
                ) : (
                  <div className="space-y-3">
                    <>
                      <FinancialReviewSummary
                        title={t('electricity.increase.reviewTitle', locale)}
                        compact
                        totalFirst
                        rows={[
                          {
                            id: 'quantity',
                            label: t('electricity.increase.increment', locale),
                            value: `${numbers.irrDigits(signingReview.incrementalKwh)} kWh`,
                          },
                          {
                            id: 'period',
                            label: t('electricity.increase.period', locale),
                            value: `${timestamp(signingReview.periodStart)} – ${timestamp(signingReview.periodEnd)}`,
                          },
                          ...(Date.parse(signingReview.effectiveFrom) ===
                          Date.parse(signingReview.eligibleFrom)
                            ? []
                            : [
                                {
                                  id: 'effective',
                                  label: t('electricity.increase.earliest', locale),
                                  value: timestamp(signingReview.effectiveFrom),
                                },
                              ]),
                          {
                            id: 'eligible',
                            label: t('electricity.increase.priceBegins', locale),
                            value: timestamp(signingReview.eligibleFrom),
                          },
                          {
                            id: 'paid',
                            label: t('electricity.increase.paidBasis', locale),
                            value: numbers.money(signingReview.originalInvoiceIrR),
                          },
                          {
                            id: 'base',
                            label: t('electricity.increase.baseShare', locale),
                            value: numbers.money(signingReview.baseShareIrR),
                          },
                          ...signingReview.priceAdjustments.map((component, index) => ({
                            id: `price-${index}`,
                            label: `${t('electricity.increase.priceChange', locale)} ${numbers.irrDigits(index + 1)}`,
                            value: numbers.money(component.increaseShareIrR),
                          })),
                        ]}
                        total={{
                          label: t('electricity.increase.adjustment', locale),
                          value: numbers.money(signingReview.adjustmentIrR),
                        }}
                        notice={
                          <>
                            <p>{t('electricity.increase.activationRule', locale)}</p>
                            <p className="mt-2 text-muted-foreground">
                              {t('electricity.increase.priceRule', locale)}
                            </p>
                            <details className="mt-2 min-w-0">
                              <summary className="touch-action w-fit cursor-pointer rounded-sm py-1 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring">
                                {increaseSigningText('references', locale)}
                              </summary>
                              <dl className="mt-2 space-y-2">
                                {[
                                  [
                                    t('electricity.increase.contractId', locale),
                                    signingReview.contractId,
                                  ],
                                  [
                                    t('electricity.increase.originalInvoice', locale),
                                    signingReview.originalInvoiceId,
                                  ],
                                  ...signingReview.priceAdjustments.map((component, index) => [
                                    `${t('electricity.increase.priceChange', locale)} ${numbers.irrDigits(index + 1)}`,
                                    component.invoiceId,
                                  ]),
                                  [
                                    copy('documentFingerprint'),
                                    `SHA-256: ${signingReview.amendmentSha256}`,
                                  ],
                                ].map(([label, reference]) => (
                                  <div key={label}>
                                    <dt className="text-muted-foreground">{label}</dt>
                                    <dd className="wrap-anywhere">
                                      <bdi dir="ltr">{reference}</bdi>
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            </details>
                          </>
                        }
                      />
                      <OrderWalletBalance
                        profileId={profileId}
                        total={signingReview.adjustmentIrR}
                        scopeKey={JSON.stringify([scopeKey, confirmedReview.hash])}
                      />
                    </>
                    <label className="touch-label flex items-start gap-2 rounded-lg bg-muted/35 px-3 py-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                        checked={agreed}
                        disabled={saving || !!captured}
                        onChange={(event) => {
                          if (scope.current === scopeKey && !pending.current && !attempt.current)
                            setAgreed(event.target.checked);
                        }}
                      />
                      <span>{t('electricity.increase.agree', locale)}</span>
                    </label>
                    <Button
                      type="button"
                      loading={saving}
                      disabled={!agreed || saving || !!captured}
                      onClick={() => void sign()}
                    >
                      {t('electricity.increase.sign', locale)}
                    </Button>
                  </div>
                )
              ) : null}
              {data.request.status === 'awaiting_signature' && data.quote && !confirmedReview ? (
                <p role="alert">{t('electricity.increase.reviewUnavailable', locale)}</p>
              ) : null}
              {data.request.adjustmentInvoiceId ? (
                <p>
                  <a
                    className="text-primary underline"
                    href={`/invoices/${encodeURIComponent(data.request.adjustmentInvoiceId)}`}
                  >
                    {t(
                      data.request.adjustmentInvoiceState === 'Cancelled'
                        ? 'electricity.increase.cancelledInvoice'
                        : 'electricity.increase.payInvoice',
                      locale
                    )}
                  </a>
                </p>
              ) : null}
              {data.request.status === 'expired' &&
              data.request.adjustmentInvoiceState === 'Cancelled' ? (
                <p>{t('electricity.increase.noPaymentDue', locale)}</p>
              ) : null}
              {data.request.financialFollowUp ? (
                <p role="status">{t('electricity.increase.financeFollowUp', locale)}</p>
              ) : null}
              {error === 'stepup' ? (
                <p role="alert">
                  {t('electricity.increase.stepup', locale)}{' '}
                  <a
                    className="underline"
                    href="/settings/security"
                    target={signing ? '_blank' : undefined}
                    rel={signing ? 'noopener' : undefined}
                  >
                    {t('electricity.increase.security', locale)}
                  </a>
                </p>
              ) : null}
              {error === 'save' && !captured ? (
                <p role="alert">
                  {t('electricity.increase.signFailed', locale)}{' '}
                  <button type="button" className="underline" onClick={refresh}>
                    {t('electricity.increase.retry', locale)}
                  </button>
                </p>
              ) : null}
            </div>
          ) : null}
          {!signing && data?.canRequest && bounds && !data.request
            ? (requestAction ?? (
                <Form {...form}>
                  <form
                    noValidate
                    data-testid="electricity-increase-form"
                    onSubmit={(event) => void submit(event)}
                    className="space-y-3"
                  >
                    <FormField
                      control={form.control}
                      name="requestedKwh"
                      render={({ field }) => {
                        const difference = validIncreaseQuantity(
                          field.value,
                          data.originalKwh,
                          bounds.maximum
                        )
                          ? (BigInt(field.value.trim()) - BigInt(data.originalKwh)).toString()
                          : null;
                        return (
                          <FormItem id="electricity-increase-kwh">
                            <FormLabel>{t('electricity.increase.quantity', locale)}</FormLabel>
                            <FormDescription className="wrap-anywhere">
                              {copy(
                                bounds.minimum.toString() === bounds.maximum
                                  ? 'quantityOnly'
                                  : 'quantityHint'
                              )
                                .replace('{min}', numbers.irrDigits(bounds.minimum))
                                .replace('{max}', numbers.irrDigits(bounds.maximum))}
                            </FormDescription>
                            <FormControl>
                              <Input
                                {...field}
                                className="max-w-xs tabular-nums"
                                aria-required="true"
                                type="text"
                                dir="ltr"
                                inputMode="numeric"
                                disabled={!!captured}
                                onChange={(event) =>
                                  field.onChange(normalizeElectricityQuantity(event.target.value))
                                }
                              />
                            </FormControl>
                            <FormMessage />
                            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 px-3 py-2.5">
                              <div className="min-w-0">
                                <dt className="text-xs text-muted-foreground">
                                  {t('electricity.increase.currentTotal', locale)}
                                </dt>
                                <dd className="font-semibold tabular-nums wrap-anywhere">
                                  <bdi dir="ltr">{numbers.irrDigits(data.originalKwh)} kWh</bdi>
                                </dd>
                              </div>
                              <div className="min-w-0">
                                <dt
                                  id="electricity-increase-additional-label"
                                  className="text-xs text-muted-foreground"
                                >
                                  {copy('additionalEnergy')}
                                </dt>
                                <dd>
                                  <output
                                    htmlFor="electricity-increase-kwh"
                                    aria-labelledby="electricity-increase-additional-label"
                                    className="font-semibold tabular-nums wrap-anywhere"
                                  >
                                    <bdi dir="ltr">
                                      {difference ? `${numbers.irrDigits(difference)} kWh` : '—'}
                                    </bdi>
                                  </output>
                                </dd>
                              </div>
                            </dl>
                          </FormItem>
                        );
                      }}
                    />
                    {error === 'stepup' ? (
                      <p role="alert">
                        {t('electricity.increase.stepup', locale)}{' '}
                        <a
                          className="underline"
                          href="/settings/security"
                          target={onRequestComplete ? '_blank' : undefined}
                          rel={onRequestComplete ? 'noopener' : undefined}
                        >
                          {t('electricity.increase.security', locale)}
                        </a>
                      </p>
                    ) : null}
                    {(error === 'save' && !captured) || form.formState.errors.root ? (
                      <p role="alert">
                        {form.formState.errors.root?.validation?.message ??
                          t('electricity.increase.failed', locale)}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                      <p className="min-w-0 flex-1 basis-64 text-xs text-muted-foreground">
                        {t('electricity.increase.future', locale)}
                      </p>
                      <Button
                        type="submit"
                        className="ms-auto"
                        loading={saving}
                        disabled={saving || !!captured}
                      >
                        {t('electricity.increase.submit', locale)}
                      </Button>
                    </div>
                  </form>
                </Form>
              ))
            : null}
          {captured && acceptedScope === scopeKey ? (
            <div className="space-y-2">
              {unconfirmed ? (
                <p role="alert">
                  {copy(captured.kind === 'sign' ? 'signingUncertain' : 'uncertain')}
                </p>
              ) : null}
              <Button
                type="button"
                variant="outline"
                data-testid={
                  captured.kind === 'sign'
                    ? 'electricity-increase-sign-retry'
                    : 'electricity-increase-retry'
                }
                disabled={saving}
                onClick={() => void retryCaptured()}
              >
                {copy('retryCaptured')}
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}
