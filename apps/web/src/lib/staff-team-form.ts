import {
  STAFF_ASSIGNMENT_WORK_TYPES,
  STAFF_TEAM_SKILL_TAG_MAX,
  STAFF_TEAM_SKILL_TAGS_MAX,
  validateStaffAssignmentRules,
  validateStaffTeamInput,
  toStaffAssignmentRules,
  type StaffAssignmentChoice,
  type StaffAssignmentRule,
  type StaffAssignmentRules,
  type StaffTeamInput,
} from '@barghsa/shared/admin';
import { record } from './catalogue-form.js';
import { catalogueSearchText } from './catalogue-search.js';

export interface Team extends StaffTeamInput {
  id: string;
  isActive: boolean;
}
export interface Member {
  id: string;
  name: string;
  eligible?: boolean;
}
/** Search items are implicitly eligible; selected rows report eligibility explicitly. */
export const memberBasis = (member: Member) =>
  JSON.stringify([member.id, member.name, member.eligible ?? true]);

export function staffMemberReferences(
  members: Readonly<Record<string, Member>>,
  label: (key: string) => string
): Map<string, string> {
  const idsByName = new Map<string, string[]>();
  for (const { id, name } of Object.values(members)) {
    const key = catalogueSearchText(name);
    const ids = idsByName.get(key);
    if (ids) ids.push(id);
    else idsByName.set(key, [id]);
  }
  const references = new Map<string, string>();
  for (const ids of idsByName.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const ending = id.slice(-8);
      const useEnding =
        id !== ending && !ids.some((other) => other !== id && other.endsWith(ending));
      references.set(
        id,
        label(useEnding ? 'memberReferenceEnding' : 'memberReference').replace(
          '{id}',
          useEnding ? ending : id
        )
      );
    }
  }
  return references;
}
export interface TeamDraft {
  name: string;
  description: string;
  tags: string;
  selectedSkills: string[];
  members: string[];
  leadUserId: string | null;
}
export const staffTeamDescriptionMaxLength = 2000;
const ruleFields = {
  ticket: 'ticketRule',
  verification_case: 'verificationCaseRule',
  consultation: 'consultationRule',
} as const satisfies Record<keyof StaffAssignmentRules, string>;
export type RoutingDraft = {
  [Type in keyof StaffAssignmentRules as (typeof ruleFields)[Type]]: StaffAssignmentRules[Type];
};
export const ruleField = (type: keyof StaffAssignmentRules) => ruleFields[type];
export const routingValues = (rules: StaffAssignmentRules): RoutingDraft =>
  Object.fromEntries(
    STAFF_ASSIGNMENT_WORK_TYPES.map((type) => [ruleField(type), structuredClone(rules[type])])
  ) as RoutingDraft;
export const routingBody = (draft: RoutingDraft): StaffAssignmentRules =>
  Object.fromEntries(
    STAFF_ASSIGNMENT_WORK_TYPES.map((type) => [type, structuredClone(draft[ruleField(type)])])
  ) as StaffAssignmentRules;
export const emptyTeamDraft = (): TeamDraft => ({
  name: '',
  description: '',
  tags: '',
  selectedSkills: [],
  members: [],
  leadUserId: null,
});
export const teamValues = (team: Team): TeamDraft => ({
  name: team.name,
  description: team.description ?? '',
  tags: '',
  selectedSkills: team.skillTags.map((tag) => tag.trim()),
  members: [...team.memberUserIds],
  leadUserId: team.leadUserId ?? null,
});
export const teamSkillTags = (draft: TeamDraft): string[] => [
  ...draft.selectedSkills,
  ...draft.tags
    .split(/[,،]/)
    .map((tag) => tag.trim())
    .filter(Boolean),
];
export const validTeamSkillTags = (skillTags: string[]): boolean =>
  validateStaffTeamInput({ name: 'Team', skillTags }).ok;

export function teamSkillIssue(skillTags: readonly string[]) {
  if (skillTags.length > STAFF_TEAM_SKILL_TAGS_MAX) return { key: 'tooManySkills' } as const;
  const seen = new Set<string>();
  for (const skill of skillTags) {
    if (skill.length > STAFF_TEAM_SKILL_TAG_MAX) return { key: 'longSkill' } as const;
    if (seen.has(skill)) return { key: 'duplicateSkill', skill } as const;
    seen.add(skill);
  }
  return null;
}

