const serviceSearchCopy = {
  en: {
    search: 'Search consultation services',
    selected: 'Selected service',
    noMatches: 'No services match your search.',
  },
  fa: {
    search: 'جست‌وجوی خدمات مشاوره',
    selected: 'خدمت انتخاب‌شده',
    noMatches: 'خدمتی مطابق جست‌وجوی شما پیدا نشد.',
  },
} as const;

export function tConsultationServiceSearch(
  key: keyof typeof serviceSearchCopy.en,
  locale: 'fa' | 'en'
) {
  return serviceSearchCopy[locale][key];
}
