import type { Locale } from './app.js';

export const en: Record<string, string> = {
  bodyInvalid: 'Enter a message of 1 to 10,000 characters.',
  bodyHelp: 'Up to 10,000 characters.',
  resetChanges: 'Reset changes',
  otherDraft: 'Draft kept for {audience}',
  bodyPrompt: 'Ask a question or share an update about this order.',
  electricityCustomerPrompt: 'For example, “Can you confirm the delivery date?”',
  savingCustomerPrompt: 'For example, “Has the installation date been confirmed?”',
  electricityStaffPrompt: 'For example, “Please confirm the delivery address.”',
  savingStaffPrompt: 'For example, “Please confirm the installation address.”',
  staffInternalPrompt: 'For example, “Check the meter details before scheduling.”',
  history: 'Message history',
  open: 'Open order discussion',
  loading: 'Loading the discussion…',
  visibilityInvalid: 'Choose who can see this message.',
  visibilityHelp: 'Internal messages are visible only to staff.',
  staffPublicVisibility: 'The customer and staff can see this message.',
  validationUnavailable: 'Validation is unavailable. Try again.',
  checking: 'Checking message…',
  uncertain: 'The result could not be confirmed. Retry the captured comment before changing it.',
  retryCaptured: 'Retry captured comment',
  retryLoad: 'Reload comments',
  forbidden: 'You cannot access comments on this order.',
  missing: 'Comments on this order are unavailable.',
};

export const fa: Record<string, string> = {
  bodyInvalid: 'پیام باید بین ۱ تا ۱۰٬۰۰۰ نویسه باشد.',
  bodyHelp: 'حداکثر ۱۰٬۰۰۰ نویسه.',
  resetChanges: 'بازنشانی تغییرات',
  otherDraft: 'پیش‌نویس برای «{audience}» نگه داشته شد',
  bodyPrompt: 'درباره این سفارش بپرسید یا اطلاعات تازه‌ای بنویسید.',
  electricityCustomerPrompt: 'مثلاً «لطفاً تاریخ تحویل را تأیید کنید.»',
  savingCustomerPrompt: 'مثلاً «آیا تاریخ نصب مشخص شده است؟»',
  electricityStaffPrompt: 'مثلاً «لطفاً نشانی تحویل را تأیید کنید.»',
  savingStaffPrompt: 'مثلاً «لطفاً نشانی نصب را تأیید کنید.»',
  staffInternalPrompt: 'مثلاً «پیش از زمان‌بندی، مشخصات کنتور را بررسی کنید.»',
  history: 'پیام‌های پیشین',
  open: 'باز کردن گفت‌وگوی سفارش',
  loading: 'در حال بارگذاری گفت‌وگو…',
  visibilityInvalid: 'مخاطب پیام را انتخاب کنید.',
  visibilityHelp: 'پیام داخلی فقط برای کارکنان نمایش داده می‌شود.',
  staffPublicVisibility: 'مشتری و کارکنان می‌توانند این پیام را ببینند.',
  validationUnavailable: 'اعتبارسنجی در دسترس نیست. دوباره تلاش کنید.',
  checking: 'در حال بررسی پیام…',
  uncertain: 'نتیجه ارسال تأیید نشد. پیش از تغییر، همان پیام را دوباره ارسال کنید.',
  retryCaptured: 'ارسال دوباره پیام ثبت‌شده',
  retryLoad: 'بارگذاری دوباره پیام‌ها',
  forbidden: 'دسترسی به پیام‌های این سفارش ندارید.',
  missing: 'پیام‌های این سفارش در دسترس نیست.',
};

export function tOrderComments(key: string, locale: Locale = 'fa'): string {
  return (locale === 'fa' ? fa : en)[key] ?? key;
}
