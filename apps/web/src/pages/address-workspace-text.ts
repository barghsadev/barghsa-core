const en = {
  removalHistory:
    'This address will be removed from your saved list. Its record and addresses on existing orders will be retained.',
  profileRequired: 'Choose an active profile',
  profileRequiredHint: 'Open the dashboard to choose a profile before managing its addresses.',
  openDashboard: 'Open dashboard',
  profile: 'Profile',
  location: 'Province and city',
  postalDetails: 'Street address and postal code',
  saveAndReturn: 'Save and return',
  returnToOrderHint: 'After saving, you’ll return to your electricity order.',
  returnToSolarHint: 'After saving, you’ll return to your solar request.',
};

const fa: Record<keyof typeof en, string> = {
  removalHistory:
    'این آدرس از فهرست آدرس‌های ذخیره‌شده حذف می‌شود. سابقه آن و آدرس سفارش‌های قبلی حفظ خواهد شد.',
  profileRequired: 'یک پروفایل فعال انتخاب کنید',
  profileRequiredHint: 'برای مدیریت آدرس‌ها، در داشبورد یک پروفایل انتخاب کنید.',
  openDashboard: 'باز کردن داشبورد',
  profile: 'پروفایل',
  location: 'استان و شهر',
  postalDetails: 'نشانی و کد پستی',
  saveAndReturn: 'ذخیره و بازگشت',
  returnToOrderHint: 'پس از ذخیره به سفارش برق برمی‌گردید.',
  returnToSolarHint: 'پس از ذخیره به درخواست خورشیدی برمی‌گردید.',
};

export function addressWorkspaceText(key: keyof typeof en, locale: 'fa' | 'en') {
  return (locale === 'fa' ? fa : en)[key];
}
