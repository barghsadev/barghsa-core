import { verificationConfigText } from '@barghsa/i18n/verification-config';
import type { SecurityRateLimitPolicy } from '@barghsa/shared/rate-limit';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordChangeReview, type ChangeReviewRow } from './RecordChangeReview.js';

export type RateLimitCaps = { regular: number; temporary: number | null };

export function effectiveRequestCap({ regular, temporary }: RateLimitCaps) {
  return temporary === null ? regular : Math.min(regular, temporary);
}

export function SecurityRateLimitReview({
  policy,
  windowMinutes,
  saved,
  proposed,
  draftOnly = false,
  details = [],
}: {
  policy: SecurityRateLimitPolicy;
  windowMinutes: number;
  saved: RateLimitCaps;
  proposed: RateLimitCaps;
  draftOnly?: boolean;
  details?: readonly ChangeReviewRow[];
}) {
  const locale = useLocale();
  const { number } = useNumberFormatting(locale);
  const text = (key: Parameters<typeof verificationConfigText>[0]) =>
    verificationConfigText(key, locale);
  const rows: ChangeReviewRow[] = [
    {
      label: text('rateLimitAction'),
      proposed: text(policy),
      hint: text('rateLimitWindowShort').replace('{count}', number(windowMinutes)),
    },
    {
      label: text('rateLimitValue'),
      saved: number(saved.regular),
      proposed: number(proposed.regular),
    },
  ];
  if (!draftOnly && (saved.temporary !== null || proposed.temporary !== null))
    rows.push({
      label: text('rateLimitEffective'),
      saved: number(effectiveRequestCap(saved)),
      proposed: number(effectiveRequestCap(proposed)),
      ...(proposed.temporary !== null && {
        hint: text('rateLimitAfterExpiry').replace('{count}', number(proposed.regular)),
      }),
    });
  return (
    <RecordChangeReview
      rows={[...rows, ...details]}
      copy={{ saved: text('rateLimitSavedValue'), proposed: text('rateLimitProposedValue') }}
    />
  );
}
