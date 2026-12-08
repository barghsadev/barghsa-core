import { verifyClippedContrast } from './clipped-contrast';
import { t as crmText } from '@barghsa/i18n/crm';
import { tCorrectionForm } from '@barghsa/i18n/crm-correction-forms';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { crmShell } from './crm-shell-fixture';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';
test.use({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
const profileId = '11111111-1111-4111-8111-111111111111',
  caseId = '22222222-2222-4222-8222-222222222222';
const key = 'uploads/document/33333333-3333-4333-8333-333333333333.pdf';
const existing = {
  first_name: 'Before',
  national_id: '0012345687',
  national_identifier: '10123456781',
};
const item = {
  id: caseId,
  profileId,
  fieldName: 'first_name',
  requestedValue: 'Corrected',
  reason: 'Document checked',
  status: 'Under Review',
  createdBy: 'creator',
};
async function shell(page: Page, locale = 'en', profileType = 'INDIVIDUAL') {
  await crmShell(page, locale);
  await page.route(`**/api/crm/profiles/${profileId}`, (route) =>
    route.fulfill({
      json: {
        profile: {
          id: profileId,
          profileType,
          archived: false,
          firstName: existing.first_name,
          lastName: 'Sample',
          nationalId: existing.national_id,
        },
        legalInfo:
          profileType === 'LEGAL'
            ? { legalName: 'Sample Company', nationalIdentifier: existing.national_identifier }
            : null,
        viewerPermissions: { canEditIdentity: true },
      },
    })
  );
}
for (const [locale, darkMode] of [
  ['en', false],
  ['fa', false],
  ['en', true],
  ['fa', true],
] as const)
  test(`correction-only staff retain evidence and target through password confirmation (${locale}, dark=${darkMode})`, async ({
    page,
  }, testInfo) => {
    const company = locale === 'fa' && darkMode;
    const fieldName = company
      ? 'national_identifier'
      : locale === 'fa'
        ? 'national_id'
        : 'first_name';
    const typedValue = company ? '١۰١۰۰۰١۰۰١٢' : locale === 'fa' ? '۰۰١۲٣۴۵٦۷۹' : 'Corrected';
    const requestedValue = company ? '10100010012' : locale === 'fa' ? '0012345679' : typedValue;
    const currentValue = existing[fieldName];
    await shell(page, locale, company ? 'LEGAL' : 'INDIVIDUAL');
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Correction review',
          appTitleFa: 'اصلاح هویت',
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
    let verified = false,
      uploads = 0,
      acknowledgements = 0,
      verifications = 0;
    const bodies: unknown[] = [];
    let queueReads = 0;
    await page.route('**/api/crm/verification-cases?*', (route) => {
      queueReads++;
      return route.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } });
    });
    await page.route('**/api/upload/presigned-url', (route) =>
      route.fulfill({ json: { key, presignedUrl: '/test-evidence-upload' } })
    );
    await page.route('**/test-evidence-upload', (route) => {
      uploads++;
      return route.fulfill({ status: 200, body: '' });
    });
    await page.route('**/api/upload/*/verify', (route) =>
      route.fulfill({ json: { status: 'confirmed' } })
    );
    await page.route('**/api/upload/*/record', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        profileId,
        purpose: 'verification_evidence',
      });
      return route.fulfill({ json: { status: 'recorded' } });
    });
    await page.route(`**/api/crm/profiles/${profileId}/verification-cases`, (route) => {
      bodies.push(route.request().postDataJSON());
      if (!verified) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
      if (acknowledgements++ === 0)
        return route.fulfill({
          status: 201,
          json: { success: true, id: caseId, status: 'Open', profileId: caseId },
        });
      return route.fulfill({
        status: 201,
        json: { success: true, id: caseId, status: 'Open', profileId },
      });
    });
    await page.route('**/api/auth/step-up', (route) => {
      expect(route.request().postDataJSON()).toEqual({ password: 'Test-password-123!' });
      verifications++;
      verified = true;
      return route.fulfill({ json: { verified: true } });
    });
    await page.goto(`/admin/crm/profiles/${profileId}/corrections/new`);
    await expect(page.locator('#correction-field')).toBeVisible();
    await expect
      .poll(() => page.locator('html').evaluate((node) => node.classList.contains('dark')))
      .toBe(darkMode);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const accessibility = await new AxeBuilder({ page })
      .include('[data-testid="crm-corrections-workspace"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await verifyClippedContrast(page, accessibility);
    for (const key of ['field', 'value', 'reason']) {
      const control = page.locator(`#correction-${key}`);
      await expect(control).toHaveAccessibleName(/\S/);
      await expect(control).toHaveAttribute('aria-required', 'true');
    }
    const picker = page.locator('#correction-file-picker');
    await expect(picker).toHaveAccessibleName(crmText('crm.corrections.chooseFiles', locale));
    const create = page.getByRole('button', {
      name: crmText('crm.corrections.upload', locale),
      exact: true,
    });
    await expect(picker).toHaveAccessibleDescription(
      new RegExp(crmText('crm.corrections.files', locale).split(' (')[0]!)
    );
    await page.locator('#correction-field').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#correction-value')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#correction-reason')).toBeFocused();
    await expect(page.locator('#correction-reason')).toHaveCSS(
      'direction',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await page.keyboard.press('Tab');
    await expect(page.locator('#correction-file-picker')).toBeFocused();
    const field = page.locator('#correction-field');
    const value = page.locator('#correction-value');
    if (locale === 'fa') {
      await value.fill('Entered for a different field');
      await field.selectOption(fieldName);
      await expect(value).toHaveValue('');
      await expect(value).toHaveAccessibleName(crmText(`crm.corrections.${fieldName}`, locale));
      await expect(value).toHaveAccessibleDescription(
        new RegExp(tSettingsForms(company ? 'nationalIdentifierHelp' : 'nationalIdHelp', locale))
      );
    }
    await expect(page.locator('#correction-current-value dd')).toHaveText(currentValue);
    await expect(value).toHaveAccessibleDescription(new RegExp(currentValue));
    await value.fill(typedValue);
    await page.locator('#correction-reason').fill('Document checked');
    await expect(page.locator('#correction-reason')).toHaveCSS('direction', 'ltr');
    await expect(page.locator('#correction-reason')).toHaveAccessibleDescription(
      tCorrectionForm('crm.corrections.reasonExample', locale)
    );
    const chooserPromise = page.waitForEvent('filechooser');
    await picker.press('Enter');
    await (
      await chooserPromise
    ).setFiles([
      {
        name: 'unsupported.exe',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('Not supported'),
      },
      {
        name: 'evidence.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\nEvidence'),
      },
    ]);
    await expect(picker).toHaveAttribute('aria-invalid', 'true');
    await expect(picker).toHaveAccessibleDescription(
      new RegExp(crmText('crm.corrections.invalidFiles', locale))
    );
    await expect(create).toBeDisabled();
    expect(uploads).toBe(0);
    await page.getByRole('button', { name: /unsupported\.exe/ }).click();
    await expect(picker).toBeFocused();
    await expect(page.getByRole('button', { name: /evidence\.pdf/ })).toBeVisible();
    await expect(picker).not.toHaveAttribute('aria-invalid', 'true');
    await expect(picker).not.toHaveAccessibleDescription(
      new RegExp(crmText('crm.corrections.invalidFiles', locale))
    );
    const dropZone = page.locator('[data-slot=record-file-drop]').filter({ has: picker });
    const dropped = await page.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(new File(['Address evidence'], 'address.pdf', { type: 'application/pdf' }));
      return data;
    });
    await dropZone.dispatchEvent('dragover', { dataTransfer: dropped });
    await expect(dropZone).toHaveAttribute('data-dragging', 'true');
    await dropZone.dispatchEvent('drop', { dataTransfer: dropped });
    await expect(dropZone).not.toHaveAttribute('data-dragging');
    await dropped.dispose();
    const list = page.getByRole('list', {
      name: tCorrectionForm('crm.evidence.selectedFiles', locale),
    });
    await expect(list.locator('bdi')).toHaveText(['evidence.pdf', 'address.pdf']);
    await list.getByRole('button', { name: /address\.pdf/ }).press('Enter');
    await expect(picker).toBeFocused();
    await expect(list.locator('bdi')).toHaveText(['evidence.pdf']);
    const reason = page.locator('#correction-reason');
    await reason.fill('');
    await reason.focus();
    const pasted = `  ${'x'.repeat(1000)}!  `;
    await page.keyboard.insertText(pasted);
    await expect(reason).toHaveValue(pasted);
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await expect(create).toBeDisabled();
    await reason.evaluate((field: HTMLTextAreaElement) => field.form?.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(uploads).toBe(0);
    expect(bodies).toHaveLength(0);
    await reason.fill(`  ${'x'.repeat(1000)}  `);
    await expect(create).toBeEnabled();
    await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
    await reason.fill('Document checked');
    await page.getByRole('link', { name: confirmationText('cancel', locale), exact: true }).click();
    const exit = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keepEditing = exit.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
    });
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(value).toHaveValue(typedValue);
    await expect(page.locator('#correction-reason')).toHaveValue('Document checked');
    await expect(page.getByRole('button', { name: /evidence\.pdf/ })).toBeVisible();
    expect(uploads).toBe(0);
    await value.fill(company ? '۱۰۱۲۳۴۵۶۷۸۱' : locale === 'fa' ? '۰۰۱۲۳۴۵۶۸۷' : ' Before ');
    await expect(value).toHaveAttribute('aria-invalid', 'true');
    await expect(value).toHaveAccessibleDescription(
      new RegExp(tCorrectionForm('crm.corrections.sameValue', locale))
    );
    await expect(create).toBeDisabled();
    await page
      .locator('form:has(#correction-value)')
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(uploads).toBe(0);
    await page.locator('#correction-value').fill('   ');
    await expect(create).toBeDisabled();
    await page
      .locator('form:has(#correction-value)')
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(uploads).toBe(0);
    if (locale === 'fa') {
      await value.fill(company ? '۱۰۱۰۰۰۱۰۰۱' : '۰۰۱۲۳۴۵۶۷۸');
      await value.press('Tab');
      await expect(value).toHaveAttribute('aria-invalid', 'true');
      await expect(value).toHaveAccessibleDescription(
        new RegExp(
          tSettingsForms(company ? 'nationalIdentifierInvalid' : 'nationalIdInvalid', locale)
        )
      );
      await expect(create).toBeDisabled();
      await page
        .locator('form:has(#correction-value)')
        .evaluate((form: HTMLFormElement) => form.requestSubmit());
      expect(uploads).toBe(0);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await value.fill(typedValue);
    await expect(value).not.toHaveAttribute('aria-invalid', 'true');
    await page.getByTestId('crm-corrections-workspace').screenshot({
      path:
        '/tmp/barghsa-crm-correction-' +
        locale +
        '-' +
        (darkMode ? 'dark' : 'light') +
        '-' +
        testInfo.project.name +
        '.png',
    });
    await create.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading').first()).toBeFocused();
    await expect(dialog).toContainText(profileId);
    await expect(
      dialog.getByText(company ? 'Sample Company' : 'Before Sample', { exact: true })
    ).toBeVisible();
    await expect(dialog.getByText(currentValue, { exact: true })).toBeVisible();
    await expect(dialog).toContainText(requestedValue);
    const attachments = dialog.getByRole('region', {
      name: tCorrectionForm('crm.corrections.attachments', locale),
      exact: true,
    });
    await expect(attachments.getByRole('listitem')).toHaveText('evidence.pdf');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await dialog
      .getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Test-password-123!');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.evaluate(async (node) => {
      await Promise.all(
        node.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {}))
      );
    });
    const confirmationAccessibility = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(confirmationAccessibility.violations).toEqual([]);
    // Wrapped description/alert text can appear partially obscured to Axe.
    // Verify every reported text node against its opaque dialog background and
    // hit-test its visible lines rather than assuming one affected node.
    for (const item of confirmationAccessibility.incomplete.filter(
      (item) => item.id === 'color-contrast'
    )) {
      for (const reported of item.nodes) {
        expect(reported.html).toMatch(/data-slot="dialog-description"|role="alert"/);
        const measured = await dialog.locator(reported.target[0] as string).evaluate((node) => {
          const popup = node.closest('[role="dialog"]')!;
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext('2d')!;
          const color = (value: string) => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = value;
            ctx.fillRect(0, 0, 1, 1);
            return Array.from(ctx.getImageData(0, 0, 1, 1).data);
          };
          const fg = color(getComputedStyle(node).color),
            bg = color(getComputedStyle(popup).backgroundColor);
          const luminance = (rgb: number[]) =>
            rgb.slice(0, 3).reduce((sum, value, index) => {
              const s = value / 255;
              return (
                sum +
                [0.2126, 0.7152, 0.0722][index]! *
                  (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
              );
            }, 0);
          const f = luminance(fg),
            b = luminance(bg);
          const range = document.createRange();
          range.selectNodeContents(node);
          const unobscured = Array.from(range.getClientRects()).every((rect) =>
            node.contains(
              document.elementFromPoint(
                rect.x + Math.min(10, rect.width / 2),
                rect.y + rect.height / 2
              )
            )
          );
          let opaque = true;
          for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement)
            if (getComputedStyle(ancestor).opacity !== '1') opaque = false;
          return {
            ratio: (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05),
            fg,
            bg,
            unobscured,
            opaque,
          };
        });
        expect(measured.fg[3]).toBe(255);
        expect(measured.bg[3]).toBe(255);
        expect(measured.opaque).toBe(true);
        expect(measured.unobscured).toBe(true);
        expect(measured.ratio).toBeGreaterThanOrEqual(4.5);
        await testInfo.attach('resolved-dialog-text-contrast', {
          contentType: 'application/json',
          body: JSON.stringify(measured),
        });
      }
    }
    await expect(value).toHaveValue(typedValue);
    await expect(page.locator('#correction-reason')).toHaveValue('Document checked');
    expect(verified).toBe(true);
    expect(verifications).toBe(1);
    await expect(
      dialog.getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
    ).toHaveCount(0);
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    await dialog
      .getByRole('button', { name: crmText('crm.corrections.profileRetry', locale), exact: true })
      .click();
    await expect(confirm).toBeEnabled();
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(verifications).toBe(1);
    expect(uploads).toBe(1);
    await expect(page.locator('#correction-value')).toHaveValue('');
    await expect(page.locator('#correction-field')).toBeFocused();
    expect(queueReads).toBe(0);
    await expect(
      page.getByRole('link', {
        name: locale === 'fa' ? 'بررسی درخواست' : 'Review case',
        exact: true,
      })
    ).toHaveCount(1);
    const operation = (bodies[0] as { idempotencyKey: string }).idempotencyKey;
    expect(operation).toMatch(/^[a-f0-9-]{36}$/i);
    expect(bodies).toEqual(
      Array.from({ length: 3 }, () => ({
        fieldName,
        requestedValue,
        reason: 'Document checked',
        evidenceUrls: [key],
        idempotencyKey: operation,
      }))
    );
  });
