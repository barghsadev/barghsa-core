import type { Locale } from './app.js';
export const en: Record<string, string> = {
  feeInvalid: 'Enter a positive whole IRR amount up to 9,223,372,036,854,775,807.',
  paidFeeInvalid:
    'Enter a positive whole IRR amount up to 9,223,372,036,854,775,807 that differs from the current fee.',
  scopeInvalid: 'Enter the scope in 1 to 4,000 characters.',
  deliverablesInvalid: 'Enter the deliverables in 1 to 4,000 characters.',
  deadlineInvalid: 'Enter a future deadline in your account timezone.',
  replacementReasonInvalid: 'Enter a replacement reason in 1 to 2,000 characters.',
  paidReasonInvalid: 'Enter an adjustment reason in 1 to 1,000 characters.',
  feeHelp: 'Enter the full charge in whole rials.',
  revisedFee: 'Revised total (IRR)',
  currentFee: 'Current fee',
  increase: 'Increase from the paid fee',
  decrease: 'Decrease from the paid fee',
  reviewFee: 'Review fee',
  feeAndDeadline: 'Fee and deadline',
  workAndDeliverables: 'Work and deliverables',
  draft: 'Draft',
  resetDraft: 'Reset fee draft',
  replacementHelp:
    'Confirming the replacement cancels the current unpaid invoice and issues a new one.',
  scopeHelp:
    'Describe the work covered. Example: review the last three electricity bills. Limit 4,000 characters.',
  deliverablesHelp:
    'List what the customer will receive. Example: a written report and a 30-minute call. Limit 4,000 characters.',
  deadlineHelp: 'The deadline uses your saved account timezone.',
  deadlineZone: 'Account timezone',
  savedDeadline: 'Saved deadline',
  expiredDeadline: 'Expired deadline',
  restoreDeadline: 'Use saved deadline',
  reasonHelp: 'Explain why this offer replaces the previous one. Limit 2,000 characters.',
  paidReasonHelp: 'Explain what changed in the agreed work or price. Limit 1,000 characters.',
  checking: 'Checking the current request and financial review…',
  validationUnavailable: 'Validation is unavailable. Try again.',
  uncertain: 'This fee action could not be confirmed. Retry the captured command before editing.',
  retryCaptured: 'Retry captured fee action',
};
export const fa: Record<string, string> = {
  feeInvalid: 'مبلغ صحیح و مثبت ریال تا ۹٬۲۲۳٬۳۷۲٬۰۳۶٬۸۵۴٬۷۷۵٬۸۰۷ را وارد کنید.',
  paidFeeInvalid:
    'مبلغ صحیح و مثبت ریال تا ۹٬۲۲۳٬۳۷۲٬۰۳۶٬۸۵۴٬۷۷۵٬۸۰۷ و متفاوت با هزینه فعلی را وارد کنید.',
  scopeInvalid: 'شرح خدمات باید بین ۱ تا ۴٬۰۰۰ نویسه باشد.',
  deliverablesInvalid: 'خروجی‌ها باید بین ۱ تا ۴٬۰۰۰ نویسه باشند.',
  deadlineInvalid: 'مهلت آینده را در منطقه زمانی حساب خود وارد کنید.',
  replacementReasonInvalid: 'دلیل جایگزینی باید بین ۱ تا ۲٬۰۰۰ نویسه باشد.',
  paidReasonInvalid: 'دلیل تغییر هزینه باید بین ۱ تا ۱٬۰۰۰ نویسه باشد.',
  feeHelp: 'مبلغ کل را به ریال وارد کنید.',
  revisedFee: 'مبلغ کل جدید (ریال)',
  currentFee: 'هزینه فعلی',
  increase: 'افزایش نسبت به هزینه پرداخت‌شده',
  decrease: 'کاهش نسبت به هزینه پرداخت‌شده',
  reviewFee: 'بازبینی هزینه',
  feeAndDeadline: 'هزینه و مهلت',
  workAndDeliverables: 'شرح خدمات و خروجی‌ها',
  draft: 'پیش‌نویس',
  resetDraft: 'بازنشانی پیش‌نویس هزینه',
  replacementHelp:
    'با تأیید پیشنهاد جایگزین، صورتحساب پرداخت‌نشده فعلی لغو و صورتحساب تازه صادر می‌شود.',
  scopeHelp: 'خدمات را شرح دهید. نمونه: بررسی سه قبض اخیر برق. حداکثر ۴٬۰۰۰ نویسه.',
  deliverablesHelp:
    'آنچه مشتری دریافت می‌کند را بنویسید. نمونه: گزارش کتبی و جلسهٔ ۳۰ دقیقه‌ای. حداکثر ۴٬۰۰۰ نویسه.',
  deadlineHelp: 'مهلت بر اساس منطقه زمانی ذخیره‌شده حساب شما است.',
  deadlineZone: 'منطقه زمانی حساب',
  savedDeadline: 'مهلت ثبت‌شده',
  expiredDeadline: 'مهلت منقضی‌شده',
  restoreDeadline: 'استفاده از مهلت ثبت‌شده',
  reasonHelp: 'توضیح دهید این پیشنهاد چرا جایگزین پیشنهاد قبلی می‌شود. حداکثر ۲٬۰۰۰ نویسه.',
  paidReasonHelp: 'توضیح دهید خدمات توافق‌شده یا هزینه چه تغییری کرده است. حداکثر ۱٬۰۰۰ نویسه.',
  checking: 'در حال بررسی درخواست و اطلاعات مالی…',
  validationUnavailable: 'اعتبارسنجی در دسترس نیست. دوباره تلاش کنید.',
  uncertain: 'این اقدام مالی تأیید نشد. پیش از ویرایش، همان فرمان ثبت‌شده را دوباره ارسال کنید.',
  retryCaptured: 'ارسال دوباره اقدام مالی ثبت‌شده',
};
export function tConsultationFee(key: string, locale: Locale = 'fa'): string {
  return (locale === 'fa' ? fa : en)[key] ?? key;
}
