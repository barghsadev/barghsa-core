import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { checkRoutePresentation } from './route-presentation';
import { t } from '@barghsa/i18n/admin-ui';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { storagePolicyFormText, storageRecoveryText } from '@barghsa/i18n/storage-policy-forms';
import { policyLimit, uploadPolicy } from '../src/test/policy-catalogue-fixtures';
import { storageSaveReviewText } from '../src/pages/storage-save-review-text';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });
const initial = {
  endpoint: 'https://objects.example.test',
  region: 'us-east-1',
  bucket: 'documents',
  accessKeyId: 'stored-key',
  hasSecretKey: true,
  forcePathStyle: true,
  privateEndpointUrl: '',
  publicEndpointUrl: '',
  version: 7,
};

const storageEditors = [
  {
    path: '/admin/storage/edit',
    back: '/admin/storage',
    field: 'storage-bucket',
    value: 'account-documents',
  },
  {
    path: '/admin/storage/cleanup',
    back: '/admin/storage',
    field: 'storage-cleanup-hours',
    value: '48',
  },
  {
    path: '/admin/upload-policies/document/new',
    back: '/admin/upload-policies/document',
    field: 'upload-policy-size',
    value: '4',
  },
  {
    path: '/admin/upload-policies/document/edit',
    back: '/admin/upload-policies/document',
    field: 'upload-policy-size',
    value: '4',
  },
] as const;

