import { expect, it } from 'vitest';
import { STAFF_ASSIGNMENT_WORK_TYPES, type StaffAssignmentRules } from '@barghsa/shared/admin';
import {
  emptyTeamDraft,
  teamBody,
  teamInvalidFields,
  routingInvalidFields,
  routingValues,
  routingBody,
  ruleField,
  validTeams,
  validMembers,
  staffMemberReferences,
  validRouting,
  matchesTeamReceipt,
  teamBasis,
  teamValues,
  routingBasis,
  changedAssignmentWorkTypes,
} from './staff-team-form.js';
import {
  staffTeam,
  staffTeamId,
  staffMember,
  staffRoutingRules,
} from '../test/staff-directory-fixtures.js';

it('uses distinct ID endings for matching names and full IDs when endings also match', () => {
  const first = { id: '11111111-1111-4111-8111-111111111111', name: 'Sara Ahmadi' };
  const second = { id: '22222222-2222-4222-8222-222211111111', name: ' SARA   AHMADI ' };
  const third = { id: '33333333-3333-4333-8333-333333333333', name: first.name };
  const other = { id: '44444444-4444-4444-8444-444444444444', name: 'Mina Hosseini' };
  const references = staffMemberReferences(
    Object.fromEntries([first, second, third, other].map((member) => [member.id, member])),
    (key) => (key === 'memberReferenceEnding' ? 'ending {id}' : 'full {id}')
  );
  expect(references.get(first.id)).toBe(`full ${first.id}`);
  expect(references.get(second.id)).toBe(`full ${second.id}`);
  expect(references.get(third.id)).toBe('ending 33333333');
  expect(references.has(other.id)).toBe(false);
});

