import {
  savingAddressResumeState,
  takeSavedOrderAddress,
  takeSavingAddressResume,
} from '../lib/order-address-handoff.js';
import { CheckoutGiftCode } from '../components/CheckoutGiftCode.js';
import { CheckoutGiftQuoteError, throwIfCheckoutGiftRejected } from '../lib/checkout-gift-error.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { toast } from '../lib/toast-api.js';
import { CommandFeedback } from '../components/CommandFeedback.js';
import { CatalogueFieldFeedback } from '../components/CatalogueEditorFeedback.js';
import { SubmissionRecovery } from '../components/SubmissionRecovery.js';
import SavingsOrderReview from '../components/SavingsOrderReview.js';
import { ConfirmationFields } from '@barghsa/ui';
import { FormField } from '@barghsa/ui/form';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { useOwnedIntakeRead } from '../hooks/useOwnedIntakeRead.js';
import { queryKeys } from '../lib/query-keys.js';
import { commercialFetch as fetch } from '../lib/commercial-fetch.js';
import {
  WizardDraftAddressNotice,
  wizardActionSurface,
  wizardChoiceCard as choiceCard,
  wizardChoiceRadio as choiceRadio,
} from '../components/FormWizard.js';
import { ValidatedFormWizard } from '../components/ValidatedFormWizard.js';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { z } from 'zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronDown } from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  LoadingStatus,
  Button,
  Card,
  CardContent,
  Input,
  ListSearchInput,
  buttonVariants,
  cn,
} from '@barghsa/ui';
import { t } from '@barghsa/i18n/app';
import { useWizardStep } from '../hooks/useWizardStep.js';
import { useWizardDraftProtection } from '../hooks/useWizardDraftProtection.js';
import { useReviewedSubmission } from '../hooks/useReviewedSubmission.js';
import { uuidReference } from '../lib/form-receipt.js';
import { tSavingIntake } from '@barghsa/i18n/saving-intake';
import { withCsrf } from '../lib/csrf.js';
import { normalizeProfileDigits, stripDigitSeparators } from '../lib/profile-digits.js';
import { catalogueSearchText } from '../lib/catalogue-search.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useFormDraft, type DraftSchema } from '../hooks/useFormDraft.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { getProfileContextRevision, useProfileContextRevision } from '../lib/profile-context.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import {
  SavedServiceAddressPicker,
  savedAddressSearchThreshold,
} from '../components/SavedServiceAddressPicker.js';
import {
  parseSavingCatalogue,
  type SavingPlan as Plan,
  type SavingProduct as Product,
} from '../lib/customer-saving-catalogue.js';
import {
  defaultIntakeAddressId,
  readIntakeProfile,
  readIntakeAddresses,
  type IntakeAddress as Address,
} from '../lib/service-intake-records.js';

export interface SavingQuote {
  reviewDigest: string;
  plan: { id: string; title: Product['title'] };
  hardware: { id: string; title: Product['title'] };
  billIdentifier: string;
  address: {
    id: string;
    province_id: string;
    city_id: string;
    full_address: string;
    postal_code: string;
  };
  agreement: { versionId: string; title: string; body: string };
  subtotalIrR: string;
  discountIrR: string;
  vatIrR: string;
  totalIrR: string;
  lines: Array<{
    type: string;
    title: { fa: string; en: string };
    amountIrR: string;
    discountIrR: string;
    vatIrR: string;
  }>;
}
interface Draft {
  planId: string;
  hardwareId: string;
  billIdentifier: string;
  addressId: string;
  giftCode: string;
}
const billIdentifierPattern = /^[0-9]{6,13}$/;

function canChooseHardware(hardware: Product | undefined) {
  return (
    hardware?.status === 'active' &&
    hardware.price !== null &&
    BigInt(hardware.price) > 0n &&
    (!hardware.stock_tracking || (hardware.available_count ?? 0) > 0)
  );
}

function onlyHardwareId(plan: Plan | undefined) {
  const choices = plan?.available ? plan.hardware.filter(canChooseHardware) : [];
  return choices.length === 1 ? choices[0]?.id : undefined;
}

function SavingCatalogueOption({
  title,
  price,
  description,
  availability,
  children,
  locale,
}: {
  title: string;
  price: string;
  description?: string | undefined;
  availability?: string | undefined;
  children: ReactNode;
  locale: 'en' | 'fa';
}) {
  const summaryText = description?.trim().replace(/\s+/gu, ' ') ?? '';
  const hasDetails = summaryText.length > 96;
  const descriptionLabel = tSavingIntake('fullDescription', locale);

  return (
    <div className="min-w-0">
      <label className={cn(choiceCard, 'pointer-coarse:min-h-11', hasDetails && 'rounded-b-none')}>
        {children}
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <bdi className="text-sm font-medium wrap-anywhere">{title}</bdi>
            <bdi className="text-sm font-medium wrap-anywhere">{price}</bdi>
          </span>
          {availability && (
            <span className="block text-xs text-muted-foreground">{availability}</span>
          )}
          {summaryText && !hasDetails && (
            <span dir="auto" className="block text-xs wrap-anywhere text-muted-foreground">
              {summaryText}
            </span>
          )}
        </span>
      </label>
      {hasDetails && (
        <details className="group rounded-b-lg border border-t-0 bg-card">
          <summary
            aria-label={`${descriptionLabel} · ${title}`}
            className="cursor-pointer list-none rounded-b-lg px-3 py-2 text-xs hover:bg-muted/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
          >
            <span
              dir="auto"
              className="mb-1 line-clamp-1 wrap-anywhere text-muted-foreground group-open:hidden"
            >
              {summaryText}
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-primary">
              {descriptionLabel}
              <ChevronDown
                aria-hidden="true"
                className="size-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              />
            </span>
          </summary>
          <p dir="auto" className="border-t px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere">
            {description}
          </p>
        </details>
      )}
    </div>
  );
}

