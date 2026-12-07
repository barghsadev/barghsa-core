const en = {
  unavailableQuantityHint: 'Remove quantities for unavailable products to update the price.',
  savedQuantity: 'Saved quantity',
  removeUnavailableQuantity: 'Remove quantity',
  removeUnavailableProduct: 'Remove quantity for {product}',
  deliveryStartRequired: 'Choose the delivery start date.',
  deliveryStartInPast: 'Choose a start date and time that has not passed.',
  deliveryStartTooSoon: 'Move the start to meet the minimum lead time below.',
  deliveryEndRequired: 'Choose the delivery end date.',
  deliveryEndBeforeStart: 'Choose an end date and time after the start.',
  deliveryEndAfterLimit: 'Move the end earlier to fit the maximum duration below.',
  earliestDeliveryDay: 'Available from {date}',
  latestDeliveryDay: 'Available through {date}',
  useSuggestedDeliveryDates: 'Use suggested start and end',
  quantityBundleRequired: 'Enter more than zero kWh for at least one product.',
  quantityFormat: 'Enter a whole number with up to 19 digits, or leave this quantity blank.',
  quantityFixBeforeQuote: 'Correct the quantities to calculate the total.',
  quantityFixBeforeSaving: 'Correct or clear the invalid quantities before saving this draft.',
};

const fa: typeof en = {
  unavailableQuantityHint: 'برای به‌روزرسانی قیمت، مقدار محصولات ناموجود را حذف کنید.',
  savedQuantity: 'مقدار ذخیره‌شده',
  removeUnavailableQuantity: 'حذف مقدار',
  removeUnavailableProduct: 'حذف مقدار {product}',
  deliveryStartRequired: 'تاریخ شروع تحویل را انتخاب کنید.',
  deliveryStartInPast: 'تاریخ و ساعت شروعی را انتخاب کنید که نگذشته باشد.',
  deliveryStartTooSoon: 'شروع را با توجه به حداقل فاصلهٔ درج‌شده در پایین، دیرتر انتخاب کنید.',
  deliveryEndRequired: 'تاریخ پایان تحویل را انتخاب کنید.',
  deliveryEndBeforeStart: 'تاریخ و ساعت پایان را بعد از شروع انتخاب کنید.',
  deliveryEndAfterLimit:
    'پایان را زودتر انتخاب کنید تا مدت قرارداد از سقف درج‌شده در پایین بیشتر نشود.',
  earliestDeliveryDay: 'قابل انتخاب از {date}',
  latestDeliveryDay: 'قابل انتخاب تا {date}',
  useSuggestedDeliveryDates: 'استفاده از شروع و پایان پیشنهادی',
  quantityBundleRequired: 'برای حداقل یک محصول، مقداری بیشتر از صفر کیلووات‌ساعت وارد کنید.',
  quantityFormat: 'عدد صحیح با حداکثر ۱۹ رقم وارد کنید یا مقدار این محصول را خالی بگذارید.',
  quantityFixBeforeQuote: 'برای محاسبه مبلغ، مقدارهای نامعتبر را اصلاح کنید.',
  quantityFixBeforeSaving: 'پیش از ذخیرهٔ پیش‌نویس، مقدارهای نامعتبر را اصلاح یا پاک کنید.',
};

export function advancedElectricityFormText(key: keyof typeof en, locale: 'en' | 'fa'): string {
  return (locale === 'fa' ? fa : en)[key];
}
