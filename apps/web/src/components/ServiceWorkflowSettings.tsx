import { CommandFeedback } from './CommandFeedback.js';
import { RecordListSkeleton } from './RecordListSkeleton.js';
import { SettingsValueSkeleton } from './CatalogueEditorFeedback.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import {
  LoadingStatus,
  Alert,
  Badge,
  Button,
  Input,
  Label,
  ListRefreshButton,
  NativeSelect,
} from '@barghsa/ui';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
import {
  DEFAULT_SERVICE_WORKFLOWS,
  SERVICE_WORKFLOW_KEYS,
  isServiceWorkflowView,
  isServiceWorkflowPolicy,
  serviceWorkflowBasis,
  type ServiceWorkflowKey,
  type ServiceWorkflowView,
  type ServiceWorkflowPolicy,
  type WorkflowAudience,
  type ServiceWorkflowTarget,
} from '@barghsa/shared/admin';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import {
  RecordEditorActions,
  recordEditorField,
  recordEditorGrid,
  recordEditorSurface,
} from './RecordEditorLayout.js';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot.js';
import { useCatalogueResource } from '../hooks/useCatalogueResource.js';
import { boundedCatalogueInteger } from '../lib/catalogue-form.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';
import { RecordChangeReview, type ChangeReviewRow } from './RecordChangeReview.js';
import type { CatalogueEditorProps } from '../hooks/useCatalogueEditor.js';

const path = '/api/admin/config/service-workflows';
const workflowGroups = [
  ['ticketWorkflows', ['ticket_urgent', 'ticket_high', 'ticket_normal', 'ticket_low']],
  [
    'requestWorkflows',
    ['verification', 'consultation', 'electricity_order', 'saving_order', 'solar_order'],
  ],
  ['contractWorkflows', ['electricity_contract', 'saving_contract', 'solar_contract']],
] as const satisfies readonly (readonly [string, readonly ServiceWorkflowKey[]])[];
type Revision = { id: string; version: number; value: ServiceWorkflowPolicy };
type RevisionPage = { items: Revision[]; nextBeforeVersion: number | null };
type WorkflowReview = { key: ServiceWorkflowKey; rows: ChangeReviewRow[] };
type WorkflowAction = TeamAction & {
  reviewedPolicy: ServiceWorkflowPolicy;
  review: WorkflowReview[];
};
const revisionVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
function isRevisionPage(value: unknown): value is RevisionPage {
  if (!value || typeof value !== 'object') return false;
  const page = value as RevisionPage;
  return (
    Array.isArray(page.items) &&
    page.items.length <= 20 &&
    (page.nextBeforeVersion === null || revisionVersion(page.nextBeforeVersion)) &&
    page.items.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(item.id) &&
        revisionVersion(item.version) &&
        isServiceWorkflowPolicy(item.value)
    )
  );
}
const basis = (v: ServiceWorkflowView) =>
  JSON.stringify([v.version, serviceWorkflowBasis(v.policy), v.roles, v.teams]);
type Duration = { value: string; unit: 'hours' | 'days' };
type Times = Record<ServiceWorkflowKey, { target: Duration; rule: Duration }>;
const maxHours = 8760;
const maxDays = maxHours / 24;
const duration = (hours: number): Duration =>
  hours % 24 === 0
    ? { value: String(hours / 24), unit: 'days' }
    : { value: String(hours), unit: 'hours' };
const times = (policy: ServiceWorkflowPolicy): Times =>
  Object.fromEntries(
    SERVICE_WORKFLOW_KEYS.map((key) => [
      key,
      {
        target: duration(policy[key]?.hours ?? 24),
        rule: duration(policy[key]?.escalation?.afterHours ?? 24),
      },
    ])
  ) as Times;
