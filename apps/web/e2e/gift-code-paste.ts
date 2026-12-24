import type { Locator } from '@playwright/test';

import { pasteText } from './paste-text-fixture';

export async function canPasteGiftCode(input: Locator, text: string) {
  await input.selectText();
  return !(await pasteText(input, text));
}
