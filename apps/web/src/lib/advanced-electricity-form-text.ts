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
  useSuggestedDeliveryDates: 'Use suggested start and end',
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
  useSuggestedDeliveryDates: 'استفاده از شروع و پایان پیشنهادی',
};

export function advancedElectricityFormText(key: keyof typeof en, locale: 'en' | 'fa'): string {
  return (locale === 'fa' ? fa : en)[key];
}
