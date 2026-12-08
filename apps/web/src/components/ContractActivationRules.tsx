import { useCatalogueResource, useCatalogueScope } from '../hooks/useCatalogueResource.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  Alert,
  AlertDescription,
  Button,
  ListRefreshButton,
  PageLoading,
  buttonVariants,
} from '@barghsa/ui';
import { contractText } from '@barghsa/i18n/contracts';
import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { useLocale } from '../hooks/useLocale.js';

import type { ContractActivationRule } from '../lib/contracts.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { RecordChangeReview } from './RecordChangeReview.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from './StickyRecordEditorActions.js';
const fields = ['signatureRequired', 'paymentRequired', 'serviceStartRequired'] as const;
const requirementLabels = {
  signatureRequired: 'prerequisite.signature',
  paymentRequired: 'prerequisite.initialPayment',
  serviceStartRequired: 'prerequisite.serviceStart',
};
const activationRuleServices = ['electricity', 'savings', 'solar'] as const;
const recordRoute = '/admin/contracts/$contractId/{-$action}/{-$item}';
const overviewParams = { contractId: 'activation-rules', action: undefined, item: undefined };
type View = {
  service?: ContractActivationRule['serviceType'] | undefined;
  search?: Record<string, unknown> | undefined;
};
const rulesPath = '/api/admin/contract-activation-rules';
type RuleSet = { rules: ContractActivationRule[]; canEdit: boolean };
type RuleAction = TeamAction & {
  serviceType: ContractActivationRule['serviceType'];
  body: Pick<ContractActivationRule, (typeof fields)[number]> & {
    expectedRevision: number;
    idempotencyKey: string;
  };
};
function validRule(value: unknown): value is ContractActivationRule {
  if (!value || typeof value !== 'object') return false;
  const rule = value as Partial<ContractActivationRule>;
  return (
    activationRuleServices.some((service) => service === rule.serviceType) &&
    fields.every((field) => typeof rule[field] === 'boolean') &&
    Number.isSafeInteger(rule.revision) &&
    Number(rule.revision) >= 1 &&
    typeof rule.updatedAt === 'string' &&
    Number.isFinite(Date.parse(rule.updatedAt)) &&
    (rule.serviceType !== 'solar' || rule.signatureRequired === true) &&
    (rule.serviceType !== 'electricity' || rule.paymentRequired === true)
  );
}
function validRules(value: unknown): value is RuleSet {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<RuleSet>;
  return (
    typeof data.canEdit === 'boolean' &&
    Array.isArray(data.rules) &&
    data.rules.length === activationRuleServices.length &&
    data.rules.every(validRule) &&
    new Set(data.rules.map((rule) => rule.serviceType)).size === activationRuleServices.length
  );
}
function sameRule(a: ContractActivationRule, b: ContractActivationRule | undefined) {
  return b && a.revision === b.revision && fields.every((field) => a[field] === b[field]);
}
export function ContractActivationRules(props: View) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return <OwnedRulesEditor key={JSON.stringify([actor, revision, props.service])} {...props} />;
}
function OwnedRulesEditor({ service, search = {} }: View) {
  const locale = useLocale(),
    word = (key: string) => contractText(key, locale),
    copy = (key: string) => tContractAuthoring(key, locale);
  const heading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const editTitle = (type: ContractActivationRule['serviceType']) =>
    copy('editActivationRules').replace('{service}', word(type));
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const [drafts, setDrafts] = useState<ContractActivationRule[]>([]),
    [busy, setBusy] = useState(false),
    [requiredRead, setRequiredRead] = useState<number | null>(null),
    [unconfirmed, setUnconfirmed] = useState<RuleAction | null>(null),
    [action, setAction] = useState<RuleAction | null>(null);
  const previous = useRef<RuleSet | null>(null);
  const clear = useCallback(() => {
    previous.current = null;
    setDrafts([]);
    setAction(null);
    setUnconfirmed(null);
    setRequiredRead(null);
    setBusy(false);
  }, []);
  const scope = useCatalogueScope(clear);
  const resource = useCatalogueResource(scope, rulesPath, validRules);
  const { data, loading, error, readAttempt } = resource;
  const ready = !!data && !loading && !error && !scope.denied && requiredRead === null;
  useEffect(() => {
    if (!data || loading || error || busy) return;
    if (requiredRead !== null && (readAttempt ?? -1) < requiredRead) return;
    const before = previous.current;
    if (before === data && requiredRead === null) return;
    previous.current = data;
    setDrafts((local) =>
      data.rules.map((row) => {
        const prior = before?.rules.find((item) => item.serviceType === row.serviceType);
        const draft = local.find((item) => item.serviceType === row.serviceType);
        return data.canEdit && draft && sameRule(row, prior) ? draft : row;
      })
    );
    if (
      unconfirmed &&
      (!data.canEdit ||
        !data.rules.some(
          (row) =>
            row.serviceType === unconfirmed.serviceType &&
            row.revision === unconfirmed.body.expectedRevision &&
            sameRule(
              row,
              before?.rules.find((item) => item.serviceType === row.serviceType)
            )
        ))
    )
      setUnconfirmed(null);
    setAction(null);
    setRequiredRead(null);
  }, [data, loading, error, busy, readAttempt, requiredRead, unconfirmed]);
  function refresh() {
    if (busy || loading) return;
    if (scope.denied) scope.recover();
    else resource.retry();
  }
  function save(row: ContractActivationRule) {
    if (!ready || !data?.canEdit || action) return;
    const original =
      unconfirmed?.serviceType === row.serviceType &&
      unconfirmed.body.expectedRevision === row.revision &&
      fields.every((field) => unconfirmed.body[field] === row[field])
        ? unconfirmed
        : null;
    setAction({
      serviceType: row.serviceType,
      title: word('saveActivationRules'),
      description: word(row.serviceType) + '. ' + word('activationRulesNotice'),
      path: rulesPath + '/' + row.serviceType,
      method: 'PUT',
      body: {
        expectedRevision: row.revision,
        signatureRequired: row.signatureRequired,
        paymentRequired: row.paymentRequired,
        serviceStartRequired: row.serviceStartRequired,
        idempotencyKey: original?.body.idempotencyKey ?? crypto.randomUUID(),
      },
      conflictMessage: word('activationRulesConflict'),
      forbiddenMessage: word('denied'),
    });
  }
  const saved = data?.rules.find((row) => row.serviceType === service);
  const row = drafts.find((draft) => draft.serviceType === service);
  const changed =
    saved &&
    row?.revision === saved.revision &&
    fields.some((field) => row[field] !== saved[field]);
  return (
    <section className={`mx-auto w-full min-w-0 space-y-4 ${service ? 'max-w-2xl' : 'max-w-5xl'}`}>
      {service ? (
        <>
          <RecordDraftGuard
            locale={locale}
            dirty={() => Boolean(changed)}
            saving={() => action !== null}
          />
          <Link
            to={recordRoute}
            params={overviewParams}
            search={search}
            className="touch-action inline-flex min-h-11 items-center text-sm text-primary hover:underline"
          >
            {tContractAuthoring('backToActivationRules', locale)}
          </Link>
        </>
      ) : (
        <Link
          to="/admin/contracts"
          search={search}
          className="touch-action inline-flex min-h-11 items-center text-sm text-primary hover:underline"
        >
          {word('backToContracts')}
        </Link>
      )}
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-3">
          <h1 ref={heading} tabIndex={-1} className="min-w-0 rounded-sm text-2xl font-semibold">
            {service ? editTitle(service) : word('activationRules')}
          </h1>
          <ListRefreshButton
            label={word('refresh')}
            disabled={busy || loading || action !== null}
            onClick={refresh}
          />
        </div>
        <p className="max-w-prose text-sm text-muted-foreground">{word('activationRulesNotice')}</p>
      </header>
      {requiredRead !== null && !action && (
        <p role="alert">{confirmationText('unconfirmed', locale)}</p>
      )}
      {(error || scope.denied) && (
        <Alert variant="destructive">
          <AlertDescription>{word(scope.denied ? 'denied' : 'error')}</AlertDescription>
        </Alert>
      )}
      {loading && <PageLoading label={word('loading')} />}
      {data && (
        <>
          {!data.canEdit ? <p>{word('activationRulesReadOnly')}</p> : null}
          {!service && (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.rules.map((row) => (
                <article
                  key={row.serviceType}
                  className="flex min-w-0 flex-col rounded-xl border bg-card"
                >
                  <h2 className="border-b px-4 py-3 text-base font-semibold">
                    {word(row.serviceType)}
                  </h2>
                  {fields.some((field) => row[field]) ? (
                    <ul className="flex flex-1 flex-wrap content-start gap-1.5 px-4 py-3">
                      {fields
                        .filter((field) => row[field])
                        .map((field) => (
                          <li key={field} className="rounded-md bg-muted/65 px-2 py-1 text-xs">
                            {word('rule.' + field)}
                          </li>
                        ))}
                    </ul>
                  ) : (
                    <p className="flex-1 px-4 py-3 text-sm text-muted-foreground">
                      {tContractAuthoring('noAdditionalActivationRules', locale)}
                    </p>
                  )}
                  {data.canEdit && ready && (
                    <div className="border-t px-4 py-2">
                      <Link
                        to={recordRoute}
                        params={{
                          contractId: overviewParams.contractId,
                          action: row.serviceType,
                          item: 'edit',
                        }}
                        search={search}
                        className={buttonVariants({
                          variant: 'ghost',
                          className: 'min-h-11 text-primary',
                        })}
                      >
                        {editTitle(row.serviceType)}
                      </Link>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
          {row && (
            <form
              key={row.serviceType}
              className={recordEditorFormSurface}
              onFocus={keepRecordFieldVisible}
              onSubmit={(event) => {
                event.preventDefault();
                if (changed) save(row);
              }}
            >
              <fieldset
                aria-label={word(row.serviceType)}
                disabled={!ready || action !== null}
                className="flex h-full min-w-0 flex-col"
              >
                <div className="divide-y px-4 py-1 sm:px-6">
                  {fields.map((field) => {
                    const mandatory =
                      (row.serviceType === 'solar' && field === 'signatureRequired') ||
                      (row.serviceType === 'electricity' && field === 'paymentRequired');
                    const labelId = `activation-rule-${field}`;
                    return (
                      <label
                        key={field}
                        className="touch-label flex min-h-11 items-center gap-2.5 py-2 text-sm has-[:enabled]:cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          aria-labelledby={labelId}
                          aria-describedby={mandatory ? `${labelId}-fixed` : undefined}
                          className="size-4 shrink-0 accent-primary"
                          checked={row[field]}
                          disabled={!data.canEdit || mandatory}
                          onChange={(event) =>
                            setDrafts((previous) =>
                              previous.map((item) =>
                                item.serviceType === row.serviceType
                                  ? { ...item, [field]: event.target.checked }
                                  : item
                              )
                            )
                          }
                        />
                        <span className="min-w-0 font-medium">
                          <span id={labelId}>{word('rule.' + field)}</span>
                          {mandatory ? (
                            <span
                              id={`${labelId}-fixed`}
                              className="block text-xs font-normal text-muted-foreground"
                            >
                              {word('mandatoryRequirement')}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {data.canEdit ? (
                  <StickyRecordEditorActions>
                    <Link
                      to={recordRoute}
                      params={overviewParams}
                      search={search}
                      className={buttonVariants({ variant: 'outline' })}
                    >
                      {confirmationText('cancel', locale)}
                    </Link>
                    <Button ref={reviewButton} type="submit" disabled={!changed}>
                      {tContractAuthoring('reviewActivationRules', locale)}
                    </Button>
                  </StickyRecordEditorActions>
                ) : null}
              </fieldset>
            </form>
          )}
        </>
      )}
      {action ? (
        <TeamActionDialog
          action={action}
          focusSummary
          finalFocus={() =>
            reviewButton.current?.matches(':enabled') ? reviewButton.current : heading.current
          }
          onClose={() => {
            setBusy(false);
            setAction(null);
          }}
          onDenied={scope.deny}
          onPendingChange={setBusy}
          onUnconfirmed={() => {
            setUnconfirmed(action);
            setRequiredRead(resource.nextReadAttempt());
          }}
          confirmationDisabled={!ready || !data?.canEdit}
          summary={
            <>
              {saved && (
                <section aria-labelledby="activation-rules-comparison" className="space-y-2">
                  <h3 id="activation-rules-comparison" className="text-sm font-medium">
                    {copy('rulesChanged')}
                  </h3>
                  <RecordChangeReview
                    copy={{ saved: copy('contextSaved'), proposed: copy('contextProposed') }}
                    rows={fields
                      .filter((field) => saved[field] !== action.body[field])
                      .map((field) => ({
                        label: word(requirementLabels[field]),
                        saved: copy(saved[field] ? 'ruleRequired' : 'ruleOptional'),
                        proposed: copy(action.body[field] ? 'ruleRequired' : 'ruleOptional'),
                      }))}
                  />
                </section>
              )}
              {requiredRead !== null && (
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || loading}
                    onClick={refresh}
                  >
                    {word('refresh')}
                  </Button>
                  {error && <p role="alert">{word('error')}</p>}
                </div>
              )}
            </>
          }
          onSuccess={async (result) => {
            if (
              !data ||
              !validRule(result) ||
              result.serviceType !== action.serviceType ||
              result.revision !== action.body.expectedRevision + 1 ||
              !fields.every((field) => result[field] === action.body[field])
            )
              throw new Error('Activation rule receipt mismatch');
            resource.accept({
              ...data,
              rules: data.rules.map((row) =>
                row.serviceType === result.serviceType ? result : row
              ),
            });
            setUnconfirmed(null);
            resource.retry();
            return confirmationText('recorded', locale);
          }}
        />
      ) : null}
    </section>
  );
}
