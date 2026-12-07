import { datePickerAtTime } from '@barghsa/ui';
import {
  isStandardMaintenanceNotice,
  standardMaintenanceNotice,
} from '@barghsa/i18n/maintenance-public';
import {
  maintenanceCapabilities as capabilities,
  isMaintenanceCapability,
  type MaintenanceCapability,
} from './maintenance-capabilities.js';

export const maintenanceReasonMaxLength = 500;
export interface MaintenanceSetting {
  capability: MaintenanceCapability;
  active: boolean;
  reason: { fa: string; en: string } | null;
  estimatedUntil: string | null;
  owner: string | null;
  version: number;
  updatedAt: string | null;
}
export interface MaintenanceView extends MaintenanceSetting {
  canEdit: boolean;
}

export function isMaintenanceView(value: unknown): value is MaintenanceView {
  return isMaintenanceSetting(value) && 'canEdit' in value && typeof value.canEdit === 'boolean';
}
export interface MaintenanceHistoryEntry {
  id: string;
  setting: MaintenanceSetting;
}
export interface MaintenanceRecoveryDraft extends MaintenanceHistoryEntry {
  sourceId: string;
  baseVersion: number;
}
export interface MaintenanceHistory {
  baseVersion: number;
  items: MaintenanceHistoryEntry[];
  nextBeforeVersion: number | null;
  draft: MaintenanceRecoveryDraft | null;
}
export interface MaintenanceDraft {
  active: boolean;
  publishReason: boolean;
  reasonFa: string;
  reasonEn: string;
  owner: string;
  deadline: { date: Date | undefined; time: string; original: string | null; changed: boolean };
}
export function maintenanceDraft(
  setting: MaintenanceSetting | null,
  zone: string
): MaintenanceDraft {
  const publishReason = setting?.active === true && !isStandardMaintenanceNotice(setting.reason);
  return {
    active: setting?.active ?? false,
    publishReason,
    reasonFa: publishReason ? (setting?.reason?.fa ?? '') : '',
    reasonEn: publishReason ? (setting?.reason?.en ?? '') : '',
    owner: setting?.owner ?? '',
    deadline: maintenanceDeadlineDraft(setting?.estimatedUntil ?? null, zone),
  };
}
export function maintenanceDeadlineDraft(
  original: string | null,
  zone: string
): MaintenanceDraft['deadline'] {
  const date = original ? new Date(original) : undefined;
  return {
    date,
    time: date
      ? new Intl.DateTimeFormat('en-GB', {
          timeZone: zone,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
        }).format(date)
      : '00:00',
    original,
    changed: false,
  };
}
export function maintenanceDeadline(
  value: MaintenanceDraft['deadline'],
  zone: string
): string | null {
  if (!value.date) return null;
  if (!value.changed && value.original) return value.original;
  const match = /^(\d{2}):(\d{2})$/.exec(value.time);
  if (!match) return null;
  return (
    datePickerAtTime(value.date, Number(match[1]), Number(match[2]), zone)?.toISOString() ?? null
  );
}
export function maintenanceErrors(
  value: MaintenanceDraft,
  zone: string,
  now = Date.now()
): (keyof MaintenanceDraft)[] {
  if (!value.active) return [];
  const invalid: (keyof MaintenanceDraft)[] = [];
  for (const name of ['reasonFa', 'reasonEn', 'owner'] as const)
    if (
      !value[name].trim() ||
      value[name].trim().length > (name === 'owner' ? 100 : maintenanceReasonMaxLength)
    )
      invalid.push(name);
  const until = maintenanceDeadline(value.deadline, zone);
  if (!until || !(Date.parse(until) > now)) invalid.push('deadline');
  return invalid;
}
export function maintenancePayload(
  value: MaintenanceDraft,
  zone: string,
  expectedVersion: number,
  rollbackDraftId?: string
) {
  return {
    active: value.active,
    reason: value.active ? { fa: value.reasonFa.trim(), en: value.reasonEn.trim() } : null,
    owner: value.active ? value.owner.trim() : null,
    estimatedUntil: value.active ? maintenanceDeadline(value.deadline, zone) : null,
    expectedVersion,
    ...(rollbackDraftId ? { rollbackDraftId } : {}),
    ...(value.active && !value.publishReason ? { publishReason: false } : {}),
  };
}

const revisionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const version = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647;

function isHistoryEntry(value: unknown): value is MaintenanceHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const row = value as MaintenanceHistoryEntry;
  return revisionId(row.id) && isMaintenanceSetting(row.setting) && row.setting.version > 0;
}

export function isMaintenanceRecoveryDraft(value: unknown): value is MaintenanceRecoveryDraft {
  if (!isHistoryEntry(value)) return false;
  const row = value as MaintenanceRecoveryDraft;
  return (
    revisionId(row.sourceId) && version(row.baseVersion) && row.setting.version < row.baseVersion
  );
}

export function isMaintenanceHistory(value: unknown): value is MaintenanceHistory {
  if (!value || typeof value !== 'object') return false;
  const history = value as MaintenanceHistory;
  return (
    version(history.baseVersion) &&
    Array.isArray(history.items) &&
    history.items.length <= 20 &&
    history.items.every(
      (row) => isHistoryEntry(row) && row.setting.version < history.baseVersion
    ) &&
    (history.nextBeforeVersion === null ||
      (version(history.nextBeforeVersion) &&
        history.nextBeforeVersion > 0 &&
        history.nextBeforeVersion < history.baseVersion)) &&
    (history.draft === null ||
      (isMaintenanceRecoveryDraft(history.draft) &&
        history.draft.baseVersion === history.baseVersion))
  );
}
export function isMaintenanceSetting(value: unknown): value is MaintenanceSetting {
  if (!value || typeof value !== 'object') return false;
  const row = value as MaintenanceSetting;
  const text = (value: unknown, max: number): value is string =>
    typeof value === 'string' && !!value.trim() && value.length <= max;
  const instant = (value: unknown) =>
    typeof value === 'string' && Number.isFinite(Date.parse(value));
  return (
    isMaintenanceCapability(row.capability) &&
    typeof row.active === 'boolean' &&
    Number.isSafeInteger(row.version) &&
    row.version >= 0 &&
    (row.updatedAt === null ? row.version === 0 : instant(row.updatedAt)) &&
    (row.active
      ? !!row.reason &&
        text(row.reason.fa, maintenanceReasonMaxLength) &&
        text(row.reason.en, maintenanceReasonMaxLength) &&
        text(row.owner, 100) &&
        instant(row.estimatedUntil)
      : row.reason === null && row.owner === null && row.estimatedUntil === null)
  );
}
export function isMaintenanceList(value: unknown): value is MaintenanceSetting[] {
  return (
    Array.isArray(value) &&
    value.length === capabilities.length &&
    value.every(isMaintenanceSetting) &&
    new Set(value.map((row) => row.capability)).size === capabilities.length
  );
}
export function matchesMaintenanceReceipt(
  value: unknown,
  capability: MaintenanceCapability,
  body: ReturnType<typeof maintenancePayload>
): boolean {
  if (!isMaintenanceSetting(value)) return false;
  const expectedReason = body.publishReason === false ? standardMaintenanceNotice : body.reason;
  return (
    value.capability === capability &&
    value.version === body.expectedVersion + 1 &&
    value.updatedAt !== null &&
    value.active === body.active &&
    value.owner === body.owner &&
    value.reason?.fa === expectedReason?.fa &&
    value.reason?.en === expectedReason?.en &&
    (body.estimatedUntil === null
      ? value.estimatedUntil === null
      : value.estimatedUntil !== null &&
        Date.parse(value.estimatedUntil) === Date.parse(body.estimatedUntil))
  );
}
