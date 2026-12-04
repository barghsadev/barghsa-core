import type { StaffTeamInput } from '@barghsa/shared/admin';
import { staffMemberReferences, type Member, type Team } from '../lib/staff-team-form.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordChangeReview } from './RecordChangeReview.js';
import { staffTeamReviewText } from './staff-team-review-text.js';

export type StaffTeamReview = {
  base: Team | null;
  draft: StaffTeamInput;
  members: Readonly<Record<string, Member>>;
};

export function StaffTeamSaveReview({
  review: { base, draft, members },
  label,
  skillLabel,
  unavailableMember,
}: {
  review: StaffTeamReview;
  label: (key: string) => string;
  skillLabel: (skill: string) => string;
  unavailableMember: string;
}) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const word = (key: Parameters<typeof staffTeamReviewText>[0]) => staffTeamReviewText(key, locale);
  const memberReferences = staffMemberReferences(members, label);
  const memberName = (id: string) =>
    [members[id]?.name ?? unavailableMember, memberReferences.get(id)].filter(Boolean).join(' · ');
  const leadName = (id: string | null | undefined) => (id ? memberName(id) : label('noLead'));
  const description = (value: string | null) => value || word('reviewNoDescription');
  const previousSkills = base?.skillTags ?? [];
  const addedSkills = draft.skillTags.filter((skill) => !previousSkills.includes(skill));
  const removedSkills = previousSkills.filter((skill) => !draft.skillTags.includes(skill));
  const skillChanges = base && (addedSkills.length > 0 || removedSkills.length > 0);
  const previousMembers = base?.memberUserIds ?? [];
  const addedMembers = draft.memberUserIds.filter((id) => !previousMembers.includes(id));
  const removedMembers = previousMembers.filter((id) => !draft.memberUserIds.includes(id));
  const rows = [
    {
      label: label('name'),
      proposed: draft.name,
      ...(base && { saved: base.name }),
    },
    {
      label: label('teamDescription'),
      proposed: description(draft.description),
      ...(base && { saved: description(base.description) }),
    },
    {
      label: label('lead'),
      proposed: leadName(draft.leadUserId),
      ...(base && { saved: leadName(base.leadUserId) }),
    },
  ];
  const groups: {
    title: string;
    count?: string;
    lists: { title?: string; values: string[] }[];
    empty?: string | undefined;
  }[] = [
    {
      title: label('tags'),
      lists: skillChanges
        ? [
            { title: word('reviewSkillsAdded'), values: addedSkills.map(skillLabel) },
            { title: word('reviewSkillsRemoved'), values: removedSkills.map(skillLabel) },
          ]
        : [{ values: draft.skillTags.map(skillLabel) }],
      empty: word('reviewNoSkills'),
    },
    {
      title: word('reviewMembers'),
      count: numbers.number(draft.memberUserIds.length),
      lists: base
        ? [
            { title: word('reviewMembersAdded'), values: addedMembers.map(memberName) },
            { title: word('reviewMembersRemoved'), values: removedMembers.map(memberName) },
          ]
        : [{ values: addedMembers.map(memberName) }],
      empty: !draft.memberUserIds.length ? label('emptySelection') : undefined,
    },
  ];
  return (
    <div data-testid="staff-team-save-review" className="min-w-0 space-y-3">
      <RecordChangeReview
        rows={rows}
        copy={{ saved: word('reviewSaved'), proposed: word('reviewProposed') }}
      />
      <div className="divide-y rounded-lg border px-3 text-sm">
        {groups.map(({ title, count, lists, empty }) => (
          <section key={title} aria-label={title} className="min-w-0 space-y-2 py-2.5">
            <h3 className="flex items-baseline gap-1.5 text-xs font-medium text-muted-foreground">
              {title}
              {count && <bdi className="rounded bg-muted px-1.5 py-0.5 tabular-nums">{count}</bdi>}
            </h3>
            <div className="grid grid-cols-2 gap-2 empty:hidden [&>:only-child]:col-span-2">
              {lists
                .filter(({ values }) => values.length)
                .map((list) => (
                  <div key={list.title ?? title} className="min-w-0 space-y-1">
                    {list.title && <p className="text-xs text-muted-foreground">{list.title}</p>}
                    {/* Safari drops list semantics when list markers are removed. */}
                    {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
                    <ul
                      role="list"
                      aria-label={list.title ?? title}
                      className="flex flex-wrap gap-1"
                    >
                      {list.values.map((value, index) => (
                        <li key={index} className="min-w-0 max-w-full rounded bg-muted px-2 py-0.5">
                          <bdi className="wrap-anywhere">{value}</bdi>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
            {empty && lists.every(({ values }) => !values.length) && (
              <p className="text-sm text-muted-foreground">{empty}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
