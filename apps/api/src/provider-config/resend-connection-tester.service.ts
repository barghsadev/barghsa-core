import { fetchPublicProvider } from '@barghsa/shared/auth-delivery';
import { isTransientEmailError } from '@barghsa/shared/notification-delivery';
import { readCappedJson } from '@barghsa/shared/storage';
import { Injectable, Inject, Logger, Optional } from '@nestjs/common';
import { resendFromHeader, type ResendConfig } from './resend-config.schema';

/**
 * Live Resend connection tester (E-05, T-05.06.03).
 *
 * Validates the configured sending domain is verified in the target Resend
 * account, then sends a real test email to the admin's address through the
 * Resend HTTP API (`POST /emails`). Results are safe, non-secret success or
 * failure diagnostics; the API key is never surfaced.
 */

export interface ResendTestResult {
  ok: boolean;
  /** Safe, non-secret human-readable error when `ok` is false. */
  error?: string;
  transient?: boolean;
}

/** A domain record returned by the Resend `/domains` endpoint. */
export interface ResendDomainRecord {
  id: string;
  name: string;
  status: string;
}

/** Shape of the Resend `/emails` POST response. */
export interface ResendEmailResponse {
  /** Present on success. */
  id?: string;
  /** Safe connection-test diagnostic on failure. */
  message?: string;
  httpStatus?: number;
}

/**
 * Minimal Resend REST client surface. Injected so tests can override it without
 * real credentials (`RESEND_API_CLIENT`).
 */
export interface ResendApiClientLike {
  listDomains: (apiKey: string) => Promise<ResendDomainRecord[]>;
  sendEmail: (
    apiKey: string,
    payload: { from: string; to: string; subject: string; text?: string; reply_to?: string }
  ) => Promise<ResendEmailResponse>;
}

/** Injection token to override the Resend HTTP client (used by tests). */
export const RESEND_API_CLIENT = Symbol('RESEND_API_CLIENT');

const RESEND_API_BASE = 'https://api.resend.com';
const MAX_DOMAIN_LIST_BYTES = 2 * 1024 * 1024;
const MAX_RECEIPT_BYTES = 64 * 1024;

const defaultApiClient: ResendApiClientLike = {
  async listDomains(apiKey) {
    const res = await fetchPublicProvider(`${RESEND_API_BASE}/domains`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw Object.assign(new Error(await safeApiError(res, 'listing domains')), {
        httpStatus: res.status,
      });
    }
    const body = (await readCappedJson(res, MAX_DOMAIN_LIST_BYTES)) as {
      data?: ResendDomainRecord[];
    } | null;
    const domains = body?.data ?? [];
    if (
      !Array.isArray(domains) ||
      domains.some((item) => typeof item?.name !== 'string' || typeof item?.status !== 'string')
    ) {
      throw new Error('Resend returned an invalid domain list');
    }
    return domains;
  },
  async sendEmail(apiKey, payload) {
    const res = await fetchPublicProvider(`${RESEND_API_BASE}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 200 || res.status === 201) {
      const body = (await readCappedJson(res, MAX_RECEIPT_BYTES)) as { id?: unknown } | null;
      return typeof body?.id === 'string' && body.id.trim() ? { id: body.id } : {};
    }
    return await safeApiError(res, 'sending test email').then((msg) => ({
      message: msg,
      httpStatus: res.status,
    }));
  },
};

/** Connection diagnostics are stored in staff-visible provider history. */
async function safeApiError(res: Response, action: string): Promise<string> {
  await res.body?.cancel().catch(() => {});
  return `${action} failed (HTTP ${res.status})`;
}

/** Strip credentials and contacts that Resend may echo. */
function sanitizeError(error: unknown, config: ResendConfig, recipient: string): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const value of [
    config.api_key,
    config.webhook_secret,
    recipient,
    config.from_email,
    config.reply_to,
  ]) {
    if (value) message = message.split(value).join('••••');
  }
  return message.slice(0, 1000);
}

@Injectable()
export class ResendConnectionTesterService {
  private readonly logger = new Logger(ResendConnectionTesterService.name);
  private readonly client: ResendApiClientLike;

  constructor(
    @Optional()
    @Inject(RESEND_API_CLIENT)
    injectedClient?: ResendApiClientLike
  ) {
    this.client = injectedClient ?? defaultApiClient;
  }

  /** Domain to verify: explicit `sending_domain`, else the `from_email` domain. */
  private targetDomain(config: ResendConfig): string {
    if (config.sending_domain?.trim()) return config.sending_domain.trim();
    const at = config.from_email.lastIndexOf('@');
    return at >= 0 ? config.from_email.slice(at + 1) : config.from_email;
  }

  /**
   * Validate domain verification, then send a real test email through Resend to
   * the admin's address. Never throws; returns a safe, non-secret result.
   */
  async test(
    config: ResendConfig,
    recipient: string,
    beforeSend?: () => Promise<void>
  ): Promise<ResendTestResult> {
    const domain = this.targetDomain(config);

    // 1. Validate domain verification.
    let domains: ResendDomainRecord[];
    try {
      domains = await this.client.listDomains(config.api_key);
    } catch (err) {
      const message = sanitizeError(err, config, recipient);
      this.logger.warn('Resend domain lookup failed');
      return {
        ok: false,
        error: `Could not verify sending domain: ${message}`,
        transient: isTransientEmailError(err),
      };
    }
    const match = domains.find((d) => d.name.toLowerCase() === domain.toLowerCase());
    if (!match) {
      return {
        ok: false,
        error: `Sending domain "${domain}" is not registered in this Resend account.`,
      };
    }
    if (match.status !== 'verified') {
      return {
        ok: false,
        error: `Sending domain "${domain}" is not verified yet. Complete DNS verification in Resend first.`,
      };
    }

    // 2. Send a real test email to the admin's address.
    try {
      await beforeSend?.();
      const result = await this.client.sendEmail(config.api_key, {
        from: resendFromHeader(config),
        to: recipient,
        ...(config.reply_to ? { reply_to: config.reply_to } : {}),
        subject: 'Email connection test',
        text: 'This test email confirms the Resend email provider configuration.',
      });
      if (result.id) return { ok: true };
      const message = sanitizeError(
        result.message ?? 'Resend did not confirm delivery',
        config,
        recipient
      );
      this.logger.warn('Resend test-send failed');
      return { ok: false, error: message, transient: isTransientEmailError(result) };
    } catch (err) {
      const message = sanitizeError(err, config, recipient);
      this.logger.warn('Resend test-send failed');
      return { ok: false, error: message, transient: isTransientEmailError(err) };
    }
  }
}
