import { isValidDefaultDueDays } from '@barghsa/shared/finance/browser';
import { normalizeProfileDigits } from './profile-digits.js';

export function parseDuePeriodDays(value: string): number | null {
  const digits = normalizeProfileDigits(value).trim();
  const days = Number(digits);
  return /^\d{1,3}$/.test(digits) && isValidDefaultDueDays(days) ? days : null;
}