it.each([
  [{ name: ' ' }, ['name']],
  [{ name: 'a'.repeat(81) }, ['name']],
  [{ description: 'a'.repeat(2001) }, ['description']],
  [{ tags: 'finance, finance' }, ['tags']],
  [{ tags: 'a'.repeat(41) }, ['tags']],
  [{ tags: Array.from({ length: 21 }, (_, i) => String(i)).join(',') }, ['tags']],
  [{ members: ['missing'] }, ['members']],
  [{ members: [staffMember.id, staffMember.id] }, ['members']],
  [{ leadUserId: staffMember.id }, ['leadUserId']],
] as const)('validates owned team fields before capture (%j)', (change, fields) => {
  const draft = {
    ...emptyTeamDraft(),
    name: 'Support',
    ...change,
    members: [...('members' in change ? change.members : [])],
  };
  expect(teamInvalidFields(draft, [staffMember.id])).toEqual(fields);
});
it('captures trimmed values and null descriptions without changing the raw draft', () => {
  const draft = {
    ...emptyTeamDraft(),
    name: ' Support ',
    description: ' ',
    tags: ' finance, billing ',
    members: [staffMember.id],
    leadUserId: staffMember.id,
  };
  expect(teamInvalidFields(draft, [staffMember.id])).toEqual([]);
  expect(teamBody(draft)).toEqual({
    name: 'Support',
    description: null,
    skillTags: ['finance', 'billing'],
    memberUserIds: [staffMember.id],
    leadUserId: staffMember.id,
  });
  expect(draft.tags).toBe(' finance, billing ');
});
it('preserves saved custom tags verbatim and accepts either comma in a new batch', () => {
  const draft = teamValues({ ...staffTeam, skillTags: ['invoice', 'receipts, review'] });
  expect(draft.tags).toBe('');
  expect(teamBody({ ...draft, tags: ' refund، CRM, ' }).skillTags).toEqual([
    'invoice',
    'receipts, review',
    'refund',
    'CRM',
  ]);
  expect(teamInvalidFields({ ...draft, tags: 'invoice' }, [staffMember.id])).toEqual(['tags']);
});
it('rejects duplicate, withdrawn and malformed priority chains while preserving manual defaults', () => {
  const active = routingValues({
    ...staffRoutingRules,
    ticket: {
      teamId: staffTeamId,
      strategy: 'load',
      fallbacks: [{ teamId: staffTeamId, strategy: 'expertise' }],
    },
  });
  expect(routingInvalidFields(active, [staffTeamId])).toEqual(['ticketRule']);
  active.ticketRule.fallbacks = [];
  expect(routingInvalidFields(active, [])).toEqual(['ticketRule']);
  expect(routingInvalidFields(routingValues(staffRoutingRules), [])).toEqual([]);
  expect(routingBody(routingValues(staffRoutingRules))).toEqual(staffRoutingRules);
});
it('retains and validates consultation priorities independently from other work types', () => {
  const rules = {
    ...staffRoutingRules,
    consultation: {
      teamId: staffTeamId,
      strategy: 'load' as const,
      fallbacks: [
        { teamId: '33333333-3333-4333-8333-333333333333', strategy: 'expertise' as const },
      ],
    },
  };
  const draft = routingValues(rules);
  expect(Object.keys(draft).sort()).toEqual(STAFF_ASSIGNMENT_WORK_TYPES.map(ruleField).sort());
  expect(routingBody(draft)).toEqual(rules);
  expect(routingInvalidFields(draft, [staffTeamId])).toEqual(['consultationRule']);
  expect(routingBasis(rules)).not.toBe(routingBasis(staffRoutingRules));
  draft.consultationRule.fallbacks = [];
  expect(routingInvalidFields(draft, [staffTeamId])).toEqual([]);
  expect(rules.consultation.fallbacks).toHaveLength(1);
  expect(validRouting({ ...rules, consultation: undefined })).toBe(false);
});
it('accepts only complete directory, candidate and configuration reads', () => {
  expect(validTeams([staffTeam])).toBe(true);
  expect(validTeams([staffTeam, staffTeam])).toBe(false);
  expect(validTeams([{ ...staffTeam, description: undefined }])).toBe(false);
  expect(
    validMembers({
      items: [{ id: staffMember.id, name: staffMember.name }],
      selected: [staffMember],
      hasMore: false,
    })
  ).toBe(true);
  expect(validMembers({ items: [staffMember], selected: [], hasMore: false })).toBe(true);
  expect(
    validMembers({ items: [{ ...staffMember, eligible: 'yes' }], selected: [], hasMore: false })
  ).toBe(false);
  expect(
    validMembers({
      items: [staffMember],
      selected: [{ ...staffMember, eligible: false }],
      hasMore: false,
    })
  ).toBe(false);
  expect(validRouting(staffRoutingRules)).toBe(true);
  expect(validRouting({ ticket: {} })).toBe(false);
});
it('compares effective routing while preserving automatic priority and strategy changes', () => {
  const saved: StaffAssignmentRules = {
    ...staffRoutingRules,
    ticket: {
      teamId: staffTeamId,
      strategy: 'load',
      fallbacks: [
        { teamId: '33333333-3333-4333-8333-333333333333', strategy: 'expertise' },
        { teamId: '44444444-4444-4444-8444-444444444444', strategy: 'load' },
      ],
    },
  };
  const draft = structuredClone(saved);
  draft.consultation.strategy = 'load';
  expect(changedAssignmentWorkTypes(saved, draft)).toEqual([]);
  draft.ticket.fallbacks!.reverse();
  expect(changedAssignmentWorkTypes(saved, draft)).toEqual(['ticket']);
  draft.ticket = { ...saved.ticket, strategy: 'round_robin' };
  expect(changedAssignmentWorkTypes(saved, draft)).toEqual(['ticket']);
  draft.ticket = { teamId: null, strategy: 'load' };
  expect(changedAssignmentWorkTypes(saved, draft)).toEqual(['ticket']);
});
it('checks team receipt identity, members, tags, lead and activity; timestamp and member ordering do not change a basis', () => {
  const body = {
    name: staffTeam.name,
    description: staffTeam.description,
    skillTags: staffTeam.skillTags,
    memberUserIds: staffTeam.memberUserIds,
    leadUserId: staffTeam.leadUserId,
  };
  expect(matchesTeamReceipt(body, staffTeam, staffTeam)).toBe(true);
  for (const change of [
    { id: '33333333-3333-4333-8333-333333333333' },
    { name: 'Other' },
    { isActive: false },
    { skillTags: [] },
    { memberUserIds: [] },
    { leadUserId: null },
  ])
    expect(matchesTeamReceipt(body, { ...staffTeam, ...change }, staffTeam)).toBe(false);
  expect(teamBasis({ ...staffTeam, memberUserIds: [...staffTeam.memberUserIds].reverse() })).toBe(
    teamBasis(staffTeam)
  );
  expect(routingBasis(staffRoutingRules)).toBe(routingBasis(structuredClone(staffRoutingRules)));
});
