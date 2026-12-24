import { discardStaffDraft } from './staff-draft-navigation';
import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import { profileCorrectionText } from '@barghsa/i18n/profile-correction';
import { selectAddressLocation } from './address-location-fixture';
import { createRequire } from 'node:module';
import { approveRiskConfirmation } from './confirmation-fixture';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { addressesText } from '@barghsa/i18n/addresses';
import { pasteOverlongStreet, streetCount } from './street-address-fixture';
import { verifyClippedContrast } from './clipped-contrast';
import { securitySettingsText } from '@barghsa/i18n/security-settings-forms';
import { DEFAULT_VERIFICATION_POLICY } from '@barghsa/shared/verification';
import { brandingText } from '@barghsa/i18n/branding';
import { t as settingsText } from '@barghsa/i18n/admin-ui';
import { verificationConfigText } from '@barghsa/i18n/verification-config';
import { tPreferenceSettingsForms } from '@barghsa/i18n/preference-settings-forms';
import { publishedBrand } from '../src/test/branding-settings-fixtures';
import { notificationTemplate } from '../src/test/content-catalogue-fixtures';
import { fullNavigation } from './navigation-fixture';
import { settingsProfileFixture, settingsProfileId } from './settings-profile-fixture';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { t } from '@barghsa/i18n/app';
import { emailProviderEntryText } from '@barghsa/i18n/email-provider-entry';
import { notificationFormText } from '@barghsa/i18n/notification-forms';
import { crmShell } from './crm-shell-fixture';
import { dismissMessages } from './dismiss-messages';
import { cookieResponse } from './cookie-response';
import { formatBrowserDate } from './browser-date';
import { mockOppositeNumerals } from './number-preference-fixture';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';

const requireForTest = createRequire(import.meta.url);
const requireAxe = createRequire(requireForTest.resolve('@axe-core/playwright'));
const { source: axeSource } = requireAxe('axe-core') as { source: string };
// Axe can mistake Persian text for icon ligatures. Include every marked text label
// in this scoped scan and keep its normal contrast calculation and thresholds.
// https://github.com/dequelabs/axe-core/issues/5507
const persianNavigationAxeSource = `${axeSource}
window.axe.configure({
  rules: [{ id: 'color-contrast', matches: (node) => node.hasAttribute('data-contrast-visible') }]
});
`;

for (const locale of ['en', 'fa']) {
  test(`ordering address save freezes its draft and rejects malformed success (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    const provinceId = '22222222-2222-4222-8222-222222222222';
    const cityId = '33333333-3333-4333-8333-333333333333';
    const addressId = '44444444-4444-4444-8444-444444444444';
    const updatedAt = '2026-10-02T10:00:00.000Z';
    const savedAddress = {
      id: addressId,
      profileId: orderAddressProfile,
      provinceId,
      cityId,
      fullAddress: 'Saved delivery address',
      postalCode: '1234567890',
      mainAddress: true,
      createdAt: updatedAt,
      updatedAt,
    };
    let saved = false;
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({
        json: [{ id: provinceId, nameFa: 'استان', nameEn: 'Province' }],
      })
    );
    await page.route(`**/api/geography/provinces/${provinceId}/cities`, (route) =>
      route.fulfill({
        json: [{ id: cityId, provinceId, nameFa: 'شهر', nameEn: 'City' }],
      })
    );
    const writes: unknown[] = [];
    let release!: () => void;
    const pending = new Promise<void>((done) => {
      release = done;
    });
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, async (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: { addresses: saved ? [savedAddress] : [] } });
      const input = route.request().postDataJSON();
      writes.push(input);
      if (writes.length === 1) {
        await pending;
        return route.fulfill({ status: 503, json: {} });
      }
      saved = writes.length === 4;
      return route.fulfill({
        status: 201,
        json: {
          ...savedAddress,
          id: writes.length === 3 ? '' : addressId,
          profileId: writes.length === 2 ? 'another-profile' : orderAddressProfile,
          mainAddress: true,
        },
      });
    });
    await page.goto('/electricity/order?step=4');
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
        exact: true,
      })
      .click();
    const province = page.locator('#addresses-field-1');
    const city = page.locator('#addresses-field-2');
    const address = page.locator('#addresses-field-3');
    const postal = page.locator('#addresses-field-4');
    const cancel = page.getByRole('button', {
      name: locale === 'fa' ? 'انصراف' : 'Cancel',
      exact: true,
    });
    const save = page.getByRole('button', {
      name: addressWorkspaceText('saveAndReturn', locale),
      exact: true,
    });
    const message = t('settings.addresses.validation.fullAddress', locale);
    const postalMessage = t('settings.addresses.validation.postalCode', locale);
    await save.click();
    await expect(province).toBeFocused();
    await expect(province).toHaveAttribute('aria-invalid', 'true');
    await expect(province).toHaveAccessibleDescription(
      t('settings.addresses.validation.province', locale)
    );
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    await expect(address).toHaveAccessibleDescription(
      `${addressesText('streetExample', locale)} ${streetCount(0, locale)} ${message}`
    );
    await expect(postal).toHaveAttribute('aria-invalid', 'true');
    await expect(postal).toHaveAccessibleDescription(
      `${tSettingsForms('postalCodeHelp', locale)} ${postalMessage}`
    );
    await expect(city).toBeDisabled();
    await expect(city).not.toHaveAttribute('aria-invalid', 'true');
    expect(writes).toHaveLength(0);
    await selectAddressLocation(page, province, locale === 'fa' ? 'استان' : 'Province');
    await expect(city).toBeEnabled();
    await save.click();
    await expect(city).toBeFocused();
    await expect(city).toHaveAccessibleDescription(t('settings.addresses.validation.city', locale));
    expect(writes).toHaveLength(0);
    await selectAddressLocation(page, city, locale === 'fa' ? 'شهر' : 'City');
    await postal.fill('1234567890');
    await pasteOverlongStreet(page, address);
    await save.click();
    await expect(address).toBeFocused();
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    await expect(address).toHaveAccessibleDescription(
      `${addressesText('streetExample', locale)} ${streetCount(501, locale)} ${message}`
    );
    expect(writes).toHaveLength(0);
    await address.fill('Saved delivery address');
    for (const field of [province, city, address, postal]) {
      await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    }
    for (const field of [province, city])
      await expect(field).not.toHaveAttribute('aria-describedby');
    await expect(address).toHaveAccessibleDescription(
      `${addressesText('streetExample', locale)} ${streetCount(22, locale)}`
    );
    await expect(address).toHaveAttribute('dir', 'auto');
    await expect(postal).toHaveAccessibleDescription(tSettingsForms('postalCodeHelp', locale));
    try {
      await save.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect.poll(() => writes.length).toBe(1);
      for (const control of [province, city, address, postal, cancel])
        await expect(control).toBeDisabled();
    } finally {
      release();
    }
    const retry = page.getByRole('button', {
      name: tSettingsForms('retryOriginal', locale),
      exact: true,
    });
    await expect(save).toBeDisabled();
    for (let attempt = 0; attempt < 2; attempt++) {
      await retry.click();
      await expect.poll(() => writes.length).toBe(attempt + 2);
      await expect(retry).toBeEnabled();
      await expect(address).toHaveValue('Saved delivery address');
      await expect(page.getByRole('radio', { name: /Saved delivery address/ })).toHaveCount(0);
      await expect(
        page.getByText(locale === 'fa' ? 'آدرس با موفقیت اضافه شد' : 'Address added successfully', {
          exact: true,
        })
      ).toHaveCount(0);
    }
    await retry.click();
    await expect(page.getByRole('radio', { name: /Saved delivery address/ })).toBeChecked();
    expect(writes).toEqual(
      Array(4).fill({
        provinceId,
        cityId,
        idempotencyKey: (writes[0] as { idempotencyKey: string }).idempotencyKey,
        fullAddress: 'Saved delivery address',
        postalCode: '1234567890',
      })
    );
    expect(writes[0]).toHaveProperty('idempotencyKey', expect.stringMatching(/^[a-f0-9-]{36}$/));
    await expect(address).toHaveCount(0);
  });
}

async function tosShell(page: Page, locale = 'en') {
  await crmShell(page, locale as 'en' | 'fa');
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ status: 404, json: {} })
  );
}
async function profileSettingsShell(
  page: Page,
  locale = 'en',
  profileType: 'INDIVIDUAL' | 'LEGAL' = 'INDIVIDUAL'
) {
  await shell(page, locale, settingsProfileId, profileType);
}

async function shell(
  page: Page,
  locale = 'en',
  profileId = 'profile-one',
  profileType: 'INDIVIDUAL' | 'LEGAL' = 'LEGAL'
) {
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
        userId: 'viewer',
        isStaff: false,
        requiresTosAcceptance: false,
        navigation: { ...fullNavigation('customer', profileType), profileId },
      },
    })
  );
  await page.route('**/api/invitations/pending', (route) =>
    route.fulfill({ json: { invitations: [] } })
  );
  await page.route('**/api/admin/config/otp', (route) =>
    route.fulfill({ json: { ttlSeconds: 300, version: 0 } })
  );
  await page.route('**/api/auth/trusted-devices', (route) => route.fulfill({ json: [] }));
  let draft = { version: 0, data: {} as Record<string, string> };
  await page.route('**/api/onboarding/draft/*', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: draft });
    const input = route.request().postDataJSON() as {
      expectedVersion: number;
      data: Record<string, string>;
    };
    if (input.expectedVersion !== draft.version) return route.fulfill({ status: 409, json: {} });
    draft = { version: draft.version + 1, data: input.data };
    return route.fulfill({ json: draft });
  });
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          settingsProfileFixture({
            id: profileId,
            profileType,
            status: 'ACTIVE',
            title: 'Profile',
          }),
        ],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
}

const orderAddressProfile = '11111111-1111-4111-8111-111111111111';

async function orderAddressShell(page: Page, locale: string) {
  await shell(page, locale, orderAddressProfile);
  await page.route(`**/api/profiles/${orderAddressProfile}/addresses/access`, (route) =>
    route.fulfill({ json: { profileId: orderAddressProfile, canEdit: true } })
  );
  await page.route('**/api/profiles/verification-status', (route) =>
    route.fulfill({
      json: {
        activeProfileId: orderAddressProfile,
        profileStatus: 'ACTIVE',
        verificationRequired: false,
        isVerified: false,
      },
    })
  );
  await page.route('**/api/products/electricity', (route) =>
    route.fulfill({
      json: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          systemKey: 'thermal',
          title: { en: 'Thermal electricity', fa: 'برق حرارتی' },
          status: 'active',
          price: '100000',
          simpleOrderable: true,
          limits: { minKwh: '1', maxKwh: '10000' },
        },
      ],
    })
  );
  await page.route('**/api/electricity/drafts/simple/guarded?*', (route) => {
    expect(route.request().method()).toBe('GET');
    expect(new URL(route.request().url()).searchParams.get('profileId')).toBe(orderAddressProfile);
    return route.fulfill({
      json: {
        currentStep: 4,
        data: { period: 'next_week', totalKwh: '100', addressId: '' },
        revision: null,
      },
    });
  });
}

for (const locale of ['en', 'fa']) {
  test(`address creation route supports direct reload and keyboard navigation (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale, settingsProfileId);
    await page.route(`**/api/profiles/${settingsProfileId}/addresses`, (route) =>
      route.fulfill({ json: { addresses: [] } })
    );
    await page.route(`**/api/profiles/${settingsProfileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId: settingsProfileId, canEdit: true } })
    );
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.goto('/settings/addresses');
    const add = page.getByRole('link', { name: t('settings.addresses.add', locale), exact: true });
    await expect(add).toBeVisible();
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/settings/addresses/new');
    const owner = page.locator('[data-slot=settings-address-form]');
    await expect(owner.getByRole('combobox')).toHaveCount(2);
    await page.reload();
    await expect(owner).toBeVisible();
    for (const control of await owner
      .locator(':is(select, textarea, input):not([aria-hidden="true"]):not([type="hidden"])')
      .all())
      await expect(control).toHaveAccessibleName(/.+/);
    await owner.getByRole('button', { name: t('settings.addresses.form.cancel', locale) }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/settings/addresses');
    await expect(add).toBeVisible();
  });
}

test('TOS detail has a named heading and keyboard access from history', async ({ page }) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
  );
  const version = {
    id: 'version-one',
    versionId: 'v1',
    contentFa: 'شرایط',
    contentEn: 'Terms',
    changeType: 'minor',
    status: 'published',
    isActive: true,
    publishedAt: '2026-09-01T00:00:00Z',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
    createdBy: null,
  };
  await page.route('**/api/admin/tos/versions', (route) => route.fulfill({ json: [version] }));
  await page.route('**/api/admin/tos/versions/version-one', (route) =>
    route.fulfill({ json: version })
  );
  await page.goto('/admin/tos');
  const main = page.getByRole('main');
  const view = main.getByRole('link', { name: 'v1', exact: true });
  await view.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/admin/tos/versions/version-one');
  await expect(main.getByRole('heading', { name: 'Terms version v1', exact: true })).toBeFocused();
  await expect(main).toContainText(
    await formatBrowserDate(
      page,
      'en',
      { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' },
      version.publishedAt
    )
  );
  await main.getByRole('button', { name: 'English', exact: true }).click();
  await expect(main.getByText('Terms', { exact: true })).toBeVisible();
  await main.getByRole('link', { name: 'Terms version history', exact: true }).press('Enter');
  await expect(page).toHaveURL('/admin/tos');
  await expect(view).toBeVisible();
});

test('branding controls have distinct labels and color IDs', async ({ page }) => {
  await crmShell(page);
  const brand = {
    ...publishedBrand,
    config: {
      ...publishedBrand.config,
      appTitle: 'Barghsa',
      faviconUrl: `/api/public/branding/assets/${publishedBrand.id}/${'f'.repeat(64)}`,
    },
  };
  await page.route('**/api/admin/branding/config', (route) => route.fulfill({ json: brand }));
  await page.route('**/api/admin/branding/configs', (route) => route.fulfill({ json: [brand] }));
  await page.goto('/admin/branding');
  await expect(page.getByRole('main').getByRole('form')).toHaveCount(0);
  await page
    .getByRole('button', { name: settingsText('admin.settings.edit', 'en'), exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: brandingText('appTitle', 'en'), exact: true })
  ).toHaveValue('Barghsa');
  await expect(
    page.getByRole('textbox', { name: brandingText('appTitleFa', 'en'), exact: true })
  ).toHaveValue(brand.config.appTitleFa);
  for (const control of await page.locator('main input:visible').all()) {
    await expect(control).toHaveAccessibleName(/.+/);
  }
  const ids = await page
    .locator('input[type=color]')
    .evaluateAll((nodes) => nodes.map((node) => node.id));
  expect(ids).toHaveLength(8);
  expect(ids.every((id) => id.length > 0)).toBe(true);
  expect(new Set(ids).size).toBe(8);
  const theme = page.getByRole('combobox', { name: brandingText('themePolicy', 'en') });
  await expect(theme).toBeEnabled();
  for (const key of ['upload', 'uploadDarkLogo', 'uploadFavicon'] as const) {
    const picker = page.getByRole('button', { name: brandingText(key, 'en'), exact: true });
    await expect(picker).toHaveAccessibleDescription(/PNG.*2MB/);
    const chooser = page.waitForEvent('filechooser');
    await picker.press('Enter');
    const input = (await chooser).element();
    expect(await input.getAttribute('accept')).toBe('image/png,image/jpeg,image/webp');
  }
  await expect(page.getByLabel(brandingText('favicon', 'en'), { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Remove · Browser icon', exact: true }).press('Enter');
  await expect(
    page.getByRole('button', { name: brandingText('uploadFavicon', 'en'), exact: true })
  ).toBeFocused();
  await expect(theme).toHaveValue('light');
  const numberStyle = page.getByRole('combobox', { name: brandingText('numberStyle', 'en') });
  await numberStyle.press('Shift+Tab');
  await expect(theme).toBeFocused();
  await theme.selectOption('dark');
  await expect(theme).toHaveValue('dark');
});

for (const locale of ['en', 'fa']) {
  test(`province changes clear the selected city and ignore late results (${locale})`, async ({
    page,
  }) => {
    const provinceOne = '01900000-0000-7000-8000-000000000011';
    const provinceTwo = '01900000-0000-7000-8000-000000000012';
    const cityOne = '01900000-0000-7000-8000-000000000013';
    const cityTwo = '01900000-0000-7000-8000-000000000014';
    await shell(page, locale, settingsProfileId);
    await page.route(`**/api/profiles/${settingsProfileId}/addresses`, (route) =>
      route.fulfill({
        json: {
          addresses: settingsProfileFixture({
            id: settingsProfileId,
            addresses: [
              {
                id: '01900000-0000-7000-8000-000000000015',
                provinceId: provinceOne,
                cityId: cityOne,
                fullAddress: 'Stored street',
                provinceNameFa: 'استان ذخیره‌شده',
                provinceNameEn: 'Saved Province',
                cityNameFa: 'شهر ذخیره‌شده',
                cityNameEn: 'Saved City',
                postalCode: '1234567890',
                mainAddress: true,
              },
            ],
          }).addresses,
        },
      })
    );
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({
        json: [
          { id: provinceOne, nameFa: 'یک', nameEn: 'One' },
          { id: provinceTwo, nameFa: 'دو', nameEn: 'Two' },
        ],
      })
    );
    await page.route(`**/api/profiles/${settingsProfileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId: settingsProfileId, canEdit: true } })
    );
    let fail = false;
    await page.route(`**/api/geography/provinces/${provinceOne}/cities`, (route) =>
      route.fulfill(
        fail
          ? { status: 503, json: {} }
          : {
              json: [
                {
                  id: cityOne,
                  provinceId: provinceOne,
                  nameFa: 'شهر یک',
                  nameEn: 'City One',
                },
              ],
            }
      )
    );
    let delayed: import('@playwright/test').Route | undefined;
    await page.route(`**/api/geography/provinces/${provinceTwo}/cities`, (route) => {
      delayed = route;
    });
    await page.goto('/settings/addresses');
    await expect(
      page.getByText(
        locale === 'fa' ? 'استان ذخیره‌شده، شهر ذخیره‌شده' : 'Saved Province, Saved City'
      )
    ).toBeVisible();
    await page
      .getByRole('link', { name: locale === 'fa' ? 'افزودن آدرس' : 'Add Address', exact: true })
      .click();
    const dialog = page.locator('[data-slot=settings-address-form]');
    const province = dialog.locator('#addresses-field-1');
    const city = dialog.locator('#addresses-field-2');
    const provinceName = locale === 'fa' ? 'یک' : 'One';
    const cityName = locale === 'fa' ? 'شهر یک' : 'City One';
    await selectAddressLocation(page, province, provinceName);
    await expect(city).toBeEnabled();
    await selectAddressLocation(page, city, cityName);
    await dialog.evaluate((form) =>
      form.addEventListener('submit', () => form.setAttribute('data-location-submitted', 'true'))
    );
    await province.click();
    await province.fill('');
    await province.fill('No matching province');
    await expect(province).toHaveAttribute('aria-expanded', 'true');
    await province.press('Enter');
    await expect(dialog).not.toHaveAttribute('data-location-submitted', 'true');
    await province.press('Escape');
    await expect(province).toHaveValue(provinceName);
    await expect(city).toHaveValue(cityName);
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'پاک کردن شهر' : 'Clear city', exact: true })
      .click();
    await expect(city).toHaveValue('');
    await expect(city).toBeFocused();
    await expect(province).toHaveValue(provinceName);
    await selectAddressLocation(page, city, cityName);
    await selectAddressLocation(page, province, locale === 'fa' ? 'دو' : 'Two');
    await expect(city).toHaveValue('');
    await expect(city).toBeDisabled();
    await expect.poll(() => !!delayed).toBe(true);
    fail = true;
    await selectAddressLocation(page, province, provinceName);
    await expect(
      dialog.getByRole('alert').filter({
        hasText: locale === 'fa' ? 'بارگذاری شهرها با خطا مواجه شد' : 'Failed to load cities',
      })
    ).toBeVisible();
    fail = false;
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again' })
      .click();
    await expect(city).toBeEnabled();
    await selectAddressLocation(page, city, cityName);
    // The earlier request may already have been cancelled by AbortController.
    await delayed!
      .fulfill({
        json: [{ id: cityTwo, provinceId: provinceTwo, nameFa: 'شهر دو', nameEn: 'City Two' }],
      })
      .catch(() => {});
    await expect(city).toHaveValue(cityName);
    await city.fill(locale === 'fa' ? 'City' : 'شهر');
    await expect(page.getByRole('option')).toHaveCount(1);
    await expect(page.getByRole('option', { name: cityName, exact: true })).toBeVisible();
    await city.press('Escape');
    await expect(province).toHaveValue(provinceName);
    await expect(city).toHaveValue(cityName);
  });
}

