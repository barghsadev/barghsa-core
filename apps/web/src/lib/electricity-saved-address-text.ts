const en = {
  choose: 'Use a saved address',
  loading: 'Loading saved addresses…',
  currentCity:
    'Choose an address in the order’s current city. To change cities, use the full revision.',
  empty: 'This profile has no usable saved addresses. Enter the delivery address below.',
  emptyCity: 'No usable saved addresses in this city. Enter the delivery address below.',
  loadError: 'Saved addresses couldn’t be loaded. You can still enter the address below.',
  applied: 'Saved address copied into the fields below.',
};

const fa: typeof en = {
  choose: 'استفاده از آدرس ذخیره‌شده',
  loading: 'در حال دریافت آدرس‌های ذخیره‌شده…',
  currentCity:
    'آدرسی در شهر فعلی سفارش انتخاب کنید. برای تغییر شهر، از اصلاح کامل سفارش استفاده کنید.',
  empty: 'این پروفایل آدرس ذخیره‌شدهٔ قابل استفاده‌ای ندارد. آدرس تحویل را در پایین وارد کنید.',
  emptyCity:
    'آدرس ذخیره‌شدهٔ قابل استفاده‌ای در این شهر وجود ندارد. آدرس تحویل را در پایین وارد کنید.',
  loadError: 'آدرس‌های ذخیره‌شده دریافت نشدند. همچنان می‌توانید آدرس را در پایین وارد کنید.',
  applied: 'آدرس ذخیره‌شده در فیلدهای پایین وارد شد.',
};

export function electricitySavedAddressText(key: keyof typeof en, locale: 'en' | 'fa') {
  return (locale === 'fa' ? fa : en)[key];
}
