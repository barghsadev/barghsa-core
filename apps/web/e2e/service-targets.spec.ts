import { crmShell } from './crm-shell-fixture';
import { mockOppositeNumerals } from './number-preference-fixture';
import { test, expect } from './coverage-fixture';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
test('target validation and confirmation preserve settings through a failed save', async ({
  page,
}) => {
  await crmShell(page, 'en');
  await mockOppositeNumerals(page, 'en');
  let values = { ticket: 24, verification_case: null, consultation: 48 },
    verified = false,
    fail = true,
    reads = 0;
  const attempts: unknown[] = [];
  await page.route('**/api/admin/config/service-response-targets', (route) => {
    if (route.request().method() === 'GET') {
      reads++;
      return route.fulfill({ json: values });
    }
    attempts.push(route.request().postDataJSON());
    if (!verified) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
    if (fail) return route.fulfill({ status: 500, json: {} });
    values = route.request().postDataJSON();
    return route.fulfill({ json: values });
  });
  await page.route('**/api/auth/step-up', (route) => {
    verified = true;
    return route.fulfill({ json: { verified: true } });
  });
  await page.route('**/api/admin/config/escalation-policy', (route) =>
    route.fulfill({ status: 403, json: {} })
  );
  await page.goto('/admin/service-targets/response-times/edit');
  const input = page.getByLabel('Hours — Tickets', { exact: true });
  const reviewChanges = page.getByRole('button', {
    name: tServiceSettings('workflow.reviewChanges', 'en'),
    exact: true,
  });
  for (const invalid of ['0', '1.5', '8761']) {
    await input.fill(invalid);
    await reviewChanges.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await input.fill('72');
  const consultation = page.getByLabel('Hours — Consultation requests', { exact: true });
  const summary = page.locator('details').filter({ has: consultation }).locator('summary');
  await summary.click();
  await consultation.fill('96');
  await summary.click();
  await expect(consultation).not.toBeVisible();
  await expect(summary).toContainText('۹۶');
  await reviewChanges.click();
  const dialog = page.getByRole('dialog');
  const ticketReview = dialog.getByRole('heading', { name: 'Tickets', exact: true }).locator('..');
  await expect(ticketReview.getByRole('term')).toHaveText(['Saved value', 'Proposed value']);
  await expect(ticketReview.getByRole('definition')).toHaveText(['۲۴ Hours', '۷۲ Hours']);
  const consultationReview = dialog
    .getByRole('heading', { name: 'Consultation requests', exact: true })
    .locator('..');
  await expect(consultationReview.getByRole('definition')).toHaveText(['۴۸ Hours', '۹۶ Hours']);
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await dialog.getByLabel('Confirm your password').fill('Test-password');
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'The outcome is unconfirmed.' })
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Confirm', exact: true })).toBeDisabled();
  expect(values.ticket).toBe(24);
  expect(values.consultation).toBe(48);
  await expect(page.getByText('Changes saved.', { exact: true })).toHaveCount(0);
  expect(attempts).toHaveLength(2);
  const readsBeforeRecovery = reads;
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh response targets', exact: true }).click();
  await expect(reviewChanges).toBeEnabled();
  await expect(input).toHaveValue('72');
  await expect(consultation).toHaveValue('96');
  expect(reads).toBe(readsBeforeRecovery + 1);
  expect(attempts).toHaveLength(2);
  fail = false;
  await reviewChanges.click();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(attempts).toEqual(
    Array(3).fill({ ticket: 72, verification_case: null, consultation: 96 })
  );
});
test('target settings deny controls when access is unavailable', async ({ page }) => {
  await crmShell(page, 'en');
  await page.route('**/api/admin/config/service-response-targets', (route) =>
    route.fulfill({ status: 403, json: {} })
  );
  await page.route('**/api/admin/config/escalation-policy', (route) =>
    route.fulfill({ status: 403, json: {} })
  );
  await page.goto('/admin/service-targets/response-times/edit');
  await expect(
    page.getByRole('group', { name: 'Response target hours', exact: true }).getByRole('alert')
  ).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
});
