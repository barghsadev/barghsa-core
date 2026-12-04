import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tMaintenance } from '@barghsa/i18n/maintenance';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { maintenanceCapabilities } from '../src/lib/maintenance-capabilities';
import { adminTosText } from '../src/pages/admin-tos-text';
import { termsVersion } from '../src/test/content-catalogue-fixtures';
import { crmShell } from './crm-shell-fixture';
import { test, expect } from './coverage-fixture';

test.use({ viewport: { width: 390, height: 844 } });

for (const locale of ['fa', 'en'] as const) {
  const text = adminTosText(locale);
  const maintenance = (key: string) => tMaintenance(key, locale);
  const words = (key: Parameters<typeof formNavigationText>[0]) => formNavigationText(key, locale);
  const terms = termsVersion();
  const history = '/admin/tos';
  const saved = `${history}/versions/${terms.id}`;

  for (const mode of ['create', 'edit', 'publish'] as const) {
    test(`terms ${mode} retains unsaved work (${locale})`, async ({ page }) => {
      await crmShell(page, locale);
      await page.route('**/api/admin/tos/versions', (route) =>
        route.fulfill({ json: mode === 'create' ? [] : [terms] })
      );
      await page.route(`**/api/admin/tos/versions/${terms.id}`, (route) =>
        route.fulfill({ json: terms })
      );
      const editor = mode === 'create' ? `${history}/versions/new` : `${saved}/${mode}`;
      const destination = mode === 'create' ? history : saved;
      const main = page.getByRole('main');
      const cancel = main.getByRole('button', { name: text.cancel, exact: true });
      const leave = page.getByRole('dialog', { name: words('leaveDraftTitle') });
      const keep = leave.getByRole('button', { name: words('keepEditing') });
      const discard = leave.getByRole('button', { name: words('discardDraft') });
      const breadcrumb = main.locator(`nav a[href="${destination}"]`).first();
      const version = main.getByRole('textbox', { name: text.versionId, exact: true });
      const article = main.getByRole('textbox', {
        name: locale === 'fa' ? text.persian : text.english,
        exact: true,
      });
      const major = main.getByRole('radio', { name: text.major, exact: true });
      const changedArticle =
        locale === 'fa' ? 'راهنمای خدمات را مطالعه کنید.' : 'Read the service guide.';
      const writes: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/tos/versions') && request.method() !== 'GET')
          writes.push(request.method());
      });

      await page.goto(editor);
      await expect(cancel).toBeEnabled();
      await expect(breadcrumb).toBeVisible();
      if (mode === 'create') await version.fill('v3');
      else if (mode === 'edit') await article.fill(changedArticle);
      else await major.check();
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      if (mode === 'create') await expect(version).toHaveValue('v3');
      else if (mode === 'edit') await expect(article).toHaveText(changedArticle);
      else await expect(major).toBeChecked();
      await breadcrumb.click();
      await discard.click();
      await expect(page).toHaveURL(destination);
      await expect(cancel).toHaveCount(0);
      await expect(main.getByRole('heading', { level: 1 })).toContainText(
        mode === 'create' ? text.title : terms.versionId
      );
      await page.goBack();
      await expect(page).toHaveURL(editor);
      await cancel.click();
      await expect(page).toHaveURL(destination);
      expect(writes).toEqual([]);
    });
  }

  for (const capability of maintenanceCapabilities) {
    test(`maintenance ${capability} retains unsaved work (${locale})`, async ({ page }) => {
      await crmShell(page, locale);
      const savedSetting = `/admin/maintenance/${capability}`;
      const editor = `${savedSetting}/edit`;
      await page.route(`**/api${savedSetting}`, (route) =>
        route.fulfill({
          json: {
            capability,
            active: true,
            canEdit: true,
            version: 2,
            reason: { fa: 'در حال بررسی خدمت هستیم.', en: 'The service is under review.' },
            owner: 'Operations',
            estimatedUntil: '2099-01-01T00:00:32.000Z',
            updatedAt: '2026-10-01T00:00:00.000Z',
          },
        })
      );
      const main = page.getByRole('main');
      const cancel = main.getByRole('button', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const resume = main.getByRole('radio', { name: maintenance('inactive'), exact: true });
      const standard = main.getByRole('radio', {
        name: maintenance('standardNotice'),
        exact: true,
      });
      const custom = main.getByRole('radio', { name: maintenance('writeNotice'), exact: true });
      const privateNote = main.getByRole('textbox', {
        name: maintenance('privateReasonEn'),
        exact: true,
      });
      const current = main.locator(`nav a[href="${savedSetting}"]`);
      const leave = page.getByRole('dialog', { name: words('leaveDraftTitle') });
      const keep = leave.getByRole('button', { name: words('keepEditing') });
      const discard = leave.getByRole('button', { name: words('discardDraft') });
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/maintenance/') && request.method() !== 'GET')
          writes++;
      });

      await page.goto(editor);
      await expect(current).toBeVisible();
      if (capability === 'electricity_checkout') {
        await standard.check();
        await privateNote.fill('Check the billing connection before resuming.');
        await custom.check();
      } else await resume.check();
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      if (capability === 'electricity_checkout') {
        await expect(custom).toBeChecked();
        await standard.check();
        await expect(privateNote).toHaveValue('Check the billing connection before resuming.');
      } else await expect(resume).toBeChecked();
      await current.click();
      await discard.click();
      await expect(page).toHaveURL(savedSetting);
      await expect(resume).toHaveCount(0);
      await page.goto(editor);
      await cancel.click();
      await expect(page).toHaveURL(savedSetting);
      expect(writes).toBe(0);
    });
  }
}
