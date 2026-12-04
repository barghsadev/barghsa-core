import {
  expectContractCustomerDelivery,
  expectContractNoticeRollback,
} from '../test/contract-notification-proof.js';
import { expectProtectedLegacyCancellation } from '../test/electricity-status-notification-proof.js';
import {
  expectElectricityStatusDeliveries,
  expectElectricityStatusRollback,
  electricityDeliverySnapshot,
} from '../test/electricity-status-notification-proof.js';
import { expectCancellationRequestDelivery } from '../test/cancellation-request-notification-proof.js';
import {
  seedElectricityTerminalSignature,
  electricityTerminalEvidence,
} from '../test/electricity-terminal-signature.js';
import { expectCoreAudit } from '../test/core-audit.js';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { activateReadyContracts } from '@barghsa/db/contract-activation';
import { expireDueElectricityIncreases } from '@barghsa/db/electricity-increase-activation';
import { retryDueWalletRefunds, runWalletRefund } from '@barghsa/db/refund-processing';
import type { ElectricityPriceAdjustmentReview } from '@barghsa/shared/finance';
import { startHttpFixture } from '../test/http-fixture.js';
import { loadElectricityInitialInvoice } from './electricity-contract-invoice.js';
import { expectSubmissionAudit } from '../test/submission-audit.js';
import {
  expectOrderSubmitted,
  expectSubmissionNotificationRollback,
} from '../test/order-submission-notifications.js';
import {
  expectCancelledOrderNotification,
  expectOrderStatusRollback,
  orderDeliverySnapshot,
} from '../test/order-status-notification-proof.js';

let http: Awaited<ReturnType<typeof startHttpFixture>>;
let headers: Record<string, string>;
let staffHeaders: Record<string, string>;
let input: Record<string, unknown>;

beforeEach(async () => {
  http = await startHttpFixture(process.env.TEST_DATABASE_URL!);
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES('buyer','buyer@electricity.test','test-only')"
  );
  const session = randomUUID(),
    csrf = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,'buyer',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
    [session, csrf, randomUUID()]
  );
  headers = {
    Cookie: `barghsa_session=${session}`,
    'X-CSRF-Token': csrf,
    'Content-Type': 'application/json',
  };
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash,is_staff) VALUES('reviewer','reviewer@electricity.test','test-only',true)"
  );
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
  );
  const staffSession = randomUUID(),
    staffCsrf = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline,step_up_verified_at,operating_context) VALUES($1,'reviewer',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes',NOW(),'staff')",
    [staffSession, staffCsrf, randomUUID()]
  );
  staffHeaders = {
    Cookie: `barghsa_session=${staffSession}`,
    'X-CSRF-Token': staffCsrf,
    'Content-Type': 'application/json',
  };
  const profileId = (
    await http.pool.query(
      "INSERT INTO profiles(user_id,profile_type,status,is_default) VALUES('buyer','LEGAL','ACTIVE',true) RETURNING id"
    )
  ).rows[0].id;
  await http.pool.query(
    `INSERT INTO products(type,system_key,title,status,price)
     VALUES ('electricity','thermal','{"en":"Thermal"}','active',100000)
     ON CONFLICT (system_key) DO UPDATE SET status='active',price=100000`
  );
  await http.pool.query(
    `INSERT INTO products(type,system_key,title,status,price)
     VALUES ('electricity','green','{"en":"Green"}','active',200000)
     ON CONFLICT (system_key) DO UPDATE SET status='active',price=200000`
  );
  const provinceId = (
    await http.pool.query(
      "INSERT INTO provinces(name_fa,name_en) VALUES('استان','Province') RETURNING id"
    )
  ).rows[0].id;
  const cityId = (
    await http.pool.query(
      "INSERT INTO cities(province_id,name_fa,name_en) VALUES($1,'شهر','City') RETURNING id",
      [provinceId]
    )
  ).rows[0].id;
  input = {
    profileId,
    period: 'next_week',
    totalKwh: '10',
    idempotencyKey: randomUUID(),
    address: { provinceId, cityId, fullAddress: 'Electricity Street', postalCode: '1234567890' },
  };
  await refreshQuote();
}, 40000);
afterEach(async () => {
  await http?.close();
}, 15000);

const post = (path: string, body: unknown) =>
  fetch(`${http.base}/api/electricity/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

async function cancellationReview(orderId: string, reason: string) {
  const response = await post(`orders/${orderId}/cancel-review`, { reason });
  expect(response.status, http.logs()).toBe(200);
  return (await response.json()) as {
    hash: string;
    data: { invoiceId: string; refundAmount: string; outcome: string };
  };
}

async function expectSystemIncreaseAudit(
  event: string,
  id: string,
  expected: {
    entity: string;
    fromState: string;
    toState: string;
    reason: string | null;
    context: null;
  }
) {
  const rows = (
    await http.pool.query(
      `SELECT user_id,operating_context,created_at,correlation_id,metadata::jsonb AS metadata FROM audit_log WHERE event=$1 AND metadata::jsonb->>'entityId'=$2`,
      [event, id]
    )
  ).rows;
  expect(rows).toHaveLength(1);
  const row = rows[0]!;
  expect(row.user_id).toBe('buyer');
  expect(row.operating_context).toBe(expected.context);
  expect(row.created_at).toBeInstanceOf(Date);
  expect(row.correlation_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(row.metadata).toMatchObject({
    entity: expected.entity,
    entityId: id,
    fromState: expected.fromState,
    toState: expected.toState,
    reason: expected.reason,
    actor: 'system',
    actorType: 'system',
    profileId: input.profileId,
    affectedUserId: 'buyer',
  });
}

async function priceProposalReview(contractId: string, body: Record<string, unknown>) {
  const response = await fetch(
    `${http.base}/api/staff/electricity/contracts/${contractId}/price-adjustments/review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify(body),
    }
  );
  expect(response.status, http.logs()).toBe(200);
  return (await response.json()) as ElectricityPriceAdjustmentReview;
}

async function refreshQuote() {
  const response = await post('preview/simple', {
    profileId: input.profileId,
    period: input.period,
    totalKwh: input.totalKwh,
    ...('giftCode' in input ? { giftCode: input.giftCode } : {}),
  });
  expect(response.status, http.logs()).toBe(200);
  input.expectedQuoteDigest = ((await response.json()) as { reviewDigest: string }).reviewDigest;
}

async function submittedOrder() {
  const response = await post('orders/simple', input);
  expect(response.status, http.logs()).toBe(201);
  return (await response.json()) as {
    orderId: string;
    contractId: string;
    invoiceId: string;
  };
}

async function correctionSnapshot(orderId: string, contractId: string) {
  return (
    await http.pool.query(
      `SELECT
       (SELECT to_jsonb(o) FROM orders o WHERE id=$1::uuid) AS order_row,
       (SELECT to_jsonb(e) FROM electricity_orders e WHERE id=$1::uuid) AS electricity_row,
       (SELECT to_jsonb(c) FROM contracts c WHERE id=$2::uuid) AS contract_row,
       (SELECT jsonb_agg(to_jsonb(v) ORDER BY version_number) FROM contract_versions v WHERE contract_id=$2::uuid) AS versions,
       (SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM invoices i WHERE order_id=$1::uuid) AS invoices,
       (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM audit_log a WHERE metadata::jsonb->>'orderId'=$1::text) AS audits,
       (SELECT jsonb_agg(to_jsonb(n) ORDER BY id) FROM in_app_notifications n WHERE recipient_user_id='buyer') AS notices`,
      [orderId, contractId]
    )
  ).rows[0];
}

it('requires current profile authority before replaying an electricity submission receipt', async () => {
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES('manager','manager@electricity.test','test-only')"
  );
  await http.pool.query(
    "INSERT INTO profile_agents(profile_id,user_id,role) VALUES($1,'manager','Manager')",
    [input.profileId]
  );
  const startManagerSession = async () => {
    const sessionId = randomUUID();
    const csrf = randomUUID();
    await http.pool.query(
      "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,'manager',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
      [sessionId, csrf, randomUUID()]
    );
    headers = { ...headers, Cookie: `barghsa_session=${sessionId}`, 'X-CSRF-Token': csrf };
  };
  await startManagerSession();
  await refreshQuote();
  const receipt = await submittedOrder();
  const before = await correctionSnapshot(receipt.orderId, receipt.contractId);
  const replay = await post('orders/simple', input);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(receipt);
  expect((await post('orders/simple', { ...input, totalKwh: '11' })).status).toBe(409);

  await http.pool.query("DELETE FROM profile_agents WHERE profile_id=$1 AND user_id='manager'", [
    input.profileId,
  ]);
  await http.pool.query("UPDATE sessions SET revoked_at=NOW() WHERE user_id='manager'");
  await startManagerSession();
  const otherProfile = (
    await http.pool.query<{ id: string }>(
      "INSERT INTO profiles(user_id,profile_type,status) VALUES('manager','LEGAL','ACTIVE') RETURNING id"
    )
  ).rows[0]!.id;
  for (const payload of [input, { ...input, profileId: otherProfile }]) {
    const denied = await post('orders/simple', payload);
    expect(denied.status).toBe(404);
    const body = await denied.json();
    expect(body).toMatchObject({ error: { code: 'NOT_FOUND:RESOURCE' } });
    expect(JSON.stringify(body)).not.toContain(receipt.orderId);
  }
  expect(await correctionSnapshot(receipt.orderId, receipt.contractId)).toEqual(before);
  expect(
    (await http.pool.query('SELECT count(*)::int AS count FROM electricity_order_submissions'))
      .rows[0].count
  ).toBe(1);
});

it('projects correction form feedback without mutations and preserves exact staff/address receipts', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const before = await correctionSnapshot(order.orderId, order.contractId);
  const staff = (action: string, body: unknown) =>
    fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}/${action}`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify(body),
    });
  const rejected = async (
    response: Response,
    fields?: string[],
    baseline = before,
    status = 400
  ) => {
    expect(response.status, http.logs()).toBe(status);
    const body = await response.json();
    if (fields) expect(body).toMatchObject({ error: { code: 'VALIDATION:INPUT:INVALID', fields } });
    else expect(body).not.toHaveProperty('error.fields');
    expect(JSON.stringify(body)).not.toContain('PRIVATE');
    expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(baseline);
  };
  await rejected(await staff('financial-review', { action: 'request-changes', reason: ' ' }), [
    'reason',
  ]);
  const decision = {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    expectedReviewHash: 'a'.repeat(64),
    reason: ' ',
  };
  await rejected(await staff('request-changes', decision), ['reason']);
  await rejected(await staff('request-changes', { ...decision, expectedVersionId: 'PRIVATE' }));
  await rejected(await staff('financial-review', { action: 'approve', reason: 'PRIVATE' }));
  await http.pool.query("DELETE FROM user_roles WHERE user_id='reviewer'");
  await rejected(
    await staff('financial-review', { action: 'request-changes', reason: ' ' }),
    undefined,
    before,
    403
  );
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
  );
  await http.pool.query("UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='reviewer'");
  await rejected(await staff('request-changes', decision), undefined, before, 403);
  await http.pool.query("UPDATE sessions SET step_up_verified_at=NOW() WHERE user_id='reviewer'");
  const reason = 'r'.repeat(1000);
  const reviewed = await staff('financial-review', {
    action: 'request-changes',
    reason: `  ${reason}  `,
  });
  expect(reviewed.status, http.logs()).toBe(200);
  const review = (await reviewed.json()) as { hash: string };
  const command = { ...decision, expectedReviewHash: review.hash, reason: `  ${reason}  ` };
  const saved = await staff('request-changes', command);
  expect(saved.status, http.logs()).toBe(200);
  const receipt = await saved.json();
  expect(receipt).toEqual({
    orderId: order.orderId,
    status: 'changes_requested',
    contractId: order.contractId,
    invoiceId: order.invoiceId,
    refundId: null,
  });
  const changed = await correctionSnapshot(order.orderId, order.contractId);
  expect(await (await staff('request-changes', command)).json()).toEqual(receipt);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(changed);
  const address = {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    fullAddress: '  Corrected street  ',
    postalCode: '1234567890',
    responseNote: `  ${'n'.repeat(1000)}  `,
  };
  const resubmit = (body: unknown) => post(`orders/${order.orderId}/resubmit-address`, body);
  await rejected(
    await resubmit({ ...address, fullAddress: ' ', postalCode: 'PRIVATE' }),
    ['fullAddress', 'postalCode'],
    changed
  );
  await rejected(
    await resubmit({ ...address, responseNote: 'PRIVATE'.repeat(143) }),
    ['responseNote'],
    changed
  );
  await rejected(
    await resubmit({ ...address, idempotencyKey: 'PRIVATE', postalCode: 'PRIVATE' }),
    undefined,
    changed
  );
  const accepted = await resubmit(address);
  expect(accepted.status, http.logs()).toBe(200);
  const amended = (await accepted.json()) as { versionId: string };
  expect(amended).toEqual({
    orderId: order.orderId,
    contractId: order.contractId,
    versionId: expect.any(String),
    status: 'awaiting_staff_review',
  });
  expect(amended.versionId).not.toBe(versionId);
  const final = await correctionSnapshot(order.orderId, order.contractId);
  expect(await (await resubmit(address)).json()).toEqual(amended);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(final);
  expect(final.versions).toHaveLength(2);
  expect(final.invoices).toEqual(changed.invoices);
  await expectElectricityStatusDeliveries(http.pool, order.orderId, 'buyer', [
    'changes_requested',
    'awaiting_staff_review',
  ]);
  const staffDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(await staffDetail.json()).toMatchObject({
    revisionReview: {
      staffReason: reason,
      customerResponse: 'n'.repeat(1000),
      after: { fullAddress: 'Corrected street', invoiceId: order.invoiceId },
    },
  });
});

it('projects selected revision fields without financial side effects and preserves quote-bound replay', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  expect(
    (
      await staffPost(order.orderId, 'request-changes', {
        idempotencyKey: randomUUID(),
        expectedVersionId: versionId,
        reason: 'Correct the quantity',
      })
    ).status
  ).toBe(200);
  const before = await correctionSnapshot(order.orderId, order.contractId);
  const terms = {
    profileId: input.profileId,
    expectedVersionId: versionId,
    period: 'next_week',
    totalKwh: '12',
  };
  const rejected = async (path: string, body: unknown, fields?: string[]) => {
    const response = await post(`orders/${order.orderId}/${path}`, body);
    expect(response.status, http.logs()).toBe(400);
    const receipt = await response.json();
    if (fields)
      expect(receipt).toMatchObject({ error: { code: 'VALIDATION:INPUT:INVALID', fields } });
    else expect(receipt).not.toHaveProperty('error.fields');
    expect(JSON.stringify(receipt)).not.toContain('PRIVATE');
    expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
  };
  await rejected('revision-preview', { ...terms, totalKwh: 'PRIVATE' }, ['totalKwh']);
  await rejected(
    'revision-preview',
    {
      profileId: input.profileId,
      expectedVersionId: versionId,
      startAt: 'PRIVATE',
      endAt: '2026-11-02T00:00:00.000Z',
      quantities: { free_market: '-1' },
    },
    ['startAt', 'freeMarket']
  );
  await rejected('revision-preview', { ...terms, startAt: 'PRIVATE' });
  await rejected('revision-preview', { ...terms, expectedVersionId: 'PRIVATE', totalKwh: '0' });
  const preview = await post(`orders/${order.orderId}/revision-preview`, terms);
  expect(preview.status, http.logs()).toBe(200);
  const quote = (await preview.json()) as { reviewDigest: string; totalIrR: string };
  const command = {
    ...terms,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: quote.reviewDigest,
    address: input.address,
    responseNote: `  ${'n'.repeat(1000)}  `,
  };
  const wrongProfile = randomUUID();
  for (const attempt of [
    { path: 'revision-preview', body: { ...terms, profileId: wrongProfile }, status: 400 },
    { path: 'revision-preview', body: { ...terms, expectedVersionId: randomUUID() }, status: 409 },
    { path: 'resubmit', body: { ...command, profileId: wrongProfile }, status: 400 },
    { path: 'resubmit', body: { ...command, expectedQuoteDigest: 'f'.repeat(64) }, status: 409 },
  ]) {
    const failure = await post(`orders/${order.orderId}/${attempt.path}`, attempt.body);
    expect(failure.status, http.logs()).toBe(attempt.status);
  }
  for (const [path, body] of [
    ['revision-preview', terms],
    ['resubmit', command],
    ['cancel-review', { reason: 'Unknown order' }],
  ] as const) {
    const missing = await post(`orders/${randomUUID()}/${path}`, body);
    expect(missing.status, http.logs()).toBe(404);
  }
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
  await rejected(
    'resubmit',
    {
      ...command,
      address: {
        ...(input.address as Record<string, unknown>),
        fullAddress: 'PRIVATE'.repeat(72),
        postalCode: 'PRIVATE',
      },
    },
    ['fullAddress', 'postalCode']
  );
  await rejected('resubmit', { ...command, expectedQuoteDigest: 'PRIVATE', responseNote: ' ' });
  const response = await post(`orders/${order.orderId}/resubmit`, command);
  expect(response.status, http.logs()).toBe(200);
  const receipt = (await response.json()) as {
    versionId: string;
    invoiceId: string;
    reviewDigest: string;
  };
  expect(receipt).toMatchObject({
    orderId: order.orderId,
    contractId: order.contractId,
    status: 'awaiting_staff_review',
    reviewDigest: quote.reviewDigest,
    totalIrR: quote.totalIrR,
  });
  expect(receipt.versionId).not.toBe(versionId);
  expect(receipt.invoiceId).not.toBe(order.invoiceId);
  const final = await correctionSnapshot(order.orderId, order.contractId);
  expect(await (await post(`orders/${order.orderId}/resubmit`, command)).json()).toEqual(receipt);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(final);
  expect(final.versions).toHaveLength(2);
  const oldInvoice = final.invoices.find(
    (invoice: { id: string }) => invoice.id === order.invoiceId
  );
  expect(oldInvoice).toMatchObject({ state: 'Cancelled', paid_amount: 0 });
  const staffDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(await staffDetail.json()).toMatchObject({
    revisionReview: {
      customerResponse: 'n'.repeat(1000),
      before: { invoiceId: order.invoiceId },
      after: { invoiceId: receipt.invoiceId },
    },
  });
});

it('projects only opted-in activity names into authorized customer and staff order history', async () => {
  const order = await submittedOrder();
  const paths = [
    [`${http.base}/api/electricity/orders/${order.orderId}`, headers],
    [`${http.base}/api/staff/electricity/orders/${order.orderId}`, staffHeaders],
  ] as const;
  await http.pool.query(
    "INSERT INTO conversation_identities(user_id,display_name) VALUES('buyer','Support-only buyer'),('reviewer','Support-only reviewer')"
  );
  const eventId = randomUUID();
  await http.pool.query(
    "INSERT INTO audit_log(id,user_id,event,metadata,correlation_id,ip) VALUES($1,'reviewer','electricity.changes_requested',$2::jsonb,$3,'127.0.0.1')",
    [eventId, JSON.stringify({ orderId: order.orderId, reason: 'Recorded change' }), randomUUID()]
  );
  for (const [path, auth] of paths) {
    const response = await fetch(path, { headers: auth });
    expect(response.status, http.logs()).toBe(200);
    const body = (await response.json()) as { timeline: Array<{ actorName: string | null }> };
    expect(body.timeline.every((event) => event.actorName === null)).toBe(true);
    expect(body.timeline.find((event) => (event as { id?: string }).id === eventId)).toMatchObject({
      actorContext: 'unknown',
    });
    expect(body.timeline).toEqual(
      expect.arrayContaining([expect.objectContaining({ actorContext: 'customer' })])
    );
  }
  await http.pool.query(
    "UPDATE conversation_identities SET share_in_activity=true WHERE user_id='reviewer'"
  );
  for (const [path, auth] of paths) {
    const response = await fetch(path, { headers: auth });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      timeline: Array<{ id: string; actorName: string | null }>;
    };
    expect(body.timeline.find((event) => event.id === eventId)?.actorName).toBe(
      'Support-only reviewer'
    );
    expect(JSON.stringify(body.timeline)).not.toMatch(/@electricity.test|Support-only buyer/);
  }
  await http.pool.query(
    "UPDATE conversation_identities SET share_in_activity=false WHERE user_id='reviewer'"
  );
  const cleared = (await (await fetch(paths[0][0], { headers })).json()) as {
    timeline: Array<{ actorName: string | null }>;
  };
  expect(cleared.timeline.every((event) => event.actorName === null)).toBe(true);
  const outsider = randomUUID(),
    session = randomUUID();
  await http.pool.query("INSERT INTO users(user_id,username,password_hash) VALUES($1,$1,'test')", [
    outsider,
  ]);
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,$2,$3,$4,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
    [session, outsider, randomUUID(), randomUUID()]
  );
  expect(
    (await fetch(paths[0][0], { headers: { Cookie: `barghsa_session=${session}` } })).status
  ).toBe(404);
});

it('keeps electricity order conversations public or staff-only and reachable after review', async () => {
  const order = await submittedOrder();
  const customerPath = `${http.base}/api/electricity/orders/${order.orderId}/comments`;
  const staffPath = `${http.base}/api/staff/electricity/orders/${order.orderId}/comments`;
  const commentSnapshot = async () => ({
    core: await correctionSnapshot(order.orderId, order.contractId),
    comments: (
      await http.pool.query(
        'SELECT to_jsonb(c) AS row FROM electricity_order_comments c WHERE order_id=$1 ORDER BY id',
        [order.orderId]
      )
    ).rows,
    keys: (
      await http.pool.query(
        "SELECT to_jsonb(k) AS row FROM idempotency_keys k WHERE entity_type='electricity_order_comment' ORDER BY idempotency_key"
      )
    ).rows,
    audits: (
      await http.pool.query(
        "SELECT to_jsonb(a) AS row FROM audit_log a WHERE event='electricity.order_comment_added' ORDER BY id"
      )
    ).rows,
  });
  const rejectedComment = async (
    path: string,
    auth: Record<string, string>,
    body: unknown,
    fields?: string[],
    status = 400
  ) => {
    const before = await commentSnapshot();
    const response = await fetch(path, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(body),
    });
    expect(response.status, http.logs()).toBe(status);
    const failure = await response.json();
    expect(failure).toHaveProperty(
      'error.correlationId',
      expect.stringMatching(/^[0-9a-f-]{36}$/i)
    );
    expect(JSON.stringify(failure)).not.toContain('PRIVATE');
    if (status === 400)
      expect(failure).toHaveProperty(
        'error.code',
        fields ? 'VALIDATION:INPUT:INVALID' : 'VALIDATION:INPUT_INVALID'
      );
    if (fields) expect(failure).toHaveProperty('error.fields', fields);
    else expect(failure).not.toHaveProperty('error.fields');
    expect(await commentSnapshot()).toEqual(before);
  };
  await rejectedComment(customerPath, headers, { idempotencyKey: randomUUID(), body: '   ' }, [
    'body',
  ]);
  await rejectedComment(customerPath, headers, {
    idempotencyKey: 'PRIVATE-invalid-key',
    body: '   ',
  });
  await rejectedComment(customerPath, headers, {
    idempotencyKey: randomUUID(),
    body: '   ',
    visibility: 'PRIVATE-internal',
  });
  await rejectedComment(
    staffPath,
    staffHeaders,
    {
      idempotencyKey: randomUUID(),
      body: '   ',
      visibility: 'PRIVATE-unknown',
    },
    ['body', 'visibility']
  );
  await rejectedComment(
    staffPath,
    staffHeaders,
    {
      idempotencyKey: randomUUID(),
      body: `PRIVATE-${'x'.repeat(10000)}`,
      visibility: 'internal',
    },
    ['body']
  );
  await rejectedComment(staffPath, staffHeaders, {
    idempotencyKey: 'PRIVATE-invalid-key',
    body: '   ',
    visibility: 'PRIVATE-unknown',
  });
  await http.pool.query(
    "DELETE FROM user_roles WHERE user_id='reviewer' AND role_id='role-legal-contracts'"
  );
  try {
    await rejectedComment(
      staffPath,
      staffHeaders,
      {
        idempotencyKey: randomUUID(),
        body: '   ',
        visibility: 'public',
      },
      undefined,
      403
    );
  } finally {
    await http.pool.query(
      "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
    );
  }
  await http.pool.query("UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='reviewer'");
  try {
    await rejectedComment(
      staffPath,
      staffHeaders,
      {
        idempotencyKey: randomUUID(),
        body: '   ',
        visibility: 'public',
      },
      undefined,
      403
    );
  } finally {
    await http.pool.query("UPDATE sessions SET step_up_verified_at=NOW() WHERE user_id='reviewer'");
  }
  await rejectedComment(
    `${http.base}/api/electricity/orders/${randomUUID()}/comments`,
    headers,
    {
      idempotencyKey: randomUUID(),
      body: '   ',
    },
    undefined,
    404
  );
  const outsider = randomUUID(),
    outsiderSession = randomUUID(),
    outsiderCsrf = randomUUID();
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES($1,$1,'test-only')",
    [outsider]
  );
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,$2,$3,$4,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
    [outsiderSession, outsider, outsiderCsrf, randomUUID()]
  );
  await rejectedComment(
    customerPath,
    {
      Cookie: `barghsa_session=${outsiderSession}`,
      'X-CSRF-Token': outsiderCsrf,
      'Content-Type': 'application/json',
    },
    { idempotencyKey: randomUUID(), body: '   ' },
    undefined,
    404
  );
  const customerInput = { idempotencyKey: randomUUID(), body: 'Please confirm the delivery date.' };
  const customerReply = await fetch(customerPath, {
    method: 'POST',
    headers,
    body: JSON.stringify(customerInput),
  });
  expect(customerReply.status, http.logs()).toBe(200);
  const customerComment = (await customerReply.json()) as { id: string };
  expect(customerComment).toMatchObject({
    id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
    orderId: order.orderId,
    authorUserId: 'buyer',
    authorName: 'buyer@electricity.test',
    authorRole: 'customer',
    body: customerInput.body,
    visibility: 'public',
    createdAt: expect.any(String),
  });
  const beforeCustomerReplay = await commentSnapshot();
  const retry = await fetch(customerPath, {
    method: 'POST',
    headers,
    body: JSON.stringify(customerInput),
  });
  expect(retry.status, http.logs()).toBe(200);
  expect(await retry.json()).toEqual(customerComment);
  expect(await commentSnapshot()).toEqual(beforeCustomerReplay);
  expect((await fetch(customerPath, { headers: staffHeaders })).status).toBe(403);
  expect(
    (
      await fetch(customerPath, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...customerInput,
          idempotencyKey: randomUUID(),
          visibility: 'internal',
        }),
      })
    ).status
  ).toBe(400);

  const internalReply = await fetch(staffPath, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      body: 'Check account before replying.',
      visibility: 'internal',
    }),
  });
  expect(internalReply.status, http.logs()).toBe(200);
  const internalComment = (await internalReply.json()) as { id: string };
  const publicInput = {
    idempotencyKey: randomUUID(),
    body: 'We are checking the delivery date.',
    visibility: 'public',
  };
  const publicReply = await fetch(staffPath, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify(publicInput),
  });
  expect(publicReply.status, http.logs()).toBe(200);
  const publicComment = await publicReply.json();
  expect(publicComment).toMatchObject({
    orderId: order.orderId,
    authorUserId: 'reviewer',
    authorName: 'reviewer@electricity.test',
    authorRole: 'staff',
    body: publicInput.body,
    visibility: 'public',
    id: expect.stringMatching(/^[0-9a-f-]{36}$/i),
    createdAt: expect.any(String),
  });
  const beforePublicReplay = await commentSnapshot();
  const publicReplay = await fetch(staffPath, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify(publicInput),
  });
  expect(publicReplay.status, http.logs()).toBe(200);
  expect(await publicReplay.json()).toEqual(publicComment);
  expect(await commentSnapshot()).toEqual(beforePublicReplay);

  const customerList = await fetch(customerPath, { headers });
  expect(customerList.status, http.logs()).toBe(200);
  expect(
    ((await customerList.json()) as { comments: { body: string }[] }).comments.map(
      (item) => item.body
    )
  ).toEqual([customerInput.body, 'We are checking the delivery date.']);
  expect((await fetch(`${customerPath}?before=${internalComment.id}`, { headers })).status).toBe(
    404
  );
  const staffList = await fetch(staffPath, { headers: staffHeaders });
  expect(staffList.status, http.logs()).toBe(200);
  expect(
    ((await staffList.json()) as { comments: { visibility: string }[] }).comments.map(
      (item) => item.visibility
    )
  ).toEqual(['public', 'internal', 'public']);
  expect(
    (
      await http.pool.query(
        `SELECT COUNT(*)::int AS total FROM in_app_notifications
     WHERE recipient_user_id='buyer' AND link_route=$1 AND type='general'`,
        [`/electricity/orders/${order.orderId}`]
      )
    ).rows[0].total
  ).toBe(1);
  expect(
    (
      await http.pool.query(
        "SELECT type FROM in_app_notifications WHERE recipient_user_id='buyer' AND link_route=$1 ORDER BY type",
        [`/electricity/orders/${order.orderId}`]
      )
    ).rows
  ).toEqual([{ type: 'general' }, { type: 'order.awaiting_staff' }, { type: 'order.submitted' }]);

  const detail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  const versionId = ((await detail.json()) as { versionId: string }).versionId;
  expect(
    (
      await staffPost(order.orderId, 'approve', {
        idempotencyKey: randomUUID(),
        expectedVersionId: versionId,
      })
    ).status
  ).toBe(200);
  const reviewQueue = await fetch(`${http.base}/api/staff/electricity/orders`, {
    headers: staffHeaders,
  });
  expect(((await reviewQueue.json()) as { orders: unknown[] }).orders).toHaveLength(0);
  const conversations = await fetch(`${http.base}/api/staff/electricity/orders/conversations`, {
    headers: staffHeaders,
  });
  expect(conversations.status, http.logs()).toBe(200);
  expect(
    ((await conversations.json()) as { orders: { orderId: string }[] }).orders[0]?.orderId
  ).toBe(order.orderId);
  await expect(
    http.pool.query('UPDATE electricity_order_comments SET body=$1 WHERE id=$2', [
      'Changed',
      customerComment.id,
    ])
  ).rejects.toMatchObject({ code: '23514' });
  await http.pool.query("UPDATE users SET is_staff=true WHERE user_id='buyer'");
  try {
    const dualContext = await fetch(customerPath, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        body: '  Customer-context staff reply.  ',
      }),
    });
    expect(dualContext.status, http.logs()).toBe(200);
    expect(await dualContext.json()).toMatchObject({
      orderId: order.orderId,
      authorUserId: 'buyer',
      authorRole: 'staff',
      body: 'Customer-context staff reply.',
      visibility: 'public',
    });
  } finally {
    await http.pool.query("UPDATE users SET is_staff=false WHERE user_id='buyer'");
  }
});

it('paginates older electricity order comments without losing the visible page', async () => {
  const order = await submittedOrder();
  await http.pool.query(
    `INSERT INTO electricity_order_comments(id,order_id,author_user_id,visibility,body)
     SELECT uuid_generate_v7(),$1,'buyer','public','Message ' || n FROM generate_series(1,51) AS n`,
    [order.orderId]
  );
  const path = `${http.base}/api/electricity/orders/${order.orderId}/comments`;
  const first = await fetch(path, { headers });
  expect(first.status, http.logs()).toBe(200);
  const page = (await first.json()) as { comments: { id: string }[]; nextBefore: string | null };
  expect(page.comments).toHaveLength(50);
  expect(page.nextBefore).not.toBeNull();
  const older = await fetch(`${path}?before=${page.nextBefore}`, { headers });
  expect(older.status, http.logs()).toBe(200);
  const earlier = (await older.json()) as { comments: { id: string }[]; nextBefore: string | null };
  expect(earlier.comments).toHaveLength(1);
  expect(earlier.nextBefore).toBeNull();
  expect(new Set([...page.comments, ...earlier.comments].map((item) => item.id)).size).toBe(51);
});

it('keeps review, payment and activation on a corrected unpaid invoice', async () => {
  const order = await submittedOrder();
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-finance')"
  );
  const original = (
    await http.pool.query<{ total_amount: string }>(
      'SELECT total_amount::text FROM invoices WHERE id=$1',
      [order.invoiceId]
    )
  ).rows[0]!;
  const lines = (
    await http.pool.query<{
      description: string;
      quantity: number;
      unit_price: string;
      vat_rate: number;
      is_taxable: boolean;
    }>(
      `SELECT description,quantity,unit_price::text,vat_rate,is_taxable
       FROM invoice_lines WHERE invoice_id=$1 ORDER BY position,id`,
      [order.invoiceId]
    )
  ).rows.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unitPrice: line.unit_price,
    vatRate: line.vat_rate,
    isTaxable: line.is_taxable,
  }));
  const correctionPath = `${http.base}/api/admin/invoices/${order.invoiceId}/corrections`;
  const reviewReplacement = (reason: string, replacementLines: typeof lines) =>
    fetch(`${correctionPath}/review`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ kind: 'replacement', reason, lines: replacementLines }),
    });
  const changedAmount = await reviewReplacement('Change the amount without a contract amendment', [
    { ...lines[0]!, unitPrice: (BigInt(lines[0]!.unitPrice) + 1n).toString() },
  ]);
  expect(changedAmount.status, http.logs()).toBe(409);
  expect(lines).toHaveLength(1);
  expect(BigInt(lines[0]!.unitPrice) % 2n).toBe(0n);
  const changedEconomics = await reviewReplacement('Change quantity while keeping the same total', [
    {
      ...lines[0]!,
      quantity: lines[0]!.quantity * 2,
      unitPrice: (BigInt(lines[0]!.unitPrice) / 2n).toString(),
    },
  ]);
  expect(changedEconomics.status, http.logs()).toBe(409);
  const reason = 'Correct invoice description before approval';
  const replacementReview = await reviewReplacement(reason, lines);
  expect(replacementReview.status, http.logs()).toBe(200);
  const expectedReviewHash = ((await replacementReview.json()) as { hash: string }).hash;
  const correction = await fetch(correctionPath, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({
      kind: 'replacement',
      reason,
      idempotencyKey: randomUUID(),
      lines,
      expectedReviewHash,
    }),
  });
  expect(correction.status, http.logs()).toBe(201);
  const replacement = (await correction.json()) as { invoiceId: string };
  expect(replacement.invoiceId).not.toBe(order.invoiceId);
  const relinkAudit = (
    await http.pool.query<{ metadata: Record<string, string> }>(
      `SELECT metadata::jsonb FROM audit_log
       WHERE event='electricity.activation_invoice_replaced'
         AND metadata::jsonb->>'orderId'=$1`,
      [order.orderId]
    )
  ).rows;
  expect(relinkAudit).toHaveLength(1);
  expect(relinkAudit[0]!.metadata).toMatchObject({
    contractId: order.contractId,
    originalInvoiceId: order.invoiceId,
    replacementInvoiceId: replacement.invoiceId,
  });
  expect(
    (
      await http.pool.query<{ initial_invoice_id: string }>(
        `SELECT r.initial_invoice_id FROM contracts c
         JOIN contract_activation_requirements r ON r.version_id=c.current_version_id
         WHERE c.id=$1`,
        [order.contractId]
      )
    ).rows[0]!.initial_invoice_id
  ).toBe(replacement.invoiceId);
  const customerDetail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
    headers,
  });
  expect(await customerDetail.json()).toMatchObject({
    invoiceId: replacement.invoiceId,
    invoiceState: 'Unpaid',
    totalIrR: original.total_amount,
    financialStatus: 'unpaid',
  });
  const customerList = await fetch(
    `${http.base}/api/electricity/orders?profileId=${input.profileId}`,
    { headers }
  );
  expect(await customerList.json()).toMatchObject({
    orders: [expect.objectContaining({ orderId: order.orderId, totalIrR: original.total_amount })],
  });
  const staffDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(await staffDetail.json()).toMatchObject({ invoiceId: replacement.invoiceId });

  const versionId = (
    await http.pool.query<{ current_version_id: string }>(
      'SELECT current_version_id FROM contracts WHERE id=$1',
      [order.contractId]
    )
  ).rows[0]!.current_version_id;
  const approved = await staffPost(order.orderId, 'approve', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
  });
  expect(approved.status, http.logs()).toBe(200);
  const replacementDetails = await fetch(`${http.base}/api/invoices/${replacement.invoiceId}`, {
    headers,
  });
  expect(replacementDetails.status, http.logs()).toBe(200);
  expect(await replacementDetails.json()).toMatchObject({
    electricityOrderId: order.orderId,
  });
  const publishedCorrection = await fetch(
    `${http.base}/api/admin/invoices/${replacement.invoiceId}/corrections/review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({
        kind: 'replacement',
        reason: 'Published contract cannot be rewritten',
        lines,
      }),
    }
  );
  expect(publishedCorrection.status, http.logs()).toBe(409);
  await http.pool.query(
    `INSERT INTO wallets(profile_id,posted_balance,reserved_balance)
     VALUES($1,$2,0) ON CONFLICT (profile_id)
     DO UPDATE SET posted_balance=$2,reserved_balance=0`,
    [input.profileId, original.total_amount]
  );
  await http.pool.query(
    "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
  );
  const paymentPath = `${http.base}/api/invoices/${replacement.invoiceId}/wallet-payment`;
  const paymentReview = await fetch(paymentPath, { headers });
  expect(paymentReview.status, http.logs()).toBe(200);
  const review = (await paymentReview.json()) as { review: { hash: string } };
  const payment = await fetch(paymentPath, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      expectedRemainingAmount: original.total_amount,
      expectedReviewHash: review.review.hash,
    }),
  });
  expect(payment.status, http.logs()).toBe(200);
  const acceptanceReview = await fetch(
    `${http.base}/api/contracts/${order.contractId}/acceptance-review?versionId=${versionId}`,
    { headers }
  );
  expect(acceptanceReview.status, http.logs()).toBe(200);
  const acceptance = (await acceptanceReview.json()) as { hash: string };
  const accepted = await fetch(`${http.base}/api/contracts/${order.contractId}/accept`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      expectedVersionId: versionId,
      expectedReviewHash: acceptance.hash,
    }),
  });
  expect(accepted.status, http.logs()).toBe(200);
  expect((await activateReadyContracts(http.pool)).activated).toBe(1);
  const active = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  expect(await active.json()).toMatchObject({
    invoiceId: replacement.invoiceId,
    financialStatus: 'paid',
    electricityStatus: 'active',
  });
});

