import type { StaffAssignmentChoice, StaffAssignmentWorkType } from '@barghsa/shared/admin';

type NamedChoice = {
  name: string;
  strategy: StaffAssignmentChoice['strategy'];
};

export type StaffAssignmentReviewRow = {
  workType: StaffAssignmentWorkType;
  current: NamedChoice[];
  proposed: NamedChoice[];
};

export function StaffAssignmentReview({
  rows,
  label,
  number,
}: {
  rows: StaffAssignmentReviewRow[];
  label: (key: string) => string;
  number: (value: number) => string;
}) {
  return (
    <div data-testid="assignment-review" className="divide-y rounded-lg border text-sm">
      {rows.map(({ workType, current, proposed }) => (
        <section
          key={workType}
          aria-labelledby={`assignment-review-${workType}`}
          className="min-w-0 space-y-2 px-3 py-2.5"
        >
          <h3 id={`assignment-review-${workType}`} className="font-semibold">
            {label(workType)}
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ['routingCurrent', current, 'bg-muted/40'],
                ['routingProposed', proposed, 'bg-primary/5'],
              ] as const
            ).map(([key, choices, color]) => (
              <div
                key={key}
                role="group"
                aria-label={label(key)}
                className={`min-w-0 space-y-1.5 rounded-md px-2 py-1.5 ${color}`}
              >
                <p className="text-xs font-medium text-muted-foreground">{label(key)}</p>
                {choices.length ? (
                  // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Preserve list semantics in Safari.
                  <ol role="list" className="space-y-1.5">
                    {choices.map(({ name, strategy }, index) => (
                      <li key={index} className="flex min-w-0 items-baseline gap-2">
                        <span
                          aria-hidden="true"
                          className="inline-grid size-5 shrink-0 place-items-center rounded bg-primary/10 text-xs tabular-nums"
                        >
                          {number(index + 1)}
                        </span>
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <bdi className="font-medium wrap-anywhere">{name}</bdi>
                          <span className="text-xs text-muted-foreground">{label(strategy)}</span>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>{label('manual')}</p>
                )}
              </div>
            ))}
          </div>
          {(current.length > 0 || proposed.length > 0) && (
            <p className="text-xs text-muted-foreground">{label('manualFallback')}</p>
          )}
        </section>
      ))}
    </div>
  );
}
