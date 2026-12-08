import { t } from '@barghsa/i18n/admin-ui';
import { staffAccessText } from '@barghsa/i18n/staff-access-forms';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordSummaryDisclosure } from './RecordSummaryDisclosure.js';

type ReviewRole = { id: string; name: string; description: string };
type ReviewIdentity = { name: string; username: string };

export type StaffAccountReview = ReviewIdentity &
  (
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

function StaffReviewIdentity({ name, username }: ReviewIdentity) {
  return (
    <dd className="wrap-anywhere">
      {name && name !== username && <bdi className="block font-medium">{name}</bdi>}
      <bdi className="block">{username}</bdi>
    </dd>
  );
}

export function StaffAccountActionReview({
  kind,
  name,
  username,
  previousExpiry,
}: ReviewIdentity & {
  kind: 'activation' | 'disable';
  previousExpiry?: { iso: string; display: string } | undefined;
}) {
  const locale = useLocale();
  const copy = (key: Parameters<typeof staffAccessText>[0]) => staffAccessText(key, locale);

  return (
    <dl
      data-testid="staff-account-action-review"
      className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/25 p-3 text-sm"
    >
      <div className="col-span-full min-w-0">
        <dt className="text-xs text-muted-foreground">
          {kind === 'activation'
            ? copy('activationRecipient')
            : t('admin.staff.accountTitle', locale)}
        </dt>
        <StaffReviewIdentity name={name} username={username} />
      </div>
      {kind === 'activation' && previousExpiry && (
        <div className="col-span-full min-w-0 border-t pt-3">
          <dt className="text-xs text-muted-foreground">{copy('previousActivationExpiry')}</dt>
          <dd>
            <time dateTime={previousExpiry.iso} className="wrap-anywhere">
              <bdi>{previousExpiry.display}</bdi>
            </time>
          </dd>
        </div>
      )}
      {kind === 'disable' && (
        <>
          <div className="min-w-0 rounded-md bg-background/70 px-2.5 py-2">
            <dt className="text-xs text-muted-foreground">{copy('currentStatus')}</dt>
            <dd className="font-medium">{t('admin.staff.active', locale)}</dd>
          </div>
          <div className="min-w-0 rounded-md bg-destructive/10 px-2.5 py-2">
            <dt className="text-xs text-muted-foreground">{copy('statusAfterConfirmation')}</dt>
            <dd className="font-medium text-destructive">{t('admin.staff.disabled', locale)}</dd>
          </div>
        </>
      )}
    </dl>
  );
}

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
          <StaffReviewIdentity name={review.name} username={review.username} />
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
