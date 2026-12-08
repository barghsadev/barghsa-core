const fa: Record<string, string> = {
  'admin.manualInvoice.profileInvalid': 'پروفایل مشتری را انتخاب کنید.',
  'admin.manualInvoice.reasonInvalid': 'شرحی بین ۱ تا ۱٬۰۰۰ نویسه وارد کنید.',
  'admin.manualInvoice.amountInvalid':
    'مبلغ را به ریال و به‌صورت عدد صحیح مثبت در محدوده مجاز وارد کنید.',
  'admin.manualInvoice.linesInvalid':
    'بین ۱ تا ۱۰۰ ردیف معتبر با جمع مثبت و در محدوده مبلغ مجاز ریال وارد کنید.',
  'admin.manualInvoice.descriptionInvalid': 'شرحی بین ۱ تا ۱٬۰۰۰ نویسه وارد کنید.',
  'admin.manualInvoice.descriptionTooLong': 'شرح ردیف را به حداکثر ۱٬۰۰۰ نویسه کوتاه کنید.',
  'admin.manualInvoice.quantityInvalid': 'تعداد صحیحی بین ۱ تا ۲٬۱۴۷٬۴۸۳٬۶۴۷ وارد کنید.',
  'admin.manualInvoice.priceInvalid':
    'قیمت واحد را به ریال و به‌صورت عدد صحیح نامنفی در محدوده مجاز وارد کنید.',
  'admin.manualInvoice.vatInvalid': 'مالیات را بین ۰ تا ۱۰۰ درصد با حداکثر دو رقم اعشار وارد کنید.',
  'admin.manualInvoice.validationUnavailable':
    'اعتبارسنجی فرم بارگذاری نشد. پیش از تلاش دوباره صفحه را تازه‌سازی کنید.',
  'admin.manualInvoice.reviewFailed':
    'بررسی مالی بارگذاری نشد. پیش‌نویس شما حفظ شده است؛ دوباره تلاش کنید.',
  'admin.manualInvoice.title': 'صدور فاکتور دستی',
  'admin.manualInvoice.description':
    'مشتری و ردیف‌های فاکتور را انتخاب کنید و مبلغ نهایی را پیش از صدور بررسی کنید.',
  'admin.manualInvoice.new': 'فاکتور دستی جدید',
  'admin.manualInvoice.billTo': 'دریافت‌کننده فاکتور',
  'admin.manualInvoice.loading': 'در حال دریافت…',
  'admin.manualInvoice.profile': 'پروفایل مشتری',
  'admin.manualInvoice.chooseProfile': 'انتخاب مشتری',
  'admin.manualInvoice.findProfile': 'جست‌وجو با نام یا شناسه مشتری',
  'admin.manualInvoice.retryLookup': 'دریافت دوباره مشتریان',
  'admin.manualInvoice.untitled': 'پروفایل بدون نام',
  'admin.manualInvoice.noProfiles': 'مشتری فعالی مطابق جست‌وجو پیدا نشد.',
  'admin.manualInvoice.recipientRetained': 'گیرنده فعلی فاکتور',
  'admin.manualInvoice.moreProfiles': 'مشتریان بیشتر',
  'admin.manualInvoice.lookup': 'دریافت مشتریان انجام نشد. دوباره جست‌وجو کنید.',
  'admin.manualInvoice.denied': 'برای صدور فاکتور باید وارد حساب دارای دسترسی مالی شوید.',
  'admin.manualInvoice.line': 'ردیف',
  'admin.manualInvoice.lineDescription': 'شرح ردیف',
  'admin.manualInvoice.lines': 'ردیف‌های فاکتور',
  'admin.manualInvoice.linesHelp':
    'برای هر خدمت یا کالا یک ردیف وارد کنید. قیمت ریالی را با یا بدون جداکننده هزارگان وارد کنید. برای ردیف بدون مالیات، نرخ را صفر بگذارید.',
  'admin.manualInvoice.lineDescriptionHelp':
    'شرح ردیف را طوری بنویسید که برای مشتری روشن باشد. مثلاً تأمین برق کارگاه.',
  'admin.manualInvoice.quantity': 'تعداد',
  'admin.manualInvoice.unitPrice': 'قیمت واحد (ریال)',
  'admin.manualInvoice.vat': 'نرخ مالیات (%)',
  'admin.manualInvoice.removeLine': 'حذف ردیف',
  'admin.manualInvoice.moveLineUp': 'انتقال ردیف به بالا',
  'admin.manualInvoice.moveLineDown': 'انتقال ردیف به پایین',
  'admin.manualInvoice.addLine': 'افزودن ردیف',
  'admin.manualInvoice.total': 'مبلغ نهایی با مالیات',
  'admin.manualInvoice.lineTotalWithVat': 'جمع ردیف با مالیات',
  'admin.manualInvoice.draftTotal': 'جمع پیش‌نویس با مالیات',
  'admin.manualInvoice.draftBreakdown': 'جزئیات مبلغ پیش‌نویس',
  'admin.manualInvoice.manualReviewTitle': 'بررسی مالی پیش از صدور فاکتور',
  'admin.manualInvoice.manualReviewDescription':
    'مشتری، ردیف‌ها، مالیات و مهلت پرداخت را پیش از صدور تأیید کنید.',
  'admin.manualInvoice.manualReviewSubtotal': 'مبلغ بدون مالیات',
  'admin.manualInvoice.manualReviewVat': 'مالیات',
  'admin.manualInvoice.manualReviewDueRule': 'مهلت پرداخت از زمان صدور',
  'admin.manualInvoice.manualReviewDueDays': 'روز',
  'admin.manualInvoice.manualReviewDetails': 'ردیف‌ها و جزئیات فاکتور',
  'admin.manualInvoice.manualReviewProfileId': 'شناسه پروفایل مشتری',
  'admin.manualInvoice.manualReviewOutcome':
    'با تأیید، فاکتور پرداخت‌نشده برای این مشتری صادر می‌شود.',
  'admin.manualInvoice.manualReviewConfirm': 'تأیید و صدور فاکتور',
  'admin.manualInvoice.incomplete': 'ردیف‌های فاکتور را کامل کنید.',
  'admin.manualInvoice.totalZero':
    'جمع فاکتور صفر است. قیمت واحد دست‌کم یک ردیف باید بیشتر از صفر باشد.',
  'admin.manualInvoice.totalLimit':
    'جمع فاکتور از سقف مجاز بیشتر است. تعداد و قیمت واحد ردیف‌ها را بررسی کنید.',
  'admin.manualInvoice.invalid':
    'مشتری و ردیف‌ها را بررسی کنید. تعداد و مبالغ باید عدد صحیح باشند و مالیات بین ۰ تا ۱۰۰٪ باشد.',
  'admin.manualInvoice.issue': 'بررسی فاکتور',
  'admin.manualInvoice.issuing': 'در حال پردازش…',
  'admin.manualInvoice.retry': 'تلاش مجدد برای همین فاکتور',
  'admin.manualInvoice.uncertain':
    'نتیجه صدور مشخص نیست. این صفحه را باز نگه دارید و همین فاکتور را دوباره ارسال کنید تا فاکتور تکراری صادر نشود.',
  'admin.manualInvoice.conflict':
    'صدور با وضعیت فعلی مشتری یا درخواست سازگار نیست. اطلاعات را بررسی کنید.',
  'admin.manualInvoice.created': 'فاکتور صادر شد. مبلغ نهایی:',
  'admin.manualInvoice.reference': 'شماره پیگیری فاکتور:',
  'admin.manualInvoice.another': 'صدور فاکتور دیگر',
  'admin.manualInvoice.verifyTitle': 'تأیید هویت برای صدور فاکتور',
  'admin.manualInvoice.verifyDescription':
    'رمز عبور خود را وارد کنید. پس از تأیید، همین فاکتور صادر می‌شود.',
  'admin.manualInvoice.password': 'رمز عبور',
  'admin.manualInvoice.verify': 'تأیید و صدور',
  'admin.manualInvoice.cancel': 'انصراف',
  'admin.manualInvoice.verifyFailed': 'تأیید انجام نشد. رمز عبور را بررسی کنید و دوباره تلاش کنید.',
  'admin.manualInvoice.verifyUnavailable': 'پاسخ تأیید هویت دریافت نشد. دوباره تلاش کنید.',
};

