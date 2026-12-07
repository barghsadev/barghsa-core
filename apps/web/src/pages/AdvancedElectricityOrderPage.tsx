import { CheckoutGiftCode } from '../components/CheckoutGiftCode.js';
import { CheckoutGiftQuoteError, throwIfCheckoutGiftRejected } from '../lib/checkout-gift-error.js';
import {
  SavedServiceAddressPicker,
  savedAddressSearchThreshold,
} from '../components/SavedServiceAddressPicker.js';
import { electricityDraftPath } from '../lib/electricity-draft.js';
import { takeSavedOrderAddress } from '../lib/order-address-handoff.js';
import { ConfirmationFields } from '@barghsa/ui';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { commercialFetch as fetch } from '../lib/commercial-fetch.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useBlocker, useNavigate } from '@tanstack/react-router';
import { LoadingStatus, Button, Card, CardContent, DateTimePicker, Input } from '@barghsa/ui';
import { CatalogueFieldFeedback } from '../components/CatalogueEditorFeedback.js';
import { t } from '@barghsa/i18n/app';
import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { isValidContractDuration, isValidLeadTimeDays } from '@barghsa/shared/admin';
import { toast } from '../lib/toast-api.js';
import { AdvancedElectricityReview } from '../components/AdvancedElectricityReview.js';
import {
  WizardDraftAddressNotice,
  wizardActionSurface,
  wizardChoiceCard,
  wizardChoiceRadio,
} from '../components/FormWizard.js';
import { ValidatedFormWizard } from '../components/ValidatedFormWizard.js';
import { useWizardForm, type WizardFieldBinding } from '../hooks/useWizardForm.js';
import { z } from 'zod';
import { WalletFundingPrompt } from '../components/WalletFundingPrompt.js';
import { ElectricityQuoteErrorNotice } from '../components/ElectricityQuoteErrorNotice.js';
import { ElectricityFinancialReviewSummary } from '../components/ElectricityFinancialReviewSummary.js';
import type { ElectricityContractTermsSnapshot } from '../components/ElectricityContractTerms.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useWizardStep } from '../hooks/useWizardStep.js';
import { electricityOrderReceipt } from '../lib/form-receipt.js';
import {
  defaultIntakeAddressId,
  readIntakeAddresses,
  type IntakeAddress,
} from '../lib/service-intake-records.js';
import {
  isElectricityCatalogue,
  type ElectricityCatalogueProduct,
} from '../lib/electricity-catalogue.js';
import {
  ElectricityDraftRecovery,
  useElectricityDraftPersistence,
} from './electricity-draft-persistence.js';
import { useReviewedSubmission } from '../hooks/useReviewedSubmission.js';
import { SubmissionRecovery } from '../components/SubmissionRecovery.js';
import {
  formatJalaliDateTime,
  jalaliDayAfterMonths,
  parseJalaliDateTime,
} from '../lib/jalali-date-time.js';
import {
  isPositiveElectricityQuantity,
  normalizeElectricityQuantity,
} from '../lib/electricity-quantity.js';
import { advancedElectricityFormText } from '../lib/advanced-electricity-form-text.js';
import {
  ElectricityQuotePreviewError,
  electricityQuoteError,
} from '../lib/electricity-quote-error.js';

type Key = 'thermal' | 'green' | 'free_market' | 'energy_saving';
const keys: Key[] = ['thermal', 'green', 'free_market', 'energy_saving'];
const quantityFormat = /^\d{0,19}$/;
const orderable = (product: ElectricityCatalogueProduct) =>
  product.orderable && product.status === 'active' && !!product.price;
const hasQuantity = (quantity: string) => /[1-9]/.test(quantity);
function hasUnavailableQuantity(
  products: ElectricityCatalogueProduct[],
  quantities: Record<Key, string>,
  mandatoryGreenEnabled: boolean
) {
  return products.some(
    (product) =>
      !(mandatoryGreenEnabled && product.systemKey === 'green') &&
      !orderable(product) &&
      hasQuantity(quantities[product.systemKey])
  );
}
// Existing links and server drafts may still refer to the former price-only stage.
const advancePastPrice = (step: number) => (step === 3 ? 4 : step);
export type AdvancedElectricityQuote = {
  reviewDigest: string;
  contractTemplate?: ElectricityContractTermsSnapshot | null;
  periodStart: string;
  periodEnd: string;
  durationHours: string;
  totalKwh: string;
  averagePowerKw: string;
  greenRuleApplies: boolean;
  mandatoryGreenEnabled: boolean;
  walletBalanceIrR: string;
  lines: Array<{
    systemKey: Key;
    quantityKwh: string;
    unitPriceIrR: string;
    subtotalIrR: string;
    discountIrR: string;
    vatIrR: string;
    totalIrR: string;
  }>;
  subtotalIrR: string;
  discountIrR: string;
  vatIrR: string;
  totalIrR: string;
};
type Quote = AdvancedElectricityQuote;
type DeliveryLimits = { leadTimeDays: number; maxContractDuration: number };
type Draft = {
  currentStep: number;
  data: {
    startAt?: string;
    endAt?: string;
    quantities: Partial<Record<Key, string>>;
    giftCode?: string;
    addressId?: string;
  } | null;
};
const emptyQuantities: Record<Key, string> = {
  thermal: '',
  green: '',
  free_market: '',
  energy_saving: '',
};
const LeaveDialog = lazy(() => import('../components/WizardLeaveDialog.js'));
const dayMs = 86_400_000;
const iranCivil = new Intl.DateTimeFormat('en-US-u-ca-gregory', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function civilDay(date: Date): number {
  const fields = Object.fromEntries(
    iranCivil
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)])
  );
  return Date.UTC(fields.year!, fields.month! - 1, fields.day!);
}

