import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import type { Locator, Page } from '@playwright/test';
import type { WalletReceiptAction } from '../src/lib/wallet-receipt-action';

export async function openWalletReceiptAction(
  page: Page,
  action: WalletReceiptAction,
  activate = (control: Locator) => control.click()
) {
  const back = page.getByTestId('wallet-receipt-back-to-review');
  if (await back.count()) await activate(back);
  await activate(page.getByTestId(`wallet-receipt-open-${action}`));
}

export async function enterWalletReceiptInvoiceId(
  page: Page,
  locale: 'en' | 'fa',
  activate = (control: Locator) => control.click()
) {
  const trigger = page.getByRole('button', {
    name: receiptEditorMessages[locale].useInvoiceId,
    exact: true,
  });
  await activate(trigger);
}
