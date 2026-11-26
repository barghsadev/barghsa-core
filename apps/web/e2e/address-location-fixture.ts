import type { Locator, Page } from '@playwright/test';

export async function selectAddressLocation(
  page: Page,
  field: Locator,
  name: string,
  activate = (control: Locator) => control.click()
) {
  await activate(field);
  await field.fill(name);
  await activate(page.getByRole('option', { name, exact: true }));
}
