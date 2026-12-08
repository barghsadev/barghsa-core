import type { ReactNode } from 'react';
import { receiptReviewDetails } from '../lib/receipt-review-text.js';

export function ReceiptReviewDisclosure({
  locale,
  rows,
}: {
  locale: 'en' | 'fa';
  rows: { id: string; label: string; value: ReactNode }[];
}) {
  if (!rows.length) return null;

  return (
    <details className="border-t px-4">
      <summary className="cursor-pointer rounded-sm py-3 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring">
        {receiptReviewDetails[locale]}
      </summary>
      <dl className="divide-y pb-2 text-sm">
        {rows.map(({ id, label, value }) => (
          <div key={id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
            <dt className="min-w-0 text-muted-foreground wrap-anywhere">{label}</dt>
            <dd className="min-w-0 font-medium wrap-anywhere">
              <bdi>{value}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
