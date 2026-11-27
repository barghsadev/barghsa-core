import { normalizeProfileDigits } from './profile-digits.js';

/** Accept complete thousands groups while retaining malformed text for validation. */
export function normalizeElectricityQuantity(raw: string): string {
  const value = normalizeProfileDigits(raw);
  const trimmed = value.trim();
  return /^\d{1,3}(?:[,٬]\d{3})+$/.test(trimmed) ? trimmed.replace(/[,٬]/g, '') : value;
}
