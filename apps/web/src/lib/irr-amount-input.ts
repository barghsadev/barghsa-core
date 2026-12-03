/** Map localized digits and remove only complete thousands groups. */
export function normalizeIrrAmountDigits(raw: string): string {
  const digits = raw
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .trim();
  return /^[0-9]{1,3}(?:[,٬][0-9]{3})+$/.test(digits) ? digits.replace(/[,٬]/g, '') : digits;
}
