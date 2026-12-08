import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { fullNavigation } from './navigation-fixture';
import { tVat } from '../../../packages/i18n/src/vat';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import { setFixedCalendarTime } from './fixed-calendar-time';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import {
  vatRate,
  electricityVatRate,
  vatProduct,
  vatOverride,
} from '../src/test/vat-catalogue-fixtures';
async function setup(page: Page, locale: 'fa' | 'en', darkMode: boolean) {
  await page.addInitScript((locale) => localStorage.setItem('barghsa.locale', locale), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        operatingContext: 'staff',
        canSwitchContext: true,
        requiresTosAcceptance: false,
        navigation: fullNavigation('staff'),
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        appTitleFa: 'امور مالی',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode,
        numberStyle: locale === 'fa' ? 'persian' : 'western',
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
}

async function catalogue(page: Page) {
  await page.route('**/api/admin/finance/vat/overrides', (route) =>
    route.fulfill({ json: [vatOverride] })
  );
  await page.route('**/api/admin/finance/vat/products', (route) =>
    route.fulfill({ json: [vatProduct] })
  );
}

for (const locale of ['en', 'fa'] as const) {
  const list = '/admin/vat';
  const rate = `${list}/rates/${vatRate.id}`;
  const override = `${list}/overrides/${vatOverride.id}`;
  for (const { kind, path, destination } of [
    { kind: 'rate', path: `${list}/rates/new`, destination: list },
    { kind: 'override', path: `${list}/overrides/new`, destination: list },
    { kind: 'end', path: `${rate}/end`, destination: rate },
    { kind: 'end', path: `${override}/end`, destination: override },
  ]) {
    test(`VAT draft remains available when leaving ${path} (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.clock.setFixedTime(new Date('2026-11-26T11:30:00Z'));
      await setup(page, locale, false);
      await catalogue(page);
      await page.route('**/api/admin/finance/vat', (route) =>
        route.fulfill({ json: [vatRate, electricityVatRate] })
      );
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/finance/vat') && request.method() !== 'GET')
          writes++;
      });
      const label = (key: string) => tVat('admin.vat.' + key, locale);
      const main = page.getByRole('main');
      const form = main.getByRole('form', { name: label('editor'), exact: true });
      const cancel = form.getByRole('button', { name: label('cancel'), exact: true });
      const back = main.locator(`nav a[href="${destination}"]`).first();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });
      const field = form.locator(
        kind === 'rate' ? '#vat-percent' : kind === 'override' ? '#vat-product' : '#vat-time'
      );
      const expected =
        kind === 'rate'
          ? locale === 'fa'
            ? '۷٫۲۵'
            : '7.25'
          : kind === 'override'
            ? vatProduct.title[locale]
            : '14:35';

      await page.goto(path);
      await expect(back).toBeVisible();
      if (kind === 'end') {
        await form.getByRole('radio', { name: label('scheduleEnd'), exact: true }).check();
        await field.fill(locale === 'fa' ? '۱۴۳۵' : expected);
      } else {
        await field.fill(expected);
        if (kind === 'override')
          await page.getByRole('option', { name: expected, exact: true }).click();
      }
      await expect(cancel).toBeInViewport();
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      await expect(field).toHaveValue(expected);
      await back.click();
      await discard.click();
      await expect(page).toHaveURL(destination);
      await expect(form).toHaveCount(0);
      const summaryHeading =
        destination === list
          ? label('title')
          : destination === rate
            ? label('category.hardware')
            : vatProduct.title[locale];
      await expect(main.getByRole('heading', { name: summaryHeading, level: 1 })).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(path);
      await cancel.click();
      await expect(page).toHaveURL(destination);
      expect(writes).toBe(0);
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  const copy = (key: string) => tVat('admin.vat.' + key, locale);
  const start = '2026-11-26T11:30:00.000Z';
  for (const route of [
    { kind: 'rate', path: '/admin/vat/rates/new', ending: false },
    { kind: 'override', path: '/admin/vat/overrides/new', ending: false },
    { kind: 'rate', path: `/admin/vat/rates/${electricityVatRate.id}/end`, ending: true },
    { kind: 'override', path: `/admin/vat/overrides/${vatOverride.id}/end`, ending: true },
  ]) {
    test(`VAT schedule corrects the date and time at the saved start boundary on ${route.path} (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await setFixedCalendarTime(page, new Date('2026-11-26T12:00:00Z'));
      await setup(page, locale, locale === 'fa');
      await catalogue(page);
      await page.route('**/api/admin/finance/vat', (request) =>
        request.fulfill({ json: [vatRate, { ...electricityVatRate, effectiveFrom: start }] })
      );
      await page.route('**/api/admin/finance/vat/overrides', (request) =>
        request.fulfill({ json: [{ ...vatOverride, effectiveFrom: start }] })
      );
      let writes = 0;
      page.on('request', (request) => {
        if (request.method() !== 'GET' && request.url().includes('/api/admin/finance/vat'))
          writes++;
      });
      await page.goto(route.path);
      const form = page.getByRole('form', { name: copy('editor'), exact: true });
      const timing = form.getByRole('radio', {
        name: copy(route.ending ? 'scheduleEnd' : 'schedule'),
        exact: true,
      });
      await expect(timing).toBeEnabled();
      if (!route.ending && route.kind === 'rate') {
        await form.locator('#vat-percent').fill('7.25');
      } else if (!route.ending) {
        await form.locator('#vat-product').click();
        await page.getByRole('option', { name: vatProduct.title[locale], exact: true }).click();
        await form.locator('#vat-rate').click();
        await page.getByRole('option', { name: new RegExp(copy('category.electricity')) }).click();
      }
      await timing.check();
      const date = form.locator('#vat-date');
      const time = form.locator('#vat-time');
      await expect(date).toHaveAccessibleDescription(new RegExp(copy('scheduleAfter')));
      await expect(form.locator('#vat-after time')).toHaveAttribute('datetime', start);
      await date.click();
      const calendar = page.getByRole('grid');
      await expect(calendar.locator('td:has(+ .rdp-today) button')).toBeDisabled();
      await calendar.locator('.rdp-today button').click();
      await date.press('ArrowDown');
      await calendar.getByRole('gridcell', { selected: true }).getByRole('button').click();
      const selectedDate = form.locator('#vat-date-selected-date');
      await expect(selectedDate).toHaveAttribute('datetime', '2026-11-26');
      await expect(date).toHaveAttribute('aria-describedby', /vat-date-selected-date/);
      const dateLabel = copy(route.ending ? 'endDate' : 'date');
      const mode = (name: string) =>
        form.getByRole('button', { name: `${dateLabel} · ${name}`, exact: true });
      await mode(settingsDateEntryText[locale].manual).click();
      await expect(date).toBeFocused();
      await expect(date).toHaveAttribute('min', '2026-11-26');
      await expect(date).toHaveValue('2026-11-26');
      await date.fill('2026-11-25');
      await time.fill(locale === 'fa' ? '۱۵۰۰' : '15:00');
      const submit = form.getByRole('button', {
        name: copy(route.ending ? 'end' : 'save'),
        exact: true,
      });
      await submit.click();
      await expect(date).toBeFocused();
      await expect(date).toHaveAccessibleDescription(
        new RegExp(`${copy('scheduleAfter')}.*${copy('scheduleLaterDate')}`)
      );
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await date.fill('2026-11-26');
      await mode(settingsDateEntryText[locale].calendar).click();
      await expect(date).toBeFocused();
      await submit.click();
      await expect(time).toBeFocused();
      await expect(time).toHaveAttribute('aria-invalid', 'true');
      await expect(time).toHaveAccessibleDescription(
        new RegExp(`${copy('scheduleAfter')}.*${copy('scheduleLaterTime')}`)
      );
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(time).toHaveValue('15:00');
      await time.fill(locale === 'fa' ? '۱۵۰۱' : '15:01');
      await expect(time).not.toHaveAttribute('aria-invalid', 'true');
      await submit.click();
      const review = page.getByRole('dialog');
      await expect(review).toContainText('Asia/Tehran');
      await expect(review).toContainText(locale === 'fa' ? '۱۵:۰۱:۰۰' : '3:01:00 PM');
      if (!route.ending) {
        await review
          .getByRole('button', { name: workspaceText('team.cancel', locale), exact: true })
          .click();
        if (route.kind === 'rate') await form.locator('#vat-percent').fill('9');
        else {
          await form.locator('#vat-rate').click();
          await page.getByRole('option', { name: new RegExp(copy('category.hardware')) }).click();
        }
        await expect(form.locator('#vat-after')).toHaveCount(0);
        await time.fill(locale === 'fa' ? '۱۵۰۰' : '15:00');
        await submit.click();
        await expect(review).toContainText(copy('confirmUnchanged'));
      }
      expect(writes).toBe(0);
    });
  }
}

test('VAT override checks linked rates at the requested start and explains a later start', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-26T11:30:00Z'));
  await setup(page, 'en', false);
  await catalogue(page);
  const later = {
    ...vatRate,
    id: '01900000-0000-7000-8000-000000000005',
    category: 'product_override',
    effectiveFrom: '2026-11-26T15:30:00.000Z',
    status: 'scheduled',
  };
  const ended = {
    ...electricityVatRate,
    effectiveUntil: '2026-11-26T10:30:00.000Z',
    status: 'expired',
  };
  const expiring = { ...vatRate, effectiveUntil: '2026-11-26T13:30:00.000Z' };
  await page.route('**/api/admin/finance/vat', (route) =>
    route.fulfill({ json: [expiring, later, ended] })
  );
  await page.goto('/admin/vat');
  await page.getByRole('link', { name: 'Add product override', exact: true }).click();
  const product = page.locator('#vat-product');
  await product.click();
  await product.fill('no such product');
  await expect(page.getByText('No products match your search.', { exact: true })).toBeVisible();
  await product.fill('meter');
  await expect(page.getByRole('option', { name: vatProduct.title.en, exact: true })).toBeVisible();
  await product.press('Enter');
  await expect(product).toHaveValue(vatProduct.title.en);
  const rates = page.locator('#vat-rate');
  const availableRate = page.getByRole('option', { name: /Hardware/ });
  const laterRate = page.getByRole('option', { name: /Product-specific rate/ });
  await rates.click();
  await rates.fill('9');
  await expect(page.getByRole('option', { name: /Electricity/ })).toBeDisabled();
  await expect(laterRate).toHaveAccessibleDescription(/Starts later/);
  await laterRate.click();
  const preview = page.getByTestId('config-preview');
  await expect(preview).toContainText('Product override');
  await expect(preview).toContainText('The selected rate starts later than the override.');
  const save = page.getByRole('button', { name: 'Save rate', exact: true });
  await save.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Review product override' })).toBeFocused();
  await expect(dialog.getByText(vatProduct.title.en, { exact: true })).toBeVisible();
  await expect(dialog).toContainText('9% · Product-specific rate');
  await expect(dialog).toContainText('Selected rate starts later');
  await expect(dialog).toContainText('Asia/Tehran');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await rates.click();
  await availableRate.click();
  await expect(preview).toContainText('Selected rate ends');
  await expect(preview).toContainText(tVat('admin.vat.confirmUnchanged', 'en'));

  await page.getByRole('radio', { name: 'Use a specific effective date' }).check();
  await page.getByRole('combobox', { name: 'Effective date', exact: true }).click();
  await page
    .getByRole('grid')
    .getByRole('button', { name: /November 26/ })
    .click();
  await page.locator('#vat-time').fill('22:00');
  await expect(rates).toHaveValue(/Hardware/);
  await rates.click();
  await expect(availableRate).toBeDisabled();
  await expect(laterRate).toHaveAccessibleDescription(/Available at start/);
  await rates.press('Escape');
  await save.click();
  await expect(rates).toBeFocused();
  await expect(rates).toHaveAccessibleDescription(/The selected rate is not eligible/);
  await expect(dialog).toHaveCount(0);
  await rates.click();
  await laterRate.click();
  await save.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('Selected rate starts later');
});
test('VAT delayed validation locks duplicate submits and rejects a changed financial basis', async ({
  page,
}) => {
  await setup(page, 'en', false);
  await catalogue(page);
  const manifest = (await productionManifest()) as Record<string, { file: string }>;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/' + manifest['src/lib/vat-form-schema.ts']!.file, async (route) => {
    await pending;
    await route.continue();
  });
  let changed = false,
    writes = 0;
  await page.route('**/api/admin/finance/vat', (route) => {
    if (route.request().method() === 'POST') writes++;
    return route.fulfill({
      json: [vatRate, { ...electricityVatRate, rateBasisPoints: changed ? 700 : 900 }],
    });
  });
  await page.goto('/admin/vat');
  await page.getByRole('link', { name: 'Add rate', exact: true }).click();
  await page.locator('#vat-percent').fill(' 7.25 ');
  await page.getByRole('button', { name: 'Save rate', exact: true }).click();
  await expect(page.locator('#vat-percent')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Checking…', exact: true })).toBeDisabled();
  await page.getByRole('form').evaluate((form) => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  changed = true;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByTestId('config-preview')).toContainText('7%');
  release();
  await expect(page.locator('#vat-percent')).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#vat-percent')).toHaveValue(' 7.25 ');
  expect(writes).toBe(0);
  await page.getByRole('button', { name: 'Save rate', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    const label = (key: string) => tVat('admin.vat.' + key, locale);
    test(`VAT forms validate, focus, freeze and verify writes (${locale}, dark=${dark})`, async ({
      page,
    }) => {
      await setup(page, locale, dark);
      await catalogue(page);
      let phase: 'stepup' | 'mismatch' | 'success' = 'stepup';
      let verified = false;
      let published = false;
      const writes: unknown[] = [];
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return route.fulfill({ json: {} });
      });
      await page.route('**/api/admin/finance/vat', (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({
            json: [
              vatRate,
              electricityVatRate,
              ...(published
                ? [{ ...electricityVatRate, id: 'new-rate', rateBasisPoints: 725 }]
                : []),
            ],
          });
        const body = route.request().postDataJSON();
        writes.push(body);
        if (phase === 'stepup' && !verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        if (phase === 'stepup')
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['percent'],
                message: 'private backend text',
              },
            },
          });
        if (phase === 'success') published = true;
        return route.fulfill({
          status: 201,
          json: {
            ...electricityVatRate,
            id: 'new-rate',
            rateBasisPoints: phase === 'mismatch' ? 726 : 725,
          },
        });
      });
      await page.goto('/admin/vat');
      await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*dark)/);
      await page.getByRole('link', { name: label('addRate'), exact: true }).click();
      const percent = page.locator('#vat-percent');
      await expect(percent).toHaveAttribute('aria-required', 'true');
      await expect(percent).toHaveAccessibleDescription(label('percentHelp'));
      await expect(page.locator('#vat-category')).toHaveAttribute('aria-required', 'true');
      await percent.fill('1.234');
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(percent).toBeFocused();
      await expect(percent).toHaveAttribute('aria-invalid', 'true');
      await expect(percent).toHaveAccessibleDescription(
        `${label('percentHelp')} ${label('invalidPercent')}`
      );
      await expect(page.getByRole('alert')).toContainText(label('invalidPercent'));
      expect(writes).toEqual([]);
      const raw = locale === 'fa' ? '۰۷٫۲۵' : ' 7.25 ';
      await percent.fill(raw);
      const timing = page.getByRole('group', { name: label('recordWindow'), exact: true });
      await expect(timing).toHaveAccessibleDescription(`${label('timezone')} Asia/Tehran`);
      const immediate = timing.getByRole('radio', {
        name: label('afterConfirmation'),
        exact: true,
      });
      const schedule = timing.getByRole('radio', { name: label('schedule'), exact: true });
      await expect(immediate).toBeChecked();
      await schedule.check();
      const scheduledDate = page.getByRole('combobox', { name: label('date'), exact: true });
      const scheduledTime = page.locator('#vat-time');
      await expect(scheduledDate).toHaveAttribute('aria-required', 'true');
      await expect(scheduledTime).toHaveAttribute('aria-required', 'true');
      await scheduledTime.fill(locale === 'fa' ? '۱۴۳۵' : '14:35');
      await immediate.check();
      await expect(scheduledDate).toHaveCount(0);
      await schedule.check();
      await expect(scheduledTime).toHaveValue('14:35');
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(scheduledDate).toBeFocused();
      await expect(scheduledDate).toHaveAccessibleDescription(
        new RegExp(`${label('scheduleAfter')}.*${label('invalidDate')}`)
      );
      expect(writes).toEqual([]);
      await immediate.check();
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: label('reviewRate') })).toBeFocused();
      await expect(dialog.getByText(label('currentRate'), { exact: true })).toBeVisible();
      await expect(dialog.getByText(label('proposedRate'), { exact: true })).toBeVisible();
      const confirm = () =>
        dialog.getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true });
      await expect(percent).toBeDisabled();
      await confirm().click();
      await dialog.locator('#team-step-up-password').fill('test-only');
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(percent).toBeFocused();
      await expect(percent).toHaveValue(raw);
      expect(writes).toEqual(Array(2).fill({ category: 'electricity', rateBasisPoints: 725 }));
      await expect(page.locator('body')).not.toContainText('private backend text');
      phase = 'mismatch';
      await percent.fill(raw + ' ');
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await confirm().click();
      await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
      await expect(confirm()).toBeDisabled();
      await expect(percent).toHaveValue(raw + ' ');
      await dialog.getByRole('button', { name: label('refresh'), exact: true }).click();
      await expect(dialog).toBeHidden();
      expect(writes).toEqual(Array(3).fill({ category: 'electricity', rateBasisPoints: 725 }));
      await expect(percent).toHaveValue(raw + ' ');
      phase = 'success';
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText(label('saved'), { exact: true })).toBeVisible();
      await expect(
        page.getByRole('heading', { name: label('category.electricity'), level: 1 })
      ).toBeVisible();
      await page
        .getByRole('main')
        .getByRole('link', { name: label('title'), exact: true })
        .click();
      await page.getByRole('link', { name: label('addOverride'), exact: true }).click();
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(page.locator('#vat-product')).toBeFocused();
      await expect(page.locator('#vat-rate')).toHaveAttribute('aria-invalid', 'true');
      await page.locator('#vat-product').click();
      await page.getByRole('option', { name: vatProduct.title[locale], exact: true }).click();
      await page.locator('#vat-rate').click();
      await page.getByRole('option', { name: new RegExp(label('category.hardware')) }).click();
      await expect(page.getByTestId('config-preview')).toContainText(label('confirmUnchanged'));
      await page.route('**/api/admin/finance/vat/overrides', (route) =>
        route.fulfill(
          route.request().method() === 'GET'
            ? { json: [vatOverride] }
            : { status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }
        )
      );
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && dark && test.info().project.name === 'mobile-safari')
        await page.screenshot({
          path: '/tmp/barghsa-vat-forms-fa-dark-mobile.png',
          fullPage: true,
        });
      await page.getByRole('button', { name: label('save'), exact: true }).click();
      await expect(dialog).toContainText(label('confirmUnchanged'));
      await confirm().click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('alert')).toContainText(label('denied'));
      await expect(page.locator('form, table')).toHaveCount(0);
    });
  }
