import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { reloadText } from '@barghsa/i18n/loading-feedback';
import { useLocale } from '../hooks/useLocale.js';

export const InsideRouteMain = createContext(false);

/** A child fallback inherits its shell's landmark; a standalone fallback owns it. */
export function RouteFallbackLandmark({ children }: { children: ReactNode }) {
  return useContext(InsideRouteMain) ? (
    children
  ) : (
    <main id="main-content" tabIndex={-1}>
      {children}
    </main>
  );
}

/** This recovery action is available even when the lazy error UI cannot load. */
export function RouteEmergencyReload() {
  const locale = useLocale();
  useEffect(() => {
    // A preload can fail while the router is already reloading the document.
    let mounted = true;
    void import('../hooks/useRouteErrorReport.js').then(
      ({ default: report }) => {
        if (mounted) report();
      },
      () => {}
    );
    return () => {
      mounted = false;
    };
  }, []);
  return (
    <RouteFallbackLandmark>
      <section role="alert" className="mx-auto max-w-lg space-y-4 p-6">
        <h1 className="text-2xl font-semibold">{reloadText('chunkTitle', locale)}</h1>
        <button type="button" className="touch-action underline" onClick={() => location.reload()}>
          {reloadText('reload', locale)}
        </button>
      </section>
    </RouteFallbackLandmark>
  );
}
