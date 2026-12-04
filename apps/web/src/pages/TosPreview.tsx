import { useEffect, useState } from 'react';
import TosContent from '../components/TosContent.js';
import TextChangesReview from '../components/TextChangesReview.js';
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
      <TextChangesReview
        current={current}
        proposed={proposed}
        language={language}
        copy={{
          heading: text.textChanges,
          legend: text.changeLegend,
          unchanged: text.sameTranslation,
          tooLarge: text.largeComparison,
        }}
      />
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
