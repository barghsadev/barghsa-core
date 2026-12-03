const en = {
  open: 'Review and sign amendment',
  title: 'Review electricity increase',
  unavailable: 'There is no amendment ready to sign.',
  references: 'Contract and invoice references',
};

const fa: Record<keyof typeof en, string> = {
  open: 'بررسی و امضای الحاقیه',
  title: 'بررسی افزایش مقدار برق',
  unavailable: 'الحاقیه‌ای برای امضا وجود ندارد.',
  references: 'مراجع قرارداد و فاکتور',
};

export function increaseSigningText(key: keyof typeof en, locale: 'fa' | 'en') {
  return (locale === 'fa' ? fa : en)[key];
}