const parse = (d: Duration) => {
  const inDays = d.unit === 'days';
  const n = boundedCatalogueInteger(d.value, 1, inDays ? maxDays : maxHours);
  return n === null ? null : n * (inDays ? 24 : 1);
};
function workflowDraftBasis(policy: ServiceWorkflowPolicy, raw: Times, key: ServiceWorkflowKey) {
  const target = policy[key];
  const escalation = target?.escalation;
  const values = raw[key];
  return JSON.stringify([
    serviceWorkflowBasis(policy),
    target && (parse(values.target) ?? values.target),
    escalation && (parse(values.rule) ?? values.rule),
  ]);
}
export function ServiceWorkflowSettings({
  disabled = false,
  onBusyChange,
  onDenied,
  showComparison = false,
  heading,
  workflow,
}: CatalogueEditorProps & {
  showComparison?: boolean;
  heading?: ReactNode;
  workflow?: ServiceWorkflowKey;
}) {
  const locale = useLocale(),
    text = (key: string) => tServiceSettings(`workflow.${key}`, locale);
  const numbers = useNumberFormatting(locale);
  const [draft, setDraft] = useState<ServiceWorkflowPolicy>(
    structuredClone(DEFAULT_SERVICE_WORKFLOWS)
  );
  const [raw, setRaw] = useState<Times>(() => times(DEFAULT_SERVICE_WORKFLOWS));
  const savedDraftBasis = useRef<string | null>(null);
  const [pausedTargets, setPausedTargets] = useState<
    Partial<Record<ServiceWorkflowKey, ServiceWorkflowTarget>>
  >({});
  const [pausedRules, setPausedRules] = useState<
    Partial<Record<ServiceWorkflowKey, NonNullable<ServiceWorkflowTarget['escalation']>>>
  >({});
  const [localSelection, setSelected] = useState<ServiceWorkflowKey>('ticket_urgent');
  const selected = workflow ?? localSelection;
  const overview = !!heading && !workflow;
  const SectionHeading = workflow ? 'h2' : 'h3';
  const [action, setAction] = useState<WorkflowAction | null>(null),
    [pending, setPending] = useState(false);
  const [reviewAttempted, setReviewAttempted] = useState(false),
    [saved, setSaved] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCursor, setHistoryCursor] = useState<{ version: number; before: number } | null>(
    null
  );
  const epoch = useRef(0),
    captured = useRef(0),
    actionRef = useRef(action),
    refreshRef = useRef<HTMLButtonElement>(null);
  actionRef.current = action;
  const withdraw = useCallback(() => {
    epoch.current++;
    setAction(null);
    setPending(false);
  }, []);
  const reset = useCallback(
    (v: ServiceWorkflowView | null) => {
      const policy = v?.policy ?? structuredClone(DEFAULT_SERVICE_WORKFLOWS);
      const values = times(policy);
      savedDraftBasis.current = v && workflow ? workflowDraftBasis(policy, values, workflow) : null;
      setDraft(policy);
      setRaw(values);
      setPausedTargets({});
      setPausedRules({});
      setReviewAttempted(false);
      setSaved(false);
    },
    [workflow]
  );
  const state = useSettingsSnapshot(path, isServiceWorkflowView, basis, reset, withdraw, onDenied);
  const version = state.current?.version ?? 0;
  const before =
    historyCursor && historyCursor.version === version ? historyCursor.before : version;
  const history = useCatalogueResource(
    { ...state.scope, deny: state.denyCommand },
    historyOpen && before > 1 ? `${path}/history?beforeVersion=${before}` : null,
    isRevisionPage
  );
  const busy = pending || !!action,
    blocked = disabled || !state.ready || state.changed || state.uncertain;
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  function edit(target: ServiceWorkflowTarget | null) {
    setDraft({ ...draft, [selected]: target });
    setSaved(false);
  }
  function proposal():
    | { policy: ServiceWorkflowPolicy; key?: never; field?: never }
    | { policy: null; key: ServiceWorkflowKey; field: string } {
    const p = structuredClone(draft);
    const invalid = (key: ServiceWorkflowKey, field: string) => ({ policy: null, key, field });
    const known = (a: WorkflowAudience) =>
      a.kind === 'any' ||
      a.kind === 'admins' ||
      (a.kind === 'role' ? state.current?.roles : state.current?.teams)?.some((o) => o.id === a.id);
    for (const key of SERVICE_WORKFLOW_KEYS) {
      const target = p[key];
      if (!target) continue;
      const hours = parse(raw[key].target);
      if (hours === null) return invalid(key, `workflow-hours-${key}`);
      target.hours = hours;
      const rule = target.escalation;
      if (rule) {
        if (!known(rule.from)) return invalid(key, 'workflow-from-reference');
        if (!known(rule.to)) return invalid(key, 'workflow-to-reference');
        const delay = parse(raw[key].rule);
        if (delay === null) return invalid(key, `workflow-timeout-${key}`);
        rule.afterHours = delay;
      } else if (target.notification === 'escalation') {
        return invalid(key, 'workflow-notification');
      }
      if (!isServiceWorkflowPolicy({ ...DEFAULT_SERVICE_WORKFLOWS, [key]: target }))
        return invalid(key, 'workflow-error');
    }
    return isServiceWorkflowPolicy(p) ? { policy: p } : invalid(selected, 'workflow-error');
  }
  function prepare() {
    if (blocked || busy || !state.current) return;
    const { policy, key, field } = proposal();
    if (!policy) {
      setReviewAttempted(true);
      if (!workflow) setSelected(key);
      const focusId = workflow && workflow !== key ? 'workflow-error' : field;
      requestAnimationFrame(() => document.getElementById(focusId)?.focus());
      return;
    }
    captured.current = epoch.current;
    setSaved(false);
    setReviewAttempted(false);
    setAction({
      path,
      method: 'PUT',
      requiresPassword: true,
      title: text('reviewChanges'),
      description: text('confirm'),
      body: { policy, expectedVersion: state.current.version },
      reviewedPolicy: policy,
      review: reviewPolicy(state.current.policy, policy),
      forbiddenMessage: text('forbidden'),
      conflictMessage: text('changed'),
    });
  }
  function prepareRestore(revision: Revision) {
    if (
      blocked ||
      busy ||
      !state.current ||
      history.loading ||
      history.error ||
      revision.version >= before
    )
      return;
    captured.current = epoch.current;
    setSaved(false);
    setReviewAttempted(false);
    setAction({
      path: `${path}/restore`,
      method: 'POST',
      requiresPassword: true,
      title: text('restoreVersion').replace('{version}', String(revision.version)),
      description: text('restoreConfirm'),
      body: { sourceId: revision.id, expectedVersion: state.current.version },
      reviewedPolicy: revision.value,
      review: reviewPolicy(state.current.policy, revision.value),
      forbiddenMessage: text('forbidden'),
      conflictMessage: text('changed'),
    });
  }
  const target = draft[selected],
    rule = target?.escalation;
  const targetHelp = !target
    ? pausedTargets[selected]
      ? 'resumeTargetDraft'
      : workflow && 'enableTargetHelp'
    : null;
  const rulePaused = !rule && !!pausedRules[selected];
  const notificationNeedsRule = target?.notification === 'escalation' && !rule;
  const reviewedDraft = !overview && state.current ? proposal() : null;
  const issue = reviewAttempted && reviewedDraft && !reviewedDraft.policy ? reviewedDraft : null;
  const invalidWorkflow = issue && workflow && issue.key !== workflow ? issue.key : undefined;
  const invalidField = issue?.key === selected ? issue.field : undefined;
  const invalidNotification = invalidField === 'workflow-notification';
  const targetHours = target && rule ? parse(raw[selected].target) : null;
  const escalationHours = rule ? parse(raw[selected].rule) : null;
  function formatTiming(hours: number) {
    const display = duration(hours);
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: display.unit === 'days' ? 'day' : 'hour',
      unitDisplay: 'long',
      numberingSystem:
        numbers.numberStyle === 'locale'
          ? undefined
          : numbers.numberStyle === 'western'
            ? 'latn'
            : 'arabext',
    }).format(Number(display.value));
  }
  const notificationTiming =
    target && rule && targetHours !== null && escalationHours !== null
      ? {
          first:
            target.notification === 'escalation'
              ? text('firstAtEscalation')
              : text('firstAtBreach').replace('{duration}', formatTiming(targetHours)),
          // The priority clock and the target must both be due before the worker can escalate.
          earliest:
            rule.condition === 'ticket_priority'
              ? text('priorityEscalationTiming').replace(
                  '{duration}',
                  formatTiming(Math.max(targetHours, escalationHours))
                )
              : text('breachEscalationTiming').replace('{duration}', formatTiming(escalationHours)),
        }
      : null;
  function toggleTarget(enabled: boolean) {
    if (enabled) {
      edit(
        pausedTargets[selected] ?? {
          hours: 24,
          notification: 'breach',
          email: false,
          escalation: null,
        }
      );
    } else if (target) {
      setPausedTargets((current) => ({ ...current, [selected]: target }));
      edit(null);
    }
  }
  function toggleRule(enabled: boolean) {
    if (!target) return;
    if (enabled) {
      edit({
        ...target,
        escalation: pausedRules[selected] ?? {
          condition: 'sla_breached',
          from: { kind: 'any', id: null },
          to: { kind: 'admins', id: null },
          afterHours: 24,
          email: false,
        },
      });
    } else if (rule) {
      setPausedRules((current) => ({ ...current, [selected]: rule }));
      edit({ ...target, escalation: null });
    }
  }
  function timeInput(part: 'target' | 'rule', label: string) {
    const id = part === 'target' ? `workflow-hours-${selected}` : `workflow-timeout-${selected}`;
    const value = raw[selected][part];
    const inDays = value.unit === 'days';
    const invalidDuration = invalidField === id;
    const change = (next: Duration) => {
      setRaw({ ...raw, [selected]: { ...raw[selected], [part]: next } });
      setSaved(false);
    };
    return (
      <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
        <div className={`${recordEditorField} w-28`}>
          <Label htmlFor={id}>{text(label)}</Label>
          <Input
            id={id}
            dir="ltr"
            inputMode="numeric"
            aria-required="true"
            value={value.value}
            aria-invalid={invalidDuration || undefined}
            aria-describedby={invalidDuration ? `${id}-error` : undefined}
            onChange={(e) => change({ ...value, value: e.target.value })}
          />
        </div>
        <div className={recordEditorField}>
          <Label htmlFor={`${id}-unit`}>
            {text('unit')}
            <span className="sr-only"> · {text(label)}</span>
          </Label>
          <NativeSelect
            id={`${id}-unit`}
            aria-required="true"
            className="w-full"
            value={value.unit}
            onChange={(e) => change({ ...value, unit: e.target.value as Duration['unit'] })}
          >
            <option value="hours">{text('hours')}</option>
            <option value="days">{text('days')}</option>
          </NativeSelect>
        </div>
        {invalidDuration && (
          <p id={`${id}-error`} className="basis-full text-sm text-destructive">
            {text(inDays ? 'durationDays' : 'durationHours')
              .replace('{min}', numbers.number(1))
              .replace('{max}', numbers.number(inDays ? maxDays : maxHours))}
          </p>
        )}
      </div>
    );
  }
  function audienceInput(side: 'from' | 'to') {
    if (!target || !rule) return null;
    const a = rule[side];
    const role = a.kind === 'role';
    const options = role ? state.current?.roles : a.kind === 'team' ? state.current?.teams : null;
    const nameCounts = new Map<string, number>();
    for (const { name } of options ?? []) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    const referenceId = `workflow-${side}-reference`;
    const invalidReference = invalidField === referenceId;
    const update = (audience: WorkflowAudience) =>
      edit({ ...target, escalation: { ...rule, [side]: audience } });
    return (
      <fieldset className="min-w-0 space-y-2">
        <legend>{text(side)}</legend>
        <Label className="sr-only" htmlFor={`workflow-${side}`}>
          {text(side)}
        </Label>
        <NativeSelect
          id={`workflow-${side}`}
          aria-required="true"
          className="w-full"
          value={a.kind}
          onChange={(e) => {
            const kind = e.target.value as WorkflowAudience['kind'];
            update(kind === 'any' || kind === 'admins' ? { kind, id: null } : { kind, id: '' });
          }}
        >
          <option value={side === 'from' ? 'any' : 'admins'}>
            {text(side === 'from' ? 'any' : 'admins')}
          </option>
          <option value="role">{text('role')}</option>
          <option value="team">{text('team')}</option>
        </NativeSelect>
        {(a.kind === 'role' || a.kind === 'team') && (
          <>
            <Label className="sr-only" htmlFor={referenceId}>
              {text(side)} · {text(a.kind)}
            </Label>
            <CatalogueChoicePicker
              key={a.kind}
              id={referenceId}
              locale={locale}
              selected={a.id ?? ''}
              disabled={blocked || busy}
              options={(options ?? []).map(({ id, name }) => ({
                id,
                title: name,
                searchText: id,
                ...((nameCounts.get(name) ?? 0) > 1 && { description: id }),
              }))}
              labels={{
                search: text(role ? 'searchRoles' : 'searchTeams'),
                noMatches: text(role ? 'noMatchingRoles' : 'noMatchingTeams'),
                empty: text(role ? 'noRoles' : 'noTeams'),
                unavailable: text('unavailableAudience'),
              }}
              aria-invalid={invalidReference || undefined}
              aria-describedby={invalidReference ? `${referenceId}-error` : undefined}
              onChange={(id) => update({ ...a, id })}
            />
            {invalidReference && (
              <p id={`${referenceId}-error`} className="text-sm text-destructive">
                {text(role ? 'chooseAvailableRole' : 'chooseAvailableTeam')}
              </p>
            )}
          </>
        )}
      </fieldset>
    );
  }
  function audienceName(a: WorkflowAudience) {
    if (a.kind === 'any' || a.kind === 'admins') return text(a.kind);
    const options = (a.kind === 'role' ? state.current?.roles : state.current?.teams) ?? [];
    const entry = options.find((o) => o.id === a.id);
    const name = entry?.name ?? text('unavailableAudience');
    const qualifier =
      !entry || options.some((o) => o.id !== a.id && o.name === name) ? ` (${a.id})` : '';
    return `${text(a.kind)} · ${name}${qualifier}`;
  }
  function reviewRows(
    previous: ServiceWorkflowTarget | null,
    proposed: ServiceWorkflowTarget | null
  ) {
    const rows: ChangeReviewRow[] = [];
    const add = (key: string, after: string, before?: string, hint?: string) => {
      if (after !== before)
        rows.push({
          label: text(key),
          proposed: after,
          ...(before !== undefined && { saved: before }),
          ...(hint && { hint }),
        });
    };
    const value = (enabled: boolean) => text(enabled ? 'activeValue' : 'disabled');
    const hours = (amount: number) => `${numbers.number(amount)} ${text('hours')}`;
    add('targetState', value(!!proposed), value(!!previous), proposed ? undefined : text('legacy'));
    if (!proposed) return rows;

    add('threshold', hours(proposed.hours), previous ? hours(previous.hours) : undefined);
    add(
      'notification',
      text(proposed.notification),
      previous ? text(previous.notification) : undefined
    );
    add('targetEmail', value(proposed.email), previous ? value(previous.email) : undefined);
    const escalation = proposed.escalation;
    const savedEscalation = previous?.escalation;
    add('escalationSettings', value(!!escalation), value(!!savedEscalation));
    if (escalation) {
      add(
        'condition',
        text(escalation.condition),
        savedEscalation ? text(savedEscalation.condition) : undefined
      );
      add(
        'timeout',
        hours(escalation.afterHours),
        savedEscalation ? hours(savedEscalation.afterHours) : undefined
      );
      add(
        'from',
        audienceName(escalation.from),
        savedEscalation ? audienceName(savedEscalation.from) : undefined
      );
      add(
        'to',
        audienceName(escalation.to),
        savedEscalation ? audienceName(savedEscalation.to) : undefined
      );
      add(
        'escalationEmail',
        value(escalation.email),
        savedEscalation ? value(savedEscalation.email) : undefined
      );
    }
    return rows;
  }
  function reviewPolicy(previous: ServiceWorkflowPolicy, proposed: ServiceWorkflowPolicy) {
    return SERVICE_WORKFLOW_KEYS.flatMap((key) => {
      const rows = reviewRows(previous[key], proposed[key]);
      return rows.length ? [{ key, rows }] : [];
    });
  }
  const savedPolicy = state.current?.policy;
  const proposalPolicy = reviewedDraft?.policy;
  const reviewCopy = {
    saved: tWorkspace('admin.settings.current', locale),
    proposed: tWorkspace('admin.settings.draft', locale),
  };
  const selectedChanges =
    savedPolicy && proposalPolicy
      ? reviewRows(savedPolicy[selected], proposalPolicy[selected])
      : [];
  const hasChanges = !!(
    proposalPolicy &&
    state.current &&
    serviceWorkflowBasis(proposalPolicy) !== serviceWorkflowBasis(state.current.policy)
  );
  const draftDirty =
    !!workflow &&
    savedDraftBasis.current !== null &&
    workflowDraftBasis(draft, raw, workflow) !== savedDraftBasis.current;
  return (
    <section className="space-y-4" aria-label={text('title')} dir={locale === 'fa' ? 'rtl' : 'ltr'}>
      {heading && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => draftDirty}
          saving={() => busy || state.uncertain}
        />
      )}
      <header className="flex min-w-0 items-end justify-between gap-3">
        {heading ?? (
          <div className="min-w-0 space-y-1">
            <h2 className="text-lg font-semibold">{text('title')}</h2>
            <p className="text-sm text-muted-foreground">{text('note')}</p>
          </div>
        )}
        <ListRefreshButton
          ref={refreshRef}
          label={text('refresh')}
          onClick={state.refresh}
          disabled={busy}
          refreshing={state.resource.loading}
        />
      </header>
      {overview && (
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{text('overviewHelp')}</p>
          <details className="text-sm text-muted-foreground">
            <summary className="w-fit cursor-pointer text-primary">{text('policyHelp')}</summary>
            <p className="mt-1">{text('note')}</p>
          </details>
        </div>
      )}
      {showComparison && !workflow && state.current && (
        <Badge variant="secondary">
          {text('savedVersion').replace('{version}', numbers.number(version))}
        </Badge>
      )}
      {state.resource.loading &&
        (state.current ? (
          <LoadingStatus>{text('loading')}</LoadingStatus>
        ) : overview ? (
          <RecordListSkeleton label={text('loading')} view="card" headings={[]} />
        ) : (
          <SettingsValueSkeleton label={text('loading')} count={2} />
        ))}
      {state.resource.error && <Alert variant="destructive">{text('error')}</Alert>}
      {state.scope.denied && <Alert variant="destructive">{text('forbidden')}</Alert>}
      <CommandFeedback message={saved ? text('saved') : null} />
      {(state.changed || state.uncertain) && (
        <Alert variant="destructive">
          <p>{text(state.uncertain ? 'unverified' : 'changed')}</p>
          {overview && (
            <Button
              type="button"
              variant="outline"
              className="mt-2 w-fit"
              onClick={state.resetSaved}
              disabled={busy || !state.ready || (state.uncertain && !state.recovered)}
            >
              {text('reset')}
            </Button>
          )}
        </Alert>
      )}
      {overview && savedPolicy && !state.scope.denied && (
        <div className="space-y-3">
          {workflowGroups.map(([title, keys]) => (
            <section
              key={title}
              className="rounded-xl border bg-card"
              aria-labelledby={`workflow-${title}`}
            >
              <h2
                id={`workflow-${title}`}
                className="border-b px-4 py-2.5 text-sm font-semibold sm:px-5"
              >
                {text(title)}
              </h2>
              <ul className="grid divide-y md:grid-cols-2 md:divide-y-0">
                {keys.map((key) => {
                  const entry = savedPolicy[key];
                  const limit = entry && duration(entry.hours);
                  return (
                    <li key={key} className="min-w-0 md:border-b md:odd:border-e">
                      <Link
                        to="/admin/service-targets/$section/{-$workflow}"
                        params={{ section: 'workflows', workflow: key }}
                        disabled={busy || state.uncertain}
                        className="touch-action flex min-h-12 min-w-0 items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/45 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-5"
                      >
                        <span className="min-w-0 flex-1 font-medium">{text(key)}</span>
                        <span
                          className={
                            limit
                              ? 'shrink-0 rounded-md bg-muted px-2 py-1 text-xs font-semibold tabular-nums'
                              : 'shrink-0 text-xs text-muted-foreground'
                          }
                        >
                          {limit
                            ? numbers.number(Number(limit.value)) + ' ' + text(limit.unit)
                            : text('noCustomTarget')}
                        </span>
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                          aria-hidden="true"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {!overview && state.current && !state.scope.denied && (
        <form
          noValidate
          className={recordEditorSurface}
          aria-label={text('title')}
          onSubmit={(e) => {
            e.preventDefault();
            prepare();
          }}
        >
          {(invalidWorkflow || invalidField === 'workflow-error') && (
            <Alert id="workflow-error" tabIndex={-1} variant="destructive" className="m-4">
              {invalidWorkflow ? (
                <Link
                  to="/admin/service-targets/$section/{-$workflow}"
                  params={{ section: 'workflows', workflow: invalidWorkflow }}
                  className="underline underline-offset-4"
                >
                  {text('checkOtherWorkflow').replace('{workflow}', text(invalidWorkflow))}
                </Link>
              ) : (
                text('invalid')
              )}
            </Alert>
          )}
          <fieldset className="m-0 min-w-0 border-0 p-0" disabled={blocked || busy}>
            <div className="space-y-2 px-4 py-3 sm:px-6">
              {!workflow && (
                <div className={recordEditorField}>
                  <Label htmlFor="workflow-select">{text('select')}</Label>
                  <NativeSelect
                    id="workflow-select"
                    className="w-full"
                    value={selected}
                    onChange={(e) => setSelected(e.target.value as ServiceWorkflowKey)}
                  >
                    {SERVICE_WORKFLOW_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {text(key)}
                        {draft[key] ? '' : ' · ' + text('disabled')}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!!target}
                  aria-describedby={targetHelp ? 'workflow-target-help' : undefined}
                  onChange={(e) => toggleTarget(e.target.checked)}
                />
                {text('enabled')}
              </label>
              {targetHelp && (
                <p id="workflow-target-help" className="text-sm text-muted-foreground">
                  {text(targetHelp)}
                </p>
              )}
              {workflow?.startsWith('ticket_') && (
                <p className="text-sm text-muted-foreground">{text('ticketTargetHelp')}</p>
              )}
            </div>
            {target && (
              <>
                <section
                  aria-labelledby="workflow-response-heading"
                  className="space-y-2 border-t px-4 py-3 sm:px-6"
                >
                  <SectionHeading id="workflow-response-heading" className="font-semibold">
                    {text('responseSettings')}
                  </SectionHeading>
                  <div className={recordEditorGrid}>
                    {timeInput('target', 'threshold')}
                    <div className={recordEditorField}>
                      <Label htmlFor="workflow-notification">{text('notification')}</Label>
                      <NativeSelect
                        id="workflow-notification"
                        aria-required="true"
                        aria-invalid={invalidNotification || undefined}
                        aria-describedby={
                          notificationNeedsRule ? 'workflow-notification-help' : undefined
                        }
                        className="w-full"
                        value={target.notification}
                        onChange={(e) =>
                          edit({
                            ...target,
                            notification: e.target.value as ServiceWorkflowTarget['notification'],
                          })
                        }
                      >
                        <option value="breach">{text('breach')}</option>
                        <option value="escalation">{text('escalation')}</option>
                      </NativeSelect>
                      {notificationNeedsRule && (
                        <p
                          id="workflow-notification-help"
                          className={
                            invalidNotification
                              ? 'text-sm text-destructive'
                              : 'text-sm text-muted-foreground'
                          }
                        >
                          {text('notificationNeedsRule')}
                        </p>
                      )}
                    </div>
                  </div>
                  <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={target.email}
                      onChange={(e) => edit({ ...target, email: e.target.checked })}
                    />
                    {text('email')}
                  </label>
                </section>
                <section
                  aria-labelledby="workflow-escalation-heading"
                  className="space-y-2 border-t px-4 py-3 sm:px-6"
                >
                  <SectionHeading id="workflow-escalation-heading" className="font-semibold">
                    {text('escalationSettings')}
                  </SectionHeading>
                  <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!rule}
                      aria-describedby={rulePaused ? 'workflow-rule-help' : undefined}
                      onChange={(e) => toggleRule(e.target.checked)}
                    />
                    {text('rule')}
                  </label>
                  {rulePaused && (
                    <p id="workflow-rule-help" className="text-sm text-muted-foreground">
                      {text('resumeRuleDraft')}
                    </p>
                  )}
                  {rule && (
                    <div className="space-y-3 rounded-lg bg-muted/40 p-3">
                      <div className={`${recordEditorField} max-w-md`}>
                        <Label htmlFor="workflow-condition">{text('condition')}</Label>
                        <NativeSelect
                          id="workflow-condition"
                          aria-required="true"
                          className="w-full"
                          value={rule.condition}
                          onChange={(e) =>
                            edit({
                              ...target,
                              escalation: {
                                ...rule,
                                condition: e.target.value as typeof rule.condition,
                              },
                            })
                          }
                        >
                          <option value="sla_breached">{text('sla_breached')}</option>
                          {selected.startsWith('ticket_') && (
                            <option value="ticket_priority">{text('ticket_priority')}</option>
                          )}
                        </NativeSelect>
                      </div>
                      <div className={recordEditorGrid}>
                        {audienceInput('from')}
                        {audienceInput('to')}
                      </div>
                      {timeInput('rule', 'timeout')}
                      <label className="touch-label flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={rule.email}
                          onChange={(e) =>
                            edit({ ...target, escalation: { ...rule, email: e.target.checked } })
                          }
                        />
                        {text('email')}
                      </label>
                    </div>
                  )}
                  {notificationTiming && (
                    <section
                      aria-label={text('notificationTiming')}
                      className="min-w-0 space-y-1.5 rounded-lg border bg-muted/25 px-3 py-2.5 text-sm"
                    >
                      <p className="font-semibold">{text('notificationTiming')}</p>
                      <dl aria-live="polite" className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                        <div className="min-w-0">
                          <dt className="text-xs text-muted-foreground">{text('notification')}</dt>
                          <dd>{notificationTiming.first}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-xs text-muted-foreground">
                            {text('earliestEscalation')}
                          </dt>
                          <dd>{notificationTiming.earliest}</dd>
                        </div>
                      </dl>
                    </section>
                  )}
                  {workflow ? (
                    rule && (
                      <details className="text-sm text-muted-foreground">
                        <summary className="w-fit cursor-pointer text-primary">
                          {text('timingHelp')}
                        </summary>
                        <p className="mt-2">{text('timing')}</p>
                      </details>
                    )
                  ) : (
                    <p className="text-sm text-muted-foreground">{text('timing')}</p>
                  )}
                </section>
              </>
            )}
          </fieldset>
          {showComparison && (!workflow || hasChanges) && (
            <section
              aria-labelledby="workflow-preview-heading"
              className="space-y-2 border-t px-4 py-3 sm:px-6"
            >
              <SectionHeading id="workflow-preview-heading" className="font-semibold">
                {text('reviewCurrent')}
              </SectionHeading>
              {selectedChanges.length ? (
                <RecordChangeReview rows={selectedChanges} copy={reviewCopy} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  {text(proposalPolicy ? 'noChanges' : 'reviewPending')}
                </p>
              )}
            </section>
          )}
          <RecordEditorActions>
            {(!workflow || draftDirty || issue || state.changed || state.uncertain) && (
              <Button
                type="button"
                variant="outline"
                onClick={state.resetSaved}
                disabled={busy || !state.ready || (state.uncertain && !state.recovered)}
              >
                {text('reset')}
              </Button>
            )}
            <Button type="submit" disabled={blocked || busy || (!!proposalPolicy && !hasChanges)}>
              {text(workflow ? 'reviewChanges' : 'save')}
            </Button>
          </RecordEditorActions>
        </form>
      )}
      {!workflow && state.current && version > 1 && !state.scope.denied && (
        <section className="space-y-3" aria-label={text('history')}>
          <Button
            type="button"
            variant="outline"
            aria-expanded={historyOpen}
            disabled={busy}
            onClick={() => {
              setHistoryCursor(null);
              setHistoryOpen(!historyOpen);
            }}
          >
            {text('history')}
          </Button>
          {historyOpen && (
            <>
              {history.loading && (
                <RecordListSkeleton label={text('loading')} view="card" headings={[]} />
              )}
              {history.error && (
                <Alert variant="destructive">
                  {text('historyError')}{' '}
                  <Button type="button" variant="outline" onClick={history.retry}>
                    {text('refresh')}
                  </Button>
                </Alert>
              )}
              {history.data && !history.loading && !history.error && (
                <>
                  {history.data.items.length === 0 && <p>{text('historyEmpty')}</p>}
                  <ul className="flex flex-wrap gap-2">
                    {history.data.items
                      .filter((revision) => revision.version < before)
                      .map((revision) => (
                        <li key={revision.id}>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={blocked || busy}
                            onClick={() => prepareRestore(revision)}
                          >
                            {text('restoreVersion').replace('{version}', String(revision.version))}
                          </Button>
                        </li>
                      ))}
                  </ul>
                  {history.data.nextBeforeVersion !== null &&
                    history.data.nextBeforeVersion < before && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          const cursor = history.data?.nextBeforeVersion;
                          if (cursor) setHistoryCursor({ version, before: cursor });
                        }}
                      >
                        {text('historyOlder')}
                      </Button>
                    )}
                </>
              )}
            </>
          )}
        </section>
      )}
      {action && (
        <TeamActionDialog
          action={action}
          focusSummary
          toastErrors={!heading}
          finalFocus={refreshRef}
          confirmationDisabled={blocked || state.uncertain}
          onClose={withdraw}
          onPendingChange={setPending}
          onDenied={state.denyCommand}
          onUnconfirmed={state.unconfirmed}
          summary={
            action.review.length ? (
              <div className="space-y-4">
                {action.review.map(({ key, rows }) => (
                  <section key={key} className="min-w-0 space-y-2">
                    <h3 className="text-sm font-semibold">{text(key)}</h3>
                    <RecordChangeReview rows={rows} copy={reviewCopy} />
                  </section>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{text('noChanges')}</p>
            )
          }
          onSuccess={async (result) => {
            if (captured.current !== epoch.current || actionRef.current !== action) return;
            if (
              !isServiceWorkflowView(result) ||
              !state.current ||
              result.version !== state.current.version + 1 ||
              serviceWorkflowBasis(result.policy) !== serviceWorkflowBasis(action.reviewedPolicy)
            ) {
              state.unconfirmed();
              throw new Error('Unconfirmed workflow policy');
            }
            if (state.accept(result)) {
              setAction(null);
              setSaved(true);
            }
          }}
        />
      )}
      {!heading && <p className="text-sm text-muted-foreground">{text('legacy')}</p>}
    </section>
  );
}
