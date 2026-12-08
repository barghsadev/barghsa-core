import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { pdfPreviewImage } from './upload-fixture';
import { verificationConfigText as copy } from '@barghsa/i18n/verification-config';
import { profileVerificationMethods } from '@barghsa/i18n/profile-verification-methods';
import { t } from '@barghsa/i18n/admin-ui';
import { t as crmText } from '@barghsa/i18n/crm';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import {
  DEFAULT_VERIFICATION_POLICY,
  type VerificationPolicyView,
} from '@barghsa/shared/verification';

for (const locale of ['en', 'fa'] as const) {
  test(`reconciles edited requirements and adopts other changes in the saved draft (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
    const active = structuredClone(DEFAULT_VERIFICATION_POLICY);
    active.INDIVIDUAL.documents = ['national_id'];
    let view: VerificationPolicyView = { active, draft: null, version: 4 };
    const commands: unknown[] = [];
    await page.route('**/api/admin/config/profile-verification-policy', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        commands.push(body);
        view = { ...view, draft: body.policy, version: view.version + 1 };
      }
      return route.fulfill({ json: view });
    });
    await page.goto('/admin/verification/requirements');
    const section = page.getByRole('region', { name: text('policyTitle'), exact: true });
    const form = section.getByRole('form');
    const group = form.getByRole('group', { name: text('INDIVIDUAL'), exact: true });
    const documentChoice = (key: Parameters<typeof copy>[0]) =>
      group.getByRole('checkbox', { name: text(key), exact: true });
    const expiry = form.locator('#verification-expiry-INDIVIDUAL');
    const legalExpiry = form.locator('#verification-expiry-LEGAL');
    const save = form.getByRole('button', { name: text('save'), exact: true });
    const refresh = section.getByRole('button', { name: text('policyReload'), exact: true });
    const recovery = form.getByRole('alert').filter({
      hasText: formNavigationText('savedSettingsChanged', locale),
    });
    const newer = structuredClone(active);
    newer.INDIVIDUAL.documents.push('registration_notice');
    newer.INDIVIDUAL.expiryDays = 45;
    newer.LEGAL.expiryDays = 60;
    newer.allowManualOverride = true;
    const raw = locale === 'fa' ? ' ۳۰ ' : ' 30 ';
    await documentChoice('national_id').uncheck();
    await documentChoice('birth_certificate').check();
    await expiry.fill(raw);
    view = { ...view, draft: newer, version: 5 };
    await refresh.click();
    await expect(recovery).toBeVisible();
    await expect(expiry).toHaveValue(raw);
    await expect(expiry).toHaveAttribute('readonly', '');
    await expect(save).toBeDisabled();
    await expect(form.getByRole('button', { name: text('activate'), exact: true })).toBeDisabled();
    await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const compare = form.locator('summary').filter({ hasText: text('policyCompareSaved') });
    await compare.click();
    const preview = form.getByTestId('config-preview');
    await expect(preview.getByRole('group', { name: text('policyDraftReview') })).toContainText(
      text('registration_notice')
    );
    await expect(preview.getByRole('group', { name: text('policyProposedReview') })).toContainText(
      text('birth_certificate')
    );
    await recovery.getByRole('button', { name: formNavigationText('keepChanges', locale) }).click();
    await expect(expiry).toHaveValue(raw);
    await expect(expiry).not.toHaveAttribute('readonly', '');
    await expect(legalExpiry).toHaveValue('60');
    await expect(documentChoice('national_id')).not.toBeChecked();
    await expect(documentChoice('birth_certificate')).toBeChecked();
    await expect(documentChoice('registration_notice')).toBeChecked();
    await expect(form.getByRole('checkbox', { name: text('policyOverride') })).toBeChecked();
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(text('policyDraftNotice'))).toBeVisible();
    expect(commands).toEqual([]);
    await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(commands).toEqual([
      {
        action: 'draft',
        expectedVersion: 5,
        policy: {
          ...newer,
          INDIVIDUAL: {
            required: true,
            expiryDays: 30,
            documents: ['birth_certificate', 'registration_notice'],
          },
        },
      },
    ]);
    expect(view.active).toEqual(active);
  });

  test(`reviews a prior verification policy before preparing a recovery draft (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
    const path = '/api/admin/config/profile-verification-policy';
    const id = '00000000-0000-4000-8000-000000000051';
    const oldPolicy = structuredClone(DEFAULT_VERIFICATION_POLICY);
    oldPolicy.LEGAL.documents = ['registration_notice'];
    let view: VerificationPolicyView = {
      active: DEFAULT_VERIFICATION_POLICY,
      draft: null,
      version: 4,
    };
    const commands: unknown[] = [];
    await page.route(`**${path}/history`, (route) =>
      route.fulfill({
        json: { items: [{ id, version: 2, policy: oldPolicy }], nextBeforeVersion: null },
      })
    );
    await page.route(`**${path}`, (route) => {
      if (route.request().method() === 'PUT') {
        commands.push(route.request().postDataJSON());
        view = { ...view, draft: oldPolicy, version: 5 };
      }
      return route.fulfill({ json: view });
    });
    await page.goto('/admin/verification/requirements');
    const section = page.getByRole('region', { name: text('policyTitle'), exact: true });
    await section.getByRole('button', { name: text('policyHistory') }).click();
    await section.getByRole('button', { name: text('policyRestore') }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(text('registration_notice'), { exact: true })).toBeVisible();
    expect(commands).toEqual([]);
    await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(commands).toEqual([{ action: 'restore', sourceId: id, expectedVersion: 4 }]);
    expect(view.active).toEqual(DEFAULT_VERIFICATION_POLICY);
    await expect(
      section
        .getByRole('group', { name: text('LEGAL'), exact: true })
        .getByRole('checkbox', { name: text('registration_notice'), exact: true })
    ).toBeChecked();
    await expect(
      section.getByRole('button', { name: text('activate'), exact: true })
    ).toBeEnabled();
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`verification read denial withdraws all three settings and late replies (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
    const reads = { mode: 0, otp: 0, policy: 0 };
    let phase: 'current' | 'denied' | 'recovered' = 'current';
    let finish!: () => void;
    const heldOtp = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/api/admin/config/profile-verification-mode', (route) => {
      expect(route.request().method()).toBe('GET');
      reads.mode++;
      return route.fulfill({ json: { mode: 'MANUAL', draft: null, version: reads.mode } });
    });
    await page.route('**/api/admin/config/otp', async (route) => {
      expect(route.request().method()).toBe('GET');
      if (++reads.otp === 2) {
        await heldOtp;
        return route.fulfill({ json: { ttlSeconds: 899, version: 2 } });
      }
      return route.fulfill({
        json: { ttlSeconds: phase === 'recovered' ? 420 : 300, version: reads.otp },
      });
    });
    await page.route('**/api/admin/config/profile-verification-policy', (route) => {
      expect(route.request().method()).toBe('GET');
      reads.policy++;
      return phase === 'denied'
        ? route.fulfill({ status: locale === 'fa' ? 403 : 401, json: {} })
        : route.fulfill({
            json: { active: DEFAULT_VERIFICATION_POLICY, draft: null, version: reads.policy },
          });
    });
    try {
      await page.goto('/admin/verification');
      const main = page.getByRole('main');
      const mode = main.locator('#verification-mode-MANUAL');
      const ttl = main.locator('#otp-lifetime');
      const expiry = main.locator('#verification-expiry-INDIVIDUAL');
      await expect(mode).toBeChecked();
      expect(reads).toEqual({ mode: 1, otp: 0, policy: 0 });
      await main.getByRole('link', { name: text('codesSection'), exact: true }).click();
      await expect(ttl).toHaveValue('300');
      await expect(mode).toHaveCount(0);
      await ttl.fill('360');
      await main.getByRole('button', { name: text('otpReload'), exact: true }).click();
      await expect.poll(() => reads.otp).toBe(2);
      phase = 'denied';
      await main.getByRole('link', { name: text('requirementsSection'), exact: true }).click();
      const denied = main.getByRole('alert').filter({ hasText: text('forbidden') });
      await expect(denied).toBeVisible();
      await expect(ttl).toHaveCount(0);
      await expect(expiry).toHaveCount(0);
      expect(reads).toEqual({ mode: 1, otp: 2, policy: 1 });
      finish();
      phase = 'recovered';
      await denied.getByRole('button', { name: text('reload'), exact: true }).press('Enter');
      await expect(expiry).toBeEnabled();
      await expect(denied).toHaveCount(0);
      await main.getByRole('link', { name: text('codesSection'), exact: true }).click();
      await expect(ttl).toHaveValue('420');
      await expect(expiry).toHaveCount(0);
      expect(reads).toEqual({ mode: 1, otp: 3, policy: 2 });
    } finally {
      finish();
    }
  });
}

for (const width of [390, 1440])
  for (const locale of ['en', 'fa'] as const)
    for (const dark of [false, true])
      test(`verification requirements publish exact drafts and hold uncertain outcomes (${width}, ${locale}, ${dark})`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 900 });
        await setupCatalogueForms(page, locale, dark);
        const text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
        let view: VerificationPolicyView = {
          active: structuredClone(DEFAULT_VERIFICATION_POLICY),
          draft: null,
          version: 0,
        };
        let mismatch = false,
          denied = false;
        const writes: unknown[] = [];
        const path = '/api/admin/config/profile-verification-policy';
        await page.route(`**${path}`, (route) => {
          if (route.request().method() === 'GET')
            return route.fulfill({ status: denied ? 403 : 200, json: denied ? {} : view });
          const body = route.request().postDataJSON();
          writes.push(body);
          if (mismatch) return route.fulfill({ json: { ...view, version: 999 } });
          view = {
            active: body.action === 'activate' ? body.policy : view.active,
            draft: body.action === 'draft' ? body.policy : null,
            version: body.expectedVersion + 1,
          };
          return route.fulfill({ json: view });
        });
        await page.route('**/api/auth/step-up', (route) =>
          route.fulfill({ json: { verified: true } })
        );
        await page.goto('/admin/verification/requirements');
        const section = page.getByRole('region', {
          name: text('policyTitle'),
          exact: true,
          includeHidden: true,
        });
        const individual = section.getByRole('group', { name: text('INDIVIDUAL'), exact: true });
        const expiry = section.locator('#verification-expiry-INDIVIDUAL');
        const legalExpiry = section.locator('#verification-expiry-LEGAL');
        const save = section.getByRole('button', { name: text('save'), exact: true });
        const comparison = section.getByTestId('config-preview');
        await expect(expiry).toBeEnabled();
        await expect(comparison).toBeHidden();
        await expiry.fill('1e3');
        await expect(comparison).toHaveCount(0);
        await save.click();
        await expect(expiry).toBeFocused();
        await expect(expiry).toHaveAttribute('aria-invalid', 'true');
        await expect(expiry).toHaveAccessibleDescription(text('policyInvalidExpiry'));
        await expect(legalExpiry).not.toHaveAttribute('aria-invalid', 'true');
        await expect(legalExpiry).toHaveAccessibleDescription(text('policyExpiryHelp'));
        expect(writes).toEqual([]);
        await expiry.fill('۳۰');
        await individual.getByRole('checkbox', { name: text('national_id'), exact: true }).check();
        await section.getByRole('checkbox', { name: text('policyStaff'), exact: true }).uncheck();
        const compare = section.locator('summary').filter({ hasText: text('policyCompare') });
        await compare.press('Space');
        await expect(comparison).toBeVisible();
        await expect(
          comparison.getByRole('group', { name: t('admin.settings.current', locale), exact: true })
        ).toContainText(text('noExpiry'));
        await expect(
          comparison.getByRole('group', { name: t('admin.settings.draft', locale), exact: true })
        ).toContainText(/30|۳۰/);
        await compare.press('Space');
        await expect(comparison).toBeHidden();
        await save.click();
        const dialog = page.getByRole('dialog'),
          confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
        await expect(expiry).toBeDisabled();
        const changes = dialog
          .locator('dt')
          .filter({ hasText: text('policyExpiry') })
          .locator('..');
        await expect(changes).toContainText(text('noExpiry'));
        await expect(changes).toContainText(/30|۳۰/);
        expect(writes).toEqual([]);
        await confirm.click();
        await expect(dialog).toHaveCount(0);
        expect(view.active).toEqual(DEFAULT_VERIFICATION_POLICY);
        expect(view.draft).toMatchObject({
          INDIVIDUAL: { expiryDays: 30, documents: ['national_id'] },
          autoVerifyStaff: false,
        });
        await section.getByRole('button', { name: text('activate'), exact: true }).click();
        await expect(dialog.getByText(text('policyActivateNotice'), { exact: true })).toBeVisible();
        await expect(changes).toContainText(text('noExpiry'));
        await expect(changes).toContainText(/30|۳۰/);
        expect(writes).toHaveLength(1);
        await dialog.locator('#team-step-up-password').fill('test-only');
        await confirm.click();
        await expect(dialog).toHaveCount(0);
        expect(writes).toHaveLength(2);
        expect(view.version).toBe(2);
        expect(view.draft).toBeNull();
        await expect(section.getByRole('status')).toContainText(text('policySaved'));
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        if (width === 390)
          await individual.screenshot({
            path: info.outputPath(`policy-${locale}-${dark ? 'dark' : 'light'}.png`),
          });
        await expiry.fill('31');
        mismatch = true;
        await save.click();
        await confirm.click();
        await expect(confirm).toBeDisabled();
        await expect(section).toContainText(text('unverified'));
        await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
        await expect(save).toBeDisabled();
        expect(writes).toHaveLength(3);
        await expect(
          section.getByRole('button', { name: text('resetSaved'), exact: true })
        ).toBeEnabled();
        await section.getByRole('button', { name: text('resetSaved'), exact: true }).click();
        await expect(expiry).toHaveValue('30');
        expect(writes).toHaveLength(3);
        denied = true;
        await section.getByRole('button', { name: text('policyReload'), exact: true }).click();
        await expect(expiry).toHaveCount(0);
        await expect(
          page
            .getByRole('main')
            .getByRole('alert')
            .filter({ hasText: text('forbidden') })
        ).toBeVisible();
        await expect(section).toHaveCount(0);
      });

for (const locale of ['en', 'fa'] as const)
  test(`CRM captures required evidence before manual verification (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await setupCatalogueForms(page, locale, locale === 'fa');
    const id = '11111111-1111-4111-8111-111111111111';
    const policy = structuredClone(DEFAULT_VERIFICATION_POLICY);
    const profileType = locale === 'fa' ? 'LEGAL' : 'INDIVIDUAL';
    const documentType = profileType === 'LEGAL' ? 'registration_notice' : 'national_id';
    const secondType = profileType === 'LEGAL' ? 'representative_authority' : 'birth_certificate';
    policy[profileType].documents = [documentType, secondType];
    policy.allowManualOverride = true;
    let status = 'PENDING_VERIFICATION';
    const detail = () => ({
      profile: {
        id,
        profileType,
        status,
        isDefault: true,
        archived: false,
        archivedAt: null,
        archivedReason: null,
        title: 'Customer',
        firstName: 'Example',
        lastName: 'Customer',
        nationalId: null,
        contactEmail: null,
        contactMobile: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: status === 'VERIFIED' ? '2026-11-06T12:00:00Z' : '2026-01-01T00:00:00Z',
      },
      user: {
        userId: 'customer',
        username: 'customer@example.test',
        email: 'customer@example.test',
        mobile: null,
        lastLogin: null,
        lastPasswordChange: null,
        isAdmin: false,
        createdAt: '2026-01-01T00:00:00Z',
      },
      viewerPermissions: {
        canVerify: true,
        canEdit: false,
        canManageUser: false,
        canOverrideVerification: true,
      },
      verificationPolicy: policy,
      verificationCurrent: status === 'VERIFIED',
      legalInfo: null,
      addresses: [],
      sessions: { count: 0, entries: [], lastActive: null },
      siblingProfiles: [],
      agentRelationships: { items: [], nextCursor: null },
      verificationHistory: { items: [], nextCursor: null },
    });
    await page.route(`**/api/crm/profiles/${id}`, (route) => route.fulfill({ json: detail() }));
    const keys = [
      'uploads/image/33333333-3333-4333-8333-333333333333.png',
      'uploads/document/44444444-4444-4444-8444-444444444444.pdf',
    ];
    const uploads: unknown[] = [],
      writes: unknown[] = [];
    await page.route('**/api/upload/presigned-url', (route) => {
      uploads.push(route.request().postDataJSON());
      return route.fulfill({
        json: { key: keys[uploads.length - 1], presignedUrl: '/review-evidence-upload' },
      });
    });
    await page.route('**/review-evidence-upload', (route) => route.fulfill({ status: 200 }));
    await page.route('**/api/upload/*/verify', (route) =>
      route.fulfill({ json: { status: 'confirmed' } })
    );
    await page.route('**/api/upload/*/record', (route) =>
      route.fulfill({ json: { status: 'recorded' } })
    );
    await page.route(`**/api/crm/profiles/${id}/verify`, (route) => {
      writes.push(route.request().postDataJSON());
      status = 'VERIFIED';
      return route.fulfill({
        json: {
          success: true,
          profileId: id,
          previousStatus: 'PENDING_VERIFICATION',
          newStatus: 'VERIFIED',
          reason: null,
        },
      });
    });
    await page.goto(`/admin/crm/profiles/${id}/verification`);
    const review = page.getByRole('button', {
      name: crmText('crm.profile.verification.review', locale),
      exact: true,
    });
    await expect(page.locator('#crm-verify-reason')).toHaveAccessibleDescription(
      copy(
        profileType === 'LEGAL' ? 'legalVerificationNoteExample' : 'verificationNoteExample',
        locale
      )
    );
    const methodText = profileVerificationMethods[locale];
    const method = page.getByRole('group', { name: methodText.method });
    const documents = method.getByRole('radio', { name: methodText.documents });
    const override = method.getByRole('radio', { name: copy('useEvidenceOverride', locale) });
    const overrideReason = page.getByLabel(copy('overrideReason', locale), { exact: true });
    const dialog = page.getByRole('dialog');
    await expect(documents).toBeChecked();
    await documents.press('ArrowDown');
    await expect(override).toBeChecked();
    const pastedReason = `${'x'.repeat(995)} VER-0417`;
    await overrideReason.focus();
    await page.keyboard.insertText(pastedReason);
    await expect(overrideReason).toHaveValue(pastedReason);
    await expect(overrideReason).toHaveAccessibleDescription(
      `${copy('overrideReasonTooLong', locale)} ${copy('overrideAuditHelp', locale)} ${copy('overrideExample', locale)}`
    );
    await review.click();
    await expect(overrideReason).toBeFocused();
    await expect(dialog).toHaveCount(0);
    expect(uploads).toEqual([]);
    expect(writes).toEqual([]);
    await overrideReason.fill('I checked the original papers in person.');
    await expect(overrideReason.locator('..').locator('bdi')).toContainText(
      /1,000|۱٬۰۰۰|1000|۱۰۰۰/
    );
    await review.click();
    await expect(
      dialog.getByText(copy('useEvidenceOverride', locale), { exact: true })
    ).toBeVisible();
    await expect(dialog).toContainText('I checked the original papers in person.');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(overrideReason).toHaveValue('I checked the original papers in person.');
    await documents.check();

    const note = page.locator('#crm-verify-reason');
    await note.focus();
    await page.keyboard.insertText(pastedReason);
    await expect(note).toHaveValue(pastedReason);
    await expect(note).toHaveAttribute('aria-invalid', 'true');
    await review.click();
    await expect(note).toBeFocused();
    await expect(dialog).toHaveCount(0);
    expect(uploads).toEqual([]);
    expect(writes).toEqual([]);
    await note.fill('');

    const evidence = page.locator(`#verification-file-${documentType}`);
    await review.click();
    await expect(page.getByRole('alert')).toContainText(copy(documentType, locale));
    await expect(evidence).toBeFocused();
    await expect(evidence).toHaveAttribute('aria-invalid', 'true');
    expect(uploads).toEqual([]);
    expect(writes).toEqual([]);
    await evidence.setInputFiles({
      name: 'identity.png',
      mimeType: 'image/png',
      buffer: pdfPreviewImage,
    });
    await page
      .getByRole('button', {
        name: copy('previewEvidence', locale).replace('{document}', copy(documentType, locale)),
        exact: true,
      })
      .click();
    const preview = page.locator('[data-slot="file-preview"] img');
    await expect(preview).toBeVisible();
    await evidence.setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Notes'),
    });
    await expect(page.locator(`#verification-file-${documentType}-error`)).toContainText(
      copy('evidenceKept', locale)
    );
    await expect(evidence).toHaveValue(/identity\.png$/);
    await expect(evidence).not.toHaveAttribute('aria-invalid', 'true');
    await expect(preview).toBeVisible();
    const form = page.getByRole('form', { name: copy('identityReview', locale) });
    await expect(form.getByRole('status').filter({ hasText: /[1۱].*[2۲]/ })).toBeVisible();

    const second = page.locator(`#verification-file-${secondType}`);
    await review.click();
    await expect(second).toBeFocused();
    expect(uploads).toEqual([]);
    const transfer = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['%PDF proof'], 'second.pdf', { type: 'application/pdf' }));
      data.items.add(new File(['%PDF extra'], 'extra.pdf', { type: 'application/pdf' }));
      return data;
    });
    try {
      await second.dispatchEvent('dragover', { dataTransfer: transfer });
      await expect(second.locator('..')).toHaveAttribute('data-dragging', 'true');
      await second.dispatchEvent('drop', { dataTransfer: transfer });
      await expect(page.locator(`#verification-file-${secondType}-error`)).toContainText(
        copy('singleEvidenceFile', locale).replace('{document}', copy(secondType, locale))
      );
      await expect(second).toHaveValue('');
      await transfer.evaluate((data) => data.items.remove(1));
      await second.dispatchEvent('drop', { dataTransfer: transfer });
      await expect(second).toHaveValue(/second\.pdf$/);
      await expect(second).not.toHaveAttribute('aria-invalid', 'true');
    } finally {
      await transfer.dispose();
    }
    await expect(preview).toBeVisible();
    await expect(form.getByRole('status').filter({ hasText: /[2۲].*[2۲]/ })).toBeVisible();
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await review.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(methodText.documents, { exact: true })).toBeVisible();
    await expect(dialog).toContainText('identity.png');
    await expect(dialog).toContainText('second.pdf');
    await expect(dialog).toContainText(copy(documentType, locale));
    expect(writes).toEqual([]);
    expect(uploads).toEqual([
      expect.objectContaining({ profileId: id, purpose: 'verification_evidence' }),
      expect.objectContaining({ profileId: id, purpose: 'verification_evidence' }),
    ]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await review.click();
    await expect(dialog).toBeVisible();
    expect(uploads).toHaveLength(2);
    await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([
      {
        action: 'verify',
        evidence: [
          { type: documentType, key: keys[0] },
          { type: secondType, key: keys[1] },
        ],
      },
    ]);
  });
