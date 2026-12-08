import { lazy, Suspense, useState } from 'react';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { tWalletLimit as t } from '@barghsa/i18n/wallet-limit';
import { Alert, Input, Label, ListRefreshButton, LoadingStatus } from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useCatalogueEditor } from '../hooks/useCatalogueEditor.js';
import type { FinancialLimitViewProps } from '../pages/AdminFinancialLimitPage.js';
import { TeamActionDialog } from './TeamActionDialog.js';
import { Currency } from './Currency.js';
import { FinancialLimitComparison } from './FinancialLimitComparison.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { RecordEditorActions, recordEditorSurface } from './RecordEditorLayout.js';
import {
  CatalogueDraftRecovery,
  CatalogueEditorStatus,
  SettingsValueSkeleton,
  CatalogueSaveButton,
  catalogueRootMessage,
} from './CatalogueEditorFeedback.js';
import {
  limitAmount,
  validWalletLimit,
  walletLimitDefaults,
  walletLimitValues,
  walletLimitBasis,
  walletLimitFields,
  matchesWalletLimitReceipt,
  type WalletLimitSetting,
  type WalletLimitDraft,
} from '../lib/limit-settings-form.js';
const WalletLimitRecovery = lazy(() => import('./WalletLimitRecovery.js'));
const path = '/api/admin/config/wallet-top-up-limit';

