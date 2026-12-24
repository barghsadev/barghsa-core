import { isIP } from 'node:net';
import { z } from 'zod';
import { SecretCipher } from '../auth-delivery/crypto.js';
import { fetchPublicProvider } from '../auth-delivery/provider-fetch.js';
import { createStorageProvider } from './storage-factory.js';
import type { IFileStorageProvider } from './storage-provider.js';

export const STORAGE_CONFIG_KEY = 'storage.active';
export const MULTIPART_CLEANUP_POLICY_KEY = 'storage.multipart_orphan_hours';
export const DEFAULT_MULTIPART_CLEANUP_HOURS = 24;
export const multipartCleanupPolicy = z.strictObject({
  hours: z.number().int().min(1).max(168),
});
export const multipartCleanupPolicyUpdate = multipartCleanupPolicy.extend({
  version: z.number().int().min(0),
});

const endpoint = z
  .string()
  .max(2048)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return (
        ['http:', 'https:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        (url.pathname === '/' || url.pathname === '')
      );
    } catch {
      return false;
    }
  }, 'Use an HTTP(S) origin without credentials, paths or query parameters');

export const storageConfigFields = z
  .object({
    endpoint,
    region: z.string().trim().min(1).max(128),
    bucket: z.string().trim().min(1).max(255),
    accessKeyId: z.string().max(256),
    forcePathStyle: z.boolean(),
    privateEndpointUrl: endpoint,
    publicEndpointUrl: endpoint,
  })
  .strict();
export type StorageConfigFields = z.infer<typeof storageConfigFields>;
const endpointFields = ['endpoint', 'privateEndpointUrl', 'publicEndpointUrl'] as const;

function approvedStorageOrigins(): ReadonlySet<string> {
  const origins = new Set<string>();
  for (const raw of [
    process.env.S3_ENDPOINT,
    process.env.S3_PRIVATE_ENDPOINT,
    process.env.S3_PUBLIC_ENDPOINT,
    ...(process.env.S3_ALLOWED_ENDPOINT_ORIGINS ?? '').split(','),
  ]) {
    const value = raw?.trim();
    if (value && endpoint.safeParse(value).success) origins.add(new URL(value).origin);
  }
  return origins;
}

// Only deployment configuration can designate a private network route. A
// staff-selected field name or an additional approved hostname cannot do so.
function privateStorageRoute(url: URL) {
  const internal =
    process.env.S3_PRIVATE_ENDPOINT?.trim() ||
    (url.protocol === 'http:' ? process.env.S3_ENDPOINT?.trim() : undefined);
  if (internal && endpoint.safeParse(internal).success && new URL(internal).origin === url.origin)
    return true;
  // Local MinIO can be registered by exact origin without setting a
  // deployment default. Keep this exception off privileged ports and DNS.
  return url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port) >= 1024;
}

function publicStorageRoute(url: URL) {
  return (
    url.protocol === 'https:' &&
    !isIP(url.hostname.replace(/^\[|\]$/g, '')) &&
    !/(^|\.)localhost\.?$/.test(url.hostname)
  );
}

/** Read only the SDK-generated URL for the server-owned connection probe. */
export function fetchStorageProbe(signedUrl: string, signal: AbortSignal) {
  const url = new URL(signedUrl);
  const internal = approvedStorageOrigins().has(url.origin) && privateStorageRoute(url);
  const send = internal ? fetch : fetchPublicProvider;
  return send(url, { signal, redirect: 'error' });
}

export function unapprovedStorageEndpointFields(
  config: StorageConfigFields,
  approved = approvedStorageOrigins()
) {
  return endpointFields.filter((field) => {
    const value = config[field];
    if (!value) return false;
    if (!endpoint.safeParse(value).success) return true;
    const url = new URL(value);
    return !approved.has(url.origin) || (!privateStorageRoute(url) && !publicStorageRoute(url));
  });
}

export const storageConfigUpdate = storageConfigFields
  .extend({
    version: z.number().int().min(0),
    secretAccessKey: z.string().max(4096).optional(),
  })
  .strict();
export const storedStorageConfig = storageConfigFields
  .extend({
    encryptedSecret: z.string().nullable(),
  })
  .strict();
export type StoredStorageConfig = z.infer<typeof storedStorageConfig>;

function storageCipher() {
  const cipher = new SecretCipher('STORAGE_CONFIG_ENCRYPTION_KEY');
  if (!cipher.available) throw new Error('Storage configuration encryption is unavailable');
  return cipher;
}
export function encryptStorageSecret(secret: string): string | null {
  return secret ? storageCipher().encrypt(JSON.stringify(secret), STORAGE_CONFIG_KEY) : null;
}
export function decryptStorageSecret(secret: string | null): string {
  if (!secret) return '';
  const value: unknown = JSON.parse(storageCipher().decrypt(secret, STORAGE_CONFIG_KEY));
  if (typeof value !== 'string') throw new Error('Invalid storage secret');
  return value;
}
export function environmentStorageConfig(): StorageConfigFields & { secretAccessKey: string } {
  return {
    endpoint: process.env.S3_ENDPOINT ?? '',
    region: process.env.S3_REGION ?? '',
    bucket: process.env.S3_BUCKET ?? '',
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    privateEndpointUrl: process.env.S3_PRIVATE_ENDPOINT ?? '',
    publicEndpointUrl: process.env.S3_PUBLIC_ENDPOINT ?? '',
  };
}

