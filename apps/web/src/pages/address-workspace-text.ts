const en = {
  removalHistory:
    'This address will be removed from your saved list. Its record and addresses on existing orders will be retained.',
  profileRequired: 'Choose an active profile',
  profileRequiredHint: 'Open the dashboard to choose a profile before managing its addresses.',
  openDashboard: 'Open dashboard',
  profile: 'Profile',
  location: 'Province and city',
  postalDetails: 'Street address and postal code',
  draftPreview: 'Address preview',
  mainAddressRule: 'A profile without a main address uses this one as its main address.',
  existingOrderAddresses: 'Existing orders keep the address recorded when they were placed.',
  saveAndReturn: 'Save and return',
  returnToSimpleOrder: 'Back to electricity order',
  returnToSavingOrder: 'Back to savings order',
  returnToSavingRevision: 'Back to order changes',
  leaveTitle: 'Leave the address form?',
  leaveDescription: 'Your unsaved address changes will be lost.',
  keepEditing: 'Keep editing',
  discardAddressChanges: 'Discard changes',
  returnToOrderHint: 'After saving, you’ll return to your electricity order.',
  returnToSolarHint: 'After saving, you’ll return to your solar request.',
  returnToSavingHint: 'After saving, you’ll return to the installation step of your savings order.',
  returnToSavingRevisionHint: 'After saving, this address will be selected in your order changes.',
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
  draftPreview: 'پیش‌نمایش آدرس',
  mainAddressRule: 'اگر پروفایل آدرس اصلی نداشته باشد، این آدرس به‌عنوان آدرس اصلی ذخیره می‌شود.',
  existingOrderAddresses: 'سفارش‌های قبلی، آدرس ثبت‌شده در زمان سفارش را حفظ می‌کنند.',
  saveAndReturn: 'ذخیره و بازگشت',
  returnToSimpleOrder: 'بازگشت به سفارش برق',
  returnToSavingOrder: 'بازگشت به سفارش صرفه‌جویی',
  returnToSavingRevision: 'بازگشت به تغییرات سفارش',
  leaveTitle: 'از فرم نشانی خارج می‌شوید؟',
  leaveDescription: 'تغییرات ذخیره‌نشده نشانی از دست می‌روند.',
  keepEditing: 'ادامه ویرایش',
  discardAddressChanges: 'کنار گذاشتن تغییرات',
  returnToOrderHint: 'پس از ذخیره به سفارش برق برمی‌گردید.',
  returnToSolarHint: 'پس از ذخیره به درخواست خورشیدی برمی‌گردید.',
  returnToSavingHint: 'پس از ذخیره به مرحله نصب سفارش صرفه‌جویی برمی‌گردید.',
  returnToSavingRevisionHint: 'پس از ذخیره، این نشانی در تغییرات سفارش انتخاب می‌شود.',
};

export function addressWorkspaceText(key: keyof typeof en, locale: 'fa' | 'en') {
  return (locale === 'fa' ? fa : en)[key];
}
