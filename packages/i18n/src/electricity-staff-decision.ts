import type { Locale } from './app.js';

const en = {
  'request-changes': {
    field: 'Changes needed',
    prompt: 'For example, “Please correct the delivery postal code.”',
    outcome: 'The customer can correct the order and send it back for review.',
    review: 'Review correction request',
  },
  reject: {
    field: 'Reason for rejection',
    prompt: 'For example, “We cannot supply electricity on the requested dates.”',
    outcome: 'This order closes as rejected after you confirm.',
    review: 'Review rejection',
  },
  rejectNotice: 'You’ll review any changes to the invoice and refund before confirming.',
  reasonAudience: 'The customer can read this note after you confirm.',
  reasonTooLong: 'Shorten the reason to 1,000 characters or fewer.',
  refreshDraftTitle: 'Refresh and discard your notes?',
  refreshDraftDescription: 'Refreshing reloads the order and clears its unsent decision notes.',
};

const fa: typeof en = {
  'request-changes': {
    field: 'اصلاحات موردنیاز',
    prompt: 'مثلاً «لطفاً کد پستی محل تحویل را اصلاح کنید.»',
    outcome: 'مشتری می‌تواند سفارش را اصلاح کند و دوباره برای بررسی بفرستد.',
    review: 'بررسی درخواست اصلاح',
  },
  reject: {
    field: 'دلیل رد سفارش',
    prompt: 'مثلاً «در بازه درخواستی امکان تأمین برق وجود ندارد.»',
    outcome: 'پس از تأیید، سفارش با وضعیت ردشده بسته می‌شود.',
    review: 'بررسی رد سفارش',
  },
  rejectNotice: 'پیش از تأیید، اثر رد سفارش بر صورتحساب و بازپرداخت را بررسی می‌کنید.',
  reasonAudience: 'مشتری پس از تأیید می‌تواند این یادداشت را بخواند.',
  reasonTooLong: 'دلیل را به حداکثر ۱٬۰۰۰ نویسه کوتاه کنید.',
  refreshDraftTitle: 'سفارش را به‌روز می‌کنید و یادداشت‌ها را کنار می‌گذارید؟',
  refreshDraftDescription: 'با به‌روزرسانی سفارش، یادداشت‌های ارسال‌نشدهٔ تصمیم‌ها پاک می‌شوند.',
};

export function electricityStaffDecisionText(locale: Locale) {
  return locale === 'fa' ? fa : en;
}
