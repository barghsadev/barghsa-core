import { productionManifest } from './production-manifest';
import { t } from '../../../packages/i18n/src/app';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { crmShell } from './crm-shell-fixture';
import { tCatalogue } from '../../../packages/i18n/src/catalogue';
import {
  catalogueBase as base,
  catalogueId as id,
  hardwareId,
  catalogueProduct,
  catalogueDetail,
  catalogueReferences,
  catalogueConfig,
} from '../src/test/catalogue-fixtures';
import {
  savingAgreement,
  savingAgreementConfig,
  savingInventory,
} from '../src/test/saving-catalogue-fixtures';
import type { AgreementConfig } from '../src/lib/saving-catalogue-form';
type Kind = 'agreement' | 'inventory';
async function open(page: Page, kind: Kind, label: (key: string) => string) {
  const type = kind === 'agreement' ? 'saving_plan' : 'hardware';
  const route = `/admin/catalogue/${type}/${id}/configuration`;
  await page.goto(route);
  const form = page.getByRole('main').getByRole('form', {
    name: label(kind === 'agreement' ? 'agreement' : 'inventory'),
    exact: true,
  });
  await expect(form).toHaveCount(0);
  if (kind === 'agreement') {
    await page
      .getByRole('link', { name: label('createAgreementDraft'), exact: true })
      .or(page.getByRole('link', { name: label('editAgreementDraft'), exact: true }))
      .click();
    await expect(page).toHaveURL(route + '/agreement');
  } else {
    await page.getByRole('link', { name: label('editInventory'), exact: true }).click();
    await expect(page).toHaveURL(route + '/edit');
  }
  await expect(form).toBeVisible();
  return form;
}
async function reads(page: Page, kind: Kind, savingRead: () => unknown) {
  await page.route('**/api/admin/catalogue/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === base) {
      const type = url.searchParams.get('type') as 'hardware' | 'saving_plan';
      return route.fulfill({
        json: [
          catalogueProduct(type, type === 'hardware' && kind === 'agreement' ? hardwareId : id),
        ],
      });
    }
    if (url.pathname.endsWith('/rule-references'))
      return route.fulfill({ json: catalogueReferences });
    if (url.pathname.endsWith('/configuration'))
      return route.fulfill({
        json:
          kind === 'agreement'
            ? { ...catalogueConfig, ...(savingRead() as object) }
            : catalogueConfig,
      });
    if (url.pathname.endsWith('/inventory')) return route.fulfill({ json: savingRead() });
    return route.fulfill({
      json: catalogueDetail(kind === 'agreement' ? 'saving_plan' : 'hardware'),
    });
  });
}
for (const locale of ['en', 'fa'] as const) {
  const label = (key: string) => tCatalogue(key, locale);
  const navigation = (key: Parameters<typeof formNavigationText>[0]) =>
    formNavigationText(key, locale);
  for (const hasDraft of [false, true]) {
    test(`keeps agreement terms when the saved agreement changes (${locale}, draft=${hasDraft})`, async ({
      page,
    }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      const initial = hasDraft
        ? savingAgreement
        : {
            ...savingAgreement,
            id: hardwareId,
            status: 'active' as const,
            effective_from: '2026-10-01T00:00:00.000Z',
          };
      let config: AgreementConfig = { planId: id, agreements: [initial] };
      await reads(page, 'agreement', () => config);
      const raw =
        locale === 'fa'
          ? '  تاریخ تحویل را با مشتری هماهنگ کنید.\n\nشرایط نصب پیش از تحویل بررسی می‌شود.  '
          : '  Confirm delivery with the customer.\n\nInspect the installation site before delivery.  ';
      const latest = {
        ...initial,
        title: 'Updated installation terms',
        body: 'The customer receives the installation date after inspection.',
      };
      const writes: unknown[] = [];
      await page.route(`**/api/admin/catalogue/saving-plans/${id}/agreements/draft`, (route) => {
        const payload = route.request().postDataJSON();
        writes.push(payload);
        const receipt = { ...savingAgreement, ...payload };
        config = { planId: id, agreements: hasDraft ? [receipt] : [latest, receipt] };
        return route.fulfill({ status: 201, json: receipt });
      });
      const form = await open(page, 'agreement', label);
      const section = page
        .getByRole('main')
        .getByRole('region', { name: label('agreement'), exact: true });
      const body = form.getByLabel(label('agreementBody'), { exact: true });
      const title = form.getByLabel(label('agreementTitle'), { exact: true });
      const review = form.getByRole('button', { name: label('saveAgreement'), exact: true });
      await title.fill(` ${initial.title} `);
      await body.fill(raw);
      config = { planId: id, agreements: [latest] };
      await section.getByRole('button', { name: label('refresh'), exact: true }).click();
      await expect(form.getByRole('alert')).toContainText(navigation('savedSettingsChanged'));
      await expect(body).toHaveValue(raw);
      await expect(body).toHaveAttribute('readonly', '');
      await expect(review).toBeDisabled();
      await form.getByText(label('compareSavedAgreement'), { exact: true }).click();
      await expect(
        form.getByRole('region', {
          name: label(hasDraft ? 'savedAgreementDraft' : 'activeAgreement'),
          exact: true,
        })
      ).toContainText(latest.body);
      await expect(
        form.getByRole('region', { name: label('draftAgreement'), exact: true })
      ).toContainText(raw.trim());
      await form.getByRole('button', { name: navigation('keepChanges'), exact: true }).click();
      await expect(title).toBeFocused();
      await expect(title).toHaveValue(latest.title);
      await expect(body).toHaveValue(raw);
      await review.click();
      expect(writes).toEqual([]);
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(latest.title);
      await expect(dialog).toContainText(raw.trim());
      await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
      await expect(
        form.getByRole('link', { name: label('openAgreementActivation'), exact: true })
      ).toBeFocused();
      expect(writes).toEqual([{ title: latest.title, body: raw.trim() }]);
    });
  }

  test(`rechecks a stock draft against refreshed reservations (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    let stock = { ...savingInventory, hardwareId: id };
    await reads(page, 'inventory', () => stock);
    const writes: unknown[] = [];
    await page.route(`**/api/admin/catalogue/hardware/${id}/inventory`, (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        writes.push(body);
        stock = { ...stock, ...body };
      }
      return route.fulfill({ json: stock });
    });
    const form = await open(page, 'inventory', label);
    const count = form.locator('#saving-stock-count');
    const minutes = form.locator('#saving-reservation-minutes');
    const review = form.getByRole('button', { name: label('reviewInventory'), exact: true });
    const section = page
      .getByRole('main')
      .getByRole('region', { name: label('inventory'), exact: true });
    const format = (value: number) => new Intl.NumberFormat(locale).format(value);
    await count.fill(format(4));
    await minutes.fill(` ${format(30)} `);
    stock = { ...stock, reservedCount: 5, reservationMinutes: 60 };
    await section.getByRole('button', { name: label('refresh'), exact: true }).click();
    await expect(form.getByRole('alert')).toContainText(navigation('savedSettingsChanged'));
    await expect(count).toHaveValue(format(4));
    await expect(review).toBeDisabled();
    await form.getByRole('button', { name: navigation('keepChanges'), exact: true }).click();
    await expect(minutes).toHaveValue('60');
    await review.click();
    await expect(count).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toEqual([]);
    await count.fill(format(7));
    await review.click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText(label('estimatedAvailableStock'), { exact: false })
    ).toContainText(format(2));
    await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
    await expect(count).toHaveValue('7');
    expect(writes).toEqual([{ stockTracking: true, stockCount: 7, reservationMinutes: 60 }]);
  });
}
for (const locale of ['en', 'fa'] as const)
  test(`inventory keeps saved stock separate from the editor draft (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const snapshot = { ...savingInventory, hardwareId: id, reservationMinutes: 60 };
    await reads(page, 'inventory', () => snapshot);
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT' && new URL(request.url()).pathname.endsWith('/inventory'))
        writes.push(request.url());
    });
    const label = (key: string) => tCatalogue(key, locale);
    const overview = `/admin/catalogue/hardware/${id}/configuration`;
    const editRoute = overview + '/edit';
    const filters = '?q=controller&status=active';
    await page.goto(overview + filters);
    const saved = page.getByRole('region', { name: label('currentInventory'), exact: true });
    const form = page.getByRole('form', { name: label('inventory'), exact: true });
    const number = (value: number) => new Intl.NumberFormat(locale).format(value);
    await expect(saved.getByRole('definition')).toHaveText(
      [
        snapshot.stockCount,
        snapshot.reservedCount,
        snapshot.stockCount - snapshot.reservedCount,
        snapshot.reservationMinutes,
      ].map(number)
    );
    await expect(form).toHaveCount(0);
    const edit = page.getByRole('link', { name: label('editInventory'), exact: true });
    await edit.click();
    await expect(page).toHaveURL(editRoute + filters);
    const field = form.locator('#saving-stock-count');
    const raw = locale === 'fa' ? ' ۱۲ ' : ' 12 ';
    await field.fill(raw);
    const back = page.locator(`main header a[href="${overview}${filters}"]`);
    const cancel = form.getByRole('link', { name: label('cancel'), exact: true });
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    await cancel.click();
    const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(field).toHaveValue(raw);
    await back.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL(overview + filters);
    await expect(saved.getByRole('definition').first()).toHaveText(number(snapshot.stockCount));
    await expect(form).toHaveCount(0);
    await edit.click();
    await expect(field).toHaveValue(String(snapshot.stockCount));
    await cancel.click();
    await expect(page).toHaveURL(overview + filters);
    await expect(leave).toHaveCount(0);
    expect(writes).toEqual([]);
  });
