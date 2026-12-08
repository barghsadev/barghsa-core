import { test, expect } from './coverage-fixture';
import type { Locator } from '@playwright/test';
import { approveRiskConfirmation } from './confirmation-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { cookieResponse } from './cookie-response';
import { t } from '@barghsa/i18n/admin-ui';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import {
  knowledgeBase,
  knowledgeGroup,
  policyEntry,
  policyGroup,
} from '../src/test/knowledge-policy-fixtures';
import AxeBuilder from '@axe-core/playwright';

test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true])
    test(`knowledge, policy and group editors own feedback and verify saves (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const number = new Intl.NumberFormat(locale);
      const descriptionCount = (value: string) =>
        `${number.format(value.length)} / ${number.format(2000)}`;
      const kbText = (key: string) => t(`admin.kb.${key}`, locale),
        policyText = (key: string) => t(`admin.policies.${key}`, locale),
        copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
          knowledgePolicyFormText(key, locale),
        button = (name: string) => page.getByRole('button', { name, exact: true });
      const invalid = (field: string) => ({
        status: 400,
        json: {
          error: {
            code: 'VALIDATION:INPUT:INVALID',
            fields: [field],
            message: 'private-server-value',
          },
        },
      });
      const review = () =>
        page.getByRole('dialog').getByRole('region', { name: copy('reviewFields') });
      const confirm = async (risk?: 'destructive') => {
        if (risk) await approveRiskConfirmation(page, locale, risk);
        const dialog = page.getByRole('dialog');
        await dialog.locator('button[type=submit]').click();
        await expect(dialog).toHaveCount(0);
      };
      const verifyDescriptionLimit = async (
        field: Locator,
        disclosure: Locator,
        saveName: string,
        original: string
      ) => {
        const pasted = 'Knowledge and policy for billing. '.repeat(65).slice(0, 2000) + ' END';
        await field.fill('');
        await page.keyboard.insertText(pasted);
        await expect(field).toHaveValue(pasted);
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveAccessibleDescription(
          `${copy('description')} ${descriptionCount(pasted)}`
        );
        await disclosure.click();
        await expect(disclosure).toHaveAccessibleDescription(copy('description'));
        await button(saveName).click();
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(pasted);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await field.fill(original);
        await expect(field).not.toHaveAttribute('aria-invalid', 'true');
      };
      let kb: Record<string, unknown> = { ...knowledgeBase },
        kbStatus = 200,
        verified = false;
      const kbWrites: Record<string, unknown>[] = [];
      const apiWrites: Record<string, unknown>[] = [];
      await page.route('**/api/admin/knowledge-bases', (route) =>
        route.fulfill({
          status: kbStatus,
          json: kbStatus === 200 ? [kb] : {},
        })
      );
      await page.route(`**/api/admin/knowledge-bases/${knowledgeBase.id}`, (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({
            status: kbStatus,
            json: kbStatus === 200 ? { ...kb, documents: [] } : {},
          });
        const body = route.request().postDataJSON();
        if (body.sourceType === 'api') {
          apiWrites.push(body);
          return route.fulfill(invalid('sourceUrl'));
        }
        kbWrites.push(body);
        if (kbWrites.length === 1) return route.fulfill(invalid('chunkSize'));
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        expect(route.request().headers()['x-csrf-token']).toBe('knowledge-policy-fresh');
        kb = { ...kb, ...body };
        if (kbWrites.length === 3) {
          kbStatus = 503;
          return route.fulfill({ json: { id: knowledgeBase.id } });
        }
        return route.fulfill({ json: kb });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return cookieResponse(route, {
          json: { verified: true },
          headers: {
            'Set-Cookie': 'barghsa_csrf=knowledge-policy-fresh; Path=/; SameSite=Lax',
          },
        });
      });
      await page.route('**/api/admin/kb-groups', (route) =>
        route.fulfill({ json: [knowledgeGroup] })
      );
      await page.goto('/admin/knowledge-bases');
      await page
        .getByRole('link', { name: `${kbText('edit')} ${knowledgeBase.title}`, exact: true })
        .click();
      const kbDescription = page.locator('#kb-description');
      const kbDescriptionToggle = page
        .locator('details')
        .filter({ has: kbDescription })
        .locator('summary');
      await expect(kbDescription).toBeHidden();
      await expect(kbDescriptionToggle).toHaveAccessibleDescription(knowledgeBase.description);
      await kbDescriptionToggle.press('Enter');
      await expect(kbDescription).toHaveAccessibleDescription(
        `${copy('knowledgeDescription')} ${descriptionCount(knowledgeBase.description)}`
      );
      await verifyDescriptionLimit(
        kbDescription,
        kbDescriptionToggle,
        kbText('save'),
        knowledgeBase.description
      );
      expect(kbWrites).toHaveLength(0);
      await kbDescriptionToggle.click();
      const kbTitle = page.locator('#kb-title'),
        size = page.locator('#kb-chunk-size'),
        overlap = page.locator('#kb-chunk-overlap'),
        source = page.locator('#kb-source-url'),
        indexing = page.locator('#kb-indexing'),
        adjustPassages = indexing.locator('summary');
      await expect(size).toBeHidden();
      await expect(page.locator('#kb-embedding-model')).toHaveAccessibleDescription(
        copy('embeddingModelHint')
      );
      await expect(adjustPassages).toHaveAccessibleName(copy('adjustPassageSize'));
      await expect(adjustPassages).toHaveAccessibleDescription(/800|۸۰۰/);
      await adjustPassages.press('Enter');
      await expect(size).toBeVisible();
      for (const field of [
        kbTitle,
        size,
        overlap,
        page.locator('#kb-audience'),
        page.getByRole('radiogroup', { name: kbText('sourceType'), exact: true }),
      ]) {
        await expect(field).toHaveAccessibleName(/\S/);
        await expect(field).toHaveAttribute('aria-required', 'true');
      }
      await expect(page.locator('#kb-audience')).toHaveAccessibleDescription(
        kbText('audienceHelp')
      );
      await expect(page.locator('#kb-embedding-model')).not.toHaveAttribute(
        'aria-required',
        'true'
      );
      await kbTitle.fill('');
      await button(kbText('save')).click();
      await expect(kbTitle).toBeFocused();
      await expect(kbTitle).toHaveAttribute('aria-invalid', 'true');
      await expect(kbTitle).toHaveAccessibleDescription(copy('title'));
      expect(kbWrites).toHaveLength(0);
      await kbTitle.fill('Keep local knowledge');
      kb = { ...kb, title: 'Changed stored knowledge' };
      await button(kbText('refresh')).click();
      await expect(page.getByText(copy('changed'), { exact: true })).toBeVisible();
      await expect(kbTitle).toHaveValue('Keep local knowledge');
      await expect(button(kbText('save'))).toBeDisabled();
      await button(copy('reset')).click();
      await expect(kbTitle).toHaveValue('Changed stored knowledge');
      await size.fill('');
      await adjustPassages.press('Enter');
      await expect(size).toBeHidden();
      await button(kbText('save')).click();
      await expect(size).toBeFocused();
      await size.fill(locale === 'fa' ? '۸۰۰' : '800');
      await overlap.fill(locale === 'fa' ? '١٠٠' : '100');
      const files = page.getByRole('radio', { name: copy('sourceFilesChoice'), exact: true });
      const webPages = page.getByRole('radio', { name: copy('sourceWebChoice'), exact: true });
      const api = page.getByRole('radio', { name: copy('sourceApiChoice'), exact: true });
      await expect(webPages).toBeChecked();
      await expect(source).toHaveValue(knowledgeBase.sourceConfig.urls[0]!);
      await expect(files).toBeVisible();
      await expect(webPages).toBeVisible();
      await expect(api).toBeVisible();
      await api.check();
      await expect(source).toHaveValue('');
      await expect(source).toHaveAttribute('aria-required', 'true');
      await expect(source).toHaveAccessibleName(kbText('sourceApi'));
      await expect(source).toHaveAccessibleDescription(copy('apiSourceHint'));
      await source.fill('https://one.example.test https://two.example.test');
      await button(kbText('save')).click();
      await expect(source).toBeFocused();
      await expect(source).toHaveAttribute('aria-invalid', 'true');
      await expect(source).toHaveAccessibleDescription(
        `${copy('apiSourceUrl')} ${copy('apiSourceHint')}`
      );
      await page.screenshot({ path: info.outputPath('knowledge-source-url-feedback.png') });
      await source.fill('https://api.example.test/help');
      await expect(source).toHaveAccessibleDescription(copy('apiSourceHint'));
      await button(kbText('save')).click();
      await expect(review().getByText('https://guide.example.test', { exact: true })).toBeVisible();
      await expect(
        review().getByText('https://api.example.test/help', { exact: true })
      ).toBeVisible();
      await expect(review().getByText(kbText('chunkSize'), { exact: true })).toHaveCount(0);
      expect(apiWrites).toHaveLength(0);
      await confirm();
      expect(apiWrites).toHaveLength(1);
      expect(apiWrites[0]?.sourceConfig).toEqual({ apiUrl: 'https://api.example.test/help' });
      await expect(source).toBeFocused();
      await expect(source).toHaveAccessibleDescription(
        `${copy('apiSourceUrl')} ${copy('apiSourceHint')}`
      );
      await files.check();
      await expect(source).toHaveCount(0);
      await expect(page.locator('#kb-document-source-help')).toHaveText(copy('sourceFilesNext'));
      await files.press('ArrowDown');
      await expect(webPages).toBeChecked();
      await expect(source).toHaveAccessibleName(copy('sourceWebAddresses'));
      await expect(source).toHaveAttribute('aria-required', 'true');
      await expect(source).toHaveValue(knowledgeBase.sourceConfig.urls[0]!);
      await expect(source).toHaveAccessibleDescription(
        `${copy('webSourceExample')} ${copy('urlRowsHelp')}`
      );
      await source.fill('');
      await button(kbText('save')).click();
      await expect(source).toBeFocused();
      await expect(source).toHaveAccessibleDescription(
        `${copy('sourceUrl')} ${copy('webSourceExample')} ${copy('urlRowsHelp')}`
      );
      await source.fill('https://one.example.test');
      await source.press('Enter');
      const secondAddress = page.locator('#kb-source-url-2');
      await expect(secondAddress).toBeFocused();
      await expect(secondAddress).toHaveAccessibleName(
        copy('webAddressNumber').replace('{number}', new Intl.NumberFormat(locale).format(2))
      );
      await secondAddress.fill('http://two.example.test');
      await button(kbText('save')).click();
      await expect(secondAddress).toBeFocused();
      await expect(secondAddress).toHaveAttribute('aria-invalid', 'true');
      await expect(secondAddress).toHaveAccessibleDescription(
        `${copy('sourceUrl')} ${copy('webSourceExample')} ${copy('urlRowsHelp')}`
      );
      await expect(source).not.toHaveAttribute('aria-invalid', 'true');
      await expect(source).toHaveAccessibleDescription(
        `${copy('webSourceExample')} ${copy('urlRowsHelp')}`
      );
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(kbWrites).toHaveLength(0);
      await secondAddress.fill('https://two.example.test');
      await expect(secondAddress).not.toHaveAttribute('aria-invalid', 'true');
      await button(copy('editPastedList')).click();
      const pasted = page.locator('textarea#kb-source-url');
      const firstWebAddress = 'https://one.example.test';
      const brokenWebAddress = 'http://two.example.test';
      const fixedWebAddress = 'https://two.example.test';
      await pasted.fill([firstWebAddress, '', brokenWebAddress].join('\n'));
      await button(kbText('save')).click();
      await expect(pasted).toBeFocused();
      await expect(page.locator('#kb-source-url-line-error')).toHaveText(
        copy('listInvalidWebLine').replace('{number}', number.format(3))
      );
      await expect(pasted).toHaveAttribute('aria-describedby', /kb-source-url-line-error/);
      await button(copy('selectListLine')).click();
      await expect(pasted).toBeFocused();
      await expect(pasted).toHaveValue([firstWebAddress, '', brokenWebAddress].join('\n'));
      await page.keyboard.insertText(fixedWebAddress);
      await expect(pasted).toHaveValue([firstWebAddress, '', fixedWebAddress].join('\n'));
      await expect(page.locator('#kb-source-url-line-error')).toHaveCount(0);
      await button(copy('editIndividualItems')).click();
      expect(kbWrites).toHaveLength(0);
      await api.check();
      await expect(source).toHaveValue('https://api.example.test/help');
      await webPages.check();
      await expect(source).toHaveValue('https://one.example.test');
      await expect(secondAddress).toHaveValue('https://two.example.test');
      await adjustPassages.press('Enter');
      await expect(size).toBeHidden();
      await button(kbText('save')).click();
      await confirm();
      await expect(size).toBeFocused();
      await expect(size).toHaveAttribute('aria-invalid', 'true');
      await expect(size).toHaveAccessibleDescription(copy('chunkSize'));
      await expect(source).toHaveValue('https://one.example.test');
      await expect(secondAddress).toHaveValue('https://two.example.test');
      await expect(page.locator('main[data-area=admin]')).not.toContainText('private-server-value');
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath('knowledge-field-feedback.png'),
        fullPage: true,
      });
      await button(kbText('save')).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog.locator('input[type=password]')).toBeVisible();
      await dialog.locator('input[type=password]').fill('Knowledge-password-123!');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(copy('uncertain'), { exact: true })).toBeVisible();
      await expect(button(copy('reset'))).toBeDisabled();
      await expect(button(kbText('cancel'))).toBeDisabled();
      await expect(button(kbText('save'))).toBeDisabled();
      await expect(source).toHaveValue('https://one.example.test');
      await expect(secondAddress).toHaveValue('https://two.example.test');
      kbStatus = 200;
      await button(kbText('refresh')).click();
      await expect(button(copy('reset'))).toBeEnabled();
      await button(copy('reset')).click();
      await button(kbText('save')).click();
      await confirm();
      await expect(kbTitle).toHaveCount(0);
      expect(kbWrites).toEqual(
        Array(4).fill({
          title: 'Changed stored knowledge',
          description: knowledgeBase.description,
          audience: 'admin',
          sourceType: 'url',
          sourceConfig: { urls: ['https://one.example.test', 'https://two.example.test'] },
          chunkingStrategy: { size: 800, overlap: 100 },
          vectorEmbeddingModel: null,
        })
      );

      let policy: Record<string, unknown> = { ...policyEntry };
      const policyWrites: Record<string, unknown>[] = [];
      await page.route('**/api/admin/policies', (route) => route.fulfill({ json: [policy] }));
      await page.route(`**/api/admin/policies/${policyEntry.id}`, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: policy });
        const body = route.request().postDataJSON();
        policyWrites.push(body);
        if (policyWrites.length === 2) return route.fulfill(invalid('maxRequests'));
        policy = { ...policy, ...body };
        return route.fulfill({ json: policy });
      });
      await page.route('**/api/admin/policy-groups', (route) =>
        route.fulfill({ json: [policyGroup] })
      );
      await page.goto('/admin/policies');
      await page
        .getByRole('link', { name: `${policyText('edit')} ${policyEntry.title}`, exact: true })
        .click();
      const policyDescription = page.locator('#policy-description');
      const policyDescriptionToggle = page
        .locator('details')
        .filter({ has: policyDescription })
        .locator('summary');
      await expect(policyDescription).toBeHidden();
      await expect(policyDescriptionToggle).toHaveAccessibleDescription(policyEntry.description);
      await policyDescriptionToggle.press('Enter');
      await expect(policyDescription).toHaveAccessibleDescription(
        `${copy('policyDescription')} ${descriptionCount(policyEntry.description)}`
      );
      await verifyDescriptionLimit(
        policyDescription,
        policyDescriptionToggle,
        policyText('save'),
        policyEntry.description
      );
      expect(policyWrites).toHaveLength(0);
      await policyDescriptionToggle.click();
      const priority = page.locator('#policy-priority'),
        enabled = page.getByRole('checkbox', { name: policyText('enabled'), exact: true });
      for (const id of ['policy-title', 'policy-type', 'policy-priority', 'policy-items']) {
        const field = page.locator(`#${id}`);
        await expect(field).toHaveAccessibleName(/\S/);
        await expect(field).toHaveAttribute('aria-required', 'true');
      }
      const items = page.locator('#policy-items');
      const type = page.locator('#policy-type');
      const requests = page.locator('#policy-max-requests');
      await type.selectOption('rate_limit');
      await requests.fill('45');
      await type.selectOption('allowed_topics');
      await button(policyText('cancel')).click();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      await leave.getByRole('button', { name: formNavigationText('keepEditing', locale) }).click();
      await type.selectOption('rate_limit');
      await expect(requests).toHaveValue('45');
      await type.selectOption('allowed_topics');
      const itemHelp = `${copy('topicMatchHelp')} ${copy('phraseCaseHelp')} ${copy('topicExample')} ${copy('policyRowsHelp')}`;
      await expect(items).toHaveAccessibleDescription(itemHelp);
      await items.fill('');
      await button(policyText('save')).click();
      await expect(items).toBeFocused();
      await expect(items).toHaveAccessibleDescription(`${copy('items')} ${itemHelp}`);
      expect(policyWrites).toHaveLength(0);
      await items.fill('energy');
      await priority.fill('1.5');
      await button(policyText('save')).click();
      await expect(priority).toBeFocused();
      await expect(priority).toHaveAccessibleDescription(
        `${copy('priority')} ${policyText('priorityHelp')}`
      );
      await priority.fill(locale === 'fa' ? '۱۲' : '12');
      const sign = button(copy('negativePriority'));
      await expect(sign).toHaveAttribute('aria-pressed', 'false');
      await sign.press('Space');
      await expect(sign).toHaveAttribute('aria-pressed', 'true');
      await expect(priority).toHaveValue(locale === 'fa' ? '-۱۲' : '-12');
      expect(policyWrites).toHaveLength(0);
      await enabled.uncheck();
      await type.selectOption('output_format');
      const formats = page.getByRole('radiogroup', { name: policyText('format'), exact: true });
      await expect(formats).toHaveAttribute('aria-required', 'true');
      await expect(formats).toHaveAccessibleDescription(copy('formatPlainHelp'));
      await expect(items).toHaveCount(0);
      await type.selectOption('allowed_topics');
      await expect(items).toHaveValue('energy');
      await type.selectOption('response_style');
      await expect(page.locator('#policy-tone')).toHaveAttribute('aria-required', 'true');
      await expect(page.locator('#policy-language')).not.toHaveAttribute('aria-required', 'true');
      await expect(page.locator('#policy-length')).not.toHaveAttribute('aria-required', 'true');
      await page.locator('#policy-tone').fill('Friendly');
      await expect(page.locator('#policy-tone')).toHaveAccessibleDescription(copy('toneExample'));
      const language = page.getByRole('combobox', { name: copy('responseLanguage'), exact: true });
      await language.selectOption('custom');
      const customLanguage = page.getByRole('textbox', {
        name: copy('customLanguage'),
        exact: true,
      });
      await expect(customLanguage).toHaveAttribute('aria-required', 'true');
      await button(policyText('save')).click();
      await expect(customLanguage).toBeFocused();
      await expect(customLanguage).toHaveAccessibleDescription(
        `${copy('language')} ${copy('languageExample')}`
      );
      expect(policyWrites).toHaveLength(0);
      await customLanguage.fill('Kurdish');
      await language.selectOption('en');
      await language.selectOption('custom');
      await expect(customLanguage).toHaveValue('Kurdish');
      await type.selectOption('rate_limit');
      await expect(requests).toHaveValue('45');
      await type.selectOption('response_style');
      await expect(customLanguage).toHaveValue('Kurdish');
      await language.selectOption('');
      await expect(customLanguage).toHaveCount(0);
      await page.getByRole('checkbox', { name: policyText('requireSources'), exact: true }).check();
      await expect(enabled).not.toBeChecked();
      await button(policyText('save')).click();
      await expect(review().getByText(policyText('disabled'), { exact: true })).toBeVisible();
      await expect(review().getByText(policyText('response_style'), { exact: true })).toBeVisible();
      await expect(review().getByText('Friendly', { exact: true })).toBeVisible();
      await expect(review().getByText('energy', { exact: true })).toBeVisible();
      expect(policyWrites).toHaveLength(0);
      await confirm('destructive');
      await expect(page.locator('#policy-tone')).toHaveCount(0);
      expect(policyWrites[0]).toEqual({
        title: policyEntry.title,
        description: policyEntry.description,
        policyType: 'response_style',
        enabled: false,
        priority: -12,
        rules: { tone: 'Friendly', requireSources: true },
      });
      await page
        .getByRole('link', { name: `${policyText('edit')} ${policyEntry.title}`, exact: true })
        .click();
      await expect(
        page.getByRole('checkbox', { name: policyText('requireSources'), exact: true })
      ).toBeChecked();
      await expect(enabled).not.toBeChecked();
      await type.selectOption('rate_limit');
      await expect(page.locator('#policy-tone')).toHaveCount(0);
      await expect(requests).toHaveValue('10');
      await expect(requests).toHaveAttribute('aria-required', 'true');
      await expect(page.locator('#policy-window-seconds')).toHaveAttribute('aria-required', 'true');
      await requests.fill('');
      await button(policyText('save')).click();
      await expect(requests).toBeFocused();
      await requests.fill(locale === 'fa' ? '۱۰' : '10');
      await page.locator('#policy-window-seconds').fill(locale === 'fa' ? '٦٠' : '60');
      await button(policyText('save')).click();
      await confirm('destructive');
      await expect(requests).toBeFocused();
      await expect(requests).toHaveAttribute('aria-invalid', 'true');
      await expect(requests).toHaveAccessibleDescription(copy('maxRequests'));
      await expect(enabled).not.toBeChecked();
      await expect(page.locator('main[data-area=admin]')).not.toContainText('private-server-value');
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: info.outputPath('policy-field-feedback.png'), fullPage: true });
      await button(policyText('save')).click();
      await confirm('destructive');
      await expect(requests).toHaveCount(0);
      expect(policyWrites.slice(1)).toEqual(
        Array(2).fill({
          title: policyEntry.title,
          description: policyEntry.description,
          policyType: 'rate_limit',
          enabled: false,
          priority: -12,
          rules: { maxRequests: 10, windowSeconds: 60 },
        })
      );

      for (const group of [
        {
          path: 'kb-groups',
          pagePath: 'knowledge-bases',
          field: 'kb',
          row: knowledgeGroup,
          text: kbText,
        },
        {
          path: 'policy-groups',
          pagePath: 'policies',
          field: 'policy',
          row: policyGroup,
          text: policyText,
        },
      ]) {
        const writes: Record<string, unknown>[] = [];
        await page.route(`**/api/admin/${group.path}`, (route) => {
          if (route.request().method() === 'GET') return route.fulfill({ json: [group.row] });
          const body = route.request().postDataJSON();
          writes.push(body);
          return route.fulfill(
            writes.length === 1
              ? invalid('title')
              : { status: 201, json: { ...group.row, ...body } }
          );
        });
        await page.goto(`/admin/${group.pagePath}`);
        await button(group.text(group.path)).click();
        await page.getByRole('link', { name: group.text('addGroup'), exact: true }).click();
        const title = page.locator(`#${group.field}-title`);
        await expect(title).toHaveAttribute('aria-required', 'true');
        await button(group.text('save')).click();
        await expect(title).toBeFocused();
        await expect(title).toHaveAttribute('aria-invalid', 'true');
        await title.fill('New group');
        const description = page.locator(`#${group.field}-description`);
        const descriptionToggle = page
          .locator('details')
          .filter({ has: description })
          .locator('summary');
        await expect(description).toBeHidden();
        await expect(descriptionToggle).toHaveAccessibleDescription(copy('groupDescription'));
        await descriptionToggle.press('Enter');
        await expect(description).toHaveCSS('direction', locale === 'fa' ? 'rtl' : 'ltr');
        await description.fill('Group description');
        await expect(description).toHaveCSS('direction', 'ltr');
        await expect(description).toHaveAccessibleDescription(
          `${copy('groupDescription')} ${descriptionCount('Group description')}`
        );
        await verifyDescriptionLimit(
          description,
          descriptionToggle,
          group.text('save'),
          'Group description'
        );
        expect(writes).toHaveLength(0);
        await descriptionToggle.click();
        await expect(descriptionToggle).toHaveAccessibleDescription('Group description');
        await button(group.text('save')).click();
        await expect(
          page.getByRole('dialog').getByRole('heading', { name: 'New group' })
        ).toBeVisible();
        await expect(review().getByText('Group description', { exact: true })).toBeVisible();
        expect(writes).toHaveLength(0);
        await confirm();
        await expect(title).toBeFocused();
        await expect(title).toHaveAttribute('aria-invalid', 'true');
        expect(
          (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
        ).toEqual([]);
        await button(group.text('save')).click();
        await confirm();
        await expect(title).toHaveCount(0);
        expect(writes).toEqual(
          Array(2).fill({ title: 'New group', description: 'Group description' })
        );
      }
    });
