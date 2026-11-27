const companyUploadEn = {
  title: 'Document Upload',
  formats: 'PDF up to 10 MB · JPG, PNG or WebP up to 20 MB per file.',
  max: 'Attach up to {limit} files.',
  count: 'Attached files ({count}/{limit})',
  capacity: 'You can attach up to {limit} files. Remove or dismiss a file to make room.',
  failed: 'Some files could not be attached',
  retry: 'Retry',
  dismiss: 'Dismiss {name}',
  type: 'Choose a PDF, JPG, PNG or WebP file.',
  size: 'This file exceeds the size limit for its format.',
  empty: 'This file is empty.',
};

const companyUploadFa: typeof companyUploadEn = {
  title: 'بارگذاری مدارک',
  formats: 'هر فایل PDF تا ۱۰ مگابایت و هر تصویر JPG، PNG یا WebP تا ۲۰ مگابایت.',
  max: 'حداکثر {limit} فایل پیوست کنید.',
  count: 'فایل‌های پیوست‌شده ({count} از {limit})',
  capacity: 'حداکثر {limit} فایل می‌توانید پیوست کنید. برای افزودن، یک فایل را حذف یا رد کنید.',
  failed: 'برخی فایل‌ها پیوست نشدند',
  retry: 'تلاش دوباره',
  dismiss: 'رد کردن {name}',
  type: 'فایل PDF، JPG، PNG یا WebP انتخاب کنید.',
  size: 'حجم فایل بیش از حد مجاز این قالب است.',
  empty: 'این فایل خالی است.',
};

export function companyUploadText(key: keyof typeof companyUploadEn, locale: 'fa' | 'en') {
  return (locale === 'fa' ? companyUploadFa : companyUploadEn)[key];
}
