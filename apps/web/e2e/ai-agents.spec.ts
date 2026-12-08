import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import { cookieResponse } from './cookie-response';
for (const locale of ['en', 'fa'])
  test(`admin can test an agent and inspect response context (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
    }, locale);
    const agentId = '01900000-0000-7000-8000-000000000011';
    const sent: unknown[] = [];
    let general = false;
    await setupCatalogueForms(page, locale as 'en' | 'fa', false);
    await page.route('**/api/admin/agents/options', (route) =>
      route.fulfill({
        json: { models: [], kbs: [], policies: [], kbGroups: [], policyGroups: [] },
      })
    );
    await page.route('**/api/admin/agents', (route) =>
      route.fulfill({
        json: [
          {
            id: agentId,
            title: 'Support',
            description: '',
            modelId: agentId,
            modelTitle: 'Local',
            enabled: true,
          },
        ],
      })
    );
    await page.route('**/api/admin/ai/test-chat', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          conversationId: agentId,
          reply: 'Power is available.',
          sources: general
            ? []
            : [
                {
                  kbId: agentId,
                  title: 'Tariffs',
                  documentTitle: 'Rates.pdf',
                  excerpt: 'Current tariff text',
                },
              ],
          attribution: general ? 'general_guidance' : 'retrieved_context',
          policyResults: [
            { id: agentId, title: 'Concise', type: 'response_style', result: 'applied' },
          ],
          tokenUsage: { input: 9, output: 5 },
          latencyMs: 12,
          remainingQuota: 9,
        },
      });
    });
    await page.goto('/admin/agents');
    const chat = page.getByRole('region', { name: fa ? 'گفت‌وگوی آزمایشی عامل' : 'Test an agent' });
    const agent = chat.getByLabel(fa ? 'عامل' : 'Agent', { exact: true });
    const message = chat.getByLabel(fa ? 'پیام آزمایشی' : 'Test message', { exact: true });
    await expect(agent).toHaveAttribute('aria-required', 'true');
    await expect(message).toHaveAttribute('aria-required', 'true');
    await expect(chat.getByLabel(fa ? 'نمایش در جایگاه' : 'Preview as slot')).not.toHaveAttribute(
      'aria-required',
      'true'
    );
    await agent.fill(agentId);
    await agent.press('Enter');
    await expect(agent).toHaveValue('Support');
    await message.fill('Hello');
    await chat.getByRole('button', { name: fa ? 'ارسال' : 'Send', exact: true }).click();
    await expect(chat.getByText('Power is available.')).toBeVisible();
    await chat.locator('summary').first().click();
    await expect(chat.getByText(fa ? '۹ / ۵' : '9 / 5')).toBeVisible();
    await expect(chat.getByText('Tariffs / Rates.pdf')).toBeVisible();
    await expect(chat.getByText(fa ? /زمینهٔ بازیابی‌شده/ : /retrieved context/)).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ agentId, message: 'Hello' });
    await chat.getByRole('button', { name: fa ? 'گفت‌وگوی جدید' : 'New conversation' }).click();
    await expect(chat.getByText('Power is available.')).toHaveCount(0);
    await chat
      .getByLabel(fa ? 'نمایش در جایگاه' : 'Preview as slot')
      .selectOption('website_chatbot');
    general = true;
    await chat.getByLabel(fa ? 'پیام آزمایشی' : 'Test message').fill('General advice');
    await chat.getByRole('button', { name: fa ? 'ارسال' : 'Send', exact: true }).click();
    await expect(chat.getByText(fa ? /دانش عمومی/ : /general knowledge/)).toBeVisible();
    expect(sent[1]).toMatchObject({
      agentId,
      slotKey: 'website_chatbot',
      message: 'General advice',
    });
  });
for (const locale of ['en', 'fa'] as const)
  test(`agent editor retries captured group selections (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
    }, locale);
    const model = '01900000-0000-7000-8000-000000000001',
      kb = '01900000-0000-7000-8000-000000000002',
      policy = '01900000-0000-7000-8000-000000000003';
    let failed = true,
      verified = false,
      denied = false;
    const attempts: unknown[] = [];
    await setupCatalogueForms(page, locale as 'en' | 'fa', false);
    await page.route('**/api/admin/agents/options', (route) =>
      route.fulfill({
        status: denied ? 403 : 200,
        json: {
          models: [{ id: model, title: 'Local model' }],
          kbs: [],
          policies: [],
          kbGroups: [
            { id: kb, title: 'Support knowledge' },
            ...Array.from({ length: 7 }, (_, index) => ({
              id: `01900000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`,
              title: `Other source ${index + 1}`,
            })),
          ],
          policyGroups: [{ id: policy, title: 'Support policies' }],
        },
      })
    );
    await page.route('**/api/admin/agents', (route) => {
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
      return verified
        ? cookieResponse(route, {
            json: { verified: true },
            headers: { 'Set-Cookie': 'barghsa_csrf=agent-fresh; Path=/; SameSite=Lax' },
          })
        : route.fulfill({ status: 401, json: {} });
    });
    await page.goto('/admin/agents');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('alert').filter({ hasText: adminText('admin.agents.error', locale) })
    ).toBeVisible();
    failed = false;
    await page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true }).click();
    await page.getByRole('link', { name: fa ? 'افزودن عامل' : 'Add agent', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill('Local assistant');
    const modelField = page.getByLabel(fa ? 'مدل' : 'Model', { exact: true });
    await modelField.fill('An unavailable model');
    await expect(
      page.getByText(aiAgentFormText('modelNoMatches', locale), { exact: true })
    ).toBeVisible();
    await modelField.press('Escape');
    await modelField.fill('local');
    await expect(page.getByRole('option', { name: 'Local model', exact: true })).toBeVisible();
    await modelField.press('Enter');
    await expect(modelField).toHaveValue('Local model');
    await modelField.click();
    await modelField.fill('');
    await modelField.fill('An unavailable model');
    await expect(
      page.getByText(aiAgentFormText('modelNoMatches', locale), { exact: true })
    ).toBeVisible();
    await modelField.press('Escape');
    await expect(modelField).toHaveValue('Local model');
    const prompt = page.getByLabel(fa ? 'دستورالعمل سیستم' : 'System instructions');
    const largerEditor = page.getByRole('button', {
      name: aiAgentFormText('promptLargerEditor', locale),
      exact: true,
    });
    const insertExample = page.getByRole('button', {
      name: aiAgentFormText('promptInsertExample', locale),
      exact: true,
    });
    const example = page.locator('summary').filter({
      hasText: aiAgentFormText('promptViewExample', locale),
    });
    await expect(prompt).toHaveCSS('direction', fa ? 'rtl' : 'ltr');
    await expect(insertExample).toBeHidden();
    await example.press('Enter');
    await expect(example.locator('..').locator('pre')).toHaveText(
      aiAgentFormText('promptExample', locale)
    );
    await expect(prompt).toHaveValue('');
    await insertExample.press('Enter');
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue(aiAgentFormText('promptExample', locale));
    await expect
      .poll(() => prompt.evaluate((input) => input.scrollHeight - input.clientHeight))
      .toBeLessThanOrEqual(1);
    await expect(insertExample).toHaveCount(0);
    const longerPrompt = Array.from({ length: 3 }, () =>
      aiAgentFormText('promptExample', locale)
    ).join('\n\n');
    await prompt.fill(longerPrompt);
    await example.press('Enter');
    await expect(example.locator('..').locator('pre')).toBeVisible();
    await expect(insertExample).toHaveCount(0);
    await expect(prompt).toHaveValue(longerPrompt);
    await example.press('Enter');
    const compactHeight = await prompt.evaluate((field) => field.clientHeight);
    await expect(largerEditor).toHaveAttribute('aria-pressed', 'false');
    await largerEditor.press('Enter');
    await expect(largerEditor).toHaveAttribute('aria-pressed', 'true');
    await expect(largerEditor).toBeFocused();
    await expect
      .poll(() => prompt.evaluate((field) => field.clientHeight))
      .toBeGreaterThan(compactHeight + 100);
    await largerEditor.press('Space');
    await expect(largerEditor).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => prompt.evaluate((field) => field.clientHeight)).toBe(compactHeight);
    await expect(prompt).toHaveValue(longerPrompt);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(attempts).toEqual([]);
    await prompt.fill('Help with energy');
    await expect(page.locator('#agent-prompt-count')).toContainText(fa ? '۱۶' : '16');
    await page.getByLabel(fa ? 'دما' : 'Temperature', { exact: true }).fill(fa ? '۰٫۴' : '0.4');
    await page.getByLabel(fa ? 'حداکثر توکن' : 'Maximum tokens').fill(fa ? '۵۱۲' : '512');
    const support = page.getByLabel('Support knowledge', { exact: true });
    const knowledge = page.locator('#agent-links-kbGroupIds');
    const filter = knowledge.getByRole('searchbox');
    await filter.fill('support');
    await expect(knowledge.getByRole('checkbox')).toHaveCount(1);
    await filter.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await support.check();
    await filter.fill('other source');
    await expect(support).toHaveCount(0);
    await expect(knowledge.getByRole('status')).toHaveText(
      aiAgentFormText('selectedLinks', locale).replace('{count}', fa ? '۱' : '1')
    );
    await filter.fill('');
    await expect(support).toBeChecked();
    await page.getByLabel('Support policies', { exact: true }).check();
    const save = page.getByRole('button', {
      name: adminText('admin.agents.save', locale),
      exact: true,
    });
    await save.click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    const review = dialog.getByRole('region', { name: aiAgentFormText('reviewFields', locale) });
    for (const value of [
      'Local model',
      'Support knowledge',
      'Support policies',
      fa ? '۵۱۲' : '512',
    ]) {
      await expect(review.getByText(value, { exact: true })).toBeVisible();
    }
    await expect(
      dialog.getByRole('heading', { name: adminText('admin.agents.save', locale) })
    ).toBeFocused();
    await expect(review.getByText('Help with energy', { exact: true })).toBeHidden();
    await review.getByText(adminText('admin.agents.systemPrompt', locale), { exact: true }).click();
    await expect(review.getByText('Help with energy', { exact: true })).toBeVisible();
    expect(attempts).toEqual([]);
    await dialog.getByRole('button', { name: fa ? 'انصراف' : 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(prompt).toHaveValue('Help with energy');
    await expect(support).toBeChecked();
    await save.click();
    await confirm.click();
    await dialog.locator('input[type="password"]').fill('wrong');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.locator('input[type="password"]').fill('correct');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toEqual(
      Array(2).fill({
        title: 'Local assistant',
        description: '',
        modelId: model,
        systemPrompt: 'Help with energy',
        temperature: 0.4,
        maxTokens: 512,
        linkMode: 'any_kb',
        enabled: true,
        kbIds: [],
        policyIds: [],
        kbGroupIds: [kb],
        policyGroupIds: [policy],
      })
    );
    await expect(
      main.getByRole('alert').filter({ hasText: adminText('admin.agents.denied', locale) })
    ).toBeVisible();
    await expect(
      page.getByRole('form', { name: fa ? 'تنظیمات عامل' : 'Agent settings' })
    ).toHaveCount(0);
  });
