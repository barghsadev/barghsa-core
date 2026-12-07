import { tWorkspace as adminWorkspaceText } from './workspace-admin.js';
import { lookup } from './lookup.js';
import { t as workspaceText } from './workspace.js';
import type { I18nDictionary, Locale } from './app.js';

export const fa: I18nDictionary = {
  'electricity.priceForm.contractInvalid': 'شناسه معتبر قرارداد را وارد کنید.',
  'electricity.priceForm.contractHelp': 'شناسه کامل را از جزئیات قرارداد وارد کنید.',
  'electricity.priceForm.findContract': 'قرارداد برق را پیدا کنید',
  'electricity.priceForm.contractReference': 'شماره یا شناسه قرارداد برق',
  'electricity.priceForm.referenceHelp': 'شماره روی قرارداد یا شناسه کامل آن را وارد کنید.',
  'electricity.priceForm.referenceInvalid': 'شماره معتبر یا شناسه کامل قرارداد را وارد کنید.',
  'electricity.priceForm.contractNotFound': 'قرارداد برقی با این شماره پیدا نشد.',
  'electricity.priceForm.lookupFailed': 'جست‌وجوی قرارداد انجام نشد. دوباره تلاش کنید.',
  'electricity.priceForm.browseContracts': 'مشاهده قراردادهای برق',
  'electricity.priceForm.percentageInvalid':
    'درصد غیرصفر با حداکثر دو رقم اعشار وارد کنید. کاهش باید کمتر از ۱۰۰ درصد باشد.',
  'electricity.priceForm.dateInvalid': 'تاریخ و زمان معتبر را انتخاب کنید.',
  'electricity.priceForm.dateHelp': 'زمانی در آینده انتخاب کنید.',
  'electricity.priceForm.datePast': 'زمان اجرا گذشته است یا همین حالاست. زمان دیرتری انتخاب کنید.',
  'electricity.priceForm.reasonInvalid': 'دلیل باید بین ۱ تا ۱٬۰۰۰ نویسه باشد.',
  'electricity.priceForm.reasonHelp': 'بنویسید چه چیزی تغییر کرده و چرا.',
  'electricity.priceForm.basisInvalid': 'مبنای قراردادی باید بین ۱ تا ۲٬۰۰۰ نویسه باشد.',
  'electricity.priceForm.basisHelp': 'بند یا مبنای قراردادی این تغییر را بنویسید.',
  'electricity.priceForm.validationUnavailable': 'اعتبارسنجی در دسترس نیست. دوباره تلاش کنید.',
  'electricity.priceForm.uncertain':
    'نتیجه تأیید نشد. پیش از تغییر، همان اقدام قیمت ثبت‌شده را دوباره ارسال کنید.',
  'electricity.priceForm.retryCaptured': 'ارسال دوباره اقدام قیمت ثبت‌شده',
};
export const englishMessages = {
  'electricity.priceForm.contractInvalid': 'Enter a valid contract ID.',
  'electricity.priceForm.contractHelp': 'Enter the full ID from the contract details.',
  'electricity.priceForm.findContract': 'Find an electricity contract',
  'electricity.priceForm.contractReference': 'Electricity contract number or ID',
  'electricity.priceForm.referenceHelp': 'Enter the number shown on the contract or its full ID.',
  'electricity.priceForm.referenceInvalid': 'Enter a valid contract number or full ID.',
  'electricity.priceForm.contractNotFound': 'No electricity contract matches this number.',
  'electricity.priceForm.lookupFailed': 'Could not find the contract. Try again.',
  'electricity.priceForm.browseContracts': 'Browse electricity contracts',
  'electricity.priceForm.percentageInvalid':
    'Enter a nonzero percentage with at most two decimals. A decrease must be less than 100%.',
  'electricity.priceForm.dateInvalid': 'Choose a valid date and time.',
  'electricity.priceForm.dateHelp': 'Choose a future time.',
  'electricity.priceForm.datePast': 'The effective time must be later than now.',
  'electricity.priceForm.reasonInvalid': 'Enter a reason of 1 to 1,000 characters.',
  'electricity.priceForm.reasonHelp': 'Explain what changed and why.',
  'electricity.priceForm.basisInvalid': 'Enter a contractual basis of 1 to 2,000 characters.',
  'electricity.priceForm.basisHelp': 'State the contract clause or basis for this change.',
  'electricity.priceForm.validationUnavailable': 'Validation is unavailable. Try again.',
  'electricity.priceForm.uncertain':
    'The result could not be confirmed. Retry the captured price action before changing it.',
  'electricity.priceForm.retryCaptured': 'Retry captured price action',
} satisfies I18nDictionary;
export const en: I18nDictionary = englishMessages;
export function t(key: string, locale: Locale = 'fa'): string {
  return lookup(locale === 'fa' ? fa : en, key) ?? lookup(en, key) ?? workspaceText(key, locale);
}

