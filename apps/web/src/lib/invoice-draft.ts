import { normalizeProfileDigits } from './profile-digits.js';
import { normalizeIrrAmountDigits } from './irr-amount-input.js';
export interface InvoiceDraftLine {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  vat: string;
}
export interface InvoiceDraftValues {
  profileId: string;
  reason: string;
  amount: string;
  direction: 'charge' | 'credit';
  lines: Record<string, InvoiceDraftLine>;
  lineOrder: string[];
}
export const maxInvoiceIrr = 9_223_372_036_854_775_807n;
export const invoiceDescriptionLimit = 1000;
export const invoiceCorrectionReasonLimit = 1000;
function invoiceDigits(value: string): string {
  return normalizeProfileDigits(value).replace('٫', '.');
}
export function invoiceQuantity(value: string): number | null {
  const digits = invoiceDigits(value);
  if (!/^\d{1,10}$/.test(digits)) return null;
  const quantity = Number(digits);
  return quantity >= 1 && quantity <= 2_147_483_647 ? quantity : null;
}
export function invoiceVatRate(value: string): number | null {
  const rate = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(invoiceDigits(value));
  if (!rate) return null;
  const basisPoints = Number(rate[1]) * 100 + Number((rate[2] ?? '').padEnd(2, '0'));
  return basisPoints <= 10000 ? basisPoints : null;
}
export function invoiceAdjustmentAmount(
  value: string,
  direction: InvoiceDraftValues['direction']
): bigint | null {
  const amount = normalizeIrrAmountDigits(value);
  if (!/^\d{1,19}$/.test(amount) || (direction !== 'charge' && direction !== 'credit')) return null;
  const magnitude = BigInt(amount);
  if (magnitude === 0n || magnitude > maxInvoiceIrr) return null;
  return direction === 'credit' ? -magnitude : magnitude;
}
export function blankInvoiceLine(): InvoiceDraftLine {
  return { id: crypto.randomUUID(), description: '', quantity: '1', unitPrice: '', vat: '0' };
}
function parseInvoiceLine(line: InvoiceDraftLine) {
  const count = invoiceQuantity(line.quantity);
  const basisPoints = invoiceVatRate(line.vat);
  const price = normalizeIrrAmountDigits(line.unitPrice);
  if (
    !line.description.trim() ||
    line.description.trim().length > invoiceDescriptionLimit ||
    count === null ||
    !/^\d{1,19}$/.test(price) ||
    basisPoints === null
  )
    return null;
  const amount = BigInt(price);
  if (amount > maxInvoiceIrr) return null;
  const subtotal = BigInt(count) * amount;
  const total = subtotal + (subtotal * BigInt(basisPoints) + 5000n) / 10000n;
  return {
    subtotal,
    total,
    line: {
      description: line.description.trim(),
      quantity: count,
      unitPrice: amount.toString(),
      vatRate: basisPoints,
      isTaxable: basisPoints > 0,
    },
  };
}
export function invoiceLineValues(line: InvoiceDraftLine) {
  const value = parseInvoiceLine(line);
  return value && value.total <= maxInvoiceIrr ? value : null;
}
export function inspectInvoiceDraft(lines: InvoiceDraftLine[]) {
  if (!lines.length || lines.length > 100) return { calculation: null, issue: 'lines' } as const;
  let subtotal = 0n,
    total = 0n;
  const parsed = [];
  for (const line of lines) {
    const value = parseInvoiceLine(line);
    if (!value) return { calculation: null, issue: 'lines' } as const;
    subtotal += value.subtotal;
    total += value.total;
    parsed.push(value.line);
  }
  if (total === 0n) return { calculation: null, issue: 'totalZero' } as const;
  if (total > maxInvoiceIrr) return { calculation: null, issue: 'totalLimit' } as const;
  return { calculation: { lines: parsed, subtotal, vat: total - subtotal, total }, issue: null };
}
