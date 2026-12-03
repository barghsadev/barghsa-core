import { datePickerAtTime } from '@barghsa/ui';
import {
  GIFT_CODE_CATEGORIES,
  GIFT_CODE_PATTERN,
  MAX_GIFT_IRR,
  MAX_GIFT_USAGE_LIMIT,
  normalizeGiftCode,
  type GiftCodeDto,
} from '@barghsa/shared/promotions';
import { normalizeProfileDigits } from './profile-digits.js';
import { normalizeIrrAmountDigits } from './invoice-bank-receipt-fields.js';
export type GiftDateField = {
  enabled: boolean;
  date: Date | undefined;
  time: string;
  original: string | null;
  changed: boolean;
};
export type GiftDraft = {
  code: string;
  discountType: 'fixed_irr' | 'percentage';
  value: string;
  cap: string;
  eligibility: 'public' | 'profile';
  profileIds: string[];
  totalLimit: string;
  perProfileLimit: string;
  minimum: string;
  categories: string[];
  restoreOnCancel: boolean;
  restoreAfterPayment: boolean;
  start: GiftDateField;
  end: GiftDateField;
};

export const giftRestorationPolicies = {
  noRestoration: { restoreOnCancel: false, restoreAfterPayment: false },
  restoreUnpaid: { restoreOnCancel: true, restoreAfterPayment: false },
  restorePaid: { restoreOnCancel: true, restoreAfterPayment: true },
} as const;

export function giftRestorationPolicy({
  restoreOnCancel,
  restoreAfterPayment,
}: Pick<GiftDraft, 'restoreOnCancel' | 'restoreAfterPayment'>) {
  if (!restoreOnCancel) return 'noRestoration';
  return restoreAfterPayment ? 'restorePaid' : 'restoreUnpaid';
}