it('submits a four-product advanced bundle once with one contract and invoice', async () => {
  for (const [key, price] of [
    ['free_market', 300000],
    ['energy_saving', 400000],
  ] as const) {
    await http.pool.query(
      `INSERT INTO products(type,system_key,title,status,price)
       VALUES('electricity',$1,$2::jsonb,'active',$3)
       ON CONFLICT(system_key) DO UPDATE SET status='active',price=EXCLUDED.price`,
      [key, JSON.stringify({ en: key }), price]
    );
  }
  const startAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const endAt = new Date(Date.now() + 9 * 86_400_000).toISOString();
  const request = {
    profileId: input.profileId,
    startAt,
    endAt,
    quantities: { thermal: '10', green: '2', free_market: '3', energy_saving: '4' },
  };
  const previewResponse = await post('preview/advanced', request);
  expect(previewResponse.status, http.logs()).toBe(200);
  const preview = (await previewResponse.json()) as {
    reviewDigest: string;
    totalKwh: string;
    subtotalIrR: string;
    discountIrR: string;
    vatIrR: string;
    totalIrR: string;
    lines: Array<{
      systemKey: string;
      quantityKwh: string;
      unitPriceIrR: string;
      subtotalIrR: string;
      discountIrR: string;
      vatIrR: string;
      totalIrR: string;
    }>;
    walletBalanceIrR: string;
  };
  expect(preview.totalKwh).toBe('19');
  expect(preview.lines.map((line) => line.systemKey)).toEqual([
    'thermal',
    'green',
    'free_market',
    'energy_saving',
  ]);
  expect(preview.lines.reduce((sum, line) => sum + BigInt(line.totalIrR), 0n).toString()).toBe(
    preview.totalIrR
  );
  for (const line of preview.lines) {
    expect(BigInt(line.totalIrR)).toBe(
      BigInt(line.subtotalIrR) - BigInt(line.discountIrR) + BigInt(line.vatIrR)
    );
  }
  expect(preview.walletBalanceIrR).toBe('0');
  const shiftedStart = await post('preview/advanced', {
    ...request,
    startAt: new Date(new Date(startAt).getTime() + 3_600_000).toISOString(),
  });
  expect(shiftedStart.status, http.logs()).toBe(200);
  expect(((await shiftedStart.json()) as { reviewDigest: string }).reviewDigest).not.toBe(
    preview.reviewDigest
  );
  const submission = {
    ...request,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: preview.reviewDigest,
    address: input.address,
  };
  const responses = await Promise.all([
    post('orders/advanced', submission),
    post('orders/advanced', submission),
  ]);
  expect(
    responses.map((response) => response.status),
    http.logs()
  ).toEqual([201, 201]);
  const first = (await responses[0]!.json()) as {
    orderId: string;
    contractId: string;
    invoiceId: string;
  };
  const repeated = (await responses[1]!.json()) as typeof first;
  expect(first).toEqual(repeated);
  const saved = (
    await http.pool.query(
      `SELECT e.mode,e.period_start,e.period_end,e.pricing_snapshot,i.total_amount,
      (SELECT count(*)::int FROM electricity_order_lines WHERE order_id=e.id) AS line_count,
      (SELECT count(*)::int FROM invoices WHERE order_id=e.id) AS invoice_count,
      (SELECT count(*)::int FROM contracts WHERE order_id=e.id) AS contract_count
     FROM electricity_orders e JOIN invoices i ON i.order_id=e.id WHERE e.id=$1`,
      [first.orderId]
    )
  ).rows[0];
  expect(saved.mode).toBe('advanced');
  expect(saved.period_start.toISOString()).toBe(startAt);
  expect(saved.period_end.toISOString()).toBe(endAt);
  expect(saved).toMatchObject({ line_count: 4, invoice_count: 1, contract_count: 1 });
  expect(saved.total_amount).toBe(preview.totalIrR);
  expect(
    (
      await http.pool.query(
        "SELECT content->'commercialValue' AS value FROM contract_versions WHERE contract_id=$1",
        [first.contractId]
      )
    ).rows[0].value
  ).toEqual({ kind: 'fixed', amountIrr: preview.totalIrR });
  expect(saved.pricing_snapshot).toMatchObject({
    periodStart: startAt,
    periodEnd: endAt,
    totalKwh: preview.totalKwh,
    subtotalIrR: preview.subtotalIrR,
    discountIrR: preview.discountIrR,
    vatIrR: preview.vatIrR,
    totalIrR: preview.totalIrR,
    lines: preview.lines.map((line) => ({
      systemKey: line.systemKey,
      quantityKwh: line.quantityKwh,
      unitPriceIrR: line.unitPriceIrR,
      subtotalIrR: line.subtotalIrR,
      discountIrR: line.discountIrR,
      vatIrR: line.vatIrR,
    })),
  });
  expect(saved.pricing_snapshot.lines).toEqual(
    expect.arrayContaining([expect.objectContaining({ minKwh: '0', maxKwh: '0' })])
  );
  const snapshotBeforeLimitChange = saved.pricing_snapshot;
  const client = await http.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO electricity_product_limits(product_id,min_kwh,max_kwh) VALUES($1,1,0)',
      [saved.pricing_snapshot.lines[0].productId]
    );
    const afterLimitChange = (
      await client.query<{ pricing_snapshot: unknown }>(
        'SELECT pricing_snapshot FROM electricity_orders WHERE id=$1',
        [first.orderId]
      )
    ).rows[0]!.pricing_snapshot;
    expect(afterLimitChange).toEqual(snapshotBeforeLimitChange);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  expect(
    (await post('orders/advanced', { ...submission, quantities: { thermal: '11' } })).status
  ).toBe(409);
  const stale = await post('preview/advanced', request);
  expect(stale.status).toBe(200);
  const staleDigest = ((await stale.json()) as { reviewDigest: string }).reviewDigest;
  await http.pool.query("UPDATE products SET price=500000 WHERE system_key='thermal'");
  expect(
    (
      await post('orders/advanced', {
        ...submission,
        idempotencyKey: randomUUID(),
        expectedQuoteDigest: staleDigest,
      })
    ).status
  ).toBe(409);
});

it('invalidates an advanced review when the green rule changes before submission', async () => {
  const request = {
    profileId: input.profileId,
    startAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    quantities: { thermal: '8', green: '0' },
  };
  const previewResponse = await post('preview/advanced', request);
  expect(previewResponse.status, http.logs()).toBe(200);
  const reviewed = (await previewResponse.json()) as { reviewDigest: string };
  await http.pool.query(
    `INSERT INTO app_config(key,value,version) VALUES('electricity.green_mandatory_rules',$1::jsonb,1)`,
    [
      JSON.stringify({
        simple_order: {
          mandatory_green_enabled: true,
          average_power_threshold_kw: 1000,
          mandatory_green_share_percent: 4,
        },
        advanced_order: {
          mandatory_green_enabled: true,
          average_power_threshold_kw: 0,
          mandatory_green_share_percent: 20,
        },
      }),
    ]
  );
  const submission = {
    ...request,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: reviewed.reviewDigest,
    address: input.address,
  };
  expect((await post('orders/advanced', submission)).status).toBe(409);
  expect(
    (await http.pool.query('SELECT count(*)::int AS count FROM electricity_order_submissions'))
      .rows[0].count
  ).toBe(0);
});

it('derives mandatory green only from advanced thermal quantity', async () => {
  await http.pool.query(
    `INSERT INTO app_config(key,value,version) VALUES('electricity.green_mandatory_rules',$1::jsonb,1)`,
    [
      JSON.stringify({
        simple_order: {
          mandatory_green_enabled: true,
          average_power_threshold_kw: 1000,
          mandatory_green_share_percent: 4,
        },
        advanced_order: {
          mandatory_green_enabled: true,
          average_power_threshold_kw: 0,
          mandatory_green_share_percent: 20,
        },
      }),
    ]
  );
  await http.pool.query(
    `INSERT INTO products(type,system_key,title,status,price)
     VALUES('electricity','free_market','{"en":"Free market"}','active',300000)
     ON CONFLICT(system_key) DO UPDATE SET status='active',price=300000`
  );
  const request = {
    profileId: input.profileId,
    startAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 9 * 86_400_000).toISOString(),
    quantities: { thermal: '8', free_market: '3', green: '0' },
  };
  const response = await post('preview/advanced', request);
  expect(response.status, http.logs()).toBe(200);
  const preview = (await response.json()) as {
    mandatoryGreenEnabled: boolean;
    lines: Array<{ systemKey: string; quantityKwh: string }>;
  };
  expect(preview.mandatoryGreenEnabled).toBe(true);
  expect(preview.lines.map((line) => [line.systemKey, line.quantityKwh])).toEqual([
    ['thermal', '8'],
    ['green', '2'],
    ['free_market', '3'],
  ]);
  expect(
    (
      await post('preview/advanced', {
        ...request,
        quantities: { ...request.quantities, green: '1' },
      })
    ).status
  ).toBe(400);
  const freeMarket = await post('preview/advanced', {
    ...request,
    quantities: { thermal: '0', free_market: '3', green: '0' },
  });
  expect(freeMarket.status, http.logs()).toBe(200);
  expect(
    ((await freeMarket.json()) as { lines: Array<{ systemKey: string }> }).lines.map(
      (line) => line.systemKey
    )
  ).toEqual(['free_market']);
});

const staffReviewHashes = new Map<string, string>();
const staffPost = async (id: string, decision: string, body: unknown) => {
  let payload = body;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const input = body as Record<string, unknown>;
    if (
      !input.expectedReviewHash &&
      typeof input.idempotencyKey === 'string' &&
      (decision === 'approve' || (typeof input.reason === 'string' && !!input.reason.trim()))
    ) {
      let hash = staffReviewHashes.get(input.idempotencyKey);
      if (!hash) {
        const preview = await fetch(
          `${http.base}/api/staff/electricity/orders/${id}/financial-review`,
          {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({ action: decision, reason: input.reason ?? '' }),
          }
        );
        if (!preview.ok) return preview;
        hash = ((await preview.json()) as { hash: string }).hash;
        staffReviewHashes.set(input.idempotencyKey, hash);
      }
      payload = { ...input, expectedReviewHash: hash };
    }
  }
  return fetch(`${http.base}/api/staff/electricity/orders/${id}/${decision}`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify(payload),
  });
};

it('rolls back transition effects and receipt when notification fails, then retries the exact command', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const before = await correctionSnapshot(order.orderId, order.contractId);
  const initialNotices = (
    await http.pool.query(
      "SELECT count(*)::int AS count FROM in_app_notifications WHERE recipient_user_id='buyer'"
    )
  ).rows[0].count;
  await expectOrderSubmitted(http.pool, {
    service: 'electricity',
    id: order.orderId,
    profileId: input.profileId as string,
    owner: 'buyer',
    table: 'electricity_orders',
    route: '/electricity/orders',
  });
  expect(initialNotices).toBe(3);
  const command = { expectedVersionId: versionId, idempotencyKey: randomUUID() };
  await http.pool.query(
    `CREATE FUNCTION fail_transition_notice() RETURNS trigger LANGUAGE plpgsql AS $$
     BEGIN RAISE EXCEPTION 'Test notification failure'; END $$;
     CREATE TRIGGER fail_transition_notice BEFORE INSERT ON in_app_notifications
     FOR EACH ROW EXECUTE FUNCTION fail_transition_notice()`
  );
  try {
    expect((await staffPost(order.orderId, 'approve', command)).status).toBe(500);
    expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
    expect(
      (
        await http.pool.query(
          'SELECT count(*)::int AS count FROM contract_publications WHERE contract_id=$1',
          [order.contractId]
        )
      ).rows[0].count
    ).toBe(0);
    expect(
      (
        await http.pool.query(
          "SELECT count(*)::int AS count FROM idempotency_keys WHERE entity_type='electricity_staff_review' AND idempotency_key=$1",
          [command.idempotencyKey]
        )
      ).rows[0].count
    ).toBe(0);
  } finally {
    await http.pool.query(
      'DROP TRIGGER fail_transition_notice ON in_app_notifications; DROP FUNCTION fail_transition_notice()'
    );
  }
  await expectElectricityStatusRollback(http.pool, order.orderId, 'approved', () =>
    staffPost(order.orderId, 'approve', command)
  );
  await expectContractNoticeRollback(
    http.pool,
    order.contractId,
    'contract.awaiting_acceptance',
    () => staffPost(order.orderId, 'approve', command)
  );
  const response = await staffPost(order.orderId, 'approve', command);
  expect(response.status, http.logs()).toBe(200);
  expect(await response.json()).toMatchObject({ orderId: order.orderId, status: 'approved' });
  expect(
    (
      await http.pool.query(
        'SELECT count(*)::int AS count FROM contract_publications WHERE contract_id=$1',
        [order.contractId]
      )
    ).rows[0].count
  ).toBe(1);
  const notices = (
    await http.pool.query(
      "SELECT count(*)::int AS count FROM in_app_notifications WHERE recipient_user_id='buyer'"
    )
  ).rows[0].count;
  expect(notices - initialNotices).toBe(2);
  expect(notices).toBe(5);
  await expectElectricityStatusDeliveries(http.pool, order.orderId, 'buyer', ['approved']);
  const contractNotice = await expectContractCustomerDelivery(
    http.pool,
    order.contractId,
    versionId,
    'contract.awaiting_acceptance'
  );
  const statusDelivery = await electricityDeliverySnapshot(http.pool, order.orderId);
  expect((await staffPost(order.orderId, 'approve', command)).status).toBe(200);
  expect(await electricityDeliverySnapshot(http.pool, order.orderId)).toEqual(statusDelivery);
  expect(
    await expectContractCustomerDelivery(
      http.pool,
      order.contractId,
      versionId,
      'contract.awaiting_acceptance'
    )
  ).toEqual(contractNotice);
  expect(
    (
      await http.pool.query(
        "SELECT count(*)::int AS count FROM in_app_notifications WHERE recipient_user_id='buyer'"
      )
    ).rows[0].count
  ).toBe(notices);
});

it('requires the exact locked staff decision review and audits the confirmed snapshot', async () => {
  const order = await submittedOrder();
  const detail = (await (
    await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
      headers: staffHeaders,
    })
  ).json()) as { versionId: string; invoiceId: string };
  const preview = await fetch(
    `${http.base}/api/staff/electricity/orders/${order.orderId}/financial-review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'approve' }),
    }
  );
  expect(preview.status, http.logs()).toBe(200);
  const review = (await preview.json()) as {
    hash: string;
    data: { invoiceId: string; invoiceTotal: string; outcome: string };
  };
  expect(review.data).toMatchObject({
    invoiceId: detail.invoiceId,
    outcome: 'publish_contract',
  });
  const body = { idempotencyKey: randomUUID(), expectedVersionId: detail.versionId };
  const missingHash = await fetch(
    `${http.base}/api/staff/electricity/orders/${order.orderId}/approve`,
    { method: 'POST', headers: staffHeaders, body: JSON.stringify(body) }
  );
  expect(missingHash.status).toBe(400);
  await http.pool.query("UPDATE invoices SET state='Overdue' WHERE id=$1", [detail.invoiceId]);
  const stale = await staffPost(order.orderId, 'approve', {
    ...body,
    expectedReviewHash: review.hash,
  });
  expect(stale.status, http.logs()).toBe(409);
  const refreshed = await fetch(
    `${http.base}/api/staff/electricity/orders/${order.orderId}/financial-review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'approve' }),
    }
  );
  expect(refreshed.status, http.logs()).toBe(200);
  const current = (await refreshed.json()) as typeof review;
  expect(current.hash).not.toBe(review.hash);
  expect(current.data.invoiceTotal).toBe(review.data.invoiceTotal);
  const accepted = await staffPost(order.orderId, 'approve', {
    ...body,
    expectedReviewHash: current.hash,
  });
  expect(accepted.status, http.logs()).toBe(200);
  const audit = (
    await http.pool.query<{ metadata: { reviewHash: string; financialReview: typeof review } }>(
      `SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.order_review.approve'
       AND metadata::jsonb->>'orderId'=$1 ORDER BY created_at DESC LIMIT 1`,
      [order.orderId]
    )
  ).rows[0];
  expect(audit?.metadata.reviewHash).toBe(current.hash);
  expect(audit?.metadata.financialReview.data.invoiceId).toBe(detail.invoiceId);
});

