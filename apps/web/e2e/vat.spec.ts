import AxeBuilder from '@axe-core/playwright';
import { tVat } from '@barghsa/i18n/vat';
import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'])
  test(`VAT editor retries captured percentage (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    let failed = true,
      verified = false,
      denied = false;
    const attempts: unknown[] = [];
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'admin',
          isStaff: true,
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill(failed ? { status: 503, json: {} } : { json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/admin/finance/vat/overrides', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/admin/finance/vat/products', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/admin/finance/vat', (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill(
          denied ? { status: 403, json: {} } : failed ? { status: 503, json: {} } : { json: [] }
        );
      attempts.push(route.request().postDataJSON());
      if (!verified)
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      denied = true;
      return route.fulfill({
        status: 201,
        json: {
          id: 'saved',
          category: 'electricity',
          rateBasisPoints: 725,
          effectiveFrom: new Date().toISOString(),
          effectiveUntil: null,
          status: 'current',
        },
      });
    });
    await page.route('**/api/auth/step-up', (route) => {
      verified = route.request().postDataJSON().password === 'correct';
      return route.fulfill({ status: verified ? 200 : 401, json: {} });
    });
    await page.goto('/admin/vat');
    await expect(page.getByRole('alert')).toHaveCount(2);
    failed = false;
    await page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true }).click();
    await page.getByRole('link', { name: fa ? 'افزودن نرخ' : 'Add rate', exact: true }).click();
    await page.getByLabel(fa ? 'نرخ (درصد)' : 'Rate (%)', { exact: true }).fill('7.25');
    await page.getByRole('button', { name: fa ? 'ذخیره نرخ' : 'Save rate', exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await confirm.click();
    await dialog.locator('input[type="password"]').fill('wrong');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.locator('input[type="password"]').fill('correct');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(attempts).toEqual(Array(2).fill({ category: 'electricity', rateBasisPoints: 725 }));
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'اجازه مدیریت' : 'permission to manage'
    );
    await expect(page.locator('input,textarea')).toHaveCount(0);
  });

for (const skippedTime of [false, true]) {
  test(`VAT schedules account-zone time and rejects DST gaps: ${skippedTime}`, async ({ page }) => {
    const zone = skippedTime ? 'America/New_York' : 'Asia/Tehran';
    await page.addInitScript(() => localStorage.setItem('barghsa.locale', 'en'));
    const attempts: unknown[] = [];
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'admin',
          isStaff: true,
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: zone } })
    );
    await page.route('**/api/admin/finance/vat/overrides', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/admin/finance/vat/products', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/admin/finance/vat', (route) => {
      if (route.request().method() === 'POST') attempts.push(route.request().postDataJSON());
      return route.fulfill({ json: [] });
    });
    await page.goto('/admin/vat');
    await page.getByRole('link', { name: 'Add rate', exact: true }).click();
    // Initialize timezone classes before replacing Date.prototype with the fake clock.
    await page.clock.setFixedTime(
      new Date(skippedTime ? '2026-03-08T12:00:00Z' : '2026-03-21T12:00:00Z')
    );
    await page.getByLabel('Rate (%)', { exact: true }).fill('8.5');
    await page.getByRole('radio', { name: 'Use a specific effective date', exact: true }).check();
    await page.locator('#vat-date').click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: skippedTime ? /March 8th/ : /March 21st/ })
      .click();
    await page.locator('#vat-time').fill(skippedTime ? '02:30' : '10:15');
    await page.getByRole('button', { name: 'Save rate', exact: true }).click();
    if (skippedTime) {
      await expect(page.getByRole('alert')).toContainText('Choose a valid date and time');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(attempts).toEqual([]);
    } else {
      const review = page.getByRole('dialog');
      await expect(review).toContainText('10:15:00 AM · Asia/Tehran');
      await review.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect
        .poll(() => attempts)
        .toEqual([
          {
            category: 'electricity',
            rateBasisPoints: 850,
            effectiveFrom: '2026-03-21T06:45:00.000Z',
          },
        ]);
    }
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`VAT tables retain history and manage product overrides (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 844 });
    const label = (key: string) => tVat(`admin.vat.${key}`, locale);
    await page.addInitScript((value) => {
      localStorage.setItem('theme', 'dark');
      localStorage.setItem('barghsa.locale', value);
      const apply = () => {
        document.documentElement.classList.add('dark');
        document.documentElement.lang = value;
      };
      if (document.documentElement) apply();
      new MutationObserver(apply).observe(document, { childList: true });
    }, locale);
    const from = '2020-01-01T00:00:00.000Z',
      until = '2021-01-01T00:00:00.000Z';
    const rates = [
      {
        id: 'old',
        category: 'hardware',
        rateBasisPoints: 700,
        effectiveFrom: from,
        effectiveUntil: until,
        status: 'expired',
      },
      {
        id: 'current',
        category: 'hardware',
        rateBasisPoints: 900,
        effectiveFrom: until,
        effectiveUntil: null,
        status: 'current',
      },
      {
        id: 'future',
        category: 'consultation',
        rateBasisPoints: 1000,
        effectiveFrom: '2099-01-01T00:00:00.000Z',
        effectiveUntil: null,
        status: 'scheduled',
      },
    ];
    const overrides: Array<{
      id: string;
      productId: string;
      vatConfigId: string;
      rateBasisPoints: number;
      effectiveFrom: string;
      effectiveUntil: string | null;
    }> = [
      {
        id: 'old-override',
        productId: 'old-product',
        vatConfigId: 'old',
        rateBasisPoints: 700,
        effectiveFrom: from,
        effectiveUntil: null,
      },
    ];
    const writes: unknown[] = [];
    const product = locale === 'fa' ? 'تجهیزات آزمایشی' : 'Test hardware';
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'admin',
          isStaff: true,
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/admin/finance/vat**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'POST') {
        writes.push({ path, body: route.request().postDataJSON() });
        if (path.endsWith('/overrides'))
          overrides.push({
            id: 'override',
            productId: 'product',
            vatConfigId: 'current',
            rateBasisPoints: 900,
            effectiveFrom: until,
            effectiveUntil: null,
          });
        else if (path.endsWith('/overrides/override/end'))
          overrides.find((row) => row.id === 'override')!.effectiveUntil =
            '2026-02-01T00:00:00.000Z';
        else rates[1]!.effectiveUntil = '2026-02-01T00:00:00.000Z';
        return route.fulfill({
          json: path.endsWith('/overrides')
            ? overrides.at(-1)
            : path.endsWith('/overrides/override/end')
              ? overrides.find((row) => row.id === 'override')
              : rates[1],
        });
      }
      return route.fulfill({
        json: path.endsWith('/products')
          ? [{ id: 'product', title: { [locale]: product }, type: 'hardware' }]
          : path.endsWith('/overrides')
            ? overrides
            : rates,
      });
    });
    await page.goto('/admin/vat');
    const history = page.getByRole('table', { name: label('rates'), exact: true });
    await expect(history.getByRole('row')).toHaveCount(4);
    for (const key of ['category', 'percent', 'from', 'until', 'status', 'actions'])
      await expect(
        history.getByRole('columnheader', { name: label(key), exact: true })
      ).toBeVisible();
    for (const key of ['expired', 'current', 'scheduled'])
      await expect(
        history.getByRole('cell', { name: label(`status.${key}`), exact: true })
      ).toBeVisible();
    await expect(history.locator('time').first()).toHaveAttribute('datetime', from);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCSS(
      'direction',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    const scrollRegion = page.getByRole('region', { name: label('rates'), exact: true });
    await scrollRegion.focus();
    await expect(scrollRegion).toBeFocused();
    await page.keyboard.press(locale === 'fa' ? 'ArrowLeft' : 'ArrowRight');
    await expect
      .poll(() => scrollRegion.evaluate((element) => Math.abs(element.scrollLeft)))
      .toBeGreaterThan(0);
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: label('addOverride'), exact: true }).click();
    await page.getByRole('combobox', { name: label('product'), exact: true }).click();
    await page.getByRole('option', { name: product, exact: true }).click();
    await page.getByRole('combobox', { name: label('rate'), exact: true }).click();
    const hardwareCategory = new RegExp(label('category.hardware'));
    const hardwareRates = page.getByRole('option', { name: hardwareCategory });
    await expect(hardwareRates).toHaveCount(2);
    await expect(hardwareRates.nth(1)).toBeDisabled();
    await hardwareRates.first().click();
    await page.getByRole('button', { name: label('save'), exact: true }).click();
    const confirm = async (destructive = false) => {
      const button = page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true });
      if (destructive) {
        await expect(button).toBeDisabled();
        await approveRiskConfirmation(page, locale === 'fa' ? 'fa' : 'en', 'destructive');
      }
      await button.click();
    };
    await confirm();
    await expect(page.getByRole('heading', { name: product, level: 1 })).toBeVisible();
    const back = () =>
      page
        .getByRole('main')
        .getByRole('link', { name: label('title'), exact: true })
        .click();
    await back();
    const table = page.getByRole('table', { name: label('overrides'), exact: true });
    await expect(table.getByRole('rowheader', { name: product })).toBeVisible();
    await expect(
      table
        .getByRole('row')
        .filter({ hasText: label('product') })
        .getByRole('cell', { name: label('status.expired'), exact: true })
    ).toBeVisible();
    expect(writes[0]).toEqual({
      path: '/api/admin/finance/vat/overrides',
      body: { productId: 'product', vatConfigId: 'current' },
    });
    await table
      .getByRole('link', { name: `${label('endOverride')} ${product}`, exact: true })
      .click();
    await page
      .getByRole('form')
      .getByRole('button', { name: label('end'), exact: true })
      .click();
    await confirm(true);
    await back();
    await expect(
      table.getByRole('cell', { name: label('status.expired'), exact: true })
    ).toHaveCount(2);
    expect(writes[1]).toEqual({ path: '/api/admin/finance/vat/overrides/override/end', body: {} });
    await history
      .getByRole('link', { name: `${label('end')} ${label('category.hardware')}`, exact: true })
      .click();
    await page
      .getByRole('form')
      .getByRole('button', { name: label('end'), exact: true })
      .click();
    await confirm(true);
    await back();
    await expect(history.getByRole('row')).toHaveCount(4);
    await expect(
      history.getByRole('link', {
        name: `${label('end')} ${label('category.hardware')}`,
        exact: true,
      })
    ).toHaveCount(0);
    expect(writes[2]).toEqual({ path: '/api/admin/finance/vat/current/end', body: {} });
  });
}
