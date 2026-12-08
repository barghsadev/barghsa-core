import { ConfirmationFields, FinancialReviewSummary } from '@barghsa/ui';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from '../components/StickyRecordEditorActions.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { ElectricityRevisionOrderReview } from './ElectricityRevisionOrderReview.js';
import { toast } from '../lib/toast-api.js';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { useQueryClient } from '@tanstack/react-query';
import { useOwnedManualServerRead, useServerDetailQuery } from '../hooks/useServerQuery.js';
import { queryKeys } from '../lib/query-keys.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ComponentProps,
  type AriaAttributes,
} from 'react';
import { t } from '@barghsa/i18n/app';
import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { Button, Input, LoadingStatus, Textarea, DateTimePicker, NativeSelect } from '@barghsa/ui';
import { useGeographyOptions } from '../hooks/useGeographyOptions.js';
import { GeographyLoadError } from '../components/GeographyLoadError.js';
import { GeographyPicker } from '../components/GeographyPicker.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { ElectricityCorrectionTextCount } from '../components/ElectricityCorrectionTextCount.js';
import { ElectricitySavedAddressFill } from '../components/ElectricitySavedAddressFill.js';
import { GiftCodeInput } from '../components/GiftCodeInput.js';
import { intakeAddressLabels, type IntakeAddress } from '../lib/service-intake-records.js';
import {
  electricityCorrectionResponseExample,
  electricityReturnToReview,
  electricityRevisionGift,
} from '@barghsa/i18n/electricity-correction-fields';
import { electricityCorrectionTextLimit } from '../lib/electricity-correction-limits.js';
import { withCsrf } from '../lib/csrf.js';
import { normalizeProfileDigits, stripDigitSeparators } from '../lib/profile-digits.js';
import { normalizeElectricityQuantity } from '../lib/electricity-quantity.js';
import {
  formatJalaliDateTime,
  jalaliDayAfterMonths,
  parseJalaliDateTime,
} from '../lib/jalali-date-time.js';
import {
  advancedDeliveryIssue,
  firstDeliveryDay,
  readDeliveryLimits,
  type DeliveryLimits,
} from '../lib/electricity-delivery-period.js';
import { advancedElectricityFormText } from '../lib/advanced-electricity-form-text.js';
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
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { inputErrorFields } from '../lib/input-error-fields.js';
import {
  correctionRecord,
  definitiveElectricityRejection,
  electricityCorrectionReceipt,
  electricityRevisionQuote,
  type ElectricityCorrectionLock,
  type ElectricityRevisionDraft,
  type ElectricityRevisionQuote,
} from '../lib/electricity-correction-form.js';

type SystemKey = 'thermal' | 'green' | 'free_market' | 'energy_saving';
type PeriodKey = 'current_month' | 'next_month' | 'current_week' | 'next_week' | 'week_after_next';
const systemKeys: SystemKey[] = ['thermal', 'green', 'free_market', 'energy_saving'];
const periodLabels: Record<PeriodKey, string> = {
  current_month: 'electricity.order.period.currentMonth',
  next_month: 'electricity.order.period.nextMonth',
  current_week: 'electricity.order.period.currentWeek',
  next_week: 'electricity.order.period.nextWeek',
  week_after_next: 'electricity.order.period.weekAfterNext',
};

export interface RevisableElectricityOrder {
  orderId: string;
  profileId: string;
  mode: string;
  versionId: string;
  contractId?: string;
  invoiceId?: string;
  periodStart: string;
  periodEnd: string;
  totalKwh: string;
  fullAddress: string;
  postalCode: string;
  provinceId: string;
  cityId: string;
  giftCode?: string | null;
  totalIrR: string;
  lines?: Array<{
    systemKey: string | null;
    title: Record<string, string> | null;
    quantityKwh: string;
  }>;
}

function RevisionDateControl({
  id,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
  ...props
}: ComponentProps<typeof DateTimePicker> &
  Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby'>) {
  return (
    <DateTimePicker
      {...props}
      compactLabel
      {...(id ? { id: id.replace(/-date$/, '') } : {})}
      triggerProps={{
        ...props.triggerProps,
        'aria-invalid': invalid,
        'aria-describedby': describedBy,
      }}
    />
  );
}
const systemFields = {
  thermal: 'thermal',
  green: 'green',
  free_market: 'freeMarket',
  energy_saving: 'energySaving',
} as const;
interface CapturedRevision {
  body: string;
  review: ElectricityRevisionQuote;
  snapshot: RevisableElectricityOrder & { contractId: string };
  generation: number;
}