it('queues the exact order for staff and approves it once with customer notification', async () => {
  const order = await submittedOrder();
  input.idempotencyKey = randomUUID();
  const laterOrder = await submittedOrder();
  const queueResponse = await fetch(`${http.base}/api/staff/electricity/orders`, {
    headers: staffHeaders,
  });
  expect(queueResponse.status, http.logs()).toBe(200);
  expect((await fetch(`${http.base}/api/staff/electricity/orders`, { headers })).status).toBe(403);
  const queue = (await queueResponse.json()) as {
    orders: Array<{ orderId: string }>;
    nextAfter: string | null;
  };
  expect(queue.orders.map((entry) => entry.orderId)).toContain(order.orderId);
  expect(queue.orders.map((entry) => entry.orderId)).toContain(laterOrder.orderId);
  expect(queue.nextAfter).toBeNull();
  const laterPage = await fetch(
    `${http.base}/api/staff/electricity/orders?after=${order.orderId}`,
    { headers: staffHeaders }
  );
  expect(laterPage.status, http.logs()).toBe(200);
  expect(await laterPage.json()).toMatchObject({
    orders: [expect.objectContaining({ orderId: laterOrder.orderId })],
    nextAfter: null,
  });
  expect(
    (
      await fetch(`${http.base}/api/staff/electricity/orders?after=invalid`, {
        headers: staffHeaders,
      })
    ).status
  ).toBe(400);
  const detailResponse = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(detailResponse.status, http.logs()).toBe(200);
  const detail = (await detailResponse.json()) as {
    versionId: string;
    contractSnapshot: unknown;
    timeline: Array<{ event: string }>;
  };
  expect(detail.contractSnapshot).toBeTruthy();
  expect(detail.timeline).toEqual(
    expect.arrayContaining([expect.objectContaining({ event: 'order_created' })])
  );
  const body = { idempotencyKey: randomUUID(), expectedVersionId: detail.versionId };
  const approved = await staffPost(order.orderId, 'approve', body);
  expect(approved.status, http.logs()).toBe(200);
  expect(await approved.json()).toMatchObject({ orderId: order.orderId, status: 'approved' });
  const approvedDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(approvedDetail.status, http.logs()).toBe(200);
  expect(await approvedDetail.json()).toMatchObject({
    timeline: expect.arrayContaining([
      expect.objectContaining({ event: 'electricity.order_review.approve' }),
    ]),
  });
  const afterApproval = await fetch(
    `${http.base}/api/staff/electricity/orders?after=${order.orderId}`,
    { headers: staffHeaders }
  );
  expect(afterApproval.status, http.logs()).toBe(200);
  expect(await afterApproval.json()).toMatchObject({
    orders: [expect.objectContaining({ orderId: laterOrder.orderId })],
  });
  const repeat = await staffPost(order.orderId, 'approve', body);
  expect(repeat.status, http.logs()).toBe(200);
  const saved = (
    await http.pool.query(
      `SELECT e.status,c.state,COUNT(cp.version_id)::int AS publication_count
       FROM electricity_orders e JOIN electricity_contracts ec ON ec.order_id=e.id
       JOIN contracts c ON c.id=ec.contract_id
       LEFT JOIN contract_publications cp ON cp.contract_id=c.id
       WHERE e.id=$1 GROUP BY e.status,c.state`,
      [order.orderId]
    )
  ).rows[0];
  expect(saved).toMatchObject({
    status: 'approved',
    state: 'AwaitingCustomerAcceptance',
    publication_count: 1,
  });
  const notices = (
    await http.pool.query(
      "SELECT COUNT(*)::int AS count FROM in_app_notifications WHERE recipient_user_id='buyer'"
    )
  ).rows[0].count;
  expect(notices).toBeGreaterThan(0);
  await http.pool.query("UPDATE sessions SET step_up_verified_at=NOW() WHERE user_id='buyer'");
  const cancellationRequest = await fetch(
    `${http.base}/api/contracts/${order.contractId}/cancellation-requests`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expectedVersionId: detail.versionId,
        idempotencyKey: randomUUID(),
        reason: 'Please review this electricity cancellation request',
        preferredDestination: 'wallet',
      }),
    }
  );
  expect(cancellationRequest.status, http.logs()).toBe(201);
  const cancellationId = ((await cancellationRequest.json()) as { id: string }).id;
  await expectCancellationRequestDelivery(
    http.pool,
    order.contractId,
    cancellationId,
    'buyer',
    order.orderId,
    `/electricity/orders/${order.orderId}`
  );
  expect(
    (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
      .state
  ).toBe('AwaitingCustomerAcceptance');
});

it('requires a reason and leaves an unpaid rejected order financially closed', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const missingReason = await staffPost(order.orderId, 'reject', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
  });
  expect(missingReason.status).toBe(400);
  const rejected = await staffPost(order.orderId, 'reject', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    reason: 'Cannot deliver at this address',
  });
  expect(rejected.status, http.logs()).toBe(200);
  const states = (
    await http.pool.query(
      `SELECT e.status,o.status AS order_status,c.state AS contract_state,i.state AS invoice_state
       FROM electricity_orders e JOIN orders o ON o.id=e.id
       JOIN electricity_contracts ec ON ec.order_id=e.id JOIN contracts c ON c.id=ec.contract_id
       JOIN invoices i ON i.order_id=o.id WHERE e.id=$1`,
      [order.orderId]
    )
  ).rows[0];
  expect(states).toMatchObject({
    status: 'rejected',
    order_status: 'CANCELLED',
    contract_state: 'Rejected',
    invoice_state: 'Cancelled',
  });
});

it('requests changes with a reason and returns the order to the customer', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const command = {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    reason: 'Please correct the delivery address',
  };
  const requestChanges = () => staffPost(order.orderId, 'request-changes', command);
  await expectContractNoticeRollback(
    http.pool,
    order.contractId,
    'contract.changes_requested',
    requestChanges
  );
  const response = await requestChanges();
  expect(response.status, http.logs()).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'changes_requested' });
  const contractNotice = await expectContractCustomerDelivery(
    http.pool,
    order.contractId,
    versionId,
    'contract.changes_requested'
  );
  expect(contractNotice.payload.changesDescription).toBe(command.reason);
  expect((await requestChanges()).status).toBe(200);
  expect(
    await expectContractCustomerDelivery(
      http.pool,
      order.contractId,
      versionId,
      'contract.changes_requested'
    )
  ).toEqual(contractNotice);
  const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  expect(await detail.json()).toMatchObject({
    electricityStatus: 'changes_requested',
    nextAction: 'resubmit_changes',
  });
  const corrected = {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    fullAddress: 'Corrected Electricity Street',
    postalCode: '1234567890',
    responseNote: 'I corrected the delivery address',
  };
  const resubmit = () =>
    fetch(`${http.base}/api/electricity/orders/${order.orderId}/resubmit-address`, {
      method: 'POST',
      headers,
      body: JSON.stringify(corrected),
    });
  const first = await resubmit();
  expect(first.status, http.logs()).toBe(200);
  const result = (await first.json()) as { versionId: string; status: string };
  expect(result).toMatchObject({ status: 'awaiting_staff_review' });
  expect(result.versionId).not.toBe(versionId);
  expect((await resubmit()).status).toBe(200);
  expect(
    (
      await http.pool.query(
        "SELECT COUNT(*)::int AS count FROM notification_outbox WHERE event_key='order.awaiting_staff' AND payload->>'orderNumber'=$1",
        [order.orderId]
      )
    ).rows[0].count
  ).toBe(2);
  await expectCoreAudit(http.pool, 'electricity.order_resubmitted', order.orderId, {
    entity: 'electricity_order',
    fromState: 'changes_requested',
    toState: 'awaiting_staff_review',
    reason: corrected.responseNote,
    actor: 'buyer',
    context: 'customer',
  });

  expect(
    (
      await http.pool.query(
        "SELECT content->'commercialValue'->>'amountIrr' AS amount FROM contract_versions WHERE contract_id=$1 ORDER BY version_number",
        [order.contractId]
      )
    ).rows.map((row) => row.amount)
  ).toEqual(['1000000', '1000000']);
  const amended = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  expect(await amended.json()).toMatchObject({
    electricityStatus: 'awaiting_staff_review',
    fullAddress: 'Corrected Electricity Street',
    versionId: result.versionId,
  });
  const staffDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(staffDetail.status, http.logs()).toBe(200);
  expect(await staffDetail.json()).toMatchObject({
    revisionReview: {
      versionNumber: 2,
      staffReason: 'Please correct the delivery address',
      customerResponse: 'I corrected the delivery address',
      before: { fullAddress: 'Electricity Street', invoiceId: order.invoiceId },
      after: { fullAddress: 'Corrected Electricity Street', invoiceId: order.invoiceId },
    },
  });
  const amendedRequirements = (
    await http.pool.query(
      'SELECT initial_invoice_id,service_starts_at,service_ends_at FROM contract_activation_requirements WHERE version_id=$1',
      [result.versionId]
    )
  ).rows[0];
  expect(amendedRequirements.initial_invoice_id).toBe(order.invoiceId);
  expect(amendedRequirements.service_starts_at).not.toBeNull();
  expect(amendedRequirements.service_ends_at).not.toBeNull();
  const queue = await fetch(`${http.base}/api/staff/electricity/orders`, { headers: staffHeaders });
  const queueBody = (await queue.json()) as {
    orders: Array<{ orderId: string; versionId: string }>;
  };
  expect(queueBody.orders).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ orderId: order.orderId, versionId: result.versionId }),
    ])
  );
  const stale = await staffPost(order.orderId, 'approve', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
  });
  expect(stale.status).toBe(409);
});

it('revises an unpaid order with a new quote, invoice and immutable line history', async () => {
  const order = await submittedOrder();
  const before = (await (
    await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
  ).json()) as {
    versionId: string;
    totalIrR: string;
  };
  expect(
    (
      await staffPost(order.orderId, 'request-changes', {
        idempotencyKey: randomUUID(),
        expectedVersionId: before.versionId,
        reason: 'Increase the requested quantity',
      })
    ).status
  ).toBe(200);
  const terms = {
    profileId: input.profileId,
    period: 'next_week',
    totalKwh: '12',
    expectedVersionId: before.versionId,
  };
  const preview = await post(`orders/${order.orderId}/revision-preview`, terms);
  expect(preview.status, http.logs()).toBe(200);
  const quote = (await preview.json()) as { reviewDigest: string; totalIrR: string };
  expect(quote.totalIrR).toBe('1200000');
  const amendment = {
    ...terms,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: quote.reviewDigest,
    address: input.address,
    responseNote: 'Quantity corrected',
  };
  const resubmit = () => post(`orders/${order.orderId}/resubmit`, amendment);
  const first = await resubmit();
  expect(first.status, http.logs()).toBe(200);
  const result = (await first.json()) as { versionId: string; invoiceId: string; status: string };
  expect(result).toMatchObject({ status: 'awaiting_staff_review' });
  expect(result.versionId).not.toBe(before.versionId);
  expect(result.invoiceId).not.toBe(order.invoiceId);
  await expectElectricityStatusDeliveries(http.pool, order.orderId, 'buyer', [
    'changes_requested',
    'awaiting_staff_review',
  ]);
  expect(await (await resubmit()).json()).toEqual(result);
  await expectCoreAudit(http.pool, 'electricity.order_resubmitted', order.orderId, {
    entity: 'electricity_order',
    fromState: 'changes_requested',
    toState: 'awaiting_staff_review',
    reason: amendment.responseNote,
    actor: 'buyer',
    context: 'customer',
  });

  const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  expect(await detail.json()).toMatchObject({
    versionId: result.versionId,
    invoiceId: result.invoiceId,
    totalKwh: '12',
    totalIrR: '1200000',
    lines: [expect.objectContaining({ quantityKwh: '12' })],
  });
  const staffDetail = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(staffDetail.status, http.logs()).toBe(200);
  expect(await staffDetail.json()).toMatchObject({
    revisionReview: {
      versionNumber: 2,
      staffReason: 'Increase the requested quantity',
      customerResponse: 'Quantity corrected',
      before: { totalKwh: '10', totalIrR: '1000000', invoiceId: order.invoiceId },
      after: { totalKwh: '12', totalIrR: '1200000', invoiceId: result.invoiceId },
    },
  });
  const invoices = (
    await http.pool.query(
      'SELECT id,state,total_amount,replaces_invoice_id FROM invoices WHERE order_id=$1 ORDER BY created_at,id',
      [order.orderId]
    )
  ).rows;
  expect(invoices).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: order.invoiceId, state: 'Cancelled', total_amount: '1000000' }),
      expect.objectContaining({
        id: result.invoiceId,
        state: 'Unpaid',
        total_amount: '1200000',
        replaces_invoice_id: order.invoiceId,
      }),
    ])
  );
  expect(
    (
      await http.pool.query(
        'SELECT revision,quantity_kwh FROM electricity_order_lines WHERE order_id=$1 ORDER BY revision',
        [order.orderId]
      )
    ).rows
  ).toEqual([
    { revision: 1, quantity_kwh: '10' },
    { revision: 2, quantity_kwh: '12' },
  ]);
  expect(
    (
      await http.pool.query(
        "SELECT version_number,content->'pricing'->>'totalIrR' AS total,content->'commercialValue'->>'amountIrr' AS contract_value FROM contract_versions WHERE contract_id=$1 ORDER BY version_number",
        [order.contractId]
      )
    ).rows
  ).toEqual([
    { version_number: 1, total: '1000000', contract_value: '1000000' },
    { version_number: 2, total: '1200000', contract_value: '1200000' },
  ]);
  expect(
    (
      await post(`orders/${order.orderId}/resubmit`, {
        ...amendment,
        idempotencyKey: randomUUID(),
        expectedQuoteDigest: '0'.repeat(64),
      })
    ).status
  ).toBe(409);
  expect(
    (
      await staffPost(order.orderId, 'request-changes', {
        idempotencyKey: randomUUID(),
        expectedVersionId: result.versionId,
        reason: 'One more quantity change',
      })
    ).status
  ).toBe(200);
  const secondTerms = { ...terms, totalKwh: '14', expectedVersionId: result.versionId };
  const secondQuoteResponse = await post(`orders/${order.orderId}/revision-preview`, secondTerms);
  expect(secondQuoteResponse.status, http.logs()).toBe(200);
  const secondQuote = (await secondQuoteResponse.json()) as { reviewDigest: string };
  const secondResponse = await post(`orders/${order.orderId}/resubmit`, {
    ...secondTerms,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: secondQuote.reviewDigest,
    address: input.address,
    responseNote: 'Final quantity correction',
  });
  expect(secondResponse.status, http.logs()).toBe(200);
  const second = (await secondResponse.json()) as { versionId: string; invoiceId: string };
  expect(
    (
      await http.pool.query(
        'SELECT revision,quantity_kwh FROM electricity_order_lines WHERE order_id=$1 ORDER BY revision',
        [order.orderId]
      )
    ).rows
  ).toEqual([
    { revision: 1, quantity_kwh: '10' },
    { revision: 2, quantity_kwh: '12' },
    { revision: 3, quantity_kwh: '14' },
  ]);
  expect(
    (
      await http.pool.query('SELECT replaces_invoice_id FROM invoices WHERE id=$1', [
        second.invoiceId,
      ])
    ).rows[0].replaces_invoice_id
  ).toBe(result.invoiceId);
  expect(
    (
      await staffPost(order.orderId, 'approve', {
        idempotencyKey: randomUUID(),
        expectedVersionId: second.versionId,
      })
    ).status,
    http.logs()
  ).toBe(200);
});

it.each([true, false])(
  'releases and reapplies a limited gift code when repricing with restore_on_cancel=%s',
  async (restoreOnCancel) => {
    await http.pool.query(
      `INSERT INTO gift_codes(code,discount_type,discount_value,valid_from,total_limit,restore_on_cancel,created_by)
     VALUES('ONCE','fixed_irr',100000,'2026-01-01',1,$1,'buyer')`,
      [restoreOnCancel]
    );
    input.giftCode = 'ONCE';
    await refreshQuote();
    const order = await submittedOrder();
    const detail = (await (
      await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
    ).json()) as { versionId: string };
    expect(
      (
        await staffPost(order.orderId, 'request-changes', {
          idempotencyKey: randomUUID(),
          expectedVersionId: detail.versionId,
          reason: 'Please revise the quantity',
        })
      ).status
    ).toBe(200);
    const terms = {
      profileId: input.profileId,
      expectedVersionId: detail.versionId,
      period: 'next_week',
      totalKwh: '12',
      giftCode: 'ONCE',
    };
    const preview = await post(`orders/${order.orderId}/revision-preview`, terms);
    expect(preview.status, http.logs()).toBe(200);
    const quote = (await preview.json()) as { reviewDigest: string; discountIrR: string };
    expect(quote.discountIrR).toBe('100000');
    expect(
      (
        await post(`orders/${order.orderId}/resubmit`, {
          ...terms,
          idempotencyKey: randomUUID(),
          expectedQuoteDigest: quote.reviewDigest,
          address: input.address,
          responseNote: 'Quantity updated',
        })
      ).status,
      http.logs()
    ).toBe(200);
    expect(
      (
        await http.pool.query(
          'SELECT status FROM gift_code_redemptions WHERE order_id=$1 ORDER BY created_at,id',
          [order.orderId]
        )
      ).rows
        .map((row) => row.status)
        .sort()
    ).toEqual(['consumed', 'released']);
  }
);

it.each([true, false])(
  'applies restore_on_cancel=%s atomically and idempotently to an unpaid electricity order',
  async (restoreOnCancel) => {
    await http.pool.query(
      `INSERT INTO gift_codes(code,discount_type,discount_value,total_limit,restore_on_cancel,created_by)
       VALUES ('CANCELSLOT','fixed_irr',100000,1,$1,'buyer')`,
      [restoreOnCancel]
    );
    input.giftCode = 'CANCELSLOT';
    await refreshQuote();
    const order = await submittedOrder();
    const detail = (await (
      await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
    ).json()) as { versionId: string };
    const review = await cancellationReview(order.orderId, 'No longer needed');
    expect(review.data.outcome).toBe('cancel_invoice');
    const cancel = () =>
      post(`orders/${order.orderId}/cancel`, {
        idempotencyKey: key,
        expectedVersionId: detail.versionId,
        expectedReviewHash: review.hash,
        reason: 'No longer needed',
      });
    const key = randomUUID();
    expect((await cancel()).status, http.logs()).toBe(200);
    const first = (
      await http.pool.query<{ status: string; restored_at: Date | null }>(
        'SELECT status,restored_at FROM gift_code_redemptions WHERE order_id=$1',
        [order.orderId]
      )
    ).rows[0]!;
    expect(first.status).toBe(restoreOnCancel ? 'released' : 'consumed');
    expect(first.restored_at === null).toBe(!restoreOnCancel);
    expect((await cancel()).status).toBe(200);
    expect(
      (
        await http.pool.query<{ status: string; restored_at: Date | null }>(
          'SELECT status,restored_at FROM gift_code_redemptions WHERE order_id=$1',
          [order.orderId]
        )
      ).rows[0]
    ).toEqual(first);
  }
);

it('revises an advanced delivery period and composition', async () => {
  const startAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const endAt = new Date(Date.now() + 9 * 86_400_000).toISOString();
  const terms = {
    profileId: input.profileId,
    startAt,
    endAt,
    quantities: { thermal: '10', green: '2' },
  };
  const originalPreview = await post('preview/advanced', terms);
  expect(originalPreview.status, http.logs()).toBe(200);
  const originalQuote = (await originalPreview.json()) as { reviewDigest: string };
  const original = await post('orders/advanced', {
    ...terms,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: originalQuote.reviewDigest,
    address: input.address,
  });
  expect(original.status, http.logs()).toBe(201);
  const order = (await original.json()) as {
    orderId: string;
    contractId: string;
    invoiceId: string;
  };
  const detail = (await (
    await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
  ).json()) as { versionId: string };
  expect(
    (
      await staffPost(order.orderId, 'request-changes', {
        idempotencyKey: randomUUID(),
        expectedVersionId: detail.versionId,
        reason: 'Change the delivery period',
      })
    ).status
  ).toBe(200);
  const revised = {
    ...terms,
    expectedVersionId: detail.versionId,
    endAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    quantities: { thermal: '12', green: '3' },
  };
  const preview = await post(`orders/${order.orderId}/revision-preview`, revised);
  expect(preview.status, http.logs()).toBe(200);
  const quote = (await preview.json()) as { reviewDigest: string; totalKwh: string };
  expect(quote.totalKwh).toBe('15');
  const response = await post(`orders/${order.orderId}/resubmit`, {
    ...revised,
    idempotencyKey: randomUUID(),
    expectedQuoteDigest: quote.reviewDigest,
    address: input.address,
    responseNote: 'Period and products changed',
  });
  expect(response.status, http.logs()).toBe(200);
  expect(
    await (await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })).json()
  ).toMatchObject({
    mode: 'advanced',
    totalKwh: '15',
    lines: [
      expect.objectContaining({ systemKey: 'green', quantityKwh: '3' }),
      expect.objectContaining({ systemKey: 'thermal', quantityKwh: '12' }),
    ],
  });
  const review = await fetch(`${http.base}/api/staff/electricity/orders/${order.orderId}`, {
    headers: staffHeaders,
  });
  expect(review.status, http.logs()).toBe(200);
  expect(await review.json()).toMatchObject({
    revisionReview: {
      before: {
        lines: [
          expect.objectContaining({ systemKey: 'thermal', quantityKwh: '10' }),
          expect.objectContaining({ systemKey: 'green', quantityKwh: '2' }),
        ],
      },
      after: {
        lines: [
          expect.objectContaining({ systemKey: 'thermal', quantityKwh: '12' }),
          expect.objectContaining({ systemKey: 'green', quantityKwh: '3' }),
        ],
      },
    },
  });
});

it.each([
  ['submitted', false],
  ['submitted', true],
  ['changes_requested', false],
  ['changes_requested', true],
  ['approved', false],
  ['approved', true],
] as const)(
  'rejects the pre-active %s order with paid=%s atomically and once',
  async (state, paid) => {
    const order = await submittedOrder();
    const versionId = (
      await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
        order.contractId,
      ])
    ).rows[0].current_version_id;
    if (paid)
      await http.pool.query(
        "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
        [order.invoiceId]
      );
    if (state === 'changes_requested' && paid) {
      // A retained pre-active record may have outstanding money after a prior correction.
      await http.pool.query("UPDATE contracts SET state='ChangesRequested' WHERE id=$1", [
        order.contractId,
      ]);
      await http.pool.query(
        "UPDATE electricity_orders SET status='changes_requested' WHERE id=$1",
        [order.orderId]
      );
    } else if (state === 'changes_requested') {
      expect(
        (
          await staffPost(order.orderId, 'request-changes', {
            idempotencyKey: randomUUID(),
            expectedVersionId: versionId,
            reason: 'Need revised terms',
          })
        ).status,
        http.logs()
      ).toBe(200);
    } else if (state === 'approved') {
      expect(
        (
          await staffPost(order.orderId, 'approve', {
            idempotencyKey: randomUUID(),
            expectedVersionId: versionId,
          })
        ).status,
        http.logs()
      ).toBe(200);
    } else
      await http.pool.query("UPDATE electricity_orders SET status='submitted' WHERE id=$1", [
        order.orderId,
      ]);
    const evidence = (
      await http.pool.query(
        `SELECT
    (SELECT jsonb_agg(to_jsonb(v) ORDER BY version_number) FROM contract_versions v WHERE contract_id=$1) AS versions,
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY version_id) FROM contract_publications p WHERE contract_id=$1) AS publications`,
        [order.contractId]
      )
    ).rows[0];
    const path = `${http.base}/api/staff/electricity/orders/${order.orderId}`;
    const preview = await fetch(`${path}/financial-review`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'reject', reason: 'Unable to deliver' }),
    });
    expect(preview.status, http.logs()).toBe(200);
    const review = (await preview.json()) as {
      hash: string;
      data: { commercialStatus: string; outcome: string; refundAmount: string };
    };
    expect(review.data).toMatchObject({
      commercialStatus: state,
      outcome: paid ? 'refund_obligation' : 'cancel_invoice',
      refundAmount: paid ? '500000' : '0',
    });
    const command = {
      idempotencyKey: randomUUID(),
      expectedVersionId: versionId,
      expectedReviewHash: review.hash,
      reason: 'Unable to deliver',
    };
    const send = () =>
      fetch(`${path}/reject`, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(command),
      });
    const responses = await Promise.all([send(), send()]);
    expect(
      responses.map((r) => r.status),
      http.logs()
    ).toEqual([200, 200]);
    const receipts = await Promise.all(
      responses.map(
        async (r) => (await r.json()) as { refundId: string; orderId: string; status: string }
      )
    );
    expect(receipts[0]).toEqual(receipts[1]);
    expect(receipts[0]).toMatchObject({
      orderId: order.orderId,
      status: 'rejected',
      refundId: paid ? expect.any(String) : null,
    });
    expect(
      (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
        .state
    ).toBe('Rejected');
    expect(
      (await http.pool.query('SELECT status FROM orders WHERE id=$1', [order.orderId])).rows[0]
        .status
    ).toBe('CANCELLED');
    expect(
      (await http.pool.query('SELECT status FROM electricity_orders WHERE id=$1', [order.orderId]))
        .rows[0].status
    ).toBe('rejected');
    expect(
      (await http.pool.query('SELECT state FROM invoices WHERE id=$1', [order.invoiceId])).rows[0]
        .state
    ).toBe(paid ? 'PartiallyFunded' : 'Cancelled');
    expect(
      (await http.pool.query('SELECT * FROM refund_obligations WHERE order_id=$1', [order.orderId]))
        .rows
    ).toHaveLength(paid ? 1 : 0);
    const audit = (
      await http.pool.query(
        "SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.order_review.reject' AND metadata::jsonb->>'orderId'=$1",
        [order.orderId]
      )
    ).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].metadata).toMatchObject({
      entity: 'electricity_order',
      entityId: order.orderId,
      from: state,
      fromState: state,
      toState: 'rejected',
      reason: command.reason,
      reviewHash: review.hash,
    });
    const afterEvidence = (
      await http.pool.query(
        `SELECT
    (SELECT jsonb_agg(to_jsonb(v) ORDER BY version_number) FROM contract_versions v WHERE contract_id=$1) AS versions,
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY version_id) FROM contract_publications p WHERE contract_id=$1) AS publications`,
        [order.contractId]
      )
    ).rows[0];
    expect(afterEvidence).toEqual(evidence);
    if (paid) {
      expect(await runWalletRefund(http.pool, receipts[0]!.refundId)).toBe('completed');
      const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
        headers,
      });
      expect(await detail.json()).toMatchObject({
        electricityStatus: 'rejected',
        financialStatus: 'refunded',
      });
    }
  }
);

