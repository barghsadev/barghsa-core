import { useCommandFeedback } from '../hooks/useCommandFeedback.js';
import { inputErrorFields } from '../lib/input-error-fields.js';
import { toast } from '../lib/toast-api.js';
import { ConfirmationFields } from '@barghsa/ui';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { useOwnedInvoiceReview } from '../hooks/useOwnedInvoiceReview.js';
import { useOwnedStaffServiceRead } from '../hooks/useOwnedStaffServiceRead.js';
import { getProfileContextRevision, useProfileContextRevision } from '../lib/profile-context.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { tInvoiceCorrections as tc } from '@barghsa/i18n/invoice-corrections';
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DynamicFieldArray,
  Field,
  FieldGroup,
  FieldLabel,
  FieldSet,
  Input,
  Textarea,
} from '@barghsa/ui';
import { tManualInvoice as t } from '@barghsa/i18n/manual-invoice';
import { t as appText, type Locale } from '@barghsa/i18n/app';
import { ErrorCodes } from '@barghsa/shared/errors';
import {
  type InvoiceAdjustmentReview,
  type InvoiceReplacementReview,
  type ManualInvoiceReview,
} from '@barghsa/shared/finance';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { withCsrf } from '../lib/csrf.js';
import { authErrorCode } from '../lib/auth-errors.js';
import { isInvoiceUuid } from '../lib/invoice-uuid.js';
import { useInvoiceDraftForm } from '../hooks/useInvoiceDraftForm.js';
import {
  blankInvoiceLine as blankLine,
  invoiceAdjustmentAmount,
  invoiceCorrectionReasonLimit,
  invoiceDescriptionLimit,
  invoiceLineValues,
  inspectInvoiceDraft,
  maxInvoiceIrr as maxIrr,
  type InvoiceDraftLine as DraftLine,
} from '../lib/invoice-draft.js';
import {
  RefundFieldFeedback as InvoiceFieldFeedback,
  RefundFormAlert as InvoiceFormAlert,
} from './RefundFormFeedback.js';
import { invoiceFinancialReviewRows } from './InvoiceFinancialReviewRows.js';
import { InvoiceReviewSummary } from './InvoiceReviewSummary.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import {
  RecordCharacterCount,
  RecordEditorSection,
  RecordNoteHelp,
  recordEditorGrid,
} from './RecordEditorLayout.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';

const reviewDialogClassName =
  'max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto p-4 sm:max-w-lg sm:p-6';
const reviewFooterClassName =
  'grid grid-cols-2 gap-2 [&>button]:h-auto [&>button]:min-h-11 [&>button]:whitespace-normal sm:flex';

interface Profile {
  id: string;
  title: string;
  profileType: string;
}

function profileTypeText(type: string, locale: Locale) {
  return type === 'INDIVIDUAL' || type === 'LEGAL'
    ? appText(`settings.profile.profileType.${type}`, locale)
    : '';
}

function profileReference(id: string) {
  return `…${id.slice(-8)}`;
}

