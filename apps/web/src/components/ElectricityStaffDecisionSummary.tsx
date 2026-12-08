import { t } from '@barghsa/i18n/admin-ui';
import { t as appText, type Locale } from '@barghsa/i18n/app';
import type { ElectricityStaffDecisionReviewData } from '@barghsa/shared/finance';
import { FinancialReviewSummary } from '@barghsa/ui';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordEditorDisclosure, RecordTextDisclosure } from './RecordEditorLayout.js';

export interface ElectricityStaffPriceLine {
  systemKey: string;
  quantityKwh: string;
  unitPriceIrR: string;
  subtotalIrR?: string;
  discountIrR?: string;
  netIrR: string;
  vatIrR: string;
}

export function ElectricityStaffDecisionSummary({
  decision,
  lines,
  period,
  contractText,
  locale,
}: {
  decision: ElectricityStaffDecisionReviewData;
  lines: ElectricityStaffPriceLine[];
  period: string;
  contractText: string | undefined;
  locale: Locale;
}) {
  const numbers = useNumberFormatting(locale);
  const copy = (key: string) => t(`admin.electricityOrders.${key}`, locale);
  const row = (id: string, value: string) => ({ id, label: copy(id), value });
  const rows = [
    row('reviewOutcome', copy(`reviewOutcome.${decision.outcome}`)),
    row('reviewInvoiceState', appText(`invoices.state.${decision.invoiceState}`, locale)),
    row('paid', numbers.money(decision.paidAmount)),
    ...(decision.refundAmount !== '0'
      ? [row('reviewRefund', numbers.money(decision.refundAmount))]
      : []),
    ...(decision.releasesGiftCode ? [row('reviewGiftCode', copy('reviewGiftCodeRelease'))] : []),
    row('customer', decision.customerName),
    row('period', period),
    row('quantity', `${numbers.irrDigits(decision.totalKwh)} kWh`),
    row('reviewContractVersion', numbers.number(decision.versionNumber)),
  ];

  return (
    <FinancialReviewSummary
      compact
      totalFirst
      title={copy('reviewTitle')}
      rows={rows}
      total={{ label: copy('price'), value: numbers.money(decision.invoiceTotal) }}
      notice={
        <div className="space-y-2">
          {decision.reason ? (
            <dl className="space-y-1 text-sm">
              <dt className="font-medium text-muted-foreground">{copy('reviewReason')}</dt>
              <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                {decision.reason}
              </dd>
            </dl>
          ) : (
            <p>{copy('reviewNotice')}</p>
          )}
          {lines.length > 0 && (
            <RecordEditorDisclosure label={copy('products')} className="m-0 sm:mx-0">
              <dl className="divide-y rounded-md border px-3 text-sm">
                {lines.map((line) => (
                  <div key={line.systemKey} className="space-y-1 py-2">
                    <dt className="font-semibold wrap-anywhere">
                      {copy(`product.${line.systemKey}`)} ·{' '}
                      <bdi>{numbers.irrDigits(line.quantityKwh)} kWh</bdi>
                    </dt>
                    <dd className="flex flex-wrap gap-x-3 gap-y-1">
                      <span>
                        {copy('unitPrice')}: <bdi>{numbers.money(line.unitPriceIrR)}</bdi>
                      </span>
                      {line.discountIrR && (
                        <span>
                          {copy('discount')}: <bdi>{numbers.money(line.discountIrR)}</bdi>
                        </span>
                      )}
                      <span>
                        {copy('vat')}: <bdi>{numbers.money(line.vatIrR)}</bdi>
                      </span>
                      <span>
                        {copy('lineTotal')}: <bdi>{numbers.money(line.netIrR)}</bdi>
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </RecordEditorDisclosure>
          )}
          {contractText && (
            <RecordTextDisclosure label={copy('reviewContractText')} text={contractText} />
          )}
        </div>
      }
    />
  );
}
