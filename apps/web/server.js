// @ts-check
/**
 * Minimal production static file server for the Barghsa web SPA.
 *
 * Serves the built Vite output from `dist/` with:
 * - Immutable Cache-Control for content-hashed assets (match vite.config.ts)
 * - SPA fallback: all non-file requests serve index.html (client-side routing)
 * - Graceful shutdown on SIGTERM/SIGINT: drain active connections
 * - Optional OpenTelemetry export to a configured collector
 *
 * Port is read from the `PORT` environment variable (default 3000).
 * Shutdown grace period is configurable via `SHUTDOWN_GRACE_PERIOD_MS` (default 30_000).
 */

import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAuthEntryPath } from './entry-routes.js';
import { addEnvironmentIndicator } from './environment-indicator.js';
import { createTraceProvider, observeStaticRequest } from '@barghsa/telemetry';

const __dirname = join(fileURLToPath(import.meta.url), '..');
const DEFAULT_DIST_DIR = resolve(__dirname, 'dist');
const lifecycleCorrelationId = randomUUID();

function webEnvironment() {
  const configured = process.env['BARGHSA_DEPLOYMENT_ENV'] ?? process.env['NODE_ENV'];
  return configured === 'development' || configured === 'staging' ? configured : 'production';
}

/** @param {'info' | 'warn' | 'error'} level @param {string} message */
function logLifecycle(level, message) {
  const environment = webEnvironment();
  if (environment === 'production' && level === 'info') return;
  process.stderr.write(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      service: 'web',
      environment,
      correlationId: lifecycleCorrelationId,
      event: 'web.lifecycle',
      message,
    }) + '\n'
  );
}
const COMPONENT_STYLE_SOURCES = [
  "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='", // Sonner 2.0.8 toast styling
  "'sha256-kLmvWqfziFavKtqHqRsb90f006UAK2Dmd0It5Iz2KFA='", // Base UI 1.7.0 scrollbar styling
].join(' ');

/** Content-hashed asset pattern matching vite.config.ts */
const IMMUTABLE_PATTERN =
  /\/assets\/(?:.+-[a-zA-Z0-9_-]{8,}\.|(?:profile-choices\/)?[a-zA-Z0-9_-]{8}\.js(?:\.|$))/;

/** MIME types for common static assets */
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.csv': 'text/csv',
  '.map': 'application/json',
};

/**
 * Resolve and validate a URL path against the dist directory.
 * Returns the absolute file path, or null if the request escapes the dist
 * directory (defends against directory traversal).
 */
function resolveDistPath(distDir, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  const filePath = resolve(distDir, '.' + decoded);
  // Ensure the resolved path stays within the dist directory
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    return null;
  }
  return filePath;
}

/**
 * Try to serve a static file from dist.
 * Returns the file content and MIME type, or null if not found.
 */
