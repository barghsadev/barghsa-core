import { fulfillDashboard } from './dashboard-fixture';
import { loginFormText } from '@barghsa/i18n/login-forms';
import { t } from '@barghsa/i18n/workspace';
import { mockPublicAuthCsrf } from './public-auth-fixture';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { mockOppositeNumerals } from './number-preference-fixture';
import AxeBuilder from '@axe-core/playwright';

const challengeId = '11111111-2222-4333-8444-555555555555';
const sessionAcknowledgement = {
  requiresOtp: false,
  userId: 'user',
  sessionId: 'session',
  csrfToken: 'csrf',
  expiresAt: '2030-01-01T00:00:00.000Z',
};
const freshChallengeId = '11111111-2222-4333-8444-555555555556';
async function mockApp(page: Page, hasProfile = true) {
  let signedIn = false;
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await mockPublicAuthCsrf(page);
  await page.route('**/api/auth/user', (route) =>
    signedIn
      ? route.fulfill({ json: { isStaff: false, userId: 'user', requiresTosAcceptance: false } })
      : route.fulfill({ status: 401, json: {} })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: hasProfile
          ? [{ id: 'profile-one', profileType: 'LEGAL', title: 'Profile', isDefault: true }]
          : [],
        activeProfileId: hasProfile ? 'profile-one' : null,
        hasDefault: hasProfile,
      },
    })
  );
  await page.route('**/api/dashboard{,/**}', (route) =>
    fulfillDashboard(route, { json: { profile: { name: 'Profile' } } })
  );
  return () => {
    signedIn = true;
  };
}
async function openLogin(page: Page, locale: 'fa' | 'en', darkMode = false) {
  await page.addInitScript((lang) => localStorage.setItem('barghsa.locale', lang), locale);
  await mockOppositeNumerals(page, locale);
  if (darkMode)
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Preference test',
          appTitleFa: 'آزمون ترجیحات',
          supportEmail: 'support@example.test',
          supportPhone: '+982188888888',
          supportMobile: '+989121234567',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          logoUrl: null,
          faviconUrl: null,
          darkMode: true,
          numberStyle: locale === 'fa' ? 'western' : 'persian',
        },
      })
    );
  await page.goto('/login');
  await page.evaluate((value) => {
    document.documentElement.lang = value;
  }, locale);
  await page.locator('#username').fill('user@example.test');
  await page.locator('#username').press('Tab');
  await page.locator('#password').fill('Browser-password-123!');
}