async function wizardNext(page: Page, locale = 'en', advance = true) {
  const current = page.locator('li[aria-current=step]');
  const previous = await current.textContent();
  await page
    .getByRole('button', {
      name: locale === 'fa' ? 'ذخیره و ادامه' : 'Save and continue',
      exact: true,
    })
    .click();
  if (advance) await expect(current).not.toHaveText(previous!);
}
const completeLegalDraft = {
  representativeFirstName: 'Person',
  representativeLastName: 'Owner',
  representativeNationalId: '1234567891',
  representativeProvinceId: 'province-one',
  representativeCityId: 'city-one',
  representativeFullAddress: 'Representative Street',
  representativePostalCode: '1234567890',
  representativeTitle: 'CEO',
  representativeRelationship: 'director',
  legalName: 'Company',
  nationalIdentifier: '12345678901',
  registrationNumber: '123',
  companyTypeId: 'limited-liability',
  officialProvinceId: 'province-one',
  officialCityId: 'city-one',
  officialFullAddress: 'Street',
  officialPostalCode: '1234567890',
};
async function legalGeography(page: Page) {
  await page.route('**/api/geography/provinces', (r) =>
    r.fulfill({ json: [{ id: 'province-one', nameFa: 'استان', nameEn: 'Province' }] })
  );
  await page.route('**/api/geography/provinces/*/cities', (r) =>
    r.fulfill({
      json: [{ id: 'city-one', provinceId: 'province-one', nameFa: 'شهر', nameEn: 'City' }],
    })
  );
  await page.route('**/api/geography/company-types', (r) =>
    r.fulfill({ json: [{ id: 'limited-liability', nameFa: 'شرکت', nameEn: 'Company' }] })
  );
}

for (const locale of ['en', 'fa']) {
  test(`legal onboarding requires official address and clears a city after province changes (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({
        json: [
          { id: 'province-a', nameFa: 'استان الف', nameEn: 'Province A' },
          { id: 'province-b', nameFa: 'استان ب', nameEn: 'Province B' },
        ],
      })
    );
    await page.route('**/api/geography/company-types', (route) =>
      route.fulfill({ json: [{ id: 'limited-liability', nameFa: 'شرکت', nameEn: 'Company' }] })
    );
    await page.route('**/api/geography/provinces/*/cities', (route) =>
      route.fulfill({
        json: [
          {
            id: route.request().url().includes('province-a') ? 'city-a' : 'city-b',
            provinceId: route.request().url().includes('province-a') ? 'province-a' : 'province-b',
            nameFa: route.request().url().includes('province-a') ? 'شهر الف' : 'شهر ب',
            nameEn: route.request().url().includes('province-a') ? 'City A' : 'City B',
          },
        ],
      })
    );
    const documentKey = 'uploads/document/11111111-1111-4111-8111-111111111111.pdf';
    await page.route('**/api/upload/presigned-url', (route) =>
      route.fulfill({ json: { key: documentKey, presignedUrl: '/test-legal-upload' } })
    );
    await page.route('**/test-legal-upload', (route) => route.fulfill({ status: 200 }));
    await page.route('**/api/upload/*/verify', (route) =>
      route.fulfill({ json: { status: 'confirmed' } })
    );
    await page.route('**/api/upload/*/record', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({
        purpose: 'legal_profile_document',
        profileId: 'profile-one',
      });
      return route.fulfill({ json: { status: 'recorded' } });
    });
    let submissions = 0;
    await page.route('**/api/onboarding/legal/*', (route) => {
      submissions++;
      expect(route.request().postDataJSON().draftVersion).toBeGreaterThan(0);
      expect(route.request().postDataJSON().documents).toEqual([documentKey]);
      expect(route.request().postDataJSON()).toMatchObject({
        nationalIdentifier: '12345678901',
        representativeNationalId: '1234567891',
        representativePostalCode: '1234567890',
        officialPostalCode: '1234567890',
      });
      return route.fulfill({ status: 400, json: { message: 'Test response' } });
    });
    await page.goto('/onboarding/legal/profile-one');
    await page.locator('#representativeFirstName').fill('Person');
    await page.locator('#representativeLastName').fill('Owner');
    await page.locator('#representativeNationalId').fill('۰۰۱۲');
    await expect(page.locator('#representativeNationalId')).toHaveValue('0012');
    await page
      .locator('#representativeNationalId')
      .fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۱' : '١٢٣٤٥٦٧٨٩١');
    await selectAddressLocation(
      page,
      page.locator('#representativeProvinceId'),
      locale === 'fa' ? 'استان الف' : 'Province A'
    );
    await selectAddressLocation(
      page,
      page.locator('#representativeCityId'),
      locale === 'fa' ? 'شهر الف' : 'City A'
    );
    await page.locator('#representativeFullAddress').fill('Representative Street');
    await page
      .locator('#representativePostalCode')
      .fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۰' : '١٢٣٤٥٦٧٨٩٠');
    await page.locator('#representativeTitle').fill('CEO');
    await page.locator('#representativeRelationship').fill('director');
    await wizardNext(page, locale);
    await page.locator('#legalName').fill('Company');
    await page.locator('#nationalIdentifier').fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۰۱' : '١٢٣٤٥٦٧٨٩٠١');
    await page.locator('#registrationNumber').fill('123');
    await selectAddressLocation(
      page,
      page.locator('#companyTypeId'),
      locale === 'fa' ? 'شرکت' : 'Company'
    );
    await wizardNext(page, locale);
    await wizardNext(page, locale, false);
    expect(submissions).toBe(0);
    await expect(
      page.getByText(locale === 'fa' ? 'آدرس کامل الزامی است' : 'Full address is required', {
        exact: true,
      })
    ).toBeVisible();
    await selectAddressLocation(
      page,
      page.locator('#officialProvinceId'),
      locale === 'fa' ? 'استان الف' : 'Province A'
    );
    await selectAddressLocation(
      page,
      page.locator('#officialCityId'),
      locale === 'fa' ? 'شهر الف' : 'City A'
    );
    await selectAddressLocation(
      page,
      page.locator('#officialProvinceId'),
      locale === 'fa' ? 'استان ب' : 'Province B'
    );
    await expect(page.locator('#officialCityId')).toHaveValue('');
    await page.locator('#officialCityId').click();
    await expect(
      page.getByRole('option', { name: locale === 'fa' ? 'شهر الف' : 'City A', exact: true })
    ).toHaveCount(0);
    await selectAddressLocation(
      page,
      page.locator('#officialCityId'),
      locale === 'fa' ? 'شهر ب' : 'City B'
    );
    await page.locator('#officialFullAddress').fill('Street');
    await page.locator('#officialPostalCode').fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۰' : '١٢٣٤٥٦٧٨٩٠');
    await wizardNext(page, locale);
    await page.locator('#document-upload').setInputFiles({
      name: 'registration.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7 test document'),
    });
    await expect(page.locator('ul').getByText('registration.pdf', { exact: true })).toBeVisible();
    await wizardNext(page, locale);
    expect(submissions).toBe(0);
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'ثبت پروفایل' : 'Submit profile',
        exact: true,
      })
      .click();
    await expect.poll(() => submissions).toBe(1);
    await expect(page.locator('[data-slot="alert-title"]')).toHaveText(
      locale === 'fa' ? 'خطا' : 'Error'
    );
  });
}

for (const locale of ['en', 'fa']) {
  test(`type picker opens the individual form and submits required details (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const selectedId = '11111111-1111-4111-8111-111111111111';
    await page.route('**/api/onboarding/drafts', (r) =>
      r.fulfill({ json: { drafts: [], nextAfter: null } })
    );
    await page.route('**/api/onboarding/journeys/active', (route) =>
      route.fulfill({ json: { journey: null } })
    );
    await page.route('**/api/onboarding/journeys', (route) =>
      route.fulfill({
        status: 201,
        json: {
          id: '44444444-4444-4444-8444-444444444444',
          completed: false,
          selectedProfileId: null,
          activeProfileId: selectedId,
          profiles: [
            { id: selectedId, profileType: 'INDIVIDUAL', status: 'DRAFT', isDefault: true },
          ],
        },
      })
    );
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: [{ id: 'province-one', nameFa: 'استان', nameEn: 'Province' }] })
    );
    await page.route('**/api/geography/provinces/province-one/cities', (route) =>
      route.fulfill({
        json: [{ id: 'city-one', provinceId: 'province-one', nameFa: 'شهر', nameEn: 'City' }],
      })
    );
    let sent: Record<string, unknown> | undefined;
    await page.route('**/api/onboarding/individual/*', (route) => {
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 400, json: { message: 'Test response' } });
    });
    await page.goto('/onboarding');
    await page
      .getByRole('checkbox', { name: locale === 'fa' ? 'حقیقی' : 'Individual', exact: true })
      .check();
    await page
      .getByRole('button', { name: locale === 'fa' ? 'ادامه' : 'Continue', exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/onboarding/individual/${selectedId}$`));
    await expect(page.locator('#firstName')).toHaveAccessibleName(
      locale === 'fa' ? /نام/ : /First Name/i
    );
    await page.locator('#firstName').fill('Person');
    await page.locator('#lastName').fill('Owner');
    await page.locator('#nationalId').fill('۰۰۱۲');
    await expect(page.locator('#nationalId')).toHaveValue('0012');
    await page.locator('#nationalId').fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۱' : '١٢٣٤٥٦٧٨٩١');
    await wizardNext(page, locale);
    await selectAddressLocation(
      page,
      page.locator('#provinceId'),
      locale === 'fa' ? 'استان' : 'Province'
    );
    await selectAddressLocation(page, page.locator('#cityId'), locale === 'fa' ? 'شهر' : 'City');
    await page.locator('#fullAddress').fill('Street');
    await page.locator('#postalCode').fill(locale === 'fa' ? '۱۲۳۴۵۶۷۸۹۰' : '١٢٣٤٥٦٧٨٩٠');
    await wizardNext(page, locale);
    expect(sent).toBeUndefined();
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'ثبت پروفایل' : 'Submit profile',
        exact: true,
      })
      .click();
    await expect
      .poll(() => sent)
      .toMatchObject({
        firstName: 'Person',
        lastName: 'Owner',
        nationalId: '1234567891',
        provinceId: 'province-one',
        cityId: 'city-one',
        fullAddress: 'Street',
        postalCode: '1234567890',
      });
    await expect(page.locator('[data-slot="alert-title"]')).toHaveText(
      locale === 'fa' ? 'خطا' : 'Error'
    );
  });
}

test('legal onboarding restores localized draft identifiers without dropping leading zeros', async ({
  page,
}) => {
  await shell(page, 'fa');
  let stored = {
    version: 4,
    data: {
      legalName: 'شرکت آزمایشی',
      nationalIdentifier: '۰۰۱۲۳۴۵۶۷۸۹',
      representativeNationalId: '٠٠١٢٣٤٥٦٧٨',
      representativePostalCode: '۱۲۳۴۵۶۷۸۹۰',
      officialPostalCode: '١٢٣٤٥٦٧٨٩٠',
    } as Record<string, string>,
  };
  await page.route('**/api/onboarding/draft/*', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: stored });
    const input = route.request().postDataJSON() as {
      expectedVersion: number;
      data: Record<string, string>;
    };
    expect(input.expectedVersion).toBe(stored.version);
    stored = { version: stored.version + 1, data: input.data };
    return route.fulfill({ json: stored });
  });
  await page.goto('/onboarding/legal/profile-one');
  await expect(page.locator('#nationalIdentifier')).toHaveValue('00123456789');
  await expect(page.locator('#representativeNationalId')).toHaveValue('0012345678');
  await expect(page.locator('#representativePostalCode')).toHaveValue('1234567890');
  await expect(page.locator('#officialPostalCode')).toHaveValue('1234567890');
  await expect.poll(() => stored.version).toBe(5);
  expect(stored.data).toMatchObject({
    legalName: 'شرکت آزمایشی',
    nationalIdentifier: '00123456789',
    representativeNationalId: '0012345678',
    representativePostalCode: '1234567890',
    officialPostalCode: '1234567890',
  });
  await page.reload();
  await expect(page.locator('#nationalIdentifier')).toHaveValue('00123456789');
  await expect(page.locator('#legalName')).toHaveValue('شرکت آزمایشی');
});

for (const locale of ['en', 'fa']) {
  test(`legal autosave preserves later edits, retries failures and restores saved geography (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    let stored = {
      version: 1,
      data: {
        representativeHonorific: 'Restored',
        officialProvinceId: 'province-one',
        officialCityId: 'city-one',
        representativeProvinceId: 'province-one',
        representativeCityId: 'city-one',
      } as Record<string, string>,
    };
    let delayed: import('@playwright/test').Route | undefined;
    let hold = true,
      fail = false;
    await page.route('**/api/onboarding/draft/*', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: stored });
      if (hold) {
        delayed = route;
        return;
      }
      if (fail) return route.fulfill({ status: 503, json: {} });
      const input = route.request().postDataJSON() as {
        expectedVersion: number;
        data: Record<string, string>;
      };
      expect(input.expectedVersion).toBe(stored.version);
      stored = { version: stored.version + 1, data: input.data };
      return route.fulfill({ json: stored });
    });
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: [{ id: 'province-one', nameFa: 'استان', nameEn: 'Province' }] })
    );
    await page.route('**/api/geography/provinces/*/cities', (route) =>
      route.fulfill({
        json: [{ id: 'city-one', provinceId: 'province-one', nameFa: 'شهر', nameEn: 'City' }],
      })
    );
    await page.route('**/api/geography/company-types', (route) => route.fulfill({ json: [] }));
    await page.goto('/onboarding/legal/profile-one');
    await expect(page.locator('#representativeHonorific')).toHaveValue('Restored');
    const cityName = locale === 'fa' ? 'شهر' : 'City';
    await expect(page.locator('#officialCityId')).toHaveValue(cityName);
    await expect(page.locator('#representativeCityId')).toHaveValue(cityName);
    await page.locator('#representativeHonorific').fill('First edit');
    await expect.poll(() => !!delayed).toBe(true);
    await page.locator('#representativeHonorific').fill('Latest edit');
    hold = false;
    const input = delayed!.request().postDataJSON() as { data: Record<string, string> };
    stored = { version: stored.version + 1, data: input.data };
    await delayed!.fulfill({ json: stored });
    await expect.poll(() => stored.data.representativeHonorific).toBe('Latest edit');
    await expect(
      page.getByText(locale === 'fa' ? 'پیش‌نویس ذخیره شد' : 'Draft saved', { exact: true })
    ).toBeVisible();
    fail = true;
    await page.locator('#representativeHonorific').fill('Retry edit');
    await expect(
      page.getByText(
        locale === 'fa'
          ? 'پیش‌نویس ذخیره نشده است. دوباره تلاش کنید.'
          : 'Draft is not saved. Please retry.',
        { exact: true }
      )
    ).toBeVisible();
    expect(stored.data.representativeHonorific).toBe('Latest edit');
    fail = false;
    await page
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Retry', exact: true })
      .click();
    await expect.poll(() => stored.data.representativeHonorific).toBe('Retry edit');
    expect(stored.data.officialCityId).toBe('city-one');
    expect(stored.data.representativeCityId).toBe('city-one');
    await expect(
      page.getByText(locale === 'fa' ? 'پیش‌نویس ذخیره شد' : 'Draft saved', { exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(page.locator('#representativeHonorific')).toHaveValue('Retry edit');
    await expect(page.locator('#officialCityId')).toHaveValue(cityName);
  });
}
test('legal autosave stops at a version conflict until the user reloads the saved draft', async ({
  page,
}) => {
  await shell(page);
  let writes = 0;
  await page.route('**/api/onboarding/draft/*', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: {
          version: writes ? 2 : 1,
          data: { representativeHonorific: writes ? 'Other tab' : 'Initial' },
        },
      });
    writes++;
    return route.fulfill({ status: 409, json: { error: 'CONFLICT:VERSION_CONFLICT' } });
  });
  await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/geography/company-types', (route) => route.fulfill({ json: [] }));
  await page.goto('/onboarding/legal/profile-one');
  await expect(page.locator('#representativeHonorific')).toHaveValue('Initial');
  await page.locator('#representativeHonorific').fill('Local edit');
  await expect(
    page.getByText('This draft changed or expired. Reload the saved version.', { exact: true })
  ).toBeVisible();
  await page.locator('#representativeHonorific').fill('Still local');
  await page.locator('#representativeHonorific').press('Tab');
  expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Reload saved draft', exact: true }).click();
  await expect(page.locator('#representativeHonorific')).toHaveValue('Other tab');
  expect(writes).toBe(1);
});

test('failed draft load leaves fields untouched until retry succeeds', async ({ page }) => {
  await shell(page);
  let fail = true;
  await page.route('**/api/onboarding/draft/*', (route) => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill(
      fail
        ? { status: 503, json: {} }
        : { json: { version: 2, data: { representativeHonorific: 'Recovered draft' } } }
    );
  });
  await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/geography/company-types', (route) => route.fulfill({ json: [] }));
  await page.goto('/onboarding/legal/profile-one');
  await expect(page.locator('#representativeHonorific')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reload saved draft', exact: true })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Reload saved draft', exact: true }).click();
  await expect(page.locator('#representativeHonorific')).toBeEnabled();
  await expect(page.locator('#representativeHonorific')).toHaveValue('Recovered draft');
});

test('legal document upload reports record failures and keeps successful files across reload', async ({
  page,
}) => {
  await shell(page);
  let stored = { version: 0, data: { ...completeLegalDraft } as Record<string, string> };
  await page.route('**/api/onboarding/draft/*', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: stored });
    const input = route.request().postDataJSON();
    stored = { version: stored.version + 1, data: input.data };
    return route.fulfill({ json: stored });
  });
  await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/geography/company-types', (route) => route.fulfill({ json: [] }));
  const key = 'uploads/document/11111111-1111-4111-8111-111111111111.pdf';
  const goodKey = 'uploads/document/22222222-2222-4222-8222-222222222222.pdf';
  const reserved: string[] = [];
  const recorded: string[] = [];
  await page.route('**/api/upload/presigned-url', (route) => {
    const { fileName } = route.request().postDataJSON();
    reserved.push(fileName);
    return route.fulfill({
      json: {
        key: fileName === 'gazette.pdf' ? key : goodKey,
        presignedUrl: '/test-document-put',
      },
    });
  });
  await page.route('**/test-document-put', (route) => route.fulfill({ status: 200 }));
  await page.route('**/api/upload/*/verify', (route) =>
    route.fulfill({ json: { status: 'confirmed' } })
  );
  let fail = true;
  await page.route('**/api/upload/*/record', (route) => {
    const { fileName } = route.request().postDataJSON();
    recorded.push(decodeURIComponent(new URL(route.request().url()).pathname));
    return route.fulfill(
      fail && fileName === 'gazette.pdf'
        ? { status: 503, json: {} }
        : { json: { status: 'recorded' } }
    );
  });
  await legalGeography(page);
  await page.goto('/onboarding/legal/profile-one');
  for (let step = 0; step < 3; step++) await wizardNext(page);
  await expect(page.locator('#document-upload')).toBeEnabled();
  const group = page.getByRole('group', { name: 'Document Upload', exact: true });
  const browse = group.getByRole('button', { name: 'Choose files', exact: true });
  await expect(browse).toHaveAccessibleDescription(/Attach up to 5 files.*PDF up to 10 MB/);
  const file = {
    name: 'gazette.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7 test document'),
  };
  await page
    .locator('#document-upload')
    .setInputFiles(
      Array.from({ length: 6 }, (_, index) => ({ ...file, name: `extra-${index}.pdf` }))
    );
  await expect(group.getByRole('alert')).toHaveText(/You can attach up to 5 files/);
  expect(reserved).toEqual([]);
  const chooser = page.waitForEvent('filechooser');
  await browse.press('Enter');
  await (
    await chooser
  ).setFiles([
    file,
    { ...file, name: 'registration.pdf' },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') },
  ]);
  await expect(browse).toHaveAccessibleDescription(/notes\.txt.*Choose a PDF/);
  await expect(
    group.getByRole('alert').filter({ hasText: 'Some files could not be attached' })
  ).toBeVisible();
  await expect(
    group.getByRole('button', { name: 'Dismiss gazette.pdf', exact: true })
  ).toBeVisible();
  await expect(group.getByRole('button', { name: 'Remove gazette.pdf', exact: true })).toHaveCount(
    0
  );
  await expect(
    group.getByRole('button', { name: 'Remove registration.pdf', exact: true })
  ).toBeVisible();
  await expect.poll(() => stored.data.documentKeys).toContain('registration.pdf');
  expect(stored.data.documentKeys).not.toContain('gazette.pdf');
  fail = false;
  await group.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
  await expect(
    group.getByRole('button', { name: 'Remove gazette.pdf', exact: true })
  ).toBeVisible();
  expect(reserved).toEqual(['gazette.pdf', 'registration.pdf']);
  expect(recorded).toEqual([
    `/api/upload/${key}/record`,
    `/api/upload/${goodKey}/record`,
    `/api/upload/${key}/record`,
  ]);
  await expect.poll(() => stored.data.documentKeys).toContain('gazette.pdf');
  await expect(page.getByText('Draft saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(group).toBeVisible();
  await expect(
    group.getByRole('button', { name: 'Remove gazette.pdf', exact: true })
  ).toBeVisible();
  await group.getByRole('button', { name: 'Remove gazette.pdf', exact: true }).click();
  await group.getByRole('button', { name: 'Remove registration.pdf', exact: true }).click();
  await expect.poll(() => stored.data.documentKeys).toBe('[]');
});