for (const locale of ['en', 'fa'] as const)
  for (const hasDraft of [false, true])
    test(`agreement exit keeps local edits separate from saved terms (${locale}, draft=${hasDraft})`, async ({
      page,
    }) => {
      await crmShell(page, locale);
      const active = {
        ...savingAgreement,
        id: hardwareId,
        title: 'Current equipment terms',
        body: 'Staff coordinate the delivery date with the customer.',
        status: 'active',
        effective_from: '2026-10-01T00:00:00Z',
      };
      await reads(page, 'agreement', () => ({
        ...savingAgreementConfig,
        agreements: hasDraft ? [active, savingAgreement] : [active],
      }));
      const writes: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST' && new URL(request.url()).pathname.includes('/agreements/'))
          writes.push(request.url());
      });
      const label = (key: string) => tCatalogue(key, locale);
      const overview = `/admin/catalogue/saving_plan/${id}/configuration`;
      const filters = '?q=delivery&status=active';
      await page.goto(overview + '/agreement' + filters);
      const form = page.getByRole('form', { name: label('agreement'), exact: true });
      const body = form.getByLabel(label('agreementBody'), { exact: true });
      const activation = form.getByRole('link', {
        name: label('openAgreementActivation'),
        exact: true,
      });
      const save = form.getByRole('button', { name: label('saveAgreement'), exact: true });
      const baseline = hasDraft ? savingAgreement.body : active.body;
      await expect(body).toHaveValue(baseline);
      if (hasDraft) {
        await expect(activation).toBeEnabled();
        await expect(save).toHaveCount(0);
        await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
      const local =
        locale === 'fa'
          ? 'زمان تحویل با مشتری هماهنگ می‌شود.'
          : 'Confirm the delivery window in advance.';
      const raw = `${baseline}\n\n${local}`;
      await body.fill(raw);
      await expect(activation).toHaveCount(0);
      await expect(save).toBeVisible();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const cancel = form.getByRole('link', { name: label('cancel'), exact: true });
      await cancel.click();
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(body).toHaveValue(raw);
      await page.getByRole('link', { name: label('backToConfiguration'), exact: true }).click();
      await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
      await expect(page).toHaveURL(overview + filters);
      await expect(form).toHaveCount(0);
      await page
        .getByRole('link', {
          name: label(hasDraft ? 'editAgreementDraft' : 'createAgreementDraft'),
          exact: true,
        })
        .click();
      await expect(body).toHaveValue(baseline);
      await body.fill(` ${baseline} `);
      await cancel.click();
      await expect(page).toHaveURL(overview + filters);
      await expect(leave).toHaveCount(0);
      expect(writes).toEqual([]);
    });
