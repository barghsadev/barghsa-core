import { lookup } from './lookup.js';
import { tWorkspace } from './workspace-crm.js';
import type { I18nDictionary, Locale } from './app.js';

const fa: I18nDictionary = {
  'crm.legal.formSections': 'بخش‌های اطلاعات حقوقی',
  'crm.legal.registrationDetails': 'ثبت شرکت',
  'crm.legal.companyContact': 'تماس و نشانی شرکت',
  'crm.legal.representativeDetails': 'مشخصات نماینده',
  'crm.legal.representativeAddress': 'نشانی نماینده',
  'crm.legal.copyRepresentativeAddress': 'استفاده به‌عنوان نشانی شرکت',
  'crm.legal.editedCount': '{count} ویرایش',
  'crm.legal.noChanges': 'هنوز فیلدی تغییر نکرده است.',
  'crm.legal.oneChangedField': 'یک فیلد تغییر کرده است.',
  'crm.legal.changedFields': '{count} فیلد تغییر کرده است.',
  'crm.legal.reviewChanges': 'مرور تغییرات',
  'crm.address.locationDetails': 'استان و شهر',
  'crm.address.postalDetails': 'نشانی و کد پستی',
  'crm.address.fullExample': 'خیابان، کوچه، پلاک و واحد را وارد کنید.',
  'crm.address.reviewHelp': 'پیش از ذخیره، موارد برجسته‌شده در آدرس جدید را بررسی کنید.',
  'crm.address.currentAddress': 'آدرس فعلی',
  'crm.address.updatedAddress': 'آدرس جدید',
  'crm.profile.edit.contactDetails': 'نام نمایشی و اطلاعات تماس',
  'crm.profile.edit.emptyValue': 'ثبت نشده',
  'crm.profile.edit.removeValue': 'حذف می‌شود',
  'crm.profile.action.back': 'بازگشت به پروفایل',
  'crm.profile.action.account': 'حساب کاربری',
  'crm.profile.action.openedProfile': 'پروفایل بازشده',
  'crm.profile.action.profileToArchive': 'پروفایل مورد بایگانی',
  'crm.profile.action.activeSessionsAtLoad': 'نشست‌های فعال هنگام بارگذاری',
  'crm.profile.action.reason': 'دلیل اقدام',
  'crm.profile.action.reasonAuditHelp': 'این دلیل در سوابق ممیزی ثبت می‌شود.',
  'crm.profile.action.reasonTooLong': 'دلیل اقدام را به حداکثر ۱٬۰۰۰ نویسه کوتاه کنید.',
  'crm.profile.action.review': 'مرور پیش از تأیید',
  'crm.profile.action.archiveChecks': 'تأیید اثرهای بایگانی',
  'crm.profile.action.archiveProgress': '{checked} از {total} مورد تأیید شد',
  'crm.profile.action.archive.effect':
    'پروفایل از دسترس مشتری خارج می‌شود. سوابق کاری باز یا محدودیت مالکیت ممکن است مانع بایگانی شوند.',
  'crm.profile.action.archive.example': 'مثلاً مشتری درخواست بسته شدن این پروفایل را داده است.',
  'crm.profile.action.force-password-change.effect':
    'همه نشست‌های فعال این حساب در همه پروفایل‌های آن پایان می‌یابند. مشتری در ورود بعدی باید رمز عبور خود را تغییر دهد.',
  'crm.profile.action.force-password-change.example':
    'مثلاً مشتری افشای رمز عبور را گزارش کرده است.',
  'crm.profile.action.expire-sessions.effect':
    'همه نشست‌های فعال این حساب در همه پروفایل‌های آن پایان می‌یابند. مشتری باید دوباره وارد حساب شود.',
  'crm.profile.action.expire-sessions.example': 'مثلاً مشتری گم شدن دستگاهی را گزارش کرده است.',
};

const en: I18nDictionary = {
  'crm.legal.formSections': 'Legal form sections',
  'crm.legal.registrationDetails': 'Company registration',
  'crm.legal.companyContact': 'Company contact and address',
  'crm.legal.representativeDetails': 'Representative details',
  'crm.legal.representativeAddress': 'Representative address details',
  'crm.legal.copyRepresentativeAddress': 'Use as the company address',
  'crm.legal.editedCount': '{count} edited',
  'crm.legal.noChanges': 'No fields changed yet.',
  'crm.legal.oneChangedField': 'One field changed.',
  'crm.legal.changedFields': '{count} fields changed.',
  'crm.legal.reviewChanges': 'Review changes',
  'crm.address.locationDetails': 'Province and city',
  'crm.address.postalDetails': 'Street address and postal code',
  'crm.address.fullExample': 'Include the street, building number, and unit.',
  'crm.address.reviewHelp': 'Check the highlighted changes before saving the address.',
  'crm.address.currentAddress': 'Current address',
  'crm.address.updatedAddress': 'Updated address',
  'crm.profile.edit.contactDetails': 'Display name and contact details',
  'crm.profile.edit.emptyValue': 'None on file',
  'crm.profile.edit.removeValue': 'Will be removed',
  'crm.profile.action.back': 'Back to profile',
  'crm.profile.action.account': 'Customer account',
  'crm.profile.action.openedProfile': 'Profile opened',
  'crm.profile.action.profileToArchive': 'Profile to archive',
  'crm.profile.action.activeSessionsAtLoad': 'Active sessions at last load',
  'crm.profile.action.reason': 'Reason for action',
  'crm.profile.action.reasonAuditHelp': 'This reason is recorded in the audit log.',
  'crm.profile.action.reasonTooLong': 'Shorten the reason to 1,000 characters or fewer.',
  'crm.profile.action.review': 'Review action',
  'crm.profile.action.archiveChecks': 'Confirm what archiving does',
  'crm.profile.action.archiveProgress': '{checked} of {total} checked',
  'crm.profile.action.archive.effect':
    'The customer will lose access to this profile. Open business records or ownership restrictions may prevent archiving.',
  'crm.profile.action.archive.example': 'For example, the customer asked to close this profile.',
  'crm.profile.action.force-password-change.effect':
    'Active sessions for this account will end across all its profiles. The customer must change their password at the next sign-in.',
  'crm.profile.action.force-password-change.example':
    'For example, the customer reported that their password was exposed.',
  'crm.profile.action.expire-sessions.effect':
    'Active sessions for this account will end across all its profiles. The customer will need to sign in again.',
  'crm.profile.action.expire-sessions.example': 'For example, the customer reported a lost device.',
};

export function tCrmForm(key: string, locale: Locale = 'fa'): string {
  return lookup(locale === 'fa' ? fa : en, key) ?? lookup(en, key) ?? tWorkspace(key, locale);
}
