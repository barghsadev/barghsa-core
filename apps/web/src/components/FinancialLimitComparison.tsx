import { Currency } from './Currency.js';

export function FinancialLimitComparison({
  current,
  proposed,
  currentLabel,
  proposedLabel,
  currentDetail,
  currentId,
  currentTestId,
  proposedId,
  effect,
}: {
  current: number;
  proposed: number | null;
  currentLabel: string;
  proposedLabel: string;
  currentDetail?: string;
  currentId?: string;
  currentTestId?: string;
  proposedId?: string;
  effect?: { text: string; warning: boolean; id?: string } | undefined;
}) {
  return (
    <div className="@container min-w-0 overflow-hidden rounded-lg border">
      <dl className={proposed === null ? 'text-sm' : 'grid text-sm @min-[21rem]:grid-cols-2'}>
        <div className="min-w-0 space-y-1 bg-muted/35 px-3 py-2.5" data-testid={currentTestId}>
          <dt className="text-muted-foreground">{currentLabel}</dt>
          <dd id={currentId} className="font-medium">
            <Currency amount={current} showToman className="[&>span]:block" />
          </dd>
          {currentDetail && <dd className="text-xs text-muted-foreground">{currentDetail}</dd>}
        </div>
        {proposed !== null && (
          <div className="min-w-0 space-y-1 border-t bg-primary/5 px-3 py-2.5 @min-[21rem]:border-s @min-[21rem]:border-t-0">
            <dt className="text-muted-foreground">{proposedLabel}</dt>
            <dd id={proposedId} className="font-semibold">
              <Currency amount={proposed} showToman className="[&>span]:block" />
            </dd>
          </div>
        )}
      </dl>
      {effect && (
        <p
          id={effect.id}
          role="note"
          className={`border-t px-3 py-2 text-sm ${effect.warning ? 'bg-warning-soft text-foreground' : 'text-muted-foreground'}`}
        >
          {effect.text}
        </p>
      )}
    </div>
  );
}
