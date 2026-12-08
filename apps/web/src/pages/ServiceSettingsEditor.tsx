import { confirmationText } from '@barghsa/i18n/confirmation';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import {
  Alert,
  Button,
  buttonVariants,
  Input,
  Label,
  ListRefreshButton,
  LoadingStatus,
} from '@barghsa/ui';
import { TeamActionDialog } from '../components/TeamActionDialog.js';
import { SettingsFormSection } from '../components/SettingsFormSection.js';
import {
  RecordEditorActions,
  recordEditorField,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import { RecordSummaryDisclosure } from '../components/RecordSummaryDisclosure.js';
import { AuditLogViewer } from '../components/AuditLogViewer.js';
import {
  CatalogueDraftRecovery,
  CatalogueEditorStatus,
  SettingsValueSkeleton,
  CatalogueSaveButton,
  catalogueRootMessage,
} from '../components/CatalogueEditorFeedback.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useCatalogueEditor, type CatalogueEditorProps } from '../hooks/useCatalogueEditor.js';
import { boundedCatalogueInteger } from '../lib/catalogue-form.js';
import { isResponseTargets, targetBasis } from '../lib/assignment-settings.js';
import {
  serviceFields,
  serviceDefaults,
  serviceValues,
  serviceBody,
  validEscalationPolicy,
  escalationBasis,
  type ServiceSettingsKind,
  type ServiceSettings,
  type ServiceDraft,
  type ServiceField,
} from '../lib/service-settings-form.js';
import {
  SERVICE_RESPONSE_TARGET_TYPES,
  type EscalationPolicies,
  type ServiceResponseTargets,
} from '@barghsa/shared/admin';

const ConfigRecovery = lazy(async () => {
  const { default: Recovery } = await import('../components/ConfigRecovery.js');
  return { default: Recovery<ServiceSettings> };
});
const definitions = {
  targets: {
    path: '/api/admin/config/service-response-targets',
    validate: (value: unknown): value is ServiceSettings => isResponseTargets(value),
    basis: (value: ServiceSettings) => targetBasis(value as ServiceResponseTargets),
    values: (value: ServiceSettings) => serviceValues('targets', value),
  },
  escalation: {
    path: '/api/admin/config/escalation-policy',
    validate: (value: unknown): value is ServiceSettings => validEscalationPolicy(value),
    basis: (value: ServiceSettings) => escalationBasis(value as EscalationPolicies),
    values: (value: ServiceSettings) => serviceValues('escalation', value),
  },
};
const serviceHours = (value: string) => boundedCatalogueInteger(value, 1, 8760);
export type ServiceSettingsView = 'overview' | 'edit' | 'history';

export function ServiceSettingsEditor({
  kind,
  view,
  ...props
}: CatalogueEditorProps & { kind: ServiceSettingsKind; view?: ServiceSettingsView }) {
  const locale = useLocale(),
    numbers = useNumberFormatting(locale);
  const showComparison = view === 'edit';
  const section = kind === 'targets' ? 'response-times' : 'escalation';
  const label = (key: string) => tServiceSettings(`admin.${kind}.${key}`, locale);
  const recoveryLabel = (key: string) =>
    key.startsWith('recovery') ? tServiceSettings(`recovery.${key}`, locale) : label(key);
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const onBusyChange = props.onBusyChange;
  const onRecoveryBusy = useCallback(
    (busy: boolean) => {
      setRecoveryBusy(busy);
      onBusyChange?.(busy);
    },
    [onBusyChange]
  );
  const definition = definitions[kind],
    fields = serviceFields(kind);
  const messages = Object.fromEntries(
    Object.keys(serviceDefaults).map((key) => [key, label('invalid')])
  ) as Record<keyof ServiceDraft, string>;
  const editor = useCatalogueEditor<ServiceSettings, ServiceDraft>({
    ...props,
    disabled: props.disabled || recoveryBusy,
    identity: kind,
    ...definition,
    defaults: serviceDefaults,
    messages,
    label,
    retainChangedDraft: () => true,
    normalizeDraftField: (_, value) => (typeof value === 'string' ? serviceHours(value) : value),
    schema: async () => {
      const { serviceSettingsSchema } = await import('../lib/catalogue-form-schemas.js');
      return serviceSettingsSchema(fields, messages, boundedCatalogueInteger);
    },
  });
  const refreshButton = useRef<HTMLButtonElement>(null);
  const refresh = editor.refresh;
  const currentValues = editor.resource.data ? definition.values(editor.resource.data) : null;
  const comparingDraft = editor.stale && !editor.draftRecoveryDisabled;
  const differs = (field: ServiceField, values: ServiceDraft) =>
    !!currentValues &&
    (currentValues[field.enabled] !== values[field.enabled] ||
      (values[field.enabled] &&
        serviceHours(currentValues[field.hours]) !== serviceHours(values[field.hours])) ||
      (kind === 'escalation' && currentValues[field.email] !== values[field.email]));
  const dirty = fields.some((field) => differs(field, editor.values));
  const serviceName = (type: (typeof SERVICE_RESPONSE_TARGET_TYPES)[number]) =>
    tServiceSettings(`admin.teams.${type}`, locale);
  const title = (field: (typeof fields)[number]) => {
    const type = serviceName(field.type);
    return field.tier ? `${type} — ${label(field.tier)}` : type;
  };
  const proposal = editor.action?.body as ServiceSettings | undefined;
  const proposedValues = proposal ? definition.values(proposal) : null;
  const changedFields =
    currentValues && proposedValues
      ? fields.filter((field) => differs(field, proposedValues))
      : fields;
  const root = catalogueRootMessage(editor.errors);
  const renderValue = (values: ServiceDraft, field: (typeof fields)[number]) => (
    <>
      <bdi>
        {values[field.enabled]
          ? `${numbers.number(Number(values[field.hours]))} ${label('hours')}`
          : label('disabled')}
      </bdi>
      {kind === 'escalation' && values[field.enabled] && (
        <span className="block text-sm text-muted-foreground">
          {label('inApp')}
          {values[field.email] ? ` · ${label('email')}` : ''}
        </span>
      )}
      {kind === 'escalation' && !values[field.enabled] && values[field.email] && (
        <span className="block text-sm text-muted-foreground">{label('emailWhenEnabled')}</span>
      )}
    </>
  );
  const renderValues = (config: ServiceSettings) => {
    const values = serviceValues(kind, config);
    return fields.map((field) => (
      <p key={field.prefix}>
        {title(field)}: {renderValue(values, field)}
      </p>
    ));
  };
  const timingSummary = (field: ServiceField) => {
    if (!editor.values[field.enabled]) return label('disabled');
    const hours = serviceHours(editor.values[field.hours]);
    if (hours === null) return tServiceSettings('admin.timing.checkHours', locale);
    return `${numbers.number(hours)} ${tServiceSettings('admin.timing.hourUnit', locale)}`;
  };
  const recoveryId = `${kind}-settings-recovery`;
  const rangeId = `${kind}-settings-range`;
  const consultationHelpId = `${kind}-consultation-help`;
  const savedView = view === 'overview' || view === 'history';
  const refreshControl = (
    <ListRefreshButton
      ref={refreshButton}
      label={label('refresh')}
      disabled={editor.commandPending || recoveryBusy}
      refreshing={editor.resource.loading}
      onClick={refresh}
    />
  );
  return (
    <section className="space-y-4" role="group" aria-label={label('formTitle')}>
      {(view === 'edit' || view === 'history') && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => view === 'edit' && editor.navigation.dirty()}
          saving={() => recoveryBusy || editor.navigation.saving()}
        />
      )}
      {(!savedView || !currentValues) && (
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{label('title')}</h2>
          {refreshControl}
        </div>
      )}
      <CatalogueEditorStatus
        {...editor}
        label={label}
        loading={editor.resource.loading}
        loadingView={currentValues ? undefined : <SettingsValueSkeleton label={label('loading')} />}
        error={editor.resource.error}
        refresh={refresh}
        busy={editor.pending}
      />
      {currentValues && savedView && (
        <section
          aria-labelledby={`${kind}-saved-settings`}
          className={`${recordEditorSurface} @container`}
        >
          <div className="space-y-3 px-4 py-4 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <h2 id={`${kind}-saved-settings`} className="font-semibold">
                {tServiceSettings('admin.targets.savedSettings', locale)}
              </h2>
              {refreshControl}
            </div>
            <dl className="grid gap-2 text-sm @min-[36rem]:grid-cols-3">
              {SERVICE_RESPONSE_TARGET_TYPES.map((type) => (
                <div key={type} className="min-w-0 space-y-2 rounded-lg bg-muted/45 px-3 py-2.5">
                  <dt className="font-medium">{serviceName(type)}</dt>
                  {fields
                    .filter((field) => field.type === type)
                    .map((field) => (
                      <dd
                        key={field.prefix}
                        className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
                      >
                        {field.tier && (
                          <span className="text-muted-foreground">{label(field.tier)}</span>
                        )}
                        <span>{renderValue(currentValues, field)}</span>
                      </dd>
                    ))}
                </div>
              ))}
            </dl>
          </div>
          {view === 'overview' && (
            <RecordEditorActions
              secondary={
                <Link
                  to="/admin/service-targets/$section/{-$workflow}"
                  params={{ section, workflow: 'history' }}
                  disabled={!editor.ready}
                  className={buttonVariants({ variant: 'ghost', className: 'text-primary' })}
                >
                  {tServiceSettings('admin.targets.historyTitle', locale)}
                </Link>
              }
            >
              <Link
                to="/admin/service-targets/$section/{-$workflow}"
                params={{ section, workflow: 'edit' }}
                disabled={!editor.ready}
                className={buttonVariants()}
              >
                {tServiceSettings('admin.targets.editSettings', locale)}
              </Link>
            </RecordEditorActions>
          )}
        </section>
      )}
      {editor.resource.data && (view === undefined || view === 'edit') && (
        <SettingsFormSection
          title={label('formTitle')}
          description={label('note')}
          noValidate
          aria-busy={editor.pending || undefined}
          onSubmit={(event) =>
            void editor.submit(event, (draft) => ({
              title: label('save'),
              description: label('confirm'),
              path: definition.path,
              method: 'PUT',
              body: serviceBody(kind, draft),
              forbiddenMessage: label('forbidden'),
            }))
          }
          actions={
            <>
              {!editor.stale && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={editor.draftRecoveryDisabled}
                  onClick={editor.resetToCurrent}
                >
                  {label('reset')}
                </Button>
              )}
              <CatalogueSaveButton
                label={
                  showComparison && !editor.pending
                    ? tServiceSettings('workflow.reviewChanges', locale)
                    : label(editor.pending ? 'working' : 'save')
                }
                pending={editor.pending}
                disabled={editor.disabled || !dirty}
              />
            </>
          }
        >
          <CatalogueDraftRecovery locale={locale} {...editor} className="mb-3" />
          {root && <Alert variant="destructive">{root}</Alert>}
          <p id={rangeId} className="mb-3 text-sm text-muted-foreground">
            {label('range')} {kind === 'escalation' && label('inApp')}
          </p>
          <fieldset
            disabled={editor.disabled && !comparingDraft}
            className={`m-0 grid min-w-0 gap-y-3 border-0 p-0 ${
              !showComparison && kind === 'targets' ? 'gap-x-5 sm:grid-cols-2' : ''
            }`}
          >
            {SERVICE_RESPONSE_TARGET_TYPES.map((type) => {
              const group = fields.filter((field) => field.type === type);
              const controls = (
                <fieldset
                  key={type}
                  aria-label={serviceName(type)}
                  className={
                    showComparison
                      ? 'm-0 min-w-0 border-0 p-0'
                      : 'm-0 min-w-0 rounded-lg border px-3 pb-3'
                  }
                >
                  {!showComparison && (
                    <legend className="px-1 text-sm font-semibold">{serviceName(type)}</legend>
                  )}
                  {type === 'consultation' && (
                    <p id={consultationHelpId} className="my-2 text-sm text-muted-foreground">
                      {tServiceSettings('admin.consultation.responseHelp', locale)}
                    </p>
                  )}
                  <div className={kind === 'escalation' ? 'grid gap-3 sm:grid-cols-2' : undefined}>
                    {group.map((field) => {
                      const [enabled, setEnabled] = editor.field(field.enabled),
                        [hours, setHours] = editor.field(field.hours),
                        [email, setEmail] = editor.field(field.email);
                      const id =
                        kind === 'targets' ? `target-${field.type}` : `escalation-${field.prefix}`;
                      const help = `${id}-help`;
                      const binding = editor.bind(field.hours);
                      return (
                        <div
                          key={field.prefix}
                          className={
                            field.tier
                              ? 'min-w-0 space-y-2 rounded-md bg-muted/30 px-3 py-2'
                              : 'space-y-2'
                          }
                        >
                          {field.tier && (
                            <h3 className="text-sm font-semibold">{label(field.tier)}</h3>
                          )}
                          <label className="touch-label flex items-center gap-2 pointer-coarse:min-h-[45px]!">
                            <input
                              type="checkbox"
                              aria-label={`${label('enabled')} — ${title(field)}`}
                              {...editor.bind(field.enabled)}
                              checked={enabled}
                              disabled={comparingDraft}
                              onChange={(event) => {
                                setEnabled(event.target.checked);
                                if (!event.target.checked) editor.form.clearErrors(field.hours);
                              }}
                            />
                            {label('enabled')}
                          </label>
                          <div className={recordEditorField}>
                            <Label htmlFor={id}>
                              {label('hours')}
                              <span className="sr-only"> — {title(field)}</span>
                            </Label>
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex min-w-0 items-center gap-2">
                                <Input
                                  id={id}
                                  {...binding}
                                  className="w-24 min-w-0 tabular-nums"
                                  disabled={!enabled}
                                  readOnly={comparingDraft}
                                  inputMode="numeric"
                                  dir="ltr"
                                  value={hours}
                                  onChange={(event) => setHours(event.target.value)}
                                  aria-describedby={[
                                    rangeId,
                                    type === 'consultation' && consultationHelpId,
                                    field.tier && help,
                                    showComparison && currentValues ? `${id}-saved` : null,
                                    binding['aria-describedby'],
                                  ]
                                    .filter(Boolean)
                                    .join(' ')}
                                />
                                <span aria-hidden="true" className="text-sm text-muted-foreground">
                                  {tServiceSettings('admin.timing.hourUnit', locale)}
                                </span>
                              </div>
                              {showComparison && currentValues && (
                                <dl id={`${id}-saved`} className="min-w-0 border-s ps-3 text-sm">
                                  <dt className="text-muted-foreground">
                                    {tServiceSettings('admin.targets.savedValue', locale)}
                                  </dt>
                                  <dd className="font-medium tabular-nums">
                                    {currentValues[field.enabled]
                                      ? numbers.number(Number(currentValues[field.hours]))
                                      : label('disabled')}
                                  </dd>
                                </dl>
                              )}
                            </div>
                            {field.tier && (
                              <p id={help} className="text-sm text-muted-foreground">
                                {label(`${field.tier}Help`)}
                              </p>
                            )}
                            {editor.feedback(field.hours, true)}
                          </div>
                          {kind === 'escalation' && (
                            <label className="touch-label flex items-center gap-2 pointer-coarse:min-h-[45px]!">
                              <input
                                type="checkbox"
                                aria-label={`${label('email')} — ${title(field)}`}
                                {...editor.bind(field.email)}
                                disabled={!enabled || comparingDraft}
                                checked={email}
                                onChange={(event) => setEmail(event.target.checked)}
                              />
                              {label('email')}
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              );
              return showComparison ? (
                <RecordSummaryDisclosure
                  key={type}
                  title={serviceName(type)}
                  initiallyOpen={type === 'ticket'}
                  invalid={group.some((field) => !!editor.errors[field.hours])}
                  summary={
                    <span className="flex flex-wrap gap-x-3 gap-y-0.5">
                      {group.map((field) => (
                        <span key={field.prefix}>
                          {field.tier && <>{label(field.tier)} </>}
                          <bdi>{timingSummary(field)}</bdi>
                          {field.tier &&
                            editor.values[field.enabled] &&
                            editor.values[field.email] && <> · {label('email')}</>}
                        </span>
                      ))}
                      {group.some((field) => differs(field, editor.values)) && (
                        <span className="font-medium text-primary">
                          {tServiceSettings('admin.timing.draft', locale)}
                        </span>
                      )}
                    </span>
                  }
                >
                  {controls}
                </RecordSummaryDisclosure>
              ) : (
                controls
              );
            })}
          </fieldset>
        </SettingsFormSection>
      )}
      {kind === 'targets' && editor.resource.data && view !== 'overview' && (
        <AuditLogViewer
          scope="service-response-targets"
          refreshKey={definition.basis(editor.resource.data)}
          onDenied={editor.deny}
        />
      )}
      {view === undefined && editor.resource.data && (
        <Button
          type="button"
          variant="outline"
          aria-expanded={showRecovery}
          aria-controls={showRecovery ? recoveryId : undefined}
          disabled={props.disabled || editor.busy || recoveryBusy}
          onClick={() => setShowRecovery((current) => !current)}
        >
          {recoveryLabel('recoveryTitle')}
        </Button>
      )}
      {(showRecovery || view === 'history') && editor.resource.data && (
        <div id={recoveryId}>
          <Suspense fallback={<LoadingStatus>{recoveryLabel('recoveryLoading')}</LoadingStatus>}>
            <ConfigRecovery
              key={definition.basis(editor.resource.data)}
              path={definition.path}
              valid={definition.validate}
              basis={definition.basis}
              renderValues={renderValues}
              label={recoveryLabel}
              disabled={
                !!props.disabled || editor.busy || editor.uncertain || editor.resource.loading
              }
              onBusyChange={onRecoveryBusy}
              onDenied={editor.deny}
              onActivated={editor.refresh}
              showRevisions={view === 'history'}
            />
          </Suspense>
        </div>
      )}
      {editor.action && (
        <TeamActionDialog
          action={editor.action}
          onClose={editor.close}
          finalFocus={refreshButton}
          confirmationDisabled={!editor.ready || editor.uncertain}
          onDenied={editor.onDenied}
          onCommandDispatch={editor.onPendingChange}
          onPendingChange={(pending) => {
            if (!pending) editor.onPendingChange(false);
          }}
          onUnconfirmed={editor.onUnconfirmed}
          onValidationError={(keys) =>
            keys.every((key) => fields.some((field) => field.hours === key)) &&
            editor.onValidationError(keys)
          }
          summary={
            <div className="space-y-3">
              {proposal &&
                (showComparison && currentValues && proposedValues ? (
                  changedFields.length ? (
                    <div className="divide-y rounded-lg border">
                      {changedFields.map((field) => (
                        <section key={field.prefix} className="space-y-2 px-3 py-2.5">
                          <h3 className="text-sm font-semibold">{title(field)}</h3>
                          <dl className="grid grid-cols-2 gap-3 text-sm">
                            <div className="min-w-0">
                              <dt className="text-muted-foreground">
                                {tServiceSettings('admin.targets.savedValue', locale)}
                              </dt>
                              <dd>{renderValue(currentValues, field)}</dd>
                            </div>
                            <div className="min-w-0 border-s ps-3">
                              <dt className="text-muted-foreground">
                                {tServiceSettings('admin.timing.proposedValue', locale)}
                              </dt>
                              <dd className="font-medium">{renderValue(proposedValues, field)}</dd>
                            </div>
                          </dl>
                        </section>
                      ))}
                    </div>
                  ) : (
                    <p>{tServiceSettings('admin.timing.unchanged', locale)}</p>
                  )
                ) : (
                  renderValues(proposal)
                ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={editor.resource.loading || editor.commandPending}
                onClick={refresh}
              >
                {label('refresh')}
              </Button>
              {editor.resource.error && <Alert variant="destructive">{label('readError')}</Alert>}
              {editor.uncertain && <Alert variant="destructive">{label('unverified')}</Alert>}
            </div>
          }
          onSuccess={async (result) => {
            if (
              !editor.verifyReceipt(
                definition.validate(result) &&
                  !!proposal &&
                  definition.basis(result) === definition.basis(proposal)
              )
            )
              return;
            editor.complete(result as ServiceSettings);
            editor.resource.retry();
            return confirmationText('recorded', locale);
          }}
        />
      )}
    </section>
  );
}