export const adminFA: I18nDictionary = {
  'admin.electricityPrice.directory': 'تاریخچه تعدیل قیمت برق',
  'admin.electricityPrice.statusLabel': 'وضعیت',
  'admin.electricityPrice.history': 'زمان‌های ثبت',
  'admin.electricityPrice.proposedAt': 'انتشار',
  'admin.electricityPrice.finalizedAt': 'نهایی‌سازی',
  'admin.electricityPrice.cancelledAt': 'لغو',
  'admin.electricityPrice.terms': 'دلیل و مبنای قراردادی',
  'admin.electricityPrice.actions': 'عملیات',
  'admin.electricityPrice.viewCalculation': 'مشاهده محاسبه',
  'admin.electricityPrice.closeCalculation': 'بستن محاسبه',
  'admin.electricityPrice.calculationDescription':
    'محاسبه مالی ثبت‌شده، فاکتورهای مبنا و بازه‌های تحویل واجد شرایط را بررسی کنید.',
  'admin.electricityPrice.noInvoice': 'فاکتور تعدیل صادر نشده است.',
  'admin.electricityPrice.refundCredit': 'بازپرداخت بستانکاری از فاکتور پرداخت‌شده',
  'admin.electricityPrice.charge': 'افزایش هزینه',
  'admin.electricityPrice.credit': 'کاهش هزینه',
  'admin.electricityPrice.basisPrice': 'بهای مبنا',
  'admin.electricityPrice.source.original_invoice': 'صورتحساب اولیه',
  'admin.electricityPrice.source.quantity_increase': 'افزایش مقدار برق',
  'admin.electricityPrice.source.price_adjustment': 'تعدیل قیمت قبلی',
  'admin.electricityPrice.dateZone': 'منطقه زمانی حساب',
  'admin.electricityPrice.description':
    'قرارداد را برای بررسی تعدیل‌های قیمت یا ثبت پیشنهاد جدید باز کنید.',
  'admin.electricityPrice.contractId': 'شناسه قرارداد برق',
  'admin.electricityPrice.open': 'باز کردن قرارداد',
  'admin.electricityPrice.contractHistory': 'تعدیل‌های قیمت قرارداد',
  'admin.electricityPrice.backToLookup': 'بازگشت به جستجوی قرارداد',
  'admin.electricityPrice.backToHistory': 'بازگشت به تعدیل‌های قرارداد',
  'admin.electricityPrice.backToAdjustment': 'بازگشت به تعدیل',
  'admin.electricityPrice.decisionUnavailable':
    'این اقدام برای وضعیت فعلی تعدیل یا مجوزهای شما در دسترس نیست.',
  'admin.electricityPrice.recordUnavailable': 'این تعدیل قیمت در دسترس نیست.',
  'admin.electricityPrice.refresh': 'تازه‌سازی',
  'admin.electricityPrice.retry': 'تلاش دوباره',
  'admin.electricityPrice.listTitle': 'فهرست تعدیل قیمت برق',
  'admin.electricityPrice.empty': 'تعدیل قیمتی ثبت نشده است.',
  'admin.electricityPrice.loading': 'در حال دریافت قرارداد…',
  'admin.electricityPrice.load': 'دریافت قرارداد یا تغییرات قیمت ممکن نشد.',
  'admin.electricityPrice.save': 'ثبت پیشنهاد ممکن نشد. اطلاعات و تاریخ را بررسی کنید.',
  'admin.electricityPrice.reviewError': 'محاسبه و بررسی پیشنهاد ممکن نشد. اطلاعات را تازه کنید.',
  'admin.electricityPrice.reviewTitle': 'بررسی مالی تغییر قیمت برق',
  'admin.electricityPrice.decisionSummary': 'تغییر قیمت پیشنهادی',
  'admin.electricityPrice.reviewProposal': 'بررسی محاسبه پیشنهاد',
  'admin.electricityPrice.reviewLoading': 'در حال محاسبه قیمت و آماده‌سازی بررسی…',
  'admin.electricityPrice.publishConfirm':
    'مبالغ محاسبه‌شده را پیش از انتشار برای مشتری تأیید کنید.',
  'admin.electricityPrice.profileId': 'شناسه پروفایل',
  'admin.electricityPrice.originalInvoice': 'صورتحساب اولیه',
  'admin.electricityPrice.versionId': 'نسخه قرارداد',
  'admin.electricityPrice.termStarts': 'شروع دوره تحویل',
  'admin.electricityPrice.basisComponent': 'جزء مبنای قیمت',
  'admin.electricityPrice.forbidden': 'دسترسی لازم یا تأیید هویت دوباره وجود ندارد.',
  'admin.electricityPrice.termEnds': 'پایان دوره تحویل',
  'admin.electricityPrice.newProposal': 'پیشنهاد جدید',
  'admin.electricityPrice.percentage': 'درصد تغییر قیمت',
  'admin.electricityPrice.percentageHelp':
    'حداکثر دو رقم اعشار وارد کنید. مثلاً برای کاهش ۲٫۵ درصدی، عدد ‎-۲٫۵‎ را وارد کنید.',
  'admin.electricityPrice.effective': 'شروع اثرگذاری',
  'admin.electricityPrice.reason': 'دلیل',
  'admin.electricityPrice.basis': 'مبنای قراردادی',
  'admin.electricityPrice.publish': 'انتشار برای مشتری',
  'admin.electricityPrice.resolveProposal':
    'پیشنهاد باز را نهایی یا لغو کنید تا بتوانید پیشنهاد دیگری منتشر کنید.',
  'admin.electricityPrice.waitForIncrease': 'ابتدا درخواست افزایش مقدار برق را تعیین تکلیف کنید.',
  'admin.electricityPrice.notEligible':
    'این قرارداد در حال حاضر دوره آینده واجد شرایط برای تغییر قیمت ندارد.',
  'admin.electricityPrice.adjustment': 'تغییر قیمت',
  'admin.electricityPrice.status.proposed': 'منتشرشده',
  'admin.electricityPrice.status.finalized': 'نهایی‌شده',
  'admin.electricityPrice.status.cancelled': 'لغوشده',
  'admin.electricityPrice.oldFuture': 'بهای قبلی بخش آینده',
  'admin.electricityPrice.newFuture': 'بهای جدید بخش آینده',
  'admin.electricityPrice.amount': 'تغییر خالص',
  'admin.electricityPrice.invoice': 'فاکتور تعدیل',
  'admin.electricityPrice.finalize': 'نهایی‌سازی و صدور تعدیل',
  'admin.electricityPrice.finalizePermission': 'برای صدور تعدیل، مجوز قرارداد و فاکتور لازم است.',
  'admin.electricityPrice.finalizeConfirm':
    'جزئیات منتشرشده و مبلغ را بررسی کنید. این اقدام فاکتور افزایش یا بستانکاری صادر می‌کند.',
  'admin.electricityPrice.finalizeCharge':
    'با نهایی‌سازی، برای این افزایش فاکتور تعدیل صادر می‌شود.',
  'admin.electricityPrice.finalizeCredit':
    'با نهایی‌سازی، برای این کاهش فاکتور بستانکاری صادر می‌شود.',
  'admin.electricityPrice.cancel': 'لغو پیشنهاد',
  'admin.electricityPrice.cancelConfirm': 'پیشنهاد برای مشتری لغو می‌شود و فاکتوری صادر نمی‌شود.',
  'admin.electricityPrice.conflict':
    'قرارداد یا مبنای قیمت تغییر کرده است. اطلاعات را تازه‌سازی کنید.',
};
export const adminEN: I18nDictionary = {
  'admin.electricityPrice.directory': 'Electricity price adjustment history',
  'admin.electricityPrice.statusLabel': 'Status',
  'admin.electricityPrice.history': 'Recorded dates',
  'admin.electricityPrice.proposedAt': 'Published',
  'admin.electricityPrice.finalizedAt': 'Finalized',
  'admin.electricityPrice.cancelledAt': 'Cancelled',
  'admin.electricityPrice.terms': 'Reason and contractual basis',
  'admin.electricityPrice.actions': 'Actions',
  'admin.electricityPrice.viewCalculation': 'View calculation',
  'admin.electricityPrice.closeCalculation': 'Close calculation',
  'admin.electricityPrice.calculationDescription':
    'Review the saved financial calculation, source invoices and eligible delivery periods.',
  'admin.electricityPrice.noInvoice': 'No adjustment invoice has been issued.',
  'admin.electricityPrice.refundCredit': 'Refund credit from the paid invoice',
  'admin.electricityPrice.charge': 'Cost increase',
  'admin.electricityPrice.credit': 'Cost decrease',
  'admin.electricityPrice.basisPrice': 'Price basis',
  'admin.electricityPrice.source.original_invoice': 'Initial invoice',
  'admin.electricityPrice.source.quantity_increase': 'Quantity increase',
  'admin.electricityPrice.source.price_adjustment': 'Earlier price adjustment',
  'admin.electricityPrice.dateZone': 'Account timezone',
  'admin.electricityPrice.description':
    'Open a contract to review price adjustments or start a proposal.',
  'admin.electricityPrice.contractId': 'Electricity contract ID',
  'admin.electricityPrice.open': 'Open contract',
  'admin.electricityPrice.contractHistory': 'Contract price adjustments',
  'admin.electricityPrice.backToLookup': 'Back to contract lookup',
  'admin.electricityPrice.backToHistory': 'Back to contract adjustments',
  'admin.electricityPrice.backToAdjustment': 'Back to price adjustment',
  'admin.electricityPrice.decisionUnavailable':
    'This action is unavailable for the current adjustment status or your permissions.',
  'admin.electricityPrice.recordUnavailable': 'This price adjustment is unavailable.',
  'admin.electricityPrice.refresh': 'Refresh',
  'admin.electricityPrice.retry': 'Try again',
  'admin.electricityPrice.listTitle': 'Electricity price adjustment list',
  'admin.electricityPrice.empty': 'No price adjustments have been recorded.',
  'admin.electricityPrice.loading': 'Loading contract…',
  'admin.electricityPrice.load': 'Could not load this contract or its price history.',
  'admin.electricityPrice.save': 'Could not publish the proposal. Check the details and date.',
  'admin.electricityPrice.reviewError':
    'Could not price or review this proposal. Refresh and retry.',
  'admin.electricityPrice.reviewTitle': 'Electricity price financial review',
  'admin.electricityPrice.decisionSummary': 'Proposed price change',
  'admin.electricityPrice.reviewProposal': 'Review calculated proposal',
  'admin.electricityPrice.reviewLoading': 'Calculating the price for review…',
  'admin.electricityPrice.publishConfirm':
    'Confirm the calculated amounts before publishing them to the customer.',
  'admin.electricityPrice.profileId': 'Profile reference',
  'admin.electricityPrice.originalInvoice': 'Initial invoice',
  'admin.electricityPrice.versionId': 'Contract version',
  'admin.electricityPrice.termStarts': 'Delivery period starts',
  'admin.electricityPrice.basisComponent': 'Price basis component',
  'admin.electricityPrice.forbidden':
    'Required permission or recent identity verification is missing.',
  'admin.electricityPrice.termEnds': 'Delivery period ends',
  'admin.electricityPrice.newProposal': 'New proposal',
  'admin.electricityPrice.percentage': 'Price change percentage',
  'admin.electricityPrice.percentageHelp':
    'Use up to two decimal places. Enter -2.5 for a 2.5% decrease.',
  'admin.electricityPrice.effective': 'Effective from',
  'admin.electricityPrice.reason': 'Reason',
  'admin.electricityPrice.basis': 'Contractual basis',
  'admin.electricityPrice.publish': 'Publish for customer',
  'admin.electricityPrice.resolveProposal':
    'Finalize or cancel the open proposal before publishing another.',
  'admin.electricityPrice.waitForIncrease': 'Resolve the open electricity quantity increase first.',
  'admin.electricityPrice.notEligible':
    'This contract has no eligible future delivery period for a price change.',
  'admin.electricityPrice.adjustment': 'Price change',
  'admin.electricityPrice.status.proposed': 'Published',
  'admin.electricityPrice.status.finalized': 'Finalized',
  'admin.electricityPrice.status.cancelled': 'Cancelled',
  'admin.electricityPrice.oldFuture': 'Previous future-period price',
  'admin.electricityPrice.newFuture': 'New future-period price',
  'admin.electricityPrice.amount': 'Net change',
  'admin.electricityPrice.invoice': 'Adjustment invoice',
  'admin.electricityPrice.finalize': 'Finalize and issue adjustment',
  'admin.electricityPrice.finalizePermission':
    'Finalization requires contract and invoice permissions.',
  'admin.electricityPrice.finalizeConfirm':
    'Check the disclosed terms and amount. This issues a charge invoice or credit note.',
  'admin.electricityPrice.finalizeCharge':
    'Finalizing issues an adjustment invoice for this increase.',
  'admin.electricityPrice.finalizeCredit': 'Finalizing issues a credit note for this decrease.',
  'admin.electricityPrice.cancel': 'Cancel proposal',
  'admin.electricityPrice.cancelConfirm':
    'The customer will see the cancelled proposal. No invoice will be issued.',
  'admin.electricityPrice.conflict':
    'The contract or price basis changed. Refresh and review it again.',
};
export function adminText(key: string, locale: Locale = 'fa'): string {
  return (
    lookup(locale === 'fa' ? adminFA : adminEN, key) ??
    lookup(adminEN, key) ??
    adminWorkspaceText(key, locale)
  );
}