function invalidPeriod(
  start: string,
  end: string,
  options: { limits: DeliveryLimits } | null,
  now = new Date()
) {
  const startAt = parseJalaliDateTime(start),
    endAt = parseJalaliDateTime(end);
  if (!options || !startAt) return { field: 'start', reason: 'deliveryStartRequired' } as const;
  const startTime = new Date(startAt);
  if (startTime < now) return { field: 'start', reason: 'deliveryStartInPast' } as const;
  if (civilDay(startTime) < civilDay(now) + options.limits.leadTimeDays * dayMs)
    return { field: 'start', reason: 'deliveryStartTooSoon' } as const;
  if (!endAt) return { field: 'end', reason: 'deliveryEndRequired' } as const;
  if (new Date(endAt) <= startTime)
    return { field: 'end', reason: 'deliveryEndBeforeStart' } as const;
  const months =
    (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(end.slice(5, 7)) -
    Number(start.slice(5, 7));
  if (
    months > options.limits.maxContractDuration ||
    (months === options.limits.maxContractDuration && end.slice(8) > start.slice(8))
  )
    return { field: 'end', reason: 'deliveryEndAfterLimit' } as const;
  return undefined;
}

function suggestedDeliveryPeriod(limits: DeliveryLimits, now: Date) {
  const firstDay = civilDay(now) + Math.max(1, limits.leadTimeDays) * dayMs;
  const midnight = (offset: number) => {
    // UTC noon identifies the Tehran calendar date even when local midnight is on the prior UTC day.
    const date = new Date(firstDay + offset * dayMs + dayMs / 2);
    return `${formatJalaliDateTime(date).slice(0, 10)}T00:00`;
  };
  const start = midnight(0);
  const thirtyDays = midnight(30);
  // A four-week period fits even when the configured maximum is one short Jalali month.
  const end = invalidPeriod(start, thirtyDays, { limits }, now) ? midnight(28) : thirtyDays;
  return { start, end };
}

export function JalaliTimeInput({
  id,
  label,
  value,
  onChange,
  binding,
  minDate,
  maxDate,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  binding?: WizardFieldBinding;
  minDate?: Date | undefined;
  maxDate?: Date | undefined;
}) {
  const locale = useLocale();
  const instant = parseJalaliDateTime(value);
  return (
    <DateTimePicker
      id={id}
      label={label}
      triggerProps={{ ...binding, 'aria-required': true }}
      {...(binding ? { onBlur: binding.onBlur } : {})}
      locale={locale}
      timezone="Asia/Tehran"
      compactLabel
      minDate={minDate}
      maxDate={maxDate}
      value={instant ? new Date(instant) : undefined}
      onChange={(date) => onChange(date ? formatJalaliDateTime(date) : '')}
    />
  );
}

export function AdvancedElectricityOrderPage() {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const navigate = useNavigate();
  const [profileId, setProfileId] = useState('');
  const [profileName, setProfileName] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [products, setProducts] = useState<ElectricityCatalogueProduct[]>([]);
  const [addresses, setAddresses] = useState<IntakeAddress[]>([]);
  const [options, setOptions] = useState<{
    limits: DeliveryLimits;
    mandatoryGreenEnabled: boolean;
  } | null>(null);
  const fields = useWizardForm(
    z
      .object({
        start: z.string(),
        end: z.string(),
        quantities: z.object({
          thermal: z.string(),
          green: z.string(),
          free_market: z.string(),
          energy_saving: z.string(),
        }),
        addressId: z
          .string()
          .refine(
            (value) => addresses.some((address) => address.id === value),
            t('electricity.order.selectAddress', locale)
          ),
        giftCode: z.string(),
      })
      .superRefine((value, context) => {
        const invalid = invalidPeriod(value.start, value.end, options);
        if (invalid)
          context.addIssue({
            code: 'custom',
            path: [invalid.field],
            message: advancedElectricityFormText(invalid.reason, locale),
          });
        const active = keys.filter((key) => !(key === 'green' && options?.mandatoryGreenEnabled));
        const malformed = active.filter((key) => !quantityFormat.test(value.quantities[key]));
        for (const key of malformed)
          context.addIssue({
            code: 'custom',
            path: ['quantities', key],
            message: advancedElectricityFormText('quantityFormat', locale),
          });
        if (
          !malformed.length &&
          !active.some((key) => isPositiveElectricityQuantity(value.quantities[key]))
        ) {
          const key =
            products.find((product) => orderable(product) && active.includes(product.systemKey))
              ?.systemKey ?? 'thermal';
          context.addIssue({
            code: 'custom',
            path: ['quantities', key],
            message: advancedElectricityFormText('quantityBundleRequired', locale),
          });
        }
      }),
    () => ({
      start: '',
      end: '',
      quantities: emptyQuantities,
      addressId: '',
      giftCode: '',
    })
  );
  const [start, setStart] = fields.field('start');
  const [end, setEnd] = fields.field('end');
  const [quantities, setQuantities] = fields.field('quantities');
  const [addressId, setAddressId] = fields.field('addressId');
  const [giftCode, setGiftCode] = fields.field('giftCode');
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [quoteError, setQuoteError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [bootstrapAttempt, setBootstrapAttempt] = useState(0);
  const [draftAttempt, setDraftAttempt] = useState(0);
  const drafts = useElectricityDraftPersistence('advanced');
  const { reset: resetDraft, retire: retireDraft, readRevision } = drafts;
  const saving = drafts.working;
  const [editingReviewedOrder, setEditingReviewedOrder] = useState(false);
  const quantityHeading = useRef<HTMLHeadingElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const wizard = useWizardStep('/electricity/orders/new/advanced', 5, advancePastPrice);
  const { step } = wizard;
  const command = useRef<symbol | null>(null);
  const orderSubmission = useReviewedSubmission(
    '/api/electricity/orders/advanced',
    profileId,
    electricityOrderReceipt,
    { addIdempotencyKey: true, readValidationFields: true }
  );
  const orderUnconfirmed = orderSubmission.unconfirmed;
  const held = orderUnconfirmed || !!drafts.recovery;
  const generation = useRef(0);
  const completed = useRef(false);
  const savedSignature = useRef('');
  const signature = JSON.stringify([start, end, quantities, giftCode, addressId]);
  const liveSignature = useRef(signature);
  useLayoutEffect(() => {
    liveSignature.current = signature;
  }, [signature]);
  const hasUnsavedChanges = () =>
    !loading && !loadError && liveSignature.current !== savedSignature.current;
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      current.pathname !== next.pathname &&
      !completed.current &&
      (hasUnsavedChanges() ||
        held ||
        !!command.current ||
        !!drafts.active.current ||
        fields.isPending()),
    enableBeforeUnload: () =>
      !completed.current &&
      (hasUnsavedChanges() ||
        held ||
        !!command.current ||
        !!drafts.active.current ||
        fields.isPending()),
    withResolver: true,
  });
  const activeBlocker = useRef(blocker);
  activeBlocker.current = blocker;
  const selectedAddress = addresses.find((address) => address.id === addressId);
  const savedAddressUnavailable = !!addressId && !selectedAddress;
  const startAt = useMemo(() => parseJalaliDateTime(start), [start]);
  const endAt = useMemo(() => parseJalaliDateTime(end), [end]);
  const deliveryTime = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        calendar: 'persian',
        timeZone: 'Asia/Tehran',
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [locale]
  );
  const periodRows = [
    { label: t('electricity.advanced.start', locale), date: startAt },
    { label: t('electricity.advanced.end', locale), date: endAt },
  ].map(({ label, date }) => ({
    label,
    value: date ? <time dateTime={date}>{deliveryTime.format(new Date(date))}</time> : '—',
  }));
  const quantityPayload = useMemo<Record<Key, string>>(
    () => ({
      thermal: quantities.thermal || '0',
      green: options?.mandatoryGreenEnabled ? '0' : quantities.green || '0',
      free_market: quantities.free_market || '0',
      energy_saving: quantities.energy_saving || '0',
    }),
    [quantities, options?.mandatoryGreenEnabled]
  );
  const hasMalformedQuantities = keys.some((key) => !quantityFormat.test(quantityPayload[key]));
  const quantitiesValid =
    !hasMalformedQuantities &&
    keys.some((key) => isPositiveElectricityQuantity(quantityPayload[key]));
  const unavailableSelection = hasUnavailableQuantity(
    products,
    quantities,
    options?.mandatoryGreenEnabled ?? false
  );
  const now = new Date();
  const periodIssue = invalidPeriod(start, end, options, now);
  const permittedStartDay = periodIssue?.field === 'start' ? '' : start.slice(0, 10);
  const maximumMonths = options?.limits.maxContractDuration;
  const lastEndDay = useMemo(
    () =>
      permittedStartDay && maximumMonths !== undefined
        ? jalaliDayAfterMonths(permittedStartDay, maximumMonths)
        : undefined,
    [permittedStartDay, maximumMonths]
  );
  const firstStartDay = options
    ? new Date(civilDay(now) + (options.limits.leadTimeDays + 0.5) * dayMs)
    : undefined;
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'Asia/Tehran' }),
    [locale]
  );
  const validPeriod = !periodIssue;
  const canPreview = validPeriod && quantitiesValid && !unavailableSelection;
  const unavailableHint = advancedElectricityFormText('unavailableQuantityHint', locale);
  const periodMinutes =
    validPeriod && startAt && endAt
      ? Math.floor((Date.parse(endAt) - Date.parse(startAt)) / 60_000)
      : null;
  const previewInput = useMemo(
    () => ({
      profileId,
      startAt,
      endAt,
      quantities: quantityPayload,
      ...(giftCode.trim() ? { giftCode: giftCode.trim() } : {}),
    }),
    [profileId, startAt, endAt, quantityPayload, giftCode]
  );
  const [quoted, setQuoted] = useState<{ input: typeof previewInput; price: Quote } | null>(null);
  const [rejectedGiftInput, setRejectedGiftInput] = useState<typeof previewInput | null>(null);
  const [quantityGiftRecovery, setQuantityGiftRecovery] = useState(false);
  const giftQuoteRejected = rejectedGiftInput === previewInput;
  const quote = !unavailableSelection && quoted?.input === previewInput ? quoted.price : null;
  const reviewedAddressAvailable = editingReviewedOrder && !!selectedAddress;
  const reviewingDates =
    step === 1 && reviewedAddressAvailable && quantitiesValid && !unavailableSelection;
  const returnToReview =
    reviewedAddressAvailable &&
    (step === 2 || (reviewingDates && !quoteError && !giftQuoteRejected));
  const nextStep = returnToReview ? 5 : advancePastPrice(step + 1);
  const canAdvance =
    validPeriod &&
    ((step === 1 && nextStep !== 5) || (!!quote && quantitiesValid && !quoteError)) &&
    (nextStep !== 5 || !!selectedAddress);
  const canValidateDelivery = step === 1 && !!periodIssue;
  const canValidateQuantities =
    step === 2 &&
    validPeriod &&
    !quantitiesValid &&
    !unavailableSelection &&
    products.some(
      (product) =>
        orderable(product) && (product.systemKey !== 'green' || !options?.mandatoryGreenEnabled)
    );
  const quoteStatus = quote ? null : unavailableSelection ? (
    <p role="status">{unavailableHint}</p>
  ) : quoteError ? (
    <ElectricityQuoteErrorNotice
      message={quoteError}
      onRetry={() => setQuoteVersion((version) => version + 1)}
    />
  ) : giftQuoteRejected ? (
    <p className="text-sm text-muted-foreground">
      {t('electricity.order.giftQuoteNeedsCorrection', locale)}
    </p>
  ) : (
    <p role={validPeriod && quantitiesValid ? 'status' : 'alert'}>
      {validPeriod
        ? quantitiesValid
          ? t('electricity.order.previewLoading', locale)
          : t('electricity.order.quantityInvalid', locale)
        : t('electricity.advanced.invalidPeriod', locale)}
    </p>
  );

  useEffect(() => {
    const abort = new AbortController();
    void readWithDeadline(abort.signal, async (signal) => {
      const [profile, catalogue, settings] = await Promise.all([
        fetch('/api/profiles/verification-status', { credentials: 'include', signal }),
        fetch('/api/products/electricity', { credentials: 'include', signal }),
        fetch('/api/electricity/periods/advanced', { credentials: 'include', signal }),
      ]);
      if (!profile.ok || !catalogue.ok || !settings.ok) throw new Error('Unavailable');
      return Promise.all([profile.json(), catalogue.json(), settings.json()]);
    })
      .then(([status, items, limits]) => {
        if (
          !status.activeProfileId ||
          !isElectricityCatalogue(items) ||
          !isValidContractDuration(limits?.limits?.maxContractDuration) ||
          !isValidLeadTimeDays(limits?.limits?.leadTimeDays)
        )
          throw new Error('Invalid data');
        if (abort.signal.aborted) return;
        setProfileId(status.activeProfileId);
        setProfileName(
          typeof status.activeProfileName === 'string' && status.activeProfileName.trim()
            ? status.activeProfileName.trim()
            : null
        );
        setBlocked(
          status.profileStatus === 'DRAFT' ||
            status.profileStatus === 'SUSPENDED' ||
            (status.verificationRequired && !status.isVerified)
        );
        setProducts(items);
        setOptions(limits);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setLoadError(true);
          setLoading(false);
        }
      });
    return () => abort.abort();
  }, [bootstrapAttempt]);

  useEffect(() => {
    if (!profileId || !options) return;
    const epoch = ++generation.current;
    const abort = new AbortController();
    wizard.reset();
    setEditingReviewedOrder(false);
    command.current = null;
    completed.current = false;
    resetDraft();
    setSubmitting(false);
    setLoading(true);
    void readWithDeadline(abort.signal, async (signal): Promise<[unknown, Draft]> => {
      const [addresses, draft] = await Promise.all([
        fetch(`/api/profiles/${profileId}/addresses`, { credentials: 'include', signal }),
        fetch(electricityDraftPath('advanced', profileId), {
          credentials: 'include',
          signal,
        }),
      ]);
      if (!addresses.ok || !draft.ok) throw new Error('Unavailable');
      return Promise.all([addresses.json(), draft.json()]);
    })
      .then(([addressData, draft]) => {
        if (abort.signal.aborted) return;
        const addresses = readIntakeAddresses(addressData, profileId);
        if (
          !draft ||
          !Number.isInteger(draft.currentStep) ||
          draft.currentStep < 1 ||
          draft.currentStep > 5 ||
          (draft.currentStep > 1 && !draft.data) ||
          (draft.data !== null &&
            (!draft.data ||
              typeof draft.data !== 'object' ||
              Array.isArray(draft.data) ||
              !draft.data.quantities ||
              typeof draft.data.quantities !== 'object' ||
              Array.isArray(draft.data.quantities) ||
              Object.entries(draft.data.quantities).some(
                ([key, quantity]) =>
                  !keys.includes(key as Key) ||
                  typeof quantity !== 'string' ||
                  !/^\d{1,19}$/.test(quantity)
              ) ||
              [draft.data.startAt, draft.data.endAt].some(
                (date) =>
                  date !== undefined &&
                  (typeof date !== 'string' || !Number.isFinite(Date.parse(date)))
              ) ||
              (draft.data.giftCode !== undefined && typeof draft.data.giftCode !== 'string') ||
              (draft.data.addressId !== undefined && typeof draft.data.addressId !== 'string')))
        )
          throw new Error('Invalid draft');
        readRevision(draft);
        setAddresses(addresses);
        const restoredAddress = draft.data?.addressId ?? defaultIntakeAddressId(addresses);
        const suggested = suggestedDeliveryPeriod(options.limits, new Date());
        const restoredStart = draft.data?.startAt
          ? formatJalaliDateTime(new Date(draft.data.startAt))
          : suggested.start;
        const restoredEnd = draft.data?.endAt
          ? formatJalaliDateTime(new Date(draft.data.endAt))
          : suggested.end;
        const restoredQuantities = { ...emptyQuantities, ...draft.data?.quantities };
        const restoredGift = draft.data?.giftCode ?? '';
        const currentAddress = takeSavedOrderAddress(profileId, addresses) ?? restoredAddress;
        setAddressId(currentAddress);
        setStart(restoredStart);
        setEnd(restoredEnd);
        setQuantities(restoredQuantities);
        setGiftCode(restoredGift);
        setQuantityGiftRecovery(false);
        savedSignature.current = JSON.stringify([
          restoredStart,
          restoredEnd,
          restoredQuantities,
          restoredGift,
          restoredAddress,
        ]);
        const currentAddressAvailable = addresses.some((address) => address.id === currentAddress);
        const repairQuantity =
          draft.currentStep > 2 &&
          hasUnavailableQuantity(products, restoredQuantities, options.mandatoryGreenEnabled);
        if (repairQuantity) {
          setEditingReviewedOrder(draft.currentStep === 5 && currentAddressAvailable);
          wizard.restore(invalidPeriod(restoredStart, restoredEnd, options) ? 1 : 2);
        } else {
          wizard.restore(
            draft.currentStep === 5 && !currentAddressAvailable ? 4 : draft.currentStep
          );
        }
        setLoadError(false);
        setLoading(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setLoadError(true);
          setLoading(false);
        }
      });
    return () => {
      abort.abort();
      retireDraft();
      command.current = null;
      if (generation.current === epoch) generation.current++;
    };
  }, [profileId, options, products, draftAttempt, readRevision, resetDraft, retireDraft]);

  useEffect(() => {
    setQuoted(null);
    setQuoteError('');
    setRejectedGiftInput(null);
    if (!profileId || blocked || !canPreview || !options) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setQuoteError('');
      void readWithDeadline(abort.signal, async (signal) => {
        const response = await fetch('/api/electricity/preview/advanced', {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(previewInput),
        });
        if (!response.ok) {
          await throwIfCheckoutGiftRejected(response);
          throw new ElectricityQuotePreviewError(await electricityQuoteError(response, locale));
        }
        return response.json() as Promise<Quote>;
      })
        .then((value) => {
          if (!abort.signal.aborted) setQuoted({ input: previewInput, price: value });
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return;
          if (error instanceof CheckoutGiftQuoteError) {
            setRejectedGiftInput(previewInput);
            setQuantityGiftRecovery(true);
          } else
            setQuoteError(
              error instanceof ElectricityQuotePreviewError
                ? error.message
                : t('electricity.order.previewUnavailable', locale)
            );
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [profileId, blocked, canPreview, options, previewInput, locale, quoteVersion]);

  async function saveDraft(next: boolean, target = next ? nextStep : step, leave = false) {
    if (
      command.current ||
      held ||
      drafts.active.current ||
      completed.current ||
      loading ||
      loadError ||
      blocked ||
      !profileId ||
      hasMalformedQuantities ||
      target < 1 ||
      target > 5 ||
      (next && !canAdvance)
    )
      return false;
    const epoch = generation.current;
    const snapshot = signature;
    const input = {
      profileId,
      currentStep: target,
      data: {
        ...(startAt ? { startAt } : {}),
        ...(endAt ? { endAt } : {}),
        quantities: quantityPayload,
        ...(giftCode.trim() ? { giftCode: giftCode.trim() } : {}),
        ...(addressId ? { addressId } : {}),
      },
    };
    const saved = await drafts.save(
      input,
      async () => {
        if (epoch !== generation.current) return false;
        savedSignature.current = snapshot;
        if (liveSignature.current !== snapshot) return false;
        if (target !== step) {
          setEditingReviewedOrder((editing) => target <= 2 && (step === 5 || editing));
          await wizard.go(target, step);
        } else toast.success(t('electricity.order.draftSaved', locale));
        return true;
      },
      leave
    );
    if (!saved && epoch === generation.current && !drafts.unresolved.current)
      toast.error(t('electricity.order.draftSaveFailed', locale));
    return saved;
  }

  async function openAddresses() {
    if (held || drafts.active.current) return;
    if (savedSignature.current !== liveSignature.current && !(await saveDraft(false))) return;
    await navigate({
      to: '/settings/addresses/new',
      search: { returnTo: '/electricity/orders/new/advanced' },
    });
  }

  const financialGate = useRiskConfirmation(
    JSON.stringify([profileId, addressId, previewInput.giftCode, quote?.reviewDigest]),
    locale,
    'financial'
  );
  async function sendOrder(input?: object) {
    if (
      command.current ||
      drafts.active.current ||
      drafts.recovery ||
      completed.current ||
      loading ||
      loadError ||
      blocked ||
      !profileId
    )
      return;
    const token = Symbol();
    command.current = token;
    const epoch = generation.current;
    setSubmitting(true);
    const current = () => epoch === generation.current;
    try {
      const result = await orderSubmission.send(input, current);
      if (!current()) return;
      if (result.status === 'confirmed') {
        completed.current = true;
        toast.success(t('electricity.order.success.create', locale));
        await navigate({
          to: '/electricity/orders/$orderId',
          params: { orderId: result.receipt.orderId },
        }).catch(() => {});
      } else if (result.status === 'conflict') {
        setQuoteVersion((version) => version + 1);
        toast.error(t('electricity.order.reviewChanged', locale));
      } else if (result.status === 'unconfirmed') {
        toast.error(t('electricity.order.unconfirmed', locale));
      } else if (result.status === 'rejected') {
        if (giftCode.trim() && result.fields?.includes('giftCode')) {
          setQuoted(null);
          setRejectedGiftInput(previewInput);
          setQuantityGiftRecovery(true);
          document.getElementById('advanced-gift-details')?.focus();
        } else {
          toast.error(t('electricity.order.error.create', locale));
        }
      }
    } finally {
      if (command.current === token) {
        command.current = null;
        setSubmitting(false);
      }
    }
  }

  async function submit() {
    if (!financialGate.allowed || held) return;
    if (
      command.current ||
      completed.current ||
      loading ||
      loadError ||
      blocked ||
      !profileId ||
      !selectedAddress ||
      !quote ||
      !validPeriod ||
      !quantitiesValid ||
      quoteError ||
      !startAt ||
      !endAt
    )
      return;
    await sendOrder({
      ...previewInput,
      expectedQuoteDigest: quote.reviewDigest,
      address: {
        provinceId: selectedAddress.provinceId,
        cityId: selectedAddress.cityId,
        fullAddress: selectedAddress.fullAddress,
        postalCode: selectedAddress.postalCode,
      },
    });
  }

  const title = t('electricity.advanced.title', locale);
  const giftLabel = t('electricity.order.giftCode', locale);
  const giftEditor = (
    <CheckoutGiftCode
      disclosureId="advanced-gift-details"
      inputId="advanced-gift"
      summary={giftLabel}
      label={giftLabel}
      field={fields.bind('giftCode')}
      value={giftCode}
      rejected={giftQuoteRejected}
      maxLength={100}
      focusOnOpen={step === 5}
      onChange={setGiftCode}
      quotedDiscount={
        quote && !quoteError && quote.discountIrR !== '0'
          ? numbers.money(quote.discountIrR)
          : undefined
      }
    />
  );
  const statusHeading = <h1 className="sr-only">{title}</h1>;
  if (loading)
    return (
      <>
        {statusHeading}
        <LoadingStatus>{simpleElectricityOrderText('draftLoading', locale)}</LoadingStatus>
      </>
    );
  if (loadError || !profileId || !options)
    return (
      <>
        {statusHeading}
        <div role="alert" className="space-y-3">
          <p>{simpleElectricityOrderText('draftLoadFailed', locale)}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setLoading(true);
              setLoadError(false);
              if (profileId && options) setDraftAttempt((current) => current + 1);
              else setBootstrapAttempt((current) => current + 1);
            }}
          >
            {t('electricity.order.retry', locale)}
          </Button>
        </div>
      </>
    );
  if (blocked)
    return (
      <>
        {statusHeading}
        <div role="alert">{t('electricity.order.verificationRequired', locale)}</div>
      </>
    );
  const steps = [
    t('electricity.advanced.stepDates', locale),
    t('electricity.advanced.stepProducts', locale),
    t('electricity.order.step4', locale),
    t('electricity.advanced.stepConfirm', locale),
  ];
  const draftRecovery = drafts.recovery && (
    <ElectricityDraftRecovery
      phase={drafts.recovery}
      locale={locale}
      working={drafts.working}
      discardRetry={drafts.discardRetry}
      onAction={async () => {
        if (drafts.recovery === 'stale') {
          if (blocker.status === 'blocked') blocker.reset();
          setDraftAttempt((value) => value + 1);
        } else if (await drafts.recover()) {
          const latest = activeBlocker.current;
          if (latest.status === 'blocked') latest.proceed();
        }
      }}
    />
  );
  return (
    <div className="mx-auto max-w-4xl space-y-4" dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      {blocker.status === 'blocked' && (
        <Suspense>
          <LeaveDialog
            working={fields.pending || saving || submitting}
            workingLabel={t(
              submitting ? 'electricity.order.submitting' : 'electricity.order.savingDraft',
              locale
            )}
            saveDisabled={held || hasMalformedQuantities}
            errorMessage={
              orderUnconfirmed
                ? t('electricity.order.unconfirmed', locale)
                : hasMalformedQuantities
                  ? advancedElectricityFormText('quantityFixBeforeSaving', locale)
                  : undefined
            }
            onSave={() => saveDraft(false, step, true)}
            onStay={() => blocker.reset()}
            recovery={draftRecovery}
            onDiscardSaved={
              held
                ? undefined
                : async () =>
                    !!profileId &&
                    !command.current &&
                    !completed.current &&
                    drafts.discard(profileId)
            }
            onLeave={() => blocker.proceed()}
          />
        </Suspense>
      )}
      <header className="space-y-1.5" data-toast-anchor>
        <Link
          to="/electricity"
          className="inline-flex min-h-9 items-center text-sm font-medium text-primary hover:underline"
        >
          {t('electricity.catalogue.title', locale)}
        </Link>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {step === 1 && (
          <p className="text-sm text-muted-foreground">
            {t('electricity.advanced.description', locale)}
          </p>
        )}
      </header>
      {blocker.status !== 'blocked' && draftRecovery}
      {orderUnconfirmed && (
        <SubmissionRecovery busy={submitting} onRetry={() => void sendOrder()} />
      )}
      <ValidatedFormWizard
        form={fields.form}
        errorId={fields.errorId}
        onPendingChange={fields.setValidationPending}
        disabled={
          held || loading || loadError || blocked || completed.current || saving || submitting
        }
        onInvalidStep={(target) => wizard.go(target < 3 ? target : target + 1, step)}
        fields={[
          [
            { name: 'start', label: t('electricity.advanced.start', locale), inlineError: true },
            { name: 'end', label: t('electricity.advanced.end', locale), inlineError: true },
          ],
          keys.map((key) => ({
            name: `quantities.${key}` as const,
            label:
              products.find((product) => product.systemKey === key)?.title?.[locale] ??
              t('electricity.order.quantity', locale),
            inlineError: true,
          })),
          [
            { name: 'addressId', label: t('electricity.order.selectAddress', locale) },
            ...(step === 4 ? [{ name: 'giftCode' as const, label: giftLabel }] : []),
          ],
          [{ name: 'giftCode', label: giftLabel }],
        ]}
        steps={steps}
        step={step < 3 ? step : step - 1}
        compactProgress
        keepInputFocusOnAdvance={step === 1 || step === 2}
        actionsClassName={
          step === 2 || step === 4
            ? `${wizardActionSurface} max-lg:sticky max-lg:bottom-0 max-lg:z-20 max-lg:pb-[max(0.5rem,env(safe-area-inset-bottom))] [&>button]:min-h-11`
            : wizardActionSurface
        }
        actionSummary={
          (step === 2 || step === 4) && (
            <div
              role={step === 2 || quote ? 'status' : undefined}
              className="w-full text-sm lg:hidden empty:hidden"
            >
              {quote ? (
                <p className="flex flex-wrap items-baseline justify-between gap-x-2 font-semibold">
                  {t('electricity.order.total', locale)}
                  <bdi className="min-w-0 wrap-anywhere">{numbers.money(quote.totalIrR)}</bdi>
                </p>
              ) : unavailableSelection ? (
                <p className="text-muted-foreground">{unavailableHint}</p>
              ) : canPreview && !quoteError && !giftQuoteRejected ? (
                <p className="text-muted-foreground" aria-hidden={step === 4 || undefined}>
                  {t('electricity.order.previewLoading', locale)}
                </p>
              ) : null}
            </div>
          )
        }
        ariaLabel={t('electricity.order.steps', locale)}
        backLabel={t('electricity.order.back', locale)}
        saveLabel={t('electricity.order.saveDraft', locale)}
        nextLabel={t(
          returnToReview ? 'electricity.order.review' : 'electricity.order.next',
          locale
        )}
        submitLabel={t('electricity.order.submit', locale)}
        savingLabel={t('electricity.order.savingDraft', locale)}
        submittingLabel={t('electricity.order.submitting', locale)}
        saving={saving}
        submitting={submitting}
        backDisabled={held || hasMalformedQuantities}
        saveDisabled={held || completed.current || hasMalformedQuantities}
        nextDisabled={
          held || completed.current || !(canAdvance || canValidateDelivery || canValidateQuantities)
        }
        submitDisabled={
          held ||
          !financialGate.allowed ||
          completed.current ||
          !quote ||
          !selectedAddress ||
          !validPeriod ||
          !quantitiesValid ||
          !!quoteError ||
          submitting
        }
        onBack={() => void saveDraft(false, step === 4 ? 2 : step - 1)}
        onSave={() => void saveDraft(false)}
        onNext={() => saveDraft(true)}
        onSubmit={submit}
      >
        {(pending) => (
          <fieldset
            className="min-w-0"
            disabled={held || pending || saving || submitting || completed.current}
          >
            <legend className="sr-only">{t('electricity.order.steps', locale)}</legend>
            {step === 1 && (
              <Card size="sm" className="mb-3">
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {t('electricity.advanced.deliveryTimeZone', locale)}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(
                      [
                        {
                          name: 'start',
                          value: start,
                          onChange: setStart,
                          minDate: firstStartDay,
                          maxDate: undefined,
                          hint: 'earliestDeliveryDay',
                          hintDate: firstStartDay,
                        },
                        {
                          name: 'end',
                          value: end,
                          onChange: setEnd,
                          minDate: permittedStartDay && startAt ? new Date(startAt) : undefined,
                          maxDate: lastEndDay,
                          hint: 'latestDeliveryDay',
                          hintDate: lastEndDay,
                        },
                      ] as const
                    ).map(({ name, value, onChange, minDate, maxDate, hint, hintDate }) => {
                      const issue = periodIssue?.field === name ? periodIssue : undefined;
                      const errorId = fields.errorId(name);
                      const hintId = hintDate ? `advanced-${name}-day-hint` : undefined;
                      return (
                        <div key={name} className="min-w-0 space-y-1.5">
                          <JalaliTimeInput
                            id={`advanced-${name}`}
                            binding={{
                              ...fields.bind(name),
                              'aria-invalid': issue ? true : undefined,
                              'aria-describedby': issue
                                ? [errorId, hintId].filter(Boolean).join(' ')
                                : hintId,
                            }}
                            label={t(`electricity.advanced.${name}`, locale)}
                            value={value}
                            onChange={onChange}
                            minDate={minDate}
                            maxDate={maxDate}
                          />
                          {hintDate && (
                            <p id={hintId} className="px-1 text-xs text-muted-foreground">
                              {advancedElectricityFormText(hint, locale).replace(
                                '{date}',
                                dateFormatter.format(hintDate)
                              )}
                            </p>
                          )}
                          {issue && (
                            <CatalogueFieldFeedback
                              compact
                              id={errorId}
                              error={{}}
                              message={advancedElectricityFormText(issue.reason, locale)}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <dl className="space-y-1.5 rounded-lg bg-muted/45 px-3 py-2 text-xs">
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <dt className="text-muted-foreground">
                        {t('electricity.advanced.leadTime', locale)}
                      </dt>
                      <dd>
                        {t('electricity.advanced.days', locale).replace(
                          '{count}',
                          numbers.number(options.limits.leadTimeDays)
                        )}
                      </dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <dt className="text-muted-foreground">
                        {t('electricity.advanced.maximumDuration', locale)}
                      </dt>
                      <dd>
                        {t('electricity.advanced.jalaliMonths', locale).replace(
                          '{count}',
                          numbers.number(options.limits.maxContractDuration)
                        )}
                      </dd>
                    </div>
                    {periodMinutes !== null && (
                      <div className="flex flex-wrap justify-between gap-x-3 border-t pt-1.5">
                        <dt className="font-medium">
                          {t('electricity.advanced.duration', locale)}
                        </dt>
                        <dd>
                          {t('electricity.advanced.hoursMinutes', locale)
                            .replace('{hours}', numbers.number(Math.floor(periodMinutes / 60)))
                            .replace('{minutes}', numbers.number(periodMinutes % 60))}
                        </dd>
                      </div>
                    )}
                  </dl>
                  {periodIssue && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-11 whitespace-normal"
                      onClick={() => {
                        const suggested = suggestedDeliveryPeriod(options.limits, new Date());
                        setStart(suggested.start);
                        setEnd(suggested.end);
                        requestAnimationFrame(() =>
                          document.getElementById('advanced-start-date')?.focus()
                        );
                      }}
                    >
                      {advancedElectricityFormText('useSuggestedDeliveryDates', locale)}
                    </Button>
                  )}
                  {reviewingDates && validPeriod && quantityGiftRecovery && giftEditor}
                  {reviewingDates && validPeriod && quoteStatus}
                </CardContent>
              </Card>
            )}
            {step === 2 && (
              <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(15rem,1fr)]">
                <Card size="sm">
                  <CardContent>
                    <div className="space-y-1 pb-2">
                      <h2
                        ref={quantityHeading}
                        tabIndex={-1}
                        className="w-fit rounded-sm text-base font-semibold"
                      >
                        {t('electricity.advanced.productQuantities', locale)}
                      </h2>
                      <p id="advanced-quantity-help" className="text-sm text-muted-foreground">
                        {t('electricity.advanced.productQuantitiesHint', locale)}{' '}
                        {simpleElectricityOrderText('quantityHint', locale)}
                      </p>
                    </div>
                    <div className="divide-y divide-border">
                      {products.map((product) => {
                        const key = product.systemKey;
                        const locked = key === 'green' && options.mandatoryGreenEnabled;
                        const unavailable = !orderable(product);
                        const fieldName = `quantities.${key}` as const;
                        const amount = quantities[key];
                        const removeUnavailable = unavailable && !locked && hasQuantity(amount);
                        const title =
                          product.title?.[locale] ?? t(`electricity.catalogue.${key}`, locale);
                        const line = quote?.lines.find((item) => item.systemKey === key);
                        const binding = locked ? undefined : fields.bind(fieldName);
                        const detailsId = `advanced-${key}-details`;
                        const errorId = fields.errorId(fieldName);
                        const errorMessage =
                          locked || unavailable
                            ? undefined
                            : !quantityFormat.test(amount)
                              ? advancedElectricityFormText('quantityFormat', locale)
                              : !quantitiesValid &&
                                  !hasMalformedQuantities &&
                                  binding?.['aria-invalid']
                                ? advancedElectricityFormText('quantityBundleRequired', locale)
                                : undefined;
                        return (
                          <div
                            key={key}
                            className="grid grid-cols-[minmax(0,1fr)_minmax(5.5rem,clamp(6rem,35%,9rem))] items-start gap-2 py-3 sm:gap-4"
                          >
                            <div className="min-w-0 space-y-1">
                              {!unavailable ? (
                                <label
                                  htmlFor={`advanced-${key}`}
                                  className="block text-sm font-medium"
                                >
                                  {title}
                                </label>
                              ) : (
                                <p className="text-sm font-medium">{title}</p>
                              )}
                              <div
                                id={detailsId}
                                className="space-y-0.5 text-xs text-muted-foreground"
                              >
                                {unavailable ? (
                                  <p>{t('electricity.catalogue.unavailable', locale)}</p>
                                ) : (
                                  <>
                                    <p>
                                      <bdi>{numbers.money(product.price!)}</bdi>{' '}
                                      <bdi dir="ltr">/ kWh</bdi>
                                    </p>
                                    {locked ? (
                                      <p>{t('electricity.advanced.greenDerived', locale)}</p>
                                    ) : (
                                      <p>
                                        <bdi dir="ltr">
                                          {numbers.irrDigits(product.limits.minKwh)}–
                                          {product.limits.maxKwh === '0'
                                            ? '∞'
                                            : numbers.irrDigits(product.limits.maxKwh)}{' '}
                                          kWh
                                        </bdi>
                                      </p>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                            {!unavailable && (
                              <div className="min-w-0 space-y-1">
                                <Input
                                  id={`advanced-${key}`}
                                  {...binding}
                                  aria-describedby={[
                                    detailsId,
                                    !locked && 'advanced-quantity-help',
                                    errorMessage && errorId,
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                                  type="text"
                                  aria-invalid={errorMessage ? true : undefined}
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  dir="ltr"
                                  className="tabular-nums"
                                  value={locked ? (line?.quantityKwh ?? '0') : amount}
                                  disabled={locked}
                                  aria-readonly={locked}
                                  onChange={(event) => {
                                    const next = normalizeElectricityQuantity(event.target.value);
                                    setQuantities((current) => ({ ...current, [key]: next }));
                                  }}
                                />
                                {line && (
                                  <p className="text-end text-xs tabular-nums wrap-anywhere">
                                    <bdi>{numbers.money(line.subtotalIrR)}</bdi>
                                  </p>
                                )}
                              </div>
                            )}
                            {errorMessage && (
                              <div className="col-span-full">
                                <CatalogueFieldFeedback
                                  compact
                                  id={errorId}
                                  error={{}}
                                  message={errorMessage}
                                />
                              </div>
                            )}
                            {removeUnavailable && (
                              <div className="col-span-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md bg-muted/45 px-3 py-2">
                                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                                  <span className="text-muted-foreground">
                                    {advancedElectricityFormText('savedQuantity', locale)}
                                  </span>
                                  <bdi dir="ltr">{numbers.irrDigits(amount)} kWh</bdi>
                                </p>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="min-h-11"
                                  aria-label={advancedElectricityFormText(
                                    'removeUnavailableProduct',
                                    locale
                                  ).replace('{product}', title)}
                                  onClick={() => {
                                    quantityHeading.current?.focus();
                                    setQuantities((current) => ({ ...current, [key]: '' }));
                                  }}
                                >
                                  {advancedElectricityFormText('removeUnavailableQuantity', locale)}
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {quantityGiftRecovery && giftEditor}
                  </CardContent>
                </Card>
                <aside
                  aria-labelledby="advanced-quote-title"
                  className={quoteError ? 'min-w-0' : 'hidden min-w-0 lg:block'}
                >
                  <Card size="sm" className="bg-primary/5 ring-primary/20">
                    <CardContent className="space-y-2">
                      <h2 id="advanced-quote-title" className="text-base font-semibold">
                        {t('electricity.advanced.stepPrice', locale)}
                      </h2>
                      {quoteError ? (
                        <ElectricityQuoteErrorNotice
                          message={quoteError}
                          onRetry={() => setQuoteVersion((version) => version + 1)}
                        />
                      ) : (
                        <div role="status" className="space-y-1">
                          {quote ? (
                            <>
                              <p className="text-xs text-muted-foreground">
                                {t('electricity.order.total', locale)}
                              </p>
                              <p className="text-2xl font-semibold tabular-nums wrap-anywhere">
                                <bdi>{numbers.money(quote.totalIrR)}</bdi>
                              </p>
                              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] gap-x-2 gap-y-1 border-t pt-2 text-xs wrap-anywhere">
                                <dt className="text-muted-foreground">
                                  {t('electricity.order.quantity', locale)}
                                </dt>
                                <dd className="text-end">
                                  <bdi>{numbers.irrDigits(quote.totalKwh)}</bdi>
                                </dd>
                                <dt className="text-muted-foreground">
                                  {t('electricity.order.vat', locale)}
                                </dt>
                                <dd className="text-end">
                                  <bdi>{numbers.money(quote.vatIrR)}</bdi>
                                </dd>
                                {quote.discountIrR !== '0' && (
                                  <>
                                    <dt className="text-muted-foreground">
                                      {t('electricity.order.discount', locale)}
                                    </dt>
                                    <dd className="text-end">
                                      <bdi>{numbers.money(quote.discountIrR)}</bdi>
                                    </dd>
                                  </>
                                )}
                              </dl>
                            </>
                          ) : (
                            <p className="text-sm text-muted-foreground">
                              {unavailableSelection
                                ? unavailableHint
                                : giftQuoteRejected
                                  ? t('electricity.order.giftQuoteNeedsCorrection', locale)
                                  : hasMalformedQuantities
                                    ? advancedElectricityFormText('quantityFixBeforeQuote', locale)
                                    : t(
                                        canPreview
                                          ? 'electricity.order.previewLoading'
                                          : 'electricity.advanced.quotePrompt',
                                        locale
                                      )}
                            </p>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </aside>
              </div>
            )}
            {step === 4 && (
              <Card size="sm" className="mb-3">
                <CardContent className="space-y-3">
                  <h2 id="advanced-address-title" className="font-semibold">
                    {t('electricity.order.selectAddress', locale)}
                  </h2>
                  {savedAddressUnavailable && <WizardDraftAddressNotice />}
                  {addresses.length >= savedAddressSearchThreshold ? (
                    <SavedServiceAddressPicker
                      id="advanced-saved-address"
                      label={t('electricity.order.selectAddress', locale)}
                      addresses={addresses}
                      selected={addressId}
                      disabled={held || pending || saving || submitting || completed.current}
                      field={fields.bind('addressId')}
                      locale={locale}
                      unavailableNoticeId={
                        savedAddressUnavailable ? 'draft-address-unavailable' : undefined
                      }
                      onChange={setAddressId}
                    />
                  ) : addresses.length > 0 ? (
                    <div
                      role="radiogroup"
                      aria-labelledby="advanced-address-title"
                      aria-describedby={
                        savedAddressUnavailable ? 'draft-address-unavailable' : undefined
                      }
                      aria-required="true"
                      className="space-y-2"
                    >
                      {addresses.map((address) => (
                        <label key={address.id} className={wizardChoiceCard}>
                          <input
                            type="radio"
                            {...fields.bind('addressId')}
                            className={wizardChoiceRadio}
                            value={address.id}
                            checked={addressId === address.id}
                            onChange={() => setAddressId(address.id)}
                          />
                          <span className="min-w-0 space-y-1 text-sm">
                            <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                              <span className="font-medium wrap-anywhere">
                                {address.fullAddress}
                              </span>
                              {address.mainAddress && (
                                <span className="rounded-md bg-muted px-1.5 text-xs text-muted-foreground">
                                  {t('electricity.order.mainAddress', locale)}
                                </span>
                              )}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {t('electricity.order.postalCode', locale)}{' '}
                              <bdi>{address.postalCode}</bdi>
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p role="status" className="text-sm text-muted-foreground">
                      {t('electricity.order.noAddresses', locale)}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void openAddresses()}
                  >
                    {t('electricity.order.addAddress', locale)}
                  </Button>
                </CardContent>
              </Card>
            )}
            {(step === 4 || step === 5) && (
              <Card size="sm" className="mb-3">
                <CardContent className="space-y-3">
                  {step === 4 && giftEditor}
                  {step === 5 ? (
                    <AdvancedElectricityReview
                      quote={quote}
                      quantities={quantityPayload}
                      quantitiesValid={quantitiesValid}
                      periodRows={periodRows}
                      address={selectedAddress}
                      giftEditor={giftEditor}
                      profile={profileName || profileId}
                      quoteStatus={quoteStatus}
                      editDisabled={saving || submitting || completed.current}
                      onEdit={(target) => void saveDraft(false, target)}
                    />
                  ) : quote ? (
                    <>
                      <ElectricityFinancialReviewSummary quote={quote} locale={locale} expandable />
                      <dl className="grid gap-x-4 gap-y-2 text-sm min-[375px]:grid-cols-2">
                        {periodRows.map(({ label, value }) => (
                          <div key={label}>
                            <dt className="text-xs text-muted-foreground">{label}</dt>
                            <dd className="font-medium">{value}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                        <span>
                          {t('electricity.order.quantity', locale)}{' '}
                          <bdi>{numbers.irrDigits(quote.totalKwh)} kWh</bdi>
                        </span>
                        <span>
                          {t('electricity.order.averagePower', locale)}{' '}
                          <bdi dir="ltr">{quote.averagePowerKw} kW</bdi>
                        </span>
                        <bdi dir="ltr">{quote.durationHours} h</bdi>
                      </p>
                      {quote.greenRuleApplies && (
                        <p>{t('electricity.order.mandatoryGreen', locale)}</p>
                      )}
                    </>
                  ) : (
                    quoteStatus
                  )}
                  {quote && (
                    <p className="text-sm">
                      {t('electricity.order.walletBalance', locale)}:{' '}
                      {numbers.money(quote.walletBalanceIrR)}
                    </p>
                  )}
                  {step === 5 && quote && (
                    <WalletFundingPrompt balance={quote.walletBalanceIrR} total={quote.totalIrR} />
                  )}
                </CardContent>
              </Card>
            )}
            {step === 5 && (
              <ConfirmationFields
                gate={financialGate}
                disabled={submitting || !quote || !!quoteError}
              />
            )}
          </fieldset>
        )}
      </ValidatedFormWizard>
    </div>
  );
}
