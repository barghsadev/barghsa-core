import { test, expect } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import {
  contractTemplate,
  contractTemplateDetail,
  templateVersion,
} from '../src/test/contract-settings-fixtures';
import { contractTemplatesText } from '@barghsa/i18n/contract-templates';
import { contentFormText } from '@barghsa/i18n/content-forms';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/admin-ui';

for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['new', 'edit', 'version'] as const) {
    test(`contract template ${mode} asks before discarding a draft (${locale})`, async ({
      page,
    }) => {
      await crmShell(page, locale);
      const list = '/admin/contract-templates';
      const detail = list + '/' + contractTemplate.id;
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/contract-templates') && request.method() !== 'GET')
          writes++;
      });
      await page.route('**/api' + list, (route) => route.fulfill({ json: [contractTemplate] }));
      await page.route('**/api' + detail, (route) =>
        route.fulfill({
          json: {
            ...contractTemplateDetail,
            versionCount: 1,
            latestVersion: templateVersion,
            versions: [templateVersion],
          },
        })
      );
      const path =
        mode === 'new' ? list + '/new' : detail + (mode === 'edit' ? '/edit' : '/versions/new');
      const back = mode === 'new' ? list : detail;
      const field = page.locator(mode === 'version' ? 'input[type=file]' : '#template-name');
      const form = page.getByRole('form').filter({ has: field });
      const cancel = form.getByRole('button', {
        name: contractTemplatesText('admin.templates.cancel', locale),
        exact: true,
      });
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });
      const name = locale === 'fa' ? 'الگوی قرارداد خدمات' : 'Service agreement template';
      const filename = 'Service agreement.txt';
      await page.goto(path);
      await expect(field).toBeEnabled();
      const heading = mode === 'new' ? 'add' : mode === 'edit' ? 'editor' : 'upload';
      await expect(
        page.getByRole('heading', {
          name: contractTemplatesText(`admin.templates.${heading}`, locale),
          level: 1,
          exact: true,
        })
      ).toBeFocused();
      const original = await field.inputValue();
      if (mode === 'version') {
        await field.setInputFiles({
          name: filename,
          mimeType: 'text/plain',
          buffer: Buffer.from('Service agreement for {{customer}}'),
        });
        await expect(form.getByText(filename, { exact: true })).toBeVisible();
      } else await field.fill(name);
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      if (mode === 'version') await expect(form.getByText(filename, { exact: true })).toBeVisible();
      else await expect(field).toHaveValue(name);
      await page.locator(`main header a[href="${back}"]`).first().click();
      await discard.click();
      await expect(page).toHaveURL(back);
      await expect(form).toHaveCount(0);
      await page.goto(path);
      await expect(field).toHaveValue(original);
      await cancel.click();
      await expect(page).toHaveURL(back);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }

  test(`contract template selection survives reload and browser history (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const list = '/admin/contract-templates';
    const label = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale);
    const detailReads: string[] = [];
    let listReads = 0;
    const route = list + '/' + contractTemplate.id;
    await page.route('**/api/admin/contract-templates', (request) => {
      listReads++;
      return request.fulfill({ json: [contractTemplate] });
    });
    await page.route(`**/api${route}`, (request) => {
      expect(request.request().method()).toBe('GET');
      detailReads.push(new URL(request.request().url()).pathname);
      return request.fulfill({
        json: {
          ...contractTemplateDetail,
          versionCount: 1,
          latestVersion: templateVersion,
          versions: [templateVersion],
        },
      });
    });
    await page.route(`**/api${route}/versions/1/preview`, (request) =>
      request.fulfill({
        json: {
          templateId: contractTemplate.id,
          templateName: contractTemplate.name,
          versionNumber: 1,
          fileName: templateVersion.fileName,
          createdAt: templateVersion.createdAt,
          placeholders: ['customer'],
          text: 'Contract for {{customer}}',
          truncated: false,
        },
      })
    );
    await page.goto(list + '?selected=invalid');
    const open = page
      .getByRole('main')
      .getByRole('link', { name: contractTemplate.name, exact: true });
    const name = page.getByRole('textbox', { name: label('name'), exact: true });
    await expect(open).toBeVisible();
    expect(detailReads).toEqual([]);
    await open.click();
    await expect(page).toHaveURL(route);
    const detail = page.getByRole('main');
    await expect(
      detail.getByRole('heading', { name: contractTemplate.name, exact: true })
    ).toBeVisible();
    await detail
      .getByRole('link', { name: new RegExp(label('version')) })
      .filter({ hasNotText: label('upload') })
      .click();
    await expect(page).toHaveURL(route + '/versions/1');
    await expect(detail.locator('pre')).toHaveText('Contract for {{customer}}');
    await page.reload();
    await expect(detail.locator('pre')).toHaveText('Contract for {{customer}}');
    expect(detailReads).toEqual(['/api' + route]);
    expect(listReads).toBe(1);
    await page.goBack();
    await expect(
      detail.getByRole('heading', { name: contractTemplate.name, exact: true })
    ).toBeVisible();
    await page.goto(list + '?selected=' + contractTemplate.id);
    await expect(page).toHaveURL(route + '/edit');
    await expect(name).toHaveValue(contractTemplate.name);
    const status = page.getByRole('combobox', { name: label('status'), exact: true });
    await expect(status).toHaveValue('active');
    await expect(status).toHaveAccessibleDescription(label('activeUse'));
    await status.selectOption('inactive');
    await expect(status).toHaveAccessibleDescription(label('inactiveUse'));
    const description = page.locator('#template-description');
    const descriptionSection = page.locator('details').filter({ has: description });
    const descriptionToggle = descriptionSection.locator('summary');
    await descriptionToggle.click();
    const count = (length: number) =>
      `${length.toLocaleString(locale)} / ${(2000).toLocaleString(locale)}`;
    await expect(
      descriptionSection.getByText(count(contractTemplate.description.length))
    ).toBeVisible();
    const atLimit = 'x'.repeat(2000);
    await description.fill('');
    await description.focus();
    await page.keyboard.insertText(atLimit + ' final instruction');
    const descriptionError = contentFormText('description', locale);
    await expect(description).toHaveValue(atLimit + ' final instruction');
    await expect(description).toHaveAccessibleDescription(
      new RegExp(descriptionError.replaceAll('.', '\\.'))
    );
    await descriptionToggle.click();
    await expect(descriptionToggle).toHaveAccessibleDescription(descriptionError);
    await expect(description).toBeHidden();
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    await expect(description).toBeFocused();
    await expect(description).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await description.fill(atLimit);
    await expect(descriptionSection.getByText(count(2000))).toBeVisible();
    await expect(description).not.toHaveAttribute('aria-invalid', 'true');
    await expect(description).toBeFocused();
    await description.fill('');
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    const dialog = page.getByRole('dialog', { name: label('reviewEdit'), exact: true });
    await expect(dialog.getByRole('heading', { name: label('reviewEdit') })).toBeFocused();
    const review = dialog.getByTestId('template-metadata-review');
    for (const value of [
      contractTemplate.name,
      contractTemplate.description,
      label('active'),
      label('inactive'),
      label('inactiveUse'),
      label('noDescription'),
    ]) {
      await expect(review.getByText(value, { exact: true })).toBeVisible();
    }
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(status).toHaveValue('inactive');
    await expect(description).toHaveValue('');
  });
}

for (const locale of ['en', 'fa'] as const)
  test(`template editor retries captured metadata (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    const label = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale);
    await crmShell(page, locale);
    let failed = true,
      verified = false,
      denied = false;
    const attempts: unknown[] = [];
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
    );
    await page.route('**/api/admin/contract-templates', (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill(
          denied ? { status: 403, json: {} } : failed ? { status: 503, json: {} } : { json: [] }
        );
      attempts.push(route.request().postDataJSON());
      if (!verified)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      denied = true;
      return route.fulfill({
        status: 201,
        json: { ...contractTemplate, name: 'Local contract', description: '' },
      });
    });
    await page.route(`**/api/admin/contract-templates/${contractTemplate.id}`, (route) =>
      route.fulfill({ status: denied ? 403 : 200, json: contractTemplateDetail })
    );
    await page.route('**/api/auth/step-up', (route) => {
      verified = route.request().postDataJSON().password === 'correct';
      return route.fulfill({ status: verified ? 200 : 401, json: {} });
    });
    await page.goto('/admin/contract-templates');
    await expect(page.getByRole('alert')).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true }).click();
    await page
      .getByRole('link', { name: fa ? 'افزودن قالب' : 'Add template', exact: true })
      .click();
    const name = page.getByRole('textbox', { name: fa ? 'نام' : 'Name', exact: true });
    await expect(name).toHaveAttribute('aria-required', 'true');
    await expect(name).toHaveAccessibleDescription(label('nameExample'));
    await expect(name).toHaveCSS('direction', fa ? 'rtl' : 'ltr');
    await expect(page.getByText(label('firstVersionAfterSave'), { exact: true })).toBeVisible();
    await expect(page.locator('#template-description')).toBeHidden();
    await expect(page.locator('form summary')).toHaveAccessibleDescription(
      label('descriptionHelp')
    );
    await name.fill('  Local contract  ');
    await expect(name).toHaveAccessibleDescription(label('nameExample'));
    await page
      .getByRole('button', { name: fa ? 'ذخیره قالب' : 'Save template', exact: true })
      .click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await expect(dialog.getByRole('heading', { name: label('reviewCreate') })).toBeFocused();
    await expect(dialog.getByText('Local contract', { exact: true })).toBeVisible();
    await expect(dialog.getByText(label('firstVersionAfterSave'), { exact: true })).toBeVisible();
    await expect(dialog.getByText(label('noDescription'), { exact: true })).toBeVisible();
    expect(attempts).toEqual([]);
    await confirm.click();
    const password = dialog.locator('input[type="password"]');
    await expect(password).toHaveAccessibleName(/\S/);
    await expect(password).toHaveAttribute('aria-required', 'true');
    await password.fill('wrong');
    await confirm.click();
    const error = dialog.getByRole('alert');
    await expect(error).toBeVisible();
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAccessibleDescription(await error.innerText());
    await password.fill('correct');
    await expect(password).not.toHaveAttribute('aria-invalid', 'true');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toEqual(Array(2).fill({ name: 'Local contract', description: '' }));
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'اجازه مدیریت' : 'permission to manage'
    );
    await expect(page.locator('input,textarea')).toHaveCount(0);
  });
