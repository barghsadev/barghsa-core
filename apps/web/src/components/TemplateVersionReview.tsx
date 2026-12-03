import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export const templateVersionReviewText = {
  en: {
    template: 'Template',
    currentVersion: 'Current version',
    noVersion: 'No published version',
    currentFile: 'Current file',
    added: 'Files to add',
    retained: 'Files to keep',
    removed: 'Left out of this version',
    placeholders: 'Placeholders in the new file',
    changeSummary: 'Change summary',
  },
  fa: {
    template: 'قالب',
    currentVersion: 'نسخه فعلی',
    noVersion: 'هنوز نسخه‌ای منتشر نشده است',
    currentFile: 'فایل فعلی',
    added: 'فایل‌های جدید',
    retained: 'فایل‌های باقی‌مانده',
    removed: 'فایل‌های کنارگذاشته‌شده در این نسخه',
    placeholders: 'تعداد جای‌نگهدارهای فایل جدید',
    changeSummary: 'خلاصه تغییرات',
  },
} as const;

export function TemplateVersionReview({
  template,
  currentVersion,
  files,
  placeholders,
  changeSummary,
  effect,
}: {
  template: string;
  currentVersion: number | null;
  files: readonly { label: string; names: readonly string[] }[];
  placeholders?: number;
  changeSummary?: string;
  effect?: string;
}) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const copy = templateVersionReviewText[locale];
  return (
    <div data-testid="template-version-review" className="min-w-0 space-y-3 text-sm">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/25 p-3">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{copy.template}</dt>
          <dd className="font-medium wrap-anywhere">
            <bdi>{template}</bdi>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{copy.currentVersion}</dt>
          <dd className="wrap-anywhere">
            {currentVersion === null ? copy.noVersion : numbers.number(currentVersion)}
          </dd>
        </div>
      </dl>
      <div className="divide-y rounded-lg border px-3">
        {files
          .filter(({ names }) => names.length)
          .map(({ label, names }) => (
            <div
              key={label}
              className="grid gap-x-3 gap-y-1 py-2.5 min-[420px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
            >
              <h3 className="text-xs font-medium text-muted-foreground">{label}</h3>
              <ul className="min-w-0 space-y-1">
                {names.map((name, index) => (
                  <li key={index} className="wrap-anywhere">
                    <bdi>{name}</bdi>
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </div>
      {(placeholders !== undefined || changeSummary) && (
        <dl>
          {placeholders !== undefined && (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <dt className="text-muted-foreground">{copy.placeholders}</dt>
              <dd>{numbers.number(placeholders)}</dd>
            </div>
          )}
          {changeSummary && (
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{copy.changeSummary}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere" dir="auto">
                {changeSummary}
              </dd>
            </div>
          )}
        </dl>
      )}
      {effect && <p className="rounded-lg bg-primary/5 p-3 text-sm">{effect}</p>}
    </div>
  );
}
