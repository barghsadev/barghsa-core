import {
  RecordEditorActions,
  RecordEditorSection,
  recordEditorField,
  recordEditorSurface,
  recordEditorGrid,
} from './RecordEditorLayout.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from './StickyRecordEditorActions.js';
import { CommandFeedback } from './CommandFeedback.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { useCallback, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import {
  LoadingStatus,
  Button,
  buttonVariants,
  ListRefreshButton,
  Input,
  Label,
  Alert,
} from '@barghsa/ui';
import { tCatalogue } from '@barghsa/i18n/catalogue';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useCatalogueEditor, type CatalogueEditorProps } from '../hooks/useCatalogueEditor.js';
import {
  inventoryDefaults,
  inventoryValues,
  inventoryBasis,
  inventoryInteger,
  validInventory,
  matchesInventoryReceipt,
  type Inventory,
  type InventoryDraft,
} from '../lib/saving-catalogue-form.js';
import { TeamActionDialog } from './TeamActionDialog.js';
import { CatalogueDraftRecovery, SettingsValueSkeleton } from './CatalogueEditorFeedback.js';

export function SavingInventoryPanel({
  hardwareId,
  mode = 'inline',
  search = {},
  onProductRefresh,
  heading,
  ...props
}: CatalogueEditorProps & {
  hardwareId: string;
  mode?: 'inline' | 'overview' | 'edit';
  search?: Record<string, unknown>;
  onProductRefresh?: () => void;
  heading?: ReactNode;
}) {
  const locale = useLocale();
  const standalone = mode === 'edit';
  const label = (key: string) => tCatalogue(key, locale);
  const numbers = useNumberFormatting(locale);
  const path = `/api/admin/catalogue/hardware/${encodeURIComponent(hardwareId)}/inventory`;
  const validate = useCallback(
    (value: unknown): value is Inventory =>
      validInventory(value) && value.hardwareId === hardwareId,
    [hardwareId]
  );
  const messages = {
    stockTracking: label('invalidStockTracking'),
    stockCount: label('invalidStockCount'),
    reservationMinutes: label('invalidReservationMinutes'),
  };
  const editor = useCatalogueEditor<Inventory, InventoryDraft>({
    ...props,
    identity: hardwareId,
    path,
    validate,
    basis: inventoryBasis,
    defaults: inventoryDefaults,
    values: inventoryValues,
    retainChangedDraft: () => mode !== 'overview',
    normalizeDraftField: (_, value) =>
      typeof value === 'string' ? inventoryInteger(value, 0, 1_000_000) : value,
    messages,
    label,
    schema: async (inventory) => {
      const reserved = inventory?.reservedCount ?? 0;
      const { inventoryFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return inventoryFormSchema(reserved, messages, inventoryInteger);
    },
  });
  const rootError = editor.errors.root?.validation?.message ?? editor.errors.root?.message;
  const inventory = editor.resource.data;
  const comparingDraft = editor.stale && !editor.draftRecoveryDisabled;
  const [tracking, setTracking] = editor.field('stockTracking'),
    [count, setCount] = editor.field('stockCount'),
    [minutes, setMinutes] = editor.field('reservationMinutes');
  const trackingBinding = editor.bind('stockTracking');
  const minutesBinding = editor.bind('reservationMinutes');
  const reserved = inventory?.reservedCount ?? 0;
  const proposedCount = inventoryInteger(count, reserved, 1_000_000);
  const trackingHelp =
    reserved > 0 ? 'invalidStockTracking' : tracking ? 'trackedStockHelp' : 'untrackedStockHelp';
  const Actions = standalone ? StickyRecordEditorActions : RecordEditorActions;
  const command = editor.action?.body as
    { stockTracking: boolean; stockCount: number; reservationMinutes: number } | undefined;
  const reviewedAvailability =
    command?.stockTracking && command.stockCount >= reserved ? command.stockCount - reserved : null;
  const savedInventory = inventory && (
    <RecordEditorSection title={label('currentInventory')}>
      {inventory.stockTracking ? (
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {(
            [
              ['savedStockCount', inventory.stockCount],
              ['reservedCount', inventory.reservedCount],
              ['availableStockCount', inventory.stockCount - inventory.reservedCount],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="min-w-0 rounded-lg bg-muted/45 px-2 py-2 sm:px-3">
              <dt className="text-muted-foreground">{label(key)}</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                <bdi>{numbers.number(value)}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="rounded-lg bg-muted/45 px-3 py-2 text-sm text-muted-foreground">
          {label('inventoryTrackingOff')}
          {mode === 'overview' && <> {label('untrackedStockHelp')}</>}
        </p>
      )}
      {mode === 'overview' && (
        <div className="space-y-1 text-sm">
          <dl className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <dt className="font-medium">{label('reservationMinutes')}</dt>
            <dd className="font-semibold tabular-nums">
              <bdi>{numbers.number(inventory.reservationMinutes)}</bdi>
            </dd>
          </dl>
          {inventory.stockTracking && (
            <p className="text-muted-foreground">{label('reservationPeriodHelp')}</p>
          )}
        </div>
      )}
    </RecordEditorSection>
  );
  return (
    <section className="space-y-3" aria-label={label('inventory')}>
      {standalone && (
        <RecordDraftGuard
          locale={locale}
          dirty={editor.navigation.dirty}
          saving={() => editor.navigation.saving() || editor.uncertain}
        />
      )}
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        {heading ?? <h2 className="text-lg font-semibold">{label('inventory')}</h2>}
        <ListRefreshButton
          label={label(editor.resource.error || editor.denied ? 'retry' : 'refresh')}
          disabled={
            props.disabled ||
            !!editor.action ||
            editor.commandPending ||
            (!onProductRefresh && editor.pending)
          }
          onClick={editor.pending && onProductRefresh ? onProductRefresh : editor.refresh}
        />
      </header>
      {editor.denied && <Alert variant="destructive">{label('denied')}</Alert>}
      {editor.resource.error && <Alert variant="destructive">{label('inventoryLoadError')}</Alert>}
      {editor.resource.loading &&
        (inventory ? (
          <LoadingStatus>{label('loading')}</LoadingStatus>
        ) : (
          <SettingsValueSkeleton label={label('loading')} />
        ))}
      <CommandFeedback message={editor.saved ? label('saved') : null} />
      {editor.uncertain && <Alert variant="destructive">{label('unverifiedSaving')}</Alert>}
      {savedInventory && mode === 'overview' && (
        <div className={recordEditorSurface}>
          {savedInventory}
          <RecordEditorActions>
            <Link
              to="/admin/catalogue/$category/$productId/configuration/{-$operation}"
              params={{ category: 'hardware', productId: hardwareId, operation: 'edit' }}
              search={search}
              disabled={!editor.ready}
              className={buttonVariants()}
            >
              {label('editInventory')}
            </Link>
          </RecordEditorActions>
        </div>
      )}
      {inventory && mode !== 'overview' && (
        <form
          aria-label={label('inventory')}
          noValidate
          aria-busy={editor.pending || undefined}
          className={standalone ? recordEditorFormSurface : recordEditorSurface}
          onFocus={standalone ? keepRecordFieldVisible : undefined}
          onSubmit={(event) =>
            void editor.submit(event, (values) => ({
              path,
              method: 'PUT',
              body: {
                stockTracking: values.stockTracking,
                stockCount: inventoryInteger(values.stockCount, 0, 1_000_000),
                reservationMinutes: inventoryInteger(values.reservationMinutes, 5, 10080),
              },
              title: label('saveInventory'),
              description: label('confirmInventory'),
              conflictMessage: label('inventoryConflict'),
              forbiddenMessage: label('denied'),
            }))
          }
        >
          <CatalogueDraftRecovery locale={locale} {...editor} />
          {rootError && (
            <Alert variant="destructive" className="m-4">
              {rootError}
            </Alert>
          )}
          <fieldset disabled={editor.disabled && !comparingDraft} className="min-w-0">
            <legend className="sr-only">{label('inventory')}</legend>
            {standalone && savedInventory}
            <RecordEditorSection title={label('stockSettings')}>
              <div className={recordEditorField}>
                <label
                  className="flex min-h-11 w-fit cursor-pointer items-center gap-2 has-disabled:cursor-default"
                  htmlFor="saving-stock-tracking"
                >
                  <input
                    id="saving-stock-tracking"
                    type="checkbox"
                    className="size-4 accent-primary"
                    {...trackingBinding}
                    aria-describedby={
                      trackingBinding['aria-describedby'] ??
                      (standalone ? 'saving-stock-tracking-help' : undefined)
                    }
                    disabled={comparingDraft || (standalone && tracking && reserved > 0)}
                    checked={tracking}
                    onChange={(event) => setTracking(event.target.checked)}
                  />
                  {label('trackStock')}
                </label>
                {(!standalone || editor.errors.stockTracking) && editor.feedback('stockTracking')}
                {standalone && !editor.errors.stockTracking && (
                  <p id="saving-stock-tracking-help" className="text-sm text-muted-foreground">
                    {label(trackingHelp)}
                  </p>
                )}
              </div>
              <div className={recordEditorGrid}>
                <div className={recordEditorField}>
                  <Label htmlFor="saving-stock-count">{label('stockCount')}</Label>
                  <Input
                    id="saving-stock-count"
                    {...editor.bind('stockCount')}
                    dir="ltr"
                    inputMode="numeric"
                    readOnly={comparingDraft}
                    value={count}
                    onChange={(event) => setCount(event.target.value)}
                  />
                  {(!standalone || editor.errors.stockCount) && editor.feedback('stockCount')}
                  {standalone && tracking && proposedCount !== null && (
                    <output
                      htmlFor="saving-stock-count saving-stock-tracking"
                      className="flex flex-wrap items-baseline justify-between gap-x-2 rounded-md bg-muted/45 px-3 py-2 text-sm"
                    >
                      <span>{label('estimatedAvailableStock')}</span>
                      <bdi className="font-semibold tabular-nums">
                        {numbers.number(proposedCount - reserved)}
                      </bdi>
                    </output>
                  )}
                </div>
                <div className={recordEditorField}>
                  <Label htmlFor="saving-reservation-minutes">{label('reservationMinutes')}</Label>
                  <Input
                    id="saving-reservation-minutes"
                    {...minutesBinding}
                    aria-describedby={
                      standalone
                        ? ['saving-reservation-help', minutesBinding['aria-describedby']]
                            .filter(Boolean)
                            .join(' ')
                        : minutesBinding['aria-describedby']
                    }
                    dir="ltr"
                    inputMode="numeric"
                    readOnly={comparingDraft}
                    value={minutes}
                    onChange={(event) => setMinutes(event.target.value)}
                  />
                  {(!standalone || editor.errors.reservationMinutes) &&
                    editor.feedback('reservationMinutes')}
                  {standalone && (
                    <p id="saving-reservation-help" className="text-sm text-muted-foreground">
                      {label('reservationPeriodHelp')}
                    </p>
                  )}
                </div>
              </div>
              {!standalone && (
                <p className="text-xs text-muted-foreground">
                  {label('reservedCount')}: <bdi>{numbers.number(inventory.reservedCount)}</bdi>
                </p>
              )}
            </RecordEditorSection>
            <Actions
              secondary={
                standalone && (
                  <Link
                    to="/admin/catalogue/$category/$productId/configuration/{-$operation}"
                    params={{ category: 'hardware', productId: hardwareId, operation: undefined }}
                    search={search}
                    disabled={editor.busy || editor.uncertain}
                    className={buttonVariants({ variant: 'ghost' })}
                  >
                    {label('cancel')}
                  </Link>
                )
              }
            >
              <Button
                type="submit"
                aria-busy={editor.pending || undefined}
                disabled={editor.disabled}
              >
                {editor.pending && (
                  <span
                    aria-hidden="true"
                    className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                  />
                )}
                {label(
                  editor.pending ? 'working' : standalone ? 'reviewInventory' : 'saveInventory'
                )}
              </Button>
            </Actions>
          </fieldset>
        </form>
      )}
      {editor.action && command && (
        <TeamActionDialog
          action={editor.action}
          toastErrors={!standalone}
          confirmationDisabled={!editor.ready || editor.uncertain}
          onClose={editor.close}
          onDenied={editor.onDenied}
          onPendingChange={editor.onPendingChange}
          onUnconfirmed={editor.onUnconfirmed}
          onValidationError={editor.onValidationError}
          summary={
            <div className="space-y-2 rounded-lg border bg-muted/25 p-3 text-sm">
              <dl className="space-y-1.5">
                {(
                  [
                    ['trackStock', label(command.stockTracking ? 'enabled' : 'disabled')],
                    ['stockCount', numbers.number(command.stockCount)],
                    ['reservationMinutes', numbers.number(command.reservationMinutes)],
                  ] as const
                ).map(([key, value]) => (
                  <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <dt className="text-muted-foreground">{label(key)}</dt>
                    <dd>
                      <bdi>{value}</bdi>
                    </dd>
                  </div>
                ))}
              </dl>
              {standalone && (!command.stockTracking || reviewedAvailability !== null) && (
                <p className="border-t pt-2 text-muted-foreground">
                  {reviewedAvailability !== null ? (
                    <>
                      {label('estimatedAvailableStock')}{' '}
                      <bdi className="font-semibold text-foreground">
                        {numbers.number(reviewedAvailability)}
                      </bdi>
                    </>
                  ) : (
                    label('untrackedStockHelp')
                  )}
                </p>
              )}
              {editor.uncertain && <Alert variant="destructive">{label('unverifiedSaving')}</Alert>}
            </div>
          }
          onSuccess={async (result) => {
            const captured = {
              stockTracking: command.stockTracking,
              stockCount: String(command.stockCount),
              reservationMinutes: String(command.reservationMinutes),
            };
            if (!editor.verifyReceipt(matchesInventoryReceipt(result, hardwareId, captured)))
              return;
            editor.complete(result as Inventory);
            editor.resource.retry();
          }}
        />
      )}
    </section>
  );
}
