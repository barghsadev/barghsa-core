import { backToSavingOrder, savingOperationLink } from './saving-operation-navigation';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { tSaving } from '@barghsa/i18n/saving';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { tSavingStaffReview } from '@barghsa/i18n/saving-staff-review';
import { tSavingChange } from '@barghsa/i18n/saving-change';
import { test, expect } from './coverage-fixture';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import {
  setupSavingChangeAddressForms,
  savingChangeOrder,
  otherSavingChangeOrder,
  changeProfile,
  changeAddresses,
  hardwareTitle,
  replacementTitle,
  replacementHardware,
  currentAddress,
  replacementAddress,
  changeVersion,
  changedVersion,
  changeInvoice,
  savingChangeQuote,
  savingAddressReview,
} from './saving-change-address-form-fixture';

async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-description.*-message/);
}
async function inspect(page: Page, region: Locator, selector: string, hover: Locator) {
  const focus = await page.evaluate(() => document.activeElement?.id);
  await hover.hover();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focus);
  expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const field of await region
    .locator(
      'input:not([aria-hidden=true]):not([type=hidden]),select,textarea,button,[role=checkbox]'
    )
    .all()) {
    const box = await field.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function holdAsset(page: Page, path: string) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(path, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
async function holdSchema(page: Page, module: string) {
  const manifest = await productionManifest();
  return holdAsset(page, '**/' + manifest[`src/lib/${module}.ts`].file);
}
const currentAddressLabel = 'Original installation address';
const replacementAddressLabel = 'Replacement installation address';
async function clickMatchingOption(page: Page, field: Locator, name: string, query: string) {
  await field.click();
  await field.fill(query);
  await page.getByRole('option', { name, exact: true }).click();
}
async function chooseComboboxValue(page: Page, field: Locator, name: string) {
  await clickMatchingOption(page, field, name, name);
  await expect(field).toHaveValue(name);
}
async function expectSelectedAddress(field: Locator, name: string) {
  const summary = field.page().locator(`#${await field.getAttribute('id')}-selected`);
  await expect(summary).toContainText(name);
  await expect(field).toHaveValue('');
}
async function chooseInstallationAddress(page: Page, field: Locator, name: string, query = name) {
  await clickMatchingOption(page, field, name, query);
  await expectSelectedAddress(field, name);
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const copy = (key: string) => tSavingStaffReview(key, locale) ?? tSaving(key, locale);
  const formCopy = (key: string) => tSavingChange(key, locale);
  test(`saving revision keeps confirmation near long agreement terms (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    const clause =
      locale === 'fa'
        ? 'دسترسی به محل نصب با خریدار است.'
        : 'The buyer provides access to the installation site.';
    const body = Array.from({ length: 35 }, (_, index) => `${index + 1}. ${clause}`).join('\n\n');
    const { state } = await setupSavingChangeAddressForms(page, locale, false, body);
    state.customerQuoteMode = 'success';
    await page.goto(`/savings/orders/${savingChangeOrder}/edit`);
    await clickMatchingOption(
      page,
      page.locator('#saving-change-hardware'),
      replacementTitle[locale],
      replacementTitle[locale]
    );
    await page.getByRole('button', { name: copy('previewChange'), exact: true }).click();
    const quote = page.getByTestId('saving-change-quote');
    const title = 'Accepted saving terms';
    const disclosure = quote.locator('summary').filter({ hasText: title });
    const reader = quote.getByRole('region', { name: title });
    const confirm = quote.getByRole('button', { name: copy('confirmChange'), exact: true });
    await expect(reader).toBeHidden();
    await disclosure.press('Enter');
    await disclosure.press('Tab');
    await expect(reader).toBeFocused();
    expect(await reader.locator('p').textContent()).toBe(body);
    await reader.press('End');
    await expect
      .poll(() => reader.evaluate((node) => node.scrollTop + node.clientHeight))
      .toBeGreaterThanOrEqual(await reader.evaluate((node) => node.scrollHeight - 1));
    const termTop = (await disclosure.boundingBox())!.y;
    const confirmTop = (await confirm.boundingBox())!.y;
    expect(confirmTop - termTop).toBeLessThan(740);
    await expect(confirm).toBeDisabled();
    expect(state.customerWrites).toEqual([]);
  });
  test(`saving revision adds an address without losing the equipment choice (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupSavingChangeAddressForms(page, locale, false);
    state.customerQuoteMode = 'success';
    const address = changeAddresses[0]!;
    const locality = { id: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' };
    const added = {
      ...address,
      id: '89200000-0000-4000-8000-000000000050',
      fullAddress: 'New installation address',
      postalCode: '2345678901',
      mainAddress: false,
    };
    const writes: unknown[] = [];
    await page.route(`**/api/profiles/${changeProfile}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId: changeProfile, canEdit: true } })
    );
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [locality] }));
    await page.route(`**/api/geography/provinces/${address.provinceId}/cities`, (route) =>
      route.fulfill({ json: [{ ...locality, id: address.cityId, provinceId: address.provinceId }] })
    );
    await page.route(`**/api/profiles/${changeProfile}/addresses`, (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      writes.push(route.request().postDataJSON());
      state.customerAddresses.push(added);
      return route.fulfill({ status: 201, json: added });
    });
    const path = `/savings/orders/${savingChangeOrder}/edit`;
    await page.goto(path);
    const equipment = page.locator('#saving-change-hardware');
    const installation = page.locator('#saving-change-address');
    await chooseComboboxValue(page, equipment, replacementTitle[locale]);
    await page.getByRole('link', { name: tSaving('manageAddresses', locale), exact: true }).click();
    await page.getByRole('button', { name: formNavigationText('keepEditing', locale) }).click();
    const add = page.getByRole('link', { name: tSaving('newAddress', locale), exact: true });
    await add.click();
    await expect(page).toHaveURL('/settings/addresses/new');
    await expect(
      page.getByRole('link', { name: addressWorkspaceText('returnToSavingRevision', locale) })
    ).toHaveAttribute('href', path);
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(path);
    await expect(equipment).toHaveValue(replacementTitle[locale]);
    await expectSelectedAddress(installation, address.fullAddress);
    await add.click();
    const name = locale === 'fa' ? locality.nameFa : locality.nameEn;
    await chooseComboboxValue(page, page.locator('#addresses-field-1'), name);
    await chooseComboboxValue(page, page.locator('#addresses-field-2'), name);
    await page.locator('#addresses-field-3').fill(added.fullAddress);
    await page.locator('#addresses-field-4').fill(added.postalCode);
    await page
      .getByRole('button', { name: addressWorkspaceText('saveAndReturn', locale), exact: true })
      .click();
    await expect(page).toHaveURL(path);
    await expect(installation).toBeFocused();
    await expectSelectedAddress(installation, added.fullAddress);
    await expect(equipment).toHaveValue(replacementTitle[locale]);
    expect(writes).toHaveLength(1);
    expect(state.customerQuotes).toHaveLength(0);
    await page.getByRole('button', { name: tSaving('previewChange', locale), exact: true }).click();
    const review = page.getByTestId('saving-change-quote');
    await expect(review).toContainText(added.fullAddress);
    await expect(review).toContainText(replacementTitle[locale]);
    expect(state.customerQuotes).toEqual([
      { hardwareProductId: replacementHardware, installationAddressId: added.id },
    ]);
    expect(state.customerWrites).toEqual([]);
  });

  test(`staff saving address review recovers from a stalled read (${locale}, ${theme})`, async ({
    page,
  }) => {
    await page.clock.install();
    const { state } = await setupSavingChangeAddressForms(page, locale, true);
    state.staffReviewMode = 'held';
    const pickerAsset = (await productionManifest())[
      'src/components/SavingInstallationAddressPicker.tsx'
    ].file;
    const pickerRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/' + pickerAsset))
        pickerRequests.push(request.url());
    });
    await page.goto(`/admin/saving-orders/${savingChangeOrder}`);
    const edit = savingOperationLink(page, 'installation-address');
    await expect(edit).toBeVisible();
    expect(pickerRequests).toHaveLength(0);
    await edit.click();
    await expect.poll(() => pickerRequests.length).toBe(1);
    const region = page.getByTestId('saving-staff-address-form');
    const address = region.locator('#saving-amend-address');
    const reason = region.locator('#saving-amend-reason');
    const preview = region.getByRole('button', {
      name: formCopy('staffReviewAddressChange'),
      exact: true,
    });
    const refresh = page.getByRole('button', { name: copy('staffRefresh'), exact: true }).first();
    await chooseInstallationAddress(page, address, replacementAddressLabel);
    await reason.fill('  Confirmed installation address  ');
    await expect(preview).toBeInViewport();
    await backToSavingOrder(page, locale).click();
    await page
      .getByRole('link', { name: tSavingStaffReview('staffBackToQueue', locale), exact: true })
      .click();
    const keep = page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale), exact: true })
      .getByRole('button', { name: formNavigationText('keepEditing', locale), exact: true });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await edit.click();
    await expectSelectedAddress(address, replacementAddressLabel);
    await expect(reason).toHaveValue('  Confirmed installation address  ');
    await preview.click();
    await expect.poll(() => !!state.staffReviewRoute).toBe(true);
    const stale = state.staffReviewRoute!;
    await expect(region.getByRole('status')).toHaveText(formCopy('staffChecking'));
    await expect(preview).toBeDisabled();
    await expect(refresh).toBeEnabled();
    await page.clock.fastForward(15_001);
    await expect(region.getByRole('alert')).toHaveText(copy('staffReviewError'));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(preview).toBeEnabled();
    await expect(refresh).toBeEnabled();
    await expectSelectedAddress(address, replacementAddressLabel);
    await expect(reason).toHaveValue('  Confirmed installation address  ');
    const input = {
      expectedVersionId: changeVersion,
      expectedAddressId: currentAddress,
      addressId: replacementAddress,
      reason: 'Confirmed installation address',
    };
    expect(state.staffReviews).toEqual([input]);
    expect(state.staffWrites).toEqual([]);
    state.staffReviewMode = 'success';
    await preview.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Replacement installation address');
    await stale.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }).catch(() => {});
    await expect(dialog).toBeVisible();
    expect(state.staffReviews).toEqual([input, input]);
    expect(state.staffWrites).toEqual([]);
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(preview).toBeEnabled();
    await expect(reason).toHaveValue('  Confirmed installation address  ');
  });

  test(`customer saving changes retain reviewed selections and exact revision recovery (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, persistCustomer } = await setupSavingChangeAddressForms(page, locale, false);
    const release = await holdSchema(page, 'saving-change-form-schemas');
    await page.goto(`/savings/orders/${savingChangeOrder}`);
    const panel = page.getByTestId('saving-change-panel');
    const edit = page.getByRole('link', { name: copy('changeOrder'), exact: true });
    await expect(edit).toBeVisible();
    await expect(panel).toHaveCount(0);
    await edit.click();
    await expect(page).toHaveURL(`/savings/orders/${savingChangeOrder}/edit`);
    const form = panel.getByTestId('saving-change-form');
    const acknowledge = panel.getByRole('checkbox', {
      name: confirmationText('acknowledge', locale),
      exact: true,
    });
    const hardware = page.locator('#saving-change-hardware');
    const address = page.locator('#saving-change-address');
    const keepDevice = form.getByRole('button', {
      name: formCopy('customerKeepHardware'),
      exact: true,
    });
    const keepAddress = form.getByRole('button', {
      name: formCopy('customerKeepAddress'),
      exact: true,
    });
    const preview = () => form.getByRole('button', { name: copy('previewChange'), exact: true });
    await expect(hardware).toHaveValue(hardwareTitle[locale]);
    await expectSelectedAddress(address, currentAddressLabel);
    await expect(keepDevice).toHaveCount(0);
    await expect(keepAddress).toHaveCount(0);
    await expect(acknowledge).toHaveCount(0);
    await hardware.click();
    const unavailable = page.getByRole('option', {
      name: locale === 'fa' ? 'ناموجود' : 'Unavailable device',
      exact: true,
    });
    await expect(unavailable).toBeDisabled();
    await expect(unavailable).toHaveAccessibleDescription(copy('unavailable'));
    await expect(
      page.getByRole('option', { name: hardwareTitle[locale], exact: true })
    ).toHaveAccessibleDescription(formCopy('customerPreviousSelection'));
    await hardware.fill(locale === 'fa' ? 'ناموجود' : 'Unavailable');
    await expect(page.getByRole('option')).toHaveCount(1);
    await form.evaluate((node) => {
      node.addEventListener('submit', () => node.setAttribute('data-keyboard-submitted', ''), {
        once: true,
      });
    });
    await hardware.press('Enter');
    expect(await form.getAttribute('data-keyboard-submitted')).toBeNull();
    await hardware.press('Escape');
    await expect(hardware).toHaveValue(hardwareTitle[locale]);
    await expect(preview()).toBeEnabled();
    await preview().click();
    await expect(form.locator('button[type=submit]')).toBeDisabled();
    await form.dispatchEvent('submit');
    expect(state.customerQuotes).toEqual([]);
    release();
    await focusedError(hardware);
    await expect(panel).toContainText(formCopy('customerUnchanged'));
    await hardware.click();
    await hardware.fill(replacementTitle[locale === 'fa' ? 'en' : 'fa']);
    await page.getByRole('option', { name: replacementTitle[locale], exact: true }).click();
    await chooseInstallationAddress(
      page,
      address,
      replacementAddressLabel,
      locale === 'fa' ? '۹۸۷۶۵۴۳۲۱۰ replacement' : '9876543210 replacement'
    );
    await expect(address).toHaveAccessibleDescription(
      /Replacement installation address.*9876543210/
    );
    await expect(form.getByText(hardwareTitle[locale], { exact: true })).toBeVisible();
    await expect(form.getByText(currentAddressLabel, { exact: true })).toBeVisible();
    await keepDevice.click();
    await expect(hardware).toBeFocused();
    await expect(hardware).toHaveValue(hardwareTitle[locale]);
    await expectSelectedAddress(address, replacementAddressLabel);
    await expect(keepDevice).toHaveCount(0);
    await hardware.fill(replacementTitle[locale]);
    await page.getByRole('option', { name: replacementTitle[locale], exact: true }).click();
    expect(state.customerQuotes).toEqual([]);
    await preview().click();
    await focusedError(address);
    await expect(hardware).toHaveValue(replacementTitle[locale]);
    await expectSelectedAddress(address, replacementAddressLabel);
    expect(state.customerQuotes[0]).toEqual({
      hardwareProductId: replacementHardware,
      installationAddressId: replacementAddress,
    });
    await expect(panel).not.toContainText('PRIVATE_CHANGE_SERVER_MESSAGE');
    await inspect(page, panel, '[data-testid="saving-change-panel"]', preview());
    await form.screenshot({ path: info.outputPath(`saving-change-fields-${locale}-${theme}.png`) });
    state.customerQuoteMode = locale === 'en' ? 'malformed' : 'foreign';
    await preview().click();
    await expect(panel.getByRole('alert')).toContainText(copy('quoteError'));
    await expect(panel.getByTestId('saving-change-quote')).toHaveCount(0);
    await expect(hardware).toHaveValue(replacementTitle[locale]);
    await expectSelectedAddress(address, replacementAddressLabel);
    state.customerQuoteMode = 'success';
    await preview().click();
    const quote = panel.getByTestId('saving-change-quote');
    await expect(quote.getByText(copy('orderProfile'), { exact: true })).toBeVisible();
    await expect(quote.getByText('Change Buyer', { exact: true })).toBeVisible();
    await expect(quote.getByText('…00000003', { exact: true })).toBeVisible();
    await expect(quote).toContainText('Original installation address');
    await expect(quote).toContainText('Replacement installation address');
    await expect(quote).toContainText(hardwareTitle[locale]);
    await expect(quote).toContainText(replacementTitle[locale]);
    await expect(quote).toBeFocused();
    await expect(form).toBeHidden();
    await expect(quote).toContainText(copy('retainedDiscount'));
    await expect(
      quote.getByText(formCopy('customerRevisedTotal'), { exact: true })
    ).toBeInViewport();
    await expect(
      quote.getByText(formCopy('customerCurrentTotal'), { exact: true })
    ).toBeInViewport();
    const breakdown = quote.getByText(copy('priceBreakdown'), { exact: true });
    const subtotal = quote.getByText(copy('subtotal'), { exact: true });
    await expect(subtotal).toBeHidden();
    await breakdown.press('Enter');
    await expect(subtotal).toBeVisible();
    await breakdown.press('Enter');
    await expect(subtotal).toBeHidden();
    const terms = quote.locator('summary').filter({ hasText: 'Accepted saving terms' });
    await terms.click();
    await expect(quote.getByText('Saving agreement body.', { exact: true })).toHaveCSS(
      'direction',
      'ltr'
    );
    await terms.click();
    const confirm = panel.getByRole('button', { name: copy('confirmChange'), exact: true });
    await expect(acknowledge).toHaveCount(1);
    await expect(acknowledge).not.toBeChecked();
    await expect(confirm).toBeDisabled();
    await acknowledge.check();
    const quotes = state.customerQuotes.length;
    const editChoices = quote.getByRole('button', {
      name: formCopy('customerBackToEditing'),
      exact: true,
    });
    const returnToReview = form.getByRole('button', {
      name: formCopy('customerReturnToReview'),
      exact: true,
    });
    await editChoices.click();
    await expect(hardware).toBeFocused();
    await expect(form).toBeVisible();
    await expect(quote).toHaveCount(0);
    await expect(acknowledge).toHaveCount(0);
    await expect(hardware).toHaveValue(replacementTitle[locale]);
    await expectSelectedAddress(address, replacementAddressLabel);
    await returnToReview.click();
    await expect(quote).toBeFocused();
    await expect(acknowledge).not.toBeChecked();
    expect(state.customerQuotes).toHaveLength(quotes);
    expect(state.customerWrites).toEqual([]);

    await editChoices.click();
    await keepAddress.click();
    await expect(address).toBeFocused();
    await expectSelectedAddress(address, currentAddressLabel);
    await expect(hardware).toHaveValue(replacementTitle[locale]);
    await expect(keepAddress).toHaveCount(0);
    await expect(returnToReview).toHaveCount(0);
    await preview().click();
    await expect(quote).toBeFocused();
    await expect(quote).not.toContainText(replacementAddressLabel);
    expect(state.customerQuotes.at(-1)).toEqual({
      hardwareProductId: replacementHardware,
      installationAddressId: currentAddress,
    });
    await editChoices.click();
    await chooseInstallationAddress(page, address, replacementAddressLabel);
    await preview().click();
    await expect(quote).toContainText(replacementAddressLabel);
    expect(state.customerQuotes).toHaveLength(quotes + 2);
    await acknowledge.check();
    await expect(confirm).toBeEnabled();
    await inspect(page, panel, '[data-testid="saving-change-panel"]', confirm);
    await quote.screenshot({ path: info.outputPath(`saving-change-quote-${locale}-${theme}.png`) });
    state.customerWriteMode = 'held';
    await confirm.click();
    await expect.poll(() => !!state.customerWriteRoute).toBe(true);
    await expect(
      page.getByRole('link', { name: copy('orderDetail'), exact: true })
    ).toHaveAttribute('aria-disabled', 'true');
    const captured = state.customerWrites.at(-1)!;
    const serialized = state.customerSerializedWrites.at(-1)!;
    expect(captured).toEqual({
      hardwareProductId: replacementHardware,
      installationAddressId: replacementAddress,
      expectedQuoteDigest: savingChangeQuote().reviewDigest,
      idempotencyKey: expect.stringMatching(uuid),
    });
    await form.dispatchEvent('submit');
    expect(state.customerWrites).toHaveLength(1);
    const receipt = persistCustomer(captured);
    expect(receipt.contractVersionId).toBe(changedVersion);
    expect(receipt.invoiceId).toBe(changeInvoice);
    await state.customerWriteRoute!.fulfill({ status: 503, json: {} });
    const retry = panel.getByTestId('saving-change-retry');
    await expect(retry).toHaveText(formCopy('customerRetryCaptured'));
    await expect(hardware).toBeDisabled();
    await expect(address).toBeDisabled();
    await expect(
      panel.getByRole('link', { name: copy('manageAddresses'), exact: true })
    ).toHaveCount(0);
    const reads = state.reads.length,
      previews = state.customerQuotes.length;
    await form.dispatchEvent('submit');
    expect(state.reads).toHaveLength(reads);
    expect(state.customerQuotes).toHaveLength(previews);
    state.customerWriteMode = 'rejected';
    let retryResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/saving/orders/${savingChangeOrder}/change`
    );
    await retry.click();
    await retryResponse;
    await expect(retry).toBeEnabled();
    await expect(hardware).toBeDisabled();
    expect(state.customerWrites.at(-1)).toEqual(captured);
    state.customerWriteMode = locale === 'en' ? 'foreign' : 'malformed';
    retryResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `/api/saving/orders/${savingChangeOrder}/change`
    );
    await retry.click();
    await retryResponse;
    await expect(retry).toBeEnabled();
    await expect(address).toBeDisabled();
    await expect(panel).toContainText(formCopy('customerUncertain'));
    state.customerWriteMode = 'success';
    await retry.click();
    await expect(panel.getByTestId('saving-change-retry')).toHaveCount(0);
    await expect(panel.getByTestId('saving-change-quote')).toHaveCount(0);
    await expect(hardware).toBeEnabled();
    await expect(hardware).toHaveValue(replacementTitle[locale]);
    await expectSelectedAddress(address, replacementAddressLabel);
    expect(state.customerWrites).toEqual(Array.from({ length: 4 }, () => captured));
    expect(state.customerSerializedWrites).toEqual(Array.from({ length: 4 }, () => serialized));
    // Current access loss withdraws the accepted parent detail and its private change workspace.
    await hardware.click();
    await hardware.fill(hardwareTitle[locale]);
    await page.getByRole('option', { name: hardwareTitle[locale], exact: true }).click();
    await chooseInstallationAddress(page, address, currentAddressLabel);
    state.customerQuoteMode = locale === 'en' ? 'denied' : 'missing';
    await preview().click();
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      loadingText('readError', locale)
    );
    await expect(page.locator('#saving-change-hardware,#saving-change-address')).toHaveCount(0);
    await expect(page.getByTestId('saving-change-quote')).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('button', { name: copy('retry'), exact: true })
    ).toBeEnabled();
  });
  test(`customer sees address edits made after the savings order was saved (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupSavingChangeAddressForms(page, locale, false);
    const savedAddress = 'Installation address on the original order';
    state.customerDetail.address_snapshot = {
      ...state.customerDetail.address_snapshot,
      full_address: savedAddress,
    };
    state.customerQuoteMode = 'success';
    await page.goto(`/savings/orders/${savingChangeOrder}/edit`);
    const form = page.getByTestId('saving-change-form');
    await expectSelectedAddress(page.locator('#saving-change-address'), currentAddressLabel);
    await expect(form.getByText(savedAddress, { exact: true })).toBeVisible();
    await expect(
      form.getByRole('button', { name: formCopy('customerKeepAddress'), exact: true })
    ).toHaveCount(0);
    await page.locator('#saving-change-hardware').fill(replacementTitle[locale]);
    await page.getByRole('option', { name: replacementTitle[locale], exact: true }).click();
    await form.getByRole('button', { name: copy('previewChange'), exact: true }).click();
    const quote = page.getByTestId('saving-change-quote');
    await expect(quote).toContainText(savedAddress);
    await expect(quote).toContainText(currentAddressLabel);
    expect(state.customerQuotes).toEqual([
      { hardwareProductId: replacementHardware, installationAddressId: currentAddress },
    ]);
    expect(state.customerWrites).toEqual([]);
  });

  test(`staff saving address amendments preserve independent drafts and exact captured command (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, persistStaff } = await setupSavingChangeAddressForms(page, locale, true);
    const release = await holdSchema(page, 'saving-address-amendment-form-schemas');
    await page.goto(`/admin/saving-orders?lane=fulfillment&orderId=${savingChangeOrder}`);
    let region = page.getByTestId('saving-staff-address-form');
    let form = region.locator('form');
    let address = page.locator('#saving-amend-address');
    let reason = page.locator('#saving-amend-reason');
    const preview = () =>
      form.getByRole('button', { name: formCopy('staffReviewAddressChange'), exact: true });
    const hardwareReason = page.locator('#saving-amend-hardware-reason');
    const note = page.locator('#saving-staff-note');
    await savingOperationLink(page, 'hardware').click();
    await hardwareReason.fill('  Independent device draft  ');
    await backToSavingOrder(page, locale).click();
    await savingOperationLink(page, 'product-delivery').click();
    await note.fill('  Independent public progress draft  ');
    await backToSavingOrder(page, locale).click();
    await savingOperationLink(page, 'installation-address').click();
    await expect(region).toBeVisible();
    await expect(form.getByText('1234567890', { exact: true })).toBeVisible();
    await expect(address).toHaveAttribute('aria-required', 'true');
    await expect(address).toHaveValue('');
    await address.click();
    await expect(page.getByRole('option', { name: replacementAddressLabel })).toBeVisible();
    await expect(page.getByRole('option', { name: currentAddressLabel })).toHaveCount(0);
    await address.press('Escape');
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await preview().click();
    await expect(form.locator('button[type=submit]')).toBeDisabled();
    await form.dispatchEvent('submit');
    expect(state.staffReviews).toEqual([]);
    release();
    await focusedError(address);
    await chooseInstallationAddress(page, address, replacementAddressLabel);
    await reason.fill('x'.repeat(1001));
    await expect(reason.locator('..').locator('[data-reason-count]')).toHaveText(
      locale === 'en' ? '1,001/1,000' : '۱٬۰۰۱/۱٬۰۰۰'
    );
    await preview().click();
    await focusedError(reason);
    expect(state.staffReviews).toEqual([]);
    const addressReason = 'Customer confirmed replacement.\nUse the courtyard entrance.';
    await reason.fill(`  ${addressReason}  `);
    await preview().click();
    await focusedError(reason);
    await expectSelectedAddress(address, replacementAddressLabel);
    await expect(reason).toHaveValue(`  ${addressReason}  `);
    expect(state.staffReviews[0]).toEqual({
      expectedVersionId: changeVersion,
      expectedAddressId: currentAddress,
      addressId: replacementAddress,
      reason: addressReason,
    });
    await expect(region).not.toContainText('PRIVATE_CHANGE_SERVER_MESSAGE');
    await inspect(page, region, '[data-testid="saving-staff-address-form"]', preview());
    await form.screenshot({
      path: info.outputPath(`saving-address-fields-${locale}-${theme}.png`),
    });
    state.staffReviewMode = locale === 'en' ? 'foreign' : 'malformed';
    await preview().click();
    await expect(region.getByRole('alert')).toContainText(copy('staffReviewError'));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(reason).toHaveValue(`  ${addressReason}  `);
    const manifest = await productionManifest();
    const summaryPath = '**/' + manifest['src/components/SavingStaffReviewSummary.tsx'].file;
    const releaseSummary = await holdAsset(page, summaryPath);
    const summaryRequested = page.waitForRequest(summaryPath);
    state.staffReviewMode = 'success';
    await preview().click();
    await summaryRequested;
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(preview()).toBeDisabled();
    expect(state.staffWrites).toEqual([]);
    releaseSummary();
    let dialog = page.getByRole('dialog');
    const comparison = dialog.getByRole('region', {
      name: copy('staffAddressReviewTitle'),
      exact: true,
    });
    const addresses = comparison.locator('dl').filter({
      hasText: copy('staffAddressReviewPostal'),
    });
    await expect(addresses.nth(0)).toContainText(copy('staffAddressReviewCurrent'));
    await expect(addresses.nth(0)).toContainText('Original installation address');
    await expect(addresses.nth(0)).toContainText('1234567890');
    await expect(addresses.nth(1)).toContainText(copy('staffAddressReviewReplacement'));
    await expect(addresses.nth(1)).toContainText('Replacement installation address');
    await expect(addresses.nth(1)).toContainText('9876543210');
    await expect(comparison).toContainText(copy('staffAddressReviewOutcome'));
    const reviewedReason = comparison.locator('dd.whitespace-pre-wrap');
    await expect(reviewedReason).toHaveCSS('white-space', 'pre-wrap');
    expect(await reviewedReason.textContent()).toBe(addressReason);
    const agreement = dialog.getByRole('region', {
      name: copy('staffStageReviewAgreement'),
      exact: true,
    });
    const agreementDisclosure = dialog
      .locator('summary')
      .filter({ hasText: copy('staffStageReviewAgreement') });
    await expect(agreement).toBeHidden();
    await agreementDisclosure.press('Enter');
    await agreementDisclosure.press('Tab');
    await expect(agreement).toBeFocused();
    expect(await agreement.textContent()).toBe(
      state.staffDetails.get(savingChangeOrder)!.agreementSnapshot
    );
    state.staffWriteMode = 'held';
    state.needsStepUp = true;
    await dialog.locator('button[type=submit]').click();
    await dialog
      .getByLabel(t('team.password', locale), { exact: true })
      .fill('Saving-form-proof-42!');
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.staffWriteRoute).toBe(true);
    expect(state.stepUp.requests).toEqual([{ password: 'Saving-form-proof-42!' }]);
    const captured = state.staffWrites.at(-1)!;
    const serialized = state.staffSerializedWrites.at(-1)!;
    const reviewed = savingAddressReview(
      state.staffDetails.get(savingChangeOrder)!,
      state.staffReviews.at(-1)!
    );
    expect(captured).toEqual({
      ...state.staffReviews.at(-1),
      expectedReviewHash: reviewed.hash,
      idempotencyKey: expect.stringMatching(uuid),
    });
    expect(state.staffWrites.slice(-2)).toEqual([captured, captured]);
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.staffWrites).toHaveLength(2);
    const receipt = persistStaff(captured);
    await state.staffWriteRoute!.fulfill({
      status: 201,
      json: { ...receipt, savingOrderId: otherSavingChangeOrder },
    });
    await expect(dialog).toHaveCount(0);
    const retry = region.getByTestId('saving-staff-address-retry');
    await expect(retry).toHaveText(formCopy('staffRetryCaptured'));
    await expect(address).toBeDisabled();
    await expect(reason).toHaveValue(`  ${addressReason}  `);
    const refresh = page.getByRole('button', { name: copy('staffRefresh'), exact: true }).first();
    await expect(refresh).toBeDisabled();
    const writes = state.staffWrites.length,
      reads = state.reads.length;
    await form.dispatchEvent('submit');
    await refresh.dispatchEvent('click');
    expect(state.staffWrites).toHaveLength(writes);
    expect(state.reads).toHaveLength(reads);
    state.staffWriteMode = 'rejected';
    await retry.click();
    dialog = page.getByRole('dialog');
    await dialog.locator('button[type=submit]').click();
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(retry).toBeEnabled();
    await expect(address).toBeDisabled();
    state.staffWriteMode = 'success';
    await retry.click();
    dialog = page.getByRole('dialog');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(region.getByTestId('saving-staff-address-retry')).toHaveCount(0);
    await expect(reason).toHaveValue('');
    await backToSavingOrder(page, locale).click();
    await savingOperationLink(page, 'hardware').click();
    await expect(hardwareReason).toHaveValue('  Independent device draft  ');
    await backToSavingOrder(page, locale).click();
    await savingOperationLink(page, 'product-delivery').click();
    await expect(note).toHaveValue('  Independent public progress draft  ');
    await backToSavingOrder(page, locale).click();
    expect(state.staffWrites).toEqual(Array.from({ length: 4 }, () => captured));
    expect(state.staffSerializedWrites).toEqual(Array.from({ length: 4 }, () => serialized));
    await savingOperationLink(page, 'installation-address').click();
    await inspect(page, region, '[data-testid="saving-staff-address-form"]', preview());
    await form.screenshot({
      path: info.outputPath(`saving-address-cleared-${locale}-${theme}.png`),
    });
    // Read-only prepared work can be abandoned safely by selecting a different authorized order.
    await chooseInstallationAddress(page, address, currentAddressLabel);
    await reason.fill('  Scoped private address draft  ');
    state.staffReviewMode = 'held';
    await preview().click();
    await expect.poll(() => !!state.staffReviewRoute).toBe(true);
    const stale = state.staffReviewRoute!;
    await backToSavingOrder(page, locale).click();
    await page
      .getByRole('link', { name: tSavingStaffReview('staffBackToQueue', locale), exact: true })
      .click();
    await page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale), exact: true })
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await page.getByRole('link', { name: /Other Change Buyer/ }).click();
    await savingOperationLink(page, 'installation-address').click();
    region = page.getByTestId('saving-staff-address-form');
    form = region.locator('form');
    address = page.locator('#saving-amend-address');
    reason = page.locator('#saving-amend-reason');
    await expect(reason).toHaveValue('');
    await stale
      .fulfill({
        status: 403,
        json: {
          error: {
            code: 'AUTHZ:FORBIDDEN',
            message: 'OBSOLETE_PRIVATE_ADDRESS_DENIAL',
            correlationId: '89200000-0000-4000-8000-000000000018',
          },
        },
      })
      .catch(() => {});
    await expect(region).toBeVisible();
    await expect(region.getByRole('alert')).toHaveCount(0);
    await expect(region).not.toContainText('Scoped private address draft');
    await expect(region).not.toContainText('OBSOLETE_PRIVATE_ADDRESS_DENIAL');
  });
}
