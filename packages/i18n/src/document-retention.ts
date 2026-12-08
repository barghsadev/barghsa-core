import { documentText } from './documents.js';

const en = {
  setRetention: 'Set policy',
  editRetentionFor: 'Edit retention policy for {kind}',
  noRetentionVersion: 'No saved policy version',
  retentionDuration: '{years} years configured',
  retentionSettings: 'New policy version',
  reviewRetention: 'Review policy',
  retentionDescription: 'Review retention policies and holds by record type.',
  retentionYears: 'Configured period (years)',
  currentRetention: 'Current period (years)',
  retentionYearsError: 'Enter a whole number from 1 to 100.',
  policyEffective: 'Effective from',
  policyHold: 'Hold all documents in this record type',
  policyHoldHelp: 'Individual document and profile holds apply independently.',
  policyHoldOn: 'Type-wide hold active',
  policyHoldOff: 'No type-wide hold',
  retentionPermanentHelp: 'Documents of this type are kept permanently.',
  retentionNoDeadlineHelp: 'Documents of this type have no scheduled destruction deadline.',
  retentionStandaloneHelp:
    'For eligible standalone documents, the period starts when the document is removed.',
  retentionSolarHelp:
    'Eligible removed files on rejected or cancelled solar requests use this period. Files linked to a contract are kept permanently.',
  retentionSavedVersion: 'Current version',
  approvalNote: 'Legal approval note',
  policyExample:
    'Record the reason and approval reference. Example: Legal approved the change under GOV-2026-041.',
  savePolicy: 'Save new policy version',
  policyUpdated: 'Policy saved as a new version.',
  retentionChangeWarning: 'A policy change affects all documents of this type.',
  retentionVersionChanged: 'The saved policy has changed',
  retentionReviewLatestHelp:
    'Check that your legal approval still applies before saving this draft.',
  reviewLatestRetention: 'Review against current version',
};
const fa: Record<keyof typeof en, string> = {
  setRetention: 'تعیین سیاست',
  editRetentionFor: 'ویرایش سیاست نگهداری برای {kind}',
  noRetentionVersion: 'نسخه‌ای برای این سیاست ثبت نشده است',
  retentionDuration: 'دورهٔ تنظیم‌شده {years} سال',
  retentionSettings: 'نسخه جدید سیاست',
  reviewRetention: 'بررسی سیاست',
  retentionDescription: 'سیاست نگهداری و توقف امحا را به تفکیک نوع رکورد بررسی کنید.',
  retentionYears: 'دورهٔ تنظیم‌شده (سال)',
  currentRetention: 'دورهٔ فعلی (سال)',
  retentionYearsError: 'یک عدد صحیح از ۱ تا ۱۰۰ وارد کنید.',
  policyEffective: 'زمان شروع اعتبار',
  policyHold: 'توقف حذف همه مدارک این نوع رکورد',
  policyHoldHelp: 'توقف‌های مربوط به یک مدرک یا پروفایل جداگانه اعمال می‌شوند.',
  policyHoldOn: 'توقف امحا برای این نوع فعال است',
  policyHoldOff: 'توقف امحا برای این نوع وجود ندارد',
  retentionPermanentHelp: 'مدارک این نوع به‌طور دائمی نگهداری می‌شوند.',
  retentionNoDeadlineHelp: 'برای امحای مدارک این نوع موعدی تعیین نمی‌شود.',
  retentionStandaloneHelp: 'برای مدارک مستقل واجد شرایط، دوره از زمان حذف مدرک آغاز می‌شود.',
  retentionSolarHelp:
    'این دوره برای فایل‌های حذف‌شدهٔ واجد شرایطِ درخواست‌های خورشیدی رد یا لغوشده است. فایل‌های مرتبط با قرارداد به‌طور دائمی نگهداری می‌شوند.',
  retentionSavedVersion: 'نسخهٔ فعلی',
  approvalNote: 'یادداشت تأیید واحد حقوقی',
  policyExample:
    'دلیل تغییر و مرجع تأیید را ثبت کنید. برای نمونه، واحد حقوقی تغییر را در پرونده GOV-2026-041 تأیید کرد.',
  savePolicy: 'ثبت نسخه جدید سیاست',
  policyUpdated: 'سیاست به‌عنوان نسخه جدید ثبت شد.',
  retentionChangeWarning: 'تغییر سیاست بر همه مدارک این نوع اثر می‌گذارد.',
  retentionVersionChanged: 'سیاست ثبت‌شده تغییر کرده است',
  retentionReviewLatestHelp: 'پیش از ثبت این پیش‌نویس، اعتبار تأیید واحد حقوقی را بررسی کنید.',
  reviewLatestRetention: 'بررسی در مقایسه با نسخهٔ فعلی',
};

export function documentRetentionText(key: string, locale: 'en' | 'fa') {
  const translations: Record<string, string> = locale === 'fa' ? fa : en;
  return translations[key] ?? documentText(key, locale);
}
