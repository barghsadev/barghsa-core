import { CompactFieldFeedback } from './CompactFieldFeedback.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { RecordEditorActions, recordEditorSurface } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useOwnedFinancialRead } from '../hooks/useOwnedFinancialRead.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Button, FinancialReviewSummary, Textarea } from '@barghsa/ui';
import { t } from '@barghsa/i18n/workspace';
import type {
  SavingHardwareAmendmentReview,
  SavingHardwareUpgradeCancellationReview,
} from '@barghsa/shared/finance';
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
import { tSavingStaffReview } from '@barghsa/i18n/saving-staff-review';
import { tSavingHardware } from '@barghsa/i18n/saving-hardware';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { withCsrf } from '../lib/csrf.js';
import { SAVING_REASON_MAX_LENGTH } from '../lib/saving-order-input.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { RecordChangeReview } from './RecordChangeReview.js';
import type { SavingHardwareUpgrade } from './SavingHardwareUpgradeHistory.js';
import {
  cancellableSavingUpgrade,
  matchedSavingHardwareReview,
  matchedSavingHardwareReceipt,
  publicSavingHardwareError,
  definitiveSavingHardwareRejection,
  type SavingHardwareDraft,
  type SavingHardwareOwner,
  type SavingHardwareSource,
  type SavingHardwareReview,
  type SavingHardwareDraftCache,
} from '../lib/saving-hardware-form.js';
interface SavingHardwareCommand {
  action: TeamAction;
  review: SavingHardwareReview;
  owner: SavingHardwareOwner;
  rejected: boolean;
}
export function SavingHardwareCommandForm(
  props: Parameters<typeof OwnedSavingHardwareCommandForm>[0]
) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  return (
    <OwnedSavingHardwareCommandForm key={JSON.stringify([actor, profileRevision])} {...props} />
  );
}
function OwnedSavingHardwareCommandForm({
  order,
  upgrade,
  dedicated = false,
  owner,
  scope,
  currentScope,
  draftCache,
  baseScope,
  currentBaseScope,
  blocked,
  notify,
  onPending,
  onSuccess,
  onWithdraw,
}: {
  order: SavingHardwareSource;
  upgrade?: SavingHardwareUpgrade;
  dedicated?: boolean;
  owner: RefObject<SavingHardwareOwner | null>;
  scope: string;
  currentScope: RefObject<string>;
  draftCache: RefObject<Map<string, SavingHardwareDraftCache>>;
  baseScope: string;
  currentBaseScope: RefObject<string>;
  blocked: () => boolean;
  notify: () => void;
  onPending: () => void;
  onSuccess: () => void;
  onWithdraw: (reason: 'forbidden' | 'missing') => void;
}) {
  const actor = useAccountUser();
  const profileRevision = useProfileContextRevision();
  const readFinancial = useOwnedFinancialRead(
    actor,
    profileRevision,
    JSON.stringify([scope, baseScope, order, upgrade])
  );
  const locale = useLocale();
  const numbers = useFinancialFormatting(locale);
  const copy = (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
  const formCopy = (key: string) => tSavingHardware(key, locale);
  const cancellation = !!upgrade;
  const reasonId = upgrade ? `saving-upgrade-cancel-${upgrade.id}` : 'saving-amend-hardware-reason';
  const draftId = upgrade?.id ?? 'hardware';
  const cacheScope = JSON.stringify([
    baseScope,
    order.profileId,
    order.versionId,
    order.hardwareProductId,
    draftId,
  ]);
  const mounted = useRef(false);
  const request = useRef(0);
  const preparing = useRef(false);
  const pending = useRef(false);
  const captured = useRef<SavingHardwareCommand | null>(null);
  const operationOwner = useRef<SavingHardwareOwner | null>(null);
  const privateWithdrawn = useRef(false);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [review, setReview] = useState<SavingHardwareReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const messages = {
    hardwareProductId: formCopy('hardwareInvalid'),
    reason: formCopy('reasonInvalid'),
  };
  const form: ReturnType<typeof useZodForm<SavingHardwareDraft>> = useZodForm<SavingHardwareDraft>(
    async () => {
      const raw = JSON.stringify(form.getValues());
      const generation = request.current;
      const schemas = await import('../lib/saving-hardware-form-schemas.js');
      return currentScope.current === scope &&
        generation === request.current &&
        raw === JSON.stringify(form.getValues())
        ? schemas.savingHardwareSchema(
            order.hardwareProductId,
            order.hardwareOptions.map((option) => option.id),
            cancellation,
            messages
          )
        : schemas.inactiveSavingHardwareSchema;
    },
    {
      defaultValues:
        draftCache.current.get(draftId)?.scope === cacheScope
          ? draftCache.current.get(draftId)!.value
          : {
              hardwareProductId:
                cancellation || dedicated ? '' : (order.hardwareOptions[0]?.id ?? ''),
              reason: '',
            },
      validationUnavailableMessage: formCopy('validationUnavailable'),
    }
  );
  const applyFields = useActionFieldErrors(
    form,
    cancellation ? { reason: messages.reason } : messages,
    copy('staffReviewError')
  );
  const active = () =>
    mounted.current && currentScope.current === scope && !privateWithdrawn.current;
  function rememberDraft(field: keyof SavingHardwareDraft, value: string) {
    if (!dedicated || !active()) return;
    draftCache.current.set(draftId, {
      baseScope,
      scope: cacheScope,
      value: { ...form.getValues(), [field]: value },
    });
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      if (!privateWithdrawn.current && currentBaseScope.current === baseScope)
        draftCache.current.set(draftId, { baseScope, scope: cacheScope, value: form.getValues() });
      mounted.current = false;
      ++request.current;
      if (owner.current === operationOwner.current) {
        owner.current = null;
        notify();
      }
    };
  }, []);
  function release() {
    ++request.current;
    preparing.current = false;
    pending.current = false;
    captured.current = null;
    if (owner.current === operationOwner.current) owner.current = null;
    operationOwner.current = null;
    setAction(null);
    setReview(null);
    setBusy(false);
    setUncertain(false);
    notify();
  }
  function withdraw(reason: 'forbidden' | 'missing') {
    if (!active()) return;
    privateWithdrawn.current = true;
    draftCache.current.delete(draftId);
    form.reset({ hardwareProductId: '', reason: '' });
    release();
    onWithdraw(reason);
  }
  function live(command: SavingHardwareCommand, ownedAction: TeamAction) {
    return (
      active() &&
      captured.current === command &&
      command.action === ownedAction &&
      owner.current === command.owner
    );
  }
  function unconfirmed(command: SavingHardwareCommand, ownedAction: TeamAction) {
    if (!live(command, ownedAction)) return;
    command.owner.uncertain = true;
    pending.current = false;
    setUncertain(true);
    setAction(null);
    setReview(null);
    notify();
  }
  function close(command: SavingHardwareCommand, ownedAction: TeamAction) {
    if (!live(command, ownedAction) || pending.current) return;
    if (command.owner.uncertain || (command.owner.attempted && !command.rejected))
      unconfirmed(command, ownedAction);
    else release();
  }
  function decorate(command: SavingHardwareCommand, ownedAction: TeamAction) {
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
          if (!live(command, ownedAction)) return copy('staffReviewError');
          if (publicSavingHardwareError(value)?.code === ErrorCodes.NOT_FOUND_RESOURCE.code) {
            withdraw('missing');
            return formCopy('missing');
          }
          const rejection = definitiveSavingHardwareRejection(value);
          if (rejection) {
            command.rejected = true;
            if (
              !command.owner.uncertain &&
              rejection.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              Array.isArray(rejection.fields) &&
              applyFields(rejection.fields)
            ) {
              pending.current = false;
              close(command, ownedAction);
            }
          }
          return copy(code.startsWith('CONFLICT:') ? 'staffConflict' : 'staffReviewError');
        },
      ])
    );
  }
  function prepare() {
    if (
      !active() ||
      preparing.current ||
      pending.current ||
      captured.current ||
      owner.current ||
      blocked() ||
      form.isSubmissionPending() ||
      !(upgrade ? cancellableSavingUpgrade(upgrade) : order.canAmendHardware)
    )
      return;
    const token: SavingHardwareOwner = {
      attempted: false,
      uncertain: false,
      kind: cancellation ? 'cancellation' : 'hardware',
      abandonReview: release,
    };
    owner.current = token;
    operationOwner.current = token;
    preparing.current = true;
    setBusy(true);
    setError(false);
    notify();
    onPending();
    const generation = ++request.current;
    const raw = JSON.stringify(form.getValues());
    const authorized = () => active() && request.current === generation && owner.current === token;
    const fresh = () => authorized() && raw === JSON.stringify(form.getValues());
    void form
      .handleSubmit(async (draft) => {
        if (!fresh() || JSON.stringify(draft) !== raw) return;
        const body = upgrade
          ? { upgradeId: upgrade.id, reason: draft.reason.trim() }
          : {
              expectedVersionId: order.versionId,
              expectedHardwareId: order.hardwareProductId,
              hardwareProductId: draft.hardwareProductId,
              reason: draft.reason.trim(),
            };
        try {
          const response = await readFinancial(
            `/api/staff/saving/orders/${encodeURIComponent(order.id)}/${cancellation ? 'cancel-hardware-upgrade-review' : 'amend-hardware-review'}`,
            {
              method: 'POST',
              credentials: 'include',
              headers: withCsrf({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(body),
            },
            true
          );
          if (!authorized()) return;
          if ([401, 403].includes(response.status)) {
            withdraw('forbidden');
            return;
          }
          if (response.status === 404) {
            withdraw('missing');
            return;
          }
          const value: unknown = await response.json().catch(() => null);
          if (!fresh()) return;
          if (response.status === 400 && definitiveSavingHardwareRejection(value)) {
            const fields = publicSavingHardwareError(value)?.fields;
            if (Array.isArray(fields) && applyFields(fields)) return;
          }
          if (response.status !== 200) throw new Error('review');
          const financialReview = matchedSavingHardwareReview(value, order, draft, upgrade);
          if (!financialReview) throw new Error('review mismatch');
          const ownedAction: TeamAction = {
            risk: cancellation ? 'both' : 'financial',
            title: copy(cancellation ? 'hardwareUpgradeCancel' : 'staffAmendHardware'),
            description: copy(
              cancellation ? 'staffUpgradeCancellationConfirm' : 'staffHardwareReviewConfirm'
            ),
            method: 'POST',
            path: `/api/staff/saving/orders/${order.id}/${cancellation ? 'cancel-hardware-upgrade' : 'amend-hardware'}`,
            responseDeadline: true,
            successStatus: cancellation ? 200 : 201,
            body: Object.freeze({
              ...body,
              idempotencyKey: crypto.randomUUID(),
              expectedReviewHash: financialReview.value.hash,
            }),
            conflictMessage: copy('staffConflict'),
            forbiddenMessage: copy('staffForbidden'),
          };
          const command = {
            action: ownedAction,
            review: financialReview,
            owner: token,
            rejected: false,
          };
          captured.current = command;
          decorate(command, ownedAction);
          setReview(financialReview);
          setAction(ownedAction);
        } catch {
          if (fresh()) setError(true);
        }
      })()
      .finally(() => {
        if (active() && request.current === generation) {
          preparing.current = false;
          setBusy(false);
          if (!captured.current && owner.current === token) {
            owner.current = null;
            operationOwner.current = null;
            notify();
          }
        }
      });
  }
  function retry() {
    const command = captured.current;
    if (
      !active() ||
      !command ||
      !live(command, command.action) ||
      !command.owner.uncertain ||
      pending.current ||
      action
    )
      return;
    const next = { ...command.action };
    command.action = next;
    decorate(command, next);
    setReview(command.review);
    setAction(next);
  }
  const frozen = !!captured.current || pending.current || uncertain;
  const command = captured.current;
  const EditorActions = dedicated ? StickyRecordEditorActions : RecordEditorActions;
  const selectedId = form.watch('hardwareProductId');
  const selected = order.hardwareOptions.find((option) => option.id === selectedId);
  const delta = selected ? BigInt(selected.priceDeltaIrR) : 0n;
  function priceImpact(delta: bigint) {
    if (delta === 0n) return formCopy('samePrice');
    const amount = numbers.money((delta < 0n ? -delta : delta).toString());
    return `${delta < 0n ? formCopy('expectedCredit') : copy('hardwareAdditionalCharge')} · ${amount}`;
  }
  const equipmentChoices = cancellation
    ? []
    : order.hardwareOptions.map((hardware) => {
        const detail = priceImpact(BigInt(hardware.priceDeltaIrR));
        return { id: hardware.id, title: hardware.title[locale], detail, searchText: detail };
      });
  return (
    <div
      className="space-y-3"
      data-testid={
        cancellation ? `saving-upgrade-cancel-form-${upgrade.id}` : 'saving-staff-hardware-form'
      }
    >
      <Form {...form}>
        <form
          noValidate
          className={dedicated ? recordEditorFormSurface : recordEditorSurface}
          aria-label={copy(cancellation ? 'staffUpgradeCancellationTitle' : 'staffAmendHardware')}
          onFocus={dedicated ? keepRecordFieldVisible : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            prepare();
          }}
        >
          <div className="space-y-4 px-4 py-4 sm:px-6">
            {!dedicated && (
              <h3 className="font-semibold">
                {copy(cancellation ? 'staffUpgradeCancellationTitle' : 'staffAmendHardware')}
              </h3>
            )}
            {dedicated && (
              <dl className="flex flex-wrap justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">
                    {formCopy(cancellation ? 'pendingDevice' : 'currentDevice')}
                  </dt>
                  <dd className="wrap-anywhere font-medium" dir="auto">
                    {(upgrade?.hardwareTitle ?? order.hardwareTitle)[locale]}
                  </dd>
                </div>
                {upgrade && (
                  <div>
                    <dt className="text-muted-foreground">{copy('hardwareAdditionalCharge')}</dt>
                    <dd>
                      <bdi className="font-semibold">{numbers.money(upgrade.priceDeltaIrR)}</bdi>
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {dedicated && cancellation && (
              <p className="border-s-2 border-primary/40 ps-3 text-sm text-muted-foreground">
                {formCopy('cancellationOutcome')}
              </p>
            )}
            {!cancellation && (
              <FormField
                control={form.control}
                name="hardwareProductId"
                render={({ field }) => (
                  <FormItem id="saving-amend-hardware" className="min-w-0">
                    <FormLabel>
                      {dedicated ? formCopy('replacementDevice') : copy('stepHardware')}
                    </FormLabel>
                    <FormControl>
                      <CatalogueChoicePicker
                        id={field.name}
                        field={field}
                        locale={locale}
                        options={equipmentChoices}
                        selected={field.value}
                        disabled={frozen}
                        clearLabel={formCopy('clearReplacement')}
                        labels={{
                          search: formCopy('findReplacement'),
                          noMatches: formCopy('noMatchingReplacements'),
                          empty: formCopy('noReplacements'),
                          unavailable: formCopy('hardwareInvalid'),
                        }}
                        onChange={(value) => {
                          rememberDraft('hardwareProductId', value);
                          field.onChange(value);
                        }}
                      />
                    </FormControl>
                    <FormDescription className="text-sm" aria-live="polite">
                      <span
                        className={
                          selected && dedicated ? 'font-medium text-foreground' : undefined
                        }
                      >
                        {selected ? priceImpact(delta) : formCopy('hardwareHelp')}
                      </span>
                      {dedicated && delta !== 0n && (
                        <span className="block text-xs">
                          {formCopy(delta > 0n ? 'chargeOutcome' : 'creditOutcome')}
                        </span>
                      )}
                    </FormDescription>
                    <FormMessage reserveSpace className="min-h-4 text-xs" />
                  </FormItem>
                )}
              />
            )}
            <FormField
              control={form.control}
              name="reason"
              render={({ field, fieldState }) => (
                <FormItem id={reasonId}>
                  <FormLabel>
                    {dedicated && cancellation
                      ? formCopy('cancellationReason')
                      : copy('staffAmendReason')}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      onChange={(event) => {
                        rememberDraft('reason', event.target.value);
                        field.onChange(event);
                      }}
                      aria-required="true"
                      disabled={frozen}
                      rows={2}
                      dir="auto"
                      aria-describedby={`${reasonId}-example`}
                      className="max-h-56 min-h-14 resize-y bg-background"
                    />
                  </FormControl>
                  <p
                    id={`${reasonId}-example`}
                    className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground"
                  >
                    <span>
                      {formCopy(
                        cancellation ? 'cancellationReasonExample' : 'hardwareReasonExample'
                      )}
                    </span>
                    <bdi data-reason-count="" dir="ltr" className="shrink-0 tabular-nums">
                      {numbers.number(field.value.trim().length)}/
                      {numbers.number(SAVING_REASON_MAX_LENGTH)}
                    </bdi>
                  </p>
                  <CompactFieldFeedback
                    help={formCopy(cancellation ? 'cancellationReasonHelp' : 'hardwareReasonHelp')}
                    validationMessage={messages.reason}
                    invalid={!!fieldState.error?.message}
                  />
                </FormItem>
              )}
            />
            {!dedicated && !cancellation && (
              <p className="text-sm text-muted-foreground">{copy('staffAmendHardwareHelp')}</p>
            )}
            {error && <Alert variant="destructive">{copy('staffReviewError')}</Alert>}
            {form.formState.errors.root?.validation && (
              <p role="alert">{formCopy('validationUnavailable')}</p>
            )}
          </div>
          <EditorActions>
            <Button
              type="submit"
              variant={cancellation ? 'destructive' : 'default'}
              disabled={frozen || busy || blocked()}
              loading={busy}
            >
              {dedicated
                ? formCopy(cancellation ? 'reviewCancellation' : 'reviewChange')
                : copy(cancellation ? 'hardwareUpgradeCancel' : 'staffAmendHardware')}
            </Button>
          </EditorActions>
          {busy && (
            <p className="sr-only" role="status">
              {formCopy('checking')}
            </p>
          )}
        </form>
      </Form>
      {uncertain && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm"
        >
          <p>{formCopy('uncertain')}</p>
          <Button
            type="button"
            variant="outline"
            data-testid={
              cancellation
                ? `saving-upgrade-cancel-retry-${upgrade.id}`
                : 'saving-staff-hardware-retry'
            }
            disabled={pending.current || !!action}
            onClick={retry}
          >
            {formCopy(cancellation ? 'retryCancellation' : 'retryCaptured')}
          </Button>
        </div>
      )}
      {action && command && live(command, action) && (
        <TeamActionDialog
          action={action}
          focusSummary
          summary={
            review ? (
              review.kind === 'hardware' ? (
                <HardwareReviewSummary hardwareReview={review.value} />
              ) : (
                <UpgradeCancellationReviewSummary upgradeCancellationReview={review.value} />
              )
            ) : undefined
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
              onPending();
              notify();
            }
          }}
          onCommandDispatch={(dispatched) => {
            if (live(command, action))
              command.owner.attempted = dispatched || command.owner.uncertain;
          }}
          onSuccess={async (value) => {
            if (!live(command, action)) return;
            if (!matchedSavingHardwareReceipt(value, command.review)) {
              unconfirmed(command, action);
              return;
            }
            privateWithdrawn.current = true;
            draftCache.current.delete(draftId);
            form.reset({ hardwareProductId: form.getValues('hardwareProductId'), reason: '' });
            release();
            onSuccess();
            return confirmationText('recorded', locale);
          }}
        />
      )}
    </div>
  );
}

function HardwareReviewDetails({
  data,
  invoiceState,
  paid,
  reasonLabel,
}: {
  data: SavingHardwareAmendmentReview['data'] | SavingHardwareUpgradeCancellationReview['data'];
  invoiceState: string;
  paid: string;
  reasonLabel: string;
}) {
  const locale = useLocale();
  const money = useFinancialFormatting(locale);
  const copy = (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
  return (
    <div className="min-w-0 space-y-2 text-sm">
      <div className="rounded-lg bg-muted/35 px-3 py-2">
        <p className="font-medium">{reasonLabel}</p>
        <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">
          {data.reason}
        </p>
      </div>
      <details className="rounded-lg border">
        <summary className="touch-action cursor-pointer px-3 py-2.5 font-medium">
          {tSavingHardware('reviewOrderContext', locale)}
        </summary>
        <dl className="grid min-w-0 gap-3 px-3 pb-3 sm:grid-cols-2">
          {(
            [
              ['staffReviewProfile', data.profileName],
              ['staffAddress', String(data.addressSnapshot.full_address ?? '')],
              ['staffReviewContractVersion', money.number(data.versionNumber)],
              ['staffInvoice', t(`invoices.state.${invoiceState}`, locale)],
              ['staffPaid', money.reviewMoney(paid)],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{copy(key)}</dt>
              <dd className="wrap-anywhere">
                <bdi>{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </details>
      {data.agreementSnapshot && (
        <details className="rounded-lg border">
          <summary className="touch-action cursor-pointer px-3 py-2.5 font-medium">
            {tSavingHardware('reviewAgreement', locale)}
          </summary>
          <p className="whitespace-pre-wrap wrap-anywhere px-3 pb-3" dir="auto">
            {data.agreementSnapshot}
          </p>
        </details>
      )}
    </div>
  );
}

function HardwareReviewSummary({
  hardwareReview,
}: {
  hardwareReview: SavingHardwareAmendmentReview;
}) {
  const locale = useLocale();
  const money = useFinancialFormatting(locale);
  const copy = (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
  const formCopy = (key: string) => tSavingHardware(key, locale);
  const data = hardwareReview.data;
  const delta = BigInt(data.priceDeltaIrR);
  const currentTitle = data.currentHardwareTitle[locale];
  const proposedTitle = data.targetHardwareTitle[locale];
  const sameTitle = currentTitle === proposedTitle;
  return (
    <FinancialReviewSummary
      title={copy('staffHardwareReviewTitle')}
      compact
      totalFirst
      rows={[
        {
          id: 'outcome',
          label: copy('staffReviewOutcome'),
          value: copy(`staffHardwareOutcome.${data.outcome}`),
        },
        { id: 'customer', label: copy('customer'), value: data.customerName },
        { id: 'bill', label: copy('staffBill'), value: data.billIdentifier },
        ...(data.targetStockTracking
          ? [
              {
                id: 'availability',
                label: copy('staffHardwareAvailable'),
                value: money.number(data.targetAvailableCount),
              },
            ]
          : []),
      ]}
      total={{
        label:
          delta > 0n
            ? copy('hardwareAdditionalCharge')
            : formCopy(delta < 0n ? 'expectedCredit' : 'samePrice'),
        value: money.reviewMoney(delta < 0n ? -delta : delta),
      }}
      notice={
        <div className="min-w-0 space-y-3">
          <RecordChangeReview
            copy={{ saved: formCopy('reviewCurrent'), proposed: formCopy('reviewProposed') }}
            rows={[
              {
                label: formCopy('reviewEquipment'),
                saved: sameTitle ? `${currentTitle} · ${data.currentHardwareId}` : currentTitle,
                proposed: sameTitle ? `${proposedTitle} · ${data.targetHardwareId}` : proposedTitle,
              },
              {
                label: formCopy('reviewUnitPrice'),
                saved: money.reviewMoney(data.currentHardwarePriceIrR),
                proposed: money.reviewMoney(data.targetHardwarePriceIrR),
              },
              {
                label: formCopy('reviewVatRate'),
                saved: `${money.number(data.currentHardwareVatRateBps / 100)}%`,
                proposed: `${money.number(data.targetHardwareVatRateBps / 100)}%`,
              },
              {
                label: formCopy('reviewOrderTotal'),
                saved: money.reviewMoney(data.currentOrderTotalIrR),
                proposed: money.reviewMoney(data.targetOrderTotalIrR),
              },
            ]}
          />
          <HardwareReviewDetails
            data={data}
            invoiceState={data.invoiceState}
            paid={data.paidAmount}
            reasonLabel={copy('staffAmendReason')}
          />
        </div>
      }
    />
  );
}
function UpgradeCancellationReviewSummary({
  upgradeCancellationReview,
}: {
  upgradeCancellationReview: SavingHardwareUpgradeCancellationReview;
}) {
  const locale = useLocale();
  const money = useFinancialFormatting(locale);
  const copy = (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
  const formCopy = (key: string) => tSavingHardware(key, locale);
  const data = upgradeCancellationReview.data;
  return (
    <FinancialReviewSummary
      title={copy('staffUpgradeCancellationTitle')}
      compact
      totalFirst
      rows={[
        {
          id: 'outcome',
          label: copy('staffReviewOutcome'),
          value: copy('staffUpgradeCancellationOutcome'),
        },
        { id: 'customer', label: copy('customer'), value: data.customerName },
        { id: 'bill', label: copy('staffBill'), value: data.billIdentifier },
        {
          id: 'previous-hardware',
          label: copy('staffHardwareCurrent'),
          value: data.previousHardware.title[locale],
        },
        {
          id: 'replacement-hardware',
          label: formCopy('pendingDevice'),
          value: data.replacementHardware.title[locale],
        },
        ...(data.additionalChargeIrR === data.invoiceTotalIrR
          ? []
          : [
              {
                id: 'charge',
                label: copy('hardwareAdditionalCharge'),
                value: money.reviewMoney(data.additionalChargeIrR),
              },
            ]),
        {
          id: 'reservation',
          label: copy('staffUpgradeCancellationReservation'),
          value: copy(
            data.stockReserved
              ? 'staffUpgradeCancellationRelease'
              : 'staffUpgradeCancellationNoReservation'
          ),
        },
      ]}
      total={{
        label: formCopy('invoiceToCancel'),
        value: money.reviewMoney(data.invoiceTotalIrR),
      }}
      notice={
        <HardwareReviewDetails
          data={data}
          invoiceState={data.adjustmentInvoiceState}
          paid={data.invoicePaidIrR}
          reasonLabel={formCopy('cancellationReason')}
        />
      }
    />
  );
}
