import { HttpException } from '@nestjs/common';
import {
  completeChat,
  type ChatCompletionInput,
  type ChatCompletionResult,
} from '@barghsa/shared/ai-models';
import { currentTraceparent } from '@barghsa/shared/operator-logging';
import { traceAiInferenceRequest } from '../metrics/domain-tracing.js';
import { readCappedBytes } from '../storage/read-capped-bytes.js';

// A 32,000-character reply fits even when JSON escapes every UTF-16 code unit.
const MAX_COMPLETION_BYTES = 256 * 1024;
const MAX_STATUS_BYTES = 4 * 1024;

async function readWorkerJson(response: Response, limit: number): Promise<unknown> {
  if (!response.body) return null;
  try {
    const { bytes, truncated } = await readCappedBytes(response.body, limit);
    return truncated ? null : JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function unavailable(): HttpException {
  return new HttpException({ statusCode: 503, error: 'AI_INFERENCE_UNAVAILABLE' }, 503);
}

// Keep the API's internal credential and the customer's message on the
// inference hop. Provider hosts and any external proxy belong to the worker.
function workerEndpoint(base: string, route: '/complete' | '/health/ready') {
  const url = URL.parse(base);
  if (!url || (base !== url.origin && base !== url.origin + '/')) throw unavailable();
  const deployed =
    url.origin === 'http://ai-inference:9091' || url.origin === 'http://127.0.0.1:9091';
  // Local workers and isolated HTTP fixtures can bind ephemeral loopback ports.
  const local =
    process.env.NODE_ENV !== 'production' &&
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    Number(url.port) >= 1024;
  if (!deployed && !local) throw unavailable();
  return new URL(route, url);
}

function validResult(value: unknown): value is ChatCompletionResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Record<string, unknown>;
  const usage = result.tokenUsage;
  return (
    typeof result.reply === 'string' &&
    result.reply.trim().length > 0 &&
    result.reply.length <= 32_000 &&
    (usage === null ||
      (typeof usage === 'object' &&
        usage !== null &&
        Number.isSafeInteger((usage as Record<string, unknown>).input) &&
        Number((usage as Record<string, unknown>).input) >= 0 &&
        Number.isSafeInteger((usage as Record<string, unknown>).output) &&
        Number((usage as Record<string, unknown>).output) >= 0))
  );
}

/** Provider I/O lives in the dedicated AI process whenever it is configured. */
export async function completeViaAiWorker(
  modelId: string,
  input: ChatCompletionInput
): Promise<ChatCompletionResult> {
  const base = process.env.AI_INFERENCE_URL;
  if (!base && process.env.NODE_ENV === 'test') return completeChat(input);
  const secret = process.env.AI_INFERENCE_SHARED_SECRET;
  if (!base || !secret) throw unavailable();
  const url = workerEndpoint(base, '/complete');
  return traceAiInferenceRequest(() => requestCompletion(url, secret, modelId, input));
}

async function requestCompletion(
  url: URL,
  secret: string,
  modelId: string,
  input: ChatCompletionInput
): Promise<ChatCompletionResult> {
  const parent = currentTraceparent();
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-ai-inference-token': secret,
        ...(parent ? { traceparent: parent } : {}),
      },
      body: JSON.stringify({
        modelId,
        expected: {
          providerType: input.providerType,
          baseUrl: input.baseUrl,
          modelName: input.modelName,
        },
        request: {
          messages: input.messages,
          temperature: input.temperature,
          maxTokens: input.maxTokens,
        },
      }),
      signal: AbortSignal.timeout(25_000),
      redirect: 'error',
    });
  } catch {
    throw unavailable();
  }
  if (response.status === 503) {
    const body = (await readWorkerJson(response, MAX_STATUS_BYTES)) as { error?: unknown } | null;
    if (body?.error === 'AI_INFERENCE_BUSY')
      throw new HttpException({ statusCode: 503, error: 'AI_INFERENCE_BUSY' }, 503);
    throw unavailable();
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 502) throw new Error('ai_completion_provider_unavailable');
    throw unavailable();
  }
  const body = await readWorkerJson(response, MAX_COMPLETION_BYTES);
  if (!validResult(body)) throw unavailable();
  return body;
}

export function isAiInfrastructureError(error: unknown): boolean {
  if (!(error instanceof HttpException)) return false;
  const body = error.getResponse();
  return (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    (body.error === 'AI_INFERENCE_BUSY' || body.error === 'AI_INFERENCE_UNAVAILABLE')
  );
}

export async function readAiWorkerHealth(): Promise<{
  status: 'ok' | 'unavailable';
  active: number | null;
  maxConcurrency: number | null;
  saturated: boolean | null;
}> {
  const base = process.env.AI_INFERENCE_URL;
  const unavailable = {
    status: 'unavailable' as const,
    active: null,
    maxConcurrency: null,
    saturated: null,
  };
  if (!base) return unavailable;
  try {
    const response = await fetch(workerEndpoint(base, '/health/ready'), {
      signal: AbortSignal.timeout(1_000),
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return unavailable;
    }
    const body = (await readWorkerJson(response, MAX_STATUS_BYTES)) as Record<
      string,
      unknown
    > | null;
    if (
      body?.status !== 'ok' ||
      !Number.isSafeInteger(body.active) ||
      !Number.isSafeInteger(body.maxConcurrency) ||
      typeof body.saturated !== 'boolean'
    )
      return unavailable;
    return {
      status: 'ok',
      active: Number(body.active),
      maxConcurrency: Number(body.maxConcurrency),
      saturated: body.saturated,
    };
  } catch {
    return unavailable;
  }
}
