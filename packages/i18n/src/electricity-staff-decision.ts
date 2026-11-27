import type { Locale } from './app.js';

const en = {
  'request-changes': {
    field: 'Changes needed',
    prompt: 'For example, “Please correct the delivery postal code.”',
    review: 'Review correction request',
  },
  reject: {
    field: 'Reason for rejection',
    prompt: 'For example, “We cannot supply electricity on the requested dates.”',
    review: 'Review rejection',
  },
  rejectNotice: 'You’ll review any changes to the invoice and refund before confirming.',
  reasonAudience: 'The customer is notified after you confirm.',
};

const fa: typeof en = {
  'request-changes': {
    field: 'اصلاحات موردنیاز',
    prompt: 'مثلاً «لطفاً کد پستی محل تحویل را اصلاح کنید.»',
    review: 'بررسی درخواست اصلاح',
  },
  reject: {
    field: 'دلیل رد سفارش',
    prompt: 'مثلاً «در بازه درخواستی امکان تأمین برق وجود ندارد.»',
    review: 'بررسی رد سفارش',
  },
  rejectNotice: 'پیش از تأیید، اثر رد سفارش بر صورتحساب و بازپرداخت را بررسی می‌کنید.',
  reasonAudience: 'پس از تأیید، به مشتری اطلاع داده می‌شود.',
};

export function electricityStaffDecisionText(locale: Locale) {
  return locale === 'fa' ? fa : en;
}
