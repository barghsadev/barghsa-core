import { invoiceReceiptAllocationMessages } from '@barghsa/i18n/customer-receipt';
import type { Locale } from '@barghsa/i18n/app';
import { allocateReceiptAgainstInvoice } from '@barghsa/shared/finance/receipt-allocation';
import { cn } from '@barghsa/ui';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export function InvoiceReceiptAllocation({
  amount,
  remaining,
  locale,
  heading: Heading = 'h2',
  note,
  className,
}: {
  amount: bigint;
  remaining: bigint;
  locale: Locale;
  heading?: 'h2' | 'h3';
  note?: string;
  className?: string;
}) {
  const numbers = useNumberFormatting(locale);
  const copy = invoiceReceiptAllocationMessages[locale];
  const allocation = allocateReceiptAgainstInvoice({ receiptAmount: amount, remaining });
  const rows = [
    { label: copy.applied, amount: allocation.invoiceAllocation },
    { label: copy.remaining, amount: remaining - allocation.invoiceAllocation },
    ...(allocation.isOverpayment
      ? [{ label: copy.wallet, amount: allocation.walletCreditAmount }]
      : []),
  ];

  return (
    <section
      aria-label={copy.title}
      className={cn(
        '@container min-w-0 space-y-2 rounded-lg border bg-muted/25 px-3 py-2.5',
        className
      )}
    >
      <Heading className="text-sm font-semibold">{copy.title}</Heading>
      <dl
        className={cn(
          'grid gap-2',
          allocation.isOverpayment ? '@min-[27rem]:grid-cols-3' : '@min-[20rem]:grid-cols-2'
        )}
      >
        {rows.map(({ label, amount }) => (
          <div
            key={label}
            className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 @min-[27rem]:block"
          >
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-sm font-semibold wrap-anywhere tabular-nums">
              <bdi>{numbers.money(amount)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">{note ?? copy.note}</p>
    </section>
  );
}
