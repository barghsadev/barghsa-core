import { expect, type Page } from '@playwright/test';
import { formNavigationText } from '@barghsa/i18n/form-navigation';

export async function discardStaffDraft(page: Page, locale: 'fa' | 'en') {
  const prompt = page.getByRole('dialog', {
    name: formNavigationText('leaveDraftTitle', locale),
    exact: true,
  });
  await expect(prompt).toBeVisible();
  await prompt
    .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
    .click();
  await expect(prompt).toHaveCount(0);
}
