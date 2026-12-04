import { productionManifest } from './production-manifest';
import { fullNavigation } from './navigation-fixture';
import { fulfillDashboard } from './dashboard-fixture';
import { cookieResponse } from './cookie-response';
import { test, expect, type Page } from './coverage-fixture';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { t } from '@barghsa/i18n/app';
import { t as workspaceText } from '@barghsa/i18n/workspace';

const profile = (id: string) => ({
  id,
  profileType: 'LEGAL',
  isDefault: false,
  status: 'ACTIVE',
  title: id,
  firstName: null,
  lastName: null,
  nationalId: null,
});
async function shell(page: Page) {
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'switch-viewer',
        isStaff: false,
        navigation: fullNavigation('customer', 'LEGAL'),
        operatingContext: 'customer',
        requiresTosAcceptance: false,
      },
    })
  );
  await page.route('**/api/invitations/pending', (route) =>
    route.fulfill({ json: { invitations: [] } })
  );
  await page.route('**/api/v1/notifications**', (route) =>
    route.fulfill({ json: { data: [], next_cursor: null, unread_count: 0 } })
  );
}
async function openProfileMenu(page: Page) {
  const menu = page.locator('button[aria-controls="dashboard-menu"]');
  await expect(menu).toBeAttached();
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false') {
    await menu.click();
  }
}

async function pickProfile(page: Page, id: string) {
  await page.locator('#profile-switcher').click();
  await page
    .getByRole('radiogroup')
    .locator('[role=radio][data-profile-id="' + id + '"]')
    .click();
}

for (const locale of ['fa', 'en'] as const) {
  test(`default profile chooser keeps its title and save action visible with a long list (${locale})`, async ({
    page,
    baseURL,
  }) => {
    const width = locale === 'fa' ? 320 : 1280;
    await page.setViewportSize({ width, height: 640 });
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await shell(page);
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'choice-token' }]);
    const profiles = Array.from({ length: 12 }, (_entry, index) => ({
      ...profile(`70000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`),
      title: index === 11 ? 'LongCompanyName'.repeat(7) : `Example company ${index + 1}`,
    }));
    const last = profiles.at(-1)!.id;
    let active: string | null = null;
    const attempts: string[] = [];
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: profiles.map((record) => ({ ...record, isDefault: record.id === active })),
          hasDefault: active !== null,
          activeProfileId: active,
        },
      })
    );
    await page.route('**/api/profiles/switch/*', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      expect(route.request().headers()['x-csrf-token']).toBe('choice-token');
      attempts.push(new URL(route.request().url()).pathname.split('/').at(-1)!);
      if (attempts.length === 1) return route.fulfill({ status: 503, json: {} });
      active = last;
      return route.fulfill({ json: { activeProfileId: active } });
    });
    await page.goto('/app');
    const title = workspaceText('dashboard.profile.default.title', locale);
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const list = dialog.getByRole('radiogroup');
    const choice = list.getByRole('radio').last();
    const save = dialog.getByRole('button', {
      name: workspaceText('dashboard.profile.default.setAsDefault', locale),
      exact: true,
    });
    await expect(list.getByRole('radio')).toHaveCount(12);
    await expect(dialog.getByRole('heading', { name: title, exact: true })).toBeInViewport();
    await expect(save).toBeInViewport();
    expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true
    );
    expect(
      await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)
    ).toBeLessThanOrEqual(1);
    await choice.check();
    await expect(choice).toBeChecked();
    await expect(save).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(attempts).toEqual([]);
    await save.click();
    await expect(dialog.getByRole('alert')).toBeInViewport();
    await expect(choice).toBeChecked();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toEqual([last, last]);
  });
}

