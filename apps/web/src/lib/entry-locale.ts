import type { Locale } from '@barghsa/i18n/auth';

const entryKey = 'barghsa.entry-locale';
const preferenceKey = 'barghsa.locale';
const cookieKey = 'barghsa_locale';

function supported(value: string | null | undefined): Locale | null {
  const language = value?.toLowerCase().split('-')[0];
  return language === 'en' || language === 'fa' ? language : null;
}

function savedPreference(): Locale | null {
  try {
    const stored = supported(localStorage.getItem(preferenceKey));
    if (stored) return stored;
  } catch {
    // Cookie and browser preferences remain available when storage is blocked.
  }
  try {
    const match = document.cookie.split('; ').find((part) => part.startsWith(`${cookieKey}=`));
    const stored = supported(match?.slice(cookieKey.length + 1));
    if (stored) return stored;
  } catch {
    // Browser preference remains available when cookies are blocked.
  }
  return null;
}

/** Explicit saved choices win over URL hints and the browser's language list. */
function browserPreference(): Locale {
  try {
    const hint = supported(new URL(location.href).searchParams.get('lang'));
    if (hint) return hint;
  } catch {
    // An unavailable URL must not prevent the market fallback.
  }
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const language of languages) {
    const locale = supported(language);
    if (locale) return locale;
  }
  return 'fa';
}

function applyLocale(locale: Locale): void {
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
}

/** Update the current page and retain the customer's choice for later visits. */
export function setLanguagePreference(locale: Locale): void {
  applyLocale(locale);
  try {
    localStorage.setItem(preferenceKey, locale);
  } catch {
    // A blocked store must not prevent the current page from changing language.
  }
  try {
    document.cookie = `${cookieKey}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
  } catch {
    // A blocked cookie must not prevent the current page from changing language.
  }
}

/** Preserve the current document language across an entry-bundle navigation. */
export function rememberEntryLocale(): void {
  try {
    const locale = document.documentElement.lang.toLowerCase().split('-')[0] === 'en' ? 'en' : 'fa';
    sessionStorage.setItem(entryKey, JSON.stringify({ locale, expires: Date.now() + 30_000 }));
  } catch {
    // Browser storage must not prevent navigation.
  }
}

/** Resolve the one-time navigation handoff, saved preference, then URL/browser hints before React renders. */
export function restoreEntryLocale(): void {
  let handoff: Locale | null = null;
  try {
    const raw = sessionStorage.getItem(entryKey);
    sessionStorage.removeItem(entryKey);
    if (raw) {
      const value: unknown = JSON.parse(raw);
      if (value && typeof value === 'object') {
        const { locale, expires } = value as Record<string, unknown>;
        const normalized = typeof locale === 'string' ? supported(locale) : null;
        if (normalized && typeof expires === 'number') {
          const remaining = expires - Date.now();
          if (remaining > 0 && remaining <= 30_000) handoff = normalized;
        }
      }
    }
  } catch {
    // Continue with saved preferences, URL/browser hints and the Farsi fallback.
  }
  applyLocale(handoff ?? savedPreference() ?? browserPreference());
}