for (const locale of ['en', 'fa'] as const)
  test(`VAT unavailable validator preserves draft (${locale})`, async ({ page }) => {
    await setup(page, locale, false);
    await catalogue(page);
    const label = (key: string) => tVat('admin.vat.' + key, locale);
    const manifest = (await productionManifest()) as Record<string, { file: string }>;
    await page.route('**/' + manifest['src/lib/vat-form-schema.ts']!.file, (route) =>
      route.abort()
    );
    let writes = 0;
    await page.route('**/api/admin/finance/vat', (route) => {
      if (route.request().method() === 'POST') writes++;
      return route.fulfill({ json: [vatRate, electricityVatRate] });
    });
    await page.goto('/admin/vat');
    await page.getByRole('link', { name: label('addRate'), exact: true }).click();
    await page.locator('#vat-percent').fill(' 7.25 ');
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(label('validationUnavailable'));
    await expect(page.locator('#vat-percent')).toHaveValue(' 7.25 ');
    await expect(page.locator('#vat-percent')).toBeEnabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toBe(0);
  });

test('ending a product override previews the category window at the chosen end time', async ({
  page,
}) => {
  await setFixedCalendarTime(page, new Date('2026-11-26T11:30:00Z'));
  await setup(page, 'en', false);
  await catalogue(page);
  const changeAt = '2026-11-26T13:30:00.000Z';
  const next = {
    ...vatRate,
    id: '01900000-0000-7000-8000-000000000005',
    rateBasisPoints: 700,
    effectiveFrom: changeAt,
    status: 'scheduled',
  };
  await page.route('**/api/admin/finance/vat', (route) =>
    route.fulfill({ json: [next, { ...vatRate, effectiveUntil: changeAt }, electricityVatRate] })
  );
  await page.goto(`/admin/vat/overrides/${vatOverride.id}/end`);
  const form = page.getByRole('form', { name: tVat('admin.vat.editor', 'en'), exact: true });
  const impact = form.getByTestId('vat-ending-impact');
  await expect(impact.getByText('9% · Hardware', { exact: true })).toBeVisible();

  await form.getByRole('radio', { name: 'Schedule the end date' }).check();
  await expect(impact).toHaveCount(0);
  const date = form.getByRole('combobox', { name: 'End date', exact: true });
  await date.click();
  await page.getByRole('grid').locator('.rdp-today button').click();
  const time = form.locator('#vat-time');
  await time.fill('16:59');
  await expect(impact).toContainText('9% · Hardware');
  await time.fill('17:00');
  await expect(impact).toContainText('7% · Hardware');

  await form.getByRole('button', { name: tVat('admin.vat.end', 'en'), exact: true }).click();
  const review = page.getByRole('dialog', { name: tVat('admin.vat.reviewEnd', 'en') });
  await expect(review.getByText('7% · Hardware', { exact: true })).toBeVisible();
  await expect(review).toContainText('5:00:00 PM · Asia/Tehran');
  await expect(review).not.toContainText('9% · Hardware');
});
