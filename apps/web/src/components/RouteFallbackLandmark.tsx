import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { reloadText } from '@barghsa/i18n/loading-feedback';
import { useLocale } from '../hooks/useLocale.js';
import './route-fallback.css';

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

export function ChunkReloadNotice({
  heading: Heading = 'h1',
  children,
}: {
  heading?: 'h1' | 'h2';
  children?: ReactNode;
}) {
  const locale = useLocale();
  return (
    <section role="alert" className="chunk-reload-notice">
      <Heading>{reloadText('chunkTitle', locale)}</Heading>
      <p>{reloadText('chunkDescription', locale)}</p>
      <div className="chunk-reload-actions">
        <button type="button" onClick={() => location.reload()}>
          {reloadText('reload', locale)}
        </button>
        {children}
      </div>
    </section>
  );
}

/** This recovery action is available even when the lazy error UI cannot load. */
export function RouteEmergencyReload() {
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
      <div className="mx-auto max-w-lg p-6">
        <ChunkReloadNotice />
      </div>
    </RouteFallbackLandmark>
  );
}
