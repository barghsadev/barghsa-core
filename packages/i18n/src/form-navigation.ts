const messages = {
  en: {
    leaveDraftTitle: 'Leave without saving?',
    leaveDraftDescription: 'Your changes to this form will be lost.',
    keepEditing: 'Keep editing',
    discardDraft: 'Discard changes',
    savedSettingsChanged: 'The saved settings changed',
    keepChanges: 'Keep my changes',
    reconcileSettingsDraft: 'Keep the fields you edited and use the latest values for the rest.',
  },
  fa: {
    leaveDraftTitle: 'بدون ذخیره خارج می‌شوید؟',
    leaveDraftDescription: 'تغییرات ذخیره‌نشدهٔ این فرم از دست می‌روند.',
    keepEditing: 'ادامه ویرایش',
    discardDraft: 'کنار گذاشتن تغییرات',
    savedSettingsChanged: 'تنظیمات ثبت‌شده تغییر کرده‌اند',
    keepChanges: 'نگه داشتن تغییرات من',
    reconcileSettingsDraft:
      'مقادیر ویرایش‌شده را نگه دارید و مقادیر جدید را برای سایر موارد بگیرید.',
  },
} as const;

export function formNavigationText(key: keyof typeof messages.en, locale: 'en' | 'fa'): string {
  return messages[locale][key];
}

const wizard = {
  en: {
    title: 'Unsaved changes',
    description: 'Save your draft before leaving?',
    stay: 'Stay',
    leave: 'Leave without saving',
    saveAndLeave: 'Save and leave',
    discardSaved: 'Delete saved draft and leave',
  },
  fa: {
    title: 'تغییرات ذخیره‌نشده',
    description: 'پیش از خروج، پیش‌نویس را ذخیره می‌کنید؟',
    stay: 'ماندن',
    leave: 'خروج بدون ذخیره',
    saveAndLeave: 'ذخیره و خروج',
    discardSaved: 'حذف پیش‌نویس ذخیره‌شده و خروج',
  },
} as const;

export function wizardLeaveText(key: keyof typeof wizard.en, locale: 'en' | 'fa'): string {
  return wizard[locale][key];
}
