import AxeBuilder from '@axe-core/playwright';
import { contractTemplatesText } from '@barghsa/i18n/contract-templates';
import { documentTemplateText } from '@barghsa/i18n/document-templates';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t as limitsText } from '@barghsa/i18n/admin-ui';
import { t as appText } from '@barghsa/i18n/app';
import { test, expect, type Page } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import {
  contractTemplate,
  contractTemplateDetail,
  templateVersion,
  templateId,
  electricityLimits,
} from '../src/test/contract-settings-fixtures';
test.use({ viewport: { width: 390, height: 844 } });
async function inspect(page: Page, name: string, locale: string, project: string) {
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && project === 'mobile-safari')
    await page.screenshot({
      path: `/tmp/barghsa-contract-settings-${name}-fa-mobile-safari.png`,
      fullPage: true,
    });
}
for (const [locale, darkMode] of [
  ['en', false],
  ['fa', false],
  ['en', true],
  ['fa', true],
] as const) {
  const word = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale),
    limit = (key: string) => limitsText(`admin.contractLimits.${key}`, locale);
  test(`template metadata and prepared upload recover independently (${locale}, dark=${darkMode})`, async ({
    page,
  }, info) => {
    await crmShell(page, locale);
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Contract settings',
          appTitleFa: 'تنظیمات قرارداد',
          supportEmail: 'support@example.test',
          supportPhone: '+982112345678',
          supportMobile: '+989121234567',
          backgroundColor: '#f6f7f4',
          darkBackgroundColor: '#15201c',
          fontFamily: 'vazirmatn',
          borderRadiusRem: 0.75,
          spacingScale: 1,
          numberStyle: 'locale',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          logoUrl: null,
          faviconUrl: null,
          darkMode,
        },
      })
    );
    let failDetail = false,
      listReads = 0,
      detailReads = 0;
    await page.route('**/api/admin/contract-templates', (route) => {
      listReads++;
      return route.fulfill({ json: [contractTemplate] });
    });
    await page.route(`**/api/admin/contract-templates/${templateId}`, (route) => {
      detailReads++;
      return route.fulfill({ status: failDetail ? 503 : 200, json: contractTemplateDetail });
    });
    const details = `/admin/contract-templates/${templateId}`;
    await page.goto(details + '/edit');
    const save = page.getByRole('button', { name: word('save'), exact: true });
    const name = page.locator('#template-name');
    await expect(save).toBeDisabled();
    await expect(
      page.getByText(documentTemplateText('noChanges', locale), { exact: true })
    ).toBeVisible();
    await name.fill(`  ${contractTemplateDetail.name}  `);
    await expect(save).toBeDisabled();
    await name.fill('A temporary edit');
    await expect(save).toBeEnabled();
    await name.fill(contractTemplateDetail.name);
    await expect(save).toBeDisabled();
    await page.locator('form').filter({ has: name }).dispatchEvent('submit');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await name.fill('Keep metadata');
    await page.locator('form summary').click();
    await page.locator('#template-description').fill('Keep explanation');
    failDetail = true;
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(save).toBeDisabled();
    await expect(page.locator('#template-name')).toHaveValue('Keep metadata');
    await expect(page.locator('#template-description')).toHaveValue('Keep explanation');
    failDetail = false;
    await page.getByRole('button', { name: word('detailRetry'), exact: true }).click();
    await expect(save).toBeEnabled();
    expect(listReads).toBe(0);
    await page.goto(details + '/versions/new');
    const picker = page.getByRole('button', { name: word('chooseFile'), exact: true });
    await expect(picker).toHaveAccessibleDescription(word('fileHelp'));
    await page.locator('#template-file').setInputFiles({
      name: 'unsupported.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF'),
    });
    await expect(picker).toHaveAttribute('aria-invalid', 'true');
    await expect(picker).toHaveAccessibleDescription(
      [word('fileHelp'), 'unsupported.pdf', word('fileTypeError')].join(' ')
    );
    await expect(page.getByRole('button', { name: word('upload'), exact: true })).toBeDisabled();
    await picker.focus();
    const chooserPromise = page.waitForEvent('filechooser');
    await picker.press('Enter');
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: 'terms.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('{{customer}}'),
    });
    const change = page.getByRole('button', { name: word('changeFile'), exact: true });
    await expect(change).toBeEnabled();
    await expect(change).not.toHaveAttribute('aria-invalid', 'true');
    const upload = page.getByRole('form', { name: word('upload'), exact: true });
    await expect(upload.getByRole('button', { name: word('upload'), exact: true })).toBeEnabled();
    const dropZone = upload.locator('[data-slot="record-file-drop"]');
    const pair = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      for (const name of ['first.txt', 'second.txt']) {
        transfer.items.add(new File(['Another version'], name, { type: 'text/plain' }));
      }
      return transfer;
    });
    await dropZone.dispatchEvent('dragover', { dataTransfer: pair });
    await expect(dropZone).toHaveAttribute('data-dragging', 'true');
    await dropZone.dispatchEvent('dragleave', { dataTransfer: pair });
    await expect(dropZone).not.toHaveAttribute('data-dragging');
    await dropZone.dispatchEvent('drop', { dataTransfer: pair });
    await pair.dispose();
    await expect(upload.getByRole('alert')).toContainText(word('fileCountError'));
    await expect(upload.getByText('terms.txt', { exact: true })).toBeVisible();
    await expect(upload.getByText('first.txt', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: word('backToTemplate'), exact: true })
    ).toHaveAttribute('href', details);
    const source = upload.getByRole('region', {
      name: word('sourcePreview'),
      exact: true,
      includeHidden: true,
    });
    const toggle = upload.locator('summary').filter({ hasText: word('sourcePreview') });
    await expect(source).toBeHidden();
    await toggle.press('Enter');
    await expect(source).toBeVisible();
    await expect(source).toHaveText('{{customer}}');
    await toggle.press('Enter');
    await expect(source).toBeHidden();
    await page.locator('#template-file').setInputFiles({
      name: 'invalid-replacement.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF'),
    });
    const rejection = upload.getByRole('alert');
    await expect(rejection).toContainText('invalid-replacement.pdf');
    await expect(rejection).toContainText(word('keptFileSelection'));
    await expect(change).not.toHaveAttribute('aria-invalid', 'true');
    await expect(upload.getByText('terms.txt', { exact: true })).toBeVisible();
    const submit = upload.getByRole('button', { name: word('upload'), exact: true });
    await expect(submit).toBeEnabled();
    await expect(submit).toBeInViewport({ ratio: 0.98 });
    await submit.click();
    const review = page.getByRole('dialog');
    await expect(review).toContainText('terms.txt');
    await expect(review).not.toContainText('invalid-replacement.pdf');
    await expect(review).not.toContainText('first.txt');
    await review.getByRole('button', { name: appText('team.cancel', locale), exact: true }).click();
    await expect(review).toHaveCount(0);
    const attemptsBefore = detailReads;
    await inspect(page, `template-${darkMode ? 'dark' : 'light'}`, locale, info.project.name);
    failDetail = true;
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(page.getByRole('button', { name: word('upload'), exact: true })).toBeDisabled();
    await expect(page.getByText('terms.txt', { exact: true })).toBeVisible();
    failDetail = false;
    const listBefore = listReads;
    await page.getByRole('button', { name: word('detailRetry'), exact: true }).click();
    await expect(page.getByRole('button', { name: word('upload'), exact: true })).toBeEnabled();
    expect(listReads).toBe(listBefore);
    expect(detailReads).toBe(attemptsBefore + 2);
    await page.locator('#template-file').setInputFiles({
      name: 'updated-terms.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Updated contract for {{customer}}'),
    });
    await expect(upload.getByText('updated-terms.txt', { exact: true })).toBeVisible();
    await expect(upload.getByText('terms.txt', { exact: true })).toHaveCount(0);
    await expect(rejection).toHaveCount(0);
    const remove = upload.getByRole('button', { name: word('removeFile'), exact: true });
    await remove.focus();
    await remove.press('Enter');
    await expect(picker).toBeFocused();
    await expect(upload.getByText('updated-terms.txt', { exact: true })).toHaveCount(0);
    await expect(upload.getByRole('button', { name: word('upload'), exact: true })).toBeDisabled();
  });
  test(`template confirmation preserves prepared version and rejects changed history (${locale}, dark=${darkMode})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Contract settings',
          appTitleFa: 'تنظیمات قرارداد',
          supportEmail: 'support@example.test',
          supportPhone: '+982112345678',
          supportMobile: '+989121234567',
          backgroundColor: '#f6f7f4',
          darkBackgroundColor: '#15201c',
          fontFamily: 'vazirmatn',
          borderRadiusRem: 0.75,
          spacingScale: 1,
          numberStyle: 'locale',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          logoUrl: null,
          faviconUrl: null,
          darkMode,
        },
      })
    );
    let failDetail = false,
      changed = false,
      denied = false;
    await page.route('**/api/admin/contract-templates', (route) =>
      route.fulfill({ status: denied ? 403 : 200, json: [contractTemplate] })
    );
    await page.route(`**/api/admin/contract-templates/${templateId}`, (route) =>
      route.fulfill({
        status: denied ? 403 : failDetail ? 503 : 200,
        json: changed
          ? {
              ...contractTemplateDetail,
              versionCount: 1,
              latestVersion: templateVersion,
              versions: [templateVersion],
            }
          : contractTemplateDetail,
      })
    );
    await page.goto(`/admin/contract-templates/${templateId}/versions/new`);
    await page
      .locator('#template-file')
      .setInputFiles({ name: 'new.txt', mimeType: 'text/plain', buffer: Buffer.from('new terms') });
    await page.getByRole('button', { name: word('upload'), exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: appText('team.confirm', locale), exact: true });
    failDetail = true;
    await dialog.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(confirm).toBeDisabled();
    failDetail = false;
    await dialog.getByRole('button', { name: word('detailRetry'), exact: true }).click();
    await expect(confirm).toBeEnabled();
    changed = true;
    await dialog.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('new.txt', { exact: true })).toBeVisible();
    await expect(page.getByText('terms.txt', { exact: true })).toBeVisible();
    denied = true;
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(page.locator('#template-file')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(word('denied'));
    await expect(page.getByText('new.txt', { exact: true })).toHaveCount(0);
  });
  test(`contract limit confirmation recovers its frozen values and rejects fresh changes (${locale}, dark=${darkMode})`, async ({
    page,
  }, info) => {
    await crmShell(page, locale);
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Contract settings',
          appTitleFa: 'تنظیمات قرارداد',
          supportEmail: 'support@example.test',
          supportPhone: '+982112345678',
          supportMobile: '+989121234567',
          backgroundColor: '#f6f7f4',
          darkBackgroundColor: '#15201c',
          fontFamily: 'vazirmatn',
          borderRadiusRem: 0.75,
          spacingScale: 1,
          numberStyle: 'locale',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          logoUrl: null,
          faviconUrl: null,
          darkMode,
        },
      })
    );
    let fail = false,
      changed = false,
      denied = false;
    let writes = 0;
    let releaseWrite = () => {};
    const heldWrite = new Promise<void>((resolve) => (releaseWrite = resolve));
    await page.route('**/api/admin/config/contract-electricity-limits', async (route) => {
      if (route.request().method() === 'PUT') {
        writes++;
        expect(route.request().postDataJSON()).toMatchObject({ lead_time_days: 14 });
        await heldWrite;
        return route.abort().catch(() => {});
      }
      return route.fulfill({
        status: denied ? 403 : fail ? 503 : 200,
        json: { ...electricityLimits, leadTimeDays: changed ? 7 : 0 },
      });
    });
    await page.goto('/admin/contract-limits/edit');
    const lead = page.locator('#contract-limit-leadTimeDays');
    await lead.fill('14');
    fail = true;
    await page.getByRole('button', { name: limit('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(lead).toHaveValue('14');
    await inspect(page, `limits-${darkMode ? 'dark' : 'light'}`, locale, info.project.name);
    fail = false;
    await page.getByRole('button', { name: limit('retry'), exact: true }).click();
    await page.getByRole('button', { name: limit('save'), exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: appText('team.confirm', locale), exact: true });
    fail = true;
    await dialog.getByRole('button', { name: limit('refresh'), exact: true }).click();
    await expect(confirm).toBeDisabled();
    fail = false;
    await dialog.getByRole('button', { name: limit('retry'), exact: true }).click();
    await expect(confirm).toBeEnabled();
    const reviewRefresh = dialog.getByRole('button', { name: limit('refresh'), exact: true });
    await page.clock.install();
    await confirm.click();
    try {
      await expect.poll(() => writes).toBe(1);
      await expect(reviewRefresh).toBeDisabled();
      await page.clock.runFor(15_100);
      await expect(dialog).toContainText(limit('unverified'));
      await expect(confirm).toBeDisabled();
      if (locale === 'fa' && darkMode && info.project.name === 'mobile-safari')
        await dialog.screenshot({
          path: info.outputPath('contract-limit-unconfirmed-fa-mobile.png'),
        });
    } finally {
      releaseWrite();
    }
    fail = true;
    await reviewRefresh.click();
    await expect(dialog.getByText(limit('readError'), { exact: true })).toBeVisible();
    await expect(dialog).toContainText(limit('unverified'));
    await expect(confirm).toBeDisabled();
    await expect(lead).toHaveValue('14');
    fail = false;
    await dialog.getByRole('button', { name: limit('retry'), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(lead).toHaveValue('14');
    expect(writes).toBe(1);
    await page.getByRole('button', { name: limit('save'), exact: true }).click();
    await expect(confirm).toBeEnabled();
    changed = true;
    await dialog.getByRole('button', { name: limit('refresh'), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(lead).toHaveValue('14');
    await expect(lead).toHaveJSProperty('readOnly', true);
    await expect(page.locator('#contract-limit-current-leadTimeDays dd')).toHaveText(
      locale === 'fa' ? '۷' : '7'
    );
    await expect(page.getByRole('button', { name: limit('save'), exact: true })).toBeDisabled();
    await page
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(lead).toHaveValue('7');
    await expect(lead).toHaveJSProperty('readOnly', false);
    expect(writes).toBe(1);
    denied = true;
    await page.getByRole('button', { name: limit('refresh'), exact: true }).click();
    await expect(page.locator('input[id^="contract-limit-"]')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(limit('forbidden'));
  });
}
