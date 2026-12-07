import { test, expect, type Route } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { contractTemplatesText } from '@barghsa/i18n/contract-templates';
import { contentFormText } from '@barghsa/i18n/content-forms';
import { adminTosText } from '../src/pages/admin-tos-text';
import { TERMS_CONTENT_MAX_LENGTH } from '@barghsa/shared/admin';
import { termsVersion } from '../src/test/content-catalogue-fixtures';
import {
  contractTemplate,
  contractTemplateDetail,
  templateId,
} from '../src/test/contract-settings-fixtures';
import AxeBuilder from '@axe-core/playwright';
import { measureControlContrast } from './control-contrast';

test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const) {
  test(`a new terms draft can copy both published translations (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const text = adminTosText(locale);
    const draft = termsVersion();
    const published = {
      ...draft,
      id: 'published-one',
      versionId: 'v1',
      status: 'published',
      isActive: true,
      publishedAt: '2026-10-01T00:00:00Z',
      contentFa: '## متن شرایط\nشرایط فعلی را بررسی کنید.',
      contentEn: '| Item | Term |\n| --- | --- |\n| Service | Current terms |',
    };
    const writes: unknown[] = [];
    let saved = draft;
    await page.route('**/api/admin/tos/versions', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [published] });
      const body = route.request().postDataJSON();
      writes.push(body);
      saved = { ...draft, ...body };
      return route.fulfill({ status: 201, json: saved });
    });
    await page.route(`**/api/admin/tos/versions/${draft.id}`, (route) =>
      route.fulfill({ json: saved })
    );
    await page.goto('/admin/tos/versions/new');
    const form = page.getByRole('form', { name: text.createNewDraft, exact: true });
    const id = form.getByRole('textbox', { name: text.versionId, exact: true });
    const persianTab = form.getByRole('tab', { name: text.persian, exact: true });
    const englishTab = form.getByRole('tab', { name: text.english, exact: true });
    const persian = form.getByRole('textbox', { name: text.persian, exact: true });
    const english = form.getByRole('textbox', { name: text.english, exact: true });
    const copy = form.getByRole('button', { name: text.copyPublishedText, exact: true });

    await id.fill('v2');
    await persianTab.click();
    await persian.fill('نوشته جدید');
    await expect(copy).toHaveCount(0);
    await expect(persian).toHaveText('نوشته جدید');
    await persian.fill('');
    await copy.press('Enter');
    await expect(persianTab).toBeFocused();
    await expect(persian).toContainText('شرایط فعلی را بررسی کنید.');
    await expect(id).toHaveValue('v2');
    await expect(copy).toHaveCount(0);
    expect(writes).toEqual([]);

    await englishTab.click();
    await expect(english).toHaveValue(published.contentEn);
    const oversized = published.contentEn.padEnd(TERMS_CONTENT_MAX_LENGTH + 1, 'x');
    await english.fill(oversized);
    await expect(englishTab).toHaveAccessibleDescription(text.checkContent);
    await expect(english).toHaveAttribute('aria-invalid', 'true');
    await persianTab.click();
    await form.getByRole('button', { name: text.createDraft, exact: true }).click();
    await expect(english).toBeFocused();
    await expect(english).toHaveValue(oversized);
    expect(writes).toEqual([]);
    await english.fill(published.contentEn);
    await form.getByRole('button', { name: text.createDraft, exact: true }).click();
    await expect(page).toHaveURL(`/admin/tos/versions/${draft.id}`);
    expect(writes).toEqual([
      { versionId: 'v2', contentFa: published.contentFa, contentEn: published.contentEn },
    ]);
  });
}

for (const locale of ['en', 'fa'] as const)
  for (const operation of ['update', 'publish', 'discard'] as const) {
    test(`a stalled terms ${operation} requires current history (${locale})`, async ({ page }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      const text = adminTosText(locale);
      const draft = termsVersion();
      const base = '/api/admin/tos/versions';
      const updated = {
        ...draft,
        contentEn: 'Reviewed replacement terms',
        revision: 'b'.repeat(64),
      };
      const published = {
        ...draft,
        status: 'published' as const,
        isActive: true,
        changeType: 'major' as const,
        publishedAt: '2026-10-02T00:00:00Z',
      };
      let versions = [draft];
      const writes: Array<{ path: string; method: string; body: unknown }> = [];
      let held: Route | undefined;
      await page.route(`**${base}**`, (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() === 'GET')
          return route.fulfill({ json: url.pathname === base ? versions : versions[0] });
        writes.push({
          path: url.pathname + url.search,
          method: request.method(),
          body: request.postDataJSON(),
        });
        versions = operation === 'update' ? [updated] : operation === 'publish' ? [published] : [];
        held = route;
      });
      await page.goto('/admin/tos');
      const history = page.getByRole('list', { name: text.history, exact: true });
      const edit = history.getByRole('link', { name: text.edit, exact: true });
      const publish = history.getByRole('link', { name: text.publish, exact: true });
      const discard = history.getByRole('button', { name: text.discard, exact: true });
      const preview = page.getByRole('region', { name: text.publishTitle, exact: true });
      const english = page.getByRole('textbox', { name: text.english, exact: true });
      await expect(history).toBeVisible();
      if (operation === 'update') {
        await edit.click();
        await page.getByRole('tab', { name: text.english, exact: true }).click();
        const oversized = 'x'.repeat(TERMS_CONTENT_MAX_LENGTH + 1);
        await english.fill(oversized);
        await expect(english).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByText(text.contentTooLong, { exact: true })).toBeVisible();
        await page.getByRole('button', { name: text.updateDraft, exact: true }).click();
        await expect(english).toBeFocused();
        await expect(english).toHaveText(oversized);
        expect(writes).toEqual([]);
        await english.fill(updated.contentEn);
        await page.clock.install();
        await page.getByRole('button', { name: text.updateDraft, exact: true }).click();
      } else if (operation === 'publish') {
        await publish.click();
        await expect(
          preview.getByRole('region', { name: text.proposedVersion, exact: true })
        ).toContainText(locale === 'fa' ? draft.contentFa : draft.contentEn);
        await expect(
          preview.getByRole('region', { name: text.textChanges, exact: true })
        ).toHaveCount(0);
        const changeType = preview.getByRole('radiogroup', { name: text.changeType, exact: true });
        const minor = changeType.getByRole('radio', { name: text.minor, exact: true });
        const major = changeType.getByRole('radio', { name: text.major, exact: true });
        await expect(minor).toBeChecked();
        await expect(minor).toHaveAccessibleDescription(text.minorHelp);
        await expect(major).toHaveAccessibleDescription(text.majorHelp);
        expect(
          (await new AxeBuilder({ page }).include('[aria-labelledby=terms-change-type]').analyze())
            .violations
        ).toEqual([]);
        await minor.focus();
        await minor.press('ArrowDown');
        await expect(major).toBeChecked();
        await page.clock.install();
        await preview.getByRole('button', { name: text.publish, exact: true }).click();
      } else {
        await discard.click();
        await approveRiskConfirmation(page, locale, 'destructive');
        await page.clock.install();
        await page
          .getByRole('dialog', { name: text.confirmDiscard, exact: true })
          .getByRole('button', {
            name: confirmationText('confirm', locale),
            exact: true,
          })
          .click();
      }
      await expect.poll(() => !!held).toBe(true);
      await page.clock.fastForward(15_001);
      await expect(
        page.getByRole('alert').filter({ hasText: text.unconfirmedWrite })
      ).toBeVisible();
      if (operation === 'update') {
        await expect(
          page.getByRole('button', { name: text.updateDraft, exact: true })
        ).toBeDisabled();
      } else if (operation === 'publish') {
        await expect(page.getByRole('button', { name: text.publish, exact: true })).toHaveCount(0);
      } else {
        await expect(history.getByRole('button', { name: text.edit, exact: true })).toBeDisabled();
        await expect(
          history.getByRole('button', { name: text.publish, exact: true })
        ).toBeDisabled();
        await expect(discard).toBeDisabled();
      }
      await expect(preview).toHaveCount(0);
      const path = `${base}/${draft.id}`;
      expect(writes).toEqual([
        operation === 'update'
          ? {
              path,
              method: 'PUT',
              body: {
                expectedRevision: draft.revision,
                versionId: draft.versionId,
                contentFa: draft.contentFa,
                contentEn: updated.contentEn,
              },
            }
          : operation === 'publish'
            ? {
                path: `${path}/publish`,
                method: 'POST',
                body: { changeType: 'major', expectedRevision: draft.revision },
              }
            : { path: `${path}?expectedRevision=${draft.revision}`, method: 'DELETE', body: null },
      ]);
      await held!
        .fulfill(operation === 'discard' ? { status: 204 } : { json: versions[0] })
        .catch(() => {});
      await page.getByRole('button', { name: text.refresh, exact: true }).click();
      if (operation === 'update') {
        await expect(english).toContainText(updated.contentEn);
        await page.getByRole('button', { name: text.reloadDraft, exact: true }).click();
        await expect(
          page.getByRole('button', { name: text.updateDraft, exact: true })
        ).toBeEnabled();
      } else if (operation === 'publish') {
        await page.getByRole('main').getByRole('link', { name: text.view, exact: true }).click();
        await expect(page.getByRole('main')).toContainText(text.active);
        await expect(page.getByRole('link', { name: text.publish, exact: true })).toHaveCount(0);
      } else {
        await expect(page.getByRole('link', { name: text.newDraft, exact: true })).toBeEnabled();
        await expect(discard).toHaveCount(0);
      }
      expect(writes).toHaveLength(1);
    });
  }

for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`saved terms links and active formatting stay readable (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const text = adminTosText(locale);
      const finalClause = 'Send your support request from your account.';
      const draft = {
        ...termsVersion(),
        contentEn: [
          '[Barghsa help](https://example.test/help)',
          ...Array.from({ length: 20 }, (_, index) => `Account details clause ${index + 1}.`),
          finalClause,
        ].join('\n\n'),
      };
      await page.route('**/api/admin/tos/versions', (route) => route.fulfill({ json: [draft] }));
      await page.route(`**/api/admin/tos/versions/${draft.id}`, (route) =>
        route.fulfill({ json: draft })
      );
      await page.goto('/admin/tos');
      await expect(page.locator('html')).toHaveClass(dark ? /\bdark\b/ : /^(?!.*\bdark\b)/);
      await page.getByRole('link', { name: text.edit, exact: true }).click();
      await page.getByRole('tab', { name: text.english, exact: true }).click();
      const editor = page.getByRole('textbox', { name: text.english, exact: true });
      const link = editor.getByRole('link', { name: 'Barghsa help' });
      await expect(link).toHaveAttribute('href', 'https://example.test/help');
      const toolbar = page.getByRole('group', {
        name: `${text.english}: ${text.formatting}`,
        exact: true,
      });
      const bold = toolbar.getByRole('button', { name: text.bold, exact: true });
      await page.setViewportSize({ width: 320, height: 844 });
      await expect(bold).toBeVisible();
      expect(
        await toolbar.evaluate((group) => {
          const { left, right } = group.getBoundingClientRect();
          const boxes = Array.from(group.querySelectorAll('button'), (button) =>
            button.getBoundingClientRect()
          );
          return boxes.every(
            (box, index) =>
              box.left >= left &&
              box.right <= right &&
              boxes
                .slice(index + 1)
                .every(
                  (other) =>
                    box.left >= other.right ||
                    box.right <= other.left ||
                    box.top >= other.bottom ||
                    box.bottom <= other.top
                )
          );
        })
      ).toBe(true);
      await bold.click();
      await expect(bold).toHaveAttribute('aria-pressed', 'true');
      const measurements = [];
      for (const highContrast of [false, true]) {
        await page.locator('html').evaluate((root, enabled) => {
          if (enabled) root.dataset.contrast = 'more';
          else delete root.dataset.contrast;
        }, highContrast);
        const linkText = await measureControlContrast(link, 'text');
        const activeText = await measureControlContrast(bold, 'text');
        const activeBoundary = await measureControlContrast(bold, 'boundary');
        measurements.push({ highContrast, linkText, activeText, activeBoundary });
        expect.soft(linkText, `link, high contrast=${highContrast}`).toBeGreaterThanOrEqual(4.5);
        expect
          .soft(activeText, `active formatting text, high contrast=${highContrast}`)
          .toBeGreaterThanOrEqual(4.5);
        expect
          .soft(activeBoundary, `active formatting boundary, high contrast=${highContrast}`)
          .toBeGreaterThanOrEqual(3);
      }
      await info.attach('terms-editor-contrast', {
        body: JSON.stringify({ locale, dark, measurements }),
        contentType: 'application/json',
      });
      const last = editor.getByText(finalClause, { exact: true });
      await last.evaluate((clause) => clause.scrollIntoView({ block: 'nearest' }));
      await expect(last).toBeInViewport();
      await expect(toolbar).toBeInViewport();
      expect(await editor.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    });

    test(`content forms link rich-text feedback and preserve content (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const text = adminTosText(locale),
        word = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale);
      const termsWrites: unknown[] = [],
        templateWrites: unknown[] = [];
      let terms = [] as ReturnType<typeof termsVersion>[],
        template = { ...contractTemplate },
        invalid = true;
      await page.route('**/api/admin/tos/versions', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: terms });
        const body = route.request().postDataJSON();
        termsWrites.push(body);
        if (invalid)
          return route.fulfill({
            status: 400,
            json: { error: { fields: ['contentFa'], message: 'private-untrusted-content' } },
          });
        terms = [{ ...termsVersion(), ...body }];
        return route.fulfill({ status: 201, json: terms[0] });
      });
      await page.route(`**/api/admin/tos/versions/${termsVersion().id}`, (route) =>
        route.fulfill({ json: terms[0] })
      );
      await page.goto('/admin/tos');
      await page.getByRole('link', { name: text.newDraft, exact: true }).click();
      const form = page.locator('form'),
        id = page.locator('#admintospage-field-1'),
        fa = form.getByRole('textbox', { name: text.persian, exact: true }),
        en = form.getByRole('textbox', { name: text.english, exact: true });
      const languages = form.getByRole('tablist', { name: text.draftLanguage });
      const englishTab = languages.getByRole('tab', { name: text.english, exact: true });
      const persianTab = languages.getByRole('tab', { name: text.persian, exact: true });
      await englishTab.click();
      await expect(fa).toHaveCount(0);
      await en.fill('Retained English terms');
      const format = new Intl.NumberFormat(locale);
      const sizeDescription = (value: string) =>
        `${text.contentLength} ${format.format(value.length)} / ${format.format(TERMS_CONTENT_MAX_LENGTH)}`;
      await expect(en).toHaveAccessibleDescription(
        `${text.contentHelp} ${sizeDescription('Retained English terms')}`
      );
      await page.setViewportSize({ width: 390, height: 620 });
      await page.getByRole('main').evaluate((main) => main.scrollTo(0, 0));
      await expect(
        form.getByRole('button', { name: text.createDraft, exact: true })
      ).toBeInViewport({ ratio: 1 });
      await form.getByRole('button', { name: text.createDraft, exact: true }).click();
      await expect(id).toBeFocused();
      await expect(id).toHaveAttribute('aria-invalid', 'true');
      expect(termsWrites).toHaveLength(0);
      await id.fill('v2');
      await expect(id).toHaveAccessibleDescription(text.versionExample);
      await form.getByRole('button', { name: text.createDraft, exact: true }).click();
      await expect(fa).toBeFocused();
      await expect(persianTab).toHaveAttribute('aria-selected', 'true');
      await expect(fa).toHaveAttribute('aria-invalid', 'true');
      await expect
        .poll(() =>
          fa.evaluate((field) => {
            const actions = field.closest('form')?.querySelector('.record-editor-sticky-actions');
            return (
              !!actions &&
              field.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top
            );
          })
        )
        .toBe(true);
      await page.setViewportSize({ width: 390, height: 844 });
      await fa.fill('شرایط محلی');
      await persianTab.press('End');
      await expect(englishTab).toBeFocused();
      await englishTab.press('Enter');
      await expect(en).toContainText('Retained English terms');
      await form.getByRole('button', { name: text.createDraft, exact: true }).click();
      await expect(fa).toBeFocused();
      await expect(persianTab).toHaveAccessibleDescription(text.checkContent);
      await expect(form).not.toContainText('private-untrusted-content');
      expect(termsWrites).toHaveLength(1);
      await expect(fa).toHaveAccessibleDescription(
        `${text.contentHelp} ${sizeDescription('شرایط محلی')} ${contentFormText('contentFa', locale)}`
      );
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      if (locale === 'fa' && dark)
        await form.screenshot({ path: `/tmp/barghsa-terms-form-fa-dark-${info.project.name}.png` });
      invalid = false;
      await fa.fill('شرایط اصلاح‌شده');
      await form.getByRole('button', { name: text.createDraft, exact: true }).click();
      await expect(page).toHaveURL(`/admin/tos/versions/${termsVersion().id}`);
      await expect(form).toHaveCount(0);
      await expect(
        page.getByText(locale === 'fa' ? 'شرایط اصلاح‌شده' : 'Retained English terms', {
          exact: true,
        })
      ).toBeVisible();
      expect(termsWrites).toHaveLength(2);
      await page.route('**/api/admin/contract-templates', (route) =>
        route.fulfill({ json: [template] })
      );
      await page.route(`**/api/admin/contract-templates/${templateId}`, (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({ json: { ...contractTemplateDetail, ...template } });
        const body = route.request().postDataJSON();
        templateWrites.push(body);
        if (templateWrites.length === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                fields: ['description'],
                message: 'private-untrusted-content',
              },
            },
          });
        template = { ...template, ...body };
        return route.fulfill({ json: template });
      });
      await page.goto('/admin/contract-templates');
      await page
        .getByRole('link', { name: `${word('editor')} ${template.name}`, exact: true })
        .click();
      const name = page.locator('#template-name'),
        description = page.locator('#template-description');
      const descriptionToggle = page
        .locator('details')
        .filter({ has: description })
        .locator('summary');
      await expect(description).toBeHidden();
      await expect(descriptionToggle).toHaveAccessibleDescription(template.description);
      await descriptionToggle.press('Enter');
      await description.fill('Retained description');
      await descriptionToggle.click();
      await expect(description).toBeHidden();
      await expect(descriptionToggle).toHaveAccessibleDescription('Retained description');
      await name.fill(' ');
      await page.locator('form button[type=submit]').click();
      await expect(name).toBeFocused();
      expect(templateWrites).toHaveLength(0);
      await name.fill('Local contract template');
      await page.locator('form button[type=submit]').click();
      const confirm = () =>
        page
          .getByRole('dialog')
          .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
          .click();
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(description).toBeFocused();
      await expect(name).toHaveValue('Local contract template');
      await expect(description).toHaveValue('Retained description');
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && dark)
        await page.locator('form').screenshot({
          path: `/tmp/barghsa-contract-template-form-fa-dark-${info.project.name}.png`,
        });
      await description.fill('Corrected description');
      await page.locator('form button[type=submit]').click();
      await confirm();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(
        page
          .getByRole('main')
          .getByRole('heading', { name: 'Local contract template', exact: true })
      ).toBeVisible();
      expect(templateWrites).toHaveLength(2);
    });
  }
for (const locale of ['en', 'fa'] as const)
  test(`content unverified saves require recovery and reset (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const text = adminTosText(locale),
      word = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale);
    let writes = 0;
    await page.route('**/api/admin/tos/versions', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [] });
      writes++;
      return route.fulfill({ json: {} });
    });
    await page.goto('/admin/tos');
    await page.getByRole('link', { name: text.newDraft, exact: true }).click();
    await page.locator('#admintospage-field-1').fill('v2');
    const persianTab = page.getByRole('tab', { name: text.persian, exact: true });
    const englishTab = page.getByRole('tab', { name: text.english, exact: true });
    await persianTab.click();
    await page.getByRole('textbox', { name: text.persian, exact: true }).fill('شرایط');
    await englishTab.click();
    await page.getByRole('textbox', { name: text.english, exact: true }).fill('Retained terms');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('form button[type=submit]')).toBeDisabled();
    await expect.poll(() => writes).toBe(1);
    await expect(page.locator('form')).toContainText(contentFormText('unverified', locale));
    await page.getByRole('button', { name: text.refresh, exact: true }).click();
    await page.getByRole('button', { name: contentFormText('reset', locale), exact: true }).click();
    await expect(page.locator('#admintospage-field-1')).toHaveValue('');
    await persianTab.click();
    await expect(page.getByRole('textbox', { name: text.persian, exact: true })).toHaveText('');
    await englishTab.click();
    await expect(page.getByRole('textbox', { name: text.english, exact: true })).toHaveText('');
    await page.route('**/api/admin/contract-templates', (route) =>
      route.fulfill({ json: [contractTemplate] })
    );
    await page.route(`**/api/admin/contract-templates/${templateId}`, (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: contractTemplateDetail });
      writes++;
      return route.fulfill({ json: {} });
    });
    await page.goto('/admin/contract-templates');
    await page
      .getByRole('link', { name: `${word('editor')} ${contractTemplate.name}`, exact: true })
      .click();
    await page.locator('#template-name').fill('Retained name');
    await page.locator('form button[type=submit]').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog').locator('button[type=submit]')).toBeDisabled();
    await expect(page.locator('#template-name')).toHaveValue('Retained name');
    expect(writes).toBe(2);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: word('refresh'), exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: contentFormText('reset', locale), exact: true }).click();
    await expect(page.locator('#template-name')).toHaveValue(contractTemplate.name);
  });
