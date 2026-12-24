import { isBlockedIp } from '@barghsa/telemetry/public-network';
export { isBlockedIp } from '@barghsa/telemetry/public-network';
import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';

/**
 * SMTP destination network guard (E-05, T-05.06.02).
 *
 * SSRF defence: an admin-supplied SMTP `host` is resolved and its addresses are
 * checked against private/reserved ranges before any connection is attempted.
 * This prevents the email-test feature from being abused to reach loopback,
 * RFC1918, link-local, or metadata endpoints (security ledger: "Provider SSRF
 * via SMTP config"). A deployment-level allow-list (`SMTP_HOST_ALLOWLIST`)
 * explicitly opts specific hosts/subnet entries out of the block.
 */

/** Raised when an SMTP destination is (or resolves to) a blocked address. */
export class SmtpDestinationBlockedError extends Error {
  constructor(
    public readonly host: string,
    public readonly detail: string
  ) {
    super(`SMTP destination '${host}' is not allowed: ${detail}`);
    this.name = 'SmtpDestinationBlockedError';
  }
}

export type HostResolver = (host: string) => Promise<string[]>;

/** Default resolver: IP literals pass through; host names resolved over DNS. */
const defaultResolve: HostResolver = async (host) => {
  if (isIP(host) !== 0) return [host];
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((r) => r.address);
};

/** Env var holding a comma-separated allow-list of SMTP hosts. */
const ALLOWLIST_ENV = 'SMTP_HOST_ALLOWLIST';

function readAllowlistFromEnv(): readonly string[] {
  const raw = process.env[ALLOWLIST_ENV] ?? '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '');
}

/** Exact host-match against the allow-list. */
export function hostIsAllowlisted(host: string, allowlist: readonly string[]): boolean {
  const h = normalizeHost(host);
  if (!h) return false;
  return allowlist.some((entry) => normalizeHost(entry) === h);
}

export interface SmtpNetworkGuardDeps {
  /** Explicitly permitted SMTP hosts that bypass the private-range block. */
  allowlist: readonly string[];
  /** Injectable DNS resolver (defaults to `dns.promises.lookup`). */
  resolve: HostResolver;
}

const DEFAULT_ALLOWED: SmtpNetworkGuardDeps['allowlist'] = [];

/** SSRF guard for SMTP destinations; injectable resolver for tests. */
export class SmtpNetworkGuard {
  private readonly allowlist: readonly string[];
  private readonly resolve: HostResolver;

  constructor(deps: Partial<SmtpNetworkGuardDeps> = {}) {
    this.allowlist = deps.allowlist ?? readAllowlistFromEnv() ?? DEFAULT_ALLOWED;
    this.resolve = deps.resolve ?? defaultResolve;
  }

  /**
   * Throw `SmtpDestinationBlockedError` when `host` resolves to (or is) a
   * private/reserved address and is not on the allow-list.
   */
  async assertHostAllowed(host: string): Promise<void> {
    await this.resolveAllowedHost(host);
  }

  /** Return the checked address so the caller can dial it without a second DNS lookup. */
  async resolveAllowedHost(host: string): Promise<string> {
    const h = normalizeHost(host);
    if (!h) throw new SmtpDestinationBlockedError(host, 'empty SMTP host');
    if (hostIsAllowlisted(h, this.allowlist)) return h;
    let ips: string[];
    try {
      ips = await this.resolve(h);
    } catch (err) {
      throw new SmtpDestinationBlockedError(
        host,
        `host could not be resolved: ${(err as Error).message}`
      );
    }
    if (ips.length === 0) {
      throw new SmtpDestinationBlockedError(host, 'host resolved to no addresses');
    }
    const blocked = ips.find(isBlockedIp);
    if (blocked !== undefined) {
      throw new SmtpDestinationBlockedError(host, `resolves to blocked address ${blocked}`);
    }
    return ips[0]!;
  }
}
