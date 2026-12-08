import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { mockOppositeNumerals } from './number-preference-fixture';
import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import { pasteText } from './paste-text-fixture';
test.use({ viewport: { width: 390, height: 844 } });
async function mockUnknownApi(page: Page, locale: string) {
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (route) =>
    new URL(route.request().url()).pathname === '/api/auth/user'
      ? route.fulfill({
          json: {
            userId: 'admin',
            isStaff: true,
            operatingContext: 'staff',
            canSwitchContext: false,
            requiresTosAcceptance: false,
          },
        })
      : route.fulfill({ status: 404, json: {} })
  );
}
for (const locale of ['en', 'fa'])
  test(`Knowledge-base form retries captured input after password verification (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    let failed = true,
      verified = false,
      denied = false;
    const attempts: unknown[] = [];
    await mockUnknownApi(page, locale);
    await mockOppositeNumerals(page, locale);
    await page.route('**/api/admin/knowledge-bases', (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill(
          denied ? { status: 403, json: {} } : failed ? { status: 503, json: {} } : { json: [] }
        );
      attempts.push(route.request().postDataJSON());
      if (!verified)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      denied = true;
      return route.fulfill({ status: 201, json: {} });
    });
    await page.route('**/api/auth/step-up', (route) => {
      verified = route.request().postDataJSON().password === 'correct';
      return route.fulfill({ status: verified ? 200 : 401, json: {} });
    });
    await page.goto('/admin/knowledge-bases');
    await expect(page.getByRole('alert')).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true }).click();
    await page
      .getByRole('link', { name: fa ? 'افزودن پایگاه دانش' : 'Add knowledge base', exact: true })
      .click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill('Local draft');
    const audience = page.getByLabel(fa ? 'مخاطب پایگاه دانش' : 'Knowledge-base audience');
    await expect(audience).toHaveValue('admin');
    await audience.selectOption('public');
    await page
      .getByRole('radio', {
        name: knowledgePolicyFormText('sourceWebChoice', fa ? 'fa' : 'en'),
        exact: true,
      })
      .check();
    await page
      .getByRole('button', {
        name: knowledgePolicyFormText('editPastedList', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    const bulkAddresses = page.locator('textarea#kb-source-url');
    const individual = page.getByRole('button', {
      name: knowledgePolicyFormText('editIndividualItems', fa ? 'fa' : 'en'),
      exact: true,
    });
    await bulkAddresses.fill('https://example.org/guide\nhttp://example.org/faq');
    const firstIssue = page.locator('#kb-source-url-line-error');
    await expect(bulkAddresses).toBeFocused();
    await expect(firstIssue).toHaveText(
      knowledgePolicyFormText('listInvalidWebLine', fa ? 'fa' : 'en').replace(
        '{number}',
        fa ? '2' : '۲'
      )
    );
    await expect(bulkAddresses).toHaveAttribute('aria-invalid', 'true');
    await bulkAddresses.fill('https://example.org/guide');
    await expect(firstIssue).toHaveCount(0);
    await individual.click();
    const firstAddress = page.getByLabel(
      knowledgePolicyFormText('sourceWebAddresses', fa ? 'fa' : 'en'),
      { exact: true }
    );
    await firstAddress.fill('https://example.org/guide');
    const addresses = Array.from(
      { length: 20 },
      (_, index) => `https://example.org/faq/${index + 1}`
    );
    expect(await pasteText(firstAddress, addresses.join('\n'))).toBe(true);
    await expect(bulkAddresses).toBeFocused();
    await expect(bulkAddresses).toHaveValue(['https://example.org/guide', ...addresses].join('\n'));
    const field = bulkAddresses.locator('..');
    const help = knowledgePolicyFormText('listRemoveExcess', fa ? 'fa' : 'en').replace(
      '{count}',
      fa ? '1' : '۱'
    );
    await expect(field.getByRole('alert')).toHaveText(help);
    await expect(field.getByText(fa ? '21 / 20' : '۲۱ / ۲۰', { exact: true })).toBeVisible();
    await expect(bulkAddresses).toHaveAttribute('aria-invalid', 'true');
    await expect(bulkAddresses).toHaveAccessibleDescription(new RegExp(help));
    await expect(individual).toBeDisabled();
    await bulkAddresses.fill(addresses.join('\n'));
    await expect(individual).toBeEnabled();
    await expect(field.getByRole('alert')).toHaveCount(0);
    await expect(bulkAddresses).not.toHaveAttribute('aria-invalid', 'true');
    await bulkAddresses.fill('https://example.org/guide\nhttps://example.org/faq');
    await individual.click();
    await expect(firstAddress).toBeFocused();
    await expect(page.locator('#kb-source-url-2')).toHaveValue('https://example.org/faq');
    await page
      .getByRole('button', { name: fa ? 'افزودن نشانی' : 'Add address', exact: true })
      .click();
    const extraAddress = page.locator('#kb-source-url-3');
    await expect(extraAddress).toBeFocused();
    await extraAddress.locator('..').getByRole('button').click();
    await page.locator('#kb-indexing > summary').press('Enter');
    await page.locator('#kb-chunk-size').fill('600');
    await page.locator('#kb-chunk-overlap').fill('60');
    await page.getByLabel(fa ? 'مدل بردارسازی' : 'Embedding model').fill('embed-1536');
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await expect(dialog).toContainText(fa ? 'بخش‌های این پایگاه دانش' : 'passages from this base');
    await confirm.click();
    await dialog.locator('input[type="password"]').fill('wrong');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.locator('input[type="password"]').fill('correct');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toEqual(
      Array(2).fill({
        title: 'Local draft',
        description: '',
        audience: 'public',
        sourceType: 'url',
        sourceConfig: { urls: ['https://example.org/guide', 'https://example.org/faq'] },
        chunkingStrategy: { size: 600, overlap: 60 },
        vectorEmbeddingModel: 'embed-1536',
      })
    );
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'اجازه مدیریت' : 'permission to manage'
    );
    await expect(page.locator('input')).toHaveCount(0);
  });
