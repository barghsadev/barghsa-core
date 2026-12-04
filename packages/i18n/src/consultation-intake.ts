const briefCopy = {
  en: {
    singleService: 'This is the only service available for your profile.',
    serviceRemoved: 'Your selected service is no longer available. Choose a service to continue.',
    label: 'What would you like help with? (optional)',
    submittedBrief: 'Your description',
    resetDetails: 'Reset details',
    help: 'Share your goal and one detail that matters, up to 2,000 characters.',
    example: 'For example, “Cut power costs at our workshop.”',
    afterSubmission:
      'Staff review your request and send a fee offer for you to accept before paying.',
    invalid: 'Enter up to 2,000 characters.',
    pendingTitle: 'Request status is unconfirmed',
    check: 'Check submission',
    checkHelp: 'Check whether your request was recorded so you can open it or finish sending it.',
    checkFailed: 'Could not check the submission. Try again or open your requests.',
    reenter: 'No receipt was found. Re-enter the description or leave it blank, then submit again.',
    reentryUnavailable:
      'No receipt was found and the original service is unavailable. Open your requests to check its status.',
  },
  fa: {
    singleService: 'این تنها خدمت مشاوره در دسترس برای پروفایل شماست.',
    serviceRemoved: 'خدمت انتخاب‌شده دیگر در دسترس نیست. برای ادامه یک خدمت انتخاب کنید.',
    label: 'در چه زمینه‌ای به مشاوره نیاز دارید؟ (اختیاری)',
    submittedBrief: 'توضیحات شما',
    resetDetails: 'بازنشانی جزئیات',
    help: 'هدف خود و یک نکته مرتبط را تا ۲٬۰۰۰ نویسه وارد کنید.',
    example: 'مثلاً «چطور هزینه برق کارگاه را کم کنیم؟»',
    afterSubmission:
      'کارشناس درخواست را بررسی می‌کند. پرداخت پس از پذیرش پیشنهاد هزینه انجام می‌شود.',
    invalid: 'حداکثر ۲٬۰۰۰ نویسه وارد کنید.',
    pendingTitle: 'وضعیت ثبت درخواست هنوز مشخص نیست',
    check: 'بررسی ثبت درخواست',
    checkHelp: 'وضعیت ثبت درخواست را بررسی کنید تا بتوانید آن را باز کنید یا ارسال را کامل کنید.',
    checkFailed: 'بررسی وضعیت ثبت انجام نشد. دوباره تلاش کنید یا درخواست‌هایتان را باز کنید.',
    reenter:
      'رسید ثبت درخواست پیدا نشد. توضیحات را دوباره وارد کنید یا خالی بگذارید و دوباره ارسال کنید.',
    reentryUnavailable:
      'رسید ثبت درخواست پیدا نشد و خدمت اولیه در دسترس نیست. برای پیگیری، درخواست‌هایتان را باز کنید.',
  },
} as const;

export function tConsultationBrief(key: keyof typeof briefCopy.en, locale: 'en' | 'fa') {
  return briefCopy[locale][key];
}
