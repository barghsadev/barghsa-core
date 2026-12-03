import { useId } from 'react';
import { t } from '@barghsa/i18n/admin-ui';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import type { knowledgeBody, policyBody } from '../lib/knowledge-policy-form.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

type Knowledge = ReturnType<typeof knowledgeBody>;
type Policy = ReturnType<typeof policyBody>;
type Snapshot =
  | { family: 'kb'; body: Knowledge; previous: Knowledge | null }
  | { family: 'policies'; body: Policy; previous: Policy | null };
type Value = string | string[] | number | boolean | null | undefined;
type Cell = { label: string; value: Value; kind?: 'prose' | 'urls' };

export default function AiCatalogueSaveReview({ snapshot }: { snapshot: Snapshot }) {
  const id = useId();
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
    knowledgePolicyFormText(key, locale);
  const label = (key: string) => t(`admin.${snapshot.family}.${key}`, locale);
  const title = snapshot.previous?.title ?? snapshot.body.title;
  const editing = snapshot.previous !== null;

  function identity(record: Knowledge | Policy): Record<string, Cell> {
    return {
      title: { label: label('name'), value: record.title },
      description: { label: label('description'), value: record.description, kind: 'prose' },
    };
  }
  function knowledge(record: Knowledge): Record<string, Cell> {
    if (!record.sourceType || !record.audience) return identity(record);
    const config = record.sourceConfig;
    return {
      ...identity(record),
      audience: { label: label('audience'), value: label('audience' + record.audience) },
      source: {
        label: label('sourceType'),
        value: label(
          { url: 'sourceUrl', api: 'sourceApi', document: 'sourceDocument' }[record.sourceType]
        ),
      },
      addresses: {
        label: label('sourceAddress'),
        value: config?.urls ?? (config?.apiUrl ? [config.apiUrl] : undefined),
        kind: 'urls',
      },
      size: { label: label('chunkSize'), value: record.chunkingStrategy?.size },
      overlap: { label: label('chunkOverlap'), value: record.chunkingStrategy?.overlap },
      embedding: {
        label: label('embeddingModel'),
        value: record.vectorEmbeddingModel ?? copy('reviewDefault'),
      },
    };
  }
  function policy(record: Policy): Record<string, Cell> {
    if (!record.policyType || !record.rules) return identity(record);
    const rules = record.rules;
    const cells: Record<string, Cell> = {
      ...identity(record),
      type: { label: label('type'), value: label(record.policyType) },
      enabled: {
        label: copy('reviewAvailability'),
        value: label(record.enabled ? 'enabled' : 'disabled'),
      },
      priority: { label: label('priority'), value: record.priority },
    };
    const ruleLabels = {
      topics: 'allowed_topics',
      actions: 'disallowed_actions',
      scopes: 'data_access_scope',
      blockedTerms: 'content_filter',
      tone: 'tone',
      language: 'language',
      maxLength: 'maxLength',
      requireSources: 'requireSources',
      format: 'format',
      maxRequests: 'maxRequests',
      windowSeconds: 'windowSeconds',
    };
    for (const [key, name] of Object.entries(ruleLabels)) {
      const raw = rules[key as keyof typeof rules] as Value;
      if (raw == null && !(key === 'requireSources' && record.policyType === 'response_style'))
        continue;
      const value = key === 'format' && typeof raw === 'string' ? label(raw) : raw;
      cells[key] = { label: label(name), value: key === 'requireSources' ? raw === true : value };
    }
    return cells;
  }

  const [before, after] =
    snapshot.family === 'kb'
      ? [snapshot.previous && knowledge(snapshot.previous), knowledge(snapshot.body)]
      : [snapshot.previous && policy(snapshot.previous), policy(snapshot.body)];
  const fields = [...new Set([...Object.keys(after), ...Object.keys(before ?? {})])].flatMap(
    (key) => {
      const saved = before?.[key];
      const proposed = after[key];
      if (
        editing
          ? JSON.stringify(saved?.value ?? '') === JSON.stringify(proposed?.value ?? '')
          : key === 'title' || proposed?.value == null || proposed.value === ''
      )
        return [];
      return [
        {
          key,
          label: (proposed ?? saved)!.label,
          kind: (proposed ?? saved)?.kind,
          saved: saved?.value,
          proposed: proposed?.value,
        },
      ];
    }
  );

  function display(value: Value, kind: Cell['kind']) {
    if (Array.isArray(value)) {
      return (
        <ul className="list-disc space-y-1 ps-4">
          {value.map((item, index) => {
            if (kind !== 'urls')
              return (
                <li key={index}>
                  <bdi>{item}</bdi>
                </li>
              );
            let address: URL;
            try {
              address = new URL(item);
            } catch {
              return <li key={index}>{copy('reviewUnavailable')}</li>;
            }
            const hidden = address.username || address.password || address.search || address.hash;
            return (
              <li key={index}>
                <bdi>{address.origin + address.pathname.replace(/^\/$/, '')}</bdi>
                {hidden && (
                  <span className="block text-xs text-muted-foreground">
                    {copy('reviewAddressHidden')}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      );
    }
    if (typeof value === 'boolean') return copy(value ? 'reviewYes' : 'reviewNo');
    if (typeof value === 'number') return <bdi>{numbers.number(value)}</bdi>;
    return (
      <span dir="auto" className="whitespace-pre-wrap">
        {value || copy('reviewEmpty')}
      </span>
    );
  }

  return (
    <section aria-labelledby={id} className="min-w-0 space-y-2">
      <h3 id={id} className="font-semibold wrap-anywhere" dir="auto">
        {title}
      </h3>
      {fields.length ? (
        <div
          role="region"
          aria-label={copy('reviewFields')}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for the review.
          tabIndex={0}
          className="max-h-[min(24rem,41dvh)] divide-y overflow-y-auto overscroll-y-contain rounded-lg border bg-muted/20 text-sm wrap-anywhere focus-visible:outline focus-visible:outline-offset-2"
        >
          {editing && (
            <div
              aria-hidden="true"
              className="sticky top-0 z-10 grid grid-cols-2 gap-2 bg-card px-3 py-2 text-xs font-medium text-muted-foreground"
            >
              <span>{copy('reviewSaved')}</span>
              <span className="border-s ps-2">{copy('reviewProposed')}</span>
            </div>
          )}
          {fields.map(({ key, label: fieldLabel, kind, saved, proposed }) => {
            const value = editing ? (
              <dl className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <dt className="sr-only">{copy('reviewSaved')}</dt>
                  <dd>{display(saved, kind)}</dd>
                </div>
                <div className="min-w-0 border-s ps-2">
                  <dt className="sr-only">{copy('reviewProposed')}</dt>
                  <dd className="font-medium">{display(proposed, kind)}</dd>
                </div>
              </dl>
            ) : (
              <div className="font-medium">{display(proposed, kind)}</div>
            );
            const needsDisclosure = (item: Value) =>
              Array.isArray(item)
                ? item.length > 3
                : kind === 'prose' && typeof item === 'string' && item.length > 140;
            if (needsDisclosure(saved) || needsDisclosure(proposed)) {
              return (
                <details key={key} className="px-3 py-2.5">
                  <summary className="cursor-pointer font-medium">{fieldLabel}</summary>
                  <div className="mt-2">{value}</div>
                </details>
              );
            }
            return (
              <div key={key} className="space-y-1 px-3 py-2">
                <h4 className="text-xs font-medium text-muted-foreground">{fieldLabel}</h4>
                {value}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{copy('reviewNoChanges')}</p>
      )}
    </section>
  );
}
