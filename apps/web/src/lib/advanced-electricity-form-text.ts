const en = {
  unavailableQuantityHint: 'Remove quantities for unavailable products to update the price.',
  savedQuantity: 'Saved quantity',
  removeUnavailableQuantity: 'Remove quantity',
  removeUnavailableProduct: 'Remove quantity for {product}',
};

const fa: typeof en = {
  unavailableQuantityHint: 'برای به‌روزرسانی قیمت، مقدار محصولات ناموجود را حذف کنید.',
  savedQuantity: 'مقدار ذخیره‌شده',
  removeUnavailableQuantity: 'حذف مقدار',
  removeUnavailableProduct: 'حذف مقدار {product}',
};

export function advancedElectricityFormText(key: keyof typeof en, locale: 'en' | 'fa'): string {
  return (locale === 'fa' ? fa : en)[key];
}
