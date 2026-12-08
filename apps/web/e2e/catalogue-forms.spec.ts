import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms as setup } from './catalogue-form-fixture';
import { tCatalogue } from '../../../packages/i18n/src/catalogue';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import { setFixedCalendarTime } from './fixed-calendar-time';
import { catalogueConsumptionText } from '../src/pages/catalogue-consumption-text';
import {
  catalogueBase as base,
  catalogueId as id,
  catalogueConfig,
  catalogueProduct,
  catalogueDetail,
  catalogueReferences,
  catalogueTypes,
  hardwareId,
  secondCatalogueId,
} from '../src/test/catalogue-fixtures';
async function reads(page: Page) {
  await page.route('**/api/admin/catalogue/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === base) return route.fulfill({ json: [catalogueProduct()] });
    if (url.pathname.endsWith('/rule-references'))
      return route.fulfill({ json: catalogueReferences });
    return route.fulfill({ json: catalogueDetail() });
  });
}

for (const locale of ['en', 'fa'] as const) {
  for (const type of catalogueTypes) {
    if (type !== 'electricity') {
      test(`keeps a new ${type} draft until staff choose to discard it (${locale})`, async ({
        page,
      }) => {
        await setup(page, locale, locale === 'fa');
        const label = (key: string) => tCatalogue(key, locale);
        await page.route(`**${base}?*`, (route) => {
          const hardware = new URL(route.request().url()).searchParams.get('type') === 'hardware';
          return route.fulfill({ json: hardware ? [catalogueDetail('hardware', hardwareId)] : [] });
        });
        await page.goto(`/admin/catalogue/${type}/new`);
        const form = page.getByRole('form', { name: label('editor'), exact: true });
        const field = form.locator('#catalogue-titleEn');
        const cancel = form.getByRole('link', { name: label('cancel'), exact: true });
        const prompt = page.getByRole('dialog', {
          name: formNavigationText('leaveDraftTitle', locale),
        });
        await field.fill('New product draft');
        await cancel.click();
        const keep = prompt.getByRole('button', {
          name: formNavigationText('keepEditing', locale),
        });
        await expect(keep).toBeFocused();
        await keep.click();
        await expect(field).toHaveValue('New product draft');
        await cancel.click();
        await prompt
          .getByRole('button', { name: formNavigationText('discardDraft', locale) })
          .click();
        await expect(page).toHaveURL(`/admin/catalogue/${type}`);
      });
    }

    test(`reconciles a saved ${type} change with the current edit (${locale})`, async ({
      page,
    }) => {
      await setup(page, locale, locale === 'fa');
      const label = (key: string) => tCatalogue(key, locale);
      let record = catalogueDetail(type);
      let equipment = [hardwareId];
      let failRead = false;
      const writes: unknown[] = [];
      await page.route(`**${base}/${id}`, (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({ status: failRead ? 503 : 200, json: record });
        const body = route.request().postDataJSON();
        writes.push(body);
        record = { ...record, ...body };
        return route.fulfill({ json: record });
      });
      await page.route(`**${base}/${id}/rule-references`, (route) =>
        route.fulfill({ json: catalogueReferences })
      );
      await page.route(`**${base}?type=hardware`, (route) =>
        route.fulfill({
          json: [
            catalogueDetail('hardware', hardwareId),
            catalogueDetail('hardware', secondCatalogueId),
          ],
        })
      );
      await page.route(`**/api/admin/catalogue/saving-plans/${id}/configuration`, (route) =>
        route.fulfill({ json: { ...catalogueConfig, hardwareIds: equipment } })
      );
      await page.goto(`/admin/catalogue/${type}/${id}/edit`);
      const form = page.getByRole('form', { name: label('editor'), exact: true });
      const field = form.locator('#catalogue-titleEn');
      const inherited = form.locator('#catalogue-titleFa');
      const refresh = page.getByRole('button', { name: label('refresh'), exact: true });
      const save = form.getByRole('button', { name: label('save'), exact: true });
      const recovery = form.getByRole('alert').filter({ hasText: label('savedProductChanged') });
      const keep = recovery.getByRole('button', {
        name: formNavigationText('keepChanges', locale),
      });
      const raw = '  Edited title  ';
      await field.fill(raw);
      const newerTitle = 'عنوان ذخیره‌شده تازه';
      record = {
        ...record,
        title: { fa: newerTitle, en: 'Updated title' },
        description: { ...record.description, en: 'Updated description' },
      };
      equipment = [hardwareId, secondCatalogueId];
      await refresh.click();
      await expect(recovery).toBeVisible();
      await expect(field).toHaveValue(raw);
      await expect(save).toBeDisabled();
      await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
      await expect(page.getByRole('dialog')).toHaveCount(0);
      if (type === 'consultation') {
        failRead = true;
        await refresh.click();
        await expect(keep).toBeDisabled();
        await expect(field).toHaveValue(raw);
        failRead = false;
        await refresh.click();
      }
      if (type === 'consultation' && locale === 'fa') {
        await recovery
          .getByRole('button', { name: formNavigationText('discardDraft', locale) })
          .click();
        await expect(field).toHaveValue('Updated title');
        await field.fill(raw);
      } else await keep.click();
      await expect(field).toHaveValue(raw);
      await expect(inherited).toHaveValue(newerTitle);
      await save.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByTestId('catalogue-save-review')).toContainText('Updated title');
      expect(writes).toEqual([]);
      await dialog
        .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
        .click();
      await expect(page).toHaveURL(`/admin/catalogue/${type}/${id}`);
      expect(writes).toEqual([
        {
          title: { fa: newerTitle, en: raw.trim() },
          description: { fa: record.description.fa, en: 'Updated description' },
          categories: [],
          ...(type === 'saving_plan' ? { hardwareIds: [hardwareId, secondCatalogueId] } : {}),
          ...(type === 'electricity' ? { minKwh: '100', maxKwh: '5000' } : {}),
        },
      ]);
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`hardware creation validates a positive price before confirming (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, locale === 'fa');
    const label = (key: string) => tCatalogue(key, locale);
    const title = { fa: 'حسگر جریان سه‌فاز', en: 'Three-phase current sensor' };
    const writes: unknown[] = [];
    let product = catalogueDetail('hardware', hardwareId);
    await page.route(`**${base}`, (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [product] });
      const body = route.request().postDataJSON();
      writes.push(body);
      product = { ...product, ...body };
      return route.fulfill({ status: 201, json: product });
    });
    await page.route(`**${base}/${hardwareId}`, (route) => route.fulfill({ json: product }));
    await page.route(`**${base}/${hardwareId}/rule-references`, (route) =>
      route.fulfill({ json: catalogueReferences })
    );
    await page.goto('/admin/catalogue/hardware/new');
    await page.locator('#catalogue-titleFa').fill(title.fa);
    await page.locator('#catalogue-titleEn').fill(title.en);
    const price = page.getByLabel(label('initialHardwarePrice'), { exact: true });
    const save = page.getByRole('button', { name: label('save'), exact: true });
    const dialog = page.getByRole('dialog');
    await expect(price).toHaveAttribute('required', '');
    for (const invalid of ['', locale === 'fa' ? '۰۰۰' : '000']) {
      await price.fill(invalid);
      await save.click();
      await expect(price).toBeFocused();
      await expect(price).toHaveAccessibleDescription(label('invalidHardwarePrice'));
      await expect(price).toHaveValue(invalid);
      await expect(dialog).toHaveCount(0);
      expect(writes).toEqual([]);
    }
    await price.fill(locale === 'fa' ? '۱٬۲۵۰٬۰۰۰' : '1,250,000');
    await save.click();
    const review = dialog.getByTestId('catalogue-save-review');
    await expect(review).toContainText(label('initialHardwarePrice'));
    await expect(review).toContainText(locale === 'fa' ? '۱۲۵٬۰۰۰' : '125,000');
    expect(writes).toEqual([]);
    await dialog
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/admin/catalogue/hardware/${hardwareId}`);
    expect(writes).toEqual([
      {
        title,
        description: { fa: '', en: '' },
        categories: [],
        type: 'hardware',
        price: '1250000',
        status: 'inactive',
      },
    ]);
  });

  test(`catalogue creation reviews product text, category, price and inactive status (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, locale === 'fa');
    await reads(page);
    const label = (key: string) => tCatalogue(key, locale);
    const writes: unknown[] = [];
    await page.route(`**${base}`, (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [catalogueProduct()] });
      const body = route.request().postDataJSON();
      writes.push(body);
      return route.fulfill({ status: 201, json: { ...catalogueDetail(), ...body } });
    });
    await page.goto('/admin/catalogue/consultation/new');
    const titles = { fa: 'مشاوره انرژی کارگاه', en: 'Workshop energy consultation' };
    const description = 'Workshop electricity assessment. '.repeat(9) + 'Discuss on-site findings.';
    await page.locator('#catalogue-titleFa').fill(titles.fa);
    await page.locator('#catalogue-titleEn').fill(titles.en);
    const notes = page.locator('#catalogue-descriptionEn');
    await page.locator('details').filter({ has: notes }).locator('summary').click();
    await notes.fill(description);
    const category = 'electricity_generation_station_consultation';
    await page.getByRole('checkbox', { name: label(category), exact: true }).check();
    const certificate = 'electricity_saving_certificate_consultation';
    const certificateChoice = page.getByRole('checkbox', { name: label(certificate), exact: true });
    const audience = page.locator('#catalogue-consultation-audience');
    await expect(certificateChoice).toHaveAccessibleDescription(
      label('consultationCertificateCategoryHelp')
    );
    await expect(audience).toContainText(label('consultationGeneralAudience'));
    await certificateChoice.check();
    await expect(audience).toContainText(label('consultationLegalAudience'));
    await page
      .locator('#catalogue-initial-price')
      .fill(locale === 'fa' ? '۱٬۲۵۰٬۰۰۰' : '1,250,000');

    const save = page.getByRole('button', { name: label('save'), exact: true });
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: label('save') })).toBeFocused();
    const review = dialog.getByTestId('catalogue-save-review');
    await expect(review).toContainText(titles.fa);
    await expect(review).toContainText(titles.en);
    await expect(review).toContainText(label(category));
    await expect(review).toContainText(label('consultationLegalAudience'));
    await expect(review).toContainText(label('launchStatus'));
    await expect(review).toContainText(locale === 'fa' ? '۱٬۲۵۰٬۰۰۰' : '1,250,000');
    await expect(review).toContainText(locale === 'fa' ? '۱۲۵٬۰۰۰' : '125,000');
    const fullText = review.getByText(description, { exact: true });
    await expect(fullText).toBeHidden();
    await review.getByText(label('reviewFullText'), { exact: true }).press('Enter');
    await expect(fullText).toBeVisible();
    await expect(fullText).toHaveAttribute('lang', 'en');
    expect(writes).toEqual([]);
    await dialog
      .getByRole('button', { name: confirmationText('cancel', locale), exact: true })
      .click();
    await expect(notes).toHaveValue(description);
    expect(writes).toEqual([]);
    await save.click();
    await dialog
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/admin/catalogue/consultation/${id}`);
    expect(writes).toEqual([
      {
        title: titles,
        description: { en: description, fa: '' },
        categories: [category, certificate],
        type: 'consultation',
        price: '1250000',
        status: 'inactive',
      },
    ]);
  });

  test(`consultation category edits distinguish the system restriction (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, locale === 'fa');
    await reads(page);
    const label = (key: string) => tCatalogue(key, locale);
    const certificate = 'electricity_saving_certificate_consultation';
    const station = 'electricity_generation_station_consultation';
    const saved = { ...catalogueDetail(), categories: [station, certificate] };
    let systemKey: string | null = null;
    const writes: unknown[] = [];
    await page.route(`**${base}/${id}`, (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: { ...saved, systemKey } });
      writes.push(route.request().postDataJSON());
      return route.abort();
    });
    const audience = page.locator('#catalogue-consultation-audience');
    const checkbox = page.getByRole('checkbox', { name: label(certificate), exact: true });
    const dialog = page.getByRole('dialog');
    const review = dialog.getByTestId('catalogue-save-review');
    for (const key of [null, 'electricity_saving_certificate']) {
      systemKey = key;
      await page.goto(`/admin/catalogue/consultation/${id}/edit`);
      await expect(audience).toContainText(label('consultationLegalAudience'));
      await checkbox.uncheck();
      await expect(audience).toContainText(
        label(key ? 'consultationLegalAudience' : 'consultationGeneralAudience')
      );
      if (key) await expect(audience).toContainText(label('consultationSystemAudienceHelp'));
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(review).toContainText(label('consultationLegalAudience'));
      if (key) await expect(review).not.toContainText(label('consultationGeneralAudience'));
      else await expect(review).toContainText(label('consultationGeneralAudience'));
      await dialog
        .getByRole('button', { name: confirmationText('cancel', locale), exact: true })
        .click();
      await expect(checkbox).not.toBeChecked();
    }
    expect(writes).toEqual([]);
  });

  test(`electricity catalogue reviews and persists open quantity bounds (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, locale === 'fa');
    const label = (key: string) => tCatalogue(key, locale);
    const copy = catalogueConsumptionText[locale];
    let product = {
      ...catalogueDetail('electricity'),
      electricityLimits: { minKwh: '100', maxKwh: '0' },
    };
    const writes: (typeof product.electricityLimits)[] = [];
    const productWrites: Record<string, unknown>[] = [];
    await page.route('**/api/admin/catalogue/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === base) return route.fulfill({ json: [product] });
      if (path.endsWith('/rule-references')) return route.fulfill({ json: catalogueReferences });
      if (route.request().method() !== 'GET') {
        const body = route.request().postDataJSON();
        productWrites.push(body);
        if ('minKwh' in body && 'maxKwh' in body) {
          const electricityLimits = { minKwh: body.minKwh, maxKwh: body.maxKwh };
          writes.push(electricityLimits);
          product = { ...product, electricityLimits };
        }
        product = { ...product, title: body.title };
      }
      return route.fulfill({ json: product });
    });
    const edit = `/admin/catalogue/electricity/${id}/edit`;
    await page.goto(edit);
    const form = page.getByRole('form', { name: label('editor'), exact: true });
    const min = form.getByLabel(label('minKwh'), { exact: true });
    const max = form.getByLabel(label('maxKwh'), { exact: true });
    const unlimited = form.getByRole('radio', { name: copy.unrestricted, exact: true });
    const limited = form.getByRole('radio', { name: label('configureLimits'), exact: true });
    const save = form.getByRole('button', { name: label('save'), exact: true });
    const preview = form.getByTestId('consumption-range-preview');
    const dialog = page.getByRole('dialog');
    const review = dialog.getByTestId('consumption-range-review');
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    const number = new Intl.NumberFormat(locale);
    const atLeast = (value: bigint) => copy.atLeast.replace('{min}', number.format(value));
    const huge = 9007199254740993n;

    await expect(limited).toBeChecked();
    await expect(max).toHaveValue('');
    await expect(max).toHaveAccessibleDescription(copy.noMaximum);
    await expect(preview).toContainText(atLeast(100n));
    await min.fill(locale === 'fa' ? '۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳' : String(huge));
    await max.fill('300');
    await save.click();
    await expect(max).toBeFocused();
    await expect(max).toHaveAccessibleDescription(copy.orderError);
    await expect(min).not.toHaveAttribute('aria-invalid', 'true');
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([]);

    await min.fill('200');
    await expect(max).not.toHaveAttribute('aria-invalid', 'true');
    await min.fill(locale === 'fa' ? '۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳' : String(huge));
    await max.clear();
    await expect(preview).toContainText(atLeast(huge));
    await save.click();
    await expect(review.locator('dd')).toHaveText([atLeast(100n), atLeast(huge)]);
    expect(writes).toEqual([]);
    expect(
      (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations
    ).toEqual([]);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([{ minKwh: String(huge), maxKwh: '0' }]);

    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/electricity/${id}$`));
    await page.getByRole('link', { name: label('editProduct'), exact: true }).click();
    await expect(min).toHaveValue(String(huge));
    await expect(max).toHaveValue('');
    await min.clear();
    await max.fill('750');
    const upTo = copy.upTo.replace('{max}', number.format(750));
    await expect(preview).toContainText(upTo);
    await save.click();
    await expect(review.locator('dd')).toHaveText([atLeast(huge), upTo]);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/electricity/${id}$`));
    await page.getByRole('link', { name: label('editProduct'), exact: true }).click();
    await expect(max).toHaveValue('750');
    await unlimited.check();
    await expect(max).toHaveCount(0);
    await limited.check();
    await expect(max).toHaveValue('750');
    await unlimited.check();
    await save.click();
    await expect(review.locator('dd')).toHaveText([upTo, copy.unrestricted]);
    expect(writes).toHaveLength(2);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/admin/catalogue/electricity/${id}$`));
    expect(writes).toEqual([
      { minKwh: String(huge), maxKwh: '0' },
      { minKwh: '0', maxKwh: '750' },
      { minKwh: '0', maxKwh: '0' },
    ]);

    await page.getByRole('link', { name: label('editProduct'), exact: true }).click();
    await expect(unlimited).toBeChecked();
    await expect(max).toHaveCount(0);
    await form.getByLabel(label('titleEn'), { exact: true }).fill('Electricity supply');
    await save.click();
    await expect(review).toHaveCount(0);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(productWrites).toHaveLength(4);
    expect(productWrites.at(-1)).not.toHaveProperty('minKwh');
    expect(productWrites.at(-1)).not.toHaveProperty('maxKwh');
  });
}

test('saving-plan hardware search retains selected equipment and requires unavailable items to be removed', async ({
  page,
  browserName,
}) => {
  await setup(page, 'en', false);
  const meter = {
    ...catalogueProduct('hardware', hardwareId),
    title: { en: 'Meter kit', fa: 'بسته کنتور' },
  };
  const sensor = {
    ...catalogueProduct('hardware', secondCatalogueId),
    title: { en: 'Current sensor', fa: 'حسگر جریان' },
  };
  const temperature = {
    ...catalogueProduct('hardware', '85000000-0000-4000-8000-000000000005'),
    title: { en: 'Temperature sensor', fa: 'حسگر دما' },
  };
  const retired = {
    ...catalogueProduct('hardware', '85000000-0000-4000-8000-000000000004'),
    title: { en: 'Legacy meter', fa: 'کنتور قدیمی' },
    status: 'archived',
  };
  const writes: Array<{ hardwareIds: string[] }> = [];
  await page.route('**/api/admin/catalogue/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === base)
      return route.fulfill({ json: [meter, sensor, temperature, retired] });
    if (url.pathname.endsWith('/rule-references'))
      return route.fulfill({ json: catalogueReferences });
    if (url.pathname.endsWith('/configuration'))
      return route.fulfill({
        json: { ...catalogueConfig, hardwareIds: writes[0]?.hardwareIds ?? [meter.id, retired.id] },
      });
    const plan = catalogueDetail('saving_plan');
    if (route.request().method() === 'GET') return route.fulfill({ json: plan });
    const body = route.request().postDataJSON();
    writes.push(body);
    return route.fulfill({ json: { ...plan, ...body } });
  });

  await page.goto(`/admin/catalogue/saving_plan/${id}/edit`);
  const equipment = page.getByRole('region', { name: 'Compatible hardware', exact: true });
  const find = equipment.getByRole('searchbox', { name: 'Find compatible equipment' });
  const chosen = equipment.getByRole('checkbox', { name: /Meter kit/ });
  const removed = equipment.getByRole('checkbox', {
    name: /Legacy meter.*Choice no longer available/,
  });
  const add = equipment.getByRole('checkbox', { name: /Current sensor/ });
  await expect(chosen).toBeChecked();
  await expect(removed).toBeChecked();
  await find.fill('حسگر');
  await expect(add).toBeVisible();
  await expect(chosen).toBeChecked();
  await add.press('Space');
  await expect(add).toBeChecked();
  await expect(add).toBeFocused();
  await expect(equipment.locator('#catalogue-hardware-results').getByRole('checkbox')).toHaveCount(
    2
  );
  // WebKit's default Tab policy skips checkboxes. Option-Tab visits every control.
  await add.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(equipment.getByRole('checkbox', { name: /Temperature sensor/ })).toBeFocused();
  await expect(equipment.getByText('3 selected', { exact: true })).toBeVisible();

  await find.fill('something else');
  await find.press('Enter');
  await expect(equipment.getByRole('status')).toHaveText('No equipment matches your search.');
  await expect(add).toBeChecked();
  await expect(removed).toBeChecked();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const save = page.getByRole('button', { name: 'Save product', exact: true });
  await save.click();
  await expect(equipment.getByText('Remove unavailable equipment before saving.')).toBeVisible();
  expect(writes).toEqual([]);
  await removed.press('Space');
  await expect(removed).toHaveCount(0);
  await expect(find).toBeFocused();
  await save.click();
  const dialog = page.getByRole('dialog');
  const review = dialog.getByTestId('catalogue-save-review');
  await expect(review.getByText('Equipment to add', { exact: true }).locator('..')).toContainText(
    'Current sensor'
  );
  await expect(
    review.getByText('Equipment to remove', { exact: true }).locator('..')
  ).toContainText('Legacy meter');
  await expect(review).not.toContainText('Meter kit');
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect.poll(() => writes[0]?.hardwareIds).toEqual([meter.id, sensor.id]);
});
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`catalogue fields focus, freeze, map safe errors and verify product/price receipts (${locale}, dark=${dark})`, async ({
      page,
    }) => {
      await setup(page, locale, dark);
      await reads(page);
      const label = (key: string) => tCatalogue(key, locale);
      let phase: 'field' | 'mismatch' | 'success' | 'denied' = 'field';
      const writes: unknown[] = [];
      await page.route(`**${base}/${id}`, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: catalogueDetail() });
        const body = route.request().postDataJSON();
        writes.push(body);
        if (phase === 'denied')
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } });
        if (phase === 'field')
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['titleEn'],
                message: 'private backend text',
              },
            },
          });
        return route.fulfill({
          json: {
            ...catalogueDetail(),
            ...body,
            title: { ...body.title, en: phase === 'mismatch' ? 'Wrong title' : body.title.en },
          },
        });
      });
      let priceField = true;
      await page.route(`**${base}/${id}/prices`, (route) => {
        const body = route.request().postDataJSON();
        writes.push(body);
        if (priceField)
          return route.fulfill({
            status: 400,
            json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['price'] } },
          });
        return route.fulfill({
          json: {
            ...catalogueDetail(),
            priceHistory: [
              {
                id: 'new-version',
                price: body.price,
                effectiveFrom: '2026-12-01T00:00:00Z',
                effectiveUntil: null,
              },
            ],
          },
        });
      });
      await page.goto('/admin/catalogue');
      await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*dark)/);
      const edit = () =>
        page.getByRole('link', {
          name: `${label('edit')} ${catalogueProduct().title[locale]}`,
          exact: true,
        });
      await edit().click();
      const title = page.locator('#catalogue-titleEn');
      await expect(page.getByRole('button', { name: label('save'), exact: true })).toBeInViewport({
        ratio: 0.99,
      });
      await title.fill(' ');
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(title).toBeFocused();
      await expect(title).toHaveAttribute('aria-invalid', 'true');
      await expect(title).toHaveAccessibleDescription(label('invalidTitleEn'));
      expect(writes).toEqual([]);
      const raw = '  Updated product  ';
      await title.fill(raw);
      const number = new Intl.NumberFormat(locale);
      const counter = (used: number, limit: number) =>
        `${number.format(used)} / ${number.format(limit)}`;
      await expect(
        title.locator('..').getByText(counter(raw.trim().length, 300), { exact: true })
      ).toBeVisible();
      const description = page.locator('#catalogue-descriptionEn');
      const details = page.locator('details').filter({ has: description });
      const disclosure = details.locator('summary');
      await expect(description).toBeHidden();
      await expect(disclosure).toHaveAccessibleName(label('descriptionEn'));
      await disclosure.press('Enter');
      await expect(description).toHaveValue(catalogueProduct().description.en);
      const example = tCatalogue('descriptionExample_consultation', 'en');
      await expect(description).toHaveAccessibleDescription(example);
      await description.fill('x'.repeat(4000));
      await expect(details.getByText(counter(4000, 4000), { exact: true })).toBeVisible();
      await description.fill('x'.repeat(4001));
      await expect(details.getByText(counter(4001, 4000), { exact: true })).toHaveClass(
        /text-destructive/
      );
      await disclosure.press('Enter');
      await expect(description).toBeHidden();
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(description).toBeFocused();
      await expect(description).toHaveAccessibleDescription(
        `${label('invalidDescription')} ${example}`
      );
      expect(writes).toEqual([]);
      await description.fill(catalogueProduct().description.en);
      await disclosure.press('Enter');
      await expect(description).toBeHidden();
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      const dialog = page.getByRole('dialog');
      const confirm = () =>
        dialog.getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true });
      await expect(title).toBeDisabled();
      const review = dialog.getByTestId('catalogue-save-review');
      const titleRow = review.getByText(label('titleEn'), { exact: true }).locator('..');
      await expect(titleRow).toContainText(catalogueProduct().title.en);
      await expect(titleRow).toContainText('Updated product');
      await expect(review.getByText(label('descriptionEn'), { exact: true })).toHaveCount(0);
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(title).toBeFocused();
      await expect(title).toHaveValue(raw);
      await expect(page.locator('body')).not.toContainText('private backend text');
      phase = 'mismatch';
      await title.fill(raw + ' ');
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await confirm().click();
      await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
      await expect(confirm()).toBeDisabled();
      await expect(title).toHaveValue(raw + ' ');
      await dialog.getByRole('button', { name: label('refresh'), exact: true }).click();
      await expect(dialog).toBeHidden();
      expect(writes).toHaveLength(2);
      await expect(title).toHaveValue(raw + ' ');
      phase = 'success';
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(`/admin/catalogue/consultation/${id}`);
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: label('saved') })
      ).toBeVisible();
      expect(writes).toEqual(
        Array(3).fill({
          title: { fa: catalogueProduct().title.fa, en: 'Updated product' },
          description: catalogueProduct().description,
          categories: [],
        })
      );
      await page.getByRole('link', { name: label('addPrice'), exact: true }).click();
      const price = page.locator('#catalogue-price');
      await price.fill('1e3');
      await page.getByRole('button', { name: label('savePrice'), exact: true }).click();
      await expect(price).toBeFocused();
      await expect(price).toHaveAccessibleDescription(label('invalidPrice'));
      const amount = locale === 'fa' ? ' ۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳ ' : ' 9,007,199,254,740,993 ';
      const toman = locale === 'fa' ? '۹۰۰٬۷۱۹٬۹۲۵٬۴۷۴٬۰۹۹٫۳' : '900,719,925,474,099.3';
      await price.fill(amount);
      await expect(price).toHaveAccessibleDescription(new RegExp(toman.replace('.', '\\.')));
      await page.getByRole('radio', { name: label('schedule'), exact: true }).check();
      const clock = page.locator('#catalogue-time');
      await clock.fill(locale === 'fa' ? '۱۴۳۵' : '14:35');
      await expect(clock).toHaveValue('14:35');
      await page.getByRole('radio', { name: label('applyNow'), exact: true }).check();
      await page.getByRole('button', { name: label('savePrice'), exact: true }).click();
      const priceReview = dialog.locator('dl');
      await expect(priceReview).toContainText(catalogueProduct().title[locale]);
      await expect(priceReview.getByText(label('currentPrice'), { exact: true })).toBeVisible();
      const newPrice = priceReview
        .getByText(label('newPrice'), { exact: true })
        .locator('..')
        .locator('dd');
      await expect(newPrice).toContainText(
        locale === 'fa' ? '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳' : '9,007,199,254,740,993'
      );
      await expect(newPrice).toContainText(toman);
      await expect(
        priceReview.getByText(label('afterConfirmation'), { exact: true })
      ).toBeVisible();
      expect(writes).toHaveLength(3);
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(price).toBeFocused();
      await expect(price).toHaveValue(amount);
      priceField = false;
      await price.fill(amount + ' ');
      await page.getByRole('button', { name: label('savePrice'), exact: true }).click();
      await confirm().click();
      await expect(dialog).toBeHidden();
      expect(writes.slice(3)).toEqual(Array(2).fill({ price: '9007199254740993' }));
      await page.getByRole('link', { name: label('editProduct'), exact: true }).click();
      await title.fill('Draft before denial');
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && dark && test.info().project.name === 'mobile-safari')
        await page.screenshot({
          path: '/tmp/barghsa-catalogue-forms-fa-dark-mobile.png',
          fullPage: true,
        });
      phase = 'denied';
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('alert')).toContainText(label('denied'));
      await expect(
        page.locator('form').filter({ hasNot: page.locator('#product-search') })
      ).toHaveCount(0);
      await expect(page.getByRole('form', { name: label('listFilters'), exact: true })).toHaveCount(
        0
      );
      await expect(page.getByRole('main')).not.toContainText('Sample product');
    });
  }
for (const locale of ['en', 'fa'] as const)
  test(`catalogue unavailable validation preserves drafts (${locale})`, async ({ page }) => {
    await setup(page, locale, false);
    await reads(page);
    const manifest = await productionManifest();
    await page.route('**/' + manifest['src/lib/catalogue-form-schemas.ts'].file, (route) =>
      route.abort()
    );
    const label = (key: string) => tCatalogue(key, locale);
    await page.goto('/admin/catalogue');
    await page.getByRole('link', { name: label('add'), exact: true }).click();
    const initialPrice = page.locator('#catalogue-initial-price');
    await expect(initialPrice).toHaveAccessibleDescription(label('unset'));
    await initialPrice.fill('1500001');
    await expect(initialPrice).toHaveAccessibleDescription(
      locale === 'fa' ? /۱۵۰٬۰۰۰٫۱/ : /150,000\.1/
    );
    await page.locator('#catalogue-titleFa').fill('محصول');
    await page.locator('#catalogue-titleEn').fill('Keep draft');
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(label('validationUnavailable'));
    await expect(page.locator('#catalogue-titleEn')).toHaveValue('Keep draft');
    await expect(initialPrice).toHaveValue('1500001');
    await expect(page.locator('#catalogue-titleEn')).toBeEnabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
test('catalogue delayed validator blocks duplicate submits and ignores a changed rule basis', async ({
  page,
}) => {
  await setup(page, 'en', false);
  await reads(page);
  const manifest = await productionManifest();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/' + manifest['src/lib/catalogue-form-schemas.ts'].file, async (route) => {
    await pending;
    await route.continue();
  });
  let changed = false;
  await page.route(`**${base}/${id}/rule-references`, (route) =>
    route.fulfill({ json: { ...catalogueReferences, vatOverride: changed } })
  );
  await page.goto('/admin/catalogue');
  await page.getByRole('link', { name: 'Edit Sample product' }).click();
  await page.locator('#catalogue-titleEn').fill(' ');
  await page.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(page.locator('#catalogue-titleEn')).toBeDisabled();
  await page.getByRole('form', { name: 'Product editor' }).evaluate((form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  changed = true;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('note')).toContainText('VAT');
  release();
  await expect(page.locator('#catalogue-titleEn')).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#catalogue-titleEn')).toHaveValue(' ');
  await expect(page.locator('#catalogue-titleEn')).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('button', { name: 'Save product', exact: true }).click();
  await expect(page.locator('#catalogue-titleEn')).toBeFocused();
  await expect(page.locator('#catalogue-titleEn')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('catalogue scheduled prices reject DST gaps, invalidate changed zones and verify future history', async ({
  page,
}) => {
  await setFixedCalendarTime(page, new Date('2026-03-07T12:00:00Z'));
  await setup(page, 'en', false);
  await reads(page);
  let zone = 'America/New_York';
  const latest = '2026-03-08T06:30:00.000Z';
  await page.route(`**${base}/${id}`, (route) =>
    route.fulfill({
      json: {
        ...catalogueDetail(),
        priceHistory: [
          { id: 'booked', price: '1250000', effectiveFrom: latest, effectiveUntil: null },
        ],
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: zone } })
  );
  const writes: { price: string; effectiveFrom: string }[] = [];
  await page.route(`**${base}/${id}/prices`, (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    return route.fulfill({
      json: {
        ...catalogueDetail(),
        priceHistory: [
          {
            id: 'future',
            price: body.price,
            effectiveFrom: body.effectiveFrom,
            effectiveUntil: null,
          },
        ],
      },
    });
  });
  await page.goto('/admin/catalogue');
  await page.getByRole('link', { name: 'Sample product', exact: true }).click();
  await page.getByRole('link', { name: 'Add price version', exact: true }).click();
  const now = page.getByRole('radio', { name: 'Apply after confirmation' });
  const schedule = page.getByRole('radio', { name: 'Use a specific effective date' });
  const editor = page.getByRole('form', { name: 'Price editor' });
  const save = editor.getByRole('button', { name: 'Save price', exact: true });
  const proposedPrice = editor.locator('#catalogue-price');
  const priceChange = editor.locator('dl').filter({
    hasText: tCatalogue('scheduledPriceChange', 'en'),
  });
  await expect(editor.locator('time')).toHaveAttribute('datetime', latest);
  await expect(now).toBeChecked();
  await expect(now).toHaveAccessibleDescription(tCatalogue('immediate', 'en'));
  await expect(schedule).toHaveAccessibleDescription(tCatalogue('scheduledHelp', 'en'));
  await proposedPrice.fill('۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳');
  await expect(priceChange).toHaveCount(0);
  await save.click();
  await expect(now).toBeFocused();
  await expect(now).toHaveAttribute('aria-invalid', 'true');
  await expect(editor.getByText(tCatalogue('priceAlreadyScheduled', 'en'))).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toEqual([]);
  await schedule.check();
  await save.click();
  await expect(page.locator('#catalogue-date')).toBeFocused();
  await page.locator('#catalogue-date').click();
  await expect(page.getByRole('dialog').getByRole('button', { name: /March 7th/ })).toBeDisabled();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /March 8th/ })
    .click();
  await page.locator('#catalogue-time').fill('01:30');
  await save.click();
  await expect(editor.getByText(tCatalogue('priceBeforeLatest', 'en'))).toBeVisible();
  await expect(page.locator('#catalogue-date')).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('#catalogue-time').fill('02:30');
  await page.getByRole('button', { name: 'Save price', exact: true }).click();
  await expect(page.locator('#catalogue-date')).toHaveAttribute('aria-invalid', 'true');
  expect(writes).toEqual([]);
  await page.locator('#catalogue-time').fill('03:30');
  await proposedPrice.fill('1200000');
  await expect(priceChange).toContainText(tCatalogue('priceDecrease', 'en'));
  await expect(priceChange).toContainText('50,000');
  await proposedPrice.fill('1250000');
  await expect(priceChange).toContainText(tCatalogue('priceUnchanged', 'en'));
  await proposedPrice.fill('۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳');
  await expect(priceChange).toContainText('9,007,199,253,490,993');
  await expect(priceChange).toContainText('900,719,925,349,099.3');
  await page.getByRole('button', { name: 'Save price', exact: true }).click();
  const review = page.getByRole('dialog');
  await expect(
    review.getByText(tCatalogue('priceBeforeChange', 'en'), { exact: true }).locator('..')
  ).toContainText('1,250,000');
  await expect(
    review.getByText(tCatalogue('priceIncrease', 'en'), { exact: true }).locator('..')
  ).toContainText('9,007,199,253,490,993');
  expect(writes).toEqual([]);
  await expect(review.locator('time')).toHaveAttribute('datetime', '2026-03-08T07:30:00.000Z');
  await expect(review.getByText('America/New_York', { exact: true })).toBeVisible();
  zone = 'Asia/Tokyo';
  await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#catalogue-price')).toHaveValue('۹۰۰۷۱۹۹۲۵۴۷۴۰۹۹۳');
  await expect(priceChange).toHaveCount(0);
  await expect(page.locator('#catalogue-date')).toContainText('Choose');
  await page.locator('#catalogue-date').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /March 9th/ })
    .click();
  await page.getByRole('button', { name: 'Save price', exact: true }).click();
  await expect(review.locator('time')).toHaveAttribute('datetime', '2026-03-08T18:30:00.000Z');
  await expect(review.getByText('Asia/Tokyo', { exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(writes).toEqual([
    { price: '9007199254740993', effectiveFrom: '2026-03-08T18:30:00.000Z' },
  ]);
});

for (const locale of ['en', 'fa'] as const) {
  for (const type of catalogueTypes) {
    test(`rechecks a ${type} schedule after a newer price is loaded (${locale})`, async ({
      page,
    }) => {
      await setFixedCalendarTime(page, new Date('2027-01-15T08:00:00Z'));
      await setup(page, locale, locale === 'fa');
      const label = (key: string) => tCatalogue(key, locale);
      const early = {
        id: 'early',
        price: '1250000',
        effectiveFrom: '2027-01-16T11:30:00.000Z',
        effectiveUntil: null,
      };
      const latest = {
        id: 'latest',
        price: '1400000',
        effectiveFrom: '2027-01-17T11:30:00.000Z',
        effectiveUntil: null,
      };
      let record = { ...catalogueDetail(type), priceHistory: [early] };
      let references = catalogueReferences;
      const writes: unknown[] = [];
      await page.route(`**${base}/${id}`, (route) => route.fulfill({ json: record }));
      await page.route(`**${base}/${id}/rule-references`, (route) =>
        route.fulfill({ json: references })
      );
      await page.route(`**/api/admin/catalogue/saving-plans/${id}/configuration`, (route) =>
        route.fulfill({ json: catalogueConfig })
      );
      await page.route(`**${base}/${id}/prices`, (route) => {
        const body = route.request().postDataJSON();
        writes.push(body);
        record = { ...record, priceHistory: [{ id: 'confirmed', ...body, effectiveUntil: null }] };
        return route.fulfill({ json: record });
      });
      await page.goto(`/admin/catalogue/${type}/${id}/prices/new`);
      const form = page.getByRole('form', { name: label('priceEditor'), exact: true });
      const field = form.locator('#catalogue-price');
      const date = form.locator('#catalogue-date');
      const time = form.locator('#catalogue-time');
      const save = form.getByRole('button', { name: label('savePrice'), exact: true });
      const refresh = page.getByRole('button', { name: label('refresh'), exact: true });
      const raw = locale === 'fa' ? '۱٬۶۰۰٬۰۰۵' : '1,600,005';
      const recovery = form.getByRole('alert').filter({ hasText: label('savedPriceChanged') });
      await form.getByRole('radio', { name: label('schedule'), exact: true }).check();
      await field.fill(raw);
      await form
        .getByRole('button', {
          name: `${label('date')} · ${settingsDateEntryText[locale].manual}`,
          exact: true,
        })
        .click();
      await date.fill('2027-01-17');
      await time.fill('14:00');
      await form.getByRole('link', { name: label('cancel'), exact: true }).click();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      await leave.getByRole('button', { name: formNavigationText('keepEditing', locale) }).click();
      await expect(field).toHaveValue(raw);
      await expect(date).toHaveValue('2027-01-17');

      const refreshed = page.waitForResponse((response) =>
        response.url().endsWith(`${base}/${id}/rule-references`)
      );
      references = { ...catalogueReferences, vatOverride: true };
      await refresh.click();
      await refreshed;
      await expect(save).toBeEnabled();
      await expect(field).toHaveValue(raw);
      await expect(recovery).toHaveCount(0);

      record = { ...record, priceHistory: [latest] };
      await refresh.click();
      await expect(recovery).toBeVisible();
      await expect(form.locator('time')).toHaveAttribute('datetime', latest.effectiveFrom);
      await expect(field).toHaveValue(raw);
      await expect(date).toHaveValue('2027-01-17');
      await expect(time).toHaveValue('14:00');
      await expect(save).toBeDisabled();
      await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toEqual([]);

      await recovery
        .getByRole('button', { name: formNavigationText('keepChanges', locale) })
        .click();
      await expect(date).toHaveAccessibleDescription(new RegExp(label('priceBeforeLatest')));
      await save.click();
      await expect(date).toBeFocused();
      await expect(date).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toEqual([]);
      await time.fill('15:30');
      await save.click();
      const review = page.getByRole('dialog');
      await expect(review.locator('time')).toHaveAttribute('datetime', '2027-01-17T12:00:00.000Z');
      await expect(
        review.getByText(label('priceBeforeChange'), { exact: true }).locator('..')
      ).toContainText(new Intl.NumberFormat(locale).format(1400000));
      await review
        .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
        .click();
      await expect(page).toHaveURL(`/admin/catalogue/${type}/${id}`);
      expect(writes).toEqual([{ price: '1600005', effectiveFrom: '2027-01-17T12:00:00.000Z' }]);
    });
  }
}

test('discarding a price draft leaves the refreshed current price in view', async ({ page }) => {
  await setup(page, 'en', false);
  await reads(page);
  let record = catalogueDetail();
  await page.route(`**${base}/${id}`, (route) => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: record });
  });
  await page.goto(`/admin/catalogue/consultation/${id}/prices/new`);
  const form = page.getByRole('form', { name: 'Price editor', exact: true });
  const field = form.locator('#catalogue-price');
  const recovery = form.getByRole('alert').filter({ hasText: 'The saved price changed' });
  await field.fill('18,000');
  record = { ...record, price: '17000' };
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(recovery).toBeVisible();
  await expect(field).toHaveValue('18,000');
  await expect(form.getByRole('radio', { name: 'Apply after confirmation' })).toBeChecked();
  await recovery.getByRole('button', { name: 'Discard changes', exact: true }).click();
  await expect(field).toHaveValue('');
  await expect(form.getByText('Current price', { exact: true }).locator('..')).toContainText(
    '17,000'
  );
  await form.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(`/admin/catalogue/consultation/${id}`);
});

test('electricity prices offer direct date entry and preserve the same-price scheduling path in Persian', async ({
  page,
}) => {
  await setFixedCalendarTime(page, new Date('2027-01-15T08:00:00Z'));
  await setup(page, 'fa', false);
  await reads(page);
  const label = (key: string) => tCatalogue(key, 'fa');
  const booked = '2027-01-17T11:30:00.000Z';
  let product = {
    ...catalogueDetail('electricity'),
    priceHistory: [{ id: 'booked', price: '1250000', effectiveFrom: booked, effectiveUntil: null }],
  };
  await page.route(`**${base}/${id}`, (route) => route.fulfill({ json: product }));
  const writes: { price: string; effectiveFrom: string }[] = [];
  await page.route(`**${base}/${id}/prices`, (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    product = {
      ...product,
      priceHistory: [{ id: 'next', ...body, effectiveUntil: null }],
    };
    return route.fulfill({ json: product });
  });
  await page.goto(`/admin/catalogue/electricity/${id}/prices/new`);
  const editor = page.getByRole('form', { name: label('priceEditor'), exact: true });
  const save = editor.getByRole('button', { name: label('savePrice'), exact: true });
  const price = editor.locator('#catalogue-price');
  const date = editor.locator('#catalogue-date');
  const time = editor.locator('#catalogue-time');
  const day = (value: string) => page.locator(`td[data-day="${value}"] button`);
  await expect(editor.getByText(label('latestScheduledPrice'), { exact: true })).toBeVisible();
  await editor.getByRole('radio', { name: label('schedule'), exact: true }).check();
  await price.fill('۱۲۵۰۰۰۰');
  await date.click();
  await expect(day('۱۴۰۵-۱۰-۲۶')).toBeEnabled();
  await page.keyboard.press('Escape');
  await price.fill('۱۳۰۰۰۰۰');
  await date.click();
  await expect(day('۱۴۰۵-۱۰-۲۶')).toBeDisabled();
  await day('۱۴۰۵-۱۰-۲۷').click();
  const mode = (name: string) =>
    editor.getByRole('button', { name: `${label('date')} · ${name}`, exact: true });
  await mode(settingsDateEntryText.fa.manual).click();
  await expect(date).toBeFocused();
  await expect(date).toHaveValue('2027-01-17');
  await expect(date).toHaveAttribute('min', '2027-01-17');
  await expect(time).toHaveAccessibleDescription(new RegExp(label('sameDayPriceTime')));
  await date.fill('2027-01-16');
  await time.fill('1501');
  await save.click();
  await expect(date).toBeFocused();
  await expect(date).toHaveAccessibleDescription(label('priceBeforeLatest'));
  expect(writes).toEqual([]);
  await date.fill('2027-01-17');
  await mode(settingsDateEntryText.fa.calendar).click();
  await expect(date).toBeFocused();
  await save.click();
  const review = page.getByRole('dialog');
  await expect(review.locator('time')).toHaveAttribute('datetime', '2027-01-17T11:31:00.000Z');
  await review
    .getByRole('button', { name: confirmationText('confirm', 'fa'), exact: true })
    .click();
  await expect(review).toBeHidden();
  expect(writes).toEqual([{ price: '1300000', effectiveFrom: '2027-01-17T11:31:00.000Z' }]);
});
