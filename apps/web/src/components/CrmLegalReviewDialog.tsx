import { useId, useMemo, type ComponentProps } from 'react';
import { tCrmForm as t } from '@barghsa/i18n/crm-forms';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import type { LegalInfo } from '../pages/CrmProfileDetail.js';
import { useLocale } from '../hooks/useLocale.js';
import { TeamActionDialog, type TeamAction } from './TeamActionDialog.js';

export type LegalReviewRow = {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
};

const crmLegalReviewText = {
  en: {
    fields: 'Changed fields',
    saved: 'Saved',
    updated: 'Proposed',
    empty: 'Not recorded',
    cleared: 'Cleared',
  },
  fa: {
    fields: 'فیلدهای تغییرکرده',
    saved: 'ذخیره‌شده',
    updated: 'پیشنهادی',
    empty: 'ثبت نشده',
    cleared: 'پاک می‌شود',
  },
} as const;

export function verifiedLegalReceipt(
  value: unknown,
  profileId: string,
  legalInfo: LegalInfo,
  fields: readonly (keyof LegalInfo)[],
  changes: Partial<Record<keyof LegalInfo, string | null>>
) {
  const result = value as {
    updated?: unknown;
    profile?: { id?: unknown; updatedAt?: unknown };
    legalInfo?: LegalInfo;
  } | null;
  const current = result?.legalInfo;
  if (
    result?.updated !== true ||
    result.profile?.id !== profileId ||
    typeof result.profile.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(result.profile.updatedAt)) ||
    !current ||
    current.legalName !== legalInfo.legalName ||
    current.nationalIdentifier !== legalInfo.nationalIdentifier ||
    typeof current.updatedAt !== 'string' ||
    !/\.\d{6}Z$/.test(current.updatedAt) ||
    !Number.isFinite(Date.parse(current.updatedAt)) ||
    fields.some((key) => current[key] !== (key in changes ? changes[key] : legalInfo[key])) ||
    [
      'companyTypeName',
      'officialProvinceName',
      'officialCityName',
      'representativeProvinceName',
      'representativeCityName',
    ].some((key) => {
      const name = current[key as keyof LegalInfo];
      return (
        name !== null &&
        (!name ||
          typeof name !== 'object' ||
          typeof name.nameFa !== 'string' ||
          typeof name.nameEn !== 'string')
      );
    })
  )
    throw new Error('Invalid CRM legal acknowledgement');
  return { legalInfo: current, updatedAt: result.profile.updatedAt };
}

export default function CrmLegalReviewDialog({
  profileId,
  companyName,
  expectedUpdatedAt,
  changes,
  rows,
  sections,
  ...dialog
}: Omit<ComponentProps<typeof TeamActionDialog>, 'action' | 'verification' | 'selection'> & {
  profileId: string;
  companyName: string;
  expectedUpdatedAt: string;
  changes: Partial<Record<keyof LegalInfo, string | null>>;
  rows: LegalReviewRow[];
  sections: readonly (readonly [string, readonly string[]])[];
}) {
  const locale = useLocale();
  const id = useId();
  const copy = crmLegalReviewText[locale];
  const groups = sections.flatMap(([heading, fields]) => {
    const changed = rows.filter((row) => fields.includes(row.field));
    return changed.length ? [{ heading, rows: changed }] : [];
  });
  const action = useMemo<TeamAction>(
    () => ({
      title: t('crm.legal.confirm', locale),
      description: companyName,
      path: '/api/crm/profiles/' + profileId,
      method: 'PUT',
      body: { legal: { expectedUpdatedAt, changes } },
      conflictMessage: t('crm.legal.conflict', locale),
    }),
    [changes, companyName, expectedUpdatedAt, locale, profileId]
  );

  function valueText(field: string, value: string | null, previous: boolean) {
    if (!value)
      return <span className="text-muted-foreground">{previous ? copy.empty : copy.cleared}</span>;
    if (field === 'registrationDate' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const date = new Date(value);
      if (Number.isFinite(date.getTime()))
        return (
          <time dateTime={value}>
            {formatInTimezone(date, 'UTC', locale, {
              year: 'numeric',
              month: locale === 'fa' ? 'long' : 'short',
              day: 'numeric',
            })}
            <bdi dir="ltr" className="block text-xs text-muted-foreground">
              {value}
            </bdi>
          </time>
        );
    }
    return <bdi>{value}</bdi>;
  }

  return (
    <TeamActionDialog
      {...dialog}
      action={action}
      focusSummary
      summary={
        <div
          data-testid="crm-legal-review"
          role="region"
          aria-label={copy.fields}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll long reviews.
          tabIndex={0}
          className="min-w-0 max-h-[52dvh] overflow-y-auto overscroll-contain rounded-lg border text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <div
            aria-hidden="true"
            className="sticky top-0 grid grid-cols-2 gap-2 border-b bg-card px-3 py-2 text-xs font-medium"
          >
            <span className="text-muted-foreground">{copy.saved}</span>
            <span className="text-primary">{copy.updated}</span>
          </div>
          {groups.map(({ heading, rows }) => (
            <section key={heading} aria-labelledby={`${id}-${heading}`}>
              <h3
                id={`${id}-${heading}`}
                className="border-b bg-muted/30 px-3 py-2 text-xs font-semibold"
              >
                {t(heading, locale)}
              </h3>
              <dl className="divide-y px-3">
                {rows.map(({ field, label, before, after }) => (
                  <div key={field} className="space-y-1 py-2">
                    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                    <dd className="grid grid-cols-2 gap-2 whitespace-pre-wrap wrap-anywhere">
                      <span className="min-w-0">
                        <span className="sr-only">{copy.saved} </span>
                        {valueText(field, before, true)}
                      </span>
                      <span className="min-w-0 font-medium">
                        <span className="sr-only">{copy.updated} </span>
                        {valueText(field, after, false)}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      }
    />
  );
}