it('invalidates pre-active rejection confirmation when only the commercial state changes', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const path = `${http.base}/api/staff/electricity/orders/${order.orderId}`;
  const preview = await fetch(`${path}/financial-review`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ action: 'reject', reason: 'Cannot deliver' }),
  });
  expect(preview.status, http.logs()).toBe(200);
  const oldReview = (await preview.json()) as { hash: string };
  await http.pool.query("UPDATE electricity_orders SET status='submitted' WHERE id=$1", [
    order.orderId,
  ]);
  const before = await correctionSnapshot(order.orderId, order.contractId);
  const result = await staffPost(order.orderId, 'reject', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    expectedReviewHash: oldReview.hash,
    reason: 'Cannot deliver',
  });
  expect(result.status, http.logs()).toBe(409);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
});
it.each(['second_approval', 'corrupt_policy', 'extra_invoice'] as const)(
  'refuses pre-active rejection with %s without financial or audit effects',
  async (scenario) => {
    const order = await submittedOrder();
    const versionId = (
      await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
        order.contractId,
      ])
    ).rows[0].current_version_id;
    expect(
      (
        await staffPost(order.orderId, 'approve', {
          idempotencyKey: randomUUID(),
          expectedVersionId: versionId,
        })
      ).status,
      http.logs()
    ).toBe(200);
    await http.pool.query(
      "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
      [order.invoiceId]
    );
    const beforePolicyReview = await fetch(
      `${http.base}/api/staff/electricity/orders/${order.orderId}/financial-review`,
      {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({ action: 'reject', reason: 'Cannot deliver' }),
      }
    );
    expect(beforePolicyReview.status, http.logs()).toBe(200);
    const originalReview = (await beforePolicyReview.json()) as { hash: string };
    if (scenario === 'extra_invoice')
      await http.pool.query(
        "INSERT INTO invoices(profile_id,type,state,total_amount,contract_id) VALUES($1,'manual','Draft',0,$2)",
        [input.profileId, order.contractId]
      );
    else
      await http.pool.query(
        "INSERT INTO app_config(key,value,version) VALUES('finance.dual_approval_threshold',$1::jsonb,1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,version=app_config.version+1",
        [
          JSON.stringify(
            scenario === 'second_approval'
              ? { threshold_irr: 100000 }
              : { enabled: true, threshold_irr: 'broken' }
          ),
        ]
      );
    const before = await correctionSnapshot(order.orderId, order.contractId);
    const preview = await fetch(
      `${http.base}/api/staff/electricity/orders/${order.orderId}/financial-review`,
      {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({ action: 'reject', reason: 'Cannot deliver' }),
      }
    );
    expect(preview.status, http.logs()).toBe(409);
    const result = await staffPost(order.orderId, 'reject', {
      idempotencyKey: randomUUID(),
      expectedVersionId: versionId,
      expectedReviewHash: originalReview.hash,
      reason: 'Cannot deliver',
    });
    expect(result.status, http.logs()).toBe(409);
    expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
    expect(
      (
        await http.pool.query('SELECT id FROM refund_obligations WHERE order_id=$1', [
          order.orderId,
        ])
      ).rows
    ).toEqual([]);
  }
);

