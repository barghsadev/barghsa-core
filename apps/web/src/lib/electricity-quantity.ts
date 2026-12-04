import { normalizeProfileDigits } from './profile-digits.js';

/** Accept complete thousands groups while retaining malformed text for validation. */
export function normalizeElectricityQuantity(raw: string): string {
  const value = normalizeProfileDigits(raw);
  const trimmed = value.trim();
  return /^\d{1,3}(?:[,٬]\d{3})+$/.test(trimmed) ? trimmed.replace(/[,٬]/g, '') : value;
}

export const isPositiveElectricityQuantity = (value: unknown): value is string =>
  typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value);

export const isIncreasePercentage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1000;

export function maximumIncreaseQuantity(original: string, percentage: number) {
  const maximum = BigInt(original) + (BigInt(original) * BigInt(percentage)) / 100n;
  return (maximum < 9_223_372_036_854_775_807n ? maximum : 9_223_372_036_854_775_807n).toString();
}

export function increaseQuantityBounds(original: unknown, percentage: unknown) {
  if (!isPositiveElectricityQuantity(original) || !isIncreasePercentage(percentage)) return null;
  const minimum = BigInt(original) + 1n;
  const maximum = maximumIncreaseQuantity(original, percentage);
  return minimum <= BigInt(maximum) ? { minimum, maximum } : null;
}

export function validIncreaseQuantity(raw: string, original: string, maximum: string) {
  const value = raw.trim();
  return (
    isPositiveElectricityQuantity(value) &&
    BigInt(value) > BigInt(original) &&
    BigInt(value) <= BigInt(maximum)
  );
}
