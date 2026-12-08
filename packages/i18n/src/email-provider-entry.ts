import type { Locale } from './app.js';

const en = {
  emailMethodHint: 'Switching methods clears passwords and API keys. Other settings stay.',
  emailSenderPreview: 'Sender preview',
  emailPreviewEmpty: 'Enter a valid sender address to preview the email headers.',
  emailFrom: 'From',
  emailReplyTo: 'Reply-To',
  emailTestDomain: 'Resend test domain',
  emailSenderOptions: 'Optional sender settings',
  emailSenderOptionsHint: 'Display name and reply address',
  resendSenderOptionsHint: 'Display name, reply address, and test domain',
  emailReplyHint: 'Use a separate inbox for replies if needed.',
  emailDomainHint:
    'The Resend test checks the sender’s domain by default. Enter a verified domain to check a different one.',
};

const fa: typeof en = {
  emailMethodHint: 'با تغییر روش ارسال، گذرواژه و کلید API پاک می‌شوند. سایر تنظیمات حفظ می‌شوند.',
  emailSenderPreview: 'پیش‌نمایش فرستنده',
  emailPreviewEmpty: 'برای پیش‌نمایش سربرگ ایمیل، نشانی معتبر فرستنده را وارد کنید.',
  emailFrom: 'فرستنده',
  emailReplyTo: 'نشانی پاسخ',
  emailTestDomain: 'دامنهٔ آزمون Resend',
  emailSenderOptions: 'تنظیمات اختیاری فرستنده',
  emailSenderOptionsHint: 'نام نمایشی و نشانی پاسخ',
  resendSenderOptionsHint: 'نام نمایشی، نشانی پاسخ و دامنهٔ آزمون',
  emailReplyHint: 'در صورت نیاز، نشانی جداگانه‌ای برای دریافت پاسخ‌ها وارد کنید.',
  emailDomainHint:
    'آزمون Resend به‌طور پیش‌فرض دامنهٔ نشانی فرستنده را بررسی می‌کند. برای بررسی دامنه‌ای دیگر، دامنهٔ تأییدشده را وارد کنید.',
};

export function emailProviderEntryText(key: keyof typeof en, locale: Locale) {
  return (locale === 'fa' ? fa : en)[key];
}
