import { promises as dns, type LookupAddress } from 'node:dns';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { S3Client } from '@aws-sdk/client-s3';
import { S3StorageProvider } from './s3-storage-provider.js';
import {
  encryptStorageSecret,
  decryptStorageSecret,
  runtimeStorageProvider,
  storageConfigFields,
  environmentStorageConfig,
  configuredStorageProviders,
  fetchStorageProbe,
  unapprovedStorageEndpointFields,
} from './runtime-config.js';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const fields = {
  endpoint: 'https://default.example.test',
  privateEndpointUrl: 'https://private.example.test',
  publicEndpointUrl: 'https://browser.example.test',
  region: 'us-east-1',
  bucket: 'test-bucket',
  accessKeyId: 'first-key',
  forcePathStyle: true,
};
const approvedOrigins = [fields.endpoint, fields.privateEndpointUrl, fields.publicEndpointUrl];
beforeEach(() => {
  vi.stubEnv('S3_ALLOWED_ENDPOINT_ORIGINS', approvedOrigins.join(','));
});

it('only accepts exact protected storage origins or the SDK default', () => {
  vi.stubEnv('S3_PRIVATE_ENDPOINT', 'http://objectstore:8333');
  expect(
    unapprovedStorageEndpointFields({
      ...fields,
      endpoint: '',
      privateEndpointUrl: 'http://objectstore:8333/',
    })
  ).toEqual([]);
  expect(
    unapprovedStorageEndpointFields({
      ...fields,
      endpoint: 'http://169.254.169.254',
      privateEndpointUrl: 'http://objectstore:8334',
      publicEndpointUrl: 'http://browser.example.test',
    })
  ).toEqual(['endpoint', 'privateEndpointUrl', 'publicEndpointUrl']);
});

it('refuses an unapproved stored origin instead of signing for it or falling back', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  vi.stubEnv('S3_PUBLIC_ENDPOINT', fields.publicEndpointUrl);
  const provider = runtimeStorageProvider(async () => ({
    ...fields,
    publicEndpointUrl: 'http://127.0.0.1:10123',
    encryptedSecret: encryptStorageSecret('secret'),
  }));
  await expect(provider.presignedGetUrl('file')).rejects.toThrow(
    'Storage configuration is unavailable'
  );
});

it.each(['AWS_ENDPOINT_URL', 'AWS_ENDPOINT_URL_S3'])(
  'uses the regional AWS endpoint with an ambient %s override',
  async (key) => {
    vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
    vi.stubEnv(key, 'https://sdk-override.example.test');
    vi.stubEnv('AWS_IGNORE_CONFIGURED_ENDPOINT_URLS', 'false');
    const provider = runtimeStorageProvider(async () => ({
      ...fields,
      endpoint: '',
      privateEndpointUrl: '',
      publicEndpointUrl: '',
      encryptedSecret: encryptStorageSecret('secret'),
    }));
    try {
      const signed = new URL(await provider.presignedGetUrl('file'));
      expect(signed.origin).toBe('https://s3.us-east-1.amazonaws.com');
      expect(signed.pathname).toBe('/test-bucket/file');
    } finally {
      provider.destroy!();
    }
  }
);

