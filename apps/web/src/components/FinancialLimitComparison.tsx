import { Currency } from './Currency.js';

export function FinancialLimitComparison({
  current,
  proposed,
  currentLabel,
  proposedLabel,
  currentDetail,
  currentTestId,
  proposedId,
}: {
  current: number;
  proposed: number | null;
  currentLabel: string;
  proposedLabel: string;
  currentDetail?: string;
  currentTestId?: string;
  proposedId?: string;
}) {
  return (
    <dl className="grid min-w-0 grid-cols-2 overflow-hidden rounded-lg border text-sm">
      <div className="min-w-0 space-y-1 bg-muted/35 px-3 py-2.5" data-testid={currentTestId}>
        <dt className="text-muted-foreground">{currentLabel}</dt>
        <dd className="font-medium">
          <Currency amount={current} showToman className="[&>span]:block" />
        </dd>
        {currentDetail && <dd className="text-xs text-muted-foreground">{currentDetail}</dd>}
      </div>
      <div className="min-w-0 space-y-1 border-s bg-primary/5 px-3 py-2.5">
        <dt className="text-muted-foreground">{proposedLabel}</dt>
        <dd id={proposedId} className="font-semibold">
          {proposed === null ? (
            '—'
          ) : (
            <Currency amount={proposed} showToman className="[&>span]:block" />
          )}
        </dd>
      </div>
    </dl>
  );
}
