import { lookup } from './lookup.js';
import { tSaving } from './saving.js';

const en: Record<string, string> = {
  draftLoadError: 'Your saved order could not be loaded. Try again to continue safely.',
  draftSaveError: 'Your progress could not be saved. Your entries are still here; try again.',
  orderTitle: 'Order a power-saving plan',
  orderSubmitted: 'Saving order submitted.',
  stepPackage: 'Plan and equipment',
  stepInstallation: 'Bill and installation site',
  choosePlan: 'Choose a plan',
  planAvailability: 'Plan availability',
  checkPlanAvailability: 'Check availability',
  availabilitySupport: 'Contact support',
  savedPlanUnavailable: 'Your saved plan is unavailable. Choose another plan to keep going.',
  draftPlanHeading: 'Your saved draft is open',
  draftPlanSuggestion: 'You opened {plan}. Confirm the equipment again if you switch plans.',
  switchPlan: 'Switch plan',
  confirmHardware: 'I confirm this equipment choice',
  compatibleHardware: 'Compatible equipment',
  singleHardware: 'This is the only device you can select for this plan.',
  savedHardwareUnavailable: 'Your saved device is unavailable. Choose another device to continue.',
  billIdentifierHint: 'Enter or paste the 6–13 digits from your bill.',
  verifyBill: 'Verify bill (optional)',
  invalidBill: 'Enter 6–13 digits.',
  duplicateOrder: 'An active order already exists for this bill and plan.',
  openExisting: 'Open existing order',
  duplicateSupport:
    'An active order exists for this bill and plan. Contact support if you need help.',
  duplicateAllowedNotice:
    'An active order exists for this bill and plan. You may continue with a separate order or contact support.',
  acknowledgeDuplicate: 'I understand this creates another order for the same bill and plan.',
  duplicateCheckError: 'Could not check for an existing order. Retry to continue.',
  duplicateChecking: 'Checking for existing orders…',
  verifyingBill: 'Checking…',
  chooseAddress: 'Choose an installation address',
  intakeLoadError: 'Your profile or saving plans could not be loaded.',
  addressLoadError: 'Your installation addresses could not be loaded.',
  noSavedAddresses: 'You have no saved addresses yet.',
  newInstallationAddress: 'New installation address',
  addressUnconfirmed:
    'The address may have been saved. Retry the original address before continuing.',
  retryAddress: 'Retry the original address',
  acceptAgreement: 'I accept this agreement',
  giftOptional: 'Gift code (optional)',
  orderError: 'The order could not be submitted. Review the details and retry.',
};

const fa: Record<string, string> = {
  draftLoadError: 'پیش‌نویس سفارش بارگذاری نشد. برای ادامه دوباره تلاش کنید.',
  draftSaveError: 'پیشرفت فرم ذخیره نشد. اطلاعات واردشده باقی مانده است؛ دوباره تلاش کنید.',
  orderTitle: 'سفارش طرح صرفه‌جویی برق',
  orderSubmitted: 'سفارش صرفه‌جویی ثبت شد.',
  stepPackage: 'طرح و تجهیزات',
  stepInstallation: 'قبض و محل نصب',
  choosePlan: 'طرح را انتخاب کنید',
  planAvailability: 'وضعیت طرح‌ها',
  checkPlanAvailability: 'بررسی دوباره',
  availabilitySupport: 'تماس با پشتیبانی',
  savedPlanUnavailable: 'طرح ذخیره‌شده در دسترس نیست. برای ادامه طرح دیگری انتخاب کنید.',
  draftPlanHeading: 'پیش‌نویس ذخیره‌شده باز است',
  draftPlanSuggestion:
    'شما «{plan}» را باز کردید. اگر طرح را تغییر دهید، دستگاه را دوباره تأیید کنید.',
  switchPlan: 'تغییر طرح',
  confirmHardware: 'انتخاب این دستگاه را تأیید می‌کنم',
  compatibleHardware: 'تجهیزات سازگار',
  singleHardware: 'برای این طرح فقط می‌توانید این دستگاه را انتخاب کنید.',
  savedHardwareUnavailable: 'دستگاه ذخیره‌شده در دسترس نیست. برای ادامه دستگاه دیگری انتخاب کنید.',
  billIdentifierHint: 'شناسه ۶ تا ۱۳ رقمی قبض را وارد یا جای‌گذاری کنید.',
  verifyBill: 'بررسی شناسه (اختیاری)',
  invalidBill: '۶ تا ۱۳ رقم وارد کنید.',
  duplicateOrder: 'برای این شناسه قبض و طرح، سفارش فعالی وجود دارد.',
  openExisting: 'مشاهده سفارش موجود',
  duplicateSupport:
    'برای این شناسه قبض و طرح، سفارش فعالی وجود دارد. در صورت نیاز با پشتیبانی تماس بگیرید.',
  duplicateAllowedNotice:
    'برای این شناسه قبض و طرح، سفارش فعالی وجود دارد. می‌توانید سفارش جداگانه‌ای ثبت کنید یا با پشتیبانی تماس بگیرید.',
  acknowledgeDuplicate: 'می‌دانم که سفارش دیگری برای همین شناسه قبض و طرح ثبت می‌شود.',
  duplicateCheckError: 'بررسی سفارش موجود انجام نشد. برای ادامه دوباره تلاش کنید.',
  duplicateChecking: 'در حال بررسی سفارش‌های موجود…',
  verifyingBill: 'در حال بررسی…',
  chooseAddress: 'نشانی نصب را انتخاب کنید',
  intakeLoadError: 'بارگذاری نمایه یا طرح‌های صرفه‌جویی انجام نشد.',
  addressLoadError: 'بارگذاری نشانی‌های محل نصب انجام نشد.',
  noSavedAddresses: 'هنوز نشانی ذخیره‌شده‌ای ندارید.',
  newInstallationAddress: 'نشانی جدید محل نصب',
  addressUnconfirmed:
    'ممکن است نشانی ذخیره شده باشد. پیش از ادامه، ذخیره همان نشانی را دوباره بررسی کنید.',
  retryAddress: 'تلاش دوباره برای همان نشانی',
  acceptAgreement: 'این توافق‌نامه را می‌پذیرم',
  giftOptional: 'کد هدیه (اختیاری)',
  orderError: 'ثبت سفارش انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.',
};

export function tSavingIntake(key: string, locale: 'fa' | 'en') {
  return lookup(locale === 'fa' ? fa : en, key) ?? tSaving(key, locale);
}