for (const locale of ['en', 'fa'] as const) {
  test(`sign-in releases a stalled CSRF bootstrap without sending credentials (${locale})`, async ({
    page,
  }) => {
    await page.clock.install();
    await mockApp(page);
    let held: Route | undefined;
    let sends = 0;
    await page.route('**/api/auth/csrf', (route) => {
      held = route;
    });
    await page.route('**/api/auth/login', (route) => {
      sends++;
      return route.fulfill({ json: sessionAcknowledgement });
    });
    await openLogin(page, locale);
    const submit = page.locator('button[type="submit"]');
    await submit.click();
    await expect.poll(() => !!held).toBe(true);
    await expect(submit).toBeDisabled();
    await page.clock.fastForward(15_001);
    const alert = page.getByRole('alert').filter({ hasText: loginFormText('uncertain', locale) });
    await expect(alert).toBeVisible();
    await expect(
      page.getByRole('button', { name: loginFormText('restart', locale) })
    ).toBeEnabled();
    await held!.fulfill({ json: { csrfToken: 'c'.repeat(64) } }).catch(() => {});
    await expect(alert).toBeVisible();
    expect(sends).toBe(0);
  });

  for (const darkMode of [false, true]) {
    test(`forced password change validates policy, protects the pending request and returns to login (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      let starts = 0;
      await page.route('**/api/auth/login', (route) =>
        route.fulfill({
          json: {
            requiresOtp: false,
            mustChangePassword: true,
            passwordChangeToken: ++starts === 1 ? 'change-token' : 'fresh-change-token',
          },
        })
      );
      const attempts: unknown[] = [];
      let release: (() => void) | undefined;
      await page.route('**/api/auth/force-change-password', async (route) => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return route.fulfill({ status: 503, json: {} });
        }
        return route.fulfill({ json: { message: 'Password changed' } });
      });
      await openLogin(page, locale, darkMode);
      await page.locator('button[type="submit"]').click();
      const password = page.locator('#new-password');
      const confirm = page.locator('#confirm-password');
      const submit = page.locator('button[type="submit"]');
      const back = page.getByRole('button', {
        name: locale === 'fa' ? 'بازگشت به فرم ورود' : 'Back to login',
        exact: true,
      });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        locale === 'fa' ? 'تغییر رمز عبور الزامی است' : 'Password change required'
      );
      await expect(password).toBeFocused();
      await expect(password).toHaveAttribute('autocomplete', 'new-password');
      await expect(confirm).toHaveAttribute('autocomplete', 'new-password');
      for (const weak of [
        'Short1A',
        'lowercase12345',
        'UPPERCASE12345',
        'NoNumericValue',
        'Aa1' + 'x'.repeat(126),
      ]) {
        await password.fill(weak);
        await confirm.fill(weak);
        await submit.click();
        await expect(page.getByRole('alert').first()).toContainText(
          locale === 'fa'
            ? 'رمز عبور الزامات امنیتی را ندارد'
            : 'Password does not meet security requirements'
        );
        expect(attempts).toHaveLength(0);
      }
      await password.fill('Fresh-browser-password-123!');
      await confirm.fill('Different-browser-password-123!');
      await expect(submit).toBeEnabled();
      await submit.click();
      expect(attempts).toHaveLength(0);
      await expect(confirm).toHaveAttribute('aria-invalid', 'true');
      await confirm.fill('Fresh-browser-password-123!');
      await submit.click();
      await expect.poll(() => attempts.length).toBe(1);
      await expect(password).toBeDisabled();
      await expect(confirm).toBeDisabled();
      await expect(submit).toBeDisabled();
      await expect(back).toBeDisabled();
      await page.keyboard.press('Enter');
      expect(attempts).toHaveLength(1);
      release!();
      await expect(submit).toBeDisabled();
      await expect(page.getByRole('alert').first()).toBeVisible();
      await expect(password).toHaveValue('Fresh-browser-password-123!');
      await expect(confirm).toHaveValue('Fresh-browser-password-123!');
      // A hover/state change can cancel and replace a CSS transition. Check the
      // current animations instead of awaiting a canceled animation's promise.
      await expect
        .poll(() =>
          submit.evaluate(
            (element) =>
              element
                .getAnimations()
                .filter((animation) => animation.playState === 'running' || animation.pending)
                .length
          )
        )
        .toBe(0);
      const accessibility = await new AxeBuilder({ page })
        .include('form')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(accessibility.violations).toEqual([]);
      expect(accessibility.incomplete.filter((item) => item.id === 'color-contrast')).toEqual([]);
      await page
        .getByRole('button', { name: loginFormText('restart', locale), exact: true })
        .click();
      await expect(page.locator('#password')).toHaveValue('');
      await page.locator('#password').fill('Browser-password-123!');
      await page.locator('button[type="submit"]').click();
      await password.fill('Fresh-browser-password-123!');
      await confirm.fill('Fresh-browser-password-123!');
      await submit.click();
      await expect(password).toHaveCount(0);
      await expect(page.locator('#password')).toHaveValue('');
      await expect(page.locator('#username')).toHaveValue('user@example.test');
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.locator('[data-sonner-toast]')).toContainText(
        locale === 'fa' ? 'لطفاً با رمز جدید وارد شوید' : 'Please log in with your new password'
      );
      expect(attempts).toEqual(
        ['change-token', 'fresh-change-token'].map((passwordChangeToken) => ({
          passwordChangeToken,
          newPassword: 'Fresh-browser-password-123!',
        }))
      );
    });
  }
  test(`password change needs acknowledgement and explicit fresh authorization (${locale})`, async ({
    page,
  }) => {
    let starts = 0;
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        json: {
          requiresOtp: false,
          mustChangePassword: true,
          passwordChangeToken: ++starts === 1 ? 'change-token' : 'fresh-change-token',
        },
      })
    );
    const attempts: unknown[] = [];
    await page.route('**/api/auth/force-change-password', (route) => {
      attempts.push(route.request().postDataJSON());
      return route.fulfill({
        json: attempts.length === 1 ? null : { message: 'Password changed' },
      });
    });
    await openLogin(page, locale);
    await page.locator('button[type="submit"]').click();
    await page.locator('#new-password').fill('New-browser-password-123!');
    await page.locator('#confirm-password').fill('New-browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('alert').first()).toContainText(loginFormText('uncertain', locale));
    await expect(page.locator('#new-password')).toHaveValue('New-browser-password-123!');
    await expect(page.locator('#confirm-password')).toHaveValue('New-browser-password-123!');
    await expect(page.locator('button[type="submit"]')).toBeDisabled();
    await page.getByRole('button', { name: loginFormText('restart', locale), exact: true }).click();
    await expect(page.locator('#password')).toHaveValue('');
    await page.locator('#password').fill('Browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await page.locator('#new-password').fill('New-browser-password-123!');
    await page.locator('#confirm-password').fill('New-browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('#password')).toHaveValue('');
    expect(attempts).toEqual(
      ['change-token', 'fresh-change-token'].map((passwordChangeToken) => ({
        passwordChangeToken,
        newPassword: 'New-browser-password-123!',
      }))
    );
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
  });
  test(`resend requires the same challenge acknowledgement (${locale})`, async ({ page }) => {
    await page.clock.install();
    let starts = 0;
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        json: { requiresOtp: true, challengeId: ++starts === 1 ? challengeId : freshChallengeId },
      })
    );
    let attempts = 0;
    await page.route('**/api/auth/login/resend', (route) => {
      expect(route.request().postDataJSON()).toEqual({
        challengeId: starts === 1 ? challengeId : freshChallengeId,
      });
      attempts++;
      return route.fulfill({
        json: { challengeId: attempts === 1 ? 'unrelated' : freshChallengeId },
      });
    });
    await openLogin(page, locale);
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[inputmode="numeric"]')).toHaveCount(6);
    await page.clock.runFor(61000);
    const resend = page.getByRole('button', {
      name: locale === 'fa' ? 'ارسال مجدد' : 'Resend code',
      exact: true,
    });
    await resend.click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(resend).toBeDisabled();
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
    await page.getByRole('button', { name: loginFormText('restart', locale), exact: true }).click();
    await page.locator('#password').fill('Browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('input[inputmode="numeric"]')).toHaveCount(6);
    await page.clock.runFor(61_000);
    await resend.click();
    await expect(resend).toHaveCount(0);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
    expect(attempts).toBe(2);
  });
  test(`login accepts a complete session acknowledgement (${locale})`, async ({ page }) => {
    const signIn = await mockApp(page);
    await page.route('**/api/auth/login', (route) => {
      signIn();
      return route.fulfill({ json: sessionAcknowledgement });
    });
    await openLogin(page, locale);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
      locale === 'fa' ? 'خانه' : 'Home'
    );
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
      locale === 'fa' ? 'خانه' : 'Home'
    );
  });
  test(`login sends an account without profiles to onboarding (${locale})`, async ({ page }) => {
    const signIn = await mockApp(page, false);
    await page.route('**/api/auth/login', (route) => {
      signIn();
      return route.fulfill({ json: sessionAcknowledgement });
    });
    await openLogin(page, locale);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/onboarding$/);
  });
  test(`sign-in resumes an electricity task and carries it through recovery (${locale})`, async ({
    page,
  }) => {
    const task = '/electricity/orders/new';
    const loginUrl = (url: URL) =>
      url.pathname === '/login' && url.searchParams.get('returnTo') === task;
    const signIn = await mockApp(page);
    await page.addInitScript((lang) => localStorage.setItem('barghsa.locale', lang), locale);
    await page.route('**/api/auth/login', (route) => {
      signIn();
      return route.fulfill({ json: sessionAcknowledgement });
    });
    await page.goto(task);
    await expect(page).toHaveURL(loginUrl);
    await page.locator('a[href^="/forgot-password"]').click();
    await expect(page).toHaveURL(
      (url) => url.pathname === '/forgot-password' && url.searchParams.get('returnTo') === task
    );
    await page.locator('a[href^="/login"]').click();
    await expect(page).toHaveURL(loginUrl);
    await page.reload();
    await expect(page).toHaveURL(loginUrl);
    const username = page.locator('#username');
    await username.pressSequentially('user@example.test');
    await expect(username).toHaveValue('user@example.test');
    await username.press('Tab');
    await page.locator('#password').fill('Browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL((url) => url.pathname === task);
    // The auth entry replaces the document. Wait for the application to mount
    // before starting another navigation so it cannot interrupt the handoff.
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(t('electricity.order.title', locale));
    await page.goto('/login?returnTo=' + encodeURIComponent('https://example.test/outside'));
    await expect(page).toHaveURL((url) => url.pathname === '/app');
    await expect(heading).toHaveText(locale === 'fa' ? 'خانه' : 'Home');
    await page.goto('/login?returnTo=' + encodeURIComponent(task));
    await expect(page).toHaveURL((url) => url.pathname === task);
    await expect(heading).toHaveText(t('electricity.order.title', locale));
  });
  for (const response of [
    { name: 'null', body: null },
    { name: 'empty', body: {} },
    { name: 'invalid OTP identifier', body: { requiresOtp: true, challengeId: 12 } },
    {
      name: 'invalid password token',
      body: { requiresOtp: false, mustChangePassword: true, passwordChangeToken: {} },
    },
  ]) {
    test(`login rejects ${response.name} acknowledgement (${locale})`, async ({ page }) => {
      await page.route('**/api/auth/login', (route) => route.fulfill({ json: response.body }));
      await openLogin(page, locale);
      await page.locator('button[type="submit"]').click();
      await expect(page.getByRole('alert').first()).toContainText(
        loginFormText('uncertain', locale)
      );
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.locator('#username')).toHaveValue('user@example.test');
      await expect(page.locator('#password')).toHaveValue('Browser-password-123!');
      await expect(page.locator('button[type="submit"]')).toBeDisabled();
    });
  }
  test(`OTP rejects an empty session acknowledgement and requires fresh login (${locale})`, async ({
    page,
  }) => {
    const signIn = await mockApp(page);
    let starts = 0;
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        json: { requiresOtp: true, challengeId: ++starts === 1 ? challengeId : freshChallengeId },
      })
    );
    const attempts: unknown[] = [];
    await page.route('**/api/auth/login/verify', (route) => {
      attempts.push(route.request().postDataJSON());
      if (attempts.length > 1) signIn();
      return route.fulfill({ json: attempts.length === 1 ? null : sessionAcknowledgement });
    });
    await openLogin(page, locale);
    await page.locator('button[type="submit"]').click();
    await page.locator('#trust-device').check();
    const digits = page.locator('input[inputmode="numeric"]');
    for (let i = 0; i < 6; i++) await digits.nth(i).fill(String(i + 1));
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('alert').first()).toContainText(loginFormText('uncertain', locale));
    await expect(digits.first()).toHaveValue('1');
    await expect(digits.first()).toBeDisabled();
    expect(attempts).toEqual([{ challengeId, otp: '123456', trustDevice: true }]);
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('button', { name: loginFormText('restart', locale), exact: true }).click();
    await expect(page.locator('#password')).toHaveValue('');
    await page.locator('#password').fill('Browser-password-123!');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('#trust-device')).not.toBeChecked();
    await page.locator('#trust-device').check();
    for (let i = 0; i < 6; i++) await digits.nth(i).fill(String(i + 1));
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
      locale === 'fa' ? 'خانه' : 'Home'
    );
    expect(attempts).toEqual(
      [challengeId, freshChallengeId].map((challengeId) => ({
        challengeId,
        otp: '123456',
        trustDevice: true,
      }))
    );
  });
}

test.beforeEach(async ({ page }) => {
  await mockPublicAuthCsrf(page);
});
