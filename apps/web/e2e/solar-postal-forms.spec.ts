import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { formatNumber } from '@barghsa/i18n/numbers';
import type { Locator, Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { t } from '@barghsa/i18n/app';
import { documentText } from '@barghsa/i18n/documents';
import { tSolar } from '@barghsa/i18n/solar';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import {
  jalaliDay,
  postalReceipt,
  setSolarShipmentDate,
  setupSolarPostalForms,
} from './solar-postal-form-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { checkRoutePresentation } from './route-presentation';
import { setFixedCalendarTime } from './fixed-calendar-time';
import { solarProfile } from '../src/test/solar-staff-fixtures';

test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Tehran' });
const settings = [
  ['en', 'light'],
  ['fa', 'dark'],
] as const;

test('postal confirmation previews only the receipt attached to the reviewed shipment', async ({
  page,
  baseURL,
}) => {
  const locale = 'en';
  const copy = (key: string) => tSolar(key, locale);
  const { firstSolar, olderSolar, postalReview, state } = await setupSolarPostalForms(
    page,
    locale,
    false
  );
  await page.route(`**/api/admin/solar/requests/${firstSolar}/postal/review`, (route) => {
    const body = route.request().postDataJSON();
    const review = postalReview(body);
    return route.fulfill({
      json: { ...review, data: { ...review.data, receiptImageId: postalReceipt } },
    });
  });
  let correctRequest = false;
  let reads = 0;
  let previews = 0;
  await page.route(`**/api/admin/documents/${postalReceipt}`, (route) => {
    reads++;
    return route.fulfill({
      json: {
        id: postalReceipt,
        profileId: solarProfile,
        businessRecordType: 'solar_request',
        businessRecordId: correctRequest ? firstSolar : olderSolar,
        originalName: 'postal-receipt.png',
        category: 'image',
        state: 'Available',
        revision: 1,
        sizeBytes: 68,
        uploadedByType: 'customer',
        detectedMime: 'image/png',
        createdAt: '2026-09-23T10:00:00.000Z',
        history: [],
      },
    });
  });
  const imageUrl = new URL('/__test/postal-receipt.png', baseURL).href;
  await page.route(`**/api/admin/documents/${postalReceipt}/preview`, (route) => {
    previews++;
    return route.fulfill({ json: { url: imageUrl } });
  });
  await page.route(imageUrl, (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kvakAAAAASUVORK5CYII=',
        'base64'
      ),
    })
  );
  await page.goto(`/admin/solar-requests/${firstSolar}/postal/confirm-received`);
  await page.locator('main form button[type=submit]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(copy('postal_received'), { exact: true })).toBeInViewport();
  await expect(dialog.getByText('23 September 2026', { exact: true })).toBeVisible();
  expect(reads).toBe(0);
  await dialog
    .getByRole('button', { name: copy('postalPreviewReceipt'), exact: true })
    .press('Enter');
  await expect(dialog.getByText(documentText('previewUnavailable', locale))).toBeVisible();
  expect(previews).toBe(0);
  correctRequest = true;
  await dialog.getByRole('button', { name: documentText('retry', locale), exact: true }).click();
  const image = dialog.getByRole('img', { name: 'postal-receipt.png' });
  await expect(image).toBeVisible();
  await expect(image).toHaveJSProperty('naturalWidth', 1);
  expect(reads).toBe(2);
  expect(previews).toBe(1);
  expect(state.postalWrites).toEqual([]);
});

async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-message/);
}
async function inspectForm(page: Page, scope: Locator, selector: string) {
  expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const field of await scope
    .locator(':is(input,textarea,select,button):not([aria-hidden="true"]):not([type="hidden"])')
    .all()) {
    const bounds = await field.boundingBox();
    if (bounds) {
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
    }
  }
}

