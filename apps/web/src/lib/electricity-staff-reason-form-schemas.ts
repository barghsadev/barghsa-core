import { z } from 'zod/mini';
import { staffReasonLimit, type StaffReasonDraft } from './electricity-staff-reason-form.js';

export const inactiveStaffReasonSchema = z.custom<StaffReasonDraft>();
export function staffReasonSchema(message: string) {
  return z.custom<StaffReasonDraft>().check((ctx) => {
    const value = ctx.value?.reason;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > staffReasonLimit)
      ctx.issues.push({ code: 'custom', input: value, path: ['reason'], message });
  });
}