export function configuredStorageProviders(
  config: StorageConfigFields & { secretAccessKey: string },
  probe = false
) {
  const approved = approvedStorageOrigins();
  if (unapprovedStorageEndpointFields(config, approved).length)
    throw new Error('Storage endpoint is not approved');
  const create = (endpoint: string) =>
    createStorageProvider({
      bucket: config.bucket,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      ...(probe ? { requestTimeoutMs: 5000, maxRetries: 1, observeCircuit: false } : {}),
      ...(endpoint ? { endpoint, approvedEndpointOrigins: approved } : {}),
      publicNetwork: !endpoint || !privateStorageRoute(new URL(endpoint)),
      ...(config.accessKeyId ? { accessKeyId: config.accessKeyId } : {}),
      ...(config.secretAccessKey ? { secretAccessKey: config.secretAccessKey } : {}),
    });
  return {
    internal: create(config.privateEndpointUrl || config.endpoint),
    browser: create(config.publicEndpointUrl || config.endpoint),
  };
}

/** Resolve durable configuration at each operation; cache only constructed SDK clients. */
export function runtimeStorageProvider(
  load: () => Promise<unknown | null>,
  unavailable: () => Error = () => new Error('Storage configuration is unavailable')
): IFileStorageProvider {
  let closed = false;
  let cachedKey = '';
  let cached: ReturnType<typeof configuredStorageProviders> | undefined;
  async function resolveCurrent() {
    if (closed) throw unavailable();
    const value = await load();
    if (closed) throw unavailable();
    const config =
      value === null
        ? environmentStorageConfig()
        : (() => {
            const stored = storedStorageConfig.parse(value);
            return { ...stored, secretAccessKey: decryptStorageSecret(stored.encryptedSecret) };
          })();
    if (!config.bucket || !config.region) throw new Error('Storage provider is not configured');
    const key = JSON.stringify(config);
    if (!cached || key !== cachedKey) {
      cached = configuredStorageProviders(config);
      cachedKey = key;
    }
    return cached;
  }
  async function current() {
    try {
      return await resolveCurrent();
    } catch {
      throw unavailable();
    }
  }
  return {
    destroy: () => {
      closed = true;
      cached?.internal.destroy?.();
      cached?.browser.destroy?.();
      cached = undefined;
      cachedKey = '';
    },
    checkHealth: async (signal) => {
      const provider = (await current()).internal;
      if (!provider.checkHealth) throw unavailable();
      await provider.checkHealth(signal);
    },
    scheduleExpiration: async (key) => {
      const provider = (await current()).internal;
      if (!provider.scheduleExpiration) throw unavailable();
      return provider.scheduleExpiration(key);
    },
    deleteObjectVersions: async (key) => {
      const provider = (await current()).internal;
      if (!provider.deleteObjectVersions) throw unavailable();
      return provider.deleteObjectVersions(key);
    },
    createMultipartUpload: async (key, contentType) => {
      const provider = (await current()).internal;
      if (!provider.createMultipartUpload) throw unavailable();
      return provider.createMultipartUpload(key, contentType);
    },
    presignedUploadPartUrl: async (key, uploadId, partNumber, expiresIn) => {
      const provider = (await current()).browser;
      if (!provider.presignedUploadPartUrl) throw unavailable();
      return provider.presignedUploadPartUrl(key, uploadId, partNumber, expiresIn);
    },
    listMultipartParts: async (key, uploadId) => {
      const provider = (await current()).internal;
      if (!provider.listMultipartParts) throw unavailable();
      return provider.listMultipartParts(key, uploadId);
    },
    completeMultipartUpload: async (key, uploadId, parts) => {
      const provider = (await current()).internal;
      if (!provider.completeMultipartUpload) throw unavailable();
      return provider.completeMultipartUpload(key, uploadId, parts);
    },
    abortMultipartUpload: async (key, uploadId) => {
      const provider = (await current()).internal;
      if (!provider.abortMultipartUpload) throw unavailable();
      return provider.abortMultipartUpload(key, uploadId);
    },
    listMultipartUploads: async (prefix, maxUploads, keyMarker, uploadIdMarker) => {
      const provider = (await current()).internal;
      if (!provider.listMultipartUploads) throw unavailable();
      return provider.listMultipartUploads(prefix, maxUploads, keyMarker, uploadIdMarker);
    },
    putObject: async (...args) => (await current()).internal.putObject(...args),
    upload: async (...args) => (await current()).internal.upload(...args),
    download: async (...args) => (await current()).internal.download(...args),
    copy: async (...args) => (await current()).internal.copy(...args),
    delete: async (...args) => (await current()).internal.delete(...args),
    deleteObjects: async (...args) => (await current()).internal.deleteObjects(...args),
    objectExists: async (...args) => (await current()).internal.objectExists(...args),
    getSignedUrl: async (...args) => (await current()).browser.getSignedUrl(...args),
    getObject: async (...args) => (await current()).internal.getObject(...args),
    deleteObject: async (...args) => (await current()).internal.deleteObject(...args),
    listObjects: async (...args) => (await current()).internal.listObjects(...args),
    presignedPutUrl: async (...args) => (await current()).browser.presignedPutUrl(...args),
    presignedGetUrl: async (...args) => (await current()).browser.presignedGetUrl(...args),
  };
}
