import {
  fetchPublicProvider,
  SmsirConfigSchema,
  decryptProviderSecret,
  sendSmsirVerification,
  sendSmsirText,
} from '../auth-delivery/index.js';
import { resolvePath, renderTemplate } from '../notifications/template-engine.js';
import { PostgresRateLimiterStore } from '../rate-limit/index.js';
import type { DeliveryPool } from './email.js';
import {
  SmsCircuitBreaker,
  limitRecoveryProbeSignal,
  type EmailBreakerOutcome,
} from './email-breaker.js';
import { isTransientProviderError, requiresProviderConfigurationFix } from './email-errors.js';
import { DeliveryRejected, type DeliveryExecutor } from './execution.js';

interface SmsRecipient {
  providerId: string;
  destination: string;
}

export type SmsMessage = SmsRecipient &
  (
    | { mode?: undefined; templateId: string; parameters: Array<{ name: string; value: string }> }
    | { mode: 'direct'; sender: string; text: string }
  );

export function validSmsMessage(value: unknown): value is SmsMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Record<string, unknown>;
  if (
    typeof message.providerId !== 'string' ||
    !message.providerId.trim() ||
    typeof message.destination !== 'string' ||
    !/^(?:\+98|0)9\d{9}$/.test(message.destination)
  )
    return false;
  if (message.mode === 'direct')
    return (
      typeof message.sender === 'string' &&
      /^\d+$/.test(message.sender) &&
      Number.isSafeInteger(Number(message.sender)) &&
      Number(message.sender) > 0 &&
      typeof message.text === 'string' &&
      !!message.text.trim() &&
      message.text.length <= 1600
    );
  return (
    message.mode === undefined &&
    typeof message.templateId === 'string' &&
    /^\d+$/.test(message.templateId) &&
    Number.isSafeInteger(Number(message.templateId)) &&
    Number(message.templateId) > 0 &&
    Array.isArray(message.parameters) &&
    message.parameters.length > 0 &&
    message.parameters.every(
      (item) => item && typeof item.name === 'string' && typeof item.value === 'string'
    )
  );
}

export async function prepareSmsMessage(
  pool: DeliveryPool,
  destination: string,
  eventKey: string,
  allowList: string[],
  data: Record<string, unknown>,
  locale?: 'fa' | 'en',
  bodyTemplate?: string
): Promise<SmsMessage> {
  if (!/^(?:\+98|0)9\d{9}$/.test(destination))
    throw new DeliveryRejected('Invalid SMS destination');
  const rows = (
    await pool.query(
      "SELECT id,transport,config FROM sms_provider_configs WHERE status='active' AND last_test_status='passed'"
    )
  ).rows;
  if (rows.length !== 1 || rows[0]!.transport !== 'smsir' || typeof rows[0]!.id !== 'string')
    throw new Error('SMS provider unavailable');
  const config = SmsirConfigSchema.parse(rows[0]!.config);
  const candidates = config.template_mappings?.filter((item) => item.event_key === eventKey) ?? [];
  if (!candidates.length && typeof bodyTemplate === 'string') {
    const rendered = renderTemplate(bodyTemplate, allowList, { data, escapeValues: false });
    if (rendered.missing.length || rendered.unknown.length)
      throw new DeliveryRejected('SMS template data incomplete');
    const message: SmsMessage = {
      providerId: rows[0]!.id,
      destination,
      mode: 'direct',
      sender: config.sender,
      text: rendered.output,
    };
    if (!validSmsMessage(message)) throw new DeliveryRejected('Invalid direct SMS');
    return message;
  }
  const localized = locale ? candidates.filter((item) => item.locale === locale) : [];
  const mappings = localized.length
    ? localized
    : candidates.filter((item) => item.locale === undefined);
  if (mappings.length !== 1) throw new Error('SMS template mapping unavailable');
  const mapping = mappings[0]!;
  if (!mapping.variables || !Object.keys(mapping.variables).length)
    throw new Error('SMS template variables unavailable');
  const parameters = Object.entries(mapping.variables).map(([variable, name]) => {
    if (!allowList.includes(variable))
      throw new DeliveryRejected('SMS mapping variable is not approved');
    const value = resolvePath(data, variable);
    if ((typeof value !== 'string' && typeof value !== 'number') || String(value).length === 0)
      throw new DeliveryRejected('SMS template data incomplete');
    return { name, value: String(value) };
  });
  if (new Set(parameters.map((item) => item.name)).size !== parameters.length)
    throw new DeliveryRejected('Duplicate SMS provider parameter');
  return {
    providerId: rows[0]!.id as string,
    destination,
    templateId: mapping.template_id,
    parameters,
  };
}