test('legal profile settings show attachment names and refresh expiring download links', async ({
  page,
}) => {
  await profileSettingsShell(page, 'en', 'LEGAL');
  await page.route('**/api/profiles/01900000-0000-7000-8000-000000000001', (route) =>
    route.fulfill({
      json: settingsProfileFixture({
        id: '01900000-0000-7000-8000-000000000001',
        profileType: 'LEGAL',
        status: 'ACTIVE',
        title: 'Company',
        isDefault: true,
        firstName: null,
        lastName: null,
        nationalId: null,
        addresses: [],
        legalInfo: {
          legalName: 'Company',
          nationalIdentifier: '12345678901',
          registrationNumber: '123',
        },
      }),
    })
  );
  let reads = 0;
  await page.route('**/api/onboarding/documents/01900000-0000-7000-8000-000000000001', (route) => {
    reads++;
    return route.fulfill({
      json: {
        documents: [
          {
            key: 'legal-profile-documents/test/hash',
            name: 'registration.pdf',
            url: `https://storage.example.test/document?version=${reads}`,
          },
        ],
      },
    });
  });
  await page.goto('/settings/profile/edit');
  const link = page.getByRole('link', { name: 'registration.pdf', exact: true });
  await expect(link).toHaveAttribute('href', 'https://storage.example.test/document?version=1');
  await page.getByRole('button', { name: 'Refresh download links', exact: true }).click();
  await expect(link).toHaveAttribute('href', 'https://storage.example.test/document?version=2');
});

for (const locale of ['en', 'fa']) {
  test(`completion waits for the selected profile and permits retry after failure (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    let fail = true;
    const requested: string[] = [];
    await page.route('**/api/onboarding/complete/*', (route) => {
      requested.push(route.request().url());
      return route.fulfill(
        fail
          ? { status: 503, json: {} }
          : {
              json: {
                id: 'profile-one',
                profileType: 'LEGAL',
                title: 'Completed company',
                isDefault: true,
                status: 'PENDING_VERIFICATION',
              },
            }
      );
    });
    await page.goto('/onboarding/complete?profileId=profile-one');
    await expect(
      page.getByRole('heading', {
        name: locale === 'fa' ? 'تکمیل پروفایل انجام نشد' : 'Profile completion failed',
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByRole('button', {
        name: locale === 'fa' ? 'رفتن به خانه' : 'Go to Home',
        exact: true,
      })
    ).toHaveCount(0);
    fail = false;
    await page
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Retry', exact: true })
      .click();
    await expect(
      page.getByRole('heading', {
        name: locale === 'fa' ? 'آماده شروع!' : 'Ready to go!',
        exact: true,
      })
    ).toBeVisible();
    expect(requested).toHaveLength(2);
    expect(requested.every((url) => url.endsWith('/api/onboarding/complete/profile-one'))).toBe(
      true
    );
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'رفتن به خانه' : 'Go to Home',
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/app$/);
    expect(requested).toHaveLength(2);
  });
}
test('completion does not guess a profile and rejects mismatched success responses', async ({
  page,
}) => {
  await shell(page);
  let requests = 0;
  await page.route('**/api/onboarding/complete/*', (route) => {
    requests++;
    return route.fulfill({ json: { id: 'different-profile', status: 'ACTIVE' } });
  });
  await page.goto('/onboarding/complete');
  await expect(
    page.getByText('No profile was selected for completion. Return to profile setup.', {
      exact: true,
    })
  ).toBeVisible();
  expect(requests).toBe(0);
  await page.goto('/onboarding/complete?profileId=profile-one');
  await expect(
    page.getByRole('heading', { name: 'Profile completion failed', exact: true })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go to Home', exact: true })).toHaveCount(0);
  expect(requests).toBe(1);
});

for (const locale of ['en', 'fa']) {
  test(`profile settings save changed fields and reset dependent cities (${locale})`, async ({
    page,
  }) => {
    await profileSettingsShell(page, locale);
    const bodies: Record<string, unknown>[] = [];
    let detail = {
      id: '01900000-0000-7000-8000-000000000001',
      profileType: 'INDIVIDUAL',
      status: 'VERIFIED',
      isDefault: true,
      title: 'Profile',
      firstName: 'Original',
      lastName: 'Owner',
      nationalId: '1234567891',
      canEditIdentity: true,
      addresses: [
        {
          id: '01900000-0000-7000-8000-000000000010',
          provinceId: '01900000-0000-7000-8000-000000000020',
          cityId: '01900000-0000-7000-8000-000000000030',
          fullAddress: 'Old Street',
          postalCode: '1234567890',
          mainAddress: true,
        },
      ],
    };
    await page.route('**/api/profiles/01900000-0000-7000-8000-000000000001', async (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        bodies.push(body);
        detail = { ...detail, ...body };
        if (body.provinceId) detail.addresses = [{ ...detail.addresses[0], ...body }];
      }
      await route.fulfill({ json: settingsProfileFixture(detail) });
    });
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({
        json: [
          { id: '01900000-0000-7000-8000-000000000020', nameEn: 'Province A', nameFa: 'استان الف' },
          { id: '01900000-0000-7000-8000-000000000021', nameEn: 'Province B', nameFa: 'استان ب' },
        ],
      })
    );
    await page.route('**/api/geography/provinces/*/cities', (route) =>
      route.fulfill({
        json: [
          route.request().url().includes('01900000-0000-7000-8000-000000000020')
            ? {
                id: '01900000-0000-7000-8000-000000000030',
                provinceId: '01900000-0000-7000-8000-000000000020',
                nameEn: 'City A',
                nameFa: 'شهر الف',
              }
            : {
                id: '01900000-0000-7000-8000-000000000031',
                provinceId: '01900000-0000-7000-8000-000000000021',
                nameEn: 'City B',
                nameFa: 'شهر ب',
              },
        ],
      })
    );
    await page.goto('/settings/profile/edit');
    const firstName = page.locator('#profile-first-name');
    await expect(firstName).toBeEnabled();
    await firstName.fill('Changed');
    const save = page.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
      exact: true,
    });
    await save.click();
    await page
      .getByRole('dialog')
      .getByRole('button', {
        name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
        exact: true,
      })
      .click();
    await expect
      .poll(() => bodies)
      .toEqual([{ firstName: 'Changed', idempotencyKey: expect.any(String) }]);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(firstName).toHaveValue('Changed');
    const province = page.locator('#profile-province');
    const city = page.locator('#profile-city');
    await expect(province).toHaveValue(locale === 'fa' ? 'استان الف' : 'Province A');
    await selectAddressLocation(page, province, locale === 'fa' ? 'استان ب' : 'Province B');
    await expect(city).toHaveValue('');
    await expect(city).toBeEnabled();
    await selectAddressLocation(page, city, locale === 'fa' ? 'شهر ب' : 'City B');
    await page.locator('#profile-address').fill('New Street');
    await save.click();
    await page
      .getByRole('dialog')
      .getByRole('button', {
        name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
        exact: true,
      })
      .click();
    await expect
      .poll(() => bodies[1])
      .toEqual({
        provinceId: '01900000-0000-7000-8000-000000000021',
        cityId: '01900000-0000-7000-8000-000000000031',
        fullAddress: 'New Street',
        postalCode: '1234567890',
        idempotencyKey: expect.any(String),
      });
    await expect(page.locator('#profile-address')).toHaveValue('New Street');
    await page.reload();
    await expect(city).toHaveValue(locale === 'fa' ? 'شهر ب' : 'City B');
    await expect(page.locator('#profile-address')).toHaveValue('New Street');
    detail.canEditIdentity = false;
    await page.reload();
    await expect(page.locator('[data-slot=profile-locked-identity]')).toContainText('Changed');
    await expect(firstName).toHaveCount(0);
  });
}

for (const locale of ['en', 'fa']) {
  test(`company identity is editable until verified (${locale})`, async ({ page }) => {
    await profileSettingsShell(page, locale, 'LEGAL');
    const bodies: unknown[] = [];
    const detail = {
      id: '01900000-0000-7000-8000-000000000001',
      profileType: 'LEGAL',
      status: 'ACTIVE',
      title: 'Company',
      addresses: [],
      legalInfo: {
        legalName: 'Original Company',
        nationalIdentifier: '12345678901',
        registrationNumber: '123',
      },
    };
    await page.route('**/api/profiles/01900000-0000-7000-8000-000000000001', async (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        bodies.push(body);
        Object.assign(detail.legalInfo, body);
      }
      await route.fulfill({ json: settingsProfileFixture(detail) });
    });
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/onboarding/documents/01900000-0000-7000-8000-000000000001', (route) =>
      route.fulfill({ json: { documents: [] } })
    );
    await page.goto('/settings/profile/edit');
    const name = page.locator('#profile-legalName');
    const identifier = page.locator('#profile-nationalIdentifier');
    const correction = page.getByRole('link', {
      name: profileCorrectionText('requestIdentityCorrection', locale === 'fa' ? 'fa' : 'en'),
      exact: true,
    });
    await expect(name).toBeEnabled();
    await expect(correction).toHaveCount(0);
    await expect(name).toHaveAccessibleName(locale === 'fa' ? 'نام حقوقی' : 'Legal Name');
    await name.fill('Changed Company');
    await identifier.fill('12345678902');
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
        exact: true,
      })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', {
        name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
        exact: true,
      })
      .click();
    await expect
      .poll(() => bodies)
      .toEqual([
        {
          legalName: 'Changed Company',
          nationalIdentifier: '12345678902',
          idempotencyKey: expect.any(String),
        },
      ]);
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(name).toHaveValue('Changed Company');
    detail.status = 'VERIFIED';
    await page.reload();
    const verified = page.locator('[data-slot=profile-locked-identity]');
    await expect(verified).toContainText('Changed Company');
    await expect(verified).toContainText('12345678902');
    await expect(name).toHaveCount(0);
    await expect(identifier).toHaveCount(0);
    await expect(correction).toHaveAttribute(
      'href',
      '/tickets/new?identityCorrectionFor=' + detail.id
    );
    await page.route('**/api/tickets/options**', (route) =>
      route.fulfill({ json: { profiles: [{ id: detail.id, title: 'Company' }], records: [] } })
    );
    await correction.click();
    await expect(page).toHaveURL('/tickets/new?identityCorrectionFor=' + detail.id);
    await expect(page.locator('#ticket-profile')).toHaveValue('Company');
    await expect(page.locator('#ticket-subject')).toHaveValue(
      profileCorrectionText('identityCorrectionSubject', locale === 'fa' ? 'fa' : 'en')
    );
    expect(bodies).toHaveLength(1);
  });
}

for (const locale of ['en', 'fa']) {
  test(`notification editor and delivery window expose localized control names (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/notifications/templates*', (route) =>
      route.fulfill({ json: [] })
    );
    let writes = 0;
    let reads = 0;
    await page.route('**/api/admin/config/delivery-window', (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({ json: { timezone: 'Asia/Tehran', startHour: 9, endHour: 21 } });
      }
      writes++;
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
    });
    await page.goto('/admin/notifications/settings');
    const windowForm = page
      .locator('form')
      .filter({ has: page.locator('#delivery-window-timezone') });
    for (const id of ['delivery-window-timezone', 'delivery-window-start', 'delivery-window-end']) {
      const control = windowForm.locator(`#${id}`);
      await expect(control).toBeVisible();
      await expect(control).toHaveAccessibleName(/.+/);
    }
    await page
      .getByLabel(locale === 'fa' ? 'ساعت شروع' : 'Start time', { exact: false })
      .fill('20:00');
    await windowForm
      .getByRole('button', { name: locale === 'fa' ? 'ذخیره' : 'Save', exact: true })
      .click();
    await expect(windowForm.locator('#delivery-window-end')).toHaveAttribute(
      'aria-invalid',
      'true'
    );
    expect(writes).toBe(0);
    await page
      .getByLabel(locale === 'fa' ? 'ساعت شروع' : 'Start time', { exact: false })
      .fill('09:00');
    await windowForm
      .getByRole('button', { name: locale === 'fa' ? 'ذخیره' : 'Save', exact: true })
      .click();
    const error = page
      .getByRole('alert')
      .filter({ hasText: locale === 'fa' ? 'خطا در ذخیره' : 'Failed to save' });
    await expect(error).toBeVisible();
    await expect(windowForm.locator('#delivery-window-start')).toHaveValue('09:00');
    const copy = (key: Parameters<typeof notificationFormText>[0]) =>
      notificationFormText(key, locale === 'fa' ? 'fa' : 'en');
    const windowPanel = page.locator('section[aria-labelledby="delivery-window-title"]');
    const saveWindow = windowForm.locator('button[type=submit]');
    const reset = windowPanel.getByRole('button', { name: copy('reset'), exact: true });
    await expect(windowPanel.getByText(copy('uncertain'), { exact: true })).toBeVisible();
    await expect(saveWindow).toBeDisabled();
    await expect(reset).toBeDisabled();
    expect(writes).toBe(1);
    const readsBeforeRefresh = reads;
    await windowPanel.getByRole('button', { name: copy('refresh'), exact: true }).click();
    await expect.poll(() => reads).toBe(readsBeforeRefresh + 1);
    await expect(saveWindow).toBeDisabled();
    await reset.click();
    await expect(saveWindow).toBeEnabled();
    expect(writes).toBe(1);
    await page.goto('/admin/notifications/new');
    const editor = page
      .locator('form')
      .filter({ has: page.locator('#notification-template-eventKey') });
    for (const field of ['eventKey', 'channel', 'locale', 'subject', 'bodyTemplate']) {
      const control = editor.locator(`#notification-template-${field}`);
      await expect(control).toBeVisible();
      await expect(control).toHaveAccessibleName(/.+/);
    }
    const subject = page.locator('#notification-template-subject');
    await page.locator('label[for="notification-template-subject"]').click();
    await expect(subject).toBeFocused();
    await subject.fill('Test subject');
    await expect(subject).toHaveValue('Test subject');
    await editor.getByRole('button', { name: copy('addVariable'), exact: true }).click();
    await expect(editor.locator('[data-variable-name]')).toHaveAccessibleName(copy('variableName'));
    await expect(editor.locator('[data-variable-description]')).toHaveAccessibleName(
      copy('variableDescription')
    );
  });
}