it('creates a mandatory refund obligation when a paid order is rejected', async () => {
  const order = await submittedOrder();
  await http.pool.query(
    "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
    [order.invoiceId]
  );
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const preview = await fetch(
    `${http.base}/api/staff/electricity/orders/${order.orderId}/financial-review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'reject', reason: 'Cannot deliver at this address' }),
    }
  );
  expect(preview.status, http.logs()).toBe(200);
  const review = (await preview.json()) as {
    hash: string;
    data: { refundAmount: string; outcome: string };
  };
  expect(review.data).toMatchObject({ refundAmount: '500000', outcome: 'refund_obligation' });
  const response = await staffPost(order.orderId, 'reject', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    expectedReviewHash: review.hash,
    reason: 'Cannot deliver at this address',
  });
  expect(response.status, http.logs()).toBe(200);
  const obligation = (
    await http.pool.query('SELECT * FROM refund_obligations WHERE order_id=$1', [order.orderId])
  ).rows[0];
  expect(obligation).toMatchObject({
    invoice_id: order.invoiceId,
    status: 'processing',
    total_paid_amount: '500000',
    completed_refund_amount: '0',
  });
  const refund = (
    await http.pool.query('SELECT * FROM refunds WHERE id=$1', [obligation.refund_id])
  ).rows[0];
  expect(refund).toMatchObject({ amount: '500000', state: 'Processing', destination: 'wallet' });
  const decisionAudit = (
    await http.pool.query<{ metadata: { reviewHash: string } }>(
      `SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.order_review.reject'
       AND metadata::jsonb->>'orderId'=$1 ORDER BY created_at DESC LIMIT 1`,
      [order.orderId]
    )
  ).rows[0];
  expect(decisionAudit?.metadata.reviewHash).toBe(review.hash);
  await expect(
    http.pool.query(
      "UPDATE refund_obligations SET status='completed',completed_refund_amount=total_paid_amount WHERE id=$1",
      [obligation.id]
    )
  ).rejects.toThrow('Electricity refund obligation state must match its refund');
  const customerDetail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
    headers,
  });
  expect(await customerDetail.json()).toMatchObject({
    electricityStatus: 'rejected',
    financialStatus: 'refund_pending',
    nextAction: 'await_refund',
  });
  await expect(
    http.pool.query('UPDATE invoices SET paid_amount=600000 WHERE id=$1', [order.invoiceId])
  ).rejects.toThrow('Electricity order is unavailable for payment');
  expect(await retryDueWalletRefunds(http.pool)).toContain('completed');
  expect(await runWalletRefund(http.pool, refund.id)).toBe('deferred');
  const finished = (
    await http.pool.query('SELECT * FROM refund_obligations WHERE id=$1', [obligation.id])
  ).rows[0];
  expect(finished).toMatchObject({ status: 'completed', completed_refund_amount: '500000' });
  expect(
    (
      await http.pool.query('SELECT state,refunded_amount FROM invoices WHERE id=$1', [
        order.invoiceId,
      ])
    ).rows[0]
  ).toEqual({ state: 'Refunded', refunded_amount: '500000' });
  const wallet = (
    await http.pool.query('SELECT posted_balance FROM wallets WHERE profile_id=$1', [
      input.profileId,
    ])
  ).rows[0];
  expect(wallet.posted_balance).toBe('500000');
  const credit = (
    await http.pool.query('SELECT metadata FROM wallet_transactions WHERE idempotency_key=$1', [
      `refund-wallet-credit:${refund.id}`,
    ])
  ).rows[0];
  expect(credit.metadata).toMatchObject({
    refundId: refund.id,
    invoiceId: order.invoiceId,
    contractId: order.contractId,
    orderId: order.orderId,
    paymentSourcesUnavailable: true,
  });
  await expect(
    http.pool.query("UPDATE refunds SET state='Cancelled' WHERE id=$1", [refund.id])
  ).rejects.toThrow();
});

it('filters electricity history by status, submission dates and references in either sort direction', async () => {
  const first = await submittedOrder();
  input.idempotencyKey = randomUUID();
  const second = await submittedOrder();
  input.idempotencyKey = randomUUID();
  const third = await submittedOrder();
  const detail = await fetch(`${http.base}/api/electricity/orders/${second.orderId}`, { headers });
  const versionId = ((await detail.json()) as { versionId: string }).versionId;
  const reason = 'No longer needed';
  const review = await cancellationReview(second.orderId, reason);
  expect(
    (
      await post(`orders/${second.orderId}/cancel`, {
        idempotencyKey: randomUUID(),
        expectedVersionId: versionId,
        expectedReviewHash: review.hash,
        reason,
      })
    ).status,
    http.logs()
  ).toBe(200);
  const list = async (params: Record<string, string> = {}) =>
    fetch(
      `${http.base}/api/electricity/orders?${new URLSearchParams({ profileId: String(input.profileId), ...params })}`,
      { headers }
    );
  const readIds = async (params: Record<string, string> = {}) => {
    const response = await list(params);
    expect(response.status, http.logs()).toBe(200);
    return ((await response.json()) as { orders: { orderId: string }[] }).orders.map(
      (r) => r.orderId
    );
  };
  expect(await readIds()).toEqual([third.orderId, second.orderId, first.orderId]);
  expect(await readIds({ sort: 'submitted_at:asc' })).toEqual([
    first.orderId,
    second.orderId,
    third.orderId,
  ]);
  expect(await readIds({ sort: 'submitted_at:asc', before: first.orderId })).toEqual([
    second.orderId,
    third.orderId,
  ]);
  expect(await readIds({ before: third.orderId })).toEqual([second.orderId, first.orderId]);
  expect(await readIds({ statuses: 'cancelled' })).toEqual([second.orderId]);
  expect(await readIds({ statuses: 'awaiting_staff_review,cancelled' })).toHaveLength(3);
  expect(await readIds({ status: 'pending', statuses: 'cancelled' })).toEqual([]);
  for (const q of [first.orderId.toUpperCase(), first.invoiceId, first.contractId]) {
    expect(await readIds({ q })).toEqual([first.orderId]);
  }
  for (const q of ['%', '_', '\\']) expect(await readIds({ q })).toEqual([]);
  const submittedAt = (
    await http.pool.query<{ submitted_at: Date }>(
      'SELECT submitted_at FROM electricity_orders WHERE id=$1',
      [first.orderId]
    )
  ).rows[0]!.submitted_at;
  const from = submittedAt.toISOString();
  const to = new Date(submittedAt.getTime() + 1).toISOString();
  expect(
    await readIds({
      from,
      to,
      statuses: 'awaiting_staff_review',
      q: first.invoiceId,
      sort: 'submitted_at:asc',
    })
  ).toEqual([first.orderId]);
  expect(await readIds({ to: from })).toEqual([]);
  expect(await readIds({ from: to })).toEqual([third.orderId, second.orderId]);
  for (const params of [{ statuses: 'cancelled' }, { to: from }, { q: third.orderId }])
    expect((await list({ ...params, before: first.orderId })).status).toBe(404);
  for (const params of [
    { statuses: 'draft' },
    { statuses: 'unknown' },
    { from: 'not-a-date' },
    { from: to, to: from },
    { q: 'a'.repeat(121) },
    { sort: 'status:asc' },
    { before: 'bad' },
  ])
    expect((await list(params)).status).toBe(400);
  const foreignProfile = (
    await http.pool.query<{ id: string }>(
      "INSERT INTO profiles(user_id,profile_type,status) VALUES('reviewer','LEGAL','ACTIVE') RETURNING id"
    )
  ).rows[0]!.id;
  expect((await list({ profileId: foreignProfile, q: first.orderId })).status).toBe(404);
}, 40000);

it('lists only the customer profile orders and cancels an unpublished order once', async () => {
  const order = await submittedOrder();
  const response = await fetch(`${http.base}/api/electricity/orders?profileId=${input.profileId}`, {
    headers,
  });
  expect(response.status, http.logs()).toBe(200);
  const listing = (await response.json()) as {
    orders: Array<{
      orderId: string;
      contractId: string;
      invoiceId: string;
      financialStatus: string;
      nextAction: string;
    }>;
  };
  expect(listing.orders).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        orderId: order.orderId,
        contractId: order.contractId,
        invoiceId: order.invoiceId,
        financialStatus: 'unpaid',
        nextAction: 'await_review',
      }),
    ])
  );
  const pendingList = await fetch(
    `${http.base}/api/electricity/orders?profileId=${input.profileId}&status=pending`,
    { headers }
  );
  expect(pendingList.status, http.logs()).toBe(200);
  expect(
    ((await pendingList.json()) as { orders: Array<{ orderId: string }> }).orders.map(
      (row) => row.orderId
    )
  ).toContain(order.orderId);
  expect(
    (
      await fetch(
        `${http.base}/api/electricity/orders?profileId=${input.profileId}&status=active`,
        {
          headers,
        }
      )
    ).status
  ).toBe(400);
  const olderPage = await fetch(
    `${http.base}/api/electricity/orders?profileId=${input.profileId}&before=${order.orderId}`,
    { headers }
  );
  expect(olderPage.status, http.logs()).toBe(200);
  expect(
    ((await olderPage.json()) as { orders: Array<{ orderId: string }> }).orders.map(
      (row) => row.orderId
    )
  ).not.toContain(order.orderId);
  const before = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  const detail = (await before.json()) as {
    versionId: string;
    lines: Array<{ systemKey: string; quantityKwh: string }>;
    timeline: Array<{ event: string }>;
  };
  expect(detail.timeline).toEqual(
    expect.arrayContaining([expect.objectContaining({ event: 'order_created' })])
  );
  expect(detail.lines).toEqual(
    expect.arrayContaining([expect.objectContaining({ systemKey: 'thermal', quantityKwh: '10' })])
  );
  const firstReview = await cancellationReview(order.orderId, 'Delivery is no longer needed');
  expect(firstReview.data).toMatchObject({
    invoiceId: order.invoiceId,
    refundAmount: '0',
    outcome: 'cancel_invoice',
  });
  expect(
    (
      await post(`orders/${order.orderId}/cancel`, {
        idempotencyKey: randomUUID(),
        expectedVersionId: detail.versionId,
        reason: 'Delivery is no longer needed',
      })
    ).status
  ).toBe(400);
  await http.pool.query("UPDATE invoices SET state='Overdue' WHERE id=$1", [order.invoiceId]);
  const stale = await post(`orders/${order.orderId}/cancel`, {
    idempotencyKey: randomUUID(),
    expectedVersionId: detail.versionId,
    expectedReviewHash: firstReview.hash,
    reason: 'Delivery is no longer needed',
  });
  expect(stale.status, http.logs()).toBe(409);
  const currentReview = await cancellationReview(order.orderId, 'Delivery is no longer needed');
  expect(currentReview.hash).not.toBe(firstReview.hash);
  const request = {
    idempotencyKey: randomUUID(),
    expectedVersionId: detail.versionId,
    expectedReviewHash: currentReview.hash,
    reason: 'Delivery is no longer needed',
  };
  const cancel = () => post(`orders/${order.orderId}/cancel`, request);
  const first = await cancel();
  expect(first.status, http.logs()).toBe(200);
  expect(await first.json()).toMatchObject({ status: 'cancelled', refundId: null });
  await expectCoreAudit(http.pool, 'electricity.order_cancelled', order.orderId, {
    entity: 'electricity_order',
    fromState: 'awaiting_staff_review',
    toState: 'cancelled',
    reason: request.reason,
    actor: 'buyer',
    context: 'customer',
  });

  const statusDelivery = await expectCancelledOrderNotification(
    http.pool,
    order.orderId,
    String(input.profileId),
    request.idempotencyKey
  );
  await http.pool.query('UPDATE in_app_notifications SET is_read=true,read_at=NOW() WHERE id=$1', [
    statusDelivery.inboxId,
  ]);
  const savedStatusDelivery = await orderDeliverySnapshot(http.pool, statusDelivery.outboxId);
  expect((await cancel()).status).toBe(200);
  expect(await orderDeliverySnapshot(http.pool, statusDelivery.outboxId)).toEqual(
    savedStatusDelivery
  );
  const delivery = (
    await http.pool.query('SELECT * FROM notification_outbox WHERE idempotency_key=$1', [
      `contract.created:${order.contractId}:${detail.versionId}:buyer`,
    ])
  ).rows;
  expect(delivery).toHaveLength(1);
  expect(
    (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
      .state
  ).toBe('Rejected');
  expect(
    (
      await http.pool.query('SELECT * FROM notification_outbox WHERE idempotency_key=$1', [
        `contract.cancelled:${order.contractId}:${detail.versionId}:buyer`,
      ])
    ).rows
  ).toEqual([]);
  expect(delivery[0]).toMatchObject({
    user_id: 'buyer',
    profile_id: input.profileId,
    event_key: 'contract.created',
    channels: ['in_app', 'email'],
    payload: { contractId: order.contractId, link_route: '/contracts' },
  });
  const notice = (
    await http.pool.query(
      "SELECT * FROM in_app_notifications WHERE delivery_key='outbox:'||$1::text",
      [delivery[0].id]
    )
  ).rows;
  expect(notice).toMatchObject([
    {
      recipient_user_id: 'buyer',
      profile_id: input.profileId,
      operating_context: 'customer',
      type: 'contract.created',
      link_route: '/contracts',
    },
  ]);
  expect(
    (await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })).status
  ).toBe(200);
  expect(
    (
      await http.pool.query(
        'SELECT count(*)::int AS count FROM notification_outbox WHERE idempotency_key=$1',
        [delivery[0].idempotency_key]
      )
    ).rows[0].count
  ).toBe(1);

  const decisionAudit = (
    await http.pool.query<{ metadata: { reviewHash: string } }>(
      `SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.order_cancelled'
       AND metadata::jsonb->>'orderId'=$1 ORDER BY created_at DESC LIMIT 1`,
      [order.orderId]
    )
  ).rows[0];
  expect(decisionAudit?.metadata.reviewHash).toBe(currentReview.hash);
  const after = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
  expect(await after.json()).toMatchObject({
    electricityStatus: 'cancelled',
    financialStatus: 'unpaid',
    financiallyClosed: true,
    timeline: expect.arrayContaining([
      expect.objectContaining({ event: 'electricity.order_cancelled', reason: request.reason }),
    ]),
  });
  const pendingAfterCancel = await fetch(
    `${http.base}/api/electricity/orders?profileId=${input.profileId}&status=pending`,
    { headers }
  );
  expect(
    ((await pendingAfterCancel.json()) as { orders: Array<{ orderId: string }> }).orders.map(
      (row) => row.orderId
    )
  ).not.toContain(order.orderId);
  expect(
    (
      await fetch(
        `${http.base}/api/electricity/orders?profileId=${input.profileId}&status=pending&before=${order.orderId}`,
        { headers }
      )
    ).status
  ).toBe(404);
  expect(
    (await http.pool.query('SELECT state FROM invoices WHERE id=$1', [order.invoiceId])).rows[0]
      .state
  ).toBe('Cancelled');
  expect(
    (
      await staffPost(order.orderId, 'approve', {
        idempotencyKey: randomUUID(),
        expectedVersionId: detail.versionId,
      })
    ).status
  ).toBe(409);
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES('outsider','outsider@electricity.test','test-only')"
  );
  const outsideSession = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,'outsider',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
    [outsideSession, randomUUID(), randomUUID()]
  );
  expect(
    (
      await fetch(`${http.base}/api/electricity/orders?profileId=${input.profileId}`, {
        headers: { Cookie: `barghsa_session=${outsideSession}` },
      })
    ).status
  ).toBe(404);
});

it('keeps a paid cancellation open through failed retries until finance restores its wallet credit', async () => {
  const order = await submittedOrder();
  await http.pool.query(
    "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
    [order.invoiceId]
  );
  await http.pool.query(
    "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
  );
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  const cancellationSnapshot = await cancellationReview(
    order.orderId,
    'Delivery is no longer needed'
  );
  expect(cancellationSnapshot.data).toMatchObject({
    refundAmount: '500000',
    outcome: 'refund_obligation',
  });
  const paidCommand = {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
    expectedReviewHash: cancellationSnapshot.hash,
    reason: 'Delivery is no longer needed',
  };
  const cancelPaid = () => post(`orders/${order.orderId}/cancel`, paidCommand);
  const cancelled = await cancelPaid();
  expect(cancelled.status, http.logs()).toBe(200);
  const refundId = ((await cancelled.json()) as { refundId: string }).refundId;
  expect(refundId).toBeTruthy();
  const statusDelivery = await expectCancelledOrderNotification(
    http.pool,
    order.orderId,
    String(input.profileId),
    paidCommand.idempotencyKey
  );
  const savedStatusDelivery = await orderDeliverySnapshot(http.pool, statusDelivery.outboxId);
  expect((await cancelPaid()).status).toBe(200);
  expect(await orderDeliverySnapshot(http.pool, statusDelivery.outboxId)).toEqual(
    savedStatusDelivery
  );
  await http.pool.query('UPDATE profiles SET archived=true WHERE id=$1', [input.profileId]);
  for (let attempt = 0; attempt < 5; attempt++) {
    const outcome = await runWalletRefund(http.pool, refundId);
    expect(outcome).toBe(attempt === 4 ? 'exhausted' : 'failed');
    if (attempt < 4)
      await http.pool.query(
        'UPDATE refund_retry_jobs SET next_attempt_at=NOW() WHERE refund_id=$1',
        [refundId]
      );
  }
  const pending = (
    await http.pool.query(
      'SELECT status,completed_refund_amount FROM refund_obligations WHERE refund_id=$1',
      [refundId]
    )
  ).rows[0];
  expect(pending).toMatchObject({ status: 'failed', completed_refund_amount: '0' });
  await http.pool.query('UPDATE profiles SET archived=false WHERE id=$1', [input.profileId]);
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-finance')"
  );
  const queueResponse = await fetch(`${http.base}/api/admin/wallet-refunds/contract-obligations`, {
    headers: staffHeaders,
  });
  expect(queueResponse.status, http.logs()).toBe(200);
  const queue = (await queueResponse.json()) as {
    obligations: Array<{ id: string; orderId: string; exhausted: boolean }>;
  };
  expect(queue.obligations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: refundId, orderId: order.orderId, exhausted: true }),
    ])
  );
  const reviewResponse = await fetch(
    `${http.base}/api/admin/wallet-refunds/${refundId}/process/review`,
    {
      method: 'POST',
      headers: staffHeaders,
      body: '{}',
    }
  );
  expect(reviewResponse.status, http.logs()).toBe(200);
  const review = (await reviewResponse.json()) as { hash: string };
  const retried = await fetch(`${http.base}/api/admin/wallet-refunds/${refundId}/process`, {
    method: 'POST',
    headers: staffHeaders,
    body: JSON.stringify({ expectedReviewHash: review.hash }),
  });
  expect(retried.status, http.logs()).toBe(200);
  expect(await retried.json()).toMatchObject({ state: 'Completed' });
  const final = (
    await http.pool.query(
      'SELECT status,completed_refund_amount FROM refund_obligations WHERE refund_id=$1',
      [refundId]
    )
  ).rows[0];
  expect(final).toMatchObject({ status: 'completed', completed_refund_amount: '500000' });
  expect(
    (
      await http.pool.query('SELECT posted_balance FROM wallets WHERE profile_id=$1', [
        input.profileId,
      ])
    ).rows[0].posted_balance
  ).toBe('500000');
});

it.each([false, true])(
  'rolls back every cancellation notification sink and recovers one native command (paid=%s)',
  async (paid) => {
    const order = await submittedOrder();
    if (paid) {
      await http.pool.query(
        "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
        [order.invoiceId]
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
      );
    }
    const versionId = (
      await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
        order.contractId,
      ])
    ).rows[0].current_version_id;
    const reason = 'Delivery is no longer needed';
    const review = await cancellationReview(order.orderId, reason);
    const command = {
      idempotencyKey: randomUUID(),
      expectedVersionId: versionId,
      expectedReviewHash: review.hash,
      reason,
    };
    const cancel = () => post(`orders/${order.orderId}/cancel`, command);
    await expectOrderStatusRollback(http.pool, cancel);
    const response = await cancel();
    expect(response.status, http.logs()).toBe(200);
    const result = (await response.json()) as { refundId: string | null; status: string };
    expect(result).toMatchObject({
      status: 'cancelled',
      refundId: paid ? expect.any(String) : null,
    });
    const delivery = await expectCancelledOrderNotification(
      http.pool,
      order.orderId,
      String(input.profileId),
      command.idempotencyKey
    );
    const beforeReplay = await orderDeliverySnapshot(http.pool, delivery.outboxId);
    expect((await cancel()).status, http.logs()).toBe(200);
    expect(await orderDeliverySnapshot(http.pool, delivery.outboxId)).toEqual(beforeReplay);
    expect(
      (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
        .state
    ).toBe('Rejected');
    expect(
      (await http.pool.query('SELECT paid_amount FROM invoices WHERE id=$1', [order.invoiceId]))
        .rows[0].paid_amount
    ).toBe(paid ? '500000' : '0');
    expect(
      (
        await http.pool.query(
          'SELECT count(*)::int AS count FROM refund_obligations WHERE order_id=$1',
          [order.orderId]
        )
      ).rows[0].count
    ).toBe(paid ? 1 : 0);
  }
);

it('funds the linked invoice and activates only after customer acceptance', async () => {
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id as string;
  await http.pool.query(
    `INSERT INTO wallets(profile_id,posted_balance,reserved_balance)
     VALUES($1,1500000,0) ON CONFLICT (profile_id)
     DO UPDATE SET posted_balance=1500000,reserved_balance=0`,
    [input.profileId]
  );
  const approved = await staffPost(order.orderId, 'approve', {
    idempotencyKey: randomUUID(),
    expectedVersionId: versionId,
  });
  expect(approved.status, http.logs()).toBe(200);
  const invoiceDetails = await fetch(`${http.base}/api/invoices/${order.invoiceId}`, { headers });
  expect(invoiceDetails.status, http.logs()).toBe(200);
  expect(await invoiceDetails.json()).toMatchObject({ electricityOrderId: order.orderId });
  expect((await activateReadyContracts(http.pool)).activated).toBe(0);
  await http.pool.query(
    "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
  );
  const paymentPath = `${http.base}/api/invoices/${order.invoiceId}/wallet-payment`;
  const walletReviewResponse = await fetch(paymentPath, { headers });
  expect(walletReviewResponse.status, http.logs()).toBe(200);
  const walletReview = (await walletReviewResponse.json()) as { review: { hash: string } };
  const payment = await fetch(paymentPath, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      expectedRemainingAmount: '1000000',
      expectedReviewHash: walletReview.review.hash,
    }),
  });
  expect(payment.status, http.logs()).toBe(200);
  expect((await activateReadyContracts(http.pool)).activated).toBe(0);
  const acceptanceReview = await fetch(
    `${http.base}/api/contracts/${order.contractId}/acceptance-review?versionId=${versionId}`,
    { headers }
  );
  expect(acceptanceReview.status, http.logs()).toBe(200);
  const acceptance = (await acceptanceReview.json()) as { hash: string };
  const accepted = await fetch(`${http.base}/api/contracts/${order.contractId}/accept`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      idempotencyKey: randomUUID(),
      expectedVersionId: versionId,
      expectedReviewHash: acceptance.hash,
    }),
  });
  expect(accepted.status, http.logs()).toBe(200);
  const beforeActivation = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
    headers,
  });
  expect(await beforeActivation.json()).toMatchObject({
    electricityStatus: 'approved',
    financialStatus: 'paid',
    nextAction: 'await_activation',
    paidIrR: '1000000',
  });
  expect((await activateReadyContracts(http.pool)).activated).toBe(1);
  const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
    headers,
  });
  expect(await detail.json()).toMatchObject({
    electricityStatus: 'active',
    financialStatus: 'paid',
    contractState: 'Active',
    timeline: expect.arrayContaining([expect.objectContaining({ event: 'contract.activated' })]),
  });
  const parent = (await http.pool.query('SELECT status FROM orders WHERE id=$1', [order.orderId]))
    .rows[0];
  expect(parent.status).toBe('CONFIRMED');
});

it.each([
  'reject',
  'approve_future',
  'approve_current',
  'expire_pending',
  'expire_unsigned',
  'expire_unpaid',
  'expire_review',
] as const)(
  'accepts one bounded future increase request and lets staff %s it with an audit trail',
  async (decision) => {
    if (decision === 'approve_current') {
      input.period = 'current_week';
      await refreshQuote();
    }
    const order = await submittedOrder();
    const versionId = (
      await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
        order.contractId,
      ])
    ).rows[0].current_version_id as string;
    await http.pool.query(
      `INSERT INTO wallets(profile_id,posted_balance,reserved_balance)
    VALUES($1,1500000,0) ON CONFLICT(profile_id) DO UPDATE SET posted_balance=1500000,reserved_balance=0`,
      [input.profileId]
    );
    expect(
      (
        await staffPost(order.orderId, 'approve', {
          idempotencyKey: randomUUID(),
          expectedVersionId: versionId,
        })
      ).status,
      http.logs()
    ).toBe(200);
    await http.pool.query(
      "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
    );
    const walletPath = `${http.base}/api/invoices/${order.invoiceId}/wallet-payment`;
    const walletReview = await fetch(walletPath, { headers });
    expect(walletReview.status, http.logs()).toBe(200);
    const walletHash = ((await walletReview.json()) as { review: { hash: string } }).review.hash;
    const payment = await fetch(walletPath, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        expectedRemainingAmount: '1000000',
        expectedReviewHash: walletHash,
      }),
    });
    expect(payment.status, http.logs()).toBe(200);
    const acceptanceReview = await fetch(
      `${http.base}/api/contracts/${order.contractId}/acceptance-review?versionId=${versionId}`,
      { headers }
    );
    expect(acceptanceReview.status, http.logs()).toBe(200);
    const acceptanceHash = ((await acceptanceReview.json()) as { hash: string }).hash;
    expect(
      (
        await fetch(`${http.base}/api/contracts/${order.contractId}/accept`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            idempotencyKey: randomUUID(),
            expectedVersionId: versionId,
            expectedReviewHash: acceptanceHash,
          }),
        })
      ).status,
      http.logs()
    ).toBe(200);
    expect((await activateReadyContracts(http.pool)).activated).toBe(1);

    const path = `${http.base}/api/electricity/contracts/${order.contractId}/increase`;
    const initial = await fetch(path, { headers });
    expect(initial.status, http.logs()).toBe(200);
    expect(await initial.json()).toMatchObject({
      canRequest: false,
      maxPercentage: 0,
      request: null,
    });
    await http.pool.query(
      `INSERT INTO app_config(key,value,version)
    VALUES('electricity.contract_limits',$1::jsonb,1)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,version=app_config.version+1`,
      [
        JSON.stringify({
          max_quantity_increase_percent: 20,
          max_contract_duration_months: 24,
          lead_time_days: 0,
        }),
      ]
    );
    expect(await (await fetch(path, { headers })).json()).toMatchObject({
      canRequest: true,
      maxPercentage: 20,
    });
    const request = {
      requestedKwh: '12',
      expectedVersionId: versionId,
      idempotencyKey: randomUUID(),
    };
    const increaseSnapshot = async () => ({
      core: await correctionSnapshot(order.orderId, order.contractId),
      requests: (
        await http.pool.query(
          'SELECT to_jsonb(r) AS row FROM electricity_quantity_increase_requests r WHERE contract_id=$1 ORDER BY id',
          [order.contractId]
        )
      ).rows,
      audits: (await http.pool.query('SELECT to_jsonb(a) AS row FROM audit_log a ORDER BY id'))
        .rows,
    });
    const withMismatchedProfile = async (requestId: string, check: () => Promise<void>) => {
      const { id } = (
        await http.pool.query<{ id: string }>(
          "INSERT INTO profiles(user_id,status) VALUES('buyer','ACTIVE') RETURNING id"
        )
      ).rows[0]!;
      await http.pool.query(
        'UPDATE electricity_quantity_increase_requests SET profile_id=$2 WHERE id=$1',
        [requestId, id]
      );
      try {
        await check();
      } finally {
        await http.pool.query(
          'UPDATE electricity_quantity_increase_requests SET profile_id=$2 WHERE id=$1',
          [requestId, input.profileId]
        );
      }
    };
    const invalidNoWrite = async (
      endpoint: string,
      body: unknown,
      fields?: string[],
      requestHeaders = headers,
      status = 400,
      error = fields ? 'VALIDATION:INPUT:INVALID' : 'VALIDATION:INPUT_INVALID'
    ) => {
      const before = await increaseSnapshot();
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(body),
      });
      expect(response.status, http.logs()).toBe(status);
      const failure = await response.json();
      expect(failure).toHaveProperty('error.code', error);
      expect(failure).toHaveProperty(
        'error.correlationId',
        expect.stringMatching(/^[0-9a-f-]{36}$/i)
      );
      expect(JSON.stringify(failure)).not.toContain('PRIVATE');
      if (fields) expect(failure).toHaveProperty('error.fields', fields);
      else expect(failure).not.toHaveProperty('error.fields');
      expect(await increaseSnapshot()).toEqual(before);
    };
    if (decision === 'reject') {
      await invalidNoWrite(path, { ...request, requestedKwh: 'PRIVATE' }, ['requestedKwh']);
      await invalidNoWrite(path, {
        ...request,
        requestedKwh: 'PRIVATE',
        expectedVersionId: 'PRIVATE',
      });
      await http.pool.query("UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='buyer'");
      await invalidNoWrite(
        path,
        { ...request, requestedKwh: 'PRIVATE' },
        undefined,
        headers,
        403,
        'AUTHZ:STEP_UP_REQUIRED'
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=clock_timestamp() WHERE user_id='buyer'"
      );
    }
    const overLimit = await fetch(path, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...request, requestedKwh: '13' }),
    });
    expect(overLimit.status, http.logs()).toBe(409);
    const submitted = await fetch(path, { method: 'POST', headers, body: JSON.stringify(request) });
    expect(submitted.status, http.logs()).toBe(201);
    const result = (await submitted.json()) as { requestId: string; periodEnd: string };
    await expectCoreAudit(http.pool, 'electricity.increase_requested', result.requestId, {
      entity: 'electricity_quantity_increase_request',
      fromState: null,
      toState: 'pending',
      reason: null,
      actor: 'buyer',
      context: 'customer',
    });

    if (decision === 'reject') {
      const staffPath = `${http.base}/api/staff/electricity/increase-requests/${result.requestId}`;
      await withMismatchedProfile(result.requestId, async () => {
        const read = await fetch(path, { headers });
        expect(read.status, http.logs()).toBe(200);
        expect(await read.json()).toMatchObject({ request: null, canRequest: false });
        const review = await fetch(`${staffPath}/reject/review`, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify({ reason: 'Check request scope' }),
        });
        expect(review.status, http.logs()).toBe(404);
      });
      const command = { idempotencyKey: randomUUID(), expectedReviewHash: 'a'.repeat(64) };
      await invalidNoWrite(
        `${staffPath}/approve/review`,
        { effectiveFrom: 'PRIVATE', reason: 'Capacity reviewed' },
        ['effectiveFrom'],
        staffHeaders
      );
      await invalidNoWrite(
        `${staffPath}/approve`,
        { ...command, effectiveFrom: 'PRIVATE', reason: 'Capacity reviewed' },
        ['effectiveFrom'],
        staffHeaders
      );
      await invalidNoWrite(
        `${staffPath}/reject/review`,
        { reason: 'PRIVATE'.repeat(143) },
        ['reason'],
        staffHeaders
      );
      await invalidNoWrite(
        `${staffPath}/reject`,
        { ...command, reason: ' ' },
        ['reason'],
        staffHeaders
      );
      await invalidNoWrite(
        `${staffPath}/reject`,
        { ...command, reason: ' ', expectedReviewHash: 'PRIVATE' },
        undefined,
        staffHeaders
      );
      await http.pool.query(
        "DELETE FROM user_roles WHERE user_id='reviewer' AND role_id='role-legal-contracts'"
      );
      await invalidNoWrite(
        `${staffPath}/reject/review`,
        { reason: ' ' },
        undefined,
        staffHeaders,
        403,
        'AUTHZ:FORBIDDEN'
      );
      await http.pool.query(
        "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='reviewer'"
      );
      await invalidNoWrite(
        `${staffPath}/approve`,
        { ...command, effectiveFrom: 'PRIVATE', reason: 'Capacity reviewed' },
        undefined,
        staffHeaders,
        403,
        'AUTHZ:STEP_UP_REQUIRED'
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=clock_timestamp() WHERE user_id='reviewer'"
      );
    }
    expect(
      (await fetch(path, { method: 'POST', headers, body: JSON.stringify(request) })).status,
      http.logs()
    ).toBe(201);
    expect(
      (
        await http.pool.query(
          'SELECT count(*)::int AS count FROM electricity_quantity_increase_requests WHERE contract_id=$1',
          [order.contractId]
        )
      ).rows[0].count
    ).toBe(1);
    const staffQueue = await fetch(`${http.base}/api/staff/electricity/increase-requests`, {
      headers: staffHeaders,
    });
    expect(staffQueue.status, http.logs()).toBe(200);
    expect(
      (await fetch(`${http.base}/api/staff/electricity/increase-requests`, { headers })).status
    ).toBe(403);
    expect((await fetch(path, { headers: staffHeaders })).status).toBe(403);
    expect((await staffQueue.json()) as { requests: Array<{ requestId: string }> }).toMatchObject({
      requests: [expect.objectContaining({ requestId: result.requestId })],
    });
    const staffRecordUrl = `${http.base}/api/staff/electricity/increase-requests/${result.requestId}`;
    const staffRecord = await fetch(staffRecordUrl, { headers: staffHeaders });
    expect(staffRecord.status, http.logs()).toBe(200);
    expect(await staffRecord.json()).toMatchObject({
      requestId: result.requestId,
      contractId: order.contractId,
      status: 'pending',
      canReview: true,
    });
    expect((await fetch(staffRecordUrl, { headers })).status).toBe(403);
    if (decision === 'expire_pending') {
      const disposition = await http.pool.query<{ disposition: string }>(
        'SELECT expire_electricity_increase($1,$2) AS disposition',
        [result.requestId, new Date(new Date(result.periodEnd).getTime() + 60_000)]
      );
      expect(disposition.rows[0]?.disposition).toBe('unsigned');
      await expectSystemIncreaseAudit('electricity.increase_expired', result.requestId, {
        entity: 'electricity_quantity_increase_request',
        fromState: 'pending',
        toState: 'expired',
        reason: 'Electricity increase delivery period ended',
        context: null,
      });

      expect(await (await fetch(path, { headers })).json()).toMatchObject({
        request: { status: 'expired', adjustmentInvoiceId: null },
      });
      expect(
        await (
          await fetch(`${http.base}/api/staff/electricity/increase-requests?status=expired`, {
            headers: staffHeaders,
          })
        ).json()
      ).toMatchObject({ requests: [expect.objectContaining({ requestId: result.requestId })] });
      return;
    }
    if (decision !== 'reject') {
      const approvePath = `${http.base}/api/staff/electricity/increase-requests/${result.requestId}/approve`;
      for (const input of [{}, { reason: ' ' }, { reason: 'x'.repeat(1001) }]) {
        await invalidNoWrite(`${approvePath}/review`, input, ['reason'], staffHeaders);
        await invalidNoWrite(
          approvePath,
          {
            ...input,
            idempotencyKey: randomUUID(),
            expectedReviewHash: 'a'.repeat(64),
          },
          ['reason'],
          staffHeaders
        );
      }
      const preview = await fetch(`${approvePath}/review`, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({ reason: '  Capacity reviewed  ' }),
      });
      expect(preview.status, http.logs()).toBe(200);
      const approvalReview = (await preview.json()) as {
        hash: string;
        data: { effectiveFrom: string; outcome: string; originalInvoiceState: string };
      };
      expect(approvalReview.data).toMatchObject({
        reason: 'Capacity reviewed',
        outcome: 'publish_amendment_for_customer_signature',
        originalInvoiceState: 'Paid',
      });
      const approval = {
        idempotencyKey: randomUUID(),
        effectiveFrom: approvalReview.data.effectiveFrom,
        reason: 'Capacity reviewed',
        expectedReviewHash: approvalReview.hash,
      };
      const beforeReasonMismatch = await increaseSnapshot();
      expect(
        (
          await fetch(approvePath, {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({ ...approval, reason: 'Changed rationale' }),
          })
        ).status
      ).toBe(409);
      expect(await increaseSnapshot()).toEqual(beforeReasonMismatch);
      expect(
        (
          await fetch(approvePath, {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({
              ...approval,
              idempotencyKey: randomUUID(),
              expectedReviewHash: '0'.repeat(64),
            }),
          })
        ).status
      ).toBe(409);
      if (decision === 'approve_future') {
        await http.pool.query(
          `UPDATE app_config SET value=jsonb_set(value,'{max_quantity_increase_percent}','25'::jsonb),version=version+1
           WHERE key='electricity.contract_limits'`
        );
        expect(
          (
            await fetch(approvePath, {
              method: 'POST',
              headers: staffHeaders,
              body: JSON.stringify({ ...approval, idempotencyKey: randomUUID() }),
            })
          ).status
        ).toBe(409);
        await http.pool.query(
          `UPDATE app_config SET value=jsonb_set(value,'{max_quantity_increase_percent}','20'::jsonb),version=version+1
           WHERE key='electricity.contract_limits'`
        );
      }
      const approved = await fetch(approvePath, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(approval),
      });
      expect(approved.status, http.logs()).toBe(201);
      const amendment = (await approved.json()) as {
        amendmentSha256: string;
        amendmentDocument: Record<string, string>;
        status: string;
      };
      expect(amendment).toMatchObject({
        reviewReason: 'Capacity reviewed',
        status: 'awaiting_signature',
        amendmentSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        amendmentDocument: {
          approvalReason: 'Capacity reviewed',
          originalKwh: '10',
          requestedKwh: '12',
          incrementalKwh: '2',
          contractId: order.contractId,
        },
      });
      const approvalAudit = (
        await http.pool.query<{
          metadata: { reviewHash: string; financialReview: { hash: string } };
        }>(
          `SELECT metadata::jsonb AS metadata FROM audit_log
           WHERE event='electricity.increase_approved' AND metadata::jsonb->>'requestId'=$1
           ORDER BY created_at DESC LIMIT 1`,
          [result.requestId]
        )
      ).rows[0];
      expect(approvalAudit?.metadata.reviewHash).toBe(approvalReview.hash);
      expect(approvalAudit?.metadata.financialReview.hash).toBe(approvalReview.hash);
      await expectCoreAudit(http.pool, 'electricity.increase_approved', result.requestId, {
        entity: 'electricity_quantity_increase_request',
        fromState: 'pending',
        toState: 'awaiting_signature',
        reason: 'Capacity reviewed',
        actor: 'reviewer',
        context: 'staff',
      });

      const canonicalDocument = JSON.stringify(
        Object.fromEntries(
          Object.entries(amendment.amendmentDocument).sort(([left], [right]) =>
            left.localeCompare(right)
          )
        )
      );
      expect(createHash('sha256').update(canonicalDocument).digest('hex')).toBe(
        amendment.amendmentSha256
      );
      expect(await (await fetch(path, { headers })).json()).toMatchObject({
        canRequest: false,
        request: { status: 'awaiting_signature', amendmentSha256: amendment.amendmentSha256 },
      });
      expect(
        (
          await fetch(approvePath, {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify(approval),
          })
        ).status
      ).toBe(201);
      expect(
        (
          await fetch(approvePath, {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({ ...approval, idempotencyKey: randomUUID() }),
          })
        ).status
      ).toBe(409);
      await expect(
        http.pool.query(
          "UPDATE electricity_quantity_increase_requests SET amendment_sha256=repeat('0',64) WHERE id=$1",
          [result.requestId]
        )
      ).rejects.toMatchObject({ code: '23514' });
      const expiredAt = new Date(
        new Date(amendment.amendmentDocument.periodEnd!).getTime() + 60_000
      );
      if (decision === 'expire_unsigned') {
        const disposition = await http.pool.query<{ disposition: string }>(
          'SELECT expire_electricity_increase($1,$2) AS disposition',
          [result.requestId, expiredAt]
        );
        expect(disposition.rows[0]?.disposition).toBe('unsigned');
        await expectSystemIncreaseAudit('electricity.increase_expired', result.requestId, {
          entity: 'electricity_quantity_increase_request',
          fromState: 'awaiting_signature',
          toState: 'expired',
          reason: 'Electricity increase delivery period ended',
          context: null,
        });

        expect(await (await fetch(path, { headers })).json()).toMatchObject({
          request: { status: 'expired', amendmentSha256: amendment.amendmentSha256 },
        });
        return;
      }
      const review = (await (await fetch(path, { headers })).json()) as {
        quote: { adjustmentIrR: string; eligibleFrom: string };
        review: {
          hash: string;
          data: {
            contractId: string;
            originalInvoiceId: string;
            adjustmentIrR: string;
            requestedKwh: string;
          };
        };
      };
      if (decision === 'approve_future') expect(review.quote.adjustmentIrR).toBe('200000');
      else expect(BigInt(review.quote.adjustmentIrR)).toBeGreaterThan(0n);
      expect(review.review).toMatchObject({
        hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        data: {
          contractId: order.contractId,
          originalInvoiceId: order.invoiceId,
          adjustmentIrR: review.quote.adjustmentIrR,
          requestedKwh: '12',
        },
      });
      const signature = {
        expectedAmendmentSha256: amendment.amendmentSha256,
        expectedAdjustmentIrR: review.quote.adjustmentIrR,
        expectedReviewHash: review.review.hash,
        idempotencyKey: randomUUID(),
      };
      const signPath = `${path}/sign`;
      expect(
        (
          await fetch(signPath, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ...signature,
              expectedAmendmentSha256: '0'.repeat(64),
            }),
          })
        ).status
      ).toBe(409);
      expect(
        (
          await fetch(signPath, {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...signature, expectedAdjustmentIrR: '1' }),
          })
        ).status
      ).toBe(409);
      expect(
        (
          await fetch(signPath, {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...signature, expectedReviewHash: '0'.repeat(64) }),
          })
        ).status
      ).toBe(409);
      const signed = await fetch(signPath, {
        method: 'POST',
        headers,
        body: JSON.stringify(signature),
      });
      expect(signed.status, http.logs()).toBe(201);

      await expectCoreAudit(http.pool, 'electricity.increase_signed', result.requestId, {
        entity: 'electricity_quantity_increase_request',
        fromState: 'awaiting_signature',
        toState: 'awaiting_payment',
        reason: null,
        actor: 'buyer',
        context: 'customer',
      });
      const signedRequest = (await signed.json()) as {
        status: string;
        adjustmentInvoiceId: string;
        adjustmentAmount: string;
        signatureEvidence: unknown;
      };
      expect(signedRequest).toMatchObject({
        status: 'awaiting_payment',
        adjustmentAmount: review.quote.adjustmentIrR,
        adjustmentInvoiceId: expect.any(String),
      });
      expect(signedRequest.signatureEvidence).toEqual({
        schemaVersion: 1,
        amendmentSha256: amendment.amendmentSha256,
        signedBy: 'buyer',
        signedAt: expect.any(String),
        adjustmentIrR: review.quote.adjustmentIrR,
        receiptId: result.requestId,
      });
      const evidence = (
        await http.pool.query(
          'SELECT signature_evidence,pricing_snapshot,signed_at FROM electricity_quantity_increase_requests WHERE id=$1',
          [result.requestId]
        )
      ).rows[0];
      expect(evidence).toMatchObject({
        signature_evidence: {
          signedBy: 'buyer',
          amendmentSha256: amendment.amendmentSha256,
          adjustmentIrR: review.quote.adjustmentIrR,
        },
        pricing_snapshot: {
          originalInvoiceId: order.invoiceId,
          adjustmentIrR: review.quote.adjustmentIrR,
          financialReview: review.review,
        },
        signed_at: expect.any(Date),
      });
      expect(
        (
          await fetch(signPath, {
            method: 'POST',
            headers,
            body: JSON.stringify(signature),
          })
        ).status
      ).toBe(201);
      expect(
        (
          await fetch(signPath, {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...signature, idempotencyKey: randomUUID() }),
          })
        ).status
      ).toBe(409);
      const adjustment = (
        await http.pool.query(
          'SELECT state,total_amount,adjustment_for_invoice_id FROM invoices WHERE id=$1',
          [signedRequest.adjustmentInvoiceId]
        )
      ).rows[0];
      expect(adjustment).toMatchObject({
        state: 'Unpaid',
        total_amount: review.quote.adjustmentIrR,
        adjustment_for_invoice_id: order.invoiceId,
      });
      await expect(
        http.pool.query(
          "UPDATE electricity_quantity_increase_requests SET status='effective',effective_at=now() WHERE id=$1",
          [result.requestId]
        )
      ).rejects.toMatchObject({ code: '23514' });
      expect(
        (
          (await (
            await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
          ).json()) as { effectiveTotalKwh: string }
        ).effectiveTotalKwh
      ).toBe('10');
      if (decision === 'expire_unpaid') {
        await withMismatchedProfile(result.requestId, async () => {
          const before = await increaseSnapshot();
          const excluded = await http.pool.query<{ disposition: string }>(
            'SELECT expire_electricity_increase($1,$2) AS disposition',
            [result.requestId, expiredAt]
          );
          expect(excluded.rows[0]?.disposition).toBe('skipped');
          expect((await expireDueElectricityIncreases(http.pool, 1)).scopeMismatch).toBe(true);
          await expect(
            http.pool.query(
              "UPDATE invoices SET state='Paid',paid_amount=total_amount WHERE id=$1",
              [signedRequest.adjustmentInvoiceId]
            )
          ).rejects.toMatchObject({
            code: '23514',
            message: 'Electricity increase invoice scope requires reconciliation',
          });
          expect(await increaseSnapshot()).toEqual(before);
        });
        expect((await expireDueElectricityIncreases(http.pool, 1)).scopeMismatch).toBe(false);
        const disposition = await http.pool.query<{ disposition: string }>(
          'SELECT expire_electricity_increase($1,$2) AS disposition',
          [result.requestId, expiredAt]
        );
        expect(disposition.rows[0]?.disposition).toBe('invoice_cancelled');
        await expectSystemIncreaseAudit('electricity.increase_expired', result.requestId, {
          entity: 'electricity_quantity_increase_request',
          fromState: 'awaiting_payment',
          toState: 'expired',
          reason: 'Electricity increase delivery period ended',
          context: null,
        });

        await expectSystemIncreaseAudit('invoice.cancel', signedRequest.adjustmentInvoiceId, {
          entity: 'invoice',
          fromState: 'Unpaid',
          toState: 'Cancelled',
          reason: 'Electricity increase delivery period ended',
          context: null,
        });

        expect(await (await fetch(path, { headers })).json()).toMatchObject({
          request: {
            status: 'expired',
            adjustmentInvoiceState: 'Cancelled',
            financialFollowUp: false,
          },
        });
        expect(
          (
            await http.pool.query('SELECT state FROM invoices WHERE id=$1', [
              signedRequest.adjustmentInvoiceId,
            ])
          ).rows[0].state
        ).toBe('Cancelled');
        return;
      }
      const adjustmentWalletPath = `${http.base}/api/invoices/${signedRequest.adjustmentInvoiceId}/wallet-payment`;
      const adjustmentReview = await fetch(adjustmentWalletPath, { headers });
      expect(adjustmentReview.status, http.logs()).toBe(200);
      const hash = ((await adjustmentReview.json()) as { review: { hash: string } }).review.hash;
      const adjustmentPayment = await fetch(adjustmentWalletPath, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          idempotencyKey: randomUUID(),
          expectedRemainingAmount: review.quote.adjustmentIrR,
          expectedReviewHash: hash,
        }),
      });
      expect(adjustmentPayment.status, http.logs()).toBe(200);
      if (decision === 'expire_review') {
        const disposition = await http.pool.query<{ disposition: string }>(
          'SELECT expire_electricity_increase($1,$2) AS disposition',
          [result.requestId, expiredAt]
        );
        expect(disposition.rows[0]?.disposition).toBe('finance_review');
        await expectSystemIncreaseAudit('electricity.increase_expired', result.requestId, {
          entity: 'electricity_quantity_increase_request',
          fromState: 'awaiting_payment',
          toState: 'expired',
          reason: 'Electricity increase delivery period ended',
          context: null,
        });

        expect(await (await fetch(path, { headers })).json()).toMatchObject({
          request: { status: 'expired', adjustmentInvoiceState: 'Paid', financialFollowUp: true },
        });
        expect(
          await (
            await fetch(`${http.base}/api/staff/electricity/increase-requests?status=expired`, {
              headers: staffHeaders,
            })
          ).json()
        ).toMatchObject({ requests: [expect.objectContaining({ requestId: result.requestId })] });
        expect(
          (
            await http.pool.query('SELECT state FROM invoices WHERE id=$1', [
              signedRequest.adjustmentInvoiceId,
            ])
          ).rows[0].state
        ).toBe('Paid');
        return;
      }
      if (decision === 'approve_future' || decision === 'approve_current') {
        expect(await (await fetch(path, { headers })).json()).toMatchObject({
          request: {
            status: 'awaiting_effective_date',
            adjustmentInvoiceId: signedRequest.adjustmentInvoiceId,
          },
        });
        const earlyActivation = await http.pool.query<{ activated: boolean }>(
          'SELECT finalize_paid_electricity_increase($1,$2) AS activated',
          [result.requestId, new Date(new Date(review.quote.eligibleFrom).getTime() - 1_000)]
        );
        expect(earlyActivation.rows[0]?.activated).toBe(false);
        const dueAt = new Date(new Date(review.quote.eligibleFrom).getTime() + 60_000);
        if (decision === 'approve_future') {
          await withMismatchedProfile(result.requestId, async () => {
            const before = await increaseSnapshot();
            const excluded = await http.pool.query<{ activated: boolean }>(
              'SELECT finalize_paid_electricity_increase($1,$2) AS activated',
              [result.requestId, dueAt]
            );
            expect(excluded.rows[0]?.activated).toBe(false);
            expect(await increaseSnapshot()).toEqual(before);
          });
        }
        const activation = await http.pool.query<{ activated: boolean }>(
          'SELECT finalize_paid_electricity_increase($1,$2) AS activated',
          [result.requestId, dueAt]
        );
        expect(activation.rows[0]?.activated).toBe(true);
      }
      expect(await (await fetch(path, { headers })).json()).toMatchObject({
        request: { status: 'effective', adjustmentInvoiceId: signedRequest.adjustmentInvoiceId },
      });
      expect(
        (
          (await (
            await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers })
          ).json()) as { effectiveTotalKwh: string }
        ).effectiveTotalKwh
      ).toBe('12');
      const events = (
        await http.pool.query(
          "SELECT event FROM audit_log WHERE metadata::jsonb->>'requestId'=$1 ORDER BY created_at",
          [result.requestId]
        )
      ).rows.map((row: { event: string }) => row.event);

      await expectSystemIncreaseAudit('electricity.increase_effective', result.requestId, {
        entity: 'electricity_quantity_increase_request',
        fromState: 'awaiting_payment',
        toState: 'effective',
        reason: null,
        context: null,
      });
      expect(events).toEqual([
        'electricity.increase_requested',
        'electricity.increase_approved',
        'electricity.increase_signed',
        'electricity.increase_effective',
      ]);
      const effectiveNotices = await http.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM in_app_notifications WHERE delivery_key=$1',
        [`electricity-increase-effective:${result.requestId}`]
      );
      expect(effectiveNotices.rows[0]?.count).toBe(1);
      if (decision === 'approve_future') {
        const period = (
          await http.pool.query<{ period_start: Date; period_end: Date }>(
            'SELECT period_start,period_end FROM electricity_orders WHERE id=$1',
            [order.orderId]
          )
        ).rows[0]!;
        const priceStart = new Date(
          (period.period_start.getTime() + period.period_end.getTime()) / 2
        );
        const proposalInput = {
          expectedVersionId: versionId,
          effectiveFrom: priceStart.toISOString(),
          percentageBps: '1000',
          reason: 'Future tariff change',
          contractualBasis: 'Clause 7',
        };
        const expectedReviewHash = (await priceProposalReview(order.contractId, proposalInput))
          .hash;
        const proposal = await fetch(
          `${http.base}/api/staff/electricity/contracts/${order.contractId}/price-adjustments`,
          {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({
              ...proposalInput,
              expectedReviewHash,
              idempotencyKey: randomUUID(),
            }),
          }
        );
        expect(proposal.status, http.logs()).toBe(201);
        expect(await proposal.json()).toMatchObject({
          adjustmentAmountIrR: '60000',
          calculation: {
            quote: {
              components: [
                expect.objectContaining({ source: 'original_invoice', changeIrR: '50000' }),
                expect.objectContaining({ source: 'quantity_increase', changeIrR: '10000' }),
              ],
            },
          },
        });
      }
      return;
    }
    const rejectPath = `${http.base}/api/staff/electricity/increase-requests/${result.requestId}/reject`;
    const rejectReviewResponse = await fetch(`${rejectPath}/review`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ reason: 'Outside approved capacity' }),
    });
    expect(rejectReviewResponse.status, http.logs()).toBe(200);
    const rejectReview = (await rejectReviewResponse.json()) as {
      hash: string;
      data: { outcome: string };
    };
    expect(rejectReview.data.outcome).toBe('reject_without_adjustment');
    const rejectionCommand = {
      idempotencyKey: randomUUID(),
      reason: 'Outside approved capacity',
      expectedReviewHash: rejectReview.hash,
    };
    const rejected = await fetch(rejectPath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify(rejectionCommand),
    });
    expect(rejected.status, http.logs()).toBe(201);
    const rejectedRow = await rejected.json();
    expect(rejectedRow).toMatchObject({
      requestId: result.requestId,
      contractId: order.contractId,
      orderId: order.orderId,
      profileId: input.profileId,
      versionId,
      originalKwh: '10',
      requestedKwh: '12',
      status: 'rejected',
      reviewReason: rejectionCommand.reason,
      reviewedBy: 'reviewer',
      amendmentDocument: null,
      adjustmentInvoiceId: null,
    });
    const beforeRejectionReplay = await increaseSnapshot();
    const replay = await fetch(rejectPath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify(rejectionCommand),
    });
    expect(replay.status, http.logs()).toBe(201);
    expect(await replay.json()).toEqual(rejectedRow);
    expect(await increaseSnapshot()).toEqual(beforeRejectionReplay);
    const rejectionAudit = (
      await http.pool.query<{
        metadata: { reviewHash: string; financialReview: { hash: string } };
      }>(
        `SELECT metadata::jsonb AS metadata FROM audit_log
         WHERE event='electricity.increase_rejected' AND metadata::jsonb->>'requestId'=$1
         ORDER BY created_at DESC LIMIT 1`,
        [result.requestId]
      )
    ).rows[0];
    expect(rejectionAudit?.metadata.reviewHash).toBe(rejectReview.hash);
    expect(rejectionAudit?.metadata.financialReview.hash).toBe(rejectReview.hash);
    await expectCoreAudit(http.pool, 'electricity.increase_rejected', result.requestId, {
      entity: 'electricity_quantity_increase_request',
      fromState: 'pending',
      toState: 'rejected',
      reason: rejectionCommand.reason,
      actor: 'reviewer',
      context: 'staff',
    });

    expect(await (await fetch(path, { headers })).json()).toMatchObject({
      canRequest: false,
      request: { status: 'rejected', reviewReason: 'Outside approved capacity' },
    });
    expect(
      (
        await fetch(path, {
          method: 'POST',
          headers,
          body: JSON.stringify({ ...request, idempotencyKey: randomUUID() }),
        })
      ).status,
      http.logs()
    ).toBe(409);
    const events = (
      await http.pool.query(
        "SELECT event FROM audit_log WHERE metadata::jsonb->>'requestId'=$1 ORDER BY created_at",
        [result.requestId]
      )
    ).rows.map((row: { event: string }) => row.event);
    expect(events).toEqual(['electricity.increase_requested', 'electricity.increase_rejected']);
  }
);

it.each([false, true])(
  'tracks a paid contract cancellation and restore_after_payment=%s',
  async (restoreAfterPayment) => {
    await http.pool.query(
      `INSERT INTO gift_codes(code,discount_type,discount_value,total_limit,restore_after_payment,created_by)
     VALUES ('PAIDCANCEL','fixed_irr',100000,1,$1,'buyer')`,
      [restoreAfterPayment]
    );
    input.giftCode = 'PAIDCANCEL';
    await refreshQuote();
    const order = await submittedOrder();
    const versionId = (
      await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
        order.contractId,
      ])
    ).rows[0].current_version_id as string;
    expect(
      (
        await staffPost(order.orderId, 'approve', {
          idempotencyKey: randomUUID(),
          expectedVersionId: versionId,
        })
      ).status
    ).toBe(200);
    await http.pool.query(
      "UPDATE invoices SET paid_amount=500000,state='PartiallyFunded' WHERE id=$1",
      [order.invoiceId]
    );
    const previewResponse = await fetch(
      `${http.base}/api/admin/contracts/${order.contractId}/cancellation-preview`,
      { headers: staffHeaders }
    );
    expect(previewResponse.status, http.logs()).toBe(200);
    const preview = (await previewResponse.json()) as { fingerprint: string };
    const prepared = await fetch(
      `${http.base}/api/admin/contracts/${order.contractId}/cancellations`,
      {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({
          expectedVersionId: versionId,
          expectedFingerprint: preview.fingerprint,
          reason: 'Delivery stopped',
          refundDecision: { mode: 'full_wallet' },
          idempotencyKey: randomUUID(),
        }),
      }
    );
    expect(prepared.status, http.logs()).toBe(201);
    const intent = (await prepared.json()) as { id: string };
    const approvedNotices = await expectElectricityStatusDeliveries(
      http.pool,
      order.orderId,
      'buyer',
      ['approved']
    );
    const commandKey = randomUUID();
    const execute = () =>
      fetch(`${http.base}/api/admin/contracts/${order.contractId}/cancellations/execute`, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({ intentId: intent.id, idempotencyKey: commandKey }),
      });
    await expectElectricityStatusRollback(http.pool, order.orderId, 'cancelled', execute, true, {
      raise: 500,
      suppress: 409,
    });
    const executed = await execute();
    expect(executed.status, http.logs()).toBe(201);
    await expectElectricityStatusDeliveries(
      http.pool,
      order.orderId,
      'buyer',
      ['approved', 'cancelled'],
      [
        approvedNotices[0].idempotency_key,
        `order.status_changed:electricity:${order.orderId}:contract_cancelled:${versionId}:buyer`,
      ]
    );
    const deliveries = await electricityDeliverySnapshot(http.pool, order.orderId);
    expect((await execute()).status, http.logs()).toBe(201);
    expect(await electricityDeliverySnapshot(http.pool, order.orderId)).toEqual(deliveries);
    const redemption = (
      await http.pool.query<{ status: string; restored_at: Date | null }>(
        'SELECT status,restored_at FROM gift_code_redemptions WHERE order_id=$1',
        [order.orderId]
      )
    ).rows[0]!;
    expect(redemption.status).toBe(restoreAfterPayment ? 'released' : 'consumed');
    expect(redemption.restored_at === null).toBe(!restoreAfterPayment);
    const detailResponse = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
      headers,
    });
    expect(await detailResponse.json()).toMatchObject({
      electricityStatus: 'cancelled',
      financialStatus: 'refund_pending',
      nextAction: 'await_refund',
      timeline: expect.arrayContaining([expect.objectContaining({ event: 'contract.cancelled' })]),
    });
    expect(
      (await http.pool.query('SELECT status FROM orders WHERE id=$1', [order.orderId])).rows[0]
        .status
    ).toBe('CANCELLED');
    const refund = (
      await http.pool.query(
        'SELECT refund_id FROM contract_refund_obligations WHERE contract_id=$1',
        [order.contractId]
      )
    ).rows[0];
    expect(await runWalletRefund(http.pool, refund.refund_id)).toBe('completed');
    const finished = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, {
      headers,
    });
    expect(await finished.json()).toMatchObject({
      electricityStatus: 'cancelled',
      financialStatus: 'refunded',
      financiallyClosed: true,
    });
    const notices = (
      await http.pool.query(
        'SELECT localized_content,link_route,recipient_user_id,created_at FROM in_app_notifications WHERE delivery_key=$1',
        [`refund:${refund.refund_id}:Completed`]
      )
    ).rows;
    expect(notices).toHaveLength(1);
    const notice = notices[0];
    expect(notice).toMatchObject({
      recipient_user_id: 'buyer',
      link_route: `/electricity/orders/${order.orderId}`,
    });
    expect(notice.localized_content.en.body).toContain('500,000 IRR');
    expect(notice.localized_content.en.body).toContain('Delivery stopped');
    expect(notice.localized_content.en.body).toContain(
      "Automatic refund after reviewer's decision, posted "
    );
    expect(notice.localized_content.fa.body).toContain('۵۰۰٬۰۰۰ ریال');
    expect(notice.localized_content.fa.body).toContain('Delivery stopped');
    expect(notice.localized_content.fa.body).toContain('بازپرداخت خودکار پس از تصمیم reviewer در ');
    expect(Number.isFinite(new Date(notice.created_at).getTime())).toBe(true);
    expect(await runWalletRefund(http.pool, refund.refund_id)).toBe('deferred');
    expect(
      (
        await http.pool.query('SELECT id FROM in_app_notifications WHERE delivery_key=$1', [
          `refund:${refund.refund_id}:Completed`,
        ])
      ).rows
    ).toHaveLength(1);
  }
);

it('previews and atomically submits an order, contract, lines and payable invoice once', async () => {
  await http.pool.query('UPDATE profiles SET title=$2 WHERE id=$1', [
    input.profileId,
    'Customer Company',
  ]);
  const preview = await post('preview/simple', {
    profileId: input.profileId,
    period: input.period,
    totalKwh: input.totalKwh,
  });
  expect(preview.status, http.logs()).toBe(200);
  const quote = (await preview.json()) as Record<string, unknown>;
  expect(quote).toMatchObject({
    totalKwh: '10',
    subtotalIrR: '1000000',
    totalIrR: '1000000',
    lines: [{ totalIrR: '1000000' }],
  });
  await expectSubmissionNotificationRollback(http.pool, () => post('orders/simple', input));
  const first = await post('orders/simple', input);
  expect(first.status, http.logs()).toBe(201);
  const result = (await first.json()) as {
    orderId: string;
    contractId: string;
    invoiceId: string;
    totalIrR: string;
  };
  expect(result.totalIrR).toBe('1000000');
  const detail = await fetch(`${http.base}/api/electricity/orders/${result.orderId}`, { headers });
  expect(detail.status, http.logs()).toBe(200);
  expect(await detail.json()).toMatchObject({
    orderId: result.orderId,
    profileName: 'Customer Company',
    mode: 'simple',
    submittedAt: expect.any(String),
    postalCode: '1234567890',
    contractId: result.contractId,
    invoiceId: result.invoiceId,
    totalIrR: '1000000',
    electricityStatus: 'awaiting_staff_review',
    financialStatus: 'unpaid',
    nextAction: 'await_review',
  });
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash) VALUES('other-buyer','other@electricity.test','test-only')"
  );
  const otherSession = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline) VALUES($1,'other-buyer',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')",
    [otherSession, randomUUID(), randomUUID()]
  );
  expect(
    (
      await fetch(`${http.base}/api/electricity/orders/${result.orderId}`, {
        headers: { Cookie: `barghsa_session=${otherSession}` },
      })
    ).status
  ).toBe(404);
  const repeat = await post('orders/simple', input);
  expect(repeat.status, http.logs()).toBe(201);
  expect(await repeat.json()).toEqual(result);
  await expectOrderSubmitted(http.pool, {
    service: 'electricity',
    id: result.orderId,
    profileId: String(input.profileId),
    owner: 'buyer',
    table: 'electricity_orders',
    route: '/electricity/orders',
  });
  await expectSubmissionAudit(http.pool, {
    event: 'order_created',
    actor: 'buyer',
    entity: 'electricity_order',
    id: result.orderId,
    state: 'awaiting_staff_review',
  });
  const altered = await post('orders/simple', { ...input, totalKwh: '11' });
  expect(altered.status).toBe(409);
  const saved = (
    await http.pool.query(
      `SELECT o.status AS order_status,e.status AS electricity_status,e.total_kwh,
            c.state AS contract_state,i.state AS invoice_state,i.total_amount,
            (SELECT COUNT(*)::int FROM electricity_order_lines WHERE order_id=o.id) AS line_count
       FROM orders o JOIN electricity_orders e ON e.id=o.id
       JOIN contracts c ON c.id=$2 JOIN invoices i ON i.id=$3 WHERE o.id=$1`,
      [result.orderId, result.contractId, result.invoiceId]
    )
  ).rows[0];
  expect(saved).toMatchObject({
    order_status: 'PENDING',
    electricity_status: 'awaiting_staff_review',
    total_kwh: '10',
    contract_state: 'AwaitingStaffReview',
    invoice_state: 'Unpaid',
    total_amount: '1000000',
    line_count: 1,
  });
  const requirements = (
    await http.pool.query(
      `SELECT r.initial_invoice_id,r.service_starts_at,r.service_ends_at,r.payment_required
       FROM contracts c JOIN contract_activation_requirements r ON r.version_id=c.current_version_id
       WHERE c.id=$1`,
      [result.contractId]
    )
  ).rows[0];
  expect(requirements).toMatchObject({
    initial_invoice_id: result.invoiceId,
    payment_required: true,
  });
  expect(requirements.service_starts_at).not.toBeNull();
  expect(requirements.service_ends_at).not.toBeNull();
  const count = (
    await http.pool.query(
      'SELECT COUNT(*)::int AS count FROM electricity_order_submissions WHERE user_id=$1',
      ['buyer']
    )
  ).rows[0].count;
  expect(count).toBe(1);
});

it('allows manual quantity when bill provider is unconfigured', async () => {
  const response = await fetch(
    `${http.base}/api/electricity/bill-data/${input.profileId}?period=next_week`,
    { headers }
  );
  expect(response.status, http.logs()).toBe(200);
  expect(await response.json()).toMatchObject({ available: false, manualEntryAllowed: true });
});

it('freezes the mandatory green and gift composition into one invoice', async () => {
  await http.pool.query(
    `INSERT INTO app_config(key,value,version) VALUES('electricity.green_mandatory_rules',$1::jsonb,1)`,
    [
      JSON.stringify({
        simple_order: {
          mandatory_green_enabled: true,
          average_power_threshold_kw: 0,
          mandatory_green_share_percent: 20,
        },
        advanced_order: {
          mandatory_green_enabled: false,
          average_power_threshold_kw: 1000,
          mandatory_green_share_percent: 4,
        },
      }),
    ]
  );
  await http.pool.query(
    `INSERT INTO gift_codes(code,discount_type,discount_value,valid_from,created_by)
     VALUES('POWER','fixed_irr',100000,'2026-01-01','buyer')`
  );
  input.giftCode = 'power';
  await refreshQuote();
  const response = await post('orders/simple', input);
  expect(response.status, http.logs()).toBe(201);
  const order = (await response.json()) as {
    orderId: string;
    invoiceId: string;
    lines: Array<{ systemKey: string; quantityKwh: string }>;
    totalIrR: string;
    discountIrR: string;
  };
  expect(order.lines.map((line) => [line.systemKey, line.quantityKwh])).toEqual([
    ['thermal', '8'],
    ['green', '2'],
  ]);
  expect(order.discountIrR).toBe('100000');
  expect(order.totalIrR).toBe('1100000');
  const invoice = (
    await http.pool.query(
      `SELECT i.total_amount, i.invoice_calculation_snapshot, o.gift_discount_amount,
            (SELECT COUNT(*)::int FROM invoice_lines WHERE invoice_id=i.id) AS line_count
       FROM invoices i JOIN orders o ON o.id=i.order_id WHERE i.id=$1`,
      [order.invoiceId]
    )
  ).rows[0];
  expect(invoice).toMatchObject({
    total_amount: '1100000',
    gift_discount_amount: '100000',
    line_count: 2,
  });
  expect(invoice.invoice_calculation_snapshot.lines).toHaveLength(2);
});

it('serializes concurrent retries and rolls back rejected product submissions', async () => {
  const [first, second] = await Promise.all([
    post('orders/simple', input),
    post('orders/simple', input),
  ]);
  expect(first.status, http.logs()).toBe(201);
  expect(second.status, http.logs()).toBe(201);
  expect(await first.json()).toEqual(await second.json());
  await http.pool.query("UPDATE products SET status='inactive' WHERE system_key='thermal'");
  const failed = await post('orders/simple', { ...input, idempotencyKey: randomUUID() });
  expect(failed.status).toBe(400);
  const count = (
    await http.pool.query('SELECT COUNT(*)::int AS n FROM orders WHERE user_id=$1', ['buyer'])
  ).rows[0].n;
  expect(count).toBe(1);
});

it('rejects a reviewed quote after its authoritative price changes', async () => {
  await http.pool.query("UPDATE products SET price=150000 WHERE system_key='thermal'");
  const response = await post('orders/simple', input);
  expect(response.status, http.logs()).toBe(409);
  const count = (
    await http.pool.query('SELECT COUNT(*)::int AS n FROM orders WHERE user_id=$1', ['buyer'])
  ).rows[0].n;
  expect(count).toBe(0);
});

it('resumes completed steps and removes the draft atomically on submission', async () => {
  const path = `${http.base}/api/electricity/drafts/simple`;
  const get = () => fetch(`${path}?profileId=${input.profileId}`, { headers });
  const guarded = () => fetch(`${path}/guarded?profileId=${input.profileId}`, { headers });
  const put = (currentStep: number, totalKwh?: string) =>
    fetch(path, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        profileId: input.profileId,
        currentStep,
        data: { period: 'next_week', ...(totalKwh ? { totalKwh } : {}) },
      }),
    });
  expect(await (await get()).json()).toMatchObject({ currentStep: 1, data: null });
  expect((await put(2)).status).toBe(200);
  expect((await put(3, '10')).status).toBe(200);
  expect((await put(3, 'invalid')).status).toBe(400);
  expect(await (await get()).json()).toMatchObject({
    currentStep: 3,
    data: { period: 'next_week', totalKwh: '10' },
  });
  const captured = (await (await guarded()).json()) as {
    revision: string;
    data: object;
  };
  expect((await post('orders/simple', input)).status).toBe(201);
  expect(await (await get()).json()).toMatchObject({ currentStep: 1, data: null });
  const cleared = (await (await guarded()).json()) as { revision: string };
  expect(cleared).toMatchObject({ currentStep: 1, data: null });
  expect(cleared.revision).not.toBe(captured.revision);
  expect(
    (
      await fetch(`${path}/guarded`, {
        method: 'PUT',
        headers: { ...headers, 'x-draft-revision': captured.revision },
        body: JSON.stringify({ profileId: input.profileId, currentStep: 3, data: captured.data }),
      })
    ).status
  ).toBe(409);
  expect(await (await guarded()).json()).toEqual(cleared);
});

it('expires old drafts using the configured retention period', async () => {
  const path = `${http.base}/api/electricity/drafts/simple`;
  const body = { profileId: input.profileId, currentStep: 2, data: { period: 'next_week' } };
  expect((await fetch(path, { method: 'PUT', headers, body: JSON.stringify(body) })).status).toBe(
    200
  );
  await http.pool.query(
    "UPDATE electricity_customer_drafts SET updated_at=NOW()-INTERVAL '8 days' WHERE profile_id=$1",
    [input.profileId]
  );
  const get = () => fetch(`${path}?profileId=${input.profileId}`, { headers });
  expect(await (await get()).json()).toMatchObject({ currentStep: 1, data: null });
  await http.pool.query(
    "INSERT INTO app_config(key,value) VALUES('electricity.order_draft_ttl_days','14')"
  );
  expect((await fetch(path, { method: 'PUT', headers, body: JSON.stringify(body) })).status).toBe(
    200
  );
  await http.pool.query(
    "UPDATE electricity_customer_drafts SET updated_at=NOW()-INTERVAL '8 days' WHERE profile_id=$1",
    [input.profileId]
  );
  expect(await (await get()).json()).toMatchObject({ currentStep: 2, data: body.data });
});

it('withholds staff price adjustment history when the session expires during the database read', async () => {
  const order = await submittedOrder();
  const path = `${http.base}/api/staff/electricity/contracts/${order.contractId}/price-adjustments`;
  const read = () => fetch(path, { headers: staffHeaders });
  const current = await read();
  expect(current.status, http.logs()).toBe(200);
  expect(await current.json()).toMatchObject({
    contractId: order.contractId,
    profileId: input.profileId,
    adjustments: [],
  });
  await http.pool.query(
    "UPDATE staff_roles SET permissions='[]' WHERE role_id='role-legal-contracts'"
  );
  expect((await read()).status).toBe(403);
  await http.pool.query(
    `UPDATE staff_roles SET permissions='["contracts:write"]' WHERE role_id='role-legal-contracts'`
  );
  const writeOnly = await read();
  expect(writeOnly.status, http.logs()).toBe(200);
  expect(await writeOnly.json()).toMatchObject({ contractId: order.contractId, canCancel: true });

  const blocker = await http.pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE electricity_price_adjustments IN ACCESS EXCLUSIVE MODE');
    const { pid } = (await blocker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
      .rows[0]!;
    const { expires_at: expiresAt } = (
      await http.pool.query<{ expires_at: Date }>(
        `UPDATE sessions SET expires_at=clock_timestamp()+INTERVAL '4 seconds'
           WHERE user_id='reviewer' RETURNING expires_at`
      )
    ).rows[0]!;
    pending = read();
    await expect
      .poll(async () => {
        const waiting = await http.pool.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM pg_stat_activity
             WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))
               AND query LIKE '%AS has_open_proposal%'`,
          [pid]
        );
        return waiting.rows[0]!.count;
      })
      .toBe(1);
    await expect
      .poll(
        async () =>
          (
            await http.pool.query<{ expired: boolean }>(
              'SELECT clock_timestamp()>=$1::timestamptz AS expired',
              [expiresAt]
            )
          ).rows[0]!.expired,
        { timeout: 6000 }
      )
      .toBe(true);
    await blocker.query('COMMIT');
    const denied = await pending;
    expect(denied.status, http.logs()).toBe(401);
    const body = await denied.text();
    expect(body).not.toContain(order.contractId);
    expect(body).not.toContain('adjustments');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await pending;
  }
}, 12000);

