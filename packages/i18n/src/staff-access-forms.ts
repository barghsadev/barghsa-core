const en = {
  usernameTooLong: 'Enter up to 255 characters for the email or mobile number.',
  emailExample: 'For example, name@example.com',
  usernameExample: 'For example, name@example.com or +989121234567',
};

const fa: Record<keyof typeof en, string> = {
  usernameTooLong: 'ایمیل یا شماره موبایل باید حداکثر ۲۵۵ نویسه باشد.',
  emailExample: 'برای نمونه، name@example.com',
  usernameExample: 'برای نمونه، name@example.com یا ‎+989121234567',
};

export function staffAccessText(key: keyof typeof en, locale: 'en' | 'fa') {
  return (locale === 'fa' ? fa : en)[key];
}
