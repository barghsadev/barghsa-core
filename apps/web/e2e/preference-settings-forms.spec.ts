import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Route, Locator } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { fullNavigation } from './navigation-fixture';
import { t } from '@barghsa/i18n/app';
import { timezoneText } from '@barghsa/i18n/timezone';
import { shellText } from '@barghsa/i18n/shell';
import { tPreferenceSettingsForms as copy } from '@barghsa/i18n/preference-settings-forms';
import { preferencesText } from '@barghsa/i18n/preferences';
import { scanCriticalMain } from './critical-accessibility';
type Locale = 'en' | 'fa';
const profileId = '10000000-0000-4000-8000-000000000002';
const action = (page: Page, locale: Locale, key: string) =>
  page.getByRole('button', { name: copy(key, locale), exact: true });
async function chooseTimezone(input: Locator, zone: string) {
  await input.fill(zone);
  await input.page().getByRole('option').filter({ hasText: zone }).click();
}

for (const locale of ['en', 'fa'] as const) {
  test(`account settings group links and place time-zone recovery beside dated preferences (${locale})`, async ({
    page,
  }) => {
    const state = await setup(page, locale);
    await page.setViewportSize({ width: 320, height: 900 });
    let timezoneUnavailable = true;
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill(
        timezoneUnavailable ? { status: 503, json: {} } : { json: { timezone: 'Asia/Tehran' } }
      )
    );
    await page.goto('/settings');
    const main = page.getByRole('main');
    const account = main.getByRole('navigation', { name: preferencesText('account', locale) });
    await expect
      .poll(() =>
        account
          .getByRole('link')
          .evaluateAll((links) => links.map((link) => link.getAttribute('href')))
      )
      .toEqual([
        '/settings/profile',
        '/settings/conversation-identity',
        '/settings/username',
        '/settings/security',
        '/settings/timezone',
        '/settings/addresses',
        '/settings/privacy',
        '/settings/team',
      ]);
    const marketing = main.getByRole('form', { name: t('settings.marketing.title', locale) });
    const email = marketing.getByRole('switch', {
      name: t('settings.marketing.optInEmailLabel', locale),
    });
    await expect(email).toBeEnabled();
    const timezoneError = main
      .getByRole('alert')
      .filter({ hasText: timezoneText('error.load', locale) });
    await expect(timezoneError).toHaveCount(0);

    state.marketing.channels.email = { optedIn: true, lastChangedAt: '2026-10-05T00:00:00Z' };
    const marketingCard = marketing.locator('xpath=ancestor::*[@data-slot="card"][1]');
    await marketingCard.getByRole('button', { name: copy('refresh', locale), exact: true }).click();
    await expect(timezoneError).toBeVisible();
    await expect(marketingCard.getByRole('alert')).toHaveCount(1);
    timezoneUnavailable = false;
    await timezoneError.getByRole('button', { name: timezoneText('retry', locale) }).click();
    await expect(timezoneError).toHaveCount(0);
    await expect(email).toHaveAttribute('aria-checked', 'false');
    await expect(email).toHaveAccessibleDescription(new RegExp(copy('unsavedChoice', locale)));
    await marketing
      .getByRole('button', {
        name: copy('useSavedChoices', locale),
        exact: true,
      })
      .click();
    await expect(email).toHaveAttribute('aria-checked', 'true');
    await expect(marketing.locator('button[type=submit]')).toBeFocused();
    await expect(marketing.getByText(copy('unsavedChoice', locale), { exact: true })).toHaveCount(
      0
    );
    await expect(marketing.locator('#marketing-email')).not.toContainText(
      timezoneText('display.pending', locale)
    );
    await checkView(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    const accountCard = account.locator('xpath=ancestor::*[@data-slot="card"][1]');
    const notificationCard = main
      .getByRole('form', { name: t('settings.notifications.title', locale) })
      .locator('xpath=ancestor::*[@data-slot="card"][1]');
    const [accountBox, notificationBox] = await Promise.all([
      accountCard.boundingBox(),
      notificationCard.boundingBox(),
    ]);
    expect(accountBox).not.toBeNull();
    expect(notificationBox).not.toBeNull();
    expect(accountBox!.y).toBeCloseTo(notificationBox!.y, 0);
    expect(accountBox!.x > notificationBox!.x).toBe(locale === 'fa');
    await account.getByRole('link', { name: t('settings.security.title', locale) }).press('Enter');
    await expect(page).toHaveURL(/\/settings\/security$/);
    expect(state.writes).toEqual([]);
  });

  for (const family of ['notifications', 'marketing-consent', 'timezone'] as const) {
    test(`${family} write deadline offers an owned status check (${locale})`, async ({ page }) => {
      await page.clock.install();
      const state = await setup(page, locale);
      await page.goto(family === 'timezone' ? '/settings/timezone' : '/settings');
      const title =
        family === 'timezone'
          ? timezoneText('title', locale)
          : t(
              family === 'notifications'
                ? 'settings.notifications.title'
                : 'settings.marketing.title',
              locale
            );
      const owner = page.getByRole('form', { name: title, exact: true });
      const save = owner.locator('button[type=submit]');
      await expect(save).toBeEnabled();
      let body: Record<string, unknown>;
      if (family === 'notifications') {
        await owner.locator('#notification-EMAIL').click();
        body = { channels: ['IN_APP'] };
      } else if (family === 'marketing-consent') {
        await owner.locator('#marketing-email').click();
        body = { email: true, sms: false };
      } else {
        await chooseTimezone(owner.getByRole('combobox'), 'Europe/Istanbul');
        body = { timezone: 'Europe/Istanbul' };
      }
      state.mode = 'hold';
      await save.click();
      await expect.poll(() => state.held !== null).toBe(true);
      const command = { path: '/api/user/settings/' + family, body, csrf: 'preference-current' };
      expect(state.writes).toEqual([command]);
      const check = action(page, locale, 'confirm');
      await expect(check).toHaveCount(0);
      await page.clock.fastForward(15_001);
      await expect(check).toBeEnabled({ timeout: 2_000 });
      await expect(save).toBeDisabled();
      await owner.dispatchEvent('submit');
      expect(state.writes).toEqual([command]);
      const late = state.held!.route;
      if (family === 'notifications') state.notifications.channels = ['IN_APP'];
      else if (family === 'marketing-consent')
        state.marketing.channels.email = { optedIn: true, lastChangedAt: '2026-10-05T00:00:00Z' };
      else state.timezone = 'Europe/Istanbul';
      await late.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }).catch(() => {});
      await expect(check).toBeEnabled();
      await check.click();
      await expect(check).toHaveCount(0);
      await expect(save).toBeEnabled();
      expect(state.writes).toEqual([command]);
    });
  }

  test(`high contrast stays on this browser and strengthens visible controls (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const state = await setup(page, locale);
    await page.goto('/settings');
    const contrast = page.getByRole('switch', {
      name: locale === 'fa' ? 'کنتراست بالا' : 'High contrast',
      exact: true,
    });
    await expect(contrast).not.toBeChecked();
    await contrast.press('Space');
    await expect(contrast).toBeChecked();
    await expect(contrast).toHaveCSS('outline-width', '2px');
    await expect(contrast).toHaveCSS('outline-offset', '2px');
    await expect(page.locator('html')).toHaveAttribute('data-contrast', 'more');
    const ratios = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      function lightness(name: string) {
        const value = style.getPropertyValue(name).trim();
        const hex =
          value.length === 4
            ? value.slice(1).replace(/./g, (digit) => digit + digit)
            : value.slice(1);
        const colors = [0, 2, 4].map((start) => {
          const n = parseInt(hex.slice(start, start + 2), 16) / 255;
          return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
        });
        return colors[0]! * 0.2126 + colors[1]! * 0.7152 + colors[2]! * 0.0722;
      }
      const ratio = (a: string, b: string) => {
        const x = lightness(a),
          y = lightness(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      };
      return {
        text: ratio('--foreground', '--background'),
        secondaryText: ratio('--muted-foreground', '--card'),
        primaryAction: ratio('--primary', '--primary-foreground'),
        boundary: ratio('--border', '--background'),
      };
    });
    expect(ratios.text).toBeGreaterThanOrEqual(7);
    expect(ratios.secondaryText).toBeGreaterThanOrEqual(7);
    expect(ratios.primaryAction).toBeGreaterThanOrEqual(7);
    expect(ratios.boundary).toBeGreaterThanOrEqual(3);
    await scanCriticalMain(page);
    await page.reload();
    await expect(contrast).toBeChecked();
    await contrast.press('Space');
    await expect(contrast).not.toBeChecked();
    await expect(page.locator('html')).not.toHaveAttribute('data-contrast', 'more');
    await expect(contrast).toHaveCSS('outline-width', '2px');
    await expect(contrast).toHaveCSS('outline-offset', '2px');
    expect(state.writes).toEqual([]);
    await page.emulateMedia({ forcedColors: 'active' });
    await contrast.focus();
    await expect(contrast).toHaveCSS('outline-style', 'solid');
    await expect(contrast).toHaveCSS('outline-width', '2px');
    expect(
      await page.getByRole('main').evaluate((node) => node.scrollWidth - node.clientWidth)
    ).toBeLessThanOrEqual(1);
  });
}

async function setup(page: Page, locale: Locale) {
  await setupCatalogueForms(page, locale, locale === 'fa');
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'preference/customer:opaque',
        isStaff: false,
        operatingContext: 'customer',
        canSwitchContext: false,
        requiresTosAcceptance: false,
        navigation: { ...fullNavigation('customer', 'LEGAL'), profileId },
      },
    })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          {
            id: profileId,
            profileType: 'LEGAL',
            title: locale === 'fa' ? 'شرکت نمونه' : 'Sample company',
            firstName: null,
            lastName: null,
            nationalId: null,
            isDefault: true,
            status: 'ACTIVE',
          },
        ],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/invitations/pending', (route) =>
    route.fulfill({ json: { invitations: [] } })
  );
  await page.route('**/api/v1/notifications**', (route) =>
    route.fulfill({ json: { data: [], next_cursor: null, unread_count: 0 } })
  );
  await page
    .context()
    .addCookies([
      { name: 'barghsa_csrf', value: 'preference-current', url: 'http://127.0.0.1:4173' },
    ]);
  const state = {
    notifications: { channels: ['IN_APP', 'EMAIL'], availableChannels: ['IN_APP', 'EMAIL'] },
    marketing: {
      channels: {
        email: { optedIn: false, lastChangedAt: null as string | null },
        sms: { optedIn: false, lastChangedAt: null as string | null },
      },
    },
    timezone: 'Asia/Tehran',
    readStatus: 200,
    reads: [] as string[],
    writes: [] as { path: string; body: Record<string, unknown>; csrf: string | undefined }[],
    mode: 'success' as 'success' | 'reject' | 'hold',
    held: null as { route: Route; path: string; body: Record<string, unknown> } | null,
  };
  let analytics = false;
  await page.route('**/api/user/analytics/consent', (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { consent: boolean };
      state.writes.push({
        path: '/api/user/analytics/consent',
        body,
        csrf: route.request().headers()['x-csrf-token'],
      });
      analytics = body.consent;
    }
    return route.fulfill({ json: { consent: analytics } });
  });
  for (const family of ['notifications', 'marketing-consent', 'timezone'])
    await page.route('**/api/user/settings/' + family, (route) => {
      const path = '/api/user/settings/' + family,
        request = route.request();
      if (request.method() === 'GET') {
        state.reads.push(path);
        return route.fulfill({
          status: state.readStatus,
          json:
            family === 'notifications'
              ? state.notifications
              : family === 'marketing-consent'
                ? state.marketing
                : { timezone: state.timezone },
        });
      }
      const body = request.postDataJSON() as Record<string, unknown>;
      state.writes.push({ path, body, csrf: request.headers()['x-csrf-token'] });
      if (state.mode === 'reject')
        return route.fulfill({
          status: 400,
          json: { error: 'VALIDATION:INPUT:INVALID', message: 'PRIVATE-SERVER-TEXT' },
        });
      if (state.mode === 'hold') {
        state.held = { route, path, body };
        return;
      }
      if (family === 'notifications') {
        state.notifications = { ...state.notifications, channels: body.channels as string[] };
        return route.fulfill({ json: state.notifications });
      }
      if (family === 'timezone') {
        state.timezone = body.timezone as string;
        return route.fulfill({ json: { timezone: state.timezone } });
      }
      state.marketing = {
        channels: {
          email: { optedIn: body.email as boolean, lastChangedAt: '2026-10-05T00:00:00Z' },
          sms: { optedIn: body.sms as boolean, lastChangedAt: null },
        },
      };
      return route.fulfill({ json: state.marketing });
    });
  return state;
}
async function holdSchema(page: Page) {
  const manifest = (await productionManifest()) as Record<string, { file: string }>;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/' + manifest['src/lib/settings-form-schemas.ts']!.file, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
async function checkView(page: Page) {
  const violations = (
    await new AxeBuilder({ page })
      .include('main[data-area=dashboard]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
  ).violations;
  expect(violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
    false
  );
}
async function capture(
  owner: Locator,
  name: string,
  testInfo: { outputPath(name: string): string }
) {
  await owner.screenshot({ path: testInfo.outputPath(name) });
}
for (const locale of ['en', 'fa'] as const) {
  test(`preference deadline keeps changes disabled until the explicit retry (${locale})`, async ({
    page,
  }, info) => {
    const state = await setup(page, locale);
    await page.clock.install();
    const isNotification = locale === 'en';
    const endpoint = `/api/user/settings/${isNotification ? 'notifications' : 'marketing-consent'}`;
    let held: Route | undefined;
    let reads = 0;
    await page.route(`**${endpoint}`, (route) => {
      reads++;
      if (reads === 1) {
        held = route;
        return;
      }
      return route.fallback();
    });
    await page.goto('/settings');
    const form = (name: 'notifications' | 'marketing') =>
      page.getByRole('form', {
        name: t(`settings.${name}.title`, locale),
        exact: true,
      });
    const pending = form(isNotification ? 'notifications' : 'marketing');
    const companion = form(isNotification ? 'marketing' : 'notifications');
    const save = pending.locator('button[type=submit]');
    const otherSave = companion.locator('button[type=submit]');
    const retry = page.getByRole('button', { name: preferencesText('retry', locale), exact: true });
    const loading = page.getByRole('status').filter({ hasText: copy('loading', locale) });
    const failed = page
      .getByRole('alert')
      .filter({ hasText: preferencesText('loadFailed', locale) });
    await expect.poll(() => reads).toBe(1);
    await expect(otherSave).toBeEnabled();
    await expect(save).toBeDisabled();
    await expect(loading).toBeVisible();
    await page.clock.fastForward(15_200);
    await expect(failed).toBeVisible();
    await expect(loading).toHaveCount(0);
    await expect(otherSave).toBeEnabled();
    await expect(save).toBeDisabled();
    await pending.evaluate((node: HTMLFormElement) => node.requestSubmit());
    expect(state.writes).toEqual([]);
    expect(reads).toBe(1);
    await failed.screenshot({ path: info.outputPath('preference-read-retry.png') });
    await retry.click();
    await expect(save).toBeEnabled();
    await expect(failed).toHaveCount(0);
    expect(reads).toBe(2);
    expect(state.writes).toEqual([]);
    await held!.abort().catch(() => {});
  });

  test(`notification and marketing native forms retain companion choices and prove saved settings (${locale})`, async ({
    page,
  }, testInfo) => {
    const state = await setup(page, locale),
      release = await holdSchema(page);
    await page.goto('/settings');
    const notifications = page.getByRole('form', {
        name: t('settings.notifications.title', locale),
        exact: true,
      }),
      marketing = page.getByRole('form', {
        name: t('settings.marketing.title', locale),
        exact: true,
      });
    const save = notifications.locator('button[type=submit]'),
      marketSave = marketing.locator('button[type=submit]');
    await expect(save).toBeEnabled();
    await expect(marketSave).toBeEnabled();
    await expect(notifications.locator('#notification-SMS')).toBeDisabled();
    await expect(notifications.locator('#notification-IN_APP')).toBeDisabled();
    const notificationEmail = notifications.locator('#notification-EMAIL');
    const marketingEmail = marketing.locator('#marketing-email');
    const resetNotifications = notifications.getByRole('button', {
      name: copy('useSavedChoices', locale),
      exact: true,
    });
    const resetMarketing = marketing.getByRole('button', {
      name: copy('useSavedChoices', locale),
      exact: true,
    });
    const unsaved = new RegExp(copy('unsavedChoice', locale));
    await notificationEmail.click();
    await marketingEmail.click();
    await expect(notificationEmail).toHaveAccessibleDescription(unsaved);
    await expect(marketingEmail).toHaveAccessibleDescription(unsaved);
    await resetNotifications.click();
    await expect(save).toBeFocused();
    await expect(notificationEmail).toHaveAttribute('aria-checked', 'true');
    await expect(resetNotifications).toHaveCount(0);
    await expect(marketingEmail).toHaveAttribute('aria-checked', 'true');
    expect(state.writes).toEqual([]);
    await notificationEmail.click();
    state.mode = 'reject';
    await save.click();
    await expect(marketSave).toBeDisabled();
    await expect(resetMarketing).toBeDisabled();
    const analytics = page.getByRole('region', { name: shellText('analyticsTitle', locale) });
    await expect(
      analytics.getByRole('button', { name: shellText('analyticsAllow', locale) })
    ).toBeDisabled();
    const reads = state.reads.length;
    await marketing.evaluate((node) =>
      node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    await notifications.evaluate((node) =>
      node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    await action(page, locale, 'refresh')
      .first()
      .evaluate((node) => node.dispatchEvent(new Event('click', { bubbles: true })));
    expect(state.writes).toHaveLength(0);
    expect(state.reads).toHaveLength(reads);
    release();
    await expect(notifications.locator('#notification-EMAIL')).toBeEnabled();
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]!.body).toEqual({ channels: ['IN_APP'] });
    expect(state.writes[0]!.csrf).toBe('preference-current');
    await expect(
      page
        .locator('[data-sonner-toast][data-type="error"]')
        .filter({ hasText: copy('rejectedToast', locale) })
    ).toHaveCount(1);
    await expect(notifications.locator('#notification-EMAIL')).toHaveAttribute(
      'aria-checked',
      'false'
    );
    await expect(marketing.locator('#marketing-email')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('PRIVATE-SERVER-TEXT')).toHaveCount(0);
    await checkView(page);
    await capture(notifications.locator('..'), `preference-choices-error-${locale}.png`, testInfo);
    state.mode = 'hold';
    await save.click();
    await expect.poll(() => state.held !== null).toBe(true);
    await expect(marketSave).toBeDisabled();
    const held = state.held!;
    state.notifications = { ...state.notifications, channels: held.body.channels as string[] };
    state.held = null;
    await held.route.fulfill({ json: { ok: true, message: 'PRIVATE-SERVER-TEXT' } });
    await expect(action(page, locale, 'confirm')).toBeEnabled();
    await expect(
      page
        .locator('[data-sonner-toast][data-type="error"]')
        .filter({ hasText: copy('uncertainToast', locale) })
    ).toHaveCount(1);
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toHaveCount(0);
    await expect(marketSave).toBeDisabled();
    await action(page, locale, 'confirm').click();
    await expect(save).toBeEnabled();
    expect(state.writes).toHaveLength(2);
    await expect(marketing.locator('#marketing-email')).toHaveAttribute('aria-checked', 'true');
    state.mode = 'success';
    await marketSave.click();
    await expect(marketing.locator('#marketing-email')).toBeEnabled();
    expect(state.writes).toHaveLength(3);
    expect(state.writes[2]!.body).toEqual({ email: true, sms: false });
    await expect(
      page
        .locator('[data-sonner-toast][data-type="success"]')
        .filter({ hasText: copy('savedToast', locale) })
    ).toHaveCount(1);
    await expect(resetMarketing).toHaveCount(0);
    await marketingEmail.click();
    await expect(marketingEmail).toHaveAccessibleDescription(unsaved);
    await expect(
      marketing.getByText(t('settings.marketing.success', locale), { exact: true })
    ).toHaveCount(0);
    await resetMarketing.click();
    await expect(marketingEmail).toHaveAttribute('aria-checked', 'true');
    expect(state.writes).toHaveLength(3);
    await expect(marketing.locator('..')).not.toContainText('settings.marketing.');
    await expect(marketing.locator('..')).not.toContainText('{date}');
    await expect(notifications.locator('#notification-EMAIL')).toHaveAttribute(
      'aria-checked',
      'false'
    );
    await checkView(page);
    await capture(marketing.locator('..'), `preference-choices-outcome-${locale}.png`, testInfo);
    state.readStatus = 403;
    await action(page, locale, 'refresh').first().click();
    await expect(notifications).toHaveCount(0);
    await expect(marketing).toHaveCount(0);
    await expect(page.getByText(copy('forbidden', locale))).toBeVisible();
    expect(state.writes).toHaveLength(3);
  });
  test(`timezone rejects unmatched text and retains a choice through save recovery (${locale})`, async ({
    page,
  }, testInfo) => {
    const state = await setup(page, locale),
      release = await holdSchema(page);
    await page.goto('/settings/timezone');
    const owner = page.getByRole('form', { name: timezoneText('title', locale), exact: true }),
      zone = owner.getByRole('combobox'),
      save = owner.locator('button[type=submit]');
    await expect(save).toBeEnabled();
    await zone.fill('not/a-zone');
    await expect(page.getByText(copy('timezoneNoMatches', locale), { exact: true })).toBeVisible();
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(0);
    await zone.press('Enter');
    await expect(zone).toBeFocused();
    expect(state.writes).toHaveLength(0);
    await zone.press('Escape');
    const tehran = locale === 'fa' ? 'تهران' : 'Tehran';
    const istanbul = locale === 'fa' ? 'استانبول' : 'Istanbul';
    await expect(zone).toHaveValue(tehran);
    await chooseTimezone(zone, 'Europe/Istanbul');
    state.mode = 'hold';
    await save.click();
    await expect(zone).toBeDisabled();
    expect(state.writes).toHaveLength(0);
    release();
    await expect.poll(() => state.held !== null).toBe(true);
    await owner.evaluate((node) =>
      node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]!.body).toEqual({ timezone: 'Europe/Istanbul' });
    const held = state.held!;
    state.timezone = held.body.timezone as string;
    state.held = null;
    await held.route.fulfill({ json: { ok: true } });
    state.readStatus = 503;
    await action(page, locale, 'confirm').click();
    await expect(action(page, locale, 'confirm')).toBeEnabled();
    await expect(action(page, locale, 'restart')).toHaveCount(0);
    await expect(zone).toHaveValue(istanbul);
    state.readStatus = 200;
    await action(page, locale, 'confirm').click();
    await expect(save).toBeEnabled();
    expect(state.writes).toHaveLength(1);
    await expect(zone).toHaveValue(istanbul);
    await checkView(page);
    await capture(owner, `preference-timezone-outcome-${locale}.png`, testInfo);
    await chooseTimezone(zone, 'Asia/Tehran');
    await action(page, locale, 'refresh').click();
    await expect(save).toBeEnabled();
    await expect(zone).toHaveValue(tehran);
    expect(state.writes).toHaveLength(1);
    state.readStatus = 401;
    await action(page, locale, 'refresh').click();
    await expect(owner).toHaveCount(0);
    await expect(page.getByText(copy('forbidden', locale))).toBeVisible();
    expect(state.writes).toHaveLength(1);
  });
}
