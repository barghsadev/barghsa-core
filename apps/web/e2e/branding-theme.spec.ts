import AxeBuilder from '@axe-core/playwright';
import { brandingText } from '@barghsa/i18n/branding';
import { t as authText } from '@barghsa/i18n/auth';
import { dashboardText } from '@barghsa/i18n/dashboard';
import { crmShell } from './crm-shell-fixture';
import { t as settingsText } from '@barghsa/i18n/admin-ui';
import { shellText } from '@barghsa/i18n/shell';
import { test, expect } from './coverage-fixture';
import { clickOrTap } from './route-presentation';

test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true]) {
    test(`branding editor and live preview remain readable (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await page.emulateMedia({
        reducedMotion: 'reduce',
        colorScheme: darkMode ? 'dark' : 'light',
      });
      await crmShell(page, locale);
      const config = {
        appTitle: 'Theme preview',
        appTitleFa: 'آزمون نمایش',
        supportEmail: 'support@example.test',
        supportPhone: '+98 21 12345678',
        supportMobile: '+98 912 1234567',
        slogan: 'Readable slogan',
        primaryColor: '#ffffff',
        secondaryColor: '#777777',
        accentColor: '#f59e0b',
        backgroundColor: '#f4f7f2',
        darkBackgroundColor: '#14211a',
        fontFamily: 'tahoma',
        borderRadiusRem: 0.6,
        spacingScale: 1.08,
        logoUrl: null,
        faviconUrl: null,
        darkMode,
        themeMode: 'system',
      };
      let preference: 'light' | 'dark' | null = null;
      await page.route('**/api/user/settings/theme', async (route) => {
        if (route.request().method() === 'PUT') {
          preference = (route.request().postDataJSON() as { mode: typeof preference }).mode;
        }
        await route.fulfill({ json: { mode: preference } });
      });
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      await page.route('**/api/public/branding/config', (route) => route.fulfill({ json: config }));
      await page.route('**/api/admin/branding/config', (route) =>
        route.fulfill({
          json: {
            id: '11111111-1111-4111-8111-111111111111',
            config,
            version: 1,
            status: 'active',
            createdBy: 'system',
            createdAt: '2026-09-01T00:00:00Z',
            updatedAt: '2026-09-01T00:00:00Z',
          },
        })
      );
      await page.route('**/api/admin/branding/configs', (route) =>
        route.fulfill({
          json: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              config,
              version: 1,
              status: 'active',
              createdBy: 'system',
              createdAt: '2026-09-01T00:00:00Z',
              updatedAt: '2026-09-01T00:00:00Z',
            },
          ],
        })
      );
      await page.goto('/admin/branding');
      await expect(
        page.getByRole('textbox', { name: brandingText('appTitle', locale), exact: true })
      ).toHaveCount(0);
      await expect(page.locator('html')).toHaveCSS('--app-font', 'Tahoma');
      await expect(page.locator('html')).toHaveCSS('--radius', '0.6rem');
      await expect(page.locator('html')).toHaveCSS('--spacing', '0.27rem');
      await expect(page.locator('body')).toHaveCSS(
        'background-color',
        darkMode ? 'rgb(20, 33, 26)' : 'rgb(244, 247, 242)'
      );
      const preview = page.locator('section').filter({
        has: page.getByRole('heading', { name: brandingText('preview', locale), exact: true }),
      });
      const scan = async () => {
        const violations = (await new AxeBuilder({ page }).withRules(['color-contrast']).analyze())
          .violations;
        expect
          .soft(
            violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
            }))
          )
          .toEqual([]);
      };
      await scan();
      await clickOrTap(
        page.getByRole('button', { name: settingsText('admin.settings.edit', locale), exact: true })
      );
      await expect(page).toHaveURL('/admin/branding/edit');
      await expect(
        page.getByRole('textbox', { name: brandingText('appTitle', locale), exact: true })
      ).toHaveValue(config.appTitle);
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      const colorField = (key: 'primary' | 'darkBackground') =>
        page.getByRole('textbox', {
          name: brandingText('hex', locale).replace('{label}', brandingText(key, locale)),
          exact: true,
        });
      const primary = colorField('primary');
      const savedPreview = preview.getByRole('group', {
        name: settingsText('admin.settings.draft', locale),
        exact: true,
      });
      const radius = page.getByRole('combobox', { name: brandingText('borderRadius', locale) });
      const spacing = page.getByRole('combobox', { name: brandingText('spacingScale', locale) });
      await expect(radius).toHaveValue('0.6');
      await expect(spacing).toHaveValue('1.08');
      await expect(radius).toHaveAccessibleDescription(brandingText('cornerHelp', locale));
      await expect(spacing).toHaveAccessibleDescription(brandingText('spacingHelp', locale));
      await radius.selectOption('1.25');
      await spacing.selectOption('1.125');
      await expect(spacing.locator('option:checked')).toHaveText(
        brandingText('spacingComfortable', locale).replace(
          '{value}',
          new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
            1.125
          )
        )
      );
      await expect(savedPreview.locator(':scope > div')).toHaveAttribute(
        'style',
        /border-radius: 1\.25rem/
      );
      await expect(savedPreview.locator('[style="padding: 1.125rem;"]')).toHaveCount(1);
      await expect(page.locator('html')).toHaveCSS('--radius', '0.6rem');
      await expect(page.locator('html')).toHaveCSS('--spacing', '0.27rem');
      await radius.selectOption('0.6');
      await spacing.selectOption('1.08');
      await expect(
        page.getByRole('button', { name: brandingText('save', locale), exact: true })
      ).toBeDisabled();
      const slogan = page.getByLabel(brandingText('slogan', locale), { exact: true });
      await expect(slogan).toHaveAccessibleDescription(brandingText('sloganHint', locale));
      const overlong = (locale === 'fa' ? 'ش' : 'a').repeat(201);
      await slogan.fill(overlong);
      await expect(slogan).toHaveValue(overlong);
      await expect(slogan).toHaveAttribute('aria-invalid', 'true');
      await expect(slogan).toHaveAccessibleDescription(brandingText('sloganTooLong', locale));
      await expect(
        page.getByRole('button', { name: brandingText('save', locale), exact: true })
      ).toBeDisabled();
      await slogan.fill(config.slogan);
      await expect(slogan).not.toHaveAttribute('aria-invalid', 'true');
      await primary.fill('#123');
      await expect(primary).toHaveAttribute('aria-invalid', 'true');
      await expect(primary).toHaveAccessibleDescription(
        `${brandingText('hexInvalid', locale)} ${brandingText('colorFormat', locale)}`
      );
      await expect(page.getByLabel(brandingText('primary', locale), { exact: true })).toHaveValue(
        config.primaryColor
      );
      await expect(savedPreview).toContainText(brandingText('previewSavedWhileInvalid', locale));
      await expect(
        savedPreview.getByText(dashboardText('home.start', locale), { exact: true })
      ).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await primary.fill('#777777');
      await expect(primary).not.toHaveAttribute('aria-invalid', 'true');
      const darkBackground = colorField('darkBackground');
      await darkBackground.fill('#ffffff');
      await expect(darkBackground).toHaveAccessibleDescription(
        `${brandingText('darkBackgroundInvalid', locale)} ${brandingText('colorFormat', locale)}`
      );
      await expect(
        page.getByRole('button', { name: brandingText('save', locale), exact: true })
      ).toBeDisabled();
      await darkBackground.fill(config.darkBackgroundColor);
      await expect(
        savedPreview.getByText(brandingText('previewSavedWhileInvalid', locale))
      ).toHaveCount(0);
      await expect(
        preview
          .getByRole('group', { name: settingsText('admin.settings.draft', locale), exact: true })
          .getByText(dashboardText('home.start', locale), { exact: true })
      ).toHaveCSS('background-color', 'rgb(119, 119, 119)');
      await scan();

      const sections = page.getByRole('button', {
        name: brandingText('sections', locale),
        exact: true,
      });
      await sections.press('Enter');
      await page
        .getByRole('menuitem', { name: brandingText('themePolicy', locale), exact: true })
        .press('Enter');
      const appearance = page.getByRole('heading', {
        name: brandingText('themePolicy', locale),
        exact: true,
      });
      await expect(appearance).toBeFocused();
      await expect(sections).toBeInViewport();
      await expect(
        page.getByRole('textbox', {
          name: brandingText('hex', locale).replace('{label}', brandingText('primary', locale)),
          exact: true,
        })
      ).toHaveValue('#777777');
      await expect(page).toHaveURL('/admin/branding/edit');

      // Preview follows the draft without changing the active application theme.
      const policy = page.getByRole('combobox', {
        name: brandingText('themePolicy', locale),
        exact: true,
      });
      await policy.focus();
      await expect(policy).toBeFocused();
      await policy.selectOption(darkMode ? 'light' : 'dark');
      await expect(policy).toHaveValue(darkMode ? 'light' : 'dark');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      await policy.selectOption('system');
      const defaultMode = page.getByRole('combobox', {
        name: brandingText('themeDefault', locale),
        exact: true,
      });
      await defaultMode.selectOption(darkMode ? 'light' : 'dark');
      await expect(
        preview
          .getByRole('group', { name: settingsText('admin.settings.draft', locale), exact: true })
          .locator(':scope > div')
      ).toHaveCSS('background-color', darkMode ? 'rgb(244, 247, 242)' : 'rgb(20, 33, 26)');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      const previewButton = page.getByRole('button', {
        name: brandingText('preview', locale),
        exact: true,
      });
      const compactPreview = await previewButton.isVisible();
      const previewDialog = page.getByRole('dialog', {
        name: brandingText('preview', locale),
        exact: true,
      });
      const draftSlogan = locale === 'fa' ? 'انتخابی روشن برای برق شما' : 'A clearer energy choice';
      await slogan.fill(draftSlogan);
      const sloganPreview = page.getByRole('button', {
        name: brandingText('previewSlogan', locale),
        exact: true,
      });
      await sloganPreview.press('Enter');
      const comparison = compactPreview ? previewDialog : preview;
      const screen = comparison.getByRole('combobox', {
        name: brandingText('previewSurface', locale),
      });
      await expect(screen).toHaveValue('signin');
      await expect(
        comparison.getByRole('group', { name: settingsText('admin.settings.current', locale) })
      ).toContainText(config.slogan);
      await expect(
        comparison.getByRole('group', { name: settingsText('admin.settings.draft', locale) })
      ).toContainText(draftSlogan);
      if (compactPreview) {
        await previewDialog
          .getByRole('button', { name: brandingText('backToEditor', locale) })
          .click();
        await expect(sloganPreview).toBeFocused();
        await expect(previewButton).toBeInViewport();
        await previewButton.press('Enter');
        await expect(previewDialog.getByRole('heading').first()).toBeFocused();
      }
      const previewMode = comparison.getByRole('combobox', {
        name: brandingText('previewMode', locale),
        exact: true,
      });
      for (const [mode, background] of [
        ['light', 'rgb(244, 247, 242)'],
        ['dark', 'rgb(20, 33, 26)'],
      ]) {
        await previewMode.selectOption(mode);
        for (const version of ['current', 'draft'] as const) {
          await expect(
            comparison
              .getByRole('group', {
                name: settingsText(`admin.settings.${version}`, locale),
                exact: true,
              })
              .locator(':scope > div')
          ).toHaveCSS('background-color', background);
        }
        await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      }
      const language = comparison.getByRole('combobox', {
        name: brandingText('previewLanguage', locale),
      });
      const previewLocale = locale === 'fa' ? 'en' : 'fa';
      await screen.selectOption('signin');
      await language.selectOption(previewLocale);
      const signIn = comparison
        .getByRole('group', { name: settingsText('admin.settings.draft', locale), exact: true })
        .locator(':scope > div');
      await expect(signIn).toHaveAttribute('lang', previewLocale);
      await expect(signIn).toHaveAttribute('dir', previewLocale === 'fa' ? 'rtl' : 'ltr');
      await expect(signIn).toContainText(authText('auth.login.title', previewLocale));
      await expect(signIn).toContainText(
        previewLocale === 'fa' ? config.appTitleFa : config.appTitle
      );
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await scan();
      await screen.selectOption('workspace');
      await expect(signIn).not.toContainText(draftSlogan);
      await language.selectOption(locale);
      await previewMode.selectOption('auto');
      await scan();
      if (compactPreview) {
        await previewDialog
          .getByRole('button', { name: brandingText('backToEditor', locale), exact: true })
          .click();
        await expect(previewDialog).toHaveCount(0);
        await expect(previewButton).toBeFocused();
        await expect(primary).toHaveValue('#777777');
        await expect(page).toHaveURL('/admin/branding/edit');
      }
      const accountMenu = page.getByRole('button', {
        name: shellText('accountMenu', locale),
        exact: true,
      });
      await clickOrTap(accountMenu);
      const theme = page.getByRole('combobox', { name: shellText('theme', locale) });
      await expect(theme).toBeEnabled();
      await theme.selectOption(darkMode ? 'light' : 'dark');
      await expect(page.locator('html')).toHaveClass(darkMode ? /^(?!.*\bdark\b)/ : /dark/);
      await page.reload();
      await clickOrTap(accountMenu);
      await expect(theme).toHaveValue(darkMode ? 'light' : 'dark');
      await expect(page.locator('html')).toHaveClass(darkMode ? /^(?!.*\bdark\b)/ : /dark/);
      await theme.selectOption('default');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      await clickOrTap(accountMenu);
      await preview.screenshot({ path: `/tmp/r03-branding-preview-${locale}-${darkMode}.png` });
      await page.screenshot({
        path: `/tmp/r03-branding-${locale}-${darkMode}.png`,
        fullPage: true,
      });
    });
  }

for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true]) {
    test(`auth and public entry points consume active branding (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) => route.fulfill({ status: 401, json: {} }));
      await page.route('**/api/public/branding/config', (route) =>
        route.fulfill({
          json: {
            appTitle: 'Public & Energy',
            appTitleFa: 'برق همگانی',
            slogan: '',
            supportEmail: 'support@example.test',
            supportPhone: '02126658042',
            supportMobile: '09002550292',
            primaryColor: '#176b5b',
            secondaryColor: '#547467',
            accentColor: '#d6a74e',
            backgroundColor: '#e0f2e9',
            darkBackgroundColor: '#000000',
            darkMode,
            logoUrl: null,
            faviconUrl: null,
            numberStyle: 'locale',
          },
        })
      );
      for (const path of ['/login', '/support']) {
        await page.goto(path);
        await expect(page).toHaveTitle(locale === 'fa' ? 'برق همگانی' : 'Public & Energy');
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
        await expect(page.locator('html')).toHaveCSS('--primary', '#176b5b');
        await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
        await expect(page.locator('body')).toHaveCSS(
          'background-color',
          darkMode ? 'rgb(0, 0, 0)' : 'rgb(224, 242, 233)'
        );
      }
    });
  }