for (const kind of ['agreement', 'inventory'] as const)
  for (const locale of ['en', 'fa'] as const)
    for (const dark of [false, true])
      test(`saving ${kind} validates, retains, verifies, recovers and clears denied work (${locale}, dark=${dark})`, async ({
        page,
      }, testInfo) => {
        await setupCatalogueForms(page, locale, dark);
        const label = (key: string) => tCatalogue(key, locale);
        let config = { ...savingAgreementConfig, agreements: [{ ...savingAgreement }] };
        let inventory = { ...savingInventory, hardwareId: id };
        let readFail = false;
        await reads(page, kind, () => (kind === 'agreement' ? config : inventory));
        const path =
          kind === 'agreement'
            ? `/api/admin/catalogue/saving-plans/${id}/agreements/draft`
            : `/api/admin/catalogue/hardware/${id}/inventory`;
        let phase: 'field' | 'unknown' | 'mismatch' | 'success' | 'denied' = 'field',
          stepUp = false;
        const writes: Record<string, unknown>[] = [];
        const resourcePath =
          kind === 'agreement' ? `/api/admin/catalogue/saving-plans/${id}/configuration` : path;
        await page.route(`**${resourcePath}`, (route) => {
          if (route.request().method() !== 'GET') return route.fallback();
          return readFail
            ? route.fulfill({ status: 503, json: {} })
            : route.fulfill({
                json: kind === 'agreement' ? { ...catalogueConfig, ...config } : inventory,
              });
        });
        await page.route(`**${path}`, (route) => {
          if (route.request().method() === 'GET') return route.fallback();
          const body = route.request().postDataJSON();
          writes.push(body);
          if (phase === 'denied')
            return route.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } });
          if (phase === 'field' || phase === 'unknown')
            return route.fulfill({
              status: 400,
              json: {
                error: {
                  code: 'VALIDATION:INPUT:INVALID',
                  fields: [
                    phase === 'unknown' ? 'private' : kind === 'agreement' ? 'title' : 'stockCount',
                  ],
                  message: 'PRIVATE_BACKEND_MESSAGE',
                },
              },
            });
          if (phase === 'mismatch')
            return route.fulfill({
              json:
                kind === 'agreement'
                  ? { ...savingAgreement, ...body, plan_id: hardwareId }
                  : { ...inventory, ...body, hardwareId },
            });
          if (!stepUp)
            return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
          readFail = true;
          if (kind === 'agreement') {
            config = { ...config, agreements: [{ ...savingAgreement, ...body }] };
            return route.fulfill({ status: 201, json: config.agreements[0] });
          }
          inventory = { ...inventory, ...body };
          return route.fulfill({ json: inventory });
        });
        await page.route('**/api/auth/step-up', (route) => {
          stepUp = true;
          return route.fulfill({ json: { verified: true } });
        });
        const form = await open(page, kind, label);
        await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*dark)/);
        if (kind === 'inventory') {
          const tracking = form.getByRole('checkbox', { name: label('trackStock'), exact: true });
          await expect(tracking).toBeDisabled();
          await expect(tracking).toHaveAccessibleDescription(label('invalidStockTracking'));
          await expect(form.locator('#saving-reservation-minutes')).toHaveAccessibleDescription(
            label('reservationPeriodHelp')
          );
          const stock = form.getByRole('region', { name: label('currentInventory'), exact: true });
          for (const [key, value] of [
            ['savedStockCount', 10],
            ['reservedCount', 2],
            ['availableStockCount', 8],
          ] as const) {
            await expect(
              stock.getByText(label(key), { exact: true }).locator('..').getByRole('definition')
            ).toHaveText(new Intl.NumberFormat(locale).format(value));
          }
        }
        const field = page.locator(
          kind === 'agreement' ? '#saving-agreement-title' : '#saving-stock-count'
        );
        await field.fill(kind === 'agreement' ? ' ' : '1');
        if (kind === 'inventory') await expect(form.locator('output')).toHaveCount(0);
        await form
          .getByRole('button', {
            name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
            exact: true,
          })
          .click();
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveAccessibleDescription(
          kind === 'agreement'
            ? `${label('agreementTitleExample')} ${label('invalidAgreementTitle')}`
            : label('invalidStockCount')
        );
        expect(
          (
            await new AxeBuilder({ page })
              .include(
                `form[aria-label="${label(kind === 'agreement' ? 'agreement' : 'inventory')}"]`
              )
              .analyze()
          ).violations
        ).toEqual([]);
        const raw = kind === 'agreement' ? '  New saved terms  ' : ' ۰۱۲ ';
        await field.fill(raw);
        if (kind === 'inventory') {
          await page.locator('#saving-reservation-minutes').fill(' ٣٠ ');
          await expect(form.locator('output')).toHaveText(
            label('estimatedAvailableStock') + new Intl.NumberFormat(locale).format(10)
          );
        }
        await form.evaluate((el) => {
          (el as HTMLFormElement).requestSubmit();
          (el as HTMLFormElement).requestSubmit();
        });
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        if (kind === 'inventory')
          await expect(dialog).toContainText(
            label('estimatedAvailableStock') + ' ' + new Intl.NumberFormat(locale).format(10)
          );
        await expect(field).toBeDisabled();
        await expect(page.locator('#catalogue-titleEn')).toHaveCount(0);
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect(dialog).toBeHidden();
        expect(writes).toHaveLength(1);
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(raw);
        await expect(page.getByText('PRIVATE_BACKEND_MESSAGE')).toHaveCount(0);
        phase = 'unknown';
        await form
          .getByRole('button', {
            name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
            exact: true,
          })
          .click();
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect(dialog.getByRole('alert')).toBeVisible();
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
        phase = 'mismatch';
        await form
          .getByRole('button', {
            name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
            exact: true,
          })
          .click();
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect(
          dialog.getByRole('button', { name: t('team.confirm', locale), exact: true })
        ).toBeDisabled();
        await expect(dialog).toContainText(label('unverifiedSaving'));
        await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
        await expect(field).toHaveValue(raw);
        const section = page.getByRole('region', {
          name: label(kind === 'agreement' ? 'agreement' : 'inventory'),
          exact: true,
        });
        await section.getByRole('button', { name: label('refresh'), exact: true }).click();
        await expect(field).toBeEnabled();
        await expect(field).toHaveValue(raw);
        phase = 'success';
        await form
          .getByRole('button', {
            name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
            exact: true,
          })
          .click();
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await dialog.locator('#team-step-up-password').fill('Test-only-password');
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(field).toHaveValue(kind === 'agreement' ? 'New saved terms' : '12');
        await expect(field).toBeDisabled();
        await expect(section).toContainText(
          label(kind === 'agreement' ? 'agreementLoadError' : 'inventoryLoadError')
        );
        expect(writes.at(-1)).toMatchObject(
          kind === 'agreement'
            ? { title: 'New saved terms', body: savingAgreement.body }
            : { stockTracking: true, stockCount: 12, reservationMinutes: 30 }
        );
        readFail = false;
        await section.getByRole('button', { name: label('retry'), exact: true }).click();
        await expect(field).toBeEnabled();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true);
        if (locale === 'fa' && dark && testInfo.project.name === 'mobile-safari')
          await section.screenshot({
            path: `/tmp/barghsa-saving-${kind}-forms-fa-dark-mobile.png`,
          });
        phase = 'denied';
        if (kind === 'agreement') await field.fill('Agreement change requiring permission');
        await form
          .getByRole('button', {
            name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
            exact: true,
          })
          .click();
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect(form).toBeHidden();
        await expect(page.getByRole('alert')).toContainText(label('denied'));
      });

