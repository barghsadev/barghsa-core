import promClient from 'prom-client';
import { isIP } from 'node:net';
import { guardedRequest, GuardedResponseTooLargeError } from '@barghsa/shared/ai-models';
import { CircuitBreaker, resolveCircuitBreakerConfig } from '../verification/circuit-breaker.js';

const MAX_BILL_RESPONSE_BYTES = 2 * 1024 * 1024;

const circuitState = new promClient.Gauge({
  name: 'bill_provider_circuit_state',
  help: 'Bill provider circuit state (0 closed, 1 open, 2 half-open)',
  labelNames: ['service'] as const,
});
const operations = new promClient.Counter({
  name: 'bill_provider_operations_total',
  help: 'Admitted bill provider operations by outcome after any retries',
  labelNames: ['service', 'outcome'] as const,
});

export function createBillProviderCircuit(service: 'electricity' | 'saving') {
  const breaker = new CircuitBreaker(resolveCircuitBreakerConfig('BILL_PROVIDER'));
  operations.inc({ service, outcome: 'responded' }, 0);
  operations.inc({ service, outcome: 'failed' }, 0);
  const observeState = () => {
    const state = breaker.getState();
    circuitState.set({ service }, state === 'CLOSED' ? 0 : state === 'OPEN' ? 1 : 2);
  };
  return async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await breaker.call(async () => {
        observeState();
        try {
          const result = await operation();
          operations.inc({ service, outcome: 'responded' });
          return result;
        } catch (error) {
          operations.inc({ service, outcome: 'failed' });
          throw error;
        }
      });
    } finally {
      observeState();
    }
  };
}

export async function fetchBillProviderJson(
  url: URL,
  token: string,
  timeoutMs: number
): Promise<unknown> {
  // Development fixtures bind this exact address. Never exempt a DNS name
  // from the connection-time checks, even when the provider URL is configured.
  const loopback =
    (process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'development') &&
    url.hostname === '127.0.0.1';
  if (!loopback && isIP(url.hostname.replace(/^\[|\]$/g, ''))) throw new Error('provider_error');
  let response;
  try {
    response = await guardedRequest(url.href, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      maxBytes: MAX_BILL_RESPONSE_BYTES,
      timeoutMs,
      ...(loopback && { allowHttp: true, allowlist: ['127.0.0.1'] }),
    });
  } catch (error) {
    if (error instanceof GuardedResponseTooLargeError) throw new Error('invalid_data');
    if (error instanceof Error && error.name === 'AbortError')
      throw new DOMException('Bill provider timed out', 'TimeoutError');
    throw new Error('provider_error');
  }
  if (response.status === 401 || response.status === 403) throw new Error('auth_error');
  if (response.status < 200 || response.status >= 300) throw new Error('provider_error');
  if (!response.body.length) throw new Error('invalid_data');
  return JSON.parse(new TextDecoder().decode(response.body));
}
