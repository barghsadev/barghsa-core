import type { Locale } from './app.js';

const en = {
  emailMethodHint: 'Switching methods clears passwords and API keys. Other settings stay.',
  emailSenderHint: 'Recipients see this address in the From field.',
  emailSenderOptions: 'Optional sender settings',
  emailSenderDefaults: 'Replies go to the sender address.',
  emailReplyHint: 'Use a separate inbox for replies if needed.',
  emailDomainHint:
    'The Resend test checks the sender’s domain by default. Enter a verified domain to check a different one.',
};

const fa: typeof en = {
  emailMethodHint: 'با تغییر روش ارسال، گذرواژه و کلید API پاک می‌شوند. سایر تنظیمات حفظ می‌شوند.',
  emailSenderHint: 'گیرندگان این نشانی را در قسمت فرستنده می‌بینند.',
  emailSenderOptions: 'تنظیمات اختیاری فرستنده',
  emailSenderDefaults: 'پاسخ‌ها به نشانی فرستنده ارسال می‌شوند.',
  emailReplyHint: 'در صورت نیاز، نشانی جداگانه‌ای برای دریافت پاسخ‌ها وارد کنید.',
  emailDomainHint:
    'آزمون Resend به‌طور پیش‌فرض دامنهٔ نشانی فرستنده را بررسی می‌کند. برای بررسی دامنه‌ای دیگر، دامنهٔ تأییدشده را وارد کنید.',
};

export function emailProviderEntryText(key: keyof typeof en, locale: Locale) {
  return (locale === 'fa' ? fa : en)[key];
}
