import { Icon } from './Icon.js';
import { useEffect, useRef } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { shellText } from '@barghsa/i18n/shell';
import type { NavigationGroup } from './AppShell.js';
import { currentNavigation } from '../lib/shell-navigation.js';

export function BreadcrumbBar({
  groups,
  pathname,
  area,
  locale,
  compact,
}: {
  groups: NavigationGroup[];
  pathname: string;
  area: 'admin' | 'dashboard';
  locale: 'en' | 'fa';
  compact: boolean;
}) {
  const current = currentNavigation(groups, pathname);
  const segment = pathname.split('/').filter(Boolean).at(-1);
  const pageLabel =
    segment === 'edit' || segment === 'service-dates'
      ? 'editPage'
      : segment === 'new'
        ? 'newPage'
        : 'details';
  const root = {
    to: '/app',
    label: shellText(area === 'admin' ? 'administration' : 'workspace', locale),
  };
  const crumbs =
    pathname === '/app'
      ? [root]
      : [
          root,
          ...(current && current.to !== '/app' ? [current] : []),
          ...(pathname !== current?.to
            ? [{ to: pathname, label: shellText(pageLabel, locale) }]
            : []),
        ];
  const parents = crumbs.slice(0, -1);
  const last = crumbs.at(-1)!;
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (disclosure.current) disclosure.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      const details = disclosure.current;
      if (
        event.key === 'Escape' &&
        details?.open &&
        event.target instanceof Node &&
        details.contains(event.target)
      ) {
        event.preventDefault();
        details.open = false;
        details.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, []);
  const parentLink = (crumb: typeof root) => (
    <Link
      to={crumb.to}
      activeOptions={{ exact: true }}
      className="shell-breadcrumb-parent"
      title={crumb.label}
      aria-label={shellText('backToPage', locale).replace('{page}', crumb.label)}
    >
      {crumb.label}
    </Link>
  );
  const separator = (
    <Icon
      icon={ChevronRight}
      className="size-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
  );
  const page = (
    <span aria-current="page" title={last.label} className="block min-w-0 truncate font-semibold">
      {last.label}
    </span>
  );
  return (
    <nav aria-label={shellText('breadcrumbs', locale)} className="shell-breadcrumbs">
      <ol className="flex min-w-0 items-center gap-2">
        {compact && parents.length > 0 ? (
          <li className="min-w-0">
            <details ref={disclosure} className="relative">
              <summary
                aria-label={shellText('parentPages', locale)}
                className="shell-breadcrumb-trigger"
              >
                {page}
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </summary>
              <ol className="shell-breadcrumb-menu">
                {parents.map((crumb) => (
                  <li key={crumb.to}>{parentLink(crumb)}</li>
                ))}
              </ol>
            </details>
          </li>
        ) : (
          <>
            {parents.map((crumb) => (
              <li key={crumb.to} className="flex min-w-0 items-center gap-2">
                {parentLink(crumb)}
                {separator}
              </li>
            ))}
            <li className="min-w-0">{page}</li>
          </>
        )}
      </ol>
    </nav>
  );
}
