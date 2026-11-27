import { z } from 'zod/mini';
import type { ProgressNoteDraft } from './solar-progress-form.js';
import { SOLAR_UPDATE_NOTE_LIMIT } from './solar-update-note.js';

export const inactiveProgressNoteSchema = z.custom<ProgressNoteDraft>();
export function progressNoteSchema(message: string) {
  return z.custom<ProgressNoteDraft>().check((ctx) => {
    const value = ctx.value?.note;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > SOLAR_UPDATE_NOTE_LIMIT)
      ctx.issues.push({ code: 'custom', input: value, path: ['note'], message });
  });
}
