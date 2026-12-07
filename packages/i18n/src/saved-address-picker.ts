const labels = {
  en: {
    search: 'Find an address or postal code',
    findAnother: 'Find another address or postal code',
    noMatches: 'No saved addresses match your search.',
    empty: 'No addresses saved yet.',
    unavailable: 'Choose an available address',
    main: 'Main',
  },
  fa: {
    search: 'جست‌وجوی آدرس یا کد پستی',
    findAnother: 'جست‌وجوی آدرس دیگر یا کد پستی',
    noMatches: 'آدرس ذخیره‌شده‌ای مطابق جست‌وجو پیدا نشد.',
    empty: 'هنوز آدرسی ثبت نکرده‌اید.',
    unavailable: 'یک آدرس در دسترس انتخاب کنید',
    main: 'اصلی',
  },
};

export function savedAddressPickerLabels(locale: 'en' | 'fa') {
  return labels[locale];
}
