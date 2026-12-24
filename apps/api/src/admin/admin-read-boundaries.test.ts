import { describe, expect, it, vi } from 'vitest';
import { AdminController } from './admin.controller.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';

vi.mock('./staff-read-authority.js', () => ({
  recheckStaffAuthorityAfter: (_actor: unknown, _permission: unknown, read: () => unknown) =>
    read(),
}));

function request(permissions: string[]): AuthenticatedRequest {
  return {
    session: { operatingContext: 'staff', userId: 'reader', permissions, isAdmin: false },
  } as AuthenticatedRequest;
}
function fixture() {
  const logs = vi.fn().mockResolvedValue({ logs: [], total: 0 });
  const templates = vi.fn().mockResolvedValue([]);
  const staff = vi.fn().mockResolvedValue({ staff: [], total: 0 });
  return {
    logs,
    templates,
    staff,
    controller: new AdminController(
      { listStaff: staff } as never,
      {} as never,
      {} as never,
      { list: templates } as never,
      { findDeliveryLogs: logs } as never
    ),
  };
}
describe('privileged delivery log reads', () => {
  it.each(
    [[], ['admin:notifications:edit'], ['admin:notification-providers:edit']].map(
      (permissions) => ({ permissions })
    )
  )('denies unrelated capabilities $permissions', async ({ permissions }) => {
    const { controller, logs } = fixture();
    await expect(controller.listDeliveryLogs(request(permissions))).rejects.toMatchObject({
      status: 403,
    });
    expect(logs).not.toHaveBeenCalled();
  });
  it('requires the current jobs-read capability and honors revocation', async () => {
    const { controller, logs } = fixture();
    const req = request(['admin:jobs:view']);
    await expect(controller.listDeliveryLogs(req)).resolves.toEqual({ logs: [], total: 0 });
    expect(logs).toHaveBeenCalledWith({}, expect.objectContaining({ userId: 'reader' }));
    req.session.permissions = [];
    await expect(controller.listDeliveryLogs(req)).rejects.toMatchObject({ status: 403 });
    expect(logs).toHaveBeenCalledOnce();
  });
  it.each([
    { channel: 'push', status: 'delivered' },
    { channel: ['sms', 'email'], status: 'failed' },
    { channel: 'sms', status: 'queued' },
    { channel: 'sms', status: ['sending', 'failed'] },
  ])('keeps malformed filters out of the delivery query: %j', async ({ channel, status }) => {
    const { controller, logs } = fixture();
    await expect(
      controller.listDeliveryLogs(
        request(['admin:jobs:view']),
        undefined,
        channel as 'sms',
        status as 'failed'
      )
    ).rejects.toMatchObject({ status: 400 });
    expect(logs).not.toHaveBeenCalled();
  });
  it('passes bounded page inputs and channel/status selection', async () => {
    const { controller, logs } = fixture();
    const id = '01a50000-1000-7000-8000-000000000001';
    await controller.listDeliveryLogs(
      request(['admin:jobs:view']),
      id,
      'email',
      'failed',
      '20',
      '40'
    );
    expect(logs).toHaveBeenCalledWith(
      {
        notificationId: id,
        channel: 'email',
        status: 'failed',
        limit: 20,
        offset: 40,
      },
      expect.objectContaining({ userId: 'reader' })
    );
  });
  it('does not pass nonnumeric pagination into database queries', async () => {
    const { controller, logs } = fixture();
    await controller.listDeliveryLogs(
      request(['admin:jobs:view']),
      undefined,
      undefined,
      undefined,
      'not-a-number',
      'NaN'
    );
    expect(logs).toHaveBeenCalledWith({}, expect.objectContaining({ userId: 'reader' }));
  });
});
describe('staff and template list filters', () => {
  it('passes staff pagination without silently discarding it', async () => {
    const { controller, staff } = fixture();
    await controller.listStaff('10', '20', request(['admin:staff:view']));
    expect(staff).toHaveBeenCalledWith({ limit: 10, offset: 20 });
  });
  it.each(['1000001', '1e3', '1.5', ['1', '2']])(
    'rejects unsafe staff offsets %j before reading',
    async (offset) => {
      const { controller, staff } = fixture();
      await expect(
        controller.listStaff('10', offset as string, request(['admin:staff:view']))
      ).rejects.toMatchObject({ status: 400 });
      expect(staff).not.toHaveBeenCalled();
    }
  );
  it('falls back to service defaults for invalid staff pagination', async () => {
    const { controller, staff } = fixture();
    await controller.listStaff('bad', 'bad', request(['admin:staff:view']));
    expect(staff).toHaveBeenCalledWith({});
  });
  it.each([
    { locale: 'en', channel: 'email', status: 'active' },
    { locale: 'fa', channel: 'sms', status: 'draft' },
    { locale: 'en', channel: 'in_app', status: 'active' },
  ])('preserves template filters $locale/$channel/$status', async (filters) => {
    const { controller, templates } = fixture();
    await controller.listNotificationTemplates(
      filters.locale,
      filters.channel,
      filters.status,
      request(['admin:notifications:edit'])
    );
    expect(templates).toHaveBeenCalledWith(filters);
  });
  it('does not forward unsupported template enums', async () => {
    const { controller, templates } = fixture();
    await controller.listNotificationTemplates(
      'unknown',
      'push',
      'deleted',
      request(['admin:notifications:edit'])
    );
    expect(templates).toHaveBeenCalledWith({});
  });
});

it('passes an exact trimmed event key alongside every independent filter', async () => {
  const { controller, templates } = fixture();
  await controller.listNotificationTemplates(
    'fa',
    'sms',
    'archived',
    request(['admin:notifications:edit']),
    " literal'_% "
  );
  expect(templates).toHaveBeenCalledWith({
    eventKey: "literal'_%",
    locale: 'fa',
    channel: 'sms',
    status: 'archived',
  });
});
it.each(
  [['invoice.issued'], 'invoice issued', 'x'.repeat(101), '   ', 42, { key: 'invoice.issued' }].map(
    (eventKey) => ({ eventKey })
  )
)('rejects invalid event-key query inputs before reading data', async ({ eventKey }) => {
  const { controller, templates } = fixture();
  await expect(
    controller.listNotificationTemplates(
      undefined,
      undefined,
      undefined,
      request(['admin:notifications:edit']),
      eventKey
    )
  ).rejects.toMatchObject({ status: 400, fields: ['eventKey'] });
  expect(templates).not.toHaveBeenCalled();
});
it('checks template-read permission before validating a private query', async () => {
  const { controller, templates } = fixture();
  await expect(
    controller.listNotificationTemplates(undefined, undefined, 'archived', request([]), ['invalid'])
  ).rejects.toMatchObject({ status: 403 });
  expect(templates).not.toHaveBeenCalled();
});
