type ProviderSaveReviewRow = { label: string; value: string };

export const providerSaveReviewText = {
  en: {
    description: 'Review these settings before saving the provider as a draft.',
    credentialEntered: 'New credential entered',
    credentialUnchanged: 'No credential change',
    credentialAbsent: 'No credential entered',
  },
  fa: {
    description: 'پیش از ذخیره ارائه‌دهنده به‌عنوان پیش‌نویس، این تنظیمات را بررسی کنید.',
    credentialEntered: 'اطلاعات احراز هویت جدید وارد شده است',
    credentialUnchanged: 'اطلاعات احراز هویت بدون تغییر می‌ماند',
    credentialAbsent: 'اطلاعات احراز هویت وارد نشده است',
  },
} as const;

export function ProviderSaveReview({ rows }: { rows: readonly ProviderSaveReviewRow[] }) {
  return (
    <dl
      data-testid="provider-save-review"
      className="divide-y rounded-lg border bg-muted/25 px-3 text-sm"
    >
      {rows.map(({ label, value }) => (
        <div
          key={label}
          className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-baseline gap-2 py-2"
        >
          <dt className="text-muted-foreground wrap-anywhere">{label}</dt>
          <dd className="text-end font-medium wrap-anywhere">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export type { ProviderSaveReviewRow };
