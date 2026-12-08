import AxeBuilder from '@axe-core/playwright';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { t } from '@barghsa/i18n/recovery';
import { staffRecoveryText } from '@barghsa/i18n/staff-recovery';
import { staffRecoveryActionText } from '../src/lib/staff-recovery-action-text';
import { t as authText } from '@barghsa/i18n/auth';
import { t as appText } from '@barghsa/i18n/app';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { test, expect, type Route } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { mockPublicAuthCsrf } from './public-auth-fixture';
import { productionManifest } from './production-manifest';
import { brandSettings } from '../src/test/branding-settings-fixtures';
const id = '22222222-2222-4222-8222-222222222222',
  profileId = '11111111-1111-4111-8111-111111111111',
  challengeId = '33333333-3333-4333-8333-333333333333';
for (const locale of ['en', 'fa'] as const) {
  const number = new Intl.NumberFormat(locale);
  const fullExplanation = `  ${'x'.repeat(2000)}!  `;
  test(`claimant verifies only the new contact with pre-login CSRF and retains failed input (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/auth/user', (route) => route.fulfill({ status: 401, json: {} }));
    await page.route('**/api/auth/csrf', (route) =>
      route.fulfill({ json: { csrfToken: 'a'.repeat(64) } })
    );
    let fail = true;
    const requests: unknown[] = [];
    await page.route('**/api/auth/recovery/verify', (route) => {
      expect(route.request().headers()['x-csrf-token']).toBe('a'.repeat(64));
      requests.push(route.request().postDataJSON());
      return route.fulfill({ status: fail ? 401 : 200, json: fail ? {} : { verified: true } });
    });
    await page.goto('/support');
    await page
      .getByRole('link', { name: authText('auth.support.contactLink', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/support#recovery-support-contact$/);
    const contact = page.locator('#recovery-support-contact');
    const verification = page.locator('#recovery-contact-verification');
    await expect(
      contact.getByRole('heading', { name: authText('auth.support.contactLink', locale) })
    ).toBeVisible();
    expect(
      await contact.evaluate((element) =>
        Boolean(
          element.compareDocumentPosition(
            document.querySelector('#recovery-contact-verification')!
          ) & Node.DOCUMENT_POSITION_FOLLOWING
        )
      )
    ).toBe(true);
    await page
      .getByRole('link', { name: authText('auth.support.verifyContactLink', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/support#recovery-contact-verification$/);
    await expect(
      verification.getByRole('heading', { name: t('auth.recovery.confirmContact', locale) })
    ).toBeVisible();
    for (const key of ['caseId', 'challengeId'] as const) {
      const field = page.getByLabel(t(`auth.recovery.${key}`, locale), { exact: true });
      await expect(field).toHaveAttribute('aria-required', 'true');
      await expect(field).toHaveAccessibleDescription(t('auth.recovery.instructions', locale));
    }
    const digits = page
      .getByRole('group', { name: t('auth.otp.inputLabel', locale) })
      .getByRole('textbox');
    await expect(digits).toHaveCount(6);
    for (const input of await digits.all())
      await expect(input).toHaveAttribute('aria-required', 'true');
    const caseField = page.locator('#recovery-caseId');
    const challengeField = page.locator('#recovery-challengeId');
    await caseField.fill(id.slice(0, 18));
    await challengeField.fill(challengeId.slice(0, 18));
    const digit = page.getByRole('textbox', {
      name: t('auth.otp.digitLabel', locale) + ' 1',
      exact: true,
    });
    await digit.fill(locale === 'fa' ? '۱۲۳۴۵۶' : '123456');
    const submit = page.getByRole('button', {
      name: t('auth.recovery.verify', locale),
      exact: true,
    });
    await submit.click();
    await expect(caseField).toBeFocused();
    await expect(caseField).toHaveAttribute('aria-invalid', 'true');
    await expect(caseField).toHaveAccessibleDescription(t('auth.recovery.caseIdFormat', locale));
    await expect(challengeField).toHaveAttribute('aria-invalid', 'true');
    await expect(challengeField).toHaveAccessibleDescription(
      t('auth.recovery.challengeIdFormat', locale)
    );
    expect(requests).toEqual([]);
    await caseField.fill(` ${id} `);
    await expect(caseField).not.toHaveAttribute('aria-invalid', 'true');
    await submit.click();
    await expect(challengeField).toBeFocused();
    expect(requests).toEqual([]);
    await challengeField.fill(` ${challengeId} `);
    await expect(challengeField).not.toHaveAttribute('aria-invalid', 'true');
    const lastDigit = digits.last();
    await lastDigit.fill('');
    await lastDigit.press('Enter');
    await expect(digit).toBeFocused();
    await expect(digit).toHaveAccessibleDescription(t('auth.recovery.codeRequired', locale));
    expect(requests).toEqual([]);
    await digit.fill(locale === 'fa' ? '۱۲۳۴۵۶' : '123456');
    await expect(digit).not.toHaveAttribute('aria-invalid', 'true');
    await submit.click();
    await expect(
      page.getByRole('alert').filter({ hasText: t('auth.recovery.error', locale) })
    ).toBeVisible();
    await expect(page.locator('#recovery-caseId')).toHaveValue(id);
    await expect(page.locator('#recovery-challengeId')).toHaveValue(challengeId);
    fail = false;
    await submit.click();
    const verified = page
      .getByRole('status')
      .filter({ hasText: t('auth.recovery.verified', locale) });
    await expect(verified).toBeVisible();
    await expect(verified).toBeFocused();
    expect(requests).toEqual([
      { caseId: id, challengeId, code: '123456' },
      { caseId: id, challengeId, code: '123456' },
    ]);
    await expect(digits).toHaveCount(0);
    await expect(submit).toHaveCount(0);
    expect(
      (await new AxeBuilder({ page }).include('form:has(#recovery-caseId)').analyze()).violations
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.locator('form:has(#recovery-caseId)').screenshot({
      path: test.info().outputPath('recovery-public.png'),
      fullPage: true,
    });
  });
  test(`support isolates guide availability and a stalled recovery confirmation (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await mockPublicAuthCsrf(page);
    await page.route('**/api/auth/user', (route) => route.fulfill({ status: 401, json: {} }));
    await page.clock.install();
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({ json: brandSettings })
    );
    const manifest = await productionManifest();
    const asset = manifest['src/components/RecoveryContactForm.tsx']!.file;
    let module: Route | undefined;
    await page.route(`**/${asset}`, (route) => {
      module = route;
    });
    let guideReads = 0;
    await page.route('**/api/public/knowledge/availability', (route) => {
      guideReads++;
      return guideReads === 1
        ? route.fulfill({ status: 503, json: { message: 'PRIVATE_GUIDE_DETAIL' } })
        : route.fulfill({ json: { available: guideReads === 3 } });
    });
    const writes: unknown[] = [];
    let held: Route | undefined;
    await page.route('**/api/auth/recovery/verify', (route) => {
      expect(route.request().headers()['x-csrf-token']).toBe('c'.repeat(64));
      writes.push(route.request().postDataJSON());
      held = route;
    });
    await page.goto('/support', { waitUntil: 'commit' });
    const main = page.getByRole('main');
    await expect(
      main.getByRole('status').filter({ hasText: loadingText('loading', locale) })
    ).toBeVisible();
    await expect(main.getByRole('link', { name: brandSettings.supportEmail })).toBeVisible();
    await expect.poll(() => !!module).toBe(true);
    await module!.continue();
    const form = page.locator('form:has(#recovery-caseId)');
    await expect(form).toBeVisible();
    const guide = page.locator('[data-slot=public-knowledge]');
    await expect(guide.getByRole('alert')).toHaveText(appText('assistant.page.error', locale));
    await expect(guide).not.toContainText('PRIVATE_GUIDE_DETAIL');
    const check = guide.getByRole('button', { name: appText('assistant.public.refresh', locale) });
    await check.click();
    await expect(guide.getByRole('status')).toHaveText(
      appText('assistant.public.unavailable', locale)
    );
    await expect(guide.getByRole('alert')).toHaveCount(0);
    await check.click();
    await expect(guide.locator('textarea')).toBeVisible();
    expect(writes).toEqual([]);
    expect(guideReads).toBe(3);

    await form.locator('#recovery-caseId').fill(id);
    await form.locator('#recovery-challengeId').fill(challengeId);
    const code = form.getByRole('group', { name: t('auth.otp.inputLabel', locale) });
    await code
      .getByRole('textbox')
      .first()
      .fill(locale === 'fa' ? '۱۲۳۴۵۶' : '123456');
    await form.getByRole('button', { name: t('auth.recovery.verify', locale) }).click();
    await expect.poll(() => !!held).toBe(true);
    await expect(form).toHaveAttribute('aria-busy', 'true');
    await expect(form.getByRole('status')).toHaveText(t('auth.recovery.loading', locale));
    await page.clock.fastForward(15_001);
    await expect(form.getByRole('alert')).toHaveText(t('auth.recovery.unconfirmed', locale));
    await expect(form.getByRole('alert')).toBeFocused();
    await expect(form).toHaveAttribute('aria-busy', 'false');
    await expect(code).toHaveCount(0);
    await expect(form.locator('#recovery-caseId')).toHaveValue(id);
    await expect(form.locator('#recovery-caseId')).toBeDisabled();
    await expect(guide.locator('textarea')).toBeVisible();
    await form.dispatchEvent('submit');
    await held!.fulfill({ json: { verified: true } }).catch(() => {});
    await expect(form.getByText(t('auth.recovery.verified', locale))).toHaveCount(0);
    expect(writes).toEqual([{ caseId: id, challengeId, code: '123456' }]);
    expect(guideReads).toBe(3);
  });
  test(`staff captures the exact recovery target and hides denied private detail (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const word = (key: string) => staffRecoveryText(`auth.recovery.${key}`, locale);
    const casePath = `/admin/crm/recovery/${id}`;
    let state = 'open',
      denied = false;
    const writes: unknown[] = [];
    const reviews: unknown[] = [];
    const receipts: unknown[] = [];
    await page.route(`**/api/crm/account-recovery/${id}`, (route) =>
      route.fulfill({
        status: denied ? 403 : 200,
        json: denied
          ? {}
          : {
              id,
              profileId,
              targetUserId: 'claimant',
              oldLogin: 'old@example.test',
              newLogin: 'new@example.test',
              supportReference: 'support-1',
              reason: 'Identity documents checked',
              reviewerNotes: state === 'open' ? null : 'Independent review',
              state,
              createdBy: 'collector',
              reviewedBy: 'reviewer',
              challengeId: state === 'open' ? null : challengeId,
              contactVerified: state !== 'open',
              evidenceDownloadUrls: [],
              history: [
                {
                  event: 'account_recovery_reviewed',
                  created_at: '2026-10-09T08:00:00Z',
                  user_id: 'reviewer',
                  metadata: '{"decision":"approved"}',
                  correlation_id: 'case-correlation',
                },
              ],
            },
      })
    );
    await page.route(`**/api/crm/account-recovery/${id}/review`, (route) => {
      reviews.push(route.request().postDataJSON());
      state = 'approved';
      return route.fulfill({ json: { id, state } });
    });
    await page.route(`**/api/crm/account-recovery/${id}/complete`, (route) => {
      receipts.push(route.request().postDataJSON());
      state = 'completed';
      return route.fulfill({ json: { id, state } });
    });
    await page.route(`**/api/crm/account-recovery/${id}/apply`, (route) => {
      writes.push(route.request().postDataJSON());
      state = 'applied';
      return route.fulfill({ json: { id, state } });
    });
    await page.goto('/admin/crm/recovery');
    await page.getByRole('link', { name: t('auth.recovery.newCase', locale), exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/recovery\/new$/);
    await page.route('**/api/crm/users?*', (route) => route.fulfill({ status: 403, json: {} }));
    await page
      .getByLabel(staffRecoveryText('auth.recovery.searchProfile', locale), { exact: true })
      .fill('Owner');
    await page
      .getByRole('button', {
        name: staffRecoveryText('auth.recovery.findProfile', locale),
        exact: true,
      })
      .click();
    await expect(page.getByRole('alert')).toContainText(
      staffRecoveryText('auth.recovery.profileSearchDenied', locale)
    );
    await page
      .getByRole('button', {
        name: staffRecoveryText('auth.recovery.enterProfileId', locale),
        exact: true,
      })
      .click();
    for (const key of ['profileId', 'newLogin', 'supportReference', 'reason', 'evidence'] as const)
      await expect(
        page.getByLabel(t(`auth.recovery.${key}`, locale), { exact: true })
      ).toHaveAttribute('aria-required', 'true');
    await expect(page.locator('#recovery-case-id')).toHaveCount(0);
    await page.getByRole('link', { name: t('auth.recovery.title', locale), exact: true }).click();
    const lookup = page.locator('#recovery-case-id');
    await expect(lookup).toHaveAttribute('aria-required', 'true');
    await expect(lookup).toHaveAccessibleDescription(t('auth.recovery.lookupHelp', locale));
    await lookup.press('Enter');
    await expect(lookup).toBeFocused();
    await expect(lookup).toHaveAccessibleDescription(
      `${t('auth.recovery.lookupHelp', locale)} ${t('auth.recovery.invalidCaseId', locale)}`
    );
    await lookup.fill('invalid-case-id');
    await page.getByRole('button', { name: t('auth.recovery.load', locale), exact: true }).click();
    await expect(lookup).toHaveAttribute('aria-invalid', 'true');
    await lookup.fill(id);
    await page.getByRole('button', { name: t('auth.recovery.load', locale), exact: true }).click();
    await expect(page).toHaveURL(`/admin/crm/recovery/${id}`);
    await expect(page.getByText('n•••@example.test', { exact: true })).toBeVisible();
    await expect(page.getByText('new@example.test', { exact: true })).toBeHidden();
    await page.reload();
    await expect(page.getByText('n•••@example.test', { exact: true })).toBeVisible();
    await page.getByText(t('auth.recovery.showContactDetails', locale), { exact: true }).click();
    await expect(page.getByText('new@example.test', { exact: true })).toBeVisible();
    await expect(page.locator('#recovery-case-id')).toHaveCount(0);
    const notes = page.getByLabel(t('auth.recovery.notes', locale), { exact: true });
    await expect(notes).toHaveCount(0);
    const reviewLink = page.getByRole('link', { name: word('reviewCaseAction'), exact: true });
    await reviewLink.click();
    await expect(page).toHaveURL(`${casePath}/review`);
    await page.reload();
    await expect(notes).toHaveAttribute('aria-required', 'true');
    await expect(notes).toHaveAccessibleDescription(
      `${word('noteExample')} ${word('noteVisibility')}`
    );
    const approve = page.getByRole('button', { name: word('approve'), exact: true });
    await expect(approve).toBeDisabled();
    await notes.focus();
    await page.keyboard.insertText(fullExplanation);
    await expect(notes).toHaveValue(fullExplanation);
    await expect(notes).toHaveAccessibleDescription(
      `${word('noteTooLong').replace('{limit}', number.format(2000))} ${word('noteVisibility')}`
    );
    await expect(notes).toHaveAttribute('aria-invalid', 'true');
    const reject = page.getByRole('button', { name: word('reject'), exact: true });
    for (const decision of [approve, reject]) {
      await decision.click();
      await expect(notes).toBeFocused();
      await expect(notes).toHaveValue(fullExplanation);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    expect(reviews).toEqual([]);
    await notes.fill('  Independent review  ');
    await expect(notes).not.toHaveAttribute('aria-invalid', 'true');
    await expect(notes.locator('..').locator('bdi')).toHaveText(
      `${number.format(18)} / ${number.format(2000)}`
    );
    const exit = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keepEditing = exit.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
    });
    await page.getByRole('link', { name: confirmationText('cancel', locale), exact: true }).click();
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(notes).toHaveValue('  Independent review  ');
    await approve.click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await expect(dialog).toContainText('Independent review');
    await expect(dialog.getByText('n•••@example.test', { exact: true })).toBeVisible();
    await expect(dialog.getByText('new@example.test', { exact: true })).toBeHidden();
    expect(reviews).toEqual([]);
    await confirm.click();
    await expect(page).toHaveURL(casePath);
    expect(reviews).toEqual([{ decision: 'approved', notes: 'Independent review' }]);
    await reviewLink.click();
    await expect(page.getByRole('button', { name: word('reject'), exact: true })).toBeVisible();
    await expect(approve).toHaveCount(0);
    await notes.fill('Discard this draft');
    await page.getByRole('link', { name: word('backToRecoveryCase'), exact: true }).click();
    await exit.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL(casePath);
    const apply = page.getByRole('button', { name: t('auth.recovery.apply', locale), exact: true });
    await apply.click();
    await expect(dialog.getByRole('heading', { name: word('apply'), exact: true })).toBeFocused();
    await expect(dialog).toContainText(staffRecoveryActionText('confirmApply', locale));
    await expect(dialog.getByText(id, { exact: true })).toBeVisible();
    await expect(dialog.getByText('o•••@example.test', { exact: true })).toBeVisible();
    await expect(dialog.getByText('n•••@example.test', { exact: true })).toBeVisible();
    await expect(dialog.getByText('old@example.test', { exact: true })).toBeHidden();
    await expect(dialog.getByText('new@example.test', { exact: true })).toBeHidden();
    await dialog.getByText(word('showContactDetails'), { exact: true }).click();
    await expect(dialog.getByText('old@example.test', { exact: true })).toBeVisible();
    await expect(dialog.getByText('new@example.test', { exact: true })).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    expect(
      (await new AxeBuilder({ page }).include('[data-slot="dialog-content"]').analyze()).violations
    ).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath('recovery-staff.png'),
      fullPage: true,
    });
    // No recovery command executes merely by opening its explicit confirmation.
    expect(writes).toHaveLength(0);
    await page.keyboard.press('Escape');
    const reload = page.getByRole('button', {
      name: t('auth.recovery.refresh', locale),
      exact: true,
    });
    state = 'applied';
    await reload.click();
    const oldNotice = page.getByLabel(word('oldNotice'), { exact: true });
    const newNotice = page.getByLabel(word('newNotice'), { exact: true });
    await expect(oldNotice).toHaveCount(0);
    await page.getByRole('link', { name: word('recordReceiptsAction'), exact: true }).click();
    await expect(page).toHaveURL(`${casePath}/complete`);
    await expect(oldNotice).toHaveAttribute('aria-required', 'true');
    await expect(newNotice).toHaveAttribute('aria-required', 'true');
    await expect(oldNotice).toHaveAccessibleDescription('o•••@example.test');
    await expect(newNotice).toHaveAccessibleDescription('n•••@example.test');
    const complete = page.getByRole('button', { name: word('completeCaseAction'), exact: true });
    await oldNotice.fill('  old-notice-ref  ');
    await expect(complete).toBeDisabled();
    await newNotice.fill('new-notice-ref');
    await page.getByRole('link', { name: confirmationText('cancel', locale), exact: true }).click();
    await keepEditing.click();
    await expect(oldNotice).toHaveValue('  old-notice-ref  ');
    await expect(newNotice).toHaveValue('new-notice-ref');
    await complete.click();
    await expect(dialog).toContainText('old-notice-ref');
    await expect(dialog).toContainText('new-notice-ref');
    await expect(dialog.getByText('old@example.test', { exact: true })).toBeHidden();
    await expect(dialog.getByText('new@example.test', { exact: true })).toBeHidden();
    expect(receipts).toEqual([]);
    await confirm.click();
    await expect(page).toHaveURL(casePath);
    expect(receipts).toEqual([{ oldContact: 'old-notice-ref', newContact: 'new-notice-ref' }]);
    await page.goto(`${casePath}/complete`);
    await expect(page.getByText(word('receiptsUnavailable'), { exact: true })).toBeVisible();
    await expect(oldNotice).toHaveCount(0);
    await expect(notes).toHaveCount(0);
    denied = true;
    await reload.click();
    await expect(page.getByText('new@example.test', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('alert').filter({ hasText: t('auth.recovery.error', locale) })
    ).toBeVisible();
  });
  test(`staff retries the captured case and reads a lost code-send outcome (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const word = (key: string) => staffRecoveryText('auth.recovery.' + key, locale);
    const replacement = locale === 'fa' ? '+989121234567' : 'new@example.test';
    const evidenceKey = `uploads/document/${profileId}.pdf`;
    const submissions: unknown[] = [],
      sends: unknown[] = [];
    let uploads = 0,
      approved = false,
      issued = false,
      readFailure = false;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/upload/presigned-url', (route) => {
      uploads++;
      expect(route.request().postDataJSON()).toMatchObject({
        profileId,
        purpose: 'verification_evidence',
      });
      return route.fulfill({ json: { key: evidenceKey, presignedUrl: '/recovery-evidence-put' } });
    });
    await page.route('**/recovery-evidence-put', (route) => route.fulfill({ status: 200 }));
    await page.route('**/api/upload/*/verify', (route) =>
      route.fulfill({ json: { status: 'confirmed' } })
    );
    await page.route('**/api/upload/*/record', (route) =>
      route.fulfill({ json: { status: 'recorded' } })
    );
    await page.route('**/api/crm/account-recovery', async (route) => {
      const body = route.request().postDataJSON();
      submissions.push(body);
      if (submissions.length === 1) {
        await held;
        return route.abort().catch(() => {});
      }
      return route.fulfill({
        status: 201,
        json: { id, state: 'open', submissionKey: body.submissionKey },
      });
    });
    await page.route(`**/api/crm/account-recovery/${id}`, (route) =>
      route.fulfill(
        readFailure
          ? { status: 503, json: {} }
          : {
              json: {
                id,
                profileId,
                targetUserId: 'claimant',
                oldLogin: 'old@example.test',
                newLogin: replacement,
                state: approved ? 'approved' : 'open',
                createdBy: 'collector',
                reviewedBy: null,
                supportReference: 'support-1',
                reason: 'Identity checked',
                reviewerNotes: null,
                challengeId: issued ? challengeId : null,
                contactVerified: false,
                evidenceDownloadUrls: [],
                history: [],
              },
            }
      )
    );
    await page.route(`**/api/crm/account-recovery/${id}/code`, (route) => {
      sends.push(route.request().postDataJSON());
      issued = true;
      readFailure = true;
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto('/admin/crm/recovery/new');
    let searches = 0;
    await page.route('**/api/crm/users?*', (route) => {
      searches++;
      expect(new URL(route.request().url()).searchParams.get('search')).toBe('Recovery customer');
      return searches === 1
        ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({
            json: {
              users: [
                {
                  username: 'old@example.test',
                  profiles: [
                    { id: profileId, profileType: 'INDIVIDUAL', title: 'Recovery customer' },
                    { id, profileType: 'INDIVIDUAL', title: 'Recovery customer' },
                  ],
                },
              ],
              hasMore: false,
            },
          });
    });
    const search = page.getByLabel(word('searchProfile'), { exact: true });
    await search.fill('Recovery customer');
    expect(searches).toBe(0);
    await search.press('Enter');
    await expect(page.getByRole('alert')).toContainText(word('profileSearchFailed'));
    await page.getByRole('button', { name: word('findProfile'), exact: true }).click();
    const choices = page
      .getByRole('list', { name: word('profileResults') })
      .getByRole('button', { name: /Recovery customer/ });
    await expect(choices).toHaveCount(2);
    await expect(choices.nth(1)).toContainText(`…${id.slice(-8)}`);
    await choices.filter({ hasText: `…${profileId.slice(-8)}` }).click();
    const contact = page.getByLabel(word('newLogin'), { exact: true });
    await expect(contact).toBeFocused();
    expect(searches).toBe(2);
    for (const [key, value] of Object.entries({
      supportReference: 'support-1',
      reason: 'Identity checked',
    }))
      await page.getByLabel(word(key), { exact: true }).fill(value);
    const reason = page.getByLabel(word('reason'), { exact: true });
    await expect(reason).toHaveAccessibleDescription(
      `${word('reasonExample')} ${word('noteVisibility')}`
    );
    await expect(reason.locator('..').locator('bdi')).toHaveText(/^(?:16|۱۶) \/ (?:2,000|۲٬۰۰۰)$/);
    await page.locator('#recovery-evidence').setInputFiles({
      name: 'evidence.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\n'),
    });
    await page.locator('#recovery-evidence').setInputFiles({
      name: 'extra.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nExtra evidence'),
    });
    const evidence = page.getByRole('form').getByRole('list');
    await expect(evidence.locator('bdi')).toHaveText(['evidence.pdf', 'extra.pdf']);
    await evidence.getByRole('button', { name: /extra\.pdf/ }).press('Enter');
    await expect(page.locator('#recovery-evidence-picker')).toBeFocused();
    await expect(evidence.locator('bdi')).toHaveText(['evidence.pdf']);
    await page.getByRole('link', { name: confirmationText('cancel', locale), exact: true }).click();
    const exit = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    await exit.getByRole('button', { name: formNavigationText('keepEditing', locale) }).click();
    await expect(reason).toHaveValue('Identity checked');
    await expect(
      page.getByRole('form').getByRole('list').getByText('evidence.pdf', { exact: true })
    ).toBeVisible();
    const create = page.getByRole('button', { name: word('create'), exact: true });
    await contact.fill('invalid contact');
    await create.click();
    await expect(contact).toHaveAccessibleDescription(word('invalidNewLogin'));
    expect(uploads).toBe(0);
    expect(submissions).toEqual([]);
    await contact.fill(locale === 'fa' ? '۰۹۱۲۱۲۳۴۵۶۷' : replacement);
    await reason.fill('');
    await reason.focus();
    await page.keyboard.insertText(fullExplanation);
    await expect(reason).toHaveValue(fullExplanation);
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await create.click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveValue(fullExplanation);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(uploads).toBe(0);
    expect(submissions).toEqual([]);
    await reason.fill('Identity checked');
    await create.click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await expect(dialog).toContainText('support-1');
    await expect(dialog).toContainText(replacement);
    await expect(dialog).toContainText(word('staffReviewNext'));
    await expect(dialog.locator('dl').getByText(word('reason'), { exact: true })).toBeVisible();
    await expect(dialog.locator('dl').getByText('Identity checked', { exact: true })).toBeVisible();
    await expect(
      dialog
        .getByText(staffRecoveryActionText('attachedEvidenceCount', locale), { exact: true })
        .locator('..')
    ).toContainText(new Intl.NumberFormat(locale).format(1));
    await page.clock.install();
    await confirm.click();
    await expect.poll(() => submissions.length).toBe(1);
    await page.clock.runFor(15_100);
    const warning = confirmationText('unconfirmed', locale);
    await expect(dialog.getByRole('alert')).toHaveText(warning);
    await expect(dialog.getByText(warning, { exact: true })).toHaveCount(1);
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
      .click();
    release();
    await expect(create).toBeDisabled();
    const heldDrop = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(
        new File(['Ignored during recovery'], 'late.pdf', { type: 'application/pdf' })
      );
      return data;
    });
    const dropZone = page.locator('[data-slot=record-file-drop]:has(#recovery-evidence-picker)');
    await dropZone.dispatchEvent('dragover', { dataTransfer: heldDrop });
    await expect(dropZone).not.toHaveAttribute('data-dragging');
    await dropZone.dispatchEvent('drop', { dataTransfer: heldDrop });
    await heldDrop.dispose();
    await expect(evidence.locator('bdi')).toHaveText(['evidence.pdf']);
    await page.getByRole('button', { name: word('retryCreation'), exact: true }).click();
    await expect(
      dialog.getByRole('heading', { name: word('retryCreation'), exact: true })
    ).toBeVisible();
    await expect(dialog).toContainText('support-1');
    expect(submissions).toHaveLength(1);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(`/admin/crm/recovery/${id}`);
    await expect(page.getByText('o•••@example.test', { exact: true })).toBeVisible();
    expect(uploads).toBe(1);
    expect(submissions).toHaveLength(2);
    expect(submissions[0]).toMatchObject({
      profileId,
      newLogin: replacement,
      evidenceKeys: [evidenceKey],
      submissionKey: expect.any(String),
    });
    expect(submissions[1]).toEqual(submissions[0]);
    approved = true;
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    const send = page.getByRole('button', { name: word('sendCode'), exact: true });
    await send.click();
    await expect(
      dialog.getByText(locale === 'fa' ? '••••4567' : 'n•••@example.test', { exact: true })
    ).toBeVisible();
    await expect(dialog.getByText('old@example.test', { exact: true })).toHaveCount(0);
    await dialog.getByText(word('showContactDetails'), { exact: true }).click();
    await expect(dialog.getByText(replacement, { exact: true })).toBeVisible();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(send).toBeDisabled();
    expect(sends).toEqual([{ expectedChallengeId: null }]);
    await expect(page.getByRole('alert').filter({ hasText: word('error') })).toBeVisible();
    readFailure = false;
    await page
      .getByRole('alert')
      .filter({ hasText: word('error') })
      .getByRole('button')
      .click();
    await page.getByText(word('showContactDetails'), { exact: true }).click();
    await expect(page.getByText(challengeId, { exact: true })).toBeVisible();
    expect(sends).toHaveLength(1);
  });
}
test('native browser CSP reports carry the provenance required by the bounded telemetry guard', async ({
  page,
}) => {
  const reports: IncomingHttpHeaders[] = [];
  // Browser-managed reports need a real HTTP receiver, including in Firefox.
  const server = createServer((request, response) => {
    if (request.url === '/native-csp-closure') {
      response.writeHead(200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy-Report-Only': "default-src 'none'; report-uri /api/csp-report",
        'Referrer-Policy': 'no-referrer',
      });
      response.end(
        '<!doctype html><html><head><title>CSP test</title></head><body><img src="/csp-blocked.png" alt="Controlled CSP probe"></body></html>'
      );
      return;
    }
    if (request.method === 'POST' && request.url === '/api/csp-report') {
      reports.push(request.headers);
      request.resume();
      response.writeHead(204).end();
      return;
    }
    response.writeHead(404).end();
  });
  try {
    await new Promise<void>((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing CSP fixture port');
    await page.goto(`http://127.0.0.1:${address.port}/native-csp-closure`);
    await expect.poll(() => reports.length).toBeGreaterThan(0);
    for (const report of reports) {
      if (report.origin === 'null') {
        expect(report['sec-fetch-site']).toBe('same-origin');
        expect(report['sec-fetch-mode']).toBe('no-cors');
      } else expect(report.origin).toBe(new URL(page.url()).origin);
      expect(report['content-type']).toMatch(/^application\/csp-report/);
      if (report['sec-fetch-site']) expect(report['sec-fetch-site']).toBe('same-origin');
    }
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      // The browser can keep an active loopback connection after reporting.
      server.closeAllConnections();
    });
  }
});
