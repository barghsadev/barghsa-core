import { useId, type ReactNode } from 'react';
import { Badge } from '@barghsa/ui';
import { t } from '@barghsa/i18n/admin-ui';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import { sets, type Detail, type Options, type agentBody } from '../lib/ai-agent-form.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export type AgentSaveSnapshot = {
  body: ReturnType<typeof agentBody>;
  previous: Detail | null;
  options: Options;
};

export default function AgentSaveReview({ snapshot }: { snapshot: AgentSaveSnapshot }) {
  const id = useId();
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const { body, previous, options } = snapshot;
  const label = (key: string) => t(`admin.agents.${key}`, locale);
  const copy = (key: Parameters<typeof aiAgentFormText>[0]) => aiAgentFormText(key, locale);
  const status = (enabled: boolean) => label(enabled ? 'enabled' : 'disabled');
  const model = options.models.find((entry) => entry.id === body.modelId)?.title;
  const number = (value: number | null | undefined) =>
    value == null ? label('modelDefault') : numbers.number(value);
  const mode = (value: typeof body.linkMode) => label(value === 'all_kbs' ? 'allKbs' : 'anyKb');
  const text = (value: string | undefined) => (
    <span className="whitespace-pre-wrap wrap-anywhere" dir="auto">
      {value || copy('reviewEmpty')}
    </span>
  );
  const fields = [
    ['name', previous?.title !== body.title, text(previous?.title), text(body.title)],
    ['model', previous?.modelId !== body.modelId, text(previous?.modelTitle), text(model)],
    [
      'reviewStatus',
      previous?.enabled !== body.enabled,
      status(!!previous?.enabled),
      status(body.enabled),
    ],
    [
      'temperature',
      previous?.temperature !== body.temperature,
      number(previous?.temperature),
      number(body.temperature),
    ],
    [
      'maxTokens',
      previous?.maxTokens !== body.maxTokens,
      number(previous?.maxTokens),
      number(body.maxTokens),
    ],
    [
      'linkMode',
      previous?.linkMode !== body.linkMode,
      previous && mode(previous.linkMode),
      mode(body.linkMode),
    ],
  ] as const;
  const written = (['description', 'systemPrompt'] as const).filter((key) =>
    previous ? previous[key] !== body[key] : !!body[key]
  );
  const links = sets.flatMap(([key, source]) => {
    const saved = previous?.[source] ?? [];
    const proposed = new Set(body[key]);
    const kept = new Set(saved.map((entry) => entry.id));
    const added = options[source].filter((entry) => proposed.has(entry.id) && !kept.has(entry.id));
    const removed = saved.filter((entry) => !proposed.has(entry.id));
    return added.length || removed.length ? [{ source, added, removed }] : [];
  });
  const shown = fields.filter(([key, changed]) =>
    previous ? changed : key !== 'name' && key !== 'reviewStatus'
  );
  function values(before: ReactNode, after: ReactNode) {
    if (!previous) return <div className="min-w-0 font-medium">{after}</div>;
    return (
      <dl className="grid min-w-0 grid-cols-2 gap-2 text-sm">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{copy('reviewSaved')}</dt>
          <dd>{before}</dd>
        </div>
        <div className="min-w-0 border-s ps-2">
          <dt className="text-xs text-muted-foreground">{copy('reviewProposed')}</dt>
          <dd className="font-medium">{after}</dd>
        </div>
      </dl>
    );
  }
  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="min-w-0 font-semibold wrap-anywhere" dir="auto">
          {previous?.title ?? body.title}
        </h3>
        {(!previous || previous.enabled === body.enabled) && (
          <Badge variant={body.enabled ? 'secondary' : 'outline'}>{status(body.enabled)}</Badge>
        )}
      </div>
      {shown.length || written.length || links.length ? (
        <div
          role="region"
          aria-label={copy('reviewFields')}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for the review.
          tabIndex={0}
          className="max-h-[min(24rem,42dvh)] divide-y overflow-y-auto overscroll-y-contain rounded-lg border bg-muted/20 text-sm focus-visible:outline focus-visible:outline-offset-2"
        >
          {written.map((key) => (
            <details key={key} className="px-3 py-2.5">
              <summary className="cursor-pointer font-medium">{label(key)}</summary>
              <div className="mt-2">{values(text(previous?.[key]), text(body[key]))}</div>
            </details>
          ))}
          {links.map(({ source, added, removed }) => (
            <div key={source} className="space-y-1.5 px-3 py-2.5">
              <h4 className="text-xs font-medium text-muted-foreground">{label(source)}</h4>
              <ul className="space-y-1">
                {added.map((entry) => (
                  <li key={entry.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    {previous && (
                      <span className="text-xs font-medium text-primary">
                        {copy('reviewAdded')}
                      </span>
                    )}
                    {text(entry.title)}
                  </li>
                ))}
                {removed.map((entry) => (
                  <li key={entry.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {copy('reviewRemoved')}
                    </span>
                    {text(entry.title)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {shown.length > 0 && (
            <div className={previous ? 'divide-y' : 'grid grid-cols-2'}>
              {shown.map(([key, , before, after]) => (
                <div key={key} className="grid min-w-0 gap-1.5 px-3 py-2.5">
                  <h4 className="text-xs font-medium text-muted-foreground">
                    {key === 'reviewStatus' ? copy(key) : label(key)}
                  </h4>
                  {values(before, after)}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{copy('reviewNoChanges')}</p>
      )}
    </section>
  );
}
