import { Button, Label, NativeSelect } from '@barghsa/ui';
import { ArrowDown, ArrowUp, Undo2, X } from 'lucide-react';
import { useRef } from 'react';
import {
  STAFF_ASSIGNMENT_MAX_FALLBACKS,
  STAFF_ASSIGNMENT_STRATEGIES,
  type StaffAssignmentChoice,
  type StaffAssignmentRule,
  type StaffAssignmentStrategy,
} from '@barghsa/shared/admin';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { recordEditorField, recordEditorGrid } from './RecordEditorLayout.js';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';

const manualAssignment = 'manual';

export function AssignmentFallbackEditor({
  workType,
  rule,
  previousAutomaticRule,
  teams,
  teamsReady,
  label,
  onChange,
  feedback,
  locale,
  disabled,
  primaryField,
  number,
}: {
  workType: string;
  rule: StaffAssignmentRule;
  previousAutomaticRule?: StaffAssignmentRule | undefined;
  teams: Array<{ id: string; name: string; isActive: boolean }>;
  teamsReady: boolean;
  label: (key: string) => string;
  onChange: (rule: StaffAssignmentRule) => void;
  feedback?: { 'aria-invalid': boolean | undefined; 'aria-describedby': string };
  locale: 'en' | 'fa';
  disabled: boolean;
  primaryField: WizardFieldBinding;
  number: (value: number) => string;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const choices: StaffAssignmentChoice[] = rule.teamId
    ? [{ teamId: rule.teamId, strategy: rule.strategy }, ...(rule.fallbacks ?? [])]
    : [];
  const replace = (next: StaffAssignmentChoice[]) => {
    const first = next[0];
    if (!first) return;
    onChange({ ...first, ...(next.length > 1 ? { fallbacks: next.slice(1) } : {}) });
  };
  const move = (index: number, offset: number) => {
    const next = [...choices];
    const target = index + offset;
    if (!next[index] || !next[target]) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    replace(next);
  };
  const activeTeams = teams
    .filter((team) => team.isActive)
    .map((team) => ({ id: team.id, title: team.name }));
  const restorableRule =
    previousAutomaticRule?.teamId &&
    [previousAutomaticRule, ...(previousAutomaticRule.fallbacks ?? [])].every((choice) =>
      activeTeams.some((team) => team.id === choice.teamId)
    )
      ? previousAutomaticRule
      : undefined;
  const availableTeams = (position: number) =>
    activeTeams.filter(
      (team) => !choices.some((choice, index) => index !== position && choice.teamId === team.id)
    );
  function unavailableTeam(teamId: string | null) {
    if (!teamsReady || !teamId || activeTeams.some((team) => team.id === teamId)) return null;
    const team = teams.find((team) => team.id === teamId);
    return {
      id: teamId,
      title: team?.name ?? label('unavailableTeam'),
      description: label(team ? 'savedTeamInactive' : 'savedTeamMissing'),
      disabled: true,
    };
  }
  const available = availableTeams(choices.length);
  const canAdd = available.length > 0 && choices.length <= STAFF_ASSIGNMENT_MAX_FALLBACKS;
  const addId = `add-fallback-team-${workType}`;
  const primaryId = `team-${workType}`;
  const primaryUnavailable = unavailableTeam(rule.teamId);
  const primaryRepairId = `${primaryId}-repair`;
  const manualHelpId = `manual-assignment-${workType}-help`;
  const teamLabels = {
    search: label('searchTeams'),
    noMatches: label('noMatchingTeams'),
    empty: label('fallbackUnavailable'),
    unavailable: label('unavailableTeam'),
  };
  return (
    <div ref={editor} className="min-w-0 space-y-3">
      <div className="min-w-0 space-y-1.5">
        {rule.teamId && (
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-foreground">
              {label('primary')}
            </span>
            {choices.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`${label('moveDown')} ${number(1)}`}
                title={label('moveDown')}
                onClick={() => move(0, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
        <div className={recordEditorGrid}>
          <div
            className={recordEditorField}
            data-assignment-repair={primaryUnavailable ? '' : undefined}
          >
            <Label htmlFor={primaryId}>{label('team')}</Label>
            <CatalogueChoicePicker
              {...feedback}
              aria-invalid={Boolean(primaryUnavailable) || feedback?.['aria-invalid']}
              aria-describedby={
                [
                  primaryUnavailable && primaryRepairId,
                  feedback?.['aria-describedby'],
                  !rule.teamId && manualHelpId,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              id={primaryId}
              field={primaryField}
              locale={locale}
              options={[
                ...(primaryUnavailable ? [primaryUnavailable] : []),
                { id: manualAssignment, title: label('manual') },
                ...availableTeams(0),
              ]}
              selected={rule.teamId ?? manualAssignment}
              disabled={disabled}
              labels={teamLabels}
              onChange={(id) => {
                const teamId = id === manualAssignment ? null : id;
                if (teamId === rule.teamId) return;
                if (restorableRule && teamId === restorableRule.teamId) {
                  onChange(restorableRule);
                  return;
                }
                onChange(teamId ? { ...rule, teamId } : { teamId, strategy: rule.strategy });
              }}
            />
            {primaryUnavailable && (
              <p id={primaryRepairId} className="text-xs text-destructive">
                {primaryUnavailable.description} {label('replacePrimary')}
              </p>
            )}
          </div>
          {rule.teamId && (
            <div className={recordEditorField}>
              <Label htmlFor={`strategy-${workType}`}>{label('strategy')}</Label>
              <NativeSelect
                {...feedback}
                id={`strategy-${workType}`}
                className="w-full"
                value={rule.strategy}
                onChange={(event) =>
                  onChange({ ...rule, strategy: event.target.value as StaffAssignmentStrategy })
                }
              >
                {STAFF_ASSIGNMENT_STRATEGIES.map((strategy) => (
                  <option key={strategy} value={strategy}>
                    {label(strategy)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
      </div>
      {!rule.teamId && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg bg-muted/35 px-3 py-2">
          <p id={manualHelpId} className="min-w-0 text-xs text-muted-foreground">
            {label('manualAssignmentHelp')}
          </p>
          {restorableRule && (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="px-0"
              disabled={disabled}
              onClick={() => {
                onChange(restorableRule);
                editor.current?.querySelector<HTMLElement>(`#${primaryId}`)?.focus();
              }}
            >
              <Undo2 aria-hidden="true" className="rtl:-scale-x-100" />
              {label('restoreAutomatic')}
            </Button>
          )}
        </div>
      )}
      {choices.slice(1).map((choice, index) => {
        const position = index + 1;
        const rank = position + 1;
        const rankLabel = number(rank);
        const teamId = `fallback-team-${workType}-${rank}`;
        const strategyId = `fallback-strategy-${workType}-${rank}`;
        const unavailable = unavailableTeam(choice.teamId);
        const repairId = `${teamId}-repair`;
        return (
          <fieldset
            key={rank}
            className="grid min-w-0 items-start gap-2 rounded-lg border bg-muted/25 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
          >
            <legend className="px-1 text-xs font-medium text-muted-foreground">
              {label('priority')} {rankLabel}
            </legend>
            <div
              className="min-w-0 space-y-1"
              data-assignment-repair={unavailable ? '' : undefined}
            >
              <Label htmlFor={teamId}>
                {label('team')} {rankLabel}
              </Label>
              <CatalogueChoicePicker
                {...feedback}
                id={teamId}
                locale={locale}
                aria-invalid={Boolean(unavailable) || feedback?.['aria-invalid']}
                aria-describedby={
                  [unavailable && repairId, feedback?.['aria-describedby']]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                options={[...(unavailable ? [unavailable] : []), ...availableTeams(position)]}
                selected={choice.teamId}
                disabled={disabled}
                labels={teamLabels}
                onChange={(id) => {
                  if (id === choice.teamId) return;
                  replace(
                    choices.map((item, i) => (i === position ? { ...item, teamId: id } : item))
                  );
                }}
              />
              {unavailable && (
                <p id={repairId} className="text-xs text-destructive">
                  {unavailable.description} {label('replaceFallback')}
                </p>
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor={strategyId}>
                {label('strategy')} {rankLabel}
              </Label>
              <NativeSelect
                {...feedback}
                id={strategyId}
                className="w-full"
                value={choice.strategy}
                onChange={(event) =>
                  replace(
                    choices.map((item, i) =>
                      i === position
                        ? { ...item, strategy: event.target.value as StaffAssignmentStrategy }
                        : item
                    )
                  )
                }
              >
                {STAFF_ASSIGNMENT_STRATEGIES.map((strategy) => (
                  <option key={strategy} value={strategy}>
                    {label(strategy)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-center justify-end lg:mt-6">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`${label('moveUp')} ${rankLabel}`}
                title={label('moveUp')}
                onClick={() => move(position, -1)}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`${label('moveDown')} ${rankLabel}`}
                title={label('moveDown')}
                disabled={position === choices.length - 1}
                onClick={() => move(position, 1)}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`${label('removeFallback')} ${rankLabel}`}
                title={label('removeFallback')}
                onClick={() => replace(choices.filter((_, i) => i !== position))}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </fieldset>
        );
      })}
      {rule.teamId && (
        <div className="max-w-sm space-y-1">
          <Label htmlFor={addId}>{label('addFallback')}</Label>
          <CatalogueChoicePicker
            id={addId}
            locale={locale}
            options={available}
            selected=""
            required={false}
            disabled={disabled || !canAdd}
            labels={{
              ...teamLabels,
              search: canAdd ? teamLabels.search : label('fallbackUnavailable'),
            }}
            onChange={(id) => {
              replace([...choices, { teamId: id, strategy: 'round_robin' }]);
              requestAnimationFrame(() => {
                editor.current
                  ?.querySelector<HTMLElement>(
                    `#fallback-strategy-${workType}-${choices.length + 1}`
                  )
                  ?.focus();
              });
            }}
          />
        </div>
      )}
    </div>
  );
}
