import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { fullNavigation } from './navigation-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { telegramText as copy } from '@barghsa/i18n/telegram';
import { t } from '@barghsa/i18n/workspace';
import { t as appText } from '@barghsa/i18n/app';
import { securitySettingsText } from '@barghsa/i18n/security-settings-forms';
const uuid = '0199f111-1111-7111-8111-111111111111';
const url = 'https://t.me/barghsa_dev_bot?start=' + 'a'.repeat(43);
const intent = (status: 'pending' | 'claimed') => ({
  id: uuid,
  status,
  telegram_user_id: status === 'claimed' ? '123' : null,
  expires_at: '2030-01-01T00:00:00Z',
});
async function setup(
  page: Page,
  locale: 'en' | 'fa',
  initialStatus: 'pending' | 'claimed' = 'claimed'
) {
  await setupCatalogueForms(page, locale, locale === 'fa');
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'owned-telegram-customer',
        isStaff: false,
        operatingContext: 'customer',
        canSwitchContext: false,
        requiresTosAcceptance: false,
        navigation: fullNavigation('customer', 'LEGAL'),
      },
    })
  );
  await page.route('**/api/auth/sessions', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/auth/trusted-devices', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/invitations/pending', (route) =>
    route.fulfill({ json: { invitations: [] } })
  );
  await page.route('**/api/v1/notifications**', (route) =>
    route.fulfill({ json: { data: [], next_cursor: null, unread_count: 0 } })
  );
  await page
    .context()
    .addCookies([
      { name: 'barghsa_csrf', value: 'owned-csrf', url: test.info().project.use.baseURL! },
    ]);
  const state = {
    available: true,
    profileId: uuid,
    link: null as unknown,
    intent: null as unknown,
    latestDelivery: null as unknown,
  };
  const requests: Array<{ method: string; body: unknown }> = [];
  let failure = false,
    denied = false;
  await page.route('**/api/telegram/link{,/confirm}', async (route) => {
    const req = route.request(),
      method = req.method();
    requests.push({ method, body: method === 'POST' ? req.postDataJSON() : null });
    if (method === 'GET')
      return route.fulfill({ status: denied ? 401 : 200, json: denied ? {} : state });
    expect(req.headers()['x-csrf-token']).toBe('owned-csrf');
    if (failure) return route.fulfill({ status: 503, json: {} });
    if (new URL(req.url()).pathname.endsWith('/confirm')) {
      expect(req.postDataJSON()).toEqual({ id: uuid, code: '123456' });
      state.link = { id: uuid, profile_id: uuid, telegram_user_id: '123' };
      state.intent = null;
      return route.fulfill({ json: state.link });
    }
    if (method === 'DELETE') {
      state.link = null;
      state.intent = null;
      return route.fulfill({ json: { revoked: true } });
    }
    state.intent = intent(initialStatus);
    return route.fulfill({ json: { id: uuid, url } });
  });
  return {
    state,
    requests,
    claim() {
      state.intent = intent('claimed');
    },
    fail() {
      failure = true;
    },
    deny() {
      denied = true;
    },
  };
}
for (const locale of ['en', 'fa'] as const) {
  test(`Telegram status retry is independent of the security lists (${locale})`, async ({
    page,
  }) => {
    const f = await setup(page, locale);
    let reads = 0;
    let retry: Route | undefined;
    await page.route('**/api/telegram/link', (route) => {
      expect(route.request().method()).toBe('GET');
      if (++reads === 1) return route.fulfill({ status: 503, json: {} });
      retry = route;
    });
    await page.goto('/settings/security/telegram');
    const panel = page.getByRole('region', { name: copy('title', locale), exact: true });
    const refresh = panel.getByRole('button', { name: copy('refresh', locale), exact: true });
    await expect(panel.getByRole('alert')).toHaveText(copy('error', locale));
    await refresh.click();
    await expect(panel.getByRole('status')).toHaveText(securitySettingsText('loading', locale));
    await expect(refresh).toBeDisabled();
    await expect(page.getByText(appText('settings.security.noSessions', locale))).toHaveCount(0);
    await expect.poll(() => !!retry).toBe(true);
    await retry!.fulfill({ json: f.state });
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(
      panel.getByRole('button', { name: copy('connect', locale), exact: true })
    ).toBeEnabled();
    expect(reads).toBe(2);
    await page
      .getByRole('link', { name: appText('settings.security.title', locale), exact: true })
      .click();
    await expect(page.getByText(appText('settings.security.noSessions', locale))).toBeVisible();
    expect(reads).toBe(2);
  });

  test(`private Telegram settings confirm normalized code and unlink (${locale})`, async ({
    page,
  }, info) => {
    const f = await setup(page, locale, 'pending');
    await page.goto('/settings/security/telegram');
    const panel = page.getByRole('region', { name: copy('title', locale), exact: true });
    await panel.getByRole('button', { name: copy('connect', locale), exact: true }).click();
    const chatStep = panel.getByRole('region', { name: copy('openChatStep', locale), exact: true });
    const open = { name: copy('open', locale), exact: true };
    await expect(chatStep.getByRole('link', open)).toHaveAttribute('href', url);
    await expect(chatStep.getByRole('link', open)).toHaveAttribute('referrerpolicy', 'no-referrer');
    const codeStep = panel.getByRole('form', {
      name: copy('confirmLinkStep', locale),
      exact: true,
    });
    await expect(codeStep).toHaveCount(0);
    f.claim();
    const code = codeStep.getByLabel(copy('code', locale), { exact: true });
    await expect(code).toBeVisible();
    await expect(chatStep).toHaveCount(0);
    const reopen = panel.getByRole('link', { name: copy('reopenChat', locale), exact: true });
    await expect(reopen).toHaveAttribute('href', url);
    await expect(code).toHaveAttribute('aria-required', 'true');
    await codeStep.getByRole('button', { name: copy('confirm', locale), exact: true }).click();
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    await code.fill(locale === 'fa' ? '۱۲٣۴۵٦' : '123456');
    await expect(code).toHaveValue('123456');
    expect(
      (
        await new AxeBuilder({ page })
          .include('section[aria-labelledby]')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await panel.screenshot({
      path: info.outputPath(`telegram-claimed-${locale}.png`),
    });
    await code.press('Enter');
    await expect(panel.getByRole('status')).toContainText(copy('linked', locale));
    await expect(code).toHaveCount(0);
    await expect(reopen).toHaveCount(0);
    await panel.getByRole('button', { name: copy('revoke', locale), exact: true }).click();
    const confirm = page.getByRole('dialog').getByRole('button', {
      name: t('team.confirm', locale),
      exact: true,
    });
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm.click();
    await expect(panel.getByRole('status')).toHaveCount(0);
    expect(f.requests.filter((r) => r.method === 'DELETE')).toHaveLength(1);
  });
  test(`private Telegram settings retain unknown outcomes and retire denied state (${locale})`, async ({
    page,
  }, info) => {
    const f = await setup(page, locale);
    await page.goto('/settings/security/telegram');
    const panel = page.getByRole('region', { name: copy('title', locale), exact: true });
    f.fail();
    await panel.getByRole('button', { name: copy('connect', locale), exact: true }).click();
    await expect(panel.getByRole('alert')).toHaveText(copy('requestUnknown', locale));
    await expect(
      panel.getByRole('button', { name: copy('connect', locale), exact: true })
    ).toBeDisabled();
    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
    await panel.screenshot({
      path: info.outputPath(`telegram-uncertain-${locale}.png`),
    });
    f.deny();
    await panel.getByRole('button', { name: copy('refresh', locale), exact: true }).click();
    await expect(panel.getByRole('button')).toHaveCount(0);
    await expect(panel.locator('input,a')).toHaveCount(0);
    expect(f.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });
  test(`private Telegram settings reconcile a stalled link request (${locale})`, async ({
    page,
  }) => {
    await page.clock.install();
    const f = await setup(page, locale);
    let stalled = false;
    await page.route('**/api/telegram/link', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      expect(route.request().headers()['x-csrf-token']).toBe('owned-csrf');
      expect(route.request().postDataJSON()).toEqual({});
      expect(stalled).toBe(false);
      stalled = true;
      f.state.intent = {
        id: uuid,
        status: 'pending',
        telegram_user_id: null,
        expires_at: '2030-01-01T00:00:00Z',
      };
    });
    await page.goto('/settings/security/telegram');
    const panel = page.getByRole('region', { name: copy('title', locale), exact: true });
    const connect = panel.getByRole('button', { name: copy('connect', locale), exact: true });
    const refresh = panel.getByRole('button', { name: copy('refresh', locale), exact: true });
    await connect.click();
    await expect.poll(() => stalled).toBe(true);
    await expect(refresh).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(panel.getByRole('alert')).toHaveText(copy('requestUnknown', locale), {
      timeout: 2_000,
    });
    await expect(connect).toBeDisabled();
    await expect(refresh).toBeEnabled();
    await refresh.click();
    await expect(panel.getByText(copy('pendingNoLink', locale), { exact: true })).toBeVisible();
    await expect(panel.getByRole('link', { name: copy('open', locale), exact: true })).toHaveCount(
      0
    );
  });
}
