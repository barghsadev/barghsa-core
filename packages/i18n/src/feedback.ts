import { loadingText, reloadText, supportText } from './loading-feedback.js';

const messages = {
  en: {
    region: 'Application messages',
    close: 'Dismiss message',
    errorTitle: 'Something went wrong',
    errorDescription: 'Please try again. If the problem persists, contact support.',
    chunkDescription: 'Check your connection and try again.',
    retry: 'Try again',
    notFound: 'Page not found',
    notFoundDescription: 'Check the address or go back to the home page.',
    home: 'Go home',
    details: 'Support details',
    reference: 'Reference',
  },
  fa: {
    region: 'پیام‌های برنامه',
    close: 'بستن پیام',
    errorTitle: 'خطایی رخ داد',
    errorDescription: 'دوباره تلاش کنید. اگر مشکل ادامه داشت، با پشتیبانی تماس بگیرید.',
    chunkDescription: 'اتصال اینترنت خود را بررسی و دوباره تلاش کنید.',
    retry: 'تلاش دوباره',
    notFound: 'صفحه پیدا نشد',
    notFoundDescription: 'نشانی را بررسی کنید یا به صفحه اصلی برگردید.',
    home: 'صفحه اصلی',
    details: 'جزئیات برای پشتیبانی',
    reference: 'شناسه پیگیری',
  },
} as const;

export function feedbackText(
  key: keyof typeof messages.en | 'loading' | 'loadingAdmin' | 'chunkTitle' | 'reload' | 'support',
  locale: 'en' | 'fa'
): string {
  if (key === 'chunkTitle' || key === 'reload') return reloadText(key, locale);
  if (key === 'support') return supportText(locale);
  return key === 'loading' || key === 'loadingAdmin'
    ? loadingText(key, locale)
    : messages[locale][key];
}
