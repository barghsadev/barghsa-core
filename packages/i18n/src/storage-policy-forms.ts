const en = {
  storageNavigation: 'Storage settings',
  connection: 'Connection',
  connectionHelp: 'Use the region and bucket from your storage provider.',
  example: 'Example',
  endpointFormat: 'Use an HTTP or HTTPS origin without a path.',
  endpointOverrides: 'Endpoint overrides',
  privateEndpointHelp: 'Used by the application server.',
  publicEndpointHelp: 'Used for signed links opened in the browser.',
  pathStyleHelp: 'Puts the bucket name in the URL path. Enable this if your provider requires it.',
  savedCleanupHours: 'Saved age · {hours} hours',
  connectionSettings: 'Edit connection settings',
  credentials: 'Credentials',
  accessKeyEnding: 'Ending in {suffix}',
  credentialStatus: 'Secret access key',
  credentialConfigured: 'Stored',
  credentialMissing: 'Missing',
  removeCredentials: 'Remove saved storage keys',
  clearingSecret: 'Both the access key and secret key will be removed when you confirm the save.',
  lastConnectionCheck: 'Last connection check',
  checkedSavedConnection: 'Saved settings',
  checkedProposedConnection: 'Proposed settings',
  checkUnconfirmed:
    'The connection check could not be confirmed. Run another check to verify connectivity.',
  endpoint: 'Use an HTTP(S) origin without credentials, a path or query.',
  region: 'Enter a region of 1–128 characters.',
  bucket: 'Enter a bucket name of 1–255 characters.',
  accessKeyId: 'Use an access key of at most 256 characters with a matching secret, or clear both.',
  secretAccessKey:
    'Use a matching secret of at most 4,096 characters. Re-enter it when changing the storage location.',
  forcePathStyle: 'Choose the storage path style.',
  privateEndpointUrl: 'Use an HTTP(S) origin without credentials, a path or query.',
  publicEndpointUrl: 'Use an HTTP(S) origin without credentials, a path or query.',
  clearSecret: 'Choose whether to clear the saved secret.',
  hours: 'Enter a whole number of hours from 1 to 168.',
  cleanupLoading: 'Loading the incomplete upload cleanup policy…',
  cleanupLoadError: 'The incomplete upload cleanup policy could not be loaded.',
  cleanupInvalidPolicy:
    'Cleanup is paused because the saved age is invalid. Enter and save a valid age to resume cleanup.',
  extensions: 'Select at least one deployment-permitted format.',
  size: 'Enter a size within the deployment limit that equals a whole number of bytes.',
  sizeUnit: 'Size unit',
  sizeUnitBytes: 'Bytes',
  sizeUnitBlocked: 'Correct or clear the size to change units.',
  sizeExact: 'Exact limit · {count} bytes',
  sizeUseCeiling: 'Use deployment maximum',
  unavailable: 'Validation could not load. Your entries are preserved; try again.',
  invalid: 'Check the highlighted fields. Your entries are preserved.',
  changed: 'The saved settings changed. Your entries are preserved; reset before continuing.',
  unverified: 'The saved result could not be verified. Reload and reset before continuing.',
  reset: 'Reset to saved settings',
};
const fa: Record<keyof typeof en, string> = {
  storageNavigation: 'تنظیمات ذخیره‌سازی',
  connection: 'اتصال',
  connectionHelp: 'منطقه و نام مخزن را از ارائه‌دهنده ذخیره‌سازی بگیرید.',
  example: 'نمونه',
  endpointFormat: 'نشانی مبدأ را با HTTP یا HTTPS و بدون مسیر وارد کنید.',
  endpointOverrides: 'نشانی‌های جایگزین',
  privateEndpointHelp: 'سرور برنامه از این نشانی استفاده می‌کند.',
  publicEndpointHelp: 'پیوندهای امضاشده در مرورگر از این نشانی استفاده می‌کنند.',
  pathStyleHelp:
    'نام مخزن را در مسیر نشانی قرار می‌دهد. اگر ارائه‌دهنده به آن نیاز دارد، فعال کنید.',
  savedCleanupHours: 'مدت ذخیره‌شده · {hours} ساعت',
  connectionSettings: 'ویرایش تنظیمات اتصال',
  credentials: 'اطلاعات ورود',
  accessKeyEnding: 'پایان کلید: {suffix}',
  credentialStatus: 'کلید محرمانه دسترسی',
  credentialConfigured: 'ذخیره‌شده',
  credentialMissing: 'ثبت نشده',
  removeCredentials: 'حذف کلیدهای ذخیره‌شده',
  clearingSecret: 'پس از تأیید ذخیره، کلید دسترسی و کلید محرمانه هر دو حذف می‌شوند.',
  lastConnectionCheck: 'آخرین آزمون اتصال',
  checkedSavedConnection: 'تنظیمات ذخیره‌شده',
  checkedProposedConnection: 'تنظیمات پیشنهادی',
  checkUnconfirmed: 'نتیجه آزمون اتصال تأیید نشد. برای بررسی اتصال، آزمون را دوباره اجرا کنید.',
  endpoint: 'مبدأ HTTP یا HTTPS را بدون اطلاعات ورود، مسیر یا پارامتر وارد کنید.',
  region: 'منطقه را با ۱ تا ۱۲۸ نویسه وارد کنید.',
  bucket: 'نام باکت را با ۱ تا ۲۵۵ نویسه وارد کنید.',
  accessKeyId:
    'کلید دسترسی حداکثر ۲۵۶ نویسه و کلید محرمانه متناظر را وارد کنید، یا هر دو را پاک کنید.',
  secretAccessKey:
    'کلید محرمانه متناظر با حداکثر ۴۰۹۶ نویسه وارد کنید. هنگام تغییر محل ذخیره‌سازی آن را دوباره وارد کنید.',
  forcePathStyle: 'سبک مسیر ذخیره‌سازی را انتخاب کنید.',
  privateEndpointUrl: 'مبدأ HTTP یا HTTPS را بدون اطلاعات ورود، مسیر یا پارامتر وارد کنید.',
  publicEndpointUrl: 'مبدأ HTTP یا HTTPS را بدون اطلاعات ورود، مسیر یا پارامتر وارد کنید.',
  clearSecret: 'وضعیت پاک کردن کلید محرمانه ذخیره‌شده را انتخاب کنید.',
  hours: 'تعداد ساعت را به‌صورت عدد صحیح بین ۱ تا ۱۶۸ وارد کنید.',
  cleanupLoading: 'در حال دریافت سیاست پاک‌سازی بارگذاری‌های ناتمام…',
  cleanupLoadError: 'دریافت سیاست پاک‌سازی بارگذاری‌های ناتمام انجام نشد.',
  cleanupInvalidPolicy:
    'پاک‌سازی متوقف شده است چون مدت ذخیره‌شده نامعتبر است. برای ادامه، مدت معتبری وارد و ذخیره کنید.',
  extensions: 'حداقل یک قالب مجاز در استقرار را انتخاب کنید.',
  size: 'اندازه‌ای در محدوده استقرار و معادل تعداد صحیح بایت وارد کنید.',
  sizeUnit: 'واحد اندازه',
  sizeUnitBytes: 'بایت',
  sizeUnitBlocked: 'برای تغییر واحد، مقدار را اصلاح یا پاک کنید.',
  sizeExact: 'حد دقیق · {count} بایت',
  sizeUseCeiling: 'استفاده از سقف استقرار',
  unavailable: 'اعتبارسنجی بارگذاری نشد. ورودی‌های شما حفظ شده است؛ دوباره تلاش کنید.',
  invalid: 'فیلدهای مشخص‌شده را بررسی کنید. ورودی‌های شما حفظ شده است.',
  changed:
    'تنظیمات ذخیره‌شده تغییر کرده است. ورودی‌های شما حفظ شده است؛ پیش از ادامه بازنشانی کنید.',
  unverified: 'نتیجه ذخیره تأیید نشد. برای ادامه بازخوانی و بازنشانی کنید.',
  reset: 'بازنشانی به تنظیمات ذخیره‌شده',
};
export const storagePolicyFormText = (key: keyof typeof en, locale: 'fa' | 'en') =>
  (locale === 'fa' ? fa : en)[key];

