import type { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { VerificationProviderController } from './verification-provider.controller.js';
import type { AuthenticatedRequest } from '../session/session.guard.js';
import { StepUpGuard } from '../session/step-up.guard.js';

const config = { providerId: 'test-adapter', enabled: false, settings: {} };
const configStatus = { providerId: config.providerId, enabled: false, settingsConfigured: false };
function request(permissions: string[]): AuthenticatedRequest {
  return {
    session: { operatingContext: 'staff', userId: 'staff', permissions, isAdmin: false },
  } as AuthenticatedRequest;
}
function fixture() {
  const service = {
    listProviders: vi.fn().mockReturnValue([]),
    getAdapter: vi.fn().mockReturnValue({ displayName: 'Test adapter' }),
    getProviderConfigStatus: vi.fn().mockResolvedValue(configStatus),
    setProviderConfig: vi.fn(),
    resetCircuitBreaker: vi.fn().mockReturnValue(true),
    verify: vi.fn().mockResolvedValue({ status: 'unavailable' }),
  };
  return { service, controller: new VerificationProviderController(service as never) };
}
type Operation = {
  name: string;
  permission: string;
  run: (c: VerificationProviderController, r: AuthenticatedRequest) => unknown;
};
const operations: Operation[] = [
  { name: 'provider list', permission: 'admin:config:read', run: (c, r) => c.listProviders(r) },
  {
    name: 'configuration read',
    permission: 'admin:config:read',
    run: (c, r) => c.getProviderConfig(config.providerId, r),
  },
  {
    name: 'configuration write',
    permission: 'admin:config:write',
    run: (c, r) => c.setProviderConfig(config.providerId, config, r),
  },
  {
    name: 'breaker reset',
    permission: 'admin:config:write',
    run: (c, r) => c.resetCircuitBreaker(config.providerId, r),
  },
  {
    name: 'verification request',
    permission: 'verification:write',
    run: (c, r) => c.runVerification({ providerId: config.providerId, input: {} }, r),
  },
];
describe.each(operations)('$name permission boundary', ({ permission, run }) => {
  it('requires its own capability and immediately respects revocation', async () => {
    const { controller, service } = fixture();
    const req = request([permission]);
    await run(controller, req);
    for (const call of Object.values(service)) call.mockClear();
    req.session.permissions =
      permission === 'admin:config:read' ? ['admin:config:write'] : ['admin:config:read'];
    await expect(Promise.resolve().then(() => run(controller, req))).rejects.toMatchObject({
      status: 403,
    });
    for (const call of Object.values(service)) expect(call).not.toHaveBeenCalled();
  });
});
it.each(['setProviderConfig', 'resetCircuitBreaker'] as const)(
  'requires fresh step-up before %s',
  (operation) => {
    const handler = VerificationProviderController.prototype[operation];
    const reflector = new Reflector();
    const guard = new StepUpGuard(reflector);
    const req = request(['admin:config:write']);
    const context = {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => req }),
    } as unknown as ExecutionContext;

    expect(reflector.get(GUARDS_METADATA, handler)).toContain(StepUpGuard);
    for (const stale of [null, new Date('2000-01-01T00:00:00.000Z')]) {
      req.session.stepUpVerifiedAt = stale;
      expect(() => guard.canActivate(context)).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({ error: 'AUTHZ:STEP_UP_REQUIRED' }),
        })
      );
    }
    req.session.stepUpVerifiedAt = new Date();
    expect(guard.canActivate(context)).toBe(true);
  }
);
it('defaults unconfigured adapters to disabled without creating configuration', async () => {
  const { controller, service } = fixture();
  expect(
    await controller.getProviderConfig(config.providerId, request(['admin:config:read']))
  ).toEqual({ providerId: config.providerId, displayName: 'Test adapter', config: configStatus });
  expect(service.getProviderConfigStatus).toHaveBeenCalledWith(config.providerId);
  expect(service.setProviderConfig).not.toHaveBeenCalled();
});
it.each(['read', 'write', 'reset'])('returns 404 for unknown provider %s', async (action) => {
  const { controller, service } = fixture();
  service.getAdapter.mockReturnValue(undefined as never);
  service.resetCircuitBreaker.mockReturnValue(false);
  const req = request(['*']);
  const result =
    action === 'read'
      ? controller.getProviderConfig('missing', req)
      : action === 'write'
        ? controller.setProviderConfig('missing', { ...config, providerId: 'missing' }, req)
        : controller.resetCircuitBreaker('missing', req);
  await expect(result).rejects.toMatchObject({ status: 404 });
  expect(service.setProviderConfig).not.toHaveBeenCalled();
});
it.each([
  null,
  {},
  { ...config, enabled: 'true' },
  { ...config, settings: { ['k'.repeat(129)]: 'value' } },
  { ...config, settings: { token: 'x'.repeat(8193) } },
  { ...config, settings: Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, 'v'])) },
  { ...config, providerId: 'x'.repeat(129) },
  { ...config, settings: { secret: 1 } },
  { ...config, providerId: 'different' },
  { ...config, force: true },
])('rejects invalid or mismatched configuration %j before writes', async (body) => {
  const { controller, service } = fixture();
  await expect(
    controller.setProviderConfig(config.providerId, body, request(['admin:config:write']))
  ).rejects.toMatchObject({ status: 400 });
  expect(service.getAdapter).not.toHaveBeenCalled();
  expect(service.setProviderConfig).not.toHaveBeenCalled();
});
it.each([
  null,
  {},
  { providerId: '', input: {} },
  { providerId: 'test-adapter', input: [] },
  { providerId: 'test-adapter', input: {}, force: true },
])('rejects malformed verification request %j before invoking a provider', async (body) => {
  const { controller, service } = fixture();
  await expect(
    controller.runVerification(body, request(['verification:write']))
  ).rejects.toMatchObject({ status: 400 });
  expect(service.verify).not.toHaveBeenCalled();
});

it('rejects undeclared breaker reset input without resetting the provider', async () => {
  const { controller, service } = fixture();
  const req = request(['admin:config:write']);
  for (const invalid of [{ extra: true }, []]) {
    await expect(
      controller.resetCircuitBreaker(config.providerId, req, invalid)
    ).rejects.toMatchObject({
      status: 400,
      response: { error: 'VALIDATION:INPUT:INVALID' },
    });
  }
  expect(service.resetCircuitBreaker).not.toHaveBeenCalled();
  await expect(controller.resetCircuitBreaker(config.providerId, req, {})).resolves.toMatchObject({
    providerId: config.providerId,
  });
  expect(service.resetCircuitBreaker).toHaveBeenCalledExactlyOnceWith(config.providerId);
});

it('bounds adapter-specific input before provider lookup and preserves valid nested verification data', async () => {
  const { controller, service } = fixture();
  const req = request(['verification:write']);
  for (const input of [
    { ['x'.repeat(129)]: 1 },
    { nested: { value: 'آ'.repeat(8192) } },
    Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['k' + i, 1])),
  ]) {
    await expect(
      controller.runVerification({ providerId: config.providerId, input }, req)
    ).rejects.toMatchObject({ status: 400 });
  }
  expect(service.verify).not.toHaveBeenCalled();
  const input = { details: { legal: true, codes: ['x', 'y'] } };
  await controller.runVerification({ providerId: config.providerId, input }, req);
  expect(service.verify).toHaveBeenCalledExactlyOnceWith(config.providerId, input);
});
