import type { FocusEvent, ReactNode } from 'react';
import { RecordEditorActions } from './RecordEditorLayout.js';

export const recordEditorFormSurface = 'min-w-0 rounded-xl border bg-card';

export function keepRecordFieldVisible({ currentTarget, target }: FocusEvent<HTMLFormElement>) {
  const actions = currentTarget.querySelector('.record-editor-sticky-actions');
  if (actions && !actions.contains(target)) {
    requestAnimationFrame(() => {
      if (target.ownerDocument.activeElement !== target) return;
      const footerTop = actions.getBoundingClientRect().top;
      const descriptionIds = target.getAttribute('aria-describedby')?.match(/\S+/g) ?? [];
      const fieldCovered = target.getBoundingClientRect().bottom > footerTop;
      const descriptionCovered =
        !fieldCovered &&
        descriptionIds.some((id) => {
          const description = target.ownerDocument.getElementById(id);
          return (
            description &&
            currentTarget.contains(description) &&
            !actions.contains(description) &&
            description.getAttribute('aria-hidden') !== 'true' &&
            description.getBoundingClientRect().bottom > footerTop
          );
        });
      if (fieldCovered || descriptionCovered) {
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
    });
  }
}

export function StickyRecordEditorActions({
  children,
  secondary,
}: {
  children: ReactNode;
  secondary?: ReactNode;
}) {
  return (
    <RecordEditorActions
      className="record-editor-sticky-actions sticky bottom-0 z-10 rounded-b-xl bg-card py-2"
      secondary={secondary}
    >
      {children}
    </RecordEditorActions>
  );
}
