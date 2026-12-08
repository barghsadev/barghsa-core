import { test, expect, type Page, type TestInfo } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import AxeBuilder from '@axe-core/playwright';
import { documentTemplateText } from '@barghsa/i18n/document-templates';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/admin-ui';
import { templateDetail, templateFile } from '../src/test/document-list-fixtures';

async function setup(page: Page, locale: 'en' | 'fa') {
  await crmShell(page, locale);
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Barghsa',
        appTitleFa: 'برق‌آسا',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        logoUrl: null,
        faviconUrl: null,
        darkMode: locale === 'fa',
      },
    })
  );
  let current = structuredClone(templateDetail);
  let failedRead = false;
  await page.route(
    (url) => url.pathname === '/api/admin/document-templates',
    (route) => route.fulfill({ status: failedRead ? 503 : 200, json: failedRead ? {} : [current] })
  );
  await page.route(`**/api/admin/document-templates/${current.id}`, (route) =>
    route.fulfill({ status: failedRead ? 503 : 200, json: failedRead ? {} : current })
  );
  const word = (key: Parameters<typeof documentTemplateText>[0]) =>
    documentTemplateText(key, locale);
  const confirm = () =>
    page.getByRole('dialog').getByRole('button', { name: t('team.confirm', locale), exact: true });
  await page.goto('/admin/document-templates');
  await page
    .getByRole('region', { name: word('listTitle'), exact: true })
    .getByRole('link', { name: current.title })
    .click();
  await expect(page.getByRole('heading', { name: current.title, exact: true })).toBeVisible();
  return {
    word,
    confirm,
    readFailed: (value: boolean) => {
      failedRead = value;
    },
    save: (value: typeof current) => {
      current = value;
    },
  };
}

async function inspect(page: Page, locale: string, info: TestInfo, kind: string) {
  expect((await new AxeBuilder({ page }).include('main > div').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && info.project.name === 'chromium') {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.getByRole('main').getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`${kind}-fa.png`),
      fullPage: true,
    });
  }
}