for (const locale of ['en', 'fa']) {
  test(`session revocation dialogs contain focus and protect pending confirmation (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    await page.clock.setFixedTime(new Date('2026-09-07T00:00:00Z'));
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
    );
    const expiry = '2030-01-01T01:00:00Z';
    const time = '2026-09-01T12:00:00.000Z';
    const sessions = [true, false].map((isCurrentSession, index) => ({
      sessionId: 'session-' + index,
      deviceInfo: { userAgent: 'Windows', ip: '192.0.2.1' },
      createdAt: time,
      updatedAt: time,
      expiresAt: expiry,
      idleDeadline: time,
      isCurrentSession,
    }));
    await page.route('**/api/auth/sessions', (route) => route.fulfill({ json: sessions }));
    let finish: (() => void) | undefined;
    let writes = 0;
    await page.route('**/api/auth/sessions/revoke-all', async (route) => {
      writes++;
      expect(route.request().postDataJSON()).toEqual({ password: 'local-test-password' });
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      await route.fulfill({ status: 503, json: {} });
    });
    let finishSingle: (() => void) | undefined;
    let singleWrites = 0;
    await page.route('**/api/auth/sessions/session-1', async (route) => {
      singleWrites++;
      await new Promise<void>((resolve) => {
        finishSingle = resolve;
      });
      await route.fulfill({ status: 503, json: {} });
    });
    await page.goto('/settings/security');
    await expect(page.locator('main')).toContainText(
      await formatBrowserDate(
        page,
        locale,
        {
          timeZone: 'America/Los_Angeles',
          dateStyle: 'medium',
          timeStyle: 'short',
        },
        expiry
      )
    );
    await expect(page.locator('main')).not.toContainText('settings.security.');
    await expect(page.locator('main')).toContainText(
      locale === 'fa' ? 'آخرین فعالیت' : 'Last activity'
    );
    await expect(page.locator('main')).toContainText(
      locale === 'fa' ? 'انقضای عدم فعالیت' : 'Idle expiry'
    );
    const single = page.getByRole('button', {
      name: locale === 'fa' ? 'قطع دسترسی' : 'Revoke',
      exact: true,
    });
    await single.press('Enter');
    const singleDialog = page.getByRole('dialog', {
      name: locale === 'fa' ? 'قطع دسترسی' : 'Revoke',
      exact: true,
    });
    await expect(singleDialog).toBeVisible();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
      await expect
        .poll(() => singleDialog.evaluate((node) => node.contains(document.activeElement)))
        .toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(singleDialog).toHaveCount(0);
    await expect(single).toBeFocused();
    await single.press('Enter');
    const singleSubmit = singleDialog.getByRole('button', {
      name: locale === 'fa' ? 'قطع دسترسی' : 'Revoke',
      exact: true,
    });
    await expect(singleSubmit).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await singleSubmit.click();
    await expect.poll(() => singleWrites).toBe(1);
    await page.keyboard.press('Escape');
    await expect(singleDialog).toBeVisible();
    await expect(
      singleDialog.getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
    ).toBeDisabled();
    finishSingle!();
    await expect(singleDialog.getByRole('alert')).toHaveText(
      securitySettingsText('uncertain', locale)
    );
    await expect(singleSubmit).toHaveCount(0);
    const checkSingle = singleDialog.getByRole('button', {
      name: securitySettingsText('check', locale),
      exact: true,
    });
    await expect(checkSingle).toBeFocused();
    await singleDialog.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
    expect(singleWrites).toBe(1);
    await checkSingle.press('Enter');
    await expect(singleDialog.getByRole('alert')).toHaveText(
      securitySettingsText('stillPresent', locale)
    );
    expect(singleWrites).toBe(1);
    const restartSingle = singleDialog.getByRole('button', {
      name: securitySettingsText('restart', locale),
      exact: true,
    });
    await expect(restartSingle).toBeFocused();
    await restartSingle.press('Enter');
    expect(singleWrites).toBe(1);
    await expect(
      singleDialog.getByRole('button', {
        name: locale === 'fa' ? 'قطع دسترسی' : 'Revoke',
        exact: true,
      })
    ).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(singleDialog).toHaveCount(0);
    await expect(single).toBeFocused();

    const name = locale === 'fa' ? 'قطع دسترسی همه نشست‌های دیگر' : 'Revoke all other sessions';
    const all = page.getByRole('button', { name, exact: true });
    await all.press('Enter');
    const dialog = page.getByRole('dialog', { name, exact: true });
    await expect(dialog).toBeVisible();
    const password = dialog.getByLabel(locale === 'fa' ? 'رمز عبور' : 'Password', { exact: true });
    await password.fill('local-test-password');
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      await expect
        .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
        .toBe(true);
    }
    const allSubmit = dialog.getByRole('button', { name, exact: true });
    await expect(allSubmit).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await allSubmit.click();
    await expect.poll(() => writes).toBe(1);
    await expect(dialog).toContainText(
      locale === 'fa' ? 'در حال قطع دسترسی همه نشست‌های دیگر…' : 'Revoking all other sessions…'
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(password).toBeDisabled();
    await expect(
      dialog.getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
    ).toBeDisabled();
    finish!();
    await expect(dialog.getByRole('alert')).toHaveText(securitySettingsText('uncertain', locale));
    await expect(allSubmit).toHaveCount(0);
    await expect(password).toBeDisabled();
    await expect(password).toBeHidden();
    const checkAll = dialog.getByRole('button', {
      name: securitySettingsText('check', locale),
      exact: true,
    });
    await expect(checkAll).toBeFocused();
    await checkAll.press('Enter');
    await expect(dialog.getByRole('alert')).toHaveText(
      securitySettingsText('stillPresent', locale)
    );
    expect(writes).toBe(1);
    const restartAll = dialog.getByRole('button', {
      name: securitySettingsText('restart', locale),
      exact: true,
    });
    await expect(restartAll).toBeFocused();
    await restartAll.press('Enter');
    await expect(password).toBeEnabled();
    await expect(password).toBeFocused();
    expect(writes).toBe(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(all).toBeFocused();
    expect(writes).toBe(1);
  });
}

for (const locale of ['en', 'fa']) {
  test(`session revocation recovers through password step-up and keeps its target (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale);
    let currentCsrf = 'session-ui-csrf';
    await page.context().addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: currentCsrf }]);
    const sessions = [true, false].map((isCurrentSession, index) => ({
      sessionId: `session-${index}`,
      deviceInfo: { userAgent: 'Windows', ip: '192.0.2.1' },
      createdAt: '2026-09-01T12:00:00.000Z',
      updatedAt: '2026-09-01T12:00:00.000Z',
      expiresAt: '2030-01-01T00:00:00Z',
      idleDeadline: '2030-01-01T00:00:00Z',
      isCurrentSession,
    }));
    let sessionReads = 0;
    await page.route('**/api/auth/sessions', (route) => {
      sessionReads++;
      return route.fulfill({ json: sessions });
    });
    let allAttempts = 0;
    await page.route('**/api/auth/sessions/revoke-all', (route) => {
      allAttempts++;
      expect(route.request().postDataJSON()).toEqual({ password: 'wrong-password' });
      return route.fulfill({
        status: 422,
        json: { error: { code: 'AUTH:LOGIN:INVALID_CREDENTIALS' } },
      });
    });
    const verifications: string[] = [];
    await page.route('**/api/auth/step-up', (route) => {
      expect(route.request().headers()['x-csrf-token']).toBe(currentCsrf);
      const password = route.request().postDataJSON().password;
      verifications.push(password);
      if (password !== 'right-password')
        return route.fulfill({
          status: 422,
          json: { error: { code: 'AUTH:LOGIN:INVALID_CREDENTIALS' } },
        });
      currentCsrf = `rotated-${verifications.length}`;
      sessions[0] = {
        ...sessions[0]!,
        sessionId: currentCsrf,
        createdAt: `2026-09-0${verifications.length}T12:00:00.000Z`,
      };
      return cookieResponse(route, {
        headers: { 'set-cookie': `barghsa_csrf=${currentCsrf}; Path=/; SameSite=Strict` },
        json: {
          message: 'Step-up authentication successful.',
          stepUpVerifiedAt: sessions[0]!.createdAt,
        },
      });
    });
    let attempts = 0;
    await page.route('**/api/auth/sessions/session-1', (route) => {
      expect(route.request().method()).toBe('DELETE');
      expect(route.request().headers()['x-csrf-token']).toBe(currentCsrf);
      attempts++;
      if (attempts >= 3) sessions.splice(1);
      return route.fulfill(
        attempts === 1
          ? { status: 403, json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } } }
          : attempts === 2
            ? { status: 503, json: {} }
            : { status: 200, json: { message: 'Session revoked.' } }
      );
    });
    await page.goto('/settings/security');
    const allName = locale === 'fa' ? 'قطع دسترسی همه نشست‌های دیگر' : 'Revoke all other sessions';
    await page.getByRole('button', { name: allName, exact: true }).click();
    const allDialog = page.getByRole('dialog', { name: allName, exact: true });
    await allDialog
      .getByLabel(locale === 'fa' ? 'رمز عبور' : 'Password', { exact: true })
      .fill('wrong-password');
    const allSubmit = allDialog.getByRole('button', { name: allName, exact: true });
    await expect(allSubmit).toBeDisabled();
    expect(allAttempts).toBe(0);
    await approveRiskConfirmation(page, locale === 'fa' ? 'fa' : 'en', 'destructive');
    await allSubmit.click();
    await expect(allDialog.getByRole('alert')).toHaveText(
      securitySettingsText('invalidPassword', locale)
    );
    expect(allAttempts).toBe(1);
    await page.keyboard.press('Escape');
    const name = locale === 'fa' ? 'قطع دسترسی' : 'Revoke';
    await page.getByRole('button', { name, exact: true }).click();
    const dialog = page.getByRole('dialog', { name, exact: true });
    const submit = dialog.getByRole('button', { name, exact: true });
    await expect(submit).toBeDisabled();
    await approveRiskConfirmation(page, locale === 'fa' ? 'fa' : 'en', 'destructive');
    await submit.click();
    const password = dialog.getByLabel(locale === 'fa' ? 'رمز عبور' : 'Password', { exact: true });
    await expect(password).toBeFocused();
    await submit.click();
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(verifications).toEqual([]);
    await password.fill('wrong-password');
    await submit.click();
    await expect(dialog.getByRole('alert')).toHaveText(
      securitySettingsText('invalidPassword', locale)
    );
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveValue('wrong-password');
    expect(attempts).toBe(1);
    expect(sessionReads).toBe(1);
    await password.fill('right-password');
    await submit.click();
    await expect(dialog.getByRole('alert')).toHaveText(securitySettingsText('uncertain', locale));
    await expect(password).toBeDisabled();
    await expect(password).toBeHidden();
    await expect(submit).toHaveCount(0);
    expect(attempts).toBe(2);
    await expect(page.locator('time[datetime="2026-09-02T12:00:00.000Z"]')).toBeVisible();
    expect(sessionReads).toBe(2);
    await dialog
      .getByRole('button', { name: securitySettingsText('check', locale), exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toHaveText(
      securitySettingsText('stillPresent', locale)
    );
    expect(attempts).toBe(2);
    expect(sessionReads).toBe(3);
    await dialog
      .getByRole('button', { name: securitySettingsText('restart', locale), exact: true })
      .click();
    await expect(password).toHaveValue('right-password');
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    expect(attempts).toBe(3);
    await expect(page.locator('time[datetime="2026-09-03T12:00:00.000Z"]')).toBeVisible();
    await expect(page.locator('time[datetime="2026-09-02T12:00:00.000Z"]')).toHaveCount(0);
    expect(sessionReads).toBe(4);
    expect(verifications).toEqual(['wrong-password', 'right-password', 'right-password']);
  });
}

for (const locale of ['en', 'fa']) {
  test(`notification switches follow verified availability and reject invalid availability (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    let reads = 0;
    const writes: unknown[] = [];
    await page.route('**/api/user/settings/notifications', (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({
          json: {
            channels: ['IN_APP', 'EMAIL'],
            availableChannels: reads === 1 ? ['EMAIL'] : ['IN_APP', 'EMAIL'],
          },
        });
      }
      const input = route.request().postDataJSON();
      writes.push(input);
      return route.fulfill({ json: { ...input, availableChannels: ['IN_APP', 'EMAIL', 'SMS'] } });
    });
    await page.goto('/settings');
    const card = page.locator('[data-slot="card"]').filter({
      has: page.getByRole('heading', {
        name: locale === 'fa' ? 'تنظیمات اعلان‌ها' : 'Notification Preferences',
        exact: true,
      }),
    });
    const save = card.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
      exact: true,
    });
    await expect(card.getByRole('alert')).toBeVisible();
    await expect(card.getByRole('switch')).toHaveCount(0);
    await expect(save).toBeDisabled();
    await card
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again', exact: true })
      .click();
    const email = card.getByRole('switch', {
      name: locale === 'fa' ? 'ایمیل' : 'Email',
      exact: true,
    });
    const sms = card.getByRole('switch', { name: locale === 'fa' ? 'پیامک' : 'SMS', exact: true });
    const inApp = card.getByRole('switch', {
      name: locale === 'fa' ? 'اعلان درون برنامه‌ای' : 'In-App',
      exact: true,
    });
    await expect(email).toBeEnabled();
    await expect(email).toBeChecked();
    await expect(sms).toBeDisabled();
    await expect(sms).not.toBeChecked();
    await expect(sms).toHaveAccessibleDescription(
      locale === 'fa'
        ? 'برای فعال‌سازی این روش، اطلاعات تماس را در تنظیمات حساب اضافه و تأیید کنید.'
        : 'Add and verify this contact in account settings to enable this channel.'
    );
    await expect(inApp).toBeDisabled();
    await expect(inApp).toBeChecked();
    await email.press('Space');
    await save.click();
    await expect(card.getByRole('status')).toBeVisible();
    await expect(email).not.toBeChecked();
    await expect(sms).toBeEnabled();
    await sms.press('Space');
    await save.click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(card.getByRole('status')).toBeVisible();
    expect(writes).toEqual([{ channels: ['IN_APP'] }, { channels: ['IN_APP', 'SMS'] }]);
    await expect(inApp).toBeDisabled();
    await expect(inApp).toBeChecked();
  });
  for (const kind of ['notifications', 'marketing-consent']) {
    test(`preferences require a valid read and preserve choices through save failures (${kind}, ${locale})`, async ({
      page,
    }) => {
      await shell(page, locale);
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
      );
      const marketing = kind === 'marketing-consent';
      const original = marketing
        ? {
            channels: {
              email: { optedIn: false, lastChangedAt: null },
              sms: { optedIn: false, lastChangedAt: null },
            },
          }
        : { channels: ['IN_APP'], availableChannels: ['IN_APP', 'EMAIL'] };
      const confirmed = marketing
        ? {
            channels: {
              email: { optedIn: true, lastChangedAt: '2026-09-01T12:00:00Z' },
              sms: { optedIn: false, lastChangedAt: null },
            },
          }
        : { channels: ['IN_APP', 'EMAIL'], availableChannels: ['IN_APP', 'EMAIL'] };
      let reads = 0;
      let writes = 0;
      let finish: (() => void) | undefined;
      await page.route(`**/api/user/settings/${kind}`, async (route) => {
        if (route.request().method() === 'GET') {
          reads++;
          return route.fulfill(
            reads === 1 ? { status: locale === 'en' ? 503 : 200, json: null } : { json: original }
          );
        }
        writes++;
        expect(route.request().postDataJSON()).toEqual(
          marketing ? { email: true, sms: false } : { channels: ['IN_APP', 'EMAIL'] }
        );
        if (writes === 1) {
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
          return route.fulfill({ status: 503, json: { message: { invalid: 'message object' } } });
        }
        return route.fulfill({ json: writes === 2 ? original : confirmed });
      });
      await page.goto('/settings');
      const title = marketing
        ? locale === 'fa'
          ? 'اعلان‌های بازاریابی'
          : 'Marketing Notifications'
        : locale === 'fa'
          ? 'تنظیمات اعلان‌ها'
          : 'Notification Preferences';
      const card = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
      const save = card.getByRole('button', {
        name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
        exact: true,
      });
      await expect(card.getByRole('alert')).toBeVisible();
      await expect(save).toBeDisabled();
      await expect(card.getByRole('switch')).toHaveCount(0);
      expect(writes).toBe(0);
      await card
        .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again', exact: true })
        .click();
      const email = card.getByRole('switch', {
        name: marketing
          ? locale === 'fa'
            ? 'دریافت اعلان‌های بازاریابی از طریق ایمیل'
            : 'Receive marketing notifications via email'
          : locale === 'fa'
            ? 'ایمیل'
            : 'Email',
        exact: true,
      });
      await expect(email).toHaveAttribute('aria-checked', 'false');
      await email.press('Space');
      await expect(email).toHaveAttribute('aria-checked', 'true');
      const copy = (key: string) => tPreferenceSettingsForms(key, locale === 'fa' ? 'fa' : 'en');
      const alert = card.getByRole('alert');
      const resumeAfterRead = async () => {
        await expect(alert.getByText(copy('uncertain'), { exact: true })).toBeVisible();
        await expect(card.getByRole('status')).toHaveCount(0);
        await expect(email).toHaveAttribute('aria-checked', 'true');
        await expect(save).toBeDisabled();
        const sent = writes;
        await card.getByRole('button', { name: copy('confirm'), exact: true }).click();
        await expect(alert.getByText(copy('mismatch'), { exact: true })).toBeVisible();
        expect(writes).toBe(sent);
        await card.getByRole('button', { name: copy('restart'), exact: true }).click();
        await expect(email).toHaveAttribute('aria-checked', 'true');
        await expect(save).toBeEnabled();
      };
      await save.click();
      await expect.poll(() => writes).toBe(1);
      await expect(email).toBeDisabled();
      finish!();
      await resumeAfterRead();
      await save.click();
      await expect.poll(() => writes).toBe(2);
      await resumeAfterRead();
      await save.click();
      await expect(card.getByRole('status')).toBeVisible();
      await expect(card.getByRole('alert')).toHaveCount(0);
      if (marketing)
        await expect(card).toContainText(
          await formatBrowserDate(
            page,
            locale,
            {
              timeZone: 'America/Los_Angeles',
              dateStyle: 'medium',
              timeStyle: 'short',
            },
            '2026-09-01T12:00:00Z'
          )
        );
      expect(writes).toBe(3);
      expect(reads).toBe(4);
    });
  }
}

for (const locale of ['en', 'fa']) {
  test(`email-provider labels and transport changes preserve the active draft (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await crmShell(page, locale);
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'email-form-fixture' }]);
    await page.route('**/api/admin/sms-providers', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
    );
    const stamp = '2026-09-01T01:00:00Z';
    const rows: Record<string, unknown>[] = [
      {
        id: 'provider-time',
        transport: 'smtp',
        label: 'Date provider',
        status: 'active',
        lastTestStatus: 'passed',
        lastTestAt: stamp,
        activatedAt: stamp,
      },
    ];
    await page.route('**/api/admin/email-providers', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: rows });
      const { transport, label, config } = route.request().postDataJSON();
      const created = {
        id: 'new-provider',
        transport,
        label,
        status: 'draft',
        lastTestStatus: 'pending',
        maskedConfig: { ...config, api_key: '********test' },
      };
      rows.push(created);
      return route.fulfill({ json: created });
    });
    await page.goto('/admin/providers');
    await expect(
      page
        .getByText(
          await formatBrowserDate(
            page,
            locale,
            {
              timeZone: 'America/Los_Angeles',
              dateStyle: 'medium',
              timeStyle: 'short',
            },
            stamp
          ),
          { exact: true }
        )
        .filter({ visible: true })
        .first()
    ).toBeVisible();
    await page
      .getByRole('link', {
        name: locale === 'fa' ? 'ارائه‌دهنده جدید' : 'New provider',
        exact: true,
      })
      .click();
    const form = page.locator('form').filter({ has: page.locator('#email-provider-label') });
    const field = (key: string) => form.locator(`#email-provider-${key}`);
    const visibleInputs = form.locator('input:visible, select:visible');
    await expect(form).toBeVisible();
    await expect(form.locator('input, select')).toHaveCount(12);
    const senderOptions = form.getByText(
      emailProviderEntryText('emailSenderOptions', locale === 'fa' ? 'fa' : 'en'),
      { exact: true }
    );
    await expect(senderOptions).toBeVisible();
    await expect(field('fromName')).toBeHidden();
    await expect(field('replyTo')).toBeHidden();
    await expect(visibleInputs).toHaveCount(8);
    await senderOptions.click();
    await expect(visibleInputs).toHaveCount(10);
    for (const control of await visibleInputs.all())
      await expect(control).toHaveAccessibleName(/.+/);
    const timeouts = form.locator('details:has(#email-provider-connectionTimeout)');
    await timeouts.locator('summary').press('Enter');
    await expect(visibleInputs).toHaveCount(12);
    for (const control of [field('connectionTimeout'), field('commandTimeout')])
      await expect(control).toHaveAccessibleName(/.+/);
    await field('connectionTimeout').fill('25');
    const host = field('host');
    await expect(host).toHaveAttribute('aria-required', 'true');
    await form.locator('label[for="email-provider-host"]').click();
    await expect(host).toBeFocused();
    await host.fill('smtp.example.test');
    await field('label').fill('Billing delivery');
    await field('password').fill('fixture-smtp-password');
    await field('fromName').fill('Billing team');
    await field('fromEmail').fill('billing@example.test');
    await field('replyTo').fill('help@example.test');
    const transport = field('transport');
    await expect(transport).toHaveAccessibleDescription(/Switching methods|با تغییر روش ارسال/);
    await transport.selectOption('resend');
    await expect(visibleInputs).toHaveCount(7);
    for (const control of await visibleInputs.all())
      await expect(control).toHaveAccessibleName(/.+/);
    await expect(field('fromName')).toHaveValue('Billing team');
    await expect(field('fromEmail')).toHaveValue('billing@example.test');
    await expect(field('replyTo')).toHaveValue('help@example.test');
    const key = field('apiKey');
    await expect(key).toHaveAttribute('type', 'password');
    await expect(key).toHaveAttribute('aria-required', 'true');
    await expect(field('sendingDomain')).toHaveAccessibleDescription(
      emailProviderEntryText('emailDomainHint', locale === 'fa' ? 'fa' : 'en')
    );
    await field('sendingDomain').fill('example.test');
    await key.fill('fixture-resend-key');
    await transport.selectOption('smtp');
    await expect(host).toHaveValue('smtp.example.test');
    await expect(field('password')).toHaveValue('');
    await timeouts.locator('summary').press('Enter');
    await expect(field('connectionTimeout')).toHaveValue(locale === 'fa' ? /^(25|۲۵)$/ : '25');
    await transport.selectOption('resend');
    await expect(field('sendingDomain')).toHaveValue('example.test');
    await expect(key).toHaveValue('');
    await key.fill('fixture-reentered-key');
    const submitted = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && request.url().endsWith('/api/admin/email-providers')
    );
    await form.locator('button[type=submit]').click();
    expect((await submitted).postDataJSON()).toEqual({
      transport: 'resend',
      label: 'Billing delivery',
      config: {
        api_key: 'fixture-reentered-key',
        from_name: 'Billing team',
        from_email: 'billing@example.test',
        reply_to: 'help@example.test',
        sending_domain: 'example.test',
      },
    });
    await expect(form).toHaveCount(0);
  });
}

for (const locale of ['en', 'fa']) {
  test(`order address fields have labels and label-click focus (${locale})`, async ({ page }) => {
    await orderAddressShell(page, locale);
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) =>
      route.fulfill({ json: { addresses: [] } })
    );
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.goto('/electricity/order?step=4');
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
        exact: true,
      })
      .click();
    for (const field of [1, 2, 3, 4])
      await expect(page.locator(`#addresses-field-${field}`)).toHaveAccessibleName(/.+/);
    await page.locator('label[for="addresses-field-3"]').click();
    const address = page.locator('#addresses-field-3');
    await expect(address).toBeFocused();
    await address.fill('Local fixture address');
    await expect(address).toHaveValue('Local fixture address');
    await expect(page.locator('#addresses-field-2')).toBeDisabled();
  });
}