for (const locale of ['en', 'fa'] as const) {
  for (const { path, back, field, value } of storageEditors) {
    test(`${path} confirms before leaving unsaved changes (${locale})`, async ({ page }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      let writes = 0;
      const watched = (route: import('@playwright/test').Route, json: unknown) => {
        if (route.request().method() !== 'GET') writes++;
        return route.fulfill({ json });
      };
      await page.route('**/api/admin/storage/config', (route) => watched(route, initial));
      await page.route('**/api/admin/storage/multipart-cleanup-policy', (route) =>
        watched(route, { hours: 24, version: 3 })
      );
      await page.route('**/api/admin/upload-policies/access', (route) =>
        route.fulfill({ json: { canEdit: true } })
      );
      await page.route('**/api/admin/upload-policies/limits', (route) =>
        route.fulfill({ json: [policyLimit] })
      );
      await page.route('**/api/admin/upload-policies?category=document', (route) =>
        route.fulfill({ json: path.endsWith('/edit') ? [uploadPolicy] : [] })
      );
      await page.route('**/api/admin/upload-policies', (route) => watched(route, []));
      const control = page.locator(`#${field}`);
      const form = page.getByRole('form').filter({ has: control });
      const cancel = form.getByRole(field === 'upload-policy-size' ? 'button' : 'link', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });

      await page.goto(path);
      await expect(control).toBeEnabled();
      const original = await control.inputValue();
      await control.fill(value);
      await expect(cancel).toBeInViewport();
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(control).toHaveValue(value);
      await expect(page).toHaveURL(path);
      await page.locator(`main nav a[href="${back}"]`).first().click();
      await discard.click();
      await expect(page).toHaveURL(back);
      await expect(control).toHaveCount(0);

      await page.goto(path);
      await expect(control).toHaveValue(original);
      await cancel.click();
      await expect(page).toHaveURL(back);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`multipart cleanup history restores a reviewed age (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const text = (key: string) => storageRecoveryText(key, locale, 'cleanup')!;
    const source = {
      id: '0199f2eb-de42-78d9-8ba7-1afedd591be1',
      version: 2,
      config: { hours: 48 },
    };
    const draft = {
      id: '0199f2eb-de42-78d9-8ba7-1afedd591be2',
      sourceId: source.id,
      sourceVersion: source.version,
      baseVersion: 3,
      config: source.config,
    };
    const path = '**/api/admin/storage/multipart-cleanup-policy';
    let active = { hours: 24, version: 3 };
    let pending = false;
    await page.route('**/api/admin/storage/config', (route) => route.fulfill({ json: initial }));
    await page.route(path, (route) => route.fulfill({ json: active }));
    await page.route(`${path}/rollback-history`, (route) =>
      route.fulfill({
        json: {
          baseVersion: active.version,
          items: [source],
          nextBeforeVersion: null,
          draft: pending && active.version === draft.baseVersion ? draft : null,
        },
      })
    );
    await page.route(`${path}/rollback-draft`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ sourceId: source.id, expectedVersion: 3 });
      pending = true;
      return route.fulfill({ status: 201, json: draft });
    });
    await page.route(`${path}/rollback-activate`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ draftId: draft.id, expectedVersion: 3 });
      active = { ...source.config, version: 4 };
      return route.fulfill({
        json: { draftId: draft.id, config: source.config, version: active.version },
      });
    });
    await page.goto('/admin/storage/cleanup');
    const hours = page.getByLabel(t('admin.storage.cleanupHours', locale), { exact: true });
    await expect(hours).toHaveValue('24');
    await page.getByRole('button', { name: text('recoveryTitle') }).click();
    const recovery = page.getByRole('region', { name: text('recoveryTitle') });
    await recovery
      .getByRole('button', { name: new RegExp(text('recoveryStage').split('{version}')[0]!) })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(/48|۴۸/);
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(hours).toHaveValue('24');
    await recovery.getByRole('button', { name: text('recoveryActivate') }).click();
    await expect(dialog).toContainText(/48|۴۸/);
    await dialog.locator('button[type=submit]').click();
    await page.getByRole('button', { name: storagePolicyFormText('reset', locale) }).click();
    await expect(hours).toHaveValue('48');
  });

  test(`storage recovery separates draft review from activation (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const text = (key: string) => storageRecoveryText(key, locale)!;
    const { accessKeyId, hasSecretKey, version, ...settings } = initial;
    const source = {
      id: '0199f2eb-de42-78d9-8ba7-1afedd591be1',
      version: 6,
      config: { ...settings, forcePathStyle: false },
    };
    const draft = {
      id: '0199f2eb-de42-78d9-8ba7-1afedd591be2',
      sourceId: source.id,
      sourceVersion: source.version,
      baseVersion: version,
      config: source.config,
    };
    const path = '**/api/admin/storage/config';
    let active = initial;
    let staged = false;
    await page.route(path, (route) => route.fulfill({ json: active }));
    await page.route('**/api/admin/storage/multipart-cleanup-policy', (route) =>
      route.fulfill({ json: { hours: 24, version: 3 } })
    );
    await page.route(path + '/rollback-history', (route) =>
      route.fulfill({
        json: {
          baseVersion: active.version,
          items: [source],
          nextBeforeVersion: null,
          draft: staged && active.version === version ? draft : null,
        },
      })
    );
    await page.route(path + '/rollback-draft', (route) => {
      expect(route.request().postDataJSON()).toEqual({
        sourceId: source.id,
        expectedVersion: version,
      });
      staged = true;
      return route.fulfill({ status: 201, json: draft });
    });
    await page.route(path + '/rollback-activate', (route) => {
      expect(route.request().postDataJSON()).toEqual({
        draftId: draft.id,
        expectedVersion: version,
      });
      active = { ...source.config, accessKeyId, hasSecretKey, version: version + 1 };
      return route.fulfill({
        json: { draftId: draft.id, config: source.config, version: active.version },
      });
    });
    await page.goto('/admin/storage/edit');
    const pathStyle = page.locator('#storage-path-style');
    await expect(pathStyle).toBeChecked();
    await page.getByRole('button', { name: text('recoveryTitle'), exact: true }).click();
    const recovery = page.getByRole('region', { name: text('recoveryTitle') });
    await recovery
      .getByRole('button', { name: new RegExp(text('recoveryStage').split('{version}')[0]!) })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).not.toContainText(accessKeyId);
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(pathStyle).toBeChecked();
    await recovery.getByRole('button', { name: text('recoveryActivate') }).click();
    await dialog.locator('button[type=submit]').click();
    await page
      .getByRole('button', { name: storagePolicyFormText('reset', locale), exact: true })
      .click();
    await expect(pathStyle).not.toBeChecked();
    await expect(page.locator('#storage-accessKeyId')).toHaveValue(accessKeyId);
    await expect(page.locator('#storage-secret')).toHaveValue('');
  });
}
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`storage and policy forms retain owned feedback (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const storage = (key: string) => t(`admin.storage.${key}`, locale),
        policy = (key: string) => t(`admin.uploadPolicies.${key}`, locale);
      let config = { ...initial },
        cleanup = { hours: 24, version: 3 },
        savedPolicy = { ...uploadPolicy, maxSizeBytes: 512 };
      const storageWrites: unknown[] = [],
        cleanupWrites: unknown[] = [],
        policyWrites: unknown[] = [];
      await page.route('**/api/admin/storage/config', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: config });
        const body = route.request().postDataJSON();
        storageWrites.push(body);
        if (storageWrites.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['bucket'],
                message: 'private-server-value',
              },
            },
          });
        const { secretAccessKey, ...publicFields } = body;
        config = {
          ...config,
          ...publicFields,
          hasSecretKey:
            secretAccessKey === undefined ? config.hasSecretKey : secretAccessKey !== '',
          version: config.version + 1,
        };
        return route.fulfill({ json: config });
      });
      await page.route('**/api/admin/storage/multipart-cleanup-policy', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: cleanup });
        const body = route.request().postDataJSON();
        cleanupWrites.push(body);
        if (cleanupWrites.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['hours'],
                message: 'private-server-value',
              },
            },
          });
        cleanup = { ...body, version: cleanup.version + 1 };
        return route.fulfill({ json: cleanup });
      });
      const confirm = () =>
        page
          .getByRole('dialog')
          .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
          .click();
      await page.goto('/admin/storage/edit', { waitUntil: 'domcontentloaded' });
      const bucket = page.locator('#storage-bucket'),
        secret = page.locator('#storage-secret');
      await expect(secret).toBeVisible();
      await expect(secret).toHaveAccessibleDescription(storage('secretStored'));
      await expect(page.locator('#storage-endpoint')).toHaveAccessibleDescription(
        /objects\.example\.com/
      );
      await checkRoutePresentation(page, info, locale);
      for (const id of ['storage-bucket', 'storage-region'])
        await expect(page.locator(`#${id}`)).toHaveAttribute('aria-required', 'true');
      await expect(page.locator('#storage-endpoint')).not.toHaveAttribute('aria-required', 'true');
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
        for (const id of ['storage-path-style', 'storage-clear-secret']) {
          const label = page.locator(`label[for="${id}"]`);
          await expect(label).toBeVisible();
          const { height, width } = (await label.boundingBox())!;
          expect(height).toBeGreaterThanOrEqual(44);
          expect(width).toBeGreaterThanOrEqual(44);
        }
      }
      await secret.fill('retained-secret');
      const remove = page.getByRole('checkbox', {
        name: storagePolicyFormText('removeCredentials', locale),
        exact: true,
      });
      const accessKey = page.locator('#storage-accessKeyId');
      await remove.check();
      await expect(remove).toHaveAccessibleDescription(
        storagePolicyFormText('clearingSecret', locale)
      );
      await expect(accessKey).toBeDisabled();
      await expect(secret).toBeDisabled();
      await expect(accessKey).toBeHidden();
      await expect(secret).toBeHidden();
      await page.getByRole('button', { name: storage('save'), exact: true }).click();
      const removeReview = page.getByRole('dialog');
      await expect(removeReview.getByTestId('storage-settings-review')).toContainText(
        storagePolicyFormText('credentialMissing', locale)
      );
      await expect(removeReview).not.toContainText('retained-secret');
      await expect(removeReview).not.toContainText(config.accessKeyId);
      expect(storageWrites).toHaveLength(0);
      await removeReview
        .getByRole('button', { name: confirmationText('cancel', locale), exact: true })
        .click();
      await remove.uncheck();
      await expect(accessKey).toBeEnabled();
      await expect(secret).toHaveValue('retained-secret');
      await bucket.fill(' ');
      await page.getByRole('button', { name: storage('save'), exact: true }).click();
      await expect(bucket).toBeFocused();
      expect(storageWrites).toHaveLength(0);
      await bucket.fill('  new-documents  ');
      await expect(secret).toHaveAccessibleDescription(storage('secretReentry'));
      await expect(bucket).toHaveAccessibleDescription(/customer-documents/);
      await page.getByRole('button', { name: storage('save'), exact: true }).click();
      const summary = page.getByTestId('storage-settings-review');
      const number = new Intl.NumberFormat(locale);
      const changeValues = (label: string) =>
        summary.getByText(label, { exact: true }).locator('..').locator('dd bdi');
      await expect(summary).toContainText(
        storage('savedVersion').replace('{version}', number.format(initial.version))
      );
      await expect(changeValues(storage('bucket'))).toHaveText(['documents', 'new-documents']);
      await expect(changeValues(storagePolicyFormText('credentials', locale))).toHaveText([
        storagePolicyFormText('credentialConfigured', locale),
        storageSaveReviewText[locale].credentialsUpdated,
      ]);
      await expect(summary).not.toContainText(storage('region'));
      for (const value of [config.accessKeyId, 'retained-secret'])
        await expect(page.getByRole('dialog')).not.toContainText(value);
      expect(storageWrites).toHaveLength(0);
      expect(
        (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations
      ).toEqual([]);
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(bucket).toBeFocused();
      await expect(secret).toHaveValue('retained-secret');
      await expect(page.locator('main')).not.toContainText('private-server-value');
      await expect(bucket).toHaveAccessibleDescription(
        `${storagePolicyFormText('bucket', locale)} ${storagePolicyFormText('example', locale)} customer-documents`
      );
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      if (locale === 'fa' && dark)
        await page
          .getByRole('form', { name: storage('title'), exact: true })
          .screenshot({ path: `/tmp/barghsa-storage-form-fa-dark-${info.project.name}.png` });
      await page.getByRole('button', { name: storage('save'), exact: true }).click();
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(secret).toHaveValue('');
      expect(storageWrites).toHaveLength(2);
      expect(storageWrites[1]).toEqual(storageWrites[0]);
      await remove.check();
      await page.getByRole('button', { name: storage('save'), exact: true }).click();
      await expect(summary).toContainText(storagePolicyFormText('credentialMissing', locale));
      expect(storageWrites).toHaveLength(2);
      await confirm();
      await expect(remove).toHaveCount(0);
      await expect(accessKey).toHaveValue('');
      expect(storageWrites).toHaveLength(3);
      expect(storageWrites[2]).toMatchObject({
        accessKeyId: '',
        secretAccessKey: '',
        bucket: 'new-documents',
        version: initial.version + 1,
      });
      await secret.fill('unsaved-companion');
      await page.getByRole('link', { name: storage('cleanupTitle'), exact: true }).click();
      await page
        .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await expect(secret).toHaveCount(0);
      const hours = page.locator('#storage-cleanup-hours');
      await expect(hours).toHaveAttribute('aria-required', 'true');
      await hours.fill('1.5');
      await page.getByRole('button', { name: storage('cleanupSave'), exact: true }).click();
      await expect(hours).toBeFocused();
      expect(cleanupWrites).toHaveLength(0);
      await hours.fill(locale === 'fa' ? '۴۸' : '48');
      await page.getByRole('button', { name: storage('cleanupSave'), exact: true }).click();
      await expect(summary).toContainText(
        storage('savedVersion').replace('{version}', number.format(3))
      );
      await expect(changeValues(storage('cleanupHours'))).toHaveText([
        number.format(24),
        number.format(48),
      ]);
      expect(cleanupWrites).toHaveLength(0);
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(hours).toBeFocused();
      await expect(secret).toHaveCount(0);
      await page.getByRole('button', { name: storage('cleanupSave'), exact: true }).click();
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(cleanupWrites).toEqual([
        { hours: 48, version: 3 },
        { hours: 48, version: 3 },
      ]);
      await page
        .getByRole('form', { name: storage('cleanupTitle'), exact: true })
        .getByRole('link', { name: confirmationText('cancel', locale), exact: true })
        .click();
      await expect(page).toHaveURL('/admin/storage');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(secret).toHaveCount(0);
      await page.route('**/api/admin/upload-policies/access', (route) =>
        route.fulfill({ json: { canEdit: true } })
      );
      await page.route('**/api/admin/upload-policies/limits', (route) =>
        route.fulfill({ json: [policyLimit] })
      );
      await page.route('**/api/admin/upload-policies?category=document', (route) =>
        route.fulfill({ json: [savedPolicy] })
      );
      await page.route(
        `**/api/admin/upload-policies/document/versions/${savedPolicy.id}`,
        (route) => route.fulfill({ json: savedPolicy })
      );
      await page.route('**/api/admin/upload-policies', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: [savedPolicy] });
        const body = route.request().postDataJSON();
        policyWrites.push(body);
        if (policyWrites.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['maxSizeBytes'],
                message: 'private-server-value',
              },
            },
          });
        savedPolicy = { ...savedPolicy, ...body };
        return route.fulfill({ status: 201, json: savedPolicy });
      });
      await page.goto('/admin/upload-policies');
      await page
        .getByRole('link', {
          name: `${policy('edit')} ${policy('category.document')}`,
          exact: true,
        })
        .click();
      const size = page.locator('#upload-policy-size'),
        unit = page.locator('#upload-policy-size-unit'),
        pdf = page.getByLabel('.pdf', { exact: true });
      await expect(size).toHaveValue('512');
      await expect(unit).toHaveValue('bytes');
      await unit.selectOption('mib');
      await expect(size).toHaveValue('0.00048828125');
      await pdf.uncheck();
      await page.getByRole('button', { name: policy('review'), exact: true }).click();
      await expect(pdf).toBeFocused();
      expect(policyWrites).toHaveLength(0);
      await pdf.check();
      await size.fill('0.0000001');
      await page.getByRole('button', { name: policy('review'), exact: true }).click();
      await expect(size).toBeFocused();
      await expect(pdf).toBeChecked();
      await size.fill('1');
      await page.getByRole('button', { name: policy('review'), exact: true }).click();
      await confirm();
      await expect(size).toBeFocused();
      await expect(pdf).toBeChecked();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('main')).not.toContainText('private-server-value');
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      if (locale === 'fa' && dark)
        await page
          .getByRole('form')
          .screenshot({ path: `/tmp/barghsa-upload-policy-form-fa-dark-${info.project.name}.png` });
      await page.getByRole('button', { name: policy('review'), exact: true }).click();
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page).toHaveURL(`/admin/upload-policies/document/versions/${savedPolicy.id}`);
      await expect(
        page.getByRole('main').getByText(locale === 'fa' ? 'وضعیت' : 'Status', { exact: true })
      ).toBeVisible();
      expect(policyWrites).toEqual([
        { category: 'document', allowedExtensions: ['.pdf'], maxSizeBytes: 1048576 },
        { category: 'document', allowedExtensions: ['.pdf'], maxSizeBytes: 1048576 },
      ]);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
    });
  }