export default function WalletTopUpLimitConfigPanel({
  view = 'edit',
  cancel,
  overviewActions,
  ...props
}: FinancialLimitViewProps = {}) {
  const locale = useLocale(),
    numbers = useNumberFormatting(locale);
  const label = (key: string) =>
    t(
      `admin.walletLimit.${({ readError: 'loadFailed', retry: 'reload', working: 'saving' } as Record<string, string>)[key] ?? key}`,
      locale
    ).replace('{max}', numbers.number(Number.MAX_SAFE_INTEGER));
  const [recoveryPending, setRecoveryPending] = useState(false);
  const messages = { limitIrR: label('invalid') };
  const editor = useCatalogueEditor<WalletLimitSetting, WalletLimitDraft>({
    ...props,
    disabled: props.disabled || recoveryPending,
    identity: 'wallet-top-up-limit',
    path,
    validate: validWalletLimit,
    basis: walletLimitBasis,
    defaults: walletLimitDefaults,
    values: walletLimitValues,
    retainChangedDraft: () => view === 'edit',
    normalizeDraftField: (_, value) => (typeof value === 'string' ? limitAmount(value) : value),
    messages,
    label,
    schema: async () => {
      const { integerSettingsSchema } = await import('../lib/catalogue-form-schemas.js');
      return integerSettingsSchema<WalletLimitDraft>(messages, walletLimitFields, limitAmount);
    },
  });
  const [raw, setRaw] = editor.field('limitIrR'),
    value = limitAmount(raw),
    error = catalogueRootMessage(editor.errors),
    body = editor.action?.body;
  const current = editor.resource.data;
  const comparingDraft = editor.stale && !editor.draftRecoveryDisabled;
  const unchanged = value === current?.limitIrR;
  const draftAmount = unchanged ? null : value;
  const binding = editor.bind('limitIrR');
  const proposed = (body as { limit_irr?: number } | undefined)?.limit_irr ?? null;
  const effect = (amount: number) => ({
    text: label(amount === 0 ? 'blocked' : 'proposedEffect'),
    warning: amount === 0,
  });
  const previewEffect =
    draftAmount !== null
      ? effect(draftAmount)
      : current?.limitIrR === 0
        ? { text: label('blockedCurrent'), warning: true }
        : undefined;
  if (editor.denied) return null;
  return (
    <section
      className={recordEditorSurface}
      data-testid="wallet-top-up-limit-panel"
      aria-labelledby="wallet-top-up-limit-heading"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {view === 'edit' && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => !unchanged && editor.navigation.dirty()}
          saving={editor.navigation.saving}
        />
      )}
      <div className="space-y-3 px-4 py-4 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="wallet-top-up-limit-heading" className="text-base font-semibold">
              {label(view === 'edit' ? 'title' : 'current')}
            </h2>
            <p className="text-sm text-muted-foreground">{label('description')}</p>
          </div>
          {!editor.resource.error && (
            <ListRefreshButton
              label={label('reload')}
              disabled={editor.busy}
              refreshing={editor.resource.loading}
              onClick={editor.refresh}
            />
          )}
        </div>
        <p
          className="text-sm text-muted-foreground"
          role="note"
          id="online-top-up-limit-warning"
          data-testid="wallet-top-up-limit-warning"
        >
          {label('warning')}
        </p>
        <CatalogueEditorStatus
          {...editor}
          label={label}
          loading={editor.resource.loading}
          loadingView={
            current ? undefined : <SettingsValueSkeleton label={label('loading')} count={1} />
          }
          error={editor.resource.error}
        />
        {error && <Alert variant="destructive">{error}</Alert>}
      </div>
      {current && view !== 'edit' && (
        <>
          <div className="space-y-2 border-t px-4 py-4 sm:px-6">
            <dl
              data-testid="wallet-top-up-limit-current"
              className="space-y-1 rounded-lg bg-muted/45 p-3"
            >
              <dt className="sr-only">{label('current')}</dt>
              <dd className="break-words text-xl font-semibold tabular-nums">
                <Currency amount={current.limitIrR} showToman className="[&>span]:block" />
              </dd>
              <dd className="text-sm text-muted-foreground">
                {label('version').replace('{version}', numbers.number(current.version))}
              </dd>
            </dl>
            {current.limitIrR === 0 && (
              <p role="note" className="text-sm text-destructive">
                {label('blockedCurrent')}
              </p>
            )}
          </div>
          {view === 'overview' && overviewActions?.(editor.ready)}
        </>
      )}
      {current && view === 'edit' && (
        <form
          noValidate
          aria-label={label('title')}
          aria-busy={editor.pending || undefined}
          className="border-t"
          onSubmit={(event) => {
            event.preventDefault();
            if (unchanged) return;
            void editor.submit(event, (draft) => ({
              ...(limitAmount(draft.limitIrR) === 0 ? { risk: 'destructive' as const } : {}),
              title: label('save'),
              description: label('warning'),
              path,
              method: 'PUT',
              body: { limit_irr: limitAmount(draft.limitIrR), expected_version: current.version },
              conflictMessage: label('conflict'),
            }));
          }}
        >
          <CatalogueDraftRecovery locale={locale} {...editor} />
          <fieldset
            disabled={editor.disabled && !comparingDraft}
            className="@container m-0 min-w-0 border-0 p-0"
          >
            <div className="grid items-start gap-3 px-4 py-4 sm:px-6 @min-[32rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <div className="min-w-0 space-y-1">
                <Label htmlFor="online-top-up-limit">{label('label')}</Label>
                <Input
                  id="online-top-up-limit"
                  data-testid="wallet-top-up-limit-input"
                  {...binding}
                  className="tabular-nums"
                  inputMode="numeric"
                  autoComplete="off"
                  dir="ltr"
                  value={raw}
                  readOnly={comparingDraft}
                  onChange={(event) => setRaw(event.target.value)}
                  aria-describedby={[
                    'online-top-up-limit-help',
                    unchanged && 'online-top-up-limit-saved-amount',
                    draftAmount !== null && 'online-top-up-limit-toman',
                    'online-top-up-limit-warning',
                    previewEffect && 'online-top-up-limit-effect',
                    binding['aria-describedby'],
                  ]
                    .filter(Boolean)
                    .join(' ')}
                />
                <p id="online-top-up-limit-help" className="text-sm text-muted-foreground">
                  {label('amountHelp')}
                </p>
                {editor.feedback('limitIrR')}
              </div>
              <FinancialLimitComparison
                current={current.limitIrR}
                proposed={draftAmount}
                currentLabel={label('current')}
                proposedLabel={label('proposed')}
                currentDetail={label('version').replace(
                  '{version}',
                  numbers.number(current.version)
                )}
                currentTestId="wallet-top-up-limit-current"
                currentId="online-top-up-limit-saved-amount"
                proposedId="online-top-up-limit-toman"
                effect={previewEffect && { ...previewEffect, id: 'online-top-up-limit-effect' }}
              />
            </div>
            <RecordEditorActions secondary={cancel}>
              <CatalogueSaveButton
                testId="wallet-top-up-limit-save"
                label={label(editor.pending ? 'working' : 'review')}
                pending={editor.pending}
                disabled={editor.disabled || unchanged}
              />
            </RecordEditorActions>
          </fieldset>
        </form>
      )}
      {current && view === 'history' && (
        <div id="wallet-limit-recovery" className="border-t px-4 py-4 sm:px-6">
          <Suspense fallback={<LoadingStatus>{label('loading')}</LoadingStatus>}>
            <WalletLimitRecovery
              path={path}
              label={label}
              disabled={
                !!props.disabled ||
                editor.busy ||
                editor.uncertain ||
                editor.resource.loading ||
                !!editor.resource.error
              }
              onBusyChange={(busy) => {
                setRecoveryPending(busy);
                props.onBusyChange?.(busy);
              }}
              onDenied={editor.onDenied}
              onActivated={editor.resource.retry}
            />
          </Suspense>
        </div>
      )}
      {editor.action && (
        <TeamActionDialog
          action={editor.action}
          onClose={editor.close}
          onDenied={editor.onDenied}
          onPendingChange={editor.onPendingChange}
          onUnconfirmed={editor.onUnconfirmed}
          onValidationError={editor.onValidationError}
          confirmationDisabled={!editor.ready || editor.uncertain}
          summary={
            <div className="space-y-2">
              {current && (
                <FinancialLimitComparison
                  current={current.limitIrR}
                  proposed={proposed}
                  currentLabel={label('current')}
                  proposedLabel={label('proposed')}
                  effect={proposed === null ? undefined : effect(proposed)}
                />
              )}
              {editor.uncertain && <Alert variant="destructive">{label('unverified')}</Alert>}
            </div>
          }
          onSuccess={async (result) => {
            if (!editor.verifyReceipt(matchesWalletLimitReceipt(result, body))) return;
            editor.complete(result as WalletLimitSetting);
            editor.resource.retry();
            return confirmationText('recorded', locale);
          }}
        />
      )}
    </section>
  );
}
