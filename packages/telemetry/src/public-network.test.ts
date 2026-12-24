import { promises as dns, type LookupAddress } from 'node:dns';
import { afterEach, expect, it, vi } from 'vitest';
import { isBlockedIp, publicLookup } from './public-network.js';

afterEach(() => vi.restoreAllMocks());

for (const ip of [
  '0.1.2.3',
  '10.255.255.255',
  '100.64.0.0',
  '100.127.255.255',
  '127.0.0.1',
  '169.254.169.254',
  '172.16.0.0',
  '172.31.255.255',
  '192.0.0.1',
  '192.0.2.254',
  '192.168.255.255',
  '198.18.0.0',
  '198.19.255.255',
  '198.51.100.1',
  '203.0.113.1',
  '224.0.0.1',
  '239.255.255.255',
  '240.0.0.0',
  '255.255.255.255',
  '::',
  '::1',
  'fc00::1',
  'fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
  'fe80::1',
  'febf::1',
  'ff02::1',
  '2001:db8::1',
  '2001:db8::192.0.2.1',
  '::ffff:127.0.0.1',
  '::ffff:a00:1',
  '0:0:0:0:0:ffff:c0a8:101',
  '::a9fe:a9fe',
  '64:ff9b::169.254.169.254',
  '64:ff9b::c0a8:101',
  '64:ff9b:1:ffff::1',
  'fe80::1%eth0',
  '',
  'not-an-ip',
  '256.1.1.1',
  '1.2.3',
])
  it(`blocks reserved, private or malformed destination ${ip}`, () =>
    expect(isBlockedIp(ip)).toBe(true));
for (const ip of [
  '8.8.8.8',
  '100.63.255.255',
  '100.128.0.0',
  '169.253.255.255',
  '172.15.255.255',
  '172.32.0.0',
  '192.0.1.1',
  '192.169.0.1',
  '198.17.255.255',
  '198.20.0.0',
  '198.51.99.1',
  '203.0.112.1',
  '223.255.255.255',
  '2606:4700:4700::1111',
  '2001:4860:4860:0:0:0:0:8888',
  '::ffff:8.8.8.8',
  '::ffff:808:808',
  '64:ff9b::808:808',
  '2606:4700::8.8.8.8',
])
  it(`permits address outside the guarded ranges ${ip}`, () => expect(isBlockedIp(ip)).toBe(false));

it('fails closed on empty and unavailable DNS and hands the validated answer to single-address callers', async () => {
  const resolver: {
    lookup(host: string, options: { all: true; verbatim: true }): Promise<LookupAddress[]>;
  } = dns;
  const lookup = vi
    .spyOn(resolver, 'lookup')
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('test resolver error'))
    .mockResolvedValueOnce([{ address: '2606:4700:4700::1111', family: 6 }]);
  const dial = () =>
    new Promise((resolve, reject) =>
      publicLookup('service.example.test', {}, (error, address, family) =>
        error ? reject(error) : resolve({ address, family })
      )
    );
  await expect(dial()).rejects.toThrow('Destination host is not allowed');
  await expect(dial()).rejects.toThrow('Destination host could not be resolved');
  expect(await dial()).toEqual({ address: '2606:4700:4700::1111', family: 6 });
  expect(lookup).toHaveBeenCalledTimes(3);
});
