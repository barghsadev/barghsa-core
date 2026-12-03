import type { Locale } from './index.js';
const en = {
  requestInstructions:
    'Use the email or mobile number on your account to request a verification code.',
  recoverySteps: 'Password recovery progress',
  'step-request': 'Your account',
  'step-verify': 'Verify code',
  'step-reset': 'New password',
  changeDestination: 'Change email or mobile',
  resetInstructions: 'Choose a new password and enter it again to confirm.',
  requestCooldown: 'You can request a code in {seconds}s.',
  attemptCooldown: 'You can try again in {seconds}s.',
  activationInstructions: 'Enter the activation code from your invitation and choose a password.',
  activationComplete: 'Your staff account is ready. Sign in with the password you just chose.',
  activationRecovery:
    'Already activated your account? Sign in below. For a new invitation, contact the person who invited you.',
  usernameInvalid: 'Enter an email address or a valid mobile number.',
  codeInvalid: 'Enter all six digits of the verification code.',
  validationUnavailable: 'Validation is unavailable. Your entries are kept; try again.',
  uncertain:
    'The result is not confirmed. This request will not be sent again automatically. You can sign in to check your password or start a new recovery.',
  restart: 'Start a new recovery',
  activationCode: 'Activation code',
  activationCodeHelp: 'Paste the full code from your invitation message.',
  activationCodeInvalid:
    'This code is incomplete or has the wrong format. Copy it again from your invitation.',
  activationUnconfirmed:
    'Activation could not be confirmed. Try signing in with the password you entered. If you cannot sign in, ask your administrator for a new link.',
} as const;
const fa: Record<keyof typeof en, string> = {
  requestInstructions:
    'برای دریافت کد تأیید، ایمیل یا شماره موبایل ثبت‌شده در حساب خود را وارد کنید.',
  recoverySteps: 'مراحل بازیابی رمز عبور',
  'step-request': 'حساب شما',
  'step-verify': 'تأیید کد',
  'step-reset': 'رمز عبور جدید',
  changeDestination: 'تغییر ایمیل یا موبایل',
  resetInstructions: 'رمز عبور جدیدی انتخاب کنید و برای تأیید دوباره آن را وارد کنید.',
  requestCooldown: 'تا {seconds} ثانیه دیگر می‌توانید کد درخواست کنید.',
  attemptCooldown: 'تا {seconds} ثانیه دیگر می‌توانید دوباره تلاش کنید.',
  activationInstructions: 'کد فعال‌سازی دعوت‌نامه را وارد کنید و رمز عبور بسازید.',
  activationComplete: 'حساب کارکنان شما آماده است. با رمز عبوری که انتخاب کردید وارد شوید.',
  activationRecovery:
    'اگر حساب را فعال کرده‌اید، از پیوند پایین وارد شوید. برای دریافت دعوت‌نامه تازه، با دعوت‌کننده تماس بگیرید.',
  usernameInvalid: 'ایمیل یا شماره موبایل معتبر وارد کنید.',
  codeInvalid: 'هر شش رقم کد تأیید را وارد کنید.',
  validationUnavailable: 'اعتبارسنجی در دسترس نیست. اطلاعات واردشده حفظ شده؛ دوباره تلاش کنید.',
  uncertain:
    'نتیجه تأیید نشده است. این درخواست خودکار دوباره ارسال نمی‌شود. می‌توانید برای بررسی رمز عبور وارد شوید یا بازیابی تازه‌ای شروع کنید.',
  restart: 'شروع بازیابی تازه',
  activationCode: 'کد فعال‌سازی',
  activationCodeHelp: 'کد کامل را از پیام دعوت‌نامه کپی و اینجا وارد کنید.',
  activationCodeInvalid: 'کد ناقص است یا قالب درستی ندارد. دوباره آن را از دعوت‌نامه کپی کنید.',
  activationUnconfirmed:
    'فعال‌سازی تأیید نشد. با رمز واردشده ورود را امتحان کنید. اگر نتوانستید وارد شوید، از مدیر سامانه پیوند جدید بخواهید.',
};
export const passwordRecoveryDictionaries = { en, fa };
export function passwordRecoveryText(key: string, locale: Locale): string {
  return passwordRecoveryDictionaries[locale][key as keyof typeof en] ?? key;
}
