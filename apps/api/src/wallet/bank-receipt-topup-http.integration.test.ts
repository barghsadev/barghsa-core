import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHttpFixture } from '../test/http-fixture.js';
import { BANK_RECEIPT_STORAGE_PURPOSE, parseBankReceiptTopUpReview } from '@barghsa/shared/finance';

let http: Awaited<ReturnType<typeof startHttpFixture>>;
beforeAll(async () => {
  http = await startHttpFixture(process.env.TEST_DATABASE_URL!);
}, 40_000);
afterAll(async () => {
  await http?.close();
});

async function seed(server = http) {
  const userId = randomUUID();
  const profileId = randomUUID();
  const sessionId = randomUUID();
  const csrf = randomUUID();
  const attachmentKey = `uploads/document/${randomUUID()}.pdf`;
  const idempotencyKey = randomUUID();
  await server.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES ($1,$1,'test-only')",
    [userId]
  );
  await server.pool.query("INSERT INTO profiles(id,user_id,status) VALUES ($1,$2,'ACTIVE')", [
    profileId,
    userId,
  ]);
  await server.pool.query('INSERT INTO user_profile_contexts(user_id,profile_id) VALUES ($1,$2)', [
    userId,
    profileId,
  ]);
  await server.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES ($1,$2,$3,$1,NOW()+INTERVAL '1 hour',NOW()+INTERVAL '30 minutes')",
    [sessionId, userId, csrf]
  );
  await server.pool.query(
    `INSERT INTO storage_records(storage_key,status,metadata,file_size,content_type,category,file_name)
     VALUES($1,'active',$2::jsonb,4096,'application/pdf','document','transfer.pdf')`,
    [
      attachmentKey,
      JSON.stringify({
        verified: true,
        uploadedBy: userId,
        profileId,
        purpose: BANK_RECEIPT_STORAGE_PURPOSE,
      }),
    ]
  );
  const headers = {
    Cookie: `barghsa_session=${sessionId}`,
    'X-CSRF-Token': csrf,
    'Content-Type': 'application/json',
  };
  const details = {
    amount: '250000',
    paymentDate: '2026-08-15',
    payerReference: 'TRK-998877',
    attachmentKey,
    customerNote: 'Branch transfer',
  };
  const path = `${server.base}/api/wallet/${profileId}/bank-receipt-top-ups`;
  return { profileId, idempotencyKey, attachmentKey, headers, details, path };
}

it('rejects oversized header and body keys without reserving a receipt or writing a pending credit', async () => {
  const input = await seed();
  for (const [url, headers, fields] of [
    [input.path + '/review', input.headers, { idempotencyKey: 'ش'.repeat(513) }],
    [
      input.path,
      { ...input.headers, 'Idempotency-Key': 'x'.repeat(1025) },
      { idempotencyKey: input.idempotencyKey, expectedReviewHash: 'a'.repeat(64) },
    ],
  ] as const) {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...input.details, ...fields }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION:PARSE:ZOD_ERROR' } });
  }
  const rows = await http.pool.query('SELECT id FROM wallet_transactions WHERE wallet_id=$1', [
    input.profileId,
  ]);
  expect(rows.rows).toEqual([]);
  expect(
    (await http.pool.query('SELECT id FROM bank_receipts WHERE profile_id=$1', [input.profileId]))
      .rows
  ).toEqual([]);
});

it('reviews the bank receipt and requires its exact hash before Pending submission', async () => {
  const input = await seed();
  const preview = await fetch(`${input.path}/review`, {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({ ...input.details, idempotencyKey: input.idempotencyKey }),
  });
  expect(preview.status, await preview.clone().text()).toBe(200);
  const review = (await preview.json()) as {
    hash: string;
    data: { amountIrR: string; fileName: string; creditRule: string };
  };
  expect(review.data).toMatchObject({
    amountIrR: '250000',
    fileName: 'transfer.pdf',
    creditRule: 'after_finance_confirmation',
  });
  const namedPreview = await fetch(`${input.path}/review`, {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      ...input.details,
      bankName: '  بانک ملی  ',
      idempotencyKey: input.idempotencyKey,
    }),
  });
  expect(namedPreview.status).toBe(200);
  const named = parseBankReceiptTopUpReview(await namedPreview.json());
  if (!named) throw new Error('Expected valid bank-name review');
  expect(named.data.bankName).toBe('بانک ملی');
  expect(named.hash).not.toBe(review.hash);
  const invalidPreview = await fetch(`${input.path}/review`, {
    method: 'POST',
    headers: input.headers,
    body: JSON.stringify({
      ...input.details,
      bankName: 'Bank\tName',
      idempotencyKey: input.idempotencyKey,
    }),
  });
  expect(invalidPreview.status).toBe(400);
  const changedBank = await fetch(input.path, {
    method: 'POST',
    headers: { ...input.headers, 'Idempotency-Key': input.idempotencyKey },
    body: JSON.stringify({
      ...input.details,
      bankName: 'Other bank',
      expectedReviewHash: review.hash,
    }),
  });
  expect(changedBank.status).toBe(409);
  const submit = (expectedReviewHash?: string) =>
    fetch(input.path, {
      method: 'POST',
      headers: { ...input.headers, 'Idempotency-Key': input.idempotencyKey },
      body: JSON.stringify({ ...input.details, expectedReviewHash }),
    });
  expect((await submit()).status).toBe(400);
  expect((await submit('0'.repeat(64))).status).toBe(409);
  await http.pool.query('UPDATE storage_records SET file_name=$2 WHERE storage_key=$1', [
    input.attachmentKey,
    'changed.pdf',
  ]);
  expect((await submit(review.hash)).status).toBe(409);
  expect(
    (
      await http.pool.query('SELECT id FROM wallet_transactions WHERE idempotency_key=$1', [
        input.idempotencyKey,
      ])
    ).rows
  ).toEqual([]);
});