it('requires approval for the SDK-derived bucket hostname before signing or connecting', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  const load = async () => ({
    ...fields,
    forcePathStyle: false,
    encryptedSecret: encryptStorageSecret('secret'),
  });
  const blocked = runtimeStorageProvider(load);
  try {
    await expect(blocked.presignedGetUrl('file')).rejects.toThrow('destination is not approved');
    await expect(blocked.checkHealth!()).rejects.toThrow('destination is not approved');
  } finally {
    blocked.destroy!();
  }
  vi.stubEnv(
    'S3_ALLOWED_ENDPOINT_ORIGINS',
    [...approvedOrigins, 'https://test-bucket.browser.example.test'].join(',')
  );
  const approved = runtimeStorageProvider(load);
  try {
    expect(new URL(await approved.presignedGetUrl('file')).origin).toBe(
      'https://test-bucket.browser.example.test'
    );
  } finally {
    approved.destroy!();
  }
});
it.each([
  'not a URL',
  'ftp://storage.test',
  'https://user@storage.test',
  'https://:password@storage.test',
  'https://storage.test/path',
  'https://storage.test?secret=value',
  'https://storage.test#fragment',
])('rejects a storage endpoint that is not a credential-free origin: %s', (endpoint) => {
  for (const field of ['endpoint', 'privateEndpointUrl', 'publicEndpointUrl'])
    expect(storageConfigFields.safeParse({ ...fields, [field]: endpoint }).success).toBe(false);
});
it('reads explicit environment configuration and uses empty values only when absent', () => {
  const variables = {
    S3_ENDPOINT: fields.endpoint,
    S3_REGION: fields.region,
    S3_BUCKET: fields.bucket,
    S3_ACCESS_KEY_ID: fields.accessKeyId,
    S3_SECRET_ACCESS_KEY: 'environment-secret',
    S3_FORCE_PATH_STYLE: 'true',
    S3_PRIVATE_ENDPOINT: fields.privateEndpointUrl,
    S3_PUBLIC_ENDPOINT: fields.publicEndpointUrl,
  };
  for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
  expect(environmentStorageConfig()).toEqual({ ...fields, secretAccessKey: 'environment-secret' });
  for (const name of Object.keys(variables)) vi.stubEnv(name, undefined);
  expect(environmentStorageConfig()).toEqual({
    endpoint: '',
    region: '',
    bucket: '',
    accessKeyId: '',
    secretAccessKey: '',
    forcePathStyle: false,
    privateEndpointUrl: '',
    publicEndpointUrl: '',
  });
  expect(encryptStorageSecret('')).toBeNull();
  expect(decryptStorageSecret(null)).toBe('');
});
it('encrypts secrets with authenticated encryption and refuses a missing or wrong key', () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', '');
  expect(() => encryptStorageSecret('private')).toThrow();
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  const first = encryptStorageSecret('private')!;
  expect(first).not.toBe(encryptStorageSecret('private'));
  expect(first).not.toContain('private');
  expect(decryptStorageSecret(first)).toBe('private');
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'different-key');
  expect(() => decryptStorageSecret(first)).toThrow();
});
it('reads the previous storage key and writes with the current identifier', () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'old-storage-fixture-key');
  const previous = encryptStorageSecret('older-storage-credential')!;
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'new-storage-fixture-key');
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY_ID', 'current');
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_PREVIOUS_KEY', 'old-storage-fixture-key');
  const current = encryptStorageSecret('current-storage-credential')!;
  expect(current).toMatch(/^v2:current:/);
  expect(decryptStorageSecret(previous)).toBe('older-storage-credential');
  expect(decryptStorageSecret(current)).toBe('current-storage-credential');
});
it('uses the browser endpoint for scoped URLs and refreshes credentials on every operation', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  let value = { ...fields, encryptedSecret: encryptStorageSecret('first-secret') };
  const load = vi.fn(async () => value);
  const provider = runtimeStorageProvider(load);
  const first = new URL(await provider.presignedPutUrl('uploads/proof.pdf', 60));
  expect(first.origin).toBe(fields.publicEndpointUrl);
  expect(first.searchParams.get('X-Amz-Credential')).toContain('first-key/');
  expect(first.searchParams.get('X-Amz-Expires')).toBe('60');
  value = {
    ...value,
    accessKeyId: 'second-key',
    encryptedSecret: encryptStorageSecret('second-secret'),
  };
  const second = new URL(await provider.presignedGetUrl('sealed/proof.pdf', 90));
  expect(second.searchParams.get('X-Amz-Credential')).toContain('second-key/');
  const restarted = runtimeStorageProvider(load);
  expect(
    new URL(await restarted.presignedGetUrl('sealed/proof.pdf')).searchParams.get(
      'X-Amz-Credential'
    )
  ).toContain('second-key/');
  expect(load).toHaveBeenCalledTimes(3);
});
it('forwards destruction and multipart operations through the current provider', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  const deletion = vi
    .spyOn(S3StorageProvider.prototype, 'deleteObjectVersions')
    .mockResolvedValue(2);
  const creation = vi
    .spyOn(S3StorageProvider.prototype, 'createMultipartUpload')
    .mockResolvedValue('provider-upload');
  const provider = runtimeStorageProvider(async () => ({
    ...fields,
    encryptedSecret: encryptStorageSecret('secret'),
  }));
  expect(await provider.deleteObjectVersions!('business-documents/id/file')).toBe(2);
  expect(await provider.createMultipartUpload!('uploads/document/id.pdf', 'application/pdf')).toBe(
    'provider-upload'
  );
  const partUrl = new URL(
    await provider.presignedUploadPartUrl!('uploads/document/id.pdf', 'provider-upload', 1)
  );
  expect(partUrl.origin).toBe(fields.publicEndpointUrl);
  expect(deletion).toHaveBeenCalledWith('business-documents/id/file');
  expect(creation).toHaveBeenCalledWith('uploads/document/id.pdf', 'application/pdf');
  provider.destroy!();
});
it('does not silently fall back to environment credentials for invalid stored configuration', async () => {
  vi.stubEnv('S3_BUCKET', 'fallback-bucket');
  vi.stubEnv('S3_REGION', 'us-east-1');
  const provider = runtimeStorageProvider(async () => ({ ...fields, encryptedSecret: 'corrupt' }));
  await expect(provider.presignedGetUrl('file')).rejects.toThrow(
    'Storage configuration is unavailable'
  );
});