const editorMessages = {
  fa: {
    changeDetails: 'مقدار و زمان تغییر قیمت',
    priceIncrease: 'افزایش قیمت',
    priceDecrease: 'کاهش قیمت',
    customerDisclosure: 'پس از انتشار، مشتری هر دو مورد را می‌بیند.',
    proposalBasisChanged: 'اطلاعات قرارداد در زمان ویرایش تغییر کرد',
    proposalBasisChangedHelp:
      'پیش‌نویس شما حفظ شده است. پیش از بررسی پیشنهاد، زمان اجرا و بند قرارداد را دوباره بررسی کنید.',
    previousDeliveryEnd: 'پایان قبلی تحویل',
    currentDeliveryEnd: 'پایان فعلی تحویل',
    openContractTab: 'باز کردن قرارداد در زبانهٔ جدید',
    proposedCharge: 'مبلغ افزایش پیشنهادی',
    proposedCredit: 'بستانکاری پیشنهادی',
    calculationDetails: 'جزئیات محاسبه و صورتحساب‌های مبنا',
    confirmDecision: 'تأیید تصمیم',
    reasonLabel: 'دلیل تغییر قیمت',
    reasonExample: 'مثلاً «تعرفه جدید تأمین برق از دوره تحویل بعد اعمال می‌شود.»',
    basisExample: 'مثلاً «ماده ۴ قرارداد اجازه تعدیل قیمت را برای تحویل‌های آینده می‌دهد.»',
  },
  en: {
    changeDetails: 'Price change and timing',
    priceIncrease: 'Price increase',
    priceDecrease: 'Price decrease',
    customerDisclosure: 'The customer can see both fields after you publish.',
    proposalBasisChanged: 'The contract changed while you were editing',
    proposalBasisChangedHelp:
      'Your draft is still here. Check the effective date and the contract clause before reviewing the proposal.',
    previousDeliveryEnd: 'Previous delivery end',
    currentDeliveryEnd: 'Current delivery end',
    openContractTab: 'Open contract in a new tab',
    proposedCharge: 'Proposed additional charge',
    proposedCredit: 'Proposed credit',
    calculationDetails: 'Calculation and source invoices',
    confirmDecision: 'Confirm your decision',
    reasonLabel: 'Reason for the price change',
    reasonExample:
      'For example, “A new electricity supply tariff applies from the next delivery period.”',
    basisExample:
      'For example, “Section 4 of the contract allows price changes for future deliveries.”',
  },
} as const;

export function editorText(key: keyof typeof editorMessages.en, locale: Locale) {
  return editorMessages[locale][key];
}
