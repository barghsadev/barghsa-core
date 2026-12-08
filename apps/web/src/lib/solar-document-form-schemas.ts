import { z } from 'zod/mini';
import {
  SOLAR_DOCUMENT_NOTE_LIMITS,
  SOLAR_GUIDANCE_LIMITS,
  type SolarReviewDraft,
  type SolarReviewIntent,
} from './solar-document-form.js';

export function solarReviewSchema(intent: SolarReviewIntent, message: string) {
  return z.custom<SolarReviewDraft>().check((ctx) => {
    const raw = ctx.value?.reason;
    if (
      typeof raw !== 'string' ||
      !raw.trim() ||
      raw.trim().length > SOLAR_DOCUMENT_NOTE_LIMITS[intent]
    )
      ctx.issues.push({ code: 'custom', input: raw, path: ['reason'], message });
  });
}
export const guidanceTextSchema = (max: number, required: boolean, message: string) =>
  z.string({ message }).check(
    z.refine((value) => {
      const length = value.trim().length;
      return length <= max && (!required || length > 0);
    }, message)
  );

export function guidanceItemsSchema(message: string) {
  const translation = guidanceTextSchema(SOLAR_GUIDANCE_LIMITS.documentName, true, message);
  return z
    .array(z.object({ fa: translation, en: translation }), { message })
    .check(z.maxLength(30, message));
}

export function solarGuidanceSchema(messages: { fa: string; en: string; items: string }) {
  return z.object({
    fa: guidanceTextSchema(SOLAR_GUIDANCE_LIMITS.instructions, true, messages.fa),
    en: guidanceTextSchema(SOLAR_GUIDANCE_LIMITS.instructions, true, messages.en),
    items: guidanceItemsSchema(messages.items),
  });
}