for (const locale of ['en', 'fa'] as const)
  test(`storage and policy unverified writes require reset (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const storage = (key: string) => t(`admin.storage.${key}`, locale),
      policy = (key: string) => t(`admin.uploadPolicies.${key}`, locale);
    let writes = 0;
    await page.route('**/api/admin/storage/config', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: initial });
      writes++;
      return route.fulfill({ json: { version: 8 } });
    });
    await page.route('**/api/admin/storage/multipart-cleanup-policy', (route) =>
      route.fulfill({ json: { hours: 24, version: 3 } })
    );
    const confirm = () =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
        .click();
    await page.goto('/admin/storage/edit');
    await page.locator('#storage-secret').fill('retained-secret');
    await page.getByRole('button', { name: storage('save'), exact: true }).click();
    await confirm();
    await expect(
      page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
    ).toBeDisabled();
    expect(writes).toBe(1);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: storage('refresh'), exact: true })
      .click();
    await page
      .getByRole('button', { name: storagePolicyFormText('reset', locale), exact: true })
      .click();
    await expect(page.locator('#storage-secret')).toHaveValue('');
    await expect(page.getByRole('button', { name: storage('save'), exact: true })).toBeEnabled();
    await page.route('**/api/admin/upload-policies/access', (route) =>
      route.fulfill({ json: { canEdit: true } })
    );
    await page.route('**/api/admin/upload-policies/limits', (route) =>
      route.fulfill({ json: [policyLimit] })
    );
    await page.route('**/api/admin/upload-policies?category=document', (route) =>
      route.fulfill({ json: [uploadPolicy] })
    );
    await page.route('**/api/admin/upload-policies', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [uploadPolicy] });
      writes++;
      return route.fulfill({ status: 201, json: { id: uploadPolicy.id } });
    });
    await page.goto('/admin/upload-policies');
    await page
      .getByRole('link', {
        name: `${policy('edit')} ${policy('category.document')}`,
        exact: true,
      })
      .click();
    await page.locator('#upload-policy-size').fill('1');
    await page.getByRole('button', { name: policy('review'), exact: true }).click();
    await confirm();
    await expect(
      page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
    ).toBeDisabled();
    expect(writes).toBe(2);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: t('admin.jobs.refresh', locale), exact: true })
      .click();
    await expect(page.locator('#upload-policy-size')).toHaveValue('1');
    await page
      .getByRole('button', { name: storagePolicyFormText('reset', locale), exact: true })
      .click();
    await expect(page.locator('#upload-policy-size')).toHaveValue('2');
    await expect(page.getByRole('button', { name: policy('review'), exact: true })).toBeEnabled();
  });