async function serveFile(distDir, urlPath, acceptEncoding = '') {
  const filePath = resolveDistPath(distDir, urlPath);
  if (!filePath) return null;
  const immutable = IMMUTABLE_PATTERN.test(filePath.slice(distDir.length));
  if (immutable && /\.(js|css)\.(gz|br)$/.test(filePath)) return null;

  try {
    const stats = await stat(filePath);
    if (!stats.isFile()) return null;
    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    if (immutable && (ext === '.js' || ext === '.css')) {
      for (const { coding, suffix } of preferredEncodings(acceptEncoding)) {
        try {
          const content = await readFile(`${filePath}.${suffix}`);
          return { content, contentType, immutable, encoding: coding };
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
    }
    return { content: await readFile(filePath), contentType, immutable };
  } catch {
    return null;
  }
}

function preferredEncodings(header) {
  const quality = new Map();
  for (const entry of header.toLowerCase().split(',')) {
    const [name, parameter] = entry.trim().split(';');
    const q = parameter?.trim().match(/^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/);
    quality.set(name.trim(), parameter === undefined ? 1 : Number(q?.[1] ?? 0));
  }
  const wildcard = quality.get('*') ?? 0;
  const identity = quality.get('identity') ?? 0;
  return [
    { coding: 'br', suffix: 'br', weight: quality.get('br') ?? wildcard },
    { coding: 'gzip', suffix: 'gz', weight: quality.get('gzip') ?? wildcard },
  ]
    .filter(({ weight }) => weight > 0 && weight >= identity)
    .sort((a, b) => b.weight - a.weight);
}

/**
 * Create a configured HTTP server with graceful shutdown support.
 *
 * The returned server has a `shutdown()` method that handles SIGTERM/SIGINT:
 * 1. Stops accepting new connections.
 * 2. Waits for in-flight requests to complete (up to the grace period).
 * 3. Force-closes remaining keep-alive connections after the deadline.
 * 4. Exits with code 0 on clean shutdown, or code 1 on deadline expiry.
 *
 * @param {object} [options]
 * @param {string} [options.distDir] Directory to serve (defaults to ../dist)
 * @param {ReturnType<typeof createTraceProvider>} [options.traceProvider] Server-owned telemetry
 * @returns {import('node:http').Server & { shutdown: (signal?: string) => void }}
 */
export function createStaticServer(options = {}) {
  const distDir = resolve(options.distDir ?? DEFAULT_DIST_DIR);
  const environment = webEnvironment();
  const tracer = options.traceProvider?.getTracer('barghsa.web.http');
  const historyPreloads = readFile(join(distDir, '.vite', 'history-preloads.json'), 'utf8')
    .then((content) => JSON.parse(content))
    .catch(() => ({}));
  const cspMode = process.env['WEB_CSP_MODE'] ?? 'report-only';
  if (cspMode !== 'report-only' && cspMode !== 'enforce') {
    throw new Error('WEB_CSP_MODE must be report-only or enforce');
  }
  const cspHeader =
    cspMode === 'enforce' ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only';

  /** @type {Set<import('node:net').Socket>} */
  const activeConnections = new Set();
  /** @type {Map<import('node:net').Socket, number>} */
  const pendingResponses = new Map();
  let shuttingDown = false;

  const server = createServer(async (req, res) => {
    const socket = req.socket;
    pendingResponses.set(socket, (pendingResponses.get(socket) ?? 0) + 1);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const remaining = (pendingResponses.get(socket) ?? 1) - 1;
      if (remaining) pendingResponses.set(socket, remaining);
      else pendingResponses.delete(socket);
      if (shuttingDown && !remaining) socket.end();
    };
    res.once('finish', finish);
    res.once('close', finish);
    if (tracer) {
      const correlationId = randomUUID();
      res.setHeader('X-Correlation-ID', correlationId);
      observeStaticRequest(tracer, req, res, (traceId, spanId) => {
        process.stderr.write(
          JSON.stringify({
            timestamp: new Date().toISOString(),
            level: 'warn',
            service: 'web',
            environment,
            correlationId,
            event: 'web.request.failed',
            traceId,
            spanId,
            ...(res.headersSent ? { status: res.statusCode } : {}),
          }) + '\n'
        );
      });
    }
    const url = req.url ?? '/';
    res.setHeader('X-Environment', environment);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader(
      cspHeader,
      "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; script-src 'none'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'self'; report-uri /api/csp-report"
    );

    // Only trusted build output is annotated. Request headers never supply the nonce.
    const sendHtml = (content, preloads = []) => {
      const nonce = randomBytes(24).toString('base64');
      const links = preloads
        .filter((file) => typeof file === 'string' && /^assets\/[a-zA-Z0-9_-]+\.js$/.test(file))
        .map((file) => `<link rel="modulepreload" crossorigin href="/${file}">`)
        .join('');
      const html = addEnvironmentIndicator(content.toString('utf8'), environment)
        .replace('</head>', `${links}</head>`)
        .replace(/<(script|style|link)\b[^>]*>/gi, (tag, name) => {
          if (name.toLowerCase() === 'link' && !/\brel\s*=\s*["']modulepreload["']/i.test(tag))
            return tag;
          const clean = tag.replace(/\snonce\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
          return clean.replace(/^<\w+/, (start) => `${start} nonce="${nonce}"`);
        });
      res.setHeader(
        cspHeader,
        `default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; script-src 'strict-dynamic' 'nonce-${nonce}'; style-src 'self' 'nonce-${nonce}' ${COMPONENT_STYLE_SOURCES}; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'self'; report-uri /api/csp-report`
      );
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': Buffer.byteLength(html),
        'Cache-Control': 'private, no-store',
      });
      res.end(req.method === 'GET' ? html : undefined);
    };

    // Only handle GET and HEAD
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    // Try to serve the exact file
    const file = await serveFile(distDir, url, req.headers['accept-encoding']);

    if (file) {
      if (file.contentType.startsWith('text/html')) {
        sendHtml(file.content);
        return;
      }
      const releaseMetadata =
        url.split('?')[0] === '/release.json' || url.split('?')[0] === '/auth/release.json';
      const cacheControl = releaseMetadata
        ? 'no-cache, must-revalidate'
        : file.immutable
          ? 'public, immutable, max-age=31536000'
          : 'public, max-age=86400';

      res.writeHead(200, {
        'Content-Type': file.contentType,
        'Content-Length': file.content.length,
        'Cache-Control': cacheControl,
        ...(file.encoding ? { 'Content-Encoding': file.encoding } : {}),
      });

      if (req.method === 'GET') {
        res.end(file.content);
      } else {
        res.end();
      }
      return;
    }

    // Missing static files must not become successful, cacheable SPA documents.
    const requestedFile = resolveDistPath(distDir, url);
    if (
      !requestedFile ||
      requestedFile.includes(`${sep}assets${sep}`) ||
      Object.hasOwn(MIME_TYPES, extname(requestedFile).toLowerCase())
    ) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(req.method === 'GET' ? 'Not Found' : undefined);
      return;
    }

    // SPA fallback — serve index.html for client-side routing
    const authEntry = isAuthEntryPath(url);
    const index = await serveFile(distDir, authEntry ? '/auth/index.html' : '/index.html');
    if (index) {
      const route = url.split(/[?#]/, 1)[0].replace(/\/+$/, '');
      const files = authEntry ? [] : (await historyPreloads)?.[route];
      sendHtml(index.content, Array.isArray(files) ? files : []);
      return;
    }

    // 404 — nothing at all
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  });

  // ── Active connection tracking ────────────────────────────
  server.on('connection', (socket) => {
    activeConnections.add(socket);
    socket.once('close', () => {
      activeConnections.delete(socket);
    });
  });

  // Node can classify res.end(buffer) as idle before the buffer has flushed.
  // Keep those sockets until the actual response finish event.
  server.closeIdleConnections = () => {
    for (const socket of activeConnections) {
      if (!pendingResponses.has(socket)) socket.destroy();
    }
  };

  /**
   * Initiate graceful shutdown.
   *
   * 1. Stop accepting new connections.
   * 2. Set a safety-net force-exit timer.
   * 3. Close the HTTP server, draining in-flight requests.
   * 4. Once the server is closed, destroy any remaining keep-alive
   *    connections that weren't cleaned up.
   * 5. If the grace period expires before the server closes, force
   *    destroy all connections and exit with code 1.
   *
   * @param {string} [signal] Signal that triggered shutdown
   */
  server.shutdown = function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    /** Grace period in milliseconds */
    const gracePeriodMs = (() => {
      const raw = process.env['SHUTDOWN_GRACE_PERIOD_MS'] ?? '30000';
      const parsed = Number.parseInt(raw, 10);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 30_000;
    })();

    logLifecycle(
      'warn',
      `Received ${signal ?? 'unknown signal'} — starting graceful shutdown (${gracePeriodMs / 1_000}s deadline)`
    );

    // Safety-net timer — force exit if the deadline expires
    const forceExitTimer = setTimeout(() => {
      logLifecycle(
        'error',
        'Graceful shutdown deadline exceeded — destroying remaining connections'
      );
      for (const socket of activeConnections) {
        socket.destroy();
      }
      activeConnections.clear();
      process.exit(1);
    }, gracePeriodMs);
    forceExitTimer.unref();

    // Stop accepting new connections
    server.close(async (err) => {
      // Ignore ERR_SERVER_NOT_RUNNING — it's a no-op
      if (err && /** @type {NodeJS.ErrnoException} */ (err).code !== 'ERR_SERVER_NOT_RUNNING') {
        logLifecycle('error', 'Error closing HTTP server');
      } else {
        logLifecycle('info', 'HTTP server closed — no longer accepting requests');
      }

      // Drain remaining keep-alive connections
      for (const socket of activeConnections) {
        socket.destroy();
      }

      try {
        await options.traceProvider?.shutdown();
      } catch {
        logLifecycle('warn', 'OpenTelemetry traces shutdown did not complete');
      }
      clearTimeout(forceExitTimer);
      logLifecycle('info', 'Graceful shutdown complete');
      process.exit(0);
    });

    // Note: server.close() sets listening=false synchronously, so we
    // must NOT check !server.listening here — the close callback
    // handles all cases, including ERR_SERVER_NOT_RUNNING for servers
    // that were never started.
  };

  return /** @type {import('node:http').Server & { shutdown: (signal?: string) => void }} */ (
    server
  );
}

// ── Auto-start when run directly (Docker CMD) ─────────────
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const PORT = parseInt(process.env['PORT'] ?? '3000', 10);
  const server = createStaticServer({ traceProvider: createTraceProvider('barghsa-web') });

  // Register signal handlers for graceful shutdown
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      server.shutdown(signal);
    });
  }

  const HOST = process.env['HOST'] ?? '0.0.0.0';
  server.listen(PORT, HOST, () => {
    logLifecycle('info', 'Barghsa web server listening');
  });
}