it.each(['charge', 'credit'] as const)(
  'discloses a future staff price %s before issuing its linked adjustment',
  async (kind) => {
    const order = await submittedOrder();
    const contract = (
      await http.pool.query<{
        current_version_id: string;
      }>('SELECT current_version_id FROM contracts WHERE id=$1', [order.contractId])
    ).rows[0]!;
    const period = (
      await http.pool.query<{ period_start: Date; period_end: Date }>(
        'SELECT period_start,period_end FROM electricity_orders WHERE id=$1',
        [order.orderId]
      )
    ).rows[0]!;
    const effectiveFrom = new Date(
      (period.period_start.getTime() + period.period_end.getTime()) / 2
    );
    expect(
      (
        await staffPost(order.orderId, 'approve', {
          expectedVersionId: contract.current_version_id,
          idempotencyKey: randomUUID(),
        })
      ).status,
      http.logs()
    ).toBe(200);
    await http.pool.query(
      `INSERT INTO wallets(profile_id,posted_balance,reserved_balance)
      VALUES($1,1500000,0) ON CONFLICT(profile_id)
      DO UPDATE SET posted_balance=1500000,reserved_balance=0`,
      [input.profileId]
    );
    await http.pool.query(
      "UPDATE sessions SET step_up_verified_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='buyer'"
    );
    const originalPaymentPath = `${http.base}/api/invoices/${order.invoiceId}/wallet-payment`;
    const originalPaymentReview = await fetch(originalPaymentPath, { headers });
    expect(originalPaymentReview.status, http.logs()).toBe(200);
    const reviewHash = ((await originalPaymentReview.json()) as { review: { hash: string } }).review
      .hash;
    expect(
      (
        await fetch(originalPaymentPath, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            idempotencyKey: randomUUID(),
            expectedRemainingAmount: '1000000',
            expectedReviewHash: reviewHash,
          }),
        })
      ).status,
      http.logs()
    ).toBe(200);
    const acceptancePath = `${http.base}/api/contracts/${order.contractId}`;
    const acceptanceReview = await fetch(
      `${acceptancePath}/acceptance-review?versionId=${contract.current_version_id}`,
      { headers }
    );
    expect(acceptanceReview.status, http.logs()).toBe(200);
    const acceptanceHash = ((await acceptanceReview.json()) as { hash: string }).hash;
    expect(
      (
        await fetch(`${acceptancePath}/accept`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            idempotencyKey: randomUUID(),
            expectedVersionId: contract.current_version_id,
            expectedReviewHash: acceptanceHash,
          }),
        })
      ).status,
      http.logs()
    ).toBe(200);
    expect((await activateReadyContracts(http.pool)).activated).toBe(1);

    const staffPath = `${http.base}/api/staff/electricity/contracts/${order.contractId}/price-adjustments`;
    const customerPath = `${http.base}/api/electricity/contracts/${order.contractId}/price-adjustments`;
    const percentageBps = kind === 'charge' ? '1000' : '-1000';
    const proposalInput = {
      expectedVersionId: contract.current_version_id,
      effectiveFrom: effectiveFrom.toISOString(),
      percentageBps,
      reason: 'Published future tariff correction',
      contractualBasis: 'Clause 7 of signed electricity contract',
    };
    const proposalReview = await priceProposalReview(order.contractId, proposalInput);
    const proposalBody = {
      ...proposalInput,
      expectedReviewHash: proposalReview.hash,
      idempotencyKey: randomUUID(),
    };
    const priceSnapshot = async () => ({
      core: await correctionSnapshot(order.orderId, order.contractId),
      price: (
        await http.pool.query(
          `SELECT
             (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM electricity_price_adjustments a WHERE contract_id=$1::uuid) AS adjustments,
             (SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM audit_log a) AS fixture_audits`,
          [order.contractId]
        )
      ).rows[0],
    });
    const staffHistory = async () => {
      const response = await fetch(staffPath, { headers: staffHeaders });
      expect(response.status, http.logs()).toBe(200);
      return response.json();
    };
    expect(await staffHistory()).toMatchObject({
      contractId: order.contractId,
      profileId: input.profileId,
      versionId: contract.current_version_id,
      canPropose: true,
      blockedByIncrease: false,
      adjustments: [],
    });
    if (kind === 'charge') {
      const invalidNoWrite = async (
        endpoint: string,
        body: unknown,
        fields?: string[],
        status = 400,
        error = fields ? 'VALIDATION:INPUT:INVALID' : 'VALIDATION:INPUT_INVALID'
      ) => {
        const before = await priceSnapshot();
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify(body),
        });
        expect(response.status, http.logs()).toBe(status);
        const failure = await response.json();
        expect(failure).toHaveProperty('error.code', error);
        expect(failure).toHaveProperty(
          'error.correlationId',
          expect.stringMatching(/^[0-9a-f-]{36}$/i)
        );
        expect(JSON.stringify(failure)).not.toContain('PRIVATE');
        if (fields) expect(failure).toHaveProperty('error.fields', fields);
        else expect(failure).not.toHaveProperty('error.fields');
        expect(await priceSnapshot()).toEqual(before);
      };
      const reviewPath = `${staffPath}/review`;
      const pricedState = await priceSnapshot();
      for (const quote of [
        { ...proposalInput, expectedVersionId: randomUUID() },
        { ...proposalInput, effectiveFrom: period.period_end.toISOString() },
      ]) {
        const rejected = await fetch(reviewPath, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify(quote),
        });
        expect(rejected.status, http.logs()).toBe(409);
      }
      expect(
        (await fetch(staffPath.replace(order.contractId, randomUUID()), { headers: staffHeaders }))
          .status
      ).toBe(404);
      expect(await priceSnapshot()).toEqual(pricedState);
      await invalidNoWrite(reviewPath, { ...proposalInput, effectiveFrom: 'PRIVATE' }, [
        'effectiveFrom',
      ]);
      await invalidNoWrite(reviewPath, { ...proposalInput, percentageBps: 'PRIVATE' }, [
        'percentageBps',
      ]);
      await invalidNoWrite(reviewPath, { ...proposalInput, reason: ' ' }, ['reason']);
      await invalidNoWrite(
        reviewPath,
        { ...proposalInput, contractualBasis: 'PRIVATE'.repeat(286) },
        ['contractualBasis']
      );
      await invalidNoWrite(staffPath, { ...proposalBody, percentageBps: 'PRIVATE' }, [
        'percentageBps',
      ]);
      await invalidNoWrite(staffPath, { ...proposalBody, contractualBasis: ' ' }, [
        'contractualBasis',
      ]);
      await invalidNoWrite(reviewPath, {
        ...proposalInput,
        reason: ' ',
        expectedVersionId: 'PRIVATE',
      });
      await http.pool.query(
        "DELETE FROM user_roles WHERE user_id='reviewer' AND role_id='role-legal-contracts'"
      );
      await invalidNoWrite(
        reviewPath,
        { ...proposalInput, reason: ' ' },
        undefined,
        403,
        'AUTHZ:FORBIDDEN'
      );
      await http.pool.query(
        "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='reviewer'"
      );
      await invalidNoWrite(
        staffPath,
        { ...proposalBody, percentageBps: 'PRIVATE' },
        undefined,
        403,
        'AUTHZ:STEP_UP_REQUIRED'
      );
      await http.pool.query(
        "UPDATE sessions SET step_up_verified_at=clock_timestamp() WHERE user_id='reviewer'"
      );
    }
    const staleProposal = await fetch(staffPath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({
        ...proposalBody,
        percentageBps: kind === 'charge' ? '1200' : '-1200',
      }),
    });
    expect(staleProposal.status, http.logs()).toBe(409);
    const propose = () =>
      fetch(staffPath, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(proposalBody),
      });
    const proposedResponse = await propose();
    expect(proposedResponse.status, http.logs()).toBe(201);
    const proposed = (await proposedResponse.json()) as {
      adjustmentId: string;
      calculationSha256: string;
      adjustmentAmountIrR: string;
      calculation: ElectricityPriceAdjustmentReview['data']['calculation'];
    };
    expect(proposed.calculation).toEqual(proposalReview.data.calculation);
    expect(await staffHistory()).toMatchObject({
      canPropose: false,
      blockedByIncrease: false,
      adjustments: [{ adjustmentId: proposed.adjustmentId, status: 'proposed' }],
    });
    expect(proposed).toMatchObject({
      contractId: order.contractId,
      status: 'proposed',
      effectiveFrom: proposalInput.effectiveFrom,
      periodEnd: period.period_end.toISOString(),
      percentageBps,
      reason: proposalInput.reason,
      contractualBasis: proposalInput.contractualBasis,
      calculationSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      adjustmentInvoiceId: null,
      adjustmentInvoiceState: null,
      proposedAt: expect.any(String),
      finalizedAt: null,
      cancelledAt: null,
    });
    const reviewAudit = await http.pool.query<{ metadata: { financialReview: { hash: string } } }>(
      `SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.price_proposed'
       AND metadata::jsonb->>'adjustmentId'=$1`,
      [proposed.adjustmentId]
    );
    expect(reviewAudit.rows[0]?.metadata.financialReview.hash).toBe(proposalReview.hash);
    await expectCoreAudit(http.pool, 'electricity.price_proposed', proposed.adjustmentId, {
      entity: 'electricity_price_adjustment',
      fromState: null,
      toState: 'proposed',
      reason: proposalInput.reason,
      actor: 'reviewer',
      context: 'staff',
    });
    expect(proposed.adjustmentAmountIrR).toBe(kind === 'charge' ? '50000' : '-50000');
    expect(((await (await propose()).json()) as { adjustmentId: string }).adjustmentId).toBe(
      proposed.adjustmentId
    );
    const priceRecord = await fetch(`${staffPath}/${proposed.adjustmentId}`, {
      headers: staffHeaders,
    });
    expect(priceRecord.status, http.logs()).toBe(200);
    expect(await priceRecord.json()).toMatchObject({
      contractId: order.contractId,
      adjustments: [
        {
          adjustmentId: proposed.adjustmentId,
          calculationSha256: proposed.calculationSha256,
          adjustmentAmountIrR: proposed.adjustmentAmountIrR,
        },
      ],
    });
    expect((await fetch(`${staffPath}/${proposed.adjustmentId}`, { headers })).status).toBe(403);
    expect((await fetch(`${staffPath}/${randomUUID()}`, { headers: staffHeaders })).status).toBe(
      404
    );
    const disclosedResponse = await fetch(customerPath, { headers });
    expect(disclosedResponse.status, http.logs()).toBe(200);
    expect(await disclosedResponse.json()).toMatchObject({
      adjustments: [
        {
          adjustmentId: proposed.adjustmentId,
          status: 'proposed',
          reason: proposalBody.reason,
          contractualBasis: proposalBody.contractualBasis,
          adjustmentInvoiceId: null,
          calculation: { quote: { amountIrR: proposed.adjustmentAmountIrR } },
        },
      ],
    });
    const finalizePath = `${http.base}/api/staff/electricity/price-adjustments/${proposed.adjustmentId}/finalize`;
    const finalizeBody = {
      expectedCalculationSha256: proposed.calculationSha256,
      idempotencyKey: randomUUID(),
    };
    expect(
      (
        await fetch(finalizePath, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify(finalizeBody),
        })
      ).status
    ).toBe(403);
    await http.pool.query(
      "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-finance')"
    );
    if (kind === 'charge') {
      const beforeLockedFinalize = await priceSnapshot();
      const lock = await http.pool.connect();
      try {
        await lock.query('BEGIN');
        await lock.query('SELECT id FROM contracts WHERE id=$1 FOR UPDATE', [order.contractId]);
        const locked = await fetch(finalizePath, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify(finalizeBody),
        });
        expect(locked.status, http.logs()).toBe(409);
      } finally {
        await lock.query('ROLLBACK');
        lock.release();
      }
      expect(await priceSnapshot()).toEqual(beforeLockedFinalize);
      const missingAdjustment = randomUUID();
      for (const operation of ['finalize', 'cancel'] as const) {
        const missing = await fetch(
          `${http.base}/api/staff/electricity/price-adjustments/${missingAdjustment}/${operation}`,
          {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify(
              operation === 'finalize' ? finalizeBody : { idempotencyKey: randomUUID() }
            ),
          }
        );
        expect(missing.status, http.logs()).toBe(404);
      }
      expect(await priceSnapshot()).toEqual(beforeLockedFinalize);
    }
    expect(
      (
        await fetch(finalizePath, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify({ ...finalizeBody, expectedCalculationSha256: '0'.repeat(64) }),
        })
      ).status
    ).toBe(409);
    const finalizedResponse = await fetch(finalizePath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify(finalizeBody),
    });
    expect(finalizedResponse.status, http.logs()).toBe(201);
    const finalized = (await finalizedResponse.json()) as {
      adjustmentInvoiceId: string;
      status: string;
    };
    expect(finalized.status).toBe('finalized');
    const beforeProgressedReplay = await priceSnapshot();
    const progressedReplay = await propose();
    expect(progressedReplay.status, http.logs()).toBe(201);
    expect(await progressedReplay.json()).toEqual(finalized);
    expect(await priceSnapshot()).toEqual(beforeProgressedReplay);
    const finalAudit = await http.pool.query<{
      metadata: { calculationSha256: string };
    }>(
      `SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='electricity.price_finalized'
       AND metadata::jsonb->>'adjustmentId'=$1`,
      [proposed.adjustmentId]
    );
    expect(finalAudit.rows[0]?.metadata.calculationSha256).toBe(proposed.calculationSha256);
    await expectCoreAudit(http.pool, 'electricity.price_finalized', proposed.adjustmentId, {
      entity: 'electricity_price_adjustment',
      fromState: 'proposed',
      toState: 'finalized',
      reason: proposalInput.reason,
      actor: 'reviewer',
      context: 'staff',
    });
    expect(
      (
        (await (
          await fetch(finalizePath, {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify(finalizeBody),
          })
        ).json()) as { adjustmentInvoiceId: string }
      ).adjustmentInvoiceId
    ).toBe(finalized.adjustmentInvoiceId);
    const invoice = (
      await http.pool.query<{
        state: string;
        adjustment_kind: string;
        total_amount: string;
        payable_from: Date | null;
        adjustment_for_invoice_id: string;
      }>(
        `SELECT state,adjustment_kind,total_amount,payable_from,adjustment_for_invoice_id
        FROM invoices WHERE id=$1`,
        [finalized.adjustmentInvoiceId]
      )
    ).rows[0]!;
    expect(invoice).toMatchObject({
      state: 'Unpaid',
      adjustment_kind: kind,
      total_amount: '50000',
      adjustment_for_invoice_id: order.invoiceId,
    });
    if (kind === 'credit') expect(invoice.payable_from).toBeNull();
    const original = (
      await http.pool.query<{ state: string; total_amount: string }>(
        'SELECT state,total_amount FROM invoices WHERE id=$1',
        [order.invoiceId]
      )
    ).rows[0]!;
    expect(original).toMatchObject({ state: 'Paid', total_amount: '1000000' });
    expect(await (await fetch(customerPath, { headers })).json()).toMatchObject({
      adjustments: [
        {
          adjustmentId: proposed.adjustmentId,
          status: 'finalized',
          adjustmentInvoiceId: finalized.adjustmentInvoiceId,
        },
      ],
    });
    await expect(
      http.pool.query("UPDATE electricity_price_adjustments SET reason='rewritten' WHERE id=$1", [
        proposed.adjustmentId,
      ])
    ).rejects.toMatchObject({ code: '23514' });
    const secondInput = { ...proposalInput, reason: 'Superseded second proposal' };
    const secondProposal = await fetch(staffPath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({
        ...secondInput,
        expectedReviewHash: (await priceProposalReview(order.contractId, secondInput)).hash,
        idempotencyKey: randomUUID(),
      }),
    });
    expect(secondProposal.status, http.logs()).toBe(201);
    const secondId = ((await secondProposal.json()) as { adjustmentId: string }).adjustmentId;
    const cancelBody = { idempotencyKey: randomUUID() };
    const cancelled = await fetch(
      `${http.base}/api/staff/electricity/price-adjustments/${secondId}/cancel`,
      {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(cancelBody),
      }
    );
    expect(cancelled.status, http.logs()).toBe(201);
    const cancelledRow = await cancelled.json();
    expect(cancelledRow).toMatchObject({ status: 'cancelled' });
    await expectCoreAudit(http.pool, 'electricity.price_cancelled', secondId, {
      entity: 'electricity_price_adjustment',
      fromState: 'proposed',
      toState: 'cancelled',
      reason: null,
      actor: 'reviewer',
      context: 'staff',
    });
    const beforeCancelledReplay = await priceSnapshot();
    const cancelledReplay = await fetch(
      `${http.base}/api/staff/electricity/price-adjustments/${secondId}/cancel`,
      { method: 'POST', headers: staffHeaders, body: JSON.stringify(cancelBody) }
    );
    expect(cancelledReplay.status, http.logs()).toBe(201);
    expect(await cancelledReplay.json()).toEqual(cancelledRow);
    expect(await priceSnapshot()).toEqual(beforeCancelledReplay);
    expect(await (await fetch(customerPath, { headers })).json()).toMatchObject({
      adjustments: [
        expect.objectContaining({ adjustmentId: secondId, status: 'cancelled' }),
        expect.objectContaining({ adjustmentId: proposed.adjustmentId, status: 'finalized' }),
      ],
    });
    await http.pool.query(
      `INSERT INTO app_config(key,value,version) VALUES('electricity.contract_limits',$1::jsonb,1)
       ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,version=app_config.version+1`,
      [
        JSON.stringify({
          max_quantity_increase_percent: 20,
          max_contract_duration_months: 24,
          lead_time_days: 0,
        }),
      ]
    );
    const increasePath = `${http.base}/api/electricity/contracts/${order.contractId}/increase`;
    const increaseResponse = await fetch(increasePath, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        requestedKwh: '12',
        expectedVersionId: contract.current_version_id,
        idempotencyKey: randomUUID(),
      }),
    });
    expect(increaseResponse.status, http.logs()).toBe(201);
    const increaseId = ((await increaseResponse.json()) as { requestId: string }).requestId;
    expect(await staffHistory()).toMatchObject({ canPropose: false, blockedByIncrease: true });
    if (kind === 'charge') {
      const pendingPriceBasis = await priceSnapshot();
      const blocked = await fetch(`${staffPath}/review`, {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(proposalInput),
      });
      expect(blocked.status, http.logs()).toBe(409);
      expect(await priceSnapshot()).toEqual(pendingPriceBasis);
    }
    const increaseApprovePath = `${http.base}/api/staff/electricity/increase-requests/${increaseId}/approve`;
    const increaseApprovalReviewResponse = await fetch(`${increaseApprovePath}/review`, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ reason: 'Capacity reviewed' }),
    });
    expect(increaseApprovalReviewResponse.status, http.logs()).toBe(200);
    const increaseApprovalReview = (await increaseApprovalReviewResponse.json()) as {
      hash: string;
      data: { effectiveFrom: string };
    };
    const increaseApproval = await fetch(increaseApprovePath, {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({
        idempotencyKey: randomUUID(),
        effectiveFrom: increaseApprovalReview.data.effectiveFrom,
        reason: 'Capacity reviewed',
        expectedReviewHash: increaseApprovalReview.hash,
      }),
    });
    expect(increaseApproval.status, http.logs()).toBe(201);
    const increaseQuote = await fetch(increasePath, { headers });
    expect(increaseQuote.status, http.logs()).toBe(200);
    expect((await increaseQuote.json()) as { quote: { adjustmentIrR: string } }).toMatchObject({
      quote: { adjustmentIrR: kind === 'charge' ? '210000' : '190000' },
    });
    if (kind === 'charge') {
      const { id: mismatchedProfile } = (
        await http.pool.query<{ id: string }>(
          `INSERT INTO profiles(user_id,status) VALUES('buyer','ACTIVE') RETURNING id`
        )
      ).rows[0]!;
      const { id: mismatchedProposal } = (
        await http.pool.query<{ id: string }>(
          `INSERT INTO electricity_price_adjustments
           (contract_id,version_id,order_id,profile_id,original_invoice_id,proposed_by,reason,
            contractual_basis,percentage_bps,effective_from,period_end,adjustment_amount,calculation,calculation_sha256)
           SELECT contract_id,version_id,order_id,$2,original_invoice_id,proposed_by,reason,
             contractual_basis,percentage_bps,effective_from,period_end,adjustment_amount,calculation,calculation_sha256
           FROM electricity_price_adjustments WHERE id=$1 RETURNING id`,
          [secondId, mismatchedProfile]
        )
      ).rows[0]!;
      const history = await fetch(customerPath, { headers });
      expect(history.status, http.logs()).toBe(200);
      const { adjustments } = (await history.json()) as { adjustments: { adjustmentId: string }[] };
      expect(adjustments.map(({ adjustmentId }) => adjustmentId)).toEqual([
        secondId,
        proposed.adjustmentId,
      ]);
      const cancel = await fetch(
        `${http.base}/api/staff/electricity/price-adjustments/${mismatchedProposal}/cancel`,
        {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify({ idempotencyKey: randomUUID() }),
        }
      );
      expect(cancel.status, http.logs()).toBe(404);
      expect(
        (
          await http.pool.query('SELECT status FROM electricity_price_adjustments WHERE id=$1', [
            mismatchedProposal,
          ])
        ).rows
      ).toEqual([{ status: 'proposed' }]);
    }
    if (kind === 'credit') {
      const immutableSource = async () =>
        (
          await http.pool.query(
            `SELECT i.total_amount,i.paid_amount,i.invoice_calculation_snapshot,
             (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM invoice_lines l WHERE l.invoice_id=i.id) AS lines
             FROM invoices i WHERE i.id=$1`,
            [order.invoiceId]
          )
        ).rows[0];
      const beforeRefund = await immutableSource();
      const refundPost = (path: string, body: unknown) =>
        fetch(`${http.base}/api/admin/wallet-refunds${path}`, {
          method: 'POST',
          headers: staffHeaders,
          body: JSON.stringify(body),
        });
      const refundInput = {
        invoiceId: order.invoiceId,
        amount: (-BigInt(proposed.adjustmentAmountIrR)).toString(),
        reason: `Return price credit ${finalized.adjustmentInvoiceId}`,
      };
      const refundReview = await refundPost('/review', refundInput);
      expect(refundReview.status, http.logs()).toBe(200);
      const refundBody = {
        ...refundInput,
        expectedReviewHash: ((await refundReview.json()) as { hash: string }).hash,
        idempotencyKey: randomUUID(),
      };
      const refundResponse = await refundPost('', refundBody);
      expect(refundResponse.status, http.logs()).toBe(201);
      const refund = (await refundResponse.json()) as { id: string };
      const replay = await refundPost('', refundBody);
      expect(replay.status, http.logs()).toBe(201);
      expect(await replay.json()).toMatchObject({ id: refund.id, amount: '50000' });
      for (const action of ['approve', 'process', 'process']) {
        const review = await refundPost(`/${refund.id}/${action}/review`, {});
        expect(review.status, http.logs()).toBe(200);
        const result = await refundPost(`/${refund.id}/${action}`, {
          expectedReviewHash: ((await review.json()) as { hash: string }).hash,
        });
        expect(result.status, http.logs()).toBe(200);
        if (action === 'process')
          expect(await result.json()).toMatchObject({ state: 'Completed', amount: '50000' });
      }
      expect(await immutableSource()).toEqual(beforeRefund);
      expect(
        (
          await http.pool.query('SELECT refunded_amount,state FROM invoices WHERE id=$1', [
            order.invoiceId,
          ])
        ).rows
      ).toEqual([{ refunded_amount: '50000', state: 'PartiallyRefunded' }]);
      expect(
        (
          await http.pool.query(
            "SELECT amount FROM wallet_transactions WHERE ref_id=$1 AND type='refund'",
            [refund.id]
          )
        ).rows
      ).toEqual([{ amount: '50000' }]);
      expect(
        (
          await http.pool.query(
            "SELECT metadata::jsonb AS metadata FROM audit_log WHERE event='refund.requested' AND metadata::jsonb->>'refundId'=$1",
            [refund.id]
          )
        ).rows[0].metadata
      ).toMatchObject({
        reason: refundInput.reason,
        paymentSources: [expect.objectContaining({ source: 'wallet', amount: '1000000' })],
        financialReview: { hash: refundBody.expectedReviewHash },
      });
    }
  },
  40000
);