it('health checks use current stored private endpoint and credentials, without reading objects', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  const requests: Array<{ method: string | undefined; authorization: string }> = [];
  const server = createServer((request, response) => {
    requests.push({ method: request.method, authorization: request.headers.authorization ?? '' });
    response.writeHead(200).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing endpoint');
    let value = {
      ...fields,
      privateEndpointUrl: `http://127.0.0.1:${address.port}`,
      encryptedSecret: encryptStorageSecret('first-secret'),
    };
    vi.stubEnv('S3_PRIVATE_ENDPOINT', value.privateEndpointUrl);
    const provider = runtimeStorageProvider(async () => value);
    await provider.checkHealth!();
    value = {
      ...value,
      accessKeyId: 'rotated-key',
      encryptedSecret: encryptStorageSecret('second-secret'),
    };
    await provider.checkHealth!();
    expect(requests.map((r) => r.method)).toEqual(['HEAD', 'HEAD']);
    expect(requests[0]!.authorization).toContain('Credential=first-key/');
    expect(requests[1]!.authorization).toContain('Credential=rotated-key/');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it('closes both cached SDK clients and refuses operations after shutdown', async () => {
  vi.stubEnv('STORAGE_CONFIG_ENCRYPTION_KEY', 'test-storage-encryption-key');
  const destroy = vi.spyOn(S3Client.prototype, 'destroy');
  const load = vi.fn(async () => ({ ...fields, encryptedSecret: encryptStorageSecret('secret') }));
  const provider = runtimeStorageProvider(load);
  try {
    await provider.presignedGetUrl('proof.pdf');
    provider.destroy!();
    expect(destroy).toHaveBeenCalledTimes(2);
    await expect(provider.presignedGetUrl('proof.pdf')).rejects.toThrow(
      'Storage configuration is unavailable'
    );
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    destroy.mockRestore();
  }
});
it('does not recreate SDK clients if configuration resolves after shutdown', async () => {
  let release!: (value: null) => void;
  const provider = runtimeStorageProvider(
    () =>
      new Promise<null>((resolve) => {
        release = resolve;
      })
  );
  const request = provider.checkHealth!();
  provider.destroy!();
  release(null);
  await expect(request).rejects.toThrow('Storage configuration is unavailable');
});

it('checks every socket answer even for a preapproved storage hostname', async () => {
  const resolver: {
    lookup(host: string, options: { all: true; verbatim: true }): Promise<LookupAddress[]>;
  } = dns;
  const lookup = vi.spyOn(resolver, 'lookup').mockResolvedValue([
    { address: '93.184.216.34', family: 4 },
    { address: '10.0.0.2', family: 4 },
  ]);
  vi.stubEnv('S3_PRIVATE_ENDPOINT', '');
  vi.stubEnv('S3_ENDPOINT', fields.privateEndpointUrl);
  const clients = configuredStorageProviders({ ...fields, secretAccessKey: 'fixture' }, true);
  try {
    await expect(clients.internal.listObjects('', 1)).rejects.toThrow(
      'Destination host is not allowed'
    );
    expect(lookup).toHaveBeenCalledExactlyOnceWith('private.example.test', {
      all: true,
      verbatim: true,
    });
    await expect(
      fetchStorageProbe(fields.publicEndpointUrl + '/test-object', AbortSignal.timeout(2500))
    ).rejects.toMatchObject({ cause: { message: 'Destination host is not allowed' } });
    expect(lookup).toHaveBeenLastCalledWith('browser.example.test', { all: true, verbatim: true });
  } finally {
    clients.internal.destroy?.();
    clients.browser.destroy?.();
  }
});

it.each([
  'https://169.254.169.254',
  'https://[::1]',
  'https://provider.localhost',
  'http://remote.example.test',
])('denies unsafe candidates even when the public-origin list contains %s', (origin) => {
  vi.stubEnv('S3_ALLOWED_ENDPOINT_ORIGINS', [...approvedOrigins, origin].join(','));
  expect(unapprovedStorageEndpointFields({ ...fields, publicEndpointUrl: origin })).toEqual([
    'publicEndpointUrl',
  ]);
});

it('does not extend private service trust to another port or bucket host', () => {
  vi.stubEnv('S3_PRIVATE_ENDPOINT', 'http://objectstore:8333');
  vi.stubEnv(
    'S3_ALLOWED_ENDPOINT_ORIGINS',
    'http://objectstore:8334,http://test-bucket.objectstore:8333'
  );
  expect(
    unapprovedStorageEndpointFields({
      ...fields,
      endpoint: '',
      privateEndpointUrl: 'http://objectstore:8334',
      publicEndpointUrl: 'http://test-bucket.objectstore:8333',
    })
  ).toEqual(['privateEndpointUrl', 'publicEndpointUrl']);
});
