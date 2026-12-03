import type { Locator } from '@playwright/test';

export async function pasteText(input: Locator, value: string) {
  return input.evaluate((element, text) => {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    // Synthetic ClipboardEvent data is not available in every browser.
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData(format: string) {
          return format === 'text/plain' ? text : '';
        },
      },
    });
    return !element.dispatchEvent(event);
  }, value);
}
