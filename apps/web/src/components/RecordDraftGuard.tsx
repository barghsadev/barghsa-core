import { useRef } from 'react';
import { useBlocker, useRouter, type ShouldBlockFn } from '@tanstack/react-router';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@barghsa/ui';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { RecordCommandGuard } from './RecordCommandGuard.js';

type RecordDraftGuardProps = {
  dirty: () => boolean;
  saving: () => boolean;
  locale: 'en' | 'fa';
  keepsDraft?: (next: Parameters<ShouldBlockFn>[0]['next']) => boolean;
  draftSearchKeys?: readonly string[];
  onLeaveAttempt?: () => void;
};

export function RecordDraftGuard(props: RecordDraftGuardProps) {
  const router = useRouter({ warn: false });
  return router ? <RoutedDraftGuard {...props} /> : null;
}

function RoutedDraftGuard({
  dirty,
  saving,
  locale,
  keepsDraft,
  draftSearchKeys,
  onLeaveAttempt,
}: RecordDraftGuardProps) {
  const keepEditing = useRef<HTMLButtonElement>(null);
  const unsaved = () => dirty() && !saving();
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => {
      const changesDraftRoute =
        current.pathname !== next.pathname ||
        !!draftSearchKeys?.some((key) => current.search[key] !== next.search[key]);
      if (!changesDraftRoute || keepsDraft?.(next) || !unsaved()) return false;
      onLeaveAttempt?.();
      return true;
    },
    enableBeforeUnload: unsaved,
    withResolver: true,
  });

  return (
    <>
      <RecordCommandGuard blocked={saving} />
      {blocker.status === 'blocked' && (
        <Dialog open onOpenChange={(open) => !open && blocker.reset()}>
          <DialogContent initialFocus={keepEditing} showCloseButton={false}>
            <DialogTitle>{formNavigationText('leaveDraftTitle', locale)}</DialogTitle>
            <DialogDescription>
              {formNavigationText('leaveDraftDescription', locale)}
            </DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <Button ref={keepEditing} type="button" variant="outline" onClick={blocker.reset}>
                {formNavigationText('keepEditing', locale)}
              </Button>
              <Button type="button" variant="destructive" onClick={blocker.proceed}>
                {formNavigationText('discardDraft', locale)}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