for (const locale of ['en', 'fa']) {
  test(`geography filters and terms error dismissal have localized names (${locale})`, async ({
    page,
  }) => {
    await tosShell(page, locale);
    await page.goto('/admin/geography');
    const search = page.getByRole('searchbox', {
      name: locale === 'fa' ? 'جستجوی استان‌ها' : 'Search provinces',
      exact: true,
    });
    await search.fill('Tehran');
    await expect(search).toHaveValue('Tehran');
    const status = page.getByRole('combobox', {
      name: locale === 'fa' ? 'فیلتر وضعیت' : 'Filter by status',
      exact: true,
    });
    await status.selectOption('active');
    await expect(status).toHaveValue('active');
    await page.route('**/api/admin/tos/versions', (route) =>
      route.fulfill({ status: 503, json: {} })
    );
    await page.goto('/admin/tos');
    const error = page.getByRole('alert').filter({ hasText: 'HTTP 503' });
    const timezoneError = page.getByRole('alert').filter({
      hasText: locale === 'fa' ? 'خطا در بارگذاری منطقه زمانی' : 'Failed to load timezone',
    });
    await expect(timezoneError).toBeVisible();
    await expect(error).toBeVisible();
    await error
      .getByRole('button', {
        name: locale === 'fa' ? 'بستن پیام خطا' : 'Dismiss error',
        exact: true,
      })
      .press('Enter');
    await expect(error).toHaveCount(0);
    await expect(timezoneError).toBeVisible();
  });
}

for (const locale of ['en', 'fa']) {
  for (const darkMode of [false, true]) {
    test(`verification settings retain readable text through theme and save outcomes (${locale}, dark=${darkMode})`, async ({
      page,
    }, testInfo) => {
      await crmShell(page, locale);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.route('**/api/admin/config/otp', (route) =>
        route.fulfill({ json: { ttlSeconds: 300, version: 0 } })
      );
      await page.route('**/api/admin/config/profile-verification-policy', (route) =>
        route.fulfill({ json: { active: DEFAULT_VERIFICATION_POLICY, draft: null, version: 0 } })
      );
      await page.route('**/api/public/branding/config', (route) =>
        route.fulfill({
          json: {
            ...publishedBrand.config,
            appTitle: 'Contrast test',
            primaryColor: '#2563eb',
            darkMode,
            themeMode: darkMode ? 'dark' : 'light',
          },
        })
      );
      let writes = 0;
      let storedMode = { mode: 'MANUAL', draft: null as string | null, version: 0 };
      await page.route('**/api/admin/config/profile-verification-mode', (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: storedMode });
        writes++;
        expect(route.request().postDataJSON()).toEqual({
          mode: 'DISABLED',
          expectedVersion: 0,
          action: 'draft',
        });
        if (writes === 1) return route.fulfill({ status: 503, json: {} });
        storedMode = { mode: 'MANUAL', draft: 'DISABLED', version: 1 };
        return route.fulfill({ json: storedMode });
      });
      await page.goto('/admin/verification');
      await expect(page.locator('#verification-mode-MANUAL')).toBeChecked();
      await expect
        .poll(() => page.locator('html').evaluate((node) => node.classList.contains('dark')))
        .toBe(darkMode);
      await expect
        .poll(() =>
          page.evaluate(() => document.documentElement.style.getPropertyValue('--primary'))
        )
        .toBe('#2563eb');
      await expect(
        page.getByTestId('admin-settings-layout').getByRole('navigation', {
          name: verificationConfigText('navigation', locale === 'fa' ? 'fa' : 'en'),
          exact: true,
        })
      ).toBeVisible();
      const checkContrast = async () => {
        const content = await new AxeBuilder({ page })
          .include('main[data-area=admin]')
          .withRules(['color-contrast'])
          .analyze();
        expect(content.violations).toEqual([]);
        // A focused control can scroll unrelated text behind the sticky shell.
        await verifyClippedContrast(page, content);
      };
      const workspaceSidebar = page.locator('#admin-navigation');
      const menu = page.locator('button[aria-controls="admin-menu"]');
      const mobile = await menu.isVisible();
      if (mobile) await menu.click();
      await expect(workspaceSidebar).toBeVisible();
      const groups = workspaceSidebar.locator('button.shell-sidebar-group-toggle');
      expect(await groups.count()).toBeGreaterThan(0);
      for (const group of await groups.all()) {
        if ((await group.getAttribute('aria-expanded')) === 'false') await group.press('Enter');
        await expect(group).toHaveAttribute('aria-expanded', 'true');
      }
      const labelSelector = 'nav .shell-sidebar-detail:is(span, p)';
      const labels = workspaceSidebar.locator(labelSelector);
      const labelCount = await labels.count();
      expect(labelCount).toBeGreaterThan(await groups.count());
      const checked = new Set<number>();
      for (let index = 0; index < labelCount; index++) {
        if (checked.has(index)) continue;
        await labels
          .nth(index)
          .evaluate((label) =>
            label.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
          );
        const visible = await workspaceSidebar.evaluate((nav, selector) => {
          const bounds = nav.getBoundingClientRect();
          const pixel = (value: number) => Math.round(value * devicePixelRatio);
          return Array.from(nav.querySelectorAll(selector)).flatMap((label, index) => {
            const rect = label.getBoundingClientRect();
            const inView =
              !label.closest('[inert]') &&
              getComputedStyle(label).visibility === 'visible' &&
              rect.width > 0 &&
              rect.height > 0 &&
              pixel(rect.top) >= pixel(Math.max(0, bounds.top)) &&
              pixel(rect.bottom) <= pixel(Math.min(innerHeight, bounds.bottom));
            label.toggleAttribute('data-contrast-visible', inView);
            return inView ? [index] : [];
          });
        }, labelSelector);
        expect(visible).toContain(index);
        const navigation = await new AxeBuilder({
          page,
          ...(locale === 'fa' ? { axeSource: persianNavigationAxeSource } : {}),
        })
          .include('#admin-navigation [data-contrast-visible]')
          .withRules(['color-contrast'])
          .analyze();
        expect(navigation.violations).toEqual([]);
        expect(navigation.incomplete).toEqual([]);
        expect(navigation.passes.flatMap(({ nodes }) => nodes)).toHaveLength(visible.length);
        for (const label of visible) checked.add(label);
      }
      expect(checked.size).toBe(labelCount);
      await workspaceSidebar.evaluate((nav) => {
        nav.scrollTop = 0;
      });
      if (mobile) {
        await page.keyboard.press('Escape');
        await expect(workspaceSidebar).toBeHidden();
        await expect(menu).toBeFocused();
      }
      await checkContrast();
      const copy = (key: Parameters<typeof verificationConfigText>[0]) =>
        verificationConfigText(key, locale === 'fa' ? 'fa' : 'en');
      const modeForm = page.getByRole('form', { name: copy('title'), exact: true });
      const summary = modeForm.locator('dl');
      await expect(summary.getByText(copy('MANUAL'), { exact: true })).toBeVisible();
      await expect(summary.getByText(copy('noSavedModeDraft'), { exact: true })).toBeVisible();
      const disabledMode = modeForm.locator('#verification-mode-DISABLED');
      await disabledMode.check();
      const save = modeForm.getByRole('button', {
        name: locale === 'fa' ? 'ذخیره پیش‌نویس' : 'Save draft',
        exact: true,
      });
      await save.hover();
      await checkContrast();
      await save.click();
      const recovery = modeForm.getByRole('alert').filter({ hasText: copy('saveFailed') });
      await expect(recovery).toBeVisible();
      await expect(save).toBeDisabled();
      await expect(disabledMode).toBeChecked();
      await expect(recovery.getByText(copy('modeReviewReady'), { exact: true })).toBeVisible();
      await checkContrast();
      await recovery.getByRole('button', { name: copy('resetSaved'), exact: true }).click();
      await disabledMode.check();
      await save.click();
      await expect(page.getByRole('status').filter({ hasText: copy('saved') })).toBeVisible();
      await expect(disabledMode).toBeChecked();
      await expect(summary.getByText(copy('MANUAL'), { exact: true })).toBeVisible();
      await expect(summary.getByText(copy('DISABLED'), { exact: true })).toBeVisible();
      await checkContrast();
      await page
        .locator('main[data-area=admin]')
        .screenshot({ path: testInfo.outputPath('verification-contrast.png') });
    });
  }
  test(`verification settings require a valid read and keep automatic verification unavailable (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/config/otp', (route) =>
      route.fulfill({ json: { ttlSeconds: 300, version: 0 } })
    );
    await page.route('**/api/admin/config/profile-verification-policy', (route) =>
      route.fulfill({ json: { active: DEFAULT_VERIFICATION_POLICY, draft: null, version: 0 } })
    );
    let reads = 0;
    let writes = 0;
    const mode = locale === 'en' ? 'API' : 'DISABLED';
    let draft: string | null = null;
    let version = 0;
    let finish: (() => void) | undefined;
    await page.route('**/api/admin/config/profile-verification-mode', async (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill(
          reads === 1
            ? { status: locale === 'en' ? 503 : 200, json: { mode: 'unknown' } }
            : { json: { mode, draft, version } }
        );
      }
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        mode: 'MANUAL',
        expectedVersion: 0,
        action: 'draft',
      });
      if (writes === 1) {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return route.fulfill({ status: 503, json: {} });
      }
      if (writes === 2) return route.fulfill({ json: { mode, draft, version } });
      draft = 'MANUAL';
      version = 1;
      return route.fulfill({ json: { mode, draft, version } });
    });
    await page.goto('/admin/verification');
    const copy = (key: Parameters<typeof verificationConfigText>[0]) =>
      verificationConfigText(key, locale === 'fa' ? 'fa' : 'en');
    const form = page.getByRole('form', { name: copy('title'), exact: true });
    const save = form.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره پیش‌نویس' : 'Save draft',
      exact: true,
    });
    const alert = (key: Parameters<typeof verificationConfigText>[0]) =>
      page.getByRole('alert').filter({ hasText: copy(key) });
    const saved = page.getByRole('status').filter({ hasText: copy('saved') });
    const reset = page.getByRole('button', { name: copy('resetSaved'), exact: true });
    await expect(alert('loadFailed')).toBeVisible();
    await expect(save).toBeDisabled();
    for (const radio of await form.getByRole('radio').all()) await expect(radio).toBeDisabled();
    await page
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again', exact: true })
      .click();
    const manual = page.locator('#verification-mode-MANUAL');
    const automatic = page.locator('#verification-mode-API');
    await expect(automatic).toBeDisabled();
    await expect(automatic).toHaveAccessibleDescription(
      locale === 'fa' ? /پیکربندی نشده/ : /No identity-verification provider/
    );
    await manual.check();
    await save.click();
    await expect.poll(() => writes).toBe(1);
    await expect(manual).toBeDisabled();
    finish!();
    await expect(alert('saveFailed')).toBeVisible();
    await expect(manual).toBeChecked();
    await expect(save).toBeDisabled();
    await reset.click();
    await manual.check();
    await save.click();
    await expect.poll(() => writes).toBe(2);
    await expect(alert('modeReviewReady')).toBeVisible();
    await expect(saved).toHaveCount(0);
    await expect(save).toBeDisabled();
    await reset.click();
    await manual.check();
    await save.click();
    await expect(saved).toBeVisible();
    await expect(save).toBeDisabled();
    await page.reload();
    await expect(manual).toBeChecked();
    await expect(automatic).toBeDisabled();
    await expect(save).toBeDisabled();
    expect(writes).toBe(3);
  });
}

for (const locale of ['en', 'fa']) {
  test(`delivery window retries failed reads and confirms exact saved values (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    if (locale === 'en') await page.clock.install();
    await page.route('**/api/admin/notifications/templates*', (route) =>
      route.fulfill({ json: [] })
    );
    let reads = 0;
    let writes = 0;
    let finish: (() => void) | undefined;
    await page.route('**/api/admin/config/delivery-window', async (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill(
          reads === 1
            ? {
                status: locale === 'en' ? 503 : 200,
                json: { timezone: 'Invalid', startHour: 9, endHour: 21 },
              }
            : { json: { timezone: 'Asia/Tokyo', startHour: 9, endHour: 21 } }
        );
      }
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        timezone: 'Asia/Tokyo',
        start_hour: 8,
        end_hour: 21,
      });
      if (writes === 1) {
        if (locale === 'en') return;
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        return route.fulfill({ status: 503, json: { message: { invalid: true } } });
      }
      return route.fulfill({
        json: { timezone: 'Asia/Tokyo', startHour: writes === 2 ? 9 : 8, endHour: 21 },
      });
    });
    await page.goto('/admin/notifications/settings');
    const panel = page.getByRole('region', {
      name: locale === 'fa' ? 'پنجره ارسال روزانه' : 'Daily Delivery Window',
      exact: true,
    });
    const save = panel.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره' : 'Save',
      exact: true,
    });
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(panel.locator('#delivery-window-timezone')).toBeDisabled();
    const refresh = panel.getByRole('button', {
      name: notificationFormText('refresh', locale as 'en' | 'fa'),
      exact: true,
    });
    const reset = panel.getByRole('button', {
      name: notificationFormText('reset', locale as 'en' | 'fa'),
      exact: true,
    });
    await refresh.click();
    const zone = panel.locator('#delivery-window-timezone');
    const tokyo = locale === 'fa' ? 'توکیو' : 'Tokyo';
    await expect(zone).toHaveValue(tokyo);
    await zone.click();
    const selectedZone = page.getByRole('option', { name: tokyo, selected: true, exact: true });
    await expect(selectedZone).toHaveAccessibleDescription('Asia/Tokyo');
    await zone.press('Escape');
    const start = panel.locator('#delivery-window-start');
    await start.fill('08:00');
    await save.click();
    await expect.poll(() => writes).toBe(1);
    await expect(start).toBeDisabled();
    if (locale === 'en') await page.clock.fastForward(15_001);
    else finish!();
    const saveError = panel
      .getByRole('alert')
      .filter({ hasText: locale === 'fa' ? 'خطا در ذخیره' : 'Failed to save' });
    await expect(saveError).toBeVisible();
    await expect(start).toHaveValue('08:00');
    await expect(save).toBeDisabled();
    await expect(reset).toBeDisabled();
    expect(writes).toBe(1);
    await refresh.click();
    await reset.click();
    await start.fill('08:00');
    await save.click();
    await expect.poll(() => writes).toBe(2);
    await expect(panel.getByRole('alert')).toHaveCount(2);
    await expect(
      panel.getByRole('alert').filter({
        hasText: notificationFormText('uncertain', locale as 'en' | 'fa'),
      })
    ).toBeVisible();
    await expect(saveError).toBeVisible();
    await expect(panel.getByRole('status')).toHaveCount(0);
    await expect(save).toBeDisabled();
    await refresh.click();
    await reset.click();
    await start.fill('08:00');
    await save.click();
    await expect(panel.getByRole('status')).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await start.fill('07:00');
    await expect(panel.getByRole('status')).toHaveCount(0);
    expect(reads).toBe(4);
    expect(writes).toBe(3);
  });
}

