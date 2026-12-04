import { test, expect } from './coverage-fixture';
import { fullNavigation } from './navigation-fixture';
import { standardMaintenanceNotice } from '@barghsa/i18n/maintenance-public';
import { tSolar } from '@barghsa/i18n/solar';

const settings = [
  {
    capability: 'electricity_checkout',
    active: true,
    reason: { fa: 'تا پایان بررسی', en: 'Checkout is being checked' },
    estimatedUntil: '2099-01-01T00:00:00.000Z',
    owner: 'Operations',
    version: 1,
    updatedAt: '2026-09-24T00:00:00.000Z',
  },
  ...(['saving_orders', 'solar_requests', 'wallet_topup', 'ai_chat'] as const).map(
    (capability) => ({
      capability,
      active: false,
      reason: null,
      estimatedUntil: null,
      owner: null,
      version: 0,
      updatedAt: null,
    })
  ),
];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('barghsa.locale')) localStorage.setItem('barghsa.locale', 'fa');
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({ json: { isStaff: false, userId: 'customer', requiresTosAcceptance: false } })
  );
  await page.route('**/api/maintenance', (route) =>
    route.fulfill({ json: { capabilities: settings } })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
});

test('paused checkout shows a bilingual reason and support while other intake stays open', async ({
  page,
}) => {
  await page.goto('/electricity/order');
  await expect(page.getByRole('heading', { name: 'این خدمت موقتاً در دسترس نیست' })).toBeVisible();
  await expect(page.getByText('تا پایان بررسی', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'تماس با پشتیبانی' })).toHaveAttribute(
    'href',
    '/tickets'
  );
  await page.evaluate(() => localStorage.setItem('barghsa.locale', 'en'));
  await page.reload();
  await expect(page.getByText('Checkout is being checked')).toBeVisible();
  await page.goto('/solar/requests/new');
  await expect(
    page.getByRole('heading', { name: tSolar('title', 'en'), exact: true })
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Service temporarily unavailable' })).toHaveCount(
    0
  );
  await page.route('**/api/maintenance', (route) =>
    route.fulfill({ json: { capabilities: [{ ...settings[0], reason: null }] } })
  );
  await page.goto('/electricity/order');
  await expect(page.getByText(standardMaintenanceNotice.en, { exact: true })).toBeVisible();
  await expect(page.getByText('Checkout is being checked')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Contact support' })).toHaveAttribute(
    'href',
    '/tickets'
  );
});

test('paused AI chat shows support without taking down the customer workspace', async ({
  page,
}) => {
  await page.route('**/api/maintenance', (route) =>
    route.fulfill({
      json: {
        capabilities: [
          {
            ...settings[0],
            capability: 'ai_chat',
            reason: { fa: 'بررسی دستیار', en: 'Checking the assistant' },
          },
        ],
      },
    })
  );
  await page.goto('/ai');
  await expect(page.getByText('بررسی دستیار', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'تماس با پشتیبانی' })).toHaveAttribute(
    'href',
    '/tickets'
  );
});

test('staff can prepare a versioned maintenance change', async ({ page }) => {
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        userId: 'operator',
        navigation: fullNavigation('staff'),
        operatingContext: 'staff',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
  let submitted: Record<string, unknown> | null = null;
  let current = settings[0]!;
  await page.route('**/api/admin/maintenance', (route) => route.fulfill({ json: settings }));
  await page.route('**/api/admin/maintenance/electricity_checkout', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { ...current, canEdit: true } });
    submitted = route.request().postDataJSON() as Record<string, unknown>;
    current = {
      ...current,
      active: false,
      reason: null,
      owner: null,
      estimatedUntil: null,
      version: 2,
    };
    return route.fulfill({ json: current });
  });
  await page.goto('/admin/maintenance');
  await expect(page.getByRole('heading', { name: 'توقف موقت خدمات' })).toBeVisible();
  await expect(page.locator('time[datetime="2099-01-01T00:00:00.000Z"]')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'ثبت سفارش برق', exact: true }).click();
  await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
  await expect(page.getByText('Operations')).toBeVisible();
  await page.getByRole('link', { name: 'مدیریت', exact: true }).click();
  await page.getByRole('radio', { name: 'در دسترس', exact: true }).check();
  await page.getByRole('button', { name: 'ذخیره تغییر' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'تأیید' }).click();
  await expect.poll(() => submitted).toMatchObject({ active: false, expectedVersion: 1 });
  await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
  await expect(page.getByRole('main')).toContainText('در دسترس');
});
