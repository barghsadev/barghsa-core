import { lazy, Suspense } from 'react';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useBrandConfig } from '../providers/BrandThemeProvider.js';

const ThemePreferenceControl = lazy(() => import('./ThemePreferenceControl.js'));

/** Only load the account control when the published policy allows overrides. */
export function ThemeSwitcher() {
  const actor = useAccountUser();
  const { themePolicy, loading } = useBrandConfig();
  if (loading || themePolicy !== 'system') return null;

  return (
    <Suspense fallback={null}>
      <ThemePreferenceControl key={actor} />
    </Suspense>
  );
}
