import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function TableCellDetails({
  fields,
  icon: Icon,
}: {
  fields: readonly { id: string; label: string; value: ReactNode }[];
  icon?: LucideIcon | undefined;
}) {
  return (
    <div data-slot="table-cell-details" className="flex min-w-36 items-start gap-2.5">
      {Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <dl className="min-w-0 space-y-1">
        {fields.map(({ id, label, value }) => (
          <div key={id} className="flex flex-wrap items-baseline gap-x-2">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="min-w-0 wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