for (const flow of ['wallet', 'invoice'] as const) {
  async function receiptFixture(server = http) {
    const input = await seed(server);
    const invoiceId = randomUUID();
    if (flow === 'invoice')
      await server.pool.query(
        "INSERT INTO invoices(id,profile_id,state,total_amount) VALUES ($1,$2,'Unpaid',1000)",
        [invoiceId, input.profileId]
      );
    return {
      ...input,
      path:
        flow === 'wallet' ? input.path : `${server.base}/api/invoices/${invoiceId}/bank-receipts`,
    };
  }
  async function assertRejectedReceipt(server: typeof http, field: string, value: unknown) {
    const input = await receiptFixture(server);
    for (const review of [true, false]) {
      const response = await fetch(`${input.path}${review ? '/review' : ''}`, {
        method: 'POST',
        headers: { ...input.headers, 'Idempotency-Key': input.idempotencyKey },
        body: JSON.stringify({
          ...input.details,
          ...(review
            ? flow === 'wallet'
              ? { idempotencyKey: input.idempotencyKey }
              : {}
            : { expectedReviewHash: 'a'.repeat(64) }),
          [field]: value,
        }),
      });
      expect(response.status, await response.clone().text()).toBe(400);
      const payload = await response.json();
      expect(payload).toMatchObject({
        error: { code: 'VALIDATION:INPUT:INVALID', fields: [field] },
      });
      expect(JSON.stringify(payload)).not.toContain('private');
      expect(JSON.stringify(payload)).not.toContain('Bank\tName');
    }
    expect(
      (
        await server.pool.query('SELECT id FROM wallet_transactions WHERE wallet_id=$1', [
          input.profileId,
        ])
      ).rows
    ).toEqual([]);
    expect(
      (
        await server.pool.query('SELECT id FROM bank_receipts WHERE profile_id=$1', [
          input.profileId,
        ])
      ).rows
    ).toEqual([]);
    expect(
      (
        await server.pool.query(
          'SELECT storage_key FROM bank_receipt_attachment_claims WHERE storage_key=$1',
          [input.attachmentKey]
        )
      ).rows
    ).toEqual([]);
    expect(
      (
        await server.pool.query('SELECT status FROM storage_records WHERE storage_key=$1', [
          input.attachmentKey,
        ])
      ).rows
    ).toEqual([{ status: 'active' }]);
  }
  it.each([
    ['amount', '0'],
    ['amount', false],
    ['paymentDate', '2026-02-30'],
    ['payerReference', 'private\u0001reference'],
    ['bankName', 'Bank\tName'],
    ['customerNote', 'x'.repeat(2001)],
    ['attachmentKey', 'invalid-key'],
  ])(
    `${flow} identifies an invalid %s without claiming an attachment or writing money`,
    (field, value) => assertRejectedReceipt(http, field, value)
  );
  // Each group exercises the real HTTP guard. Invoice submission permits
  // ten requests per minute from one IP, regardless of the fixture user.
  describe(`${flow} protected envelope`, () => {
    let commandHttp: Awaited<ReturnType<typeof startHttpFixture>>;
    beforeAll(async () => {
      commandHttp = await startHttpFixture(process.env.TEST_DATABASE_URL!);
    }, 40_000);
    afterAll(async () => {
      await commandHttp?.close();
    });
    it.each([
      ['amount', Number.MAX_SAFE_INTEGER + 1],
      ['amount', '9223372036854775808'],
      ['payerReference', 'r'.repeat(129)],
      ['attachmentKey', 'private'.repeat(30)],
    ])(
      `${flow} refuses an out-of-range %s before reserving an attachment or writing money`,
      (field, value) => assertRejectedReceipt(commandHttp, field, value)
    );
    it.each(['missing hash', 'invalid hash', 'unknown key'])(
      `${flow} retains a generic parse error for %s`,
      async (kind) => {
        const input = await receiptFixture(commandHttp);
        const body = {
          ...input.details,
          amount: '0',
          ...(kind === 'missing hash'
            ? {}
            : { expectedReviewHash: kind === 'invalid hash' ? 'bad' : 'a'.repeat(64) }),
          ...(kind === 'unknown key' ? { private: 'must not be echoed' } : {}),
        };
        const response = await fetch(input.path, {
          method: 'POST',
          headers: { ...input.headers, 'Idempotency-Key': input.idempotencyKey },
          body: JSON.stringify(body),
        });
        expect(response.status).toBe(400);
        const payload = (await response.json()) as { error: { code: string; fields?: unknown } };
        expect(payload.error.code).toBe('VALIDATION:PARSE:ZOD_ERROR');
        expect(payload.error.fields).toBeUndefined();
        expect(JSON.stringify(payload)).not.toContain('must not be echoed');
      }
    );
  });
}
