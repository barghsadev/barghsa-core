import { lookup } from './lookup.js';
import { tWorkspace } from './workspace-crm.js';
import type { I18nDictionary, Locale } from './app.js';

const fa: I18nDictionary = {
  'crm.corrections.changeDetails': 'اطلاعات مورد اصلاح',
  'crm.corrections.attachments': 'مدارک پشتیبان',
  'crm.evidence.addFiles': 'افزودن مدارک',
  'crm.evidence.dropFiles': 'یا فایل‌ها را اینجا رها کنید.',
  'crm.evidence.fileLimit': 'در مجموع حداکثر پنج مدرک انتخاب کنید.',
  'crm.evidence.selectedFiles': 'مدارک انتخاب‌شده',
  'crm.evidence.removeFile': 'حذف مدرک {name}',
  'crm.evidence.checkFile': 'این فایل را بررسی کنید',
  'crm.corrections.reasonExample':
    'بنویسید چه چیزی باید اصلاح شود و مدرک چگونه مقدار جدید را تأیید می‌کند.',
  'crm.corrections.noteTooLong': 'توضیح را به {limit} نویسه یا کمتر کوتاه کنید.',
  'crm.corrections.onFile': 'مقدار ثبت‌شده',
  'crm.corrections.noCurrentValue': 'مقداری ثبت نشده است',
  'crm.corrections.sameValue': 'مقداری متفاوت با مقدار ثبت‌شده وارد کنید.',
  'crm.corrections.requestReview': 'تغییر پروفایل پس از تأیید بررسی‌کننده اعمال می‌شود.',
  'crm.corrections.reviewDecision': 'تصمیم بازبین',
  'crm.corrections.decision': 'تصمیم',
  'crm.corrections.caseDetails': 'جزئیات درخواست',
  'crm.corrections.caseReference': 'شناسه درخواست',
  'crm.corrections.reviewNote': 'یادداشت بررسی‌کننده',
  'crm.corrections.reviewUnavailable': 'در وضعیت فعلی یا با سطح دسترسی شما امکان ثبت تصمیم نیست.',
  'crm.corrections.decision.Under Review': 'شروع بررسی',
  'crm.corrections.decision.Approved': 'تأیید اصلاح',
  'crm.corrections.decision.Rejected': 'رد درخواست',
  'crm.corrections.decisionHelp.Under Review': 'درخواست را وارد مرحله بررسی کنید.',
  'crm.corrections.decisionHelp.Approved': 'مقدار درخواستی را در پروفایل ثبت کنید.',
  'crm.corrections.decisionHelp.Rejected': 'مقدار فعلی حفظ می‌شود.',
  'crm.corrections.optionalNote': 'یادداشت بازبین (اختیاری)',
  'crm.corrections.rejectionNote': 'دلیل رد درخواست',
  'crm.corrections.rejectionExample': 'مثلاً نام مندرج در مدرک با مقدار درخواستی متفاوت است.',
  'crm.corrections.noteExample': 'نتیجه بررسی مدارک و دلیل تصمیم را ثبت کنید.',
};

const en: I18nDictionary = {
  'crm.corrections.changeDetails': 'Requested identity change',
  'crm.corrections.attachments': 'Supporting evidence',
  'crm.evidence.addFiles': 'Add evidence files',
  'crm.evidence.dropFiles': 'Or drop files here.',
  'crm.evidence.fileLimit': 'Choose up to five evidence files in total.',
  'crm.evidence.selectedFiles': 'Selected evidence',
  'crm.evidence.removeFile': 'Remove evidence {name}',
  'crm.evidence.checkFile': 'Check this file',
  'crm.corrections.reasonExample':
    'Explain what needs correcting and how the evidence supports the new value.',
  'crm.corrections.noteTooLong': 'Shorten the explanation to {limit} characters or fewer.',
  'crm.corrections.onFile': 'Value on file',
  'crm.corrections.noCurrentValue': 'No value on file',
  'crm.corrections.sameValue': 'Enter a value different from the one on file.',
  'crm.corrections.requestReview':
    'A reviewer must approve the change before the profile is updated.',
  'crm.corrections.reviewDecision': 'Review decision',
  'crm.corrections.decision': 'Decision',
  'crm.corrections.caseDetails': 'Case details',
  'crm.corrections.caseReference': 'Case reference',
  'crm.corrections.reviewNote': 'Reviewer note',
  'crm.corrections.reviewUnavailable':
    'A decision is unavailable for this case status or your permissions.',
  'crm.corrections.decision.Under Review': 'Start review',
  'crm.corrections.decision.Approved': 'Approve correction',
  'crm.corrections.decision.Rejected': 'Reject request',
  'crm.corrections.decisionHelp.Under Review': 'Move the request to review.',
  'crm.corrections.decisionHelp.Approved': 'Save the requested value on the profile.',
  'crm.corrections.decisionHelp.Rejected': 'Keep the current value.',
  'crm.corrections.optionalNote': 'Reviewer note (optional)',
  'crm.corrections.rejectionNote': 'Reason for rejection',
  'crm.corrections.rejectionExample':
    'For example, the name on the evidence differs from the requested value.',
  'crm.corrections.noteExample': 'Record what the evidence shows and why you chose this decision.',
};

export function tCorrectionForm(key: string, locale: Locale = 'fa'): string {
  return lookup(locale === 'fa' ? fa : en, key) ?? lookup(en, key) ?? tWorkspace(key, locale);
}
