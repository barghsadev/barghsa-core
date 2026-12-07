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
  boundary?: { periodEnd: string; message: string; notBefore: number; pastMessage: string }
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
      const timestamp = instant ? Date.parse(instant) : NaN;
      const dateError =
        instant === null
          ? message
          : boundary && timestamp < boundary.notBefore
            ? boundary.pastMessage
            : boundary && timestamp >= Date.parse(boundary.periodEnd)
              ? boundary.message
              : undefined;
      if (dateError)
        ctx.issues.push({
          code: 'custom',
          input: date,
          path: ['effectiveDate'],
          message: dateError,
        });
    }
  });
}
