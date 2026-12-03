import { useId, type ReactNode } from 'react';
import { tGift } from '@barghsa/i18n/gifts';
import type { GiftCodeDto } from '@barghsa/shared/promotions';
import { useFinancialFormatting } from '../hooks/useFinancialFormatting.js';
import { useLocale } from '../hooks/useLocale.js';
import type { giftDraftPayload } from '../lib/gift-code-form.js';
import type { GiftProfileOption } from './GiftProfilePicker.js';

export type GiftSaveSnapshot = {
  proposed: ReturnType<typeof giftDraftPayload>;
  saved: GiftCodeDto | null;
  timezone: string;
  profiles: Partial<Record<string, GiftProfileOption>>;
};

type ReviewRow = { key: string; changed: boolean; proposed: ReactNode; saved: ReactNode };

export default function GiftCodeSaveReview({ snapshot }: { snapshot: GiftSaveSnapshot }) {
  const { saved, proposed, timezone, profiles } = snapshot;
  const id = useId();
  const locale = useLocale();
  const label = (key: string) => tGift(`admin.gifts.${key}`, locale);
  const numbers = useFinancialFormatting(locale);
  const formatDate = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone,
  });
  const count = (value: number | null) =>
    value === null ? label('unlimited') : numbers.number(value);
  const money = (value: string) => <bdi>{numbers.reviewMoney(value)}</bdi>;
  const type = (value: GiftCodeDto['discountType']) =>
    label(value === 'percentage' ? 'percentage' : 'fixed');
  const discount = (value: GiftCodeDto['discountType'], amount: string) =>
    value === 'percentage' ? <bdi>{numbers.percent(Number(amount) / 10000)}</bdi> : money(amount);
  const cap = (value: string | null) => (value ? money(value) : label('reviewNoCap'));
  const minimum = (value: string) => (value === '0' ? label('noMinimum') : money(value));
  const eligibility = (value: GiftCodeDto['eligibility']) =>
    label(value === 'profile' ? 'restricted' : 'public');
  const categories = (values: string[]) =>
    values.length
      ? values.map((category) => label(`category.${category}`)).join(locale === 'fa' ? '، ' : ', ')
      : label('all');
  const restoration = (onCancel: boolean, afterPayment: boolean) =>
    label(!onCancel ? 'noRestoration' : afterPayment ? 'restorePaid' : 'restoreUnpaid');
  const date = (value: string | null | undefined, empty: string) =>
    value ? (
      <time dateTime={value}>{formatDate.format(new Date(value))}</time>
    ) : (
      <span>{label(empty)}</span>
    );
  const equalSet = (a: string[], b: string[]) =>
    a.length === b.length && a.every((entry) => b.includes(entry));
  const dateTime = (value: string | null | undefined) => (value ? Date.parse(value) : null);
  function recipients(ids: string[]) {
    if (!ids.length) return label('reviewNoProfiles');
    const list = (
      <ul className="space-y-1">
        {ids.map((key) => {
          const profile = profiles[key];
          return (
            <li key={key}>
              <bdi>
                {profile
                  ? profile.title || label('untitledProfile')
                  : label('reviewUnknownProfile')}
              </bdi>
              {profile?.archived && (
                <span className="ms-1 text-xs text-muted-foreground">{label('archived')}</span>
              )}
            </li>
          );
        })}
      </ul>
    );
    if (ids.length <= 3) return list;
    return (
      <details>
        <summary className="cursor-pointer">
          {label('reviewProfileCount').replace('{count}', numbers.number(ids.length))}
        </summary>
        <div className="mt-1">{list}</div>
      </details>
    );
  }

  const groups: { title: string; fields: ReviewRow[] }[] = [
    {
      title: 'discount',
      fields: [
        ...(saved
          ? [
              {
                key: 'code',
                changed: proposed.code !== saved.code,
                proposed: <bdi>{proposed.code}</bdi>,
                saved: <bdi>{saved.code}</bdi>,
              },
            ]
          : []),
        {
          key: 'type',
          changed: proposed.discountType !== saved?.discountType,
          proposed: type(proposed.discountType),
          saved: saved && type(saved.discountType),
        },
        {
          key: 'reviewDiscountValue',
          changed:
            proposed.discountType !== saved?.discountType ||
            proposed.discountValue !== saved?.discountValue,
          proposed: discount(proposed.discountType, proposed.discountValue),
          saved: saved && discount(saved.discountType, saved.discountValue),
        },
        ...(proposed.maxCapIrr || saved?.maxCapIrr
          ? [
              {
                key: 'cap',
                changed: proposed.maxCapIrr !== saved?.maxCapIrr,
                proposed: cap(proposed.maxCapIrr),
                saved: saved && cap(saved.maxCapIrr),
              },
            ]
          : []),
      ],
    },
    {
      title: 'eligibility',
      fields: [
        {
          key: 'reviewAudience',
          changed: proposed.eligibility !== saved?.eligibility,
          proposed: eligibility(proposed.eligibility),
          saved: saved && eligibility(saved.eligibility),
        },
        ...(proposed.profileIds.length || saved?.profileIds.length
          ? [
              {
                key: 'profiles',
                changed: !equalSet(proposed.profileIds, saved?.profileIds ?? []),
                proposed: recipients(proposed.profileIds),
                saved: saved && recipients(saved.profileIds),
              },
            ]
          : []),
        {
          key: 'categories',
          changed: !equalSet(proposed.categories, saved?.categories ?? []),
          proposed: categories(proposed.categories),
          saved: saved && categories(saved.categories),
        },
      ],
    },
    {
      title: 'usageLimits',
      fields: [
        {
          key: 'totalLimit',
          changed: proposed.totalLimit !== saved?.totalLimit,
          proposed: count(proposed.totalLimit),
          saved: saved && count(saved.totalLimit),
        },
        {
          key: 'perProfileLimit',
          changed: proposed.perProfileLimit !== saved?.perProfileLimit,
          proposed: count(proposed.perProfileLimit),
          saved: saved && count(saved.perProfileLimit),
        },
        {
          key: 'minimum',
          changed: proposed.minOrderAmount !== saved?.minOrderAmount,
          proposed: minimum(proposed.minOrderAmount),
          saved: saved && minimum(saved.minOrderAmount),
        },
      ],
    },
    {
      title: 'reviewSchedule',
      fields: [
        {
          key: 'start',
          changed: dateTime(proposed.validFrom) !== dateTime(saved?.validFrom),
          proposed: date(proposed.validFrom, 'immediate'),
          saved: saved && date(saved.validFrom, 'immediate'),
        },
        {
          key: 'end',
          changed: dateTime(proposed.validUntil) !== dateTime(saved?.validUntil),
          proposed: date(proposed.validUntil, 'noExpiry'),
          saved: saved && date(saved.validUntil, 'noExpiry'),
        },
        {
          key: 'restorationPolicy',
          changed:
            proposed.restoreOnCancel !== saved?.restoreOnCancel ||
            proposed.restoreAfterPayment !== saved?.restoreAfterPayment,
          proposed: restoration(proposed.restoreOnCancel, proposed.restoreAfterPayment),
          saved: saved && restoration(saved.restoreOnCancel, saved.restoreAfterPayment),
        },
      ],
    },
  ];
  const shown = groups
    .map((group) => ({
      ...group,
      fields: saved ? group.fields.filter((field) => field.changed) : group.fields,
    }))
    .filter((group) => group.fields.length);

  return (
    <section aria-labelledby={id} className="min-w-0 space-y-2">
      <h3
        id={id}
        className="w-fit rounded-md bg-primary/8 px-2 py-1 font-mono font-semibold wrap-anywhere"
        dir="ltr"
      >
        {saved?.code ?? proposed.code}
      </h3>
      {saved?.validUntil && !proposed.validUntil && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">
          {label('reviewExpiryRemoved')}
        </p>
      )}
      {shown.length ? (
        <div
          role="region"
          aria-label={label('reviewSettings')}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Allows keyboard scrolling through the review.
          tabIndex={0}
          className="max-h-[min(26rem,49dvh)] divide-y overflow-y-auto overscroll-y-contain rounded-lg border bg-muted/20 text-sm wrap-anywhere focus-visible:outline focus-visible:outline-offset-2"
        >
          {saved && (
            <div
              aria-hidden="true"
              className="sticky top-0 z-10 grid grid-cols-2 gap-2 bg-card px-3 py-2 text-xs font-medium text-muted-foreground"
            >
              <span>{label('reviewSaved')}</span>
              <span className="border-s ps-2">{label('reviewProposed')}</span>
            </div>
          )}
          {shown.map(({ title, fields }) => (
            <section key={title} aria-label={label(title)}>
              <h4 className="bg-muted/50 px-3 py-2 text-xs font-semibold">{label(title)}</h4>
              {fields.some((field) => field.key === 'start' || field.key === 'end') && (
                <p className="px-3 pt-2 text-xs text-muted-foreground">
                  {label('timezone')} <bdi>{timezone}</bdi>
                </p>
              )}
              <dl className={saved ? 'divide-y' : 'grid grid-cols-2'}>
                {fields.map((field) => (
                  <div key={field.key} className="min-w-0 space-y-1 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{label(field.key)}</dt>
                    <dd className={saved ? 'grid grid-cols-2 gap-2' : undefined}>
                      {saved && (
                        <div className="min-w-0">
                          <span className="sr-only">{label('reviewSaved')} </span>
                          {field.saved}
                        </div>
                      )}
                      <div className={saved ? 'min-w-0 border-s ps-2 font-medium' : 'font-medium'}>
                        {saved && <span className="sr-only">{label('reviewProposed')} </span>}
                        {field.proposed}
                      </div>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{label('reviewNoChanges')}</p>
      )}
    </section>
  );
}
