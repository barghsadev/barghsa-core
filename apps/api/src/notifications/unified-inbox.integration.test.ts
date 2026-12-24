import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { ErrorCodes } from '@barghsa/shared/errors';
import { startHttpFixture } from '../test/http-fixture.js';
import { encodeCursor, NotificationCenterService } from './notification-center.service.js';
import type { NotificationCenterPage } from './notification-center.service.js';
import { NotificationsService } from './notifications.service.js';
const db = vi.hoisted(() => ({ pool: null as unknown as import('pg').Pool }));
vi.mock('@barghsa/db', async (original) => ({
  ...(await original<typeof import('@barghsa/db')>()),
  getDbPool: () => db.pool,
}));
let fixture: Awaited<ReturnType<typeof startHttpFixture>>, profile: string, second: string;
const headers: Record<string, Record<string, string>> = {};
const service = new NotificationsService();
beforeAll(async () => {
  if (!process.env.TEST_DATABASE_URL) throw new Error('PostgreSQL setup did not run');
  fixture = await startHttpFixture(process.env.TEST_DATABASE_URL);
  db.pool = fixture.pool;
  for (const user of ['inbox-owner', 'inbox-agent', 'inbox-alone']) {
    await db.pool.query('INSERT INTO users(user_id,username,password_hash) VALUES ($1,$2,$3)', [
      user,
      `${user}@example.test`,
      'test-only',
    ]);
    const session = randomUUID(),
      csrf = randomUUID();
    await db.pool.query(
      `INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline)
      VALUES ($1,$2,$3,$4,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')`,
      [session, user, csrf, randomUUID()]
    );
    headers[user] = {
      Cookie: `barghsa_session=${session}`,
      'X-CSRF-Token': csrf,
      'Content-Type': 'application/json',
    };
  }
  profile = (
    await db.pool.query(
      "INSERT INTO profiles(user_id,profile_type,is_default,status) VALUES ('inbox-owner','LEGAL',true,'ACTIVE') RETURNING id"
    )
  ).rows[0].id;
  second = (
    await db.pool.query(
      "INSERT INTO profiles(user_id,status) VALUES ('inbox-owner','ACTIVE') RETURNING id"
    )
  ).rows[0].id;
  await db.pool.query(
    "INSERT INTO profile_agents(profile_id,user_id,role) VALUES ($1,'inbox-agent','Finance')",
    [profile]
  );
  await db.pool.query(
    "INSERT INTO user_profile_contexts(user_id,profile_id) VALUES ('inbox-agent',$1)",
    [profile]
  );
}, 40000);
afterAll(async () => {
  await fixture?.close();
});
async function request(user: string, path: string, method = 'GET', body?: unknown) {
  return fetch(`${fixture.base}/api/${path}`, {
    method,
    headers: headers[user]!,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

it('loads a private 50-notification page with HTTP p95 below 200ms', async () => {
  const user = 'inbox-performance';
  const session = randomUUID();
  await db.pool.query('INSERT INTO users(user_id,username,password_hash) VALUES ($1,$2,$3)', [
    user,
    `${user}@example.test`,
    'test-only',
  ]);
  await db.pool.query(
    `INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline)
     VALUES ($1,$2,$3,$4,NOW()+INTERVAL '1 day',NOW()+INTERVAL '30 minutes')`,
    [session, user, randomUUID(), randomUUID()]
  );
  headers[user] = { Cookie: `barghsa_session=${session}` };
  const inserted = await db.pool.query(
    `INSERT INTO in_app_notifications
       (recipient_user_id,operating_context,type,title_i18n_key,body_i18n_key,localized_content)
     SELECT $1,'customer','general','title','body',
       jsonb_build_object('en',jsonb_build_object('title','Page performance','body',repeat('x',1024)))
     FROM generate_series(1,50) RETURNING id`,
    [user]
  );
  const ids = inserted.rows.map((row: { id: string }) => row.id).sort();
  const durations: number[] = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    const started = performance.now();
    const response = await request(user, 'v1/notifications?limit=50');
    const page = (await response.json()) as NotificationCenterPage;
    durations.push(performance.now() - started);
    expect(response.status).toBe(200);
    expect(page.data.map((row: { id: string }) => row.id).sort()).toEqual(ids);
    expect(page.next_cursor).toBeNull();
    expect(page.unread_count).toBe(50);
  }
  durations.sort((a, b) => a - b);
  const p95Ms = durations[Math.ceil(durations.length * 0.95) - 1]!;
  process.stdout.write(
    `notification-page-http ${JSON.stringify({ samples: 30, rows: 50, p95Ms })}\n`
  );
  expect(p95Ms).toBeLessThan(200);
});

it('shows account notices without a profile and keeps read actions private on both APIs', async () => {
  const notice = await service.create({
    userId: 'inbox-alone',
    operatingContext: 'customer',
    type: 'general',
    title: 'Account notice',
    body: 'Original text',
    link: '/app/settings/profile',
  });
  const page = (await (await request('inbox-alone', 'v1/notifications')).json()) as {
    data: Array<{ id: string; linkRoute: string; localizedContent: unknown }>;
    unread_count: number;
  };
  expect(page.data).toHaveLength(1);
  expect(page.data[0]).toMatchObject({
    id: notice.id,
    linkRoute: '/settings/profile',
    localizedContent: { original: { title: 'Account notice', body: 'Original text' } },
  });
  expect(page.unread_count).toBe(1);
  expect((await request('inbox-owner', `v1/notifications/${notice.id}/read`, 'PATCH')).status).toBe(
    404
  );
  expect((await request('inbox-alone', `notifications/${notice.id}/read`, 'PATCH')).status).toBe(
    200
  );
  expect(await (await request('inbox-alone', 'v1/notifications/unread-count')).json()).toEqual({
    unread_count: 0,
  });
  expect(
    (
      await db.pool.query('SELECT count(*)::int AS count FROM notifications WHERE id=$1', [
        notice.id,
      ])
    ).rows[0].count
  ).toBe(0);
});
it('filters private profile notices from agents and other profile selections', async () => {
  const first = await service.create({
    userId: 'inbox-owner',
    profileId: profile,
    operatingContext: 'customer',
    type: 'profile_verified',
    title: 'Verified profile',
  });
  const other = await service.create({
    userId: 'inbox-owner',
    profileId: second,
    operatingContext: 'customer',
    type: 'general',
    title: 'Second profile',
  });
  const publicId = (
    await db.pool.query(
      "INSERT INTO in_app_notifications(profile_id,operating_context,type,title_i18n_key,body_i18n_key) VALUES ($1,'customer','general','public.title','public.body') RETURNING id",
      [profile]
    )
  ).rows[0].id;
  const owner = (await (await request('inbox-owner', 'v1/notifications')).json()) as {
    data: Array<{ id: string }>;
  };
  expect(owner.data.map((row) => row.id).sort()).toEqual([first.id, publicId].sort());
  const agent = (await (await request('inbox-agent', 'v1/notifications')).json()) as {
    data: Array<{ id: string }>;
  };
  expect(agent.data.map((row) => row.id)).toEqual([publicId]);
  const detail = await request('inbox-owner', `v1/notifications/${first.id}`);
  expect(detail.status).toBe(200);
  expect(
    detail.headers
      .get('cache-control')
      ?.split(',')
      .map((value) => value.trim())
  ).toEqual(expect.arrayContaining(['private', 'no-store']));
  expect(await detail.json()).toMatchObject({ id: first.id, isRead: false, readAt: null });
  expect((await request('inbox-agent', `v1/notifications/${first.id}`)).status).toBe(404);
  expect((await request('inbox-agent', `v1/notifications/${publicId}`)).status).toBe(200);
  expect((await request('inbox-owner', 'v1/notifications/not-an-id')).status).toBe(400);
  expect((await request('inbox-agent', `v1/notifications/${first.id}/read`, 'PATCH')).status).toBe(
    404
  );
  expect((await request('inbox-owner', `notifications/${other.id}/read`, 'PATCH')).status).toBe(
    404
  );
  await db.pool.query(
    "INSERT INTO user_profile_contexts(user_id,profile_id) VALUES ('inbox-owner',$1)",
    [second]
  );
  const switched = (await (await request('inbox-owner', 'v1/notifications')).json()) as {
    data: Array<{ id: string }>;
  };
  expect(switched.data.map((row) => row.id)).toEqual([other.id]);
  expect((await request('inbox-owner', `v1/notifications/${first.id}`)).status).toBe(404);
  await db.pool.query("DELETE FROM profile_agents WHERE profile_id=$1 AND user_id='inbox-agent'", [
    profile,
  ]);
  expect(await (await request('inbox-agent', 'v1/notifications/unread-count')).json()).toEqual({
    unread_count: 0,
  });
});

it('isolates customer and staff inboxes for one dual-role account on both APIs', async () => {
  await db.pool.query("UPDATE users SET is_staff=true WHERE user_id='inbox-owner'");
  await db.pool.query(
    "UPDATE user_profile_contexts SET profile_id=$1 WHERE user_id='inbox-owner'",
    [profile]
  );
  const customer = await service.create({
    userId: 'inbox-owner',
    profileId: profile,
    operatingContext: 'customer',
    type: 'general',
    title: 'Customer notice',
  });
  const staff = await service.create({
    userId: 'inbox-owner',
    profileId: profile,
    operatingContext: 'staff',
    type: 'general',
    title: 'Staff notice',
  });
  const account = await service.create({
    userId: 'inbox-owner',
    operatingContext: 'account',
    type: 'general',
    title: 'Account security notice',
  });
  const setContext = async (context: 'customer' | 'staff') => {
    await db.pool.query("UPDATE sessions SET operating_context=$1 WHERE user_id='inbox-owner'", [
      context,
    ]);
  };
  const ids = async (path: string) => {
    const body = (await (await request('inbox-owner', path)).json()) as {
      data?: Array<{ id: string }>;
      notifications?: Array<{ id: string }>;
    };
    return (body.data ?? body.notifications ?? []).map((row) => row.id);
  };

  await setContext('customer');
  for (const path of ['v1/notifications', 'notifications']) {
    const visible = await ids(path);
    expect(visible).toContain(customer.id);
    expect(visible).toContain(account.id);
    expect(visible).not.toContain(staff.id);
  }
  expect((await request('inbox-owner', `v1/notifications/${staff.id}/read`, 'PATCH')).status).toBe(
    404
  );
  expect((await request('inbox-owner', `notifications/${staff.id}/read`, 'PATCH')).status).toBe(
    404
  );
  expect((await request('inbox-owner', 'v1/notifications/read-all', 'PATCH')).status).toBe(200);
  expect(
    (await db.pool.query('SELECT is_read FROM in_app_notifications WHERE id=$1', [staff.id]))
      .rows[0].is_read
  ).toBe(false);

  await setContext('staff');
  for (const path of ['v1/notifications', 'notifications']) {
    const visible = await ids(path);
    expect(visible).toContain(staff.id);
    expect(visible).toContain(account.id);
    expect(visible).not.toContain(customer.id);
  }
  expect(
    (await request('inbox-owner', `v1/notifications/${customer.id}/read`, 'PATCH')).status
  ).toBe(404);
  expect((await request('inbox-owner', `notifications/${customer.id}/read`, 'PATCH')).status).toBe(
    404
  );
  expect(await (await request('inbox-owner', 'v1/notifications/unread-count')).json()).toEqual({
    unread_count: 1,
  });
  expect((await request('inbox-owner', 'notifications/read-all', 'POST')).status).toBe(200);
  expect(
    (await db.pool.query('SELECT is_read FROM in_app_notifications WHERE id=$1', [staff.id]))
      .rows[0].is_read
  ).toBe(true);
  await db.pool.query("UPDATE users SET is_staff=false WHERE user_id='inbox-owner'");
  expect(await ids('v1/notifications')).not.toContain(staff.id);
  expect(await ids('v1/notifications')).toContain(account.id);
});

it('classifies SQL-created notices from legacy database functions', async () => {
  const rows = await db.pool.query<{ operating_context: string | null }>(
    `INSERT INTO in_app_notifications(recipient_user_id,profile_id,type,title_i18n_key,body_i18n_key,link_route)
     VALUES ('inbox-owner',$1,'general','title','body','/electricity/orders/1'),
            ('inbox-owner',NULL,'general','title','body','/admin/electricity-increases'),
            ('inbox-owner',NULL,'auth.refresh_token_reused','title','body','/settings/security'),
            ('inbox-owner',NULL,'general','title','body',NULL)
     RETURNING operating_context`,
    [profile]
  );
  expect(rows.rows.map((row) => row.operating_context)).toEqual([
    'customer',
    'staff',
    'account',
    null,
  ]);
  const refundAlert = await db.pool.query<{ operating_context: string }>(
    `INSERT INTO in_app_notifications(recipient_user_id,type,title_i18n_key,body_i18n_key,delivery_key)
     VALUES ('inbox-owner','general','title','body',$1) RETURNING operating_context`,
    [`refund-exhausted:${randomUUID()}`]
  );
  expect(refundAlert.rows[0]?.operating_context).toBe('staff');
});

it('walks all newer and older pages without skipping notices, including equal timestamps', async () => {
  await db.pool.query("DELETE FROM in_app_notifications WHERE recipient_user_id='inbox-alone'");
  const ids: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    ids.push(id);
    await db.pool.query(
      `INSERT INTO in_app_notifications(id,recipient_user_id,operating_context,type,title_i18n_key,body_i18n_key,created_at)
      VALUES ($1,'inbox-alone','customer','general','title','body','2026-09-01T00:00:00Z')`,
      [id]
    );
  }
  for (const direction of ['older', 'newer']) {
    let cursor = encodeCursor(
      '2026-09-01T00:00:00Z',
      direction === 'newer'
        ? '00000000-0000-4000-8000-000000000000'
        : 'ffffffff-ffff-ffff-ffff-ffffffffffff'
    );
    const seen: string[] = [];
    for (let n = 0; n < 10; n++) {
      const response = await request(
        'inbox-alone',
        `v1/notifications?limit=2&direction=${direction}&cursor=${cursor}`
      );
      expect(response.status).toBe(200);
      const page = (await response.json()) as {
        data: Array<{ id: string }>;
        next_cursor: string | null;
      };
      const pageIds = page.data.map((row) => row.id);
      expect(pageIds).toEqual([...pageIds].sort().reverse());
      seen.push(...pageIds);
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    expect(seen).toHaveLength(ids.length);
    expect([...seen].sort()).toEqual(ids);
  }
  const newest = (await (
    await request('inbox-alone', 'v1/notifications?limit=2&direction=newer')
  ).json()) as { data: Array<{ id: string }> };
  expect(newest.data.map((row) => row.id)).toEqual(ids.slice(-2).reverse());
});
it.each([
  ['v1/notifications/:id/read', 'PATCH'],
  ['v1/notifications/read-all', 'PATCH'],
  ['notifications/:id/read', 'PATCH'],
  ['notifications/read-all', 'POST'],
] as const)('validates empty %s commands before mutating the inbox', async (route, method) => {
  const user = 'inbox-alone';
  const notice = await service.create({
    userId: user,
    operatingContext: 'account',
    type: 'general',
    title: 'Read-state command fixture',
  });
  const path = route.replace(':id', notice.id);
  const readState = async () =>
    (
      await db.pool.query<{ is_read: boolean }>(
        'SELECT is_read FROM in_app_notifications WHERE id=$1',
        [notice.id]
      )
    ).rows[0]?.is_read;

  const invalid = await request(user, path, method, { profileId: second });
  expect(invalid.status, fixture.logs()).toBe(400);
  expect(await invalid.json()).toMatchObject({
    error: { code: ErrorCodes.VALIDATION_INPUT_INVALID.code },
  });
  expect(await readState()).toBe(false);
  expect((await request(user, path, method, {})).status).toBe(200);
  expect(await readState()).toBe(true);
  expect((await request(user, path, method)).status).toBe(200);
});

it('rejects malformed pagination on both notification lists before reading', async () => {
  for (const path of [
    'notifications?offset=1000001',
    'notifications?limit=1&limit=2',
    'v1/notifications?limit=1.5',
    'v1/notifications?direction=invalid',
    'v1/notifications?filter=invalid',
    'v1/notifications?cursor=' + 'a'.repeat(129),
  ]) {
    expect((await request('inbox-alone', path)).status).toBe(400);
  }
});

it('rejects malformed cursor UUIDs and read IDs without database errors', async () => {
  const cursor = Buffer.from('2026-09-01T00:00:00Z|not-a-uuid').toString('base64url');
  expect((await request('inbox-alone', `v1/notifications?cursor=${cursor}`)).status).toBe(400);
  for (const prefix of ['v1/notifications', 'notifications']) {
    expect((await request('inbox-alone', `${prefix}/not-a-uuid/read`, 'PATCH')).status).toBe(400);
  }
});

it.each([
  ['v1/notifications', 'GET'],
  ['notifications/unread-count', 'GET'],
  ['v1/notifications/:id/read', 'PATCH'],
  ['notifications/read-all', 'POST'],
] as const)(
  'rejects %s when the session expires during its inbox statement',
  async (route, method) => {
    const user = 'inbox-alone';
    const notice = await service.create({
      userId: user,
      operatingContext: 'account',
      type: 'general',
      title: 'Private inbox fixture',
    });
    const session = randomUUID();
    const csrf = randomUUID();
    const blocker = await db.pool.connect();
    let pending: Promise<Response> | undefined;
    try {
      await blocker.query('BEGIN');
      await blocker.query('LOCK TABLE in_app_notifications IN ACCESS EXCLUSIVE MODE');
      const { rows } = await blocker.query('SELECT pg_backend_pid() AS pid');
      await db.pool.query(
        `INSERT INTO sessions(session_id,user_id,csrf_token,family_id,expires_at,idle_deadline)
       VALUES ($1,$2,$3,$4,clock_timestamp()+INTERVAL '2 seconds',NOW()+INTERVAL '30 minutes')`,
        [session, user, csrf, randomUUID()]
      );
      pending = fetch(`${fixture.base}/api/${route.replace(':id', notice.id)}`, {
        method,
        headers: { Cookie: `barghsa_session=${session}`, 'X-CSRF-Token': csrf },
      });
      await expect
        .poll(async () => {
          const result = await db.pool.query(
            `SELECT EXISTS(SELECT 1 FROM pg_stat_activity
           WHERE $1=ANY(pg_blocking_pids(pid)) AND query LIKE '%in_app_notifications%') AS blocked`,
            [rows[0].pid]
          );
          return result.rows[0].blocked;
        })
        .toBe(true);
      await expect
        .poll(
          async () => {
            const result = await db.pool.query(
              'SELECT expires_at<=clock_timestamp() AS expired FROM sessions WHERE session_id=$1',
              [session]
            );
            return result.rows[0].expired;
          },
          { timeout: 5000 }
        )
        .toBe(true);
      await blocker.query('COMMIT');
      const response = await pending;
      expect(response.status).toBe(401);
      const body = await response.json();
      expect(body).toMatchObject({ error: { code: ErrorCodes.AUTH_UNAUTHENTICATED.code } });
      expect(JSON.stringify(body)).not.toContain(notice.id);
      expect(
        (
          await db.pool.query('SELECT is_read,read_at FROM in_app_notifications WHERE id=$1', [
            notice.id,
          ])
        ).rows
      ).toEqual([{ is_read: false, read_at: null }]);
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
      await pending;
    }
  },
  10000
);

it('preserves sub-millisecond database timestamps in page cursors', async () => {
  await db.pool.query("DELETE FROM in_app_notifications WHERE recipient_user_id='inbox-alone'");
  const ids: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const id = randomUUID();
    ids.push(id);
    await db.pool.query(
      `INSERT INTO in_app_notifications(id,recipient_user_id,operating_context,type,title_i18n_key,body_i18n_key,created_at)
      VALUES ($1,'inbox-alone','customer','general','title','body',$2)`,
      [id, `2026-09-01T00:00:00.00000${i}Z`]
    );
  }
  for (const direction of ['newer', 'older']) {
    let cursor = encodeCursor(
      direction === 'newer' ? '2026-08-31T00:00:00Z' : '2026-09-02T00:00:00Z',
      randomUUID()
    );
    const seen: string[] = [];
    for (let n = 0; n < 5; n++) {
      const page = (await (
        await request(
          'inbox-alone',
          `v1/notifications?limit=1&direction=${direction}&cursor=${cursor}`
        )
      ).json()) as { data: Array<{ id: string }>; next_cursor: string | null };
      seen.push(...page.data.map((row) => row.id));
      if (!page.next_cursor) break;
      cursor = page.next_cursor;
    }
    expect(seen).toEqual(direction === 'newer' ? ids : [...ids].reverse());
  }
});

for (const action of ['list', 'count', 'details', 'read', 'read-all'] as const) {
  it(`rechecks profile access after resolution before inbox ${action}`, async () => {
    await db.pool.query(
      "INSERT INTO profile_agents(profile_id,user_id,role) VALUES ($1,'inbox-agent','Finance') ON CONFLICT DO NOTHING",
      [profile]
    );
    const id = (
      await db.pool.query(
        "INSERT INTO in_app_notifications(profile_id,operating_context,type,title_i18n_key,body_i18n_key) VALUES ($1,'customer','general','title','body') RETURNING id",
        [profile]
      )
    ).rows[0].id;
    const center = new NotificationCenterService(db.pool);
    const selected = await center.resolveActiveProfileId('inbox-agent');
    expect(selected).toBe(profile);
    await db.pool.query(
      "DELETE FROM profile_agents WHERE profile_id=$1 AND user_id='inbox-agent'",
      [profile]
    );
    // Resolve and revoke against the same real database before the final statement.
    // The HTTP fixture is a child process, so an in-process prototype spy cannot
    // intercept its controller. Existing cases above cover actual route wiring.
    if (action === 'list')
      expect(await center.list(selected, {}, 'inbox-agent')).toEqual({
        data: [],
        next_cursor: null,
        unread_count: 0,
      });
    if (action === 'count') expect(await center.countUnread(selected, 'inbox-agent')).toBe(0);
    if (action === 'details')
      await expect(center.findOne(selected, id, 'inbox-agent')).rejects.toMatchObject({
        status: 404,
      });
    if (action === 'read')
      await expect(center.markRead(selected, id, 'inbox-agent')).rejects.toMatchObject({
        status: 404,
      });
    if (action === 'read-all') expect(await center.markAllRead(selected, 'inbox-agent')).toBe(0);
    expect(
      (await db.pool.query('SELECT is_read FROM in_app_notifications WHERE id=$1', [id])).rows[0]
        .is_read
    ).toBe(false);
  });
}
