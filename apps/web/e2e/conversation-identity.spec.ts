import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';
import { t } from '@barghsa/i18n/app';
import { t as identityText } from '@barghsa/i18n/conversation-identity';
import { shellText } from '@barghsa/i18n/shell';
import { conversationPhotoText } from '../src/components/conversation-photo-text';
const ticketId = '22222222-2222-4222-8222-222222222222';
const uploadKey = 'uploads/image/33333333-3333-4333-8333-333333333333.png';
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jk1cAAAAASUVORK5CYII=',
  'base64'
);
async function shell(page: Page, locale: 'en' | 'fa', staff: boolean) {
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: staff ? 'staff' : 'customer',
        username: 'private-login@example.test',
        isStaff: staff,
        operatingContext: staff ? 'staff' : 'customer',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({ json: { profiles: [], activeProfileId: null } })
  );
  await page.route('**/api/staff/tickets/teams', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/staff/tickets/assignees', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/v1/notifications**', (route) =>
    route.fulfill({ json: { data: [], unread_count: 0 } })
  );
  await page.route('**/api/user/settings/theme', (route) =>
    route.fulfill({ json: { mode: locale === 'fa' ? 'dark' : 'light' } })
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
}

async function openIdentityEditor(page: Page, locale: 'en' | 'fa', isMobile: boolean) {
  const menu = page.getByRole('button', { name: shellText('accountMenu', locale), exact: true });
  if (isMobile) await menu.tap();
  else await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  const title = identityText('conversationIdentity.title', locale);
  const account = page
    .locator('[data-slot="popover-content"]')
    .filter({ has: page.getByRole('button', { name: title, exact: true }) });
  await expect(account.getByText('private-login@example.test', { exact: true })).toBeVisible();
  const action = account.getByRole('button', { name: title, exact: true });
  if (isMobile) await action.tap();
  else await action.click();
  return page.getByRole('dialog', { name: title });
}

