export const invoiceReceiptPageMessages = {
  en: {
    back: 'Back to invoice',
    unavailable: 'Bank receipt submission is unavailable for this invoice.',
    checkInvoice: 'Return to the invoice to see its payment status.',
    chooseInvoice: 'Open an invoice from the list for your active profile.',
  },
  fa: {
    back: 'بازگشت به فاکتور',
    unavailable: 'امکان ارسال رسید بانکی برای این فاکتور وجود ندارد.',
    checkInvoice: 'برای مشاهده وضعیت پرداخت، به فاکتور بازگردید.',
    chooseInvoice: 'فاکتور موردنظر را از فهرست فاکتورهای پروفایل فعال باز کنید.',
  },
};

export const receiptUploadMessages = {
  en: {
    amountHelp: 'Enter the amount shown on your bank receipt.',
    invoiceBalanceHelp: 'Enter the receipt amount. Use the balance if it matches.',
    useInvoiceBalance: 'Use invoice balance',
    tomanEquivalent: 'Equivalent to {amount} toman',
    bankReference: 'Bank reference',
    bankReferenceHelp: 'Copy the tracking number or payment reference from your bank receipt.',
    previewReceipt: 'Preview receipt',
    hideReceiptPreview: 'Hide receipt preview',
    removeReceipt: 'Remove receipt',
    dropReceipt: 'You can also drop a file here.',
    fileRejection: {
      type: 'Choose a PDF, JPG, PNG, or WebP file.',
      size: 'This file is too large. Use a PDF up to 10 MB or an image up to 20 MB.',
      empty: 'This file is empty. Choose a receipt with content.',
      multiple: 'Choose one file per receipt.',
    },
    fileKept: 'Your current receipt is still selected.',
    previewFirstPage: 'First page of the PDF',
    noteExample: 'For example, the building manager sent the transfer.',
    noteTooLong: 'Shorten the note to 2,000 characters or fewer.',
  },
  fa: {
    amountHelp: 'مبلغ درج‌شده روی رسید بانکی را وارد کنید.',
    invoiceBalanceHelp: 'مبلغ روی رسید را وارد کنید. اگر برابر است، از مانده استفاده کنید.',
    useInvoiceBalance: 'استفاده از مانده فاکتور',
    tomanEquivalent: 'معادل {amount} تومان',
    bankReference: 'مرجع واریز',
    bankReferenceHelp: 'شماره پیگیری یا مرجع پرداخت روی رسید بانکی را وارد کنید.',
    previewReceipt: 'پیش‌نمایش رسید',
    hideReceiptPreview: 'بستن پیش‌نمایش رسید',
    removeReceipt: 'حذف رسید',
    dropReceipt: 'می‌توانید فایل را هم اینجا رها کنید.',
    fileRejection: {
      type: 'یک فایل PDF، JPG، PNG یا WebP انتخاب کنید.',
      size: 'حجم فایل بیش از حد مجاز است. فایل PDF تا ۱۰ مگابایت و تصویر تا ۲۰ مگابایت.',
      empty: 'این فایل خالی است. فایل دیگری برای رسید انتخاب کنید.',
      multiple: 'برای هر رسید یک فایل انتخاب کنید.',
    },
    fileKept: 'رسید قبلی همچنان انتخاب شده است.',
    previewFirstPage: 'صفحه اول فایل PDF',
    noteExample: 'مثلاً مدیر ساختمان مبلغ را واریز کرده است.',
    noteTooLong: 'یادداشت را به حداکثر ۲٬۰۰۰ نویسه کوتاه کنید.',
  },
};

export const invoiceReceiptAllocationMessages = {
  en: {
    title: 'Estimated after approval',
    applied: 'Applied to invoice',
    remaining: 'Invoice balance left',
    wallet: 'Wallet credit',
    note: 'Finance applies the receipt using the invoice balance at approval.',
  },
  fa: {
    title: 'برآورد پس از تأیید',
    applied: 'سهم فاکتور',
    remaining: 'مانده فاکتور',
    wallet: 'واریز به کیف پول',
    note: 'مبلغ رسید بر اساس مانده فاکتور در زمان تأیید مالی تخصیص می‌یابد.',
  },
};
