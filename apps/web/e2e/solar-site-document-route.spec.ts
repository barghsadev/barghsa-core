import { confirmationText } from '@barghsa/i18n/confirmation';
import { documentText } from '@barghsa/i18n/documents';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSolar } from '@barghsa/i18n/solar';
import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import { solarProfile } from '../src/test/solar-staff-fixtures.js';
import { postalSiteAddress, setupSolarPostalForms } from './solar-postal-form-fixture';
import { test, expect, pdfPreviewFixture } from './upload-fixture';

test('solar site document pages keep replacement and upload bound to the same request', async ({
  page,
  uploadReceiver,
}) => {
  const locale = 'fa';
  const copy = (key: string) => tSolar(key, locale);
  const docs = (key: string) => documentText(key, locale);
  const { firstSolar, olderSolar } = await setupSolarPostalForms(page, locale, false, true);
  const request = `/solar/requests/${firstSolar}`;
  const queue = `${request}/documents`;
  const id = 'c0000000-0000-4000-8000-000000000001';
  const newId = 'c0000000-0000-4000-8000-000000000002';
  const original = {
    id,
    profileId: solarProfile,
    businessRecordType: 'solar_request',
    businessRecordId: firstSolar,
    category: 'document',
    originalName: 'site-plan.pdf',
    state: 'Rejected',
    uploadedByType: 'customer',
    detectedMime: 'application/pdf',
    revision: 4,
    sizeBytes: 300,
    createdAt: '2026-09-23T10:00:00.000Z',
    rejectionReason: 'ابعاد سقف در نقشه خوانا نیست.',
    permissions: { download: true, write: true, replace: true, remove: true },
  };
  const file = pdfPreviewFixture();
  const successor = {
    ...original,
    id: newId,
    originalName: 'revised-site-plan.pdf',
    rejectionReason: null,
    supersedesDocumentId: id,
    sizeBytes: file.length,
    revision: 1,
  };
  let phase = 'changes_requested';
  let wrongRequest = false;
  let confirmed = false;
  let policyReads = 0;
  let scanPending = true;
  let listPagePending = false;
  let listUnavailable = false;
  const cursor = '2026-09-23T10:00:00.000Z';
  const photo = {
    ...original,
    id: 'c0000000-0000-4000-8000-000000000003',
    originalName: 'roof-photo.pdf',
    state: 'Available',
    rejectionReason: null,
  };
  const readOnly = {
    ...original,
    id: 'c0000000-0000-4000-8000-000000000004',
    originalName: 'archived-plan.pdf',
    rejectionReason: 'نسخهٔ بایگانی است.',
    permissions: { download: true, write: false, replace: false, remove: false },
  };
  let documentSubmissions = 0;
  await page.route(`**/api${request}`, (route) =>
    route.fulfill({
      json: {
        request: {
          id: firstSolar,
          profile_id: solarProfile,
          status: phase,
          site_address: postalSiteAddress.fa,
          submitted_at: original.createdAt,
        },
      },
    })
  );
  const wanted = 'نقشه به‌روز محل نصب';
  await page.route(`**/api${queue}`, (route) =>
    route.fulfill({
      json: {
        guidance: {
          fa: 'نقشه محل را بررسی و بارگذاری کنید.',
          en: 'Upload a site plan.',
          suggestions: [],
        },
        requestedDocuments: [{ id: 'request-plan', description: wanted }],
      },
    })
  );
  await page.route('**/api/documents?*', (route) => {
    if (listUnavailable) return route.fulfill({ status: 503, json: {} });
    if (new URL(route.request().url()).searchParams.has('before'))
      return route.fulfill({ json: { documents: [photo, readOnly], nextBefore: null } });
    return route.fulfill({
      json: {
        documents: confirmed
          ? [{ ...successor, state: 'Available', revision: 2 }]
          : [{ ...original, state: scanPending ? 'PendingScan' : original.state }],
        nextBefore: listPagePending ? cursor : null,
      },
    });
  });
  await page.route(`**/api${queue}/complete`, (route) => {
    documentSubmissions++;
    return route.fulfill({ status: 409, json: {} });
  });
  await page.route(`**/api/documents/${id}`, (route) =>
    route.fulfill({
      json: { ...original, businessRecordId: wrongRequest ? olderSolar : firstSolar, history: [] },
    })
  );
  await page.route('**/api/upload/policy/document', (route) => {
    policyReads++;
    return route.fulfill({ json: documentUploadPolicy('document') });
  });
  await page.route('**/api/documents', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({
      profileId: solarProfile,
      businessRecordType: 'solar_request',
      businessRecordId: firstSolar,
      supersedesDocumentId: id,
      category: 'document',
      fileName: successor.originalName,
    });
    return route.fulfill({
      json: {
        document: { ...successor, state: 'PendingUpload' },
        upload: { presignedUrl: uploadReceiver.url, headers: { 'If-None-Match': '*' } },
      },
    });
  });
  await page.route(`**/api/documents/${newId}/confirm`, (route) => {
    confirmed = true;
    return route.fulfill({ json: { ...successor, state: 'Available', revision: 2 } });
  });

  const replacement = `${queue}/${id}/replace`;
  const editor = page.locator('[data-slot="solar-document-editor"]');
  phase = 'waiting_for_postal_submission';
  await page.goto(`${queue}/new`);
  await expect(page.getByText(copy('documentStageUnavailable'), { exact: true })).toBeVisible();
  expect(policyReads).toBe(0);

  phase = 'changes_requested';
  wrongRequest = true;
  await page.goto(`${queue}/${id}`);
  await expect(
    page.getByRole('region', { name: docs('details'), exact: true }).getByRole('alert')
  ).toContainText(docs('denied'));
  await page.goto(replacement);
  await expect(editor.getByRole('alert')).toContainText(docs('denied'));
  expect(policyReads).toBe(0);

  wrongRequest = false;
  await page.goto(queue);
  const review = page.getByRole('region', { name: copy('documentGuidance'), exact: true });
  const reviewSubmission = review.getByRole('link', { name: copy('reviewDocumentSet') });
  const all = page.getByRole('checkbox', { name: copy('allUploaded'), exact: true });
  await expect(all).toHaveCount(0);
  await reviewSubmission.click();
  await expect(page).toHaveURL(`${queue}/review`);
  await expect(
    page.getByRole('heading', { name: copy('reviewDocumentSet'), exact: true })
  ).toBeFocused();
  await expect(page.getByText(original.originalName, { exact: true })).toBeVisible();
  await expect(page.getByText(wanted, { exact: true })).toBeVisible();
  await expect(page.getByText(postalSiteAddress.fa, { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: docs('upload'), exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: docs('replace'), exact: true })).toHaveCount(0);
  const submission = page.getByRole('button', { name: copy('sendReview'), exact: true });
  await expect(submission).toBeDisabled();
  const processing = page.getByText(copy('waitForDocumentProcessing'), { exact: true });
  await expect(processing).toBeVisible();
  const fileHeading = page.getByRole('heading', { name: copy('uploadedDocumentSet'), exact: true });
  await expect(fileHeading).toBeVisible();
  expect((await processing.boundingBox())!.y).toBeLessThan((await fileHeading.boundingBox())!.y);
  await expect(all).toBeDisabled();
  await expect(submission).toBeDisabled();
  await page
    .getByRole('form', { name: copy('confirmDocumentSet'), exact: true })
    .dispatchEvent('submit');
  expect(documentSubmissions).toBe(0);
  scanPending = false;
  listPagePending = true;
  const fileReview = page.getByRole('region', { name: copy('reviewDocumentSet'), exact: true });
  const directReplacement = fileReview.getByRole('link', {
    name: `${docs('replace')} ${original.originalName}`,
    exact: true,
  });
  await expect(directReplacement).toHaveCount(0);
  const refresh = fileReview.getByRole('button', { name: docs('refresh'), exact: true });
  await refresh.click();
  await expect(processing).toHaveCount(0);
  await expect(
    fileReview.getByText(copy('reviewRemainingDocuments'), { exact: true })
  ).toBeVisible();
  await expect(all).toBeDisabled();
  await fileReview.getByRole('button', { name: docs('next'), exact: true }).click();
  await expect(page.getByText(copy('rejectedFilesExcluded'), { exact: true })).toBeVisible();
  await expect(
    fileReview.getByRole('listitem').filter({ hasText: original.originalName })
  ).toContainText(original.rejectionReason);
  await expect(directReplacement).toHaveAttribute('href', replacement);
  const readOnlyRow = fileReview.getByRole('listitem').filter({ hasText: readOnly.originalName });
  await expect(readOnlyRow).toContainText(readOnly.rejectionReason);
  await expect(readOnlyRow.getByRole('link')).toHaveCount(0);
  await expect(fileReview.getByText(photo.originalName, { exact: true })).toBeVisible();
  await expect(
    fileReview.getByText(copy('filesReadyForReview').replace('{count}', '۱'), { exact: true })
  ).toBeVisible();
  await all.check();
  await expect(submission).toBeEnabled();
  await expect(submission).toBeInViewport({ ratio: 0.98 });
  listUnavailable = true;
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(all).toBeDisabled();
  await expect(submission).toBeDisabled();
  listUnavailable = false;
  listPagePending = false;
  await refresh.click();
  await expect(all).toBeEnabled();
  await expect(all).not.toBeChecked();
  await expect(submission).toBeDisabled();
  await page.getByRole('link', { name: copy('backToSolarDocuments'), exact: true }).click();
  await review.getByRole('link', { name: docs('upload'), exact: true }).click();
  await expect(page).toHaveURL(`${queue}/new`);
  await expect(editor.getByText(wanted, { exact: true })).toBeVisible();
  await expect(editor.getByText(postalSiteAddress.fa, { exact: true })).toBeVisible();
  await expect(
    editor.getByRole('heading', { name: copy('siteDocumentNew'), exact: true })
  ).toBeFocused();
  const guidance = editor.getByText('نقشه محل را بررسی و بارگذاری کنید.', { exact: true });
  await expect(guidance).toBeHidden();
  await editor
    .locator('summary')
    .filter({ hasText: copy('documentGuidance') })
    .press('Enter');
  await expect(guidance).toBeVisible();
  const cancelUpload = editor.getByRole('button', { name: docs('cancel'), exact: true });
  const leave = page.getByRole('dialog', {
    name: formNavigationText('leaveDraftTitle', locale),
    exact: true,
  });
  const keep = leave.getByRole('button', {
    name: formNavigationText('keepEditing', locale),
    exact: true,
  });
  const discard = leave.getByRole('button', {
    name: formNavigationText('discardDraft', locale),
    exact: true,
  });
  const fileInput = editor.locator('input[type=file]');
  await fileInput.setInputFiles({
    name: 'unsent-plan.pdf',
    mimeType: 'application/pdf',
    buffer: file,
  });
  await cancelUpload.click();
  await expect(keep).toBeFocused();
  await keep.press('Enter');
  await expect(editor.getByText('unsent-plan.pdf', { exact: true })).toBeVisible();
  await cancelUpload.click();
  await discard.click();
  await expect(page).toHaveURL(queue);
  expect(uploadReceiver.uploads).toEqual([]);
  await expect(reviewSubmission).toBeEnabled();

  await review.getByRole('link', { name: original.originalName, exact: true }).click();
  await expect(page).toHaveURL(`${queue}/${id}`);
  const detail = page.getByRole('region', { name: docs('details'), exact: true });
  await expect(
    detail.getByRole('heading', { name: original.originalName, exact: true })
  ).toBeVisible();
  await expect(detail.getByRole('link', { name: docs('replace'), exact: true })).toHaveAttribute(
    'href',
    replacement
  );
  await page.goto(`${queue}/review`);
  await directReplacement.click();
  await expect(page).toHaveURL(replacement);
  await expect(editor.getByText(original.originalName, { exact: true })).toBeVisible();
  const chooser = editor.locator('input[type=file]');
  await expect(chooser).toBeEnabled();
  await chooser.setInputFiles({
    name: successor.originalName,
    mimeType: 'application/pdf',
    buffer: file,
  });
  await page.getByRole('link', { name: docs('backToDocument'), exact: true }).click();
  await keep.click();
  await expect(editor.getByText(successor.originalName, { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: docs('replace'), exact: true }).click();
  const confirmation = page.getByRole('dialog');
  await expect(confirmation.getByText(postalSiteAddress.fa, { exact: true })).toBeVisible();
  await expect(confirmation.getByText(successor.originalName, { exact: true })).toBeVisible();
  await expect(confirmation.getByText(wanted, { exact: true })).toHaveCount(0);
  await confirmation
    .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
    .click();
  await expect(page).toHaveURL(queue);
  await expect(
    review.getByRole('status').filter({ hasText: docs('uploadComplete') })
  ).toBeVisible();
  await expect(
    review.getByRole('link', { name: successor.originalName, exact: true })
  ).toBeVisible();
  await reviewSubmission.click();
  await expect(page).toHaveURL(`${queue}/review`);
  await expect(page.getByText(successor.originalName, { exact: true })).toBeVisible();
  await expect(all).not.toBeChecked();
  expect(uploadReceiver.uploads).toHaveLength(1);
  expect(uploadReceiver.uploads[0]!.body.equals(file)).toBe(true);
});
