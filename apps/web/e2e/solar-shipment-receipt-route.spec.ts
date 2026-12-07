import { confirmationText } from '@barghsa/i18n/confirmation';
import { documentText } from '@barghsa/i18n/documents';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSolar } from '@barghsa/i18n/solar';
import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import { solarPostal, solarProfile } from '../src/test/solar-staff-fixtures.js';
import {
  postalSiteAddress,
  postalReceipt,
  setSolarShipmentDate,
  setupSolarPostalForms,
} from './solar-postal-form-fixture';
import { test, expect, pdfPreviewImage } from './upload-fixture';
import { productionManifest } from './production-manifest';
import { setFixedCalendarTime } from './fixed-calendar-time';

for (const locale of ['en', 'fa'] as const) {
  for (const staff of [false, true]) {
    test(`${staff ? 'Staff' : 'Customer'} inspects the shipment receipt inside the current form (${locale})`, async ({
      page,
    }) => {
      const copy = (key: string) => tSolar(key, locale);
      const docs = (key: string) => documentText(key, locale);
      const previewAsset = (await productionManifest())[
        'src/components/SolarPostalReceiptImage.tsx'
      ]!.file;
      let assetRequests = 0;
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith(`/${previewAsset}`)) assetRequests += 1;
      });
      const { firstSolar, olderSolar, state } = await setupSolarPostalForms(
        page,
        locale,
        false,
        !staff
      );
      const shipment = `/solar/requests/${firstSolar}/shipment`;
      const decision = `/admin/solar-requests/${firstSolar}/postal/mark-incomplete`;
      const base = staff ? '/api/admin/documents' : '/api/documents';
      await page.route(`**/api/admin/solar/requests/${firstSolar}/postal`, (route) =>
        route.fulfill({ json: { ...solarPostal(firstSolar), receipt_image_id: postalReceipt } })
      );
      state.parcels[firstSolar]!.receipt_image_id = postalReceipt;
      let metadataReads = 0;
      let previews = 0;
      const fileName = 'postal-receipt.png';
      await page.route(`**${base}/${postalReceipt}`, (route) => {
        metadataReads += 1;
        return route.fulfill({
          json: {
            id: postalReceipt,
            profileId: solarProfile,
            businessRecordType: 'solar_request',
            businessRecordId: metadataReads === 1 ? olderSolar : firstSolar,
            category: 'image',
            originalName: fileName,
            detectedMime: 'image/png',
            state: 'Available',
            uploadedBy: 'buyer',
            uploadedByType: 'customer',
            revision: 2,
            sizeBytes: pdfPreviewImage.length,
            createdAt: '2026-09-23T10:00:00.000Z',
            updatedAt: '2026-09-23T10:00:00.000Z',
            history: [],
          },
        });
      });
      await page.route(`**${base}/${postalReceipt}/preview`, (route) => {
        previews += 1;
        expect(route.request().method()).toBe('GET');
        return route.fulfill({
          json: { url: new URL('/api/solar-postal-test-image', page.url()).href },
        });
      });
      await page.route('**/api/solar-postal-test-image', (route) =>
        route.fulfill({ contentType: 'image/png', body: pdfPreviewImage })
      );
      await page.goto(staff ? decision : shipment);
      const form = staff
        ? page.getByRole('form', { name: copy('postal_mark-incomplete') })
        : page.getByRole('group', { name: copy('postalShipment'), exact: true });
      const draft = staff
        ? form.locator('#solar-postal-reason')
        : form.getByLabel(copy('postalTracking'), { exact: true });
      const value = staff ? 'The original ownership certificate is missing.' : 'TRACK-72419';
      await draft.fill(value);
      expect(assetRequests).toBe(0);
      expect(metadataReads).toBe(0);
      expect(previews).toBe(0);

      const open = form.getByRole('button', { name: copy('postalPreviewReceipt'), exact: true });
      await open.press('Enter');
      await expect(form.getByText(docs('previewUnavailable'), { exact: true })).toBeVisible();
      expect(assetRequests).toBe(1);
      expect(previews).toBe(0);
      await form.getByRole('button', { name: docs('retry'), exact: true }).click();
      const image = form.locator('[data-slot="file-preview"] img');
      await expect(image).toHaveAttribute('alt', /postal-receipt\.png/);
      await expect
        .poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth))
        .toBeGreaterThan(0);
      await expect(draft).toHaveValue(value);
      expect(previews).toBe(1);
      expect(state.shipmentWrites).toEqual([]);
      expect(state.postalPreviews).toEqual([]);
      expect(state.postalWrites).toEqual([]);
      if (staff) {
        await form
          .getByRole('button', { name: copy('postalHideReceiptPreview'), exact: true })
          .press('Enter');
        await expect(open).toBeFocused();
      } else {
        const receipt = form.getByLabel(copy('postalReceipt'), { exact: true });
        await receipt.click();
        await page.getByRole('option', { name: copy('postalNoReceipt'), exact: true }).click();
        await expect(open).toHaveCount(0);
      }
      await expect(image).toHaveCount(0);
      await expect(draft).toHaveValue(value);
    });
  }

  test(`receipt page checks access and attaches only the confirmed image to the same draft (${locale})`, async ({
    page,
    uploadReceiver,
  }) => {
    await setFixedCalendarTime(page, new Date('2026-09-25T02:00:00Z'));
    const copy = (key: string) => tSolar(key, locale);
    const docs = (key: string) => documentText(key, locale);
    const { firstSolar, olderSolar, state } = await setupSolarPostalForms(
      page,
      locale,
      false,
      true
    );
    const base = `/solar/requests/${firstSolar}/shipment`;
    const editorPath = `${base}/upload-receipt`;
    const fileName = 'shipment-receipt.png';
    const id = 'c0000000-0000-4000-8000-000000000009';
    const document = {
      id,
      profileId: solarProfile,
      businessRecordType: 'solar_request',
      businessRecordId: firstSolar,
      category: 'image',
      originalName: fileName,
      detectedMime: 'image/png',
      uploadedBy: 'buyer',
      uploadedByType: 'customer',
      sizeBytes: pdfPreviewImage.length,
      createdAt: '2026-09-23T10:00:00.000Z',
      updatedAt: '2026-09-23T10:00:00.000Z',
    };
    let policyReads = 0;
    let reads = 0;
    const confirmations: unknown[] = [];
    await page.route('**/api/upload/policy/image', (route) => {
      policyReads++;
      return route.fulfill({ json: documentUploadPolicy('image') });
    });
    await page.route('**/api/documents?*', (route) => {
      reads++;
      return route.fulfill({ json: { documents: [], nextBefore: null } });
    });
    await page.route('**/api/documents', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        profileId: solarProfile,
        businessRecordType: 'solar_request',
        businessRecordId: firstSolar,
        category: 'image',
        fileName,
      });
      return route.fulfill({
        json: {
          document: { ...document, state: 'PendingUpload', revision: 1 },
          upload: { presignedUrl: uploadReceiver.url, headers: { 'If-None-Match': '*' } },
        },
      });
    });
    await page.route(`**/api/documents/${id}/confirm`, (route) => {
      confirmations.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          ...document,
          businessRecordId: confirmations.length === 1 ? olderSolar : firstSolar,
          state: 'Available',
          revision: 2,
        },
      });
    });

    const editor = page.locator('[data-slot="shipment-receipt"]');
    state.customerReadMode = 'denied';
    await page.goto(editorPath);
    await expect(editor.getByRole('alert')).toContainText(copy('postalLoadError'));
    expect(policyReads).toBe(0);
    await expect(editor.locator('input[type=file]')).toHaveCount(0);

    state.customerReadMode = 'success';
    await page.goto(base);
    const shipment = page.getByRole('group', { name: copy('postalShipment'), exact: true });
    const courier = shipment.getByLabel(copy('postalCourier'), { exact: true });
    const tracking = shipment.getByLabel(copy('postalTracking'), { exact: true });
    await courier.fill('پست پیشتاز');
    await tracking.fill('IR-1405-024');
    const date = shipment.getByLabel(copy('postalSendDate'), { exact: true });
    await setSolarShipmentDate(page, date, locale, '2026-09-23');
    const upload = shipment.getByRole('link', { name: copy('postalUploadReceipt'), exact: true });
    await expect(upload).toHaveAttribute('href', editorPath);
    await upload.click();
    await expect(page).toHaveURL(editorPath);
    await expect(shipment).toHaveCount(0);
    await expect(editor.getByText(postalSiteAddress[locale], { exact: true })).toBeVisible();
    const picker = editor.locator('input[type=file]');
    await expect(picker).toBeEnabled();
    await expect(editor.getByText(copy('postalReceiptUploadHelp'), { exact: true })).toBeVisible();
    const uploadImage = editor.getByRole('button', { name: docs('uploadImage'), exact: true });
    await expect(uploadImage).toBeDisabled();
    await picker.setInputFiles({ name: fileName, mimeType: 'image/png', buffer: pdfPreviewImage });
    await editor.getByRole('link', { name: copy('postalBackToShipment'), exact: true }).click();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await leave
      .getByRole('button', { name: formNavigationText('keepEditing', locale), exact: true })
      .click();
    await expect(editor.getByText(fileName, { exact: true })).toBeVisible();
    await expect(uploadImage).toBeEnabled();
    await editor.getByRole('button', { name: docs('cancel'), exact: true }).click();
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL(base);
    await expect(courier).toHaveValue('پست پیشتاز');
    await expect(tracking).toHaveValue('IR-1405-024');
    expect(uploadReceiver.uploads).toEqual([]);
    await upload.click();
    await expect(uploadImage).toBeDisabled();
    await picker.setInputFiles({ name: fileName, mimeType: 'image/png', buffer: pdfPreviewImage });
    await uploadImage.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    const retry = editor.getByRole('button', { name: docs('retryUpload'), exact: true });
    await expect(retry).toBeEnabled();
    await expect(page).toHaveURL(editorPath);
    await retry.click();

    await expect(page).toHaveURL(base);
    await expect(courier).toHaveValue('پست پیشتاز');
    await expect(tracking).toHaveValue('IR-1405-024');
    if (locale === 'fa') await expect(date).toContainText('۱ مهر ۱۴۰۵');
    else await expect(date).toHaveValue('2026-09-23');
    const receipt = shipment.getByLabel(copy('postalReceipt'), { exact: true });
    await expect(receipt).toBeFocused();
    await expect(receipt).toHaveValue(fileName);
    const selected = shipment
      .getByRole('status')
      .filter({ hasText: copy('postalReceiptSelected') });
    await expect(selected).toBeVisible();
    await receipt.click();
    await page.getByRole('option', { name: copy('postalNoReceipt'), exact: true }).click();
    await expect(receipt).toHaveValue(copy('postalNoReceipt'));
    await expect(selected).toHaveCount(0);
    expect(confirmations).toHaveLength(2);
    expect(confirmations[0]).toEqual(confirmations[1]);
    expect(uploadReceiver.uploads).toHaveLength(1);
    expect(uploadReceiver.uploads[0]?.body.equals(pdfPreviewImage)).toBe(true);
    expect(state.shipmentWrites).toEqual([]);
    expect(reads).toBeGreaterThan(0);
  });
}