for (const kind of ['agreement', 'inventory'] as const) {
  test(`saving ${kind} refresh preserves the draft and cancels obsolete validation`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, 'en', false);
    let changed = false;
    await reads(page, kind, () =>
      kind === 'agreement'
        ? {
            ...savingAgreementConfig,
            agreements: [
              { ...savingAgreement, title: changed ? 'Changed saved terms' : 'Saved terms' },
            ],
          }
        : { ...savingInventory, hardwareId: id, stockCount: changed ? 20 : 10 }
    );
    const manifest = await productionManifest();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/' + manifest['src/lib/catalogue-form-schemas.ts'].file, async (route) => {
      await pending;
      await route.continue();
    });
    const form = await open(page, kind, (key) => tCatalogue(key, 'en'));
    const field = page.locator(
      kind === 'agreement' ? '#saving-agreement-title' : '#saving-stock-count'
    );
    await field.fill(kind === 'agreement' ? ' ' : '1');
    await form
      .getByRole('button', {
        name: kind === 'agreement' ? 'Save agreement draft' : 'Review inventory changes',
        exact: true,
      })
      .click();
    await expect(field).toBeDisabled();
    await expect(page.locator('#catalogue-titleEn')).toHaveCount(0);
    await form.evaluate((el) => {
      (el as HTMLFormElement).requestSubmit();
      (el as HTMLFormElement).requestSubmit();
    });
    await expect(page.getByRole('form', { name: 'Product editor' })).toHaveCount(0);
    changed = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click();
    await expect(form.getByRole('alert')).toContainText(
      formNavigationText('savedSettingsChanged', 'en')
    );
    await expect(field).toHaveValue(kind === 'agreement' ? ' ' : '1');
    release();
    await form
      .getByRole('button', { name: formNavigationText('discardDraft', 'en'), exact: true })
      .click();
    await expect(field).toHaveValue(kind === 'agreement' ? 'Changed saved terms' : '20');
    await expect(field).toBeEnabled();
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test(`saving ${kind} unavailable validation retains raw drafts and releases controls`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, 'fa', true);
    await reads(page, kind, () =>
      kind === 'agreement' ? savingAgreementConfig : { ...savingInventory, hardwareId: id }
    );
    const manifest = await productionManifest();
    await page.route('**/' + manifest['src/lib/catalogue-form-schemas.ts'].file, (route) =>
      route.abort()
    );
    const label = (key: string) => tCatalogue(key, 'fa');
    const form = await open(page, kind, label);
    const field = page.locator(
      kind === 'agreement' ? '#saving-agreement-title' : '#saving-stock-count'
    );
    const raw = kind === 'agreement' ? ' پیش‌نویس محفوظ ' : ' ۱۲ ';
    await field.fill(raw);
    await form
      .getByRole('button', {
        name: label(kind === 'agreement' ? 'saveAgreement' : 'reviewInventory'),
        exact: true,
      })
      .click();
    await expect(form.getByRole('alert')).toContainText(label('validationUnavailable'));
    await expect(field).toHaveValue(raw);
    await expect(field).toBeEnabled();
    await expect(page.locator('#catalogue-titleEn')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}
