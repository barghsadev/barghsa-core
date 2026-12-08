import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { cookieResponse } from './cookie-response';
import { aiDetail, aiOptions, aiAgent } from '../src/test/ai-catalogue-fixtures';
import {
  assignmentAgent,
  otherAssignmentAgent,
  assignmentSlots,
} from '../src/test/assignment-settings-fixtures';
import { t } from '@barghsa/i18n/admin-ui';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true])
    test(`agent and slot forms own feedback, verify saves and recover safely (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const agentText = (key: string) => t(`admin.agents.${key}`, locale),
        slotText = (key: string) => t(`admin.slots.${key}`, locale),
        copy = (key: Parameters<typeof aiAgentFormText>[0]) => aiAgentFormText(key, locale);
      let stored = structuredClone(aiDetail),
        readStatus = 200,
        verified = false,
        incompleteDetail = false;
      const agentWrites: Record<string, unknown>[] = [],
        slotWrites: unknown[] = [];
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
      await page.route('**/api/admin/agents', (route) =>
        route.fulfill({ status: readStatus, json: readStatus === 200 ? [stored] : {} })
      );
      await page.route('**/api/admin/agents/options', (route) =>
        route.fulfill({ status: readStatus, json: readStatus === 200 ? aiOptions : {} })
      );
      await page.route(`**/api/admin/agents/${aiAgent.id}`, (route) => {
        if (route.request().method() === 'GET') {
          if (incompleteDetail) {
            incompleteDetail = false;
            readStatus = 503;
            return route.fulfill({ json: { ...stored, kbs: [] } });
          }
          return route.fulfill({ status: readStatus, json: readStatus === 200 ? stored : {} });
        }
        const body = route.request().postDataJSON();
        agentWrites.push(body);
        if (agentWrites.length === 1) return route.fulfill(invalid('kbIds'));
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        expect(route.request().headers()['x-csrf-token']).toBe('agent-slot-fresh');
        stored = { ...stored, ...body };
        if (agentWrites.length === 3) incompleteDetail = true;
        return route.fulfill({ json: stored });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return cookieResponse(route, {
          json: { verified: true },
          headers: { 'Set-Cookie': 'barghsa_csrf=agent-slot-fresh; Path=/; SameSite=Lax' },
        });
      });
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const confirm = async () => {
        const dialog = page.getByRole('dialog');
        await dialog.locator('button[type=submit]').click();
        await expect(dialog).toHaveCount(0);
      };
      await page.goto('/admin/agents');
      await page
        .getByRole('link', { name: `${agentText('edit')} ${aiAgent.title}`, exact: true })
        .click();
      await expect(button(agentText('save'))).toBeInViewport({ ratio: 0.99 });
      const description = page.locator('#agent-description');
      const descriptionToggle = page
        .locator('details')
        .filter({ has: description })
        .locator('summary');
      await expect(description).toBeHidden();
      await expect(descriptionToggle).toHaveAccessibleDescription(aiAgent.description);
      await descriptionToggle.press('Enter');
      await expect(description).toHaveAccessibleName(agentText('description'));
      const number = new Intl.NumberFormat(locale);
      const descriptionCount = (length: number) =>
        `${number.format(length)} / ${number.format(2000)}`;
      await expect(description).toHaveAccessibleDescription(
        `${copy('descriptionPlaceholder')} ${descriptionCount(aiAgent.description.length)}`
      );
      const multiline = `${aiAgent.description}\n\nUsed by the metering team.`;
      await description.fill(multiline);
      await descriptionToggle.press('Enter');
      await expect(descriptionToggle).toHaveAccessibleDescription(`${aiAgent.description}…`);
      await descriptionToggle.press('Enter');
      await expect(description).toHaveValue(multiline);
      const pasted = 'Policy and tariff guidance. '.repeat(80).slice(0, 2000) + 'x';
      await description.fill('');
      await page.keyboard.insertText(pasted);
      await expect(description).toHaveValue(pasted);
      await expect(page.locator('#agent-description-count')).toHaveText(descriptionCount(2001));
      await expect(description).toHaveAccessibleDescription(
        `${copy('description')} ${descriptionCount(2001)}`
      );
      await descriptionToggle.click();
      await expect(descriptionToggle).toHaveAccessibleDescription(copy('description'));
      await button(agentText('save')).click();
      await expect(description).toBeFocused();
      await expect(description).toHaveAttribute('aria-invalid', 'true');
      expect(agentWrites).toHaveLength(0);
      await description.fill(aiAgent.description);
      await descriptionToggle.click();
      await expect(description).toBeHidden();
      const max = page.locator('#agent-max-tokens'),
        temperature = page.locator('#agent-temperature'),
        inheritMax = page.locator('button[aria-controls="agent-max-tokens"]'),
        inheritTemperature = page.locator('button[aria-controls="agent-temperature"]'),
        prompt = page.locator('#agent-system-prompt'),
        group = page
          .locator('fieldset')
          .filter({ has: page.getByRole('checkbox', { name: 'Tariffs', exact: true }) })
          .last();
      for (const id of ['agent-title', 'agent-model', 'agent-link-mode']) {
        const field = page.locator(`#${id}`);
        await expect(field).toHaveAccessibleName(/\S/);
        await expect(field).toHaveAttribute('aria-required', 'true');
      }
      const retrieval = page.getByRole('radiogroup', { name: agentText('linkMode') });
      const available = retrieval.getByRole('radio', { name: agentText('anyKb'), exact: true });
      const required = retrieval.getByRole('radio', { name: agentText('allKbs'), exact: true });
      await expect(available).toBeChecked();
      await expect(available).toHaveAccessibleDescription(copy('anyBaseHelp'));
      await expect(required).toHaveAccessibleDescription(copy('allBasesHelp'));
      await available.press('ArrowDown');
      await expect(required).toBeChecked();
      await expect(required).toBeFocused();
      await expect(page.getByRole('region', { name: copy('responsePolicies') })).toBeVisible();
      await expect(prompt).not.toHaveAttribute('aria-required', 'true');
      const count = copy('promptCount')
        .replace('{used}', locale === 'fa' ? '۱۸' : '18')
        .replace('{limit}', locale === 'fa' ? '۸٬۰۰۰' : '8,000');
      await expect(prompt).toHaveAccessibleDescription(
        [copy('promptGuidance'), copy('promptHelp'), count].join(' ')
      );
      const largerEditor = button(copy('promptLargerEditor'));
      await expect(largerEditor).toHaveAttribute('aria-pressed', 'false');
      await prompt.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 4));
      await largerEditor.click();
      await expect(largerEditor).toHaveAttribute('aria-pressed', 'true');
      await expect(prompt).toHaveValue(aiDetail.systemPrompt);
      expect(
        await prompt.evaluate((field: HTMLTextAreaElement) => [
          field.selectionStart,
          field.selectionEnd,
        ])
      ).toEqual([0, 4]);
      await largerEditor.click();
      await expect(largerEditor).toHaveAttribute('aria-pressed', 'false');
      const longPrompt =
        '# Instructions\n- Give the invoice reference.\n'.repeat(190).slice(0, 8000) +
        '\nFinal instruction';
      await prompt.fill('');
      await page.keyboard.insertText(longPrompt);
      await expect(prompt).toHaveValue(longPrompt);
      await expect(prompt).toHaveAttribute('aria-invalid', 'true');
      await expect(prompt).toHaveAccessibleDescription(new RegExp(copy('systemPrompt')));
      await button(agentText('save')).click();
      await expect(prompt).toBeFocused();
      await expect(prompt).toHaveValue(longPrompt);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(agentWrites).toHaveLength(0);
      await prompt.fill(aiDetail.systemPrompt);
      await expect(prompt).not.toHaveAttribute('aria-invalid', 'true');
      await expect(max).not.toHaveAttribute('aria-required', 'true');
      await expect(inheritMax).toHaveCount(0);
      await expect(inheritTemperature).toHaveCount(0);
      await max.fill('256');
      await temperature.fill(locale === 'fa' ? '۰' : '0');
      await expect(temperature).toHaveValue('0');
      await inheritTemperature.press('Enter');
      await expect(temperature).toHaveValue('');
      await expect(temperature).toBeFocused();
      await expect(max).toHaveValue('256');
      await inheritMax.press('Enter');
      await expect(max).toHaveValue('');
      await expect(max).toBeFocused();
      const limitDescription = [
        copy('maxTokens'),
        copy('maxTokensMeaning'),
        copy('responseInheritance'),
      ].join(' ');
      await expect(max).toHaveAccessibleDescription(limitDescription);
      await max.fill('1.5');
      await button(agentText('save')).click();
      await expect(max).toBeFocused();
      await expect(max).toHaveAttribute('aria-invalid', 'true');
      await expect(max).toHaveAccessibleDescription(limitDescription);
      expect(agentWrites).toHaveLength(0);
      await max.fill('512');
      await prompt.fill('Preserve my instructions');
      await button(agentText('save')).click();
      const review = page.getByRole('dialog').getByRole('region', { name: copy('reviewFields') });
      await expect(review.getByText('Tariffs', { exact: true })).toHaveCount(0);
      await expect(review.getByText(agentText('anyKb'), { exact: true })).toBeVisible();
      await expect(review.getByText(agentText('allKbs'), { exact: true })).toBeVisible();
      await expect(review.getByText(agentText('model'), { exact: true })).toHaveCount(0);
      await expect(review.getByText('Preserve my instructions', { exact: true })).toBeHidden();
      await confirm();
      await expect(group).toBeFocused();
      await expect(group).toHaveAttribute('aria-invalid', 'true');
      await expect(group).toHaveAccessibleDescription(copy('kbIds'));
      await expect(page.getByRole('checkbox', { name: 'Tariffs', exact: true })).toBeChecked();
      await expect(required).toBeChecked();
      await expect(prompt).toHaveValue('Preserve my instructions');
      await expect(page.locator('main[data-area=admin]')).not.toContainText('private-server-value');
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
      await page.screenshot({ path: info.outputPath('agent-link-feedback.png'), fullPage: true });
      await button(agentText('save')).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog.locator('input[type=password]')).toBeVisible();
      await dialog.locator('input[type=password]').fill('Agent-password-123!');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByText(copy('uncertain'), { exact: true })).toBeVisible();
      await expect(button(copy('reset'))).toBeDisabled();
      await expect(button(agentText('cancel'))).toBeDisabled();
      await expect(max).toHaveValue('512');
      await expect(button(agentText('save'))).toBeDisabled();
      readStatus = 200;
      await button(agentText('refresh')).click();
      await expect(button(copy('reset'))).toBeEnabled();
      await button(copy('reset')).click();
      await expect(prompt).toHaveValue('Preserve my instructions');
      await button(agentText('save')).click();
      await confirm();
      await expect(max).toHaveCount(0);
      expect(agentWrites).toEqual(
        Array(4).fill({
          title: aiAgent.title,
          description: aiAgent.description,
          modelId: aiAgent.modelId,
          systemPrompt: 'Preserve my instructions',
          temperature: null,
          maxTokens: 512,
          linkMode: 'all_kbs',
          enabled: true,
          kbIds: [aiOptions.kbs[0]!.id],
          policyIds: [],
          kbGroupIds: [],
          policyGroupIds: [],
        })
      );
      await page
        .getByRole('link', { name: `${agentText('edit')} ${aiAgent.title}`, exact: true })
        .click();
      await prompt.fill('Clear on denied access');
      readStatus = 403;
      await button(agentText('refresh')).click();
      await expect(prompt).toHaveCount(0);
      await expect(page.locator('#test-chat-message')).toHaveCount(0);

      let slots = assignmentSlots(),
        slotsStatus = 200,
        agentsStatus = 200;
      await page.route('**/api/admin/agents', (route) =>
        route.fulfill({
          status: agentsStatus,
          json: agentsStatus === 200 ? [assignmentAgent, otherAssignmentAgent] : {},
        })
      );
      await page.route('**/api/admin/agent-slots', (route) =>
        route.fulfill({ status: slotsStatus, json: slotsStatus === 200 ? slots : {} })
      );
      await page.route('**/api/admin/agent-slots/*/agent', (route) => {
        const body = route.request().postDataJSON();
        slotWrites.push(body);
        if (slotWrites.length === 1) return route.fulfill(invalid('agentId'));
        const key = new URL(route.request().url()).pathname.split('/').at(-2)!;
        const selected =
          body.agentId === assignmentAgent.id
            ? assignmentAgent
            : body.agentId === otherAssignmentAgent.id
              ? otherAssignmentAgent
              : null;
        slots = slots.map((row) =>
          row.slotKey === key ? { ...row, agent: selected, updatedAt: '2026-10-01T01:00:00Z' } : row
        );
        slots = slots.map((row) => ({
          ...row,
          alsoUsedIn: row.agent
            ? slots
                .filter(
                  (other) => other.slotKey !== row.slotKey && other.agent?.id === row.agent?.id
                )
                .map((other) => other.slotKey)
            : [],
        }));
        if (slotWrites.length === 2) {
          slotsStatus = 503;
          return route.fulfill({ json: {} });
        }
        return route.fulfill({ json: slots.find((row) => row.slotKey === key) });
      });
      await page.goto('/admin/agent-slots/individual_chatbot/edit');
      const individual = page.locator('#slot-individual_chatbot'),
        website = page.locator('#slot-website_chatbot'),
        saveSlot = button(`${slotText('save')} ${slotText('individual_chatbot')}`);
      await individual.fill(assignmentAgent.title);
      await page.getByRole('option', { name: assignmentAgent.title, exact: true }).click();
      await individual.fill('No matching agent name');
      await expect(page.getByText(copy('slotAgentNoMatches'), { exact: true })).toBeVisible();
      await individual.fill('');
      await individual.press('Escape');
      await expect(individual).toHaveValue(assignmentAgent.title);
      await expect(website).toHaveCount(0);
      await expect(page.getByText(slotText('disabledHelp'), { exact: true }).first()).toBeVisible();
      await expect(
        page.getByText(`${slotText('shared')}: ${slotText('staff_chatbot')}`, { exact: true })
      ).toBeVisible();
      await saveSlot.click();
      await confirm();
      await expect(individual).toBeFocused();
      await expect(individual).toHaveAttribute('aria-invalid', 'true');
      await expect(website).toHaveCount(0);
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=admin]').analyze()).violations
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: info.outputPath('slot-feedback.png'), fullPage: true });
      await saveSlot.click();
      await confirm();
      await expect(page.getByText(copy('uncertain'), { exact: true })).toBeVisible();
      await expect(button(copy('reset'))).toBeDisabled();
      await expect(saveSlot).toBeDisabled();
      await expect(individual).toHaveValue(assignmentAgent.title);
      await expect(website).toHaveCount(0);
      slotsStatus = 200;
      await button(slotText('refresh')).click();
      await expect(button(copy('reset'))).toBeEnabled();
      await button(copy('reset')).click();
      await expect(website).toHaveCount(0);
      await button(copy('clearAssignment')).click();
      await expect(individual).toHaveValue('');
      await expect(individual).toBeFocused();
      await saveSlot.click();
      const slotReview = page.getByRole('dialog');
      await expect(slotReview.getByText(slotText('unassigned'), { exact: true })).toBeVisible();
      await expect(slotReview.getByText(slotText('fallback'), { exact: true })).toBeVisible();
      await expect(slotReview.getByText(slotText('shared'), { exact: true })).toHaveCount(0);
      await expect(slotReview.locator('button[type=submit]')).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'destructive');
      await confirm();
      await expect(page).toHaveURL('/admin/agent-slots/individual_chatbot');
      await expect(page.getByRole('main')).toContainText(slotText('unassigned'));
      expect(slotWrites).toEqual([
        { agentId: assignmentAgent.id },
        { agentId: assignmentAgent.id },
        { agentId: null },
      ]);
      await page.getByRole('link', { name: slotText('edit'), exact: true }).click();
      await expect(individual).toBeVisible();
      agentsStatus = 403;
      await button(slotText('refresh')).click();
      await expect(page.locator('input[id^=slot-]')).toHaveCount(0);
    });
