import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';
import { ROOT_CONTEXT, SpanKind, SpanStatusCode, defaultTextMapGetter } from '@opentelemetry/api';
import { W3CTraceContextPropagator, hrTimeToMilliseconds } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { AlwaysOnSampler, BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { publicLookup } from './public-network.js';
import { deploymentEnvironment } from './environment.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Tracer } from '@opentelemetry/api';

/** Bound DNS, TLS and continuously streaming responses as well as idle requests. */
export async function collectorAgent(protocol: string, timeoutMs: number) {
  const { Agent } = protocol === 'https:' ? await import('node:https') : await import('node:http');
  // HTTP is reserved for the explicitly approved collector service or
  // loopback sidecar. Remote HTTPS sinks must dial public answers only.
  const agent = new Agent({
    keepAlive: false,
    ...(protocol === 'https:' ? { lookup: publicLookup } : {}),
  });
  const connect = agent.createConnection.bind(agent);
  agent.createConnection = (options, callback) => {
    const socket = connect(options, callback);
    if (socket) {
      const deadline = setTimeout(() => socket.destroy(), timeoutMs);
      deadline.unref();
      socket.once('close', () => clearTimeout(deadline));
    }
    return socket;
  };
  return agent;
}

const propagation = new W3CTraceContextPropagator();
export const operationTracer = new AsyncLocalStorage<Tracer>();

export function startPostgresSpan(traceparent: string) {
  const span = operationTracer
    .getStore()
    ?.startSpan(
      'postgresql.query',
      { kind: SpanKind.CLIENT, attributes: { 'db.system.name': 'postgresql' } },
      extractTraceparent(traceparent)
    );
  if (!span) return undefined;
  return (failed: boolean) => {
    if (failed) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
  };
}

export function extractTraceparent(value: unknown) {
  return typeof value === 'string' && value.length <= 512 && !value.includes(',')
    ? propagation.extract(ROOT_CONTEXT, { traceparent: value }, defaultTextMapGetter)
    : ROOT_CONTEXT;
}

export function observeStaticRequest(
  tracer: Tracer,
  request: IncomingMessage,
  response: ServerResponse,
  onFailure: (traceId: string, spanId: string) => void
) {
  const method = request.method === 'GET' || request.method === 'HEAD' ? request.method : '_OTHER';
  const span = tracer.startSpan(
    `HTTP ${method}`,
    { kind: SpanKind.SERVER, attributes: { 'http.request.method': method } },
    extractTraceparent(request.headers.traceparent)
  );
  const finish = () => {
    response.off('finish', finish);
    response.off('close', finish);
    const { traceId, spanId } = span.spanContext();
    if (response.headersSent) span.setAttribute('http.response.status_code', response.statusCode);
    if (!response.writableFinished || response.statusCode >= 500 || response.statusCode === 408) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      onFailure(traceId, spanId);
    }
    span.end();
  };
  response.once('finish', finish);
  response.once('close', finish);
}

/** Authorize each signal separately before the SDK attaches collector credentials. */
export function collectorEndpoint(endpoint: string, signal: 'traces' | 'metrics'): URL {
  const url = URL.parse(endpoint);
  const invalid = new Error(`Invalid OTLP ${signal} endpoint`);
  if (!url || url.username || url.password || /[?#\\\s]/.test(endpoint)) throw invalid;

  const internal = signal === 'traces' ? 'trace-collector:4318' : 'otel-collector:4318';
  if (endpoint === `http://${internal}/v1/${signal}`) return url;

  const approved =
    signal === 'traces'
      ? process.env.BARGHSA_OTLP_TRACES_ORIGIN
      : process.env.BARGHSA_OTLP_METRICS_ORIGIN;
  if (url.origin !== approved?.trim()) throw invalid;
  // A host-local sidecar needs its exact port and the standard ingestion path.
  if (
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    url.port &&
    endpoint === `${url.origin}/v1/${signal}`
  )
    return url;
  if (
    url.protocol !== 'https:' ||
    !url.hostname.includes('.') ||
    isIP(url.hostname) ||
    url.hostname.endsWith('.') ||
    url.hostname.endsWith('.localhost')
  )
    throw invalid;
  return url;
}

export function createTraceProvider(
  serviceName: 'barghsa-api' | 'barghsa-worker' | 'barghsa-ai-inference' | 'barghsa-web'
): TracerProvider | undefined {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?.trim();
  if (!endpoint) return undefined;
  const url = collectorEndpoint(endpoint, 'traces');

  const timeoutMs = Number(process.env.OTEL_EXPORTER_OTLP_TRACES_TIMEOUT || '2000');
  const sampleRate = Number(process.env.OTEL_TRACE_SUCCESS_SAMPLE_RATE || '0.1');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 5000)
    throw new Error('Invalid OTLP traces timeout');
  if (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1)
    throw new Error('Invalid OTLP traces sample rate');

  const exporter = new OTLPTraceExporter({
    url: url.toString(),
    timeoutMillis: timeoutMs,
    concurrencyLimit: 1,
    httpAgentOptions: (protocol) => collectorAgent(protocol, timeoutMs),
  });
  const batch = new BatchSpanProcessor({
    exporter,
    scheduledDelayMillis: 1000,
    exportTimeoutMillis: timeoutMs,
    maxQueueSize: 512,
    maxExportBatchSize: 512,
  });
  return new TracerProvider({
    resource: resourceFromAttributes({
      'service.name': serviceName,
      'deployment.environment.name': deploymentEnvironment(),
    }),
    sampler: new AlwaysOnSampler(),
    spanProcessors: [
      {
        onStart() {},
        onEnd(span) {
          // Choose at completion using the local outcome. Incoming flags do not set the sample rate.
          if (
            span.status.code === SpanStatusCode.ERROR ||
            hrTimeToMilliseconds(span.duration) > 500 ||
            Math.random() < sampleRate
          )
            batch.onEnd(span);
        },
        forceFlush: () => batch.forceFlush(),
        shutdown: () => batch.shutdown(),
      },
    ],
  });
}
