import { Fragment, type ReactNode } from 'react';
import { cn, ScrollArea } from '@barghsa/ui';
export { TableCellDetails } from './TableCellDetails.js';

export interface HistoryColumn<Item> {
  id: string;
  label: ReactNode;
  render: (item: Item) => ReactNode;
  actions?: boolean;
}

/** URL filters/sorting own the data; this table only presents the loaded cursor pages. */
export function HistoryTable<Item>({
  caption,
  items,
  columns,
  rowKey,
  renderExpandedRow,
}: {
  caption: string;
  items: readonly Item[];
  columns: readonly HistoryColumn<Item>[];
  rowKey: (item: Item) => string;
  renderExpandedRow?: ((item: Item) => ReactNode) | undefined;
}) {
  const orderedColumns = [
    ...columns.filter((column) => !column.actions),
    ...columns.filter((column) => column.actions),
  ];
  return (
    <ScrollArea
      role="region"
      aria-label={caption}
      scrollbarOrientation="horizontal"
      className={cn(
        'min-w-0 max-w-full rounded-xl border bg-card',
        renderExpandedRow && '@container'
      )}
    >
      <table className="w-full text-start text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b bg-muted/40">
          <tr>
            {orderedColumns.map((column) => (
              <th
                key={column.id}
                scope="col"
                data-table-actions={column.actions ? '' : undefined}
                className="whitespace-nowrap px-4 py-3 text-start font-medium"
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => {
            const expanded = renderExpandedRow?.(item);
            return (
              <Fragment key={rowKey(item)}>
                <tr className="hover:bg-muted/40 focus-within:bg-muted/40">
                  {orderedColumns.map((column, index) => {
                    const Cell = index === 0 ? 'th' : 'td';
                    return (
                      <Cell
                        key={column.id}
                        scope={index === 0 ? 'row' : undefined}
                        data-table-actions={column.actions ? '' : undefined}
                        className={cn(
                          'px-4 py-3 text-start align-top',
                          !column.actions && 'min-w-28',
                          index === 0 && 'font-semibold'
                        )}
                      >
                        {column.render(item)}
                      </Cell>
                    );
                  })}
                </tr>
                {expanded && (
                  <tr>
                    <td colSpan={orderedColumns.length}>
                      <div className="sticky start-0 w-[100cqi] px-3 py-2">{expanded}</div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </ScrollArea>
  );
}
