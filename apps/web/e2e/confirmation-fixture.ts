import { expect, type Locator, type Page } from '@playwright/test';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { tSolar } from '@barghsa/i18n/solar';
import { checkChoiceTarget } from './route-presentation';

export const checkFinancialAcknowledgement = (control: Locator) =>
  checkChoiceTarget(control, control.locator('..').locator('label'));

export function approveSolarRequestReview(page: Page, locale: 'en' | 'fa') {
  return page.getByRole('checkbox', { name: tSolar('reviewAcknowledgement', locale) }).check();
}

export async function approveRiskConfirmation(
  page: Page,
  locale: 'en' | 'fa',
  kind: 'financial' | 'destructive' | 'both',
  check = (control: Locator) => control.check()
) {
  if (kind !== 'destructive') {
    await check(
      page.getByRole('checkbox', { name: confirmationText('acknowledge', locale), exact: true })
    );
  }
  if (kind !== 'financial') {
    await page
      .getByLabel(confirmationText('typePhrase', locale), { exact: true })
      .fill(confirmationText('phrase', locale));
  }
}

export async function confirmFinancialReview(
  page: Page,
  locale: 'en' | 'fa',
  {
    check = (control: Locator) => control.check(),
    activate = (control: Locator) => control.click(),
  } = {}
) {
  const dialog = page.getByRole('dialog');
  const button = dialog.getByRole('button', {
    name: confirmationText('confirm', locale),
    exact: true,
  });
  await expect(button).toBeDisabled();
  await check(
    dialog.getByRole('checkbox', { name: confirmationText('acknowledge', locale), exact: true })
  );
  await expect(button).toBeEnabled();
  await activate(button);
}
