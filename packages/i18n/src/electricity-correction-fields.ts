const responseExamples = {
  en: {
    address: 'For example, “I corrected the building and unit numbers.”',
    revision: 'For example, “I changed the requested electricity from 20 to 10 kWh.”',
  },
  fa: {
    address: 'برای نمونه، «پلاک و شماره واحد را اصلاح کردم.»',
    revision: 'برای نمونه، «مقدار برق درخواستی را از ۲۰ به ۱۰ کیلووات‌ساعت تغییر دادم.»',
  },
} as const;

export const electricityReturnToReview = {
  en: 'Return to review',
  fa: 'بازگشت به بازبینی',
} as const;

export const electricityRevisionGift = {
  en: {
    label: 'Gift code',
    help: 'Changes to this code apply to the revised price.',
    none: 'No gift code',
  },
  fa: {
    label: 'کد هدیه',
    help: 'تغییر کد فقط در قیمت اصلاح‌شده اعمال می‌شود.',
    none: 'بدون کد هدیه',
  },
} as const;

export const giftCodePasteText = {
  en: 'The pasted text is too long. Copy only the gift code and try again.',
  fa: 'متن چسبانده‌شده طولانی است. فقط کد هدیه را کپی کنید و دوباره تلاش کنید.',
} as const;

export function electricityCorrectionResponseExample(
  kind: keyof typeof responseExamples.en,
  locale: 'en' | 'fa'
) {
  return responseExamples[locale][kind];
}