export function ElectricityOrderRevisionForm({
  order,
  onComplete,
  onDenied,
  coordination,
}: {
  order: RevisableElectricityOrder;
  onComplete: () => void;
  onDenied?: () => void;
  coordination?: ElectricityCorrectionLock;
}) {
  const locale = useLocale();
  const actor = useAccountUser();
  const numbers = useNumberFormatting(locale);
  const advanced = order.mode === 'advanced';
  const profileRevision = useProfileContextRevision();
  const reader = useId();
  const reviewHeadingId = useId();
  const editorHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const focusEditor = useRef(false);
  const client = useQueryClient();
  const scopeKey = JSON.stringify([
    actor,
    profileRevision,
    order.orderId,
    order.profileId,
    order.versionId,
  ]);
  const readReview = useOwnedManualServerRead(scopeKey);
  const readOwner = useRef({ scopeKey, epoch: 0 });
  if (readOwner.current.scopeKey !== scopeKey)
    readOwner.current = { scopeKey, epoch: readOwner.current.epoch + 1 };
  const scope = useRef(scopeKey);
  const generation = useRef(0);
  if (scope.current !== scopeKey) {
    scope.current = scopeKey;
    ++generation.current;
  }
  const [acceptedScope, setAcceptedScope] = useState(scopeKey);
  const [savedAddress, setSavedAddress] = useState<{
    scopeKey: string;
    address: IntakeAddress;
  } | null>(null);
  const callbacks = useRef({ onComplete, onDenied });
  callbacks.current = { onComplete, onDenied };
  const [periods, setPeriods] = useState<Array<{ key: PeriodKey; start: string; end: string }>>([]);
  const [mandatoryGreen, setMandatoryGreen] = useState(false);
  const [deliveryLimits, setDeliveryLimits] = useState<DeliveryLimits | null>(null);
  const [optionsReady, setOptionsReady] = useState(false);
  const [optionsError, setOptionsError] = useState(false);
  const [optionsRevision, setOptionsRevision] = useState(0);
  const optionsPending = useRef(false);
  const initial = (): ElectricityRevisionDraft => ({
    period: 'next_week',
    totalKwh: order.totalKwh,
    startAt: formatJalaliDateTime(new Date(order.periodStart)),
    endAt: formatJalaliDateTime(new Date(order.periodEnd)),
    thermal: order.lines?.find((line) => line.systemKey === 'thermal')?.quantityKwh ?? '0',
    green: order.lines?.find((line) => line.systemKey === 'green')?.quantityKwh ?? '0',
    freeMarket: order.lines?.find((line) => line.systemKey === 'free_market')?.quantityKwh ?? '0',
    energySaving:
      order.lines?.find((line) => line.systemKey === 'energy_saving')?.quantityKwh ?? '0',
    giftCode: order.giftCode ?? '',
    fullAddress: order.fullAddress,
    postalCode: order.postalCode,
    provinceId: order.provinceId,
    cityId: order.cityId,
    responseNote: '',
  });
  const copy = (name: string) => t(`electricity.correctionForm.${name}`, locale);
  const messages: Record<keyof ElectricityRevisionDraft, string> = {
    fullAddress: copy('addressInvalid'),
    postalCode: copy('postalInvalid'),
    responseNote: copy('noteInvalid'),
    giftCode: copy('giftInvalid'),
    provinceId: copy('locationInvalid'),
    cityId: copy('locationInvalid'),
    period: t('formWizard.invalidField', locale),
    totalKwh: t('electricity.order.quantityInvalid', locale),
    startAt: t('formWizard.invalidField', locale),
    endAt: t('formWizard.invalidField', locale),
    thermal: t('electricity.order.quantityInvalid', locale),
    green: t('electricity.order.quantityInvalid', locale),
    freeMarket: t('electricity.order.quantityInvalid', locale),
    energySaving: t('electricity.order.quantityInvalid', locale),
  };
  const validationOptions = useRef({
    advanced,
    mandatoryGreen,
    periods: [] as string[],
    locationValid: false,
    delivery: null as { limits: DeliveryLimits; locale: 'en' | 'fa' } | null,
  });
  const form = useZodForm<ElectricityRevisionDraft>(
    async () => {
      const token = generation.current;
      const options = { ...validationOptions.current };
      const schemas = await import('../lib/electricity-correction-form-schemas.js');
      return schemas.electricityRevisionSchema(
        messages,
        token === generation.current ? options : { ...options, periods: [], locationValid: false }
      );
    },
    { defaultValues: initial(), validationUnavailableMessage: copy('validationUnavailable') }
  );
  const fields = form.watch();
  const { provinceId, cityId } = fields;
  const provinceOptions = useGeographyOptions('/api/geography/provinces');
  const cityOptions = useGeographyOptions(
    provinceId ? `/api/geography/provinces/${encodeURIComponent(provinceId)}/cities` : null,
    provinceId || undefined
  );
  const provinces = provinceOptions.options,
    cities = cityOptions.options;
  const savedLocation =
    savedAddress?.scopeKey === scopeKey &&
    savedAddress.address.provinceId === provinceId &&
    savedAddress.address.cityId === cityId
      ? savedAddress.address
      : null;
  const savedLocationLabels = savedLocation ? intakeAddressLabels(savedLocation, locale) : null;
  const locationValid =
    !!savedLocation ||
    (provinceId === order.provinceId && cityId === order.cityId) ||
    (provinceOptions.ready &&
      cityOptions.ready &&
      provinces.some((place) => place.id === provinceId) &&
      cities.some((place) => place.id === cityId));
  validationOptions.current = {
    advanced,
    mandatoryGreen,
    periods: periods.map((value) => value.key),
    locationValid,
    delivery: optionsReady && deliveryLimits ? { limits: deliveryLimits, locale } : null,
  };
  const fieldErrors = useActionFieldErrors(
    form,
    { ...messages, giftCode: t('electricity.order.giftQuoteRejected', locale) },
    t('electricity.order.revision.error', locale)
  );
  const [review, setReview] = useState<{
    fingerprint: string;
    quote: ElectricityRevisionQuote;
  } | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<CapturedRevision | null>(null);
  const submissionTransport = useRef<AbortController | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [error, setError] = useState(false);
  const [denied, setDenied] = useState(false);
  const localLock = useMemo<ElectricityCorrectionLock>(() => {
    const lock: ElectricityCorrectionLock = {
      owner: null,
      acquire(owner) {
        if (lock.owner) return false;
        lock.owner = owner;
        return true;
      },
      release(owner) {
        if (lock.owner === owner) lock.owner = null;
      },
    };
    return lock;
  }, [scopeKey]);
  const lock = coordination ?? localLock;
  function withdraw() {
    ++generation.current;
    submissionTransport.current?.abort();
    attempt.current = null;
    pending.current = false;
    lock.release('revision');
    setBusy(false);
    setUnconfirmed(false);
    setReview(null);
    setEditing(false);
    setDenied(true);
    form.reset({ ...initial(), fullAddress: '', postalCode: '', responseNote: '', giftCode: '' });
    callbacks.current.onDenied?.();
  }
  useEffect(() => {
    attempt.current = null;
    pending.current = false;
    setBusy(false);
    setUnconfirmed(false);
    setReview(null);
    setEditing(false);
    focusEditor.current = false;
    setError(false);
    setDenied(false);
    setSavedAddress(null);
    setAcceptedScope(scopeKey);
    form.reset(initial());
    return () => {
      ++generation.current;
      submissionTransport.current?.abort();
    };
  }, [scopeKey]);
  const optionsQueryKey = queryKeys.catalogue.detail(
    {
      context: 'customer',
      ownerId: order.profileId.trim() ? order.profileId : reader,
      accountId: actor,
      revision: profileRevision,
    },
    JSON.stringify([
      reader,
      'electricity-revision-periods',
      scopeKey,
      readOwner.current.epoch,
      advanced,
      order.periodStart,
      order.periodEnd,
      optionsRevision,
    ])
  );
  const optionsQuery = useServerDetailQuery<{ status: number; value: unknown }>({
    queryKey: optionsQueryKey,
    enabled: false,
    manual: true,
    read: async (signal) => {
      const response = await fetch(
        advanced ? '/api/electricity/periods/advanced' : '/api/electricity/periods/simple',
        { credentials: 'include', signal }
      );
      if ([401, 403, 404].includes(response.status))
        return { status: response.status, value: null };
      if (!response.ok) throw new Error('Period options unavailable');
      return { status: response.status, value: (await response.json()) as unknown };
    },
  });
  function retryOptions() {
    if (
      scope.current !== scopeKey ||
      !optionsError ||
      optionsPending.current ||
      pending.current ||
      attempt.current ||
      lock.owner
    )
      return;
    ++generation.current;
    optionsPending.current = true;
    setOptionsReady(false);
    setOptionsError(false);
    setError(false);
    setReview(null);
    setOptionsRevision((value) => value + 1);
  }
  useEffect(() => {
    const abort = new AbortController();
    const token = generation.current;
    optionsPending.current = true;
    setOptionsError(false);
    setPeriods([]);
    setMandatoryGreen(false);
    setDeliveryLimits(null);
    setOptionsReady(false);
    void optionsQuery
      .refetch()
      .then((reply) => {
        if (abort.signal.aborted || token !== generation.current) return null;
        if (!reply.isSuccess || !reply.data) throw new Error('Period options unavailable');
        if ([401, 403, 404].includes(reply.data.status)) {
          withdraw();
          return null;
        }
        return reply.data.value;
      })
      .then((value) => {
        if (abort.signal.aborted || token !== generation.current) return;
        if (!correctionRecord(value)) throw new Error('Period options unavailable');
        if (advanced) {
          const limits = readDeliveryLimits(value.limits);
          if (typeof value.mandatoryGreenEnabled !== 'boolean' || !limits)
            throw new Error('Period options unavailable');
          setMandatoryGreen(value.mandatoryGreenEnabled);
          setDeliveryLimits(limits);
        } else {
          if (
            !Array.isArray(value.periods) ||
            !value.periods.length ||
            !value.periods.every(
              (item) =>
                correctionRecord(item) &&
                typeof item.key === 'string' &&
                Object.hasOwn(periodLabels, item.key) &&
                typeof item.start === 'string' &&
                Number.isFinite(Date.parse(item.start)) &&
                typeof item.end === 'string' &&
                Date.parse(item.end) > Date.parse(item.start)
            )
          )
            throw new Error('Period options unavailable');
          const options = value.periods as Array<{ key: PeriodKey; start: string; end: string }>;
          setPeriods(options);
          const current = options.find(
            (item) =>
              Date.parse(item.start) === Date.parse(order.periodStart) &&
              Date.parse(item.end) === Date.parse(order.periodEnd)
          );
          if (current) form.setValue('period', current.key);
        }
        optionsPending.current = false;
        setOptionsReady(true);
      })
      .catch(() => {
        if (!abort.signal.aborted && token === generation.current) {
          optionsPending.current = false;
          setOptionsError(true);
          setError(true);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted && token === generation.current) optionsPending.current = false;
      });
    return () => {
      abort.abort();
      void client.cancelQueries({ queryKey: optionsQueryKey, exact: true });
    };
  }, [scopeKey, advanced, order.periodStart, order.periodEnd, optionsRevision]);

  const now = new Date();
  const dateIssue =
    optionsReady && deliveryLimits
      ? advancedDeliveryIssue(fields.startAt, fields.endAt, deliveryLimits, now)
      : undefined;
  const firstStartDay =
    optionsReady && deliveryLimits ? firstDeliveryDay(deliveryLimits, now) : undefined;
  const permittedStartDay =
    firstStartDay && dateIssue?.field !== 'start' ? fields.startAt.slice(0, 10) : '';
  const permittedStart = permittedStartDay ? parseJalaliDateTime(fields.startAt) : null;
  const firstEndDay = permittedStart ? new Date(permittedStart) : undefined;
  const maximumMonths = deliveryLimits?.maxContractDuration;
  const lastEndDay = useMemo(
    () =>
      permittedStartDay && maximumMonths !== undefined
        ? jalaliDayAfterMonths(permittedStartDay, maximumMonths)
        : undefined,
    [permittedStartDay, maximumMonths]
  );
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Tehran' }),
    [locale]
  );

  const terms = useMemo(() => {
    const common = {
      profileId: order.profileId,
      expectedVersionId: order.versionId,
      ...(fields.giftCode.trim() ? { giftCode: fields.giftCode.trim() } : {}),
    };
    return advanced
      ? {
          ...common,
          startAt: parseJalaliDateTime(fields.startAt),
          endAt: parseJalaliDateTime(fields.endAt),
          quantities: Object.fromEntries(
            systemKeys.map((key) => [
              key,
              key === 'green' && mandatoryGreen ? '0' : fields[systemFields[key]].trim() || '0',
            ])
          ),
        }
      : { ...common, period: fields.period, totalKwh: fields.totalKwh.trim() };
  }, [fields, order.profileId, order.versionId, advanced, mandatoryGreen]);
  const revisionEdits = {
    address: {
      provinceId,
      cityId,
      fullAddress: fields.fullAddress.trim(),
      postalCode: fields.postalCode.trim(),
    },
    responseNote: fields.responseNote.trim(),
  };
  const fingerprint = JSON.stringify([terms, revisionEdits]);
  const matchingReview = review?.fingerprint === fingerprint ? review.quote : null;
  const currentReview = editing ? null : matchingReview;
  const live = acceptedScope === scopeKey && !denied;
  useEffect(() => {
    if (unconfirmed && !busy) retryButton.current?.focus();
  }, [unconfirmed, busy]);
  useEffect(() => {
    if (!live) return;
    const heading = currentReview
      ? reviewHeading.current
      : focusEditor.current && editorHeading.current;
    if (!heading) return;
    focusEditor.current = false;
    heading.scrollIntoView?.({ block: 'start' });
    heading.focus({ preventScroll: true });
  }, [currentReview, live]);
  // Read-only validation/preview keeps its own controls focusable. Captured writes freeze both forms.
  const locked =
    !!attempt.current || (lock.owner !== null && lock.owner !== 'revision') || unconfirmed || !live;
  function bindQuote(value: ElectricityRevisionQuote, captured: typeof terms) {
    if (advanced) {
      if (
        !('startAt' in captured) ||
        !captured.startAt ||
        !captured.endAt ||
        Date.parse(value.periodStart) !== Date.parse(captured.startAt) ||
        Date.parse(value.periodEnd) !== Date.parse(captured.endAt)
      )
        return false;
      return systemKeys.every(
        (key) =>
          (key === 'green' && mandatoryGreen) ||
          BigInt(value.lines.find((line) => line.systemKey === key)?.quantityKwh ?? '0') ===
            BigInt(captured.quantities[key] ?? '0')
      );
    }
    const period = periods.find((option) => option.key === fields.period);
    return (
      !!period &&
      Date.parse(value.periodStart) === Date.parse(period.start) &&
      Date.parse(value.periodEnd) === Date.parse(period.end) &&
      value.lines.find((line) => line.systemKey === 'thermal')?.quantityKwh ===
        fields.totalKwh.trim()
    );
  }
  function showFields(status: number, value: unknown) {
    const { fields } = inputErrorFields(value, status);
    return fields ? fieldErrors(fields) : false;
  }
  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (scope.current !== scopeKey) return;
    if (
      !live ||
      !optionsReady ||
      currentReview ||
      pending.current ||
      attempt.current ||
      !locationValid ||
      !lock.acquire('revision')
    )
      return;
    const token = generation.current;
    const raw = JSON.stringify(form.getValues());
    const captured = terms;
    const returning = matchingReview && bindQuote(matchingReview, captured);
    pending.current = true;
    setBusy(true);
    setError(false);
    if (!returning) setReview(null);
    try {
      await form.handleSubmit(async () => {
        if (token !== generation.current || raw !== JSON.stringify(form.getValues())) return;
        if (returning) {
          setEditing(false);
          return;
        }
        const { status, ok, value } = await readReview(
          queryKeys.orders.detail(
            {
              context: 'customer',
              ownerId: order.profileId,
              accountId: actor,
              revision: profileRevision,
            },
            JSON.stringify([order.orderId, 'revision-preview'])
          ),
          undefined,
          async (signal) => {
            const response = await fetch(
              `/api/electricity/orders/${encodeURIComponent(order.orderId)}/revision-preview`,
              {
                method: 'POST',
                credentials: 'include',
                signal,
                headers: withCsrf({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(captured),
              }
            );
            return {
              status: response.status,
              ok: response.ok,
              value: (await response.json().catch(() => null)) as unknown,
            };
          }
        );
        if (token !== generation.current) return;
        if ([401, 403, 404].includes(status)) {
          withdraw();
          return;
        }
        if (raw !== JSON.stringify(form.getValues())) return;
        if (!ok) {
          if (showFields(status, value)) return;
          throw new Error('Quote unavailable');
        }
        if (!electricityRevisionQuote(value) || !bindQuote(value, captured))
          throw new Error('Quote mismatch');
        if (raw !== JSON.stringify(form.getValues())) return;
        setReview({ fingerprint, quote: value });
        setEditing(false);
      })();
    } catch {
      if (token === generation.current) setError(true);
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setBusy(false);
        lock.release('revision');
      }
    }
  }
  const financialGate = useRiskConfirmation(currentReview, locale, 'financial');
  async function send(retrying: boolean) {
    if (!financialGate.allowed || scope.current !== scopeKey) return;
    const captured = attempt.current;
    if (!captured || captured.generation !== generation.current) return;
    const transport = new AbortController();
    submissionTransport.current = transport;
    try {
      const { response, value } = await readWithDeadline(transport.signal, async (signal) => {
        const response = await fetch(
          `/api/electricity/orders/${encodeURIComponent(order.orderId)}/resubmit`,
          {
            method: 'POST',
            credentials: 'include',
            headers: withCsrf({ 'Content-Type': 'application/json' }),
            body: captured.body,
            signal,
          }
        );
        return { response, value: (await response.json().catch(() => null)) as unknown };
      });
      if (captured !== attempt.current || captured.generation !== generation.current) return;
      if ([401, 403, 404].includes(response.status)) {
        withdraw();
        return;
      }
      if (!response.ok) {
        if (
          !retrying &&
          response.status >= 400 &&
          response.status < 500 &&
          definitiveElectricityRejection(value)
        ) {
          attempt.current = null;
          setUnconfirmed(false);
          setReview(null);
          lock.release('revision');
          if (showFields(response.status, value)) return;
          focusEditor.current = true;
          setError(true);
          return;
        }
        throw new Error('Correction unconfirmed');
      }
      if (!electricityCorrectionReceipt(value, captured.snapshot, captured.review))
        throw new Error('Correction unconfirmed');
      attempt.current = null;
      setUnconfirmed(false);
      setReview(null);
      lock.release('revision');
      toast.success(confirmationText('recorded', locale));
      callbacks.current.onComplete();
    } catch {
      if (captured === attempt.current && captured.generation === generation.current) {
        setUnconfirmed(true);
        setError(true);
      }
    } finally {
      if (submissionTransport.current === transport) submissionTransport.current = null;
    }
  }
  async function resubmit() {
    if (!financialGate.allowed || scope.current !== scopeKey) return;
    if (
      !live ||
      !currentReview ||
      !order.contractId ||
      pending.current ||
      attempt.current ||
      !lock.acquire('revision')
    )
      return;
    const token = generation.current;
    pending.current = true;
    setBusy(true);
    setError(false);
    attempt.current = {
      body: JSON.stringify({
        ...terms,
        idempotencyKey: crypto.randomUUID(),
        expectedQuoteDigest: currentReview.reviewDigest,
        ...revisionEdits,
      }),
      review: currentReview,
      snapshot: { ...order, contractId: order.contractId },
      generation: token,
    };
    try {
      await send(false);
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function retry() {
    if (!financialGate.allowed || scope.current !== scopeKey) return;
    if (!live || pending.current || !attempt.current || lock.owner !== 'revision') return;
    const token = generation.current;
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      await send(true);
    } finally {
      if (token === generation.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  const text = (name: keyof ElectricityRevisionDraft, label: string, id: string) => {
    const multiline = name === 'fullAddress' || name === 'responseNote';
    const limit = electricityCorrectionTextLimit(name);
    const countId = limit ? `${id}-count` : undefined;
    return (
      <FormField
        key={name}
        control={form.control}
        name={name}
        render={({ field }) => (
          <FormItem id={id}>
            <div className="flex items-baseline justify-between gap-2">
              <FormLabel>{label}</FormLabel>
              {limit && countId && (
                <ElectricityCorrectionTextCount
                  id={countId}
                  limit={limit}
                  value={field.value}
                  number={numbers.number}
                />
              )}
            </div>
            {name === 'responseNote' && (
              <FormDescription>
                {electricityCorrectionResponseExample('revision', locale)}
              </FormDescription>
            )}
            <FormControl>
              {multiline ? (
                <Textarea
                  {...field}
                  dir="auto"
                  rows={2}
                  className="min-h-14 max-h-36 resize-y"
                  aria-required="true"
                  disabled={locked}
                  aria-describedby={countId}
                />
              ) : (
                <Input
                  {...field}
                  aria-required={name === 'totalKwh' || name === 'postalCode' || undefined}
                  disabled={locked}
                  inputMode="numeric"
                  dir="ltr"
                  aria-describedby={
                    advanced && name !== 'postalCode' ? 'revision-quantities-help' : undefined
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    field.onChange(
                      name === 'postalCode'
                        ? normalizeProfileDigits(stripDigitSeparators(value))
                        : normalizeElectricityQuantity(value)
                    );
                  }}
                />
              )}
            </FormControl>
            {name === 'postalCode' ? (
              <FormDescription>{tSettingsForms('postalCodeHelp', locale)}</FormDescription>
            ) : name === 'totalKwh' ? (
              <FormDescription>
                {simpleElectricityOrderText('quantityHint', locale)}
              </FormDescription>
            ) : name !== 'responseNote' ? (
              <FormDescription className="sr-only">{copy('help')}</FormDescription>
            ) : null}
            <FormMessage />
          </FormItem>
        )}
      />
    );
  };
  const fieldFeedback = (
    <>
      <FormDescription className="sr-only">{copy('help')}</FormDescription>
      <FormMessage />
    </>
  );
  if (!live) return <p role="alert">{t('electricity.order.revision.error', locale)}</p>;
  return (
    <section className="min-w-0 space-y-3" dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      <Form {...form}>
        <form
          noValidate
          data-testid="electricity-revision-form"
          onSubmit={(event) => void preview(event)}
          onFocus={keepRecordFieldVisible}
          className={recordEditorFormSurface}
          hidden={!!currentReview}
        >
          <div className="space-y-1 border-b bg-muted/25 px-4 py-3 sm:px-5">
            <h2 ref={editorHeading} tabIndex={-1} className="scroll-mt-20 text-base font-semibold">
              {t('electricity.order.revision.title', locale)}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('electricity.order.revision.description', locale)}
            </p>
          </div>
          <div className="space-y-4 px-4 py-4 sm:px-5">
            {advanced ? (
              <>
                <section className="space-y-2" aria-labelledby="revision-delivery-dates">
                  <h3 id="revision-delivery-dates" className="text-sm font-semibold">
                    {t('electricity.advanced.stepDates', locale)}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t('electricity.advanced.deliveryTimeZone', locale)}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(['start', 'end'] as const).map((boundary) => {
                      const beginning = boundary === 'start';
                      const name = beginning ? 'startAt' : 'endAt';
                      const limit = beginning ? firstStartDay : lastEndDay;
                      const issue = dateIssue?.field === boundary ? dateIssue : undefined;
                      const labelId = `revision-${boundary}-label`;
                      return (
                        <FormField
                          key={name}
                          control={form.control}
                          name={name}
                          render={({ field, fieldState }) => {
                            const instant = parseJalaliDateTime(field.value);
                            return (
                              <FormItem id={`revision-${boundary}-date`}>
                                <FormLabel id={labelId}>
                                  {t(`electricity.advanced.${boundary}`, locale)}
                                </FormLabel>
                                <FormControl>
                                  <RevisionDateControl
                                    locale={locale}
                                    timezone="Asia/Tehran"
                                    disabled={locked}
                                    minDate={beginning ? firstStartDay : firstEndDay}
                                    maxDate={beginning ? undefined : lastEndDay}
                                    aria-invalid={issue ? true : undefined}
                                    value={instant ? new Date(instant) : undefined}
                                    onChange={(date) =>
                                      field.onChange(date ? formatJalaliDateTime(date) : '')
                                    }
                                    onBlur={field.onBlur}
                                    triggerProps={{
                                      ref: field.ref,
                                      'aria-required': true,
                                      'aria-labelledby': labelId,
                                    }}
                                  />
                                </FormControl>
                                <FormDescription className={limit || issue ? 'text-xs' : 'sr-only'}>
                                  {limit
                                    ? advancedElectricityFormText(
                                        beginning ? 'earliestDeliveryDay' : 'latestDeliveryDay',
                                        locale
                                      ).replace('{date}', dateFormatter.format(limit))
                                    : copy('help')}
                                  {issue && !fieldState.error && (
                                    <span className="block text-destructive">
                                      {advancedElectricityFormText(issue.reason, locale)}
                                    </span>
                                  )}
                                </FormDescription>
                                <FormMessage />
                              </FormItem>
                            );
                          }}
                        />
                      );
                    })}
                  </div>
                </section>
                <fieldset className="min-w-0 space-y-2" aria-describedby="revision-quantities-help">
                  <legend className="text-sm font-medium">
                    {t('electricity.advanced.stepProducts', locale)}
                  </legend>
                  <p id="revision-quantities-help" className="text-sm text-muted-foreground">
                    {copy('quantitiesHelp')} {simpleElectricityOrderText('quantityHint', locale)}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {systemKeys.map((key) =>
                      key === 'green' && mandatoryGreen ? (
                        <div key={key}>
                          <p className="text-sm">
                            {t('electricity.advanced.greenDerived', locale)}
                          </p>
                        </div>
                      ) : (
                        text(
                          systemFields[key],
                          `${order.lines?.find((line) => line.systemKey === key)?.title?.[locale] ?? t(`electricity.order.revision.${key}`, locale)} (kWh)`,
                          `revision-${key.replace('_', '-')}`
                        )
                      )
                    )}
                  </div>
                </fieldset>
              </>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="period"
                  render={({ field }) => (
                    <FormItem id="revision-period">
                      <FormLabel>{t('electricity.order.period.selection', locale)}</FormLabel>
                      <FormControl>
                        <NativeSelect
                          {...field}
                          aria-required="true"
                          className="w-full"
                          disabled={locked || !periods.length}
                        >
                          {periods.map((option) => (
                            <option key={option.key} value={option.key}>
                              {t(periodLabels[option.key], locale)}
                            </option>
                          ))}
                        </NativeSelect>
                      </FormControl>
                      {fieldFeedback}
                    </FormItem>
                  )}
                />
                {text('totalKwh', t('electricity.order.quantity', locale), 'revision-quantity')}
              </div>
            )}
            <fieldset className="min-w-0 space-y-2.5 border-t pt-3">
              <legend className="pe-2 text-sm font-semibold">
                {t('electricity.order.deliveryAddress', locale)}
              </legend>
              <ElectricitySavedAddressFill
                key={scopeKey}
                profileId={order.profileId}
                locale={locale}
                disabled={locked}
                onSelect={(address) => {
                  if (lock.owner || scope.current !== scopeKey) return;
                  setSavedAddress({ scopeKey, address });
                  form.setValue('provinceId', address.provinceId, { shouldDirty: true });
                  form.setValue('cityId', address.cityId, { shouldDirty: true });
                  form.setValue('fullAddress', address.fullAddress, { shouldDirty: true });
                  form.setValue('postalCode', address.postalCode, { shouldDirty: true });
                  form.clearErrors(['provinceId', 'cityId', 'fullAddress', 'postalCode']);
                }}
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="provinceId"
                  render={({ field }) => (
                    <FormItem id="revision-province">
                      <FormLabel>{t('electricity.order.revision.province', locale)}</FormLabel>
                      <FormControl>
                        <GeographyPicker
                          kind="province"
                          locale={locale}
                          inputRef={field.ref}
                          onBlur={field.onBlur}
                          options={provinces}
                          selected={provinceId}
                          savedLabel={
                            savedLocationLabels?.province ||
                            (provinceId && provinceId === order.provinceId
                              ? t('electricity.order.revision.currentProvince', locale)
                              : undefined)
                          }
                          loading={provinceOptions.loading}
                          disabled={locked || !provinceOptions.ready}
                          onChange={(id) => {
                            if (id === provinceId) return;
                            field.onChange(id);
                            form.setValue('cityId', '', {
                              shouldValidate: !!form.formState.touchedFields.cityId,
                            });
                          }}
                        />
                      </FormControl>
                      {fieldFeedback}
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cityId"
                  render={({ field }) => (
                    <FormItem id="revision-city">
                      <FormLabel>{t('electricity.order.revision.city', locale)}</FormLabel>
                      <FormControl>
                        <GeographyPicker
                          key={provinceId}
                          kind="city"
                          locale={locale}
                          inputRef={field.ref}
                          onBlur={field.onBlur}
                          options={cities}
                          selected={cityId}
                          hasProvince={!!provinceId}
                          savedLabel={
                            savedLocationLabels?.city ||
                            (cityId && cityId === order.cityId && provinceId === order.provinceId
                              ? t('electricity.order.revision.currentCity', locale)
                              : undefined)
                          }
                          loading={cityOptions.loading}
                          disabled={locked || !cityOptions.ready}
                          onChange={field.onChange}
                        />
                      </FormControl>
                      {fieldFeedback}
                    </FormItem>
                  )}
                />
              </div>
              <GeographyLoadError
                {...provinceOptions}
                message={t('settings.addresses.error.loadProvinces', locale)}
                locale={locale}
                testId="electricity-revision-province-retry"
              />
              <GeographyLoadError
                {...cityOptions}
                message={t('settings.addresses.error.loadCities', locale)}
                locale={locale}
                testId="electricity-revision-city-retry"
              />
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.5fr)]">
                {text(
                  'fullAddress',
                  t('settings.addresses.form.fullAddress', locale),
                  'revision-address'
                )}
                {text(
                  'postalCode',
                  t('electricity.order.correction.postalCode', locale),
                  'revision-postal'
                )}
              </div>
            </fieldset>
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              {text(
                'responseNote',
                t('electricity.order.correction.responseNote', locale),
                'revision-note'
              )}
              <FormField
                control={form.control}
                name="giftCode"
                render={({ field, fieldState }) => (
                  <FormItem id="revision-gift" className="min-w-0">
                    <FormLabel>{t('electricity.order.giftCode', locale)}</FormLabel>
                    <div className="flex min-w-0 items-start gap-2">
                      <FormControl>
                        <GiftCodeInput
                          {...field}
                          dir="auto"
                          spellCheck={false}
                          autoComplete="off"
                          disabled={locked}
                          className="min-w-0 flex-1"
                          onChange={(event) => {
                            field.onChange(event);
                            if (fieldState.error?.type === 'server') form.clearErrors('giftCode');
                          }}
                        />
                      </FormControl>
                      {field.value && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={locked}
                          className="min-h-11 shrink-0 px-2"
                          onClick={() => {
                            field.onChange('');
                            form.clearErrors('giftCode');
                            form.setFocus('giftCode');
                          }}
                        >
                          {t('electricity.order.clearGiftCode', locale)}
                        </Button>
                      )}
                    </div>
                    <FormDescription>{electricityRevisionGift[locale].help}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            {error || form.formState.errors.root ? (
              <p role="alert" className="text-sm text-destructive">
                {form.formState.errors.root?.validation?.message ??
                  t('electricity.order.revision.error', locale)}
              </p>
            ) : null}
            {lock.owner === 'address' ? <p role="status">{copy('busy')}</p> : null}
            {!optionsReady && !optionsError && (
              <LoadingStatus>{t('electricity.order.period.loading', locale)}</LoadingStatus>
            )}
          </div>
          <StickyRecordEditorActions>
            {optionsError ? (
              <Button
                type="button"
                data-testid="electricity-revision-options-retry"
                variant="outline"
                disabled={busy || locked || optionsPending.current || !!attempt.current}
                onClick={retryOptions}
              >
                {t('electricity.order.retry', locale)}
              </Button>
            ) : null}
            <Button
              type="submit"
              loading={busy}
              disabled={
                busy || locked || !optionsReady || !locationValid || (!advanced && !periods.length)
              }
            >
              {matchingReview
                ? electricityReturnToReview[locale]
                : t('electricity.order.revision.preview', locale)}
            </Button>
          </StickyRecordEditorActions>
        </form>
      </Form>
      {currentReview ? (
        <section
          aria-labelledby={reviewHeadingId}
          data-testid="electricity-revision-review"
          className="min-w-0 space-y-3"
        >
          <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h2
              id={reviewHeadingId}
              ref={reviewHeading}
              tabIndex={-1}
              className="scroll-mt-20 text-base font-semibold"
            >
              {t('electricity.order.revision.review', locale)}
            </h2>
            <Button
              type="button"
              variant="ghost"
              disabled={busy || locked}
              onClick={() => {
                focusEditor.current = true;
                setEditing(true);
              }}
            >
              {t('electricity.order.revision.backToEditing', locale)}
            </Button>
          </header>
          <div className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start">
            <FinancialReviewSummary
              compact
              totalFirst
              title={t('electricity.order.revision.breakdown', locale)}
              rows={[
                {
                  id: 'current-total',
                  label: t('electricity.order.revision.currentTotal', locale),
                  value: numbers.money(order.totalIrR),
                },
                ...currentReview.lines.map((line) => ({
                  id: line.systemKey,
                  label: `${t(`electricity.order.revision.${line.systemKey}`, locale)} · ${numbers.irrDigits(line.quantityKwh)} kWh`,
                  value: numbers.money(line.subtotalIrR),
                })),
                {
                  id: 'subtotal',
                  label: t('electricity.order.detail.subtotal', locale),
                  value: numbers.money(currentReview.subtotalIrR),
                },
                {
                  id: 'discount',
                  label: t('electricity.order.detail.giftDiscount', locale),
                  value: numbers.money(currentReview.discountIrR),
                },
                {
                  id: 'vat',
                  label: t('electricity.order.vat', locale),
                  value: numbers.money(currentReview.vatIrR),
                },
              ]}
              total={{
                label: t('electricity.order.revision.revisedTotal', locale),
                value: numbers.money(currentReview.totalIrR),
              }}
              notice={t('electricity.order.revision.replacesInvoice', locale)}
            />
            <ElectricityRevisionOrderReview
              order={order}
              quote={currentReview}
              giftCode={fields.giftCode.trim()}
              {...revisionEdits}
              provinces={provinces}
              cities={cities}
            />
          </div>
          <OrderWalletBalance
            profileId={order.profileId}
            total={currentReview.totalIrR}
            scopeKey={JSON.stringify([scopeKey, currentReview.reviewDigest])}
          />
          <div className="rounded-xl border bg-card">
            <div className="space-y-3 p-3 sm:p-4">
              <ConfirmationFields gate={financialGate} disabled={busy || locked} />
              {unconfirmed && (
                <p role="alert" className="text-sm text-destructive">
                  {copy('uncertain')}
                </p>
              )}
            </div>
            <StickyRecordEditorActions>
              {unconfirmed ? (
                <Button
                  ref={retryButton}
                  type="button"
                  data-testid="electricity-revision-retry"
                  variant="outline"
                  loading={busy}
                  disabled={busy}
                  onClick={() => void retry()}
                >
                  {copy('retry')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="warning"
                  loading={busy}
                  disabled={busy || locked || !financialGate.allowed}
                  onClick={() => void resubmit()}
                >
                  {t('electricity.order.correction.submit', locale)}
                </Button>
              )}
            </StickyRecordEditorActions>
          </div>
        </section>
      ) : null}
    </section>
  );
}
