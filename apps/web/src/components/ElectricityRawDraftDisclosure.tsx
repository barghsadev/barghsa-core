import { t } from '@barghsa/i18n/app';
import { loadingText, reloadText } from '@barghsa/i18n/loading-feedback';
import { Button, LoadingStatus } from '@barghsa/ui';
import { useEffect, useRef, useState } from 'react';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useLocale } from '../hooks/useLocale.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import type ElectricityRawDraftQueue from './ElectricityRawDraftQueue.js';

function DraftDisclosure() {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [Content, setContent] = useState<typeof ElectricityRawDraftQueue>();
  const [failed, setFailed] = useState(false);
  const onClose = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open || Content || failed) return;
    let active = true;
    void import('./ElectricityRawDraftQueue.js')
      .then((module) => {
        if (active) setContent(() => module.default);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [open, Content, failed]);

  return (
    <details
      className="rounded-xl border bg-card px-4 py-2.5 sm:px-5"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (!next) onClose.current?.();
        setOpen(next);
      }}
    >
      <summary className="min-h-11 min-w-11 cursor-pointer content-center font-medium">
        {t('electricity.rawDraft.title', locale)}
      </summary>
      {Content ? (
        <Content open={open} onClose={onClose} />
      ) : open ? (
        failed ? (
          <div className="flex flex-wrap items-center gap-3 pb-2">
            <p role="alert">{loadingText('readError', locale)}</p>
            <Button type="button" variant="outline" onClick={() => window.location.reload()}>
              {reloadText('reload', locale)}
            </Button>
          </div>
        ) : (
          <LoadingStatus>{loadingText('loading', locale)}</LoadingStatus>
        )
      ) : null}
    </details>
  );
}

export function ElectricityRawDraftDisclosure() {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return <DraftDisclosure key={JSON.stringify([actor, revision])} />;
}
