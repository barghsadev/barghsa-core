import { mockPublicAuthCsrf } from './public-auth-fixture';
import { formatBrowserDate } from './browser-date';
import { test, expect, type Route } from './coverage-fixture';
import { productionManifest } from './production-manifest';
import { t } from '@barghsa/i18n/auth';

// Client contract checks; real publication/acceptance is covered by the API HTTP suite.
test('registration shows and submits the same terms version', async ({
  page,
  context,
  isMobile,
}) => {
  const id = '00000000-0000-4000-8000-000000000001';
  let reads = 0;
  await context.route('**/api/tos/current?*', (route) => {
    reads++;
    return route.fulfill({
      json: {
        id,
        versionId: 'consent-v1',
        content: '**قوانین اول نمایش داده شده**',
        updatedAt: '2026-09-01T00:00:00Z',
        publishedAt: '2026-09-01T00:00:00Z',
      },
    });
  });
  await page.route('**/api/auth/register', (route) =>
    route.fulfill({ status: 400, json: { error: 'AUTH:REGISTER:TOS_NOT_ACCEPTED' } })
  );
  await page.goto('/register');
  await page.locator('#username').fill('consent@example.test');
  await page.locator('#username').press('Tab');
  await page.locator('#password').fill('Browser-consent-password-123!');
  const initialReads = reads;
  const link = page.locator('#tos-label a');
  await expect(link).toHaveAttribute('href', `/terms/${id}?lang=fa`);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  if (isMobile) {
    await link.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('قوانین اول نمایش داده شده');
    await expect(dialog).toContainText('consent-v1');
    await expect(dialog.locator('strong')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(link).toBeFocused();
  } else {
    const popup = page.waitForEvent('popup');
    await link.click();
    const terms = await popup;
    await expect(terms).toHaveURL(new RegExp(`/terms/${id}\\?lang=fa$`));
    await expect(terms.getByRole('article')).toContainText('قوانین اول نمایش داده شده');
    await expect(terms.getByRole('article')).toContainText('consent-v1');
    expect(await terms.evaluate(() => window.opener)).toBeNull();
    await terms.close();
    await expect(page).toHaveURL(/\/register$/);
  }
  const consent = page.getByRole('checkbox');
  await expect(consent).not.toBeChecked();
  await consent.click();
  const request = page.waitForRequest('**/api/auth/register');
  await page.locator('button[type="submit"]').click();
  expect((await request).postDataJSON().tosVersionId).toBe(id);
  expect(reads).toBe(initialReads + (isMobile ? 0 : 1));
});

for (const locale of ['en', 'fa']) {
  test(`version-specific terms keep their identity through language changes and reject substitutions (${locale})`, async ({
    page,
  }) => {
    const id = '00000000-0000-4000-8000-000000000011';
    let mismatch = false;
    const reads: string[] = [];
    await page.route('**/api/tos/current?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      expect(query.get('versionId')).toBe(id);
      reads.push(query.get('locale')!);
      return route.fulfill({
        json: {
          id: mismatch ? 'another-version' : id,
          versionId: 'pinned-v1',
          content: query.get('locale') === 'en' ? 'Original terms' : 'قوانین اصلی',
          updatedAt: '2026-09-01T00:00:00Z',
          publishedAt: '2026-09-01T00:00:00Z',
        },
      });
    });
    await page.goto(`/terms/${id}?lang=${locale}`);
    const article = page.getByRole('article');
    await expect(article).toContainText(locale === 'en' ? 'Original terms' : 'قوانین اصلی');
    await page
      .getByRole('link', { name: locale === 'en' ? 'فارسی' : 'English', exact: true })
      .click();
    await expect(article).toContainText(locale === 'en' ? 'قوانین اصلی' : 'Original terms');
    expect(new URL(page.url()).pathname).toBe(`/terms/${id}`);
    expect(reads).toEqual([locale, locale === 'en' ? 'fa' : 'en']);
    mismatch = true;
    await page.reload();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(article).toHaveCount(0);
    mismatch = false;
    await page.locator('main button').click();
    await expect(article).toContainText('pinned-v1');
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`registration announces pending consent and its versioned dialog (${locale})`, async ({
    page,
  }, info) => {
    await page.addInitScript(
      (language) => localStorage.setItem('barghsa.locale', language),
      locale
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.route('**/api/auth/user', (route) => route.fulfill({ status: 401, json: {} }));
    let first: Route | undefined;
    let reads = 0;
    let submissions = 0;
    const id = '00000000-0000-4000-8000-000000000001';
    const terms = {
      id,
      versionId: 'consent-recovered',
      content: 'Recovered terms',
      updatedAt: '2026-09-01T00:00:00Z',
      publishedAt: '2026-09-01T00:00:00Z',
    };
    await page.route('**/api/tos/current?*', (route) => {
      if (++reads === 1) {
        first = route;
        return;
      }
      return route.fulfill({ json: terms });
    });
    await page.route('**/api/auth/register', (route) => {
      submissions++;
      return route.fulfill({ status: 500 });
    });
    const manifest = await productionManifest('auth');
    const file = manifest['src/components/RegistrationTermsDialog.tsx']!.file;
    let dialogModule: Route | undefined;
    await page.route(`**/auth/${file}`, (route) => {
      dialogModule = route;
    });
    await page.goto('/register');
    const loading = page.getByRole('status').filter({ hasText: t('tos.page.loading', locale) });
    const consent = page.getByRole('checkbox');
    const submit = page.locator('button[type="submit"]');
    await expect.poll(() => !!first).toBe(true);
    await expect(loading).toBeVisible();
    await expect(consent).toBeDisabled();
    await expect(submit).toBeDisabled();
    await page
      .getByText(t('auth.register.tosSuffix', locale), { exact: true })
      .evaluate((label: HTMLElement) => label.click());
    await expect(consent).not.toBeChecked();
    if (locale === 'fa')
      await page
        .getByRole('main')
        .screenshot({ path: info.outputPath('registration-terms-loading-fa.png') });
    await page.clock.fastForward(15_001);
    await expect(page.getByRole('alert')).toContainText(t('tos.page.error', locale));
    await expect(loading).toHaveCount(0);
    await page.getByRole('button', { name: t('tos.page.retry', locale), exact: true }).click();
    await expect(consent).toBeEnabled();
    const link = page.locator('#tos-label a');
    await expect(link).toHaveAttribute('href', `/terms/${id}?lang=${locale}`);
    await first!.fulfill({ json: { ...terms, id: 'old-terms' } }).catch(() => {});
    await link.click();
    await expect.poll(() => !!dialogModule).toBe(true);
    await expect(loading).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await dialogModule!.continue();
    await expect(page.getByRole('dialog')).toContainText('consent-recovered');
    await expect(loading).toHaveCount(0);
    expect(reads).toBe(2);
    expect(submissions).toBe(0);
  });
}

test('unavailable terms prevent consent and registration', async ({ page }) => {
  await page.route('**/api/tos/current?*', (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto('/register');
  await expect(page.getByRole('checkbox')).toBeDisabled();
  await expect(page.locator('button[type="submit"]')).toBeDisabled();
  await expect(page.getByRole('alert')).toBeVisible();
});

for (const locale of ['en', 'fa']) {
  test(`public terms use Tehran dates without requiring an account (${locale})`, async ({
    page,
  }) => {
    const stamp = '2026-08-31T22:00:00Z';
    let timezoneReads = 0;
    await page.route('**/api/user/settings/timezone', (route) => {
      timezoneReads++;
      return route.fulfill({ status: 401, json: {} });
    });
    await page.route('**/api/tos/current?*', (route) =>
      route.fulfill({
        json: { versionId: 'v1', content: 'Public terms', updatedAt: stamp, publishedAt: stamp },
      })
    );
    await page.goto(`/terms?lang=${locale}`);
    await expect(page.getByRole('article')).toContainText(
      await formatBrowserDate(page, locale, { timeZone: 'Asia/Tehran', dateStyle: 'long' }, stamp)
    );
    expect(timezoneReads).toBe(0);
  });
}

for (const locale of ['fa', 'en']) {
  test(`public terms render formatting without executing embedded markup (${locale})`, async ({
    page,
  }) => {
    await page.route('**/api/tos/current?*', (route) =>
      route.fulfill({
        json: {
          id: 'formatted-terms',
          versionId: 'v1',
          updatedAt: '2026-09-01T00:00:00Z',
          publishedAt: '2026-09-01T00:00:00Z',
          content:
            '## Published heading\n\n**Important**\n\n- First rule\n- Second rule\n\n<script>alert(1)</script>\n\n[Unsafe](javascript:alert(1))',
        },
      })
    );
    await page.goto(`/terms?lang=${locale}`);
    const article = page.getByRole('article');
    await expect(article.getByRole('heading', { name: 'Published heading' })).toBeVisible();
    await expect(article.locator('strong')).toHaveText('Important');
    await expect(article.getByRole('listitem')).toHaveCount(2);
    await expect(article.locator('script')).toHaveCount(0);
    await expect(article.locator('a[href^="javascript:"]')).toHaveCount(0);
    await expect(article.locator('[lang]').last()).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
  });
}

for (const locale of ['en', 'fa']) {
  test(`public terms reject malformed content and recover through retry (${locale})`, async ({
    page,
  }) => {
    let valid = false;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/tos/current?*', (route) =>
      route.fulfill({
        json: {
          versionId: 'v1',
          content: valid ? 'Recovered public terms' : { invalid: true },
          updatedAt: '2026-09-01T00:00:00Z',
          publishedAt: '2026-09-01T00:00:00Z',
        },
      })
    );
    await page.goto(`/terms?lang=${locale}`);
    const retry = page.getByRole('button', {
      name: locale === 'fa' ? 'دریافت دوباره شرایط' : 'Retry loading terms',
      exact: true,
    });
    await expect(retry).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(0);
    expect(errors).toEqual([]);
    valid = true;
    await retry.click();
    await expect(page.getByRole('article')).toContainText('Recovered public terms');
    await expect(retry).toHaveCount(0);
  });
}

test('public terms language changes discard stale content after a failed read', async ({
  page,
}) => {
  await page.route('**/api/tos/current?*', (route) =>
    new URL(route.request().url()).searchParams.get('locale') === 'en'
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({
          json: {
            versionId: 'v1',
            content: 'شرایط فارسی قبلی',
            updatedAt: '2026-09-01T00:00:00Z',
            publishedAt: '2026-09-01T00:00:00Z',
          },
        })
  );
  await page.goto('/terms');
  await expect(page.getByRole('article')).toContainText('شرایط فارسی قبلی');
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Retry loading terms', exact: true })
  ).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(page.getByText('شرایط فارسی قبلی')).toHaveCount(0);
  await page.getByRole('link', { name: 'فارسی', exact: true }).click();
  await expect(page.getByRole('article')).toContainText('شرایط فارسی قبلی');
});

test.beforeEach(async ({ page }, info) => {
  await page.addInitScript(
    (lang) => localStorage.setItem('barghsa-locale', lang),
    /\(en\)/.test(info.title) ? 'en' : 'fa'
  );
  await mockPublicAuthCsrf(page);
});
