import type { Locator } from '@playwright/test';

export function canPasteGiftCode(input: Locator, text: string) {
  return input.evaluate((node: HTMLInputElement, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    node.focus();
    node.select();
    return node.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
    );
  }, text);
}
