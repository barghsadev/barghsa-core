import { mockOppositeNumerals } from './number-preference-fixture';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { cookieResponse } from './cookie-response';
import { approveRiskConfirmation } from './confirmation-fixture';
import { t } from '@barghsa/i18n/admin-ui';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { knowledgeBase, policyEntry, policyGroup } from '../src/test/knowledge-policy-fixtures';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true])
    test(`documents retain work and verify attachment, removal and catalogue numerals (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      await mockOppositeNumerals(page, locale, dark);
      const label = (key: string) => t(`admin.kb.${key}`, locale),
        p = (key: string) => t(`admin.policies.${key}`, locale);
      const copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
        knowledgePolicyFormText(key, locale);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const kb = { ...knowledgeBase, sourceType: 'document', sourceConfig: {} };
      const guide = {
        id: '01900000-0000-7000-8000-000000000007',
        kbId: kb.id,
        storageKey: 'uploads/document/guide.txt',
        fileName: 'Guide.txt',
        sizeBytes: 1620,
        processingStatus: 'pending',
      };
      const uploaded = {
        ...guide,
        id: '01900000-0000-7000-8000-000000000008',
        storageKey: 'uploads/document/new-guide.pdf',
        fileName: 'New-guide.pdf',
      };
      let detailStatus = 200,
        availableMalformed = false,
        verified = false,
        denied = false,
        puts = 0,
        libraryReads = 0;
      let documents: (typeof guide)[] = [];
      const attachments: string[] = [];
      await page.route('**/api/admin/knowledge-bases', (route) => route.fulfill({ json: [kb] }));
      await page.route(`**/api/admin/knowledge-bases/${kb.id}`, (route) =>
        route.fulfill({ status: detailStatus, json: { ...kb, documents } })
      );
      await page.route('**/api/admin/knowledge-bases/documents/available?**', (route) => {
        libraryReads++;
        return route.fulfill({
          status: denied ? 401 : 200,
          json: availableMalformed ? [{ storageKey: guide.storageKey }] : [guide, uploaded],
        });
      });
      await page.route(`**/api/admin/knowledge-bases/${kb.id}/documents`, (route) => {
        const { storageKey } = route.request().postDataJSON();
        attachments.push(storageKey);
        if (attachments.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['storageKey'],
                message: 'private-document-value',
              },
            },
          });
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        expect(route.request().headers()['x-csrf-token']).toBe('documents-fresh');
        const row = storageKey === guide.storageKey ? guide : uploaded;
        documents = [row];
        if (row === uploaded) {
          detailStatus = 503;
          return route.fulfill({ status: 200, json: { ...row, kbId: guide.id } });
        }
        return route.fulfill({ status: 200, json: row });
      });
      await page.route(`**/api/admin/knowledge-bases/${kb.id}/documents/${guide.id}`, (route) => {
        expect(route.request().method()).toBe('DELETE');
        documents = [];
        return route.fulfill({ status: 204 });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return cookieResponse(route, {
          json: { verified: true },
          headers: { 'Set-Cookie': 'barghsa_csrf=documents-fresh; Path=/; SameSite=Lax' },
        });
      });
      await page.route('**/api/upload/**', (route) => {
        const path = new URL(route.request().url()).pathname;
        expect(route.request().headers()['x-csrf-token']).toBe('documents-fresh');
        if (path.endsWith('/presigned-url'))
          return route.fulfill({
            json: {
              key: uploaded.storageKey,
              presignedUrl: 'https://storage.example.test/document',
            },
          });
        if (path.endsWith('/verify'))
          return route.fulfill({
            json: { key: uploaded.storageKey, status: 'confirmed', exists: true },
          });
        return route.fulfill({ json: { key: uploaded.storageKey, status: 'recorded' } });
      });
      await page.route('https://storage.example.test/document', (route) => {
        puts++;
        expect(route.request().headers()['x-csrf-token']).toBeUndefined();
        return route.fulfill({ status: 200 });
      });
      await page.goto('/admin/knowledge-bases');
      await page.getByRole('link', { name: `${label('open')} ${kb.title}`, exact: true }).click();
      await page.getByRole('link', { name: label('documents'), exact: true }).click();
      const documentsPath = `/admin/knowledge-bases/${kb.id}/documents`;
      const addDocument = page.getByRole('link', { name: copy('addDocument'), exact: true });
      const backToDocuments = page.getByRole('link', {
        name: copy('backToDocuments'),
        exact: true,
      });
      await expect(page).toHaveURL(documentsPath);
      await expect(page.locator('#kb-new-document')).toHaveCount(0);
      expect(libraryReads).toBe(0);
      await addDocument.click();
      await expect(page).toHaveURL(`${documentsPath}/new`);
      await expect(
        page.getByRole('heading', { level: 1, name: copy('addDocument') })
      ).toBeFocused();
      await expect(page.locator('#kb-attached-title')).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(documentsPath);
      await expect(page.locator('#kb-file')).toHaveCount(0);
      await page.goForward();
      await expect(page).toHaveURL(`${documentsPath}/new`);
      const methods = page.getByRole('tablist', { name: copy('attachmentMethods') });
      const uploadMethod = methods.getByRole('tab', { name: copy('newUploadShort') });
      await uploadMethod.press('Enter');
      await expect(page.locator('#kb-new-document-upload')).toBeVisible();
      await expect(page.locator('#kb-library-documents')).toBeHidden();
      await methods.getByRole('tab', { name: copy('fileLibrary') }).press('Enter');
      await expect(page.locator('#kb-library-documents')).toBeVisible();
      const selected = page.locator('#kb-file'),
        search = page.locator('#kb-file-search'),
        file = page.locator('#kb-new-document');
      await expect(selected).toHaveAttribute('aria-required', 'true');
      await expect(selected).toHaveAttribute('placeholder', copy('findUpload'));
      await expect(file).toHaveAttribute('aria-required', 'true');
      await expect(search).not.toHaveAttribute('aria-required', 'true');
      await button(label('attach')).click();
      await expect(selected).toBeFocused();
      await expect(selected).toHaveAttribute('aria-invalid', 'true');
      await expect(selected).toHaveAccessibleDescription(copy('storageKey'));
      const directory = page
        .locator('#kb-library-documents summary')
        .filter({ hasText: copy('searchLibrary') });
      await expect(search).not.toBeVisible();
      await directory.click();
      await search.fill('x'.repeat(201));
      await button(label('search')).click();
      await expect(search).toBeFocused();
      await expect(search).toHaveAttribute('aria-invalid', 'true');
      await search.fill('Guide');
      const readsBeforeLocalSearch = libraryReads;
      await selected.click();
      await selected.fill('does not match');
      await expect(page.getByText(copy('noRecentUploads'), { exact: true })).toBeVisible();
      await selected.fill('Guide.txt');
      const option = page.getByRole('option', { name: guide.fileName, exact: true });
      await expect(page.getByRole('option')).toHaveCount(1);
      const size = new Intl.NumberFormat(locale === 'fa' ? 'en-US' : 'fa-IR').format(1.6);
      const fileSize = copy('documentKilobytes').replace('{value}', size);
      const detail = `TXT · ${fileSize}`;
      await expect(option).toHaveAccessibleDescription(detail);
      await selected.fill(`${fileSize} TXT`);
      await expect(option).toBeVisible();
      await expect(page.getByRole('option')).toHaveCount(1);
      await selected.press('Enter');
      await expect(selected).toHaveValue(guide.fileName);
      expect(libraryReads).toBe(readsBeforeLocalSearch);
      await expect(selected).toHaveAccessibleDescription(detail);
      await button(copy('clearUpload')).click();
      await expect(selected).toHaveValue('');
      await selected.click();
      await option.click();
      availableMalformed = true;
      await button(label('search')).click();
      await expect(page.getByText(label('fileError'), { exact: true })).toBeVisible();
      await expect(selected).toHaveValue(guide.fileName);
      await expect(search).toHaveValue('Guide');
      await expect(selected).toBeDisabled();
      availableMalformed = false;
      await button(label('retry')).click();
      await expect(selected).toBeEnabled();
      await button(copy('recentUploads')).click();
      await expect(search).toHaveValue('');
      await expect(selected).toBeEnabled();
      await expect(selected).toHaveValue(guide.fileName);
      await button(label('attach')).click();
      await page.getByRole('dialog').locator('button[type=submit]').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(selected).toBeFocused();
      await expect(selected).toHaveValue(guide.fileName);
      await expect(page.locator('main[data-area=admin]')).not.toContainText(
        'private-document-value'
      );
      await button(label('attach')).click();
      let dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(guide.fileName);
      await expect(dialog).toContainText(kb.title);
      await expect(dialog.getByRole('heading', { name: label('attach') })).toBeFocused();
      await expect(dialog.getByTestId('kb-document-index-impact')).toContainText(
        copy('documentIndexNext')
      );
      await dialog.locator('button[type=submit]').click();
      await dialog.locator('input[type=password]').fill('Document-password-123!');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      await expect(selected).toHaveValue('');
      await backToDocuments.click();
      await expect(button(`${label('detach')} Guide.txt`)).toBeVisible();
      await page.getByRole('link', { name: guide.fileName, exact: true }).click();
      await expect(page).toHaveURL(`${documentsPath}/${guide.id}`);
      await expect(page.getByRole('heading', { level: 1, name: guide.fileName })).toBeVisible();
      await expect(page.locator('#kb-new-document')).toHaveCount(0);
      await button(`${label('detach')} Guide.txt`).click();
      await expect(dialog).toContainText(guide.fileName);
      await expect(dialog).toContainText(kb.title);
      await expect(dialog.getByRole('heading', { name: label('detach') })).toBeFocused();
      await expect(dialog.getByTestId('kb-document-index-impact')).toContainText(
        copy('indexNoFiles')
      );
      await expect(page.getByRole('dialog').locator('button[type=submit]')).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'destructive');
      await page.getByRole('dialog').locator('button[type=submit]').click();
      await expect(page).toHaveURL(documentsPath);
      await expect(button(`${label('detach')} Guide.txt`)).toHaveCount(0);
      await addDocument.click();
      await uploadMethod.click();
      await button(label('upload')).click();
      await expect(file).toBeFocused();
      await expect(file).toHaveAttribute('aria-invalid', 'true');
      await expect(file).toHaveAccessibleDescription(`${copy('file')} ${label('uploadHelp')}`);
      await file.setInputFiles({
        name: 'tool.exe',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('tool'),
      });
      await button(label('upload')).click();
      await expect(file).toBeFocused();
      expect(puts).toBe(0);
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath('knowledge-documents-feedback.png'),
        fullPage: true,
      });
      const chooserPromise = page.waitForEvent('filechooser');
      await file.press('Enter');
      await (
        await chooserPromise
      ).setFiles({
        name: uploaded.fileName,
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-test'),
      });
      await expect(file).toHaveAccessibleName(copy('changeFile'));
      await expect(page.locator('#kb-upload-selection')).toHaveText(uploaded.fileName);
      await button(label('upload')).click();
      dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(uploaded.fileName);
      await expect(dialog).toContainText(kb.title);
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await button(label('attachUploaded')).click();
      await page.getByRole('dialog').locator('button[type=submit]').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText(copy('documentRecovery'), { exact: true })).toBeVisible();
      await expect(button(copy('reset'))).toBeDisabled();
      await expect(file).not.toBeEmpty();
      expect(puts).toBe(1);
      detailStatus = 200;
      await button(label('detailRetry')).click();
      await expect(button(copy('reset'))).toBeEnabled();
      await button(copy('reset')).click();
      await expect(file).toBeEmpty();
      await backToDocuments.click();
      await expect(button(`${label('detach')} ${uploaded.fileName}`)).toBeVisible();
      expect(puts).toBe(1);
      await addDocument.click();
      await page
        .locator('#kb-library-documents summary')
        .filter({ hasText: copy('searchLibrary') })
        .click();
      await expect(selected).toBeEnabled();
      denied = true;
      await button(label('search')).click();
      await expect(page.locator('#kb-file')).toHaveCount(0);
      await expect(file).toHaveCount(0);
      await expect(page.locator('main[data-area=admin]')).not.toContainText(uploaded.fileName);
      await page.route('**/api/admin/policies', (route) =>
        route.fulfill({ json: [{ ...policyEntry, priority: 123 }] })
      );
      await page.route('**/api/admin/policy-groups', (route) =>
        route.fulfill({ json: [{ ...policyGroup, memberCount: 12 }] })
      );
      await page.goto('/admin/policies');
      const digits = (n: number) =>
        new Intl.NumberFormat(locale === 'fa' ? 'en-US' : 'fa-IR').format(n);
      await expect(
        page
          .getByRole('list', { name: p('policies'), exact: true })
          .getByText(`${p('priority')}: ${digits(123)}`, { exact: true })
      ).toBeVisible();
      await button(p('policy-groups')).click();
      await expect(
        page
          .getByRole('list', { name: p('policy-groups'), exact: true })
          .getByText(`${p('members')}: ${digits(12)}`, { exact: true })
      ).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
    });

for (const locale of ['en', 'fa'] as const) {
  test(`attachment methods preserve pending files and confirm leaving (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, false);
    const kb = { ...knowledgeBase, sourceType: 'document', sourceConfig: {}, documents: [] };
    const available = { storageKey: 'uploads/document/guide.txt', fileName: 'Guide.txt' };
    const documents = `/admin/knowledge-bases/${kb.id}/documents`;
    const editor = `${documents}/new`;
    await page.route(`**/api/admin/knowledge-bases/${kb.id}`, (route) =>
      route.fulfill({ json: kb })
    );
    await page.route('**/api/admin/knowledge-bases/documents/available?**', (route) =>
      route.fulfill({ json: [available] })
    );
    let writes = 0;
    page.on('request', (request) => {
      if (
        request.method() !== 'GET' &&
        /\/api\/(upload|admin\/knowledge-bases)\//.test(request.url())
      )
        writes++;
    });
    const copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
      knowledgePolicyFormText(key, locale);
    const methods = page.getByRole('tablist', { name: copy('attachmentMethods') });
    const library = methods.getByRole('tab', { name: copy('fileLibrary') });
    const upload = methods.getByRole('tab', { name: copy('newUploadShort') });
    const picker = page.locator('#kb-file');
    const file = page.locator('#kb-new-document');
    const confirmation = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
    });
    const keep = confirmation.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
    });
    const discard = confirmation.getByRole('button', {
      name: formNavigationText('discardDraft', locale),
    });

    await page.goto(editor);
    await expect(library).toHaveAttribute('aria-selected', 'true');
    await picker.fill(available.fileName);
    await page.getByRole('option', { name: available.fileName, exact: true }).click();
    await upload.click();
    const form = page.locator('#kb-new-document-upload');
    const drop = form.locator('[data-slot=record-file-drop]');
    const transfer = (names: string[]) =>
      page.evaluateHandle((names) => {
        const data = new DataTransfer();
        for (const name of names) {
          data.items.add(new File(['Sample guide'], name, { type: 'text/plain' }));
        }
        return data;
      }, names);
    const single = await transfer(['New-guide.txt']);
    await drop.dispatchEvent('dragover', { dataTransfer: single });
    await expect(drop).toHaveAttribute('data-dragging', 'true');
    await drop.dispatchEvent('drop', { dataTransfer: single });
    await expect(drop).not.toHaveAttribute('data-dragging');
    await single.dispose();
    const multiple = await transfer(['First.txt', 'Second.txt']);
    await drop.dispatchEvent('drop', { dataTransfer: multiple });
    await expect(form.getByRole('alert')).toHaveText(copy('oneUpload'));
    await expect(form.locator('#kb-upload-selection')).toHaveText('New-guide.txt');
    await multiple.dispose();
    await library.click();
    await expect(picker).toHaveValue(available.fileName);
    await page.getByRole('link', { name: t('admin.kb.cancel', locale), exact: true }).click();
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL(editor);
    await upload.click();
    await expect(page.locator('#kb-upload-selection')).toHaveText('New-guide.txt');
    await page.getByRole('link', { name: copy('backToDocuments'), exact: true }).click();
    await discard.click();
    await expect(page).toHaveURL(documents);
    await expect(file).toHaveCount(0);
    await page.goto(editor);
    await expect(picker).toBeEmpty();
    await upload.click();
    await expect(file).toBeEmpty();
    await file.setInputFiles({
      name: 'New-guide.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Sample guide'),
    });
    await form.getByRole('button', { name: copy('clearUpload'), exact: true }).press('Enter');
    await expect(file).toBeEmpty();
    await expect(file).toBeFocused();
    await expect(form.locator('#kb-upload-selection')).toHaveCount(0);
    expect(writes).toBe(0);
  });
}
