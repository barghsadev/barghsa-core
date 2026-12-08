import type { ContractFinancialReview } from '@barghsa/shared/finance';
import { FinancialReviewSummary } from '@barghsa/ui';
import { contractText } from '@barghsa/i18n/contracts';
import { tInvoiceFinancialReview as invoiceText } from '@barghsa/i18n/invoice-financial-review';
import { useLocale } from '../hooks/useLocale.js';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { invoiceFinancialReviewRows } from './InvoiceFinancialReviewRows.js';
import { ContractTerms } from './ContractTerms.js';
import { RecordEditorDisclosure } from './RecordEditorLayout.js';

export function ContractFinancialReviewSummary({
  review,
  formatDate,
  standalone = false,
}: {
  review: ContractFinancialReview;
  formatDate: (value: string) => string;
  standalone?: boolean;
}) {
  const locale = useLocale();
  const numbers = useFinancialFormatting(locale);
  const word = (key: string) => contractText(key, locale);
  const data = review.data;
  const invoice = data.initialInvoice;
  const collected = { label: word('paymentNow'), value: numbers.reviewMoney(data.payment.amount) };
  const Heading = standalone ? 'h2' : 'h3';
  const date = (value: string | null) => (value === null ? word('noValue') : formatDate(value));
  const rows = [
    { id: 'published', label: word('publishedAt'), value: formatDate(data.contract.publishedAt) },
    ...(['signatureRequired', 'paymentRequired', 'serviceStartRequired'] as const).map((key) => ({
      id: key,
      label: word(`rule.${key}`),
      value: word(data.activation[key] ? 'yes' : 'no'),
    })),
    {
      id: 'start',
      label: word('prerequisite.serviceStart'),
      value: date(data.activation.serviceStartsAt),
    },
    { id: 'end', label: word('serviceEndsAt'), value: date(data.activation.serviceEndsAt) },
    {
      id: 'refund',
      label: word('cancellationTitle'),
      value: invoiceText(
        data.cancellationRefund === 'full_wallet' ? 'fullWalletRefund' : 'staffRefund',
        locale
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      {data.contract.amendment ? (
        <p role="status" className="text-sm text-muted-foreground">
          {word(
            review.scope.action === 'contract.acceptance'
              ? data.activation.signatureRequired
                ? 'amendmentAcceptForSignatureNotice'
                : 'amendmentAcceptNotice'
              : 'amendmentSignatureNotice'
          )}
        </p>
      ) : null}
      <FinancialReviewSummary
        title={word('financialReview')}
        heading={Heading}
        compact
        totalFirst
        rows={[
          {
            id: 'profile',
            label: word('draftProfile'),
            value: data.profile.title || data.profile.id,
          },
          {
            id: 'version',
            label: word('version'),
            value: numbers.number(data.contract.versionNumber),
          },
        ]}
        {...(invoice
          ? {
              totalContent: (
                <dl className="grid gap-3 divide-y border-b bg-muted px-4 py-3 sm:grid-cols-2 sm:divide-y-0">
                  {[
                    collected,
                    {
                      label: word('initialInvoiceBalance'),
                      value: numbers.reviewMoney(invoice.invoice.remainingAmount),
                    },
                  ].map(({ label, value }) => (
                    <div key={label} className="min-w-0 space-y-1 not-last:pb-3 sm:not-last:pb-0">
                      <dt className="text-sm font-semibold">{label}</dt>
                      <dd className="break-words text-xl font-semibold tabular-nums">
                        <bdi>{value}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              ),
            }
          : { total: collected })}
        notice={
          <>
            <p>{word('financialReviewNotice')}</p>
            {!invoice && <p className="mt-1.5">{word('initialInvoiceMissing')}</p>}
          </>
        }
      >
        <div className="divide-y border-t">
          <RecordEditorDisclosure
            label={word('reviewActivationDetails')}
            className="mx-3 my-0 sm:mx-4"
          >
            <dl className="divide-y px-1 text-sm">
              {rows.map(({ id, label, value }) => (
                <div key={id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 font-medium wrap-anywhere">
                    <bdi>{value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          </RecordEditorDisclosure>
          {invoice && (
            <RecordEditorDisclosure
              label={word('reviewLinkedInvoiceDetails')}
              className="mx-3 my-0 sm:mx-4"
            >
              <FinancialReviewSummary
                title={word('initialInvoiceLinked')}
                heading={Heading}
                compact
                rows={invoiceFinancialReviewRows(invoice, locale, numbers, formatDate)}
                total={{
                  label: invoiceText('remaining', locale),
                  value: numbers.reviewMoney(invoice.invoice.remainingAmount),
                }}
              />
            </RecordEditorDisclosure>
          )}
        </div>
      </FinancialReviewSummary>
      {data.signature && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {[data.signature.originalDocument, data.signature.signedDocument].map(
            (document, index) =>
              document ? (
                <section
                  key={document.id}
                  className="flex min-w-0 flex-col gap-2 rounded-lg border bg-muted/25 px-3 py-2.5 only:col-span-full"
                >
                  <h3 className="text-sm font-medium">
                    {word(index === 0 ? 'approvedOriginal' : 'approvedSigned')}
                  </h3>
                  <p className="text-sm wrap-anywhere">
                    <bdi>{document.originalName}</bdi>
                  </p>
                  <dl>
                    <dt className="text-xs text-muted-foreground">{word('documentChecksum')}</dt>
                    <dd dir="ltr" className="font-mono text-xs wrap-anywhere">
                      {document.checksum}
                    </dd>
                  </dl>
                </section>
              ) : null
          )}
        </div>
      )}
      <section aria-label={word('terms')} className="space-y-3 rounded-xl border bg-card p-4">
        <Heading className="text-sm font-semibold">{word('terms')}</Heading>
        <ContractTerms value={data.contract.content} />
      </section>
    </div>
  );
}