it.each([
  {
    type: 'fixed_irr',
    value: '900000',
    cap: null,
    discount: '800000',
    thermalVat: '0',
    total: '440000',
  },
  {
    type: 'percentage',
    value: '5000',
    cap: '900000',
    discount: '400000',
    thermalVat: '36000',
    total: '876000',
  },
])(
  'freezes matching-line $type gifts before VAT with authoritative redemption and replay',
  async ({ type, value, cap, discount, thermalVat, total }) => {
    await http.pool.query(
      `INSERT INTO app_config(key,value,version) VALUES('electricity.green_mandatory_rules',$1::jsonb,1)`,
      [
        JSON.stringify({
          simple_order: {
            mandatory_green_enabled: true,
            average_power_threshold_kw: 0,
            mandatory_green_share_percent: 20,
          },
          advanced_order: {
            mandatory_green_enabled: false,
            average_power_threshold_kw: 1000,
            mandatory_green_share_percent: 4,
          },
        }),
      ]
    );
    await http.pool.query(
      `INSERT INTO vat_configurations(category,rate,effective_from,created_by) VALUES('thermal_electricity',900,'2026-01-01','buyer'),('green_electricity',1000,'2026-01-01','buyer')`
    );
    await http.pool.query(
      `INSERT INTO gift_codes(code,discount_type,discount_value,max_cap_irr,categories,min_order_amount,total_limit,per_profile_limit,valid_from,created_by) VALUES('MATCHING',$1,$2,$3,ARRAY['thermal_electricity'],1000000,1,1,'2026-01-01','buyer')`,
      [type, value, cap]
    );
    input.giftCode = ' matching ';
    // Full subtotal 1,200,000 meets the minimum even though the eligible base is only 800,000.
    const preview = await post('preview/simple', {
      profileId: input.profileId,
      period: input.period,
      totalKwh: input.totalKwh,
      giftCode: input.giftCode,
    });
    expect(preview.status, http.logs()).toBe(200);
    const quote = (await preview.json()) as {
      reviewDigest: string;
      discountIrR: string;
      totalIrR: string;
      lines: Array<{ systemKey: string; discountIrR: string; vatIrR: string }>;
    };
    expect(quote).toMatchObject({ discountIrR: discount, totalIrR: total });
    expect(quote.lines.map((line) => [line.systemKey, line.discountIrR, line.vatIrR])).toEqual([
      ['thermal', discount, thermalVat],
      ['green', '0', '40000'],
    ]);
    expect((await http.pool.query('SELECT id FROM gift_code_redemptions')).rows).toHaveLength(0);
    input.expectedQuoteDigest = quote.reviewDigest;
    // A changed promotion invalidates the prior review without consuming the only slot.
    await http.pool.query(
      "UPDATE gift_codes SET categories=ARRAY['green_electricity'] WHERE code='MATCHING'"
    );
    expect((await post('orders/simple', input)).status).toBe(409);
    expect((await http.pool.query('SELECT id FROM gift_code_redemptions')).rows).toHaveLength(0);
    expect((await http.pool.query('SELECT id FROM orders')).rows).toHaveLength(0);
    await http.pool.query(
      "UPDATE gift_codes SET categories=ARRAY['thermal_electricity'] WHERE code='MATCHING'"
    );
    const response = await post('orders/simple', input);
    expect(response.status, http.logs()).toBe(201);
    const order = (await response.json()) as {
      orderId: string;
      invoiceId: string;
      discountIrR: string;
      totalIrR: string;
    };
    expect(order).toMatchObject({ discountIrR: discount, totalIrR: total });
    expect(
      (
        await http.pool.query(
          'SELECT discount_amount,status FROM gift_code_redemptions WHERE order_id=$1',
          [order.orderId]
        )
      ).rows
    ).toEqual([{ discount_amount: discount, status: 'consumed' }]);
    const saved = (
      await http.pool.query(
        'SELECT total_amount,invoice_calculation_snapshot FROM invoices WHERE id=$1',
        [order.invoiceId]
      )
    ).rows[0];
    expect(saved.total_amount).toBe(total);
    expect(
      saved.invoice_calculation_snapshot.lines.map(
        (line: { systemKey: string; discountIrR: string; vatIrR: string }) => [
          line.systemKey,
          line.discountIrR,
          line.vatIrR,
        ]
      )
    ).toEqual([
      ['thermal', discount, thermalVat],
      ['green', '0', '40000'],
    ]);
    await http.pool.query("UPDATE gift_codes SET status='inactive' WHERE code='MATCHING'");
    const replay = await post('orders/simple', input);
    expect(replay.status, http.logs()).toBe(201);
    expect(await replay.json()).toEqual(order);
    expect((await http.pool.query('SELECT id FROM gift_code_redemptions')).rows).toHaveLength(1);
  },
  40000
);

it('rejects a gift expiring while its preview waits for the promotion row lock', async () => {
  const id = (
    await http.pool.query(
      "INSERT INTO gift_codes(code,discount_type,discount_value,valid_from,created_by) VALUES('LOCK-EXPIRY','fixed_irr',1000,'2026-01-01','buyer') RETURNING id"
    )
  ).rows[0].id;
  const holder = await http.pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT id FROM gift_codes WHERE id=$1 FOR UPDATE', [id]);
    pending = post('preview/simple', {
      profileId: input.profileId,
      period: input.period,
      totalKwh: input.totalKwh,
      giftCode: 'LOCK-EXPIRY',
    });
    await expect
      .poll(async () =>
        Number(
          (
            await http.pool.query(
              "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM gift_codes WHERE code=$1 FOR UPDATE%'"
            )
          ).rows[0].count
        )
      )
      .toBe(1);
    await holder.query('UPDATE gift_codes SET valid_until=clock_timestamp() WHERE id=$1', [id]);
    await holder.query('COMMIT');
    const rejected = await pending;
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({
      error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] },
    });
    expect((await http.pool.query('SELECT id FROM gift_code_redemptions')).rows).toHaveLength(0);
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
    await pending;
  }
});