function SavingCatalogueChoices<T extends Product>({
  items,
  selected,
  kind,
  labelledBy,
  describedBy,
  invalid,
  renderItem,
}: {
  items: T[];
  selected: string;
  kind: 'plan' | 'equipment';
  labelledBy: string;
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  renderItem: (item: T) => ReactNode;
}) {
  const locale = useLocale();
  const [query, setQuery] = useState('');
  const searchable = items.length > 4;
  const terms = searchable ? catalogueSearchText(query).split(' ').filter(Boolean) : [];
  const results = terms.length
    ? items.filter(({ title, description }) => {
        const text = catalogueSearchText(
          `${title.en} ${title.fa} ${description?.en ?? ''} ${description?.fa ?? ''}`
        );
        return terms.every((term) => text.includes(term));
      })
    : items;
  const pinned = results.some(({ id }) => id === selected)
    ? undefined
    : items.find(({ id }) => id === selected);
  const groupId = `${labelledBy}-options`;
  const hasChoices = !!pinned || results.length > 0;

  return (
    <>
      {searchable && (
        <ListSearchInput
          label={tSavingIntake(kind === 'plan' ? 'searchPlans' : 'searchEquipment', locale)}
          value={query}
          maxLength={120}
          aria-controls={groupId}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
      )}
      <div
        id={groupId}
        role={hasChoices ? 'radiogroup' : undefined}
        aria-labelledby={hasChoices ? labelledBy : undefined}
        aria-describedby={hasChoices ? describedBy : undefined}
        aria-invalid={hasChoices ? invalid : undefined}
        aria-required={hasChoices ? true : undefined}
        className={
          searchable && hasChoices
            ? 'max-h-56 space-y-2 overflow-y-auto scroll-py-1 p-0.5 sm:max-h-72'
            : 'space-y-2'
        }
      >
        {pinned && renderItem(pinned)}
        {results.map(renderItem)}
      </div>
      {terms.length > 0 && !results.length && (
        <p role="status" className="text-sm text-muted-foreground">
          {tSavingIntake(kind === 'plan' ? 'noMatchingPlans' : 'noMatchingEquipment', locale)}
        </p>
      )}
    </>
  );
}

const draftSchema: DraftSchema<Draft> = {
  safeParse(value) {
    if (!value || typeof value !== 'object') return { success: false };
    const data = value as Record<string, unknown>;
    if (
      ['planId', 'hardwareId', 'billIdentifier', 'addressId', 'giftCode'].some(
        (key) => typeof data[key] !== 'string'
      )
    )
      return { success: false };
    return { success: true, data: data as unknown as Draft };
  },
};

