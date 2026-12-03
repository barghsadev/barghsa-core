const en = {
  reviewTeamTitle: 'Review team before saving',
  reviewSaved: 'Saved value',
  reviewProposed: 'Proposed value',
  reviewNoDescription: 'No description',
  reviewNoSkills: 'No routing skills',
  reviewSkillsAdded: 'Skills added',
  reviewSkillsRemoved: 'Skills removed',
  reviewMembers: 'Members after saving',
  reviewMembersAdded: 'Members added',
  reviewMembersRemoved: 'Members removed',
};

const fa: Record<keyof typeof en, string> = {
  reviewTeamTitle: 'بررسی تیم پیش از ذخیره',
  reviewSaved: 'مقدار فعلی',
  reviewProposed: 'مقدار پیشنهادی',
  reviewNoDescription: 'بدون توضیحات',
  reviewNoSkills: 'بدون مهارت ارجاع',
  reviewSkillsAdded: 'مهارت‌های افزوده‌شده',
  reviewSkillsRemoved: 'مهارت‌های حذف‌شده',
  reviewMembers: 'اعضا پس از ذخیره',
  reviewMembersAdded: 'اعضای افزوده‌شده',
  reviewMembersRemoved: 'اعضای حذف‌شده',
};

export function staffTeamReviewText(key: keyof typeof en, locale: 'fa' | 'en') {
  return (locale === 'fa' ? fa : en)[key];
}
