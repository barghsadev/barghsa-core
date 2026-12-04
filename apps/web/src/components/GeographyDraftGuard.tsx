import { useRef, type RefObject } from 'react';
import { useBlocker } from '@tanstack/react-router';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@barghsa/ui';
import { geographyText } from '@barghsa/i18n/geography';
import { RecordCommandGuard } from './RecordCommandGuard.js';

export function GeographyDraftGuard({
  dirty,
  locale,
  inFlight,
  completed,
}: {
  dirty: boolean;
  locale: 'en' | 'fa';
  inFlight: RefObject<boolean>;
  completed: RefObject<boolean>;
}) {
  const keepEditing = useRef<HTMLButtonElement>(null);
  const saving = () => inFlight.current && !completed.current;
  const unsaved = () => dirty && !completed.current && !saving();
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && unsaved(),
    enableBeforeUnload: unsaved,
    withResolver: true,
  });

  return (
    <>
      <RecordCommandGuard blocked={saving} />
      {blocker.status === 'blocked' && (
        <Dialog open onOpenChange={(open) => !open && blocker.reset()}>
          <DialogContent initialFocus={keepEditing} showCloseButton={false}>
            <DialogTitle>{geographyText('leaveDraftTitle', locale)}</DialogTitle>
            <DialogDescription>{geographyText('leaveDraftDescription', locale)}</DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <Button ref={keepEditing} type="button" variant="outline" onClick={blocker.reset}>
                {geographyText('keepEditing', locale)}
              </Button>
              <Button type="button" variant="destructive" onClick={blocker.proceed}>
                {geographyText('discardDraft', locale)}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
