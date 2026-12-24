import { describe, expect, it } from 'vitest';
import {
  nextIncreasePricingInstant,
  quoteIncreaseAdjustment,
  validateIncreaseQuantity,
  approveIncreaseSchema,
  signIncreaseSchema,
  approveIncreaseReviewSchema,
} from './electricity-increase.service.js';

describe('quantity-increase approval reason', () => {
  const command = {
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    expectedReviewHash: 'a'.repeat(64),
  };
  it('requires a reason before review and before approval', () => {
    expect(approveIncreaseReviewSchema.safeParse({}).success).toBe(false);
    expect(approveIncreaseSchema.safeParse(command).success).toBe(false);
  });
  it.each([' ', 'x'.repeat(1001)])('rejects a blank or oversized reason', (reason) => {
    expect(approveIncreaseReviewSchema.safeParse({ reason }).success).toBe(false);
    expect(approveIncreaseSchema.safeParse({ ...command, reason }).success).toBe(false);
  });
  it('preserves the trimmed reason in both commands', () => {
    expect(approveIncreaseReviewSchema.parse({ reason: '  Capacity reviewed  ' })).toEqual({
      reason: 'Capacity reviewed',
    });
    expect(approveIncreaseSchema.parse({ ...command, reason: '  Capacity reviewed  ' })).toEqual({
      ...command,
      reason: 'Capacity reviewed',
    });
  });
});

describe('electricity quantity increase limit', () => {
  it('is disabled at zero and rejects unchanged or lower quantities', () => {
    expect(validateIncreaseQuantity(100n, 101n, 0)).toBe(false);
    expect(validateIncreaseQuantity(100n, 100n, 20)).toBe(false);
    expect(validateIncreaseQuantity(100n, 99n, 20)).toBe(false);
  });

  it('accepts the exact cap and rejects one kWh above it', () => {
    expect(validateIncreaseQuantity(100n, 120n, 20)).toBe(true);
    expect(validateIncreaseQuantity(100n, 121n, 20)).toBe(false);
  });

  it('calculates without losing precision for quantities above Number.MAX_SAFE_INTEGER', () => {
    const original = 9_007_199_254_740_993n;
    const cap = original + original / 10n;
    expect(validateIncreaseQuantity(original, cap, 10)).toBe(true);
    expect(validateIncreaseQuantity(original, cap + 1n, 10)).toBe(false);
  });

  it('rejects quantities that cannot fit in the database bigint column', () => {
    expect(
      validateIncreaseQuantity(9_000_000_000_000_000_000n, 9_999_999_999_999_999_999n, 20)
    ).toBe(false);
  });
});

describe('electricity increase adjustment quote', () => {
  const periodStart = new Date('2026-10-01T00:00:00Z');
  const periodEnd = new Date('2026-10-11T00:00:00Z');

  it('keeps the quote stable within a five-minute window and bills no earlier than that window', () => {
    const first = nextIncreasePricingInstant(new Date('2026-10-02T12:01:00Z'));
    const second = nextIncreasePricingInstant(new Date('2026-10-02T12:04:59Z'));
    expect(first.toISOString()).toBe('2026-10-02T12:05:00.000Z');
    expect(second).toEqual(first);
    expect(nextIncreasePricingInstant(first)).toEqual(first);
  });

  it('prices only the additional future share of the original paid invoice', () => {
    const quote = quoteIncreaseAdjustment({
      originalInvoiceIrR: 1_000_000n,
      originalKwh: 10n,
      requestedKwh: 12n,
      periodStart,
      periodEnd,
      effectiveFrom: new Date('2026-10-06T00:00:00Z'),
      now: new Date('2026-10-02T00:00:00Z'),
    });
    expect(quote.amount).toBe(100_000n);
    expect(quote.eligibleStart.toISOString()).toBe('2026-10-06T00:00:00.000Z');
  });

  it('never prices an elapsed delivery period', () => {
    expect(() =>
      quoteIncreaseAdjustment({
        originalInvoiceIrR: 1_000_000n,
        originalKwh: 10n,
        requestedKwh: 12n,
        periodStart,
        periodEnd,
        effectiveFrom: periodStart,
        now: periodEnd,
      })
    ).toThrow('No eligible future delivery remains');
  });

  it('includes finalized price credits when pricing a later quantity increase', () => {
    const quote = quoteIncreaseAdjustment({
      originalInvoiceIrR: 1_000_000n,
      originalKwh: 10n,
      requestedKwh: 12n,
      periodStart,
      periodEnd,
      effectiveFrom: periodStart,
      now: new Date('2026-10-08T12:00:00Z'),
      priceComponents: [
        {
          invoiceId: 'credit-1',
          amountIrR: -50_000n,
          effectiveFrom: new Date('2026-10-06T00:00:00Z'),
        },
      ],
    });
    expect(quote.amount).toBe(45_000n);
    expect(quote.priceAdjustments).toMatchObject([
      { invoiceId: 'credit-1', increaseShareIrR: '-5000' },
    ]);
  });
});

it('accepts only exact positive int8 text when signing a reviewed power increase', () => {
  const input = {
    expectedAmendmentSha256: 'a'.repeat(64),
    expectedReviewHash: 'b'.repeat(64),
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  };
  for (const expectedAdjustmentIrR of [
    '0',
    '01',
    '9223372036854775808',
    '9'.repeat(20),
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(signIncreaseSchema.safeParse({ ...input, expectedAdjustmentIrR }).success).toBe(false);
  }
  for (const expectedAdjustmentIrR of ['1', '9223372036854775807']) {
    expect(signIncreaseSchema.parse({ ...input, expectedAdjustmentIrR })).toEqual({
      ...input,
      expectedAdjustmentIrR,
    });
  }
});
