import { z } from 'zod/mini';
import { normalizeRecoveryUsername } from './auth-username.js';
import {
  STAFF_NAME_LIMIT,
  STAFF_ROLE_REASON_LIMIT,
  STAFF_USERNAME_LIMIT,
} from './staff-access-limits.js';

export interface StaffCreationDraft {
  username: string;
  firstName: string;
  lastName: string;
  roleIds: string[];
  activationMethod: 'link' | 'tempPassword';
}
export interface StaffRoleDraft {
  roleIds: string[];
  reason: string;
}

export function staffCreationSchema(
  messages: Record<keyof StaffCreationDraft, string>,
  availableRoles: string[],
  usernameTooLong: string
) {
  return z.custom<StaffCreationDraft>().check((ctx) => {
    const value = ctx.value;
    const issue = (field: keyof StaffCreationDraft, message = messages[field]) =>
      ctx.issues.push({
        code: 'custom',
        input: value[field],
        path: [field],
        message,
      });
    const username = value.username.trim();
    const { type, normalized } = normalizeRecoveryUsername(username);
    if (Math.max(username.length, normalized.length) > STAFF_USERNAME_LIMIT)
      issue('username', usernameTooLong);
    else if (value.activationMethod === 'link' && type !== 'email')
      issue('username', messages.activationMethod);
    else if (!type) issue('username');
    for (const field of ['firstName', 'lastName'] as const)
      if (!value[field].trim() || value[field].trim().length > STAFF_NAME_LIMIT) issue(field);
    if (value.roleIds.length > 50 || value.roleIds.some((id) => !availableRoles.includes(id)))
      issue('roleIds');
    if (!['link', 'tempPassword'].includes(value.activationMethod)) issue('activationMethod');
  });
}

export function staffRoleSchema(
  messages: Record<keyof StaffRoleDraft, string>,
  availableRoles: string[]
) {
  return z.custom<StaffRoleDraft>().check((ctx) => {
    const value = ctx.value;
    for (const field of ['roleIds', 'reason'] as const) {
      const invalid =
        field === 'reason'
          ? !value.reason.trim() || value.reason.trim().length > STAFF_ROLE_REASON_LIMIT
          : value.roleIds.some((id) => !availableRoles.includes(id));
      if (invalid)
        ctx.issues.push({
          code: 'custom',
          input: value[field],
          path: [field],
          message: messages[field],
        });
    }
  });
}

export function staffLookupSchema(message: string) {
  return z.custom<{ staffUserId: string }>().check((ctx) => {
    if (!ctx.value.staffUserId.trim())
      ctx.issues.push({
        code: 'custom',
        input: ctx.value.staffUserId,
        path: ['staffUserId'],
        message,
      });
  });
}
