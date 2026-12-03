import { Badge } from '@barghsa/ui';
import type { AgentRef } from '../lib/assignment-settings.js';

export function AgentSlotAssignmentComparison({
  saved,
  proposed,
  savedAt,
  proposedLabel,
  unavailable,
  label,
}: {
  saved: AgentRef | null;
  proposed?: AgentRef | null | undefined;
  savedAt?: { value: string; text: string } | undefined;
  proposedLabel: string;
  unavailable?: boolean;
  label: (key: string) => string;
}) {
  const comparison = [
    { title: label('current'), agent: saved, current: true },
    ...(proposed !== undefined ? [{ title: proposedLabel, agent: proposed, current: false }] : []),
  ];

  return (
    <dl
      aria-label={label('assignmentReview')}
      data-slot="slot-assignment-summary"
      className={proposed === undefined ? 'min-w-0' : 'grid min-w-0 grid-cols-2 gap-2'}
    >
      {comparison.map(({ title, agent, current }) => (
        <div
          key={title}
          className={`min-w-0 space-y-1 rounded-lg px-3 py-2 ${current ? 'bg-muted/50' : 'bg-primary/8'}`}
        >
          <dt className="text-xs font-medium text-muted-foreground">{title}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm font-medium">
            <bdi className="min-w-0 wrap-anywhere">
              {agent?.title ?? label(!current && unavailable ? 'unavailableChoice' : 'unassigned')}
            </bdi>
            {agent && (
              <Badge variant="outline">{label(agent.enabled ? 'eligibleAgent' : 'disabled')}</Badge>
            )}
          </dd>
          {current && savedAt && (
            <dd className="text-xs text-muted-foreground">
              <time dateTime={savedAt.value}>{savedAt.text}</time>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
