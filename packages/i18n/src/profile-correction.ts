const en = {
  verifiedIdentityLocked: 'These identity details are verified and locked.',
  requestIdentityCorrection: 'Request identity correction',
  leaveForCorrection: 'Leave profile edits?',
  leaveForCorrectionDescription:
    'Opening a correction request discards the unsaved edits on this profile.',
  keepEditingProfile: 'Keep editing',
  continueToSupport: 'Continue to support',
  identityCorrectionSubject: 'Profile identity correction',
  identityCorrectionBodyHelp: 'Describe which verified detail needs to change and why.',
  identityCorrectionProfile: 'Profile to correct',
  correctionProfileUnavailable: 'This profile is unavailable. Choose a profile you can access.',
  chooseCorrectionProfile: 'Choose a profile',
};

const fa: Record<keyof typeof en, string> = {
  verifiedIdentityLocked: 'اطلاعات هویتی تأیید شده و امکان ویرایش مستقیم آن وجود ندارد.',
  requestIdentityCorrection: 'درخواست اصلاح اطلاعات هویتی',
  leaveForCorrection: 'از ویرایش پروفایل خارج می‌شوید؟',
  leaveForCorrectionDescription:
    'با باز کردن درخواست اصلاح، تغییرات ذخیره‌نشده این پروفایل از بین می‌روند.',
  keepEditingProfile: 'ادامه ویرایش',
  continueToSupport: 'رفتن به پشتیبانی',
  identityCorrectionSubject: 'اصلاح اطلاعات هویتی پروفایل',
  identityCorrectionBodyHelp: 'بنویسید کدام اطلاعات هویتی تأییدشده باید تغییر کند و به چه دلیل.',
  identityCorrectionProfile: 'پروفایل موردنظر برای اصلاح',
  correctionProfileUnavailable:
    'این پروفایل در دسترس نیست. پروفایلی را انتخاب کنید که به آن دسترسی دارید.',
  chooseCorrectionProfile: 'یک پروفایل انتخاب کنید',
};

export function profileCorrectionText(key: keyof typeof en, locale: 'en' | 'fa') {
  return (locale === 'fa' ? fa : en)[key];
}