for (const locale of ['en', 'fa'])
  test(`KB and group test queries show ranked passages (${locale})`, async ({ page, baseURL }) => {
    const fa = locale === 'fa';
    const kb = {
      id: '01900000-0000-7000-8000-000000000001',
      title: 'Operations',
      description: '',
      documentCount: 0,
      contentState: 'ready',
      isEnabled: true,
    };
    const group = {
      id: '01900000-0000-7000-8000-000000000002',
      title: 'Staff knowledge',
      description: '',
      memberCount: 1,
    };
    const queries: unknown[] = [];
    await page
      .context()
      .addCookies([{ name: 'barghsa_csrf', value: 'kb-query-fixture', url: baseURL! }]);
    await mockUnknownApi(page, locale);
    await mockOppositeNumerals(page, locale);
    await page.route('**/api/admin/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/query')) {
        queries.push({
          path,
          body: route.request().postDataJSON(),
          csrf: route.request().headers()['x-csrf-token'],
        });
        return route.fulfill({
          json: [
            {
              id: 'chunk-1',
              kbId: kb.id,
              excerpt: 'Meter charge guidance',
              score: 0.9,
              metadata: { fileName: 'Guide.txt' },
            },
          ],
        });
      }
      if (path.endsWith('/knowledge-bases')) return route.fulfill({ json: [kb] });
      if (path.endsWith('/kb-groups')) return route.fulfill({ json: [group] });
      if (path.endsWith(kb.id))
        return route.fulfill({ json: { ...kb, documents: [], groups: [] } });
      if (path.endsWith(group.id)) return route.fulfill({ json: { ...group, members: [kb] } });
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/admin/knowledge-bases');
    await page.getByRole('link', { name: `${fa ? 'باز کردن' : 'Open'} Operations` }).click();
    await page
      .getByRole('link', { name: fa ? 'پردازش و جست‌وجو' : 'Indexing and search', exact: true })
      .click();
    await page
      .getByRole('button', { name: fa ? 'پردازش دوباره' : 'Reprocess', exact: true })
      .click();
    const indexReview = page.getByRole('dialog');
    await expect(indexReview).toContainText(kb.title);
    await expect(indexReview).toContainText(
      knowledgePolicyFormText('indexStatus', fa ? 'fa' : 'en')
    );
    await indexReview.getByRole('button', { name: fa ? 'انصراف' : 'Cancel', exact: true }).click();
    await expect(indexReview).toHaveCount(0);
    const query = page.getByRole('searchbox', {
      name: fa ? 'آزمایش جستجو' : 'Test search',
      exact: true,
    });
    await query.fill('meter charge');
    await page.getByRole('button', { name: fa ? 'جستجو' : 'Search', exact: true }).click();
    await expect(page.getByText('Meter charge guidance')).toBeVisible();
    await expect(page.getByText('Guide.txt', { exact: false })).toBeVisible();
    const search = page.getByRole('region', { name: fa ? 'آزمایش جستجو' : 'Test search' });
    await expect(search.getByRole('listitem')).toHaveCount(1);
    await page.goto('/admin/knowledge-bases?kind=kb-groups');
    await page.getByRole('link', { name: `${fa ? 'باز کردن' : 'Open'} Staff knowledge` }).click();
    await query.fill('meter charge');
    await page.getByRole('button', { name: fa ? 'جستجو' : 'Search', exact: true }).click();
    await expect(page.getByText('Meter charge guidance')).toBeVisible();
    expect(queries).toEqual([
      {
        path: `/api/admin/knowledge-bases/${kb.id}/query`,
        body: { query: 'meter charge', limit: 5 },
        csrf: 'kb-query-fixture',
      },
      {
        path: `/api/admin/kb-groups/${group.id}/query`,
        body: { query: 'meter charge', limit: 5 },
        csrf: 'kb-query-fixture',
      },
    ]);
  });

