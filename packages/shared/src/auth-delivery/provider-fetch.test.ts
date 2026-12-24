import { promises as dns, type LookupAddress } from 'node:dns';
import { afterEach, expect, it, vi } from 'vitest';
import { fetchPublicProvider } from './provider-fetch.js';
import { publicLookup } from '@barghsa/telemetry/public-network';

const resolver: {
  lookup(host: string, options: { all: true; verbatim: true }): Promise<LookupAddress[]>;
} = dns;

afterEach(() => vi.restoreAllMocks());

it.each([
  'http://provider.example.test',
  'https://user:pass@provider.example.test',
  'https://127.1',
  'https://[::1]',
  'https://[::ffff:a9fe:a9fe]',
  'https://169.254.169.254',
  'https://8.8.8.8',
  'https://provider.localhost.',
])('refuses non-provider destinations before sending credentials to %s', async (url) => {
  const request = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
  await expect(fetchPublicProvider(url)).rejects.toThrow('Destination URL is not allowed');
  expect(request).not.toHaveBeenCalled();
});

it('pins the validated DNS set to the socket without resolving it again', async () => {
  const answers = [
    { address: '93.184.216.34', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 },
  ];
  const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValueOnce(answers);
  const addresses = await new Promise((resolve, reject) => {
    publicLookup('provider.example.test', { all: true }, (error, addresses) =>
      error ? reject(error) : resolve(addresses)
    );
  });
  expect(addresses).toEqual(answers);
  expect(lookup).toHaveBeenCalledOnce();
});

it.each([
  { answers: [] },
  { answers: [{ address: '169.254.169.254', family: 4 }] },
  {
    answers: [
      { address: '93.184.216.34', family: 4 },
      { address: 'fd00::1', family: 6 },
    ],
  },
])('blocks unsafe answers in the actual provider connector: $answers', async ({ answers }) => {
  const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue(answers);
  await expect(
    fetchPublicProvider('https://provider.example.test/send', { signal: AbortSignal.timeout(1500) })
  ).rejects.toMatchObject({ cause: { message: 'Destination host is not allowed' } });
  expect(lookup).toHaveBeenCalledOnce();
});

it('forces redirect rejection without losing caller deadlines or request bodies', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true }));
  const signal = AbortSignal.timeout(500);
  await fetchPublicProvider('https://provider.example.test/message', {
    signal,
    method: 'POST',
    body: 'payload',
    redirect: 'follow',
  });
  expect(request).toHaveBeenCalledWith(
    'https://provider.example.test/message',
    expect.objectContaining({
      redirect: 'error',
      signal,
      body: 'payload',
      dispatcher: expect.anything(),
    })
  );
});
