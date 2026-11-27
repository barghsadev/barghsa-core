const messages = {
  en: {
    loading: 'Loading page',
    loadingAdmin: 'Loading admin dashboard',
    loadingGuide: 'Preparing your guide…',
    readError: 'Could not load this information. Try again.',
    recordUnavailable: 'Record unavailable.',
    connectionRetry: 'Connection interrupted. Retrying the request…',
  },
  fa: {
    loading: 'در حال بارگذاری صفحه',
    loadingAdmin: 'در حال بارگذاری پنل مدیریت',
    loadingGuide: 'در حال آماده‌سازی راهنما…',
    readError: 'بارگذاری اطلاعات ناموفق بود. دوباره تلاش کنید.',
    recordUnavailable: 'این مورد در دسترس نیست.',
    connectionRetry: 'ارتباط قطع شد. درخواست دوباره ارسال می‌شود…',
  },
} as const;
export function loadingText(key: keyof typeof messages.en, locale: 'en' | 'fa'): string {
  return messages[locale][key];
}

const reloadMessages = {
  en: {
    chunkTitle: 'Failed to load this page',
    chunkDescription: 'Check your connection and try again.',
    reload: 'Reload page',
  },
  fa: {
    chunkTitle: 'بارگذاری صفحه ناموفق بود',
    chunkDescription: 'اتصال اینترنت خود را بررسی و دوباره تلاش کنید.',
    reload: 'بارگذاری دوباره صفحه',
  },
} as const;

export function reloadText(key: keyof typeof reloadMessages.en, locale: 'en' | 'fa'): string {
  return reloadMessages[locale][key];
}

export function supportText(locale: 'en' | 'fa'): string {
  return locale === 'fa' ? 'تماس با پشتیبانی' : 'Contact support';
}
