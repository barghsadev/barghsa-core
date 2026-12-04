import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { defaultOperationalRetention } from '@barghsa/shared/admin';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { electricityLimits } from '../src/test/contract-settings-fixtures';
import {
  greenConfig,
  greenSafety,
  templateSetting,
} from '../src/test/electricity-settings-fixtures';

const cases = [
  {
    overview: '/admin/electricity-rules',
    edit: '/admin/electricity-rules/rules/edit',
    field: '#simpleOrder-threshold',
    saved: '1000',
    draft: '1750',
  },
  {
    overview: '/admin/electricity-rules/retention',
    edit: '/admin/electricity-rules/retention/edit',
    field: '#electricity-draft-ttl',
    saved: '7',
    draft: '15',
  },
  {
    overview: '/admin/electricity-rules/template',
    edit: '/admin/electricity-rules/template/edit',
    field: '#electricity-contract-template',
    saved: '',
    draft: 'Supply agreement',
    choice: true,
  },
  {
    overview: '/admin/contract-limits',
    edit: '/admin/contract-limits/edit',
    field: '#contract-limit-leadTimeDays',
    saved: '0',
    draft: '14',
  },
  {
    overview: '/admin/operational-retention',
    edit: '/admin/operational-retention/edit',
    field: '#retention-searchableLogsDays',
    saved: '30',
    draft: '45',
  },
  {
    overview: '/admin/wallet-receipts/settings',
    edit: '/admin/wallet-receipts/settings/edit',
    field: '#online-top-up-limit',
    saved: '2000000000',
    draft: '250005',
    equivalent: ' ۲٬۰۰۰٬۰۰۰٬۰۰۰ ',
    preview: '#online-top-up-limit-toman',
  },
  {
    overview: '/admin/approval-requests/thresholds',
    edit: '/admin/approval-requests/thresholds/edit',
    field: '#receipt-threshold',
    saved: '100000',
    draft: '250005',
    equivalent: ' ۱۰۰٬۰۰۰ ',
    preview: '#receipt-threshold-value',
  },
];

const settings = {
  'green-electricity-rules': greenConfig,
  'green-electricity-rules/safety-status': greenSafety,
  'wizard-draft-ttl': { days: 7 },
  'electricity-contract-template': templateSetting,
  'contract-electricity-limits': electricityLimits,
  'operational-retention': { version: 1, policy: defaultOperationalRetention, canEdit: true },
  'wallet-top-up-limit': { limitIrR: 2_000_000_000, version: 0 },
  'dual-approval-threshold': { thresholdIrR: 100_000 },
};

for (const locale of ['en', 'fa'] as const) {
  for (const item of cases) {
    test(`protects a draft on ${item.edit} (${locale})`, async ({ page }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      for (const [path, data] of Object.entries(settings)) {
        await page.route(`**/api/admin/config/${path}`, (route) => {
          expect(route.request().method()).toBe('GET');
          return route.fulfill({ json: data });
        });
      }
      await page.goto(item.overview);
      const editor = page.locator(`main a[href="${item.edit}"]`);
      await editor.click();
      const field = page.locator(item.field);
      await expect(field).toBeEnabled();
      await expect(field).toHaveValue(item.saved);
      const back = page
        .locator(`${item.preview ? 'main form' : 'main'} a[href="${item.overview}"]`)
        .first();
      if (item.equivalent) {
        const proposed = page.locator(item.preview);
        const review = page.locator(`main form:has(${item.field}) button[type=submit]`);
        await expect(review).toBeDisabled();
        await expect(proposed).toHaveCount(0);
        await field.fill(item.equivalent);
        await expect(review).toBeDisabled();
        await expect(proposed).toHaveCount(0);
        await field.evaluate((input: HTMLInputElement) => input.form?.requestSubmit());
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await back.click();
        await expect(page).toHaveURL(item.overview);
        await editor.click();
        await expect(field).toHaveValue(item.saved);
      }
      if (item.choice) {
        await field.click();
        await page.getByRole('option', { name: item.draft, exact: true }).click();
      } else {
        await field.fill(item.draft);
      }
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      if (item.choice) await page.evaluate(() => history.back());
      else await back.click();
      const keep = dialog.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(item.edit);
      await expect(field).toHaveValue(item.draft);
      await back.click();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await expect(page).toHaveURL(item.overview);
      await editor.click();
      await expect(field).toBeEnabled();
      await expect(field).toHaveValue(item.saved);
      await back.click();
      await expect(page).toHaveURL(item.overview);
      await expect(dialog).toHaveCount(0);
    });
  }
}
