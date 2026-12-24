const { createHash, createHmac, randomUUID } = require('node:crypto');
const { open } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { isDeepStrictEqual } = require('node:util');

const origin = 'https://stg.barghsa.com';
const mount = '/run/secrets/storage-webhook-key';

function requireProof(condition) {
  if (!condition) throw new Error('Storage callback evidence is incomplete');
}

function candidate(env, expected) {
  requireProof(
    env.BARGHSA_DEPLOYMENT_ENV === 'staging' &&
      env.APP_PUBLIC_URL === origin &&
      env.API_PUBLIC_URL === origin &&
      env.STORAGE_WEBHOOK_SIGNING_KEY_FILE === mount &&
      /^[0-9a-f]{40}$/.test(expected) &&
      env.BARGHSA_RELEASE_SHA === expected
  );
}

function stagingBucket(config) {
  const internal = 'http://objectstore:8333';
  requireProof(
    config.bucket === 'barghsa-staging' &&
      (config.privateEndpointUrl || config.endpoint) === internal &&
      (config.publicEndpointUrl || config.endpoint) === origin &&
      config.forcePathStyle === true
  );
  return config.bucket;
}

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const options = () => ({ redirect: 'error', signal: AbortSignal.timeout(5000) });

/** A fresh reservation is the only accepted input. The sender and worker must
 * finish the first delivery independently before we attempt a duplicate. */
async function verifyDelivery({
  pool,
  storage,
  reserveUpload,
  bucket,
  callback,
  signingKey,
  readCappedBytes,
  wait = delay,
}) {
  const nonce = randomUUID();
  const key = 'uploads/document/' + nonce + '.pdf';
  const contentType = 'application/pdf';
  const bytes = Buffer.from('%PDF-1.7\n% staging object delivery ' + nonce + '\n%%EOF\n');
  await reserveUpload({
    key,
    userId: 'staging-storage-canary',
    fileName: 'staging-webhook.pdf',
    fileSize: bytes.length,
    category: 'document',
    contentType,
    expiresIn: 300,
  });
  await storage.putObject(key, bytes, contentType);
  const stats = await storage.getObject(key);
  const { bytes: content, truncated } = await readCappedBytes(stats.body, bytes.length);
  const version = stats.versionId;
  requireProof(
    !truncated &&
      Buffer.from(content).equals(bytes) &&
      stats.contentLength === bytes.length &&
      stats.contentType === contentType &&
      typeof version === 'string' &&
      /^[0-9a-f]{32}$/.test(version)
  );
  // Preserve the sender's exact field ordering. Never submit until the first
  // encrypted event already has a committed worker observation.
  const body = JSON.stringify({ event_type: 'object-created', bucket, key, version_id: version });
  const id = sha(body);
  async function read() {
    const { rows } = await pool.query(
      `SELECT e.attempts,e.outcome,e.received_at::text,e.processed_at::text,
              e.encrypted_payload, r.id, r.updated_at::text, r.metadata->>'providerObservedVersion' AS observed,
              r.status='removed' AND r.signed_at IS NULL AND r.cleanup_operation IS NULL
              AND r.metadata->>'provisionalUpload'='true' AND r.metadata->>'deletionRequested'='true'
              AND r.metadata->>'uploadedBy'='staging-storage-canary'
              AND r.metadata->>'scanState'='Uploading'
              AND (r.metadata->>'uploadExpiresAt')::timestamptz>clock_timestamp() AS pending
         FROM storage_webhook_events e JOIN storage_records r ON r.storage_key=$2
        WHERE e.event_id=$1`,
      [id, key]
    );
    requireProof(rows.length <= 1);
    return rows[0];
  }
  let receipt;
  for (let attempt = 0; attempt <= 30; attempt++) {
    receipt = await read();
    if (receipt?.processed_at || attempt === 30) break;
    await wait(1000);
  }
  requireProof(
    receipt?.outcome === 'observed' &&
      receipt.processed_at &&
      receipt.attempts >= 1 &&
      receipt.observed === version &&
      receipt.pending &&
      receipt.encrypted_payload &&
      !receipt.encrypted_payload.includes(key)
  );
  const time = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', signingKey)
    .update(id + '.' + time + '.' + body)
    .digest('base64');
  const response = await fetch(callback, {
    ...options(),
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Barghsa-Webhook-Id': id,
      'X-Barghsa-Webhook-Timestamp': time,
      'X-Barghsa-Webhook-Signature': signature,
    },
    body,
  });
  requireProof(response.status === 202 && response.body);
  const ack = await readCappedBytes(response.body, 256);
  requireProof(
    !ack.truncated &&
      isDeepStrictEqual(JSON.parse(Buffer.from(ack.bytes).toString()), { received: true })
  );
  requireProof(isDeepStrictEqual(receipt, await read()));
  return {
    eventId: id,
    attempts: receipt.attempts,
    receivedAt: receipt.received_at,
    processedAt: receipt.processed_at,
    versionHash: sha(version),
    duplicatePreserved: true,
    provisional: true,
  };
}

async function main() {
  const commit = process.argv[2];
  candidate(process.env, commit);
  const db = require('@barghsa/db');
  const {
    runtimeStorageProvider,
    storedStorageConfig,
    environmentStorageConfig,
    STORAGE_UPLOAD_WEBHOOK_PATH,
    readCappedBytes,
  } = require('@barghsa/shared/storage');
  const { reserveUpload } = require('./dist/src/upload/upload-reservations.js');
  const file = await open(mount, 'r');
  let key;
  try {
    const buffer = Buffer.alloc(129);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    key = buffer.subarray(0, bytesRead).toString('utf8').trim();
    requireProof(bytesRead < buffer.length && /^[a-f0-9]{64}$/i.test(key));
  } finally {
    await file.close();
  }
  const pool = db.createDbPool({ poolMax: 2, poolMin: 0 });
  let storage;
  async function ready() {
    const res = await fetch(origin + '/api/health/ready', options());
    requireProof(res.status === 200 && res.body);
    const { bytes, truncated } = await readCappedBytes(res.body, 65536);
    const info = JSON.parse(Buffer.from(bytes).toString());
    requireProof(
      !truncated &&
        info.status === 'ok' &&
        info.commit === commit &&
        info.checks?.objectStorage?.status === 'ok'
    );
  }
  try {
    await ready();
    const stored = await db.loadStoredStorageConfiguration();
    const bucket = stagingBucket(
      stored === null ? environmentStorageConfig() : storedStorageConfig.parse(stored)
    );
    storage = runtimeStorageProvider(async () => stored);
    const evidence = await verifyDelivery({
      pool,
      storage,
      reserveUpload,
      bucket,
      callback: origin + STORAGE_UPLOAD_WEBHOOK_PATH,
      signingKey: Buffer.from(key, 'hex'),
      readCappedBytes,
    });
    await ready();
    process.stdout.write(JSON.stringify({ commit, ...evidence }) + '\n');
  } finally {
    storage?.destroy?.();
    await db.closeDbPools();
  }
}

module.exports = { candidate, stagingBucket, verifyDelivery };
if (require.main === module || process.argv[1] === '-') {
  main().catch(() => {
    process.stderr.write(
      'Staging storage webhook proof failed. Check release health, notification routing and worker processing.\n'
    );
    process.exitCode = 1;
  });
}
