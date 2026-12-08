import { toast } from '../lib/toast-api.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { ConfirmationFields } from '@barghsa/ui';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { RecordEditorActions, recordEditorSurface } from './RecordEditorLayout.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { SavingInstallationAddressPicker } from './SavingInstallationAddressPicker.js';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { useOwnedFinancialRead } from '../hooks/useOwnedFinancialRead.js';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import { OrderWalletBalance } from './OrderWalletBalance.js';
import { SavingReviewPrice } from './SavingReviewPrice.js';
import { ChevronDownIcon } from 'lucide-react';
import { SavingAgreementTerms } from './SavingAgreementTerms.js';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, type HistoryState } from '@tanstack/react-router';
import { LoadingStatus, Button } from '@barghsa/ui';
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
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingChange } from '@barghsa/i18n/saving-change';
import { ErrorCodes } from '@barghsa/shared/errors';
import { withCsrf } from '../lib/csrf.js';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision, useWorkspaceActiveProfile } from '../lib/profile-context.js';
import { takeSavedOrderAddress } from '../lib/order-address-handoff.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import {
  availableSavingHardware,
  bindSavingChangeQuote,
  definitiveSavingChangeRejection,
  matchedSavingChangeReceipt,
  savingChangeOptions,
  savingChangePublicError,
  savingChangeUuid,
  type SavingChangeDraft,
  type SavingChangeSource,
  type SavingChangeQuote,
  type SavingChangeHardware,
  type SavingChangeAddress,
} from '../lib/saving-change-form.js';
import { readWithDeadline } from '../lib/server-query-client.js';

type Props = SavingChangeSource & {
  currentOrder: {
    totalIrR: string;
    hardwareTitle: SavingChangeHardware['title'];
    address: { full_address: string; postal_code: string };
  };
  onChanged: () => void;
  onCommandLock?: (locked: boolean) => void;
  onWithdrawal?: () => void;
};
interface Command {
  body: string;
  quote: SavingChangeQuote;
  uncertain: boolean;
}
let revisionAddressDraft: { key: string; scope: string; draft: SavingChangeDraft } | undefined;

function rememberSavingRevisionAddressDraft(
  addressReturn: NonNullable<HistoryState['savingRevisionAddress']>,
  scope: string,
  draft: SavingChangeDraft
) {
  revisionAddressDraft = { key: addressReturn.key, scope, draft };
  // Keep the token on the editor's history entry for browser Back.
  window.history.replaceState(
    { ...window.history.state, savingRevisionAddress: addressReturn },
    ''
  );
}

function takeSavingRevisionAddressDraft(scope: string) {
  const state = window.history.state as HistoryState | null;
  if (!state?.savingRevisionAddress) return undefined;
  const { savingRevisionAddress, ...remaining } = state;
  window.history.replaceState(remaining, '');
  if (revisionAddressDraft?.key !== savingRevisionAddress.key) return undefined;
  const saved = revisionAddressDraft;
  revisionAddressDraft = undefined;
  return saved.scope === scope ? saved.draft : undefined;
}