test('protected delivery window timeout requires a fresh read and explicit reset', async ({
  page,
}) => {
  await crmShell(page, 'en');
  await page.clock.install();
  await page.route('**/api/admin/notifications/templates*', (route) => route.fulfill({ json: [] }));
  const writes: unknown[] = [];
  let reads = 0;
  await page.route('**/api/admin/config/delivery-window', (route) => {
    if (route.request().method() === 'GET') {
      reads++;
      return route.fulfill({
        json: { timezone: 'UTC', startHour: writes.length === 2 ? 9.25 : 9, endHour: 21 },
      });
    }
    writes.push(route.request().postDataJSON());
    if (writes.length === 1)
      return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
  });
  await page.route('**/api/auth/step-up', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto('/admin/notifications/settings');
  const panel = page.getByRole('region', { name: 'Daily Delivery Window', exact: true });
  const start = panel.locator('#delivery-window-start');
  await start.fill('09:15');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const submit = dialog.locator('button[type=submit]');
  const refresh = dialog.getByRole('button', {
    name: notificationFormText('refresh', 'en'),
    exact: true,
  });
  await dialog.locator('input[type=password]').fill('test-only');
  await submit.click();
  await expect.poll(() => writes.length).toBe(2);
  await expect(refresh).toBeDisabled();
  await page.clock.fastForward(15_001);
  await expect(refresh).toBeEnabled();
  await expect(submit).toBeDisabled();
  expect(reads).toBe(1);
  await refresh.click();
  await expect(dialog).toHaveCount(0);
  await expect(start).toHaveValue('09:15');
  await expect(start).toBeDisabled();
  await panel.getByRole('button', { name: notificationFormText('reset', 'en') }).click();
  await expect(start).toBeEnabled();
  await expect(panel.getByRole('status')).toHaveCount(0);
  expect(reads).toBe(2);
  expect(writes).toEqual(Array(2).fill({ timezone: 'UTC', start_hour: 9.25, end_hour: 21 }));
});

for (const locale of ['en', 'fa']) {
  test(`delivery window preserves minute values through cancelled and retried password confirmation (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/notifications/templates*', (route) =>
      route.fulfill({ json: [] })
    );
    let saved = { timezone: 'Asia/Tehran', startHour: 9, endHour: 21 };
    let verified = false,
      writes = 0,
      passwords = 0;
    await page.route('**/api/admin/config/delivery-window', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: saved });
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        timezone: 'Asia/Tehran',
        start_hour: 9.25,
        end_hour: 21.75,
      });
      if (!verified)
        return route.fulfill({ status: 403, json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } } });
      expect(route.request().headers()['x-csrf-token']).toBe('daytime-rotated');
      saved = { timezone: 'Asia/Tehran', startHour: 9.25, endHour: 21.75 };
      return route.fulfill({ json: saved });
    });
    await page.route('**/api/auth/step-up', (route) => {
      passwords++;
      if (route.request().postDataJSON().password !== 'right-password')
        return route.fulfill({ status: 401, json: {} });
      verified = true;
      return cookieResponse(route, {
        headers: { 'set-cookie': 'barghsa_csrf=daytime-rotated; Path=/; SameSite=Strict' },
        json: {},
      });
    });
    await page.goto('/admin/notifications/settings');
    const panel = page.getByRole('region', {
      name: locale === 'fa' ? 'پنجره ارسال روزانه' : 'Daily Delivery Window',
      exact: true,
    });
    const start = panel.locator('#delivery-window-start'),
      end = panel.locator('#delivery-window-end');
    const save = panel.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره' : 'Save',
      exact: true,
    });
    if (locale === 'fa') {
      await expect(start).toHaveAttribute('inputmode', 'numeric');
      await expect(end).toHaveAccessibleDescription(
        notificationFormText('windowTimeExample', locale)
      );
    } else {
      await expect(start).toHaveAttribute('type', 'time');
      await expect(end).toHaveAttribute('step', '60');
    }
    await expect(panel).toContainText(locale === 'fa' ? 'هر کاربر' : 'each user');
    await expect(panel).toContainText('OTP');
    await start.fill('09:15');
    await end.fill('13:14');
    await save.click();
    await expect(panel.getByRole('alert')).toBeVisible();
    expect(writes).toBe(0);
    await end.fill('21:45');
    if (locale === 'fa') {
      await start.fill('۹۱۵');
      await start.press('Enter');
    } else {
      await save.click();
    }
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    // The modal correctly removes the background region from the accessibility tree.
    await expect(page.locator('#delivery-window-start')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(start).toHaveValue('09:15');
    expect(writes).toBe(1);
    expect(passwords).toBe(0);
    await save.click();
    const password = dialog.locator('input[type=password]');
    await password.fill('wrong-password');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(password).toHaveValue('');
    expect(writes).toBe(2);
    await password.fill('right-password');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole('status')).toBeVisible();
    expect(writes).toBe(3);
    expect(passwords).toBe(2);
    await page.reload();
    await expect(start).toHaveValue('09:15');
    await expect(end).toHaveValue('21:45');
  });
}

for (const locale of ['en', 'fa']) {
  test(`ordering stays closed on unavailable or malformed verification and supports retry (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    let mode = 'failure';
    let writes = 0;
    await page.route('**/api/profiles/verification-status', (route) => {
      if (mode === 'failure') return route.fulfill({ status: 503, json: {} });
      if (mode === 'unauthorized') return route.fulfill({ status: 401, json: {} });
      if (mode === 'malformed')
        return route.fulfill({ json: { activeProfileId: orderAddressProfile } });
      return route.fulfill({
        json: {
          activeProfileId: mode === 'no-profile' ? null : orderAddressProfile,
          profileStatus: mode === 'draft' ? 'DRAFT' : mode === 'suspended' ? 'SUSPENDED' : 'ACTIVE',
          verificationRequired: mode === 'unverified',
          isVerified: false,
        },
      });
    });
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) => {
      if (route.request().method() !== 'GET') writes++;
      return route.fulfill({ json: { addresses: [] } });
    });
    await page.route('**/api/electricity/orders/simple', (route) => {
      writes++;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.goto('/electricity/order?step=4');
    const retry = page.getByRole('main').getByRole('button', {
      name: locale === 'fa' ? 'تلاش دوباره' : 'Try again',
      exact: true,
    });
    for (const next of ['unauthorized', 'malformed', 'no-profile', 'ready']) {
      const main = page.getByRole('main');
      await expect(main.getByRole('alert')).toBeVisible();
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(
        locale === 'fa' ? 'ثبت سفارش برق' : 'Place Electricity Order'
      );
      await expect(
        page.getByRole('button', {
          name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
          exact: true,
        })
      ).toHaveCount(0);
      mode = next;
      await retry.click();
    }
    await expect(
      page.getByRole('button', {
        name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
        exact: true,
      })
    ).toBeVisible();
    expect(writes).toBe(0);
    for (const blockedMode of ['unverified', 'draft', 'suspended']) {
      mode = blockedMode;
      await page.reload();
      await expect(
        page.getByRole('button', {
          name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
          exact: true,
        })
      ).toHaveCount(0);
      await expect(
        page.getByRole('heading', {
          name: locale === 'fa' ? 'ثبت سفارش جدید امکان‌پذیر نیست' : 'New orders are not available',
          exact: true,
        })
      ).toBeVisible();
      expect(writes).toBe(0);
    }
  });
}

for (const locale of ['en', 'fa']) {
  test(`ordering city choices ignore background and obsolete province responses (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) =>
      route.fulfill({
        json: {
          addresses: [
            {
              id: 'saved',
              profileId: orderAddressProfile,
              provinceId: 'a',
              cityId: 'city-a',
              fullAddress: 'Saved address',
              postalCode: '1234567890',
              mainAddress: true,
            },
          ],
        },
      })
    );
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: ['a', 'b', 'c'].map((id) => ({ id, nameFa: id, nameEn: id })) })
    );
    let releaseBackground!: () => void;
    let releaseObsolete!: () => void;
    const background = new Promise<void>((resolve) => {
      releaseBackground = resolve;
    });
    const obsolete = new Promise<void>((resolve) => {
      releaseObsolete = resolve;
    });
    let backgroundStarted = false,
      obsoleteStarted = false;
    await page.route('**/api/geography/provinces/*/cities', async (route) => {
      const id = route.request().url().split('/').at(-2)!;
      if (id === 'a') {
        backgroundStarted = true;
        await background;
      }
      if (id === 'c') {
        obsoleteStarted = true;
        await obsolete;
      }
      await route
        .fulfill({
          json: [{ id: `city-${id}`, provinceId: id, nameFa: `city-${id}`, nameEn: `city-${id}` }],
        })
        .catch((error: unknown) => {
          if (id === 'b') throw error;
        });
    });
    try {
      await page.goto('/electricity/order?step=4');
      await expect.poll(() => backgroundStarted).toBe(true);
      await page
        .getByRole('button', {
          name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
          exact: true,
        })
        .click();
      const province = page.locator('#addresses-field-1');
      const city = page.locator('#addresses-field-2');
      await selectAddressLocation(page, province, 'b');
      await selectAddressLocation(page, city, 'city-b');
      releaseBackground();
      await expect(city).toHaveValue('city-b');
      await city.fill('city-');
      await expect(page.getByRole('option')).toHaveCount(1);
      await expect(page.getByRole('option', { name: 'city-b', exact: true })).toBeVisible();
      await city.press('Escape');
      await selectAddressLocation(page, province, 'c');
      await expect.poll(() => obsoleteStarted).toBe(true);
      await expect(city).toHaveValue('');
      const obsoleteCancelled = page.waitForEvent('requestfailed', {
        predicate: (request) =>
          new URL(request.url()).pathname === '/api/geography/provinces/c/cities',
      });
      await selectAddressLocation(page, province, 'b');
      await selectAddressLocation(page, city, 'city-b');
      await obsoleteCancelled;
      releaseObsolete();
      await expect(city).toHaveValue('city-b');
      await city.fill('city-');
      await expect(page.getByRole('option')).toHaveCount(1);
      await expect(page.getByRole('option', { name: 'city-b', exact: true })).toBeVisible();
      await city.press('Escape');
    } finally {
      releaseBackground();
      releaseObsolete();
    }
  });
}

for (const locale of ['en', 'fa']) {
  test(`ordering distinguishes failed address reads from an empty address book (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    let reads = 0;
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) => {
      expect(route.request().method()).toBe('GET');
      reads++;
      if (reads === 1) return route.fulfill({ status: 503, json: {} });
      if (reads === 2) return route.fulfill({ json: { addresses: [null] } });
      return route.fulfill({
        json: {
          addresses: [
            {
              id: 'main',
              profileId: orderAddressProfile,
              provinceId: 'province',
              cityId: 'city',
              fullAddress: 'Recovered saved address',
              postalCode: '1234567890',
              mainAddress: true,
            },
          ],
        },
      });
    });
    await page.goto('/electricity/order?step=4');
    for (let attempt = 0; attempt < 2; attempt++) {
      const alert = page
        .getByRole('main')
        .getByRole('alert')
        .filter({
          hasText:
            locale === 'fa'
              ? 'بارگذاری آدرس‌های ذخیره‌شده انجام نشد'
              : 'Could not load saved addresses',
        });
      await expect(alert).toBeVisible();
      await expect(
        page.getByRole('button', {
          name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
          exact: true,
        })
      ).toHaveCount(0);
      await alert
        .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again', exact: true })
        .click();
    }
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('radio', { name: /Recovered saved address/ })).toBeChecked();
    expect(reads).toBe(3);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`ordering uses the product API contract and retries unavailable products (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) =>
      route.fulfill({ json: { addresses: [] } })
    );
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/electricity/periods/simple', (route) =>
      route.fulfill({
        json: {
          periods: [
            { key: 'next_week', start: '2030-01-06T00:00:00Z', end: '2030-01-13T00:00:00Z' },
          ],
        },
      })
    );
    const thermal = {
      id: '55555555-5555-4555-8555-555555555555',
      systemKey: 'thermal',
      status: 'active',
      title: { en: 'Thermal supply', fa: 'برق حرارتی' },
      description: null,
      price: '9007199254740993',
      limits: { minKwh: '0', maxKwh: '10000' },
      orderable: true,
      simpleOrderable: true,
      simpleOrderBlockReasons: [],
    };
    let reads = 0;
    await page.route('**/api/products/electricity', (route) => {
      expect(route.request().method()).toBe('GET');
      reads++;
      if (reads === 1) return route.fulfill({ status: 503, json: {} });
      if (reads === 2) return route.fulfill({ json: [{ ...thermal, title: null }] });
      return route.fulfill({
        json: [
          thermal,
          {
            ...thermal,
            id: '66666666-6666-4666-8666-666666666666',
            systemKey: 'green',
            title: { en: 'Green supply', fa: 'برق سبز' },
            price: '100',
            simpleOrderable: false,
          },
          {
            ...thermal,
            id: '77777777-7777-4777-8777-777777777777',
            systemKey: 'free_market',
            status: 'inactive',
            title: { en: 'Inactive supply', fa: 'برق غیرفعال' },
            price: '200',
            orderable: false,
            simpleOrderable: false,
          },
          {
            ...thermal,
            id: null,
            systemKey: 'energy_saving',
            status: 'missing',
            title: null,
            price: null,
            orderable: false,
            simpleOrderable: false,
          },
        ],
      });
    });
    await page.goto('/electricity/order?step=1');
    const main = page.getByRole('main');
    for (let attempt = 0; attempt < 2; attempt++) {
      const alert = main.getByRole('alert');
      await expect(alert).toContainText(
        locale === 'fa' ? 'بارگذاری محصولات برق انجام نشد' : 'Could not load electricity products'
      );
      await expect(page.getByRole('radio')).toHaveCount(0);
      await main
        .getByRole('button', {
          name: simpleElectricityOrderText('checkAvailability', locale),
          exact: true,
        })
        .click();
    }
    await expect(main.getByRole('alert')).toHaveCount(0);
    await expect(main.getByRole('radio')).toHaveCount(0);
    await expect(
      main.locator('header').getByText(locale === 'fa' ? /برق حرارتی/ : /Thermal supply/)
    ).toBeVisible();
    await expect(
      page.getByText(
        new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: 'IRR',
          maximumFractionDigits: 0,
        }).format(9007199254740993n),
        { exact: true }
      )
    ).toBeVisible();
    await expect(
      main.getByText(locale === 'fa' ? 'برق سبز' : 'Green supply', { exact: true })
    ).toHaveCount(0);
    await expect(
      main.getByText(locale === 'fa' ? 'برق غیرفعال' : 'Inactive supply', { exact: true })
    ).toHaveCount(0);
    expect(reads).toBe(3);
  });
}

for (const locale of ['en', 'fa']) {
  test(`ordering geography failures are retryable and reject cities from another province (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({ json: { addresses: [] } });
    });
    const provinceId = '22222222-2222-4222-8222-222222222222';
    const cityId = '33333333-3333-4333-8333-333333333333';
    const otherProvinceId = '44444444-4444-4444-8444-444444444444';
    let provinces = 0,
      cities = 0,
      provinceReply = 0,
      cityReply = 0;
    await page.route('**/api/geography/provinces', (route) => {
      provinces++;
      if (provinceReply === 0) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({
        json:
          provinceReply === 1 ? [null] : [{ id: provinceId, nameFa: 'استان', nameEn: 'Province' }],
      });
    });
    await page.route(`**/api/geography/provinces/${provinceId}/cities`, (route) => {
      cities++;
      if (cityReply === 0) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({
        json: [
          {
            id: cityId,
            provinceId: cityReply === 1 ? otherProvinceId : provinceId,
            nameFa: 'شهر',
            nameEn: 'City',
          },
        ],
      });
    });
    await page.goto('/electricity/order?step=4');
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
        exact: true,
      })
      .click();
    const province = page.locator('#addresses-field-1'),
      city = page.locator('#addresses-field-2');
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: t('settings.addresses.error.loadProvinces', locale) })
      ).toBeVisible();
      await expect(province).toBeDisabled();
      provinceReply++;
      await page
        .getByRole('button', { name: t('settings.addresses.retry', locale), exact: true })
        .click();
    }
    await selectAddressLocation(page, province, locale === 'fa' ? 'استان' : 'Province');
    for (let attempt = 0; attempt < 2; attempt++) {
      await expect(
        page
          .getByRole('alert')
          .filter({ hasText: t('settings.addresses.error.loadCities', locale) })
      ).toBeVisible();
      await expect(city).toBeDisabled();
      await expect(city).toHaveValue('');
      cityReply++;
      await page
        .getByRole('button', { name: t('settings.addresses.retry', locale), exact: true })
        .click();
    }
    const cityName = locale === 'fa' ? 'شهر' : 'City';
    await selectAddressLocation(page, city, cityName);
    await expect(city).toHaveValue(cityName);
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    expect(provinces).toBeGreaterThanOrEqual(3);
    expect(cities).toBeGreaterThanOrEqual(3);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`notification version history stays read-only and copies into a new draft (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const versions = ['active', 'archived', 'draft'].map((status, index) => ({
      ...notificationTemplate(),
      id: `30000000-0000-4000-8000-${String(index + 31).padStart(12, '0')}`,
      eventKey: 'profile_verified',
      channel: 'email',
      locale: 'en',
      subject: `Published subject ${index}`,
      bodyTemplate: `Published body ${index} {{userName}}`,
      variables: [{ name: 'userName', description: 'Name' }],
      status,
      isActive: status === 'active',
      version: index + 1,
      publishedAt: '2026-09-01T00:00:00.000Z',
    }));
    const writes: unknown[] = [];
    let reads = 0;
    await page.route('**/api/admin/notifications/templates*', async (route) => {
      if (route.request().method() === 'GET') {
        reads++;
        return route.fulfill({ json: versions });
      }
      writes.push(route.request().postDataJSON());
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
    });
    await page.route('**/api/admin/notifications/templates/*', (route) => {
      expect(route.request().method()).toBe('GET');
      reads++;
      const id = new URL(route.request().url()).pathname.split('/').at(-1);
      return route.fulfill({ json: versions.find((version) => version.id === id) });
    });
    await page.goto('/admin/notifications');
    const editor = page
      .locator('form')
      .filter({ has: page.locator('#notification-template-eventKey') });
    for (const [index, version] of versions.entries()) {
      const row = page
        .locator(
          'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2,h3)'
        )
        .filter({ hasText: version.subject });
      await expect(
        row.getByRole('link', { name: locale === 'fa' ? 'ویرایش' : 'Edit', exact: true })
      ).toHaveCount(0);
      await row
        .getByRole('link', { name: locale === 'fa' ? 'مشاهده' : 'View', exact: true })
        .click();
      const detail = page.getByRole('main');
      await expect(detail.getByText(version.bodyTemplate, { exact: true })).toBeVisible();
      await expect(editor).toHaveCount(0);
      await expect(
        detail.getByRole('link', { name: locale === 'fa' ? 'ویرایش' : 'Edit', exact: true })
      ).toHaveCount(0);
      if (index === 1) {
        await detail
          .getByRole('link', { name: locale === 'fa' ? 'نسخه جدید' : 'New version', exact: true })
          .click();
        await expect(editor.locator('#notification-template-bodyTemplate')).not.toHaveAttribute(
          'readonly',
          ''
        );
        await expect(editor.locator('#notification-template-bodyTemplate')).toHaveValue(
          version.bodyTemplate
        );
        await editor
          .locator('#notification-template-bodyTemplate')
          .fill('Replacement {{userName}}');
        await editor.locator('button[type="submit"]').click();
        await expect(
          page
            .getByRole('alert')
            .filter({ hasText: locale === 'fa' ? 'خطا در ذخیره قالب' : 'Failed to save template' })
        ).toBeVisible();
        expect(writes).toEqual([
          {
            eventKey: version.eventKey,
            channel: 'email',
            locale: 'en',
            subject: version.subject,
            bodyTemplate: 'Replacement {{userName}}',
            variables: version.variables,
          },
        ]);
        await expect(editor).toBeVisible();
        await expect(editor.locator('button[type="submit"]')).toBeDisabled();
        const readsBeforeRefresh = reads;
        await page
          .getByRole('button', {
            name: settingsText('admin.notifications.refresh', locale),
            exact: true,
          })
          .click();
        await expect.poll(() => reads).toBe(readsBeforeRefresh + 1);
        await expect(editor.locator('button[type="submit"]')).toBeDisabled();
        await expect(editor.locator('#notification-template-bodyTemplate')).toHaveValue(
          'Replacement {{userName}}'
        );
        await editor
          .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
          .click();
        await discardStaffDraft(page, locale);
        await expect(editor).toHaveCount(0);
        expect(writes).toHaveLength(1);
      }
      await page
        .getByRole('main')
        .getByRole('link', { name: settingsText('admin.notifications.title', locale), exact: true })
        .click();
    }
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`ordering saves one captured draft and rejects mismatched success (${locale})`, async ({
    page,
  }) => {
    await orderAddressShell(page, locale);
    const originalAddress = '62222222-2222-4222-8222-222222222222';
    const reviewedAddress = '63333333-3333-4333-8333-333333333333';
    const revision = '64444444-4444-4444-8444-444444444444';
    const savedRevision = '65555555-5555-4555-8555-555555555555';
    const address = {
      profileId: orderAddressProfile,
      provinceId: 'province',
      cityId: 'city',
      postalCode: '1234567890',
    };
    await page.route(`**/api/profiles/${orderAddressProfile}/addresses`, (route) =>
      route.fulfill({
        json: {
          addresses: [
            {
              ...address,
              id: originalAddress,
              fullAddress: 'Original delivery',
              mainAddress: true,
            },
            {
              ...address,
              id: reviewedAddress,
              fullAddress: 'Reviewed delivery',
              mainAddress: false,
            },
          ],
        },
      })
    );
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    const input = {
      profileId: orderAddressProfile,
      currentStep: 1,
      data: { period: 'next_week', totalKwh: '100', addressId: reviewedAddress },
    };
    const savedPacket = {
      currentStep: input.currentStep,
      data: input.data,
      revision: savedRevision,
    };
    const draftPath = '**/api/electricity/drafts/simple/guarded';
    const writes: Array<{ body: unknown; revision: string | undefined }> = [];
    let reads = 0;
    let saved = false;
    let orders = 0;
    await page.route('**/api/electricity/orders/simple', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      orders++;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.route(`${draftPath}?*`, (route) => {
      const request = route.request();
      expect(request.method()).toBe('GET');
      expect(new URL(request.url()).searchParams.get('profileId')).toBe(orderAddressProfile);
      reads++;
      return route.fulfill({
        json: saved
          ? savedPacket
          : {
              currentStep: 4,
              data: { ...input.data, addressId: originalAddress },
              revision,
            },
      });
    });
    let release!: () => void;
    const pending = new Promise<void>((done) => {
      release = done;
    });
    const invalid = [
      { revision: '' },
      { revision: null },
      { revision },
      { profileId: originalAddress },
      { currentStep: 3 },
      { data: null },
      { data: { ...input.data, period: 'next_month' } },
      { data: { ...input.data, totalKwh: '120' } },
      { data: { ...input.data, addressId: originalAddress } },
    ];
    await page.route(draftPath, async (route) => {
      const request = route.request();
      expect(request.method()).toBe('PUT');
      writes.push({
        body: request.postDataJSON(),
        revision: request.headers()['x-draft-revision'],
      });
      if (writes.length === 1) {
        await pending;
        return route.fulfill({ status: 503, json: {} });
      }
      const mismatch = invalid[writes.length - 2];
      saved = !mismatch;
      return route.fulfill({ json: { ...savedPacket, ...mismatch } });
    });
    await page.goto('/electricity/order?step=4');
    const selected = page.getByRole('radio', { name: /Reviewed delivery/ });
    await expect(page.getByRole('radio', { name: /Original delivery/ })).toBeChecked();
    await selected.click();
    await expect(selected).toBeChecked();
    const save = page.getByRole('button', {
      name: t('electricity.order.saveDraft', locale),
      exact: true,
    });
    const check = page.getByRole('button', {
      name: confirmationText('checkStatus', locale),
      exact: true,
    });
    const retry = page.getByRole('button', {
      name:
        locale === 'fa' ? 'تلاش دوباره برای تغییر بررسی‌شده' : 'Retry the reviewed draft change',
      exact: true,
    });
    const success = page.getByText(t('electricity.order.draftSaved', locale), { exact: true });
    await expect(save).toBeEnabled();
    try {
      await save.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect.poll(() => writes.length).toBe(1);
      await expect(page.getByRole('radio')).toHaveCount(2);
      for (const radio of await page.getByRole('radio').all()) await expect(radio).toBeDisabled();
      await expect(
        page.getByRole('button', {
          name: locale === 'fa' ? 'افزودن آدرس جدید' : 'Add New Address',
          exact: true,
        })
      ).toBeDisabled();
    } finally {
      release();
    }
    for (let attempt = 1; attempt <= invalid.length + 1; attempt++) {
      await expect(check).toBeEnabled();
      await expect(save).toBeDisabled();
      await expect(retry).toHaveCount(0);
      await expect(success).toHaveCount(0);
      await expect(selected).toBeChecked();
      expect(writes).toHaveLength(attempt);
      await dismissMessages(page, locale);
      await check.click();
      await expect(retry).toBeEnabled();
      expect(reads).toBe(attempt + 1);
      expect(writes).toHaveLength(attempt);
      await retry.click();
    }
    await expect(success).toBeVisible();
    await expect(check).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await page.reload();
    await expect(selected).toBeChecked();
    expect(writes).toEqual(Array(11).fill({ body: input, revision }));
    expect(orders).toBe(0);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`notification tests confirm the actual channel and reject unsaved or invalid results (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const templates = ['email', 'sms', 'in_app'].map((channel, index) => ({
      ...notificationTemplate(),
      id: `30000000-0000-4000-8000-${String(index + 41).padStart(12, '0')}`,
      eventKey: `test.${channel}`,
      channel,
      locale: 'en',
      subject: 'Subject',
      bodyTemplate: 'Saved body',
      variables: [],
      status: 'draft',
      isActive: false,
      version: 1,
      publishedAt: null,
    }));
    let reads = 0;
    await page.route('**/api/admin/notifications/templates*', (route) => {
      expect(route.request().method()).toBe('GET');
      reads++;
      return route.fulfill({ json: templates });
    });
    await page.route('**/api/admin/notifications/templates/*', (route) => {
      reads++;
      const id = new URL(route.request().url()).pathname.split('/').at(-1);
      return route.fulfill({ json: templates.find((template) => template.id === id) });
    });
    let response: unknown = {};
    let writes = 0;
    const destinations: unknown[] = [];
    let delayed = false;
    let finish!: () => void;
    await page.route('**/api/admin/notifications/templates/*/test-send', async (route) => {
      destinations.push(route.request().postDataJSON());
      writes++;
      if (delayed)
        await new Promise<void>((done) => {
          finish = done;
        });
      return route.fulfill({ json: response });
    });
    const editor = page
      .locator('form')
      .filter({ has: page.locator('#notification-template-eventKey') });
    const testDelivery = editor.getByRole('region', {
      name: notificationFormText('testDelivery', locale),
    });
    const refresh = testDelivery.getByRole('button', {
      name: notificationFormText('refreshTestTemplate', locale),
      exact: true,
    });
    const uncertain = testDelivery.getByText(notificationFormText('testUnconfirmed', locale), {
      exact: true,
    });
    const edit = (id: string) => page.goto(`/admin/notifications/${id}/edit`);
    for (const template of templates) {
      await edit(template.id);
      const send = editor.getByRole('button', {
        name: locale === 'fa' ? 'ارسال آزمایشی' : 'Test Send',
        exact: true,
      });
      await expect(send).toBeEnabled();
      await editor.locator('#notification-template-bodyTemplate').fill('Unsaved body');
      await expect(send).toBeDisabled();
      await expect(
        editor.getByText(
          locale === 'fa'
            ? 'پیش از ارسال آزمایشی، تغییرات را ذخیره کنید.'
            : 'Save changes before sending a test.',
          { exact: true }
        )
      ).toBeVisible();
      await editor.locator('#notification-template-bodyTemplate').fill('Saved body');
      const destination = editor.locator('#test-destination');
      if (template.channel === 'in_app') {
        await expect(destination).toHaveCount(0);
        await expect(
          editor.getByText(notificationFormText('testInbox', locale), { exact: true })
        ).toBeVisible();
      } else {
        const email = template.channel === 'email';
        const before = writes;
        await expect(destination).toHaveAttribute('type', email ? 'email' : 'tel');
        await expect(destination).toHaveAccessibleName(
          notificationFormText(email ? 'testEmail' : 'testPhone', locale)
        );
        await expect(destination).toHaveAttribute('required', '');
        const hint = notificationFormText(email ? 'testEmailHint' : 'testPhoneHint', locale);
        await send.click();
        await expect(destination).toBeFocused();
        await expect(destination).toHaveAttribute('aria-invalid', 'true');
        await expect(destination).toHaveAccessibleDescription(
          `${notificationFormText(email ? 'testEmailRequired' : 'testPhoneRequired', locale)} ${hint}`
        );
        await destination.fill('invalid');
        await destination.press('Enter');
        await expect(destination).toHaveAccessibleDescription(
          `${notificationFormText(email ? 'testEmailInvalid' : 'testPhoneInvalid', locale)} ${hint}`
        );
        if (email) {
          const raw = 'a'.repeat(311) + '@example.test';
          await destination.fill('');
          await destination.focus();
          await page.keyboard.insertText(raw);
          await expect(destination).toHaveValue(raw);
          await destination.press('Enter');
          await expect(destination).toBeFocused();
          await expect(destination).toHaveAccessibleDescription(
            `${notificationFormText('testEmailTooLong', locale)} ${hint}`
          );
        }
        expect(writes).toBe(before);
        await destination.fill(email ? 'own@example.test' : '+۹۸۹۱۲۱۲۳۴۵۶۷');
        await expect(destination).not.toHaveAttribute('aria-invalid', 'true');
      }
      const message =
        template.channel === 'email'
          ? locale === 'fa'
            ? 'ایمیل آزمایشی ارسال شد.'
            : 'Test email sent.'
          : template.channel === 'sms'
            ? locale === 'fa'
              ? 'پیامک آزمایشی ارسال شد.'
              : 'Test SMS sent.'
            : locale === 'fa'
              ? 'پیام آزمایشی به صندوق اعلان داخل برنامه شما ارسال شد.'
              : 'Test message delivered to your in-app inbox.';
      for (const invalid of [
        {},
        { ok: true, destination: 'wrong', lastTestStatus: 'delivered' },
        { ok: true, destination: template.channel, lastTestStatus: 'failed' },
      ]) {
        response = invalid;
        const before = writes;
        await send.click();
        await expect.poll(() => writes).toBe(before + 1);
        await expect(uncertain).toBeVisible();
        await expect(send).toBeDisabled();
        await expect(editor.getByText(message, { exact: true })).toHaveCount(0);
        const readsBeforeRefresh = reads;
        await refresh.click();
        await expect.poll(() => reads).toBe(readsBeforeRefresh + 1);
        await expect(send).toBeEnabled();
        await expect
          .poll(() => testDelivery.evaluate((section) => section.contains(document.activeElement)))
          .toBe(true);
        expect(writes).toBe(before + 1);
      }
      response = { ok: true, destination: template.channel, lastTestStatus: 'delivered' };
      if (template.channel === 'in_app') await send.click();
      else await destination.press('Enter');
      await expect(editor.getByText(message, { exact: true })).toBeVisible();
      expect(destinations.at(-1)).toEqual(
        template.channel === 'in_app'
          ? {}
          : { destination: template.channel === 'email' ? 'own@example.test' : '+989121234567' }
      );
      await editor.locator('#notification-template-bodyTemplate').fill('Changed after test');
      await expect(editor.getByText(message, { exact: true })).toHaveCount(0);
      await editor
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await discardStaffDraft(page, locale);
      await expect(page).toHaveURL(`/admin/notifications/${template.id}`);
    }
    expect(writes).toBe(12);
    delayed = true;
    response = { ok: true, destination: 'in_app', lastTestStatus: 'delivered' };
    await edit(templates[2]!.id);
    const send = editor.getByRole('button', {
      name: locale === 'fa' ? 'ارسال آزمایشی' : 'Test Send',
      exact: true,
    });
    try {
      await send.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect.poll(() => writes).toBe(13);
      await expect(editor.locator('#notification-template-bodyTemplate')).toHaveAttribute(
        'readonly',
        ''
      );
      await expect(editor.locator('#test-destination')).toHaveCount(0);
      await expect(
        editor.getByRole('button', {
          name: settingsText('admin.notifications.sending', locale),
          exact: true,
        })
      ).toBeDisabled();
      await editor
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await expect(page).toHaveURL(`/admin/notifications/${templates[2]!.id}`);
      await edit(templates[0]!.id);
    } finally {
      finish();
    }
    await expect(send).toBeEnabled();
    await expect(
      editor.getByText(
        locale === 'fa'
          ? 'پیام آزمایشی به صندوق اعلان داخل برنامه شما ارسال شد.'
          : 'Test message delivered to your in-app inbox.',
        { exact: true }
      )
    ).toHaveCount(0);
    expect(writes).toBe(13);
  });
}

