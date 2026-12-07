import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { SERVICE_DUE_PERIOD_TYPES } from '@barghsa/shared/finance';
import { tDuePeriods } from '@barghsa/i18n/invoice-due-periods';
import { formatBrowserDate } from './browser-date';
const periodId = '11111111-1111-7111-8111-111111111111';
for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true])
    test(`admin configures a versioned due period (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      const fa = locale === 'fa';
      const timezone = fa ? 'Asia/Tehran' : 'America/Los_Angeles';
      const issuedAt = '2026-10-29T16:00:00.000Z';
      const currentDueAt = '2026-11-05T16:00:00.000Z';
      const newDueAt = '2026-11-12T16:00:00.000Z';
      await page.clock.setFixedTime(new Date(issuedAt));
      await page.addInitScript((locale) => {
        localStorage.setItem('barghsa.locale', locale);
        const apply = () => {
          document.documentElement.lang = locale;
          document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
        };
        if (document.documentElement) apply();
        new MutationObserver(apply).observe(document, { childList: true });
      }, locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: { isStaff: true, operatingContext: 'staff', canSwitchContext: true },
        })
      );
      await page.route('**/api/public/branding/config', (route) =>
        route.fulfill({
          json: {
            appTitle: 'Finance',
            appTitleFa: 'امور مالی',
            supportEmail: 'support@example.test',
            supportPhone: '+982112345678',
            supportMobile: '+989121234567',
            backgroundColor: '#f6f7f4',
            darkBackgroundColor: '#15201c',
            fontFamily: 'vazirmatn',
            borderRadiusRem: 0.75,
            spacingScale: 1,
            slogan: '',
            primaryColor: '#2563eb',
            secondaryColor: '#64748b',
            accentColor: '#f59e0b',
            logoUrl: null,
            faviconUrl: null,
            darkMode,
          },
        })
      );
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone } })
      );
      let defaults = SERVICE_DUE_PERIOD_TYPES.map((serviceType) => ({
        serviceType,
        defaultDays: 7,
        periodId: null as string | null,
        effectiveFrom: null as string | null,
        effectiveUntil: null,
      }));
      const attempts: unknown[] = [];
      let reads = 0;
      await page.route('**/api/admin/config/invoice-due-periods', (route) => {
        if (route.request().method() === 'GET') {
          reads++;
          return route.fulfill({ json: defaults });
        }
        expect(route.request().headers()['x-csrf-token']).toBe('period-csrf');
        const body = route.request().postDataJSON() as {
          serviceType: string;
          defaultDays: number;
          expectedPeriodId: string | null;
        };
        attempts.push(body);
        if (attempts.length === 1)
          return route.fulfill({
            status: 403,
            json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } },
          });
        if (attempts.length === 2) {
          defaults = defaults.map((row) =>
            row.serviceType === body.serviceType
              ? {
                  ...row,
                  defaultDays: body.defaultDays,
                  periodId,
                  effectiveFrom: '2026-09-09T09:00:00Z',
                }
              : row
          );
          return route.fulfill({ json: defaults });
        }
        if (attempts.length === 3) return route.fulfill({ json: defaults });
        defaults = defaults.map((row) =>
          row.serviceType === 'manual'
            ? { ...row, periodId: '22222222-2222-4222-8222-222222222222' }
            : row
        );
        return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT:STATE' } } });
      });
      await page.route('**/api/auth/step-up', (route) => {
        expect(route.request().headers()['x-csrf-token']).toBe('period-csrf');
        return route.fulfill({ json: { success: true } });
      });
      await page.goto('/admin/invoices/tools/due-periods');
      await page
        .context()
        .addCookies([
          { name: 'barghsa_csrf', value: 'period-csrf', url: new URL(page.url()).origin },
        ]);
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*dark)/);
      const panel = page.locator('#invoice-due-periods');
      const period = (count: number) =>
        tDuePeriods('periodLength', locale).replace('{days}', count.toLocaleString(locale));
      const index = '/admin/invoices/tools/due-periods';
      const electricity = panel.locator(`a[href="${index}/electricity"]`);
      const manual = panel.locator(`a[href="${index}/manual"]`);
      await expect(panel.getByRole('link')).toHaveCount(4);
      await expect(electricity).toContainText(period(7));
      await manual.click();
      await expect(page).toHaveURL(new RegExp(`${index}/manual$`));
      const days = panel.getByLabel(fa ? 'تعداد روز پس از صدور' : 'Days after issue');
      await expect(days).toHaveValue('7');
      const save = panel.getByRole('button', {
        name: fa ? 'ذخیره مهلت پرداخت' : 'Save due period',
        exact: true,
      });
      const comparison = panel.locator('form').getByTestId('due-period-comparison');
      const example = comparison.locator('[data-slot="due-period-example"]');
      await expect(comparison).toContainText(tDuePeriods('samePeriod', locale));
      await expect(example).toHaveCount(0);
      await days.fill((6).toLocaleString(locale));
      await expect(comparison.getByTestId('proposed-period')).toHaveText(period(6));
      await expect(comparison).toContainText(tDuePeriods('shorterOneDay', locale));
      await days.fill('0');
      await expect(comparison.getByTestId('proposed-period')).toHaveText('—');
      await expect(example).toHaveCount(0);
      await save.click();
      await expect(panel.getByRole('alert')).toBeVisible();
      expect(attempts).toHaveLength(0);
      await days.fill(fa ? '۱۴' : '14');
      const addedDays = tDuePeriods('longer', locale).replace('{days}', (7).toLocaleString(locale));
      await expect(comparison.getByTestId('proposed-period')).toHaveText(period(14));
      await expect(comparison).toContainText(addedDays);
      await expect(example).toContainText(timezone);
      await expect(example.locator('time')).toHaveAttribute('datetime', issuedAt);
      const dates = { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone } as const;
      const currentExample = comparison.locator('[data-slot="current-example-due"] time');
      const newExample = comparison.locator('[data-slot="proposed-example-due"] time');
      await expect(currentExample).toHaveAttribute('datetime', currentDueAt);
      await expect(newExample).toHaveAttribute('datetime', newDueAt);
      await expect(currentExample).toHaveText(
        await formatBrowserDate(page, locale, dates, currentDueAt)
      );
      await expect(newExample).toHaveText(await formatBrowserDate(page, locale, dates, newDueAt));
      expect(attempts).toHaveLength(0);
      await save.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(period(7), { exact: true })).toBeVisible();
      await expect(dialog.getByText(period(14), { exact: true })).toBeVisible();
      await expect(dialog.getByText(addedDays, { exact: true })).toBeVisible();
      await expect(dialog.locator('[data-slot="proposed-example-due"] time')).toHaveAttribute(
        'datetime',
        newDueAt
      );
      await expect(days).toBeDisabled();
      const password = dialog.getByLabel(
        fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password'
      );
      await expect(password).toBeFocused();
      await password.fill('test-only');
      await dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(save).toBeFocused();
      await expect(comparison).toContainText(tDuePeriods('samePeriod', locale));
      await expect(panel.getByRole('status')).toHaveText(
        fa ? 'مهلت پیش‌فرض پرداخت ذخیره شد.' : 'Default due period saved.'
      );
      expect(attempts).toEqual([
        { serviceType: 'manual', defaultDays: 14, expectedPeriodId: null },
        { serviceType: 'manual', defaultDays: 14, expectedPeriodId: null },
      ]);
      const back = page.locator(`main header a[href="${index}"]`);
      await back.click();
      await expect(manual).toContainText(period(14));
      await electricity.click();
      await expect(days).toHaveValue('7');
      await back.click();
      await manual.click();
      await expect(days).toHaveValue('14');
      await save.hover();
      await panel.evaluate(async (element) => {
        await Promise.all(
          element.getAnimations({ subtree: true }).map((animation) => animation.finished)
        );
      });
      expect(
        (await new AxeBuilder({ page }).include('#invoice-due-periods').analyze()).violations
      ).toEqual([]);
      await days.fill('15');
      await save.click();
      await expect(panel.getByRole('alert')).toBeVisible();
      await expect(panel.getByRole('status')).toHaveCount(0);
      expect(attempts[2]).toEqual({
        serviceType: 'manual',
        defaultDays: 15,
        expectedPeriodId: periodId,
      });
      const reload = panel.getByRole('button', {
        name: fa ? 'دریافت مجدد تنظیمات' : 'Reload settings',
        exact: true,
      });
      await expect(save).toBeDisabled();
      const readsBeforeReload = reads;
      await reload.click();
      await expect.poll(() => reads).toBe(readsBeforeReload + 1);
      await expect(save).toBeEnabled();
      await expect(days).toHaveValue('15');
      expect(attempts).toHaveLength(3);
      await save.click();
      await expect(panel.getByRole('alert')).toHaveText(
        fa
          ? 'مدیر دیگری این تنظیم را تغییر داده است. پیش از ذخیره، تنظیمات را دوباره دریافت کنید.'
          : 'Another administrator changed this setting. Reload settings before saving.'
      );
      expect(attempts[3]).toEqual(attempts[2]);
      await expect(save).toBeDisabled();
      await reload.click();
      await expect(days).toHaveValue('14');
    });
