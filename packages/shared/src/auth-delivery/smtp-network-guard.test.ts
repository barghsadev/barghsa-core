import { afterEach, expect, it, vi } from 'vitest';
import { promises as dns } from 'node:dns';
import {
  hostIsAllowlisted,
  SmtpDestinationBlockedError,
  SmtpNetworkGuard,
} from './smtp-network-guard.js';
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it('matches explicit hosts after normalization without suffix or CIDR expansion', () => {
  expect(hostIsAllowlisted(' MAIL.Example.TEST. ', ['mail.example.test'])).toBe(true);
  for (const host of ['', ' ', 'evilmail.example.test', 'mail.example.test.evil', '127.0.0.1'])
    expect(hostIsAllowlisted(host, ['mail.example.test', '127.0.0.0/8'])).toBe(false);
});
it('applies explicit deployment exceptions without resolving their private hosts', async () => {
  vi.stubEnv('SMTP_HOST_ALLOWLIST', ' , internal.example.test , localhost, ');
  const resolve = vi.fn().mockRejectedValue(new Error('Must not resolve'));
  await expect(
    new SmtpNetworkGuard({ resolve }).assertHostAllowed('INTERNAL.EXAMPLE.TEST.')
  ).resolves.toBeUndefined();
  expect(resolve).not.toHaveBeenCalled();
});
it('lets an explicit empty allowlist override environment exceptions', async () => {
  vi.stubEnv('SMTP_HOST_ALLOWLIST', 'localhost');
  const guard = new SmtpNetworkGuard({ allowlist: [], resolve: async () => ['127.0.0.1'] });
  await expect(guard.assertHostAllowed('localhost')).rejects.toBeInstanceOf(
    SmtpDestinationBlockedError
  );
});
it('rejects an empty host before resolution', async () => {
  const resolve = vi.fn();
  await expect(new SmtpNetworkGuard({ resolve }).assertHostAllowed('  ')).rejects.toMatchObject({
    detail: 'empty SMTP host',
  });
  expect(resolve).not.toHaveBeenCalled();
});
it('blocks mixed public/private DNS answers and reports resolver failure or empty results', async () => {
  const resolve = vi
    .fn()
    .mockResolvedValueOnce(['8.8.8.8', '::ffff:7f00:1'])
    .mockResolvedValueOnce([])
    .mockRejectedValueOnce(new Error('Fixture DNS failure'));
  const guard = new SmtpNetworkGuard({ allowlist: [], resolve });
  await expect(guard.assertHostAllowed(' Mail.Example.Test. ')).rejects.toMatchObject({
    detail: 'resolves to blocked address ::ffff:7f00:1',
  });
  expect(resolve).toHaveBeenCalledWith('mail.example.test');
  await expect(guard.assertHostAllowed('mail.example.test')).rejects.toMatchObject({
    detail: 'host resolved to no addresses',
  });
  await expect(guard.assertHostAllowed('mail.example.test')).rejects.toMatchObject({
    detail: 'host could not be resolved: Fixture DNS failure',
  });
});
it('checks IP literals without DNS and checks every default DNS answer', async () => {
  vi.stubEnv('SMTP_HOST_ALLOWLIST', '');
  const lookup = vi.fn().mockResolvedValue([
    { address: '8.8.8.8', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 },
  ]);
  vi.spyOn(dns, 'lookup').mockImplementation(lookup);
  const guard = new SmtpNetworkGuard();
  await expect(guard.assertHostAllowed('8.8.8.8')).resolves.toBeUndefined();
  await expect(guard.assertHostAllowed('127.0.0.1')).rejects.toBeInstanceOf(
    SmtpDestinationBlockedError
  );
  expect(lookup).not.toHaveBeenCalled();
  await expect(guard.assertHostAllowed('mail.example.test')).resolves.toBeUndefined();
  expect(lookup).toHaveBeenCalledWith('mail.example.test', { all: true, verbatim: true });
});