test('TOS network failures stay localized in Persian and block writes', async ({ page }) => {
  await tosShell(page, 'fa');
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/admin/tos/versions', (route) => route.abort('failed'));
  await page.goto('/admin/tos');
  await expect(page.getByRole('alert')).toContainText('بارگذاری تاریخچه شرایط انجام نشد.');
  await expect(page.getByRole('alert')).not.toContainText('Failed to fetch');
  await expect(page.getByRole('button', { name: 'پیش‌نویس جدید', exact: true })).toBeDisabled();
});

for (const failure of ['unavailable', 'malformed']) {
  test(`TOS history blocks new drafts until a valid reload (${failure})`, async ({ page }) => {
    await tosShell(page);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    let recovered = false;
    await page.route('**/api/admin/tos/versions', (route) =>
      recovered
        ? route.fulfill({ json: [] })
        : failure === 'unavailable'
          ? route.fulfill({ status: 503, json: {} })
          : route.fulfill({ json: [{ id: 'broken', status: 'published' }] })
    );
    await page.goto('/admin/tos');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Draft', exact: true })).toBeDisabled();
    await expect(page.getByText('No TOS versions yet. Create a draft to get started.')).toHaveCount(
      0
    );
    recovered = true;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(page.getByRole('link', { name: 'New Draft', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}

for (const locale of ['en', 'fa']) {
  test(`TOS rich text saves formatting and freezes content while saving (${locale})`, async ({
    page,
  }) => {
    await tosShell(page, locale);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    const writes: Record<string, string>[] = [];
    let release!: () => void;
    const pending = new Promise<void>((done) => {
      release = done;
    });
    await page.route('**/api/admin/tos/versions', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: [] });
      writes.push(route.request().postDataJSON());
      await pending;
      return route.fulfill({ status: 503, json: {} });
    });
    await page.goto('/admin/tos');
    await page
      .getByRole('link', { name: locale === 'fa' ? 'پیش‌نویس جدید' : 'New Draft', exact: true })
      .click();
    await page.getByLabel(locale === 'fa' ? 'شناسه نسخه' : 'Version ID').fill('rich-v1');
    const persian = page.getByRole('textbox', {
      name: locale === 'fa' ? 'محتوای فارسی' : 'Persian content',
      exact: true,
    });
    const english = page.getByRole('textbox', {
      name: locale === 'fa' ? 'محتوای انگلیسی' : 'English content',
      exact: true,
    });
    const persianTab = page.getByRole('tab', {
      name: locale === 'fa' ? 'محتوای فارسی' : 'Persian content',
      exact: true,
    });
    const englishTab = page.getByRole('tab', {
      name: locale === 'fa' ? 'محتوای انگلیسی' : 'English content',
      exact: true,
    });
    await persianTab.click();
    await expect(persian).toHaveAttribute('dir', 'rtl');
    await persian.fill('شرایط جدید');
    await englishTab.click();
    await expect(english).toHaveAttribute('dir', 'ltr');
    await english.fill('Important terms');
    // Linux WebKit can map Control+A to the start of the line.
    await expect
      .poll(() =>
        english.evaluate(async (element: HTMLElement) => {
          const text = element.querySelector('p')?.firstChild;
          const selection = window.getSelection();
          if (!selection || !(text instanceof Text)) return null;
          element.focus({ preventScroll: true });
          selection.setBaseAndExtent(text, 0, text, text.length);
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          return selection.toString();
        })
      )
      .toBe('Important terms');
    await page
      .getByRole('group', {
        name: locale === 'fa' ? 'محتوای انگلیسی: قالب‌بندی' : 'English content: Formatting',
      })
      .getByRole('button', { name: locale === 'fa' ? 'پررنگ' : 'Bold', exact: true })
      .click();
    await expect(english.locator('strong')).toHaveText('Important terms');
    try {
      await page
        .getByRole('button', {
          name: locale === 'fa' ? 'ایجاد پیش‌نویس' : 'Create Draft',
          exact: true,
        })
        .evaluate((button: HTMLButtonElement) => {
          button.click();
          button.click();
        });
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({
        versionId: 'rich-v1',
        contentFa: 'شرایط جدید',
        contentEn: '**Important terms**',
      });
      await expect(page.getByLabel(locale === 'fa' ? 'شناسه نسخه' : 'Version ID')).toBeDisabled();
      await expect(english).toHaveAttribute('contenteditable', 'false');
      await persianTab.click();
      await expect(persian).toHaveAttribute('contenteditable', 'false');
      await englishTab.click();
      await expect(
        page.getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
      ).toBeDisabled();
    } finally {
      release();
    }
    await expect(english).toHaveAttribute('contenteditable', 'false');
    await expect(english.locator('strong')).toHaveText('Important terms');
  });
}

test('TOS editor preserves unsupported existing formatting when editing another language', async ({
  page,
}) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  const original = '| Name | Value |\n| --- | --- |\n| Fee | 10 |';
  const version = {
    id: 'table-draft',
    revision: 'a'.repeat(64),
    versionId: 'table-v1',
    contentFa: 'شرایط',
    contentEn: original,
    changeType: 'minor',
    status: 'draft',
    isActive: false,
    publishedAt: null,
    createdBy: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };
  await page.route('**/api/admin/tos/versions', (route) => route.fulfill({ json: [version] }));
  let saved: Record<string, string> | undefined;
  await page.route('**/api/admin/tos/versions/table-draft', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: version });
    saved = route.request().postDataJSON();
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/admin/tos');
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  const source = page.getByRole('textbox', { name: 'English content', exact: true });
  const rich = page.getByRole('textbox', { name: 'Persian content', exact: true });
  const englishTab = page.getByRole('tab', { name: 'English content', exact: true });
  const persianTab = page.getByRole('tab', { name: 'Persian content', exact: true });
  await expect(page.getByRole('textbox', { name: 'Version ID', exact: true })).toHaveCount(0);
  await expect(page.locator('form dl')).toHaveText('Version ID' + version.versionId);
  await expect(source).toHaveAttribute('aria-required', 'true');
  await persianTab.click();
  await expect(rich).toHaveAttribute('aria-required', 'true');
  await englishTab.click();
  await expect(source).toHaveAccessibleDescription(/\S/);
  await expect(source).toHaveValue(original);
  await source.fill('');
  await page.getByRole('button', { name: 'Update Draft', exact: true }).click();
  await expect(source).toHaveAttribute('aria-invalid', 'true');
  await expect(source).toHaveAccessibleDescription(/\S/);
  expect(saved).toBeUndefined();
  await source.fill(original);
  await persianTab.click();
  await rich.fill('شرایط جدید');
  await englishTab.click();
  await page.getByRole('button', { name: 'Update Draft', exact: true }).click();
  await expect.poll(() => saved?.contentEn).toBe(original);
  expect(saved?.versionId).toBe(version.versionId);
  await expect(page.getByRole('textbox', { name: 'English content', exact: true })).toHaveValue(
    original
  );
});

test('TOS preview renders safely, shows changes and blocks stale publication', async ({ page }) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  const intro = '## Account details\n\nSign in with your account email.\n\n## Getting support\n\n';
  const current = {
    id: 'current-terms',
    versionId: 'v1',
    contentFa: 'Terms',
    contentEn: intro + 'Old wording',
    status: 'published',
    isActive: true,
    publishedAt: '2026-09-01T00:00:00Z',
    changeType: 'major',
    createdBy: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };
  const draft = {
    ...current,
    id: 'draft-terms',
    versionId: 'v2',
    contentEn:
      intro +
      '## New wording\n\n**Important**\n\n<script>window.__tosInjected=true</script>\n\n[Unsafe](javascript:alert(1))',
    status: 'draft',
    isActive: false,
    publishedAt: null,
    revision: 'a'.repeat(64),
  };
  let reload = false;
  const writes: unknown[] = [];
  await page.route('**/api/admin/tos/versions', (route) =>
    route.fulfill({
      json: [
        current,
        reload ? { ...draft, revision: 'b'.repeat(64), contentEn: 'Latest wording' } : draft,
      ],
    })
  );
  await page.route('**/api/admin/tos/versions/draft-terms', (route) =>
    route.fulfill({
      json: reload ? { ...draft, revision: 'b'.repeat(64), contentEn: 'Latest wording' } : draft,
    })
  );
  await page.route('**/api/admin/tos/versions/draft-terms/publish', (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { error: 'TOS_PREVIEW_CHANGED' } });
  });
  await page.goto('/admin/tos');
  await page.getByRole('link', { name: 'Publish', exact: true }).click();
  const proposed = page.getByRole('region', { name: 'Draft preview', exact: true });
  const changes = page.getByRole('region', { name: 'Text changes', exact: true });
  const fullVersions = page.getByText('Read full versions', { exact: true });
  await expect(changes.locator('del')).toContainText('Old wording');
  await expect(changes.locator('ins')).toContainText('New wording');
  await expect(changes).toContainText('Getting support');
  await expect(changes).not.toContainText('Account details');
  await expect(proposed).toHaveCount(0);
  await page.getByRole('button', { name: 'Persian content', exact: true }).click();
  await expect(changes).toContainText('This translation matches the published text.');
  await expect(changes.locator('ins, del')).toHaveCount(0);
  await page.getByRole('button', { name: 'English content', exact: true }).click();
  await fullVersions.press('Enter');
  await expect(proposed.getByRole('heading', { name: 'New wording', exact: true })).toBeVisible();
  await expect(proposed.locator('strong')).toHaveText('Important');
  await expect(proposed.locator('script')).toHaveCount(0);
  await expect(proposed.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(
    proposed.getByRole('heading', { name: 'Account details', exact: true })
  ).toBeVisible();
  await expect(page.getByRole('region', { name: 'Current published version' })).toContainText(
    'Old wording'
  );
  await fullVersions.press('Enter');
  await expect(proposed).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await page.getByRole('radio', { name: 'Material change', exact: true }).check();
  const publish = page
    .getByRole('region', { name: 'Publish TOS Version', exact: true })
    .getByRole('button', { name: 'Publish', exact: true });
  await publish.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toEqual({ changeType: 'major', expectedRevision: 'a'.repeat(64) });
  await expect(page.getByRole('alert')).toContainText('changed after preview');
  await expect(publish).toBeDisabled();
  reload = true;
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await discardStaffDraft(page, 'en');
  expect(writes).toHaveLength(1);
  await page.getByRole('link', { name: 'Publish', exact: true }).click();
  await expect(changes.locator('ins')).toContainText('Latest wording');
  await expect(page.getByRole('radio', { name: 'Minor correction', exact: true })).toBeChecked();
  await publish.click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]).toEqual({ changeType: 'minor', expectedRevision: 'b'.repeat(64) });
});

test('TOS edit conflicts preserve local text and reload the newer revision explicitly', async ({
  page,
}) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  const original = {
    id: 'edit-draft',
    versionId: 'edit-v1',
    contentFa: 'Terms',
    contentEn: 'Original text',
    revision: 'a'.repeat(64),
    status: 'draft',
    isActive: false,
    publishedAt: null,
    changeType: 'minor',
    createdBy: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };
  const newer = { ...original, contentEn: 'Another editor text', revision: 'b'.repeat(64) };
  const writes: Record<string, string>[] = [];
  await page.route('**/api/admin/tos/versions', (route) => route.fulfill({ json: [original] }));
  await page.route('**/api/admin/tos/versions/edit-draft', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: writes.length ? newer : original });
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: writes.length === 1 ? 409 : 503, json: {} });
  });
  await page.goto('/admin/tos');
  await page.getByRole('link', { name: 'Edit', exact: true }).click();
  const english = page.getByRole('textbox', { name: 'English content', exact: true });
  await english.fill('My unsaved text');
  await page.getByRole('button', { name: 'Update Draft', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Another editor' })).toBeVisible();
  await expect(english).toHaveText('My unsaved text');
  await expect(page.getByRole('button', { name: 'Update Draft', exact: true })).toBeDisabled();
  expect(writes[0]?.expectedRevision).toBe('a'.repeat(64));
  await page.getByRole('button', { name: 'Reload saved draft', exact: true }).click();
  await expect(english).toHaveText('Another editor text');
  await english.fill('Reviewed new edit');
  await page.getByRole('button', { name: 'Update Draft', exact: true }).click();
  await expect.poll(() => writes.length).toBe(2);
  expect(writes[1]?.expectedRevision).toBe('b'.repeat(64));
});

test('TOS creation does not report malformed success as a saved draft', async ({ page }) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/admin/tos/versions', (route) =>
    route.fulfill({ json: route.request().method() === 'GET' ? [] : {} })
  );
  await page.goto('/admin/tos');
  await page.getByRole('link', { name: 'New Draft', exact: true }).click();
  await page.getByLabel('Version ID').fill('uncertain-save');
  await page.getByRole('tab', { name: 'Persian content', exact: true }).click();
  await page.getByRole('textbox', { name: 'Persian content', exact: true }).fill('Terms');
  await page.getByRole('tab', { name: 'English content', exact: true }).click();
  await page.getByRole('textbox', { name: 'English content', exact: true }).fill('Unsaved terms');
  await page.getByRole('button', { name: 'Create Draft', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'could not be confirmed' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'English content', exact: true })).toHaveText(
    'Unsaved terms'
  );
  await expect(page.getByRole('button', { name: 'Create Draft', exact: true })).toBeDisabled();
});