export function giftDateField(value: string | null, zone: string): GiftDateField {
  const date = value ? new Date(value) : undefined;
  return {
    enabled: Boolean(date),
    date,
    time: date
      ? new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
        }).format(date)
      : '',
    original: value,
    changed: false,
  };
}
export function giftDraftFrom(row: GiftCodeDto | undefined, zone: string): GiftDraft {
  return {
    code: row?.code ?? '',
    discountType: row?.discountType ?? 'fixed_irr',
    value: row
      ? row.discountType === 'percentage'
        ? String(Number(row.discountValue) / 100)
        : row.discountValue
      : '',
    cap: row?.maxCapIrr ?? '',
    eligibility: row?.eligibility ?? 'public',
    profileIds: [...(row?.profileIds ?? [])],
    totalLimit: row?.totalLimit?.toString() ?? '',
    perProfileLimit: row?.perProfileLimit?.toString() ?? '',
    minimum: row?.minOrderAmount ?? '0',
    categories: [...(row?.categories ?? [])],
    restoreOnCancel: row?.restoreOnCancel ?? true,
    restoreAfterPayment: row?.restoreAfterPayment ?? false,
    start: giftDateField(row?.validFrom ?? null, zone),
    end: giftDateField(row?.validUntil ?? null, zone),
  };
}
const digits = (value: string) => normalizeProfileDigits(value.trim());
export function giftIrrAmount(value: string, positive = true): string | null {
  const text = normalizeIrrAmountDigits(value);
  if (!/^\d{1,19}$/.test(text)) return null;
  const amount = BigInt(text);
  return amount >= (positive ? 1n : 0n) && amount <= MAX_GIFT_IRR ? amount.toString() : null;
}
export function giftPercentBps(value: string): string | null {
  const text = digits(value).replace('٫', '.');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const bps = BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'));
  return bps > 0n && bps <= 10000n ? bps.toString() : null;
}
export function giftCapSubtotal({ value, cap }: Pick<GiftDraft, 'value' | 'cap'>): bigint | null {
  const bps = giftPercentBps(value);
  const limit = giftIrrAmount(cap);
  if (!bps || !limit) return null;
  const rate = BigInt(bps);
  return (BigInt(limit) * 10000n + rate - 1n) / rate;
}
export function giftUsageLimit(value: string): number | null | undefined {
  const text = digits(value);
  if (!text) return null;
  if (!/^\d{1,10}$/.test(text)) return undefined;
  const count = Number(text);
  return Number.isSafeInteger(count) && count > 0 && count <= MAX_GIFT_USAGE_LIMIT
    ? count
    : undefined;
}
function instant(field: GiftDateField, zone: string): string | null {
  if (!field.enabled) return null;
  if (!field.date) throw new Error('Missing date');
  if (!field.changed && field.original) return field.original;
  const match = /^(\d{2}):(\d{2})$/.exec(field.time);
  if (!match) throw new Error('Invalid time');
  const date = datePickerAtTime(field.date, Number(match[1]), Number(match[2]), zone);
  if (!date) throw new Error('Invalid time');
  return date.toISOString();
}
export function giftDraftErrors(
  value: GiftDraft,
  zone: string,
  isNew: boolean
): (keyof GiftDraft)[] {
  const invalid: (keyof GiftDraft)[] = [];
  const code = normalizeGiftCode(value.code);
  if (!GIFT_CODE_PATTERN.test(code)) invalid.push('code');
  if (!['fixed_irr', 'percentage'].includes(value.discountType)) invalid.push('discountType');
  if (value.discountType === 'percentage') {
    if (!giftPercentBps(value.value)) invalid.push('value');
    if (!giftIrrAmount(value.cap)) invalid.push('cap');
  } else if (!giftIrrAmount(value.value)) invalid.push('value');
  if (!['public', 'profile'].includes(value.eligibility)) invalid.push('eligibility');
  if (
    value.eligibility === 'profile' &&
    (!value.profileIds.length ||
      new Set(value.profileIds).size !== value.profileIds.length ||
      value.profileIds.some((id) => !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))
  )
    invalid.push('profileIds');
  for (const name of ['totalLimit', 'perProfileLimit'] as const)
    if (giftUsageLimit(value[name]) === undefined) invalid.push(name);
  if (giftIrrAmount(value.minimum, false) === null) invalid.push('minimum');
  if (
    new Set(value.categories).size !== value.categories.length ||
    value.categories.some(
      (category) => !(GIFT_CODE_CATEGORIES as readonly string[]).includes(category)
    )
  )
    invalid.push('categories');
  if (value.restoreAfterPayment && !value.restoreOnCancel) invalid.push('restoreAfterPayment');
  let start: string | null = null;
  try {
    start = instant(value.start, zone);
    if (!isNew && !start) invalid.push('start');
  } catch {
    invalid.push('start');
  }
  try {
    const end = instant(value.end, zone);
    if (end && Date.parse(end) <= Date.parse(start ?? new Date().toISOString()))
      invalid.push('end');
  } catch {
    invalid.push('end');
  }
  return invalid;
}
export function giftDraftPayload(value: GiftDraft, zone: string) {
  const start = instant(value.start, zone);
  return {
    code: normalizeGiftCode(value.code),
    discountType: value.discountType,
    discountValue: (value.discountType === 'percentage'
      ? giftPercentBps(value.value)
      : giftIrrAmount(value.value))!,
    maxCapIrr: value.discountType === 'percentage' ? giftIrrAmount(value.cap) : null,
    eligibility: value.eligibility,
    profileIds: value.eligibility === 'profile' ? [...value.profileIds] : [],
    totalLimit: giftUsageLimit(value.totalLimit)!,
    perProfileLimit: giftUsageLimit(value.perProfileLimit)!,
    minOrderAmount: giftIrrAmount(value.minimum, false)!,
    categories: [...value.categories],
    restoreOnCancel: value.restoreOnCancel,
    restoreAfterPayment: value.restoreAfterPayment,
    ...(start ? { validFrom: start } : {}),
    validUntil: instant(value.end, zone),
  };
}
export const giftFieldNames: Record<string, keyof GiftDraft> = {
  code: 'code',
  discountType: 'discountType',
  discountValue: 'value',
  maxCapIrr: 'cap',
  eligibility: 'eligibility',
  profileIds: 'profileIds',
  totalLimit: 'totalLimit',
  perProfileLimit: 'perProfileLimit',
  minOrderAmount: 'minimum',
  categories: 'categories',
  restoreOnCancel: 'restoreOnCancel',
  restoreAfterPayment: 'restoreAfterPayment',
  validFrom: 'start',
  validUntil: 'end',
};
