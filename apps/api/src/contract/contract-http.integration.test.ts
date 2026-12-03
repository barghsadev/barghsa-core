import { expectContractCustomerDelivery } from '../test/contract-notification-proof.js';
import { expectCoreAudit } from '../test/core-audit.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { startHttpFixture } from '../test/http-fixture.js';
import { readAfterStaffSessionExpires } from '../test/staff-read-expiry.js';
import type { ContractService } from './contract.service.js';
import { contractJourneyEffects } from '../test/contract-journey-http-proof.js';
type ProfileOptions = {
  profiles: Array<{ id: string; title: string; profileType: string }>;
  nextBefore: string | null;
};
type OrderOptions = {
  orders: Array<{
    id: string;
    serviceType: string;
    createdAt: string;
    productTitle: { en: string | null; fa: string | null };
  }>;
  nextBefore: string | null;
};
type ContractDto = Awaited<ReturnType<ContractService['get']>>;
let http: Awaited<ReturnType<typeof startHttpFixture>>;
const headers: Record<string, Record<string, string>> = {};
beforeAll(async () => {
  http = await startHttpFixture(process.env.TEST_DATABASE_URL!);
  for (const [user, role] of [
    ['contract-legal', 'role-legal-contracts'],
    ['contract-support', 'role-customer-support'],
  ]) {
    await http.pool.query(
      "INSERT INTO users(user_id,username,password_hash,is_staff) VALUES($1,$1,'test',true)",
      [user]
    );
    await http.pool.query('INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)', [user, role]);
    const session = randomUUID(),
      csrf = randomUUID();
    await http.pool.query(
      "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline,step_up_verified_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes',NOW()-INTERVAL '1 second')",
      [session, user, csrf, randomUUID()]
    );
    headers[user!] = {
      Cookie: `barghsa_session=${session}`,
      'X-CSRF-Token': csrf,
      'Content-Type': 'application/json',
    };
  }
}, 40_000);
afterAll(async () => {
  await http?.close();
});
beforeEach(async () => {
  await http.pool.query(
    "UPDATE sessions SET step_up_verified_at=NOW()-INTERVAL '1 second' WHERE user_id='contract-legal'"
  );
  await http.pool.query(
    "INSERT INTO user_roles(user_id,role_id) VALUES('contract-legal','role-legal-contracts') ON CONFLICT DO NOTHING"
  );
});
async function profile(): Promise<string> {
  const user = randomUUID(),
    id = randomUUID();
  await http.pool.query("INSERT INTO users(user_id,username,password_hash) VALUES($1,$1,'test')", [
    user,
  ]);
  await http.pool.query('INSERT INTO profiles(id,user_id) VALUES($1,$2)', [id, user]);
  return id;
}
async function input() {
  return {
    profileId: await profile(),
    serviceType: 'electricity',
    content: { price: '9007199254740993', termMonths: 12 },
    changeDescription: 'Initial draft',
    idempotencyKey: randomUUID(),
  };
}
function send(path = '', method = 'GET', body?: unknown, user = 'contract-legal') {
  return fetch(http.base + '/api/admin/contracts' + path, {
    method,
    headers: headers[user]!,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
async function create(body?: Awaited<ReturnType<typeof input>>) {
  const response = await send('', 'POST', body ?? (await input()));
  expect(response.status).toBe(201);
  return (await response.json()) as ContractDto;
}
it('withholds contract authoring options when staff authority expires during the read', async () => {
  const id = await profile();
  const title = `Contract authoring expiry ${randomUUID()}`;
  await http.pool.query('UPDATE profiles SET title=$2 WHERE id=$1', [id, title]);
  const path = '/authoring-options?search=' + encodeURIComponent(title);
  const current = await send(path);
  expect(current.status, http.logs()).toBe(200);
  expect(await current.json()).toMatchObject({ profiles: [{ id, title }] });
  const denied = await readAfterStaffSessionExpires(
    http.pool,
    'contract-legal',
    (headers) => fetch(http.base + '/api/admin/contracts' + path, { headers }),
    (client) => client.query('LOCK TABLE profiles IN ACCESS EXCLUSIVE MODE'),
    'FROM profiles WHERE NOT archived'
  );
  expect(denied.status, http.logs()).toBe(401);
  const body = await denied.text();
  expect(body).not.toContain(title);
  expect(body).not.toContain(id);
}, 12000);

function edit(row: ContractDto) {
  return {
    expectedVersionId: row.currentVersionId,
    content: { price: '200' },
    changeDescription: 'Reprice draft',
    idempotencyKey: randomUUID(),
  };
}
type FeedbackDto = {
  error: { code: string; message: string; correlationId: string; fields?: string[] };
};
async function feedback(response: Response, status: number, fields?: string[], code?: string) {
  expect(response.status).toBe(status);
  const body = (await response.json()) as FeedbackDto;
  expect(body.error.message).toEqual(expect.any(String));
  expect(body.error.correlationId).toBe(response.headers.get('x-correlation-id'));
  if (fields) expect(body.error).toMatchObject({ code: 'VALIDATION:INPUT:INVALID', fields });
  else expect(body.error.fields).toBeUndefined();
  if (code) expect(body.error.code).toBe(code);
  expect(JSON.stringify(body)).not.toContain('PRIVATE');
}
async function authoringEffects(contractId: string, profileId: string) {
  return {
    journey: await contractJourneyEffects(http.pool, contractId, profileId),
    profileContracts: (
      await http.pool.query('SELECT * FROM contracts WHERE profile_id=$1 ORDER BY id', [profileId])
    ).rows,
    amendments: (
      await http.pool.query(
        'SELECT * FROM contract_amendments WHERE contract_id=$1 ORDER BY version_id',
        [contractId]
      )
    ).rows,
    createKeys: (
      await http.pool.query(
        "SELECT * FROM idempotency_keys WHERE entity_type='contract_create' AND response->'request'->>'profileId'=$1::text ORDER BY idempotency_key",
        [profileId]
      )
    ).rows,
  };
}
async function authoringFeedback(
  path: string,
  method: 'POST' | 'PATCH',
  body: Record<string, unknown>,
  profileId: string,
  contractId: string | null
) {
  const resource = contractId ?? randomUUID();
  const before = await authoringEffects(resource, profileId);
  const invalid = { ...body, changeDescription: ' ' };
  const context = { initialInvoiceId: null, serviceStartsAt: null };
  for (const [value, fields] of [
    [invalid, ['changeDescription']],
    [
      { ...body, activationContext: { ...context, initialInvoiceId: 'PRIVATE' } },
      ['initialInvoiceId'],
    ],
    [
      { ...body, activationContext: { ...context, serviceStartsAt: 'PRIVATE' } },
      ['serviceStartsAt'],
    ],
    [{ ...body, activationContext: { ...context, serviceEndsAt: 'PRIVATE' } }, ['serviceEndsAt']],
    [
      { ...body, content: { commercialValue: { kind: 'fixed', amountIrr: '1.5' } } },
      ['commercialValueAmountIrr'],
    ],
    [
      { ...body, content: { commercialValue: { kind: 'variable', description: ' ' } } },
      ['commercialValueDescription'],
    ],
  ] as const)
    await feedback(await send(path, method, value), 400, [...fields]);
  for (const value of [
    { ...invalid, idempotencyKey: 'PRIVATE' },
    { ...invalid, privateExtra: 'PRIVATE' },
    { ...invalid, content: { commercialValue: { kind: 'PRIVATE', privateExtra: 'PRIVATE' } } },
    { ...invalid, ...(contractId ? { expectedVersionId: 'PRIVATE' } : { profileId: 'PRIVATE' }) },
  ])
    await feedback(await send(path, method, value), 400, undefined, 'VALIDATION:PARSE:ZOD_ERROR');
  await feedback(await send(path, method, invalid, 'contract-support'), 403);
  await feedback(
    await send(
      contractId ? path.replace(contractId, randomUUID()) : path,
      method,
      contractId ? invalid : { ...invalid, profileId: randomUUID() }
    ),
    404
  );
  try {
    await http.pool.query('UPDATE profiles SET archived=true WHERE id=$1', [profileId]);
    await feedback(await send(path, method, invalid), 409);
  } finally {
    await http.pool.query('UPDATE profiles SET archived=false WHERE id=$1', [profileId]);
  }
  const role = (
    await http.pool.query<{ permissions: string }>(
      "SELECT permissions FROM staff_roles WHERE role_id='role-legal-contracts'"
    )
  ).rows[0]!;
  const session = (
    await http.pool.query<{ step_up_verified_at: Date | null }>(
      "SELECT step_up_verified_at FROM sessions WHERE user_id='contract-legal'"
    )
  ).rows[0]!;
  try {
    await http.pool.query(
      "UPDATE sessions SET step_up_verified_at=NULL WHERE user_id='contract-legal'"
    );
    await feedback(await send(path, method, invalid), 403);
    await http.pool.query(
      "UPDATE sessions SET step_up_verified_at=$1 WHERE user_id='contract-legal'",
      [session.step_up_verified_at]
    );
    await http.pool.query(
      "UPDATE staff_roles SET permissions=$1 WHERE role_id='role-legal-contracts'",
      [JSON.stringify(['contracts:read'])]
    );
    await feedback(await send(path, method, invalid), 403);
    await http.pool.query(
      "UPDATE staff_roles SET permissions=$1 WHERE role_id='role-legal-contracts'",
      [JSON.stringify(['contracts:write'])]
    );
    await feedback(await send(path, method, invalid), 400, ['changeDescription']);
  } finally {
    await http.pool.query(
      "UPDATE staff_roles SET permissions=$1 WHERE role_id='role-legal-contracts'",
      [role.permissions]
    );
    await http.pool.query(
      "UPDATE sessions SET step_up_verified_at=$1 WHERE user_id='contract-legal'",
      [session.step_up_verified_at]
    );
  }
  expect(await authoringEffects(resource, profileId)).toEqual(before);
}
it('limits draft profile lookup to contract writers, active names and stable pages', async () => {
  const prefix = 'DraftLookup-' + randomUUID();
  await http.pool.query(
    `INSERT INTO users(user_id,username,password_hash)
    SELECT $1 || n, $1 || n, 'test' FROM generate_series(1,52) n`,
    [prefix]
  );
  await http.pool.query(
    `INSERT INTO profiles(id,user_id,title,archived)
    SELECT gen_random_uuid(), $1 || n, $1 || n, n=52 FROM generate_series(1,52) n`,
    [prefix]
  );
  const url = '/authoring-options?search=' + encodeURIComponent(prefix);
  expect((await fetch(http.base + '/api/admin/contracts' + url)).status).toBe(401);
  expect((await send(url, 'GET', undefined, 'contract-support')).status).toBe(403);
  const first = await send(url);
  expect(first.status).toBe(200);
  const page = (await first.json()) as ProfileOptions;
  expect(page.profiles).toHaveLength(50);
  expect(page.nextBefore).toBe(page.profiles[49]!.id);
  expect(Object.keys(page.profiles[0]!).sort()).toEqual(['id', 'profileType', 'title']);
  const second = (await (await send(url + '&before=' + page.nextBefore)).json()) as ProfileOptions;
  expect(second.profiles).toHaveLength(1);
  expect(second.nextBefore).toBeNull();
  expect(
    new Set([...page.profiles, ...second.profiles].map((p: { id: string }) => p.id)).size
  ).toBe(51);
  const match = page.profiles[0]!;
  const title = 'علی‌ کاوه ۴۲';
  await http.pool.query('UPDATE profiles SET title=$2 WHERE id=$1', [match.id, title]);
  for (const search of ['كاوه 42 علی', match.id, match.id.slice(-8)]) {
    const result = (await (
      await send('/authoring-options?search=' + encodeURIComponent(search))
    ).json()) as ProfileOptions;
    expect(result.profiles).toContainEqual({ ...match, title });
  }
  const unfiltered = await send('/authoring-options');
  expect(unfiltered.status).toBe(200);
  expect(((await unfiltered.json()) as ProfileOptions).profiles).toHaveLength(50);
  expect(
    ((await (await send('/authoring-options?search=%25')).json()) as ProfileOptions).profiles
  ).toEqual([]);
  for (const query of [
    'profileId=no',
    'before=no',
    'extra=1',
    'serviceType=solar',
    `profileId=${page.profiles[0]!.id}&serviceType=unknown`,
    'search=' + 'x'.repeat(101),
  ])
    expect((await send('/authoring-options?' + query)).status).toBe(400);
});

it('pages draft order options within the selected profile and excludes cancelled orders', async () => {
  const id = await profile(),
    other = await profile();
  const user = (await http.pool.query('SELECT user_id FROM profiles WHERE id=$1', [id])).rows[0]
    .user_id;
  const product = (
    await http.pool.query(
      "INSERT INTO products(type,title) VALUES('hardware',$1::jsonb) RETURNING id",
      [JSON.stringify({ en: 'Green electricity', fa: 'برق سبز' })]
    )
  ).rows[0].id;
  await http.pool.query(
    `INSERT INTO orders(id,user_id,profile_id,product_id,order_type,status,snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code)
    SELECT gen_random_uuid(),$1,CASE WHEN n=53 THEN $3::uuid ELSE $2::uuid END,$4,
      CASE WHEN n=54 THEN 'solar' ELSE 'electricity' END,
      CASE WHEN n=52 THEN 'CANCELLED' ELSE 'PENDING' END,'p','c','address','1234567890'
    FROM generate_series(1,54) n`,
    [user, id, other, product]
  );
  const profileUrl = '/authoring-options?profileId=' + id;
  const url = profileUrl + '&serviceType=electricity';
  const first = (await (await send(url)).json()) as OrderOptions;
  expect(first.orders).toHaveLength(50);
  expect(first.nextBefore).toBe(first.orders[49]!.id);
  expect(first.orders[0]).toMatchObject({
    serviceType: 'electricity',
    createdAt: expect.any(String),
    productTitle: { en: 'Green electricity', fa: 'برق سبز' },
  });
  const second = (await (await send(url + '&before=' + first.nextBefore)).json()) as OrderOptions;
  expect(second.orders).toHaveLength(1);
  expect(second.nextBefore).toBeNull();
  expect(new Set([...first.orders, ...second.orders].map((o: { id: string }) => o.id)).size).toBe(
    51
  );
  expect(
    [...first.orders, ...second.orders].every(({ serviceType }) => serviceType === 'electricity')
  ).toBe(true);
  const solar = (await (await send(profileUrl + '&serviceType=solar')).json()) as OrderOptions;
  expect(solar.orders).toEqual([expect.objectContaining({ serviceType: 'solar' })]);
  expect(solar.nextBefore).toBeNull();
  const legacy = (await (await send(profileUrl)).json()) as OrderOptions;
  expect(legacy.orders).toHaveLength(50);
  expect(legacy.nextBefore).toBe(legacy.orders[49]!.id);
  expect(
    ((await (await send('/authoring-options?profileId=' + randomUUID())).json()) as OrderOptions)
      .orders
  ).toEqual([]);
});
it('lists only eligible invoice references for a current draft and its order', async () => {
  const draft = await input();
  const order = randomUUID();
  const product = (
    await http.pool.query(
      "INSERT INTO products(type,title) VALUES('hardware',$1::jsonb) RETURNING id",
      [JSON.stringify({ en: 'Contract invoice lookup', fa: 'انتخاب صورتحساب قرارداد' })]
    )
  ).rows[0].id;
  await http.pool.query(
    `INSERT INTO orders(id,user_id,profile_id,product_id,order_type,status,
       snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code)
     SELECT $1, p.user_id, p.id, $3, 'electricity','PENDING','p','c','address','1234567890'
     FROM profiles p
     WHERE p.id=$2`,
    [order, draft.profileId, product]
  );
  const response = await send('', 'POST', { ...draft, orderId: order });
  expect(response.status, http.logs()).toBe(201);
  const row = (await response.json()) as ContractDto;
  const other = await create({ ...(await input()), profileId: draft.profileId });
  const path = `/${row.id}/activation/invoice-options?versionId=${row.currentVersionId}`;
  expect((await send(path, 'GET', undefined, 'contract-support')).status).toBe(403);
  expect((await send(path.replace(row.currentVersionId, randomUUID()))).status).toBe(404);
  expect((await send(path + '&before=no')).status).toBe(400);
  const direct = randomUUID(),
    orderInvoice = randomUUID();
  await http.pool.query(
    `INSERT INTO invoices(id,profile_id,order_id,contract_id,state,total_amount) VALUES
     ($1,$3,NULL,$4,'Unpaid',9007199254740999),
     ($2,$3,$5,NULL,'Unpaid',100),
     (gen_random_uuid(),$3,NULL,$4,'Cancelled',100),
     (gen_random_uuid(),$3,$5,$6,'Unpaid',100)`,
    [direct, orderInvoice, draft.profileId, row.id, order, other.id]
  );
  const result = await send(path);
  expect(result.status, http.logs()).toBe(200);
  expect(await result.json()).toEqual({
    contractId: row.id,
    versionId: row.currentVersionId,
    profileId: draft.profileId,
    invoices: [direct, orderInvoice]
      .sort()
      .reverse()
      .map((id) => ({ id, createdAt: expect.any(String) })),
    nextBefore: null,
  });
  const earlier = await send(path + '&before=' + [direct, orderInvoice].sort().at(-1));
  expect(((await earlier.json()) as { invoices: unknown }).invoices).toEqual([
    { id: [direct, orderInvoice].sort()[0], createdAt: expect.any(String) },
  ]);
});
it('reads an exact cancellation financial snapshot without changing the contract or refunds', async () => {
  const row = await create();
  const invoiceId = randomUUID(),
    unrelated = randomUUID();
  const otherContract = await create({ ...(await input()), profileId: row.profileId });
  await http.pool.query(
    "INSERT INTO invoices(id,profile_id,contract_id,state,total_amount,paid_amount,refunded_amount) VALUES($1,$2,$3,'Paid',9007199254740999,9007199254740999,3),($4,$2,$5,'Paid',123,123,0)",
    [invoiceId, row.profileId, row.id, unrelated, otherContract.id]
  );
  const refund = (
    await http.pool.query(
      "INSERT INTO refunds(invoice_id,profile_id,amount,destination,idempotency_key) VALUES($1,$2,5,'wallet',$3) RETURNING id",
      [invoiceId, row.profileId, randomUUID()]
    )
  ).rows[0]!;
  const first = await send('/' + row.id + '/cancellation-preview');
  expect(first.status).toBe(200);
  const snapshot = (await first.json()) as Awaited<
    ReturnType<ContractService['cancellationPreview']>
  >;
  expect(snapshot).toMatchObject({
    contractId: row.id,
    versionId: row.currentVersionId,
    state: 'Draft',
    refundableAmount: '9007199254740996',
    availableRefundAmount: '9007199254740991',
    mandatoryWalletReturn: true,
    blockers: ['refund_in_progress'],
  });
  expect(snapshot.invoices).toHaveLength(1);
  expect(snapshot.invoices[0]!.pendingRefunds).toEqual([
    { id: refund.id, amount: '5', state: 'Requested', destination: 'wallet' },
  ]);
  const repeated = (await (
    await send('/' + row.id + '/cancellation-preview')
  ).json()) as typeof snapshot;
  expect(repeated.fingerprint).toBe(snapshot.fingerprint);
  expect(
    (await http.pool.query('SELECT state FROM contracts WHERE id=$1', [row.id])).rows[0].state
  ).toBe('Draft');
  expect(
    (await http.pool.query('SELECT state FROM refunds WHERE id=$1', [refund.id])).rows[0].state
  ).toBe('Requested');
  expect(
    (await send('/' + row.id + '/cancellation-preview', 'GET', undefined, 'contract-support'))
      .status
  ).toBe(403);
  expect(
    (await fetch(http.base + '/api/admin/contracts/' + row.id + '/cancellation-preview')).status
  ).toBe(401);
});
it('rejects unknown or malformed cancellation preview identities', async () => {
  expect((await send('/' + randomUUID() + '/cancellation-preview')).status).toBe(404);
  expect((await send('/not-a-contract/cancellation-preview')).status).toBe(400);
});
it('blocks inconsistent cross-profile invoice associations without exposing those amounts', async () => {
  const row = await create();
  await http.pool.query(
    "INSERT INTO invoices(profile_id,contract_id,state,total_amount,paid_amount) VALUES($1,$2,'Paid',912345,912345)",
    [await profile(), row.id]
  );
  const response = await send('/' + row.id + '/cancellation-preview');
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    invoices: [],
    paidAmount: '0',
    associationConflict: true,
    blockers: ['invoice_identity_conflict'],
  });
});
it('creates and reads exact full snapshots and immutable version metadata', async () => {
  const capturedCreate = await input();
  await authoringFeedback('', 'POST', capturedCreate, capturedCreate.profileId, null);
  const createdResponse = await send('', 'POST', capturedCreate);
  expect(createdResponse.status).toBe(201);
  const savedCreate = (await createdResponse.json()) as ContractDto;
  const createEffects = await authoringEffects(savedCreate.id, savedCreate.profileId);
  try {
    await http.pool.query('UPDATE profiles SET archived=true WHERE id=$1', [savedCreate.profileId]);
    const replay = await send('', 'POST', capturedCreate);
    expect(replay.status).toBe(201);
    expect(await replay.json()).toEqual(savedCreate);
    expect(await authoringEffects(savedCreate.id, savedCreate.profileId)).toEqual(createEffects);
  } finally {
    await http.pool.query('UPDATE profiles SET archived=false WHERE id=$1', [
      savedCreate.profileId,
    ]);
  }
  const row = await create();
  expect(row).toMatchObject({
    state: 'Draft',
    currentVersion: {
      versionNumber: 1,
      content: { price: '9007199254740993' },
      createdBy: 'contract-legal',
    },
  });
  expect((await send('/' + row.id)).status).toBe(200);
  await authoringFeedback('/' + row.id, 'PATCH', edit(row), row.profileId, row.id);
  const changed = await send('/' + row.id, 'PATCH', edit(row));
  expect(changed.status).toBe(200);
  const next = (await changed.json()) as ContractDto;
  await expectCoreAudit(http.pool, 'contract.created', row.id, {
    entity: 'contract',
    fromState: null,
    toState: 'Draft',
    reason: 'Initial draft',
    actor: 'contract-legal',
    context: 'staff',
  });

  await expectCoreAudit(http.pool, 'contract.version_created', row.id, {
    entity: 'contract',
    fromState: 'Draft',
    toState: 'Draft',
    reason: 'Reprice draft',
    actor: 'contract-legal',
    context: 'staff',
  });

  expect(next.currentVersion).toMatchObject({ versionNumber: 2, content: { price: '200' } });
  const old = await send('/' + row.id + '/versions/' + row.currentVersionId);
  expect(await old.json()).toEqual({
    ...row.currentVersion,
    history: [
      expect.objectContaining({
        event: 'contract.created',
        actorType: 'staff',
        reason: 'Initial draft',
      }),
    ],
    historyTruncated: false,
  });
  const list = (await (await send('/' + row.id + '/versions')).json()) as {
    versions: Array<{ versionNumber: number; content?: unknown }>;
    nextBefore: number | null;
  };
  expect(list.versions.map((v) => v.versionNumber)).toEqual([2, 1]);
  expect(list.versions[0]?.content).toBeUndefined();
  expect(list.nextBefore).toBeNull();
  const cursor = (await (await send('/' + row.id + '/versions?before=2')).json()) as typeof list;
  expect(cursor.versions.map((v) => v.versionNumber)).toEqual([1]);
  expect(
    (
      await http.pool.query(
        "SELECT event FROM audit_log WHERE metadata::jsonb->>'contractId'=$1 ORDER BY created_at",
        [row.id]
      )
    ).rows.map((r) => r.event)
  ).toEqual(['contract.created', 'contract.version_created']);
  await expectContractCustomerDelivery(http.pool, row.id, row.currentVersionId, 'contract.created');
});
it('drafts one idempotent amendment without replacing the active accepted version', async () => {
  const body = { ...(await input()), serviceType: 'savings' };
  const base = await create(body);
  await http.pool.query("UPDATE contracts SET state='AwaitingStaffReview' WHERE id=$1", [base.id]);
  await http.pool.query(
    "INSERT INTO contract_publications(contract_id,version_id,published_by) VALUES($1,$2,'contract-legal')",
    [base.id, base.currentVersionId]
  );
  await http.pool.query(
    "INSERT INTO contract_acceptances(contract_id,version_id,accepted_by) VALUES($1,$2,'contract-legal')",
    [base.id, base.currentVersionId]
  );
  await http.pool.query('INSERT INTO contract_activations(contract_id,version_id) VALUES($1,$2)', [
    base.id,
    base.currentVersionId,
  ]);
  const draft = {
    expectedVersionId: base.currentVersionId,
    content: { price: '300', termMonths: 24 },
    changeDescription: 'Extend term',
    idempotencyKey: randomUUID(),
  };
  await authoringFeedback('/' + base.id + '/amendments', 'POST', draft, base.profileId, base.id);
  const response = await send('/' + base.id + '/amendments', 'POST', draft);
  expect(response.status).toBe(201);
  const result = (await response.json()) as ContractDto;
  expect(result).toMatchObject({
    state: 'Active',
    currentVersionId: base.currentVersionId,
    pendingAmendment: {
      baseVersionId: base.currentVersionId,
      state: 'Draft',
    },
  });
  expect(result.pendingAmendment?.versionId).not.toBe(base.currentVersionId);
  expect(await (await send('/' + base.id + '/amendments', 'POST', draft)).json()).toEqual(result);
  expect(
    (await send('/' + base.id + '/amendments', 'POST', { ...draft, idempotencyKey: randomUUID() }))
      .status
  ).toBe(409);
  expect(
    (
      await send('/' + base.id + '/amendments', 'POST', {
        ...draft,
        expectedVersionId: randomUUID(),
        idempotencyKey: randomUUID(),
      })
    ).status
  ).toBe(409);
  expect(
    (
      await send(
        '/' + base.id + '/amendments',
        'POST',
        { ...draft, idempotencyKey: randomUUID() },
        'contract-support'
      )
    ).status
  ).toBe(403);
  const amendmentVersion = (await (
    await send('/' + base.id + '/versions/' + result.pendingAmendment!.versionId)
  ).json()) as { content: unknown };
  expect(amendmentVersion.content).toEqual(draft.content);
  const reread = (await (await send('/' + base.id)).json()) as ContractDto;
  expect(reread.pendingAmendment).toEqual(result.pendingAmendment);
});
it('replays concurrent create and edit requests exactly once', async () => {
  const body = await input();
  const responses = await Promise.all([send('', 'POST', body), send('', 'POST', body)]);
  expect(responses.map((r) => r.status)).toEqual([201, 201]);
  const row = (await responses[0]!.json()) as ContractDto;
  expect(await responses[1]!.json()).toEqual(row);
  const change = edit(row);
  const edits = await Promise.all([
    send('/' + row.id, 'PATCH', change),
    send('/' + row.id, 'PATCH', change),
  ]);
  expect(edits.map((r) => r.status)).toEqual([200, 200]);
  expect(await edits[0]!.json()).toEqual(await edits[1]!.json());
  expect(
    (await http.pool.query('SELECT count(*) FROM contract_versions WHERE contract_id=$1', [row.id]))
      .rows[0].count
  ).toBe('2');
  expect((await send('', 'POST', { ...body, content: { price: 'different' } })).status).toBe(409);
  expect(
    (await send('/' + row.id, 'PATCH', { ...change, content: { price: 'different' } })).status
  ).toBe(409);
});
it('rejects competing edits and preserves the winning full snapshot', async () => {
  const row = await create();
  const results = await Promise.all([
    send('/' + row.id, 'PATCH', edit(row)),
    send('/' + row.id, 'PATCH', { ...edit(row), content: { price: '300' } }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const winner = await results.find((r) => r.status === 200)!.json();
  expect(await (await send('/' + row.id)).json()).toEqual({
    ...(winner as ContractDto),
    history: [
      expect.objectContaining({
        event: 'contract.version_created',
        actorType: 'staff',
        reason: 'Reprice draft',
      }),
    ],
    historyTruncated: false,
  });
});
it('does not create a version for reordered but unchanged content', async () => {
  const row = await create();
  const result = await send('/' + row.id, 'PATCH', {
    ...edit(row),
    content: { termMonths: 12, price: '9007199254740993' },
  });
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual(row);
});
it('rejects archived-profile mutations but preserves successful retry results', async () => {
  const body = await input(),
    row = await create(body);
  await http.pool.query('UPDATE profiles SET archived=true WHERE id=$1', [body.profileId]);
  expect((await send('', 'POST', { ...body, idempotencyKey: randomUUID() })).status).toBe(409);
  expect((await send('/' + row.id, 'PATCH', edit(row))).status).toBe(409);
  expect(await (await send('', 'POST', body)).json()).toEqual(row);
});
it.each([
  'AwaitingStaffReview',
  'AwaitingCustomerAcceptance',
  'Accepted',
  'Active',
  'Cancelled',
  'Completed',
])('rejects draft edits in %s', async (state) => {
  const row = await create(
    ['Active', 'Completed'].includes(state)
      ? { ...(await input()), serviceType: 'savings' }
      : undefined
  );
  if (['AwaitingCustomerAcceptance', 'Accepted', 'Active', 'Completed'].includes(state)) {
    if (state === 'Completed')
      await http.pool.query(
        "UPDATE contract_activation_requirements SET service_ends_at='2000-01-01T00:00:00Z' WHERE version_id=$1",
        [row.currentVersionId]
      );
    await http.pool.query("UPDATE contracts SET state='AwaitingStaffReview' WHERE id=$1", [row.id]);
    await http.pool.query(
      "INSERT INTO contract_publications(contract_id,version_id,published_by) VALUES($1,$2,'contract-legal')",
      [row.id, row.currentVersionId]
    );
    if (['Accepted', 'Active', 'Completed'].includes(state))
      await http.pool.query(
        "INSERT INTO contract_acceptances(contract_id,version_id,accepted_by) VALUES($1,$2,'contract-legal')",
        [row.id, row.currentVersionId]
      );
    if (['Active', 'Completed'].includes(state))
      await http.pool.query(
        'INSERT INTO contract_activations(contract_id,version_id) VALUES($1,$2)',
        [row.id, row.currentVersionId]
      );
    if (state === 'Completed')
      await http.pool.query(
        'INSERT INTO contract_completions(contract_id,version_id) VALUES($1,$2)',
        [row.id, row.currentVersionId]
      );
  } else if (state === 'Cancelled') {
    const snapshot = (await (await send('/' + row.id + '/cancellation-preview')).json()) as {
      fingerprint: string;
    };
    const prepared = await send('/' + row.id + '/cancellations', 'POST', {
      expectedVersionId: row.currentVersionId,
      expectedFingerprint: snapshot.fingerprint,
      reason: 'End service',
      refundDecision: { mode: 'full_wallet' },
      idempotencyKey: randomUUID(),
    });
    expect(prepared.status).toBe(201);
    const intent = (await prepared.json()) as { id: string };
    expect(
      (
        await send('/' + row.id + '/cancellations/execute', 'POST', {
          intentId: intent.id,
          idempotencyKey: randomUUID(),
        })
      ).status
    ).toBe(201);
  } else await http.pool.query('UPDATE contracts SET state=$2 WHERE id=$1', [row.id, state]);
  expect((await send('/' + row.id, 'PATCH', edit(row))).status).toBe(409);
});
it('enforces authentication, legal permission, current grants and step-up', async () => {
  const body = await input(),
    row = await create(body);
  expect((await fetch(http.base + '/api/admin/contracts/' + row.id)).status).toBe(401);
  expect((await send('', 'POST', body, 'contract-support')).status).toBe(403);
  expect((await send('/' + row.id, 'GET', undefined, 'contract-support')).status).toBe(403);
  await http.pool.query(
    "UPDATE sessions SET step_up_verified_at=NOW()-INTERVAL '1 day' WHERE user_id='contract-legal'"
  );
  expect((await send('', 'POST', body)).status).toBe(403);
  await http.pool.query("DELETE FROM user_roles WHERE user_id='contract-legal'");
  expect((await send('/' + row.id)).status).toBe(403);
});
it.each([
  { content: {} },
  { content: [] },
  { content: { body: 'x'.repeat(65537) } },
  { serviceType: 'consultation' },
  { changeDescription: ' ' },
  { profileId: 'bad' },
  { surprise: true },
])('rejects invalid input case %#', async (patch) => {
  expect((await send('', 'POST', { ...(await input()), ...patch })).status).toBe(400);
});
it('rejects invalid IDs and cursors and does not cross contract version boundaries', async () => {
  const a = await create(),
    b = await create();
  for (const path of [
    '/bad',
    '/' + a.id + '/versions/bad',
    '/' + a.id + '/versions?before=0',
    '/' + a.id + '/versions?before=x',
  ])
    expect((await send(path)).status).toBe(400);
  for (const path of [
    '/' + randomUUID(),
    '/' + randomUUID() + '/versions',
    '/' + a.id + '/versions/' + b.currentVersionId,
  ])
    expect((await send(path)).status).toBe(404);
  expect((await send('/' + randomUUID(), 'PATCH', edit(a))).status).toBe(404);
});
it('rolls back the version, current pointer and idempotency result when audit fails', async () => {
  const row = await create(),
    change = edit(row);
  await http.pool.query(
    "CREATE FUNCTION reject_contract_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event='contract.version_created' THEN RAISE EXCEPTION 'audit unavailable'; END IF; RETURN NEW; END $$"
  );
  await http.pool.query(
    'CREATE TRIGGER reject_contract_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_contract_audit()'
  );
  try {
    expect((await send('/' + row.id, 'PATCH', change)).status).toBe(500);
  } finally {
    await http.pool.query('DROP TRIGGER reject_contract_audit ON audit_log');
    await http.pool.query('DROP FUNCTION reject_contract_audit()');
  }
  expect(await (await send('/' + row.id)).json()).toEqual({
    ...row,
    history: [
      expect.objectContaining({
        event: 'contract.created',
        actorType: 'staff',
        reason: 'Initial draft',
      }),
    ],
    historyTruncated: false,
  });
  expect((await send('/' + row.id, 'PATCH', change)).status).toBe(200);
});
it('rejects missing profiles and unavailable orders', async () => {
  const body = await input();
  expect((await send('', 'POST', { ...body, profileId: randomUUID() })).status).toBe(404);
  expect((await send('', 'POST', { ...body, orderId: randomUUID() })).status).toBe(409);
});

it('links only matching live orders and keeps that identity stable', async () => {
  const body = await input();
  const order = randomUUID();
  const owner = (
    await http.pool.query('SELECT user_id FROM profiles WHERE id=$1', [body.profileId])
  ).rows[0].user_id;
  const product = (
    await http.pool.query(
      "INSERT INTO products(type,title) VALUES('hardware',$1::jsonb) RETURNING id",
      [JSON.stringify({ fa: 'تست', en: 'Test' })]
    )
  ).rows[0].id;
  await http.pool.query(
    "INSERT INTO orders(id,user_id,profile_id,product_id,order_type,snapshot_province_id,snapshot_city_id,snapshot_full_address,snapshot_postal_code) VALUES($1,$2,$3,$4,'electricity','p','c','address','1234567890')",
    [order, owner, body.profileId, product]
  );
  expect(
    (await send('', 'POST', { ...body, orderId: order, profileId: await profile() })).status
  ).toBe(409);
  expect((await send('', 'POST', { ...body, orderId: order, serviceType: 'solar' })).status).toBe(
    409
  );
  const row = await create({ ...body, orderId: order } as typeof body);
  expect(row.orderId).toBe(order);
  await expect(
    http.pool.query("UPDATE orders SET order_type='solar' WHERE id=$1", [order])
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    http.pool.query('UPDATE orders SET profile_id=$2 WHERE id=$1', [order, await profile()])
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    http.pool.query("UPDATE contracts SET service_type='solar' WHERE id=$1", [row.id])
  ).rejects.toMatchObject({ code: '23514' });
  await http.pool.query("UPDATE orders SET status='CANCELLED' WHERE id=$1", [order]);
  expect(
    (await send('', 'POST', { ...body, orderId: order, idempotencyKey: randomUUID() })).status
  ).toBe(409);
});
it('bounds version history and provides the next exclusive cursor', async () => {
  const row = await create();
  const client = await http.pool.connect();
  try {
    await client.query('BEGIN');
    let current = row.currentVersionId;
    for (let number = 2; number <= 101; number++) {
      current = randomUUID();
      await client.query(
        "INSERT INTO contract_versions(id,contract_id,version_number,content,change_description,created_by) VALUES($1,$2,$3,$4,'Revision','contract-legal')",
        [current, row.id, number, { revision: number }]
      );
    }
    await client.query('UPDATE contracts SET current_version_id=$2 WHERE id=$1', [row.id, current]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  const first = (await (await send('/' + row.id + '/versions')).json()) as {
    versions: unknown[];
    nextBefore: number;
  };
  expect(first.versions).toHaveLength(100);
  expect(first.nextBefore).toBe(2);
  const last = (await (
    await send('/' + row.id + '/versions?before=' + first.nextBefore)
  ).json()) as { versions: Array<{ versionNumber: number }>; nextBefore: null };
  expect(last.versions.map((v) => v.versionNumber)).toEqual([1]);
  expect(last.nextBefore).toBeNull();
});

it('rejects revoked legal grants after an in-flight request waits for the actor lock', async () => {
  const body = await input(),
    client = await http.pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    await client.query('BEGIN');
    await client.query("SELECT user_id FROM users WHERE user_id='contract-legal' FOR UPDATE");
    await client.query("DELETE FROM user_roles WHERE user_id='contract-legal'");
    const blocker = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    pending = send('', 'POST', body);
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await http.pool.query(
        'SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pg_blocking_pids(pid) @> ARRAY[$1]::integer[]',
        [blocker]
      );
      if (result.rows.length) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(waiting).toBe(true);
    await client.query('COMMIT');
    expect((await pending).status).toBe(403);
    expect(
      (
        await http.pool.query('SELECT count(*) FROM contracts WHERE profile_id=$1', [
          body.profileId,
        ])
      ).rows[0].count
    ).toBe('0');
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pending;
  }
});

it('lists staff contract metadata with profile/type/state filters and exclusive cursors', async () => {
  async function list(query: string) {
    const response = await send(query);
    expect(response.status).toBe(200);
    return (await response.json()) as Awaited<ReturnType<ContractService['list']>>;
  }
  const body = await input();
  const first = await create(body);
  const second = await create({ ...body, idempotencyKey: randomUUID(), serviceType: 'savings' });
  const unrelated = await create();
  expect(first.contractNumber).toMatch(/^[1-9][0-9]*$/);
  expect(
    new Set([first.contractNumber, second.contractNumber, unrelated.contractNumber]).size
  ).toBe(3);
  const page = await list(`?profileId=${body.profileId}&limit=1`);
  const sorted = [first.id, second.id].sort().reverse();
  expect(page.contracts.map((row: { id: string }) => row.id)).toEqual([sorted[0]]);
  expect(page.nextBefore).toBe(sorted[0]);
  expect(page.contracts[0]).not.toHaveProperty('content');
  expect(page.contracts[0]).not.toHaveProperty('currentVersion');
  const next = await list(`?profileId=${body.profileId}&limit=1&before=${page.nextBefore}`);
  expect(next.contracts.map((row: { id: string }) => row.id)).toEqual([sorted[1]]);
  expect(next.nextBefore).toBeNull();
  const filtered = await list(`?profileId=${body.profileId}&serviceType=electricity&state=Draft`);
  expect(filtered.contracts).toHaveLength(1);
  expect(filtered.contracts[0]).toMatchObject({
    id: first.id,
    contractNumber: first.contractNumber,
    versionId: first.currentVersionId,
    versionNumber: 1,
  });
  expect(filtered.contracts.some((row: { id: string }) => row.id === unrelated.id)).toBe(false);
  expect((await list(`?contractNumber=${first.contractNumber}`)).contracts).toEqual([
    expect.objectContaining({ id: first.id, contractNumber: first.contractNumber }),
  ]);
  expect((await list(`?profileId=${body.profileId}&state=Active`)).contracts).toEqual([]);
  expect((await send('', 'GET', undefined, 'contract-support')).status).toBe(403);
  expect((await fetch(http.base + '/api/admin/contracts')).status).toBe(401);
  for (const query of [
    'limit=0',
    'limit=101',
    'before=invalid',
    'profileId=invalid',
    'state=Invalid',
    'serviceType=Invalid',
    'contractNumber=0',
    'contractNumber=abc',
    'contractNumber=9223372036854775808',
    'extra=true',
  ]) {
    expect((await send('?' + query)).status).toBe(400);
  }
});

it('stores variable commercial terms in a version and rejects invalid stated values', async () => {
  const body = await input();
  const response = await send('', 'POST', {
    ...body,
    content: {
      ...body.content,
      commercialValue: { kind: 'variable', description: 'Indexed to delivered kWh' },
    },
  });
  expect(response.status).toBe(201);
  const contract = (await response.json()) as ContractDto;
  expect(contract.currentVersion.content.commercialValue).toEqual({
    kind: 'variable',
    description: 'Indexed to delivered kWh',
  });
  const listed = await send(`?profileId=${body.profileId}`);
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({
    contracts: [
      { id: contract.id, commercialValue: contract.currentVersion.content.commercialValue },
    ],
  });
  for (const commercialValue of [
    { kind: 'fixed', amountIrr: '1.5' },
    { kind: 'fixed', amountIrr: '9223372036854775808' },
    { kind: 'variable', description: '   ' },
  ]) {
    expect(
      (
        await send('', 'POST', {
          ...body,
          idempotencyKey: randomUUID(),
          content: { ...body.content, commercialValue },
        })
      ).status
    ).toBe(400);
  }
});

it('versions activation-context changes even when terms stay the same, and preserves context on later edits', async () => {
  const row = await create(),
    invoice = randomUUID();
  await http.pool.query(
    "INSERT INTO invoices(id,profile_id,contract_id,type,state,total_amount) VALUES($1,$2,$3,'manual','Unpaid',100)",
    [invoice, row.profileId, row.id]
  );
  const body = {
    expectedVersionId: row.currentVersionId,
    content: row.currentVersion.content,
    changeDescription: 'Initial payment and service start',
    idempotencyKey: randomUUID(),
    activationContext: { initialInvoiceId: invoice, serviceStartsAt: '2026-10-01T03:30:00+03:30' },
  };
  const beforeContextFeedback = await authoringEffects(row.id, row.profileId);
  await feedback(
    await send('/' + row.id, 'PATCH', {
      ...body,
      activationContext: {
        ...body.activationContext,
        initialInvoiceId: 'PRIVATE',
        serviceStartsAt: 'PRIVATE',
        serviceEndsAt: null,
      },
    }),
    400,
    ['initialInvoiceId', 'serviceStartsAt']
  );
  await feedback(
    await send('/' + row.id, 'PATCH', {
      ...body,
      activationContext: { ...body.activationContext, serviceEndsAt: '2026-09-01T00:00:00Z' },
    }),
    400,
    undefined,
    'VALIDATION:PARSE:ZOD_ERROR'
  );
  expect(await authoringEffects(row.id, row.profileId)).toEqual(beforeContextFeedback);
  const response = await send('/' + row.id, 'PATCH', body);
  expect(response.status).toBe(200);
  const revised = (await response.json()) as ContractDto;
  expect(revised.currentVersion.versionNumber).toBe(2);
  expect(revised.currentVersion.content).toEqual(row.currentVersion.content);
  const read = async (version: string) =>
    (
      await http.pool.query(
        'SELECT initial_invoice_id,service_starts_at FROM contract_activation_requirements WHERE version_id=$1',
        [version]
      )
    ).rows[0];
  expect(await read(row.currentVersionId)).toEqual({
    initial_invoice_id: null,
    service_starts_at: null,
  });
  expect(await read(revised.currentVersionId)).toEqual({
    initial_invoice_id: invoice,
    service_starts_at: new Date('2026-10-01T00:00:00Z'),
  });
  expect(await (await send('/' + row.id, 'PATCH', body)).json()).toEqual(revised);
  const unchanged = await send('/' + row.id, 'PATCH', {
    ...body,
    expectedVersionId: revised.currentVersionId,
    idempotencyKey: randomUUID(),
  });
  expect(((await unchanged.json()) as ContractDto).currentVersionId).toBe(revised.currentVersionId);
  const contentEdit = await send('/' + row.id, 'PATCH', edit(revised));
  expect(contentEdit.status).toBe(200);
  const edited = (await contentEdit.json()) as ContractDto;
  expect(await read(edited.currentVersionId)).toEqual(await read(revised.currentVersionId));
  const beforeContextReplay = await authoringEffects(row.id, row.profileId);
  const originalContextReplay = await send('/' + row.id, 'PATCH', body);
  expect(originalContextReplay.status).toBe(200);
  expect(await originalContextReplay.json()).toEqual(revised);
  expect(revised.currentVersionId).not.toBe(edited.currentVersionId);
  expect(await authoringEffects(row.id, row.profileId)).toEqual(beforeContextReplay);
});
it('rejects foreign or missing activation invoices and rolls back the new version', async () => {
  const row = await create(),
    other = await create(),
    invoice = randomUUID();
  await http.pool.query(
    "INSERT INTO invoices(id,profile_id,contract_id,type,state,total_amount) VALUES($1,$2,$3,'manual','Unpaid',100)",
    [invoice, other.profileId, other.id]
  );
  for (const initialInvoiceId of [invoice, randomUUID()]) {
    expect(
      (
        await send('/' + row.id, 'PATCH', {
          ...edit(row),
          activationContext: { initialInvoiceId, serviceStartsAt: null },
        })
      ).status
    ).toBe(409);
    expect(((await (await send('/' + row.id)).json()) as ContractDto).currentVersionId).toBe(
      row.currentVersionId
    );
  }
  expect(
    (
      await http.pool.query(
        'SELECT count(*)::int AS n FROM contract_versions WHERE contract_id=$1',
        [row.id]
      )
    ).rows[0].n
  ).toBe(1);
});
it('accepts explicit initial date context and rejects timezone-free or malformed context', async () => {
  const body = await input();
  const response = await send('', 'POST', {
    ...body,
    activationContext: { initialInvoiceId: null, serviceStartsAt: '2026-10-01T00:00:00Z' },
  });
  expect(response.status).toBe(201);
  const row = (await response.json()) as ContractDto;
  expect(
    (
      await http.pool.query(
        'SELECT service_starts_at FROM contract_activation_requirements WHERE version_id=$1',
        [row.currentVersionId]
      )
    ).rows[0].service_starts_at
  ).toEqual(new Date('2026-10-01T00:00:00Z'));
  for (const activationContext of [
    { initialInvoiceId: null, serviceStartsAt: '2026-10-01' },
    { initialInvoiceId: null, serviceStartsAt: '2026-10-01T00:00:00' },
    { initialInvoiceId: null, serviceStartsAt: null, signatureRequired: false },
  ])
    expect(
      (await send('', 'POST', { ...body, idempotencyKey: randomUUID(), activationContext })).status
    ).toBe(400);
});

it('versions end-date edits, preserves omitted dates and freezes the published term', async () => {
  const body = {
    ...(await input()),
    serviceType: 'savings',
    activationContext: {
      initialInvoiceId: null,
      serviceStartsAt: '2026-01-01T00:00:00Z',
      serviceEndsAt: '2027-01-01T03:30:00+03:30',
    },
  };
  const initial = await send('', 'POST', body);
  expect(initial.status).toBe(201);
  let row = (await initial.json()) as ContractDto;
  const read = async () => {
    const response = await send('/' + row.id + '/activation');
    expect(response.status).toBe(200);
    return (await response.json()) as { serviceEndsAt: string | null };
  };
  expect((await read()).serviceEndsAt).toBe('2027-01-01T00:00:00.000Z');
  const first = row.currentVersionId;
  const changed = {
    ...edit(row),
    content: row.currentVersion.content,
    activationContext: { ...body.activationContext, serviceEndsAt: '2028-01-01T00:00:00Z' },
  };
  const response = await send('/' + row.id, 'PATCH', changed);
  expect(response.status).toBe(200);
  row = (await response.json()) as ContractDto;
  expect(row.currentVersionId).not.toBe(first);
  expect(row.currentVersion.versionNumber).toBe(2);
  expect((await read()).serviceEndsAt).toBe('2028-01-01T00:00:00.000Z');
  expect(await (await send('/' + row.id, 'PATCH', changed)).json()).toEqual(row);
  const inherited = await send('/' + row.id, 'PATCH', {
    ...edit(row),
    activationContext: { initialInvoiceId: null, serviceStartsAt: '2026-02-01T00:00:00Z' },
  });
  expect(inherited.status).toBe(200);
  row = (await inherited.json()) as ContractDto;
  expect((await read()).serviceEndsAt).toBe('2028-01-01T00:00:00.000Z');
  const cleared = await send('/' + row.id, 'PATCH', {
    ...edit(row),
    content: row.currentVersion.content,
    activationContext: {
      initialInvoiceId: null,
      serviceStartsAt: '2026-02-01T00:00:00Z',
      serviceEndsAt: null,
    },
  });
  expect(cleared.status).toBe(200);
  row = (await cleared.json()) as ContractDto;
  expect((await read()).serviceEndsAt).toBeNull();
  const command = { expectedVersionId: row.currentVersionId, idempotencyKey: randomUUID() };
  expect((await send('/' + row.id + '/submit', 'POST', command)).status).toBe(200);
  expect(
    (await send('/' + row.id + '/publish', 'POST', { ...command, idempotencyKey: randomUUID() }))
      .status
  ).toBe(200);
  expect((await send('/' + row.id, 'PATCH', edit(row))).status).toBe(409);
});
it('rejects invalid end timestamps and reversed service intervals', async () => {
  for (const serviceEndsAt of [
    '2026-01-01',
    '2026-01-01T00:00:00',
    '2025-01-01T00:00:00Z',
    '2026-01-01T00:00:00Z',
  ])
    expect(
      (
        await send('', 'POST', {
          ...(await input()),
          activationContext: {
            initialInvoiceId: null,
            serviceStartsAt: '2026-01-01T00:00:00Z',
            serviceEndsAt,
          },
        })
      ).status
    ).toBe(400);
});
