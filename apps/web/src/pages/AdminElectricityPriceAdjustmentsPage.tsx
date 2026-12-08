import {
  Calculator as TableCalculatorIcon,
  Check as TableCheckIcon,
  FileSearch,
  X as TableXIcon,
} from 'lucide-react';
import { TableActionIcon } from '../components/TableActionIcon.js';
import { Link } from '@tanstack/react-router';
import { RecordCommandGuard } from '../components/RecordCommandGuard.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import { RecordDateTimeField } from '../components/RecordDateTimeField.js';
import { CompactFieldFeedback } from '../components/CompactFieldFeedback.js';
import { RecordSummaryDisclosure } from '../components/RecordSummaryDisclosure.js';
import {
  RecordEditorDisclosure,
  RecordEditorSection,
  RecordNoteHelp,
  recordEditorField,
  recordEditorGrid,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { accountTimeInputText } from '@barghsa/i18n/account-time-input';
import { useOwnedStaffServiceRead } from '../hooks/useOwnedStaffServiceRead.js';
import { useOwnedContractRead } from '../hooks/useOwnedContractRead.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { OrderWalletBalance } from '../components/OrderWalletBalance.js';
import { OperationalQueueTable } from '../components/OperationalQueueTable.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { adminText as t } from '@barghsa/i18n/electricity-price-forms';
import { editorText, t as appText } from '@barghsa/i18n/electricity-price-forms';
import { ErrorCodes } from '@barghsa/shared/errors';
import {
  LoadingStatus,
  Button,
  buttonVariants,
  FinancialReviewSummary,
  Input,
  Textarea,
  ListPage,
  ListRefreshButton,
  TextCell,
  DateCell,
  CurrencyCell,
  LinkCell,
  StatusCell,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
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
import {
  type ElectricityPriceAdjustmentCalculation,
  type ElectricityPriceAdjustmentReview,
} from '@barghsa/shared/finance';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNavigation } from '../hooks/useNavigation.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { withCsrf } from '../lib/csrf.js';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import { staffOrderId } from '../lib/staff-order-list-query.js';
import type { ContractSummary } from '../lib/contracts.js';
import {
  percentToBps,
  priceContractNumber,
  priceEffectiveFrom,
  parseStaffPriceState,
  boundPriceReview,
  priceCalculationDigest,
  matchedPriceReceipt,
  definitivePriceRejection,
  definitiveMissingPrice,
  PRICE_PROPOSAL_NOTE_LIMITS,
  type PriceDraft,
  type PriceContractDraft,
  type StaffPriceState,
} from '../lib/electricity-price-form.js';
import type { ElectricityPriceAdjustmentRow } from '../lib/electricity-price-adjustment-row.js';
import { readWithDeadline } from '../lib/server-query-client.js';
export { percentToBps } from '../lib/electricity-price-form.js';

interface WorkspaceOwner {
  actor: string | null;
  contractId: string;
  stage: 'picker' | 'prepare' | 'command';
  attempted: boolean;
  uncertain: boolean;
}
interface WorkspaceControl {
  actor: string | null;
  cancelRead: () => void;
  blocked: () => boolean;
}
interface CapturedPriceAction {
  owner: WorkspaceOwner;
  generation: number;
  scope: string;
  action: TeamAction;
  operation: 'publish' | 'finalize' | 'cancel';
  review: ElectricityPriceAdjustmentReview | null;
  adjustment: ElectricityPriceAdjustmentRow | null;
  calculation: ElectricityPriceAdjustmentCalculation;
  calculationSha256: string;
  periodEnd: string;
  rejected: boolean;
}
const emptyDraft: PriceDraft = { percentage: '', effectiveFrom: '', reason: '', basis: '' };
function bpsToPercent(value: string, format: ReturnType<typeof useFinancialFormatting>['number']) {
  const signed = BigInt(value);
  const absolute = signed < 0n ? -signed : signed;
  const whole = format(absolute / 100n);
  const fraction = absolute % 100n;
  const decimals = fraction
    ? format(Number(fraction) / 100, { minimumFractionDigits: 2, useGrouping: false }).slice(
        format(0n, { useGrouping: false }).length
      )
    : '';
  return `${signed < 0n ? '-' : ''}${whole}${decimals}%`;
}

type PriceDecision = 'finalize' | 'cancel';
type RecordView = 'history' | 'new' | 'adjustment' | PriceDecision;
const adjustmentRoute =
  '/admin/electricity-price-adjustments/$contractId/$adjustmentId/{-$decision}';

export default function AdminElectricityPriceAdjustmentsPage(
  props: Parameters<typeof OwnedAdminElectricityPriceAdjustmentsPage>[0] = {}
) {
  const revision = useProfileContextRevision();
  return <OwnedAdminElectricityPriceAdjustmentsPage key={revision} {...props} />;
}
function OwnedAdminElectricityPriceAdjustmentsPage({
  queries,
  view,
  routeContractId,
  adjustmentId,
  onOpenContract,
  onPublished,
  onDecisionRecorded,
}: {
  queries?: ListQueryBinding;
  view?: RecordView;
  routeContractId?: string;
  adjustmentId?: string;
  onOpenContract?: (id: string) => void;
  onPublished?: (id: string) => void;
  onDecisionRecorded?: () => void;
} = {}) {
  const locale = useLocale();
  const actor = useAccountUser();
  const canBrowseContracts = useNavigation()?.paths.includes('/admin/contracts');
  const revision = useProfileContextRevision();
  const copy = (key: string) => t(`admin.electricityPrice.${key}`, locale);
  const formCopy = (key: string) => appText(`electricity.priceForm.${key}`, locale);
  const initial =
    typeof window === 'undefined'
      ? ''
      : staffOrderId(new URLSearchParams(window.location.search).get('contractId'));
  const [localContractId, setLocalContractId] = useState(initial);
  const contractId = staffOrderId(
    routeContractId ?? (queries ? (queries.query.filters.contractId ?? '') : localContractId)
  ).toLowerCase();
  const scope = JSON.stringify([actor, contractId]);
  const lookupScope = JSON.stringify([scope, !!canBrowseContracts]);
  const currentScope = useRef(lookupScope);
  currentScope.current = lookupScope;
  const readContract = useOwnedContractRead(actor, revision, undefined, lookupScope);
  const currentActor = useRef(actor);
  currentActor.current = actor;
  const owner = useRef<WorkspaceOwner | null>(null);
  const control = useRef<WorkspaceControl | null>(null);
  const [, updateOwner] = useState(0);
  if (owner.current && owner.current.actor !== actor) owner.current = null;
  const notify = () => {
    if (currentActor.current === actor) updateOwner((value) => value + 1);
  };
  const form: ReturnType<typeof useZodForm<PriceContractDraft>> = useZodForm<PriceContractDraft>(
    async () => {
      const raw = form.getValues('contractId');
      const schemas = await import('../lib/electricity-price-form-schemas.js');
      return currentScope.current === lookupScope && form.getValues('contractId') === raw
        ? schemas.priceContractSchema(
            formCopy(canBrowseContracts ? 'referenceInvalid' : 'contractInvalid'),
            canBrowseContracts
          )
        : schemas.inactivePriceContractSchema;
    },
    {
      defaultValues: { contractId },
      validationUnavailableMessage: formCopy('validationUnavailable'),
    }
  );
  useEffect(() => {
    form.reset({ contractId });
  }, [scope]);
  const selectionLocked =
    owner.current?.stage === 'command' && (owner.current.attempted || owner.current.uncertain);
  const heldContract = selectionLocked ? owner.current!.contractId : contractId;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (view) heading.current?.focus({ preventScroll: true });
  }, [view, routeContractId, adjustmentId]);
  const decision = view === 'finalize' || view === 'cancel' ? view : undefined;
  const navigationBlocked = () =>
    !!(decision && control.current?.blocked()) ||
    (owner.current?.stage === 'command' && (owner.current.attempted || owner.current.uncertain));
  const pageHeading = (
    <div className="min-w-0 space-y-1">
      {view === 'history' ? (
        <Link
          className="touch-action text-sm text-primary underline underline-offset-4"
          to="/admin/electricity-price-adjustments"
        >
          {copy('backToLookup')}
        </Link>
      ) : decision && routeContractId && adjustmentId ? (
        <Link
          className="touch-action text-sm text-primary underline underline-offset-4"
          to={adjustmentRoute}
          params={{ contractId: routeContractId, adjustmentId, decision: undefined }}
          aria-disabled={navigationBlocked() || undefined}
          onClick={(event) => {
            if (navigationBlocked()) event.preventDefault();
          }}
        >
          {copy('backToAdjustment')}
        </Link>
      ) : view && routeContractId ? (
        <Link
          className="touch-action text-sm text-primary underline underline-offset-4"
          to="/admin/electricity-price-adjustments/$contractId"
          params={{ contractId: routeContractId }}
          aria-disabled={navigationBlocked() || undefined}
          onClick={(event) => {
            if (navigationBlocked()) event.preventDefault();
          }}
        >
          {copy('backToHistory')}
        </Link>
      ) : null}
      <h1
        ref={heading}
        tabIndex={view ? -1 : undefined}
        className={
          view === 'new' ? 'w-fit text-xl font-semibold' : 'text-2xl font-semibold outline-none'
        }
      >
        {copy(
          decision ??
            (view === 'new'
              ? 'newProposal'
              : view === 'adjustment'
                ? 'adjustment'
                : view === 'history'
                  ? 'contractHistory'
                  : 'title')
        )}
      </h1>
      {routeContractId ? (
        <p className="text-sm text-muted-foreground">
          <bdi dir="ltr">{adjustmentId ?? routeContractId}</bdi>
        </p>
      ) : (
        <p className="text-muted-foreground">{copy('description')}</p>
      )}
    </div>
  );
  return (
    <section
      className={
        view === 'new' || view === 'adjustment' || decision || (!view && onOpenContract)
          ? 'mx-auto min-w-0 max-w-3xl space-y-3'
          : 'min-w-0 space-y-5'
      }
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {view && <RecordCommandGuard blocked={navigationBlocked} />}
      {view !== 'new' && !decision && <header>{pageHeading}</header>}
      {!view && (
        <Form {...form}>
          <form
            noValidate
            data-testid="electricity-price-contract-form"
            aria-label={formCopy('findContract')}
            className={`${recordEditorSurface} max-w-3xl`}
            onSubmit={(event) => {
              event.preventDefault();
              if (
                currentScope.current !== lookupScope ||
                owner.current?.stage === 'picker' ||
                (control.current?.actor === actor && control.current.blocked()) ||
                selectionLocked
              )
                return;
              if (control.current?.actor === actor) control.current.cancelRead();
              const token: WorkspaceOwner = {
                actor,
                contractId,
                stage: 'picker',
                attempted: false,
                uncertain: false,
              };
              owner.current = token;
              notify();
              const raw = form.getValues('contractId');
              const current = () =>
                currentScope.current === lookupScope &&
                owner.current === token &&
                form.getValues('contractId') === raw;
              void form
                .handleSubmit(async (draft) => {
                  if (!current() || draft.contractId !== raw) return;
                  let selected = staffOrderId(raw.trim()).toLowerCase();
                  if (!selected) {
                    const number = canBrowseContracts ? priceContractNumber(raw) : '';
                    if (!number) return;
                    const query = new URLSearchParams({
                      serviceType: 'electricity',
                      contractNumber: number,
                      limit: '2',
                    });
                    let error = 'contractNotFound';
                    try {
                      const result = await readContract<{
                        contracts: ContractSummary[];
                        nextBefore: string | null;
                      }>(`/api/admin/contracts?${query}`);
                      if (
                        result?.nextBefore === null &&
                        Array.isArray(result.contracts) &&
                        result.contracts.length === 1
                      ) {
                        const contract = result.contracts[0];
                        if (
                          contract?.serviceType === 'electricity' &&
                          contract.contractNumber === number
                        )
                          selected = staffOrderId(contract.id).toLowerCase();
                      }
                    } catch {
                      error = 'lookupFailed';
                    }
                    if (!current()) return;
                    if (!selected) {
                      form.setError(
                        'contractId',
                        { type: 'server', message: formCopy(error) },
                        { shouldFocus: true }
                      );
                      return;
                    }
                  }
                  if (onOpenContract) onOpenContract(selected);
                  else if (queries) queries.setQuery({ filters: { contractId: selected } });
                  else setLocalContractId(selected);
                })(event)
                .finally(() => {
                  if (owner.current === token) {
                    owner.current = null;
                    notify();
                  }
                });
            }}
          >
            <FormField
              control={form.control}
              name="contractId"
              render={({ field }) => (
                <FormItem
                  id="electricity-price-contract"
                  className="min-w-0 space-y-2 px-4 py-4 sm:px-6"
                >
                  <FormLabel>
                    {canBrowseContracts ? formCopy('contractReference') : copy('contractId')}
                  </FormLabel>
                  <FormDescription>
                    {formCopy(canBrowseContracts ? 'referenceHelp' : 'contractHelp')}
                  </FormDescription>
                  <div className="grid min-w-0 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div className={recordEditorField}>
                      <FormControl>
                        <Input
                          {...field}
                          aria-required="true"
                          dir="ltr"
                          autoComplete="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          disabled={selectionLocked}
                        />
                      </FormControl>
                      <FormMessage />
                    </div>
                    <Button
                      type="submit"
                      disabled={selectionLocked || form.formState.isSubmitting}
                      aria-busy={form.formState.isSubmitting || undefined}
                    >
                      {form.formState.isSubmitting ? (
                        <span
                          aria-hidden="true"
                          className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                        />
                      ) : null}
                      {copy('open')}
                    </Button>
                  </div>
                </FormItem>
              )}
            />
            {form.formState.errors.root?.validation ? (
              <p role="alert" className="px-4 pb-4 text-sm text-destructive sm:px-6">
                {formCopy('validationUnavailable')}
              </p>
            ) : null}
            {canBrowseContracts && (
              <div className="border-t px-4 py-1 sm:px-6">
                <Link
                  to="/admin/contracts"
                  search={{ serviceType: 'electricity' }}
                  className="touch-action inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                  aria-disabled={selectionLocked || form.formState.isSubmitting || undefined}
                  onClick={(event) => {
                    if (navigationBlocked() || form.formState.isSubmitting) event.preventDefault();
                  }}
                >
                  <FileSearch className="size-4 shrink-0" aria-hidden="true" />
                  {formCopy('browseContracts')}
                </Link>
              </div>
            )}
          </form>
        </Form>
      )}
      {heldContract && (view || !onOpenContract) ? (
        <PriceWorkspace
          key={JSON.stringify([actor, heldContract, view, adjustmentId])}
          contractId={heldContract}
          canBrowseContracts={!!canBrowseContracts}
          view={view}
          proposalHeading={view === 'new' || decision ? pageHeading : undefined}
          adjustmentId={adjustmentId}
          onPublished={onPublished}
          decision={decision}
          onDecisionRecorded={onDecisionRecorded}
          owner={owner}
          control={control}
          notify={notify}
          onWithdraw={() => {
            if (currentActor.current === actor) form.reset({ contractId: '' });
          }}
        />
      ) : null}
    </section>
  );
}

