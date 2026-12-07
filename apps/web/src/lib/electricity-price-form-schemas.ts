import { z } from 'zod/mini';
import {
  percentToBps,
  priceContractNumber,
  priceEffectiveFrom,
  PRICE_PROPOSAL_NOTE_LIMITS,
  type PriceDraft,
  type PriceContractDraft,
} from './electricity-price-form.js';
import { staffOrderId } from './staff-order-list-query.js';
export const inactivePriceSchema = z.custom<PriceDraft>();
export const inactivePriceContractSchema = z.custom<PriceContractDraft>();
export function priceContractSchema(message: string, allowNumber = false) {
  return z.custom<PriceContractDraft>().check((ctx) => {
    const value = ctx.value?.contractId;
    if (
      typeof value !== 'string' ||
      (!staffOrderId(value.trim()) && !(allowNumber && priceContractNumber(value)))
    )
      ctx.issues.push({ code: 'custom', input: value, path: ['contractId'], message });
  });
}
export function priceProposalSchema(
  messages: Record<keyof PriceDraft, string>,
  timezone: string | null,
  boundary?: { periodEnd: string; beforeEndMessage: string; after: number; afterMessage: string }
) {
  return z.custom<PriceDraft>().check((ctx) => {
    const values = ctx.value;
    const invalid = (name: keyof PriceDraft, message = messages[name]) =>
      ctx.issues.push({
        code: 'custom',
        input: values?.[name],
        path: [name],
        message,
      });
    if (typeof values?.percentage !== 'string' || percentToBps(values.percentage) === null)
      invalid('percentage');
    const effectiveFrom =
      typeof values?.effectiveFrom === 'string'
        ? priceEffectiveFrom(values.effectiveFrom, timezone)
        : null;
    if (!effectiveFrom) invalid('effectiveFrom');
    else if (boundary) {
      const instant = Date.parse(effectiveFrom);
      if (instant <= boundary.after) invalid('effectiveFrom', boundary.afterMessage);
      else if (instant >= Date.parse(boundary.periodEnd))
        invalid('effectiveFrom', boundary.beforeEndMessage);
    }
    if (
      typeof values?.reason !== 'string' ||
      !values.reason.trim() ||
      values.reason.trim().length > PRICE_PROPOSAL_NOTE_LIMITS.reason
    )
      invalid('reason');
    if (
      typeof values?.basis !== 'string' ||
      !values.basis.trim() ||
      values.basis.trim().length > PRICE_PROPOSAL_NOTE_LIMITS.basis
    )
      invalid('basis');
  });
}