export interface InvoiceCorrectionSource {
  invoiceId: string;
  profileId: string;
  state: string;
  paidAmount: string;
  totalAmount: string;
  lines: InvoiceRequest['lines'];
}
interface InvoiceRequest {
  correction?: {
    kind: 'replacement' | 'adjustment';
    invoiceId: string;
    reason: string;
    amount: string;
    expectedReviewHash?: string;
  };
  profileId: string;
  idempotencyKey: string;
  expectedReviewHash?: string;
  lines: Array<{
    description: string;
    quantity: number;
    unitPrice: string;
    vatRate: number;
    isTaxable: boolean;
  }>;
}
export default function ManualInvoiceForm(
  props: Parameters<typeof OwnedManualInvoiceForm>[0] = {}
) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return <OwnedManualInvoiceForm key={JSON.stringify([actor, revision])} {...props} />;
}
function OwnedManualInvoiceForm({
  correction,
  onLocked,
  renderInvoiceLink,
  cancelAction,
}: {
  correction?: InvoiceCorrectionSource & {
    kind: 'replacement' | 'adjustment';
    onLocked: (value: boolean) => void;
    onDenied?: () => void;
    unavailable?: boolean;
  };
  onLocked?: (locked: boolean) => void;
  renderInvoiceLink?: (invoiceId: string) => ReactNode;
  cancelAction?: ReactNode;
}) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const readStaff = useOwnedStaffServiceRead(actor, profileRevision);
  const readReview = useOwnedInvoiceReview(actor, profileRevision);
  const locale = useLocale(),
    numbers = useFinancialFormatting(locale);
  const unavailable = Boolean(correction?.unavailable);
  const text = (key: string) =>
    (correction
      ? tc(
          key === 'title'
            ? `${correction.kind}Title`
            : key === 'issue'
              ? `${correction.kind}Issue`
              : key,
          locale
        )
      : undefined) ?? t(`admin.manualInvoice.${key}`, locale);
  const draft = useInvoiceDraftForm(correction?.kind ?? 'manual', () => {
    const lines = correction?.lines.length
      ? correction.lines.map((line) => ({
          id: crypto.randomUUID(),
          description: line.description,
          quantity: String(line.quantity),
          unitPrice: line.unitPrice,
          vat: line.isTaxable ? String(line.vatRate / 100) : '0',
        }))
      : [blankLine()];
    return {
      profileId: correction?.profileId ?? '',
      reason: '',
      amount: '',
      direction: 'charge',
      lineOrder: lines.map((line) => line.id),
      lines: Object.fromEntries(lines.map((line) => [line.id, line])),
    };
  });
  const { isDirty } = draft.form.formState;
  const [reason, setReason] = draft.field('reason'),
    [amount, setAmount] = draft.field('amount');
  const reasonLength = reason.trim().length;
  const reasonTooLong = reasonLength > invoiceCorrectionReasonLimit;
  const [direction, setDirection] = draft.field('direction');
  const [profileId, setProfileId] = draft.field('profileId');
  const profileField = draft.bind('profileId');
  const lines = draft.values.lineOrder.map((id) => draft.values.lines[id]!);
  const setLines: Dispatch<SetStateAction<DraftLine[]>> = (update) => {
    if (busy.current || locked || unavailable) return;
    const next = typeof update === 'function' ? update(lines) : update;
    const removed = lines.filter((line) => !next.some((value) => value.id === line.id));
    for (const line of removed) draft.form.unregister(`lines.${line.id}`);
    draft.form.setValue(
      'lineOrder',
      next.map((line) => line.id),
      { shouldDirty: true }
    );
    draft.form.setValue('lines', Object.fromEntries(next.map((line) => [line.id, line])), {
      shouldDirty: true,
      shouldValidate: draft.form.formState.isSubmitted,
    });
  };
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0),
    [profiles, setProfiles] = useState<Profile[]>([]);
  const [before, setBefore] = useState<string | null>(null);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [loading, setLoading] = useState(!correction);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const ready = !!correction || loadedQuery === query;
  const lookupScope = JSON.stringify([query, before, revision]);
  const currentLookup = useRef(lookupScope);
  currentLookup.current = lookupScope;
  const [selectedRecipient, setSelectedRecipient] = useState<Profile | null>(null);
  const retainedRecipient =
    selectedRecipient?.id === profileId &&
    (!ready || !profiles.some((profile) => profile.id === profileId))
      ? selectedRecipient
      : null;
  const profileOption = (profile: Profile) => {
    const detail = [
      profileTypeText(profile.profileType, locale),
      `\u2066${profileReference(profile.id)}\u2069`,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id: profile.id,
      title: profile.title || text('untitled'),
      detail,
    };
  };
  const profileOptions = ready ? profiles.map(profileOption) : [];
  const retainedOption = retainedRecipient ? profileOption(retainedRecipient) : undefined;
  const billedProfile = profileOptions.find((option) => option.id === profileId) ?? retainedOption;
  const retainedDuringSearch = ready && query ? retainedOption : undefined;
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null),
    [acting, setActing] = useState(false);
  const live = useRef(false);
  const reviewController = useRef<AbortController | null>(null);
  const commandTransport = useRef<AbortController | null>(null);
  const submittedLineIds = useRef<string[]>([]);
  const submittedTotal = useRef('0');
  const [accessDenied, setAccessDenied] = useState(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      reviewController.current?.abort();
      commandTransport.current?.abort();
      request.current = null;
      correction?.onLocked(false);
      onLocked?.(false);
    };
  }, []);
  const busy = useRef(false),
    request = useRef<InvoiceRequest | null>(null),
    uncertain = useRef(false);
  const [locked, setLocked] = useState(false),
    [stepUp, setStepUp] = useState(false);
  const [password, setPassword] = useState(''),
    [stepError, setStepError] = useState<string | null>(null);
  const [result, setResult] = useState<{ invoiceId: string; totalAmount: string } | null>(null);
  const [approval, setApproval] = useState<{ id: string; amount: string } | null>(null);
  useCommandFeedback({
    success: approval ? text('pendingApproval') : result ? text('created') : null,
    error: error ? text(error) : null,
    operation: correction?.invoiceId,
  });
  const [adjustmentReview, setAdjustmentReview] = useState<InvoiceAdjustmentReview | null>(null);
  const [replacementReview, setReplacementReview] = useState<InvoiceReplacementReview | null>(null);
  const [manualReview, setManualReview] = useState<ManualInvoiceReview | null>(null);
  const originalInvoice = adjustmentReview?.data ?? replacementReview?.data;
  const originalRows = originalInvoice
    ? invoiceFinancialReviewRows(originalInvoice, locale, numbers, (value) =>
        new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(value))
      )
    : [];
  const summarizesOriginal = (id: string) => id === 'profile' || id === 'invoiceTotal';
  const originalFacts = originalRows
    .filter(({ id }) => summarizesOriginal(id))
    .map((row) => (row.id === 'invoiceTotal' ? { ...row, label: text('originalTotal') } : row));
  const originalDetails = originalRows.filter(({ id }) => !summarizesOriginal(id));
  const financialGate = useRiskConfirmation(
    JSON.stringify([
      request.current?.idempotencyKey,
      request.current?.expectedReviewHash,
      request.current?.correction?.expectedReviewHash,
    ]),
    locale,
    'financial'
  );
  const authorized = useRef(financialGate.allowed);
  authorized.current = financialGate.allowed;
  const submitButton = useRef<HTMLButtonElement>(null);
  const signed = invoiceAdjustmentAmount(amount, direction) ?? 0n;
  const adjustmentMagnitude = signed < 0n ? -signed : signed;
  const validAdjustment = signed !== 0n && Boolean(reason.trim());
  const invoiceDraft = correction?.kind === 'adjustment' ? null : inspectInvoiceDraft(lines);
  const calculation =
    correction?.kind === 'adjustment'
      ? validAdjustment
        ? { lines: [], total: adjustmentMagnitude }
        : null
      : invoiceDraft?.calculation;
  const totalIssue =
    invoiceDraft?.issue === 'totalZero' || invoiceDraft?.issue === 'totalLimit'
      ? text(invoiceDraft.issue)
      : undefined;
  const lineTotals = new Map(
    lines.flatMap((line) => {
      const values = invoiceLineValues(line);
      return values ? [[line.id, numbers.money(values.total)] as const] : [];
    })
  );
  const lineError = [draft.errors.lines?.message, draft.errors.lines?.root?.message].find(
    (message): message is string => typeof message === 'string'
  );
  const formLineError = lineError === totalIssue ? undefined : lineError;

  function changeLock(value: boolean) {
    setLocked(value);
    correction?.onLocked(value);
    onLocked?.(value);
  }

  const sourceFingerprint = correction
    ? JSON.stringify({
        invoiceId: correction.invoiceId,
        profileId: correction.profileId,
        state: correction.state,
        paidAmount: correction.paidAmount,
        totalAmount: correction.totalAmount,
        lines: correction.lines,
      })
    : null;
  const acceptedSource = useRef(sourceFingerprint);
  useEffect(() => {
    if (acceptedSource.current === sourceFingerprint) return;
    acceptedSource.current = sourceFingerprint;
    if (!request.current || uncertain.current) return;
    unlock();
    setStepUp(false);
    setPassword('');
    setError('conflict');
  }, [sourceFingerprint]);

  useEffect(() => {
    if (correction) return;
    const abort = new AbortController();
    const active = () => !abort.signal.aborted && currentLookup.current === lookupScope;
    setLoading(true);
    setLookupError(null);
    if (!before) setLoadedQuery(null);
    const params = new URLSearchParams({ search: query });
    if (before) params.set('before', before);
    const load = () =>
      void readStaff(
        'profiles',
        'list',
        `/api/admin/invoices/manual/profiles?${params}`,
        abort.signal
      )
        .then(async (response) => {
          if (!response.ok)
            throw new Error(
              response.status === 403 || response.status === 401 ? 'denied' : 'lookup'
            );
          const data = (await response.json()) as {
            items?: Profile[];
            nextBefore?: string | null;
          };
          if (
            !Array.isArray(data.items) ||
            data.items.some((item) => typeof item.id !== 'string' || typeof item.title !== 'string')
          )
            throw new Error('lookup');
          if (active()) {
            setSelectedRecipient((current) =>
              current ? (data.items!.find((profile) => profile.id === current.id) ?? current) : null
            );
            setProfiles((current) => {
              if (!before) return data.items!;
              const shown = new Set(current.map((profile) => profile.id));
              return [...current, ...data.items!.filter((profile) => !shown.has(profile.id))];
            });
            setNextBefore(data.nextBefore ?? null);
            setLoadedQuery(query);
          }
        })
        .catch((cause: unknown) => {
          if (active()) {
            if (cause instanceof Error && cause.message === 'denied') {
              denyWork();
              return;
            }
            setLookupError(cause instanceof Error ? cause.message : 'lookup');
          }
        })
        .finally(() => {
          if (active()) setLoading(false);
        });
    const timer = query && !before ? window.setTimeout(load, 250) : undefined;
    if (timer === undefined) load();
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [lookupScope, correction, readStaff]);

  function searchProfiles(input: string) {
    if (locked || busy.current) return;
    const nextQuery = input.trim().slice(0, 100);
    if (nextQuery === query) return;
    setBefore(null);
    setNextBefore(null);
    setQuery(nextQuery);
  }

  useEffect(() => {
    if (!locked) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [locked]);

  function unlock() {
    reviewController.current?.abort();
    commandTransport.current?.abort();
    submittedLineIds.current = [];
    request.current = null;
    uncertain.current = false;
    changeLock(false);
    setAdjustmentReview(null);
    setReplacementReview(null);
    setManualReview(null);
  }
  const owns = (submitted: InvoiceRequest) =>
    live.current &&
    request.current === submitted &&
    getProfileContextRevision() === profileRevision;
  function reportPublicFields(status: number, value: unknown) {
    const { fields } = inputErrorFields(value, status);
    if (!fields || !draft.applyServerErrors(fields, submittedLineIds.current)) return false;
    toast.error(text('invalid'));
    return true;
  }
  function denyWork() {
    unlock();
    setStepUp(false);
    setPassword('');
    setProfiles([]);
    setSelectedRecipient(null);
    setNextBefore(null);
    setLoadedQuery(null);
    const line = blankLine();
    draft.form.reset({
      profileId: '',
      reason: '',
      amount: '',
      direction: 'charge',
      lineOrder: [line.id],
      lines: { [line.id]: line },
    });
    setAccessDenied(true);
    correction?.onDenied?.();
  }
  async function send(): Promise<'done' | 'step-up' | 'error'> {
    const submitted = request.current;
    if (!submitted || !owns(submitted) || !authorized.current) return 'error';
    const controller = new AbortController();
    commandTransport.current = controller;
    try {
      const path = submitted.correction
        ? `/api/admin/invoices/${submitted.correction.invoiceId}/corrections`
        : '/api/admin/invoices/manual';
      const body = submitted.correction
        ? {
            kind: submitted.correction.kind,
            reason: submitted.correction.reason,
            idempotencyKey: submitted.idempotencyKey,
            ...(submitted.correction.kind === 'replacement'
              ? {
                  lines: submitted.lines,
                  expectedReviewHash: submitted.correction.expectedReviewHash,
                }
              : {
                  amount: submitted.correction.amount,
                  expectedReviewHash: submitted.correction.expectedReviewHash,
                }),
          }
        : submitted;
      const { response, data } = await readWithDeadline(controller.signal, async (signal) => {
        const response = await fetch(path, {
          method: 'POST',
          headers: withCsrf({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(body),
          signal,
        });
        const data = (await response.json()) as {
          error?: unknown;
          invoiceId?: string;
          profileId?: string;
          totalAmount?: string;
          state?: string;
          originalInvoiceId?: string;
          kind?: string;
          amount?: string;
          idempotencyKey?: string;
          reason?: string;
          status?: string;
          approvalRequestId?: string;
        };
        return { response, data };
      });
      if (!owns(submitted)) return 'error';
      if (response.status === 403 && authErrorCode(data) === ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code)
        return 'step-up';
      if (!response.ok) {
        if ([401, 403, 404].includes(response.status)) {
          denyWork();
          return 'error';
        }
        if (!uncertain.current && reportPublicFields(response.status, data)) {
          setError(null);
          unlock();
          return 'error';
        }
        if (response.status >= 500) uncertain.current = true;
        setError(
          uncertain.current
            ? 'uncertain'
            : response.status === 401 || response.status === 403
              ? 'denied'
              : response.status === 409
                ? 'conflict'
                : 'invalid'
        );
        if (!uncertain.current) unlock();
        return 'error';
      }
      if (response.status === 202) {
        if (
          submitted.correction?.kind !== 'adjustment' ||
          data.status !== 'pending_approval' ||
          typeof data.approvalRequestId !== 'string' ||
          !isInvoiceUuid(data.approvalRequestId) ||
          data.originalInvoiceId !== submitted.correction.invoiceId ||
          data.kind !== 'adjustment' ||
          data.idempotencyKey !== submitted.idempotencyKey ||
          data.reason !== submitted.correction.reason ||
          data.amount !== submitted.correction.amount
        )
          throw new Error('Invalid pending approval response');
        setApproval({ id: data.approvalRequestId, amount: submitted.correction.amount });
        setError(null);
        unlock();
        return 'done';
      }
      if (
        typeof data.invoiceId !== 'string' ||
        !isInvoiceUuid(data.invoiceId) ||
        data.profileId !== submitted.profileId ||
        typeof data.totalAmount !== 'string' ||
        !/^\d{1,19}$/.test(data.totalAmount) ||
        BigInt(data.totalAmount) <= 0n ||
        BigInt(data.totalAmount) > maxIrr ||
        (!submitted.correction &&
          (![
            'Unpaid',
            'PaymentUnderReview',
            'PartiallyFunded',
            'Paid',
            'Overdue',
            'Cancelled',
            'PartiallyRefunded',
            'Refunded',
          ].includes(data.state ?? '') ||
            BigInt(data.totalAmount) !== BigInt(submittedTotal.current))) ||
        (submitted.correction &&
          (data.invoiceId === submitted.correction.invoiceId ||
            data.originalInvoiceId !== submitted.correction.invoiceId ||
            data.kind !== submitted.correction.kind ||
            data.idempotencyKey !== submitted.idempotencyKey ||
            data.reason !== submitted.correction.reason ||
            data.amount !== submitted.correction.amount ||
            BigInt(data.totalAmount) !==
              (BigInt(submitted.correction.amount) < 0n
                ? -BigInt(submitted.correction.amount)
                : BigInt(submitted.correction.amount))))
      )
        throw new Error('Invalid response');
      setResult({
        invoiceId: data.invoiceId,
        totalAmount: submitted.correction ? submitted.correction.amount : data.totalAmount,
      });
      setError(null);
      unlock();
      return 'done';
    } catch {
      if (!owns(submitted)) return 'error';
      uncertain.current = true;
      setError('uncertain');
      return 'error';
    } finally {
      if (commandTransport.current === controller) commandTransport.current = null;
    }
  }
  async function resume() {
    const submitted = request.current;
    if (!submitted || !live.current) return;
    const current = () => owns(submitted);
    const correctionCommand = submitted.correction;
    if (
      !(correctionCommand ? correctionCommand.expectedReviewHash : submitted.expectedReviewHash)
    ) {
      const controller = new AbortController();
      reviewController.current = controller;
      try {
        const response = await readReview(
          correctionCommand
            ? `/api/admin/invoices/${encodeURIComponent(correctionCommand.invoiceId)}/corrections/review`
            : '/api/admin/invoices/manual/review',
          {
            method: 'POST',
            headers: withCsrf({ 'Content-Type': 'application/json' }),
            signal: controller.signal,
            body: JSON.stringify(
              correctionCommand
                ? {
                    kind: correctionCommand.kind,
                    reason: correctionCommand.reason,
                    ...(correctionCommand.kind === 'replacement'
                      ? { lines: submitted.lines }
                      : { amount: correctionCommand.amount }),
                  }
                : submitted
            ),
          },
          true
        );
        const value: unknown = await response.json();
        if (!current()) return;
        if (!response.ok) {
          if ([401, 403, 404].includes(response.status)) {
            denyWork();
            return;
          }
          if (!reportPublicFields(response.status, value))
            setError(
              response.status === 409
                ? 'conflict'
                : response.status >= 500
                  ? 'reviewFailed'
                  : 'invalid'
            );
          unlock();
          return;
        }
        const {
          parseManualInvoiceReview,
          parseInvoiceAdjustmentReview,
          parseInvoiceReplacementReview,
        } = await import('@barghsa/shared/finance');
        if (!current()) return;
        if (!correctionCommand) {
          const review = parseManualInvoiceReview(value);
          if (
            !review ||
            review.scope.profileId !== submitted.profileId ||
            review.scope.resourceId !== submitted.idempotencyKey ||
            review.data.contractId !== null ||
            review.data.totals.total !== submittedTotal.current ||
            review.data.lines.length !== submitted.lines.length ||
            review.data.lines.some((line, index) => {
              const original = submitted.lines[index]!;
              return (
                line.description !== original.description ||
                line.quantity !== original.quantity ||
                line.unitPrice !== original.unitPrice ||
                line.vatRate !== original.vatRate ||
                line.isTaxable !== original.isTaxable
              );
            })
          )
            throw Error('Invalid manual invoice review');
          submitted.expectedReviewHash = review.hash;
          setManualReview(review);
        } else if (correctionCommand.kind === 'replacement') {
          const review = parseInvoiceReplacementReview(value);
          if (
            !review ||
            review.scope.resourceId !== correctionCommand.invoiceId ||
            review.scope.profileId !== submitted.profileId ||
            review.data.replacement.reason !== correctionCommand.reason ||
            review.data.replacement.totals.total !== correctionCommand.amount ||
            review.data.replacement.lines.length !== submitted.lines.length ||
            review.data.replacement.lines.some((line, index) => {
              const original = submitted.lines[index]!;
              return (
                line.description !== original.description ||
                line.quantity !== original.quantity ||
                line.unitPrice !== original.unitPrice ||
                line.vatRate !== original.vatRate ||
                line.taxable !== original.isTaxable
              );
            })
          )
            throw Error('Invalid replacement review');
          correctionCommand.expectedReviewHash = review.hash;
          setReplacementReview(review);
        } else {
          const review = parseInvoiceAdjustmentReview(value);
          if (
            !review ||
            review.scope.resourceId !== correctionCommand.invoiceId ||
            review.scope.profileId !== submitted.profileId ||
            review.data.adjustment.amount !== correctionCommand.amount ||
            review.data.adjustment.reason !== correctionCommand.reason
          )
            throw Error('Invalid adjustment review');
          correctionCommand.expectedReviewHash = review.hash;
          setAdjustmentReview(review);
        }
      } catch {
        if (!current()) return;
        setError('reviewFailed');
        unlock();
      }
      return;
    }
    if ((await send()) === 'step-up' && current()) {
      setPassword('');
      setStepError(null);
      setStepUp(true);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      busy.current ||
      result ||
      approval ||
      accessDenied ||
      (!request.current && (!ready || loading || lookupError || unavailable))
    )
      return;
    busy.current = true;
    setActing(true);
    changeLock(true);
    setError(null);
    try {
      if (request.current) {
        await resume();
        return;
      }
      await draft.form.handleSubmit(async (values) => {
        if (!live.current) return;
        const rows = values.lineOrder.map((id) => values.lines[id]!);
        const calculated =
          correction?.kind === 'adjustment' ? null : inspectInvoiceDraft(rows).calculation;
        const value =
          correction?.kind === 'adjustment'
            ? invoiceAdjustmentAmount(values.amount, values.direction)
            : (calculated?.total ?? null);
        if (value === null) return;
        submittedTotal.current = (value < 0n ? -value : value).toString();
        submittedLineIds.current = [...values.lineOrder];
        request.current = {
          profileId: values.profileId.trim().toLowerCase(),
          lines: calculated?.lines ?? [],
          idempotencyKey: crypto.randomUUID(),
          ...(correction
            ? {
                correction: {
                  kind: correction.kind,
                  invoiceId: correction.invoiceId,
                  reason: values.reason.trim(),
                  amount: value.toString(),
                },
              }
            : {}),
        };
        await resume();
      })();
      if (live.current && !request.current) changeLock(false);
    } finally {
      if (live.current) {
        busy.current = false;
        setActing(false);
      }
    }
  }
  async function confirmCorrectionReview() {
    if (
      !authorized.current ||
      busy.current ||
      unavailable ||
      !live.current ||
      !request.current ||
      (!adjustmentReview && !replacementReview)
    )
      return;
    setAdjustmentReview(null);
    setReplacementReview(null);
    busy.current = true;
    setActing(true);
    try {
      if ((await send()) === 'step-up') {
        setPassword('');
        setStepError(null);
        setStepUp(true);
      }
    } finally {
      if (live.current) {
        busy.current = false;
        setActing(false);
      }
    }
  }
  async function confirmManualReview() {
    if (
      !authorized.current ||
      busy.current ||
      unavailable ||
      !live.current ||
      !request.current ||
      !manualReview
    )
      return;
    setManualReview(null);
    busy.current = true;
    setActing(true);
    try {
      if ((await send()) === 'step-up') {
        setPassword('');
        setStepError(null);
        setStepUp(true);
      }
    } finally {
      if (live.current) {
        busy.current = false;
        setActing(false);
      }
    }
  }
  function closeStepUp() {
    if (busy.current) return;
    setPassword('');
    setStepError(null);
    setStepUp(false);
    if (!uncertain.current) unlock();
    else setError('uncertain');
    submitButton.current?.focus();
  }
  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!password || busy.current || unavailable || !request.current) return;
    const submitted = request.current;
    if (!owns(submitted)) return;
    const controller = new AbortController();
    commandTransport.current = controller;
    busy.current = true;
    setActing(true);
    setStepError(null);
    try {
      const response = await readWithDeadline(controller.signal, (signal) =>
        fetch('/api/auth/step-up', {
          method: 'POST',
          headers: withCsrf({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ password }),
          signal,
        })
      );
      if (!owns(submitted)) return;
      setPassword('');
      if (!response.ok) {
        setStepError('verifyFailed');
        return;
      }
      const outcome = await send();
      if (outcome === 'step-up') {
        setStepError('verifyFailed');
        return;
      }
      if (live.current) {
        setStepUp(false);
        submitButton.current?.focus();
      }
    } catch {
      if (owns(submitted)) {
        setPassword('');
        setStepError('verifyUnavailable');
      }
    } finally {
      if (commandTransport.current === controller) commandTransport.current = null;
      if (live.current) {
        busy.current = false;
        setActing(false);
      }
    }
  }
  function updateLine(id: string, field: keyof Omit<DraftLine, 'id'>, value: string) {
    const [, setValue] = draft.field(`lines.${id}.${field}`);
    setValue(value);
    if (lineError) void draft.form.trigger('lines');
    setError(null);
  }

  function renderDescription(line: DraftLine) {
    const field = `lines.${line.id}.description` as const;
    const errorId = draft.errorId(field);
    const length = line.description.trim().length;
    const error =
      length > invoiceDescriptionLimit
        ? { message: text('descriptionTooLong') }
        : draft.errors.lines?.[line.id]?.description;
    const inputId = `manual-description-${line.id}`;
    return (
      <Field className="min-w-0 gap-1">
        <FieldLabel htmlFor={inputId}>{text('lineDescription')}</FieldLabel>
        <Input
          id={inputId}
          {...draft.bind(field)}
          required
          aria-required="true"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={
            error ? `${errorId} manual-line-description-help` : 'manual-line-description-help'
          }
          dir="auto"
          value={line.description}
          onChange={(event) => updateLine(line.id, 'description', event.target.value)}
        />
        <div className="flex justify-end">
          <RecordCharacterCount
            length={length}
            maxLength={invoiceDescriptionLimit}
            locale={locale}
          />
        </div>
        <InvoiceFieldFeedback
          reserveSpace={false}
          id={errorId}
          error={error}
          message={text('descriptionInvalid')}
        />
      </Field>
    );
  }

  if (accessDenied) return <InvoiceFormAlert message={text('denied')} />;
  if (approval)
    return (
      <div className="mt-6 flex flex-col gap-4" role="status">
        <p>
          {text('pendingApproval')} <strong>{numbers.money(approval.amount)}</strong>
        </p>
        <p>
          {text('approvalReference')} <bdi>{approval.id}</bdi>
        </p>
        <a
          href={`/admin/approval-requests/${encodeURIComponent(approval.id)}`}
          className="text-foreground underline underline-offset-4"
        >
          {text('openApprovals')}
        </a>
      </div>
    );

  if (result)
    return (
      <div className="mt-6 flex flex-col gap-4" role="status">
        <p>
          {text('created')} <strong>{numbers.money(result.totalAmount)}</strong>
        </p>
        <p>
          {text('reference')} <bdi>{result.invoiceId}</bdi>
        </p>
        {renderInvoiceLink?.(result.invoiceId)}
        {!correction && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setResult(null);
              draft.form.reset();
              setSelectedRecipient(null);
            }}
          >
            {text('another')}
          </Button>
        )}
      </div>
    );

  return (
    <>
      {cancelAction && (
        <RecordDraftGuard
          dirty={() => isDirty}
          saving={() => busy.current || locked}
          locale={locale}
        />
      )}
      <form
        onSubmit={submit}
        noValidate
        className={recordEditorFormSurface}
        onFocus={keepRecordFieldVisible}
        aria-label={text('title')}
        aria-busy={acting || draft.form.formState.isSubmitting || undefined}
      >
        {!correction && (
          <RecordEditorSection title={text('billTo')}>
            <div className="min-w-0 max-w-lg">
              <Field
                className="min-w-0 gap-1"
                data-disabled={locked}
                data-invalid={error === 'invalid' && !profileId}
              >
                <FieldLabel htmlFor="manual-profile">{text('profile')}</FieldLabel>
                <CatalogueChoicePicker
                  id="manual-profile"
                  locale={locale}
                  field={profileField}
                  options={profileOptions}
                  selected={profileId}
                  disabled={locked}
                  remoteSearch={{
                    query,
                    onQueryChange: searchProfiles,
                    selectedOption: retainedOption,
                    status: lookupError
                      ? text('lookup')
                      : loading || !ready
                        ? text('loading')
                        : undefined,
                    maxLength: 100,
                  }}
                  aria-describedby={
                    [
                      profileField['aria-describedby'],
                      billedProfile && 'manual-profile-details',
                      retainedDuringSearch && 'manual-profile-retained',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  labels={{
                    search: text('findProfile'),
                    noMatches: text('noProfiles'),
                    empty: text('noProfiles'),
                    unavailable: text('profileInvalid'),
                  }}
                  onChange={(id) => {
                    if (locked || busy.current || !ready || id === profileId) return;
                    const recipient = profiles.find((profile) => profile.id === id);
                    if (!recipient) return;
                    setSelectedRecipient(recipient);
                    setProfileId(id);
                  }}
                />
                {billedProfile && (
                  <p id="manual-profile-details" className="text-xs text-muted-foreground">
                    {billedProfile.detail}
                  </p>
                )}
                <InvoiceFieldFeedback
                  reserveSpace={false}
                  id={draft.errorId('profileId')}
                  error={draft.errors.profileId}
                  message={text('profileInvalid')}
                />
                {retainedDuringSearch && (
                  <p
                    id="manual-profile-retained"
                    role="status"
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
                  >
                    <span>{text('recipientRetained')}</span>
                    <bdi className="font-medium text-foreground">{retainedDuringSearch.title}</bdi>
                  </p>
                )}
                {nextBefore && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={locked || loading}
                    onClick={() => {
                      setBefore(nextBefore);
                      setRevision((value) => value + 1);
                    }}
                  >
                    {text('moreProfiles')}
                  </Button>
                )}
              </Field>
            </div>
            {lookupError && (
              <Alert variant="destructive">
                <AlertDescription>
                  {text(lookupError === 'denied' ? 'denied' : 'lookup')}
                </AlertDescription>
                <Button
                  type="button"
                  variant="outline"
                  disabled={locked || loading}
                  onClick={() => setRevision((value) => value + 1)}
                >
                  {text('retryLookup')}
                </Button>
              </Alert>
            )}
          </RecordEditorSection>
        )}
        {correction && (
          <RecordEditorSection title={text('title')}>
            <Field data-disabled={locked || unavailable} className="max-w-prose gap-1.5">
              <FieldLabel htmlFor="correction-reason">{text('reason')}</FieldLabel>
              <Textarea
                id="correction-reason"
                {...draft.bind('reason')}
                dir="auto"
                required
                aria-required="true"
                aria-invalid={reasonTooLong || Boolean(draft.errors.reason) || undefined}
                rows={2}
                className="min-h-14 max-h-36 resize-y"
                aria-describedby={
                  reasonTooLong || draft.errors.reason
                    ? `${draft.errorId('reason')} correction-reason-help`
                    : 'correction-reason-help'
                }
                disabled={locked || unavailable}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <RecordNoteHelp
                id="correction-reason-help"
                length={reasonLength}
                maxLength={invoiceCorrectionReasonLimit}
                locale={locale}
              >
                {text(
                  correction.kind === 'replacement'
                    ? 'replacementReasonExample'
                    : 'adjustmentReasonExample'
                )}
              </RecordNoteHelp>
              <InvoiceFieldFeedback
                reserveSpace={false}
                id={draft.errorId('reason')}
                error={reasonTooLong ? { message: text('reasonTooLong') } : draft.errors.reason}
                message={text('reasonInvalid')}
              />
            </Field>
            {correction.kind === 'adjustment' && (
              <>
                <fieldset disabled={locked || unavailable} className="min-w-0">
                  <legend className="mb-2 text-sm font-medium">{text('reviewDirection')}</legend>
                  <div className={recordEditorGrid}>
                    {(
                      [
                        ['charge', 'reviewCharge', 'chargeAdjustmentHelp'],
                        ['credit', 'creditAdjustment', 'creditAdjustmentHelp'],
                      ] as const
                    ).map(([choice, title, help]) => (
                      <label
                        key={choice}
                        className="flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 hover:bg-muted/40 has-checked:border-primary/45 has-checked:bg-primary/5 has-disabled:cursor-not-allowed has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
                      >
                        <input
                          name="correction-direction"
                          type="radio"
                          value={choice}
                          checked={direction === choice}
                          onChange={() => setDirection(choice)}
                          aria-labelledby={`correction-${choice}-label`}
                          aria-describedby={`correction-${choice}-help`}
                          className="mt-1 size-4 shrink-0 accent-primary"
                        />
                        <span className="min-w-0 space-y-1">
                          <span
                            id={`correction-${choice}-label`}
                            className="block text-sm font-medium"
                          >
                            {text(title)}
                          </span>
                          <span
                            id={`correction-${choice}-help`}
                            className="block text-xs text-muted-foreground"
                          >
                            {text(help)}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field data-disabled={locked || unavailable} className="max-w-sm">
                  <FieldLabel htmlFor="correction-amount">{text('amount')}</FieldLabel>
                  <Input
                    id="correction-amount"
                    {...draft.bind('amount')}
                    required
                    aria-required="true"
                    dir="ltr"
                    inputMode="numeric"
                    disabled={locked || unavailable}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    aria-describedby={[
                      'correction-amount-hint',
                      draft.errors.amount ? draft.errorId('amount') : undefined,
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  />
                  <InvoiceFieldFeedback
                    reserveSpace={false}
                    id={draft.errorId('amount')}
                    error={draft.errors.amount}
                    message={text('amountInvalid')}
                  />
                  <p
                    id="correction-amount-hint"
                    className="text-sm wrap-anywhere text-muted-foreground"
                  >
                    {adjustmentMagnitude > 0n ? (
                      <bdi className="font-medium tabular-nums text-foreground">
                        {numbers.reviewMoney(adjustmentMagnitude)}
                      </bdi>
                    ) : (
                      text('amountHint')
                    )}
                  </p>
                </Field>
              </>
            )}
          </RecordEditorSection>
        )}
        {correction?.kind !== 'adjustment' && (
          <RecordEditorSection
            title={text('lines')}
            description={
              <>
                {text('linesHelp')}{' '}
                <span id="manual-line-description-help">{text('lineDescriptionHelp')}</span>
              </>
            }
          >
            <DynamicFieldArray
              value={lines}
              onChange={setLines}
              getItemKey={(line) => line.id}
              createItem={blankLine}
              addLabel={text('addLine')}
              removeLabel={(_, index) => `${text('removeLine')} ${numbers.number(index + 1)}`}
              moveUpLabel={(_, index) => `${text('moveLineUp')} ${numbers.number(index + 1)}`}
              moveDownLabel={(_, index) => `${text('moveLineDown')} ${numbers.number(index + 1)}`}
              minItems={1}
              maxItems={100}
              disabled={locked || unavailable}
              renderItem={(line, index, actions) => (
                <FieldSet
                  aria-labelledby={`manual-line-${line.id}`}
                  disabled={locked || unavailable}
                  className="@container relative min-w-0 gap-0 rounded-lg border"
                >
                  <p
                    id={`manual-line-${line.id}`}
                    className="flex min-h-11 items-center gap-1 rounded-t-lg border-b bg-muted/30 px-3 text-sm font-medium"
                  >
                    {text('line')} {numbers.number(index + 1)}
                  </p>
                  <div className="grid min-w-0 gap-2 px-3 py-2.5 @min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] sm:gap-3">
                    {renderDescription(line)}
                    <div className="grid min-w-0 grid-cols-2 gap-2 @min-[27rem]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3">
                      <Field className="col-span-2 min-w-0 gap-1 @min-[27rem]:col-span-1">
                        <FieldLabel htmlFor={`manual-price-${line.id}`}>
                          {text('unitPrice')}
                        </FieldLabel>
                        <Input
                          id={`manual-price-${line.id}`}
                          {...draft.bind(`lines.${line.id}.unitPrice`)}
                          required
                          aria-required="true"
                          inputMode="numeric"
                          dir="ltr"
                          value={line.unitPrice}
                          onChange={(event) => updateLine(line.id, 'unitPrice', event.target.value)}
                        />
                        <InvoiceFieldFeedback
                          reserveSpace={false}
                          id={draft.errorId(`lines.${line.id}.unitPrice`)}
                          error={draft.errors.lines?.[line.id]?.unitPrice}
                          message={text('priceInvalid')}
                        />
                      </Field>
                      <Field className="min-w-0 gap-1">
                        <FieldLabel htmlFor={`manual-quantity-${line.id}`}>
                          {text('quantity')}
                        </FieldLabel>
                        <Input
                          id={`manual-quantity-${line.id}`}
                          {...draft.bind(`lines.${line.id}.quantity`)}
                          required
                          aria-required="true"
                          inputMode="numeric"
                          dir="ltr"
                          maxLength={10}
                          value={line.quantity}
                          onChange={(event) => updateLine(line.id, 'quantity', event.target.value)}
                        />
                        <InvoiceFieldFeedback
                          reserveSpace={false}
                          id={draft.errorId(`lines.${line.id}.quantity`)}
                          error={draft.errors.lines?.[line.id]?.quantity}
                          message={text('quantityInvalid')}
                        />
                      </Field>
                      <Field className="min-w-0 gap-1">
                        <FieldLabel htmlFor={`manual-vat-${line.id}`}>{text('vat')}</FieldLabel>
                        <Input
                          id={`manual-vat-${line.id}`}
                          {...draft.bind(`lines.${line.id}.vat`)}
                          required
                          aria-required="true"
                          inputMode="decimal"
                          dir="ltr"
                          maxLength={6}
                          value={line.vat}
                          onChange={(event) => updateLine(line.id, 'vat', event.target.value)}
                        />
                        <InvoiceFieldFeedback
                          reserveSpace={false}
                          id={draft.errorId(`lines.${line.id}.vat`)}
                          error={draft.errors.lines?.[line.id]?.vat}
                          message={text('vatInvalid')}
                        />
                      </Field>
                    </div>
                  </div>
                  {lineTotals.has(line.id) && (
                    <dl className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-b-lg border-t bg-muted/25 px-3 py-2 text-sm">
                      <dt className="text-muted-foreground">{text('lineTotalWithVat')}</dt>
                      <dd className="font-medium tabular-nums wrap-anywhere">
                        <bdi>{lineTotals.get(line.id)}</bdi>
                      </dd>
                    </dl>
                  )}
                  {lines.length > 1 && (
                    <div className="absolute end-3 top-0 [&_button]:border-transparent! [&_button]:bg-transparent! [&_button:hover]:bg-muted!">
                      {actions}
                    </div>
                  )}
                </FieldSet>
              )}
            />
            {calculation && 'subtotal' in calculation && (
              <dl
                data-testid="invoice-draft-breakdown"
                aria-label={text('draftBreakdown')}
                className="grid min-w-0 gap-2 rounded-lg bg-muted/45 p-3 text-sm sm:grid-cols-2"
              >
                {(
                  [
                    [text('manualReviewSubtotal'), calculation.subtotal],
                    [text('manualReviewVat'), calculation.vat],
                  ] as const
                ).map(([label, value]) => (
                  <div
                    key={label}
                    className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 sm:block"
                  >
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">
                      <bdi>{numbers.money(value)}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </RecordEditorSection>
        )}
        {(draft.errors.root?.validation?.message || formLineError || error) && (
          <div className="space-y-2 px-4 py-3 sm:px-6">
            <InvoiceFormAlert message={draft.errors.root?.validation?.message ?? formLineError} />
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{text(error)}</AlertDescription>
              </Alert>
            )}
          </div>
        )}
        <StickyRecordEditorActions
          secondary={
            <div aria-live="polite" className="min-w-0 space-y-0.5">
              {calculation ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    {text(
                      correction?.kind === 'adjustment'
                        ? direction === 'credit'
                          ? 'creditAdjustment'
                          : 'reviewCharge'
                        : 'draftTotal'
                    )}
                  </p>
                  <strong className="block text-sm tabular-nums [overflow-wrap:anywhere] sm:text-base">
                    <bdi>
                      {numbers.money(
                        correction?.kind === 'adjustment' ? signed : calculation.total
                      )}
                    </bdi>
                  </strong>
                </>
              ) : (
                <p
                  role={totalIssue && lineError === totalIssue ? 'alert' : undefined}
                  className={
                    totalIssue ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
                  }
                >
                  {totalIssue ??
                    text(correction?.kind === 'adjustment' ? 'adjustmentIncomplete' : 'incomplete')}
                </p>
              )}
            </div>
          }
        >
          {cancelAction}
          <Button
            ref={submitButton}
            type="submit"
            className={correction ? 'hover:bg-primary' : undefined}
            disabled={
              acting ||
              draft.form.formState.isSubmitting ||
              stepUp ||
              (!locked && (!ready || loading || !!lookupError || unavailable))
            }
          >
            {acting && (
              <span
                aria-hidden="true"
                className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
              />
            )}
            {acting ? text('issuing') : locked ? text('retry') : text('issue')}
          </Button>
        </StickyRecordEditorActions>
      </form>
      <Dialog
        open={Boolean(manualReview)}
        onOpenChange={(open) => {
          if (!open && !acting) unlock();
        }}
      >
        <DialogContent dir={locale === 'fa' ? 'rtl' : 'ltr'} className={reviewDialogClassName}>
          <DialogHeader>
            <DialogTitle>{text('manualReviewTitle')}</DialogTitle>
            <DialogDescription className="rounded-lg bg-muted px-3 py-2 text-start text-foreground">
              {text('manualReviewOutcome')}
            </DialogDescription>
          </DialogHeader>
          {manualReview && (
            <InvoiceReviewSummary
              label={text('total')}
              amount={manualReview.data.totals.total}
              detailsLabel={text('manualReviewDetails')}
              facts={[
                {
                  id: 'profile',
                  label: text('profile'),
                  value: (
                    <span
                      className="flex min-w-0 flex-col gap-1"
                      dir={locale === 'fa' ? 'rtl' : 'ltr'}
                    >
                      <bdi>{manualReview.data.profile.title || text('untitled')}</bdi>
                      <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                        <span>
                          {profileTypeText(manualReview.data.profile.profileType, locale)}
                        </span>
                        <bdi dir="ltr" className="font-mono">
                          {profileReference(manualReview.data.profile.id)}
                        </bdi>
                      </span>
                    </span>
                  ),
                },
                {
                  id: 'due',
                  label: text('manualReviewDueRule'),
                  value: `${numbers.number(manualReview.data.dueRule.configDays)} ${text('manualReviewDueDays')}`,
                },
                {
                  id: 'subtotal',
                  label: text('manualReviewSubtotal'),
                  value: numbers.money(manualReview.data.totals.subtotal),
                },
                {
                  id: 'vat',
                  label: text('manualReviewVat'),
                  value: numbers.money(manualReview.data.totals.vat),
                },
              ]}
              details={[
                {
                  id: 'profile-id',
                  label: text('manualReviewProfileId'),
                  value: manualReview.data.profile.id,
                },
                ...manualReview.data.lines.map((line, index) => ({
                  id: `line-${index}`,
                  label: `${text('line')} ${numbers.number(index + 1)} · ${line.description}`,
                  value: (
                    <span className="flex flex-col gap-1">
                      <span>
                        {numbers.number(line.quantity)} × {numbers.money(line.unitPrice)}
                      </span>
                      <span>
                        {text('manualReviewSubtotal')}: {numbers.money(line.lineTotal)}
                      </span>
                      <span>
                        {text('manualReviewVat')}: {numbers.money(line.vatAmount)}
                      </span>
                    </span>
                  ),
                })),
              ]}
            />
          )}
          <ConfirmationFields gate={financialGate} disabled={acting || unavailable} />
          <DialogFooter className={reviewFooterClassName}>
            <Button
              type="button"
              variant="outline"
              onClick={unlock}
              disabled={acting || unavailable}
            >
              {text('cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void confirmManualReview()}
              disabled={acting || unavailable || !financialGate.allowed}
            >
              {text('manualReviewConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(adjustmentReview)}
        onOpenChange={(open) => {
          if (!open && !acting) unlock();
        }}
      >
        <DialogContent dir={locale === 'fa' ? 'rtl' : 'ltr'} className={reviewDialogClassName}>
          <DialogHeader>
            <DialogTitle>{text('reviewTitle')}</DialogTitle>
            <DialogDescription>{text('reviewDescription')}</DialogDescription>
          </DialogHeader>
          {adjustmentReview && (
            <InvoiceReviewSummary
              label={text('amount')}
              amount={adjustmentReview.data.adjustment.absoluteAmount}
              detailsLabel={text('manualReviewDetails')}
              facts={[
                {
                  id: 'direction',
                  label: text('reviewDirection'),
                  value: text(
                    adjustmentReview.data.adjustment.direction === 'charge'
                      ? 'reviewCharge'
                      : 'reviewCredit'
                  ),
                },
                {
                  id: 'approval',
                  label: text('reviewApproval'),
                  value: text(
                    adjustmentReview.data.adjustment.approvalRequired
                      ? 'reviewApprovalRequired'
                      : 'reviewApprovalNotRequired'
                  ),
                },
                ...originalFacts,
                {
                  id: 'reason',
                  label: text('reason'),
                  value: adjustmentReview.data.adjustment.reason,
                  fullWidth: true,
                },
              ]}
              details={originalDetails}
            />
          )}
          <ConfirmationFields gate={financialGate} disabled={acting || unavailable} />
          <DialogFooter className={reviewFooterClassName}>
            <Button
              type="button"
              variant="outline"
              onClick={unlock}
              disabled={acting || unavailable}
            >
              {text('cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void confirmCorrectionReview()}
              variant="warning"
              disabled={acting || unavailable || !financialGate.allowed}
            >
              {text('reviewConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(replacementReview)}
        onOpenChange={(open) => {
          if (!open && !acting) unlock();
        }}
      >
        <DialogContent dir={locale === 'fa' ? 'rtl' : 'ltr'} className={reviewDialogClassName}>
          <DialogHeader>
            <DialogTitle>{text('replacementReviewTitle')}</DialogTitle>
            <DialogDescription>{text('replacementReviewDescription')}</DialogDescription>
          </DialogHeader>
          {replacementReview && (
            <InvoiceReviewSummary
              label={text('total')}
              amount={replacementReview.data.replacement.totals.total}
              detailsLabel={text('manualReviewDetails')}
              facts={[
                ...originalFacts,
                {
                  id: 'replacement-due-rule',
                  label: text('replacementReviewDueRule'),
                  value:
                    replacementReview.data.replacement.dueRule.configDays === null
                      ? text('replacementReviewDueAtIssue')
                      : `${numbers.number(replacementReview.data.replacement.dueRule.configDays)} ${text('replacementReviewDueDays')}`,
                  fullWidth: true,
                },
                {
                  id: 'replacement-reason',
                  label: text('reason'),
                  value: replacementReview.data.replacement.reason,
                  fullWidth: true,
                },
              ]}
              details={[
                ...replacementReview.data.replacement.lines.map((line, index) => ({
                  id: `replacement-${index}`,
                  label: `${text('replacementReviewLine')} ${numbers.number(index + 1)} · ${line.description}`,
                  value: (
                    <span className="flex flex-col gap-1">
                      <span>
                        {numbers.number(line.quantity)} × {numbers.money(line.unitPrice)}
                      </span>
                      <span>
                        {text('replacementReviewSubtotal')}: {numbers.money(line.subtotal)}
                      </span>
                      <span>
                        {text('replacementReviewVat')}: {numbers.money(line.vatAmount)}
                      </span>
                    </span>
                  ),
                })),
                ...originalDetails,
              ]}
            />
          )}
          <ConfirmationFields gate={financialGate} disabled={acting || unavailable} />
          <DialogFooter className={reviewFooterClassName}>
            <Button
              type="button"
              variant="outline"
              onClick={unlock}
              disabled={acting || unavailable}
            >
              {text('cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void confirmCorrectionReview()}
              variant="warning"
              disabled={acting || unavailable || !financialGate.allowed}
            >
              {text('replacementReviewConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={stepUp}
        onOpenChange={(open) => {
          if (!open) closeStepUp();
        }}
      >
        <DialogContent showCloseButton={false} dir={locale === 'fa' ? 'rtl' : 'ltr'}>
          <DialogHeader>
            <DialogTitle>{text('verifyTitle')}</DialogTitle>
            <DialogDescription>{text('verifyDescription')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={verify} className="flex flex-col gap-4">
            <FieldGroup>
              <Field data-invalid={Boolean(stepError)} data-disabled={acting || unavailable}>
                <FieldLabel htmlFor="manual-step-password">{text('password')}</FieldLabel>
                <Input
                  id="manual-step-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  aria-required="true"
                  value={password}
                  disabled={acting || unavailable}
                  aria-invalid={Boolean(stepError)}
                  aria-describedby={stepError ? 'manual-step-password-error' : undefined}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
            </FieldGroup>
            {stepError && (
              <Alert id="manual-step-password-error" variant="destructive">
                <AlertDescription>{text(stepError)}</AlertDescription>
              </Alert>
            )}
            <ConfirmationFields gate={financialGate} disabled={acting || unavailable} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeStepUp}
                disabled={acting || unavailable}
              >
                {text('cancel')}
              </Button>
              <Button type="submit" disabled={acting || !password || !financialGate.allowed}>
                {text('verify')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
