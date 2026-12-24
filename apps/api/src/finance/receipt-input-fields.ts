import { z } from 'zod';
import { parseOnlineTopUpAmountIrR } from '@barghsa/shared/finance';
import { InputFieldException } from '../common/input-field.exception.js';

// JSON numbers must already be lossless. Decimal text can represent the full
// positive PostgreSQL int8 range; the domain parser enforces its exact ceiling.
export const positiveIrrInput = z.union([
  z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  z
    .string()
    .trim()
    .min(1)
    .max(19)
    .regex(/^[1-9][0-9]{0,18}$/)
    .refine((value) => parseOnlineTopUpAmountIrR(value) !== null)
    .describe(
      'Positive IRR integer through 9223372036854775807. Use decimal text above 9007199254740991.'
    ),
]);

export const bankReceiptFields = {
  amount: positiveIrrInput,
  paymentDate: z
    .string()
    .trim()
    .length(10)
    .regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)
    .meta({ format: 'date' }),
  payerReference: z.string().trim().min(1).max(128),
  attachmentKey: z.string().trim().min(1).max(128),
  customerNote: z.string().trim().max(2000).optional(),
};

const fields = new Set([
  'amount',
  'paymentDate',
  'payerReference',
  'bankName',
  'customerNote',
  'attachmentKey',
]);
/** Protected review/idempotency fields and unknown keys retain the generic parse error. */
export function throwReceiptFieldErrors(issues: readonly { path: readonly PropertyKey[] }[]): void {
  const names = issues.map((issue) => issue.path[0]);
  if (
    names.length &&
    names.every((name): name is string => typeof name === 'string' && fields.has(name))
  )
    throw new InputFieldException(names);
}
