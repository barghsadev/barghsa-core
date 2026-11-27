import { z } from 'zod/mini';
import type { SavingAddressDraft } from './saving-address-amendment-form.js';
import { isSavingOrderUuid, SAVING_REASON_MAX_LENGTH } from './saving-order-input.js';
export const inactiveSavingAddressSchema = z.custom<SavingAddressDraft>();
export function savingAddressSchema(
  previousId: string,
  offeredIds: string[],
  messages: Record<keyof SavingAddressDraft, string>
) {
  return z.custom<SavingAddressDraft>().check((ctx) => {
    const values = ctx.value;
    const invalid = (name: keyof SavingAddressDraft) =>
      ctx.issues.push({
        code: 'custom',
        input: values?.[name],
        path: [name],
        message: messages[name],
      });
    if (
      !isSavingOrderUuid(values?.addressId) ||
      values.addressId === previousId ||
      !offeredIds.includes(values.addressId)
    )
      invalid('addressId');
    if (
      typeof values?.reason !== 'string' ||
      !values.reason.trim() ||
      values.reason.trim().length > SAVING_REASON_MAX_LENGTH
    )
      invalid('reason');
  });
}
