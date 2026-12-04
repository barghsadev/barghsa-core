import { test, expect, type Route } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { t } from '@barghsa/i18n/admin-ui';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { cookieResponse } from './cookie-response';
import { aiModel } from '../src/test/ai-catalogue-fixtures';
import { approveRiskConfirmation } from './confirmation-fixture';
import { aiModelFormText } from '@barghsa/i18n/ai-model-forms';
for (const locale of ['en', 'fa'] as const)
  test(`AI model form retries captured input after password verification (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';

    let failed = true,
      verified = false,
      denied = false;
    const attempts: unknown[] = [];
    await setupCatalogueForms(page, locale, false);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
    );
    await page.route('**/api/admin/ai-models', (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill(
          denied ? { status: 403, json: {} } : failed ? { status: 503, json: {} } : { json: [] }
        );
      attempts.push(route.request().postDataJSON());
      if (!verified)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      denied = true;
      const publicBody = { ...route.request().postDataJSON() };
      delete publicBody.apiToken;
      return route.fulfill({
        status: 201,
        json: {
          ...aiModel,
          ...publicBody,
          apiTokenMasked: '********oken',
          budget: null,
        },
      });
    });
    await page.route(`**/api/admin/ai-models/${aiModel.id}`, (route) =>
      route.fulfill({ status: 403, json: {} })
    );
    await page.route('**/api/auth/step-up', (route) => {
      verified = route.request().postDataJSON().password === 'correct';
      return cookieResponse(route, {
        status: verified ? 200 : 401,
        json: { verified },
        ...(verified
          ? { headers: { 'Set-Cookie': 'barghsa_csrf=ai-fresh; Path=/; SameSite=Lax' } }
          : {}),
      });
    });
    await page.goto('/admin/ai-models');
    await expect(page.getByRole('alert')).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: fa ? 'تلاش مجدد' : 'Retry', exact: true }).click();
    await page.getByRole('link', { name: fa ? 'افزودن مدل' : 'Add model', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان مدل' : 'Model title', { exact: true }).fill('Local draft');
    await page
      .getByLabel(fa ? 'نشانی پایه' : 'Base URL', { exact: true })
      .fill('http://127.0.0.1/v1');
    await expect(
      page.getByText('http://127.0.0.1/v1/chat/completions', { exact: true })
    ).toBeVisible();
    await page
      .getByLabel(fa ? 'شناسه مدل نزد ارائه‌دهنده' : 'Provider model name', { exact: true })
      .fill('local-test');
    await page
      .getByLabel(fa ? 'کلید API' : 'API token', { exact: true })
      .fill('test-only-private-token');
    await page.getByRole('button', { name: fa ? 'ذخیره مدل' : 'Save model', exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await expect(dialog.getByText('http://127.0.0.1/v1', { exact: true })).toBeVisible();
    await expect(dialog.getByText('local-test', { exact: true })).toBeVisible();
    await expect(dialog.getByText(aiModelFormText('reviewStartsDisabled', locale))).toBeVisible();
    await expect(dialog).not.toContainText('test-only-private-token');
    expect(attempts).toHaveLength(0);
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#ai-model-token')).toHaveValue('test-only-private-token');
    await page.getByRole('button', { name: fa ? 'ذخیره مدل' : 'Save model', exact: true }).click();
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
        providerType: 'openai_compatible',
        baseUrl: 'http://127.0.0.1/v1',
        modelName: 'local-test',
        config: { max_tokens: 256, temperature: 0 },
        apiToken: 'test-only-private-token',
      })
    );
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'اجازه مدیریت' : 'permission to manage'
    );
    await expect(page.locator('input')).toHaveCount(0);
  });

for (const locale of ['en', 'fa'] as const)
  test(`AI model edits, test results and deletion remain readable in dark mode (${locale})`, async ({
    page,
  }) => {
    const label = (key: string) => t(`admin.aiModels.${key}`, locale);

    let present = true,
      invalid = true,
      inUse = true;
    let deletes = 0;
    const edits: unknown[] = [];
    const model = {
      id: '01900000-0000-7000-8000-000000000001',
      title: 'Support model',
      providerType: 'openai_compatible',
      baseUrl: 'https://model.example.test/v1',
      modelName: 'test',
      config: { max_tokens: 256, temperature: 0 },
      isEnabled: false,
      apiTokenMasked: '********1234',
      status: 'unreachable',
      lastTestedAt: null,
      lastTestError: 'Provider unavailable',
      lastTestLatencyMs: null,
      circuitOpen: false,
      circuitCooldownUntil: null,
      budget: null,
    };
    await setupCatalogueForms(page, locale, true);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/ai-models', (route) =>
      route.fulfill({ json: present ? [model] : [] })
    );
    await page.route(`**/api/admin/ai-models/${model.id}`, (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill(present ? { json: model } : { status: 404, json: {} });
      if (route.request().method() === 'PUT') {
        edits.push(route.request().postDataJSON());
        if (invalid)
          return route.fulfill({ status: 400, json: { error: 'VALIDATION:PARSE:ZOD_ERROR' } });
        return route.fulfill({ json: model });
      }
      expect(route.request().method()).toBe('DELETE');
      deletes++;
      if (inUse) return route.fulfill({ status: 409, json: { error: 'AI_MODEL_IN_USE' } });
      present = false;
      return route.fulfill({ status: 204 });
    });
    await page.route(`**/api/admin/ai-models/${model.id}/test`, (route) => {
      model.status = 'reachable';
      return route.fulfill({
        json: {
          model,
          test: { ok: true, latencyMs: 15, responsePreview: '<script>provider reply</script>' },
        },
      });
    });
    const readable = async () =>
      expect(
        (await new AxeBuilder({ page }).include('main').withRules(['color-contrast']).analyze())
          .violations
      ).toEqual([]);
    await page.goto('/admin/ai-models');
    await expect(page.getByRole('heading', { name: model.title, exact: true })).toBeVisible();
    await readable();
    await page.getByRole('link', { name: label('edit'), exact: true }).click();
    const tokenChoice = page.getByLabel(label('tokenChoice'), { exact: true });
    const provider = page.getByLabel(label('provider'), { exact: true });
    const tokenWarning = page.getByText(aiModelFormText('destinationNeedsTokenChoice', locale));
    await expect(tokenChoice).toHaveValue('keep');
    await expect(tokenWarning).toHaveCount(0);
    await provider.selectOption('anthropic');
    await expect(page.getByText(`${model.baseUrl}/messages`, { exact: true })).toBeVisible();
    await expect(tokenWarning).toBeVisible();
    await expect(tokenChoice).toHaveAccessibleDescription(
      new RegExp(aiModelFormText('destinationNeedsTokenChoice', locale))
    );
    await tokenChoice.selectOption('clear');
    await expect(tokenWarning).toHaveCount(0);
    await provider.selectOption(model.providerType);
    await expect(
      page.getByText(`${model.baseUrl}/chat/completions`, { exact: true })
    ).toBeVisible();
    await tokenChoice.selectOption('keep');
    await expect(tokenWarning).toHaveCount(0);
    expect(edits).toEqual([]);
    await readable();
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    const confirm = () =>
      page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true });
    await confirm().click();
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(label('invalid'));
    invalid = false;
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(edits).toEqual(
      Array(2).fill({
        title: model.title,
        providerType: model.providerType,
        baseUrl: model.baseUrl,
        modelName: model.modelName,
        config: { max_tokens: 256, temperature: 0 },
      })
    );
    await expect(page).toHaveURL(`/admin/ai-models/${model.id}`);
    await page.getByRole('button', { name: label('test'), exact: true }).click();
    await confirm().click();
    await expect(page.getByText('<script>provider reply</script>', { exact: true })).toBeVisible();
    await readable();
    await page.getByRole('button', { name: label('delete'), exact: true }).click();
    await expect(confirm()).toBeDisabled();
    expect(deletes).toBe(0);
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm().click();
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(label('inUse'));
    expect(deletes).toBe(1);
    inUse = false;
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(label('empty'), { exact: true })).toBeVisible();
    expect(deletes).toBe(2);
  });

for (const locale of ['en', 'fa'] as const)
  test(`AI model monthly budget can be configured and read back (${locale})`, async ({ page }) => {
    const label = (key: string) => t(`admin.aiModels.${key}`, locale);

    const model = {
      id: '01900000-0000-7000-8000-000000000019',
      title: 'Customer guide model',
      providerType: 'openai_compatible',
      baseUrl: 'https://model.example.test/v1',
      modelName: 'guide',
      apiTokenMasked: '',
      status: 'reachable',
      isEnabled: true,
      config: { max_tokens: 256, temperature: 0 },
      lastTestedAt: null,
      lastTestError: null,
      lastTestLatencyMs: null,
      circuitOpen: false,
      circuitCooldownUntil: null,
      budget: null as Record<string, unknown> | null,
    };
    let saved: unknown = null;
    await setupCatalogueForms(page, locale, false);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/ai-models', (route) => route.fulfill({ json: [model] }));
    await page.route(`**/api/admin/ai-models/${model.id}`, (route) =>
      route.fulfill({ json: model })
    );
    await page.route(`**/api/admin/ai-models/${model.id}/budget`, (route) => {
      const body = route.request().postDataJSON();
      saved = body;
      model.budget =
        body.monthlyTokenLimit === null && body.monthlyCostLimitMicros === null
          ? null
          : {
              ...body,
              usedInputTokens: 200,
              usedOutputTokens: 50,
              usedCostMicros: 125_000,
              periodStart: '2026-09-01T00:00:00.000Z',
              alertedAt: null,
            };
      return route.fulfill({ json: model });
    });
    const copy = (key: Parameters<typeof aiModelFormText>[0]) => aiModelFormText(key, locale);
    const usage = page.getByRole('region', { name: copy('budgetUsage'), exact: true });
    const tokens = page.getByLabel(copy('tokenLimit'), { exact: true });
    const cost = page.getByLabel(copy('costLimit'), { exact: true });
    const budgetLink = page.getByRole('link', { name: label('budgetEdit'), exact: true });
    const save = page.getByRole('button', { name: label('budgetSave'), exact: true });
    const dialog = page.getByRole('dialog');
    const review = dialog.getByRole('region', { name: copy('budgetReview'), exact: true });
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await page.goto('/admin/ai-models');
    await budgetLink.click();
    await expect(usage).toContainText(copy('budgetUsageNone'));
    await tokens.fill('10000');
    await cost.fill('2.5');
    const price = page.getByLabel(copy('budgetInputUsd'), { exact: true });
    await expect(price).toHaveAccessibleDescription(copy('budgetPricingHelp'));
    await price.fill('0.3');
    await page.getByLabel(copy('budgetOutputUsd'), { exact: true }).fill('0.9');
    await save.click();
    await expect(review).toContainText(new Intl.NumberFormat(locale).format(10_000));
    await expect(review).toContainText(label('budgetInputPrice'));
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(saved).toEqual({
      monthlyTokenLimit: 10_000,
      monthlyCostLimitMicros: 2_500_000,
      inputPricePerMillionMicros: 300_000,
      outputPricePerMillionMicros: 900_000,
    });
    await expect(page).toHaveURL(`/admin/ai-models/${model.id}`);
    await expect(page.getByRole('main')).toContainText(
      new Intl.NumberFormat(locale).format(10_000)
    );
    await budgetLink.click();
    await expect(usage).toContainText(new Intl.NumberFormat(locale).format(250));
    await tokens.fill('200');
    await expect(
      page.getByRole('status').filter({ hasText: copy('budgetLimitReached') })
    ).toBeVisible();
    await save.click();
    await expect(review).toContainText(copy('budgetLimitReached'));
    await confirm.click();
    await expect(page).toHaveURL(`/admin/ai-models/${model.id}`);
    expect(saved).toMatchObject({ monthlyTokenLimit: 200, monthlyCostLimitMicros: 2_500_000 });
    await budgetLink.click();
    await expect(tokens).toHaveValue('200');
    await tokens.fill('');
    await cost.fill('');
    await expect(page.getByRole('status').filter({ hasText: copy('budgetRemove') })).toBeVisible();
    await save.click();
    await expect(dialog).toContainText(copy('budgetRemove'));
    await expect(review.getByText(copy('budgetNoLimit'), { exact: true })).toHaveCount(2);
    await expect(review).toContainText(label('budgetInputPrice'));
    await expect(review.getByText(copy('reviewPriceRemoved'), { exact: true })).toHaveCount(2);
    await confirm.click();
    await expect(page).toHaveURL(`/admin/ai-models/${model.id}`);
    expect(saved).toMatchObject({ monthlyTokenLimit: null, monthlyCostLimitMicros: null });
    await expect(page.getByRole('main')).toContainText(label('budgetNone'));
  });

test('model test allows the worker budget and recovers a stalled reply without resending', async ({
  page,
}) => {
  const label = (key: string) => t(`admin.aiModels.${key}`, 'en');
  let pending: Route | undefined;
  let attempts = 0;
  await setupCatalogueForms(page, 'en', false);
  await page.route('**/api/admin/ai-models', (route) => route.fulfill({ json: [aiModel] }));
  await page.route(`**/api/admin/ai-models/${aiModel.id}/test`, (route) => {
    pending = route;
    attempts++;
  });
  await page.clock.install();
  await page.goto('/admin/ai-models');
  const testModel = page.getByRole('button', { name: label('test'), exact: true });
  await testModel.click();
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: t('team.confirm', 'en'), exact: true });
  await confirm.click();
  await expect.poll(() => attempts).toBe(1);

  await page.clock.fastForward(90_000);
  const pendingConfirmation = dialog.locator('button[type=submit]');
  await expect(pendingConfirmation).toBeDisabled();
  await expect(pendingConfirmation).toHaveAttribute('aria-busy', 'true');
  await page.clock.fastForward(10_500);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(aiModelFormText('uncertain', 'en'), { exact: true })).toBeVisible();
  await expect(testModel).toBeDisabled();
  await pending!
    .fulfill({ json: { model: aiModel, test: { ok: true, latencyMs: 30 } } })
    .catch(() => {});
  expect(attempts).toBe(1);

  await page.getByRole('button', { name: aiModelFormText('reset', 'en'), exact: true }).click();
  await expect(testModel).toBeEnabled();
  expect(attempts).toBe(1);
});
