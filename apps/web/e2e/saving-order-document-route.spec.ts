import { confirmationText } from '@barghsa/i18n/confirmation';
import { documentText } from '@barghsa/i18n/documents';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSaving } from '@barghsa/i18n/saving';
import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import { approveRiskConfirmation } from './confirmation-fixture';
import {
  savingChangeOrder,
  setupSavingChangeAddressForms,
} from './saving-change-address-form-fixture';
import { test, expect, pdfPreviewFixture } from './upload-fixture';

for (const staff of [false, true]) {
  test(`saving order document routes retain the order and its attachments for ${staff ? 'staff' : 'customer'}`, async ({
    page,
    uploadReceiver,
  }) => {
    const locale = 'fa';
    const viewport = page.viewportSize();
    if (viewport && viewport.width < 500) await page.setViewportSize({ ...viewport, height: 620 });
    const copy = (key: string) => tSaving(key, locale);
    const word = (key: string) => documentText(key, locale);
    const { state } = await setupSavingChangeAddressForms(page, locale, staff);
    const staffDetail = state.staffDetails.get(savingChangeOrder)!;
    const linkedOrderId = 'b0000000-0000-4000-8000-000000000001';
    const anotherOrderId = 'b0000000-0000-4000-8000-000000000002';
    state.customerDetail.order_id = linkedOrderId;
    staffDetail.orderId = linkedOrderId;
    const profileId = staff ? staffDetail.profileId : state.customerDetail.profile_id;
    const order = `${staff ? '/admin/saving-orders' : '/savings/orders'}/${savingChangeOrder}`;
    const base = `${order}/documents`;
    const suffix = staff ? '?lane=fulfillment' : '';
    const documentsApi = `/api/${staff ? 'admin/' : ''}documents`;
    const originalId = 'c0000000-0000-4000-8000-000000000001';
    const replacementId = 'c0000000-0000-4000-8000-000000000002';
    const original = {
      id: originalId,
      profileId,
      businessRecordType: 'order',
      businessRecordId: linkedOrderId,
      category: 'document',
      originalName: 'installation-report.pdf',
      state: 'Available',
      uploadedByType: staff ? 'staff' : 'customer',
      detectedMime: 'application/pdf',
      revision: 3,
      sizeBytes: 3000,
      createdAt: '2026-09-23T10:00:00.000Z',
      permissions: { download: true, write: true, replace: true, remove: false },
    };
    const pdf = pdfPreviewFixture();
    const next = {
      ...original,
      id: replacementId,
      supersedesDocumentId: originalId,
      originalName: 'revised-installation-report.pdf',
      sizeBytes: pdf.length,
    };
    let otherOrder = true;
    let confirmed = false;
    let reads = 0;
    let uploadStarts = 0;
    await page.route(`**${documentsApi}?*`, (route) => {
      expect(new URL(route.request().url()).searchParams.get('businessRecordId')).toBe(
        linkedOrderId
      );
      return route.fulfill({
        json: {
          documents: confirmed ? [{ ...next, revision: 2 }] : [original],
          nextBefore: null,
        },
      });
    });
    await page.route(`**${documentsApi}/${originalId}`, (route) =>
      route.fulfill({
        json: {
          ...original,
          businessRecordId: otherOrder ? anotherOrderId : linkedOrderId,
          history: [],
        },
      })
    );
    await page.route('**/api/upload/policy/document', (route) => {
      reads++;
      return route.fulfill({ json: documentUploadPolicy('document') });
    });
    await page.route(`**${documentsApi}`, (route) => {
      uploadStarts++;
      expect(route.request().postDataJSON()).toMatchObject({
        profileId,
        businessRecordType: 'order',
        businessRecordId: linkedOrderId,
        supersedesDocumentId: originalId,
        fileName: next.originalName,
      });
      return route.fulfill({
        json: {
          document: { ...next, state: 'Uploading', revision: 1 },
          upload: { presignedUrl: uploadReceiver.url, headers: { 'If-None-Match': '*' } },
        },
      });
    });
    await page.route(`**${documentsApi}/${replacementId}/confirm`, (route) => {
      confirmed = true;
      return route.fulfill({ json: { ...next, revision: 2 } });
    });

    const uploadPath = `${base}/new${suffix}`;
    const detailPath = `${base}/${originalId}${suffix}`;
    const replacePath = `${base}/${originalId}/replace${suffix}`;
    const editor = page.locator('[data-slot="saving-order-document"]');
    const chooser = editor.locator('input[type=file]');
    const backToOrder = editor.getByRole('link', {
      name: copy('backToOrderDocuments'),
      exact: true,
    });
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keep = leave.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    const pickFile = () =>
      chooser.setInputFiles({ name: next.originalName, mimeType: 'application/pdf', buffer: pdf });
    const selectedFile = editor.getByText(next.originalName, { exact: true });
    const seesSelection = () =>
      expect
        .poll(() =>
          selectedFile.evaluate((name) => {
            const actions = name.closest('form')?.querySelector('.record-editor-sticky-actions');
            return (
              !!actions &&
              name.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top
            );
          })
        )
        .toBe(true);
    const section = page.getByRole('region', { name: copy('documents'), exact: true });
    const assertReturn = () => expect(page).toHaveURL(`${order}${suffix}#order-documents`);

    await page.goto(replacePath);
    await expect(editor.getByRole('alert')).toContainText(word('denied'));
    await expect(chooser).toHaveCount(0);
    expect(reads).toBe(0);
    otherOrder = false;

    await page.goto(`${order}${suffix}`);
    const add = section.getByRole('link', { name: word('upload'), exact: true });
    await expect(add).toHaveAttribute('href', uploadPath);
    await add.click();
    await expect(page).toHaveURL(uploadPath);
    await expect(
      editor.getByRole('heading', { name: copy('documentUpload'), exact: true })
    ).toBeFocused();
    await expect(editor.getByText('1234567890123', { exact: true })).toBeVisible();
    await backToOrder.click();
    await assertReturn();

    await add.click();
    await expect(chooser).toBeEnabled();
    await pickFile();
    await seesSelection();
    await expect(
      editor.getByRole('button', { name: word('upload'), exact: true })
    ).toBeInViewport();
    await backToOrder.click();
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL(uploadPath);
    await expect(editor.getByText(next.originalName, { exact: true })).toBeVisible();
    await backToOrder.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await assertReturn();
    expect(uploadStarts).toBe(0);

    await section.getByRole('link', { name: original.originalName, exact: true }).click();
    await expect(page).toHaveURL(detailPath);
    await editor.getByRole('link', { name: word('replace'), exact: true }).click();
    await expect(page).toHaveURL(replacePath);
    await expect(editor.getByText(original.originalName, { exact: true })).toBeVisible();
    await expect(chooser).toBeEnabled();
    await pickFile();
    await seesSelection();
    const replace = editor.getByRole('button', { name: word('replace'), exact: true });
    await expect(replace).toBeInViewport();
    await editor.getByRole('button', { name: word('cancel'), exact: true }).click();
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL(replacePath);
    await expect(editor.getByText(next.originalName, { exact: true })).toBeVisible();
    await replace.click();
    const review = page.getByRole('dialog');
    await expect(review.getByText('1234567890123', { exact: true })).toBeVisible();
    await expect(review.getByText(original.originalName, { exact: true })).toBeVisible();
    await expect(review.getByText(next.originalName, { exact: true })).toBeVisible();
    expect(uploadStarts).toBe(0);
    await review
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await assertReturn();
    await expect(section.getByRole('link', { name: next.originalName, exact: true })).toBeVisible();
    expect(uploadStarts).toBe(1);
    expect(uploadReceiver.uploads).toHaveLength(1);
    expect(uploadReceiver.uploads[0]?.body.equals(pdf)).toBe(true);

    state.customerDetail.status = 'completed';
    staffDetail.status = 'completed';
    const policyReads = reads;
    await page.goto(uploadPath);
    await expect(editor.getByText(copy('orderDocumentsReadOnly'), { exact: true })).toBeVisible();
    await expect(chooser).toHaveCount(0);
    expect(reads).toBe(policyReads);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`staff saving-order document decisions keep notes and review the bound revision (${locale})`, async ({
    page,
  }) => {
    const viewport = page.viewportSize();
    if (viewport && viewport.width < 500) await page.setViewportSize({ ...viewport, height: 620 });
    const word = (key: string) => documentText(key, locale);
    const draft = (key: string) => formNavigationText(key, locale);
    const { state } = await setupSavingChangeAddressForms(page, locale, true);
    const order = state.staffDetails.get(savingChangeOrder)!;
    const documentId = 'c0000000-0000-4000-8000-000000000001';
    const path = `/admin/saving-orders/${savingChangeOrder}/documents/${documentId}`;
    const api = `/api/admin/documents/${documentId}`;
    const suffix = '?lane=fulfillment';
    const revision = 4;
    const file = {
      id: documentId,
      profileId: order.profileId,
      businessRecordType: 'order',
      businessRecordId: order.orderId,
      category: 'document',
      originalName: 'installation-report.pdf',
      uploadedByType: 'customer',
      detectedMime: 'application/pdf',
      sizeBytes: 900,
      createdAt: '2026-09-23T10:00:00.000Z',
      history: [],
      permissions: { download: true, write: true, replace: true, remove: true },
    };
    const cases = [
      ['submit', 'Available', 'SubmittedForReview', false, false],
      ['approve', 'SubmittedForReview', 'Approved', false, false],
      ['reject', 'SubmittedForReview', 'Rejected', true, true],
      ['request-changes', 'SubmittedForReview', 'Available', true, false],
      ['quarantine', 'SubmittedForReview', 'Quarantined', true, true],
      ['remove', 'PendingScan', 'Removed', false, true],
    ] as const;
    type State = (typeof cases)[number][1 | 2];
    let record: typeof file & { state: State; revision: number } = {
      ...file,
      state: 'Available',
      revision,
    };
    const writes: string[] = [];
    const note =
      locale === 'fa'
        ? 'شماره واحد در گزارش نصب بررسی شود.'
        : 'Check the unit number in the installation report.';
    await page.route(`**${api}`, (route) => route.fulfill({ json: record }));
    for (const [action, before, after, required, destructive] of cases) {
      await page.route(`**${api}/${action}`, (route) => {
        expect(route.request().method()).toBe('POST');
        expect(route.request().postDataJSON()).toEqual({
          expectedRevision: revision,
          idempotencyKey: expect.any(String),
          reason: note,
        });
        writes.push(action);
        record = { ...record, state: after, revision: revision + 1 };
        return route.fulfill({ json: record });
      });
      record = { ...file, state: before, revision };
      const url = `${path}/${action}${suffix}`;
      await page.goto(url);
      const form = page.getByRole('form', { name: word('reviewDecision'), exact: true });
      const input = form.getByRole('textbox');
      const review = form.getByRole('button', { name: word('reviewDecisionAction'), exact: true });
      const cancel = form.getByRole('link', { name: word('cancel'), exact: true });
      const leave = page.getByRole('dialog', { name: draft('leaveDraftTitle'), exact: true });
      const keep = leave.getByRole('button', { name: draft('keepEditing'), exact: true });
      await expect(form.getByText(file.originalName, { exact: true })).toBeVisible();
      if (required) {
        await review.click();
        await expect(input).toBeFocused();
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      } else {
        await expect(input).toBeHidden();
        await form.getByText(word('addDecisionNote'), { exact: true }).click();
      }
      await input.fill(note);
      await expect(review).toBeInViewport({ ratio: 0.98 });
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(url);
      await expect(input).toHaveValue(note);
      if (action === 'request-changes') {
        await cancel.click();
        await leave.getByRole('button', { name: draft('discardDraft'), exact: true }).click();
        await expect(page).toHaveURL(`${path}${suffix}`);
        expect(writes).not.toContain(action);
        await page.getByRole('link', { name: word(action), exact: true }).click();
        await expect(input).toHaveValue('');
        await input.fill(note);
      }
      await review.click();
      const confirm = page.getByRole('dialog');
      const revisionText = word('reviewRevision').replace(
        '{revision}',
        new Intl.NumberFormat(locale).format(revision)
      );
      await expect(confirm.getByText(revisionText, { exact: true })).toBeVisible();
      await expect(confirm).toContainText(note);
      await expect(confirm).toContainText(word(after));
      expect(writes).not.toContain(action);
      if (destructive) await approveRiskConfirmation(page, locale, 'destructive');
      await confirm
        .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
        .click();
      await expect(form).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: word(after) })).toBeVisible();
    }
    expect(writes).toEqual(cases.map(([action]) => action));
  });
}