async function postJson<T>(
  url: string,
  body: unknown,
  signal: AbortSignal | null = null
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: withCsrf({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    await throwIfCheckoutGiftRejected(response);
    throw new Error(`Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

function OptionalBillVerification({
  profileId,
  billIdentifier,
  valid,
}: {
  profileId: string | null;
  billIdentifier: string;
  valid: boolean;
}) {
  const locale = useLocale();
  const profileRevision = useProfileContextRevision();
  const request = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<'verifyingBill' | 'verified' | 'manualReview'>();
  useEffect(() => () => request.current?.abort(), []);

  async function verify() {
    if (!valid || !profileId || request.current || getProfileContextRevision() !== profileRevision)
      return;
    const controller = new AbortController();
    request.current = controller;
    setStatus('verifyingBill');
    let outcome: 'verified' | 'manualReview' = 'manualReview';
    try {
      const result = await readWithDeadline(controller.signal, (signal) =>
        postJson<{ status: string }>(
          '/api/saving/orders/verify-bill',
          { profileId, billIdentifier },
          signal
        )
      );
      if (result.status === 'verified') outcome = 'verified';
    } catch {
      // The customer can continue while staff review the bill.
    } finally {
      request.current = null;
      if (!controller.signal.aborted && getProfileContextRevision() === profileRevision)
        setStatus(outcome);
    }
  }

  return (
    <div>
      <Button
        type="button"
        size="sm"
        variant="link"
        className="h-auto min-h-8 whitespace-normal px-0 text-start pointer-coarse:min-h-11"
        disabled={!valid || !profileId || status === 'verifyingBill'}
        onClick={() => void verify()}
      >
        {tSavingIntake('verifyBill', locale)}
      </Button>
      {status && (
        <p role="status" className="text-xs text-muted-foreground">
          {tSavingIntake(status, locale)}
        </p>
      )}
    </div>
  );
}

const LeaveDialog = lazy(() => import('../components/WizardLeaveDialog.js'));

export function SavingsOrderPage({ preferredPlanId }: { preferredPlanId?: string } = {}) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return (
    <OwnedSavingsOrderPage
      key={JSON.stringify([actor, revision])}
      preferredPlanId={preferredPlanId}
    />
  );
}
function OwnedSavingsOrderPage({ preferredPlanId }: { preferredPlanId: string | undefined }) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const navigate = useNavigate();
  const copy = (key: string) => tSavingIntake(key, locale);
  const title = (product: Pick<Product, 'title'>) =>
    product.title[locale] || product.title.en || product.title.fa;
  const [profileId, setProfileId] = useState<string | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const availablePlans = useMemo(() => plans.filter((plan) => plan.available), [plans]);
  const hasAvailablePlans = availablePlans.length > 0;
  const heading = useRef<HTMLHeadingElement>(null);
  const availabilityRetryButton = useRef<HTMLButtonElement>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [addressLoading, setAddressLoading] = useState(true);
  const [loadError, setLoadError] = useState<'intake' | 'addresses' | null>(null);
  const [intakeAttempt, setIntakeAttempt] = useState(0);
  const [addressAttempt, setAddressAttempt] = useState(0);
  const wizard = useWizardStep('/savings/orders/new', 3);
  const { step } = wizard;
  const [duplicate, setDuplicate] = useState<{
    duplicate: boolean;
    preventActiveDuplicates: boolean;
    existingOrderId: string | null;
  } | null>(null);
  const invalidField = t('formWizard.invalidField', locale);
  const fields = useWizardForm(
    z
      .object({
        planId: z.string(),
        hardwareId: z.string(),
        hardwareConfirmed: z.boolean(),
        billIdentifier: z.string().regex(billIdentifierPattern, copy('invalidBill')),
        duplicateAcknowledged: z.boolean(),
        addressId: z
          .string()
          .refine((id) => addresses.some((address) => address.id === id), invalidField),
        agreementAccepted: z.boolean().refine(Boolean, invalidField),
        giftCode: z.string(),
        appliedGiftCode: z.string(),
        submitForReview: z.boolean().refine(Boolean, invalidField),
      })
      .superRefine((value, context) => {
        const plan = plans.find((item) => item.id === value.planId);
        if (!plan?.available)
          context.addIssue({ code: 'custom', path: ['planId'], message: invalidField });
        const hardware = plan?.hardware.find((item) => item.id === value.hardwareId);
        if (!canChooseHardware(hardware))
          context.addIssue({ code: 'custom', path: ['hardwareId'], message: invalidField });
        if (!value.hardwareConfirmed)
          context.addIssue({
            code: 'custom',
            path: ['hardwareConfirmed'],
            message: copy('confirmHardwareRequired'),
          });
        if (
          duplicate?.duplicate &&
          (duplicate.preventActiveDuplicates || !value.duplicateAcknowledged)
        )
          context.addIssue({
            code: 'custom',
            path: ['duplicateAcknowledged'],
            message: invalidField,
          });
        if (value.giftCode.trim() !== value.appliedGiftCode)
          context.addIssue({
            code: 'custom',
            path: ['giftCode'],
            message: t('electricity.order.applyGiftFirst', locale),
          });
      }),
    {
      planId: '',
      hardwareId: '',
      hardwareConfirmed: false,
      billIdentifier: '',
      duplicateAcknowledged: false,
      addressId: '',
      agreementAccepted: false,
      giftCode: '',
      appliedGiftCode: '',
      submitForReview: false,
    }
  );
  const [planId, setPlanId] = fields.field('planId');
  const [suggestedPlanId, setSuggestedPlanId] = useState<string>();
  const [hardwareId, setHardwareId] = fields.field('hardwareId');
  // Keep the saved equipment value independent of disabled radios.
  const hardwareBinding = fields.bind('hardwareId');
  const [hardwareConfirmed, setHardwareConfirmed] = fields.field('hardwareConfirmed');
  const [billIdentifier, setBillIdentifier] = fields.field('billIdentifier');
  const validBill = billIdentifierPattern.test(billIdentifier);
  const invalidBill =
    (billIdentifier !== '' && !validBill) || fields.form.getFieldState('billIdentifier').invalid;
  const [duplicateAcknowledged, setDuplicateAcknowledged] = fields.field('duplicateAcknowledged');
  const [duplicateChecking, setDuplicateChecking] = useState(false);
  const [duplicateError, setDuplicateError] = useState(false);
  const [duplicateRevision, setDuplicateRevision] = useState(0);
  const [addressId, setAddressId] = fields.field('addressId');
  const savedAddressUnavailable =
    !addressLoading &&
    !loadError &&
    !!addressId &&
    !addresses.some((item) => item.id === addressId);
  const addressHeading = useRef<HTMLHeadingElement>(null);
  const openingAddress = useRef(false);
  const focusReturnedAddress = useRef(false);
  const [agreementAccepted, setAgreementAccepted] = fields.field('agreementAccepted');
  const [giftCode, setGiftCode] = fields.field('giftCode');
  const [appliedGiftCode, setAppliedGiftCode] = fields.field('appliedGiftCode');
  const [quotePacket, setQuotePacket] = useState<{ key: string; value: SavingQuote } | null>(null);
  const [quoteError, setQuoteError] = useState(false);
  const [rejectedGiftQuote, setRejectedGiftQuote] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteRevision, setQuoteRevision] = useState(0);
  const [submitForReview, setSubmitForReview] = fields.field('submitForReview');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const submission = useReviewedSubmission(
    '/api/saving/orders',
    profileId,
    (value) => uuidReference((value as { savingOrderId?: unknown } | null)?.savingOrderId),
    { addIdempotencyKey: true, readValidationFields: true }
  );
  const hydratedProfile = useRef<string | null>(null);
  const actorId = useAccountUser();
  const contextRevision = useProfileContextRevision();
  const readIntake = useOwnedIntakeRead(JSON.stringify([actorId, contextRevision]));
  const intakeScope = useMemo(
    () => ({
      context: 'account' as const,
      ownerId: actorId ?? 'current-session',
      accountId: actorId,
      revision: contextRevision,
    }),
    [actorId, contextRevision]
  );
  const [draftSaved, setDraftSaved] = useState(false);
  const draftKey =
    profileId && hasAvailablePlans
      ? `/api/saving/orders/draft?profileId=${encodeURIComponent(profileId)}`
      : null;
  const {
    draft,
    loading: draftLoading,
    error: draftError,
    save: saveDraft,
    retry: retryDraft,
  } = useFormDraft(draftKey, draftSchema);
  // Server step 3 records completed hardware selection while the bill is still being entered.
  const saveWizardDraft = useCallback(
    (stage: number, data: Draft) =>
      saveDraft(
        stage === 2 && !billIdentifierPattern.test(data.billIdentifier) ? 3 : stage * 2,
        data
      ),
    [saveDraft]
  );
  const currentDraft = useMemo(
    () => ({ planId, hardwareId, billIdentifier, addressId, giftCode }),
    [planId, hardwareId, billIdentifier, addressId, giftCode]
  );
  const protection = useWizardDraftProtection({
    profileId,
    data: currentDraft,
    step,
    ready: !!draft && !loading && !loadError && !addressLoading && !draftLoading && !draftError,
    saveDraft: saveWizardDraft,
    go: wizard.go,
    unconfirmed: submission.unconfirmed,
  });
  const savingDraft = protection.busy;
  const draftSaveError = protection.saveError;
  const selectedPlan = useMemo(() => plans.find((plan) => plan.id === planId), [plans, planId]);
  const savedPlanUnavailable = !!planId && !selectedPlan?.available;
  const suggestedPlan = plans.find((plan) => plan.id === suggestedPlanId && plan.available);
  const selectedHardware = selectedPlan?.hardware.find((item) => item.id === hardwareId);
  const canConfirmHardware = canChooseHardware(selectedHardware);
  const planPrice = selectedPlan?.price;
  const hardwarePrice = selectedHardware?.price;
  const packageSubtotal =
    step === 1 &&
    selectedPlan?.available &&
    canConfirmHardware &&
    planPrice &&
    hardwarePrice &&
    BigInt(planPrice) > 0n
      ? BigInt(planPrice) + BigInt(hardwarePrice)
      : null;
  const singleHardwareSelected = onlyHardwareId(selectedPlan) === hardwareId;
  const steps = ['stepPackage', 'stepInstallation', 'stepReview'];
  const agreementVersionId = selectedPlan?.agreement?.versionId;
  const quoteKey = JSON.stringify([
    profileId,
    planId,
    hardwareId,
    billIdentifier,
    addressId,
    agreementVersionId,
    appliedGiftCode,
    quoteRevision,
  ]);
  const quote = step === 3 && quotePacket?.key === quoteKey ? quotePacket.value : null;
  const giftQuoteRejected = rejectedGiftQuote === quoteKey;
  useEffect(() => {
    setAgreementAccepted(false);
    setSubmitForReview(false);
  }, [quote?.reviewDigest]);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [profile, catalogue] = await Promise.all([
          readIntake<unknown>(
            queryKeys.profiles.authority(intakeScope, 'saving-intake-profile'),
            '/api/profiles',
            'load',
            { credentials: 'include', signal: controller.signal }
          ),
          readIntake<unknown>(
            queryKeys.catalogue.detail(intakeScope, 'saving-intake-plans'),
            '/api/saving/plans',
            'load',
            { credentials: 'include', signal: controller.signal }
          ),
        ]);
        if (controller.signal.aborted) return;
        const plans = parseSavingCatalogue(catalogue);
        if (!plans) throw new Error('Invalid saving plans');
        const active = readIntakeProfile(profile);
        if (active && active.type !== 'INDIVIDUAL' && active.type !== 'LEGAL') {
          throw new Error('Invalid saving profile type');
        }
        setProfileId(active?.type === 'INDIVIDUAL' ? active.id : null);
        setPlans(plans);
        if (
          active?.type === 'INDIVIDUAL' &&
          plans.some((plan) => plan.available) &&
          document.activeElement === availabilityRetryButton.current
        ) {
          heading.current?.focus();
        }
      } catch {
        if (!controller.signal.aborted) setLoadError('intake');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [readIntake, intakeScope, intakeAttempt]);

  useEffect(() => {
    if (!profileId || !hasAvailablePlans) return;
    const controller = new AbortController();
    void readIntake<unknown>(
      queryKeys.profiles.list(
        { ...intakeScope, context: 'customer', ownerId: profileId },
        new URLSearchParams({ owner: 'saving-intake-addresses' })
      ),
      `/api/profiles/${encodeURIComponent(profileId)}/addresses`,
      'addresses',
      { credentials: 'include', signal: controller.signal }
    )
      .then((result) => {
        if (!controller.signal.aborted) {
          const addresses = readIntakeAddresses(result, profileId);
          setAddresses(addresses);
          setAddressId((current) => current || defaultIntakeAddressId(addresses));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError('addresses');
      })
      .finally(() => {
        if (!controller.signal.aborted) setAddressLoading(false);
      });
    return () => controller.abort();
  }, [profileId, hasAvailablePlans, readIntake, intakeScope, addressAttempt]);

  function retryAvailability() {
    setLoading(true);
    setLoadError(null);
    setIntakeAttempt((attempt) => attempt + 1);
  }

  function retryIntakeRead() {
    if (loadError === 'intake') retryAvailability();
    else if (loadError === 'addresses') {
      setAddressLoading(true);
      setLoadError(null);
      setAddressAttempt((attempt) => attempt + 1);
    }
  }

  useEffect(() => {
    if (
      !profileId ||
      !draft ||
      loading ||
      addressLoading ||
      loadError ||
      hydratedProfile.current === profileId
    )
      return;
    hydratedProfile.current = profileId;
    const saved = draft.data;
    const returned = takeSavedOrderAddress(profileId, addresses);
    const resume = takeSavingAddressResume();
    const savedPlan = availablePlans.find((plan) => plan.id === saved?.planId);
    const restoredInstallation =
      saved &&
      resume?.profileId === profileId &&
      resume.planId === saved.planId &&
      resume.hardwareId === saved.hardwareId &&
      (draft.currentStep === 3 || draft.currentStep === 4) &&
      canChooseHardware(savedPlan?.hardware.find((item) => item.id === saved.hardwareId));
    const restoredStep = restoredInstallation ? 2 : 1;
    const linkedPlan = availablePlans.find((item) => item.id === preferredPlanId);
    const initialPlan = linkedPlan ?? (availablePlans.length === 1 ? availablePlans[0] : undefined);
    const initialHardwareId = onlyHardwareId(initialPlan) ?? '';
    if (saved) {
      setPlanId(saved.planId);
      setHardwareId(saved.hardwareId);
      setBillIdentifier(saved.billIdentifier);
      setAddressId((current) => returned || saved.addressId || current);
      setGiftCode(saved.giftCode);
      if (linkedPlan && linkedPlan.id !== saved.planId) setSuggestedPlanId(linkedPlan.id);
    } else if (initialPlan) {
      setPlanId(initialPlan.id);
      setHardwareId(initialHardwareId);
    }
    if (!saved && returned) setAddressId(returned);
    // Return to installation only after this wizard opened the shared address page.
    if (restoredInstallation) {
      setHardwareConfirmed(true);
      focusReturnedAddress.current = true;
    }
    wizard.restore(restoredStep);
    const baseline = saved
      ? { ...saved, addressId: saved.addressId || currentDraft.addressId }
      : { ...currentDraft, planId: initialPlan?.id ?? '', hardwareId: initialHardwareId };
    protection.markSaved(baseline, restoredStep);
  }, [
    profileId,
    draft,
    loading,
    addressLoading,
    addresses,
    loadError,
    currentDraft,
    availablePlans,
    preferredPlanId,
    wizard.restore,
    protection.markSaved,
  ]);
  useEffect(() => {
    if (step !== 2 || !focusReturnedAddress.current) return;
    const target = addressHeading.current;
    if (target) {
      focusReturnedAddress.current = false;
      target.focus();
    }
  }, [step]);
  function choosePlan(id: string) {
    setPlanId(id);
    setSuggestedPlanId(undefined);
    setHardwareId(onlyHardwareId(plans.find((plan) => plan.id === id)) ?? '');
    setHardwareConfirmed(false);
    setAgreementAccepted(false);
  }

  useEffect(() => {
    if (step > 1 && !hardwareConfirmed) wizard.restore(1);
  }, [step, hardwareConfirmed, wizard.restore]);
  async function saveNow() {
    const saved = await protection.save();
    if (saved) {
      setDraftSaved(true);
      toast.success(t('electricity.order.draftSaved', locale));
    }
    return saved;
  }
  async function advanceStep() {
    if (!canNext) return;
    if (step === 2) setQuotePacket(null);
    await protection.save(step + 1);
  }

  async function openAddress() {
    if (
      openingAddress.current ||
      protection.busy ||
      !profileId ||
      !draft ||
      addressLoading ||
      loadError ||
      !hardwareConfirmed ||
      fields.isPending() ||
      submission.unconfirmed
    )
      return;
    openingAddress.current = true;
    try {
      if (protection.dirty && !(await protection.save())) return;
      if (getProfileContextRevision() !== contextRevision) return;
      const state = savingAddressResumeState(profileId, planId, hardwareId);
      // Preserve the installation step on the checkout entry for browser Back.
      window.history.replaceState({ ...window.history.state, ...state }, '');
      await navigate({
        to: '/settings/addresses/new',
        search: { returnTo: '/savings/orders/new' },
        state,
      });
    } finally {
      openingAddress.current = false;
    }
  }
  useEffect(() => {
    if (step !== 3 || !profileId || !agreementVersionId || !selectedHardware || !addressId) return;
    const controller = new AbortController();
    setQuotePacket(null);
    setQuoteError(false);
    setRejectedGiftQuote(null);
    setQuoting(true);
    void readWithDeadline(controller.signal, (signal) =>
      postJson<SavingQuote>(
        '/api/saving/orders/quote',
        {
          profileId,
          savingPlanId: planId,
          hardwareProductId: hardwareId,
          billIdentifier,
          installationAddressId: addressId,
          agreementVersionId,
          ...(appliedGiftCode ? { giftCode: appliedGiftCode } : {}),
        },
        signal
      )
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          !result ||
          !/^[a-f0-9]{64}$/.test(result.reviewDigest) ||
          result.plan?.id !== planId ||
          result.hardware?.id !== hardwareId ||
          result.address?.id !== addressId ||
          result.billIdentifier !== billIdentifier ||
          result.agreement?.versionId !== agreementVersionId ||
          typeof result.agreement.body !== 'string' ||
          !Array.isArray(result.lines)
        )
          throw new Error('Invalid saving quote');
        setQuotePacket({ key: quoteKey, value: result });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof CheckoutGiftQuoteError) setRejectedGiftQuote(quoteKey);
        else setQuoteError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setQuoting(false);
      });
    return () => controller.abort();
  }, [
    step,
    profileId,
    agreementVersionId,
    selectedHardware,
    addressId,
    planId,
    hardwareId,
    billIdentifier,
    appliedGiftCode,
    quoteKey,
  ]);

  useEffect(() => {
    if (step !== 2) {
      setDuplicateChecking(false);
      return;
    }
    setDuplicate(null);
    setDuplicateAcknowledged(false);
    setDuplicateError(false);
    if (!profileId || !planId || !validBill) {
      setDuplicateChecking(false);
      return;
    }
    const controller = new AbortController();
    setDuplicateChecking(true);
    const timer = setTimeout(() => {
      void readWithDeadline(controller.signal, (signal) =>
        postJson<{
          duplicate: boolean;
          preventActiveDuplicates: boolean;
          existingOrderId: string | null;
        }>(
          '/api/saving/orders/duplicate',
          { profileId, savingPlanId: planId, billIdentifier },
          signal
        )
      )
        .then((result) => {
          if (!controller.signal.aborted) setDuplicate(result);
        })
        .catch(() => {
          if (!controller.signal.aborted) setDuplicateError(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setDuplicateChecking(false);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [step, profileId, planId, billIdentifier, duplicateRevision, validBill]);

  const canChoosePackage = !!selectedPlan?.available && canConfirmHardware && !addressLoading;
  const canReviewInstallation =
    validBill &&
    !duplicateChecking &&
    !duplicateError &&
    (duplicate?.duplicate === false ||
      (duplicate?.preventActiveDuplicates === false && duplicateAcknowledged)) &&
    !addressLoading &&
    addresses.some((address) => address.id === addressId);
  const canNext = step === 1 ? canChoosePackage && hardwareConfirmed : canReviewInstallation;
  const canValidateStep =
    step === 1
      ? canChoosePackage
      : !addressLoading &&
        addresses.length > 0 &&
        !savedAddressUnavailable &&
        (!validBill || canReviewInstallation);
  const financialGate = useRiskConfirmation(
    JSON.stringify([
      profileId,
      addressId,
      quote?.reviewDigest,
      planId,
      hardwareId,
      appliedGiftCode,
    ]),
    locale,
    'financial'
  );
  async function sendOrder(input?: object) {
    await protection.run(async (current, alive) => {
      setSubmitting(true);
      setSubmitError('');
      const ownsSubmission = () => current() && getProfileContextRevision() === contextRevision;
      try {
        const result = await submission.send(input, ownsSubmission);
        if (!ownsSubmission()) return;
        if (result.status === 'confirmed') {
          protection.completed.current = true;
          protection.blocker.reset?.();
          toast.success(copy('orderSubmitted'));
          await navigate({
            to: '/savings/orders/$orderId',
            params: { orderId: result.receipt },
          }).catch(() => {});
        } else if (result.status === 'unconfirmed') {
          toast.error(t('electricity.order.unconfirmed', locale));
        } else if (
          result.status === 'rejected' &&
          appliedGiftCode &&
          result.fields?.includes('giftCode')
        ) {
          setQuotePacket(null);
          setRejectedGiftQuote(quoteKey);
          document.getElementById('saving-gift-details')?.focus();
        } else if (result.status === 'conflict' || result.status === 'rejected') {
          if (result.status === 'conflict') {
            submission.resetPreparation();
            setQuoteRevision((value) => value + 1);
          }
          setSubmitError(copy('orderError'));
        }
      } finally {
        if (alive()) setSubmitting(false);
      }
    });
  }
  async function submit() {
    if (!financialGate.allowed || submission.unconfirmed) return;
    if (
      !profileId ||
      !selectedPlan?.available ||
      !selectedPlan.agreement ||
      !selectedHardware ||
      !hardwareConfirmed ||
      !agreementAccepted ||
      !quote ||
      quoting ||
      quoteError ||
      !submitForReview ||
      giftCode.trim() !== appliedGiftCode ||
      !addresses.some((address) => address.id === addressId)
    )
      return;
    await sendOrder({
      profileId,
      savingPlanId: planId,
      hardwareProductId: hardwareId,
      billIdentifier,
      installationAddressId: addressId,
      agreementVersionId: selectedPlan.agreement.versionId,
      ...(appliedGiftCode ? { giftCode: appliedGiftCode } : {}),
      expectedQuoteDigest: quote.reviewDigest,
      ...(duplicateAcknowledged ? { duplicateAcknowledged: true } : {}),
      agreementAccepted: true,
      hardwareConfirmed: true,
      submitForStaffReview: true,
    });
  }

  const showAvailability = !!profileId && !hasAvailablePlans;
  const showWizard =
    !loading && !showAvailability && !!profileId && !!draft && !draftLoading && !draftError;
  const commandBlocked = protection.busy || protection.completed.current || submission.unconfirmed;
  const controlsBlocked = !!loadError || commandBlocked;
  return (
    <div
      className="mx-auto w-full max-w-4xl space-y-4 py-3 sm:py-5"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {protection.blocker.status === 'blocked' && (
        <Suspense fallback={<p role="status">{copy('loading')}</p>}>
          <LeaveDialog
            onSave={saveNow}
            working={protection.busy || fields.pending}
            workingLabel={copy('loading')}
            saveDisabled={submission.unconfirmed}
            errorMessage={
              submission.unconfirmed
                ? t('electricity.order.unconfirmed', locale)
                : draftSaveError
                  ? copy('draftSaveError')
                  : undefined
            }
            onStay={() => protection.blocker.reset?.()}
            onLeave={() => protection.blocker.proceed?.()}
          />
        </Suspense>
      )}
      <header className="space-y-1" data-toast-anchor={!showWizard || undefined}>
        <Link to="/savings" className="touch-action text-sm text-primary hover:underline">
          {copy('title')}
        </Link>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold sm:text-3xl">
          {copy('orderTitle')}
        </h1>
      </header>
      {loading && !showAvailability && <LoadingStatus>{copy('loading')}</LoadingStatus>}
      {loadError && !showAvailability && (
        <div role="alert" className="space-y-2 text-destructive">
          <p>{copy(loadError === 'intake' ? 'intakeLoadError' : 'addressLoadError')}</p>
          <Button variant="outline" onClick={retryIntakeRead}>
            {copy('retry')}
          </Button>
        </div>
      )}
      {draftError && profileId && (
        <div role="alert" className="space-y-2 text-destructive">
          <p>{copy('draftLoadError')}</p>
          <Button variant="outline" onClick={retryDraft}>
            {copy('retry')}
          </Button>
        </div>
      )}
      {draftLoading && profileId && <LoadingStatus>{copy('loading')}</LoadingStatus>}
      {!loading && !loadError && !profileId && <p role="alert">{copy('profileRequired')}</p>}
      {showAvailability && (
        <Card size="sm">
          <CardContent className="space-y-3">
            <h2 className="text-lg font-semibold">{copy('planAvailability')}</h2>
            <p role="status" className="text-sm text-muted-foreground">
              {copy(loading ? 'loading' : loadError ? 'intakeLoadError' : 'empty')}
            </p>
            {plans.length > 0 && (
              <ul className="divide-y rounded-lg border px-3 text-sm">
                {plans.map((plan) => (
                  <li key={plan.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
                    <span className="font-medium wrap-anywhere">{title(plan)}</span>
                    <span className="text-muted-foreground">{copy('unavailable')}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                ref={availabilityRetryButton}
                type="button"
                disabled={loading}
                focusableWhenDisabled
                onClick={retryAvailability}
              >
                {copy('checkPlanAvailability')}
              </Button>
              <Link to="/tickets" className={buttonVariants({ variant: 'outline' })}>
                {copy('availabilitySupport')}
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
      {submission.unconfirmed && (
        <SubmissionRecovery
          history="/savings/orders"
          busy={submitting}
          onRetry={() => void sendOrder()}
        />
      )}
      {showWizard && (
        <ValidatedFormWizard
          form={fields.form}
          errorId={fields.errorId}
          onPendingChange={fields.setValidationPending}
          disabled={
            loading ||
            (step === 1 && addressLoading) ||
            draftLoading ||
            !!draftError ||
            !profileId ||
            controlsBlocked ||
            submitting
          }
          onInvalidStep={(target) => wizard.go(target, step)}
          fields={[
            [
              { name: 'planId', label: copy('choosePlan') },
              { name: 'hardwareId', label: copy('chooseHardware') },
              { name: 'hardwareConfirmed', label: copy('confirmHardware'), inlineError: true },
            ],
            [
              { name: 'billIdentifier', label: copy('billIdentifier'), inlineError: true },
              { name: 'duplicateAcknowledged', label: copy('acknowledgeDuplicate') },
              { name: 'addressId', label: copy('chooseAddress') },
            ],
            [
              { name: 'agreementAccepted', label: copy('acceptAgreement') },
              { name: 'giftCode', label: copy('giftCode'), inlineError: true },
              { name: 'submitForReview', label: copy('submitForReview') },
            ],
          ]}
          steps={steps.map(copy)}
          step={step}
          ariaLabel={copy('orderTitle')}
          anchorNotices
          compactProgress
          keepInputFocusOnAdvance
          actionsClassName={
            step === 1
              ? `${wizardActionSurface} sticky bottom-0 z-20 [&>button]:min-h-11`
              : step === 2
                ? `${wizardActionSurface} max-lg:sticky max-lg:bottom-0 max-lg:z-20 [&>button]:min-h-11`
                : wizardActionSurface
          }
          actionSummary={
            step === 1 && selectedPlan?.available && selectedHardware && canConfirmHardware ? (
              <div className="flex min-w-0 basis-full flex-wrap items-center rounded-md bg-muted/45 sm:flex-1">
                <label className="flex min-h-11 min-w-0 basis-36 grow cursor-pointer items-center gap-3 px-3 py-2 has-disabled:cursor-not-allowed">
                  <FormField
                    control={fields.form.control}
                    name="hardwareConfirmed"
                    render={({ field, fieldState }) => (
                      <input
                        type="checkbox"
                        name={field.name}
                        ref={field.ref}
                        className="size-4 shrink-0 accent-primary"
                        aria-required="true"
                        aria-labelledby="saving-confirm-hardware-label"
                        aria-invalid={fieldState.invalid || undefined}
                        aria-describedby={
                          fieldState.invalid
                            ? `saving-confirm-hardware-title ${fields.errorId('hardwareConfirmed')}`
                            : 'saving-confirm-hardware-title'
                        }
                        disabled={fields.pending || controlsBlocked || submitting}
                        checked={field.value}
                        onChange={(event) => setHardwareConfirmed(event.target.checked)}
                        onBlur={() => {
                          if (!fields.isPending()) field.onBlur();
                        }}
                      />
                    )}
                  />
                  <span className="min-w-0 space-y-0.5 text-start">
                    <span
                      id="saving-confirm-hardware-title"
                      className="block text-sm font-medium wrap-anywhere"
                    >
                      {title(selectedHardware)}
                    </span>
                    <span
                      id="saving-confirm-hardware-label"
                      className="block text-xs text-muted-foreground"
                    >
                      {copy('confirmHardware')}
                    </span>
                  </span>
                </label>
                {packageSubtotal !== null && (
                  <dl
                    id="saving-package-subtotal"
                    className="min-w-0 basis-auto px-3 py-2 text-start"
                  >
                    <dt className="text-xs text-muted-foreground">{copy('packageSubtotal')}</dt>
                    <dd>
                      <bdi
                        aria-live="polite"
                        className="text-sm font-semibold wrap-anywhere tabular-nums"
                      >
                        {numbers.money(packageSubtotal)}
                      </bdi>
                      <span className="block text-xs text-muted-foreground">
                        {copy('packageSubtotalHelp')}
                      </span>
                    </dd>
                  </dl>
                )}
                {fields.errors.hardwareConfirmed && (
                  <div className="basis-full px-3 pb-2">
                    <CatalogueFieldFeedback
                      compact
                      id={fields.errorId('hardwareConfirmed')}
                      error={fields.errors.hardwareConfirmed}
                      message={copy('confirmHardwareRequired')}
                    />
                  </div>
                )}
              </div>
            ) : undefined
          }
          backLabel={copy('back')}
          saveLabel={t('electricity.order.saveDraft', locale)}
          nextLabel={copy(step === 2 ? 'stepReview' : 'next')}
          submitLabel={copy('submit')}
          savingLabel={t('electricity.order.savingDraft', locale)}
          submittingLabel={copy('submitting')}
          saving={savingDraft}
          submitting={submitting}
          backDisabled={controlsBlocked}
          saveDisabled={controlsBlocked}
          nextDisabled={controlsBlocked || !canValidateStep}
          submitDisabled={
            controlsBlocked ||
            !financialGate.allowed ||
            !quote ||
            quoting ||
            quoteError ||
            !hardwareConfirmed ||
            !agreementAccepted ||
            !submitForReview ||
            giftCode.trim() !== appliedGiftCode
          }
          onBack={() => void protection.save(step - 1)}
          onSave={() => void saveNow()}
          onNext={advanceStep}
          onSubmit={submit}
        >
          {(pending) => (
            <Card size="sm">
              <CardContent className="space-y-4">
                <fieldset className="min-w-0 space-y-4" disabled={pending || commandBlocked}>
                  <legend className="sr-only">{copy(steps[step - 1] ?? 'orderTitle')}</legend>
                  {step === 1 && suggestedPlan && (
                    <section
                      aria-labelledby="saving-draft-plan-title"
                      className="flex min-w-0 flex-wrap items-center gap-3 rounded-lg border bg-muted/35 px-3 py-2.5 sm:px-4"
                    >
                      <div className="min-w-0 flex-1 basis-48 space-y-1">
                        <h2 id="saving-draft-plan-title" className="text-sm font-semibold">
                          {copy('draftPlanHeading')}
                        </h2>
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          {copy('draftPlanSuggestion').replace('{plan}', () =>
                            title(suggestedPlan)
                          )}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11"
                        onClick={() => {
                          choosePlan(suggestedPlan.id);
                          requestAnimationFrame(() =>
                            document.getElementById(`saving-plan-${suggestedPlan.id}`)?.focus()
                          );
                        }}
                      >
                        {copy('switchPlan')}
                      </Button>
                    </section>
                  )}
                  {step === 1 && (
                    <div
                      className={
                        selectedPlan?.available
                          ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]'
                          : undefined
                      }
                    >
                      <section className="min-w-0 space-y-2">
                        <h2 id="saving-plan-title" className="text-base font-semibold">
                          {copy('choosePlan')}
                        </h2>
                        {savedPlanUnavailable && (
                          <p
                            id="saving-plan-unavailable"
                            role="status"
                            className="text-sm text-muted-foreground"
                          >
                            {copy('savedPlanUnavailable')}
                          </p>
                        )}
                        <SavingCatalogueChoices
                          items={plans}
                          selected={planId}
                          kind="plan"
                          labelledBy="saving-plan-title"
                          describedBy={savedPlanUnavailable ? 'saving-plan-unavailable' : undefined}
                          renderItem={(plan) => (
                            <SavingCatalogueOption
                              key={plan.id}
                              title={title(plan)}
                              price={plan.price ? numbers.money(plan.price) : copy('unpriced')}
                              description={plan.description?.[locale]}
                              availability={!plan.available ? copy('unavailable') : undefined}
                              locale={locale}
                            >
                              <input
                                type="radio"
                                {...fields.bind('planId')}
                                id={`saving-plan-${plan.id}`}
                                className={choiceRadio}
                                value={plan.id}
                                checked={planId === plan.id}
                                disabled={!plan.available}
                                onChange={() => choosePlan(plan.id)}
                              />
                            </SavingCatalogueOption>
                          )}
                        />
                      </section>
                      {selectedPlan?.available && (
                        <section className="min-w-0 space-y-2 border-t pt-3 lg:border-s lg:border-t-0 lg:ps-4 lg:pt-0">
                          <h2 id="saving-hardware-title" className="text-base font-semibold">
                            {copy(singleHardwareSelected ? 'compatibleHardware' : 'chooseHardware')}
                          </h2>
                          {singleHardwareSelected && (
                            <p className="text-sm text-muted-foreground">
                              {copy('singleHardware')}
                            </p>
                          )}
                          {hardwareId && !canConfirmHardware && (
                            <p role="status" className="text-sm text-muted-foreground">
                              {copy('savedHardwareUnavailable')}
                            </p>
                          )}
                          <SavingCatalogueChoices
                            key={selectedPlan.id}
                            items={selectedPlan.hardware}
                            selected={hardwareId}
                            kind="equipment"
                            labelledBy="saving-hardware-title"
                            invalid={hardwareBinding['aria-invalid']}
                            describedBy={hardwareBinding['aria-describedby']}
                            renderItem={(item) => {
                              const outOfStock =
                                !!item.stock_tracking && (item.available_count ?? 0) < 1;
                              return (
                                <SavingCatalogueOption
                                  key={item.id}
                                  title={title(item)}
                                  price={item.price ? numbers.money(item.price) : copy('unpriced')}
                                  description={item.description?.[locale]}
                                  availability={copy(
                                    item.status !== 'active'
                                      ? 'unavailable'
                                      : outOfStock
                                        ? 'outOfStock'
                                        : !canChooseHardware(item)
                                          ? 'unavailable'
                                          : item.stock_tracking
                                            ? 'inStock'
                                            : 'stockPending'
                                  )}
                                  locale={locale}
                                >
                                  <input
                                    type="radio"
                                    name={hardwareBinding.name}
                                    onBlur={hardwareBinding.onBlur}
                                    className={choiceRadio}
                                    value={item.id}
                                    checked={hardwareId === item.id}
                                    disabled={!canChooseHardware(item)}
                                    onChange={() => {
                                      setHardwareId(item.id);
                                      setHardwareConfirmed(false);
                                    }}
                                  />
                                </SavingCatalogueOption>
                              );
                            }}
                          />
                        </section>
                      )}
                    </div>
                  )}
                  {step === 2 && (
                    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
                      <section className="min-w-0 space-y-2">
                        <h2 className="text-base font-semibold">
                          <label htmlFor="saving-bill-identifier">{copy('billIdentifier')}</label>
                        </h2>
                        <Input
                          id="saving-bill-identifier"
                          inputMode="numeric"
                          pattern="[0-9]{6,13}"
                          {...fields.bind('billIdentifier')}
                          aria-required="true"
                          aria-invalid={invalidBill || undefined}
                          aria-describedby={invalidBill ? 'saving-bill-error' : 'saving-bill-hint'}
                          value={billIdentifier}
                          onChange={(event) => {
                            setBillIdentifier(
                              normalizeProfileDigits(stripDigitSeparators(event.target.value))
                            );
                            setDuplicate(null);
                            setDuplicateAcknowledged(false);
                          }}
                          className="w-full tabular-nums"
                          dir="ltr"
                        />
                        <CatalogueFieldFeedback
                          compact
                          id={invalidBill ? 'saving-bill-error' : 'saving-bill-hint'}
                          error={invalidBill ? {} : undefined}
                          message={copy('invalidBill')}
                          hint={copy('billIdentifierHint')}
                        />
                        {duplicateError && (
                          <div role="alert" className="space-y-2 text-sm text-destructive">
                            <p>{copy('duplicateCheckError')}</p>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setDuplicateRevision((value) => value + 1)}
                            >
                              {copy('retry')}
                            </Button>
                          </div>
                        )}
                        {duplicateChecking && (
                          <p role="status" className="text-sm text-muted-foreground">
                            {copy('duplicateChecking')}
                          </p>
                        )}
                        {duplicate?.duplicate && (
                          <div
                            role="alert"
                            className="rounded-md border border-destructive/30 p-3 text-sm"
                          >
                            <p>
                              {copy(
                                !duplicate.preventActiveDuplicates
                                  ? 'duplicateAllowedNotice'
                                  : duplicate.existingOrderId
                                    ? 'duplicateOrder'
                                    : 'duplicateSupport'
                              )}
                            </p>
                            {duplicate.existingOrderId && (
                              <Link
                                to="/savings/orders/$orderId"
                                params={{ orderId: duplicate.existingOrderId }}
                                className="text-primary hover:underline"
                              >
                                {copy('openExisting')}
                              </Link>
                            )}
                            {!duplicate.preventActiveDuplicates && (
                              <label className="touch-label mt-3 flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  {...fields.bind('duplicateAcknowledged')}
                                  aria-required="true"
                                  checked={duplicateAcknowledged}
                                  onChange={(event) =>
                                    setDuplicateAcknowledged(event.target.checked)
                                  }
                                />
                                {copy('acknowledgeDuplicate')}
                              </label>
                            )}
                          </div>
                        )}
                        <OptionalBillVerification
                          key={JSON.stringify([profileId, billIdentifier])}
                          profileId={profileId}
                          billIdentifier={billIdentifier}
                          valid={validBill}
                        />
                      </section>
                      <section className="min-w-0 space-y-2 border-t pt-3 lg:border-s lg:border-t-0 lg:ps-4 lg:pt-0">
                        <h2
                          id="saving-address-title"
                          ref={addressHeading}
                          tabIndex={-1}
                          className="scroll-mt-3 text-base font-semibold"
                        >
                          {copy('chooseAddress')}
                        </h2>
                        {addressLoading && <LoadingStatus>{copy('loading')}</LoadingStatus>}
                        {savedAddressUnavailable && (
                          <WizardDraftAddressNotice focusReady={!pending && !commandBlocked} />
                        )}
                        {!addressLoading && !loadError && !addresses.length && (
                          <p role="status">{copy('noSavedAddresses')}</p>
                        )}
                        {addresses.length >= savedAddressSearchThreshold && (
                          <SavedServiceAddressPicker
                            id="saving-saved-address"
                            label={copy('chooseAddress')}
                            addresses={addresses}
                            selected={addressId}
                            disabled={pending || commandBlocked}
                            field={fields.bind('addressId')}
                            locale={locale}
                            invalid={savedAddressUnavailable || undefined}
                            unavailableNoticeId={
                              savedAddressUnavailable ? 'draft-address-unavailable' : undefined
                            }
                            onChange={setAddressId}
                          />
                        )}
                        {addresses.length > 0 && addresses.length < savedAddressSearchThreshold && (
                          <div
                            role="radiogroup"
                            aria-labelledby="saving-address-title"
                            aria-describedby={
                              savedAddressUnavailable ? 'draft-address-unavailable' : undefined
                            }
                            aria-required="true"
                            aria-invalid={savedAddressUnavailable || undefined}
                            className="space-y-2"
                          >
                            {addresses.map((address) => (
                              <label key={address.id} className={choiceCard}>
                                <input
                                  type="radio"
                                  {...fields.bind('addressId')}
                                  className={choiceRadio}
                                  value={address.id}
                                  checked={addressId === address.id}
                                  onChange={() => setAddressId(address.id)}
                                />
                                <span className="min-w-0 space-y-1 text-sm">
                                  <span className="block font-medium wrap-anywhere">
                                    {address.fullAddress}
                                  </span>
                                  <span className="block text-xs text-muted-foreground">
                                    {copy('postalCode')} <bdi>{address.postalCode}</bdi>
                                  </span>
                                </span>
                              </label>
                            ))}
                          </div>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={addressLoading || !!loadError}
                          aria-describedby={
                            savedAddressUnavailable && !addresses.length
                              ? 'draft-address-unavailable'
                              : undefined
                          }
                          onClick={() => void openAddress()}
                        >
                          {copy('newAddress')}
                        </Button>
                      </section>
                    </div>
                  )}
                  {step === 3 && (
                    <section className="space-y-4">
                      <SavingsOrderReview
                        quote={quote}
                        profileId={profileId}
                        quoting={quoting}
                        quoteError={quoteError}
                        giftQuoteRejected={giftQuoteRejected}
                        retryQuote={() => setQuoteRevision((value) => value + 1)}
                        plan={selectedPlan}
                        hardware={selectedHardware}
                        billIdentifier={billIdentifier}
                        address={addresses.find((address) => address.id === addressId)}
                        paymentControls={
                          <>
                            {profileId && (
                              <div className="rounded-lg border p-3 [&_button]:self-start">
                                <OrderWalletBalance
                                  profileId={profileId}
                                  total={quote?.totalIrR ?? '0'}
                                  checkout={{
                                    label: copy('walletBalance'),
                                    balanceField: 'availableBalance',
                                  }}
                                />
                              </div>
                            )}
                            <div data-review-section="gift">
                              <CheckoutGiftCode
                                disclosureId="saving-gift-details"
                                summary={copy('giftOptional')}
                                label={copy('giftCode')}
                                application={{
                                  label: copy('apply'),
                                  applied: appliedGiftCode,
                                  quoteReady: !!quote && !quoting && !quoteError,
                                  apply: (value) => {
                                    setAppliedGiftCode(value);
                                    setQuoteRevision((revision) => revision + 1);
                                    submission.resetPreparation();
                                  },
                                }}
                                field={fields.bind('giftCode')}
                                value={giftCode}
                                rejected={giftQuoteRejected}
                                onChange={setGiftCode}
                                quotedDiscount={
                                  appliedGiftCode && quote && quote.discountIrR !== '0'
                                    ? numbers.money(quote.discountIrR)
                                    : undefined
                                }
                              />
                            </div>
                          </>
                        }
                        agreementConsent={
                          <label className="touch-label mx-3 flex items-center gap-2.5 border-t py-2 text-sm font-medium">
                            <input
                              type="checkbox"
                              {...fields.bind('agreementAccepted')}
                              aria-required="true"
                              className="size-4 shrink-0 accent-primary"
                              checked={agreementAccepted}
                              disabled={!quote || quoting || quoteError}
                              onChange={(event) => setAgreementAccepted(event.target.checked)}
                            />
                            {copy('acceptAgreement')}
                          </label>
                        }
                        onEdit={(target) => void protection.save(target)}
                        editDisabled={pending || protection.busy || protection.completed.current}
                      />
                      <label className="touch-label flex items-center gap-2.5 rounded-lg border px-3 py-2 text-sm">
                        <input
                          type="checkbox"
                          {...fields.bind('submitForReview')}
                          aria-required="true"
                          className="size-4 shrink-0 accent-primary"
                          checked={submitForReview}
                          onChange={(event) => setSubmitForReview(event.target.checked)}
                        />
                        {copy('submitForReview')}
                      </label>
                      <CommandFeedback
                        message={submitError || null}
                        kind="error"
                        className="text-destructive"
                      />
                    </section>
                  )}
                </fieldset>
                {draftSaved && !protection.dirty && !draftSaveError && (
                  <p role="status">{t('electricity.order.draftSaved', locale)}</p>
                )}
                {draftSaveError && (
                  <p role="alert" className="text-destructive">
                    {copy('draftSaveError')}
                  </p>
                )}
                {step === 3 && (
                  <ConfirmationFields
                    gate={financialGate}
                    disabled={submitting || submission.unconfirmed}
                  />
                )}
              </CardContent>
            </Card>
          )}
        </ValidatedFormWizard>
      )}
    </div>
  );
}
