import { test, expect } from './upload-fixture';
import { crmShell } from './crm-shell-fixture';
import { brandSettings, publishedBrand } from '../src/test/branding-settings-fixtures';
import { brandingText } from '@barghsa/i18n/branding';
import { t as settingsText } from '@barghsa/i18n/admin-ui';
import { formNavigationText } from '@barghsa/i18n/form-navigation';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64'
);
for (const locale of ['fa', 'en'] as const) {
  test(`branding Cancel and Back preserve drafts until discard (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    const current =
      locale === 'fa'
        ? { ...publishedBrand, id: 'default', version: 0, status: 'draft' }
        : publishedBrand;
    const history = current.version > 0 ? [current] : [];
    let writes = 0;
    await page.route('**/api/admin/branding/config', (route) => {
      if (route.request().method() !== 'GET') writes++;
      return route.fulfill({ json: current });
    });
    await page.route('**/api/admin/branding/configs', (route) => route.fulfill({ json: history }));
    await page.goto('/admin/branding');
    const edit = page.getByRole('button', {
      name: settingsText('admin.settings.edit', locale),
      exact: true,
    });
    const cancel = page.getByRole('button', {
      name: settingsText('admin.settings.cancelEdit', locale),
      exact: true,
    });
    const field = page.getByRole('textbox', {
      name: brandingText('appTitle', locale),
      exact: true,
    });
    const nav = (key: Parameters<typeof formNavigationText>[0]) => formNavigationText(key, locale);
    const prompt = page.getByRole('dialog', { name: nav('leaveDraftTitle'), exact: true });
    await edit.click();
    await expect(field).toHaveValue(current.config.appTitle);
    await cancel.click();
    await expect(page).toHaveURL('/admin/branding');
    await expect(prompt).toHaveCount(0);
    await edit.click();
    await field.fill('Unsaved company name');
    await page.evaluate(() => window.history.back());
    const keep = prompt.getByRole('button', { name: nav('keepEditing'), exact: true });
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL('/admin/branding/edit');
    await expect(field).toHaveValue('Unsaved company name');
    await cancel.click();
    await prompt.getByRole('button', { name: nav('discardDraft'), exact: true }).click();
    await expect(page).toHaveURL('/admin/branding');
    await edit.click();
    await expect(field).toHaveValue(current.config.appTitle);
    expect(writes).toBe(0);
  });

  test(`branding editor waits for saved values and shows field-specific errors (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const text = (key: Parameters<typeof brandingText>[0]) => brandingText(key, locale);
    await page.route('**/api/admin/branding/config', (route) =>
      route.fulfill({ json: publishedBrand })
    );
    let releaseHistory!: () => void;
    const waitForHistory = new Promise<void>((resolve) => (releaseHistory = resolve));
    let attempts = 0;
    await page.route('**/api/admin/branding/configs', async (route) => {
      if (attempts++ === 0) {
        await waitForHistory;
        return route.fulfill({ status: 503, json: {} });
      }
      return route.fulfill({ json: [publishedBrand] });
    });
    const configRead = page.waitForResponse(
      (response) => response.url().endsWith('/api/admin/branding/config') && response.ok()
    );
    await page.goto('/admin/branding/edit');
    await configRead;
    await expect.poll(() => attempts).toBe(1);
    const title = page.getByRole('textbox', { name: text('appTitle'), exact: true });
    const email = page.getByRole('textbox', { name: text('supportEmail'), exact: true });
    const save = page.getByRole('button', { name: text('save'), exact: true });
    await expect(page.getByRole('status', { name: text('loading'), exact: true })).toBeVisible();
    await expect(title).toHaveCount(0);
    await expect(page.getByText(text('invalidTheme'), { exact: true })).toHaveCount(0);
    releaseHistory();
    const retry = page.getByRole('button', {
      name: settingsText('admin.settings.retryHistory', locale),
      exact: true,
    });
    await expect(retry).toBeVisible();
    await expect(title).toHaveCount(0);
    await retry.click();
    await expect(title).toHaveValue(publishedBrand.config.appTitle);
    await expect(email).toHaveValue(publishedBrand.config.supportEmail);
    await title.fill('');
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(title).toHaveAccessibleDescription(text('invalidBrandName'));
    await title.fill('Updated brand');
    await email.fill('help@');
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toHaveAccessibleDescription(text('invalidSupportEmail'));
    const mobile = page.getByRole('textbox', { name: text('supportMobile'), exact: true });
    await mobile.fill('no contact');
    await expect(mobile).toHaveAccessibleDescription(text('invalidSupportPhone'));
    await expect(page.getByText(text('invalidTheme'), { exact: true })).toHaveCount(0);
    await expect(save).toBeDisabled();
    await email.fill(publishedBrand.config.supportEmail);
    await mobile.fill(publishedBrand.config.supportMobile);
    await expect(save).toBeEnabled();
  });
  test(`dark palette and logo stay private until their reviewed revision is activated (${locale})`, async ({
    page,
    uploadReceiver,
  }, info) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await crmShell(page, locale);
    let current = {
      id: '11111111-1111-4111-8111-111111111111',
      version: 1,
      status: 'active',
      config: { ...brandSettings, themeMode: 'system', logoDarkUrl: null as string | null },
      createdBy: 'staff',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    };
    let published = current.config;
    const canonical =
      '/api/public/branding/assets/11111111-1111-4111-8111-111111111112/' + 'c'.repeat(64);
    const uploads: unknown[] = [];
    const writes: unknown[] = [];
    const activations: unknown[] = [];
    let publicImageReads = 0;
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({ json: published })
    );
    await page.route('**/api/admin/branding/configs', (route) =>
      route.fulfill({ json: [current] })
    );
    await page.route('**/api/admin/branding/config', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: current });
      const body = route.request().postDataJSON();
      writes.push(body);
      current = {
        ...current,
        id: '11111111-1111-4111-8111-111111111112',
        version: 2,
        status: 'draft',
        config: { ...body.config, logoDarkUrl: canonical },
      };
      return route.fulfill({ json: current });
    });
    await page.route('**/api/admin/branding/activate', (route) => {
      activations.push(route.request().postDataJSON());
      published = current.config;
      current = { ...current, status: 'active' };
      return route.fulfill({ json: current });
    });
    await page.route('**/api/upload/presigned-url', (route) => {
      const body = route.request().postDataJSON();
      if (body.fileName === 'failed.png') return route.fulfill({ status: 503, json: {} });
      uploads.push(body);
      return route.fulfill({
        json: {
          key: 'uploads/image/dark-logo.png',
          presignedUrl: uploadReceiver.url,
        },
      });
    });
    await page.route('**/api/upload/**/verify', (route) =>
      route.fulfill({ json: { status: 'confirmed' } })
    );
    await page.route('**/api/upload/**/record', (route) =>
      route.fulfill({ status: 201, json: {} })
    );
    await page.route('**/api/admin/branding/assets/**', (route) =>
      route.fulfill({ contentType: 'image/png', body: png })
    );
    await page.route('**/api/public/branding/assets/**', (route) => {
      publicImageReads++;
      return published.logoDarkUrl === canonical
        ? route.fulfill({ contentType: 'image/png', body: png })
        : route.fulfill({ status: 404 });
    });
    await page.goto('/admin/branding');
    await expect(page.locator('html')).toHaveCSS('--primary', brandSettings.primaryColor);
    await page
      .getByRole('button', { name: settingsText('admin.settings.edit', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/admin\/branding\/edit$/);
    const titles = page.locator('#branding-title-fa, #adminbrandingconfig-field-2');
    await expect(titles.first()).toHaveAttribute('lang', locale);
    await expect(
      page.getByRole('button', { name: brandingText('save', locale), exact: true })
    ).toBeDisabled();
    const hex = brandingText('hex', locale).replace(
      '{label}',
      brandingText('darkPrimaryColor', locale)
    );
    await page.getByRole('textbox', { name: hex, exact: true }).fill('#abcdef');
    const lightLogo = page.getByRole('region', {
      name: brandingText('lightLogo', locale),
      exact: true,
    });
    const darkLogo = page.getByRole('region', {
      name: brandingText('darkLogo', locale),
      exact: true,
    });
    const favicon = page.getByRole('region', {
      name: brandingText('browserIcon', locale),
      exact: true,
    });
    const dropZone = darkLogo.locator('[data-slot=record-file-drop]');
    const darkTrigger = dropZone.getByRole('button');
    const preview = darkLogo.getByAltText(brandingText('darkLogoPreview', locale));
    const transfer = await page.evaluateHandle(
      (bytes) => {
        const data = new DataTransfer();
        const source = new Uint8Array(bytes);
        data.items.add(new File([source], 'dark.png', { type: 'image/png' }));
        data.items.add(new File([source], 'extra.png', { type: 'image/png' }));
        return data;
      },
      [...png]
    );
    uploadReceiver.holdResponses = true;
    try {
      await lightLogo.locator('[data-slot=record-file-drop]').dispatchEvent('drop', {
        dataTransfer: transfer,
      });
      await expect(lightLogo.getByRole('alert')).toHaveText(brandingText('singleImage', locale));
      expect(uploads).toHaveLength(0);
      await transfer.evaluate((data) => data.items.remove(1));
      await darkTrigger.focus();
      await dropZone.dispatchEvent('dragover', { dataTransfer: transfer });
      await expect(dropZone).toHaveAttribute('data-dragging', 'true');
      await dropZone.dispatchEvent('drop', { dataTransfer: transfer });
      await expect(dropZone).not.toHaveAttribute('data-dragging');
      await expect.poll(() => uploadReceiver.uploads.length).toBe(1);
      await expect(darkTrigger).toBeDisabled();
      const faviconDrop = favicon.locator('[data-slot=record-file-drop]');
      await expect(faviconDrop.getByRole('button')).toBeDisabled();
      await faviconDrop.dispatchEvent('drop', { dataTransfer: transfer });
      expect(uploads).toHaveLength(1);
    } finally {
      uploadReceiver.holdResponses = false;
      uploadReceiver.release();
      await transfer.dispose();
    }
    await expect(preview).toHaveAttribute('src', /^blob:/);
    await expect(darkTrigger).toBeFocused();
    await expect(
      favicon.getByRole('button', {
        name: brandingText('uploadFavicon', locale),
        exact: true,
      })
    ).toBeEnabled();
    await expect(lightLogo.getByRole('alert')).toHaveText(brandingText('singleImage', locale));
    expect(uploadReceiver.uploads).toHaveLength(1);
    const received = uploadReceiver.uploads[0]!;
    expect(received.method).toBe('PUT');
    expect(received.headers['if-none-match']).toBe('*');
    expect(received.body).toEqual(png);
    const previousPreview = await preview.getAttribute('src');
    await darkLogo
      .getByLabel(brandingText('uploadDarkLogo', locale), { exact: true })
      .setInputFiles({ name: 'failed.png', mimeType: 'image/png', buffer: png });
    await expect(darkLogo.getByRole('alert')).toContainText('failed.png');
    await expect(darkLogo.getByRole('alert')).toContainText(brandingText('imageKept', locale));
    await expect(darkLogo.getByText('dark.png', { exact: true })).toBeVisible();
    await expect(preview).toHaveAttribute('src', previousPreview!);
    await expect(page.locator('html')).toHaveCSS('--primary', brandSettings.primaryColor);
    expect(publicImageReads).toBe(0);
    await titles.first().press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(writes).toHaveLength(0);
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(uploads).toEqual([
      {
        fileName: 'dark.png',
        contentType: 'image/png',
        fileSize: png.length,
        category: 'image',
        purpose: 'branding_logo',
      },
    ]);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      expectedVersion: 1,
      logoDarkUploadKey: 'uploads/image/dark-logo.png',
      config: { darkPrimaryColor: '#abcdef', logoDarkUrl: null },
    });
    await expect(page.getByAltText(brandingText('darkLogoPreview', locale))).toHaveAttribute(
      'src',
      canonical.replace('/public/', '/admin/')
    );
    expect(publicImageReads).toBe(0);
    await expect(page.locator('html')).toHaveCSS('--primary', brandSettings.primaryColor);
    await page.getByRole('button', { name: brandingText('activate', locale), exact: true }).click();
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(activations).toEqual([{ draftId: current.id, expectedVersion: 2 }]);
    await expect(page.locator('html')).toHaveCSS('--primary', '#abcdef');
    await expect(page.locator(`picture img[src="${canonical}"]`).first()).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath(`branding-variants-${locale}.png`),
      fullPage: true,
    });
  });
}
