/** SMS.ir v1 envelope and field names, shared by activation tests and delivery. */
import { fetchPublicProvider } from './provider-fetch.js';
import { DeliveryRejected } from '../notification-delivery/execution.js';
import { readCappedJson } from '../storage/read-capped-bytes.js';

const MAX_SMSIR_RESPONSE_BYTES = 64 * 1024;

async function smsirRequest(
  path: string,
  apiKey: string,
  base: string,
  body: unknown,
  request: typeof fetch,
  timeout: number,
  signal?: AbortSignal
): Promise<unknown> {
  // The worker process test runs a real provider on a random loopback port.
  const fixture =
    process.env.NODE_ENV === 'test' &&
    base === process.env.SMSIR_API_BASE &&
    /^http:\/\/127\.0\.0\.1:\d+$/.test(base);
  const send = fixture && request === fetchPublicProvider ? fetch : request;
  const response = await send(`${base.replace(/\/$/, '')}/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    redirect: 'error',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(Math.min(timeout, 15_000))])
      : AbortSignal.timeout(Math.min(timeout, 15_000)),
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    // Typed diagnostics affect health only. HTTP failures still carry no retry-safe rejection proof.
    const diagnostic = (await readCappedJson(response, MAX_SMSIR_RESPONSE_BYTES).catch(
      () => null
    )) as {
      status?: unknown;
      Status?: unknown;
    } | null;
    throw Object.assign(new Error('SMS.ir request failed'), {
      httpStatus: response.status,
      smsirStatus: diagnostic?.status ?? diagnostic?.Status,
    });
  }
  const result = (await readCappedJson(response, MAX_SMSIR_RESPONSE_BYTES)) as {
    status?: number;
    Status?: number;
    data?: unknown;
    Data?: unknown;
  };
  const status = result.status ?? result.Status;
  if (typeof status !== 'number' || !Number.isSafeInteger(status))
    throw new Error('SMS.ir returned an invalid outcome');
  if (status !== 1) {
    const data = result.data ?? result.Data;
    if (
      data &&
      typeof data === 'object' &&
      ('messageId' in data || 'MessageId' in data || 'messageIds' in data || 'MessageIds' in data)
    )
      throw new Error('SMS.ir returned a conflicting outcome');
    throw Object.assign(new DeliveryRejected('SMS.ir rejected request'), { smsirStatus: status });
  }
  return result.data ?? result.Data;
}

export async function getSmsirCredit(
  apiKey: string,
  base: string,
  request: typeof fetch = fetchPublicProvider
): Promise<number> {
  const credit = await smsirRequest('credit', apiKey, base, undefined, request, 15_000);
  if (typeof credit !== 'number' || !Number.isFinite(credit) || credit < 0)
    throw new Error('SMS.ir returned invalid credit');
  return credit;
}

interface SmsirAcceptedSend {
  messageId: string;
  destination: string;
  sender?: string;
  acceptedAt: Date;
}

/** SMS.ir reports include the message body. Only return the delivery evidence. */
export async function getSmsirDeliveryReport(
  apiKey: string,
  base: string,
  accepted: SmsirAcceptedSend,
  request: typeof fetch = fetchPublicProvider,
  timeout = 15_000
): Promise<{ state: number | null; deliveredAt: Date | null }> {
  const expectedId = Number(accepted.messageId);
  const expectedMobile = Number(accepted.destination.replace(/^(?:\+98|0)/, ''));
  const acceptedMs = accepted.acceptedAt.getTime();
  if (
    !/^[1-9]\d{0,9}$/.test(accepted.messageId) ||
    expectedId > 2_147_483_647 ||
    !/^(?:\+98|0)9\d{9}$/.test(accepted.destination) ||
    !Number.isFinite(acceptedMs)
  )
    throw new Error('Invalid SMS.ir send receipt');

  const data = (await smsirRequest(
    `send/${accepted.messageId}`,
    apiKey,
    base,
    undefined,
    request,
    timeout
  )) as {
    messageId?: unknown;
    mobile?: unknown;
    lineNumber?: unknown;
    sendDateTime?: unknown;
    deliveryState?: unknown;
    deliveryDateTime?: unknown;
  } | null;
  const sent = data?.sendDateTime;
  const state = data?.deliveryState ?? null;
  const delivery = data?.deliveryDateTime ?? null;
  const slop = 5 * 60_000;
  if (
    !data ||
    data.messageId !== expectedId ||
    data.mobile !== expectedMobile ||
    (accepted.sender !== undefined && data.lineNumber !== Number(accepted.sender)) ||
    typeof sent !== 'number' ||
    !Number.isSafeInteger(sent) ||
    Math.abs(sent * 1000 - acceptedMs) > slop ||
    (state !== null &&
      (typeof state !== 'number' || !Number.isInteger(state) || state < 1 || state > 7)) ||
    (state === 1 && delivery === null) ||
    (delivery !== null &&
      (typeof delivery !== 'number' ||
        !Number.isSafeInteger(delivery) ||
        delivery < sent ||
        delivery * 1000 > Date.now() + slop))
  )
    throw new Error('SMS.ir report did not match the accepted send');

  return {
    state,
    deliveredAt: state === 1 && typeof delivery === 'number' ? new Date(delivery * 1000) : null,
  };
}

export async function sendSmsirVerification(
  apiKey: string,
  base: string,
  mobile: string,
  template: string,
  parameters: Array<{ name: string; value: string | number }>,
  request: typeof fetch = fetchPublicProvider,
  timeout = 15_000,
  signal?: AbortSignal
): Promise<string> {
  if (!/^\d+$/.test(template) || !Number.isSafeInteger(Number(template)) || Number(template) <= 0)
    throw new Error('Invalid SMS.ir template');
  const data = (await smsirRequest(
    'send/verify',
    apiKey,
    base,
    {
      Mobile: mobile.replace(/^\+98/, '0'),
      TemplateId: Number(template),
      Parameters: parameters.map((item) => ({ Name: item.name, Value: String(item.value) })),
    },
    request,
    timeout,
    signal
  )) as { messageId?: number; MessageId?: number } | null;
  const id = data?.messageId ?? data?.MessageId;
  if (!Number.isSafeInteger(id) || id! <= 0) throw new Error('SMS.ir returned no receipt');
  return String(id);
}

export async function sendSmsirText(
  apiKey: string,
  base: string,
  mobile: string,
  sender: string,
  text: string,
  request: typeof fetch = fetchPublicProvider,
  timeout = 15_000,
  signal?: AbortSignal
): Promise<string> {
  if (
    !/^\d+$/.test(sender) ||
    !Number.isSafeInteger(Number(sender)) ||
    Number(sender) <= 0 ||
    !text.trim() ||
    text.length > 1600
  )
    throw new DeliveryRejected('Invalid direct SMS');
  const data = (await smsirRequest(
    'send/bulk',
    apiKey,
    base,
    { lineNumber: Number(sender), messageText: text, mobiles: [mobile.replace(/^\+98/, '0')] },
    request,
    timeout,
    signal
  )) as { messageIds?: number[]; MessageIds?: number[] } | null;
  const ids = data?.messageIds ?? data?.MessageIds;
  if (!Array.isArray(ids) || ids.length !== 1 || !Number.isSafeInteger(ids[0]) || ids[0]! <= 0)
    throw new Error('SMS.ir returned no single-recipient receipt');
  return String(ids[0]);
}
