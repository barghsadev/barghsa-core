import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { cookieResponse } from './cookie-response';
import { aiModel } from '../src/test/ai-catalogue-fixtures';
import { t } from '@barghsa/i18n/admin-ui';
import { aiModelFormText } from '@barghsa/i18n/ai-model-forms';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`AI model and budget forms retain owned feedback and recover uncertain saves (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const label = (key: string) => t(`admin.aiModels.${key}`, locale);
      const copy = (key: Parameters<typeof aiModelFormText>[0]) => aiModelFormText(key, locale);
      const model = structuredClone(aiModel);
      let readStatus = 200,
        verified = false;
      const modelWrites: unknown[] = [],
        budgetWrites: unknown[] = [];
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
      await page.route('**/api/admin/ai-models', (route) =>
        route.fulfill({ status: readStatus, json: readStatus === 200 ? [model] : {} })
      );
      await page.route(`**/api/admin/ai-models/${model.id}`, (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({ status: readStatus, json: readStatus === 200 ? model : {} });
        const body = route.request().postDataJSON();
        modelWrites.push(body);
        if (modelWrites.length === 1) return route.fulfill(invalid('maxTokens'));
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        expect(route.request().headers()['x-csrf-token']).toBe('model-fresh');
        const publicBody = { ...body };
        delete publicBody.apiToken;
        Object.assign(model, {
          ...publicBody,
          apiTokenMasked: '********oken',
          isEnabled: false,
          status: 'unknown',
        });
        return route.fulfill({ json: model });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return cookieResponse(route, {
          json: { verified: true },
          headers: { 'Set-Cookie': 'barghsa_csrf=model-fresh; Path=/; SameSite=Lax' },
        });
      });
      await page.route(`**/api/admin/ai-models/${model.id}/budget`, (route) => {
        const body = route.request().postDataJSON();
        budgetWrites.push(body);
        if (budgetWrites.length === 1) return route.fulfill(invalid('monthlyCostUsd'));
        Object.assign(model.budget, { ...body });
        if (budgetWrites.length === 2) {
          readStatus = 503;
          return route.fulfill({ json: {} });
        }
        return route.fulfill({ json: model });
      });
      const button = (key: string) => page.getByRole('button', { name: label(key), exact: true });
      const confirm = async () => {
        const dialog = page.getByRole('dialog');
        await dialog.locator('button[type=submit]').click();
        if (await dialog.locator('input[type=password]').count()) {
          await dialog.locator('input[type=password]').fill('Model-password-123!');
          await dialog.locator('button[type=submit]').click();
        }
        await expect(dialog).toHaveCount(0);
      };
      await page.goto('/admin/ai-models');
      await page.getByRole('link', { name: label('edit'), exact: true }).click();
      await expect(button('save')).toBeInViewport({ ratio: 0.99 });
      const max = page.locator('#ai-model-max-tokens'),
        base = page.locator('#ai-model-baseUrl'),
        choice = page.locator('#ai-model-token-choice'),
        provider = page.locator('#ai-model-provider');
      for (const field of [max, base, choice, provider])
        await expect(field).toHaveAttribute('aria-required', 'true');
      await expect(max).toHaveAccessibleDescription(copy('maxTokensHint'));
      await max.evaluate((field) => {
        const main = field.closest('main')!;
        const footer = field.closest('form')!.querySelector('.record-editor-sticky-actions')!;
        main.scrollTop +=
          field.getBoundingClientRect().bottom - footer.getBoundingClientRect().top + 6;
        field.focus({ preventScroll: true });
      });
      await expect
        .poll(() =>
          max.evaluate((field) => {
            const help = field.ownerDocument.getElementById(
              field.getAttribute('aria-describedby')!
            );
            const footer = field.closest('form')!.querySelector('.record-editor-sticky-actions');
            return (
              !!help &&
              !!footer &&
              help.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top
            );
          })
        )
        .toBe(true);
      await expect(base).toHaveAccessibleDescription(/\/chat\/completions/);
      await provider.selectOption('anthropic');
      await expect(base).toHaveAccessibleDescription(/\/messages/);
      await provider.selectOption(model.providerType);
      await expect(base).toHaveAccessibleDescription(/\/chat\/completions/);
      await base.fill('not-a-url');
      await button('save').click();
      await expect(base).toBeFocused();
      await expect(base).toHaveAccessibleDescription(aiModelFormText('baseUrl', locale));
      expect(modelWrites).toHaveLength(0);
      await base.fill(model.baseUrl);
      for (const invalid of ['1.5', ...(locale === 'fa' ? ['0x200'] : [])]) {
        await max.fill(invalid);
        await button('save').click();
        await expect(max).toBeFocused();
        await expect(max).toHaveAttribute('aria-invalid', 'true');
        await expect
          .poll(() =>
            max.evaluate((field) => {
              const footer = field.closest('form')?.querySelector('.record-editor-sticky-actions');
              return (
                !!footer &&
                field.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top
              );
            })
          )
          .toBe(true);
        expect(modelWrites).toHaveLength(0);
      }
      const preset512 = page
        .getByRole('group', { name: copy('maxTokensPresets'), exact: true })
        .getByRole('button', { name: /^(512|۵۱۲)$/ });
      if (locale === 'fa') {
        await max.fill('۵۲');
        await max.evaluate((input: HTMLInputElement) => input.setSelectionRange(1, 1));
        await page.keyboard.insertText('۱');
        await expect(max).toHaveValue('512');
        await expect(max).toHaveJSProperty('selectionStart', 2);
      } else {
        await preset512.click();
      }
      await expect(max).toHaveValue('512');
      await expect(preset512).toHaveAttribute('aria-pressed', 'true');
      const temperature = page.locator('#ai-model-temperature');
      const balanced = page
        .getByRole('group', { name: copy('temperaturePresets'), exact: true })
        .getByRole('button', { name: new RegExp(copy('temperatureBalanced')) });
      await balanced.press('Enter');
      await expect(temperature).toHaveValue('0.5');
      await expect(balanced).toHaveAttribute('aria-pressed', 'true');
      await temperature.fill(locale === 'fa' ? '٠٫٣٧٥' : '0.375');
      await expect(temperature).toHaveValue('0.375');
      await expect(balanced).toHaveAttribute('aria-pressed', 'false');
      await base.fill('https://changed.example.test/v1');
      await button('save').click();
      await expect(choice).toBeFocused();
      await choice.selectOption('replace');
      await expect(page.locator('#ai-model-token')).toHaveAttribute('aria-required', 'true');
      await page.locator('#ai-model-token').fill('private-new-token');
      await button('save').click();
      const modelReview = page.getByRole('dialog');
      await expect(modelReview.locator('#model-response-review')).toContainText('0.375');
      await expect(modelReview.getByText(aiModel.baseUrl, { exact: true })).toBeVisible();
      await expect(
        modelReview.getByText('https://changed.example.test/v1', { exact: true })
      ).toBeVisible();
      await expect(
        modelReview.getByText(copy('reviewTokenReplace'), { exact: true })
      ).toBeVisible();
      await expect(modelReview.getByText(copy('reviewRetest'), { exact: true })).toBeVisible();
      await expect(modelReview).not.toContainText('private-new-token');
      await expect(modelReview).not.toContainText(aiModel.apiTokenMasked);
      expect(modelWrites).toHaveLength(0);
      await confirm();
      await expect(max).toBeFocused();
      await expect(max).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#ai-model-token')).toHaveValue('private-new-token');
      expect(await max.getAttribute('aria-describedby')).toContain('-maxTokens-error');
      await expect(page.locator('main[data-area=admin]')).not.toContainText('private-server-value');
      await page.screenshot({ path: info.outputPath('ai-model-feedback.png'), fullPage: true });
      await button('save').click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog.locator('input[type=password]')).toBeVisible();
      await dialog.locator('input[type=password]').fill('Model-password-123!');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      expect(modelWrites).toEqual(
        Array(3).fill({
          title: model.title,
          providerType: model.providerType,
          baseUrl: model.baseUrl,
          modelName: model.modelName,
          config: { max_tokens: 512, temperature: 0.375 },
          apiToken: 'private-new-token',
        })
      );
      await expect(page.locator('#ai-model-token')).toHaveCount(0);
      await page.getByRole('link', { name: label('budgetEdit'), exact: true }).click();
      const cost = page.locator('#ai-model-monthlyCostUsd');
      await expect(cost).not.toHaveAttribute('aria-required', 'true');
      for (const id of ['inputPriceUsd', 'outputPriceUsd'])
        await expect(page.locator(`#ai-model-${id}`)).toHaveAttribute('aria-required', 'true');
      await cost.fill(locale === 'fa' ? '۰٫۰۰۰۰۰۰۱' : '0.0000001');
      await button('budgetSave').click();
      await expect(cost).toBeFocused();
      expect(budgetWrites).toHaveLength(0);
      await cost.fill(locale === 'fa' ? '۰٫۰۰۰۰۰۱' : '0.000001');
      await page.locator('#ai-model-inputPriceUsd').fill(locale === 'fa' ? '۰٫۰۰۰۰۰۱' : '0.000001');
      await page
        .locator('#ai-model-outputPriceUsd')
        .fill(locale === 'fa' ? '۰٫۰۰۰۰۰۲' : '0.000002');
      await button('budgetSave').click();
      const budgetReview = page.getByRole('dialog').locator('#model-budget-review');
      await expect(
        budgetReview.getByText(copy('reviewSaved'), { exact: true }).first()
      ).toBeVisible();
      await expect(
        budgetReview.getByText(copy('reviewProposed'), { exact: true }).first()
      ).toBeVisible();
      await expect(budgetReview).toContainText(locale === 'fa' ? '۰۰۰۰۰۱' : '000001');
      expect(budgetWrites).toHaveLength(0);
      await confirm();
      await expect(cost).toBeFocused();
      await expect(cost).toHaveAttribute('aria-invalid', 'true');
      const axe = await new AxeBuilder({ page }).include('main[data-area=admin]').analyze();
      expect(axe.violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: info.outputPath('ai-budget-feedback.png'), fullPage: true });
      await button('budgetSave').click();
      await confirm();
      const reset = page.getByRole('button', {
        name: aiModelFormText('reset', locale),
        exact: true,
      });
      await expect(
        page.getByText(aiModelFormText('uncertain', locale), { exact: true })
      ).toBeVisible();
      await expect(reset).toBeDisabled();
      await expect(cost).toHaveValue('0.000001');
      await expect(button('budgetSave')).toBeDisabled();
      readStatus = 200;
      await button('refresh').click();
      await expect(reset).toBeEnabled();
      await reset.click();
      await expect(cost).toHaveValue('0.000001');
      await button('budgetSave').click();
      await confirm();
      await expect(cost).toHaveCount(0);
      expect(budgetWrites).toEqual(
        Array(3).fill({
          monthlyTokenLimit: 10000,
          monthlyCostLimitMicros: 1,
          inputPricePerMillionMicros: 1,
          outputPricePerMillionMicros: 2,
        })
      );
      await page.getByRole('link', { name: label('edit'), exact: true }).click();
      await choice.selectOption('replace');
      await page.locator('#ai-model-token').fill('clear-on-denial');
      readStatus = 403;
      await button('refresh').click();
      await expect(page.locator('#ai-model-token')).toHaveCount(0);
      await expect(page.locator('main[data-area=admin] table')).toHaveCount(0);
    });
  }