const recoveryEn = {
  recoveryTitle: 'Restore storage settings',
  recoveryLoading: 'Loading previous storage versions…',
  recoveryReadError: 'Storage recovery history could not be loaded.',
  recoveryEmpty: 'No earlier storage settings are available to restore.',
  recoveryRevision: 'Version {version}',
  recoveryDraft: 'Recovery draft from version {version}',
  recoveryStage: 'Review version {version}',
  recoveryStageConfirm:
    'Prepare a draft of these connection settings. Live storage and credentials stay as they are.',
  recoveryActivate: 'Activate recovery draft',
  recoveryActivateConfirm:
    'Test the connection with the current credentials and activate these settings as a new version.',
  recoveryConflict: 'The active version or draft changed. Reload the recovery history.',
  recoveryLatest: 'Newer versions',
  recoveryOlder: 'Older versions',
  recoveryEndpoint: 'This revision uses an endpoint that is no longer approved.',
  recoveryReentry:
    'To change these locations, enter the settings and re-enter the secret in the storage form. Existing objects can prevent a location change.',
  recoveryLocationInUse: 'Existing storage objects prevent a location change.',
  recoveryOn: 'On',
  recoveryOff: 'Off',
};
const recoveryFa: Record<keyof typeof recoveryEn, string> = {
  recoveryTitle: 'بازیابی تنظیمات ذخیره‌سازی',
  recoveryLoading: 'در حال دریافت نسخه‌های پیشین ذخیره‌سازی…',
  recoveryReadError: 'دریافت سابقهٔ بازیابی ذخیره‌سازی انجام نشد.',
  recoveryEmpty: 'تنظیمات پیشینی برای بازیابی در دسترس نیست.',
  recoveryRevision: 'نسخهٔ {version}',
  recoveryDraft: 'پیش‌نویس بازیابی نسخهٔ {version}',
  recoveryStage: 'بررسی نسخهٔ {version}',
  recoveryStageConfirm:
    'از این تنظیمات اتصال پیش‌نویس بسازید. تنظیمات فعال و اطلاعات ورود فعلاً برقرار می‌مانند.',
  recoveryActivate: 'فعال‌سازی پیش‌نویس بازیابی',
  recoveryActivateConfirm:
    'اتصال با اطلاعات ورود فعلی آزموده می‌شود و این تنظیمات به‌عنوان نسخهٔ جدید فعال می‌شوند.',
  recoveryConflict: 'نسخهٔ فعال یا پیش‌نویس تغییر کرده است. سابقه را دوباره دریافت کنید.',
  recoveryLatest: 'نسخه‌های جدیدتر',
  recoveryOlder: 'نسخه‌های قدیمی‌تر',
  recoveryEndpoint: 'مبدأ اتصال این نسخه دیگر مجاز نیست.',
  recoveryReentry:
    'برای تغییر این محل‌ها، تنظیمات و کلید محرمانه را در فرم ذخیره‌سازی دوباره وارد کنید. وجود فایل می‌تواند مانع تغییر محل شود.',
  recoveryLocationInUse: 'وجود فایل‌های ذخیره‌شده مانع تغییر محل می‌شود.',
  recoveryOn: 'روشن',
  recoveryOff: 'خاموش',
};
const cleanupRecoveryEn = {
  recoveryTitle: 'Restore multipart cleanup policy',
  recoveryLoading: 'Loading previous cleanup policies…',
  recoveryReadError: 'Cleanup policy history could not be loaded.',
  recoveryEmpty: 'No earlier cleanup policies are available to restore.',
  recoveryStageConfirm: 'Prepare a recovery draft to review this cleanup age.',
  recoveryActivateConfirm: 'Activate the reviewed cleanup age as a new policy version.',
};
const cleanupRecoveryFa: Record<keyof typeof cleanupRecoveryEn, string> = {
  recoveryTitle: 'بازیابی سیاست پاک‌سازی بارگذاری‌های ناتمام',
  recoveryLoading: 'در حال دریافت سیاست‌های پیشین پاک‌سازی…',
  recoveryReadError: 'دریافت سابقهٔ سیاست پاک‌سازی انجام نشد.',
  recoveryEmpty: 'سیاست پیشینی برای بازیابی در دسترس نیست.',
  recoveryStageConfirm: 'برای بررسی این مدت پاک‌سازی، پیش‌نویس بازیابی بسازید.',
  recoveryActivateConfirm: 'مدت بررسی‌شده را به‌عنوان نسخهٔ جدید سیاست پاک‌سازی فعال کنید.',
};

export function storageRecoveryText(
  key: string,
  locale: 'fa' | 'en',
  owner: 'config' | 'cleanup' = 'config'
): string | undefined {
  if (owner === 'cleanup' && Object.hasOwn(cleanupRecoveryEn, key))
    return (locale === 'fa' ? cleanupRecoveryFa : cleanupRecoveryEn)[
      key as keyof typeof cleanupRecoveryEn
    ];
  if (!Object.hasOwn(recoveryEn, key)) return undefined;
  return (locale === 'fa' ? recoveryFa : recoveryEn)[key as keyof typeof recoveryEn];
}
