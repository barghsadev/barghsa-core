import { fullNavigation } from './navigation-fixture';
import { test, expect } from './coverage-fixture';
import { skipToMain } from './critical-accessibility';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { shellText } from '@barghsa/i18n/shell';
for (const locale of ['en', 'fa'] as const)
  for (const area of ['admin', 'customer']) {
    test(`shell navigation works on mobile and desktop (${area}, ${locale})`, async ({ page }) => {
      const fa = locale === 'fa';
      await page.addInitScript((value) => {
        localStorage.setItem('barghsa.locale', value);
        if (document.documentElement) document.documentElement.lang = value;
        new MutationObserver(() => {
          if (document.documentElement) document.documentElement.lang = value;
        }).observe(document, { childList: true });
      }, locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: {
            isStaff: area === 'admin',
            navigation: fullNavigation(area === 'admin' ? 'staff' : 'customer'),
            requiresTosAcceptance: false,
          },
        })
      );
      if (area === 'customer')
        await page.route('**/api/profiles', (route) =>
          route.fulfill({
            json: {
              activeProfileId: '85000000-0000-4000-8000-000000000001',
              hasDefault: true,
              profiles: [
                {
                  id: '85000000-0000-4000-8000-000000000001',
                  profileType: 'INDIVIDUAL',
                  firstName: 'Shell',
                  lastName: 'Customer',
                  status: 'ACTIVE',
                },
              ],
            },
          })
        );
      await page.route('**/api/admin/failed-notifications/access', (route) =>
        route.fulfill({ json: { canView: true, canRetry: false } })
      );
      await page.route('**/api/admin/failed-notifications?*', (route) =>
        route.fulfill({ json: [] })
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(area === 'admin' ? '/admin/failed-notifications' : '/dashboard');
      await expect(
        page.locator(`main#main-content[data-area="${area === 'admin' ? 'admin' : 'dashboard'}"]`)
      ).toBeVisible();
      await skipToMain(page, locale);
      const nav = page.locator(area === 'admin' ? '#admin-navigation' : '#dashboard-navigation');
      const menu = page.getByRole('button', { name: fa ? 'فهرست' : 'Menu', exact: true });
      const drawer = page.getByRole('dialog', { name: shellText('menu', locale), exact: true });
      const main = page.locator('main#main-content');
      const phoneLayout = await main.boundingBox();
      await expect(nav).toBeHidden();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await menu.focus();
      await page.keyboard.press('Enter');
      await expect(nav).toBeVisible();
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveCSS('width', '390px');
      await expect(drawer).toHaveCSS('height', '844px');
      expect(await main.boundingBox()).toEqual(phoneLayout);
      if (area === 'admin') {
        const operations = nav.getByRole('button', { name: shellText('operations', locale) });
        const customers = nav.getByRole('button', { name: shellText('customers', locale) });
        await expect(operations).toHaveAttribute('aria-expanded', 'true');
        await expect(customers).toHaveAttribute('aria-expanded', 'false');
        await expect(nav.locator('a[href="/admin/crm"]')).toBeHidden();
        await customers.press('Space');
        await expect(customers).toHaveAttribute('aria-expanded', 'true');
        await expect(
          nav.getByRole('link', {
            name: fa ? 'نقش‌ها و مجوزها' : 'Roles & Permissions',
            exact: true,
          })
        ).toBeVisible();
        await expect(
          nav.getByRole('link', { name: fa ? 'پروفایل‌های مشتریان' : 'CRM Profiles', exact: true })
        ).toBeVisible();
        await operations.press('Enter');
        await expect(operations).toHaveAttribute('aria-expanded', 'false');
        await expect(nav.locator('a[href="/admin/failed-notifications"]')).toBeHidden();
        await page.goto('/admin/failed-notifications');
        await menu.click();
        await expect(operations).toHaveAttribute('aria-expanded', 'true');
        await customers.click();
      }
      await drawer.getByRole('button', { name: shellText('close', locale), exact: true }).click();
      await expect(nav).toBeHidden();
      await expect(menu).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      const skip = page.getByRole('link', {
        name: fa ? 'رفتن به محتوای اصلی' : 'Skip to main content',
      });
      await skip.focus();
      await page.keyboard.press('Enter');
      await expect(
        page.locator(area === 'admin' ? 'main[data-area=admin]' : 'main[data-area=dashboard]')
      ).toBeFocused();
      await page.setViewportSize({ width: 900, height: 768 });
      await expect(nav).toHaveCSS('width', '60px');
      const mainWidth = await main.evaluate((element) => element.clientWidth);
      await nav.getByRole('navigation').getByRole('link').first().focus();
      await expect(nav).toHaveCSS('width', area === 'admin' ? '256px' : '248px');
      expect(await main.evaluate((element) => element.clientWidth)).toBe(mainWidth);
      const tabletLayout = await main.boundingBox();
      await menu.click();
      await expect(drawer).toHaveCSS('height', '768px');
      expect((await drawer.boundingBox())!.width).toBeLessThan(900);
      expect(await main.boundingBox()).toEqual(tabletLayout);
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(menu).toBeFocused();
      await page.setViewportSize({ width: 1280, height: 720 });
      await expect(menu).toBeHidden();
      await expect(nav).toBeVisible();
      if (area === 'admin') {
        await nav
          .getByRole('link', { name: fa ? 'پروفایل‌های مشتریان' : 'CRM Profiles', exact: true })
          .focus();
        const box = await nav
          .getByRole('link', { name: fa ? 'پروفایل‌های مشتریان' : 'CRM Profiles', exact: true })
          .boundingBox();
        expect(box!.y + box!.height).toBeLessThanOrEqual(720);

        await page.emulateMedia({ reducedMotion: 'no-preference' });
        for (const group of await nav.locator('.shell-sidebar-group-toggle').all()) {
          if ((await group.getAttribute('aria-expanded')) === 'true') await group.click();
        }
        const operations = nav.getByRole('button', { name: shellText('operations', locale) });
        const panel = nav.locator('#admin-navigation-operations');
        const overflowing = () =>
          nav.evaluate((element) => element.scrollHeight > element.clientHeight);
        await expect.poll(overflowing).toBe(false);
        await expect(nav).toHaveCSS('scrollbar-gutter', 'stable');
        const before = (await operations.boundingBox())!;
        await operations.click();
        await expect(panel).toHaveCSS('transition-property', 'grid-template-rows, visibility');
        await expect.poll(overflowing).toBe(true);
        const after = (await operations.boundingBox())!;
        expect(after.x).toBe(before.x);
        expect(after.width).toBe(before.width);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(panel).toHaveCSS('transition-duration', '0s');
        await operations.click();
        await expect(panel).toHaveAttribute('inert', '');
        await expect.poll(overflowing).toBe(false);
      }
    });
  }

