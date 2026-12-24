import { HttpException } from '@nestjs/common';
import { ErrorCodes } from '@barghsa/shared/errors';
import { z } from 'zod';
import { InputFieldException } from '../common/input-field.exception';
import { SmtpConfigSchema } from './smtp-config.schema';
import { ResendConfigSchema } from './resend-config.schema';

export const emptyLifecycleBody = z.strictObject({}).optional();

export function assertProviderLifecycleBody(body: unknown): void {
  if (!emptyLifecycleBody.safeParse(body).success)
    throw new HttpException({ statusCode: 400, error: ErrorCodes.VALIDATION_PARSE_ZOD.code }, 400);
}

const emailFields: Record<string, string> = {
  host: 'host',
  port: 'port',
  security: 'security',
  username: 'username',
  password: 'password',
  connection_timeout: 'connectionTimeout',
  command_timeout: 'commandTimeout',
  from_name: 'fromName',
  from_email: 'fromEmail',
  reply_to: 'replyTo',
  api_key: 'apiKey',
  sending_domain: 'sendingDomain',
};
const smsFields: Record<string, string> = {
  api_key: 'key',
  sender: 'sender',
  timeout: 'timeout',
  throughput_limit: 'throughput',
  low_credit_threshold: 'credit',
  template_mappings: 'mappings',
};
export function providerInputError(
  issues: readonly { path: readonly PropertyKey[] }[],
  family: 'email' | 'sms'
) {
  const mapping = family === 'email' ? emailFields : smsFields;
  return new InputFieldException(
    issues.map((issue) =>
      issue.path[0] === 'config'
        ? (mapping[String(issue.path[1])] ?? 'config')
        : String(issue.path[0] ?? 'config')
    )
  );
}
/** Validate supplied draft fields; omission preserves existing values and write-only secrets. */
export const emailDraft = {
  smtp: SmtpConfigSchema.partial().strict(),
  resend: ResendConfigSchema.partial().strict(),
};
export const emailPatch = {
  smtp: emailDraft.smtp.extend({
    username: SmtpConfigSchema.shape.username.nullable(),
    from_name: SmtpConfigSchema.shape.from_name.nullable(),
    reply_to: SmtpConfigSchema.shape.reply_to.nullable(),
  }),
  resend: emailDraft.resend.extend({
    from_name: ResendConfigSchema.shape.from_name.nullable(),
    reply_to: ResendConfigSchema.shape.reply_to.nullable(),
    sending_domain: ResendConfigSchema.shape.sending_domain.nullable(),
  }),
};

export function validateEmailConfigPatch(
  transport: 'smtp' | 'resend',
  config: Record<string, unknown>,
  clearing = false
) {
  const schema = clearing ? emailPatch[transport] : emailDraft[transport];
  const parsed = schema.safeParse(config);
  if (!parsed.success)
    throw providerInputError(
      parsed.error.issues.map((issue) => ({ path: ['config', ...issue.path] })),
      'email'
    );
}
