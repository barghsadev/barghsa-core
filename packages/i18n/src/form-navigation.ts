const messages = {
  en: {
    leaveDraftTitle: 'Leave without saving?',
    leaveDraftDescription: 'Your changes to this form will be lost.',
    keepEditing: 'Keep editing',
    discardDraft: 'Discard changes',
  },
  fa: {
    leaveDraftTitle: 'بدون ذخیره خارج می‌شوید؟',
    leaveDraftDescription: 'تغییرات ذخیره‌نشدهٔ این فرم از دست می‌روند.',
    keepEditing: 'ادامه ویرایش',
    discardDraft: 'کنار گذاشتن تغییرات',
  },
} as const;

export function formNavigationText(key: keyof typeof messages.en, locale: 'en' | 'fa'): string {
  return messages[locale][key];
}
