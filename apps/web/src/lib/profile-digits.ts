/** Preserve identifier strings and leading zeros when converting localized digits. */
export function normalizeProfileDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
}

/** Remove copied direction marks and digit grouping without discarding other input. */
export function stripDigitSeparators(value: string): string {
  return value
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
    .replace(/([0-9۰-۹٠-٩])[\s\p{Pd},٬]+(?=[0-9۰-۹٠-٩])/gu, '$1');
}

export function catalogueSearchText(value: string) {
  return normalizeProfileDigits(value)
    .trim()
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\s\u200c]+/g, ' ');
}
