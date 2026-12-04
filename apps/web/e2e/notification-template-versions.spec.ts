import { crmShell } from './crm-shell-fixture';
import { notificationTemplate } from '../src/test/content-catalogue-fixtures';
import { expandListFilters, test, expect } from './coverage-fixture';
import { t } from '@barghsa/i18n/admin-ui';
import { notificationEventTitle } from '@barghsa/i18n/notification-forms';
test.use({ viewport: { width: 390, height: 844 } });

for (const locale of ['en', 'fa'] as const) {
  test(`preview selector and rendered version agree across filters (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const base = {
      ...notificationTemplate(),
      eventKey: 'fixture.versions',
      channel: 'in_app',
      locale,
      subject: 'Notice for {{user.name}}',
      variables: [{ name: 'user.name', description: 'Recipient name' }],
      publishedAt: null,
    };
    await page.route('**/api/admin/notifications/templates*', (route) =>
      route.fulfill({
        json:
          new URL(route.request().url()).searchParams.get('status') === 'archived'
            ? [
                {
                  ...base,
                  id: 'archived-v1',
                  version: 1,
                  status: 'archived',
                  isActive: false,
                  bodyTemplate: 'Archived {{user.name}}',
                },
              ]
            : [
                {
                  ...base,
                  id: 'draft-v3',
                  version: 3,
                  status: 'draft',
                  isActive: false,
                  bodyTemplate: 'Draft {{user.name}}',
                },
                {
                  ...base,
                  id: 'active-v2',
                  version: 2,
                  status: 'active',
                  isActive: true,
                  bodyTemplate: 'Active {{user.name}}',
                },
                {
                  ...base,
                  id: 'sms-v1',
                  channel: 'sms',
                  version: 1,
                  status: 'draft',
                  isActive: false,
                  bodyTemplate: 'SMS {{user.name}}',
                },
                {
                  ...base,
                  id: 'other-v1',
                  eventKey: 'payment.invoice_overdue',
                  version: 1,
                  status: 'draft',
                  isActive: false,
                  bodyTemplate: 'Other {{user.name}}',
                },
              ],
      })
    );
    await page.goto('/admin/notifications/preview');
    const catalogueEvent = page.locator('#notification-event-filter');
    await expect(catalogueEvent).toBeHidden();

    const version = page.locator('#tpl-preview-version');
    const body = page.locator('pre');
    const title = page.getByText('Notice for user.name', { exact: true });
    const versionLabel = (number: number, status: string) =>
      `v${new Intl.NumberFormat(locale).format(number)} · ${t(`admin.notifications.${status}`, locale)}`;
    await expect(body).toHaveText('Active user.name');
    await expect(title).toBeVisible();
    await expect(version).toHaveValue(versionLabel(2, 'active'));
    await version.fill(locale === 'fa' ? 'invoice overdue' : 'سررسید فاکتور');
    const versionOption = page.getByRole('option', { name: versionLabel(1, 'draft'), exact: true });
    await expect(versionOption).toHaveAccessibleDescription(
      new RegExp(notificationEventTitle('payment.invoice_overdue', locale))
    );
    await expect(body).toHaveText('Active user.name');
    await version.press('Enter');
    await expect(page).toHaveURL(/preview_version=other-v1/);
    await expect(body).toHaveText('Other user.name');
    await version.click();
    await page.getByRole('option', { name: versionLabel(3, 'draft'), exact: true }).click();
    await expect(body).toHaveText('Draft user.name');
    await expect(version).toHaveValue(versionLabel(3, 'draft'));
    await page.locator('#tpl-preview-channel').selectOption('sms');
    await expect(version).toHaveValue(versionLabel(1, 'draft'));
    await expect(body).toHaveText('SMS user.name');
    await expect(title).toHaveCount(0);
    await page.locator('#tpl-preview-channel').selectOption('in_app');
    const event = page.locator('#tpl-preview-event');
    await event.fill(locale === 'fa' ? 'invoice overdue' : 'سررسید فاکتور');
    const overdue = page.getByRole('option', {
      name: notificationEventTitle('payment.invoice_overdue', locale),
      exact: true,
    });
    await expect(overdue).toHaveAccessibleDescription('payment.invoice_overdue');
    await expect(body).toHaveText('Active user.name');
    await expect(version).toHaveValue(versionLabel(2, 'active'));
    await event.press('Escape');
    await expect(event).toHaveValue('');
    await event.fill('payment.invoice_overdue');
    await event.press('Enter');
    await expect(page).toHaveURL(/preview_event=payment.invoice_overdue/);
    await expect(event).toHaveValue(notificationEventTitle('payment.invoice_overdue', locale));
    await page.locator('#tpl-preview-locale').selectOption(locale);
    await expect(version).toHaveValue(versionLabel(1, 'draft'));
    await expect(body).toHaveText('Other user.name');
    await expect(title).toBeVisible();
    await expect(body).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
    await expect(page.getByText('Recipient name', { exact: true })).toBeVisible();
    await page
      .getByRole('button', { name: t('admin.notifications.allEvents', locale), exact: true })
      .click();
    await expect(event).toHaveValue('');
    await expect(page).toHaveURL((url) => !url.searchParams.has('preview_event'));
    await expect(body).toHaveText('Active user.name');
    await expandListFilters(page, locale);
    await expect(catalogueEvent).toBeVisible();
    await page
      .getByRole('combobox', { name: t('admin.notifications.allStatus', locale), exact: true })
      .selectOption('archived');
    await expect(version).toHaveValue(versionLabel(1, 'archived'));
    await expect(body).toHaveText('Archived user.name');
  });
}