test('untracked equipment keeps saved stock settings without an availability estimate', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await crmShell(page, 'fa');
  const label = (key: string) => tCatalogue(key, 'fa');
  await reads(page, 'inventory', () => ({
    ...savingInventory,
    hardwareId: id,
    stockTracking: false,
    reservedCount: 0,
  }));
  const form = await open(page, 'inventory', label);
  const checkbox = form.getByRole('checkbox', { name: label('trackStock'), exact: true });
  const proposed = form.locator('output');
  const reviewChanges = form.getByRole('button', { name: label('reviewInventory'), exact: true });
  await expect(reviewChanges).toBeInViewport({ ratio: 0.99 });
  await expect(checkbox).toHaveAccessibleDescription(label('untrackedStockHelp'));
  await expect(proposed).toHaveCount(0);
  await checkbox.check();
  await expect(proposed.locator('bdi')).toHaveText(new Intl.NumberFormat('fa').format(10));
  await form.locator('#saving-stock-count').fill('۰');
  await expect(proposed.locator('bdi')).toHaveText(new Intl.NumberFormat('fa').format(0));
  await checkbox.uncheck();
  await expect(proposed).toHaveCount(0);
  await expect(form.locator('#saving-stock-count')).toHaveValue('۰');
  await reviewChanges.click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText(label('untrackedStockHelp'));
  await expect(review).not.toContainText(label('estimatedAvailableStock'));
});

