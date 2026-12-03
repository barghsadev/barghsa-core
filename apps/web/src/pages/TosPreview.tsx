import { useMemo, useEffect } from 'react';
import TosContent from '../components/TosContent.js';
import { diffLines } from 'diff';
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
  const changes = useMemo(
    () => diffLines(current, proposed, { timeout: 50, maxEditLength: 2000 }),
    [current, proposed]
  );
  const style =
    'min-w-0 rounded border bg-card text-card-foreground p-4 break-words [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg [&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-bold [&_p]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:ps-6 [&_ol]:ps-6 [&_blockquote]:border-s-4 [&_blockquote]:ps-3 [&_a]:underline [&_table]:w-full [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2';
  return (
    <div className="space-y-3">
      <details>
        <summary className="w-fit cursor-pointer rounded-sm py-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          {text.textChanges}
        </summary>
        <p className="my-2 text-sm">{text.changeLegend}</p>
        <pre
          dir={language === 'fa' ? 'rtl' : 'ltr'}
          lang={language}
          className="overflow-auto whitespace-pre-wrap rounded border p-3 text-sm"
        >
          {changes
            ? changes.map((change, index) =>
                change.added ? (
                  <ins key={index} className="bg-success-soft text-success">
                    {change.value}
                  </ins>
                ) : change.removed ? (
                  <del key={index} className="bg-danger-soft text-destructive">
                    {change.value}
                  </del>
                ) : (
                  <span key={index}>{change.value}</span>
                )
              )
            : text.largeComparison}
        </pre>
      </details>
      <div className="grid gap-3 lg:grid-cols-2">
        {[
          { title: text.currentVersion, content: current },
          { title: text.proposedVersion, content: proposed },
        ].map((item) => (
          <section key={item.title} aria-label={item.title} className={style}>
            <h2 className="mb-3 border-b pb-2 font-semibold">{item.title}</h2>
            <div dir={language === 'fa' ? 'rtl' : 'ltr'} lang={language}>
              {item.content ? (
                <TosContent content={item.content} language={language} />
              ) : (
                <p>{text.noCurrent}</p>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
