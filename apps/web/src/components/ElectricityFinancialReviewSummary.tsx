import { ChevronDownIcon } from 'lucide-react';
import { t } from '@barghsa/i18n/workspace';
import type { Locale } from '@barghsa/i18n/auth';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formatToman } from '@barghsa/i18n/numbers';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

type ElectricityLine = {
  systemKey: string;
  quantityKwh: string;
  unitPriceIrR: string;
  subtotalIrR: string;
  discountIrR: string;
  vatIrR: string;
  totalIrR: string;
};

type ElectricityPrice = {
  lines: ElectricityLine[];
  subtotalIrR?: string;
  discountIrR: string;
  vatIrR: string;
  totalIrR: string;
};

function electricityPriceRows(
  quote: ElectricityPrice,
  locale: Locale,
  formatMoney: (value: string) => string,
  formatQuantity: (value: string) => string,
  showSubtotal: boolean
) {
  return [
    ...quote.lines.map((line) => ({
      id: line.systemKey,
      label: `${t(`electricity.catalogue.${line.systemKey}`, locale)} · ${formatQuantity(line.quantityKwh)} kWh × ${formatMoney(line.unitPriceIrR)}`,
      value: (
        <>
          {t('electricity.order.lineTotal', locale)}: {formatMoney(line.totalIrR)}
          {(line.discountIrR !== '0' || line.vatIrR !== '0') && (
            <small className="block text-muted-foreground">
              {formatMoney(line.subtotalIrR)} · −{formatMoney(line.discountIrR)} · +
              {formatMoney(line.vatIrR)} {t('electricity.order.vat', locale)}
            </small>
          )}
        </>
      ),
    })),
    ...(showSubtotal && quote.subtotalIrR !== undefined
      ? [
          {
            id: 'subtotal',
            label: t('electricity.order.detail.subtotal', locale),
            value: formatMoney(quote.subtotalIrR),
          },
        ]
      : []),
    {
      id: 'discount',
      label: t('electricity.order.discount', locale),
      value: formatMoney(quote.discountIrR),
    },
    {
      id: 'vat',
      label: t('electricity.order.vat', locale),
      value: formatMoney(quote.vatIrR),
    },
  ];
}

export function ElectricityFinancialReviewSummary({
  quote,
  locale,
  expandable = false,
  revision,
}: {
  quote: ElectricityPrice;
  locale: Locale;
  expandable?: boolean;
  revision?: {
    currentTotal: string;
    labels: { comparison: string; increase: string; decrease: string; unchanged: string };
  };
}) {
  const numbers = useNumberFormatting(locale);
  const rials = numbers.money(quote.totalIrR);
  const irrAmount = /^\d{1,40}$/;
  const difference =
    revision && irrAmount.test(revision.currentTotal) && irrAmount.test(quote.totalIrR)
      ? BigInt(quote.totalIrR) - BigInt(revision.currentTotal)
      : null;
  const revisionText = (key: string) => t(`electricity.order.revision.${key}`, locale);
  const totalLabel = revision ? revisionText('revisedTotal') : t('electricity.order.total', locale);
  const rows = (
    <dl className="divide-y divide-border px-4 text-sm">
      {electricityPriceRows(quote, locale, numbers.money, numbers.irrDigits, !!revision).map(
        (row) => (
          <div
            key={row.id}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
          >
            <dt className="min-w-0 wrap-anywhere">{row.label}</dt>
            <dd className="min-w-0 break-words font-medium tabular-nums">
              <bdi>{row.value}</bdi>
            </dd>
          </div>
        )
      )}
    </dl>
  );
  return (
    <section
      aria-label={revision?.labels.comparison ?? totalLabel}
      className="min-w-0 rounded-xl border bg-card"
    >
      <dl className="grid grid-cols-2 rounded-lg bg-primary/5">
        <div className="col-span-full px-4 py-3">
          <dt className="text-sm font-semibold">{totalLabel}</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 wrap-anywhere tabular-nums">
            <bdi className="min-w-0 text-xl font-semibold">{rials}</bdi>
            {rials !== '—' && (
              <bdi className="min-w-0 text-sm text-muted-foreground">
                {formatToman(quote.totalIrR, locale, { numberStyle: numbers.numberStyle })}{' '}
                {confirmationText('toman', locale)}
              </bdi>
            )}
          </dd>
        </div>
        {revision && (
          <div
            className={`min-w-0 space-y-1 border-t px-4 py-2.5 text-sm ${difference === null ? 'col-span-full' : ''}`}
          >
            <dt className="text-xs text-muted-foreground">{revisionText('currentTotal')}</dt>
            <dd className="font-medium tabular-nums wrap-anywhere">
              <bdi>{numbers.money(revision.currentTotal)}</bdi>
            </dd>
          </div>
        )}
        {revision && difference !== null && (
          <div className="min-w-0 space-y-1 border-s border-t px-4 py-2.5 text-sm">
            <dt className="text-xs text-muted-foreground">
              {difference > 0n
                ? revision.labels.increase
                : difference < 0n
                  ? revision.labels.decrease
                  : revision.labels.unchanged}
            </dt>
            <dd className="font-semibold tabular-nums wrap-anywhere">
              <bdi>{numbers.money(difference < 0n ? -difference : difference)}</bdi>
            </dd>
          </div>
        )}
      </dl>
      <div className="border-t">
        {expandable ? (
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-b-xl px-4 text-sm font-medium text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              {revision ? revisionText('breakdown') : t('electricity.order.detail.lines', locale)}
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
              />
            </summary>
            <div className="border-t">{rows}</div>
          </details>
        ) : (
          rows
        )}
      </div>
      {revision && (
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
          {revisionText('replacesInvoice')}
        </p>
      )}
    </section>
  );
}