for (const staff of [false, true])
  for (const locale of ['en', 'fa'] as const) {
    test(`conversation identity saves verified photos, survives retry and removes shared details (${staff ? 'staff' : 'customer'}, ${locale})`, async ({
      page,
      isMobile,
    }) => {
      await shell(page, locale, staff);
      const copy = (key: string) => identityText(`conversationIdentity.${key}`, locale);
      let identity = {
        displayName: null as string | null,
        avatarUrl: null as string | null,
        avatarUploadKey: null as string | null,
        revision: 0,
        shareInActivity: false,
        shareInPaymentActivity: false,
      };
      let writes = 0,
        uploads = 0;
      await page.route('**/api/user/settings/conversation-identity', async (route) => {
        if (route.request().method() === 'PUT') {
          const body = route.request().postDataJSON();
          writes++;
          expect(route.request().headers()['x-csrf-token']).toBe('identity-csrf');
          if (writes === 1) return route.fulfill({ status: 503, json: {} });
          expect(body.revision).toBe(identity.revision);
          identity = {
            displayName: body.displayName,
            shareInActivity: body.shareInActivity,
            shareInPaymentActivity: body.shareInPaymentActivity,
            avatarUploadKey:
              body.avatarUploadKey === undefined ? identity.avatarUploadKey : body.avatarUploadKey,
            avatarUrl:
              body.avatarUploadKey === null
                ? null
                : body.avatarUploadKey
                  ? new URL('/test-conversation-avatar', route.request().url()).href
                  : identity.avatarUrl,
            revision: identity.revision + 1,
          };
        }
        return route.fulfill({ json: identity });
      });
      await page.route('**/api/upload/presigned-url', (route) => {
        uploads++;
        expect(route.request().postDataJSON()).toMatchObject({
          purpose: 'conversation_avatar',
          category: 'image',
        });
        return route.fulfill({ json: { key: uploadKey, presignedUrl: '/test-photo-upload' } });
      });
      await page.route('**/test-photo-upload', (route) => {
        expect(route.request().method()).toBe('PUT');
        expect(route.request().headers()['if-none-match']).toBe('*');
        return route.fulfill({ status: 200, body: '' });
      });
      await page.route('**/api/upload/*/verify', (route) =>
        route.fulfill({ json: { status: 'confirmed' } })
      );
      await page.route('**/api/upload/*/record', (route) => {
        expect(route.request().postDataJSON()).toMatchObject({
          purpose: 'conversation_avatar',
          category: 'image',
        });
        return route.fulfill({ json: { status: 'recorded' } });
      });
      await page.route('**/test-conversation-avatar', (route) =>
        route.fulfill({ contentType: 'image/png', body: image })
      );
      const prefix = staff ? '/api/staff/tickets' : '/api/tickets';
      const row = {
        id: ticketId,
        userId: 'customer',
        subject: 'Identity conversation',
        body: 'Question',
        status: 'open',
        category: 'general',
        priority: 'normal',
        profileId: null,
        assignedTeamId: null,
        assignedTo: null,
        attachments: [],
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-01T00:00:00Z',
        relatedEntityType: null,
        relatedEntityId: null,
      };
      await page.route(
        (url) => url.pathname === prefix,
        (route) =>
          route.fulfill({
            json: {
              data: [row],
              totalPages: 1,
              viewer: { userId: 'staff', canWrite: true, canAssignOthers: true },
            },
          })
      );
      await page.route(`**${prefix}/${ticketId}`, (route) =>
        route.fulfill({
          json: {
            ...row,
            ...(staff
              ? { viewer: { userId: 'staff', canWrite: true, canAssignOthers: true } }
              : {}),
          },
        })
      );
      await page.route(`**${prefix}/${ticketId}/comments`, (route) =>
        route.fulfill({
          json: [
            {
              id: 'visible',
              authorId: staff ? 'staff' : 'customer',
              authorContext: staff ? 'staff' : 'customer',
              body: 'Shared answer',
              visibility: 'public',
              createdAt: row.createdAt,
              author: {
                displayName: identity.displayName,
                avatarUrl: identity.avatarUrl ? new URL(identity.avatarUrl, page.url()).href : null,
              },
            },
            {
              id: 'private',
              authorId: 'other',
              authorContext: 'staff',
              body: 'Internal only',
              visibility: 'internal',
              createdAt: row.createdAt,
              author: {
                displayName: 'Private colleague',
                avatarUrl: 'https://private.example.test/avatar',
              },
            },
          ],
        })
      );
      let privatePhotos = 0;
      await page.route('https://private.example.test/**', (route) => {
        privatePhotos++;
        return route.fulfill({ status: 404 });
      });
      await page.goto(staff ? '/admin/tickets' : '/tickets');
      await page.evaluate(() => {
        document.cookie = 'barghsa_csrf=identity-csrf; path=/';
      });
      const editor = await openIdentityEditor(page, locale, isMobile);
      await expect(editor.getByLabel(copy('name'), { exact: true })).toHaveValue('');
      await expect(editor).toContainText(copy('description'));
      const preview = editor.getByRole('region', { name: copy('previewTitle'), exact: true });
      const role = t(staff ? 'tickets.staffAuthor' : 'tickets.customerAuthor', locale);
      await expect(preview.getByText(role, { exact: true })).toBeVisible();
      await expect(preview).not.toContainText('private-login@example.test');
      await expect(
        editor.getByRole('checkbox', { name: copy('activity'), exact: true })
      ).not.toBeChecked();
      await expect(editor).toContainText(copy('activityHelp'));
      await expect(
        editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).not.toBeChecked();
      await expect(editor).toContainText(copy('paymentActivityHelp'));
      const chosenName = locale === 'fa' ? 'آرش پشتیبانی' : 'Chosen support name';
      await editor.getByLabel(copy('name'), { exact: true }).fill(chosenName);
      await expect(preview.getByText(chosenName, { exact: true })).toBeVisible();
      await editor.getByRole('checkbox', { name: copy('activity'), exact: true }).check();
      await expect(
        editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).not.toBeChecked();
      await editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true }).check();
      const picker = page.waitForEvent('filechooser');
      const browse = editor.getByRole('button', { name: copy('choosePhoto'), exact: true });
      await expect(browse).toHaveAccessibleDescription(conversationPhotoText[locale].photoHelp);
      await browse.focus();
      await page.keyboard.press('Enter');
      await (await picker).setFiles({ name: 'portrait.png', mimeType: 'image/png', buffer: image });
      await expect(preview.locator('img')).toHaveAttribute('src', /^blob:/);
      expect(uploads).toBe(0);
      expect(writes).toBe(0);
      const save = editor.getByRole('button', { name: copy('saveAction'), exact: true });
      await editor.locator('input[type=file]').setInputFiles({
        name: 'replacement.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg/>'),
      });
      await expect(editor.getByRole('alert')).toContainText('replacement.svg');
      await expect(editor.getByRole('alert')).toContainText(
        conversationPhotoText[locale].photoHelp
      );
      await save.click();
      await expect(browse).toBeFocused();
      expect(writes).toBe(0);
      expect(uploads).toBe(0);
      await editor
        .getByRole('button', { name: conversationPhotoText[locale].keepPhotoChoice, exact: true })
        .click();
      await expect(browse).toBeFocused();
      await expect(editor.getByRole('alert')).toHaveCount(0);
      await expect(editor.getByRole('status')).toHaveText('portrait.png');
      await save.click();
      await expect(editor.getByRole('alert')).toHaveText(copy('save'));
      await expect(editor).toContainText('portrait.png');
      await expect(
        editor.getByRole('checkbox', { name: copy('activity'), exact: true })
      ).toBeChecked();
      await expect(
        editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).toBeChecked();
      await editor.getByRole('button', { name: copy('saveAction'), exact: true }).click();
      await expect(editor).toHaveCount(0);
      expect(uploads).toBe(1);
      await page
        .locator('[data-slot=ticket-queue-records]')
        .getByRole('link', { name: row.subject, exact: true })
        .click();
      const thread = page.locator('[data-slot=ticket-comment]');
      await expect(thread.first()).toContainText(identity.displayName!);
      await expect(thread.first().locator('img')).toHaveAttribute(
        'src',
        /test-conversation-avatar/
      );
      await expect(thread.first()).toContainText(
        t(staff ? 'tickets.staffAuthor' : 'tickets.customerAuthor', locale)
      );
      if (!staff) {
        await expect(thread).toHaveCount(1);
        expect(privatePhotos).toBe(0);
        await expect(page.locator('[data-slot=ticket-detail]')).not.toContainText(
          'private-login@example.test'
        );
      }
      const again = await openIdentityEditor(page, locale, isMobile);
      const savedPreview = again.getByRole('region', { name: copy('previewTitle'), exact: true });
      await expect(savedPreview.getByText(chosenName, { exact: true })).toBeVisible();
      await expect(again.getByLabel(copy('name'), { exact: true })).toHaveValue(
        identity.displayName!
      );
      await expect(
        again.getByRole('checkbox', { name: copy('activity'), exact: true })
      ).toBeChecked();
      await expect(
        again.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).toBeChecked();
      await again.locator('input[type=file]').setInputFiles({
        name: 'replacement.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg/>'),
      });
      await expect(again.getByRole('alert')).toContainText('replacement.svg');
      await again.locator('input[type=file]').setInputFiles({
        name: 'replacement.png',
        mimeType: 'image/png',
        buffer: image,
      });
      await expect(again.locator('img')).toHaveAttribute('src', /^blob:/);
      await expect(again.getByRole('alert')).toHaveCount(0);
      await again.getByRole('button', { name: copy('discardPhoto'), exact: true }).click();
      await expect(again.locator('img')).toHaveAttribute('src', /test-conversation-avatar/);
      expect(uploads).toBe(1);
      await again.getByLabel(copy('name'), { exact: true }).fill('');
      await expect(savedPreview.getByText(role, { exact: true })).toBeVisible();
      await expect(savedPreview.locator('img')).toHaveAttribute('src', /test-conversation-avatar/);
      await expect(savedPreview.getByText(chosenName, { exact: true })).toHaveCount(0);
      await expect(
        again.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).not.toBeChecked();
      await expect(
        again.getByRole('checkbox', { name: copy('activity'), exact: true })
      ).not.toBeChecked();
      await again.getByRole('button', { name: copy('remove'), exact: true }).click();
      await expect(again.getByRole('status')).toHaveText(copy('photoRemovalPending'));
      await expect(savedPreview.locator('img')).toHaveCount(0);
      await again.getByRole('button', { name: copy('undoPhotoRemoval'), exact: true }).click();
      await expect(again.locator('img')).toHaveAttribute('src', /test-conversation-avatar/);
      await again.getByRole('button', { name: copy('remove'), exact: true }).click();
      await again.getByRole('button', { name: copy('saveAction'), exact: true }).click();
      await expect(again).toHaveCount(0);
      expect(identity).toEqual({
        displayName: null,
        avatarUrl: null,
        avatarUploadKey: null,
        revision: 2,
        shareInActivity: false,
        shareInPaymentActivity: false,
      });
      await page.reload();
      await expect(page.locator('[data-slot=ticket-comment]').first()).toContainText(
        t(staff ? 'tickets.staffAuthor' : 'tickets.customerAuthor', locale)
      );
      await expect(page.locator('[data-slot=ticket-comment]').first().locator('img')).toHaveCount(
        0
      );
    });
    test(`conversation identity recovers read/conflict failures with an accessible preserved draft (${staff ? 'staff' : 'customer'}, ${locale})`, async ({
      page,
      isMobile,
    }, testInfo) => {
      await shell(page, locale, staff);
      let reads = 0,
        writes = 0;
      let release!: () => void;
      const held = new Promise<void>((done) => {
        release = done;
      });
      let releaseSave!: () => void;
      const heldSave = new Promise<void>((done) => {
        releaseSave = done;
      });
      const saved = {
        displayName: 'My draft',
        avatarUrl: null,
        avatarUploadKey: null,
        revision: 3,
        shareInActivity: true,
        shareInPaymentActivity: true,
      };
      const copy = (key: string) => identityText(`conversationIdentity.${key}`, locale);
      await page.route('**/api/user/settings/conversation-identity', async (route) => {
        if (route.request().method() === 'PUT') {
          writes++;
          const body = route.request().postDataJSON();
          if (writes === 1) {
            expect(body.revision).toBe(1);
            return route.fulfill({ status: 409, json: {} });
          }
          expect(body).toEqual({
            displayName: 'My draft',
            revision: 2,
            shareInActivity: true,
            shareInPaymentActivity: true,
          });
          await heldSave;
          await route.fulfill({ json: saved }).catch(() => undefined);
          return;
        }
        const read = ++reads;
        if (read === 4) return route.fulfill({ json: saved });
        if (read === 1) await held;
        await route
          .fulfill({
            json: {
              displayName: read === 1 ? 'Obsolete alias' : read === 2 ? 'Old alias' : 'Other edit',
              avatarUrl: null,
              avatarUploadKey: null,
              revision: read <= 2 ? 1 : 2,
            },
          })
          .catch((error) => {
            if (read !== 1) throw error;
          });
      });
      await page.clock.install();
      await page.goto(staff ? '/admin/tickets' : '/tickets');
      const editor = await openIdentityEditor(page, locale, isMobile);
      try {
        await expect.poll(() => reads).toBe(1);
        await expect(editor.getByRole('status')).toHaveText(copy('loading'));
        await page.clock.fastForward(15_001);
        await expect(editor.getByRole('alert')).toHaveText(copy('load'));
        expect(reads).toBe(1);
        expect(writes).toBe(0);
        await editor.getByRole('button', { name: copy('retry'), exact: true }).click();
        await expect(editor.getByLabel(copy('name'), { exact: true })).toHaveValue('Old alias');
      } finally {
        release();
      }
      await expect(editor.getByLabel(copy('name'), { exact: true })).toHaveValue('Old alias');
      await editor.getByLabel(copy('name'), { exact: true }).fill('My draft');
      await editor.getByRole('checkbox', { name: copy('activity'), exact: true }).check();
      await expect(
        editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).not.toBeChecked();
      await editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true }).check();
      await editor.locator('input[type=file]').setInputFiles({
        name: 'unsafe.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg/>'),
      });
      await expect(editor.getByRole('alert')).toContainText(
        conversationPhotoText[locale].photoHelp
      );
      await expect(
        editor.getByRole('button', { name: copy('choosePhoto'), exact: true })
      ).toHaveAccessibleDescription(`unsafe.svg ${conversationPhotoText[locale].photoHelp}`);
      await editor
        .getByRole('button', { name: conversationPhotoText[locale].keepPhotoChoice, exact: true })
        .click();
      await editor.getByRole('button', { name: copy('saveAction'), exact: true }).click();
      await expect(editor.getByRole('alert')).toHaveText(copy('conflict'));
      await expect(page.locator('[data-sonner-toast][data-type=error]')).toContainText(
        copy('conflict')
      );
      await expect(
        editor.getByRole('checkbox', { name: copy('activity'), exact: true })
      ).toBeChecked();
      await expect(
        editor.getByRole('checkbox', { name: copy('paymentActivity'), exact: true })
      ).toBeChecked();
      await expect(editor.getByLabel(copy('name'), { exact: true })).toHaveValue('My draft');
      const violations = (
        await new AxeBuilder({ page }).include('[data-slot=dialog-content]').analyze()
      ).violations;
      expect(violations).toEqual([]);
      if (locale === 'fa' && staff && testInfo.project.name === 'chromium') {
        await page.screenshot({ path: testInfo.outputPath('conversation-fa-mobile.png') });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.screenshot({ path: testInfo.outputPath('conversation-fa-desktop.png') });
      }
      expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true
      );
      try {
        await editor.getByRole('button', { name: copy('saveAction'), exact: true }).click();
        await expect.poll(() => writes).toBe(2);
        await page.clock.fastForward(15_001);
        await expect(editor.getByRole('alert')).toHaveText(copy('unconfirmed'));
        await expect(editor.getByLabel(copy('name'), { exact: true })).toHaveValue('My draft');
        await expect(
          editor.getByRole('button', { name: copy('saveAction'), exact: true })
        ).toHaveCount(0);
        const checkSaved = editor.getByRole('button', { name: copy('checkSaved'), exact: true });
        await expect(checkSaved).toBeFocused();
        expect(reads).toBe(3);
        await checkSaved.click();
        await expect(editor).toHaveCount(0);
        expect(reads).toBe(4);
      } finally {
        releaseSave();
      }
      expect(writes).toBe(2);
    });
  }