export function SavingOrderChangePanel(props: Props) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const locale = useLocale();
  const scope = JSON.stringify([
    actor,
    profileRevision,
    props.orderId,
    props.profileId,
    props.planId,
    props.currentHardwareId,
    props.currentAddressId,
    props.currentVersionId,
    props.invoiceId,
    props.billIdentifier,
    props.agreementVersionId,
  ]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  if (
    !actor ||
    ![
      props.orderId,
      props.profileId,
      props.planId,
      props.currentHardwareId,
      props.currentAddressId,
      props.currentVersionId,
      props.invoiceId,
      props.agreementVersionId,
    ].every(savingChangeUuid)
  )
    return <p role="alert">{tSavingChange('customerForbidden', locale)}</p>;
  return <ChangeWorkspace key={scope} {...props} scope={scope} currentScope={currentScope} />;
}
function ChangeWorkspace(props: Props & { scope: string; currentScope: RefObject<string> }) {
  const readActor = useAccountUser();
  const readRevision = useProfileContextRevision();
  const readFinancial = useOwnedFinancialRead(
    readActor,
    readRevision,
    props.scope,
    props.profileId
  );
  const client = useQueryClient();
  const reader = useId();
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const activeProfile = useWorkspaceActiveProfile();
  const querySequence = useRef(0);
  const locale = useLocale();
  const copy = (key: string) => tSaving(key, locale);
  const formCopy = (key: string) => tSavingChange(key, locale);
  const mounted = useRef(false);
  const generation = useRef(0);
  const readGeneration = useRef(0);
  const readAbort = useRef<AbortController | null>(null);
  const preparing = useRef(false);
  const writing = useRef(false);
  const denied = useRef(false);
  const command = useRef<Command | null>(null);
  const [hardware, setHardware] = useState<SavingChangeHardware[]>([]);
  const [addresses, setAddresses] = useState<SavingChangeAddress[]>([]);
  const [quote, setQuote] = useState<SavingChangeQuote | null>(null);
  const [editingReviewedChoices, setEditingReviewedChoices] = useState(false);
  const reviewQuote = editingReviewedChoices ? null : quote;
  const reviewId = useId();
  const quoteReview = useRef<HTMLElement>(null);
  const returnFocus = useRef<keyof SavingChangeDraft | null>(null);
  const openingAddress = useRef(false);
  const addressReturn = { key: useId(), orderId: props.orderId };
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'forbidden' | 'missing'>(
    'loading'
  );
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const current: SavingChangeDraft = {
    hardwareProductId: props.currentHardwareId,
    installationAddressId: props.currentAddressId,
  };
  const messages = {
    hardwareProductId: formCopy('customerHardwareInvalid'),
    installationAddressId: formCopy('customerAddressInvalid'),
    unchanged: formCopy('customerUnchanged'),
  };
  const form: ReturnType<typeof useZodForm<SavingChangeDraft>> = useZodForm<SavingChangeDraft>(
    async () => {
      const raw = JSON.stringify(form.getValues());
      const version = generation.current;
      const schemas = await import('../lib/saving-change-form-schemas.js');
      return active() && version === generation.current && raw === JSON.stringify(form.getValues())
        ? schemas.savingChangeSchema(hardware, addresses, current, messages)
        : schemas.inactiveSavingChangeSchema;
    },
    { defaultValues: current, validationUnavailableMessage: formCopy('validationUnavailable') }
  );
  const { setFocus } = form;
  useEffect(() => {
    if (reviewQuote && quoteReview.current) {
      quoteReview.current.focus({ preventScroll: true });
      quoteReview.current.scrollIntoView?.({ block: 'start' });
    } else if (status === 'ready' && returnFocus.current) {
      setFocus(returnFocus.current);
      returnFocus.current = null;
    }
  }, [reviewQuote, setFocus, status]);
  const applyFields = useActionFieldErrors(
    form,
    {
      hardwareProductId: messages.hardwareProductId,
      installationAddressId: messages.installationAddressId,
    },
    copy('changeError')
  );
  function active() {
    return mounted.current && props.currentScope.current === props.scope && !denied.current;
  }
  function release() {
    command.current = null;
    props.onCommandLock?.(false);
    setUncertain(false);
  }
  function withdraw(kind: 'forbidden' | 'missing') {
    if (!active()) return;
    generation.current++;
    readGeneration.current++;
    readAbort.current?.abort();
    denied.current = true;
    preparing.current = false;
    writing.current = false;
    release();
    form.reset({ hardwareProductId: '', installationAddressId: '' });
    setHardware([]);
    setAddresses([]);
    setQuote(null);
    setError('');
    setBusy(false);
    setStatus(kind);
    props.onWithdrawal?.();
  }
  async function loadOptions() {
    if (!active() || command.current || preparing.current || writing.current) return;
    const version = ++readGeneration.current;
    readAbort.current?.abort();
    const controller = new AbortController();
    readAbort.current = controller;
    setStatus('loading');
    setQuote(null);
    const fresh = () => active() && version === readGeneration.current;
    const authority = {
      context: 'customer' as const,
      ownerId: props.profileId,
      accountId: actor,
      revision: profileRevision,
    };
    const attempt = ++querySequence.current;
    const keys = [
      queryKeys.catalogue.detail(
        authority,
        JSON.stringify([reader, props.scope, 'change-plans', attempt])
      ),
      queryKeys.profiles.list(
        authority,
        new URLSearchParams({ reader, scope: props.scope, owner: 'saving-change-addresses' }),
        attempt
      ),
    ];
    const cancel = () => {
      for (const queryKey of keys) void client.cancelQueries({ queryKey, exact: true });
    };
    controller.signal.addEventListener('abort', cancel, { once: true });
    try {
      const responses = await Promise.all(
        ['/api/saving/plans', `/api/profiles/${props.profileId}/addresses`].map((path, index) =>
          client.fetchQuery({
            queryKey: keys[index]!,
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
        )
      );
      if (!fresh()) return;
      if (responses.some((response) => [401, 403, 404].includes(response.status))) {
        withdraw(responses.some((response) => response.status === 404) ? 'missing' : 'forbidden');
        return;
      }
      if (responses.some((response) => !response.ok)) throw new Error('load');
      const [plans, saved] = responses.map((response) => response.data);
      if (!fresh()) return;
      const options = savingChangeOptions(plans, saved, props.planId, props.profileId);
      if (!options) throw new Error('load');
      setHardware(options.hardware);
      setAddresses(options.addresses);
      const resumed = takeSavingRevisionAddressDraft(props.scope);
      const newAddress = takeSavedOrderAddress(props.profileId, options.addresses);
      if (resumed || newAddress) {
        form.reset(
          {
            hardwareProductId: resumed?.hardwareProductId ?? current.hardwareProductId,
            installationAddressId:
              newAddress ?? resumed?.installationAddressId ?? current.installationAddressId,
          },
          { keepDefaultValues: true }
        );
        returnFocus.current = 'installationAddressId';
      }
      setStatus('ready');
    } catch {
      if (fresh()) setStatus('error');
    } finally {
      controller.signal.removeEventListener('abort', cancel);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void loadOptions();
    return () => {
      mounted.current = false;
      generation.current++;
      readGeneration.current++;
      readAbort.current?.abort();
    };
  }, []);
  function edit(name: keyof SavingChangeDraft, value: string) {
    if (!active() || command.current || writing.current) return;
    form.setValue(name, value, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    setQuote(null);
    setEditingReviewedChoices(false);
    setError('');
  }
  function restore(name: keyof SavingChangeDraft) {
    edit(name, current[name]);
    setFocus(name);
  }
  function fields(value: unknown) {
    const publicError = savingChangePublicError(value);
    return (
      publicError?.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
      Array.isArray(publicError.fields) &&
      applyFields(publicError.fields)
    );
  }
  async function preview() {
    if (!active() || status !== 'ready' || preparing.current || writing.current || command.current)
      return;
    const selections = form.getValues();
    if (
      quote?.hardware.id === selections.hardwareProductId &&
      quote.address.id === selections.installationAddressId
    ) {
      setEditingReviewedChoices(false);
      return;
    }
    preparing.current = true;
    setBusy(true);
    setError('');
    setQuote(null);
    setEditingReviewedChoices(false);
    const version = generation.current;
    const raw = JSON.stringify(selections);
    try {
      await form.handleSubmit(async (draft) => {
        if (!active() || version !== generation.current || raw !== JSON.stringify(form.getValues()))
          return;
        const address = addresses.find((item) => item.id === draft.installationAddressId);
        if (!address) return;
        const response = await readFinancial(
          `/api/saving/orders/${props.orderId}/change-quote`,
          {
            method: 'POST',
            credentials: 'include',
            headers: withCsrf({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(draft),
          },
          true
        );
        const value = await response.json().catch(() => null);
        if (!active() || version !== generation.current) return;
        if ([401, 403, 404].includes(response.status)) {
          withdraw(response.status === 404 ? 'missing' : 'forbidden');
          return;
        }
        if (raw !== JSON.stringify(form.getValues())) return;
        if (!response.ok) {
          if (!fields(value)) setError(copy('quoteError'));
          return;
        }
        const reviewed =
          response.status === 201 ? bindSavingChangeQuote(value, props, draft, address) : null;
        if (!reviewed) {
          setError(copy('quoteError'));
          return;
        }
        setQuote(reviewed);
      })();
    } catch {
      if (active() && version === generation.current && raw === JSON.stringify(form.getValues()))
        setError(copy('quoteError'));
    } finally {
      if (active() && version === generation.current) {
        preparing.current = false;
        setBusy(false);
      }
    }
  }
  const financialGate = useRiskConfirmation(reviewQuote, locale, 'financial');
  async function send(captured: Command) {
    if (!financialGate.allowed || !active() || writing.current || command.current !== captured)
      return;
    writing.current = true;
    setBusy(true);
    setError('');
    const version = generation.current;
    const fresh = () => active() && version === generation.current && command.current === captured;
    try {
      const response = await fetch(`/api/saving/orders/${props.orderId}/change`, {
        method: 'POST',
        credentials: 'include',
        headers: withCsrf({ 'Content-Type': 'application/json' }),
        body: captured.body,
      });
      const value = await response.json().catch(() => null);
      if (!fresh()) return;
      if ([401, 403, 404].includes(response.status)) {
        withdraw(response.status === 404 ? 'missing' : 'forbidden');
        return;
      }
      if (response.status === 201 && matchedSavingChangeReceipt(value, props, captured.quote)) {
        release();
        setQuote(null);
        form.reset(current);
        toast.success(confirmationText('recorded', locale));
        props.onChanged();
        return;
      }
      if (
        !captured.uncertain &&
        [400, 409].includes(response.status) &&
        definitiveSavingChangeRejection(value)
      ) {
        release();
        setQuote(null);
        if (!fields(value)) setError(copy('changeError'));
        return;
      }
      captured.uncertain = true;
      setUncertain(true);
      setError(formCopy('customerUncertain'));
    } catch {
      if (fresh()) {
        captured.uncertain = true;
        setUncertain(true);
        setError(formCopy('customerUncertain'));
      }
    } finally {
      if (active() && version === generation.current) {
        writing.current = false;
        setBusy(false);
      }
    }
  }
  function confirm() {
    if (!financialGate.allowed) return;
    if (!active() || preparing.current || writing.current || command.current || !reviewQuote)
      return;
    const draft = form.getValues();
    if (
      draft.hardwareProductId !== reviewQuote.hardware.id ||
      draft.installationAddressId !== reviewQuote.address.id
    )
      return;
    const captured: Command = {
      body: JSON.stringify({
        ...draft,
        expectedQuoteDigest: reviewQuote.reviewDigest,
        idempotencyKey: crypto.randomUUID(),
      }),
      quote: reviewQuote,
      uncertain: false,
    };
    command.current = captured;
    props.onCommandLock?.(true);
    readGeneration.current++;
    readAbort.current?.abort();
    void send(captured);
  }
  function retry() {
    if (!active() || preparing.current || writing.current || !command.current) return;
    void send(command.current);
  }
  const frozen = !!command.current;
  const hardwareChanged = quote && quote.hardware.id !== props.currentHardwareId;
  const matchesOrderAddress = (id: string, fullAddress: string, postalCode: string) =>
    id === props.currentAddressId &&
    fullAddress === props.currentOrder.address.full_address &&
    postalCode === props.currentOrder.address.postal_code;
  const savedAddressAvailable = addresses.some(({ id, fullAddress, postalCode }) =>
    matchesOrderAddress(id, fullAddress, postalCode)
  );
  const addressChanged =
    quote &&
    !matchesOrderAddress(quote.address.id, quote.address.full_address, quote.address.postal_code);
  const hardwareChoices = hardware.map((item) => {
    const currentDevice = item.id === props.currentHardwareId;
    const available = availableSavingHardware(item, props.currentHardwareId);
    const availability = available
      ? undefined
      : item.status === 'active' && item.stock_tracking && item.available_count <= 0
        ? copy('outOfStock')
        : copy('unavailable');
    const detail = [currentDevice && formCopy('customerPreviousSelection'), availability]
      .filter(Boolean)
      .join(' · ');
    return {
      id: item.id,
      title: item.title[locale],
      searchText: item.title[locale === 'fa' ? 'en' : 'fa'],
      detail: detail || undefined,
      disabled: !available,
    };
  });
  return (
    <section className="min-w-0 space-y-4" data-testid="saving-change-panel">
      <RecordDraftGuard
        locale={locale}
        saving={() => false}
        dirty={() => {
          if (status !== 'ready' || !active() || command.current || writing.current) return false;
          const draft = form.getValues();
          return (
            draft.hardwareProductId !== current.hardwareProductId ||
            draft.installationAddressId !== current.installationAddressId
          );
        }}
        keepsDraft={(next) => {
          const opening = openingAddress.current;
          openingAddress.current = false;
          return opening && next.routeId === '/_app/settings/addresses_/new';
        }}
      />
      {status === 'loading' && <LoadingStatus>{copy('loading')}</LoadingStatus>}
      {(status === 'forbidden' || status === 'missing') && (
        <p role="alert">
          {formCopy(status === 'missing' ? 'customerMissing' : 'customerForbidden')}
        </p>
      )}
      {status === 'error' && (
        <>
          <p role="alert">{copy('changeUnavailable')}</p>
          <Button
            type="button"
            variant="outline"
            data-testid="saving-change-options-reload"
            onClick={() => void loadOptions()}
          >
            {formCopy('customerReload')}
          </Button>
        </>
      )}
      {status === 'ready' && (
        <Form {...form}>
          <form
            data-testid="saving-change-form"
            onSubmit={(event) => {
              event.preventDefault();
              void preview();
            }}
            className={recordEditorSurface}
            hidden={!!reviewQuote}
            noValidate
          >
            <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="hardwareProductId"
                render={({ field }) => (
                  <FormItem id="saving-change-hardware">
                    <FormLabel>{copy('stepHardware')}</FormLabel>
                    <FormControl>
                      <CatalogueChoicePicker
                        id={field.name}
                        field={field}
                        locale={locale}
                        options={hardwareChoices}
                        selected={field.value}
                        disabled={frozen}
                        clearLabel={formCopy('clearHardware')}
                        labels={{
                          search: formCopy('hardwareSearch'),
                          noMatches: formCopy('hardwareNoMatches'),
                          empty: formCopy('hardwareEmpty'),
                          unavailable: messages.hardwareProductId,
                        }}
                        onChange={(id) => edit('hardwareProductId', id)}
                      />
                    </FormControl>
                    {field.value !== current.hardwareProductId ? (
                      <SavedSelection
                        label={formCopy('customerPreviousSelection')}
                        action={formCopy('customerKeepHardware')}
                        disabled={busy || frozen}
                        onRestore={
                          hardwareChoices.some(
                            (choice) => choice.id === current.hardwareProductId && !choice.disabled
                          )
                            ? () => restore('hardwareProductId')
                            : undefined
                        }
                      >
                        <bdi>{props.currentOrder.hardwareTitle[locale]}</bdi>
                      </SavedSelection>
                    ) : (
                      <FormDescription>{formCopy('customerHardwareHelp')}</FormDescription>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="installationAddressId"
                render={({ field }) => (
                  <FormItem id="saving-change-address">
                    <FormLabel>{copy('stepAddress')}</FormLabel>
                    <FormControl>
                      <SavingInstallationAddressPicker
                        id={field.name}
                        field={field}
                        locale={locale}
                        addresses={addresses}
                        selected={field.value}
                        disabled={frozen}
                        unavailable={formCopy('customerAddressInvalid')}
                        onChange={(id) => edit('installationAddressId', id)}
                      />
                    </FormControl>
                    {field.value !== current.installationAddressId || !savedAddressAvailable ? (
                      <SavedSelection
                        label={formCopy('customerPreviousSelection')}
                        action={formCopy('customerKeepAddress')}
                        disabled={busy || frozen}
                        onRestore={
                          savedAddressAvailable ? () => restore('installationAddressId') : undefined
                        }
                      >
                        <ReviewedAddress address={props.currentOrder.address} />
                      </SavedSelection>
                    ) : (
                      <FormDescription>{formCopy('customerAddressHelp')}</FormDescription>
                    )}
                    <FormMessage />
                    {activeProfile?.id === props.profileId && (
                      <Link
                        to="/settings/addresses/new"
                        state={{ savingRevisionAddress: addressReturn }}
                        disabled={busy || frozen}
                        className="touch-action inline-flex text-sm font-medium text-primary underline-offset-4 hover:underline"
                        onClick={(event) => {
                          if (
                            event.defaultPrevented ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          if (
                            !active() ||
                            preparing.current ||
                            writing.current ||
                            command.current
                          ) {
                            event.preventDefault();
                            return;
                          }
                          openingAddress.current = true;
                          rememberSavingRevisionAddressDraft(
                            addressReturn,
                            props.scope,
                            form.getValues()
                          );
                        }}
                      >
                        {copy('newAddress')}
                      </Link>
                    )}
                  </FormItem>
                )}
              />
            </div>
            {form.formState.errors.root?.validation && (
              <p role="alert" className="px-4 pb-3 text-sm text-destructive">
                {formCopy('validationUnavailable')}
              </p>
            )}
            {!frozen && (
              <RecordEditorActions
                secondary={
                  <Link
                    to="/settings/addresses"
                    className="touch-action w-fit text-sm font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {copy('manageAddresses')}
                  </Link>
                }
              >
                <Button type="submit" loading={busy} disabled={busy}>
                  {busy
                    ? formCopy('customerChecking')
                    : quote
                      ? formCopy('customerReturnToReview')
                      : copy('previewChange')}
                </Button>
              </RecordEditorActions>
            )}
          </form>
        </Form>
      )}
      {reviewQuote && (
        <section
          ref={quoteReview}
          tabIndex={-1}
          aria-labelledby={reviewId}
          data-testid="saving-change-quote"
          className="min-w-0 scroll-mt-3 space-y-3 rounded-lg wrap-anywhere text-sm focus:outline-none"
        >
          <div className="space-y-3 rounded-xl border bg-card p-3 sm:p-4">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={reviewId} className="text-base font-semibold">
                {formCopy('customerReview')}
              </h2>
              <Button
                type="button"
                variant="ghost"
                disabled={busy || frozen}
                onClick={() => {
                  returnFocus.current = hardwareChanged
                    ? 'hardwareProductId'
                    : 'installationAddressId';
                  setEditingReviewedChoices(true);
                }}
              >
                {formCopy('customerBackToEditing')}
              </Button>
            </header>
            <div className="grid min-w-0 gap-3 lg:grid-cols-2 lg:items-start">
              <div className="space-y-2">
                <SavingReviewPrice
                  quote={reviewQuote}
                  profileId={props.profileId}
                  currentTotal={props.currentOrder.totalIrR}
                />
                {reviewQuote.discountIrR !== '0' && (
                  <p className="px-2 text-sm text-muted-foreground">{copy('retainedDiscount')}</p>
                )}
              </div>
              <dl className="min-w-0 divide-y rounded-lg border px-3">
                <ReviewedSelection
                  label={copy('stepHardware')}
                  current={
                    hardwareChanged ? <bdi>{props.currentOrder.hardwareTitle[locale]}</bdi> : null
                  }
                  revised={<bdi>{reviewQuote.hardware.title[locale]}</bdi>}
                />
                <ReviewedSelection
                  label={copy('stepAddress')}
                  current={
                    addressChanged ? <ReviewedAddress address={props.currentOrder.address} /> : null
                  }
                  revised={<ReviewedAddress address={reviewQuote.address} />}
                />
              </dl>
            </div>
            <dl className="grid min-w-0 grid-cols-2 gap-3 border-t px-2 pt-3 text-xs">
              <div className="min-w-0">
                <dt className="text-muted-foreground">{copy('stepPlan')}</dt>
                <dd className="mt-1 font-medium">
                  <bdi>{reviewQuote.plan.title[locale]}</bdi>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-muted-foreground">{copy('billIdentifier')}</dt>
                <dd className="mt-1 font-medium tabular-nums">
                  <bdi dir="ltr">{reviewQuote.billIdentifier}</bdi>
                </dd>
              </div>
            </dl>
          </div>
          <div className={recordEditorSurface}>
            <details className="group border-b">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2 font-medium text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                <bdi className="min-w-0 wrap-anywhere">{reviewQuote.agreement.title}</bdi>
                <ChevronDownIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
                />
              </summary>
              <SavingAgreementTerms
                body={reviewQuote.agreement.body}
                bodyLabel={reviewQuote.agreement.title}
                className="px-4 pb-3"
              />
            </details>
            <div className="space-y-3 p-4 [&_button]:self-start">
              <OrderWalletBalance
                profileId={props.profileId}
                total={reviewQuote.totalIrR}
                scopeKey={reviewQuote.reviewDigest}
              />
              <ConfirmationFields gate={financialGate} disabled={busy || frozen} />
              {busy && frozen && <p role="status">{copy('changingOrder')}</p>}
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
            </div>
            {(!frozen || uncertain) && (
              <RecordEditorActions>
                {uncertain ? (
                  <Button
                    type="button"
                    variant="outline"
                    data-testid="saving-change-retry"
                    disabled={busy}
                    onClick={retry}
                  >
                    {formCopy('customerRetryCaptured')}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="warning"
                    disabled={busy || !financialGate.allowed}
                    onClick={confirm}
                  >
                    {copy('confirmChange')}
                  </Button>
                )}
              </RecordEditorActions>
            )}
          </div>
        </section>
      )}
      {!reviewQuote && error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

function SavedSelection({
  label,
  action,
  disabled,
  onRestore,
  children,
}: {
  label: string;
  action: string;
  disabled: boolean;
  onRestore: (() => void) | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 rounded-lg bg-muted/40 px-2.5 py-1">
      <FormDescription className="min-w-0 grow basis-28 py-1 wrap-anywhere">
        <span className="block font-medium">{label}</span>
        {children}
      </FormDescription>
      {onRestore && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0 text-primary"
          disabled={disabled}
          onClick={onRestore}
        >
          {action}
        </Button>
      )}
    </div>
  );
}

function ReviewedSelection({
  label,
  current,
  revised,
}: {
  label: string;
  current: ReactNode;
  revised: ReactNode;
}) {
  const locale = useLocale();
  return (
    <div className="min-w-0 space-y-1.5 py-2.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      {current && (
        <dd className="flex items-baseline gap-2 text-muted-foreground">
          <span className="shrink-0 text-xs">
            {tSavingChange('customerPreviousSelection', locale)}
          </span>
          <span className="min-w-0">{current}</span>
        </dd>
      )}
      <dd className="flex items-baseline gap-2 font-medium">
        {current && (
          <span className="shrink-0 text-xs text-primary">
            {tSavingChange('customerRevisedSelection', locale)}
          </span>
        )}
        <span className="min-w-0">{revised}</span>
      </dd>
    </div>
  );
}

function ReviewedAddress({ address }: { address: Props['currentOrder']['address'] }) {
  return (
    <>
      <bdi>{address.full_address}</bdi>
      <bdi dir="ltr" className="block text-xs tabular-nums">
        {address.postal_code}
      </bdi>
    </>
  );
}
