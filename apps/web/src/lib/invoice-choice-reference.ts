import { isInvoiceUuid } from './invoice-uuid.js';

function compactReference(id: string): string {
  return isInvoiceUuid(id) ? `${id.slice(0, 8)}…${id.slice(-12)}` : id;
}

export function invoiceReference(id: string, full = false): string {
  const value = id.trim().toUpperCase();
  return `\u2066${full ? value : compactReference(value)}\u2069`;
}

export function invoiceChoiceReferences(ids: readonly string[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const id of ids) {
    const label = invoiceReference(id);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return new Map(
    ids.map((id) => [id, invoiceReference(id, counts.get(invoiceReference(id))! > 1)])
  );
}
