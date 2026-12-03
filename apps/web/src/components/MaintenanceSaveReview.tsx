import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge, Button } from '@barghsa/ui';
import { tMaintenance } from '@barghsa/i18n/maintenance';
import { standardMaintenanceNotice } from '@barghsa/i18n/maintenance-public';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import { useLocale } from '../hooks/useLocale.js';
import type { MaintenanceSetting, maintenancePayload } from '../lib/maintenance-form.js';

type Language = 'fa' | 'en';

export const maintenanceReviewText = {
  en: { pause: 'Review service pause', resume: 'Resume service' },
  fa: { pause: 'بررسی توقف موقت خدمت', resume: 'ازسرگیری خدمت' },
} as const;

export function MaintenanceNoticeLanguage({
  language,
  onChange,
}: {
  language: Language;
  onChange: (language: Language) => void;
}) {
  const locale = useLocale();
  return (
    <div
      role="group"
      aria-label={tMaintenance('noticeLanguage', locale)}
      className="inline-flex rounded-lg bg-muted/60 p-1"
    >
      {(['fa', 'en'] as const).map((choice) => (
        <Button
          key={choice}
          type="button"
          size="sm"
          lang={choice}
          className="min-h-10 px-3"
          variant={language === choice ? 'outline' : 'ghost'}
          aria-pressed={language === choice}
          onClick={() => onChange(choice)}
        >
          {choice === 'fa' ? 'فارسی' : 'English'}
        </Button>
      ))}
    </div>
  );
}

export function MaintenanceSaveReview({
  capability,
  body,
  previousActive,
  deadlineLabel,
  timezone,
  initialLanguage,
}: {
  capability: MaintenanceSetting['capability'];
  body: ReturnType<typeof maintenancePayload>;
  previousActive: boolean;
  deadlineLabel: string;
  timezone: string;
  initialLanguage: Language;
}) {
  const locale = useLocale();
  const [language, setLanguage] = useState(initialLanguage);
  const copy = (key: string) => tMaintenance(key, locale);
  const standard = body.publishReason === false;
  const publicMessage = standard ? standardMaintenanceNotice[language] : body.reason?.[language];
  const statusChanged = previousActive !== body.active;
  return (
    <div data-testid="maintenance-save-review" className="min-w-0 space-y-3 text-sm">
      <dl
        className={`grid gap-3 rounded-lg border bg-muted/25 p-3 ${statusChanged ? 'grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : 'grid-cols-2'}`}
      >
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{copy('service')}</dt>
          <dd className="font-medium wrap-anywhere">{copy(capability)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{copy('status')}</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            {statusChanged && (
              <>
                <span className="sr-only">{tWorkspace('admin.settings.current', locale)}</span>
                <span className="text-muted-foreground">
                  {copy(previousActive ? 'active' : 'inactive')}
                </span>
                <ArrowRight className="size-3.5 shrink-0 rtl:rotate-180" aria-hidden="true" />
                <span className="sr-only">{tWorkspace('admin.settings.draft', locale)}</span>
              </>
            )}
            <Badge variant={body.active ? 'outline' : 'secondary'}>
              {copy(body.active ? 'active' : 'inactive')}
            </Badge>
          </dd>
        </div>
        {body.active && body.estimatedUntil && (
          <>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{copy('owner')}</dt>
              <dd className="wrap-anywhere">
                <bdi>{body.owner}</bdi>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">{copy('estimatedUntil')}</dt>
              <dd className="wrap-anywhere">
                <time dateTime={body.estimatedUntil}>{deadlineLabel}</time>
                <bdi className="block text-xs text-muted-foreground">{timezone}</bdi>
              </dd>
            </div>
          </>
        )}
      </dl>
      {body.active && (
        <section aria-label={copy('publicNotice')} className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-medium">{copy('publicNotice')}</h3>
              <p className="text-xs text-muted-foreground">
                {copy(standard ? 'standardNotice' : 'customNotice')}
              </p>
            </div>
            <MaintenanceNoticeLanguage language={language} onChange={setLanguage} />
          </div>
          <p
            lang={language}
            dir={language === 'fa' ? 'rtl' : 'ltr'}
            className="whitespace-pre-wrap wrap-anywhere"
          >
            {publicMessage}
          </p>
        </section>
      )}
      {body.active && standard && body.reason && (
        <dl className="grid min-w-0 gap-2 rounded-lg border bg-muted/25 p-3 sm:grid-cols-2">
          {(['fa', 'en'] as const).map((key) => (
            <div key={key} className="min-w-0 space-y-0.5">
              <dt className="text-xs font-medium text-muted-foreground">
                {copy(key === 'fa' ? 'privateReasonFa' : 'privateReasonEn')}
              </dt>
              <dd
                lang={key}
                dir={key === 'fa' ? 'rtl' : 'ltr'}
                className="whitespace-pre-wrap wrap-anywhere"
              >
                {body.reason?.[key]}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