for (const locale of ['en', 'fa'])
  test(`admin terms dialog uses the active language (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    let requestedLocale: string | null = null;
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          isStaff: true,
          navigation: fullNavigation('staff'),
          requiresTosAcceptance: true,
          userId: 'test-user',
          username: 'Test',
        },
      })
    );
    await page.route('**/api/tos/current?*', (route) => {
      requestedLocale = new URL(route.request().url()).searchParams.get('locale');
      return route.fulfill({
        json: {
          id: 'test-version',
          versionId: 'v1',
          content: '**' + (locale === 'fa' ? 'شرایط آزمایشی' : 'Test terms') + '**',
          updatedAt: '2026-09-01T00:00:00Z',
          publishedAt: '2026-09-01T00:00:00Z',
        },
      });
    });
    await page.goto('/admin/failed-notifications');
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', {
        name: locale === 'fa' ? 'قوانین استفاده' : 'Terms of Service',
        exact: true,
      })
    ).toBeVisible();
    await expect(dialog).toContainText(locale === 'fa' ? 'شرایط آزمایشی' : 'Test terms');
    await expect(dialog.locator('strong')).toBeVisible();
    expect(requestedLocale).toBe(locale);
  });

test('terms acceptance waits for the document renderer to load', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('barghsa.locale', 'en');
    if (document.documentElement) document.documentElement.lang = 'en';
    new MutationObserver(() => {
      if (document.documentElement) document.documentElement.lang = 'en';
    }).observe(document, { childList: true });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        navigation: fullNavigation('staff'),
        requiresTosAcceptance: true,
        userId: 'test-user',
        username: 'Test',
      },
    })
  );
  await page.route('**/api/tos/current?*', (route) =>
    route.fulfill({
      json: {
        id: 'delayed-terms',
        versionId: 'v1',
        content: '**Read before accepting**',
        updatedAt: '2026-09-01T00:00:00Z',
        publishedAt: '2026-09-01T00:00:00Z',
      },
    })
  );
  let release!: () => void;
  const pending = new Promise<void>((done) => {
    release = done;
  });
  const dist = process.env['BARGHSA_BROWSER_COVERAGE'] === '1' ? 'dist-coverage' : 'dist';
  const manifest = JSON.parse(readFileSync(resolve(dist, '.vite/manifest.json'), 'utf8'));
  const renderer = manifest['src/components/TosContent.tsx'];
  expect(renderer?.file).toBeTruthy();
  await page.route(`**/${renderer.file}`, async (route) => {
    await pending;
    await route.continue();
  });
  await page.route('**/src/components/TosContent.tsx*', async (route) => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto('/admin/failed-notifications', { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('status')).toHaveText('Loading terms of service...');
    await expect(dialog.getByRole('button', { name: 'I Accept', exact: true })).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByRole('dialog').locator('strong')).toHaveText('Read before accepting');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'I Accept', exact: true })
  ).toBeEnabled();
});

for (const path of ['/tickets', '/invoices', '/invoices/record-one', '/admin/tickets']) {
  test(`terms modal waits for manual review on exempt record/support route ${path}`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('barghsa.locale', 'en');
      if (document.documentElement) document.documentElement.lang = 'en';
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = 'en';
      }).observe(document, { childList: true });
    });
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          isStaff: path.startsWith('/admin/'),
          navigation: fullNavigation(path.startsWith('/admin/') ? 'staff' : 'customer'),
          requiresTosAcceptance: true,
          userId: 'test-user',
          username: 'Test',
        },
      })
    );
    let termsReads = 0;
    await page.route('**/api/tos/current?*', (route) => {
      termsReads++;
      return route.fulfill({
        json: {
          id: 'exempt-terms',
          versionId: 'v1',
          content: 'Manual review terms',
          updatedAt: '2026-09-01T00:00:00Z',
          publishedAt: '2026-09-01T00:00:00Z',
        },
      });
    });
    await page.goto(path);
    const review = page.getByRole('button', { name: 'Review', exact: true });
    await expect(review).toBeVisible();
    await review.focus();
    await expect(review).toBeFocused();
    expect(termsReads).toBe(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await review.click();
    await expect(page.getByRole('dialog')).toContainText('Manual review terms');
    expect(termsReads).toBe(1);
  });
}

test('malformed terms never enable consent', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('barghsa.locale', 'en');
    if (document.documentElement) document.documentElement.lang = 'en';
    new MutationObserver(() => {
      if (document.documentElement) document.documentElement.lang = 'en';
    }).observe(document, { childList: true });
  });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        navigation: fullNavigation('staff'),
        requiresTosAcceptance: true,
        userId: 'test-user',
        username: 'Test',
      },
    })
  );
  await page.route('**/api/tos/current?*', (route) =>
    route.fulfill({ json: { versionId: 'v1', content: 'No immutable identity' } })
  );
  await page.goto('/admin/failed-notifications');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('An error occurred while loading the terms of service');
  await expect(dialog.getByRole('button', { name: 'I Accept', exact: true })).toBeDisabled();
});

for (const locale of ['en', 'fa']) {
  for (const failure of ['unavailable', 'malformed']) {
    test(`terms status retry recovers consent without blocking support (${locale}, ${failure})`, async ({
      page,
    }) => {
      await page.addInitScript((value) => {
        localStorage.setItem('barghsa.locale', value);
        if (document.documentElement) document.documentElement.lang = value;
        new MutationObserver(() => {
          if (document.documentElement) document.documentElement.lang = value;
        }).observe(document, { childList: true });
      }, locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      let recovered = false;
      let sessionReads = 0;
      await page.route('**/api/auth/user', (route) =>
        ++sessionReads === 1 || recovered
          ? route.fulfill({
              json: {
                isStaff: false,
                navigation: fullNavigation('customer'),
                userId: 'retry-user',
                requiresTosAcceptance: true,
              },
            })
          : failure === 'unavailable'
            ? route.fulfill({
                status: 503,
                json: { isStaff: false, navigation: fullNavigation('customer') },
              })
            : route.fulfill({
                json: {
                  isStaff: false,
                  navigation: fullNavigation('customer'),
                  userId: 'retry-user',
                },
              })
      );
      await page.route('**/api/tos/current?*', (route) =>
        route.fulfill({
          json: {
            id: 'retry-terms',
            versionId: 'v1',
            content: 'Recovered terms',
            updatedAt: '2026-09-01T00:00:00Z',
            publishedAt: '2026-09-01T00:00:00Z',
          },
        })
      );
      await page.goto('/tickets');
      const retry = page.getByRole('button', {
        name: locale === 'fa' ? 'بررسی دوباره پذیرش شرایط' : 'Retry terms check',
        exact: true,
      });
      await expect(retry).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      recovered = true;
      await retry.click();
      await expect(retry).toHaveCount(0);
      const review = page.getByRole('button', {
        name: locale === 'fa' ? 'مشاهده' : 'Review',
        exact: true,
      });
      await expect(review).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await review.click();
      await expect(page.getByRole('dialog')).toContainText('Recovered terms');
    });
  }
}
