import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import { test, expect } from './upload-fixture';
import { en, fa } from '../../../packages/i18n/src/documents';
import { t as appText } from '@barghsa/i18n/app';
import { readFileSync } from 'node:fs';

const PROFILE = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
for (const locale of ['en', 'fa'] as const) {
  const words = locale === 'fa' ? fa : en;
  const confirm = locale === 'fa' ? 'تأیید' : 'Confirm';
  test(`${locale}: staff review keeps the same revision through password verification`, async ({
    page,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem('barghsa.locale', language),
      locale
    );
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/upload/policy/*', (route) =>
      route.fulfill({
        json: documentUploadPolicy(new URL(route.request().url()).pathname.split('/').at(-1)),
      })
    );
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'staff',
          isStaff: true,
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    let current = {
      id: ID,
      profileId: PROFILE,
      businessRecordType: 'standalone',
      businessRecordId: null,
      contractVersionId: null,
      contractRole: null,
      category: 'document',
      state: 'SubmittedForReview',
      originalName: 'review.pdf',
      detectedMime: 'application/pdf',
      sizeBytes: 8,
      uploadedBy: 'owner',
      uploadedByType: 'customer',
      supersedesDocumentId: null,
      rejectionReason: null,
      reviewComment: null,
      revision: 4,
      checksum: 'a'.repeat(64),
      createdAt: '2026-09-21T00:00:00Z',
      updatedAt: '2026-09-21T00:00:00Z',
    };
    let verified = false;
    const attempts: unknown[] = [];
    await page.route('**/api/admin/documents?*', (route) =>
      route.fulfill({
        json: {
          documents: current.state === 'SubmittedForReview' ? [current] : [],
          nextBefore: null,
        },
      })
    );
    await page.route(`**/api/admin/documents/${ID}`, (route) =>
      route.fulfill({
        json: {
          ...current,
          history: [
            { id: 'event', state: current.state, createdAt: current.createdAt, reason: null },
          ],
        },
      })
    );
    await page.route(`**/api/admin/documents/${ID}/approve`, (route) => {
      attempts.push(route.request().postDataJSON());
      if (!verified)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      current = { ...current, state: 'Approved', revision: 5 };
      return route.fulfill({ json: current });
    });
    const original = 'https://files.test/original-review.pdf';
    let originalReads = 0;
    await page.route(original, (route) => {
      originalReads++;
      return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.7' });
    });
    await page.route(`**/api/admin/documents/${ID}/download`, (route) =>
      route.fulfill({ json: { url: original, expiresIn: 300 } })
    );
    await page.route(`**/api/admin/documents/${ID}/preview`, (route) =>
      route.fulfill({ json: { url: 'https://files.test/review-first-page.png', expiresIn: 300 } })
    );
    await page.route('https://files.test/review-first-page.png', (route) =>
      route.fulfill({
        contentType: 'image/png',
        body: readFileSync(new URL('./fixtures/first-page-proof.png', import.meta.url)),
      })
    );
    await page.route('**/api/auth/step-up', (route) => {
      expect(route.request().postDataJSON()).toEqual({ password: 'Test-password' });
      verified = true;
      return route.fulfill({ json: { verified: true } });
    });
    await page.goto('/admin/documents');
    await page.getByRole('link', { name: 'review.pdf', exact: true }).click();
    const detail = page.getByRole('region', { name: words.details });
    await detail.getByRole('button', { name: words.download, exact: true }).click();
    const link = detail.getByRole('link', { name: words.openFile, exact: true });
    await expect(link).toHaveAttribute('href', original);
    await expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
    await expect(detail.locator('iframe, img, embed, object')).toHaveCount(0);
    expect(originalReads).toBe(0);
    await detail.getByRole('button', { name: words.preview, exact: true }).click();
    await expect(detail.locator('img')).toHaveAttribute(
      'src',
      'https://files.test/review-first-page.png'
    );
    await expect(detail.locator('iframe, embed, object')).toHaveCount(0);
    expect(originalReads).toBe(0);
    if (locale === 'fa')
      await page.screenshot({
        path: test.info().outputPath('details-derived-fa.png'),
        fullPage: true,
      });
    await detail.getByRole('link', { name: words.approve, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/documents/${ID}/decisions/approve$`));
    const note = detail.getByRole('textbox', { name: words.decisionNote });
    await detail.getByText(words.addDecisionNote, { exact: true }).click();
    await note.fill('The address matches the application.');
    await detail.getByRole('button', { name: words.reviewDecisionAction, exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('The address matches the application.');
    await expect(dialog).toContainText(words.Approved);
    await dialog.getByRole('button', { name: confirm, exact: true }).click();
    await dialog
      .getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password', {
        exact: true,
      })
      .fill('Test-password');
    await dialog.getByRole('button', { name: confirm, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(detail.getByText(words.Approved, { exact: true }).first()).toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toEqual(attempts[1]);
    expect(attempts[1]).toMatchObject({
      expectedRevision: 4,
      idempotencyKey: expect.any(String),
      reason: 'The address matches the application.',
    });
  });
  test(`${locale}: customer uploads a document and submits its displayed revision`, async ({
    page,
    uploadReceiver,
  }) => {
    await page.addInitScript(
      (language) => localStorage.setItem('barghsa.locale', language),
      locale
    );
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/upload/policy/*', (route) =>
      route.fulfill({
        json: documentUploadPolicy(new URL(route.request().url()).pathname.split('/').at(-1)),
      })
    );
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'customer',
          isStaff: false,
          operatingContext: 'customer',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            {
              id: PROFILE,
              title: 'Test profile',
              profileType: 'LEGAL',
              status: 'ACTIVE',
              isDefault: true,
            },
          ],
          activeProfileId: PROFILE,
          hasDefault: true,
        },
      })
    );
    let current = {
      id: ID,
      profileId: PROFILE,
      businessRecordType: 'standalone',
      businessRecordId: null,
      contractVersionId: null,
      contractRole: null,
      category: 'document',
      state: 'Uploading',
      originalName: 'proof.pdf',
      detectedMime: null as string | null,
      sizeBytes: 8,
      uploadedBy: 'owner',
      uploadedByType: 'customer',
      supersedesDocumentId: null,
      rejectionReason: null,
      reviewComment: null,
      revision: 1,
      checksum: null as string | null,
      createdAt: '2026-09-21T00:00:00Z',
      updatedAt: '2026-09-21T00:00:00Z',
    };
    let created = false;
    await page.route('**/api/documents?*', (route) =>
      route.fulfill({
        json: {
          documents: created ? [current] : [],
          nextBefore: null,
        },
      })
    );
    await page.route('**/api/documents', async (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toMatchObject({
        profileId: PROFILE,
        fileName: 'proof.pdf',
      });
      created = true;
      await route.fulfill({
        status: 201,
        json: {
          document: current,
          upload: {
            presignedUrl: uploadReceiver.url,
            headers: { 'If-None-Match': '*' },
          },
        },
      });
    });
    await page.route(`**/api/documents/${ID}/confirm`, (route) => {
      expect(uploadReceiver.uploads).toHaveLength(1);
      const upload = uploadReceiver.uploads[0]!;
      expect(upload.method).toBe('PUT');
      expect(upload.headers['x-csrf-token']).toBeUndefined();
      expect(upload.headers['if-none-match']).toBe('*');
      expect(upload.body.toString()).toBe('%PDF-1.7');
      expect(route.request().postDataJSON()).toMatchObject({ expectedRevision: 1 });
      current = {
        ...current,
        state: 'Available',
        revision: 3,
        detectedMime: 'application/pdf',
        checksum: 'a'.repeat(64),
      };
      return route.fulfill({ json: current });
    });
    await page.route(`**/api/documents/${ID}`, (route) =>
      route.fulfill({
        json: {
          ...current,
          history: [
            {
              id: 'event',
              state: current.state,
              createdAt: current.createdAt,
              reason: null,
            },
          ],
        },
      })
    );
    await page.route(`**/api/documents/${ID}/submit`, (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ expectedRevision: 3 });
      current = { ...current, state: 'SubmittedForReview', revision: 4 };
      return route.fulfill({ json: current });
    });
    await page.goto('/documents');
    await expect(page.getByRole('heading', { name: words.title, exact: true })).toBeVisible();
    const list = page.getByRole('region', { name: words.listTitle, exact: true });
    await expect(list.getByRole('searchbox', { name: words.search, exact: true })).toBeVisible();
    await expect(
      list.getByRole('button', { name: appText('historyFilters.label', locale), exact: true })
    ).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('link', { name: words.upload, exact: true }).click();
    await expect(page).toHaveURL('/documents/new');
    const upload = page.getByRole('region', { name: words.upload });
    await expect(upload.locator('input[type="file"]')).toBeEnabled();
    await upload.getByLabel(words.file, { exact: true }).setInputFiles({
      name: 'proof.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    });
    await upload.getByRole('button', { name: words.upload, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: confirm, exact: true }).click();
    await expect(page).toHaveURL(`/documents/${ID}`);
    await expect(page.getByText(words.uploadComplete, { exact: true })).toBeVisible();
    const detail = page.getByRole('region', { name: words.details });
    await expect(detail.getByRole('heading', { name: 'proof.pdf' })).toBeVisible();
    await detail.getByRole('link', { name: words.submit, exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`/documents/${ID}/submit`);
    const submit = detail.getByRole('form', { name: words.submit, exact: true });
    await expect(submit).toContainText('proof.pdf');
    await expect(submit.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await submit.getByRole('button', { name: words.submit, exact: true }).click();
    await expect(detail.getByText(words.SubmittedForReview, { exact: true }).first()).toBeVisible();
    await expect(
      page
        .locator('[dir]')
        .filter({ has: page.getByRole('heading', { name: words.submit, exact: true, level: 1 }) })
        .last()
    ).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
  });
}