async function terminalElectricityFixture(
  commercial: string,
  contractState: string,
  paid: boolean
) {
  if (commercial === 'draft') {
    // Retained initialized draft: create it as draft, with funds recorded before
    // electricity linkage. Never roll a submitted record back or bypass guards.
    const template = await submittedOrder();
    const orderId = randomUUID(),
      contractId = randomUUID(),
      versionId = randomUUID(),
      invoiceId = randomUUID();
    const client = await http.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO orders(id,user_id,profile_id,product_id,order_type,status,snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code)
        SELECT $1,user_id,profile_id,product_id,order_type,'PENDING',snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code FROM orders WHERE id=$2`,
        [orderId, template.orderId]
      );
      await client.query(
        "INSERT INTO contracts(id,profile_id,order_id,service_type,current_version_id) VALUES($1,$2,$3,'electricity',$4)",
        [contractId, input.profileId, orderId, versionId]
      );
      await client.query(
        `INSERT INTO contract_versions(id,contract_id,version_number,content,change_description,created_by) SELECT $1,$2,1,content,'Retained initialized draft','reviewer' FROM contract_versions WHERE id=(SELECT current_version_id FROM contracts WHERE id=$3)`,
        [versionId, contractId, template.contractId]
      );
      await client.query(
        `INSERT INTO invoices(id,profile_id,contract_id,order_id,type,state,total_amount,paid_amount) SELECT $1,profile_id,$2,$3,'auto',$4,total_amount,$5 FROM invoices WHERE id=$6`,
        [
          invoiceId,
          contractId,
          orderId,
          paid ? 'PartiallyFunded' : 'Unpaid',
          paid ? '500000' : '0',
          template.invoiceId,
        ]
      );
      await client.query(
        'UPDATE contract_activation_requirements SET initial_invoice_id=$2 WHERE version_id=$1',
        [versionId, invoiceId]
      );
      await client.query(
        `INSERT INTO electricity_orders(id,profile_id,mode,status,settings_snapshot,period_start,period_end,pricing_snapshot,total_kwh,average_power_kw,green_rule_applied,submitted_by)
        SELECT $1,profile_id,mode,'draft',settings_snapshot,period_start,period_end,pricing_snapshot,total_kwh,average_power_kw,green_rule_applied,submitted_by FROM electricity_orders WHERE id=$2`,
        [orderId, template.orderId]
      );
      await client.query(
        "INSERT INTO electricity_contracts(order_id,contract_id,status) VALUES($1,$2,'draft')",
        [orderId, contractId]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return { orderId, contractId, versionId, invoiceId };
  }
  const order = await submittedOrder();
  const versionId = (
    await http.pool.query('SELECT current_version_id FROM contracts WHERE id=$1', [
      order.contractId,
    ])
  ).rows[0].current_version_id;
  if (paid)
    await http.pool.query(
      "UPDATE invoices SET state='PartiallyFunded',paid_amount=500000 WHERE id=$1",
      [order.invoiceId]
    );
  if (contractState === 'Draft')
    await http.pool.query("UPDATE contracts SET state='Draft' WHERE id=$1", [order.contractId]);
  else if (contractState === 'ChangesRequested')
    await http.pool.query("UPDATE contracts SET state='ChangesRequested' WHERE id=$1", [
      order.contractId,
    ]);
  else if (
    ['AwaitingCustomerAcceptance', 'Accepted', 'AwaitingSignature', 'Signed'].includes(
      contractState
    )
  ) {
    expect(
      (
        await staffPost(order.orderId, 'approve', {
          idempotencyKey: randomUUID(),
          expectedVersionId: versionId,
        })
      ).status,
      http.logs()
    ).toBe(200);
    if (contractState !== 'AwaitingCustomerAcceptance')
      await http.pool.query(
        "INSERT INTO contract_acceptances(contract_id,version_id,accepted_by) VALUES($1,$2,'buyer')",
        [order.contractId, versionId]
      );
    if (['AwaitingSignature', 'Signed'].includes(contractState))
      await seedElectricityTerminalSignature(
        http.pool,
        { contractId: order.contractId, versionId, profileId: String(input.profileId) },
        contractState === 'Signed'
      );
  }
  await http.pool.query('UPDATE electricity_orders SET status=$2 WHERE id=$1', [
    order.orderId,
    commercial,
  ]);
  expect(
    (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
      .state
  ).toBe(contractState);
  return { ...order, versionId };
}

it.each([
  ['Accepted', false],
  ['Accepted', true],
  ['AwaitingSignature', false],
  ['AwaitingSignature', true],
  ['Signed', false],
  ['Signed', true],
] as const)(
  'rejects the approved %s contract paid=%s through HTTP while retaining accepted/signing evidence',
  async (state, paid) => {
    const order = await terminalElectricityFixture('approved', state, paid),
      before = await electricityTerminalEvidence(http.pool, order.contractId);
    const path = `${http.base}/api/staff/electricity/orders/${order.orderId}`;
    const preview = await fetch(path + '/financial-review', {
      method: 'POST',
      headers: staffHeaders,
      body: JSON.stringify({ action: 'reject', reason: 'Unable to deliver before activation' }),
    });
    expect(preview.status, http.logs()).toBe(200);
    const review = (await preview.json()) as { hash: string };
    const command = {
      idempotencyKey: randomUUID(),
      expectedVersionId: order.versionId,
      expectedReviewHash: review.hash,
      reason: 'Unable to deliver before activation',
    };
    const send = () =>
      fetch(path + '/reject', {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify(command),
      });
    const response = await send();
    expect(response.status, http.logs()).toBe(200);
    const receipt = (await response.json()) as { refundId: string | null };
    expect(receipt).toMatchObject({
      orderId: order.orderId,
      status: 'rejected',
      refundId: paid ? expect.any(String) : null,
    });
    expect(await electricityTerminalEvidence(http.pool, order.contractId)).toEqual(before);
    expect(
      (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [order.contractId])).rows[0]
        .state
    ).toBe('Rejected');
    expect(await (await send()).json()).toEqual(receipt);
    expect(
      (await http.pool.query('SELECT * FROM refund_obligations WHERE order_id=$1', [order.orderId]))
        .rows
    ).toHaveLength(paid ? 1 : 0);
    await expectCoreAudit(http.pool, 'electricity.order_review.reject', order.orderId, {
      entity: 'electricity_order',
      fromState: 'approved',
      toState: 'rejected',
      reason: command.reason,
      actor: 'reviewer',
      context: 'staff',
    });
    if (paid) expect(await runWalletRefund(http.pool, receipt.refundId!)).toBe('completed');
    expect(await electricityTerminalEvidence(http.pool, order.contractId)).toEqual(before);
    const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
    expect(await detail.json()).toMatchObject({
      electricityStatus: 'rejected',
      financialStatus: paid ? 'refunded' : 'unpaid',
    });
  }
);

it.each([
  ['draft', 'Draft', false],
  ['draft', 'Draft', true],
  ['submitted', 'AwaitingStaffReview', false],
  ['submitted', 'AwaitingStaffReview', true],
  ['awaiting_staff_review', 'AwaitingStaffReview', false],
  ['awaiting_staff_review', 'AwaitingStaffReview', true],
  ['changes_requested', 'ChangesRequested', false],
  ['changes_requested', 'ChangesRequested', true],
  ['approved', 'AwaitingCustomerAcceptance', false],
  ['approved', 'AwaitingCustomerAcceptance', true],
  ['approved', 'Accepted', false],
  ['approved', 'Accepted', true],
  ['approved', 'AwaitingSignature', false],
  ['approved', 'AwaitingSignature', true],
  ['approved', 'Signed', false],
  ['approved', 'Signed', true],
] as const)(
  'cancels the complete linked pre-active %s/%s order paid=%s through the guarded contract workflow',
  async (commercial, state, paid) => {
    const order = await terminalElectricityFixture(commercial, state, paid),
      before = await electricityTerminalEvidence(http.pool, order.contractId);
    const base = `${http.base}/api/admin/contracts/${order.contractId}`;
    const send = (path: string, body?: unknown, actorHeaders = staffHeaders) =>
      fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: actorHeaders,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const preview = await send('/cancellation-preview');
    expect(preview.status, http.logs()).toBe(200);
    const facts = (await preview.json()) as { fingerprint: string; refundableAmount: string };
    expect(facts.refundableAmount).toBe(paid ? '500000' : '0');
    const prepare = {
      expectedVersionId: order.versionId,
      expectedFingerprint: facts.fingerprint,
      reason: 'Pre-active service cannot proceed',
      refundDecision: { mode: 'full_wallet' },
      idempotencyKey: randomUUID(),
    };
    const rejected = await send('/cancellations', { ...prepare, reason: ' ' });
    expect(rejected.status, http.logs()).toBe(400);
    expect((await send('/cancellations', prepare, headers)).status).toBe(403);
    expect(
      (await send('/cancellations', { ...prepare, expectedFingerprint: '0'.repeat(64) })).status,
      http.logs()
    ).toBe(409);
    expect(
      (await send('/cancellations', { ...prepare, expectedVersionId: randomUUID() })).status,
      http.logs()
    ).toBe(409);
    expect(
      (
        await http.pool.query('SELECT id FROM contract_cancellation_intents WHERE contract_id=$1', [
          order.contractId,
        ])
      ).rows
    ).toHaveLength(0);
    const prepared = await send('/cancellations', prepare);
    expect(prepared.status, http.logs()).toBe(201);
    const intent = (await prepared.json()) as { id: string };
    const command = { intentId: intent.id, idempotencyKey: randomUUID() };
    const responses = await Promise.all([
      send('/cancellations/execute', command),
      send('/cancellations/execute', command),
    ]);
    expect(
      responses.map((r) => r.status),
      http.logs()
    ).toEqual([201, 201]);
    const results = await Promise.all(responses.map((r) => r.json()));
    expect(results[0]).toEqual(results[1]);
    const receipt = results[0] as {
      refunds: Array<{ id: string; invoiceId: string; amount: string; state: string }>;
    };
    expect(receipt).toMatchObject({
      contractId: order.contractId,
      state: 'Cancelled',
      financiallyClosed: !paid,
    });
    expect(receipt.refunds).toHaveLength(paid ? 1 : 0);
    expect(await electricityTerminalEvidence(http.pool, order.contractId)).toEqual(before);
    expect(
      (await http.pool.query('SELECT status FROM electricity_orders WHERE id=$1', [order.orderId]))
        .rows[0].status
    ).toBe('cancelled');
    expect(
      (await http.pool.query('SELECT state FROM invoices WHERE id=$1', [order.invoiceId])).rows[0]
        .state
    ).toBe(paid ? 'PartiallyFunded' : 'Cancelled');
    await expectCoreAudit(http.pool, 'contract.cancelled', order.contractId, {
      entity: 'contract',
      fromState: state,
      toState: 'Cancelled',
      reason: prepare.reason,
      actor: 'reviewer',
      context: 'staff',
    });
    if (paid) {
      expect(receipt.refunds[0]).toMatchObject({
        invoiceId: order.invoiceId,
        amount: '500000',
        state: 'Processing',
      });
      expect(await runWalletRefund(http.pool, receipt.refunds[0]!.id)).toBe('completed');
    }
    const detail = await fetch(`${http.base}/api/electricity/orders/${order.orderId}`, { headers });
    expect(detail.status, http.logs()).toBe(200);
    const customerDetail = (await detail.json()) as { submittedAt: string | null };
    expect(customerDetail).toMatchObject({
      electricityStatus: 'cancelled',
      financialStatus: paid ? 'refunded' : 'unpaid',
    });
    if (commercial === 'draft') expect(customerDetail.submittedAt).toBeNull();
    else expect(customerDetail.submittedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(await electricityTerminalEvidence(http.pool, order.contractId)).toEqual(before);
  }
);

async function rejectionCommand(order: { contractId: string; versionId: string }) {
  const response = await fetch(
    `${http.base}/api/admin/contracts/${order.contractId}/cancellation-preview?terminalAction=reject`,
    { headers: staffHeaders }
  );
  expect(response.status, http.logs()).toBe(200);
  const snapshot = (await response.json()) as {
    fingerprint: string;
    terminalAction: string;
    blockers: string[];
  };
  expect(snapshot.terminalAction).toBe('reject');
  expect(snapshot.blockers).toEqual([]);
  expect(JSON.stringify(snapshot)).not.toContain('PRIVATE');
  return {
    terminalAction: 'reject',
    expectedVersionId: order.versionId,
    expectedFingerprint: snapshot.fingerprint,
    reason: 'Reviewed pre-active rejection',
    refundDecision: { mode: 'full_wallet' },
    idempotencyKey: randomUUID(),
  };
}
async function rejectionSend(
  contractId: string,
  path: string,
  body?: unknown,
  actor = staffHeaders
) {
  return fetch(`${http.base}/api/admin/contracts/${contractId}/cancellations${path}`, {
    headers: actor,
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function rejectionFinance() {
  await http.pool.query(
    "INSERT INTO users(user_id,username,password_hash,is_staff) VALUES('second-finance','second-finance','test',true)"
  );
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('second-finance','role-finance')"
  );
  const session = randomUUID(),
    csrf = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline,step_up_verified_at,operating_context) VALUES($1,'second-finance',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes',NOW(),'staff')",
    [session, csrf, randomUUID()]
  );
  return {
    Cookie: 'barghsa_session=' + session,
    'X-CSRF-Token': csrf,
    'Content-Type': 'application/json',
  };
}
it.each(
  (
    [
      ['draft', 'Draft'],
      ['submitted', 'AwaitingStaffReview'],
      ['awaiting_staff_review', 'AwaitingStaffReview'],
      ['changes_requested', 'ChangesRequested'],
      ['approved', 'AwaitingCustomerAcceptance'],
      ['approved', 'Accepted'],
      ['approved', 'AwaitingSignature'],
      ['approved', 'Signed'],
    ] as const
  ).flatMap(([commercial, state]) =>
    [false, true].map((paid) => [commercial, state, paid, paid] as const)
  )
)(
  'reviewed rejection ends %s/%s with paid=%s and approval=%s across all invoices',
  async (commercial, state, paid, approval) => {
    const legacyCorrection = commercial === 'changes_requested' && paid;
    const order = await terminalElectricityFixture(
      legacyCorrection ? 'awaiting_staff_review' : commercial,
      legacyCorrection ? 'AwaitingStaffReview' : state,
      paid
    );
    if (paid)
      await http.pool.query(
        "INSERT INTO invoices(profile_id,contract_id,order_id,type,state,total_amount,paid_amount) VALUES($1,$2,$3,'manual','PartiallyFunded',500000,250000)",
        [input.profileId, order.contractId, order.orderId]
      );
    if (legacyCorrection) {
      await http.pool.query("UPDATE contracts SET state='ChangesRequested' WHERE id=$1", [
        order.contractId,
      ]);
      await http.pool.query(
        "UPDATE electricity_orders SET status='changes_requested' WHERE id=$1",
        [order.orderId]
      );
    }
    const original = await electricityTerminalEvidence(http.pool, order.contractId);
    await http.pool.query(
      "INSERT INTO app_config(key,value) VALUES('finance.dual_approval_threshold',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",
      [JSON.stringify({ threshold_irr: approval ? 100 : 0 })]
    );
    const command = await rejectionCommand(order),
      before = await correctionSnapshot(order.orderId, order.contractId);
    const prepared = await rejectionSend(order.contractId, '', command);
    expect(prepared.status, http.logs()).toBe(201);
    const intent = (await prepared.json()) as {
      id: string;
      terminalAction: string;
      status: string;
      approvalRequestId: string | null;
    };
    expect(intent.terminalAction).toBe('reject');
    expect(intent.status).toBe(approval ? 'awaiting_approval' : 'ready');
    const execution = { intentId: intent.id, idempotencyKey: randomUUID() };
    if (approval) {
      expect((await rejectionSend(order.contractId, '/execute', execution)).status).toBe(409);
      const request = (
        await http.pool.query('SELECT details FROM approval_requests WHERE id=$1', [
          intent.approvalRequestId,
        ])
      ).rows[0];
      expect(request.details.terminalAction).toBe('reject');
      const finance = await rejectionFinance();
      const approved = await fetch(
        `${http.base}/api/admin/approval-requests/${intent.approvalRequestId}/approve`,
        { method: 'POST', headers: finance, body: '{}' }
      );
      expect(approved.status, http.logs()).toBe(200);
    }
    const results = await Promise.all([
      rejectionSend(order.contractId, '/execute', execution),
      rejectionSend(order.contractId, '/execute', execution),
    ]);
    expect(
      results.map((r) => r.status),
      http.logs()
    ).toEqual([201, 201]);
    const receipts = (await Promise.all(results.map((r) => r.json()))) as Array<{
      state: string;
      refunds: Array<{ id: string; amount: string }>;
    }>;
    expect(receipts[0]).toEqual(receipts[1]);
    expect(receipts[0]!.state).toBe('Rejected');
    expect(receipts[0]!.refunds.map((r) => r.amount).sort()).toEqual(
      paid ? ['250000', '500000'] : []
    );
    expect(await electricityTerminalEvidence(http.pool, order.contractId)).toEqual(original);
    const persisted = (
      await http.pool.query(
        'SELECT e.status,c.state,c.cancelled_at,o.status AS root_status FROM electricity_orders e JOIN orders o ON o.id=e.id JOIN contracts c ON c.order_id=e.id WHERE e.id=$1',
        [order.orderId]
      )
    ).rows[0];
    expect(persisted).toEqual({
      status: 'rejected',
      state: 'Rejected',
      cancelled_at: null,
      root_status: 'CANCELLED',
    });
    expect(
      (await correctionSnapshot(order.orderId, order.contractId)).electricity_row.pricing_snapshot
    ).toEqual(before.electricity_row.pricing_snapshot);
    await expect(
      http.pool.query(
        "UPDATE orders SET snapshot_full_address='Changed terminal address' WHERE id=$1",
        [order.orderId]
      )
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      http.pool.query('UPDATE electricity_orders SET total_kwh=123 WHERE id=$1', [order.orderId])
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      http.pool.query(
        "INSERT INTO invoices(profile_id,contract_id,order_id,type,state,total_amount) VALUES($1,$2,$3,'manual','Draft',0)",
        [input.profileId, order.contractId, order.orderId]
      )
    ).rejects.toMatchObject({ code: '23514' });
    await expectCoreAudit(http.pool, 'electricity.order_review.reject', order.orderId, {
      entity: 'electricity_order',
      fromState: commercial,
      toState: 'rejected',
      reason: command.reason,
      actor: 'reviewer',
      context: 'staff',
    });
    const statusPath = `${http.base}/api/contracts/${order.contractId}/cancellation-status`;
    const status = await fetch(statusPath, { headers });
    expect(status.status, http.logs()).toBe(200);
    expect(await status.json()).toMatchObject({
      state: 'Rejected',
      financialStatus: paid ? 'refunds_pending' : 'closed',
      refundAmount: paid ? '750000' : '0',
    });
    await http.pool.query("DELETE FROM user_roles WHERE user_id='reviewer'");
    for (const refund of receipts[0]!.refunds) {
      expect(await runWalletRefund(http.pool, refund.id), http.logs()).toBe('completed');
      expect(await runWalletRefund(http.pool, refund.id)).toBe('deferred');
    }
    expect(
      (
        await http.pool.query(
          "SELECT count(*)::int AS count,COALESCE(sum(amount),0)::text AS amount FROM wallet_transactions WHERE wallet_id=$1 AND type='refund' AND state='Completed'",
          [input.profileId]
        )
      ).rows[0]
    ).toEqual({ count: paid ? 2 : 0, amount: paid ? '750000' : '0' });
    expect(await (await fetch(statusPath, { headers })).json()).toMatchObject({
      state: 'Rejected',
      financialStatus: 'closed',
      returnedAmount: paid ? '750000' : '0',
    });
    expect(
      (
        await http.pool.query(
          'SELECT count(*)::int AS n FROM contract_cancellations WHERE contract_id=$1',
          [order.contractId]
        )
      ).rows[0].n
    ).toBe(1);
    await http.pool.query(
      "INSERT INTO user_roles(user_id,role_id) VALUES('reviewer','role-legal-contracts')"
    );
    expect(
      (await rejectionSend(order.contractId, '', { ...command, reason: 'Different retry' })).status
    ).toBe(409);
  }
);
it('reviewed rejection ends an incomplete linked draft without inventing periods, snapshots, invoices or electricity linkage', async () => {
  const template = await submittedOrder(),
    orderId = randomUUID(),
    contractId = randomUUID(),
    versionId = randomUUID();
  const client = await http.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "INSERT INTO orders(id,user_id,profile_id,product_id,order_type,status,snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code) SELECT $1,user_id,profile_id,product_id,'electricity','PENDING',snapshot_province_id,snapshot_city_id,'PRIVATE draft address',snapshot_postal_code FROM orders WHERE id=$2",
      [orderId, template.orderId]
    );
    await client.query(
      'INSERT INTO electricity_orders(id,profile_id,status,settings_snapshot) VALUES($1,$2,\'draft\',\'{"PRIVATE":"raw settings"}\')',
      [orderId, input.profileId]
    );
    await client.query(
      "INSERT INTO contracts(id,profile_id,order_id,service_type,current_version_id) VALUES($1,$2,$3,'electricity',$4)",
      [contractId, input.profileId, orderId, versionId]
    );
    await client.query(
      `INSERT INTO contract_versions(id,contract_id,version_number,content,change_description,created_by) VALUES($1,$2,1,'{"text":"Retained incomplete draft"}','Retained incomplete draft','reviewer')`,
      [versionId, contractId]
    );
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
  const intake = await fetch(`${http.base}/api/admin/contracts/${contractId}/cancellation-status`, {
    headers: staffHeaders,
  });
  expect(intake.status, http.logs()).toBe(200);
  expect(await intake.json()).toMatchObject({
    serviceType: 'electricity',
    canCancel: true,
    canReject: true,
    refundAmount: '0',
  });
  const command = await rejectionCommand({ contractId, versionId }),
    prepared = await rejectionSend(contractId, '', command);
  expect(prepared.status, http.logs()).toBe(201);
  const intent = (await prepared.json()) as { id: string };
  expect(
    (
      await rejectionSend(contractId, '/execute', {
        intentId: intent.id,
        idempotencyKey: randomUUID(),
      })
    ).status,
    http.logs()
  ).toBe(201);
  expect(
    (
      await http.pool.query(
        'SELECT status,period_start,period_end,pricing_snapshot,submitted_at,submitted_by FROM electricity_orders WHERE id=$1',
        [orderId]
      )
    ).rows[0]
  ).toEqual({
    status: 'rejected',
    period_start: null,
    period_end: null,
    pricing_snapshot: null,
    submitted_at: null,
    submitted_by: null,
  });
  expect(
    (await http.pool.query('SELECT id FROM invoices WHERE order_id=$1', [orderId])).rows
  ).toEqual([]);
  expect(
    (await http.pool.query('SELECT id FROM electricity_contracts WHERE order_id=$1', [orderId]))
      .rows
  ).toEqual([]);
});

it('reviewed rejection requires the captured action, unchanged all-invoice facts and current financial approver', async () => {
  const order = await terminalElectricityFixture('approved', 'Accepted', true);
  await http.pool.query(
    "INSERT INTO app_config(key,value) VALUES('finance.dual_approval_threshold','{\"threshold_irr\":100}') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value"
  );
  const command = await rejectionCommand(order),
    before = await correctionSnapshot(order.orderId, order.contractId);
  expect(
    (await rejectionSend(order.contractId, '', { ...command, terminalAction: 'cancel' })).status
  ).toBe(409);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
  const prepared = await rejectionSend(order.contractId, '', command);
  expect(prepared.status, http.logs()).toBe(201);
  const intent = (await prepared.json()) as { id: string; approvalRequestId: string };
  const finance = await rejectionFinance();
  expect(
    (
      await fetch(`${http.base}/api/admin/approval-requests/${intent.approvalRequestId}/approve`, {
        method: 'POST',
        headers: finance,
        body: '{}',
      })
    ).status
  ).toBe(200);
  const execution = { intentId: intent.id, idempotencyKey: randomUUID() };
  await http.pool.query("DELETE FROM user_roles WHERE user_id='second-finance'");
  const staged = await correctionSnapshot(order.orderId, order.contractId);
  expect((await rejectionSend(order.contractId, '/execute', execution)).status).toBe(409);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(staged);
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('second-finance','role-finance')"
  );
  await http.pool.query(
    "INSERT INTO invoices(profile_id,contract_id,order_id,type,state,total_amount) VALUES($1,$2,$3,'manual','Unpaid',1)",
    [input.profileId, order.contractId, order.orderId]
  );
  const changed = await correctionSnapshot(order.orderId, order.contractId);
  expect((await rejectionSend(order.contractId, '/execute', execution)).status).toBe(409);
  expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(changed);
  expect(
    (
      await http.pool.query('SELECT contract_id FROM contract_cancellations WHERE contract_id=$1', [
        order.contractId,
      ])
    ).rows
  ).toEqual([]);
});
it('reviewed rejection rolls back terminal rows, execution evidence, refund jobs and notification on mandatory audit failure', async () => {
  const order = await terminalElectricityFixture(
      'awaiting_staff_review',
      'AwaitingStaffReview',
      true
    ),
    command = await rejectionCommand(order);
  const prepared = await rejectionSend(order.contractId, '', command);
  expect(prepared.status).toBe(201);
  const intent = (await prepared.json()) as { id: string };
  const execution = { intentId: intent.id, idempotencyKey: randomUUID() };
  const before = await correctionSnapshot(order.orderId, order.contractId);
  await http.pool.query(
    `CREATE FUNCTION fail_reviewed_rejection_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event='electricity.order_review.reject' THEN RAISE EXCEPTION 'audit unavailable'; END IF; RETURN NEW; END $$;CREATE TRIGGER fail_reviewed_rejection_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION fail_reviewed_rejection_audit()`
  );
  try {
    expect((await rejectionSend(order.contractId, '/execute', execution)).status).toBe(500);
    expect(await correctionSnapshot(order.orderId, order.contractId)).toEqual(before);
    expect(
      (
        await http.pool.query(
          'SELECT contract_id FROM contract_cancellations WHERE contract_id=$1',
          [order.contractId]
        )
      ).rows
    ).toEqual([]);
    expect(
      (await http.pool.query('SELECT id FROM refunds WHERE invoice_id=$1', [order.invoiceId])).rows
    ).toEqual([]);
    expect((await http.pool.query('SELECT refund_id FROM refund_retry_jobs')).rows).toEqual([]);
  } finally {
    await http.pool.query(
      'DROP TRIGGER fail_reviewed_rejection_audit ON audit_log;DROP FUNCTION fail_reviewed_rejection_audit()'
    );
  }
  expect((await rejectionSend(order.contractId, '/execute', execution)).status, http.logs()).toBe(
    201
  );
});

it('rejects legacy cancellation of a native submitted order without bypassing its review or financial engine', async () => {
  const order = await submittedOrder();
  await expectProtectedLegacyCancellation(http.pool, () =>
    fetch(`${http.base}/api/orders/${order.orderId}/cancel`, { method: 'POST', headers })
  );
  expect(
    (await http.pool.query('SELECT status FROM electricity_orders WHERE id=$1', [order.orderId]))
      .rows[0].status
  ).toBe('awaiting_staff_review');
});

it('does not treat an unrelated contract invoice as the order’s initial funding evidence', async () => {
  const submitted = await post('orders/simple', input);
  expect(submitted.status, http.logs()).toBe(201);
  const result = (await submitted.json()) as { contractId: string; invoiceId: string };
  const scope = (
    await http.pool.query(
      'SELECT id,profile_id,order_id,current_version_id AS version_id FROM contracts WHERE id=$1',
      [result.contractId]
    )
  ).rows[0];
  const client = await http.pool.connect();
  try {
    await client.query('BEGIN');
    expect(await loadElectricityInitialInvoice(client, scope, 'SHARE')).toMatchObject({
      id: result.invoiceId,
      state: 'Unpaid',
      paid_amount: '0',
      refunded_amount: '0',
    });
    expect(
      await loadElectricityInitialInvoice(client, { ...scope, profile_id: randomUUID() }, 'UPDATE')
    ).toBeNull();
    expect(
      await loadElectricityInitialInvoice(client, { ...scope, version_id: randomUUID() })
    ).toBeNull();
    expect(await loadElectricityInitialInvoice(client, { ...scope, id: randomUUID() })).toBeNull();
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

it('returns the ordered delivery periods and advanced settings through the authenticated API', async () => {
  const periods = `${http.base}/api/electricity/periods`;
  const read = (mode: string) => fetch(`${periods}/${mode}`, { headers });
  const result = await read('simple');
  expect(result.status, http.logs()).toBe(200);
  const { periods: choices } = (await result.json()) as {
    periods: { key: string; start: string; end: string }[];
  };
  expect(choices.map(({ key }) => key)).toEqual([
    'current_month',
    'next_month',
    'current_week',
    'next_week',
    'week_after_next',
  ]);
  expect(choices[0]?.end).toBe(choices[1]?.start);
  expect(choices[2]?.end).toBe(choices[3]?.start);
  expect(choices[3]?.end).toBe(choices[4]?.start);
  const valid = await read('advanced');
  expect(valid.status, http.logs()).toBe(200);
  expect(await valid.json()).toEqual({
    limits: { leadTimeDays: expect.any(Number), maxContractDuration: expect.any(Number) },
    mandatoryGreenEnabled: expect.any(Boolean),
  });
  await http.pool.query(
    "INSERT INTO app_config(key,value) VALUES('electricity.contract_limits','42') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value"
  );
  expect((await read('advanced')).status).toBe(503);
});

it('rejects electricity previews outside the owned legal profile and accepted delivery period', async () => {
  const basic = { profileId: input.profileId, period: 'next_week', totalKwh: '10' };
  const wrongProfile = await post('preview/simple', { ...basic, profileId: randomUUID() });
  expect(wrongProfile.status, http.logs()).toBe(404);
  const { id: person } = (
    await http.pool.query<{ id: string }>(
      `INSERT INTO profiles(user_id,profile_type,status) VALUES('buyer','INDIVIDUAL','ACTIVE') RETURNING id`
    )
  ).rows[0]!;
  const wrongKind = await post('preview/simple', { ...basic, profileId: person });
  expect(wrongKind.status, http.logs()).toBe(400);
  const wrongPeriod = await post('preview/advanced', {
    profileId: input.profileId,
    startAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    endAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    quantities: { thermal: '10' },
  });
  expect(wrongPeriod.status, http.logs()).toBe(400);
  const counts = await http.pool.query(
    `SELECT (SELECT count(*)::int FROM orders) AS orders,
      (SELECT count(*)::int FROM invoices) AS invoices,
      (SELECT count(*)::int FROM electricity_order_submissions) AS submissions`
  );
  expect(counts.rows).toEqual([{ orders: 0, invoices: 0, submissions: 0 }]);
});