for (const staff of [false, true])
  test(`conversation identity page is shared by ${staff ? 'staff' : 'customers'}`, async ({
    page,
  }) => {
    const locale = staff ? 'fa' : 'en';
    const copy = (key: string) => identityText(`conversationIdentity.${key}`, locale);
    await shell(page, locale, staff);
    if (!staff) {
      const profileId = '44444444-4444-4444-8444-444444444444';
      await page.route('**/api/profiles', (route) =>
        route.fulfill({
          json: {
            profiles: [
              {
                id: profileId,
                profileType: 'INDIVIDUAL',
                firstName: 'Sample',
                lastName: 'Customer',
                isDefault: true,
                status: 'ACTIVE',
              },
            ],
            activeProfileId: profileId,
            hasDefault: true,
          },
        })
      );
    }
    let saved = {
      displayName: 'Saved alias',
      avatarUrl: null,
      avatarUploadKey: null,
      revision: 2,
      shareInActivity: false,
      shareInPaymentActivity: false,
    };
    const writes: unknown[] = [];
    await page.route('**/api/user/settings/conversation-identity', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        writes.push(body);
        saved = { ...saved, ...body, revision: saved.revision + 1 };
      }
      return route.fulfill({ json: saved });
    });
    await page.goto('/settings');
    await page.getByRole('link', { name: copy('title'), exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/conversation-identity$/);
    const form = page.getByRole('form', { name: copy('title'), exact: true });
    const name = form.getByRole('textbox', { name: copy('name'), exact: true });
    const preview = form.getByRole('region', { name: copy('previewTitle'), exact: true });
    await expect(name).toHaveValue('Saved alias');
    await expect(preview.getByText('Saved alias', { exact: true })).toBeVisible();
    await name.fill('Unsaved change');
    await form.getByRole('button', { name: copy('cancel'), exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/?$/);
    expect(writes).toEqual([]);
    await page.goto('/settings/conversation-identity');
    await expect(name).toHaveValue('Saved alias');
    const longName = (locale === 'fa' ? 'سامانه برق‌آسا ' : 'Spring Station ').repeat(8).trim();
    await name.fill(longName);
    await expect(name).toHaveValue(longName);
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(copy('nameError'));
    await expect(preview.getByText(longName, { exact: true })).toHaveCount(0);
    await name.press('Enter');
    await expect(name).toBeFocused();
    expect(writes).toEqual([]);
    await name.fill('A'.repeat(80));
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await name.fill('New alias');
    await form.getByRole('button', { name: copy('saveAction'), exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/?$/);
    expect(writes).toEqual([
      {
        displayName: 'New alias',
        revision: 2,
        shareInActivity: false,
        shareInPaymentActivity: false,
      },
    ]);
  });
