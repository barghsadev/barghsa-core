const en = {
  usernameTooLong: 'Enter up to 255 characters for the email or mobile number.',
  emailExample: 'For example, name@example.com',
  usernameExample: 'Use an email, an Iranian mobile starting with 09, or include the country code.',
  signInNumber: 'Sign-in number',
  searchRoles: 'Search roles',
  selectedRoleCount: '{count} selected',
  noMatchingRoles: 'No roles match this search.',
  roleDraftStale: 'The saved account changed. Loading the current roles will clear this draft.',
  reloadRoles: 'Load current roles',
  availableRoles: 'Available roles',
  activationRecipient: 'Activation recipient',
  previousActivationExpiry: 'Previous link expiry',
  currentStatus: 'Current status',
  statusAfterConfirmation: 'After confirmation',
};

const fa: Record<keyof typeof en, string> = {
  usernameTooLong: 'ایمیل یا شماره موبایل باید حداکثر ۲۵۵ نویسه باشد.',
  emailExample: 'برای نمونه، name@example.com',
  usernameExample: 'ایمیل، شماره موبایل ایرانی با پیش‌شماره ۰۹ یا شماره موبایل با کد کشور.',
  signInNumber: 'شماره ورود به حساب',
  searchRoles: 'جست‌وجوی نقش‌ها',
  selectedRoleCount: '{count} انتخاب‌شده',
  noMatchingRoles: 'نقشی مطابق با جست‌وجو پیدا نشد.',
  roleDraftStale:
    'حساب ذخیره‌شده تغییر کرده است. با بارگذاری نقش‌های فعلی، این پیش‌نویس پاک می‌شود.',
  reloadRoles: 'بارگذاری نقش‌های فعلی',
  availableRoles: 'نقش‌های در دسترس',
  activationRecipient: 'گیرنده پیوند فعال‌سازی',
  previousActivationExpiry: 'انقضای پیوند قبلی',
  currentStatus: 'وضعیت فعلی',
  statusAfterConfirmation: 'پس از تأیید',
};

export function staffAccessText(key: keyof typeof en, locale: 'en' | 'fa') {
  return (locale === 'fa' ? fa : en)[key];
}
