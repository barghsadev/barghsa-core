import { offsetPaginationQuerySchema } from '@barghsa/shared/pagination';
import { InputFieldException } from './input-field.exception.js';

const page = offsetPaginationQuerySchema(200);

// Older queues clamp signed integers and the staff lists default missing or
// nonnumeric values. Never parse a numeric prefix or stringify repeated keys.
function decimal(raw: unknown, field: string, fallback: boolean) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !/^-?\d+$/.test(raw)) {
    if (fallback && typeof raw === 'string' && !/\d/.test(raw)) return undefined;
    throw new InputFieldException([field]);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new InputFieldException([field]);
  return value;
}

export function legacyPage(limit: unknown, offset: unknown, maxLimit: number, fallback = false) {
  const size = decimal(limit, 'limit', fallback);
  const start = decimal(offset, 'offset', fallback);
  const result = page.safeParse({
    limit:
      size === undefined || size === 0 ? undefined : String(Math.min(maxLimit, Math.max(1, size))),
    offset: start === undefined ? undefined : String(Math.max(0, start)),
  });
  if (!result.success)
    throw new InputFieldException(result.error.issues.map((issue) => String(issue.path[0])));
  return {
    ...(result.data.limit === undefined ? {} : { limit: result.data.limit }),
    ...(result.data.offset === undefined ? {} : { offset: result.data.offset }),
  };
}
