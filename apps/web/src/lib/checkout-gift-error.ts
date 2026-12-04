import { inputErrorFields } from './input-error-fields.js';

export class CheckoutGiftQuoteError extends Error {}

export async function throwIfCheckoutGiftRejected(response: Response) {
  if (response.status !== 400) return;
  const payload: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  if (inputErrorFields(payload, response.status).fields?.includes('giftCode')) {
    throw new CheckoutGiftQuoteError();
  }
}
