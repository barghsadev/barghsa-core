import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import {
  aiCatalogueDraftRoutes,
  setupAiCatalogueDraft,
  slotDraftRoutes,
} from './ai-catalogue-draft-fixture';
import { test, expect } from './coverage-fixture';

test.use({ viewport: { width: 390, height: 844 } });

for (const locale of ['en', 'fa'] as const) {
  for (const { id, path, cancel, field, list } of aiCatalogueDraftRoutes) {
    test(`${id} asks before discarding catalogue edits (${locale})`, async ({ page }) => {
      await setupAiCatalogueDraft(page, locale);
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/') && request.method() !== 'GET') writes++;
      });
      const value =
        id === 'model-budget' ? '1250000' : locale === 'fa' ? 'راهنمای خدمات' : 'Service guide';
      const input = page.locator(field);
      const form = page.getByRole('form').filter({ has: input });
      const cancelButton = form.getByRole('button', {
        name: locale === 'fa' ? 'لغو' : 'Cancel',
        exact: true,
      });
      const back = page.locator(`main header nav a[href="${cancel}"]`).first();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });

      await page.goto(path);
      await expect(input).toBeEnabled();
      await expect(page.locator(`main header nav a[href="${list}"]`).first()).toBeVisible();
      const original = await input.inputValue();
      await input.fill(value);
      await expect(cancelButton).toBeInViewport();
      await cancelButton.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      await expect(input).toHaveValue(value);
      await back.click();
      await discard.click();
      await expect(page).toHaveURL(cancel);
      await expect(form).toHaveCount(0);

      await page.goto(path);
      await expect(input).toHaveValue(original);
      await cancelButton.click();
      await expect(page).toHaveURL(cancel);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
  for (const { id, path, cancel, field, list } of slotDraftRoutes) {
    test(`${id} protects the pending assignment (${locale})`, async ({ page }) => {
      await setupAiCatalogueDraft(page, locale, true);
      let writes = 0;
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/agent-slots/') && request.method() !== 'GET')
          writes++;
      });
      const picker = page.locator(field);
      const form = page.getByRole('form').filter({ has: picker });
      const cancelButton = form.getByRole('button', {
        name: locale === 'fa' ? 'لغو' : 'Cancel',
        exact: true,
      });
      const savedAssignment = page.locator(`main header nav a[href="${cancel}"]`);
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });

      await page.goto(path);
      await expect(picker).toBeEnabled();
      await expect(page.locator(`main header nav a[href="${list}"]`)).toBeVisible();
      const clearsAssignment = id === 'staff_chatbot';
      const original = clearsAssignment ? 'Local support' : '';
      await expect(picker).toHaveValue(original);
      if (clearsAssignment) {
        await form
          .getByRole('button', { name: aiAgentFormText('clearAssignment', locale) })
          .click();
      } else {
        await picker.fill('Customer guide');
        await page.getByRole('option', { name: 'Customer guide', exact: true }).click();
      }
      await expect(cancelButton).toBeInViewport();
      await cancelButton.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      await expect(picker).toHaveValue(clearsAssignment ? '' : 'Customer guide');
      await savedAssignment.click();
      await discard.click();
      await expect(page).toHaveURL(cancel);
      await expect(form).toHaveCount(0);

      await page.goto(path);
      await expect(picker).toHaveValue(original);
      await cancelButton.click();
      await expect(page).toHaveURL(cancel);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
}