export const teamBody = (draft: TeamDraft): StaffTeamInput => ({
  name: draft.name.trim(),
  description: draft.description.trim() || null,
  skillTags: teamSkillTags(draft),
  memberUserIds: [...draft.members],
  leadUserId: draft.leadUserId,
});
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export function validTeam(value: unknown): value is Team {
  return (
    record(value) &&
    uuid(value.id) &&
    typeof value.isActive === 'boolean' &&
    (value.description === null || typeof value.description === 'string') &&
    Array.isArray(value.skillTags) &&
    Array.isArray(value.memberUserIds) &&
    validateStaffTeamInput(value).ok
  );
}
export function validTeams(value: unknown): value is Team[] {
  return (
    Array.isArray(value) &&
    value.every(validTeam) &&
    new Set(value.map((team) => team.id)).size === value.length
  );
}
export function validMembers(
  value: unknown
): value is { items: Member[]; selected: Member[]; hasMore: boolean } {
  const rows = (list: unknown): list is Member[] =>
    Array.isArray(list) &&
    list.every(
      (row) =>
        record(row) &&
        typeof row.id === 'string' &&
        !!row.id.trim() &&
        typeof row.name === 'string' &&
        !!row.name.trim() &&
        (row.eligible === undefined || typeof row.eligible === 'boolean')
    ) &&
    new Set(list.map((row) => row.id)).size === list.length;
  if (
    !record(value) ||
    !rows(value.items) ||
    !rows(value.selected) ||
    typeof value.hasMore !== 'boolean'
  )
    return false;
  const items = value.items,
    selected = value.selected;
  return selected.every((row) => {
    const item = items.find((candidate) => candidate.id === row.id);
    return !item || (item.name === row.name && (item.eligible ?? true) === (row.eligible ?? true));
  });
}
export function validRouting(value: unknown): value is StaffAssignmentRules {
  return (
    record(value) &&
    validateStaffAssignmentRules(value).ok &&
    STAFF_ASSIGNMENT_WORK_TYPES.every((type) => {
      const rule = value[type];
      return (
        record(rule) &&
        Object.hasOwn(rule, 'teamId') &&
        Object.hasOwn(rule, 'strategy') &&
        (rule.teamId === null || uuid(rule.teamId)) &&
        (!Array.isArray(rule.fallbacks) ||
          rule.fallbacks.every((choice) => record(choice) && uuid(choice.teamId)))
      );
    })
  );
}
const setBasis = (values: string[]) => JSON.stringify([...values].sort());
export const routingBasis = (rules: StaffAssignmentRules) =>
  JSON.stringify(toStaffAssignmentRules(rules));
export function assignmentPath(rule: StaffAssignmentRule): StaffAssignmentChoice[] {
  return rule.teamId
    ? [{ teamId: rule.teamId, strategy: rule.strategy }, ...(rule.fallbacks ?? [])]
    : [];
}
export function changedAssignmentWorkTypes(
  saved: StaffAssignmentRules,
  draft: StaffAssignmentRules
) {
  return STAFF_ASSIGNMENT_WORK_TYPES.filter((type) => {
    const current = assignmentPath(saved[type]);
    const proposed = assignmentPath(draft[type]);
    return (
      current.length !== proposed.length ||
      current.some(
        (choice, index) =>
          choice.teamId.toLowerCase() !== proposed[index]!.teamId.toLowerCase() ||
          choice.strategy !== proposed[index]!.strategy
      )
    );
  });
}
export const teamBasis = (team: Team) =>
  JSON.stringify([
    team.id,
    team.name,
    team.description,
    setBasis(team.skillTags),
    setBasis(team.memberUserIds),
    team.leadUserId ?? null,
    team.isActive,
  ]);
export function matchesTeamReceipt(body: StaffTeamInput, result: unknown, selected: Team | null) {
  return (
    validTeam(result) &&
    (!selected || result.id === selected.id) &&
    result.isActive === (selected?.isActive ?? true) &&
    result.name === body.name &&
    result.description === body.description &&
    setBasis(result.skillTags) === setBasis(body.skillTags) &&
    setBasis(result.memberUserIds) === setBasis(body.memberUserIds) &&
    (result.leadUserId ?? null) === (body.leadUserId ?? null)
  );
}
export function teamInvalidFields(draft: TeamDraft, eligible: string[]): (keyof TeamDraft)[] {
  const body = teamBody(draft),
    fields: (keyof TeamDraft)[] = [];
  const blank = { name: 'Team', description: null, skillTags: [], memberUserIds: [] };
  if (!validateStaffTeamInput({ ...blank, name: body.name }).ok) fields.push('name');
  if (draft.description.length > staffTeamDescriptionMaxLength) fields.push('description');
  if (!validTeamSkillTags(body.skillTags)) fields.push('tags');
  if (
    !validateStaffTeamInput({ ...blank, memberUserIds: body.memberUserIds }).ok ||
    draft.members.some((id) => !eligible.includes(id))
  )
    fields.push('members');
  if (
    draft.leadUserId !== null &&
    (!draft.members.includes(draft.leadUserId) || !eligible.includes(draft.leadUserId))
  )
    fields.push('leadUserId');
  return fields;
}
export function routingInvalidFields(
  draft: RoutingDraft,
  active: string[]
): (keyof RoutingDraft)[] {
  return STAFF_ASSIGNMENT_WORK_TYPES.filter((type) => {
    const rule = draft[ruleField(type)];
    return (
      !validateStaffAssignmentRules({ [type]: rule }).ok ||
      (rule.teamId !== null && !active.includes(rule.teamId)) ||
      rule.fallbacks?.some((choice) => !active.includes(choice.teamId))
    );
  }).map(ruleField);
}
