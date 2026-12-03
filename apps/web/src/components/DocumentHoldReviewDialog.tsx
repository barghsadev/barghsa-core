import type { ComponentProps } from 'react';
import { documentText } from '@barghsa/i18n/documents';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useLocale } from '../hooks/useLocale.js';
import type { HoldAction } from './DocumentLegalHolds.js';
import { RecordChangeReview } from './RecordChangeReview.js';
import { TeamActionDialog } from './TeamActionDialog.js';

const reviewText = {
  en: {
    profileId: 'Profile ID',
    document: 'Document',
    holdId: 'Hold ID',
    end: 'Hold ends',
    untilRelease: 'When released',
    onConfirmation: 'On confirmation',
    current: 'Current',
    afterRelease: 'After release',
  },
  fa: {
    profileId: 'شناسه پروفایل',
    document: 'مدرک',
    holdId: 'شناسه توقف',
    end: 'پایان توقف',
    untilRelease: 'هنگام رفع توقف',
    onConfirmation: 'پس از تأیید',
    current: 'فعلی',
    afterRelease: 'پس از رفع توقف',
  },
};

type ReviewProps = Pick<
  ComponentProps<typeof TeamActionDialog>,
  'onClose' | 'onDenied' | 'onUnconfirmed' | 'onSuccess'
> & { action: HoldAction };

export default function DocumentHoldReviewDialog({ action, ...callbacks }: ReviewProps) {
  const locale = useLocale();
  const time = useAccountTime();
  const word = (key: string) => documentText(key, locale);
  const copy = reviewText[locale];
  const { holdId, profileId, reason, expiresAt } = action.target;
  let end = copy.untilRelease;
  if (expiresAt) {
    const instant = new Date(expiresAt);
    end =
      time.status === 'ready'
        ? `${time.format(expiresAt)} · ${time.timezone}`
        : Number.isFinite(instant.getTime())
          ? instant.toISOString()
          : time.format(expiresAt);
  }

  return (
    <TeamActionDialog
      {...callbacks}
      action={action}
      focusSummary
      summary={
        <RecordChangeReview
          copy={{ saved: copy.current, proposed: copy.afterRelease }}
          rows={[
            {
              label: word('holdScope'),
              proposed: word(profileId ? 'holdProfile' : 'holdDocument'),
            },
            { label: profileId ? copy.profileId : copy.document, proposed: action.scopeTarget },
            ...(holdId ? [{ label: copy.holdId, proposed: holdId }] : []),
            {
              label: copy.end,
              ...(holdId ? { saved: end, proposed: copy.onConfirmation } : { proposed: end }),
            },
            { label: word('holdReason'), proposed: reason },
            ...(action.note ? [{ label: word('releaseNote'), proposed: action.note }] : []),
          ]}
        />
      }
    />
  );
}
