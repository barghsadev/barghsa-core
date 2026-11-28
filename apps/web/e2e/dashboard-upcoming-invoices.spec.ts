import { fulfillDashboard } from './dashboard-fixture';
import { test, expect } from './coverage-fixture';
import { shellText } from '@barghsa/i18n/shell';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { dashboardText } from '@barghsa/i18n/dashboard';

test('dashboard shows invoices, orders and contracts, then clears them after switching profiles', async ({
  page,
  baseURL,
  isMobile,
}) => {
  await page.addInitScript(() => localStorage.setItem('barghsa.locale', 'en'));
  await page
    .context()
    .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'dashboard-csrf' }]);
  const firstProfile = '99111111-1111-4111-8111-111111111111';
  const secondProfile = '99222222-2222-4222-8222-222222222222';
  let activeProfileId = firstProfile;
  let profileSwitches = 0;
  const invoiceId = '01900000-0000-7000-8000-000000000001';
  const futureInvoiceId = '01900000-0000-7000-8000-000000000002';
  const overdueInvoiceId = '01900000-0000-7000-8000-000000000003';
  const savingOrderId = '01900000-0000-7000-8000-000000000004';
  const electricityOrderId = '01900000-0000-7000-8000-000000000005';
  const contractId = '01900000-0000-7000-8000-000000000006';
  const undatedContractId = '01900000-0000-7000-8000-000000000007';
  const serviceStartsAt = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const serviceEndsAt = new Date(Date.now() + 10 * 86_400_000).toISOString();
  const dueAt = new Date(Date.now() + 3 * 86_400_000).toISOString();
  const payableFrom = new Date(Date.now() + 2 * 86_400_000).toISOString();
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({ json: { userId: 'viewer', isStaff: false, requiresTosAcceptance: false } })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          {
            id: firstProfile,
            isDefault: true,
            title: null,
            nationalId: null,
            profileType: 'INDIVIDUAL',
            status: 'ACTIVE',
            firstName: 'Ari',
            lastName: 'Buyer',
          },
          {
            id: secondProfile,
            isDefault: false,
            title: null,
            nationalId: null,
            profileType: 'LEGAL',
            status: 'ACTIVE',
            firstName: 'Nova',
            lastName: 'Energy',
          },
        ],
        hasDefault: true,
        activeProfileId,
      },
    })
  );
  await page.route('**/api/profiles/switch/' + secondProfile, (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['x-csrf-token']).toBe('dashboard-csrf');
    profileSwitches++;
    activeProfileId = secondProfile;
    return route.fulfill({ json: { activeProfileId } });
  });
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/dashboard{,/**}', (route) =>
    fulfillDashboard(route, {
      json: {
        profile: {
          id: activeProfileId,
          name: activeProfileId === firstProfile ? 'Ari Buyer' : 'Nova Energy',
        },
        access: { wallet: true, invoices: true, orders: true, contracts: true },
        wallet: {
          balance: '500000',
          postedBalance: '500000',
          reservedBalance: '0',
          currency: 'IRR',
          lowBalanceWarning: false,
        },
        activeOrders: 0,
        pendingInvoices: activeProfileId === firstProfile ? 3 : 0,
        openTickets: 0,
        contracts: { active: 0, total: 0 },
        quickStatus: {
          activeContracts: 0,
          pendingOrders: 0,
          openTickets: 0,
          unpaidInvoices: activeProfileId === firstProfile ? 3 : 0,
        },
        upcomingInvoices:
          activeProfileId === firstProfile
            ? [
                {
                  invoiceId: overdueInvoiceId,
                  dueAt: new Date(Date.now() - 86_400_000).toISOString(),
                  payableFrom: null,
                  remainingAmount: '50000',
                },
                { invoiceId, dueAt, payableFrom: null, remainingAmount: '250000' },
                {
                  invoiceId: futureInvoiceId,
                  dueAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
                  payableFrom,
                  remainingAmount: '100000',
                },
              ]
            : [],
        recentOrders:
          activeProfileId === firstProfile
            ? [
                {
                  kind: 'saving',
                  orderId: savingOrderId,
                  status: 'in_progress',
                  submittedAt: '2026-09-29T12:00:00.000Z',
                  amountIrR: '250000',
                },
                {
                  kind: 'electricity',
                  orderId: electricityOrderId,
                  status: 'submitted',
                  submittedAt: '2026-09-28T12:00:00.000Z',
                  amountIrR: null,
                },
              ]
            : [],
        activeContracts:
          activeProfileId === firstProfile
            ? [
                {
                  contractId,
                  contractNumber: '42',
                  serviceType: 'electricity',
                  status: 'Active',
                  serviceStartsAt,
                  serviceEndsAt,
                },
                {
                  contractId: undatedContractId,
                  contractNumber: '43',
                  serviceType: 'savings',
                  status: 'Active',
                  serviceStartsAt: null,
                  serviceEndsAt: null,
                },
              ]
            : [],
      },
    })
  );

  await page.goto('/app');
  const invoices = page.getByRole('region', { name: 'Upcoming invoices' });
  await expect(invoices).toBeVisible();
  await expect(invoices.getByRole('term')).toHaveText(dashboardText('invoice.payableInList', 'en'));
  await expect(invoices.getByRole('definition')).toHaveText(formatCurrencyIrr(300000, 'en'));
  await expect(invoices.getByText('3 days remaining')).toBeVisible();
  await expect(invoices.getByText('Overdue')).toHaveClass(/text-destructive/);
  await expect(invoices.getByRole('link', { name: `Pay now · ${invoiceId}` })).toHaveAttribute(
    'href',
    `/invoices/${invoiceId}`
  );
  await expect(
    invoices.getByRole('link', { name: `View invoice · ${futureInvoiceId}` })
  ).toHaveAttribute('href', `/invoices/${futureInvoiceId}`);
  await expect(invoices.getByRole('link', { name: 'View all' })).toHaveAttribute(
    'href',
    '/invoices?status=unpaid'
  );
  const orders = page.getByRole('region', { name: 'Recent orders' });
  await expect(orders).toBeVisible();
  await expect(orders.getByText('In progress')).toBeVisible();
  await expect(orders.getByText('Amount not available yet')).toBeVisible();
  await expect(orders.getByText(/250,000/)).toBeVisible();
  await expect(orders.getByRole('link', { name: `View order · ${savingOrderId}` })).toHaveAttribute(
    'href',
    `/savings/orders/${savingOrderId}`
  );
  await expect(
    orders.getByRole('link', { name: `View order · ${electricityOrderId}` })
  ).toHaveAttribute('href', `/electricity/orders/${electricityOrderId}`);
  await expect(orders.getByRole('link', { name: 'View all electricity orders' })).toHaveAttribute(
    'href',
    '/electricity/orders'
  );
  await expect(orders.getByRole('link', { name: 'View all saving orders' })).toHaveAttribute(
    'href',
    '/savings/orders'
  );
  const contracts = page.getByRole('region', { name: 'Active contracts' });
  await expect(contracts).toBeVisible();
  await expect(contracts.getByText('50% of term elapsed')).toBeVisible();
  await expect(contracts.getByText('Term progress is not available yet.')).toBeVisible();
  await expect(contracts.getByRole('progressbar', { name: '50% of term elapsed' })).toHaveAttribute(
    'aria-valuenow',
    '50'
  );
  const contractHref = await contracts
    .getByRole('link', { name: 'View contract · 42' })
    .getAttribute('href');
  const contractUrl = new URL(contractHref!, 'http://localhost');
  expect(contractUrl.pathname).toBe(`/contracts/${contractId}`);
  expect(contractUrl.searchParams.get('state')).toBe('Active');
  await expect(contracts.getByRole('link', { name: 'View all' })).toHaveAttribute(
    'href',
    /\/contracts\?state=Active/
  );

  async function switchLanguage(name: string, locale: 'en' | 'fa') {
    const control = page.getByRole('button', { name, exact: true });
    const inAccountMenu = !(await control.isVisible());
    if (inAccountMenu) {
      const menu = page.getByRole('button', {
        name: shellText('accountMenu', locale),
        exact: true,
      });
      if (isMobile) await menu.tap();
      else await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
    }
    if (isMobile) await control.tap();
    else await control.click();
    await expect(page.locator('html')).toHaveAttribute('lang', locale === 'en' ? 'fa' : 'en');
    if (inAccountMenu) {
      await page.keyboard.press('Escape');
      await expect(
        page.locator('[data-slot="popover-content"]').filter({
          has: page.locator('a[href="/settings"]'),
        })
      ).not.toBeVisible();
    }
  }
  await switchLanguage('Switch language to Persian', 'en');
  const persianInvoices = page.getByRole('region', { name: 'فاکتورهای پیش‌رو' });
  await expect(persianInvoices).toBeVisible();
  await expect(persianInvoices).toHaveCSS('direction', 'rtl');
  await expect(page.getByRole('region', { name: 'آخرین سفارش‌ها' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'قراردادهای فعال' })).toBeVisible();
  await switchLanguage('تغییر زبان به انگلیسی', 'fa');

  const menu = page.getByRole('button', { name: shellText('menu', 'en'), exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
    await menu.click();
  await page.getByRole('button', { name: 'Switch active profile', exact: true }).click();
  await page
    .getByRole('radiogroup', { name: 'Switch active profile' })
    .locator(`[role=radio][data-profile-id="${secondProfile}"]`)
    .click();
  await expect(page.getByRole('main').getByText('Nova Energy', { exact: true })).toBeVisible();
  expect(profileSwitches).toBe(1);
  await expect(invoices.getByText('No unpaid invoices for this profile.')).toBeVisible();
  await expect(invoices.getByRole('link', { name: `Pay now · ${invoiceId}` })).toHaveCount(0);
  await expect(orders.getByText('No orders for this profile yet.')).toBeVisible();
  await expect(orders.getByRole('link', { name: `View order · ${savingOrderId}` })).toHaveCount(0);
  await expect(contracts.getByText('No active contracts for this profile.')).toBeVisible();
  await expect(contracts.getByRole('link', { name: 'View contract · 42' })).toHaveCount(0);
});
