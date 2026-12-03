import { useId, type ReactNode } from 'react';
import { t } from '@barghsa/i18n/admin-ui';
import { aiModelFormText } from '@barghsa/i18n/ai-model-forms';
import type { Model, budgetBody, modelBody } from '../lib/ai-model-form.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export type ModelReviewSnapshot = {
  body: Omit<ReturnType<typeof modelBody>, 'apiToken'>;
  previous: Model | null;
  token: 'keep' | 'replace' | 'clear';
};
export type BudgetReviewSnapshot = {
  body: ReturnType<typeof budgetBody>;
  previous: Model['budget'];
};

type Row = { label: string; previous: string; proposed: string };

export default function AiModelSaveReview({
  model,
  budget,
  limitReached,
}: {
  model: ModelReviewSnapshot | null;
  budget: BudgetReviewSnapshot | null;
  limitReached: boolean;
}) {
  const id = useId();
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const label = (key: string) => t(`admin.aiModels.${key}`, locale);
  const copy = (key: Parameters<typeof aiModelFormText>[0]) => aiModelFormText(key, locale);

  function rows(fields: Row[], compare: boolean) {
    return (
      <dl className={compare ? 'divide-y' : 'grid grid-cols-2 gap-x-2'}>
        {fields.map((field) => (
          <div key={field.label} className="min-w-0 space-y-1 px-3 py-2">
            <dt className="text-xs font-medium text-muted-foreground">{field.label}</dt>
            <dd className={compare ? 'grid grid-cols-2 gap-2' : undefined}>
              {compare && (
                <div className="min-w-0">
                  <span className="sr-only">{copy('reviewSaved')} </span>
                  <bdi>{field.previous}</bdi>
                </div>
              )}
              <div className={compare ? 'min-w-0 border-s ps-2 font-medium' : 'font-medium'}>
                {compare && <span className="sr-only">{copy('reviewProposed')} </span>}
                <bdi>{field.proposed}</bdi>
              </div>
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  function comparison(content: ReactNode, compare: boolean) {
    return (
      <div
        role="region"
        aria-labelledby={id}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for this review.
        tabIndex={0}
        className="max-h-[min(24rem,40dvh)] divide-y overflow-y-auto overscroll-y-contain rounded-lg border bg-muted/25 text-sm wrap-anywhere focus-visible:outline focus-visible:outline-offset-2"
      >
        {compare && (
          <div
            aria-hidden="true"
            className="sticky top-0 z-10 grid grid-cols-2 gap-2 bg-card px-3 py-2 text-xs font-medium text-muted-foreground"
          >
            <span>{copy('reviewSaved')}</span>
            <span className="border-s ps-2">{copy('reviewProposed')}</span>
          </div>
        )}
        {content}
      </div>
    );
  }

  if (model) {
    const { body, previous, token } = model;
    const providerName = (provider: Model['providerType']) =>
      label(provider === 'anthropic' ? provider : 'openai');
    const fields = [
      { label: label('name'), previous: previous?.title ?? '', proposed: body.title },
      {
        label: label('provider'),
        previous: previous ? providerName(previous.providerType) : '',
        proposed: providerName(body.providerType),
      },
      { label: label('baseUrl'), previous: previous?.baseUrl ?? '', proposed: body.baseUrl },
      { label: label('modelName'), previous: previous?.modelName ?? '', proposed: body.modelName },
    ];
    const defaults = [
      {
        label: label('maxTokens'),
        previous: previous ? numbers.number(previous.config.max_tokens) : '',
        proposed: numbers.number(body.config.max_tokens),
      },
      {
        label: label('temperature'),
        previous: previous ? String(previous.config.temperature) : '',
        proposed: String(body.config.temperature),
      },
    ];
    const changed = (field: Row) => field.previous !== field.proposed;
    const resetsTest =
      previous &&
      (fields.slice(1).some(changed) ||
        defaults.some(changed) ||
        token === 'replace' ||
        (token === 'clear' && !!previous.apiTokenMasked));
    const credential = {
      label: label('token'),
      previous: previous?.apiTokenMasked ? copy('reviewTokenStored') : label('noToken'),
      proposed:
        token === 'replace'
          ? copy('reviewTokenReplace')
          : previous?.apiTokenMasked
            ? label(token)
            : label('noToken'),
    };
    return (
      <div className="space-y-2">
        <h3 id={id} className="font-semibold wrap-anywhere" dir="auto">
          {previous?.title ?? body.title}
        </h3>
        {(!previous || resetsTest) && (
          <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
            {copy(previous ? 'reviewRetest' : 'reviewStartsDisabled')}
          </p>
        )}
        {comparison(
          <>
            {rows(
              [...fields.filter(previous ? changed : (_, index) => index > 0), credential],
              !!previous
            )}
            <section id="model-response-review" aria-labelledby={`${id}-response`}>
              <h4 id={`${id}-response`} className="bg-card px-3 py-2 text-xs font-medium">
                {copy('responseSettings')}
              </h4>
              {rows(defaults, !!previous)}
            </section>
          </>,
          !!previous
        )}
      </div>
    );
  }

  if (!budget) return null;
  const { body, previous } = budget;
  const currency = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    numberingSystem:
      numbers.numberStyle === 'western'
        ? 'latn'
        : numbers.numberStyle === 'persian' || locale === 'fa'
          ? 'arabext'
          : 'latn',
    maximumFractionDigits: 6,
  });
  const amount = (value?: number | null) =>
    value == null ? copy('budgetNoLimit') : currency.format(value / 1_000_000);
  const count = (value?: number | null) =>
    value == null ? copy('budgetNoLimit') : numbers.number(value);
  const active = body.monthlyTokenLimit !== null || body.monthlyCostLimitMicros !== null;
  const fields = [
    {
      label: copy('tokenLimit'),
      previous: count(previous?.monthlyTokenLimit),
      proposed: count(body.monthlyTokenLimit),
    },
    {
      label: copy('costLimit'),
      previous: amount(previous?.monthlyCostLimitMicros),
      proposed: amount(body.monthlyCostLimitMicros),
    },
    ...(active || previous
      ? [
          {
            label: label('budgetInputPrice'),
            previous: previous ? amount(previous.inputPricePerMillionMicros) : '',
            proposed: active ? amount(body.inputPricePerMillionMicros) : copy('reviewPriceRemoved'),
          },
          {
            label: label('budgetOutputPrice'),
            previous: previous ? amount(previous.outputPricePerMillionMicros) : '',
            proposed: active
              ? amount(body.outputPricePerMillionMicros)
              : copy('reviewPriceRemoved'),
          },
        ]
      : []),
  ];
  return (
    <div id="model-budget-review" className="space-y-2">
      <h3 id={id} className="font-semibold">
        {copy('budgetReview')}
      </h3>
      {comparison(
        <>
          {limitReached && <p className="px-3 py-2 text-sm">{copy('budgetLimitReached')}</p>}
          {rows(fields, !!previous)}
        </>,
        !!previous
      )}
    </div>
  );
}
