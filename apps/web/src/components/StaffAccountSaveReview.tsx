import { t } from '@barghsa/i18n/admin-ui';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordSummaryDisclosure } from './RecordSummaryDisclosure.js';

type ReviewRole = { id: string; name: string; description: string };

export type StaffAccountReview = { name: string; username: string } & (
  | { kind: 'create'; activation: string; selected: ReviewRole[] }
  | {
      kind: 'roles';
      added: ReviewRole[];
      removed: ReviewRole[];
      retained: ReviewRole[];
      reason: string;
    }
);

const reviewText = {
  en: { rolesAfterSaving: 'Roles after saving', noChanges: 'The assigned roles stay the same.' },
  fa: { rolesAfterSaving: 'نقش‌ها پس از ذخیره', noChanges: 'نقش‌های حساب بدون تغییر می‌مانند.' },
} as const;

function RoleNames({ roles }: { roles: ReviewRole[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {roles.map(({ id, name }) => (
        <li key={id} className="min-w-0 max-w-full rounded bg-muted/55 px-2 py-1">
          <bdi className="wrap-anywhere">{name}</bdi>
        </li>
      ))}
    </ul>
  );
}

function RoleGrants({ roles }: { roles: ReviewRole[] }) {
  return (
    <ul className="divide-y">
      {roles.map(({ id, name, description }) => (
        <li key={id} className="min-w-0 space-y-0.5 py-1.5 first:pt-0 last:pb-0">
          <bdi className="block font-medium wrap-anywhere">{name}</bdi>
          {description && (
            <p className="text-xs text-muted-foreground wrap-anywhere" dir="auto">
              {description}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

export function StaffAccountSaveReview({ review }: { review: StaffAccountReview }) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const copy = reviewText[locale];
  const label = (key: string) => t(`admin.staff.${key}`, locale);
  return (
    <div data-testid="staff-account-save-review" className="min-w-0 space-y-3 text-sm">
      <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/25 p-3">
        <div className={review.kind === 'create' ? 'min-w-0' : 'col-span-2 min-w-0'}>
          <dt className="text-xs text-muted-foreground">{label('accountTitle')}</dt>
          <dd className="wrap-anywhere">
            {review.name && review.name !== review.username && (
              <bdi className="block font-medium">{review.name}</bdi>
            )}
            <bdi className="block">{review.username}</bdi>
          </dd>
        </div>
        {review.kind === 'create' && (
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label('activation')}</dt>
            <dd className="wrap-anywhere">{review.activation}</dd>
          </div>
        )}
      </dl>
      {review.kind === 'create' ? (
        <section aria-label={label('selectedRoles')} className="space-y-2 rounded-lg border p-3">
          <h3 className="text-xs font-medium text-muted-foreground">{label('selectedRoles')}</h3>
          {review.selected.length ? (
            <RoleGrants roles={review.selected} />
          ) : (
            <p>{label('noInitialRoles')}</p>
          )}
        </section>
      ) : (
        <>
          <section aria-label={copy.rolesAfterSaving} className="space-y-2 rounded-lg border p-3">
            <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {copy.rolesAfterSaving}
              <bdi className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                {numbers.number(review.added.length + review.retained.length)}
              </bdi>
            </h3>
            {review.added.length || review.removed.length ? (
              <div className="grid grid-cols-2 gap-3 [&>:only-child]:col-span-2">
                {review.added.length > 0 && (
                  <section aria-label={label('rolesAdded')} className="min-w-0 space-y-1.5">
                    <h4 className="text-xs font-medium text-muted-foreground">
                      {label('rolesAdded')}
                    </h4>
                    <RoleGrants roles={review.added} />
                  </section>
                )}
                {review.removed.length > 0 && (
                  <section aria-label={label('rolesRemoved')} className="min-w-0 space-y-1.5">
                    <h4 className="text-xs font-medium text-muted-foreground">
                      {label('rolesRemoved')}
                    </h4>
                    <RoleNames roles={review.removed} />
                  </section>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">{copy.noChanges}</p>
            )}
            {review.retained.length > 0 && (
              <RecordSummaryDisclosure
                title={label('rolesRetained')}
                summary={<bdi>{numbers.number(review.retained.length)}</bdi>}
                invalid={false}
              >
                <RoleNames roles={review.retained} />
              </RecordSummaryDisclosure>
            )}
          </section>
          {review.reason.length > 160 ? (
            <RecordSummaryDisclosure
              title={label('auditReason')}
              summary={
                <span className="line-clamp-2 group-open:hidden" dir="auto">
                  {review.reason}
                </span>
              }
              invalid={false}
            >
              <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">
                {review.reason}
              </p>
            </RecordSummaryDisclosure>
          ) : (
            <dl className="space-y-1 rounded-lg border px-3 py-2.5">
              <dt className="text-xs font-medium text-muted-foreground">{label('auditReason')}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere" dir="auto">
                {review.reason}
              </dd>
            </dl>
          )}
        </>
      )}
    </div>
  );
}
