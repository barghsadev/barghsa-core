import { normalizeProfileDigits } from './profile-digits.js';

export const productTitleMaxLength = 300;
export const productDescriptionMaxLength = 4000;

export function catalogueInteger(raw: string): string | null {
  const normalized = normalizeProfileDigits(raw).trim();
  return /^\d{1,18}$/.test(normalized) ? BigInt(normalized).toString() : null;
}

export function catalogueConsumptionBound(raw: string): string | null {
  return raw.trim() ? catalogueInteger(raw) : '0';
}

export function validCatalogueConsumptionRange(min: string, max: string): boolean {
  return (min !== '0' || max !== '0') && (max === '0' || BigInt(min) <= BigInt(max));
}
