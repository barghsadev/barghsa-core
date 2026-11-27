import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@barghsa/ui';
import { shellText } from '@barghsa/i18n/shell';
import type { ReactNode } from 'react';

export default function ShellNavigationDrawer({
  id,
  locale,
  open,
  onOpenChange,
  finalFocus,
  children,
}: {
  id: string;
  locale: 'fa' | 'en';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus: () => HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        id={id}
        dir={locale === 'fa' ? 'rtl' : 'ltr'}
        side={locale === 'fa' ? 'right' : 'left'}
        closeLabel={shellText('close', locale)}
        finalFocus={finalFocus}
        className="shell-menu-drawer motion-reduce:transition-none"
      >
        <SheetHeader className="shrink-0 border-b pe-16">
          <SheetTitle>{shellText('menu', locale)}</SheetTitle>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  );
}
