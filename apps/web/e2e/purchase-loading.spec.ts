import { fullNavigation } from './navigation-fixture';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from './coverage-fixture';
import { t } from '@barghsa/i18n/app';
import { feedbackText } from '@barghsa/i18n/feedback';

const dist = process.env['BARGHSA_BROWSER_COVERAGE'] === '1' ? 'dist-coverage' : 'dist';
const manifest = JSON.parse(readFileSync(resolve(dist, '.vite/manifest.json'), 'utf8'));

for (const locale of ['en', 'fa'] as const) {
  test(`entry navigation retains language and reloads the matching bundle (${locale})`, async ({
    page,
  }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) => route.fulfill({ status: 401, json: {} }));
    await page.goto('/support');
    // Change this document only. No init script restores it after navigation.
    await page.evaluate((language) => {
      document.documentElement.lang = language;
      document.documentElement.dataset['entryCheck'] = 'old';
    }, locale);
    await page.locator('a[href="/login"]').first().click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('html')).not.toHaveAttribute('data-entry-check', 'old');
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
    await expect(page.locator('script[type="module"][src^="/auth/assets/"]')).toHaveCount(1);
    // Moving focus out of the empty username shows its validation message.
    // Activate the support link by keyboard after that layout update.
    await page.locator('a[href="/support"]').first().focus();
    await page.locator('a[href="/support"]').first().press('Enter');
    await expect(page).toHaveURL(/\/support$/);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.locator('script[type="module"][src^="/assets/"]')).toHaveCount(1);
  });
  test(`electricity and lazy services retain stable loading between tasks (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((language) => {
      localStorage.setItem('barghsa.locale', language);
      const apply = () => {
        if (document.documentElement) document.documentElement.lang = language;
      };
      apply();
      new MutationObserver(apply).observe(document, { childList: true });
    }, locale);
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          isStaff: false,
          navigation: fullNavigation('customer', 'LEGAL'),
          userId: 'loading-user',
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          activeProfileId: 'profile-one',
          hasDefault: true,
          profiles: [
            { id: 'profile-one', profileType: 'LEGAL', title: 'Loading buyer', status: 'ACTIVE' },
          ],
        },
      })
    );
    await page.route('**/api/profiles/verification-status', (route) =>
      route.fulfill({
        json: { activeProfileId: 'profile-one', verificationRequired: false, isVerified: false },
      })
    );
    await page.route('**/api/products/electricity', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/electricity/drafts/simple/guarded?*', (route) =>
      route.fulfill({ json: { currentStep: 1, data: null, updatedAt: null, revision: null } })
    );
    await page.route('**/api/profiles/profile-one/addresses', (route) =>
      route.fulfill({ json: { addresses: [] } })
    );
    await page.goto('/electricity/order');
    const main = page.locator('main[data-area=dashboard]');
    await expect(
      main.getByRole('heading', { name: t('electricity.order.title', locale), exact: true })
    ).toBeVisible();
    expect(
      manifest['src/routes/_app/electricity/orders.new.tsx?tsr-split=component']
    ).toBeUndefined();
    const catalogueChunk = manifest['src/pages/ElectricityIndexPage.tsx'];
    expect(catalogueChunk?.isDynamicEntry).toBe(true);
    expect(manifest['src/routes/_app.tsx?tsr-split=component']).toBeUndefined();
    expect(manifest['src/routes/_app/savings.index.tsx?tsr-split=component']).toBeTruthy();
    for (const path of ['wallet.index', 'ai', 'documents.index', 'charts', 'videos'])
      expect(manifest[`src/routes/_app/${path}.tsx?tsr-split=component`]).toBeTruthy();
    expect(manifest['src/pages/AdminDashboard.tsx']).toBeTruthy();

    const scripts: string[] = [];
    let release!: () => void;
    let held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/*.js', async (route) => {
      scripts.push(route.request().url());
      await held;
      await route.continue();
    });
    try {
      await page.evaluate(() => {
        document.documentElement.dataset['entryCheck'] = 'same';
      });
      await main.locator('a[href="/electricity"]').click();
      await expect.poll(() => scripts.some((url) => url.endsWith(catalogueChunk.file))).toBe(true);
      await expect(
        main.getByRole('status', { name: feedbackText('loading', locale), exact: true })
      ).toBeVisible();
      release();
      await expect(page).toHaveURL(/\/electricity$/);
      await expect(
        main.getByRole('heading', { name: t('electricity.catalogue.title', locale), exact: true })
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-entry-check', 'same');
      const header = page.getByRole('banner');
      const before = await header.boundingBox();
      for (const path of ['/wallet', '/invoices', '/documents']) {
        const previousDownloads = scripts.length;
        held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.locator(`#dashboard-navigation a[href="${path}"]`).click();
        await expect.poll(() => scripts.length).toBeGreaterThan(previousDownloads);
        const pending = main.getByRole('status', {
          name: feedbackText('loading', locale),
          exact: true,
        });
        await expect(pending).toBeVisible();
        expect(await header.boundingBox()).toEqual(before);
        const blocks = pending.locator('[data-slot="skeleton"]');
        await expect(blocks).toHaveCount(3);
        await expect
          .poll(() => blocks.first().evaluate((e) => getComputedStyle(e, '::after').animationName))
          .toBe('none');
        release();
        await expect(page).toHaveURL((url) => url.pathname === path);
        await expect(main.getByRole('heading').first()).toBeVisible();
        expect(await header.boundingBox()).toEqual(before);
      }
    } finally {
      release();
    }
  });
}
