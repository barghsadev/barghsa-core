import { promises as dns, type LookupAddress } from 'node:dns';
import { get } from 'node:https';
import { afterEach, expect, it, vi } from 'vitest';
import { collectorAgent, collectorEndpoint } from './index.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each(['traces', 'metrics'] as const)(
  'checks the remote %s collector at socket creation and fails closed on mixed DNS',
  async (signal) => {
    const origin = 'https://collector.example.test';
    vi.stubEnv(
      signal === 'traces' ? 'BARGHSA_OTLP_TRACES_ORIGIN' : 'BARGHSA_OTLP_METRICS_ORIGIN',
      origin
    );
    const endpoint = collectorEndpoint(origin + '/v1/' + signal, signal);
    const resolver: {
      lookup(host: string, options: { all: true; verbatim: true }): Promise<LookupAddress[]>;
    } = dns;
    const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: 'fd00::1', family: 6 },
    ]);
    const agent = await collectorAgent(endpoint.protocol, 500);
    try {
      const failure = await new Promise<Error>((resolve, reject) => {
        const request = get(endpoint, { agent }, (response) => {
          response.destroy();
          reject(new Error('Collector transport should have refused the address set'));
        });
        request.on('error', resolve);
      });
      expect(failure.message).toBe('Destination host is not allowed');
      expect(lookup).toHaveBeenCalledExactlyOnceWith(endpoint.hostname, {
        all: true,
        verbatim: true,
      });
    } finally {
      agent.destroy();
    }
  }
);