for (const [locale, darkMode] of [
  ['en', false],
  ['fa', false],
  ['en', true],
  ['fa', true],
] as const)
  test(`correction reviewer uses fixed evidence, keyboard and legacy rejection (${locale}, dark=${darkMode})`, async ({
    page,
  }, testInfo) => {
    await shell(page, locale);
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Correction review',
          appTitleFa: 'اصلاح هویت',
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
    let legacy = false;
    let closed = false;
    await page.route('**/api/crm/verification-cases?*', (route) =>
      route.fulfill({
        json: {
          cases:
            new URL(route.request().url()).searchParams.get('status') === 'Under Review'
              ? [item]
              : [],
          total: 1,
          viewer: { userId: 'reviewer', canCreate: false, canReview: true },
        },
      })
    );
    await page.route(`**/api/crm/verification-cases/${caseId}`, (route) =>
      route.fulfill({
        json: {
          ...item,
          status: closed ? 'Rejected' : item.status,
          currentValue: 'Original',
          evidenceUrls: ['verification-evidence/fixed'],
          evidenceDownloadUrls: legacy ? [] : ['https://storage.example.test/fixed?signature=test'],
          reviewerNotes: null,
          viewer: { userId: 'reviewer', canReview: true },
        },
      })
    );
    const decisions: unknown[] = [];
    await page.route(`**/api/crm/verification-cases/${caseId}/status`, (route) => {
      const body = route.request().postDataJSON();
      decisions.push(body);
      expect(body).toEqual(
        legacy
          ? { decision: 'Rejected', reviewerNotes: 'Resubmit evidence' }
          : { decision: 'Approved', reviewerNotes: 'Evidence checked' }
      );
      return route.fulfill({
        json: { success: true, id: caseId, profileId, status: body.decision },
      });
    });
    await page.goto('/admin/crm/corrections');
    const open = page.getByRole('link', {
      name: locale === 'fa' ? 'بررسی درخواست' : 'Review case',
      exact: true,
    });
    const review = page.getByRole('button', {
      name: locale === 'fa' ? 'بررسی تصمیم' : 'Review decision',
      exact: true,
    });
    const evidence = page.getByRole('link', {
      name: locale === 'fa' ? 'نمایش مدرک 1' : 'Open evidence 1',
      exact: true,
    });
    await expect(page.locator('#case-status')).toBeVisible();
    await page.locator('#case-status').focus();
    await expect(page.locator('#case-status')).toBeFocused();
    await page.locator('#case-status').selectOption('Under Review');
    await expect(page.locator('#case-status')).toHaveValue('Under Review');
    await expect(open).toBeVisible();
    await expect
      .poll(() => page.locator('html').evaluate((node) => node.classList.contains('dark')))
      .toBe(darkMode);
    const checkPage = async () => {
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      const result = await new AxeBuilder({ page })
        .include('[data-testid=crm-corrections-workspace]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(result.violations).toEqual([]);
      expect(result.incomplete.filter((item) => item.id === 'color-contrast')).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        page.viewportSize()!.width + 1
      );
    };
    await checkPage();
    await open.focus();
    await page.keyboard.press('Enter');
    const casePath = `/admin/crm/corrections/${caseId}`;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`${casePath}/review`);
    await page
      .getByRole('link', {
        name: locale === 'fa' ? 'جزئیات درخواست' : 'Case details',
        exact: true,
      })
      .click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(casePath);
    await expect(page.locator('#case-notes')).toHaveCount(0);
    await open.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(`${casePath}/review`);
    await expect(page.getByText('Original', { exact: true })).toBeVisible();
    await expect(evidence).toHaveAttribute(
      'href',
      'https://storage.example.test/fixed?signature=test'
    );
    await expect(evidence).toHaveAttribute('target', '_blank');
    await expect(evidence).toHaveAttribute('rel', 'noopener noreferrer');
    await checkPage();
    await evidence.focus();
    await page.keyboard.press('Tab');
    const approve = page.locator('input[name="case-decision"][value="Approved"]');
    await expect(approve).toBeFocused();
    await expect(approve).toBeChecked();
    await expect(approve).toHaveAttribute('required', '');
    const canUnload = () =>
      page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
    expect(await canUnload()).toBe(true);
    const reject = page.locator('input[name="case-decision"][value="Rejected"]');
    await page.keyboard.press('ArrowDown');
    await expect(reject).toBeChecked();
    await expect(page.locator('#case-notes')).toHaveAttribute('aria-required', 'true');
    expect(await canUnload()).toBe(false);
    const cancel = page.getByRole('link', {
      name: confirmationText('cancel', locale),
      exact: true,
    });
    await cancel.focus();
    await page.keyboard.press('Enter');
    const exit = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keepEditing = exit.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
    });
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(reject).toBeChecked();
    await reject.focus();
    await page.keyboard.press('ArrowUp');
    await expect(approve).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(page.locator('#case-notes')).toBeFocused();
    await expect(page.locator('#case-notes')).not.toHaveAttribute('aria-required', 'true');
    const notes = page.locator('#case-notes');
    const pasted = `  ${'x'.repeat(1000)}!  `;
    await page.keyboard.insertText(pasted);
    await expect(notes).toHaveValue(pasted);
    await expect(notes).toHaveAttribute('aria-invalid', 'true');
    await expect(review).toBeDisabled();
    await notes.evaluate((field: HTMLTextAreaElement) => field.form?.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(decisions).toHaveLength(0);
    await notes.fill(`  ${'x'.repeat(1000)}  `);
    await expect(review).toBeEnabled();
    await expect(notes).not.toHaveAttribute('aria-invalid', 'true');
    await notes.fill('Evidence checked');
    const numbers = new Intl.NumberFormat(locale);
    await expect(page.locator('#case-notes-help').locator('..').locator('bdi')).toHaveText(
      `${numbers.format('Evidence checked'.length)} / ${numbers.format(1000)}`
    );
    await review.scrollIntoViewIfNeeded();
    await page.screenshot({
      scale: 'css',
      path: `/tmp/barghsa-crm-correction-review-${locale}-${darkMode ? 'dark' : 'light'}-${testInfo.project.name}.png`,
    });
    if (locale === 'fa' && !darkMode && testInfo.project.name === 'chromium') {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
      const context = await page.getByRole('article').boundingBox();
      const decisionForm = await page.locator('form:has(#case-notes)').boundingBox();
      expect(Math.abs(context!.y - decisionForm!.y)).toBeLessThan(3);
      expect(decisionForm!.x + decisionForm!.width).toBeLessThan(context!.x);
      await page.screenshot({
        scale: 'css',
        path: '/tmp/barghsa-form-review/crm-review-route-desktop-after.png',
      });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await page.keyboard.press('Tab');
    if (await cancel.evaluate((element) => document.activeElement === element)) {
      await page.keyboard.press('Tab');
    }
    await expect(review).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading').first()).toBeFocused();
    await expect(dialog).toContainText(caseId);
    await expect(dialog.getByText('Original', { exact: true })).toBeVisible();
    await expect(dialog.getByText(item.requestedValue, { exact: true })).toBeVisible();
    await expect(dialog.getByText(item.reason, { exact: true })).toBeVisible();
    await expect(dialog.getByText('Evidence checked', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(review).toBeFocused();
    expect(decisions).toEqual([]);
    await page.keyboard.press('Enter');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(decisions).toHaveLength(1);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeFocused();
    legacy = true;
    await page
      .getByRole('button', { name: crmText('crm.list.refresh', locale), exact: true })
      .click();
    await expect(review).toBeDisabled();
    await expect(
      page.getByText(
        locale === 'fa' ? 'نسخه ثابت مدارک در دسترس نیست.' : 'Fixed evidence is unavailable.',
        { exact: false }
      )
    ).toBeVisible();
    await expect(evidence).toHaveCount(0);
    await reject.check();
    await expect(page.locator('#case-notes')).toHaveAttribute('aria-required', 'true');
    await expect(review).toBeDisabled();
    await page.locator('#case-notes').fill('Resubmit evidence');
    await expect(review).toBeEnabled();
    await review.click();
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(decisions).toHaveLength(2);
    await expect(heading).toBeFocused();
    closed = true;
    await page
      .getByRole('button', { name: crmText('crm.list.refresh', locale), exact: true })
      .click();
    await expect(page.locator('#case-decision')).toHaveCount(0);
    expect(decisions).toHaveLength(2);
  });

for (const locale of ['en', 'fa'] as const)
  test(`correction decisions require the selected case and matching acknowledgement (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    await page.clock.install();
    let detailAttempt = 0;
    let saves = 0;
    const bodies: unknown[] = [];
    const detail = {
      ...item,
      currentValue: 'Original',
      evidenceUrls: ['verification-evidence/fixed'],
      evidenceDownloadUrls: ['https://storage.example.test/fixed'],
      reviewerNotes: null,
      viewer: { userId: 'reviewer', canReview: true },
    };
    await page.route('**/api/crm/verification-cases?*', (route) =>
      route.fulfill({
        json: {
          cases: [item],
          total: 1,
          viewer: { userId: 'reviewer', canCreate: false, canReview: true },
        },
      })
    );
    await page.route(`**/api/crm/verification-cases/${caseId}`, (route) => {
      const invalid = [
        { ...detail, id: profileId },
        { ...detail, profileId: caseId },
      ];
      return route.fulfill({ json: invalid[detailAttempt++] ?? detail });
    });
    const expected = { success: true, id: caseId, profileId, status: 'Approved' };
    const stalled = Symbol('stalled correction decision');
    const invalid = [
      stalled,
      null,
      {},
      { ...expected, success: false },
      { ...expected, id: profileId },
      { ...expected, profileId: caseId },
      { ...expected, status: 'Rejected' },
    ];
    await page.route(`**/api/crm/verification-cases/${caseId}/status`, (route) => {
      bodies.push(route.request().postDataJSON());
      const result = saves < invalid.length ? invalid[saves] : expected;
      saves++;
      if (result === stalled) return;
      return route.fulfill({
        status: 200,
        body: JSON.stringify(result),
        contentType: 'application/json',
      });
    });
    await page.goto('/admin/crm/corrections');
    const open = page.getByRole('link', {
      name: locale === 'fa' ? 'بررسی درخواست' : 'Review case',
      exact: true,
    });
    const review = page.getByRole('button', {
      name: locale === 'fa' ? 'بررسی تصمیم' : 'Review decision',
      exact: true,
    });
    await open.click();
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(review).toHaveCount(0);
      await page
        .getByRole('button', { name: crmText('crm.corrections.detailRetry', locale), exact: true })
        .click();
    }
    await expect(page.getByText('Original', { exact: true })).toBeVisible();
    await page.locator('#case-notes').fill('Evidence checked');
    await review.click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    for (let attempt = 0; attempt < invalid.length; attempt++) {
      await confirm.click();
      await expect.poll(() => saves).toBe(attempt + 1);
      if (invalid[attempt] === stalled) await page.clock.fastForward(15_001);
      await expect(dialog).toHaveCount(0);
      await expect(
        page
          .locator('main')
          .getByRole('alert')
          .filter({ hasText: confirmationText('unconfirmed', locale) })
      ).toBeVisible();
      await expect(
        page.getByText(confirmationText('unconfirmed', locale), { exact: true })
      ).toHaveCount(1);
      await expect(review).toBeDisabled();
      await expect(page.locator('#case-notes')).toHaveValue('Evidence checked');
      await page
        .getByRole('button', { name: crmText('crm.list.refresh', locale), exact: true })
        .click();
      await expect(review).toBeEnabled();
      expect(saves).toBe(attempt + 1);
      await review.click();
    }
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(bodies).toEqual(
      Array.from({ length: invalid.length + 1 }, () => ({
        decision: 'Approved',
        reviewerNotes: 'Evidence checked',
      }))
    );
  });

for (const locale of ['en', 'fa'])
  test(`correction creation follows profile permission and recovers from profile errors (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    let allowed = false;
    let archived = false;
    let profileStatus = 200;
    await page.route(`**/api/crm/profiles/${profileId}`, (route) =>
      route.fulfill({
        status: profileStatus,
        json: {
          profile: { id: profileId, profileType: 'INDIVIDUAL', archived },
          viewerPermissions: { canEditIdentity: allowed },
        },
      })
    );
    await page.route('**/api/crm/verification-cases?*', (route) =>
      route.fulfill({
        json: {
          cases: [],
          total: 0,
          viewer: { userId: 'viewer', canCreate: true, canReview: false },
        },
      })
    );
    await page.goto(`/admin/crm/profiles/${profileId}/corrections/new`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const refresh = page.getByRole('button', {
      name: locale === 'fa' ? 'تازه‌سازی' : 'Refresh',
      exact: true,
    });
    await expect(page.locator('#case-status')).toHaveCount(0);
    await expect(page.locator('#correction-value')).toHaveCount(0);
    allowed = true;
    await refresh.click();
    await expect(page.locator('#correction-value')).toBeVisible();
    profileStatus = 503;
    await refresh.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('#correction-value')).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: crmText('crm.corrections.upload', locale),
        exact: true,
      })
    ).toBeDisabled();
    profileStatus = 200;
    await refresh.click();
    await expect(page.locator('#correction-value')).toBeVisible();
    archived = true;
    await refresh.click();
    await expect(page.locator('#correction-value')).toHaveCount(0);
    archived = false;
    allowed = false;
    await refresh.click();
    await expect(page.locator('#correction-value')).toHaveCount(0);
  });
