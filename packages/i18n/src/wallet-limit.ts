import { lookup } from './lookup.js';
const fa: Record<string, string> = {
  'admin.walletLimit.title': 'سقف شارژ آنلاین کیف پول',
  'admin.walletLimit.editTitle': 'ویرایش سقف شارژ',
  'admin.walletLimit.description':
    'سقف هر تراکنش شارژ آنلاین به ریال. مقدار صفر همه شارژهای آنلاین را مسدود می‌کند.',
  'admin.walletLimit.label': 'سقف هر تراکنش (ریال)',
  'admin.walletLimit.amountHelp': 'مبلغ را به ریال کامل، با یا بدون جداکنندهٔ هزارگان وارد کنید.',
  'admin.walletLimit.warning':
    'تغییر این سقف فقط روی شارژهای آنلاین بعدی اثر می‌گذارد. تراکنش‌های در جریان با سقف زمان ثبت خود ادامه می‌یابند.',
  'admin.walletLimit.save': 'ذخیره',
  'admin.walletLimit.review': 'بازبینی تغییر',
  'admin.walletLimit.saving': 'در حال ذخیره…',
  'admin.walletLimit.saved': 'ذخیره شد',
  'admin.walletLimit.blocked': 'همه شارژهای آنلاین مسدود خواهند شد.',
  'admin.walletLimit.blockedCurrent': 'شارژ آنلاین در حال حاضر مسدود است.',
  'admin.walletLimit.validationUnavailable':
    'بررسی ورودی در دسترس نیست. پیش از ذخیره دوباره تلاش کنید.',
  'admin.walletLimit.unverified':
    'مبلغ یا نسخه ذخیره‌شده قابل بررسی نیست. انصراف دهید و پیش از ذخیره دوباره، مقدار فعلی را بارگذاری کنید.',
  'admin.walletLimit.loading': 'در حال بارگذاری سقف شارژ آنلاین…',
  'admin.walletLimit.loadFailed': 'بارگذاری سقف شارژ آنلاین ناموفق بود',
  'admin.walletLimit.saveFailed': 'ذخیره سقف شارژ آنلاین ناموفق بود',
  'admin.walletLimit.invalid': 'سقف باید یک عدد صحیح بین ۰ و {max} باشد',
  'admin.walletLimit.reload': 'بارگذاری دوباره مقدار فعلی',
  'admin.walletLimit.current': 'سقف فعلی',
  'admin.walletLimit.proposed': 'سقف پیشنهادی',
  'admin.walletLimit.proposedEffect': 'این مبلغ سقف هر تراکنش جدید شارژ آنلاین است.',
  'admin.walletLimit.version': 'نسخه پیکربندی: {version}',
  'admin.walletLimit.recoveryTitle': 'بازیابی سقف پیشین شارژ',
  'admin.walletLimit.recoveryActivateConfirm':
    'سقف پیش‌نویس برای شارژهای آنلاین جدید فعال می‌شود. سقف تراکنش‌های در جریان حفظ می‌شود.',
  'admin.walletLimit.forbidden': 'دسترسی مدیریت سقف شارژ آنلاین در دسترس نیست.',
  'admin.walletLimit.refreshHistory': 'بارگیری دوباره سابقه',
  'admin.walletLimit.conflict':
    'سقف توسط ادمین دیگری به‌روز شده است. انصراف دهید، مقدار فعلی را دوباره بارگذاری کنید و پیش از ذخیره، تغییر خود را بررسی کنید.',
};
const en: Record<string, string> = {
  'admin.walletLimit.title': 'Online wallet top-up limit',
  'admin.walletLimit.editTitle': 'Edit top-up limit',
  'admin.walletLimit.description':
    'Per-transaction ceiling for online wallet top-ups, in IRR. A value of 0 blocks all online top-ups.',
  'admin.walletLimit.label': 'Per-transaction limit (IRR)',
  'admin.walletLimit.amountHelp': 'Enter whole rials, with or without thousands separators.',
  'admin.walletLimit.warning':
    'Changing this limit affects all future online top-ups. In-flight submissions keep the ceiling that was enforced when they were created.',
  'admin.walletLimit.save': 'Save',
  'admin.walletLimit.review': 'Review change',
  'admin.walletLimit.saving': 'Saving…',
  'admin.walletLimit.saved': 'Saved',
  'admin.walletLimit.blocked': 'All online top-ups will be blocked.',
  'admin.walletLimit.blockedCurrent': 'Online top-ups are currently blocked.',
  'admin.walletLimit.validationUnavailable': 'Validation is unavailable. Retry before saving.',
  'admin.walletLimit.unverified':
    'The saved amount or version could not be verified. Cancel and reload before saving again.',
  'admin.walletLimit.loading': 'Loading online top-up limit…',
  'admin.walletLimit.loadFailed': 'Failed to load the online top-up limit',
  'admin.walletLimit.saveFailed': 'Failed to save the online top-up limit',
  'admin.walletLimit.invalid': 'Limit must be an integer between 0 and {max}',
  'admin.walletLimit.reload': 'Reload current value',
  'admin.walletLimit.current': 'Current limit',
  'admin.walletLimit.proposed': 'Proposed limit',
  'admin.walletLimit.proposedEffect': 'This is the maximum for each new online top-up.',
  'admin.walletLimit.version': 'Config version: {version}',
  'admin.walletLimit.recoveryTitle': 'Restore a previous top-up limit',
  'admin.walletLimit.recoveryActivateConfirm':
    'The draft limit applies to new online top-ups. In-flight transactions keep their original limit.',
  'admin.walletLimit.forbidden': 'Access to manage the online top-up limit is unavailable.',
  'admin.walletLimit.refreshHistory': 'Reload history',
  'admin.walletLimit.conflict':
    'The limit was updated by another admin. Cancel, reload the current value and review your change before saving.',
};
export function tWalletLimit(key: string, locale: 'fa' | 'en'): string {
  return lookup(locale === 'fa' ? fa : en, key) ?? key;
}
