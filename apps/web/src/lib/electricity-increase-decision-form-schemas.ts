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
  reasonMessage = message
) {
  return z.custom<IncreaseDecisionDraft>().check((ctx) => {
    const reason = ctx.value.reason;
    if (
      typeof reason !== 'string' ||
      !reason.trim() ||
      reason.trim().length > INCREASE_DECISION_REASON_MAX_LENGTH
    )
      ctx.issues.push({ code: 'custom', input: reason, path: ['reason'], message: reasonMessage });
    if (
      decision === 'approve' &&
      (typeof ctx.value.effectiveDate !== 'string' ||
        increaseEffectiveFrom(ctx.value.effectiveDate, timezone) === null)
    )
      ctx.issues.push({
        code: 'custom',
        input: ctx.value.effectiveDate,
        path: ['effectiveDate'],
        message,
      });
  });
}
