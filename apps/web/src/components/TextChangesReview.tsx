import { Fragment, useMemo } from 'react';
import { diffLines } from 'diff';

export default function TextChangesReview({
  current,
  proposed,
  copy,
  language,
  scrollable = false,
}: {
  current: string;
  proposed: string;
  copy: { heading: string; legend: string; unchanged: string; tooLarge: string };
  language?: 'en' | 'fa';
  scrollable?: boolean;
}) {
  const changes = useMemo(
    () => diffLines(current, proposed, { timeout: 50, maxEditLength: 2000 }),
    [current, proposed]
  );
  const changed = changes?.some((change) => change.added || change.removed);
  return (
    <section
      aria-label={copy.heading}
      className="min-w-0 space-y-2 rounded-lg border bg-muted/25 px-3 py-2.5"
    >
      <h2 className="text-sm font-semibold">{copy.heading}</h2>
      {changes && changed ? (
        <>
          <p className="text-xs text-muted-foreground">{copy.legend}</p>
          <pre
            dir={language ? (language === 'fa' ? 'rtl' : 'ltr') : 'auto'}
            lang={language}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The bounded preview must be scrollable by keyboard.
            tabIndex={scrollable ? 0 : undefined}
            className={`whitespace-pre-wrap wrap-anywhere font-sans text-sm leading-relaxed${scrollable ? ' max-h-56 overflow-y-auto rounded-sm focus-visible:outline-2 focus-visible:outline-ring' : ''}`}
          >
            {changes.map((change, index) => {
              if (change.added)
                return (
                  <ins key={index} className="bg-success-soft text-success">
                    {change.value}
                  </ins>
                );
              if (change.removed)
                return (
                  <del key={index} className="bg-danger-soft text-destructive">
                    {change.value}
                  </del>
                );
              const lines = change.value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
              const leading = index > 0 ? lines.slice(0, 2) : [];
              const trailing =
                index < changes.length - 1
                  ? lines.slice(Math.max(leading.length, lines.length - 2))
                  : [];
              return (
                <Fragment key={index}>
                  {leading.join('')}
                  {lines.length > leading.length + trailing.length && (
                    <span className="block text-muted-foreground" aria-hidden="true">
                      …
                    </span>
                  )}
                  {trailing.join('')}
                </Fragment>
              );
            })}
          </pre>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{changes ? copy.unchanged : copy.tooLarge}</p>
      )}
    </section>
  );
}
