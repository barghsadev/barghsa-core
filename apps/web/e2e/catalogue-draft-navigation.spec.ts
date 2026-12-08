import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { t as appText } from '@barghsa/i18n/app';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import { defaultOperationalRetention } from '@barghsa/shared/admin';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { electricityLimits } from '../src/test/contract-settings-fixtures';
import {
  greenConfig,
  greenSafety,
  templateId,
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

const refreshedGreen = {
  ...greenConfig,
  simpleOrder: {
    ...greenConfig.simpleOrder,
    averagePowerThresholdKw: 2000,
    mandatoryGreenSharePercent: 7,
  },
};
const refreshedLimits = { ...electricityLimits, maxContractDuration: 36, leadTimeDays: 21 };
const savedGreen = {
  ...refreshedGreen,
  simpleOrder: { ...refreshedGreen.simpleOrder, averagePowerThresholdKw: 1750 },
};
const refreshCases = [
  {
    editor: cases[0]!,
    resource: 'green-electricity-rules',
    latest: refreshedGreen,
    accepted: savedGreen,
    body: savedGreen,
    untouched: ['#simpleOrder-share', '4', '7'] as const,
  },
  {
    editor: cases[1]!,
    resource: 'wizard-draft-ttl',
    latest: { days: 21 },
    accepted: { days: 15 },
    body: { days: 15 },
  },
  {
    editor: cases[3]!,
    resource: 'contract-electricity-limits',
    latest: refreshedLimits,
    accepted: { ...refreshedLimits, leadTimeDays: 14 },
    body: {
      max_quantity_increase_percent: 20,
      max_contract_duration_months: 36,
      lead_time_days: 14,
    },
    untouched: ['#contract-limit-maxContractDuration', '24', '36'] as const,
  },
] as const;

for (const locale of ['en', 'fa'] as const) {
  const nav = (key: Parameters<typeof formNavigationText>[0]) => formNavigationText(key, locale);
  const button = { name: nav('keepChanges'), exact: true };
  const changed = nav('savedSettingsChanged');
  const refreshName = adminText('admin.green.refresh', locale);
  const confirmName = appText('team.confirm', locale);

  for (const { editor, resource, latest, accepted, body, ...rest } of refreshCases) {
    test(`keeps edited fields when ${resource} changes (${locale})`, async ({ page }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      let current: unknown = settings[resource];
      const writes: unknown[] = [];
      await page.route('**/api/admin/config/green-electricity-rules/safety-status', (route) =>
        route.fulfill({ json: greenSafety })
      );
      await page.route(`**/api/admin/config/${resource}`, (route) => {
        if (route.request().method() === 'PUT') {
          writes.push(route.request().postDataJSON());
          current = accepted;
        }
        return route.fulfill({ json: current });
      });
      await page.goto(editor.edit);
      const main = page.getByRole('main');
      const form = main.locator(`form:has(${editor.field})`);
      const input = form.locator(editor.field);
      const review = form.locator('button[type=submit]');
      const refresh = main.getByRole('button', {
        name:
          resource === 'contract-electricity-limits'
            ? tWorkspace('admin.contractLimits.refresh', locale)
            : refreshName,
        exact: true,
      });
      await expect(input).toHaveValue(editor.saved);
      const localDraft = new Intl.NumberFormat(locale, { useGrouping: false }).format(
        Number(editor.draft)
      );
      await input.fill(localDraft);
      // A different spelling of the same value does not override a real change on the server.
      if ('untouched' in rest) await form.locator(rest.untouched[0]).fill(` ${rest.untouched[1]} `);
      current = latest;
      await refresh.click();
      await expect(form.getByRole('alert')).toContainText(changed);
      await expect(input).toHaveValue(localDraft);
      await expect(input).toHaveAttribute('readonly', '');
      await expect(review).toBeDisabled();
      expect(writes).toEqual([]);
      await form.getByRole('button', button).click();
      await expect(input).toHaveValue(localDraft);
      if ('untouched' in rest)
        await expect(form.locator(rest.untouched[0])).toHaveValue(rest.untouched[2]);
      await expect(review).toBeEnabled();
      await review.click();
      expect(writes).toEqual([]);
      await page
        .getByRole('dialog')
        .getByRole('button', { name: confirmName, exact: true })
        .click();
      await expect.poll(() => writes).toEqual([body]);
      await expect(input).toHaveValue(editor.draft);
      if (resource === 'wizard-draft-ttl') {
        await input.fill('25');
        current = { days: 30 };
        await refresh.click();
        await expect(input).toHaveValue('25');
        await form.getByRole('button', { name: nav('discardDraft'), exact: true }).click();
        await expect(input).toHaveValue('30');
        await expect(input).toBeFocused();
        expect(writes).toEqual([body]);
      }
    });
  }

  test(`keeps the template draft visible when that version retires (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const replacement = {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Replacement agreement',
      versionNumber: 3,
      supported: true,
      active: true,
    };
    let current = templateSetting;
    const writes: unknown[] = [];
    await page.route('**/api/admin/config/electricity-contract-template', (route) => {
      if (route.request().method() === 'PUT') {
        writes.push(route.request().postDataJSON());
        current = { ...current, selectedVersionId: replacement.id };
      }
      return route.fulfill({ json: current });
    });
    const editor = cases[2]!;
    await page.goto(editor.edit);
    const main = page.getByRole('main');
    const form = main.locator(`form:has(${editor.field})`);
    const input = form.locator(editor.field);
    const review = form.locator('button[type=submit]');
    const refresh = main.getByRole('button', { name: refreshName, exact: true });
    await input.click();
    await page.getByRole('option', { name: editor.draft, exact: true }).click();
    current = {
      ...current,
      options: [
        ...current.options.map((option) =>
          option.id === templateId ? { ...option, active: false } : option
        ),
        replacement,
      ],
    };
    await refresh.click();
    await expect(form.getByRole('alert')).toContainText(changed);
    await expect(input).toHaveValue(editor.draft);
    await expect(review).toBeDisabled();
    await form.getByRole('button', button).click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(editor.draft);
    await review.click();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toEqual([]);
    await input.click();
    await page.getByRole('option', { name: replacement.name, exact: true }).click();
    await review.click();
    await page.getByRole('dialog').getByRole('button', { name: confirmName, exact: true }).click();
    await expect.poll(() => writes).toEqual([{ versionId: replacement.id }]);
    await expect(input).toHaveValue(replacement.name);
  });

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
