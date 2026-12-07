import { isValidContractDuration, isValidLeadTimeDays } from '@barghsa/shared/admin';
import { formatJalaliDateTime, parseJalaliDateTime } from './jalali-date-time.js';

export type DeliveryLimits = { leadTimeDays: number; maxContractDuration: number };

export function readDeliveryLimits(value: unknown): DeliveryLimits | null {
  if (!value || typeof value !== 'object') return null;
  const { leadTimeDays, maxContractDuration } = value as Record<string, unknown>;
  if (!isValidLeadTimeDays(leadTimeDays) || !isValidContractDuration(maxContractDuration))
    return null;
  return { leadTimeDays, maxContractDuration };
}

const dayMs = 86_400_000;
const iranCivil = new Intl.DateTimeFormat('en-US-u-ca-gregory', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function civilDay(date: Date): number {
  const fields = Object.fromEntries(
    iranCivil
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)])
  );
  return Date.UTC(fields.year!, fields.month! - 1, fields.day!);
}

export function firstDeliveryDay(limits: DeliveryLimits, now: Date): Date {
  // UTC noon identifies the Tehran calendar date, including when its midnight is the prior UTC day.
  return new Date(civilDay(now) + (limits.leadTimeDays + 0.5) * dayMs);
}

export function advancedDeliveryIssue(
  start: string,
  end: string,
  limits: DeliveryLimits | null | undefined,
  now = new Date()
) {
  const startAt = parseJalaliDateTime(start),
    endAt = parseJalaliDateTime(end);
  if (!limits || !startAt) return { field: 'start', reason: 'deliveryStartRequired' } as const;
  const startTime = new Date(startAt);
  if (startTime < now) return { field: 'start', reason: 'deliveryStartInPast' } as const;
  if (civilDay(startTime) < civilDay(now) + limits.leadTimeDays * dayMs)
    return { field: 'start', reason: 'deliveryStartTooSoon' } as const;
  if (!endAt) return { field: 'end', reason: 'deliveryEndRequired' } as const;
  if (new Date(endAt) <= startTime)
    return { field: 'end', reason: 'deliveryEndBeforeStart' } as const;
  const months =
    (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(end.slice(5, 7)) -
    Number(start.slice(5, 7));
  if (
    months > limits.maxContractDuration ||
    (months === limits.maxContractDuration && end.slice(8) > start.slice(8))
  )
    return { field: 'end', reason: 'deliveryEndAfterLimit' } as const;
  return undefined;
}

export function suggestedDeliveryPeriod(limits: DeliveryLimits, now: Date) {
  const first = firstDeliveryDay(
    { ...limits, leadTimeDays: Math.max(1, limits.leadTimeDays) },
    now
  );
  const midnight = (offset: number) =>
    `${formatJalaliDateTime(new Date(first.getTime() + offset * dayMs)).slice(0, 10)}T00:00`;
  const start = midnight(0);
  const thirtyDays = midnight(30);
  // A four-week period fits even when the configured maximum is one short Jalali month.
  const end = advancedDeliveryIssue(start, thirtyDays, limits, now) ? midnight(28) : thirtyDays;
  return { start, end };
}