for (const [locale, theme] of settings) {
  const copy = (key: string) => tSolar(key, locale);
  test(`customer can enter, keep and reset shipment details (${locale}, ${theme})`, async ({
    page,
  }) => {
    const { state, firstSolar } = await setupSolarPostalForms(page, locale, theme === 'dark', true);
    const record = `/solar/requests/${firstSolar}`;
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(`${record}/shipment`);
    const form = page.getByRole('group', { name: copy('postalShipment'), exact: true });
    const courier = form.getByLabel(copy('postalCourier'), { exact: true });
    const tracking = form.getByLabel(copy('postalTracking'), { exact: true });
    const back = page.getByRole('link', { name: copy('backToSolarRequest'), exact: true });
    const save = form.getByRole('button', { name: copy('postalSubmit'), exact: true });
    const reset = form.getByRole('button', { name: copy('postalResetDetails'), exact: true });
    await page
      .getByRole('button', { name: copy('postalEnterShipmentDetails'), exact: true })
      .click();
    await expect(courier).toBeFocused();
    await courier.fill('  Unsent Express Post  ');
    await tracking.fill('  IR-1405-024  ');
    await expect(save).toBeInViewport({ ratio: 0.98 });
    await back.click();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keep = leave.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(courier).toHaveValue('  Unsent Express Post  ');
    await expect(tracking).toHaveValue('  IR-1405-024  ');

    state.parcels[firstSolar]!.courier = 'Latest saved courier';
    state.parcels[firstSolar]!.tracking_number = 'SAVED-TRACKING';
    const reads = state.customerReads.length;
    await page.getByRole('button', { name: copy('postalTrackingReload'), exact: true }).click();
    await expect.poll(() => state.customerReads.length).toBeGreaterThan(reads);
    await expect(courier).toHaveValue('  Unsent Express Post  ');
    await reset.click();
    await expect(courier).toBeFocused();
    await expect(courier).toHaveValue('Latest saved courier');
    await expect(tracking).toHaveValue('SAVED-TRACKING');
    await expect(reset).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(record);
    expect(state.shipmentWrites).toEqual([]);
  });

  test(`solar postal receipt images announce loading, failure and an empty retry (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, firstSolar } = await setupSolarPostalForms(page, locale, theme === 'dark', true);
    const initialReads: Route[] = [];
    let retryReady = false;
    let reads = 0;
    await page.route(
      (url) =>
        url.pathname === '/api/documents' &&
        url.searchParams.get('businessRecordId') === firstSolar &&
        url.searchParams.get('category') === 'image',
      async (route) => {
        reads++;
        if (!retryReady) initialReads.push(route);
        else await route.fulfill({ json: { documents: [], nextBefore: null } });
      }
    );
    await page.goto(`/solar/requests/${firstSolar}/shipment`);
    const form = page.getByRole('group', { name: copy('postalShipment'), exact: true });
    const loading = form.getByText(copy('postalReceiptLoading'), { exact: true });
    const empty = form.getByText(copy('postalReceiptEmpty'), { exact: true });
    const courier = form.getByLabel(copy('postalCourier'), { exact: true });
    await expect(loading).toBeVisible();
    await expect(empty).toHaveCount(0);
    await courier.fill('  Unsent postal draft  ');
    await expect.poll(() => initialReads.length).toBeGreaterThan(0);
    if (locale === 'fa' && info.project.name === 'mobile-safari') {
      await form.screenshot({ path: info.outputPath('solar-receipt-images-loading.png') });
    }
    retryReady = true;
    // The development build can cancel an initial read during Strict Mode remounting.
    await Promise.all(initialReads.map((route) => route.fulfill({ status: 503, json: {} })));
    const error = form.getByRole('alert').filter({ hasText: copy('postalReceiptLoadError') });
    await expect(error).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    const postalReads = state.customerReads.length;
    const readsBeforeRetry = reads;
    const retry = error.getByRole('button', { name: copy('retry'), exact: true });
    await retry.focus();
    await retry.press('Enter');
    await expect(empty).toBeVisible();
    await expect(error).toHaveCount(0);
    await expect(courier).toHaveValue('  Unsent postal draft  ');
    expect(reads).toBe(readsBeforeRetry + 1);
    expect(state.customerReads).toHaveLength(postalReads);
    expect(state.shipmentWrites).toEqual([]);
  });

  test(`solar postal customer form retains captured shipment and recovers by fresh read (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    await setFixedCalendarTime(page, new Date('2026-09-25T02:00:00Z'));
    const { state, persistShipment, customerState, firstSolar, olderSolar } =
      await setupSolarPostalForms(page, locale, theme === 'dark', true);
    await page.goto(`/solar/requests/${firstSolar}/shipment`);
    const postal = page.getByRole('region', { name: copy('postalStage'), exact: true });
    const form = postal.getByRole('group', { name: copy('postalShipment'), exact: true });
    const courier = form.getByLabel(copy('postalCourier'), { exact: true });
    const tracking = form.getByLabel(copy('postalTracking'), { exact: true });
    const date = form.getByLabel(copy('postalSendDate'), { exact: true });
    const receipt = form.getByLabel(copy('postalReceipt'), { exact: true });
    const submit = form.getByRole('button', { name: copy('postalSubmit'), exact: true });
    const reload = postal.getByRole('button', { name: copy('postalTrackingReload'), exact: true });
    const back = page.getByRole('link', { name: copy('backToSolarRequest'), exact: true });
    for (const field of [courier, tracking, date]) {
      await expect(field).toHaveAttribute('aria-required', 'true');
    }
    await expect(receipt).not.toHaveAttribute('aria-required', 'true');
    await expect(receipt).not.toHaveAttribute('required');
    await courier.fill('Courier');
    await tracking.fill('TRACKING');
    await submit.click();
    await focusedError(date);
    expect(state.shipmentWrites).toEqual([]);
    if (locale === 'fa') {
      await date.press('ArrowDown');
      await expect(jalaliDay(page, '2026-09-26')).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(date).toBeFocused();
    } else {
      await expect(date).toHaveAttribute('max', '2026-09-25');
    }
    await setSolarShipmentDate(page, date, locale, '2026-09-23');
    const dateModes = settingsDateEntryText[locale];
    const useDateMode = (mode: 'manual' | 'calendar') =>
      form.getByRole('button', {
        name: `${copy('postalSendDate')} · ${dateModes[mode]}`,
        exact: true,
      });
    if (locale === 'en') await useDateMode('calendar').click();
    await useDateMode('manual').click();
    await expect(date).toBeFocused();
    await expect(date).toHaveAttribute('max', '2026-09-25');
    await expect(date).toHaveValue('2026-09-23');
    await date.fill('2026-09-26');
    await submit.click();
    await focusedError(date);
    expect(state.shipmentWrites).toEqual([]);
    await date.fill('2026-09-23');
    if (locale === 'fa') await useDateMode('calendar').click();
    await courier.fill('C'.repeat(101));
    await tracking.fill('T'.repeat(201));
    await submit.click();
    await focusedError(courier);
    expect(state.shipmentWrites).toEqual([]);
    await courier.fill('C'.repeat(100));
    await tracking.fill('T'.repeat(200));
    await submit.click();
    await focusedError(tracking);
    await expect(courier).toHaveValue('C'.repeat(100));
    await expect(tracking).toHaveValue('T'.repeat(200));
    if (locale === 'fa') await expect(date).toContainText('۱ مهر ۱۴۰۵');
    else await expect(date).toHaveValue('2026-09-23');
    expect(state.shipmentWrites).toEqual([
      { courier: 'C'.repeat(100), trackingNumber: 'T'.repeat(200), sendDate: '2026-09-23' },
    ]);

    await courier.fill('  Captured courier  ');
    await tracking.fill('  CAPTURED-TRACKING  ');
    await expect(receipt).toHaveAccessibleDescription(copy('postalReceiptHelp'));
    await receipt.click();
    await receipt.fill('no such receipt');
    await expect(page.getByText(copy('postalReceiptNoMatches'), { exact: true })).toBeVisible();
    await receipt.fill('postal');
    const file = page.getByRole('option', { name: 'postal-receipt.png', exact: true });
    await expect(file).toHaveAccessibleDescription(/PNG/);
    await receipt.press('Enter');
    await expect(receipt).toHaveValue('postal-receipt.png');
    const upload = form.getByRole('link', { name: copy('postalUploadReceipt'), exact: true });
    await upload.click();
    await expect(page).toHaveURL(`/solar/requests/${firstSolar}/shipment/upload-receipt`);
    const uploadEditor = page.locator('[data-slot="shipment-receipt"]');
    await expect(uploadEditor.locator('form')).toBeVisible();
    await expect(form).toHaveCount(0);
    await uploadEditor
      .getByRole('button', { name: documentText('cancel', locale), exact: true })
      .click();
    await expect(uploadEditor).toHaveCount(0);
    await expect(page).toHaveURL(`/solar/requests/${firstSolar}/shipment`);
    await expect(receipt).toBeFocused();
    await expect(receipt).toHaveValue('postal-receipt.png');
    await expect(courier).toHaveValue('  Captured courier  ');
    await expect(tracking).toHaveValue('  CAPTURED-TRACKING  ');
    if (locale === 'fa') await expect(date).toContainText('۱ مهر ۱۴۰۵');
    else await expect(date).toHaveValue('2026-09-23');
    expect(state.shipmentWrites).toHaveLength(1);
    await inspectForm(page, form, '[aria-label="' + copy('postalStage') + '"]');
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ ...viewport, width: 320 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await expect(receipt).toBeVisible();
    await expect(upload).toBeVisible();
    await page.setViewportSize(viewport);
    await checkRoutePresentation(page, info, locale);
    await expect(tracking).toHaveValue('  CAPTURED-TRACKING  ');
    if (locale === 'en' && info.project.name === 'chromium')
      await postal.screenshot({ path: info.outputPath('solar-postal-customer-en-light.png') });
    const captured = {
      courier: 'Captured courier',
      trackingNumber: 'CAPTURED-TRACKING',
      sendDate: '2026-09-23',
      receiptImageId: postalReceipt,
    };
    state.shipmentMode = 'held';
    await submit.click();
    await expect.poll(() => !!state.shipment).toBe(true);
    await expect(submit).toBeDisabled();
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await expect(courier).toBeDisabled();
    await expect(tracking).toBeDisabled();
    await form.locator('form').dispatchEvent('submit');
    await form.locator('form').dispatchEvent('submit');
    expect(state.shipmentWrites).toHaveLength(2);
    expect(state.shipmentWrites[1]).toEqual(captured);
    persistShipment();
    await state.shipment!.fulfill({ status: 503, json: {} });
    await expect(postal.getByRole('alert').first()).toBeVisible();
    await expect(reload).toBeEnabled();
    await expect(back).toBeEnabled();
    await expect(submit).toBeDisabled();
    await expect(courier).toHaveValue('  Captured courier  ');
    await expect(tracking).toHaveValue('  CAPTURED-TRACKING  ');
    state.customerReadMode = 'mismatch';
    const beforeRecovery = state.customerReads.length;
    await reload.click();
    await expect.poll(() => state.customerReads.length).toBeGreaterThan(beforeRecovery);
    await expect(postal.getByRole('alert').first()).toBeVisible();
    await expect(submit).toBeDisabled();
    await expect(tracking).toHaveValue('  CAPTURED-TRACKING  ');
    expect(state.shipmentWrites).toHaveLength(2);
    state.customerReadMode = 'success';
    await reload.click();
    await expect(form).toHaveCount(0);
    await expect(postal).toContainText(captured.courier);
    await expect(postal).toContainText(captured.trackingNumber);
    expect(state.shipmentWrites).toHaveLength(2);

    // A read from the old request cannot overwrite a new request's private draft.
    state.customerReadMode = 'held';
    await reload.click();
    await expect.poll(() => !!state.customerRead).toBe(true);
    state.customerReadMode = 'success';
    await page.goto(`/solar/requests/${olderSolar}/shipment`);
    await expect(courier).toBeVisible();
    await expect(courier).toHaveValue('');
    await courier.fill('PRIVATE_NEW_SCOPE_DRAFT');
    await state.customerRead!.fulfill({
      json: {
        ...customerState(firstSolar),
        postal: { ...customerState(firstSolar).postal, courier: 'PRIVATE_OLD_SCOPE_COURIER' },
      },
    });
    await expect(courier).toHaveValue('PRIVATE_NEW_SCOPE_DRAFT');
    await expect(postal).not.toContainText('PRIVATE_OLD_SCOPE_COURIER');
    state.customerReadMode = 'denied';
    await reload.click();
    await expect(postal.getByRole('alert').first()).toBeVisible();
    await expect(courier).toHaveCount(0);
    await expect(postal).not.toContainText('Original postal guidance');
    await expect(postal).not.toContainText('راهنمای ارسال اصل مدارک');
    await expect(postal).not.toContainText('PRIVATE_NEW_SCOPE_DRAFT');
    await expect(postal).not.toContainText(captured.trackingNumber);
    expect(state.shipmentWrites).toHaveLength(2);
  });

  test(`solar postal staff forms keep independent drafts through receipt recovery and protected decisions (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, finalReview } = await setupSolarPostalForms(page, locale, theme === 'dark');
    await page.goto('/admin/solar-postal');
    await page
      .getByRole('link', { name: tSolarStaffRecord('editPostalGuidance', locale), exact: true })
      .click();
    await expect(page).toHaveURL('/admin/solar-requests/guidance/postal');

    const guidance = page.getByRole('group', {
      name: copy('postalGuidance'),
      exact: true,
      includeHidden: true,
    });
    const en = guidance.getByLabel(copy('postalGuidance_en'), { exact: true });
    const fa = guidance.getByLabel(copy('postalGuidance_fa'), { exact: true });
    const add = guidance.getByRole('button', {
      name: tSolarStaffRecord('guidanceAddDocument', locale),
      exact: true,
    });
    await add.click();
    const originalsFa = page.locator('#solar-postal-guidance-item-0-fa');
    const originalsEn = page.locator('#solar-postal-guidance-item-0-en');
    const secondFa = page.locator('#solar-postal-guidance-item-1-fa');
    const secondEn = page.locator('#solar-postal-guidance-item-1-en');
    const address = guidance.getByLabel(copy('postalGuidance_destinationAddress'), { exact: true });
    const contact = guidance.getByLabel(copy('postalGuidance_contactDetails'), { exact: true });
    const save = guidance.getByRole('button', { name: copy('postalSaveGuidance'), exact: true });
    for (const field of [fa, en]) await expect(field).toHaveAttribute('aria-required', 'true');
    for (const field of [originalsFa, originalsEn])
      await expect(field).toHaveAttribute('aria-required', 'true');
    for (const field of [address, contact])
      await expect(field).not.toHaveAttribute('aria-required', 'true');
    const reload = page.locator('#solar-postal-guidance-reload');
    await en.fill('  Captured postal guidance  ');
    await fa.fill('  راهنمای جدید ارسال مدارک  ');
    await address.fill('  Destination draft  ');
    await contact.fill('  Contact draft  ');
    await originalsFa.fill('اصل اول');
    await add.click();
    await secondFa.fill('اصل دوم');
    await originalsEn.fill('First original');
    await save.click();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .toBe('solar-postal-guidance-item-1-en');
    expect(state.guidanceWrites).toEqual([]);
    await secondEn.fill('Second original');
    const pairNumber = (value: number) => new Intl.NumberFormat(locale).format(value);
    await guidance
      .getByRole('button', {
        name: tSolarStaffRecord('guidanceMoveDocumentDown', locale).replace(
          '{number}',
          pairNumber(1)
        ),
        exact: true,
      })
      .press('Enter');
    await expect(
      guidance.getByRole('button', {
        name: tSolarStaffRecord('guidanceMoveDocumentUp', locale).replace(
          '{number}',
          pairNumber(2)
        ),
        exact: true,
      })
    ).toBeFocused();
    await expect(originalsFa).toHaveValue('اصل دوم');
    const previewName = tSolarStaffRecord('guidancePreview', locale);
    const previewToggle = guidance.locator('summary').getByText(previewName, { exact: true });
    await previewToggle.click();
    const preview = guidance.getByRole('region', { name: previewName, exact: true });
    await preview.getByRole('button', { name: 'English', exact: true }).click();
    await expect(preview.locator('[lang="en"][dir="ltr"]')).toContainText(
      'Captured postal guidance'
    );
    await expect(preview.getByRole('listitem')).toHaveText(['Second original', 'First original']);
    await expect(preview.getByText('Destination draft', { exact: true })).toBeVisible();
    await expect(preview.getByText('Contact draft', { exact: true })).toBeVisible();
    expect(state.guidanceWrites).toEqual([]);
    await previewToggle.click();
    await save.click();
    let dialog = page.getByRole('dialog', { name: copy('postalSaveGuidance'), exact: true });
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await focusedError(originalsEn);
    await expect(en).toHaveValue('  Captured postal guidance  ');
    const capturedGuidance = {
      fa: 'راهنمای جدید ارسال مدارک',
      en: 'Captured postal guidance',
      destinationAddress: 'Destination draft',
      contactDetails: 'Contact draft',
      originals: [
        { fa: 'اصل دوم', en: 'Second original' },
        { fa: 'اصل اول', en: 'First original' },
      ],
    };
    expect(state.guidanceWrites).toEqual([capturedGuidance]);
    state.guidanceMode = 'unsafe';
    await save.click();
    dialog = page.getByRole('dialog', { name: copy('postalSaveGuidance'), exact: true });
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog).not.toContainText('PRIVATE_REVIEW_HASH');
    await expect(originalsEn).not.toHaveAttribute('aria-invalid', 'true');
    let cancel = dialog.getByRole('button', { name: t('team.cancel', locale), exact: true });
    await expect(cancel).toBeEnabled();
    await cancel.click();
    await expect(dialog).toHaveCount(0);
    state.guidanceMode = 'mismatch';
    await save.click();
    dialog = page.getByRole('dialog', { name: copy('postalSaveGuidance'), exact: true });
    await dialog.locator('button[type=submit]').click();
    cancel = dialog.getByRole('button', { name: t('team.cancel', locale), exact: true });
    await expect(cancel).toBeEnabled();
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    const uncertainWrites = state.guidanceWrites.length;
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.guidanceWrites).toHaveLength(uncertainWrites);
    await cancel.click();
    await expect(dialog).toHaveCount(0);
    await expect(save).toBeDisabled();
    await expect(en).toHaveValue('  Captured postal guidance  ');
    state.guidanceReadMode = 'unavailable';
    const beforeReload = state.guidanceReads;
    await reload.click();
    await expect.poll(() => state.guidanceReads).toBeGreaterThan(beforeReload);
    await expect(save).toBeDisabled();
    await expect(en).toHaveValue('  Captured postal guidance  ');
    state.guidanceReadMode = 'success';
    await reload.click();
    await expect(save).toBeEnabled();
    expect(state.guidanceWrites).toHaveLength(uncertainWrites);
    state.guidanceMode = 'success';
    const beforeGuidanceSave = state.queueReads;
    await save.click();
    dialog = page.getByRole('dialog', { name: copy('postalSaveGuidance'), exact: true });
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(en).toHaveValue(capturedGuidance.en);
    expect(state.guidanceWrites.at(-1)).toEqual(capturedGuidance);
    expect(state.queueReads).toBe(beforeGuidanceSave);
    const shipment = page.getByRole('group', { name: copy('postalShipment'), exact: true });
    await inspectForm(
      page,
      guidance,
      `[aria-label="${copy('postalGuidance')}"], [aria-label="${copy('postalShipment')}"]`
    );
    if (locale === 'fa' && info.project.name === 'mobile-safari')
      await guidance.screenshot({ path: info.outputPath('solar-postal-staff-fa-dark.png') });

    const back = page.getByRole('link', {
      name: tSolarStaffRecord('backToPostal', locale),
      exact: true,
    });
    await back.click();
    await page.getByRole('link', { name: /First solar buyer/ }).click();
    const reason = page.locator('#solar-postal-reason');
    await expect(reason).toHaveCount(0);
    await inspectForm(page, shipment, `[aria-label="${copy('postalShipment')}"]`);
    const backToShipment = page.getByRole('link', {
      name: tSolarStaffRecord('backToShipmentReview', locale),
      exact: true,
    });
    await page.getByRole('link', { name: copy('postal_mark-incomplete'), exact: true }).click();
    await expect(page).toHaveURL(/\/postal\/mark-incomplete$/);
    await expect(reason).toHaveAttribute('aria-required', 'true');
    const example = tSolarStaffRecord('shipmentNoteExample', locale);
    await expect(reason).toHaveAccessibleDescription(example);
    const submitDecision = page.locator('main form button[type=submit]');
    const draft = '  The parcel does not contain the signed plan.  ';
    await reason.fill(draft);
    await backToShipment.click();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
    });
    const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(reason).toHaveValue(draft);
    const clear = page.getByRole('button', { name: tSolarStaffRecord('clearNote', locale) });
    await clear.click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveValue('');
    await expect(clear).toHaveCount(0);
    expect(state.postalPreviews).toEqual([]);
    await reason.fill('ر'.repeat(1001));
    await submitDecision.click();
    await focusedError(reason);
    await expect(reason).toHaveAccessibleDescription(`${example} ${copy('postalReasonInvalid')}`);
    const numberStyle = locale === 'fa' ? 'persian' : 'western';
    await expect(reason.locator('..').locator('bdi')).toHaveText(
      `${formatNumber(1001, locale, { numberStyle })} / ${formatNumber(1000, locale, { numberStyle })}`
    );
    expect(state.postalPreviews).toEqual([]);
    await reason.fill('ر'.repeat(1000));
    await submitDecision.click();
    await focusedError(reason);
    await expect(reason).toHaveValue('ر'.repeat(1000));
    expect(state.postalPreviews).toEqual([{ decision: 'incomplete', reason: 'ر'.repeat(1000) }]);
    expect(state.postalWrites).toEqual([]);
    state.postalPreviewMode = 'success';
    await submitDecision.click();
    dialog = page.getByRole('dialog', { name: copy('postal_mark-incomplete'), exact: true });
    await expect(
      dialog.getByText(tSolarStaffRecord('incompleteReason', locale), { exact: true })
    ).toBeVisible();
    const capturedIssue = { reason: 'ر'.repeat(1000), expectedReviewHash: 'a'.repeat(64) };
    await dialog.locator('button[type=submit]').click();
    await dialog.locator('input[type=password]').fill('synthetic-password');
    const beforeIssue = state.queueReads;
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.stepUp).toBe(true);
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.verifications).toBe(1);
    expect(state.postalWrites).toEqual([capturedIssue]);
    state.verified = true;
    await state.stepUp!.fulfill({ json: { verified: true } });
    await expect(dialog).toHaveCount(0);
    expect(state.postalWrites).toEqual([capturedIssue, capturedIssue]);
    await expect.poll(() => state.queueReads).toBeGreaterThan(beforeIssue);

    await expect(submitDecision).toHaveCount(0);
    await backToShipment.click();
    await back.click();
    await page.getByRole('link', { name: /Older solar buyer/ }).click();
    const close = page.getByRole('link', { name: copy('solarCloseNoContract'), exact: true });
    await close.click();
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await submitDecision.click();
    await focusedError(reason);
    expect(state.finalPreviews).toEqual([]);
    await reason.fill('ف'.repeat(1001));
    await submitDecision.click();
    await focusedError(reason);
    expect(state.finalPreviews).toEqual([]);
    await reason.fill('ف'.repeat(1000));
    await submitDecision.click();
    await expect.poll(() => !!state.finalPreview).toBe(true);
    await backToShipment.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await back.click();
    await page.getByRole('link', { name: /First solar buyer/ }).click();
    await expect(close).toHaveCount(0);
    await state.finalPreview!.fulfill({ json: finalReview(state.finalPreviews.at(-1)!) });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(state.finalWrites).toEqual([]);
    await back.click();
    await page.getByRole('link', { name: /Older solar buyer/ }).click();
    await close.click();
    await expect(reason).toHaveValue('');
    await reason.fill('ف'.repeat(1000));
    state.finalPreviewMode = 'success';
    await submitDecision.click();
    dialog = page.getByRole('dialog', { name: copy('solarCloseNoContract'), exact: true });
    await approveRiskConfirmation(page, locale, 'destructive');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    expect(state.finalPreviews.at(-1)).toEqual({
      decision: 'close-no-contract',
      reason: 'ف'.repeat(1000),
    });
    expect(state.finalWrites).toEqual([
      { reason: 'ف'.repeat(1000), expectedReviewHash: 'b'.repeat(64) },
    ]);
    await expect(submitDecision).toHaveCount(0);
    await back.click();
    await expect(page.getByRole('link', { name: /Older solar buyer/ })).toHaveCount(0);
    await page
      .getByRole('link', {
        name: tSolarStaffRecord('editPostalGuidance', locale),
        exact: true,
      })
      .click();
    await expect(en).toHaveValue(capturedGuidance.en);
    expect(state.finalClosed).toBe(true);
  });

  test(`solar postal closing reason is required when it is the only decision (${locale}, ${theme})`, async ({
    page,
  }) => {
    const { state } = await setupSolarPostalForms(page, locale, theme === 'dark');
    state.finalStatus = 'approved';
    await page.goto('/admin/solar-postal');
    await page.getByRole('link', { name: /Older solar buyer/ }).click();
    const reason = page.locator('#solar-postal-reason');
    await expect(
      page.getByRole('link', { name: copy('solarFinalApprove'), exact: true })
    ).toHaveCount(0);
    await page.getByRole('link', { name: copy('solarCloseNoContract'), exact: true }).click();
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await reason.fill('  ');
    await page.locator('main form button[type=submit]').click();
    await focusedError(reason);
    await expect(reason).toHaveAccessibleDescription(
      `${tSolarStaffRecord('closureExample', locale)} ${copy('postalReasonInvalid')}`
    );
    expect(state.finalPreviews).toEqual([]);
    expect(state.finalWrites).toEqual([]);
  });
}
