import { guardedRequest } from '@barghsa/shared/ai-models';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpBillDataProvider, suggestEnergy } from './electricity-bill-data.service.js';

vi.mock('@barghsa/shared/ai-models', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barghsa/shared/ai-models')>()),
  guardedRequest: vi.fn(),
}));

function reply(status: number, payload?: unknown) {
  return {
    status,
    headers: {},
    body: Buffer.from(payload === undefined ? '' : JSON.stringify(payload)),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.mocked(guardedRequest).mockReset();
});

describe('hourly bill-data suggestion', () => {
  it('uses distinct valid hourly readings and discloses sparse coverage', () => {
    expect(
      suggestEnergy(
        [
          { hour: '2026-09-01T00:00:00Z', kwh: 2 },
          { hour: '2026-09-01T00:00:00Z', kwh: 2 },
          { hour: '2026-09-01T02:00:00Z', kwh: 4 },
          { hour: 'invalid', kwh: 9 },
        ],
        4,
        'meter'
      )
    ).toMatchObject({
      suggestedKwh: '12',
      dataSource: 'meter',
      dataTimestamp: '2026-09-01T02:00:00.000Z',
      coverage: 2 / 3,
      sampledHours: 2,
      dataPeriod: { start: '2026-09-01T00:00:00.000Z', end: '2026-09-01T03:00:00.000Z' },
    });
  });

  it('returns no estimate when the provider has no valid data', () => {
    expect(suggestEnergy([], 24, 'meter')).toBeNull();
    expect(suggestEnergy([{ hour: '2026-09-01T00:00:00Z', kwh: -1 }], 24, 'meter')).toBeNull();
  });
});

it('accepts valid hourly provider readings and surfaces authentication failure', async () => {
  vi.stubEnv('ELECTRICITY_BILL_DATA_URL', 'https://bills.example.com');
  vi.stubEnv('ELECTRICITY_BILL_DATA_TOKEN', 'test-token');
  const request = vi
    .mocked(guardedRequest)
    .mockResolvedValueOnce(
      reply(200, [
        { hour: '2026-09-01T00:00:00Z', kwh: 2.5 },
        { hour: 'bad', kwh: 10 },
      ])
    )
    .mockResolvedValueOnce(reply(401));
  const provider = new HttpBillDataProvider();
  expect(await provider.getHourlyConsumption('profile-1')).toEqual([
    { hour: '2026-09-01T00:00:00Z', kwh: 2.5 },
  ]);
  expect(String(request.mock.calls[0]?.[0])).toContain('/profiles/profile-1/hourly-consumption');
  await expect(provider.getHourlyConsumption('profile-1')).rejects.toThrow('auth_error');
});

it('fails fast at the configured threshold and recovers after one successful probe', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-24T12:00:00Z'));
  vi.stubEnv('ELECTRICITY_BILL_DATA_URL', 'https://bills.example.com');
  vi.stubEnv('ELECTRICITY_BILL_DATA_TOKEN', 'test-token');
  vi.stubEnv('BILL_PROVIDER_CIRCUIT_FAILURES', '3');
  vi.stubEnv('BILL_PROVIDER_CIRCUIT_WINDOW_MS', '60000');
  vi.stubEnv('BILL_PROVIDER_CIRCUIT_COOLDOWN_MS', '30000');
  const request = vi
    .mocked(guardedRequest)
    .mockResolvedValueOnce(reply(503))
    .mockResolvedValueOnce(reply(503))
    .mockResolvedValueOnce(reply(503))
    .mockResolvedValueOnce(reply(200, [{ hour: '2026-09-24T11:00:00Z', kwh: 3 }]))
    .mockResolvedValueOnce(reply(200, []));
  const provider = new HttpBillDataProvider();

  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(provider.getHourlyConsumption('profile-1')).rejects.toThrow('provider_error');
  }
  await expect(provider.getHourlyConsumption('profile-1')).rejects.toThrow(
    'Circuit breaker is OPEN'
  );
  expect(request).toHaveBeenCalledTimes(3);

  vi.advanceTimersByTime(29_999);
  await expect(provider.getHourlyConsumption('profile-1')).rejects.toThrow(
    'Circuit breaker is OPEN'
  );
  expect(request).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(1);
  await expect(provider.getHourlyConsumption('profile-1')).resolves.toEqual([
    { hour: '2026-09-24T11:00:00Z', kwh: 3 },
  ]);
  await expect(provider.getHourlyConsumption('profile-1')).resolves.toEqual([]);
  expect(request).toHaveBeenCalledTimes(5);
});

it('does not open the circuit while provider configuration is absent', async () => {
  vi.stubEnv('ELECTRICITY_BILL_DATA_URL', '');
  vi.stubEnv('ELECTRICITY_BILL_DATA_TOKEN', '');
  const request = vi.mocked(guardedRequest);
  const provider = new HttpBillDataProvider();
  for (let attempt = 0; attempt < 4; attempt++) {
    await expect(provider.getHourlyConsumption('profile-1')).rejects.toThrow('unconfigured');
  }
  expect(request).not.toHaveBeenCalled();
});
