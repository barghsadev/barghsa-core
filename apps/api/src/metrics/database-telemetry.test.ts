import { createServer } from 'node:http';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDatabaseTelemetry, type DatabaseTelemetrySnapshot } from './database-telemetry.js';
import { createMetricsSnapshot } from '../test/metrics-fixture.js';

beforeEach(() => {
  vi.stubEnv('OTEL_EXPORTER_OTLP_METRICS_ENDPOINT', '');
  vi.stubEnv('BARGHSA_OTLP_METRICS_ORIGIN', 'https://collector.example.test');
  vi.stubEnv('OTEL_EXPORTER_OTLP_METRICS_HEADERS', '');
  vi.stubEnv('OTEL_EXPORTER_OTLP_HEADERS', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('creates no exporter without an explicit metrics endpoint', () => {
  expect(createDatabaseTelemetry(() => ({ metrics: null, replicationLag: null }))).toBeNull();
});
it.each([
  'not a URL',
  'file:///tmp/metrics',
  'https://collector-user:fixture-only@collector.example.test/v1/metrics',
  'https://collector.example.test/v1/metrics#fragment',
  'https://other.example.test/v1/metrics',
  'http://trace-collector:4318/v1/traces',
  'http://otel-collector:4318/v1/traces',
  'http://127.0.0.1:1234/v1/metrics',
])('rejects invalid endpoint %s', (endpoint) => {
  expect(() =>
    createDatabaseTelemetry(() => ({ metrics: null, replicationLag: null }), { endpoint })
  ).toThrow(/Invalid OTLP/);
});

it('closes a streaming collector response at the connection deadline and resumes export', async () => {
  let streaming = true;
  let closed = false;
  let accepted = 0;
  const headers: (string | undefined)[] = [];
  vi.stubEnv('OTEL_EXPORTER_OTLP_METRICS_HEADERS', 'x-collector-auth=fixture-only');
  const receiver = createServer((request, response) => {
    request.resume();
    headers.push(request.headers['x-collector-auth'] as string | undefined);
    response.writeHead(200, { 'content-type': 'application/json' });
    if (!streaming) {
      accepted++;
      response.end('{}');
      return;
    }
    response.flushHeaders();
    const timer = setInterval(() => response.write(' '), 20);
    response.once('close', () => {
      closed = true;
      clearInterval(timer);
    });
  });
  await new Promise<void>((done) => receiver.listen(0, '127.0.0.1', done));
  const address = receiver.address();
  if (!address || typeof address === 'string') throw new Error('Missing collector address');
  vi.stubEnv('BARGHSA_OTLP_METRICS_ORIGIN', `http://127.0.0.1:${address.port}`);
  const provider = createDatabaseTelemetry(() => ({ metrics: null, replicationLag: null }), {
    endpoint: `http://127.0.0.1:${address.port}/v1/metrics`,
    intervalMs: 60_000,
    timeoutMs: 250,
  })!;
  try {
    await provider.forceFlush();
    await expect.poll(() => closed, { timeout: 2_000 }).toBe(true);
    expect(headers).toEqual(['fixture-only']);
    streaming = false;
    await provider.forceFlush();
    expect(accepted).toBe(1);
    expect(headers).toEqual(['fixture-only', 'fixture-only']);
  } finally {
    streaming = false;
    receiver.closeAllConnections();
    try {
      await provider.shutdown({ timeoutMillis: 2000 });
    } finally {
      await new Promise<void>((done) => receiver.close(() => done()));
    }
  }
});
it.each([
  { intervalMs: 0 },
  { intervalMs: 1.5 },
  { intervalMs: 300001 },
  { timeoutMs: 0 },
  { timeoutMs: 15001 },
  { intervalMs: 1000, timeoutMs: 2000 },
])('rejects invalid exporter timing %j', (timing) => {
  vi.stubEnv('BARGHSA_OTLP_METRICS_ORIGIN', 'http://127.0.0.1:1');
  expect(() =>
    createDatabaseTelemetry(() => ({ metrics: null, replicationLag: null }), {
      endpoint: 'http://127.0.0.1:1/v1/metrics',
      ...timing,
    })
  ).toThrow('Invalid OTLP metrics timing');
});

type Point = { asDouble?: number; asInt?: string };
type Metric = { name: string; gauge?: { dataPoints: Point[] }; sum?: { dataPoints: Point[] } };
type Payload = { resourceMetrics: { scopeMetrics: { metrics: Metric[] }[] }[] };
it('exports exact current samples and omits stale samples through failure and recovery', async () => {
  const received: Payload[] = [];
  const receiver = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    received.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Payload);
    response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
  });
  await new Promise<void>((done) => receiver.listen(0, '127.0.0.1', done));
  const address = receiver.address();
  if (!address || typeof address === 'string') throw new Error('Missing collector address');
  let current: DatabaseTelemetrySnapshot = { metrics: createMetricsSnapshot(), replicationLag: 12 };
  let snapshotError = false;
  vi.stubEnv('BARGHSA_OTLP_METRICS_ORIGIN', `http://127.0.0.1:${address.port}`);
  const provider = createDatabaseTelemetry(
    () => {
      if (snapshotError) throw new Error('snapshot unavailable');
      return current;
    },
    {
      endpoint: `http://127.0.0.1:${address.port}/v1/metrics`,
      intervalMs: 60000,
      timeoutMs: 1000,
    }
  )!;
  const points = (name: string) =>
    received
      .at(-1)!
      .resourceMetrics.flatMap((resource) => resource.scopeMetrics)
      .flatMap((scope) => scope.metrics)
      .filter((metric) => metric.name === name)
      .flatMap((metric) => metric.gauge?.dataPoints ?? metric.sum?.dataPoints ?? [])
      .map((point) => point.asDouble ?? Number(point.asInt));
  try {
    await provider.forceFlush();
    expect(points('postgresql.connections.active')).toEqual([10]);
    expect(points('postgresql.replication.lag')).toEqual([12]);
    expect(points('postgresql.query.calls')).toEqual([55]);
    current = { metrics: null, replicationLag: null };
    await provider.forceFlush();
    expect(points('postgresql.collection.success')).toEqual([0]);
    expect(points('postgresql.connections.active')).toEqual([]);
    expect(points('postgresql.query.calls')).toEqual([]);
    current = {
      metrics: { ...createMetricsSnapshot(), activeConnections: 20 },
      replicationLag: null,
    };
    await provider.forceFlush();
    expect(points('postgresql.collection.success')).toEqual([1]);
    expect(points('postgresql.connections.active')).toEqual([20]);
    expect(points('postgresql.replication.lag')).toEqual([]);
    snapshotError = true;
    await provider.forceFlush();
    expect(points('postgresql.collection.success')).toEqual([0]);
    expect(points('postgresql.connections.active')).toEqual([]);
  } finally {
    await provider.shutdown({ timeoutMillis: 2000 });
    await new Promise<void>((done) => receiver.close(() => done()));
  }
});
