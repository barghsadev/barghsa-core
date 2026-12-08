import type { ReactNode } from 'react';
import { FinancialReviewSummary } from '@barghsa/ui';
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingStaffReview } from '@barghsa/i18n/saving-staff-review';
import { t } from '@barghsa/i18n/workspace';
import type { SavingAddressAmendmentReview } from '@barghsa/shared/finance';
import type { SavingOperationReview } from '../lib/saving-staff-operation-form.js';
import {
  RecordEditorDisclosure,
  RecordTextDisclosure,
  RecordTextPreview,
  recordEditorSurface,
} from './RecordEditorLayout.js';
import { SavingAddressCard, SavingFulfillmentSite } from './SavingFulfillmentSite.js';
import { FinancialReviewDisclosure } from './FinancialReviewDisclosure.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

function savingStaffCopy(locale: ReturnType<typeof useLocale>) {
  return (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
}

function reviewPriceLines(snapshot: Record<string, unknown>) {
  return Array.isArray(snapshot.lines)
    ? snapshot.lines.filter(
        (
          line
        ): line is {
          title: { fa: string; en: string };
          amountIrR: string;
          discountIrR: string;
          netIrR: string;
          vatIrR: string;
        } =>
          !!line &&
          typeof line === 'object' &&
          !!line.title &&
          typeof line.title.fa === 'string' &&
          typeof line.title.en === 'string' &&
          ['amountIrR', 'discountIrR', 'netIrR', 'vatIrR'].every(
            (key) => typeof line[key] === 'string'
          )
      )
    : [];
}

function SavingStageSummary({
  review,
}: {
  review: Extract<SavingOperationReview, { kind: 'stage' }>;
}) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  const stage = review.value.data;
  const agreementLabel = copy('staffStageReviewAgreement');
  return (
    <section aria-label={copy('staffStageReviewTitle')} className={recordEditorSurface}>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
          <div className="min-w-0 space-y-1">
            <dt className="text-muted-foreground">{copy('staffStageReviewStage')}</dt>
            <dd className="font-medium">{copy(stage.stage)}</dd>
          </div>
          <div className="min-w-0 space-y-1 border-s ps-3">
            <dt className="text-muted-foreground">
              {copy(stage.nextStage ? 'staffStageReviewNext' : 'staffStageReviewOrderStatus')}
            </dt>
            <dd className="font-semibold">{copy(stage.nextStage ?? stage.commercialStatus)}</dd>
          </div>
          <div className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t pt-2">
            <dt className="text-muted-foreground">{copy('staffStageReviewTransition')}</dt>
            <dd className="font-medium">
              {copy(stage.currentStatus === 'in_progress' ? 'inProgress' : stage.currentStatus)}
              {locale === 'fa' ? ' ← ' : ' → '}
              {copy(stage.nextStatus)}
            </dd>
          </div>
        </dl>
        <SavingFulfillmentSite site={stage} />
        <dl className="space-y-3 text-sm">
          {(
            [
              ['staffStageReviewNote', stage.explanation],
              ['staffHandover', stage.handoverDescription],
            ] as const
          ).map(
            ([label, value]) =>
              (label === 'staffStageReviewNote' || value) && (
                <div key={label} className="min-w-0 space-y-1">
                  <dt className="text-muted-foreground">{copy(label)}</dt>
                  <dd className="whitespace-pre-wrap wrap-anywhere text-start" dir="auto">
                    {value}
                  </dd>
                </div>
              )
          )}
        </dl>
        <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-2 text-sm tabular-nums">
          {(
            [
              ['staffStageInvoiceTotal', stage.invoiceTotalIrR],
              ['staffStagePaidAmount', stage.paidAmountIrR],
            ] as const
          ).map(([label, amount]) => (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2" key={label}>
              <dt className="text-muted-foreground">{copy(label)}</dt>
              <dd className="font-medium">
                <bdi>{money.money(amount)}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="border-t">
        <RecordEditorDisclosure label={copy('staffStageReviewDetails')}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {(
              [
                ['customer', stage.customerName],
                ['staffReviewProfile', stage.profileName],
                ['staffContract', copy(stage.contractState)],
                ['staffInvoice', t(`invoices.state.${stage.invoiceState}`, locale)],
              ] as const
            ).map(([label, value]) => (
              <div className="min-w-0 space-y-1" key={label}>
                <dt className="text-muted-foreground">{copy(label)}</dt>
                <dd className="wrap-anywhere text-start" dir="auto">
                  {value}
                </dd>
              </div>
            ))}
            <div className="col-span-2 min-w-0 space-y-1 border-t pt-3">
              <dt className="text-muted-foreground">{agreementLabel}</dt>
              <dd>
                <RecordTextPreview label={agreementLabel} text={stage.agreementSnapshot} />
              </dd>
            </div>
          </dl>
        </RecordEditorDisclosure>
      </div>
    </section>
  );
}

export function SavingStaffOperationSummary({ review }: { review: SavingOperationReview }) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  if (review.kind === 'stage') return <SavingStageSummary review={review} />;
  const decision = review.value.data;
  const row = (id: string, value: ReactNode) => ({ id, label: copy(id), value });
  const hasRefund = decision.refundAmount !== '0';
  const total = row('staffTotal', money.money(decision.invoiceTotal));
  const rows = [
    row('staffReviewOutcome', copy(`staffReviewOutcome.${decision.outcome}`)),
    ...(hasRefund ? [total] : []),
    row('staffPaid', money.money(decision.paidAmount)),
    row('staffReviewProfile', decision.profileName),
    ...(decision.customerName === decision.profileName
      ? []
      : [row('customer', decision.customerName)]),
    row('staffBill', decision.billIdentifier),
    row('stepHardware', decision.hardwareTitle[locale]),
    ...(decision.refundedAmount !== '0'
      ? [row('staffReviewRefunded', money.money(decision.refundedAmount))]
      : []),
    ...(decision.pendingRefundAmount !== '0'
      ? [row('staffReviewPendingRefund', money.money(decision.pendingRefundAmount))]
      : []),
    ...(decision.releasesGiftCode ? [row('giftCode', copy('staffReviewGiftRelease'))] : []),
  ];
  const details = [
    row('staffAddress', String(decision.addressSnapshot.full_address ?? '')),
    row('staffReviewContractVersion', money.number(decision.versionNumber)),
    row('staffInvoice', t(`invoices.state.${decision.invoiceState}`, locale)),
    ...reviewPriceLines(decision.pricingSnapshot).map((line, index) => ({
      id: `price-${index}`,
      label: line.title[locale],
      value: (
        <span className="space-y-1 text-sm">
          {(
            [
              ['staffPrice', line.amountIrR],
              ['discount', line.discountIrR],
              ['staffReviewNet', line.netIrR],
              ['vat', line.vatIrR],
            ] as const
          ).map(([label, amount]) => (
            <span className="block" key={label}>
              {copy(label)}: {money.money(amount)}
            </span>
          ))}
        </span>
      ),
    })),
  ];
  return (
    <FinancialReviewSummary
      title={copy('staffReviewTitle')}
      compact
      totalFirst
      rows={rows}
      total={hasRefund ? row('staffReviewRefund', money.money(decision.refundAmount)) : total}
      notice={
        decision.reason && (
          <dl className="space-y-1 text-sm">
            <dt className="font-medium">{t('invoices.activity.rejectionReason', locale)}</dt>
            <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
              {decision.reason}
            </dd>
          </dl>
        )
      }
    >
      <FinancialReviewDisclosure label={t('recordTable.orderTerms', locale)} rows={details} />
      <div className="border-t px-4 py-2.5">
        <RecordTextDisclosure
          text={decision.agreementSnapshot}
          label={copy('staffStageReviewAgreement')}
        />
      </div>
    </FinancialReviewSummary>
  );
}

export function SavingAddressReviewSummary({
  addressReview,
}: {
  addressReview: SavingAddressAmendmentReview;
}) {
  const locale = useLocale();
  const money = useNumberFormatting(locale);
  const copy = savingStaffCopy(locale);
  const data = addressReview.data;
  return (
    <div className="space-y-3">
      <section
        aria-label={copy('staffAddressReviewTitle')}
        data-slot="saving-address-comparison"
        className="space-y-3 rounded-xl border bg-card p-4 text-sm"
      >
        <h3 className="font-semibold">{copy('staffAddressReviewTitle')}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <SavingAddressCard
            label={copy('staffAddressReviewCurrent')}
            postalLabel={copy('staffAddressReviewPostal')}
            address={data.previousAddress}
          />
          <SavingAddressCard
            label={copy('staffAddressReviewReplacement')}
            postalLabel={copy('staffAddressReviewPostal')}
            address={data.replacementAddress}
          />
        </div>
        <dl className="space-y-1">
          <dt className="font-semibold">{copy('staffAmendReason')}</dt>
          <dd dir="auto" className="whitespace-pre-wrap wrap-anywhere">
            {data.reason}
          </dd>
        </dl>
        <p className="text-muted-foreground">{copy('staffAddressReviewOutcome')}</p>
      </section>
      <FinancialReviewSummary
        compact
        title={copy('staffReviewTitle')}
        rows={(
          [
            ['customer', data.customerName],
            ['staffReviewProfile', data.profileName],
            ['staffBill', data.billIdentifier],
            ['stepHardware', data.hardwareTitle[locale]],
            ['staffReviewContractVersion', money.number(data.versionNumber)],
            ['staffInvoice', t(`invoices.state.${data.invoiceState}`, locale)],
            ['staffPaid', money.money(data.paidAmountIrR)],
          ] as const
        ).map(([id, value]) => ({ id, label: copy(id), value }))}
        total={{
          label: copy('staffTotal'),
          value: money.money(data.invoiceTotalIrR),
        }}
        notice={
          <RecordTextDisclosure
            text={data.agreementSnapshot}
            label={copy('staffStageReviewAgreement')}
          />
        }
      />
    </div>
  );
}