for (const locale of ['en', 'fa'])
  test(`knowledge-base groups and document status (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    const kb = {
      id: '01900000-0000-7000-8000-000000000001',
      title: 'Operations',
      description: 'Meter reading guidance',
      documentCount: 1,
      audience: 'public',
    };
    const group = {
      id: '01900000-0000-7000-8000-000000000002',
      title: 'Staff knowledge',
      description: 'Support team',
      memberCount: 0,
    };
    let linked = false;
    let attached = true;
    await mockUnknownApi(page, locale);
    await mockOppositeNumerals(page, locale);
    await page.route('**/api/admin/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/members') && route.request().method() === 'POST') {
        expect(route.request().postDataJSON()).toEqual({ kbId: kb.id });
        linked = true;
        return route.fulfill({ status: 204 });
      }
      if (path.includes('/members/') && route.request().method() === 'DELETE') {
        linked = false;
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith('/documents/available'))
        return route.fulfill({
          json: [{ storageKey: 'uploads/document/guide.pdf', fileName: 'Guide.pdf' }],
        });
      if (path.endsWith('/documents') && route.request().method() === 'POST') {
        expect(route.request().postDataJSON()).toEqual({
          storageKey: 'uploads/document/guide.pdf',
        });
        attached = true;
        return route.fulfill({
          status: 200,
          json: {
            id: '01900000-0000-7000-8000-000000000009',
            kbId: kb.id,
            storageKey: 'uploads/document/guide.pdf',
            fileName: 'Guide.pdf',
            processingStatus: 'pending',
          },
        });
      }
      if (
        path.endsWith('/documents/01900000-0000-7000-8000-000000000009') &&
        route.request().method() === 'DELETE'
      ) {
        attached = false;
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith('/knowledge-bases')) return route.fulfill({ json: [kb] });
      if (path.endsWith('/kb-groups'))
        return route.fulfill({ json: [{ ...group, memberCount: linked ? 1 : 0 }] });
      if (path.endsWith(kb.id))
        return route.fulfill({
          json: {
            ...kb,
            documents: attached
              ? [
                  {
                    id: '01900000-0000-7000-8000-000000000009',
                    storageKey: 'uploads/document/guide.pdf',
                    fileName: 'Guide.pdf',
                    processingStatus: 'pending',
                  },
                ]
              : [],
            groups: [],
          },
        });
      if (path.endsWith(group.id))
        return route.fulfill({ json: { ...group, members: linked ? [kb] : [] } });
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/admin/knowledge-bases');
    await expect(page.locator('main')).toContainText(fa ? '1' : '۱');
    await page
      .getByRole('link', { name: `${fa ? 'باز کردن' : 'Open'} Operations`, exact: true })
      .click();
    await page.getByRole('link', { name: fa ? 'اسناد' : 'Documents', exact: true }).click();
    await expect(page.getByText('Guide.pdf', { exact: true })).toBeVisible();
    await expect(
      page.getByText(fa ? 'در انتظار پردازش' : 'Awaiting processing', { exact: true })
    ).toBeVisible();
    await page
      .getByRole('button', {
        name: `${fa ? 'حذف پیوند سند' : 'Detach document'} Guide.pdf`,
        exact: true,
      })
      .click();
    await approveRiskConfirmation(page, fa ? 'fa' : 'en', 'destructive');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page
      .getByRole('link', {
        name: knowledgePolicyFormText('addDocument', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'بخش‌های این پایگاه دانش' : 'passages from this base'
    );
    await page.getByLabel(fa ? 'انتخاب سند' : 'Choose a document', { exact: true }).click();
    await page.getByRole('option', { name: 'Guide.pdf', exact: true }).click();
    await page
      .getByRole('button', { name: fa ? 'پیوست سند' : 'Attach document', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toContainText(
      fa ? 'بخش‌های این پایگاه دانش' : 'passages from this base'
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page
      .getByRole('link', {
        name: knowledgePolicyFormText('backToDocuments', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await expect(page.getByText('Guide.pdf', { exact: true })).toBeVisible();
    await page.goto('/admin/knowledge-bases?kind=kb-groups');
    await page
      .getByRole('link', { name: `${fa ? 'باز کردن' : 'Open'} Staff knowledge`, exact: true })
      .click();
    await page
      .getByLabel(fa ? 'انتخاب پایگاه دانش' : 'Choose a knowledge base', { exact: true })
      .fill(kb.title);
    await page.getByRole('option', { name: kb.title, exact: true }).click();
    await page
      .getByRole('button', { name: fa ? 'افزودن به گروه' : 'Add to group', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const remove = page.getByRole('button', {
      name: `${fa ? 'حذف از گروه' : 'Remove from group'} Operations`,
      exact: true,
    });
    await expect(remove).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: `/tmp/kb-groups-${locale}.png`, fullPage: true });
    await remove.click();
    await approveRiskConfirmation(page, fa ? 'fa' : 'en', 'destructive');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(remove).toHaveCount(0);
  });

for (const locale of ['en', 'fa']) {
  for (const failure of ['verify', 'record']) {
    test(`KB upload verifies bytes, preserves recovery and requires attachment step-up (${locale}, ${failure})`, async ({
      page,
      baseURL,
    }) => {
      const fa = locale === 'fa',
        key = 'uploads/document/new-guide.pdf';
      await page
        .context()
        .addCookies([{ name: 'barghsa_csrf', value: 'kb-fixture', url: baseURL! }]);
      const kb = {
        id: '01900000-0000-7000-8000-000000000001',
        title: 'Operations',
        description: '',
        documentCount: 0,
      };
      let broken = true,
        attached = false,
        verified = false,
        puts = 0,
        attachments = 0;
      await mockUnknownApi(page, locale);
      await mockOppositeNumerals(page, locale);
      await page.route('**/api/admin/knowledge-bases', (route) => route.fulfill({ json: [kb] }));
      await page.route(`**/api/admin/knowledge-bases/${kb.id}`, (route) =>
        route.fulfill({
          json: {
            ...kb,
            groups: [],
            documents: attached
              ? [
                  {
                    id: '01900000-0000-7000-8000-000000000009',
                    storageKey: key,
                    fileName: 'new-guide.pdf',
                    processingStatus: 'pending',
                  },
                ]
              : [],
          },
        })
      );
      await page.route('**/api/admin/knowledge-bases/documents/available**', (route) =>
        route.fulfill({ json: [] })
      );
      await page.route(`**/api/admin/knowledge-bases/${kb.id}/documents`, (route) => {
        expect(route.request().postDataJSON()).toEqual({ storageKey: key });
        attachments++;
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        attached = true;
        return route.fulfill({
          status: 200,
          json: {
            id: '01900000-0000-7000-8000-000000000009',
            kbId: kb.id,
            storageKey: key,
            fileName: 'new-guide.pdf',
            processingStatus: 'pending',
          },
        });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = route.request().postDataJSON().password === 'correct';
        return route.fulfill({ status: verified ? 200 : 401, json: {} });
      });
      await page.route('**/api/upload/**', (route) => {
        expect(route.request().headers()['x-csrf-token']).toBe('kb-fixture');
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/presigned-url')) {
          expect(route.request().postDataJSON()).toMatchObject({
            fileName: 'new-guide.pdf',
            contentType: 'application/pdf',
            category: 'document',
            metadata: { recordType: 'document' },
          });
          return route.fulfill({
            json: { key, presignedUrl: 'https://storage.example.test/kb-document' },
          });
        }
        if (path.endsWith('/verify'))
          return route.fulfill({
            json: {
              key,
              status: broken && failure === 'verify' ? 'type_mismatch' : 'confirmed',
              exists: true,
            },
          });
        expect(path.endsWith('/record')).toBe(true);
        expect(route.request().postDataJSON()).toMatchObject({ purpose: 'knowledge_base' });
        expect(route.request().postDataJSON()).not.toHaveProperty('profileId');
        return route.fulfill({
          json: { key: broken && failure === 'record' ? 'wrong-key' : key, status: 'recorded' },
        });
      });
      await page.route('https://storage.example.test/kb-document', (route) => {
        puts++;
        expect(route.request().method()).toBe('PUT');
        expect(route.request().headers()['x-csrf-token']).toBeUndefined();
        return route.fulfill({ status: 200 });
      });
      await page.goto('/admin/knowledge-bases');
      await page
        .getByRole('link', { name: `${fa ? 'باز کردن' : 'Open'} Operations`, exact: true })
        .click();
      await page.getByRole('link', { name: fa ? 'اسناد' : 'Documents', exact: true }).click();
      await page
        .getByRole('link', {
          name: knowledgePolicyFormText('addDocument', fa ? 'fa' : 'en'),
          exact: true,
        })
        .click();
      await page
        .getByRole('tab', { name: knowledgePolicyFormText('newUploadShort', fa ? 'fa' : 'en') })
        .click();
      const fileInput = page.getByLabel(knowledgePolicyFormText('chooseFile', fa ? 'fa' : 'en'), {
        exact: true,
      });
      await fileInput.setInputFiles({
        name: 'new-guide.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-test'),
      });
      await page
        .getByRole('button', { name: fa ? 'بارگذاری سند' : 'Upload document', exact: true })
        .click();
      await expect(page.getByRole('alert')).toContainText(
        fa ? 'بارگذاری یا تأیید' : 'Upload or save'
      );
      expect(attachments).toBe(0);
      await expect(
        page.getByLabel(knowledgePolicyFormText('changeFile', fa ? 'fa' : 'en'), { exact: true })
      ).not.toBeEmpty();
      broken = false;
      await page
        .getByRole('button', { name: fa ? 'بارگذاری سند' : 'Upload document', exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: fa ? 'انصراف' : 'Cancel', exact: true }).click();
      await page
        .getByRole('button', {
          name: fa ? 'پیوست سند بارگذاری‌شده' : 'Attach uploaded document',
          exact: true,
        })
        .click();
      expect(puts).toBe(2);
      const confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
      await confirm.click();
      await dialog.locator('input[type="password"]').fill('correct');
      await confirm.click();
      await expect(dialog).toHaveCount(0);
      await page
        .getByRole('link', {
          name: knowledgePolicyFormText('backToDocuments', fa ? 'fa' : 'en'),
          exact: true,
        })
        .click();
      await expect(page.getByText('new-guide.pdf', { exact: true })).toBeVisible();
      expect(attachments).toBe(2);
      expect(puts).toBe(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    });
  }
}
