import { z } from 'zod/mini';
import { staffReasonLimit, type StaffReasonDraft } from './electricity-staff-reason-form.js';

export const inactiveStaffReasonSchema = z.custom<StaffReasonDraft>();
export function staffReasonSchema(message: string, tooLong: string) {
  return z.custom<StaffReasonDraft>().check((ctx) => {
    const value = ctx.value?.reason;
    const length = typeof value === 'string' ? value.trim().length : 0;
    if (!length || length > staffReasonLimit)
      ctx.issues.push({
        code: 'custom',
        input: value,
        path: ['reason'],
        message: length > staffReasonLimit ? tooLong : message,
      });
  });
}