const detailPath = '/admin/document-templates/' + templateDetail.id;
const publishedVersionPath = detailPath + '/versions/' + templateDetail.versions[0]!.id;
const newVersionPath = detailPath + '/versions/new';
for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['new', 'edit', 'version'] as const) {
    test(`document template ${mode} asks before discarding a draft (${locale})`, async ({
      page,
    }) => {
      const { word } = await setup(page, locale);
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/document-templates') && request.method() !== 'GET')
          writes++;
      });
      const list = '/admin/document-templates';
      const path =
        mode === 'new' ? list + '/new' : mode === 'edit' ? detailPath + '/edit' : newVersionPath;
      const back = mode === 'new' ? list : detailPath;
      const field = page.locator(
        mode === 'version' ? 'input[type=file]' : '#document-template-title'
      );
      const form = page.getByRole('form').filter({ has: field });
      const cancel = form.getByRole('button', { name: word('cancel'), exact: true });
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });
      const title = locale === 'fa' ? 'راهنمای فرایند خدمت' : 'Service process guide';
      const uploadName = 'Customer guide.pdf';
      const openEditor = page.locator(`main a[href="${path}"]`);
      if (mode === 'new') await page.locator(`main header a[href="${list}"]`).first().click();
      await openEditor.click();
      await expect(page).toHaveURL(path);
      await expect(field).toBeEnabled();
      const heading = word(
        mode === 'version' ? 'publishVersion' : mode === 'edit' ? 'edit' : 'add'
      );
      await expect(
        page.getByRole('heading', { name: heading, level: 1, exact: true })
      ).toBeFocused();
      const original = await field.inputValue();
      if (mode === 'version') {
        const retained = form.getByRole('checkbox').first();
        await retained.uncheck();
        await cancel.click();
        await expect(keep).toBeFocused();
        await keep.click();
        await expect(retained).not.toBeChecked();
        await retained.check();
        await field.setInputFiles({
          name: uploadName,
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\n'),
        });
      } else await field.fill(title);
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      if (mode === 'version')
        await expect(
          form
            .getByRole('list', { name: word('selectedUploads'), exact: true })
            .getByText(uploadName, { exact: true })
        ).toBeVisible();
      else await expect(field).toHaveValue(title);
      await page.locator(`main header a[href="${back}"]`).first().click();
      await discard.click();
      await expect(page).toHaveURL(back);
      await expect(form).toHaveCount(0);
      await openEditor.click();
      await expect(field).toHaveValue(original);
      await cancel.click();
      await expect(page).toHaveURL(back);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }

  test(`document template record and edit mode survive navigation (${locale})`, async ({
    page,
  }) => {
    const { word } = await setup(page, locale);
    const workspace = page.getByRole('region', { name: word('workspaceTitle') });
    const title = workspace.getByRole('textbox', { name: word('name'), exact: true });
    const category = workspace.getByRole('combobox', { name: word('category'), exact: true });
    const heading = page
      .getByRole('main')
      .getByRole('heading', { name: templateDetail.title, exact: true });
    await expect(page).toHaveURL(detailPath);
    await page.reload();
    await expect(heading).toBeVisible();
    await workspace.getByRole('link', { name: word('edit'), exact: true }).click();
    await expect(page).toHaveURL(detailPath + '/edit');
    await page.reload();
    await expect(title).toHaveValue(templateDetail.title);
    await page.goBack();
    await expect(title).toHaveCount(0);
    await expect(heading).toBeVisible();
    await page.goForward();
    await expect(title).toHaveValue(templateDetail.title);
    await page.goto(detailPath + '/edit?category=invoice');
    await expect(category).toHaveValue(templateDetail.category);
    await page.goto('/admin/document-templates?selected=new&category=contract');
    await expect(page).toHaveURL('/admin/document-templates/new?category=contract');
    await expect(title).toHaveValue('');
    await expect(category).toHaveValue('contract');
    await expect(title).toHaveAccessibleDescription(word('contractTitleExample'));
    await expect(title).toHaveCSS('direction', locale === 'fa' ? 'rtl' : 'ltr');
    await title.fill('Keep draft title');
    await expect(title).toHaveCSS('direction', 'ltr');
    await category.selectOption('invoice');
    await expect(title).toHaveAccessibleDescription(word('invoiceTitleExample'));
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(category).toHaveValue('invoice');
    await expect(title).toHaveValue('Keep draft title');
    await workspace.getByRole('button', { name: word('cancel'), exact: true }).click();
    await page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
      .getByRole('button', { name: formNavigationText('discardDraft', locale) })
      .click();
    await expect(page).toHaveURL(
      (url) => !url.searchParams.has('selected') && url.searchParams.get('category') === 'contract'
    );
    await expect(title).toHaveCount(0);
    await page.getByRole('link', { name: word('add'), exact: true }).click();
    await expect(page).toHaveURL('/admin/document-templates/new?category=contract');
    await expect(category).toHaveValue('contract');
  });

  test(`template file link announces its pending read and can retry (${locale})`, async ({
    page,
  }, info) => {
    const { word } = await setup(page, locale);
    const url = 'https://files.example.test/terms.pdf';
    let reads = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      `**/api/admin/document-templates/${templateDetail.id}/versions/${templateDetail.versions[0]!.id}/files/${templateFile.id}/download`,
      async (route) => {
        if (++reads !== 1) return route.fulfill({ json: { url } });
        await held;
        return route.fulfill({ status: 503, json: {} });
      }
    );
    await page.locator(`main a[href="${publishedVersionPath}"]`).click();
    await expect(page).toHaveURL(publishedVersionPath);
    await expect(
      page.getByRole('main').getByText(templateFile.originalName, { exact: true })
    ).toBeVisible();
    const download = page.getByRole('button', { name: word('download'), exact: true });
    const loading = page.getByRole('status').filter({ hasText: word('linkLoading') });
    await download.click();
    try {
      await expect.poll(() => reads).toBe(1);
      await expect(download).toBeDisabled();
      await expect(download).toHaveAttribute('aria-busy', 'true');
      await expect(loading).toHaveText(word('linkLoading'));
      if (locale === 'fa' && info.project.name === 'mobile-safari') {
        await download.locator('..').screenshot({ path: info.outputPath('file-link-pending.png') });
      }
    } finally {
      release();
    }
    await expect(page.getByRole('alert').filter({ hasText: word('linkError') })).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(download).toBeEnabled();
    await download.click();
    await expect(page.getByRole('link', { name: word('openFile'), exact: true })).toHaveAttribute(
      'href',
      url
    );
    expect(reads).toBe(2);
  });

  test(`document metadata keeps raw input, maps server fields and owns one confirmed command (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, save } = await setup(page, locale);
    const requests: Record<string, string>[] = [];
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/api/admin/document-templates/${templateDetail.id}`, async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postDataJSON();
      requests.push(body);
      if (requests.length === 1)
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDATION:INPUT:INVALID',
              fields: ['description', 'title', 'category', 'privateUnknown'],
            },
          },
        });
      await pending;
      const result = { ...templateDetail, ...body };
      save(result);
      return route.fulfill({ json: result });
    });
    await page.getByRole('link', { name: word('edit'), exact: true }).click();
    const title = page.locator('#document-template-title');
    const details = page.locator('#document-template-description');
    const form = page.getByRole('form', { name: word('edit'), exact: true });
    const saveChanges = form.getByRole('button', { name: word('save'), exact: true });
    await expect(saveChanges).toBeDisabled();
    await expect(form.getByText(word('noChanges'), { exact: true })).toBeVisible();
    await title.fill(`  ${templateDetail.title}  `);
    await expect(saveChanges).toBeDisabled();
    await title.fill('Updated title');
    await expect(saveChanges).toBeEnabled();
    await title.fill(templateDetail.title);
    await expect(saveChanges).toBeDisabled();
    await form.dispatchEvent('submit');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const descriptionToggle = form.locator('details').filter({ has: details }).locator('summary');
    const category = form.getByRole('combobox', { name: word('category'), exact: true });
    await expect(form.getByRole('textbox', { name: word('name'), exact: true })).toHaveAttribute(
      'aria-required',
      'true'
    );
    await expect(category).toHaveAttribute('aria-required', 'true');
    await expect(details).toBeHidden();
    await expect(descriptionToggle).toHaveAccessibleDescription(templateDetail.description);
    await descriptionToggle.press('Enter');
    await expect(details).toHaveAccessibleName(word('details'));
    await expect(details).not.toHaveAttribute('aria-required', 'true');
    const count = (length: number) =>
      `${length.toLocaleString(locale)} / ${(2000).toLocaleString(locale)}`;
    await expect(details).toHaveAccessibleDescription(
      `${word('descriptionHelp')} ${word('contractDescriptionExample')} ${count(templateDetail.description.length)}`
    );
    await title.fill('   ');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(title).toBeFocused();
    expect(requests).toHaveLength(0);
    await title.fill('  قرارداد مشتری  ');
    await details.fill('');
    await details.focus();
    const pasted = '  ' + 'x'.repeat(2000) + '!  ';
    await page.keyboard.insertText(pasted);
    await expect(details).toHaveValue(pasted);
    await expect(form.getByText(count(2001), { exact: true })).toBeVisible();
    await expect(details).toHaveAccessibleDescription(
      new RegExp(word('descriptionInvalid').replaceAll('.', '\\.'))
    );
    await descriptionToggle.click();
    await expect(details).toBeHidden();
    await expect(descriptionToggle).toHaveAccessibleDescription(word('descriptionInvalid'));
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(details).toBeFocused();
    await expect(details).toHaveAttribute('aria-invalid', 'true');
    expect(requests).toHaveLength(0);
    await details.fill('  ' + 'x'.repeat(2000) + '  ');
    await expect(form.getByText(count(2000), { exact: true })).toBeVisible();
    await expect(details).not.toHaveAttribute('aria-invalid', 'true');
    await category.selectOption('invoice');
    await details.fill('');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: word('reviewEdit') })).toBeFocused();
    const review = dialog.getByTestId('template-metadata-review');
    for (const value of [
      templateDetail.title,
      templateDetail.description,
      word('contract'),
      word('invoice'),
      word('noDescription'),
    ]) {
      await expect(review.getByText(value, { exact: true })).toBeVisible();
    }
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    expect(requests).toHaveLength(0);
    await expect(category).toHaveValue('invoice');
    await expect(details).toHaveValue('');
    await category.selectOption('contract');
    await details.fill('  توضیحات قرارداد  ');
    await descriptionToggle.click();
    await expect(details).toBeHidden();
    await expect(descriptionToggle).toHaveAccessibleDescription('توضیحات قرارداد');
    await expect(page.locator('#document-template-summary')).toHaveCount(0);
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('قرارداد مشتری');
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(title).toHaveValue('  قرارداد مشتری  ');
    await expect(details).toHaveValue('  توضیحات قرارداد  ');
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(details).toBeFocused();
    await expect(category).toHaveAttribute('aria-invalid', 'true');
    await expect(category).toHaveAttribute('aria-describedby', 'document-template-kind-message');
    await expect(page.locator('#document-template-kind-message')).toHaveText(
      word('categoryInvalid')
    );
    await title.fill('  قرارداد به‌روز مشتری  ');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await confirm().click();
    await expect.poll(() => requests.length).toBe(2);
    await expect(title).toBeDisabled();
    await expect(page.locator('#document-template-summary')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: word('refresh'), exact: true, includeHidden: true })
    ).toBeDisabled();
    await page
      .getByRole('dialog')
      .locator('form')
      .evaluate((node) => {
        node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({
      title: 'قرارداد به‌روز مشتری',
      description: 'توضیحات قرارداد',
      category: 'contract',
    });
    release();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(detailPath);
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: word('saved') })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'قرارداد به‌روز مشتری', exact: true })
    ).toBeVisible();
    await expect(page.locator('#document-template-summary')).toHaveCount(0);
    await inspect(page, locale, info, 'metadata');

    const newTemplate = {
      ...templateDetail,
      id: '34567890-3456-4456-8456-345678901234',
      title: 'قالب صورتحساب جدید',
      description: '',
      category: 'invoice' as const,
      versionCount: 0,
      versions: [],
    };
    const creates: unknown[] = [];
    await page.route(
      (url) => url.pathname === '/api/admin/document-templates',
      async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        creates.push(route.request().postDataJSON());
        save(newTemplate);
        await route.fulfill({ status: 201, json: newTemplate });
      }
    );
    await page.route(`**/api/admin/document-templates/${newTemplate.id}`, (route) =>
      route.fulfill({ json: newTemplate })
    );
    await page.goto('/admin/document-templates/new?category=unknown');
    const newForm = page.getByRole('form', { name: word('add'), exact: true });
    const newCategory = newForm.getByRole('combobox', { name: word('category'), exact: true });
    await expect(newCategory).toHaveValue('general');
    await page.goto('/admin/document-templates/new?category=invoice');
    await expect(newCategory).toHaveAttribute('aria-required', 'true');
    await expect(newCategory).toHaveValue('invoice');
    await expect(newForm.getByText(word('filesAfterSave'), { exact: true })).toBeVisible();
    await expect(newForm.locator('#document-template-description')).toBeHidden();
    await expect(newForm.locator('summary')).toHaveAccessibleDescription(word('descriptionHelp'));
    await newForm.getByRole('textbox', { name: word('name'), exact: true }).fill(newTemplate.title);
    await newForm.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(dialog.getByRole('heading', { name: word('reviewCreate') })).toBeFocused();
    await expect(review.getByText(word('filesAfterSave'), { exact: true })).toBeVisible();
    await expect(review.getByText(word('invoice'), { exact: true })).toBeVisible();
    await expect(review.getByText(word('noDescription'), { exact: true })).toBeVisible();
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: newTemplate.title, exact: true })).toBeVisible();
    expect(creates).toEqual([{ title: newTemplate.title, description: '', category: 'invoice' }]);
  });

  test(`document versions validate combined files and recover uncertain publication before deliberate retry (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, save, readFailed } = await setup(page, locale);
    await page.getByRole('link', { name: word('publishVersion'), exact: true }).click();
    await expect(page).toHaveURL(newVersionPath);
    const form = page.getByRole('form', { name: word('publishVersion'), exact: true });
    const upload = page.locator('#document-template-files');
    await expect(upload).toHaveAccessibleName(word('chooseFiles'));
    await expect(upload).toHaveAccessibleDescription(word('fileHelp'));
    const summary = page.locator('#document-template-summary');
    const numbers = new Intl.NumberFormat(locale);
    await expect(summary).toHaveAccessibleDescription(
      `${word('changeSummaryHelp')} ${numbers.format(0)} / ${numbers.format(500)}`
    );
    const retained = form.getByRole('checkbox');
    await expect(upload).not.toHaveAttribute('aria-required', 'true');
    await retained.uncheck();
    await expect(upload).toHaveAttribute('aria-required', 'true');
    await form.getByRole('button', { name: word('publishVersion'), exact: true }).click();
    await expect(upload).toHaveAttribute('aria-invalid', 'true');
    await expect(upload).toBeFocused();
    await retained.check();
    await expect(upload).not.toHaveAttribute('aria-required', 'true');
    const pasted =
      'Updated the equipment charges and payment schedule. '.repeat(11).slice(0, 500) + ' END';
    await summary.focus();
    await page.keyboard.insertText(pasted);
    await expect(summary).toHaveValue(pasted);
    await expect(summary).toHaveAttribute('aria-invalid', 'true');
    await expect(summary).toHaveAccessibleDescription(new RegExp(word('summaryInvalid')));
    await expect(
      summary
        .locator('..')
        .getByText(`${numbers.format(pasted.length)} / ${numbers.format(500)}`, { exact: true })
    ).toBeVisible();
    await form.getByRole('button', { name: word('publishVersion'), exact: true }).click();
    await expect(summary).toBeFocused();
    await expect(summary).toHaveValue(pasted);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await summary.clear();
    const bytes = Buffer.from('%PDF-new-version');
    await upload.focus();
    const chooserPromise = page.waitForEvent('filechooser');
    await upload.press('Enter');
    await (
      await chooserPromise
    ).setFiles([
      { name: 'TERMS.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF collision') },
      { name: 'Addendum.pdf', mimeType: 'application/pdf', buffer: bytes },
    ]);
    const selected = form.getByRole('list', { name: word('selectedUploads'), exact: true });
    await expect(
      selected.getByText(word('selectedFileDuplicateError'), { exact: true })
    ).toBeVisible();
    await form.getByRole('button', { name: word('publishVersion'), exact: true }).click();
    await expect(upload).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const removeDuplicate = selected.getByRole('button', {
      name: word('removeSelectedFile').replace('{name}', 'TERMS.pdf'),
      exact: true,
    });
    await expect(removeDuplicate).toBeEnabled();
    await removeDuplicate.press('Enter');
    await expect(upload).toBeFocused();
    await expect(upload).not.toHaveAttribute('aria-invalid', 'true');
    await expect(upload).toHaveAccessibleName(word('addFiles'));
    await expect(selected.getByRole('listitem')).toHaveCount(1);
    await expect(selected).toContainText('Addendum.pdf');
    expect(
      await upload.evaluate((input: HTMLInputElement) =>
        Array.from(input.files ?? [], (file) => file.name)
      )
    ).toEqual(['Addendum.pdf']);
    const dropZone = form.locator('[data-slot="record-file-drop"]');
    const appendixContent = '%PDF-appendix';
    const appendix = await page.evaluateHandle((content) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([content], 'Appendix.pdf', { type: 'application/pdf' }));
      return transfer;
    }, appendixContent);
    await dropZone.dispatchEvent('dragover', { dataTransfer: appendix });
    await expect(dropZone).toHaveAttribute('data-dragging', 'true');
    await dropZone.dispatchEvent('drop', { dataTransfer: appendix });
    await expect(dropZone).not.toHaveAttribute('data-dragging');
    await appendix.dispose();
    await expect(selected.getByRole('listitem')).toHaveCount(2);
    await expect(selected).toContainText('Addendum.pdf');
    await expect(selected).toContainText('Appendix.pdf');
    expect(
      await upload.evaluate((input: HTMLInputElement) =>
        Array.from(input.files ?? [], (file) => file.name)
      )
    ).toEqual(['Addendum.pdf', 'Appendix.pdf']);
    const summaryDraft = '  الحاقیه قرارداد\nجدول هزینه‌ها  ';
    const summaryOnWire = summaryDraft.trim().replace(/\n/g, '\r\n');
    await summary.fill(summaryDraft);
    const commands: string[] = [];
    let releaseVersion!: () => void;
    const versionPending = new Promise<void>((resolve) => {
      releaseVersion = resolve;
    });
    let stepUp = false;
    await page.route('**/api/auth/step-up', async (route) => {
      expect(route.request().postDataJSON()).toEqual({ password: 'test-password' });
      stepUp = true;
      await route.fulfill({ json: { verified: true } });
    });
    await page.route(
      `**/api/admin/document-templates/${templateDetail.id}/versions`,
      async (route) => {
        const body = route.request().postData()!;
        commands.push(body);
        expect(body).toContain('Addendum.pdf');
        expect(body).toContain('Appendix.pdf');
        expect(body).not.toContain('TERMS.pdf');
        expect(body).toContain(templateFile.id);
        expect(body).toContain(summaryOnWire);
        if (commands.length === 1)
          return route.fulfill({ status: 403, json: { requiresStepUp: true } });
        if (!stepUp) throw new Error('Write attempted without step-up');
        if (commands.length === 2) {
          readFailed(true);
          await versionPending;
          // A successful HTTP status without the matching receipt must not clear the draft.
          return route.fulfill({
            status: 201,
            json: { ...templateDetail, id: '88888888-8888-4888-8888-888888888888' },
          });
        }
        const result = {
          ...templateDetail,
          versionCount: 2,
          versions: [
            {
              ...templateDetail.versions[0],
              id: '99999999-9999-4999-8999-999999999999',
              versionNumber: 2,
              changeSummary: summaryOnWire,
              files: [
                templateFile,
                {
                  ...templateFile,
                  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                  originalName: 'Addendum.pdf',
                  sizeBytes: bytes.length,
                  checksum: 'c'.repeat(64),
                },
                {
                  ...templateFile,
                  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                  originalName: 'Appendix.pdf',
                  sizeBytes: Buffer.byteLength(appendixContent),
                  checksum: 'd'.repeat(64),
                },
              ],
            },
            ...templateDetail.versions,
          ],
        };
        save(result);
        return route.fulfill({ status: 201, json: result });
      }
    );
    await page.clock.install();
    await form.getByRole('button', { name: word('publishVersion'), exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Addendum.pdf');
    await expect(page.getByRole('dialog')).toContainText('Appendix.pdf');
    await confirm().click();
    await page.locator('#team-step-up-password').fill('test-password');
    await confirm().click();
    try {
      await expect.poll(() => commands.length).toBe(2);
      await page.clock.fastForward(20_000);
      await expect(page.getByRole('dialog').locator('button[type=submit]')).toHaveAttribute(
        'aria-busy',
        'true'
      );
    } finally {
      releaseVersion();
    }
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(word('uncertain'), { exact: true })).toBeVisible();
    await expect(summary).toHaveValue(summaryDraft);
    await expect(upload).toBeDisabled();
    expect(await upload.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe(
      'Addendum.pdf'
    );
    const resume = page.getByRole('button', { name: word('resumeEditing'), exact: true });
    await expect(resume).toBeDisabled();
    expect(commands).toHaveLength(2);
    readFailed(false);
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(resume).toBeEnabled();
    expect(commands).toHaveLength(2);
    await resume.click();
    await expect(summary).toBeEnabled();
    await form.getByRole('button', { name: word('publishVersion'), exact: true }).click();
    await confirm().click();
    await expect(page).toHaveURL(detailPath + '/versions/99999999-9999-4999-8999-999999999999');
    await expect(summary).toHaveCount(0);
    const version = page.getByRole('region', { name: word('history'), exact: true });
    await expect(version.getByText('Addendum.pdf', { exact: true })).toBeVisible();
    await expect(version.getByText('Appendix.pdf', { exact: true })).toBeVisible();
    await expect(version.getByText('Initial terms', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(version.getByText('Addendum.pdf', { exact: true })).toBeVisible();
    await page.goto(detailPath);
    await expect(version.getByText('Initial terms', { exact: true })).toBeVisible();
    expect(commands).toHaveLength(3);
    await inspect(page, locale, info, 'version');
  });
}
