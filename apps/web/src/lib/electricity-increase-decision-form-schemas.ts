import { z } from 'zod/mini';
import {
  increaseEffectiveFrom,
  INCREASE_DECISION_REASON_MAX_LENGTH,
  type IncreaseDecisionDraft,
  type IncreaseDecision,
} from './electricity-increase-decision-form.js';

export const inactiveIncreaseDecisionSchema = z.custom<IncreaseDecisionDraft>();
export function increaseDecisionSchema(
  decision: IncreaseDecision,
  message: string,
  timezone: string | null,
  reasonMessage = message,
  boundary?: { periodEnd: string; message: string }
) {
  return z.custom<IncreaseDecisionDraft>().check((ctx) => {
    const reason = ctx.value.reason;
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      reason.trim().length > INCREASE_DECISION_REASON_MAX_LENGTH
    )
      ctx.issues.push({ code: 'custom', input: reason, path: ['reason'], message: reasonMessage });
    if (decision === 'approve') {
      const date = ctx.value.effectiveDate;
      const instant = typeof date === 'string' ? increaseEffectiveFrom(date, timezone) : null;
      const tooLate = instant && boundary && Date.parse(instant) >= Date.parse(boundary.periodEnd);
      if (instant === null || tooLate)
        ctx.issues.push({
          code: 'custom',
          input: date,
          path: ['effectiveDate'],
          message: tooLate ? boundary.message : message,
        });
    }
  });
}