export function createSmsSender(
  pool: DeliveryPool,
  request: typeof fetch = fetchPublicProvider,
  execute?: DeliveryExecutor
) {
  return async (message: SmsMessage, signal?: AbortSignal): Promise<string> => {
    signal?.throwIfAborted();
    if (!validSmsMessage(message)) throw new DeliveryRejected('Invalid SMS message');
    const rows = (
      await pool.query(
        "SELECT id,transport,config FROM sms_provider_configs WHERE status='active' AND last_test_status='passed'"
      )
    ).rows;
    if (rows.length !== 1 || rows[0]!.id !== message.providerId || rows[0]!.transport !== 'smsir')
      throw new Error('SMS provider changed; delivery requires reconciliation');
    const config = SmsirConfigSchema.parse(rows[0]!.config);
    if (message.mode === 'direct' && message.sender !== config.sender)
      throw new Error('SMS sender changed; delivery requires reconciliation');
    const quota = await new PostgresRateLimiterStore((sql, params) =>
      pool.query(sql, params)
    ).incrementSecurity(`provider:smsir:${message.providerId}`, config.throughput_limit, 60_000);
    if (!quota.allowed) throw new Error('SMS provider quota reached');
    signal?.throwIfAborted();
    const apiKey = decryptProviderSecret(config.api_key);
    const breaker = new SmsCircuitBreaker(pool);
    const decision = await breaker.decision(message.providerId);
    if (!decision.allow) throw new Error('SMS provider circuit is open');
    let providerOutcome: EmailBreakerOutcome | undefined;
    const send = async () => {
      const deliverySignal =
        decision.probeDeadlineMs === undefined
          ? signal
          : limitRecoveryProbeSignal(decision.probeDeadlineMs, signal);
      deliverySignal?.throwIfAborted();
      try {
        const base = process.env.SMSIR_API_BASE || 'https://api.sms.ir';
        const receipt =
          message.mode === 'direct'
            ? await sendSmsirText(
                apiKey,
                base,
                message.destination,
                message.sender,
                message.text,
                request,
                config.timeout * 1000,
                deliverySignal
              )
            : await sendSmsirVerification(
                apiKey,
                base,
                message.destination,
                message.templateId,
                message.parameters,
                request,
                config.timeout * 1000,
                deliverySignal
              );
        providerOutcome = { ok: true };
        return receipt;
      } catch (error) {
        // An owner-requested cancellation is not a provider-health failure.
        if (!signal?.aborted)
          providerOutcome = {
            ok: false,
            transient: isTransientProviderError(error),
            configurationFailure: requiresProviderConfigurationFix(error),
          };
        throw error;
      }
    };
    let receipt: string;
    try {
      receipt = execute
        ? await execute({ id: message.providerId, transport: 'smsir' }, send)
        : await send();
    } catch (error) {
      if (providerOutcome)
        await breaker
          .recordOutcome(message.providerId, {
            ...providerOutcome,
            ...(decision.probeToken ? { probeToken: decision.probeToken } : {}),
          })
          .catch(() => {});
      throw error;
    }
    if (providerOutcome)
      await breaker
        .recordOutcome(message.providerId, {
          ...providerOutcome,
          ...(decision.probeToken ? { probeToken: decision.probeToken } : {}),
        })
        .catch(() => {});
    // SMS.ir's send receipt contains an ID, not a balance. A successful send
    // brings the next credit check forward, capped to one check per 15 minutes.
    await pool
      .query(
        `UPDATE sms_provider_configs SET credit_next_check_at=NOW()
         WHERE id=$1 AND credit_checked_at < NOW()-INTERVAL '15 minutes'
           AND credit_next_check_at>NOW()`,
        [message.providerId]
      )
      .catch(() => {});
    return receipt;
  };
}