function PriceWorkspace({
  contractId,
  canBrowseContracts,
  owner,
  control,
  notify,
  onWithdraw,
  view,
  proposalHeading,
  adjustmentId,
  onPublished,
  decision,
  onDecisionRecorded,
}: {
  contractId: string;
  canBrowseContracts: boolean;
  view?: RecordView | undefined;
  proposalHeading?: ReactNode;
  adjustmentId?: string | undefined;
  onPublished?: ((id: string) => void) | undefined;
  decision?: PriceDecision | undefined;
  onDecisionRecorded?: (() => void) | undefined;
  owner: RefObject<WorkspaceOwner | null>;
  control: RefObject<WorkspaceControl | null>;
  notify: () => void;
  onWithdraw: () => void;
}) {
  const locale = useLocale();
  const actor = useAccountUser();
  const numbers = useFinancialFormatting(locale);
  const time = useAccountTime(locale);
  const timezone = time.status === 'ready' ? time.timezone : null;
  const currentTimezone = useRef(timezone);
  currentTimezone.current = timezone;
  const copy = (key: string) => t(`admin.electricityPrice.${key}`, locale);
  const formCopy = (key: string) => appText(`electricity.priceForm.${key}`, locale);
  const profileRevision = useProfileContextRevision();
  const readStaff = useOwnedStaffServiceRead(actor, profileRevision);
  const scope = JSON.stringify([actor, contractId]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const mounted = useRef(false);
  const [data, setData] = useState<StaffPriceState | null>(null);
  const [draftBasis, setDraftBasis] = useState<Pick<
    StaffPriceState,
    'versionId' | 'periodEnd'
  > | null>(null);
  const [inspectionId, setInspectionId] = useState<string | null>(null);
  const inspected = data?.adjustments.find((row) => row.adjustmentId === inspectionId) ?? null;
  useEffect(() => {
    if (inspectionId && !inspected)
      setInspectionId((current) => (current === inspectionId ? null : current));
  }, [inspectionId, inspected]);

  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'load' | 'forbidden' | 'recordUnavailable' | null>(
    null
  );
  const accessDenied = useRef(false);
  const reviewGeneration = useRef(0);
  const previewAbort = useRef<AbortController | null>(null);
  const readGeneration = useRef(0);
  const readAbort = useRef<AbortController | null>(null);
  const acceptedData = useRef<StaffPriceState | null>(null);
  const preparing = useRef(false);
  const pending = useRef(false);
  const captured = useRef<CapturedPriceAction | null>(null);
  const operationOwner = useRef<WorkspaceOwner | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'load' | 'save' | 'reviewError' | 'forbidden' | null>(null);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [review, setReview] = useState<ElectricityPriceAdjustmentReview | null>(null);
  const [selectedAdjustment, setSelectedAdjustment] =
    useState<ElectricityPriceAdjustmentRow | null>(null);
  const messages = {
    percentage: formCopy('percentageInvalid'),
    effectiveFrom: formCopy('dateInvalid'),
    reason: formCopy('reasonInvalid'),
    basis: formCopy('basisInvalid'),
  };
  const form: ReturnType<typeof useZodForm<PriceDraft>> = useZodForm<PriceDraft>(
    async () => {
      const raw = JSON.stringify(form.getValues());
      const generation = reviewGeneration.current;
      const deadline = acceptedData.current?.periodEnd;
      const schemas = await import('../lib/electricity-price-form-schemas.js');
      return generation === reviewGeneration.current &&
        currentScope.current === scope &&
        JSON.stringify(form.getValues()) === raw &&
        currentTimezone.current === timezone &&
        acceptedData.current?.periodEnd === deadline
        ? schemas.priceProposalSchema(
            messages,
            timezone,
            deadline
              ? {
                  periodEnd: deadline,
                  beforeEndMessage: accountTimeInputText('beforeDeliveryEnd', locale),
                  after: Date.now(),
                  afterMessage: formCopy('datePast'),
                }
              : undefined
          )
        : schemas.inactivePriceSchema;
    },
    { defaultValues: emptyDraft, validationUnavailableMessage: formCopy('validationUnavailable') }
  );
  const applyFields = useActionFieldErrors(form, messages, copy('save'));
  const hasDraft = () => Object.values(form.getValues()).some(Boolean);
  const ownedFields = (fields: unknown[]) => {
    const names: Record<string, keyof PriceDraft> = {
      percentageBps: 'percentage',
      effectiveFrom: 'effectiveFrom',
      reason: 'reason',
      contractualBasis: 'basis',
    };
    return (
      fields.length > 0 &&
      fields.every((field) => typeof field === 'string' && Object.hasOwn(names, field)) &&
      applyFields(fields.map((field) => names[field as string]!))
    );
  };
  function writeLocked() {
    const command = captured.current;
    return pending.current || !!(command && (command.owner.attempted || command.owner.uncertain));
  }
  function commandLocked() {
    return (
      preparing.current ||
      pending.current ||
      !!captured.current ||
      !!owner.current ||
      form.isSubmissionPending()
    );
  }
  function invalidate() {
    ++reviewGeneration.current;
    previewAbort.current?.abort();
    if (owner.current === operationOwner.current) {
      owner.current = null;
      notify();
    }
    operationOwner.current = null;
    captured.current = null;
    preparing.current = false;
    pending.current = false;
    setAction(null);
    setReview(null);
    setSelectedAdjustment(null);
    setSaving(false);
    setUncertain(false);
  }
  function cancelRead() {
    if (!writeLocked()) invalidate();
  }
  const controller: WorkspaceControl = { actor, cancelRead, blocked: writeLocked };
  control.current = controller;
  function withdraw(kind: 'load' | 'forbidden' | 'recordUnavailable') {
    accessDenied.current = kind === 'forbidden';
    invalidate();
    acceptedData.current = null;
    setData(null);
    form.reset(emptyDraft);
    setDraftBasis(null);
    setError(null);
    setLoadError(kind);
    setLoading(false);
    onWithdraw();
  }
  function refresh() {
    if (writeLocked() || owner.current?.stage === 'picker') return;
    if (preparing.current || decision) invalidate();
    setRevision((value) => value + 1);
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      previewAbort.current?.abort();
      ++reviewGeneration.current;
      ++readGeneration.current;
      if (owner.current === operationOwner.current) owner.current = null;
      if (control.current?.actor === actor && control.current.cancelRead === cancelRead)
        control.current = null;
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    readAbort.current = abort;
    const request = ++readGeneration.current;
    setLoading(true);
    setLoadError(null);
    const fresh = () =>
      !abort.signal.aborted &&
      mounted.current &&
      currentScope.current === scope &&
      request === readGeneration.current;
    void readStaff(
      'contracts',
      'detail',
      `/api/staff/electricity/contracts/${encodeURIComponent(contractId)}/price-adjustments` +
        (adjustmentId ? `/${encodeURIComponent(adjustmentId)}` : ''),
      abort.signal
    )
      .then(async (response) => {
        if (!fresh()) return null;
        if ([401, 403].includes(response.status)) {
          withdraw('forbidden');
          return null;
        }
        if (response.status === 404) {
          withdraw(adjustmentId ? 'recordUnavailable' : 'load');
          return null;
        }
        if (!response.ok) throw new Error('load');
        const value = parseStaffPriceState(await response.json(), contractId);
        if (
          !value ||
          (adjustmentId &&
            (value.adjustments.length !== 1 || value.adjustments[0]?.adjustmentId !== adjustmentId))
        )
          throw new Error('load');
        return value;
      })
      .then((value) => {
        if (!fresh() || !value) return;
        const previous = acceptedData.current;
        if (previous && JSON.stringify(previous) !== JSON.stringify(value) && !writeLocked()) {
          invalidate();
          if (previous.profileId !== value.profileId) {
            form.reset(emptyDraft);
            setDraftBasis(null);
          } else if (hasDraft()) {
            setDraftBasis(
              (basis) => basis ?? { versionId: previous.versionId, periodEnd: previous.periodEnd }
            );
          } else {
            setDraftBasis(null);
          }
        }
        accessDenied.current = false;
        acceptedData.current = value;
        setData(value);
      })
      .catch(() => {
        if (fresh()) setLoadError('load');
      })
      .finally(() => {
        if (fresh()) setLoading(false);
      });
    return () => abort.abort();
  }, [contractId, revision, scope, readStaff]);
  function live(command: CapturedPriceAction) {
    return (
      mounted.current &&
      !accessDenied.current &&
      captured.current === command &&
      owner.current === command.owner &&
      command.owner.actor === actor &&
      command.scope === currentScope.current &&
      command.generation === reviewGeneration.current
    );
  }
  function unconfirmed(command: CapturedPriceAction) {
    if (!live(command)) return;
    command.owner.uncertain = true;
    pending.current = false;
    setUncertain(true);
    setAction(null);
    setReview(null);
    setSelectedAdjustment(null);
    notify();
  }
  function close(command: CapturedPriceAction, ownedAction: TeamAction) {
    if (!live(command) || command.action !== ownedAction || pending.current) return;
    if (command.owner.uncertain || (command.owner.attempted && !command.rejected))
      unconfirmed(command);
    else invalidate();
  }
  function decorate(command: CapturedPriceAction, ownedAction: TeamAction) {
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
          if (!live(command) || command.action !== ownedAction) return copy('save');
          if (definitiveMissingPrice(value)) {
            withdraw('load');
            return copy('load');
          }
          if (definitivePriceRejection(value)) {
            command.rejected = true;
            if (decision && !command.owner.uncertain) command.owner.attempted = false;
            const fields = (value as { error: { fields?: unknown[] } }).error.fields;
            if (
              !command.owner.uncertain &&
              command.operation === 'publish' &&
              code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              Array.isArray(fields) &&
              ownedFields(fields)
            ) {
              pending.current = false;
              close(command, ownedAction);
            }
          }
          return code.startsWith('CONFLICT:') ? copy('conflict') : copy('save');
        },
      ])
    );
  }
  function capture(command: CapturedPriceAction) {
    command.owner.stage = 'command';
    captured.current = command;
    decorate(command, command.action);
    setAction(command.action);
    setReview(command.review);
    setSelectedAdjustment(command.adjustment);
    notify();
  }
  function retryCaptured() {
    const command = captured.current;
    if (
      currentScope.current !== scope ||
      !command ||
      !live(command) ||
      !command.owner.uncertain ||
      pending.current
    )
      return;
    const next = { ...command.action };
    command.action = next;
    decorate(command, next);
    setAction(next);
    setReview(command.review);
    setSelectedAdjustment(command.adjustment);
  }
  function propose() {
    if (
      !data ||
      !timezone ||
      !data.canPropose ||
      data.adjustments.some((row) => row.status === 'proposed') ||
      loading ||
      loadError ||
      accessDenied.current ||
      commandLocked() ||
      currentScope.current !== scope
    )
      return;
    setInspectionId(null);
    const source = data;
    const raw = JSON.stringify(form.getValues());
    const generation = ++reviewGeneration.current;
    const token: WorkspaceOwner = {
      actor,
      contractId,
      stage: 'prepare',
      attempted: false,
      uncertain: false,
    };
    owner.current = token;
    operationOwner.current = token;
    preparing.current = true;
    setSaving(true);
    setError(null);
    notify();
    const authorized = () =>
      mounted.current &&
      !accessDenied.current &&
      currentScope.current === scope &&
      generation === reviewGeneration.current &&
      owner.current === token;
    const fresh = () =>
      authorized() &&
      raw === JSON.stringify(form.getValues()) &&
      currentTimezone.current === timezone;
    void form
      .handleSubmit(async (draft) => {
        if (!fresh() || JSON.stringify(draft) !== raw) return;
        const effectiveFrom = priceEffectiveFrom(draft.effectiveFrom, timezone);
        const percentageBps = percentToBps(draft.percentage);
        if (!effectiveFrom || !percentageBps) return;
        const proposal = {
          expectedVersionId: source.versionId,
          effectiveFrom,
          percentageBps,
          reason: draft.reason.trim(),
          contractualBasis: draft.basis.trim(),
        };
        const previewController = new AbortController();
        previewAbort.current = previewController;
        try {
          const { response, value } = await readWithDeadline(
            previewController.signal,
            async (signal) => {
              const response = await fetch(
                `/api/staff/electricity/contracts/${encodeURIComponent(contractId)}/price-adjustments/review`,
                {
                  signal,
                  method: 'POST',
                  credentials: 'include',
                  headers: withCsrf({ 'Content-Type': 'application/json' }),
                  body: JSON.stringify(proposal),
                }
              );
              const value: unknown = [401, 403, 404].includes(response.status)
                ? null
                : await response.json().catch(() => null);
              return { response, value };
            }
          );
          if (!authorized()) return;
          if ([401, 403].includes(response.status)) {
            withdraw('forbidden');
            return;
          }
          if (response.status === 404) {
            withdraw('load');
            return;
          }
          if (!fresh()) return;
          if (response.status === 400 && definitivePriceRejection(value)) {
            const fields = (value as { error: { fields?: unknown[] } }).error.fields;
            if (Array.isArray(fields) && ownedFields(fields)) return;
          }
          if (!response.ok) throw new Error('review');
          const financialReview = boundPriceReview(value, source, proposal);
          if (!financialReview) throw new Error('review');
          const calculationSha256 = await priceCalculationDigest(financialReview.data.calculation);
          if (!fresh()) return;
          capture({
            owner: token,
            generation,
            scope,
            operation: 'publish',
            review: financialReview,
            adjustment: null,
            calculation: financialReview.data.calculation,
            calculationSha256,
            periodEnd: source.periodEnd,
            rejected: false,
            action: {
              risk: 'financial',
              title: copy('publish'),
              description: copy('publishConfirm'),
              path: `/api/staff/electricity/contracts/${encodeURIComponent(contractId)}/price-adjustments`,
              method: 'POST',
              responseDeadline: true,
              successStatus: 201,
              body: {
                ...proposal,
                expectedReviewHash: financialReview.hash,
                idempotencyKey: crypto.randomUUID(),
              },
              conflictMessage: copy('conflict'),
              forbiddenMessage: copy('forbidden'),
            },
          });
        } catch {
          if (fresh()) setError('reviewError');
        } finally {
          if (previewAbort.current === previewController) previewAbort.current = null;
        }
      })()
      .finally(() => {
        if (generation === reviewGeneration.current && mounted.current) {
          preparing.current = false;
          setSaving(false);
          if (!captured.current && owner.current === token) {
            owner.current = null;
            operationOwner.current = null;
            notify();
          }
        }
      });
  }
  function confirm(adjustment: ElectricityPriceAdjustmentRow, operation: PriceDecision) {
    if (
      currentScope.current !== scope ||
      commandLocked() ||
      !data ||
      loading ||
      loadError ||
      accessDenied.current ||
      adjustment.status !== 'proposed' ||
      !(operation === 'finalize' ? data.canFinalize : data.canCancel) ||
      !data.adjustments.some((row) => row === adjustment)
    )
      return;
    setInspectionId(null);
    const token: WorkspaceOwner = {
      actor,
      contractId,
      stage: 'command',
      attempted: false,
      uncertain: false,
    };
    owner.current = token;
    operationOwner.current = token;
    const generation = ++reviewGeneration.current;
    capture({
      owner: token,
      generation,
      scope,
      operation,
      review: null,
      adjustment,
      calculation: adjustment.calculation,
      calculationSha256: adjustment.calculationSha256,
      periodEnd: adjustment.periodEnd,
      rejected: false,
      action: {
        risk: operation === 'cancel' ? 'both' : 'financial',
        title: copy(operation),
        description: copy(`${operation}Confirm`),
        path: `/api/staff/electricity/price-adjustments/${encodeURIComponent(adjustment.adjustmentId)}/${operation}`,
        method: 'POST',
        responseDeadline: true,
        successStatus: 201,
        body: {
          idempotencyKey: crypto.randomUUID(),
          ...(operation === 'finalize'
            ? { expectedCalculationSha256: adjustment.calculationSha256 }
            : {}),
        },
        conflictMessage: copy('conflict'),
        forbiddenMessage: copy('forbidden'),
      },
    });
  }
  const command = captured.current;
  const frozen = !!captured.current || pending.current || uncertain;
  const proposed =
    data?.adjustments.some((adjustment) => adjustment.status === 'proposed') ?? false;
  const record = adjustmentId ? data?.adjustments[0] : null;
  const quote = record?.calculation.quote;
  const cutoffChanged =
    !!draftBasis && !!data && Date.parse(draftBasis.periodEnd) !== Date.parse(data.periodEnd);
  useEffect(() => {
    if (decision && record && !loading && !loadError) confirm(record, decision);
  }, [record, decision, loading, loadError]);

  const decisionReady =
    record?.status === 'proposed' &&
    !!(decision === 'finalize' ? data?.canFinalize : data?.canCancel);
  const refreshButton = (
    <ListRefreshButton
      label={copy('refresh')}
      disabled={loading || writeLocked() || owner.current?.stage === 'picker'}
      onClick={refresh}
    />
  );
  const actionPanel =
    action && command && live(command) ? (
      <TeamActionDialog
        action={action}
        focusSummary={Boolean(review)}
        {...(decision
          ? {
              inlineConfirmLabel: copy(decision),
              inlineBack: adjustmentId && (
                <Link
                  to={adjustmentRoute}
                  params={{ contractId, adjustmentId, decision: undefined }}
                  disabled={writeLocked()}
                  className={buttonVariants({ variant: 'ghost' })}
                >
                  {copy('backToAdjustment')}
                </Link>
              ),
              confirmationDisabled: loading || !!loadError || !decisionReady,
            }
          : {})}
        summary={
          decision ? null : review ? (
            <PriceAdjustmentFinancialReview
              proposal
              formatTime={(value) => time.format(value)}
              calculation={review.data.calculation}
              profileId={review.data.profileId}
              periodStart={review.data.periodStart}
              periodEnd={review.data.periodEnd}
              locale={locale}
            />
          ) : selectedAdjustment && data ? (
            <PriceAdjustmentFinancialReview
              formatTime={(value) => time.format(value)}
              calculation={selectedAdjustment.calculation}
              profileId={data.profileId}
              periodEnd={data.periodEnd}
              locale={locale}
            />
          ) : null
        }
        onClose={() => close(command, action)}
        onValidationError={() => false}
        onDenied={() => {
          if (live(command) && command.action === action) withdraw('forbidden');
        }}
        onUnconfirmed={() => {
          if (live(command) && command.action === action) unconfirmed(command);
        }}
        onPendingChange={(value) => {
          if (!live(command) || command.action !== action) return;
          pending.current = value;
          if (value) {
            ++readGeneration.current;
            readAbort.current?.abort();
            setLoading(false);
          }
          notify();
        }}
        onCommandDispatch={(dispatched) => {
          if (live(command) && command.action === action)
            command.owner.attempted = dispatched || command.owner.uncertain;
        }}
        onSuccess={async (value) => {
          if (!live(command) || command.action !== action) return;
          const receipt = matchedPriceReceipt(value, {
            operation: command.operation,
            contractId,
            adjustmentId: command.adjustment?.adjustmentId,
            periodEnd: command.periodEnd,
            calculation: command.calculation,
            calculationSha256: command.calculationSha256,
          });
          if (!receipt) {
            unconfirmed(command);
            return;
          }
          const published = command.operation === 'publish';
          invalidate();
          if (published) {
            form.reset(emptyDraft);
            setDraftBasis(null);
          }
          if (published && onPublished) onPublished(receipt.adjustmentId);
          else if (decision && onDecisionRecorded) onDecisionRecorded();
          else setRevision((value) => value + 1);
          return confirmationText('recorded', locale);
        }}
      />
    ) : null;
  return (
    <ListPage role="region" aria-label={copy('listTitle')}>
      {view === 'new' && (
        <RecordDraftGuard
          // A verified publication clears the values immediately before routing to its record.
          dirty={hasDraft}
          saving={writeLocked}
          locale={locale}
        />
      )}
      {proposalHeading && (
        <header className="flex flex-wrap items-end justify-between gap-3">
          {proposalHeading}
          {refreshButton}
        </header>
      )}
      {time.notice}
      {!proposalHeading && <ListPage.Toolbar>{refreshButton}</ListPage.Toolbar>}
      {loadError ? (
        <div role="alert" className="space-y-2">
          <p>{copy(loadError)}</p>
          {loadError === 'load' && (
            <Button
              type="button"
              variant="outline"
              disabled={writeLocked() || owner.current?.stage === 'picker'}
              onClick={refresh}
            >
              {copy('retry')}
            </Button>
          )}
        </div>
      ) : null}
      {loading &&
        (data ? (
          <LoadingStatus>{copy('loading')}</LoadingStatus>
        ) : view === 'adjustment' || decision || view === 'new' ? (
          <RecordDetailSkeleton label={copy('loading')} layout="payment" />
        ) : (
          <>
            <div className="md:hidden">
              <RecordListSkeleton label={copy('loading')} view="card" headings={[]} />
            </div>
            <div className="hidden md:block">
              <RecordListSkeleton
                label={copy('loading')}
                view="table"
                headings={[
                  copy('adjustment'),
                  copy('amount'),
                  copy('statusLabel'),
                  copy('effective'),
                  copy('terms'),
                  copy('actions'),
                ]}
              />
            </div>
          </>
        ))}
      {error ? <p role="alert">{copy(error)}</p> : null}
      {uncertain ? (
        <div role="alert" className="space-y-2">
          <p>{formCopy('uncertain')}</p>
          <Button
            type="button"
            variant="outline"
            disabled={pending.current || !!action}
            onClick={retryCaptured}
          >
            {formCopy('retryCaptured')}
          </Button>
        </div>
      ) : null}
      {data && !decision ? (
        <div className="space-y-5">
          {(view !== 'new' || !data.canPropose || proposed) && (
            <p className="text-sm text-muted-foreground">
              {copy('termEnds')} · {time.format(data.periodEnd)}
            </p>
          )}
          {view !== 'adjustment' && !data.canPropose && !proposed ? (
            <p role="status">{copy(data.blockedByIncrease ? 'waitForIncrease' : 'notEligible')}</p>
          ) : null}
          {view === 'history' && data.canPropose && !proposed && (
            <Link
              to="/admin/electricity-price-adjustments/$contractId/new"
              params={{ contractId }}
              className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              {copy('newProposal')}
            </Link>
          )}
          {(!view || view === 'new') && data.canPropose && !proposed ? (
            <Form {...form}>
              <form
                noValidate
                data-testid="electricity-price-proposal-form"
                className={recordEditorFormSurface}
                onFocus={keepRecordFieldVisible}
                onSubmit={(event) => {
                  event.preventDefault();
                  propose();
                }}
              >
                <RecordEditorSection title={editorText('changeDetails', locale)}>
                  {draftBasis && (draftBasis.versionId !== data.versionId || cutoffChanged) && (
                    <div
                      role="status"
                      data-testid="price-proposal-basis-update"
                      className="space-y-2 rounded-md border border-primary/25 bg-primary/5 p-3 text-sm"
                    >
                      <p className="font-semibold">{editorText('proposalBasisChanged', locale)}</p>
                      <p className="text-muted-foreground">
                        {editorText('proposalBasisChangedHelp', locale)}
                      </p>
                      {cutoffChanged && timezone && (
                        <dl className="grid grid-cols-2 gap-3 text-xs">
                          <div className="min-w-0">
                            <dt className="text-muted-foreground">
                              {editorText('previousDeliveryEnd', locale)}
                            </dt>
                            <dd className="font-medium">
                              {time.format(draftBasis.periodEnd, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-muted-foreground">
                              {editorText('currentDeliveryEnd', locale)}
                            </dt>
                            <dd className="font-medium">
                              {time.format(data.periodEnd, {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </dd>
                          </div>
                        </dl>
                      )}
                    </div>
                  )}
                  <div className={recordEditorGrid}>
                    <FormField
                      control={form.control}
                      name="percentage"
                      render={({ field, fieldState }) => {
                        const bps = percentToBps(field.value);
                        const decrease = bps?.startsWith('-') ?? false;
                        return (
                          <FormItem id="price-percent" className={recordEditorField}>
                            <FormLabel>{copy('percentage')}</FormLabel>
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <FormControl>
                                <Input
                                  {...field}
                                  aria-required="true"
                                  dir="ltr"
                                  inputMode="decimal"
                                  disabled={frozen}
                                  className="max-w-36"
                                />
                              </FormControl>
                              <output
                                htmlFor="price-percent"
                                className="min-w-0 max-w-full text-xs"
                              >
                                {bps !== null && (
                                  <span className="inline-flex max-w-full flex-wrap gap-x-1.5 rounded-md bg-muted/55 px-2.5 py-1.5">
                                    <span className="text-muted-foreground">
                                      {editorText(
                                        decrease ? 'priceDecrease' : 'priceIncrease',
                                        locale
                                      )}
                                    </span>
                                    <bdi className="font-medium tabular-nums wrap-anywhere">
                                      {bpsToPercent(decrease ? bps.slice(1) : bps, numbers.number)}
                                    </bdi>
                                  </span>
                                )}
                              </output>
                            </div>
                            <CompactFieldFeedback
                              help={copy('percentageHelp')}
                              validationMessage={messages.percentage}
                              invalid={!!fieldState.error?.message}
                            />
                          </FormItem>
                        );
                      }}
                    />
                    <FormField
                      control={form.control}
                      name="effectiveFrom"
                      render={({ field }) => (
                        <FormItem id="price-effective" className={recordEditorField}>
                          <FormLabel>{copy('effective')}</FormLabel>
                          <FormControl>
                            <RecordDateTimeField
                              {...field}
                              label={copy('effective')}
                              locale={locale}
                              timezone={timezone}
                              after={Date.now()}
                              deliveryEnd={data.periodEnd}
                              aria-required="true"
                              disabled={frozen}
                            />
                          </FormControl>
                          <FormDescription>
                            {formCopy('dateHelp')} {copy('dateZone')} ·{' '}
                            <bdi dir="ltr">{timezone ?? '—'}</bdi>
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </RecordEditorSection>
                <RecordEditorSection
                  title={copy('terms')}
                  description={editorText('customerDisclosure', locale)}
                >
                  {canBrowseContracts && (
                    <Link
                      to="/admin/contracts/$contractId"
                      params={{ contractId }}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="touch-action inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
                    >
                      <FileSearch className="size-4 shrink-0" aria-hidden="true" />
                      {editorText('openContractTab', locale)}
                    </Link>
                  )}
                  <div className={recordEditorGrid}>
                    {(
                      [
                        ['reason', 'price-reason', 'reasonHelp', 'reasonExample'],
                        ['basis', 'price-basis', 'basisHelp', 'basisExample'],
                      ] as const
                    ).map(([name, id, help, example]) => (
                      <FormField
                        key={name}
                        control={form.control}
                        name={name}
                        render={({ field, fieldState }) => {
                          const length = field.value.trim().length;
                          const limit = PRICE_PROPOSAL_NOTE_LIMITS[name];
                          const overLimit = length > limit;
                          const showWarning = overLimit && !fieldState.error;
                          return (
                            <FormItem id={id} className={recordEditorField}>
                              <FormLabel>
                                {name === 'reason' ? editorText('reasonLabel', locale) : copy(name)}
                              </FormLabel>
                              <FormControl>
                                <Textarea
                                  {...field}
                                  onBlur={undefined}
                                  aria-required="true"
                                  aria-invalid={overLimit || undefined}
                                  aria-describedby={`${id}-description`}
                                  dir="auto"
                                  rows={2}
                                  className="min-h-14 max-h-36 resize-y"
                                  disabled={frozen}
                                />
                              </FormControl>
                              <RecordNoteHelp
                                id={`${id}-description`}
                                locale={locale}
                                length={length}
                                maxLength={limit}
                                invalid={showWarning}
                              >
                                {showWarning
                                  ? messages[name]
                                  : `${formCopy(help)} ${editorText(example, locale)}`}
                              </RecordNoteHelp>
                              <FormMessage />
                            </FormItem>
                          );
                        }}
                      />
                    ))}
                  </div>
                  {form.formState.errors.root?.validation && (
                    <p role="alert">{formCopy('validationUnavailable')}</p>
                  )}
                </RecordEditorSection>
                <StickyRecordEditorActions
                  secondary={
                    saving ? (
                      <p role="status" className="text-sm text-muted-foreground">
                        {copy('reviewLoading')}
                      </p>
                    ) : undefined
                  }
                >
                  {view === 'new' && (
                    <Link
                      to="/admin/electricity-price-adjustments/$contractId"
                      params={{ contractId }}
                      disabled={writeLocked()}
                      className={buttonVariants({ variant: 'ghost' })}
                    >
                      {confirmationText('cancel', locale)}
                    </Link>
                  )}
                  <Button
                    type="submit"
                    disabled={
                      !timezone ||
                      saving ||
                      loading ||
                      !!loadError ||
                      frozen ||
                      owner.current?.stage === 'picker'
                    }
                    aria-busy={saving || undefined}
                  >
                    {saving ? (
                      <span
                        aria-hidden="true"
                        className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                      />
                    ) : null}
                    {copy('reviewProposal')}
                  </Button>
                </StickyRecordEditorActions>
              </form>
            </Form>
          ) : view !== 'adjustment' && proposed ? (
            <p className="text-sm">{copy('resolveProposal')}</p>
          ) : null}
          {(!view || view === 'history') && (
            <ListPage.Content
              loading={loading}
              error={!!loadError}
              empty={!data.adjustments.length}
              retainContent={!!data.adjustments.length}
              emptyView={<p>{copy('empty')}</p>}
              loadingView={null}
              errorView={null}
            >
              {data.adjustments.length > 0 ? (
                <OperationalQueueTable
                  locale={locale}
                  rows={data.adjustments.map((adjustment) => ({
                    id: adjustment.adjustmentId,
                    adjustment,
                  }))}
                  caption={copy('directory')}
                  scrollLabel={copy('directory')}
                  nameHeader={copy('adjustment')}
                  renderName={({ adjustment }) => (
                    <span className="text-sm font-medium">
                      <TextCell value={adjustment.adjustmentId} />
                    </span>
                  )}
                  fieldGroups={[
                    { label: editorText('changeDetails', locale), fields: ['effective', 'end'] },
                    { label: copy('amount'), fields: ['amount', 'old', 'new'] },
                  ]}
                  fields={[
                    {
                      id: 'amount',
                      label: copy('amount'),
                      render: ({ adjustment }) => (
                        <CurrencyCell
                          amount={adjustment.adjustmentAmountIrR}
                          format={numbers.money}
                        />
                      ),
                    },
                    {
                      id: 'status',
                      label: copy('statusLabel'),
                      render: ({ adjustment }) => (
                        <StatusCell
                          state={adjustment.status}
                          label={copy(`status.${adjustment.status}`)}
                        />
                      ),
                    },
                    {
                      id: 'percentage',
                      label: copy('percentage'),
                      render: ({ adjustment }) => (
                        <div className="space-y-1">
                          <TextCell
                            value={bpsToPercent(adjustment.percentageBps, numbers.number)}
                          />
                          <p className="text-xs text-muted-foreground">
                            {copy(adjustment.calculation.quote.kind)}
                          </p>
                        </div>
                      ),
                    },
                    {
                      id: 'effective',
                      label: copy('effective'),
                      render: ({ adjustment }) => (
                        <DateCell
                          value={adjustment.effectiveFrom}
                          format={(value) => time.format(value)}
                        />
                      ),
                    },
                    {
                      id: 'end',
                      label: copy('termEnds'),
                      render: ({ adjustment }) => (
                        <DateCell
                          value={adjustment.periodEnd}
                          format={(value) => time.format(value)}
                        />
                      ),
                    },
                    {
                      id: 'history',
                      label: copy('history'),
                      render: ({ adjustment }) => (
                        <div className="space-y-2">
                          <p>
                            {copy('proposedAt')}:{' '}
                            <DateCell
                              value={adjustment.proposedAt}
                              format={(value) => time.format(value)}
                            />
                          </p>
                          {adjustment.finalizedAt ? (
                            <p>
                              {copy('finalizedAt')}:{' '}
                              <DateCell
                                value={adjustment.finalizedAt}
                                format={(value) => time.format(value)}
                              />
                            </p>
                          ) : null}
                          {adjustment.cancelledAt ? (
                            <p>
                              {copy('cancelledAt')}:{' '}
                              <DateCell
                                value={adjustment.cancelledAt}
                                format={(value) => time.format(value)}
                              />
                            </p>
                          ) : null}
                        </div>
                      ),
                    },
                    {
                      id: 'terms',
                      label: copy('terms'),
                      render: ({ adjustment }) => (
                        <div className="max-w-sm space-y-2">
                          <div>
                            <p className="font-medium">{copy('reason')}</p>
                            <TextCell value={adjustment.reason} />
                          </div>
                          <div>
                            <p className="font-medium">{copy('basis')}</p>
                            <TextCell value={adjustment.contractualBasis} />
                          </div>
                        </div>
                      ),
                    },
                    {
                      id: 'old',
                      label: copy('oldFuture'),
                      render: ({ adjustment }) => (
                        <CurrencyCell
                          amount={adjustment.calculation.quote.oldFutureIrR}
                          format={numbers.money}
                        />
                      ),
                    },
                    {
                      id: 'new',
                      label: copy('newFuture'),
                      render: ({ adjustment }) => (
                        <CurrencyCell
                          amount={adjustment.calculation.quote.newFutureIrR}
                          format={numbers.money}
                        />
                      ),
                    },
                    {
                      id: 'invoice',
                      label: copy('invoice'),
                      render: ({ adjustment }) =>
                        adjustment.adjustmentInvoiceId ? (
                          <div className="space-y-1">
                            <div>
                              <StatusCell
                                state={adjustment.adjustmentInvoiceState ?? ''}
                                label={
                                  appText(
                                    `invoices.state.${adjustment.adjustmentInvoiceState}`,
                                    locale
                                  ) === `invoices.state.${adjustment.adjustmentInvoiceState}`
                                    ? (adjustment.adjustmentInvoiceState ?? '—')
                                    : appText(
                                        `invoices.state.${adjustment.adjustmentInvoiceState}`,
                                        locale
                                      )
                                }
                              />
                            </div>
                            <LinkCell
                              href={`/admin/invoices/${encodeURIComponent(adjustment.adjustmentInvoiceId)}`}
                            >
                              {adjustment.adjustmentInvoiceId}
                            </LinkCell>
                            {adjustment.status === 'finalized' &&
                            BigInt(adjustment.adjustmentAmountIrR) < 0n ? (
                              <div className="pt-1">
                                <LinkCell
                                  href={`/admin/invoices/${encodeURIComponent(adjustment.calculation.originalInvoiceId)}`}
                                >
                                  {copy('refundCredit')}
                                </LinkCell>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <TextCell value={copy('noInvoice')} />
                        ),
                    },
                  ]}
                  actionHeader={copy('actions')}
                  renderActions={({ adjustment }) =>
                    view === 'history' ? (
                      <Link
                        to={adjustmentRoute}
                        params={{
                          contractId,
                          adjustmentId: adjustment.adjustmentId,
                          decision: undefined,
                        }}
                        className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
                        data-table-action-tooltip={copy('viewCalculation')}
                      >
                        <TableActionIcon icon={TableCalculatorIcon}>
                          {copy('viewCalculation')}
                        </TableActionIcon>
                        <span className="sr-only"> {adjustment.adjustmentId}</span>
                      </Link>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          data-price-inspection={adjustment.adjustmentId}
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          disabled={loading || !!loadError || commandLocked()}
                          onClick={() => {
                            if (
                              currentScope.current !== scope ||
                              loading ||
                              loadError ||
                              accessDenied.current ||
                              commandLocked() ||
                              !data.adjustments.some((row) => row === adjustment)
                            )
                              return;
                            setInspectionId(adjustment.adjustmentId);
                          }}
                          data-table-action-tooltip={copy('viewCalculation')}
                        >
                          <TableActionIcon icon={TableCalculatorIcon}>
                            {copy('viewCalculation')}
                          </TableActionIcon>
                          <span className="sr-only">: {adjustment.adjustmentId}</span>
                        </Button>
                        {adjustment.status === 'proposed' ? (
                          <>
                            {data.canFinalize ? (
                              <Button
                                className="min-h-11"
                                disabled={loading || !!loadError || commandLocked()}
                                onClick={() => confirm(adjustment, 'finalize')}
                                data-table-action-tooltip={copy('finalize')}
                              >
                                <TableActionIcon icon={TableCheckIcon}>
                                  {copy('finalize')}
                                </TableActionIcon>
                              </Button>
                            ) : (
                              <p>{copy('finalizePermission')}</p>
                            )}
                            {data.canCancel ? (
                              <Button
                                variant="outline"
                                className="min-h-11"
                                disabled={loading || !!loadError || commandLocked()}
                                onClick={() => confirm(adjustment, 'cancel')}
                                data-table-action-tooltip={copy('cancel')}
                              >
                                <TableActionIcon icon={TableXIcon}>
                                  {copy('cancel')}
                                </TableActionIcon>
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    )
                  }
                  cardHeading="h2"
                  loading={loading}
                  emptyMessage={copy('empty')}
                  tableClassName="min-w-[72rem]"
                />
              ) : null}
            </ListPage.Content>
          )}
        </div>
      ) : null}
      {record && data && decision && quote && (
        <section
          data-slot="electricity-price-decision"
          className={`${recordEditorSurface} @container`}
        >
          <RecordEditorSection
            title={copy('decisionSummary')}
            description={
              decisionReady
                ? copy(
                    decision === 'cancel'
                      ? 'cancelConfirm'
                      : quote.kind === 'charge'
                        ? 'finalizeCharge'
                        : 'finalizeCredit'
                  )
                : undefined
            }
          >
            {!decisionReady && (
              <StatusCell state={record.status} label={copy(`status.${record.status}`)} />
            )}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border bg-muted/35 px-3 py-2.5 text-sm @min-[34rem]:grid-cols-3">
              <div className="min-w-0 space-y-0.5">
                <dt className="text-muted-foreground">{copy('oldFuture')}</dt>
                <dd className="font-medium">
                  <CurrencyCell amount={quote.oldFutureIrR} format={numbers.reviewMoney} />
                </dd>
              </div>
              <div className="min-w-0 space-y-0.5 border-s ps-3">
                <dt className="text-muted-foreground">{copy('newFuture')}</dt>
                <dd className="font-semibold">
                  <CurrencyCell amount={quote.newFutureIrR} format={numbers.reviewMoney} />
                </dd>
              </div>
              <div className="col-span-full flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t pt-2 @min-[34rem]:col-span-1 @min-[34rem]:block @min-[34rem]:border-s @min-[34rem]:border-t-0 @min-[34rem]:ps-3 @min-[34rem]:pt-0">
                <dt className="text-muted-foreground">
                  {editorText(
                    quote.kind === 'charge' ? 'proposedCharge' : 'proposedCredit',
                    locale
                  )}
                </dt>
                <dd className="min-w-0 font-semibold">
                  <CurrencyCell amount={quote.amountIrR} format={numbers.reviewMoney} />
                </dd>
                <dd className="flex basis-full flex-wrap gap-x-1.5 text-xs text-muted-foreground">
                  <span>{copy(quote.kind)}</span>
                  <bdi className="wrap-anywhere">
                    {bpsToPercent(quote.percentageBps, numbers.number)}
                  </bdi>
                </dd>
              </div>
            </dl>
            <dl className="text-sm">
              <dt className="text-muted-foreground">{copy('effective')}</dt>
              <dd className="font-medium">
                <DateCell value={record.effectiveFrom} format={(value) => time.format(value)} />
              </dd>
            </dl>
            <PriceDecisionTerms record={record} locale={locale} />
            {!decisionReady && <p role="status">{copy('decisionUnavailable')}</p>}
          </RecordEditorSection>
          <RecordEditorDisclosure label={copy('viewCalculation')}>
            <PriceAdjustmentFinancialReview
              calculation={record.calculation}
              calculationOnly
              profileId={data.profileId}
              periodEnd={record.periodEnd}
              locale={locale}
              formatTime={(value) => time.format(value)}
            />
          </RecordEditorDisclosure>
          {actionPanel && (
            <div className="border-t">
              <RecordEditorSection title={editorText('confirmDecision', locale)}>
                {actionPanel}
              </RecordEditorSection>
            </div>
          )}
        </section>
      )}
      {record && data && !decision && (
        <section data-slot="electricity-price-record" className="space-y-5">
          <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-muted/55 p-3">
              <dl>
                <dt className="text-sm text-muted-foreground">{copy('amount')}</dt>
                <dd className="text-xl font-semibold">
                  <CurrencyCell amount={record.adjustmentAmountIrR} format={numbers.reviewMoney} />
                </dd>
              </dl>
              <StatusCell state={record.status} label={copy(`status.${record.status}`)} />
            </div>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">{copy('reason')}</dt>
                <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                  {record.reason}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">{copy('basis')}</dt>
                <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                  {record.contractualBasis}
                </dd>
              </div>
            </dl>
            <dl className="grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">{copy('proposedAt')}</dt>
                <dd>
                  <DateCell value={record.proposedAt} format={(value) => time.format(value)} />
                </dd>
              </div>
              {record.finalizedAt && (
                <div>
                  <dt className="text-muted-foreground">{copy('finalizedAt')}</dt>
                  <dd>
                    <DateCell value={record.finalizedAt} format={(value) => time.format(value)} />
                  </dd>
                </div>
              )}
              {record.cancelledAt && (
                <div>
                  <dt className="text-muted-foreground">{copy('cancelledAt')}</dt>
                  <dd>
                    <DateCell value={record.cancelledAt} format={(value) => time.format(value)} />
                  </dd>
                </div>
              )}
              {record.adjustmentInvoiceId && (
                <div>
                  <dt className="text-muted-foreground">{copy('invoice')}</dt>
                  <dd>
                    <LinkCell
                      href={`/admin/invoices/${encodeURIComponent(record.adjustmentInvoiceId)}`}
                    >
                      {record.adjustmentInvoiceId}
                    </LinkCell>
                  </dd>
                </div>
              )}
            </dl>
          </div>
          <PriceAdjustmentFinancialReview
            calculation={record.calculation}
            heading="h2"
            profileId={data.profileId}
            {...(record.calculation.quote.components[0]
              ? { periodStart: record.calculation.quote.components[0].periodStart }
              : {})}
            periodEnd={record.periodEnd}
            locale={locale}
            formatTime={(value) => time.format(value)}
          />
          {record.status === 'proposed' && (
            <div className="flex flex-wrap items-center gap-2">
              {data.canFinalize ? (
                <Link
                  to={adjustmentRoute}
                  params={{ contractId, adjustmentId: record.adjustmentId, decision: 'finalize' }}
                  className={buttonVariants()}
                  disabled={loading || !!loadError || commandLocked()}
                >
                  {copy('finalize')}
                </Link>
              ) : (
                <p>{copy('finalizePermission')}</p>
              )}
              {data.canCancel && (
                <Link
                  to={adjustmentRoute}
                  params={{ contractId, adjustmentId: record.adjustmentId, decision: 'cancel' }}
                  className={buttonVariants({ variant: 'outline' })}
                  disabled={loading || !!loadError || commandLocked()}
                >
                  {copy('cancel')}
                </Link>
              )}
            </div>
          )}
        </section>
      )}
      {inspected && !action ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open)
              setInspectionId((current) => (current === inspected.adjustmentId ? null : current));
          }}
        >
          <DialogContent
            dir={locale === 'fa' ? 'rtl' : 'ltr'}
            className="max-h-[85svh] overflow-y-auto sm:max-w-3xl"
            closeLabel={copy('closeCalculation')}
            finalFocus={() =>
              Array.from(
                document.querySelectorAll<HTMLElement>(
                  `[data-price-inspection="${inspected.adjustmentId}"]`
                )
              ).find((button) => button.getClientRects().length > 0) ?? null
            }
          >
            <DialogHeader>
              <DialogTitle>{copy('viewCalculation')}</DialogTitle>
              <DialogDescription className="text-foreground">
                {copy('calculationDescription')}
              </DialogDescription>
            </DialogHeader>
            <p className="font-mono text-xs">
              <TextCell value={inspected.adjustmentId} />
            </p>
            <PriceAdjustmentFinancialReview
              calculation={inspected.calculation}
              profileId={data!.profileId}
              {...(inspected.calculation.quote.components[0]
                ? { periodStart: inspected.calculation.quote.components[0].periodStart }
                : {})}
              periodEnd={inspected.periodEnd}
              locale={locale}
              formatTime={(value) => time.format(value)}
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {!decision && actionPanel}
    </ListPage>
  );
}

function PriceDecisionTerms({
  record,
  locale,
}: {
  record: ElectricityPriceAdjustmentRow;
  locale: 'en' | 'fa';
}) {
  const copy = (key: string) => t(`admin.electricityPrice.${key}`, locale);
  const previewLength = 160;
  const terms = [
    { key: 'reason', value: record.reason },
    { key: 'basis', value: record.contractualBasis },
  ];
  const content = (
    <dl className="grid gap-x-6 gap-y-2 text-sm @min-[34rem]:grid-cols-2">
      {terms.map(({ key, value }) => (
        <div key={key} className="min-w-0">
          <dt className="text-muted-foreground">{copy(key)}</dt>
          <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
  if (!terms.some(({ value }) => value.length > previewLength || value.split('\n', 4).length > 3))
    return content;
  return (
    <RecordSummaryDisclosure
      title={copy('terms')}
      summary={
        <span className="grid gap-x-4 gap-y-0.5 group-open:hidden @min-[34rem]:grid-cols-2">
          {terms.map(({ key, value }) => {
            const text = value.trim().replace(/\s+/g, ' ');
            const preview =
              text.length > previewLength ? `${text.slice(0, previewLength).trimEnd()}…` : text;
            return (
              <span key={key} className="line-clamp-1">
                <span className="font-medium">{copy(key)}</span> <bdi dir="auto">{preview}</bdi>
              </span>
            );
          })}
        </span>
      }
      invalid={false}
    >
      {content}
    </RecordSummaryDisclosure>
  );
}

function PriceAdjustmentFinancialReview({
  calculation,
  profileId,
  periodStart,
  periodEnd,
  locale,
  formatTime,
  heading,
  proposal = false,
  calculationOnly = false,
}: {
  formatTime: (value: string) => string;
  calculation: ElectricityPriceAdjustmentCalculation;
  profileId: string;
  periodStart?: string;
  periodEnd: string;
  locale: 'en' | 'fa';
  heading?: 'h2';
  proposal?: boolean;
  calculationOnly?: boolean;
}) {
  const copy = (key: string) => t(`admin.electricityPrice.${key}`, locale);
  const numbers = useFinancialFormatting(locale);
  const money = numbers.reviewMoney;
  const { quote } = calculation;
  const deliveryEnd = { id: 'end', label: copy('termEnds'), value: formatTime(periodEnd) };
  const calculationRows = [
    { id: 'contract', label: copy('contractId'), value: calculation.contractId },
    { id: 'profile', label: copy('profileId'), value: profileId },
    { id: 'invoice', label: copy('originalInvoice'), value: calculation.originalInvoiceId },
    { id: 'version', label: copy('versionId'), value: calculation.versionId },
    ...(periodStart
      ? [{ id: 'start', label: copy('termStarts'), value: formatTime(periodStart) }]
      : []),
    ...(proposal ? [] : [deliveryEnd]),
    ...quote.components.map((component, index) => ({
      id: `component-${index}`,
      label: `${copy('basisComponent')} ${index + 1}`,
      value: (
        <div className="space-y-2">
          <p className="break-all font-mono text-xs">
            <bdi dir="ltr">{component.invoiceId}</bdi>
          </p>
          <p>{copy(`source.${component.source}`)}</p>
          <p>
            {copy('basisPrice')}: <CurrencyCell amount={component.basisIrR} format={money} />
          </p>
          <p>
            {copy('oldFuture')}: <CurrencyCell amount={component.oldFutureIrR} format={money} />
          </p>
          <p>
            {copy('newFuture')}: <CurrencyCell amount={component.newFutureIrR} format={money} />
          </p>
          <p>
            {copy('amount')}: <CurrencyCell amount={component.changeIrR} format={money} />
          </p>
          <p>
            {copy('termStarts')}:{' '}
            <DateCell value={component.periodStart} format={(value) => formatTime(String(value))} />
          </p>
          <p>
            {copy('termEnds')}:{' '}
            <DateCell value={component.periodEnd} format={(value) => formatTime(String(value))} />
          </p>
          <p>
            {copy('effective')}:{' '}
            <DateCell
              value={component.eligibleFrom}
              format={(value) => formatTime(String(value))}
            />
          </p>
        </div>
      ),
    })),
  ];
  const amountLabel = proposal
    ? editorText(quote.kind === 'charge' ? 'proposedCharge' : 'proposedCredit', locale)
    : copy('amount');
  const calculationDetails = (proposal || calculationOnly) && (
    <dl
      data-testid="price-calculation-details"
      className="divide-y rounded-lg border bg-muted/25 px-3 text-xs"
    >
      {calculationRows.map(({ id, label, value }) => (
        <div className="space-y-1 py-2.5" key={id}>
          <dt className="font-medium text-muted-foreground">{label}</dt>
          <dd className="wrap-anywhere tabular-nums">
            {typeof value === 'string' ? <bdi>{value}</bdi> : value}
          </dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      {calculationOnly ? (
        calculationDetails
      ) : (
        <FinancialReviewSummary
          title={copy('reviewTitle')}
          {...(heading ? { heading } : {})}
          compact={proposal}
          totalFirst
          rows={[
            {
              id: 'effective',
              label: copy('effective'),
              value: formatTime(quote.effectiveFrom),
            },
            {
              id: 'percentage',
              label: copy('percentage'),
              value: bpsToPercent(quote.percentageBps, numbers.number),
            },
            { id: 'old', label: copy('oldFuture'), value: money(quote.oldFutureIrR) },
            { id: 'new', label: copy('newFuture'), value: money(quote.newFutureIrR) },
            ...(proposal ? [deliveryEnd] : calculationRows),
          ]}
          total={{ label: amountLabel, value: money(quote.amountIrR) }}
          notice={
            !heading && (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0 space-y-1">
                  <dt className="font-medium text-muted-foreground">
                    {editorText('reasonLabel', locale)}
                  </dt>
                  <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                    {calculation.reason}
                  </dd>
                </div>
                <div className="min-w-0 space-y-1">
                  <dt className="font-medium text-muted-foreground">{copy('basis')}</dt>
                  <dd dir="auto" className="wrap-anywhere whitespace-pre-wrap">
                    {calculation.contractualBasis}
                  </dd>
                </div>
              </dl>
            )
          }
        />
      )}
      {proposal && (
        <RecordEditorDisclosure label={editorText('calculationDetails', locale)}>
          {calculationDetails}
        </RecordEditorDisclosure>
      )}
      <OrderWalletBalance
        profileId={profileId}
        total={quote.kind === 'charge' ? quote.amountIrR : '0'}
        scopeKey={JSON.stringify([calculation.contractId, calculation.versionId, quote])}
        staff
      />
    </>
  );
}