const en: Record<string, string> = {
  'admin.manualInvoice.profileInvalid': 'Choose a customer profile.',
  'admin.manualInvoice.reasonInvalid': 'Enter an explanation of 1 to 1,000 characters.',
  'admin.manualInvoice.amountInvalid':
    'Enter a positive whole amount in rials within the supported range.',
  'admin.manualInvoice.linesInvalid':
    'Add 1 to 100 valid lines with a positive total within the supported IRR range.',
  'admin.manualInvoice.descriptionInvalid': 'Enter a description of 1 to 1,000 characters.',
  'admin.manualInvoice.descriptionTooLong':
    'Shorten the line description to 1,000 characters or fewer.',
  'admin.manualInvoice.quantityInvalid': 'Enter a whole quantity from 1 to 2,147,483,647.',
  'admin.manualInvoice.priceInvalid':
    'Enter a nonnegative whole-IRR unit price within the supported range.',
  'admin.manualInvoice.vatInvalid': 'Enter VAT from 0 to 100%, with at most two decimal places.',
  'admin.manualInvoice.validationUnavailable':
    'Form validation could not load. Refresh the page before trying again.',
  'admin.manualInvoice.reviewFailed':
    'The financial review could not be loaded. Your entries are kept; try again.',
  'admin.manualInvoice.title': 'Create a manual invoice',
  'admin.manualInvoice.description':
    'Choose a customer, add invoice lines and review the total before issuing.',
  'admin.manualInvoice.new': 'New manual invoice',
  'admin.manualInvoice.billTo': 'Bill to',
  'admin.manualInvoice.loading': 'Loading…',
  'admin.manualInvoice.profile': 'Customer profile',
  'admin.manualInvoice.chooseProfile': 'Choose a customer',
  'admin.manualInvoice.findProfile': 'Find by name or reference',
  'admin.manualInvoice.retryLookup': 'Retry customer lookup',
  'admin.manualInvoice.untitled': 'Unnamed profile',
  'admin.manualInvoice.noProfiles': 'No active customers match this search.',
  'admin.manualInvoice.recipientRetained': 'Current billing recipient',
  'admin.manualInvoice.moreProfiles': 'More customers',
  'admin.manualInvoice.lookup': 'Customers could not be loaded. Search again to retry.',
  'admin.manualInvoice.denied': 'Sign in with current Finance access to issue invoices.',
  'admin.manualInvoice.line': 'Line',
  'admin.manualInvoice.lineDescription': 'Description',
  'admin.manualInvoice.lines': 'Invoice lines',
  'admin.manualInvoice.linesHelp':
    'Add one line per service or item. Paste rial amounts with or without thousands separators. Use 0% for untaxed lines.',
  'admin.manualInvoice.lineDescriptionHelp':
    'Use a description the customer will recognize, such as workshop electricity supply.',
  'admin.manualInvoice.quantity': 'Quantity',
  'admin.manualInvoice.unitPrice': 'Unit price (IRR)',
  'admin.manualInvoice.vat': 'VAT (%)',
  'admin.manualInvoice.removeLine': 'Remove line',
  'admin.manualInvoice.moveLineUp': 'Move line up',
  'admin.manualInvoice.moveLineDown': 'Move line down',
  'admin.manualInvoice.addLine': 'Add line',
  'admin.manualInvoice.total': 'Total including VAT',
  'admin.manualInvoice.lineTotalWithVat': 'Line total including VAT',
  'admin.manualInvoice.draftTotal': 'Draft total including VAT',
  'admin.manualInvoice.draftBreakdown': 'Draft amount breakdown',
  'admin.manualInvoice.manualReviewTitle': 'Financial review before issuing',
  'admin.manualInvoice.manualReviewDescription':
    'Confirm the customer, lines, tax, and payment deadline before issuing.',
  'admin.manualInvoice.manualReviewSubtotal': 'Subtotal before VAT',
  'admin.manualInvoice.manualReviewVat': 'VAT',
  'admin.manualInvoice.manualReviewDueRule': 'Payment due after issue',
  'admin.manualInvoice.manualReviewDueDays': 'days',
  'admin.manualInvoice.manualReviewDetails': 'Line items and invoice details',
  'admin.manualInvoice.manualReviewProfileId': 'Customer profile ID',
  'admin.manualInvoice.manualReviewOutcome':
    'Confirming issues an unpaid invoice to this customer.',
  'admin.manualInvoice.manualReviewConfirm': 'Confirm and issue invoice',
  'admin.manualInvoice.incomplete': 'Complete the invoice lines.',
  'admin.manualInvoice.totalZero':
    'The invoice total is zero. Enter a positive unit price on at least one line.',
  'admin.manualInvoice.totalLimit':
    'The invoice total exceeds the supported limit. Check the quantities and unit prices.',
  'admin.manualInvoice.invalid':
    'Check the customer and lines. Quantities and IRR amounts must be whole numbers; VAT must be between 0 and 100%.',
  'admin.manualInvoice.issue': 'Review invoice',
  'admin.manualInvoice.issuing': 'Processing…',
  'admin.manualInvoice.retry': 'Retry this invoice',
  'admin.manualInvoice.uncertain':
    'The result is unknown. Keep this page open and retry this invoice to avoid creating a duplicate.',
  'admin.manualInvoice.conflict':
    'The customer or request state has changed. Check the details before trying again.',
  'admin.manualInvoice.created': 'Invoice issued. Total:',
  'admin.manualInvoice.reference': 'Invoice reference:',
  'admin.manualInvoice.another': 'Create another invoice',
  'admin.manualInvoice.verifyTitle': 'Verify before issuing',
  'admin.manualInvoice.verifyDescription':
    'Enter your password. After verification, this same invoice will be issued.',
  'admin.manualInvoice.password': 'Password',
  'admin.manualInvoice.verify': 'Verify and issue',
  'admin.manualInvoice.cancel': 'Cancel',
  'admin.manualInvoice.verifyFailed': 'Verification failed. Check your password and try again.',
  'admin.manualInvoice.verifyUnavailable': 'Verification did not respond. Try again.',
};

export function tManualInvoice(key: string, locale: 'fa' | 'en'): string {
  const messages = locale === 'fa' ? fa : en;
  return Object.hasOwn(messages, key) ? messages[key]! : key;
}
