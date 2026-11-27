import type { Locale } from './app.js';

const en = {
  emailMethodHint: 'Switching methods clears passwords and API keys. Other settings stay.',
  emailSenderHint: 'Recipients see this email address and name.',
  emailReplyHint: 'Use a separate inbox for replies if needed.',
  emailDomainHint: 'Use a domain verified in Resend, such as example.com.',
};

const fa: typeof en = {
  emailMethodHint: 'با تغییر روش ارسال، گذرواژه و کلید API پاک می‌شوند. سایر تنظیمات حفظ می‌شوند.',
  emailSenderHint: 'گیرندگان این ایمیل و نام را می‌بینند.',
  emailReplyHint: 'در صورت نیاز، نشانی جداگانه‌ای برای دریافت پاسخ‌ها وارد کنید.',
  emailDomainHint: 'دامنه‌ای تأییدشده در Resend، مانند example.com، وارد کنید.',
};

export function emailProviderEntryText(key: keyof typeof en, locale: Locale) {
  return (locale === 'fa' ? fa : en)[key];
}
