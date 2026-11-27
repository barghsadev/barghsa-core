import { expect, type Locator, type Page } from '@playwright/test';

export function streetCount(length: number, locale: 'en' | 'fa') {
  const number = new Intl.NumberFormat(locale);
  return `${number.format(length)}/${number.format(500)}`;
}

export async function pasteOverlongStreet(page: Page, field: Locator) {
  const raw = ' ' + 'ن'.repeat(501) + ' ';
  await field.fill('');
  await field.focus();
  await page.keyboard.insertText(raw);
  await expect(field).toHaveValue(raw);
}