for (const locale of ['fa', 'en'] as const) {
  test(`a stalled theme save requires a fresh preference read (${locale})`, async ({ page }) => {
    await crmShell(page, locale);
    await page.emulateMedia({ colorScheme: 'light' });
    let writes = 0;
    let reads = 0;
    let saved: 'light' | 'dark' = 'light';
    let release!: () => void;
    const stalled = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/user/settings/theme', async (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({ json: { mode: saved } });
      }
      writes++;
      const { mode } = route.request().postDataJSON() as { mode: typeof saved };
      saved = mode;
      await stalled;
      await route.fulfill({ json: { mode } }).catch(() => {});
    });
    await page.goto('/app');
    await page.getByRole('button', { name: shellText('accountMenu', locale), exact: true }).click();
    const theme = page.getByRole('combobox', { name: shellText('theme', locale) });
    await expect(theme).toHaveValue('light');
    await expect(theme).toBeEnabled();
    await page.clock.install();
    try {
      await theme.selectOption('dark');
      await expect.poll(() => writes).toBe(1);
      await page.clock.fastForward(15_001);
      await expect(
        page.getByText(shellText('changeUnconfirmed', locale), { exact: true })
      ).toBeVisible();
      await expect(theme).toHaveValue('light');
      await expect(theme).toBeDisabled();
      const readsBeforeCheck = reads;
      await page
        .getByRole('button', { name: shellText('checkTheme', locale), exact: true })
        .click();
      await expect.poll(() => reads).toBeGreaterThan(readsBeforeCheck);
      await expect(theme).toHaveValue('dark');
      await expect(theme).toBeEnabled();
      await expect(page.locator('html')).toHaveClass(/dark/);
      expect(writes).toBe(1);
    } finally {
      release();
    }
    await expect(page.getByText(shellText('themeSaved', locale), { exact: true })).toHaveCount(0);
  });

  test(`published admin policy controls the account UI without writing user preferences (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    let themeRequests = 0;
    await page.route('**/api/user/settings/theme', async (route) => {
      themeRequests++;
      await route.fulfill({ json: { mode: 'light' } });
    });
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Managed theme',
          appTitleFa: 'نمایش مدیریت‌شده',
          supportEmail: 'support@example.test',
          supportPhone: '02126658042',
          supportMobile: '09002550292',
          slogan: '',
          primaryColor: '#176b5b',
          secondaryColor: '#547467',
          accentColor: '#d6a74e',
          backgroundColor: '#f6f7f4',
          darkBackgroundColor: '#15201c',
          darkMode: true,
          themeMode: 'dark',
          logoUrl: null,
          faviconUrl: null,
        },
      })
    );
    await page.goto('/app');
    await page.getByRole('button', { name: shellText('accountMenu', locale), exact: true }).click();
    const theme = page.getByRole('combobox', { name: shellText('theme', locale) });
    await expect(theme).toHaveCount(0);
    await expect(page.getByText(shellText('themeManaged', locale), { exact: true })).toHaveCount(0);
    await expect(page.locator('html')).toHaveClass(/dark/);
    expect(themeRequests).toBe(0);
  });
}

for (const scenario of [
  { name: 'admin light', policy: 'light', preference: 'dark', device: 'dark', expected: false },
  { name: 'admin dark', policy: 'dark', preference: 'light', device: 'light', expected: true },
  { name: 'saved light', policy: 'system', preference: 'light', device: 'dark', expected: false },
  { name: 'saved dark', policy: 'system', preference: 'dark', device: 'light', expected: true },
  { name: 'device dark', policy: 'system', preference: 'system', device: 'dark', expected: true },
  {
    name: 'published default dark',
    policy: 'system',
    preference: 'system',
    themeDefault: 'dark',
    device: 'light',
    expected: true,
  },
  {
    name: 'saved light over a dark default',
    policy: 'system',
    preference: 'light',
    themeDefault: 'dark',
    device: 'dark',
    expected: false,
  },
  {
    name: 'invalid storage',
    policy: 'invalid',
    preference: 'invalid',
    device: 'light',
    expected: false,
  },
  {
    name: 'unavailable storage',
    policy: 'system',
    preference: 'system',
    device: 'dark',
    expected: true,
    unavailable: true,
  },
] as const) {
  test(`applies ${scenario.name} before React loads under the existing CSP`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scenario.device });
    await page.addInitScript(
      ({ policy, preference, themeDefault, unavailable }) => {
        if (unavailable)
          Object.defineProperty(window, 'localStorage', {
            get() {
              throw new Error('Unavailable');
            },
          });
        else {
          localStorage.setItem('barghsa.theme-policy.v1', policy);
          localStorage.setItem('barghsa.theme.v1', preference);
          if (themeDefault) localStorage.setItem('barghsa.theme-default.v1', themeDefault);
        }
      },
      {
        ...scenario,
        themeDefault: 'themeDefault' in scenario ? scenario.themeDefault : null,
        unavailable: 'unavailable' in scenario,
      }
    );
    await page.route('**/auth/assets/*.js', (route) => route.abort());
    const response = await page.goto('/login');
    await expect(page.locator('script[type="module"][src^="/auth/assets/"]')).toHaveCount(1);
    const bootstrap = page.locator('head script:not([src])');
    await expect(bootstrap).toHaveCount(1);
    const nonce = await bootstrap.evaluate((node) => (node as HTMLScriptElement).nonce);
    expect(nonce).toBeTruthy();
    expect(response!.headers()['content-security-policy-report-only']).toContain(
      `'nonce-${nonce}'`
    );
    expect(
      response!.headers()['content-security-policy-report-only'].match(/script-src [^;]*/)?.[0]
    ).not.toContain("'unsafe-inline'");
    expect(await page.locator('#root').textContent()).toBe('');
    await expect(page.locator('html')).toHaveClass(scenario.expected ? /dark/ : /^(?!.*\bdark\b)/);
    // The production stylesheet resolves the complete scales before any provider runs.
    const missing = await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const names = [
        'neutral',
        'primary',
        'secondary',
        'success',
        'warning',
        'danger',
        'info',
      ].flatMap((family) =>
        [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map(
          (step) => `--palette-${family}-${step}`
        )
      );
      names.push(
        '--shadow-xl',
        '--shadow-2xl',
        '--font-size-4xl',
        '--font-mono',
        '--ease-in',
        '--spacing-16'
      );
      return names.filter((name) => !css.getPropertyValue(name).trim());
    });
    expect(missing).toEqual([]);
  });
}
