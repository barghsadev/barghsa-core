import { evaluateInvoiceBankReceiptClientFile } from '@barghsa/shared/finance/browser';

export { normalizeIrrAmountDigits } from './irr-amount-input.js';

export function isAllowedInvoiceReceiptFile(file: File): boolean {
  return evaluateInvoiceBankReceiptClientFile({
    name: file.name,
    type: file.type,
    size: file.size,
  }).ok;
}
