import { normalizeIrrAmountDigits } from './irr-amount-input.js';

/** Apply the same amount normalization without moving the selection to the end of the input. */
export function normalizeIrrAmountField(input: HTMLInputElement): string {
  const { value, selectionStart, selectionEnd, selectionDirection } = input;
  const normalized = normalizeIrrAmountDigits(value);
  if (normalized === value) return normalized;

  input.value = normalized;
  if (selectionStart !== null && selectionEnd !== null) {
    const removesGrouping = normalized.length < value.trim().length;
    const position = (offset: number) => {
      const prefix = value.slice(0, offset).trimStart();
      const length = removesGrouping ? prefix.replace(/[,٬]/g, '').length : prefix.length;
      return Math.min(length, normalized.length);
    };
    input.setSelectionRange(
      position(selectionStart),
      position(selectionEnd),
      selectionDirection ?? undefined
    );
  }
  return normalized;
}
