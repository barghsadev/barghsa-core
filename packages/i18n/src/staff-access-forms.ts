const en = {
  usernameTooLong: 'Enter up to 255 characters for the email or mobile number.',
  emailExample: 'For example, name@example.com',
  usernameExample: 'For example, name@example.com or +989121234567',
  searchRoles: 'Search roles',
  selectedRoleCount: '{count} selected',
  noMatchingRoles: 'No roles match this search.',
  roleDraftStale: 'The saved account changed. Loading the current roles will clear this draft.',
  reloadRoles: 'Load current roles',
  availableRoles: 'Available roles',
};

const fa: Record<keyof typeof en, string> = {
  usernameTooLong: 'ایمیل یا شماره موبایل باید حداکثر ۲۵۵ نویسه باشد.',
  emailExample: 'برای نمونه، name@example.com',
  usernameExample: 'برای نمونه، name@example.com یا ‎+989121234567',
  searchRoles: 'جست‌وجوی نقش‌ها',
  selectedRoleCount: '{count} انتخاب‌شده',
  noMatchingRoles: 'نقشی مطابق با جست‌وجو پیدا نشد.',
  roleDraftStale:
    'حساب ذخیره‌شده تغییر کرده است. با بارگذاری نقش‌های فعلی، این پیش‌نویس پاک می‌شود.',
  reloadRoles: 'بارگذاری نقش‌های فعلی',
  availableRoles: 'نقش‌های در دسترس',
};

export function staffAccessText(key: keyof typeof en, locale: 'en' | 'fa') {
  return (locale === 'fa' ? fa : en)[key];
}
