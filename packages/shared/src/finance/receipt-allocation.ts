export const receiptAllocationErrors = {
  BAD_RECEIPT_AMOUNT: () => 'Receipt amount must be a positive integer IRR value',
  BAD_REMAINING: () => 'Invoice remaining must be a non-negative integer IRR value',
} as const;

export interface ReceiptAgainstInvoiceAllocation {
  invoiceAllocation: bigint;
  walletCreditAmount: bigint;
  isOverpayment: boolean;
}

/** Apply a receipt up to the invoice balance and credit any excess separately. */
export function allocateReceiptAgainstInvoice(input: {
  receiptAmount: bigint;
  remaining: bigint;
}): ReceiptAgainstInvoiceAllocation {
  if (input.receiptAmount <= 0n) {
    throw new RangeError(receiptAllocationErrors.BAD_RECEIPT_AMOUNT());
  }
  if (input.remaining < 0n) {
    throw new RangeError(receiptAllocationErrors.BAD_REMAINING());
  }
  const invoiceAllocation =
    input.receiptAmount < input.remaining ? input.receiptAmount : input.remaining;
  const walletCreditAmount = input.receiptAmount - invoiceAllocation;
  return {
    invoiceAllocation,
    walletCreditAmount,
    isOverpayment: walletCreditAmount > 0n,
  };
}