for (const locale of ['fa', 'en'] as const) {
  test(`profile settings changes the saved default and recovers failed switches (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await shell(page);
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'settings-token' }]);
    const first = '99111111-1111-4111-8111-111111111111';
    const second = '99222222-2222-4222-8222-222222222222';
    const storedDefault = first;
    const savedProfile = (id: string) => ({
      ...profile(id),
      isDefault: id === storedDefault,
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    });
    let active = first;
    let attempts = 0;
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [savedProfile(first), savedProfile(second)],
          activeProfileId: active,
          hasDefault: true,
        },
      })
    );
    await page.route(/\/api\/profiles\/99[0-9a-f-]{34}$/, (route) => {
      const id = route.request().url().split('/').at(-1)!;
      return route.fulfill({
        json: {
          ...savedProfile(id),
          addresses: [],
          canEditIdentity: false,
          legalInfo: {
            legalName: 'Example Company',
            nationalIdentifier: '12345678901',
            registrationNumber: '123',
            companyTypeId: 'private-joint-stock',
            economicCode: null,
            representativeFirstName: 'Sara',
            representativeLastName: 'Example',
            representativeNationalId: '0010350829',
            representativeFullAddress: 'Representative address',
            representativePostalCode: '1234567890',
            representativeTitle: 'Director',
            representativeRelationship: 'Authorized representative',
          },
        },
      });
    });
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/onboarding/documents/*', (route) =>
      route.fulfill({ json: { documents: [] } })
    );
    await page.route(`**/api/profiles/default/${second}`, (route) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['x-csrf-token']).toBe('settings-token');
      attempts++;
      if (attempts === 1) return route.fulfill({ status: 503, json: {} });
      if (attempts === 2) return route.fulfill({ json: { activeProfileId: 'wrong-profile' } });
      active = second;
      return route.fulfill({ json: { activeProfileId: active } });
    });
    await page.goto('/settings/profile');
    const preferences = page.getByRole('region', {
      name: locale === 'fa' ? 'انتخاب پروفایل پیش‌فرض' : 'Select Default Profile',
    });
    const selector = preferences.getByRole('combobox');
    async function selectSecond() {
      await selector.fill(second);
      await page.getByRole('option', { name: second, exact: true }).click();
    }
    await expect(selector).toHaveValue(first);
    await page.evaluate(() => {
      document.documentElement.dataset.profileSettingsSentinel = 'retained';
    });
    for (let attempt = 1; attempt <= 2; attempt++) {
      await selectSecond();
      await expect.poll(() => attempts).toBe(attempt);
      await expect(
        preferences.getByRole('alert').filter({
          hasText: locale === 'fa' ? 'تغییر پروفایل با خطا مواجه شد' : 'Failed to switch profile',
        })
      ).toHaveText(locale === 'fa' ? 'تغییر پروفایل با خطا مواجه شد' : 'Failed to switch profile');
      await expect(selector).toBeDisabled();
      await page
        .getByRole('button', { name: tSettingsForms('refreshConfirmation', locale), exact: true })
        .click();
      await expect(
        page.getByRole('alert').filter({ hasText: tSettingsForms('confirmationMismatch', locale) })
      ).toBeVisible();
      expect(attempts).toBe(attempt);
      await page
        .getByRole('button', { name: tSettingsForms('resetCapture', locale), exact: true })
        .click();
      await expect(selector).toBeEnabled();
      await expect(selector).toHaveValue(first);
    }
    await selectSecond();
    await expect(selector).toHaveValue(second);
    await expect(preferences.getByRole('alert')).toHaveCount(0);
    expect(attempts).toBe(3);
    await expect(page.locator('html')).toHaveAttribute(
      'data-profile-settings-sentinel',
      'retained'
    );
    await expect(page).toHaveURL(/\/settings\/profile$/);
    const settingsSelectorId = await selector.getAttribute('id');
    expect(settingsSelectorId).toBeTruthy();
    await openProfileMenu(page);
    const sidebarSelector = page.locator('#profile-switcher');
    await expect(sidebarSelector).toContainText(second);
    expect(await sidebarSelector.getAttribute('id')).not.toBe(settingsSelectorId);
    await page.reload();
    await expect(selector).toHaveValue(second);
  });
}

for (const locale of ['fa', 'en'] as const) {
  test(`accepting an invitation refreshes profiles and uses rotated CSRF (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page);
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'before-accept' }]);
    const invitationId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const invitedProfileId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    let accepted = false,
      attempts = 0,
      active = '99444444-4444-4444-8444-444444444444';
    await page.route('**/api/invitations/pending', (route) =>
      route.fulfill({
        json: {
          invitations: accepted
            ? []
            : [
                {
                  id: invitationId,
                  profileId: invitedProfileId,
                  profileName: 'Inviting company',
                  role: 'Finance',
                  invitedBy: 'owner',
                  inviterName: 'Owner',
                  createdAt: '2026-09-01T01:00:00Z',
                  expiresAt: null,
                },
              ],
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            profile('99444444-4444-4444-8444-444444444444'),
            ...(accepted ? [profile(invitedProfileId)] : []),
          ],
          activeProfileId: active,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/dashboard{,/**}', (route) =>
      fulfillDashboard(route, {
        json: {
          wallet: { balance: 0, currency: 'IRR', lowBalanceWarning: false },
          activeOrders: 0,
          pendingInvoices: 0,
          openTickets: 0,
          contracts: { active: 0, total: 0 },
        },
      })
    );
    await page.route(`**/api/invitations/${invitationId}/accept`, (route) => {
      expect(route.request().headers()['x-csrf-token']).toBe('before-accept');
      expect(route.request().postDataJSON()).toEqual({
        expectedProfileId: invitedProfileId,
        expectedRole: 'Finance',
      });
      attempts++;
      if (attempts === 1)
        return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT:STATE' } } });
      accepted = true;
      return cookieResponse(route, {
        headers: { 'Set-Cookie': 'barghsa_csrf=after-accept; Path=/; SameSite=Strict' },
        json: {
          invitation: {
            id: invitationId,
            profileId: invitedProfileId,
            role: 'Finance',
            status: 'Accepted',
          },
        },
      });
    });
    await page.route(`**/api/profiles/switch/${invitedProfileId}`, (route) => {
      expect(route.request().headers()['x-csrf-token']).toBe('after-accept');
      active = invitedProfileId;
      return route.fulfill({ json: { activeProfileId: active } });
    });
    await page.goto('/dashboard');
    const accept = page.getByRole('button', {
      name: locale === 'fa' ? 'پذیرفتن' : 'Accept',
      exact: true,
    });
    await accept.click();
    await expect(
      page.getByText(locale === 'fa' ? 'خطا در پردازش دعوتنامه' : 'Error processing invitation', {
        exact: true,
      })
    ).toBeVisible();
    await expect(accept).toBeDisabled();
    await page
      .getByRole('alert')
      .filter({ hasText: t('invitation.banner.error', locale) })
      .getByRole('button', { name: t('team.retry', locale), exact: true })
      .click();
    await expect(accept).toBeEnabled();
    expect(
      (await page.context().cookies()).find((cookie) => cookie.name === 'barghsa_csrf')?.value
    ).toBe('before-accept');
    await accept.click();
    await expect(
      page.getByText(
        locale === 'fa' ? 'دعوتنامه با موفقیت پذیرفته شد' : 'Invitation accepted successfully',
        { exact: true }
      )
    ).toBeVisible();
    await openProfileMenu(page);
    const selector = page.locator('#profile-switcher');
    await selector.click();
    const invitedChoice = page
      .getByRole('radiogroup')
      .locator('[role=radio][data-profile-id="' + invitedProfileId + '"]');
    await expect(invitedChoice).toHaveCount(1);
    await invitedChoice.click();
    const menu = page.locator('button[aria-controls="dashboard-menu"]');
    if (await menu.isVisible()) await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await openProfileMenu(page);
    await expect(selector).toContainText(invitedProfileId);
    await expect(page).toHaveURL(/\/app$/);
    expect(attempts).toBe(2);
  });
  test(`selecting the only remaining profile clears old page data (${locale})`, async ({
    page,
  }) => {
    await shell(page);
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    let active: string | null = null;
    let dashboardReads = 0;
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [profile('99333333-3333-4333-8333-333333333333')],
          activeProfileId: active,
          hasDefault: active !== null,
        },
      })
    );
    await page.route('**/api/dashboard{,/**}', (route) => {
      dashboardReads++;
      return fulfillDashboard(route, {
        json: {
          wallet: { balance: active ? 987654 : 123456, currency: 'IRR', lowBalanceWarning: false },
          activeOrders: 0,
          pendingInvoices: 0,
          openTickets: 0,
          contracts: { active: 0, total: 0 },
        },
      });
    });
    await page.route('**/api/profiles/switch/99333333-3333-4333-8333-333333333333', (route) => {
      expect(route.request().method()).toBe('POST');
      active = '99333333-3333-4333-8333-333333333333';
      return route.fulfill({ json: { activeProfileId: active } });
    });
    await page.goto('/dashboard');
    await openProfileMenu(page);
    const selector = page.locator('#profile-switcher');
    await expect(selector).toContainText(locale === 'fa' ? 'انتخاب پروفایل' : 'Choose a profile');
    await expect(page.locator('main')).toContainText(locale === 'fa' ? '۱۲۳٬۴۵۶' : '123,456');
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).profileSwitchDocument = 'preserved';
    });
    let documentRequests = 0;
    page.on('request', (request) => {
      if (request.resourceType() === 'document') documentRequests++;
    });
    await pickProfile(page, '99333333-3333-4333-8333-333333333333');
    await expect(page.locator('main')).toContainText(locale === 'fa' ? '۹۸۷٬۶۵۴' : '987,654');
    await expect(page.locator('main')).not.toContainText(locale === 'fa' ? '۱۲۳٬۴۵۶' : '123,456');
    await expect(page.locator('#dashboard-navigation select')).toHaveCount(0);
    expect(dashboardReads).toBeGreaterThanOrEqual(2);
    expect(documentRequests).toBe(0);
    expect(
      await page.evaluate(
        () => (window as unknown as Record<string, unknown>).profileSwitchDocument
      )
    ).toBe('preserved');
  });
}

test('a failed switch keeps the existing selection and reports the error', async ({ page }) => {
  await shell(page);
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          profile('99111111-1111-4111-8111-111111111111'),
          profile('99222222-2222-4222-8222-222222222222'),
        ],
        activeProfileId: '99111111-1111-4111-8111-111111111111',
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/profiles/switch/99222222-2222-4222-8222-222222222222', (route) =>
    route.fulfill({ status: 403, json: { error: 'forbidden' } })
  );
  await page.goto('/dashboard');
  await openProfileMenu(page);
  await pickProfile(page, '99222222-2222-4222-8222-222222222222');
  await openProfileMenu(page);
  await expect(
    page
      .getByRole('complementary')
      .getByRole('alert')
      .getByText('تغییر پروفایل با خطا مواجه شد', { exact: true })
  ).toBeVisible();
  await page.getByRole('complementary').getByRole('button').last().click();
  await expect(page.locator('#profile-switcher')).toContainText(
    '99111111-1111-4111-8111-111111111111'
  );
});

test('the initial radio selection submits from the required profile dialog', async ({ page }) => {
  await shell(page);
  const entry = (await productionManifest())['src/lib/default-profile-command.ts'];
  expect(entry).toBeDefined();
  let commandLoads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/' + entry!.file) commandLoads++;
  });
  let active: string | null = null;
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          profile('99111111-1111-4111-8111-111111111111'),
          profile('99222222-2222-4222-8222-222222222222'),
        ],
        activeProfileId: active,
        hasDefault: active !== null,
      },
    })
  );
  await page.route('**/api/profiles/switch/99111111-1111-4111-8111-111111111111', (route) => {
    active = '99111111-1111-4111-8111-111111111111';
    return route.fulfill({ json: { activeProfileId: active } });
  });
  await page.goto('/dashboard');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const locale = (await page.locator('html').getAttribute('lang')) === 'en' ? 'en' : 'fa';
  const saved = page.getByText(t('dashboard.profile.default.saved', locale), { exact: true });
  await expect(saved).toHaveCount(0);
  const choices = dialog.getByRole('radio');
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toBeChecked();
  await choices.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(choices.last()).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(choices.first()).toBeChecked();
  expect(commandLoads).toBe(0);
  const switched = page.waitForRequest(
    '**/api/profiles/switch/99111111-1111-4111-8111-111111111111'
  );
  await dialog.getByRole('button').click();
  await switched;
  expect(commandLoads).toBe(1);
  await expect(dialog).toHaveCount(0);
  await expect(saved).toBeVisible();
  await openProfileMenu(page);
  await expect(page.locator('#profile-switcher')).toContainText(
    '99111111-1111-4111-8111-111111111111'
  );
});

test('switching refreshes another open tab without reloading either document', async ({
  context,
}) => {
  let active = '99111111-1111-4111-8111-111111111111';
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  for (const page of pages) {
    await shell(page);
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            profile('99111111-1111-4111-8111-111111111111'),
            profile('99222222-2222-4222-8222-222222222222'),
          ],
          activeProfileId: active,
          hasDefault: true,
        },
      })
    );
    await page.route('**/api/dashboard{,/**}', (route) =>
      fulfillDashboard(route, {
        json: {
          wallet: {
            balance: active === '99111111-1111-4111-8111-111111111111' ? 123456 : 987654,
            currency: 'IRR',
            lowBalanceWarning: false,
          },
          activeOrders: 0,
          pendingInvoices: 0,
          openTickets: 0,
          contracts: { active: 0, total: 0 },
        },
      })
    );
    await page.goto('/dashboard');
    await expect(page.locator('main')).toContainText('۱۲۳٬۴۵۶');
    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).profileSwitchDocument = 'preserved';
    });
  }
  await pages[0]!.route('**/api/profiles/switch/99222222-2222-4222-8222-222222222222', (route) => {
    active = '99222222-2222-4222-8222-222222222222';
    return route.fulfill({ json: { activeProfileId: active } });
  });
  await openProfileMenu(pages[0]!);
  await pickProfile(pages[0]!, '99222222-2222-4222-8222-222222222222');
  for (const page of pages) {
    await openProfileMenu(page);
    await expect(page.locator('#profile-switcher')).toContainText(
      '99222222-2222-4222-8222-222222222222'
    );
    await expect(page.locator('main')).toContainText('۹۸۷٬۶۵۴');
    await expect(page.locator('main')).not.toContainText('۱۲۳٬۴۵۶');
    expect(
      await page.evaluate(
        () => (window as unknown as Record<string, unknown>).profileSwitchDocument
      )
    ).toBe('preserved');
  }
});

test('late old-profile responses cannot overwrite the switched page or notification count', async ({
  page,
}) => {
  await shell(page);
  let active = '99111111-1111-4111-8111-111111111111';
  let releaseOld!: () => void;
  const oldReleased = new Promise<void>((resolve) => {
    releaseOld = resolve;
  });
  let oldReads = 0;
  let oldDashboardReads = 0;
  let oldDashboardReleased = 0;
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          profile('99111111-1111-4111-8111-111111111111'),
          profile('99222222-2222-4222-8222-222222222222'),
        ],
        activeProfileId: active,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/dashboard{,/**}', async (route) => {
    const requestedProfile = active;
    if (requestedProfile === '99111111-1111-4111-8111-111111111111') {
      oldReads++;
      oldDashboardReads++;
      await oldReleased;
      oldDashboardReleased++;
    }
    await fulfillDashboard(route, {
      json: {
        wallet: {
          balance: requestedProfile === '99111111-1111-4111-8111-111111111111' ? 123456 : 987654,
          currency: 'IRR',
          lowBalanceWarning: false,
        },
        activeOrders: 0,
        pendingInvoices: 0,
        openTickets: 0,
        contracts: { active: 0, total: 0 },
      },
    });
  });
  await page.route('**/api/v1/notifications**', async (route) => {
    const requestedProfile = active;
    if (requestedProfile === '99111111-1111-4111-8111-111111111111') {
      oldReads++;
      await oldReleased;
    }
    await route.fulfill({
      json: {
        data: [],
        next_cursor: null,
        unread_count: requestedProfile === '99111111-1111-4111-8111-111111111111' ? 19 : 3,
      },
    });
  });
  await page.route('**/api/profiles/switch/99222222-2222-4222-8222-222222222222', (route) => {
    active = '99222222-2222-4222-8222-222222222222';
    return route.fulfill({ json: { activeProfileId: active } });
  });
  const expectUnreadThree = async () => {
    const bell = page.getByTestId('notification-bell');
    const label = t('notifications.bellAria', 'fa').replace('{count}', '۳');
    await expect(bell).toHaveAttribute('aria-label', label);
    await expect(bell.locator('.barghsa-notification-count')).toHaveText('۳');
    await expect(bell.locator('..').locator(':scope > [role=status][aria-atomic=true]')).toHaveText(
      label
    );
  };
  try {
    await page.goto('/dashboard');
    await expect.poll(() => oldReads).toBeGreaterThanOrEqual(3);
    await expect.poll(() => oldDashboardReads).toBeGreaterThan(0);
    await openProfileMenu(page);
    await pickProfile(page, '99222222-2222-4222-8222-222222222222');
    await expect(page.locator('main')).toContainText('۹۸۷٬۶۵۴');
    await expectUnreadThree();
    releaseOld();
    // The old dashboard context request is aborted on switch; its delayed
    // fulfillment must not populate any of the new profile's widget resources.
    await expect.poll(() => oldDashboardReleased).toBeGreaterThan(0);
    await expect(page.locator('main')).toContainText('۹۸۷٬۶۵۴');
    await expect(page.locator('main')).not.toContainText('۱۲۳٬۴۵۶');
    await expectUnreadThree();
  } finally {
    releaseOld();
  }
});

for (const locale of ['en', 'fa'] as const)
  test(`a current empty profile directory opens onboarding without switching context (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await shell(page);
    await page.route('**/api/profiles', (route) =>
      route.fulfill({ json: { profiles: [], hasDefault: false, activeProfileId: null } })
    );
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') posts.push(request.url());
    });
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts).toEqual([]);
  });
