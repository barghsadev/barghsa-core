import { custom } from 'zod/mini';
import { parseDuePeriodDays } from './invoice-due-period.js';
export interface DeadlineDraft {
  dueAt: string;
  reason: string;
}
export interface DeadlineBasis {
  dueAt: string | null;
  issuedAt: string | null;
  timezone: string;
}
export function deadlineSchema(
  messages: DeadlineDraft & { incomplete: string },
  resolve: (value: string) => string | null
) {
  return custom<DeadlineDraft>().check((ctx) => {
    if (!resolve(ctx.value.dueAt)) {
      const [date, time] = ctx.value.dueAt.split('T', 2);
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        path: ['dueAt'],
        message: date && time ? messages.dueAt : messages.incomplete,
      });
    }
    if (!ctx.value.reason.trim() || ctx.value.reason.trim().length > 2000)
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        path: ['reason'],
        message: messages.reason,
      });
  });
}
export function duePeriodSchema(messages: { serviceType: string; defaultDays: string }) {
  return custom<{ serviceType: string; defaultDays: string }>().check((ctx) => {
    if (!['electricity', 'saving_plan', 'consultation', 'manual'].includes(ctx.value.serviceType))
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        path: ['serviceType'],
        message: messages.serviceType,
      });
    if (parseDuePeriodDays(ctx.value.defaultDays) === null)
      ctx.issues.push({
        code: 'custom',
        input: ctx.value,
        path: ['defaultDays'],
        message: messages.defaultDays,
      });
  });
}