test('TOS draft creation conflicts retain local content until explicit replacement', async ({
  page,
}) => {
  await tosShell(page);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  let exists = false;
  let writes = 0;
  const saved = {
    id: 'other-draft',
    versionId: 'other-v1',
    contentFa: 'شرایط',
    contentEn: 'Other saved draft',
    revision: 'a'.repeat(64),
    status: 'draft',
    isActive: false,
    publishedAt: null,
    changeType: 'minor',
    createdBy: null,
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };
  await page.route('**/api/admin/tos/versions', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: exists ? [saved] : [] });
    writes++;
    exists = true;
    return route.fulfill({ status: 409, json: { error: { code: 'TOS_DRAFT_EXISTS' } } });
  });
  await page.route('**/api/admin/tos/versions/other-draft', (route) =>
    route.fulfill({ json: saved })
  );
  await page.goto('/admin/tos');
  await page.getByRole('link', { name: 'New Draft', exact: true }).click();
  await page.getByLabel('Version ID').fill('local-v1');
  await page.getByRole('tab', { name: 'Persian content', exact: true }).click();
  await page.getByRole('textbox', { name: 'Persian content', exact: true }).fill('شرایط من');
  await page.getByRole('tab', { name: 'English content', exact: true }).click();
  const english = page.getByRole('textbox', { name: 'English content', exact: true });
  await english.fill('Keep my local text');
  await page.getByRole('button', { name: 'Create Draft', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Create Draft', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(english).toHaveText('Keep my local text');
  await expect(page.getByRole('button', { name: 'Create Draft', exact: true })).toBeDisabled();
  await page
    .getByRole('button', { name: 'Replace local text with saved draft', exact: true })
    .click();
  await discardStaffDraft(page, 'en');
  await expect(english).toHaveText('Other saved draft');
  await expect(page.getByRole('button', { name: 'Update Draft', exact: true })).toBeEnabled();
  expect(writes).toBe(1);
});

for (const locale of ['en', 'fa'])
  for (const kind of ['individual', 'legal'])
    test(`onboarding character counts follow numeral preference (${kind}, ${locale})`, async ({
      page,
    }) => {
      await shell(page, locale);
      await mockOppositeNumerals(page, locale);
      await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
      await page.goto(`/onboarding/${kind}/profile-one`);
      if (kind === 'individual') {
        await page.locator('#firstName').fill('Person');
        await page.locator('#lastName').fill('Owner');
        await page.locator('#nationalId').fill('1234567891');
        await wizardNext(page, locale);
      }
      const address = page.locator(
        kind === 'legal' ? '#representativeFullAddress' : '#fullAddress'
      );
      await address.fill('Meter Street');
      await expect(
        page.getByText(locale === 'fa' ? '12/500' : '۱۲/۵۰۰', { exact: true })
      ).toBeVisible();
      await expect(address).toHaveValue('Meter Street');
      await address.fill('A'.repeat(500));
      await expect(
        page.getByText(locale === 'fa' ? '500/500' : '۵۰۰/۵۰۰', { exact: true })
      ).toBeVisible();
      await pasteOverlongStreet(page, address);
      await expect(
        page.getByText(locale === 'fa' ? '503/500' : '۵۰۳/۵۰۰', { exact: true })
      ).toBeVisible();
    });

for (const locale of ['en', 'fa'])
  for (const kind of ['individual', 'legal'])
    test(`onboarding geography retries invalid responses without losing fields (${kind}, ${locale})`, async ({
      page,
    }) => {
      await shell(page, locale);
      const province = { id: 'province-one', nameEn: 'Province One', nameFa: 'استان یک' };
      let provinceResponse: unknown = {};
      let provinceStatus = 503;
      let companyResponse: unknown = {};
      let cityResponse: unknown = [
        {
          id: 'wrong-city',
          provinceId: 'another-province',
          nameEn: 'Wrong city',
          nameFa: 'شهر نادرست',
        },
      ];
      await page.route('**/api/geography/provinces', (route) =>
        route.fulfill({ status: provinceStatus, json: provinceResponse })
      );
      await page.route('**/api/geography/provinces/*/cities', (route) =>
        route.fulfill({ json: cityResponse })
      );
      await page.route('**/api/geography/company-types', (route) =>
        route.fulfill({ json: companyResponse })
      );
      await page.goto(`/onboarding/${kind}/profile-one`);
      const retry = page.getByTestId('onboarding-provinces-retry');
      await expect(retry).toBeVisible({ timeout: 2000 });
      const name = page.locator(kind === 'legal' ? '#representativeFirstName' : '#firstName');
      await name.fill('Retained identity');
      for (const malformed of [{}, [{ ...province, nameFa: 1 }], [province, province]]) {
        provinceStatus = 200;
        provinceResponse = malformed;
        await retry.click();
        await expect(retry).toBeVisible();
        await expect(name).toHaveValue('Retained identity');
      }
      provinceResponse = [province];
      await retry.click();
      await expect(retry).toHaveCount(0);
      if (kind === 'individual') {
        await page.locator('#lastName').fill('Owner');
        await page.locator('#nationalId').fill('1234567891');
        await wizardNext(page, locale);
      }
      if (kind === 'legal') {
        await page.locator('#representativeLastName').fill('Owner');
        await page.locator('#representativeNationalId').fill('1234567891');
        await selectAddressLocation(
          page,
          page.locator('#representativeProvinceId'),
          locale === 'fa' ? province.nameFa : province.nameEn
        );
        await expect(page.getByTestId('onboarding-representative-cities-retry')).toBeVisible();
        cityResponse = [
          { id: 'city-one', provinceId: province.id, nameEn: 'City One', nameFa: 'شهر یک' },
        ];
        await page.getByTestId('onboarding-representative-cities-retry').click();
        await selectAddressLocation(
          page,
          page.locator('#representativeCityId'),
          locale === 'fa' ? 'شهر یک' : 'City One'
        );
        await page.locator('#representativeFullAddress').fill('Street');
        await page.locator('#representativePostalCode').fill('1234567890');
        await page.locator('#representativeTitle').fill('CEO');
        await page.locator('#representativeRelationship').fill('director');
        await wizardNext(page, locale);
        const companyRetry = page.getByTestId('onboarding-company-types-retry');
        await expect(companyRetry).toBeVisible();
        companyResponse = [{ id: 'limited', nameEn: 'Limited', nameFa: 'محدود' }];
        await companyRetry.click();
        await selectAddressLocation(
          page,
          page.locator('#companyTypeId'),
          locale === 'fa' ? 'محدود' : 'Limited'
        );
        await page.locator('#legalName').fill('Company');
        await page.locator('#nationalIdentifier').fill('12345678901');
        await page.locator('#registrationNumber').fill('123');
        await wizardNext(page, locale);
        cityResponse = [
          {
            id: 'wrong-city',
            provinceId: 'another-province',
            nameEn: 'Wrong city',
            nameFa: 'شهر نادرست',
          },
        ];
      }
      const provinceInput = page.locator(kind === 'legal' ? '#officialProvinceId' : '#provinceId');
      await selectAddressLocation(
        page,
        provinceInput,
        locale === 'fa' ? province.nameFa : province.nameEn
      );
      const cityRetry = page.getByTestId(
        kind === 'legal' ? 'onboarding-official-cities-retry' : 'onboarding-cities-retry'
      );
      await expect(cityRetry).toBeVisible();
      const cityInput = page.locator(kind === 'legal' ? '#officialCityId' : '#cityId');
      await expect(cityInput).toBeDisabled();
      cityResponse = [
        { id: 'city-one', provinceId: province.id, nameEn: 'City One', nameFa: 'شهر یک' },
      ];
      await cityRetry.click();
      await selectAddressLocation(page, cityInput, locale === 'fa' ? 'شهر یک' : 'City One');
      await expect(name).toHaveValue('Retained identity');
      await expect(cityInput).toHaveValue(locale === 'fa' ? 'شهر یک' : 'City One');
    });

for (const locale of ['en', 'fa']) {
  test(`profile save requires confirmation and a matching response (${locale})`, async ({
    page,
    baseURL,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await profileSettingsShell(page, locale);
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'browser-csrf' }]);
    let attempts = 0;
    const writes: Record<string, unknown>[] = [];
    let release: (() => void) | undefined;
    const detail = {
      id: '01900000-0000-7000-8000-000000000001',
      profileType: 'INDIVIDUAL',
      status: 'VERIFIED',
      isDefault: true,
      title: 'Original',
      firstName: 'Owner',
      lastName: 'One',
      nationalId: '1234567891',
      addresses: [],
    };
    await page.route('**/api/profiles/01900000-0000-7000-8000-000000000001', async (route) => {
      if (route.request().method() === 'GET')
        return route.fulfill({ json: settingsProfileFixture(detail) });
      attempts++;
      expect(route.request().headers()['x-csrf-token']).toBe('browser-csrf');
      writes.push(route.request().postDataJSON());
      expect(writes.at(-1)?.idempotencyKey).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(route.request().postDataJSON()).toEqual({
        title: 'Changed',
        idempotencyKey: expect.any(String),
      });
      if (attempts === 1)
        return route.fulfill({ json: { id: 'different-profile', profileType: 'INDIVIDUAL' } });
      if (attempts === 2)
        return route.fulfill({ status: 503, json: { message: 'Internal backend text' } });
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      detail.title = 'Changed';
      return route.fulfill({ json: settingsProfileFixture(detail) });
    });
    await page.route('**/api/geography/provinces', (route) => route.fulfill({ json: [] }));
    await page.goto('/settings/profile/edit');
    const title = page.locator('#profile-title');
    await title.fill('Changed');
    const save = page.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
      exact: true,
    });
    const dialog = page.getByRole('dialog', {
      name: locale === 'fa' ? 'تأیید تغییرات' : 'Confirm Changes',
    });
    await save.click();
    await expect(dialog).toBeVisible();
    expect(attempts).toBe(0);
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'لغو' : 'Cancel', exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(save).toBeFocused();
    await expect(title).toHaveValue('Changed');
    expect(attempts).toBe(0);
    await save.click();
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره تغییرات' : 'Save Changes',
      exact: true,
    });
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText(
      tSettingsForms('uncertain', locale === 'fa' ? 'fa' : 'en')
    );
    await expect(confirm).toBeDisabled();
    await expect(title).toHaveValue('Changed');
    await expect(
      page.getByText(
        locale === 'fa'
          ? 'اطلاعات پروفایل با موفقیت به‌روزرسانی شد'
          : 'Profile information updated successfully',
        { exact: true }
      )
    ).toHaveCount(0);
    await dialog
      .getByRole('button', {
        name: tSettingsForms('resetCapture', locale === 'fa' ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await expect(dialog).toBeHidden();
    await expect(title).toHaveValue('Changed');
    await save.click();
    await confirm.click();
    await expect.poll(() => attempts).toBe(2);
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog).not.toContainText('Internal backend text');
    const retry = dialog.getByRole('button', {
      name: tSettingsForms('retryOriginal', locale === 'fa' ? 'fa' : 'en'),
      exact: true,
    });
    await retry.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    try {
      await expect.poll(() => release !== undefined).toBe(true);
      await expect(
        dialog.getByRole('button', { name: locale === 'fa' ? 'لغو' : 'Cancel', exact: true })
      ).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      expect(attempts).toBe(3);
      expect(writes[2]).toEqual(writes[1]);
      expect(writes[0]?.idempotencyKey).not.toBe(writes[1]?.idempotencyKey);
    } finally {
      release?.();
    }
    await expect(dialog).toBeHidden();
    await expect(title).toHaveValue('Changed');
    await expect(save).toBeFocused();
    await page.reload();
    await expect(title).toHaveValue('Changed');
    const language = locale === 'fa' ? 'fa' : 'en';
    const verified = page.locator('[data-slot=profile-locked-identity]');
    const correction = verified.getByRole('link', {
      name: profileCorrectionText('requestIdentityCorrection', language),
      exact: true,
    });
    await expect(verified).toContainText(profileCorrectionText('verifiedIdentityLocked', language));
    await expect(correction).toHaveAttribute(
      'href',
      '/tickets/new?identityCorrectionFor=' + detail.id
    );
    await title.focus();
    // Safari uses Option-Tab to include clickable controls in keyboard navigation.
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(correction).toBeFocused();
    await expect(page.locator('#profile-first-name')).toHaveCount(0);
    await title.fill('Unsaved profile title');
    await correction.click();
    const leave = page.getByRole('dialog', {
      name: profileCorrectionText('leaveForCorrection', language),
    });
    await expect(leave).toBeVisible();
    await leave
      .getByRole('button', {
        name: profileCorrectionText('keepEditingProfile', language),
        exact: true,
      })
      .click();
    await expect(leave).toHaveCount(0);
    await expect(title).toHaveValue('Unsaved profile title');
    await expect(page).toHaveURL('/settings/profile/edit');
  });
}

for (const locale of ['en', 'fa']) {
  test(`address removal warns, preserves main address and protects pending confirmation (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale, settingsProfileId);
    const mainId = '01900000-0000-7000-8000-000000000030';
    const secondId = '01900000-0000-7000-8000-000000000031';
    const addresses = settingsProfileFixture({
      id: settingsProfileId,
      addresses: [true, false].map((mainAddress) => ({
        id: mainAddress ? mainId : secondId,
        provinceId: '01900000-0000-7000-8000-000000000032',
        cityId: '01900000-0000-7000-8000-000000000033',
        fullAddress: mainAddress ? 'Main street' : 'Second street',
        postalCode: '1234567890',
        mainAddress,
      })),
    }).addresses;
    await page.route(`**/api/profiles/${settingsProfileId}/addresses`, (route) =>
      route.fulfill({ json: { addresses } })
    );
    let pending: import('@playwright/test').Route | undefined;
    let writes = 0;
    await page.route(`**/api/profiles/${settingsProfileId}/addresses/${secondId}`, (route) => {
      expect(route.request().method()).toBe('DELETE');
      writes++;
      pending = route;
    });
    await page.goto('/settings/addresses');
    const removeName = locale === 'fa' ? 'حذف' : 'Delete';
    const cancelName = locale === 'fa' ? 'انصراف' : 'Cancel';
    const removeMain = page.getByRole('button', { name: removeName, exact: true }).first();
    await removeMain.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      locale === 'fa' ? 'ابتدا' : 'Set another address as main first'
    );
    await expect(dialog.getByRole('button', { name: removeName, exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(removeMain).toBeFocused();
    const remove = page.getByRole('button', { name: removeName, exact: true }).nth(1);
    await remove.click();
    await expect(dialog).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
    await expect(dialog).toContainText('Second street');
    await expect(dialog).toContainText(
      locale === 'fa'
        ? 'آدرس سفارش‌های قبلی حفظ خواهد شد'
        : 'addresses on existing orders will be retained'
    );
    const cancel = dialog.getByRole('button', { name: cancelName, exact: true });
    await expect(cancel).toBeFocused();
    for (let index = 0; index < 5; index++) {
      await page.keyboard.press('Tab');
      await expect
        .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
        .toBe(true);
    }
    await cancel.click();
    await expect(remove).toBeFocused();
    expect(writes).toBe(0);
    await remove.click();
    const confirm = dialog.getByRole('button', { name: removeName, exact: true });
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale === 'fa' ? 'fa' : 'en', 'destructive');
    await confirm.click();
    await expect.poll(() => writes).toBe(1);
    await expect(confirm).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await pending!.fulfill({ status: 503, json: { message: 'Internal English detail' } });
    const refresh = dialog.getByRole('button', {
      name: tSettingsForms('refreshConfirmation', locale),
      exact: true,
    });
    await expect(dialog.getByRole('alert')).toContainText(tSettingsForms('uncertain', locale));
    await expect(confirm).toBeDisabled();
    await expect(page.getByText('Internal English detail')).toHaveCount(0);
    await refresh.click();
    await expect(dialog.getByRole('alert')).toContainText(
      tSettingsForms('confirmationMismatch', locale)
    );
    expect(writes).toBe(1);
    addresses.splice(1, 1);
    await refresh.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toBe(1);
    await expect(page.getByText('Second street', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Main street', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: locale === 'fa' ? 'مدیریت آدرس‌ها' : 'Manage Addresses',
        exact: true,
      })
    ).toBeFocused();
  });

  test(`address load failure can retry and creation stays with the displayed profile (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale, settingsProfileId);
    const otherProfileId = '01900000-0000-7000-8000-000000000040';
    const provinceId = '01900000-0000-7000-8000-000000000041';
    const cityId = '01900000-0000-7000-8000-000000000042';
    let addresses = settingsProfileFixture({ id: settingsProfileId }).addresses;
    let fail = true;
    let saved: unknown;
    let otherWrites = 0;
    await page.route(`**/api/profiles/${otherProfileId}/addresses`, (route) => {
      if (route.request().method() === 'POST') otherWrites++;
      return route.fulfill({ json: { addresses: [] } });
    });
    await page.route(`**/api/profiles/${settingsProfileId}/addresses`, (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        saved = body;
        addresses = settingsProfileFixture({
          id: settingsProfileId,
          addresses: [
            {
              id: '01900000-0000-7000-8000-000000000043',
              provinceId: body.provinceId,
              cityId: body.cityId,
              fullAddress: body.fullAddress,
              postalCode: body.postalCode,
              mainAddress: true,
            },
          ],
        }).addresses;
        return route.fulfill({ status: 201, json: addresses[0] });
      }
      return route.fulfill(fail ? { status: 503, json: {} } : { json: { addresses } });
    });
    await page.route(`**/api/profiles/${settingsProfileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId: settingsProfileId, canEdit: true } })
    );
    await page.route(
      `**/api/profiles/${settingsProfileId}/addresses/01900000-0000-7000-8000-000000000043`,
      (route) => route.fulfill({ json: addresses[0] })
    );
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: [{ id: provinceId, nameFa: 'استان', nameEn: 'Province' }] })
    );
    await page.route(`**/api/geography/provinces/${provinceId}/cities`, (route) =>
      route.fulfill({
        json: [{ id: cityId, provinceId, nameFa: 'شهر', nameEn: 'City' }],
      })
    );
    await page.goto('/settings/addresses');
    const add = page.getByRole('link', {
      name: locale === 'fa' ? 'افزودن آدرس' : 'Add Address',
      exact: true,
    });
    const loadError = page.getByRole('alert').filter({
      hasText: locale === 'fa' ? 'خطا در بارگذاری آدرس‌ها' : 'Failed to load addresses',
    });
    await expect(loadError).toBeVisible();
    await expect(add).toHaveCount(0);
    fail = false;
    await loadError
      .getByRole('button', { name: locale === 'fa' ? 'تلاش دوباره' : 'Try again', exact: true })
      .click();
    await expect(add).toBeVisible();
    await add.click();
    await expect(page.locator('[data-slot=settings-address-form]')).toBeVisible();
    // A context change elsewhere must not silently retarget this already displayed form.
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          activeProfileId: otherProfileId,
          profiles: [
            settingsProfileFixture({ id: otherProfileId, profileType: 'LEGAL', status: 'ACTIVE' }),
          ],
          hasDefault: true,
        },
      })
    );
    const dialog = page.locator('[data-slot=settings-address-form]');
    await selectAddressLocation(
      page,
      dialog.locator('#addresses-field-1'),
      locale === 'fa' ? 'استان' : 'Province'
    );
    await selectAddressLocation(
      page,
      dialog.locator('#addresses-field-2'),
      locale === 'fa' ? 'شهر' : 'City'
    );
    await dialog.locator('#addresses-field-3').fill('Displayed profile street');
    await dialog.locator('#addresses-field-4').fill('1234567890');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'ذخیره' : 'Save', exact: true })
      .click();
    await expect
      .poll(() => saved)
      .toEqual({
        provinceId,
        cityId,
        fullAddress: 'Displayed profile street',
        postalCode: '1234567890',
        idempotencyKey: expect.stringMatching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/),
      });
    await expect(dialog).toHaveCount(0);
    expect(otherWrites).toBe(0);
  });
}
