const messages = {
  en: {
    language: 'Preview language',
    empty: 'Add instructions or a document name in this language to preview it.',
  },
  fa: {
    language: 'زبان پیش‌نمایش',
    empty: 'برای دیدن پیش‌نمایش، راهنما یا نام مدرک را به این زبان وارد کنید.',
  },
};

export function solarGuidancePreviewText(key: keyof typeof messages.en, locale: 'fa' | 'en') {
  return messages[locale][key];
}
