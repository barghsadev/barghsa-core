import { Fragment, useMemo, useEffect, useState } from 'react';
import TosContent from '../components/TosContent.js';
import { diffLines } from 'diff';
import { ChevronDownIcon } from 'lucide-react';
import type { adminTosText } from './admin-tos-text.js';

export default function TosPreview({
  text,
  current,
  proposed,
  language,
  onReady,
}: {
  text: ReturnType<typeof adminTosText>;
  current: string;
  proposed: string;
  language: 'fa' | 'en';
  onReady: () => void;
}) {
  useEffect(onReady, [onReady]);
  const [fullVersionsOpen, setFullVersionsOpen] = useState(false);
  const changes = useMemo(
    () => (current ? diffLines(current, proposed, { timeout: 50, maxEditLength: 2000 }) : null),
    [current, proposed]
  );
  const changed = changes && changes.some((change) => change.added || change.removed);
  const versions = [
    ...(current ? [{ title: text.currentVersion, content: current }] : []),
    { title: text.proposedVersion, content: proposed },
  ];
  const style =
    'min-w-0 rounded-lg border bg-card px-3 py-2.5 text-sm text-card-foreground wrap-anywhere [&_a]:scroll-mb-24';
  const documents = (
    <div className="@container">
      <div className="grid gap-3 @min-[40rem]:grid-cols-[repeat(auto-fit,minmax(19rem,1fr))]">
        {versions.map(({ title, content }) => (
          <section key={title} aria-label={title} className={style}>
            <h2 className="mb-2 border-b pb-2 font-semibold">{title}</h2>
            <TosContent content={content} language={language} />
          </section>
        ))}
      </div>
    </div>
  );
  if (!current)
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{text.noCurrent}</p>
        {documents}
      </div>
    );

  return (
    <div className="space-y-3">
      <section
        aria-label={text.textChanges}
        className="min-w-0 space-y-2 rounded-lg border bg-muted/25 px-3 py-2.5"
      >
        <h2 className="text-sm font-semibold">{text.textChanges}</h2>
        {changes && changed ? (
          <>
            <p className="text-xs text-muted-foreground">{text.changeLegend}</p>
            <pre
              dir={language === 'fa' ? 'rtl' : 'ltr'}
              lang={language}
              className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed"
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
          <p className="text-sm text-muted-foreground">
            {changes ? text.sameTranslation : text.largeComparison}
          </p>
        )}
      </section>
      <details
        onToggle={(event) => setFullVersionsOpen(event.currentTarget.open)}
        className="group rounded-lg border bg-card"
      >
        <summary className="touch-action flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          {text.fullVersions}
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {fullVersionsOpen && <div className="px-3 pb-3">{documents}</div>}
      </details>
    </div>
  );
}
