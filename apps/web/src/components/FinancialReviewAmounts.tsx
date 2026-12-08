export function FinancialReviewAmounts({
  amounts,
}: {
  amounts: readonly [{ label: string; value: string }, { label: string; value: string }];
}) {
  return (
    <dl className="grid gap-3 divide-y border-b bg-muted px-4 py-3 sm:grid-cols-2 sm:divide-y-0">
      {amounts.map(({ label, value }) => (
        <div key={label} className="min-w-0 space-y-1 not-last:pb-3 sm:not-last:pb-0">
          <dt className="text-sm font-semibold">{label}</dt>
          <dd className="break-words text-xl font-semibold tabular-nums">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}
