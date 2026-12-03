import { ChevronDownIcon } from 'lucide-react';
import { smsProviderText } from '@barghsa/i18n/providers';
import { useLocale } from '../hooks/useLocale.js';

type ProviderSaveReviewRow = {
  id?: string;
  label: string;
  value: string;
  before?: string | undefined;
  group?: 'settings' | 'mappings';
};

export const providerSaveReviewText = {
  en: {
    description: 'Review these settings before saving the provider as a draft.',
    credentialEntered: 'New credential entered',
    credentialUnchanged: 'No credential change',
    credentialAbsent: 'No credential entered',
    savedValue: 'Saved value',
    proposedValue: 'Proposed value',
    otherSettings: 'Other settings',
    mappingChanges: 'Review template mapping changes',
    empty: 'None',
  },
  fa: {
    description: 'پیش از ذخیره ارائه‌دهنده به‌عنوان پیش‌نویس، این تنظیمات را بررسی کنید.',
    credentialEntered: 'اطلاعات احراز هویت جدید وارد شده است',
    credentialUnchanged: 'اطلاعات احراز هویت بدون تغییر می‌ماند',
    credentialAbsent: 'اطلاعات احراز هویت وارد نشده است',
    savedValue: 'مقدار ذخیره‌شده',
    proposedValue: 'مقدار پیشنهادی',
    otherSettings: 'سایر تنظیمات',
    mappingChanges: 'بررسی تغییرات نگاشت قالب‌ها',
    empty: 'ندارد',
  },
} as const;

export function ProviderSaveReview({ rows }: { rows: readonly ProviderSaveReviewRow[] }) {
  const locale = useLocale();
  const copy = providerSaveReviewText[locale];
  const core = rows.filter((row) => !row.group || (row.group === 'settings' && hasChange(row)));
  const mappings = rows.filter((row) => row.group === 'mappings');
  const groups = [
    {
      title: copy.otherSettings,
      items: rows.filter((row) => row.group === 'settings' && !hasChange(row)),
    },
    {
      title: mappings.some(hasChange) ? copy.mappingChanges : smsProviderText('mappings', locale),
      items: mappings,
    },
  ];
  return (
    <div data-testid="provider-save-review" className="min-w-0 space-y-2">
      <ProviderReviewRows rows={core} copy={copy} />
      {groups.map(({ title, items }) =>
        items.length > 0 ? (
          <details key={title} className="group rounded-lg border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
              {title}
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="px-2 pb-2">
              <ProviderReviewRows rows={items} copy={copy} />
            </div>
          </details>
        ) : null
      )}
    </div>
  );
}

function hasChange({ before, value }: ProviderSaveReviewRow) {
  return before !== undefined && before !== value;
}

function ProviderReviewRows({
  rows,
  copy,
}: {
  rows: readonly ProviderSaveReviewRow[];
  copy: (typeof providerSaveReviewText)['en' | 'fa'];
}) {
  return (
    <dl className="divide-y rounded-lg border bg-muted/25 px-3 text-sm">
      {rows.map((row) => (
        <div
          key={row.id ?? row.label}
          className={
            hasChange(row)
              ? 'space-y-1.5 py-2'
              : 'grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-2 py-2'
          }
        >
          <dt className="text-muted-foreground wrap-anywhere">{row.label}</dt>
          {hasChange(row) ? (
            <dd className="grid grid-cols-2 gap-2">
              <div className="min-w-0 rounded-md bg-muted/55 px-2 py-1.5">
                <span className="block text-xs text-muted-foreground">{copy.savedValue}</span>
                <bdi className="whitespace-pre-wrap wrap-anywhere">{row.before || copy.empty}</bdi>
              </div>
              <div className="min-w-0 rounded-md bg-primary/8 px-2 py-1.5">
                <span className="block text-xs text-muted-foreground">{copy.proposedValue}</span>
                <bdi className="font-medium whitespace-pre-wrap wrap-anywhere">
                  {row.value || copy.empty}
                </bdi>
              </div>
            </dd>
          ) : (
            <dd className="text-end font-medium whitespace-pre-wrap wrap-anywhere">
              <bdi>{row.value || copy.empty}</bdi>
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

export type { ProviderSaveReviewRow };
