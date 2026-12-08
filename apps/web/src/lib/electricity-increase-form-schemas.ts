import { z } from 'zod/mini';
import type { ElectricityIncreaseDraft } from './electricity-increase-form.js';
import { isPositiveElectricityQuantity, validIncreaseQuantity } from './electricity-quantity.js';

export const inactiveIncreaseSchema = z.custom<ElectricityIncreaseDraft>();
export function electricityIncreaseSchema(
  messages: { format: string; below: string; above: string },
  original: string,
  maximum: string
) {
  return z.custom<ElectricityIncreaseDraft>().check((ctx) => {
    const raw = ctx.value?.requestedKwh;
    if (typeof raw !== 'string' || !isPositiveElectricityQuantity(raw.trim()))
      ctx.issues.push({
        code: 'custom',
        path: ['requestedKwh'],
        input: raw,
        message: messages.format,
      });
    else if (!validIncreaseQuantity(raw, original, maximum))
      ctx.issues.push({
        code: 'custom',
        path: ['requestedKwh'],
        input: raw,
        message: BigInt(raw.trim()) > BigInt(maximum) ? messages.above : messages.below,
      });
  });
}
