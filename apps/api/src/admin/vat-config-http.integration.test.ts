import { AuditWindow } from '../test/audit-window.js';
import { beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readAfterStaffSessionExpires } from '../test/staff-read-expiry.js';
import { startHttpFixture } from '../test/http-fixture.js';
let http: Awaited<ReturnType<typeof startHttpFixture>>,
  headers: Record<string, string>,
  rateId: string,
  overrideId: string,
  productId: string;
beforeAll(async () => {
  http = await startHttpFixture(process.env.TEST_DATABASE_URL!);
  await http.pool.query(
    `INSERT INTO staff_roles(role_id,name,description,permissions) VALUES ('vat-editor','Slot editor','Test','["admin:finance:edit"]'); INSERT INTO users(user_id,username,password_hash,is_staff) VALUES ('vat-admin','vat-admin@example.test','test-only',true); INSERT INTO user_roles(user_id,role_id) VALUES ('vat-admin','vat-editor')`
  );
  const session = randomUUID(),
    csrf = randomUUID();
  await http.pool.query(
    "INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline,step_up_verified_at) VALUES ($1,'vat-admin',$2,$3,NOW()+INTERVAL '1 day',NOW()+INTERVAL '1 hour',NOW())",
    [session, csrf, randomUUID()]
  );
  headers = {
    cookie: `barghsa_session=${session}`,
    'x-csrf-token': csrf,
    'content-type': 'application/json',
  };
}, 30000);
it.each(['rates', 'products', 'overrides', 'resolve'] as const)(
  'withholds VAT %s when staff authority expires during the read',
  async (view) => {
    const [path, table, needle, secret] = (
      {
        rates: ['?category=electricity', 'vat_configurations', 'FROM vat_configurations', rateId],
        products: ['/products', 'products', 'FROM products ORDER BY', productId],
        overrides: [
          '/overrides',
          'product_vat_overrides',
          'FROM product_vat_overrides pvo',
          overrideId,
        ],
        resolve: [
          '/resolve?productId=' + productId,
          'products',
          'SELECT type FROM products',
          'product_override',
        ],
      } as const
    )[view];
    const url = http.base + '/api/admin/finance/vat' + path;
    const current = await fetch(url, { headers });
    expect(current.status, http.logs()).toBe(200);
    expect(await current.text()).toContain(secret);
    const denied = await readAfterStaffSessionExpires(
      http.pool,
      'vat-admin',
      (headers) => fetch(url, { headers }),
      (client) => client.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`),
      needle
    );
    expect(denied.status, http.logs()).toBe(401);
    expect(await denied.text()).not.toContain(secret);
  },
  12000
);

afterAll(async () => {
  await http?.close();
});
beforeEach(async () => {
  await auditWindow.excludeExisting("event='change_recorded'", []);
  await http.pool.query('DELETE FROM product_vat_overrides; DELETE FROM vat_configurations;');
  productId = (
    await http.pool.query(
      "INSERT INTO products(system_key,title,price,status) VALUES ('thermal','{\"en\":\"VAT product\"}',1000,'active') ON CONFLICT(system_key) DO UPDATE SET status='active' RETURNING id"
    )
  ).rows[0].id;
  rateId = (
    await http.pool.query(
      "INSERT INTO vat_configurations(category,rate,effective_from,created_by) VALUES ('electricity',900,'2026-01-01','vat-admin') RETURNING id"
    )
  ).rows[0].id;
  overrideId = (
    await http.pool.query(
      "INSERT INTO product_vat_overrides(product_id,vat_config_id,effective_from,created_by) VALUES ($1,$2,'2026-01-01','vat-admin') RETURNING id",
      [productId, rateId]
    )
  ).rows[0].id;
});
async function mutation(action: 'create' | 'end' | 'override' | 'endOverride') {
  const paths = {
    create: '',
    end: `/${rateId}/end`,
    override: '/overrides',
    endOverride: `/overrides/${overrideId}/end`,
  };
  if (action === 'override')
    productId = (
      await http.pool.query(
        "INSERT INTO products(system_key,title,price,status) VALUES ('green','{}',1000,'active') ON CONFLICT(system_key) DO UPDATE SET status='active' RETURNING id"
      )
    ).rows[0].id;
  const bodies = {
    create: {
      category: 'electricity',
      rateBasisPoints: 1000,
      effectiveFrom: '2026-02-01T00:00:00Z',
    },
    end: { effectiveUntil: '2026-02-01T00:00:00Z' },
    override: { productId, vatConfigId: rateId, effectiveFrom: '2026-02-01T00:00:00Z' },
    endOverride: { effectiveUntil: '2026-02-01T00:00:00Z' },
  };
  return fetch(`${http.base}/api/admin/finance/vat${paths[action]}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(bodies[action]),
  });
}
async function unchanged() {
  expect(
    (await http.pool.query('SELECT id,rate,effective_until FROM vat_configurations')).rows
  ).toEqual([{ id: rateId, rate: 900, effective_until: null }]);
  expect((await http.pool.query('SELECT effective_until FROM product_vat_overrides')).rows).toEqual(
    [{ effective_until: null }]
  );
}
it.each(['create', 'end', 'override', 'endOverride'] as const)(
  'rolls back VAT %s on audit failure',
  async (action) => {
    await http.pool.query(
      "CREATE OR REPLACE FUNCTION reject_vat_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END $$; CREATE TRIGGER reject_vat_audit BEFORE INSERT ON audit_log FOR EACH ROW WHEN (NEW.event = 'change_recorded') EXECUTE FUNCTION reject_vat_audit()"
    );
    try {
      expect((await mutation(action)).status).toBe(500);
      await unchanged();
    } finally {
      await http.pool.query('DROP TRIGGER reject_vat_audit ON audit_log');
    }
  }
);
it.each(['create', 'end', 'override', 'endOverride'] as const)(
  'rechecks VAT %s authority',
  async (action) => {
    const client = await http.pool.connect();
    let pending: Promise<Response> | undefined;
    try {
      await client.query('BEGIN');
      await client.query("SELECT user_id FROM users WHERE user_id='vat-admin' FOR UPDATE");
      pending = mutation(action);
      await expect
        .poll(async () =>
          Number(
            (
              await http.pool.query(
                "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM users u JOIN sessions s%FOR UPDATE OF u%'"
              )
            ).rows[0].count
          )
        )
        .toBe(1);
      await client.query("DELETE FROM user_roles WHERE user_id='vat-admin'");
      await client.query('COMMIT');
      expect((await pending).status).toBe(403);
      await unchanged();
      expect(
        (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
      ).toHaveLength(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
      await pending;
      await http.pool.query(
        "INSERT INTO user_roles(user_id,role_id) VALUES ('vat-admin','vat-editor') ON CONFLICT DO NOTHING"
      );
    }
  }
);

it('serializes repeated end-date requests without duplicate change audits', async () => {
  const responses = await Promise.all([mutation('end'), mutation('end')]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect(
    (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
  ).toHaveLength(1);
});
it('preserves the latest VAT state after waiting for another writer', async () => {
  const client = await http.pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('barghsa:vat-configuration', 0))"
    );
    pending = mutation('end');
    await expect
      .poll(async () =>
        Number(
          (
            await http.pool.query(
              "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%pg_advisory_xact_lock%barghsa:vat-configuration%'"
            )
          ).rows[0].count
        )
      )
      .toBe(1);
    await client.query(
      "UPDATE vat_configurations SET effective_until='2026-03-01T00:00:00Z' WHERE id=$1",
      [rateId]
    );
    await client.query('COMMIT');
    expect((await pending).status).toBe(200);
    expect(
      (
        await http.pool.query('SELECT effective_until FROM vat_configurations WHERE id=$1', [
          rateId,
        ])
      ).rows[0].effective_until.toISOString()
    ).toBe('2026-03-01T00:00:00.000Z');
    expect(
      (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
    ).toHaveLength(0);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pending;
  }
});

it.each([
  ['', { category: 'electricity', rateBasisPoints: 900, unexpected: true }],
  ['', { category: 'electricity', rateBasisPoints: 10001 }],
  ['', { category: 'electricity', rateBasisPoints: 900, effectiveFrom: '2027-01-01T00:00:00' }],
  ['/rate/end', { effectiveUntil: '2027-01-01T00:00:00' }],
  ['/rate/end', { unexpected: true }],
  ['/rate/end', null],
  ['/overrides', { productId: 'invalid', vatConfigId: 'invalid' }],
  ['/override/end', { unexpected: true }],
  ['/override/end', null],
] as const)('rejects invalid VAT payload %s %j', async (path, body) => {
  const response = await fetch(
    `${http.base}/api/admin/finance/vat${path.replace('/rate', `/${rateId}`).replace('/override/', `/overrides/${overrideId}/`)}`,
    { method: 'POST', headers, body: JSON.stringify(body) }
  );
  expect(response.status).toBe(400);
  await unchanged();
  expect(
    (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
  ).toHaveLength(0);
});
it('preserves the explicit effective-date offset', async () => {
  const response = await fetch(`${http.base}/api/admin/finance/vat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      category: 'electricity',
      rateBasisPoints: 1000,
      effectiveFrom: '2026-02-01T03:30:00+03:30',
    }),
  });
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({ effectiveFrom: '2026-02-01T00:00:00.000Z' });
});

it('exposes only product choices to the finance editor', async () => {
  const response = await fetch(`${http.base}/api/admin/finance/vat/products`, { headers });
  expect(response.status).toBe(200);
  const rows = (await response.json()) as Array<Record<string, unknown>>;
  expect(rows.find((row) => row.id === productId)).toMatchObject({ title: { en: 'VAT product' } });
  for (const row of rows) expect(Object.keys(row).sort()).toEqual(['id', 'title', 'type']);
});

async function expireAtAudit(run: () => Promise<void>) {
  await http.pool
    .query(`CREATE OR REPLACE FUNCTION expire_price_session() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN UPDATE sessions SET expires_at=clock_timestamp()-INTERVAL '1 second' WHERE user_id='vat-admin'; RETURN NEW; END $$;
 CREATE TRIGGER expire_price_session BEFORE INSERT ON audit_log FOR EACH ROW WHEN (NEW.event LIKE 'change_recorded') EXECUTE FUNCTION expire_price_session()`);
  try {
    await run();
  } finally {
    await http.pool.query('DROP TRIGGER expire_price_session ON audit_log');
    await http.pool.query(
      "UPDATE sessions SET expires_at=NOW()+INTERVAL '1 day' WHERE user_id='vat-admin'"
    );
  }
}

it.each(['create', 'end', 'override', 'endOverride'] as const)(
  'rolls back VAT %s when session expires before commit',
  async (action) => {
    await expireAtAudit(async () => {
      expect((await mutation(action)).status).toBe(401);
      await unchanged();
      expect(
        (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
      ).toHaveLength(0);
    });
  }
);

it('records verified step-up time in the price configuration audit', async () => {
  const verifiedAt = new Date(Date.now() - 60_000);
  await http.pool.query("UPDATE sessions SET step_up_verified_at=$1 WHERE user_id='vat-admin'", [
    verifiedAt,
  ]);
  expect((await mutation('create')).ok).toBe(true);
  const rows = (
    await auditWindow.query(
      "SELECT metadata::jsonb AS metadata FROM audit_log WHERE event LIKE 'change_recorded'"
    )
  ).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0].metadata).toMatchObject({
    stepUpVerified: true,
    stepUpVerifiedAt: verifiedAt.toISOString(),
  });
});

it.each([
  ['', { category: 'unknown', rateBasisPoints: 900 }, ['category']],
  ['', { category: 'electricity', rateBasisPoints: 10001 }, ['percent']],
  [
    '',
    { category: 'electricity', rateBasisPoints: 900, effectiveFrom: 'private-invalid' },
    ['date', 'time'],
  ],
  ['/rate/end', { effectiveUntil: 'private-invalid' }, ['date', 'time']],
  [
    '/overrides',
    { productId: 'private-product', vatConfigId: 'private-rate' },
    ['productId', 'rateId'],
  ],
  ['/override/end', { effectiveUntil: 'private-invalid' }, ['date', 'time']],
] as const)('returns only owned form identifiers for %s', async (path, body, fields) => {
  const response = await fetch(
    `${http.base}/api/admin/finance/vat${path.replace('/rate', `/${rateId}`).replace('/override/', `/overrides/${overrideId}/`)}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }
  );
  expect(response.status).toBe(400);
  const error = (await response.json()) as { error: Record<string, unknown> };
  expect(error.error).toMatchObject({ code: 'VALIDATION:INPUT:INVALID', fields });
  expect(JSON.stringify(error)).not.toContain('private-');
  expect(error.error).not.toHaveProperty('details');
  await unchanged();
  expect(
    (await auditWindow.query("SELECT id FROM audit_log WHERE event='change_recorded'")).rows
  ).toHaveLength(0);
});
it.each([
  { category: 'electricity', rateBasisPoints: 'private-value', actorUserId: 'private-actor' },
  { category: 'electricity', rateBasisPoints: 10001, unexpected: 'private-value' },
  [],
])('keeps malformed or mixed protected payloads generic', async (body) => {
  const response = await fetch(`${http.base}/api/admin/finance/vat`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(400);
  const error = (await response.json()) as { error: Record<string, unknown> };
  expect(error.error.code).toBe('VALIDATION:PARSE:ZOD_ERROR');
  expect(error.error).not.toHaveProperty('fields');
  expect(JSON.stringify(error)).not.toContain('private-');
  await unchanged();
});
it('checks current finance permission before exposing field feedback', async () => {
  await http.pool.query("DELETE FROM user_roles WHERE user_id='vat-admin'");
  try {
    const response = await fetch(`${http.base}/api/admin/finance/vat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category: 'private-value', rateBasisPoints: -1 }),
    });
    expect(response.status).toBe(403);
    const error = (await response.json()) as { error: Record<string, unknown> };
    expect(error.error).not.toHaveProperty('fields');
    expect(JSON.stringify(error)).not.toContain('private-value');
    await unchanged();
  } finally {
    await http.pool.query(
      "INSERT INTO user_roles(user_id,role_id) VALUES ('vat-admin','vat-editor')"
    );
  }
});

const auditWindow = new AuditWindow(() => http.pool);
