const en = {
  loadSavedAddressesError: 'Could not load saved addresses. Try again before creating an order.',
  streetExample: 'Street, building number, floor and unit',
  postalCodeFormat: 'Enter or paste a 10-digit postal code starting with 1–9.',
  provinceFirst: 'Select a province first',
  loadingCities: 'Loading cities…',
  clearProvince: 'Clear province',
  clearCity: 'Clear city',
  clearCompanyType: 'Clear company type',
  province: 'Search or choose a province',
  city: 'Search or choose a city',
  companyType: 'Search or choose a company type',
  loadingProvinces: 'Loading provinces…',
  loadingCompanyTypes: 'Loading company types…',
  noMatch: 'No matching locations',
  noMatchingCompanyTypes: 'No matching company types',
};
const fa: Record<keyof typeof en, string> = {
  loadSavedAddressesError:
    'بارگذاری آدرس‌های ذخیره‌شده انجام نشد. پیش از ایجاد سفارش دوباره تلاش کنید.',
  streetExample: 'خیابان، پلاک، طبقه و واحد',
  postalCodeFormat: 'کد پستی ۱۰ رقمی را وارد یا جای‌گذاری کنید. رقم اول باید بین ۱ تا ۹ باشد.',
  provinceFirst: 'ابتدا استان را انتخاب کنید',
  loadingCities: 'در حال دریافت شهرها…',
  clearProvince: 'پاک کردن استان',
  clearCity: 'پاک کردن شهر',
  clearCompanyType: 'پاک کردن نوع شرکت',
  province: 'جستجو یا انتخاب استان',
  city: 'جستجو یا انتخاب شهر',
  companyType: 'جستجو یا انتخاب نوع شرکت',
  loadingProvinces: 'در حال دریافت استان‌ها…',
  loadingCompanyTypes: 'در حال دریافت انواع شرکت…',
  noMatch: 'موردی پیدا نشد',
  noMatchingCompanyTypes: 'نوع شرکتی یافت نشد',
};

export function addressesText(key: keyof typeof en, locale: 'fa' | 'en'): string {
  return (locale === 'fa' ? fa : en)[key];
}

const addressFieldsEn = {
  'settings.addresses.form.province': 'Province',
  'settings.addresses.form.provincePlaceholder': 'Select province',
  'settings.addresses.form.city': 'City',
  'settings.addresses.form.cityPlaceholder': 'Select city',
  'settings.addresses.form.fullAddress': 'Full Address',
  'settings.addresses.form.fullAddressPlaceholder': 'Enter your full address',
  'settings.addresses.validation.fullAddress': 'Enter a full address between 1 and 500 characters.',
  'settings.addresses.form.postalCode': 'Postal Code',
  'settings.addresses.form.postalCodePlaceholder': '10-digit postal code',
  'settings.addresses.form.saving': 'Saving…',
  'settings.addresses.success.create': 'Address added successfully',
  'settings.addresses.error.create': 'Failed to add address',
};
const addressFieldsFa: Record<keyof typeof addressFieldsEn, string> = {
  'settings.addresses.form.province': 'استان',
  'settings.addresses.form.provincePlaceholder': 'استان را انتخاب کنید',
  'settings.addresses.form.city': 'شهر',
  'settings.addresses.form.cityPlaceholder': 'شهر را انتخاب کنید',
  'settings.addresses.form.fullAddress': 'آدرس کامل',
  'settings.addresses.form.fullAddressPlaceholder': 'آدرس خود را وارد کنید',
  'settings.addresses.validation.fullAddress': 'آدرس کامل باید بین ۱ تا ۵۰۰ نویسه باشد.',
  'settings.addresses.form.postalCode': 'کد پستی',
  'settings.addresses.form.postalCodePlaceholder': 'کد پستی ۱۰ رقمی',
  'settings.addresses.form.saving': 'در حال ذخیره…',
  'settings.addresses.success.create': 'آدرس با موفقیت اضافه شد',
  'settings.addresses.error.create': 'خطا در افزودن آدرس',
};

export const addressFormMessages = { en: addressFieldsEn, fa: addressFieldsFa };

export function addressFormText(key: keyof typeof addressFieldsEn, locale: 'fa' | 'en'): string {
  return addressFormMessages[locale][key];
}