test('saving activation reviews the persisted draft, rejects an incorrect version and publishes matching immutable terms', async ({
  page,
}) => {
  await setupCatalogueForms(page, 'en', false);
  const active = {
    ...savingAgreement,
    id: '86000000-0000-4000-8000-000000000002',
    title: 'Current equipment terms',
    body: 'We dispatch equipment after confirming the order.',
    status: 'active' as const,
    effective_from: '2026-10-01T00:00:00Z',
  };
  let config = {
    ...savingAgreementConfig,
    agreements: [active] as Array<typeof savingAgreement | typeof active>,
  };
  await reads(page, 'agreement', () => config);
  const savedDrafts: unknown[] = [];
  await page.route(`**/api/admin/catalogue/saving-plans/${id}/agreements/draft`, (route) => {
    const body = route.request().postDataJSON();
    savedDrafts.push(body);
    expect(body).toEqual({ title: savingAgreement.title, body: savingAgreement.body });
    config = { ...config, agreements: [active, savingAgreement] };
    return route.fulfill({ status: 201, json: savingAgreement });
  });
  let valid = false;
  await page.route(
    `**/api/admin/catalogue/saving-plans/${id}/agreements/${savingAgreement.id}/activate`,
    (route) => {
      expect(route.request().postData()).toBeNull();
      const receipt = {
        ...savingAgreement,
        status: 'active' as const,
        effective_from: '2026-10-03T00:00:00Z',
        id: valid ? savingAgreement.id : hardwareId,
      };
      if (valid) config = { ...config, agreements: [receipt] };
      return route.fulfill({ status: 201, json: receipt });
    }
  );
  const form = await open(page, 'agreement', (key) => tCatalogue(key, 'en'));
  const openActivation = page.getByRole('link', {
    name: 'Review saved draft for activation',
    exact: true,
  });
  const title = form.getByLabel('Agreement title', { exact: true });
  const body = form.getByLabel('Agreement text', { exact: true });
  const compare = form.getByText('Compare with the active agreement', { exact: true });
  const activePreview = form.getByRole('region', { name: 'Active agreement', exact: true });
  const draftPreview = form.getByRole('region', { name: 'Draft agreement', exact: true });
  await expect(form.getByRole('heading', { name: 'Create agreement draft' })).toBeVisible();
  await expect(form).toContainText('This draft starts with the active agreement.');
  await expect(title).toHaveValue(active.title);
  await expect(body).toHaveValue(active.body);
  await expect(activePreview).toBeHidden();
  await compare.press('Enter');
  await expect(form.getByText('The title and terms match the active agreement.')).toBeVisible();
  await expect(activePreview).toContainText(active.body);
  await expect(savedDrafts).toHaveLength(0);
  await title.fill(savingAgreement.title);
  await body.fill(savingAgreement.body);
  await form.getByRole('button', { name: 'Save agreement draft', exact: true }).click();
  const saveReview = page.getByRole('dialog');
  await expect(saveReview).toContainText(savingAgreement.body);
  expect(savedDrafts).toHaveLength(0);
  await saveReview.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(saveReview).toBeHidden();
  expect(savedDrafts).toHaveLength(1);
  await expect(openActivation).toBeFocused();
  await expect(form.getByRole('heading', { name: 'Edit saved draft' })).toBeVisible();
  await expect(activePreview).toContainText(active.body);
  await expect(draftPreview).toContainText(savingAgreement.body);
  const updated = 'Delivery terms\n\nInstallation: <by appointment>';
  await title.fill('Unsaved edits');
  await body.fill(updated);
  const preview = draftPreview
    .getByRole('paragraph')
    .filter({ hasText: 'Installation: <by appointment>' });
  await expect(preview).toBeVisible();
  await expect(preview).toHaveJSProperty('textContent', updated);
  await expect(preview).toHaveAttribute('dir', 'auto');
  await expect(activePreview).toContainText(active.body);
  expect(savedDrafts).toHaveLength(1);
  await expect(openActivation).toHaveCount(0);
  await title.fill(savingAgreement.title);
  await body.fill(savingAgreement.body);
  await openActivation.click();
  await expect(page).toHaveURL(
    `/admin/catalogue/saving_plan/${id}/configuration/activate-agreement`
  );
  await expect(form).toHaveCount(0);
  const activation = page.getByRole('main');
  const activationChanges = activation.getByRole('region', { name: 'Changed text', exact: true });
  await expect(activationChanges.locator('del')).toHaveText(active.body);
  await expect(activationChanges.locator('ins')).toHaveText(savingAgreement.body);
  await expect(
    activation.getByRole('region', { name: 'Active agreement', exact: true })
  ).toBeHidden();
  await activation.getByText('Read both agreements', { exact: true }).press('Enter');
  await expect(page.getByRole('region', { name: 'Active agreement', exact: true })).toContainText(
    active.body
  );
  await expect(page.getByRole('region', { name: 'Draft agreement', exact: true })).toContainText(
    savingAgreement.body
  );
  await expect(page.getByText('The title and terms have changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Activate agreement', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'Activate agreement', exact: true })
  ).toBeFocused();
  const confirmedChanges = dialog.getByRole('region', { name: 'Changed text', exact: true });
  await expect(confirmedChanges.locator('del')).toHaveText(active.body);
  await expect(confirmedChanges.locator('ins')).toHaveText(savingAgreement.body);
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('region', { name: 'Plan agreement', exact: true })
    .getByRole('button', { name: 'Refresh', exact: true })
    .click();
  valid = true;
  await page.getByRole('button', { name: 'Activate agreement', exact: true }).click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(form).toHaveCount(0);
  await expect(
    page.getByText('Active agreement: ' + savingAgreement.title, { exact: true })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Activate agreement', exact: true })).toHaveCount(
    0
  );
});
