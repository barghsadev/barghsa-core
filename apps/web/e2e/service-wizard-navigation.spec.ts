import { wizardLeaveText } from '@barghsa/i18n/form-navigation';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { approveRiskConfirmation, approveSolarRequestReview } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page } from './coverage-fixture';
import { t } from '@barghsa/i18n/app';
import { savedAddressPickerLabels } from '@barghsa/i18n/saved-address-picker';
import { t as workspaceCopy } from '@barghsa/i18n/workspace';
import { tSavingIntake as tSaving } from '@barghsa/i18n/saving-intake';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { tSolar } from '@barghsa/i18n/solar';
import { solarIntakeText } from '@barghsa/i18n/solar-intake';
import { fullNavigation } from './navigation-fixture';
import { scanCriticalMain } from './critical-accessibility';
import { checkChoiceTarget, clickOrTap } from './route-presentation';
import { canPasteGiftCode } from './gift-code-paste';
import { giftCodePasteText } from '@barghsa/i18n/electricity-correction-fields';

type Mode = 'saving' | 'solar';
type Locale = 'en' | 'fa';
const profileId = '11111111-1111-4111-8111-111111111111';
const planId = '22222222-2222-4222-8222-222222222222';
const hardwareId = '33333333-3333-4333-8333-333333333333';
const address = {
  profileId,
  id: '44444444-4444-4444-8444-444444444444',
  fullAddress: 'Saved Site Street',
  postalCode: '1234567890',
  provinceId: '77777777-7777-4777-8777-777777777777',
  cityId: '88888888-8888-4888-8888-888888888888',
  mainAddress: true,
};
const receiptId = '66666666-6666-4666-8666-666666666666';
const path = (mode: Mode) => (mode === 'saving' ? '/savings/orders/new' : '/solar/requests/new');
const solarData = {
  buildingType: 'non_household',
  propertyForm: 'apartment',
  structuralFrame: 'concrete',
  buildingCompletionDate: '',
  totalUnits: '',
  siteCategory: 'industrial',
  installationSurface: 'rooftop',
  usableAreaSqm: '250',
  siteAddressId: address.id,
  siteRelationship: 'owner',
  siteDescription: 'Survey pending',
  gridType: 'off_grid',
  billIdentifier: '',
};
const savingData = {
  planId,
  hardwareId,
  billIdentifier: '1234567890123',
  addressId: address.id,
  giftCode: '',
};
const savingPlan = {
  id: planId,
  title: { en: 'Home plan', fa: 'طرح خانه' },
  description: null,
  price: '100000',
  status: 'active',
  available: true,
  hardware: [
    {
      id: hardwareId,
      title: { en: 'Device', fa: 'دستگاه' },
      description: null,
      price: '200000',
      status: 'active',
    },
  ],
  agreement: {
    versionId: '55555555-5555-4555-8555-555555555555',
    title: 'Terms',
    body: 'Plan terms',
  },
};
const button = (page: Page, key: Parameters<typeof t>[0], locale: Locale) =>
  page.getByRole('button', { name: t(key, locale), exact: true });
const savingReviewButton = (page: Page, locale: Locale) =>
  page.getByRole('button', { name: tSaving('stepReview', locale), exact: true });

async function fixture(
  page: Page,
  mode: Mode,
  locale: Locale,
  savedStep = 1,
  addresses = [address]
) {
  const state = {
    draft: { currentStep: savedStep, data: mode === 'solar' ? solarData : savingData } as {
      currentStep: number;
      data: Record<string, unknown> | null;
    },
    saves: [] as Record<string, unknown>[],
    orders: [] as Record<string, unknown>[],
    reviews: [] as Record<string, unknown>[],
    badSite: false,
    mismatch: false,
    saveStatus: 200,
    saveGate: null as Promise<void> | null,
    orderGate: null as Promise<void> | null,
    reviewGate: null as Promise<void> | null,
    badReview: false,
    invalidOrder: false,
  };
  await page.clock.setFixedTime(new Date('2026-10-02T10:00:00Z'));
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, json: {} }));
  await page.route('**/api/public/branding/config', (r) =>
    r.fulfill({
      json: {
        appTitle: 'Barghsa',
        appTitleFa: 'برق‌آسا',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        slogan: '',
        primaryColor: '#0d6d48',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode: locale === 'fa',
      },
    })
  );
  await page.route('**/api/auth/user', (r) =>
    r.fulfill({
      json: {
        isStaff: false,
        userId: 'buyer',
        requiresTosAcceptance: false,
        navigation: { ...fullNavigation('customer', 'INDIVIDUAL'), profileId },
      },
    })
  );
  await page.route('**/api/invitations/pending', (r) => r.fulfill({ json: { invitations: [] } }));
  await page.route('**/api/user/settings/timezone', (r) =>
    r.fulfill({ json: { timezone: 'Asia/Tehran' } })
  );
  await page.route('**/api/profiles', (r) =>
    r.fulfill({
      json: {
        profiles: [
          {
            id: profileId,
            profileType: 'INDIVIDUAL',
            title: 'Buyer',
            firstName: null,
            lastName: null,
            nationalId: null,
            status: 'ACTIVE',
            isDefault: true,
          },
        ],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/profiles/verification-status', (r) =>
    r.fulfill({
      json: {
        activeProfileId: profileId,
        profileStatus: 'ACTIVE',
        verificationRequired: true,
        isVerified: true,
      },
    })
  );

  await page.route(`**/api/profiles/${profileId}/addresses`, (r) =>
    r.fulfill({ json: { addresses } })
  );
  await page.route('**/api/saving/plans', (r) =>
    r.fulfill({
      json: { plans: [savingPlan] },
    })
  );
  const endpoint = mode === 'saving' ? '/api/saving/orders/draft' : '/api/solar/requests/draft';
  await page.route(`**${endpoint}?*`, async (r) => {
    if (r.request().method() !== 'PUT') return r.fulfill({ json: state.draft });
    const input = r.request().postDataJSON();
    state.saves.push(input);
    await state.saveGate;
    if (state.saveStatus !== 200) return r.fulfill({ status: state.saveStatus, json: {} });
    if (state.mismatch) return r.fulfill({ json: { ...input, data: {} } });
    state.draft = input;
    return r.fulfill({ json: { ...input, updatedAt: '2026-10-02T10:00:00Z' } });
  });
  await page.route('**/api/saving/orders/duplicate', (r) =>
    r.fulfill({ json: { duplicate: false, existingOrderId: null } })
  );
  await page.route('**/api/saving/orders/verify-bill', (r) =>
    r.fulfill({ json: { status: 'verified' } })
  );
  await page.route('**/api/saving/orders/quote', (r) => {
    const input = r.request().postDataJSON();
    const chosen = addresses.find((row) => row.id === input.addressId) ?? address;
    return r.fulfill({
      json: {
        reviewDigest: 'a'.repeat(64),
        plan: { id: planId, title: { en: 'Home plan', fa: 'طرح خانه' } },
        hardware: { id: hardwareId, title: { en: 'Device', fa: 'دستگاه' } },
        billIdentifier: input.billIdentifier,
        address: {
          id: chosen.id,
          province_id: chosen.provinceId,
          city_id: chosen.cityId,
          full_address: chosen.fullAddress,
          postal_code: chosen.postalCode,
        },
        agreement: {
          versionId: '55555555-5555-4555-8555-555555555555',
          title: 'Terms',
          body: 'Plan terms',
        },
        subtotalIrR: '300000',
        discountIrR: '0',
        vatIrR: '0',
        totalIrR: '300000',
        lines: [
          {
            type: 'plan',
            title: { en: 'Plan', fa: 'طرح' },
            amountIrR: '100000',
            discountIrR: '0',
            vatIrR: '0',
          },
        ],
      },
    });
  });
  await page.route(`**/api/wallet/${profileId}`, (r) =>
    r.fulfill({ json: { availableBalance: '500000' } })
  );
  await page.route('**/api/solar/requests/review', async (r) => {
    const input = r.request().postDataJSON();
    const chosen = addresses.find((row) => row.id === input.siteAddressId) ?? address;
    state.reviews.push(input);
    await state.reviewGate;
    return r.fulfill({
      json: {
        hash: 'b'.repeat(64),
        data: {
          submission: state.badReview ? { ...input, profileId: receiptId } : input,
          siteAddress: chosen.fullAddress,
          siteAddressSnapshot: {
            id: state.badSite ? receiptId : chosen.id,
            province_id: chosen.provinceId,
            city_id: chosen.cityId,
            full_address: chosen.fullAddress,
            postal_code: chosen.postalCode,
          },
          agreementVersion: 'solar-construction-request-v1',
          agreementText: 'شرایط ثبت قرارداد را می‌پذیرم.',
          createsContract: false,
          createsInvoice: false,
        },
      },
    });
  });
  await page.route(
    mode === 'saving' ? '**/api/saving/orders' : '**/api/solar/requests',
    async (r) => {
      if (r.request().method() !== 'POST') return r.fulfill({ json: { requests: [] } });
      state.orders.push(r.request().postDataJSON());
      await state.orderGate;
      return r.fulfill({
        status: 201,
        json:
          mode === 'saving'
            ? { savingOrderId: state.invalidOrder ? 'invalid' : receiptId }
            : { requestId: state.invalidOrder ? 'invalid' : receiptId },
      });
    }
  );
  return state;
}
const input = (page: Page, mode: Mode, locale: Locale) =>
  mode === 'solar'
    ? page.locator('#solar-area')
    : page.getByLabel(tSaving('billIdentifier', locale), { exact: true });
async function open(page: Page, mode: Mode, locale: Locale, touchControls = false) {
  await page.goto(path(mode));
  if (mode === 'saving') {
    const confirmation = page.getByLabel(tSaving('confirmHardware', locale), { exact: true });
    const next = button(page, 'electricity.order.next', locale);
    if (touchControls) {
      await checkChoiceTarget(confirmation);
      await clickOrTap(next);
    } else {
      await confirmation.check();
      await next.click();
    }
  }
  await expect(input(page, mode, locale)).toBeVisible();
}

for (const mode of ['saving', 'solar'] as const)
  for (const locale of ['en', 'fa'] as const)
    test(`${mode} searches saved addresses and carries the chosen replacement into review (${locale})`, async ({
      page,
    }) => {
      const target = {
        ...address,
        id: '92000000-0000-4000-8000-000000000003',
        fullAddress: 'West warehouse',
        postalCode: '7890123456',
        mainAddress: false,
      };
      const state = await fixture(page, mode, locale, mode === 'saving' ? 2 : 1, [
        address,
        {
          ...target,
          id: '92000000-0000-4000-8000-000000000001',
          fullAddress: 'North workshop',
          postalCode: '3456789012',
        },
        {
          ...target,
          id: '92000000-0000-4000-8000-000000000002',
          fullAddress: 'East branch',
          postalCode: '4567890123',
        },
        target,
      ]);
      const addressField = mode === 'saving' ? 'addressId' : 'siteAddressId';
      state.draft.data = {
        ...state.draft.data,
        [addressField]: '92000000-0000-4000-8000-000000000004',
      };
      await open(page, mode, locale);
      const picker = page.getByRole('combobox', {
        name: mode === 'saving' ? tSaving('chooseAddress', locale) : tSolar('address', locale),
        exact: true,
      });
      const next =
        mode === 'saving'
          ? savingReviewButton(page, locale)
          : button(page, 'electricity.order.next', locale);
      await expect(picker).toHaveValue('');
      await expect(picker).toHaveAccessibleDescription(
        mode === 'saving'
          ? workspaceCopy('electricity.order.savedAddressUnavailable', locale)
          : solarIntakeText('savedAddressUnavailable', locale)
      );
      await expect(picker).toHaveAttribute('aria-invalid', 'true');
      await expect(picker).toBeFocused();
      await expect(next).toBeDisabled();
      await picker.fill('missing address');
      await expect(
        page.getByText(savedAddressPickerLabels(locale).noMatches, { exact: true })
      ).toBeVisible();
      await picker.fill(locale === 'fa' ? '۷۸۹۰۱۲۳۴۵۶' : target.postalCode);
      await expect(page.getByRole('option')).toHaveCount(1);
      await expect(
        page.getByRole('option', { name: target.fullAddress, exact: true })
      ).toBeVisible();
      await picker.press('Enter');
      const selectedAddress = page.locator(
        mode === 'saving' ? '#saving-saved-address-address' : '#solar-site-address-id-address'
      );
      await expect(picker).toHaveValue('');
      await expect(selectedAddress).toContainText(target.fullAddress);
      await expect(picker).toHaveAccessibleDescription(new RegExp(target.fullAddress));
      await expect(picker).toHaveAccessibleDescription(new RegExp(target.postalCode));
      await expect(next).toBeEnabled();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
      await next.click();
      if (mode === 'solar') {
        await page
          .getByRole('checkbox', { name: tSolar('agreement', locale), exact: true })
          .check();
        await page
          .getByRole('button', { name: tSolar('reviewTitle', locale), exact: true })
          .click();
      }
      const reviewAddress = page.locator(
        mode === 'saving' ? '[data-review-section=address]' : '[data-review-section=property]'
      );
      await expect(reviewAddress.getByText(target.fullAddress, { exact: true })).toBeVisible();
      expect(state.saves.at(-1)?.data).toMatchObject({ [addressField]: target.id });
      expect(state.orders).toEqual([]);
    });

for (const locale of ['en', 'fa'] as const)
  test(`saving retries profile and plan intake and addresses without writing (${locale})`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-10-02T10:00:00Z') });
    const state = await fixture(page, 'saving', locale);
    let plans = 0;
    let addresses = 0;
    let addressWrites = 0;
    await page.route('**/api/saving/plans', (route) => {
      plans++;
      if (plans === 2) return route.fulfill({ json: { plans: [null] } });
      if (plans > 2) return route.fallback();
    });
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (route.request().method() !== 'GET') {
        addressWrites++;
        return route.fallback();
      }
      addresses++;
      if (addresses === 2)
        return route.fulfill({
          json: {
            addresses: [{ ...address, profileId: receiptId, fullAddress: 'Foreign address' }],
          },
        });
      if (addresses > 2) return route.fulfill({ json: { addresses: [] } });
    });
    await page.goto(`${path('saving')}?step=1`);
    const next = button(page, 'electricity.order.next', locale);
    const alert = (key: string) =>
      page.getByRole('alert').filter({ hasText: tSaving(key, locale) });
    const retry = (key: string) =>
      alert(key).getByRole('button', { name: tSaving('retry', locale), exact: true });

    await expect.poll(() => plans).toBe(1);
    await expect(next).toHaveCount(0);
    await page.clock.fastForward(15_001);
    await expect(alert('intakeLoadError')).toBeVisible();
    await expect(alert('profileRequired')).toHaveCount(0);
    expect(addresses).toBe(0);
    await retry('intakeLoadError').click();
    await expect.poll(() => plans).toBe(2);
    await expect(alert('intakeLoadError')).toBeVisible();
    await expect(next).toHaveCount(0);
    expect(addresses).toBe(0);
    await retry('intakeLoadError').click();
    await expect.poll(() => addresses).toBe(1);
    await expect(next).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(alert('addressLoadError')).toBeVisible();
    await expect(next).toBeDisabled();
    expect(plans).toBe(3);
    expect(addresses).toBe(1);
    await retry('addressLoadError').click();
    await expect.poll(() => addresses).toBe(2);
    await expect(alert('addressLoadError')).toBeVisible();
    await expect(page.getByText('Foreign address', { exact: true })).toHaveCount(0);
    await expect(next).toBeDisabled();
    await retry('addressLoadError').click();
    await expect.poll(() => addresses).toBe(3);
    await expect(next).toBeEnabled();
    expect(state.saves).toHaveLength(0);
    expect(state.orders).toHaveLength(0);
    expect(addressWrites).toBe(0);
    expect(plans).toBe(3);

    await page.getByLabel(tSaving('confirmHardware', locale), { exact: true }).check();
    await next.click();
    await expect(
      page.getByText(tSaving('noSavedAddresses', locale), { exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: tSaving('newAddress', locale) })).toBeEnabled();
    await expect(savingReviewButton(page, locale)).toBeDisabled();
    expect(state.orders).toHaveLength(0);
    expect(addressWrites).toBe(0);
  });

test('saving shows the empty catalogue before requesting a private draft or addresses', async ({
  page,
}) => {
  const state = await fixture(page, 'saving', 'en');
  let privateReads = 0;
  await page.route('**/api/saving/plans', (route) => route.fulfill({ json: { plans: [] } }));
  await page.route(
    (url) =>
      url.pathname === '/api/saving/orders/draft' ||
      url.pathname === `/api/profiles/${profileId}/addresses`,
    (route) => {
      privateReads++;
      return route.fallback();
    }
  );
  await page.goto(path('saving'));
  await expect(page.getByText(tSaving('empty', 'en'), { exact: true })).toBeVisible();
  await expect(button(page, 'electricity.order.next', 'en')).toHaveCount(0);
  expect(privateReads).toBe(0);
  expect(state.saves).toHaveLength(0);
  expect(state.orders).toHaveLength(0);
});

for (const locale of ['en', 'fa'] as const)
  test(`saving dependent address recovery validates the saved city acknowledgement (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'saving', locale);
    const provinceId = '77777777-7777-4777-8777-777777777777';
    const cityId = '88888888-8888-4888-8888-888888888888';
    let valid = false;
    let saved: typeof address | null = null;
    await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId, canEdit: true } })
    );
    const writes: Record<string, unknown>[] = [];
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: [{ id: provinceId, nameFa: 'تهران', nameEn: 'Tehran' }] })
    );
    await page.route(`**/api/geography/provinces/${provinceId}/cities`, (route) =>
      route.fulfill({
        status: valid ? 200 : 503,
        json: [{ id: cityId, provinceId, nameFa: 'تهران', nameEn: 'Tehran' }],
      })
    );
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (route.request().method() !== 'POST')
        return route.fulfill({ json: { addresses: saved ? [address, saved] : [address] } });
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 2) return;
      const row = {
        id: receiptId,
        ...body,
        profileId,
        cityId: writes.length === 1 ? 'wrong-city' : cityId,
        mainAddress: false,
        createdAt: '2026-10-06T10:00:00Z',
        updatedAt: '2026-10-06T10:00:00Z',
      };
      if (writes.length === 3) saved = row;
      return route.fulfill({ status: 201, json: row });
    });
    await open(page, 'saving', locale);
    await page.getByRole('button', { name: tSaving('newAddress', locale), exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/addresses\/new/);
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-1'),
      locale === 'fa' ? 'تهران' : 'Tehran'
    );
    const city = page.locator('#addresses-field-2');
    await expect(
      page.getByRole('button', { name: t('settings.addresses.retry', locale), exact: true })
    ).toBeVisible();
    await expect(city).toBeDisabled();
    await page.locator('#addresses-field-3').fill('Retained new address');
    const postal = page.locator('#addresses-field-4');
    await postal.fill(locale === 'fa' ? '۲۳۴۵۶ – ۷۸۹۰۱' : '23456-78901');
    await expect(postal).toHaveValue(locale === 'fa' ? '۲۳۴۵۶۷۸۹۰۱' : '2345678901');
    const save = page.getByRole('button', {
      name: addressWorkspaceText('saveAndReturn', locale),
      exact: true,
    });
    await expect(save).toBeDisabled();
    valid = true;
    await page
      .getByRole('button', { name: t('settings.addresses.retry', locale), exact: true })
      .click();
    await city.fill(locale === 'fa' ? 'Teh' : 'تهر');
    const cityName = locale === 'fa' ? 'تهران' : 'Tehran';
    await expect(page.getByRole('option', { name: cityName, exact: true })).toBeVisible();
    await city.press('Enter');
    await expect(city).toHaveValue(cityName);
    await save.click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(page.locator('#addresses-field-3')).toHaveValue('Retained new address');
    await expect(savingReviewButton(page, locale)).toHaveCount(0);
    await expect(save).toBeDisabled();
    const retry = page.getByRole('button', {
      name: tSettingsForms('retryOriginal', locale),
      exact: true,
    });
    await page.clock.install();
    await retry.click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(retry).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(retry).toBeEnabled();
    await expect(page.locator('#addresses-field-3')).toHaveValue('Retained new address');
    expect(writes).toHaveLength(2);
    await retry.click();
    await expect(page.locator('#addresses-field-2')).toHaveCount(0);
    await expect(page).toHaveURL(/\/savings\/orders\/new\?step=2$/);
    await expect(page.locator(`input[name="addressId"][value="${receiptId}"]`)).toBeChecked();
    await expect(page.locator('#saving-address-title')).toBeFocused();
    await expect(page.locator('main')).toContainText('Retained new address');
    expect(writes).toHaveLength(3);
    expect(writes[0]).toEqual({
      provinceId,
      cityId,
      fullAddress: 'Retained new address',
      postalCode: '2345678901',
      idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[2]).toEqual(writes[0]);
    expect(state.orders).toHaveLength(0);
  });
async function leave(page: Page, mode: Mode) {
  await page
    .locator(`main a[href="${mode === 'saving' ? '/savings' : '/solar/requests'}"]`)
    .last()
    .click();
}
const wizardDialogButton = (
  page: Page,
  key: Parameters<typeof wizardLeaveText>[0],
  locale: Locale
) =>
  page.getByRole('dialog').getByRole('button', { name: wizardLeaveText(key, locale), exact: true });
const solarReviewButton = (page: Page, locale: Locale) =>
  page.getByRole('button', { name: tSolar('reviewTitle', locale), exact: true });
async function review(page: Page, mode: Mode, locale: Locale, touchControls = false) {
  await open(page, mode, locale, touchControls);
  const activate = touchControls ? clickOrTap : (control: Locator) => control.click();
  const check = touchControls ? checkChoiceTarget : (control: Locator) => control.check();
  if (mode === 'saving') {
    await activate(savingReviewButton(page, locale));
    await check(page.getByLabel(tSaving('acceptAgreement', locale), { exact: true }));
    await check(page.getByLabel(tSaving('submitForReview', locale), { exact: true }));
  } else {
    await activate(button(page, 'electricity.order.next', locale));
    await check(page.getByLabel(tSolar('agreement', locale), { exact: true }));
    await activate(solarReviewButton(page, locale));
  }
}

test('saving recovers when a gift code expires at submission', async ({ page }) => {
  const locale = 'fa';
  const code = 'SUMMER-10';
  const state = await fixture(page, 'saving', locale);
  state.draft.data = { ...state.draft.data, giftCode: code };
  const rejected: Record<string, unknown>[] = [];
  await page.route('**/api/saving/orders', (route) => {
    const body = route.request().postDataJSON();
    if (body.giftCode !== code) return route.fallback();
    rejected.push(body);
    return route.fulfill({
      status: 400,
      json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] } },
    });
  });
  await review(page, 'saving', locale);
  const giftSummary = page.locator('#saving-gift-details');
  const consent = page.getByLabel(tSaving('acceptAgreement', locale), { exact: true });
  const staffReview = page.getByLabel(tSaving('submitForReview', locale), { exact: true });
  const submit = page.getByRole('button', { name: tSaving('submit', locale), exact: true });
  await giftSummary.click();
  const gift = page.getByRole('textbox', { name: tSaving('giftCode', locale), exact: true });
  expect(await canPasteGiftCode(gift, 'SUMMER-GIFT-'.repeat(9))).toBe(false);
  await expect(gift).toHaveValue(code);
  await expect(gift).toHaveAccessibleDescription(new RegExp(giftCodePasteText[locale]));
  await page.getByRole('button', { name: tSaving('apply', locale), exact: true }).click();
  await giftSummary.click();
  await consent.check();
  await staffReview.check();
  await approveRiskConfirmation(page, locale, 'financial');
  const savedDraftCount = state.saves.length;
  await submit.click();
  await expect(giftSummary).toBeFocused();
  await expect(giftSummary).toHaveAccessibleDescription(
    `${code} ${workspaceCopy('electricity.order.giftQuoteRejected', locale)}`
  );
  await expect(consent).not.toBeChecked();
  await expect(staffReview).not.toBeChecked();
  await expect(submit).toBeDisabled();
  expect(rejected).toHaveLength(1);
  expect(state.orders).toHaveLength(0);
  const quote = page.waitForRequest('**/api/saving/orders/quote');
  await page.getByRole('button', { name: 'پاک کردن کد', exact: true }).click();
  expect((await quote).postDataJSON()).not.toHaveProperty('giftCode');
  await expect(submit).toBeDisabled();
  await consent.check();
  await staffReview.check();
  await approveRiskConfirmation(page, locale, 'financial');
  await submit.click();
  await expect(page).toHaveURL(new RegExp(`/savings/orders/${receiptId}$`));
  expect(state.orders).toHaveLength(1);
  expect(state.orders[0]).not.toHaveProperty('giftCode');
  expect(state.orders[0]!.idempotencyKey).not.toBe(rejected[0]!.idempotencyKey);
  expect(state.saves).toHaveLength(savedDraftCount);
});

for (const locale of ['en', 'fa'] as const) {
  test(`solar renews a property review directly and revisits the connection for a changed site (${locale})`, async ({
    page,
  }) => {
    const alternate = {
      ...address,
      id: '94000000-0000-4000-8000-000000000001',
      fullAddress: 'Riverside installation',
      postalCode: '2345678901',
      mainAddress: false,
    };
    const state = await fixture(page, 'solar', locale, 1, [address, alternate]);
    await review(page, 'solar', locale);
    await expect(page).toHaveURL(/step=3$/);
    const reviewedSite = page.locator('[data-review-section=property]');
    await expect(reviewedSite).toContainText(address.fullAddress);
    await page.locator('[data-review-section=property-details]').getByRole('button').click();
    await expect(page).toHaveURL(/step=1$/);
    await expect(page.locator('input[name=buildingType]:checked')).toBeFocused();
    const area = page.locator('#solar-area');
    await area.fill(locale === 'fa' ? '۳۲۰' : '320');
    const refreshReview = solarReviewButton(page, locale);
    state.badSite = true;
    let releaseReview!: () => void;
    state.reviewGate = new Promise<void>((resolve) => (releaseReview = resolve));
    try {
      await refreshReview.click();
      await expect.poll(() => state.reviews.length).toBe(2);
      await expect(page).toHaveURL(/step=1$/);
      await expect(area).toBeDisabled();
      expect(state.orders).toEqual([]);
    } finally {
      releaseReview();
      state.reviewGate = null;
    }
    await expect(page.getByRole('alert')).toContainText(
      solarIntakeText('reviewUnavailable', locale)
    );
    await expect(area).toHaveValue('320');
    expect(state.reviews[1]).toMatchObject({
      usableAreaSqm: 320,
      siteAddressId: address.id,
      gridType: 'off_grid',
      agreementAccepted: true,
    });
    state.badSite = false;
    await refreshReview.click();
    await expect(page).toHaveURL(/step=3$/);
    await expect(reviewedSite).toContainText(address.fullAddress);
    expect(state.reviews[2]).toEqual(state.reviews[1]);
    expect(state.saves.at(-1)?.currentStep).toBe(4);

    await reviewedSite.getByRole('button').click();
    await expect(page).toHaveURL(/step=1$/);
    const site = page.locator('#solar-site-address-id');
    await expect(site).toBeFocused();
    await site.selectOption(alternate.id);
    await expect(solarReviewButton(page, locale)).toHaveCount(0);
    await button(page, 'electricity.order.next', locale).click();
    await expect(page).toHaveURL(/step=2$/);
    await expect(page.getByRole('radiogroup', { name: tSolar('gridType', locale) })).toBeVisible();
    expect(state.reviews).toHaveLength(3);
    expect(state.orders).toEqual([]);
  });

  test(`solar review edits focus the connection choice and consent separately (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'solar', locale);
    await review(page, 'solar', locale);

    await page.locator('[data-review-section=grid]').getByRole('button').press('Enter');
    await expect(page).toHaveURL(/step=2$/);
    await expect(page.locator('input[name=gridType]:checked')).toBeFocused();
    const consent = page.getByLabel(tSolar('agreement', locale), { exact: true });
    await expect(consent).toBeChecked();
    await solarReviewButton(page, locale).click();
    await expect(page).toHaveURL(/step=3$/);

    await page.locator('[data-review-section=agreement]').getByRole('button').press('Enter');
    await expect(page).toHaveURL(/step=2$/);
    await expect(consent).toBeFocused();
    await consent.press('Space');
    await expect(consent).not.toBeChecked();
    await solarReviewButton(page, locale).click();
    await expect(consent).toBeFocused();
    await expect(consent).toHaveAccessibleDescription(solarIntakeText('acceptAgreement', locale));
    expect(state.reviews).toHaveLength(2);
    expect(state.orders).toEqual([]);
  });

  test(`solar keeps staff review available when the wallet read fails (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'solar', locale);
    const reads: string[] = [];
    await page.route(`**/api/wallet/${profileId}`, (route) => {
      reads.push(route.request().method());
      return route.fulfill(
        reads.length === 1 ? { status: 503 } : { json: { balance: '2500000', currency: 'IRR' } }
      );
    });
    await review(page, 'solar', locale);
    await expect(page.getByText(tSolar('reviewNoContractInvoice', locale))).toBeVisible();
    const balance = page.getByTestId('order-wallet-balance');
    await expect(balance.getByRole('status')).toHaveText(
      workspaceCopy('wallet.funding.unavailable', locale)
    );
    await expect(balance.getByRole('link')).toHaveCount(0);
    const submit = page.getByRole('button', { name: tSolar('submit', locale), exact: true });
    await expect(submit).toBeDisabled();
    await approveSolarRequestReview(page, locale);
    await expect(submit).toBeEnabled();
    await balance
      .getByRole('button', { name: workspaceCopy('wallet.funding.refresh', locale) })
      .press('Enter');
    await expect(balance.getByRole('status')).toContainText(
      new Intl.NumberFormat(locale).format(2500000)
    );
    await expect(submit).toBeEnabled();
    expect(reads).toEqual(['GET', 'GET']);
    expect(state.orders).toEqual([]);
  });
}

for (const locale of ['en', 'fa'] as const)
  test(`saving retries stalled duplicate and quote reads without submitting (${locale})`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-10-02T10:00:00Z') });
    const state = await fixture(page, 'saving', locale);
    const duplicates: unknown[] = [];
    const quotes: unknown[] = [];
    await page.route('**/api/saving/orders/duplicate', (route) => {
      duplicates.push(route.request().postDataJSON());
      if (duplicates.length > 1) return route.fallback();
    });
    await page.route('**/api/saving/orders/quote', (route) => {
      quotes.push(route.request().postDataJSON());
      if (quotes.length > 1) return route.fallback();
    });
    await open(page, 'saving', locale);
    const bill = input(page, 'saving', locale);
    const next = savingReviewButton(page, locale);
    await expect.poll(() => duplicates.length).toBe(1);
    const billBefore = await bill.inputValue();
    await expect(next).toBeDisabled();
    await page.clock.fastForward(15_001);
    const duplicateError = page
      .getByRole('alert')
      .filter({ hasText: tSaving('duplicateCheckError', locale) });
    await expect(duplicateError).toBeVisible();
    await expect(next).toBeDisabled();
    expect(duplicates).toHaveLength(1);
    await duplicateError
      .getByRole('button', { name: tSaving('retry', locale), exact: true })
      .click();
    await expect(next).toBeEnabled();
    await expect(bill).toHaveValue(billBefore);
    expect(duplicates).toEqual([duplicates[0], duplicates[0]]);
    await next.click();
    await expect.poll(() => quotes.length).toBe(1);
    const submit = page.getByRole('button', { name: tSaving('submit', locale), exact: true });
    await expect(submit).toBeDisabled();
    await page.clock.fastForward(15_001);
    const quoteError = page.getByRole('alert').filter({ hasText: tSaving('quoteError', locale) });
    await expect(quoteError).toBeVisible();
    await expect(submit).toBeDisabled();
    const price = page.locator('[data-review-section=price]');
    const total = price.getByText(tSaving('total', locale), { exact: true });
    await expect(total).toHaveCount(0);
    await expect(page.locator('[data-review-section=plan]')).toContainText(
      locale === 'fa' ? 'طرح خانه' : 'Home plan'
    );
    await expect(page.locator('[data-review-section=hardware]')).toContainText(
      locale === 'fa' ? 'دستگاه' : 'Device'
    );
    await expect(page.locator('[data-review-section=bill]')).toContainText(billBefore);
    await expect(page.locator('[data-review-section=address]')).toContainText(address.postalCode);
    const agreementGroup = page.locator('[data-review-group=agreement]');
    const agreement = agreementGroup.getByLabel(tSaving('acceptAgreement', locale), {
      exact: true,
    });
    const agreementHelp = agreementGroup.getByText(tSaving('agreementAfterQuote', locale), {
      exact: true,
    });
    await expect(agreement).toBeDisabled();
    await expect(agreementHelp).toBeVisible();
    expect(quotes).toHaveLength(1);
    await quoteError.getByRole('button', { name: tSaving('retry', locale), exact: true }).click();
    await expect(quoteError).toHaveCount(0);
    await expect(total).toBeVisible();
    await expect(agreementHelp).toHaveCount(0);
    await expect(agreement).not.toBeChecked();
    const breakdown = price.getByText(tSaving('priceBreakdown', locale), { exact: true });
    await expect(price.getByText(tSaving('subtotal', locale), { exact: true })).toBeHidden();
    await breakdown.click();
    await expect(price.getByText(tSaving('subtotal', locale), { exact: true })).toBeVisible();
    await agreement.check();
    await page.getByLabel(tSaving('submitForReview', locale), { exact: true }).check();
    await approveRiskConfirmation(page, locale, 'financial');
    await expect(submit).toBeEnabled();
    expect(quotes).toEqual([quotes[0], quotes[0]]);
    expect(quotes[0]).toMatchObject({
      billIdentifier: billBefore,
      installationAddressId: address.id,
    });
    expect(state.orders).toHaveLength(0);
  });

for (const locale of ['en', 'fa'] as const)
  test(`saving catalogue search keeps the current plan and equipment (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'saving', locale);
    const opposite = locale === 'en' ? 'fa' : 'en';
    const deviceTitle = { en: 'Industrial load relay', fa: 'رله صنعتی بار' };
    const planTitle = { en: 'Commercial energy audit', fa: 'ممیزی انرژی تجاری' };
    const planDescription = {
      en: 'Measure weeknight use and compare demand across operating shifts. Includes a site visit, a written assessment, and a follow-up call to review the findings. Final report includes a load map.',
      fa: 'مصرف برق شبانه را ثبت کنید و مصرف شیفت‌های کاری را مقایسه کنید. این طرح شامل بازدید، گزارش مکتوب و تماس برای بررسی نتایج است. نقشه بار در گزارش نهایی ارائه می‌شود.',
    };
    const deviceDescription = {
      en: 'The relay monitors the main supply and reports demand to the gateway. Installation requires room in the electrical cabinet and a nearby wired connection. The enclosure is weatherproof.',
      fa: 'رله مصرف برق ورودی ساختمان را ثبت می‌کند و داده‌ها را به درگاه می‌فرستد. برای نصب به فضای آزاد در تابلو برق و اتصال سیمی در نزدیکی محل نیاز است. جعبه دستگاه ضدآب است.',
    };
    const device = {
      ...savingPlan.hardware[0]!,
      id: '33333333-3333-4333-8333-333333333334',
      title: deviceTitle,
      description: deviceDescription,
      stock_tracking: true,
      available_count: 0,
    };
    const expandedPlan = {
      ...savingPlan,
      hardware: [
        ...savingPlan.hardware,
        device,
        ...Array.from({ length: 3 }, (_, index) => ({
          ...device,
          id: `33333333-3333-4333-8333-33333333334${index}`,
          title: { en: `Controller ${index}`, fa: `کنترل‌گر ${index}` },
          description: null,
          available_count: 2,
        })),
      ],
    };
    const otherPlan = {
      ...savingPlan,
      id: '22222222-2222-4222-8222-222222222223',
      title: planTitle,
      description: planDescription,
    };
    await page.route('**/api/saving/plans', (route) =>
      route.fulfill({
        json: {
          plans: [
            expandedPlan,
            otherPlan,
            ...Array.from({ length: 3 }, (_, index) => ({
              ...otherPlan,
              id: `22222222-2222-4222-8222-22222222223${index}`,
              title: { en: `Plan ${index}`, fa: `طرح ${index}` },
              description: null,
            })),
          ],
        },
      })
    );
    await page.goto('/savings/orders/new');
    const plans = page.getByRole('radiogroup', {
      name: tSaving('choosePlan', locale),
      exact: true,
    });
    const currentPlan = plans.getByRole('radio', { name: new RegExp(savingPlan.title[locale]) });
    const planSearch = page.getByRole('searchbox', { name: tSaving('searchPlans', locale) });
    await expect(currentPlan).toBeChecked();
    await planSearch.fill(planTitle[opposite].split(' ').reverse().join(' '));
    await expect(plans.getByRole('radio')).toHaveCount(2);
    await expect(currentPlan).toBeChecked();
    const alternatePlan = plans.getByRole('radio', { name: new RegExp(planTitle[locale]) });
    await expect(alternatePlan).toBeVisible();
    const planDetails = plans.getByLabel(
      `${tSaving('fullDescription', locale)} · ${planTitle[locale]}`,
      { exact: true }
    );
    const planBody = plans.locator('details > p');
    await expect(planBody).toBeHidden();
    await planDetails.press('Enter');
    await expect(planBody).toBeVisible();
    await expect(planBody).toHaveText(planDescription[locale]);
    await expect(alternatePlan).not.toBeChecked();
    await planDetails.press('Space');
    await expect(planBody).toBeHidden();
    await planSearch.fill(opposite === 'fa' ? 'نقشه بار' : 'load map');
    await expect(plans.getByRole('radio')).toHaveCount(2);
    const equipment = page.getByRole('radiogroup', {
      name: tSaving('chooseHardware', locale),
      exact: true,
    });
    const currentDevice = equipment.getByRole('radio', {
      name: new RegExp(savingPlan.hardware[0]!.title[locale]),
    });
    const deviceSearch = page.getByRole('searchbox', { name: tSaving('searchEquipment', locale) });
    await deviceSearch.fill(deviceTitle[opposite]);
    await expect(equipment.getByRole('radio')).toHaveCount(2);
    await expect(currentDevice).toBeChecked();
    await expect(
      equipment.getByRole('radio', { name: new RegExp(deviceTitle[locale]) })
    ).toBeDisabled();
    const deviceDetails = equipment.getByLabel(
      `${tSaving('fullDescription', locale)} · ${deviceTitle[locale]}`,
      { exact: true }
    );
    await deviceDetails.press('Enter');
    await expect(equipment.locator('details > p')).toHaveText(deviceDescription[locale]);
    await expect(equipment.locator('details > p')).toBeVisible();
    await expect(currentDevice).toBeChecked();
    await deviceSearch.fill('???');
    await expect(
      page.getByText(tSaving('noMatchingEquipment', locale), { exact: true })
    ).toBeVisible();
    await expect(currentDevice).toBeChecked();
    await deviceSearch.press('Enter');
    expect(state.saves).toEqual([]);
    expect(state.orders).toEqual([]);
    await plans.getByRole('radio', { name: new RegExp(planTitle[locale]) }).check();
    await expect(deviceSearch).toHaveCount(0);
    await expect(
      page.getByRole('checkbox', { name: tSaving('confirmHardware', locale) })
    ).not.toBeChecked();
  });

test('saving distinguishes blocked and acknowledged duplicates and allows manual bill review', async ({
  page,
}) => {
  const locale = 'en';
  const state = await fixture(page, 'saving', locale);
  const supportBill = '1234567890';
  const warnedBill = '1234567891';
  await page.route('**/api/saving/orders/duplicate', (route) => {
    const { billIdentifier } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        duplicate: true,
        preventActiveDuplicates: billIdentifier !== warnedBill,
        existingOrderId: billIdentifier === supportBill ? null : receiptId,
      },
    });
  });
  const verifications: unknown[] = [];
  await page.route('**/api/saving/orders/verify-bill', (route) => {
    verifications.push(route.request().postDataJSON());
    return verifications.length === 1 ? route.fulfill({ status: 503, json: {} }) : route.fallback();
  });
  await open(page, 'saving', locale);
  const next = savingReviewButton(page, locale);
  const bill = input(page, 'saving', locale);
  const verify = page.getByRole('button', { name: tSaving('verifyBill', locale), exact: true });
  const acknowledgement = page.getByLabel(tSaving('acknowledgeDuplicate', locale));
  await expect(page.getByText(tSaving('duplicateOrder', locale), { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: tSaving('openExisting', locale) })).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(acknowledgement).toHaveCount(0);
  await bill.fill(supportBill);
  await expect(page.getByText(tSaving('duplicateSupport', locale), { exact: true })).toBeVisible();
  await expect(next).toBeDisabled();
  await verify.click();
  await expect(page.getByText(tSaving('manualReview', locale), { exact: true })).toBeVisible();
  await expect(bill).toHaveValue(supportBill);
  await verify.click();
  await expect(page.getByText(tSaving('verified', locale), { exact: true })).toBeVisible();
  await bill.fill(warnedBill);
  await expect(
    page.getByText(tSaving('duplicateAllowedNotice', locale), { exact: true })
  ).toBeVisible();
  await expect(next).toBeDisabled();
  await acknowledgement.check();
  await expect(next).toBeEnabled();
  await bill.fill(supportBill);
  await expect(page.getByText(tSaving('duplicateSupport', locale), { exact: true })).toBeVisible();
  await expect(next).toBeDisabled();
  expect(verifications).toEqual([
    { profileId, billIdentifier: supportBill },
    { profileId, billIdentifier: supportBill },
  ]);
  expect(state.orders).toHaveLength(0);
});

test('optional saving bill verification lets customers edit and continue to review', async ({
  page,
}) => {
  const locale = 'en';
  const state = await fixture(page, 'saving', locale);
  const completed: string[] = [];
  const checks = new Map<string, () => void>();
  await page.route('**/api/saving/orders/verify-bill', async (route) => {
    const body = route.request().postDataJSON();
    expect(body.profileId).toBe(profileId);
    await new Promise<void>((resolve) => checks.set(body.billIdentifier, resolve));
    await route.fulfill({ json: { status: 'verified' } }).catch(() => undefined);
    completed.push(body.billIdentifier);
  });

  try {
    await open(page, 'saving', locale);
    const bill = input(page, 'saving', locale);
    const next = savingReviewButton(page, locale);
    const check = page.getByRole('button', { name: tSaving('verifyBill', locale), exact: true });
    const originalBill = savingData.billIdentifier;
    const revisedBill = '1234567890456';
    const verified = page.getByText(tSaving('verified', locale), { exact: true });
    await expect(next).toBeEnabled();
    expect(checks.size).toBe(0);
    await check.click();
    await expect.poll(() => checks.has(originalBill)).toBe(true);
    await expect(next).toBeEnabled();
    await expect(bill).toBeEditable();
    await bill.fill('12345-67890-4567');
    await expect(bill).toHaveValue('12345678904567');
    await expect(bill).toHaveAttribute('aria-invalid', 'true');
    await next.click();
    await expect(bill).toBeFocused();
    await expect(page).toHaveURL(/step=2$/);
    await page
      .getByRole('button', { name: t('electricity.order.saveDraft', locale), exact: true })
      .click();
    await expect
      .poll(() => state.saves.at(-1))
      .toMatchObject({
        currentStep: 3,
        data: { billIdentifier: '12345678904567' },
      });
    await bill.fill('12345-67890-456');
    await expect(bill).toHaveValue(revisedBill);
    checks.get(originalBill)?.();
    await expect.poll(() => completed.includes(originalBill)).toBe(true);
    await expect(verified).toHaveCount(0);
    await check.click();
    await expect.poll(() => checks.has(revisedBill)).toBe(true);
    await next.click();
    await expect(page.locator('[data-review-section=bill]')).toContainText(revisedBill);
    expect(state.saves.at(-1)).toMatchObject({ data: { billIdentifier: revisedBill } });
    expect(state.orders).toHaveLength(0);
  } finally {
    for (const release of checks.values()) release();
  }
});

for (const locale of ['en', 'fa'] as const) {
  test(`saving proposes the sole available device without confirming it (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'saving', locale);
    const outOfStock = {
      ...savingPlan.hardware[0]!,
      id: 'ae000000-0000-4000-8000-000000000001',
      stock_tracking: true,
      available_count: 0,
    };
    const inactive = {
      ...savingPlan.hardware[0]!,
      id: 'ae000000-0000-4000-8000-000000000002',
      status: 'inactive',
    };
    await page.route('**/api/saving/plans', (route) =>
      route.fulfill({
        json: {
          plans: [{ ...savingPlan, hardware: [...savingPlan.hardware, outOfStock, inactive] }],
        },
      })
    );
    state.draft = { currentStep: 1, data: null };
    const next = page.getByRole('button', { name: tSaving('next', locale), exact: true });
    const confirmation = page.getByRole('checkbox', {
      name: tSaving('confirmHardware', locale),
      exact: true,
    });
    const choice = (id: string) => page.locator(`input[name=hardwareId][value="${id}"]`);
    await page.goto(path('saving'));
    await expect(choice(hardwareId)).toBeChecked();
    await expect(choice(outOfStock.id)).toBeDisabled();
    await expect(choice(inactive.id)).toBeDisabled();
    await expect(page.getByText(tSaving('singleHardware', locale), { exact: true })).toBeVisible();
    await expect(confirmation).not.toBeChecked();
    await next.click();
    await expect(confirmation).toBeFocused();
    await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
    expect(state.saves).toEqual([]);
    await page.getByRole('main').locator('a[href="/savings"]').click();
    await expect(page).toHaveURL('/savings');
    await expect(
      page.getByRole('main').getByRole('heading', { name: tSaving('title', locale), exact: true })
    ).toBeVisible();
    expect(state.saves).toEqual([]);
    await page.goto(path('saving'));
    await confirmation.check();
    await next.click();
    await expect(input(page, 'saving', locale)).toBeVisible();
    expect(state.saves).toMatchObject([{ data: { planId, hardwareId } }]);
    expect(state.orders).toEqual([]);

    state.draft = { currentStep: 1, data: { ...savingData, hardwareId: outOfStock.id } };
    await page.goto(path('saving'));
    await expect(choice(outOfStock.id)).toBeDisabled();
    await expect(choice(outOfStock.id)).toBeChecked();
    await expect(page.locator('#saving-package-subtotal')).toHaveCount(0);
    await expect(
      page.getByText(tSaving('savedHardwareUnavailable', locale), { exact: true })
    ).toBeVisible();
    await expect(choice(hardwareId)).not.toBeChecked();
    await expect(next).toBeDisabled();
    await choice(hardwareId).check();
    await expect(confirmation).not.toBeChecked();
  });

  test(`saving keeps equipment confirmation in view and clears it for a new choice (${locale})`, async ({
    page,
  }, info) => {
    const state = await fixture(page, 'saving', locale, 2);
    const devices = Array.from({ length: 6 }, (_, i) => ({
      ...savingPlan.hardware[0]!,
      id: i === 0 ? hardwareId : `ae000000-0000-4000-8000-00000000000${i}`,
      title: { en: `Efficiency device ${i + 1}`, fa: `دستگاه کم‌مصرف ${i + 1}` },
      price: String(200_000 + i * 125_000),
    }));
    await page.route('**/api/saving/plans', (route) =>
      route.fulfill({ json: { plans: [{ ...savingPlan, hardware: devices }] } })
    );
    await page.goto(path('saving'));
    const choice = (id: string) => page.locator(`input[name=hardwareId][value="${id}"]`);
    const confirmation = page.getByRole('checkbox', {
      name: tSaving('confirmHardware', locale),
      exact: true,
    });
    const next = button(page, 'electricity.order.next', locale);
    const subtotal = page.locator('#saving-package-subtotal');
    const activate = (control: typeof confirmation) =>
      info.project.use.hasTouch ? control.tap() : control.click();
    await expect(choice(devices[0]!.id)).toBeChecked();
    await expect(confirmation).toBeInViewport({ ratio: 1 });
    await expect(confirmation).toHaveAccessibleDescription(devices[0]!.title[locale]);
    await expect(subtotal.locator('bdi')).toHaveText(formatCurrencyIrr('300000', locale));
    await expect(subtotal).toContainText(tSaving('packageSubtotalHelp', locale));
    // WebKit rounds the intersection rectangle to fractional viewport pixels.
    await expect(subtotal).toBeInViewport({ ratio: 0.99 });
    await expect(next).toBeEnabled();
    await activate(confirmation.locator('..'));
    await expect(confirmation).toBeChecked();
    await expect(next).toBeEnabled();
    await choice(devices[1]!.id).scrollIntoViewIfNeeded();
    await activate(choice(devices[1]!.id).locator('..'));
    await expect(confirmation).toBeInViewport({ ratio: 1 });
    await expect(confirmation).not.toBeChecked();
    await expect(confirmation).toHaveAccessibleDescription(
      new RegExp(`^${devices[1]!.title[locale]}`)
    );
    await expect(subtotal.locator('bdi')).toHaveText(formatCurrencyIrr('425000', locale));
    await expect(subtotal).toBeInViewport({ ratio: 0.99 });
    await activate(next);
    await expect(confirmation).toBeFocused();
    await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
    expect(state.saves).toEqual([]);
    await activate(confirmation.locator('..'));
    await expect(confirmation).toBeChecked();
    await activate(next);
    await expect(page).toHaveURL(/step=2$/);
    await expect(subtotal).toHaveCount(0);
    expect(state.saves).toMatchObject([{ data: { hardwareId: devices[1]!.id } }]);
    expect(state.orders).toHaveLength(0);
  });

  test(`saving a linked plan keeps the draft until an explicit plan change (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'saving', locale, 2);
    const linkedPlanId = 'a0000000-0000-4000-8000-000000000001';
    const linkedDeviceId = 'a0000000-0000-4000-8000-000000000002';
    const linked = {
      ...savingPlan,
      id: linkedPlanId,
      title: { en: 'Workshop plan', fa: 'طرح کارگاه' },
      hardware: [{ ...savingPlan.hardware[0], id: linkedDeviceId }],
    };
    await page.route('**/api/saving/plans', (route) =>
      route.fulfill({ json: { plans: [savingPlan, linked] } })
    );
    await page.goto(`${path('saving')}?plan=${linkedPlanId}`);
    const savedChoice = page.locator(`input[name=planId][value="${planId}"]`);
    const linkedChoice = page.locator(`input[name=planId][value="${linkedPlanId}"]`);
    const savedDevice = page.locator(`input[name=hardwareId][value="${hardwareId}"]`);
    const linkedDevice = page.locator(`input[name=hardwareId][value="${linkedDeviceId}"]`);
    const confirmation = page.getByRole('checkbox', {
      name: tSaving('confirmHardware', locale),
      exact: true,
    });
    const switchLabel = tSaving('switchPlan', locale);
    expect(switchLabel).not.toBe('switchPlan');
    const switchButton = page.getByRole('button', { name: switchLabel, exact: true });
    await expect(savedChoice).toBeChecked();
    await expect(savedDevice).toBeChecked();
    await expect(linkedChoice).not.toBeChecked();
    await expect(confirmation).not.toBeChecked();
    await expect(switchButton).toBeVisible();
    expect(state.saves).toEqual([]);
    await switchButton.click();
    await expect(linkedChoice).toBeChecked();
    await expect(linkedChoice).toBeFocused();
    await expect(linkedDevice).toBeChecked();
    await expect(confirmation).not.toBeChecked();
    await expect(savedDevice).toHaveCount(0);
    await expect(switchButton).toHaveCount(0);
    expect(state.saves).toEqual([]);
    await confirmation.check();
    await page.getByRole('button', { name: tSaving('next', locale), exact: true }).click();
    await expect(input(page, 'saving', locale)).toHaveValue(savingData.billIdentifier);
    await expect(page.locator(`input[name=addressId][value="${address.id}"]`)).toBeChecked();
    expect(state.saves).toEqual([
      {
        profileId,
        currentStep: 4,
        data: { ...savingData, planId: linkedPlanId, hardwareId: linkedDeviceId },
      },
    ]);
    expect(state.orders).toEqual([]);
    await page.route('**/api/saving/orders/draft?*', (route) =>
      route.fulfill({ json: { currentStep: 1, data: null } })
    );
    await page.goto(`${path('saving')}?plan=${linkedPlanId}`);
    await expect(linkedChoice).toBeChecked();
    await expect(switchButton).toHaveCount(0);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`solar recovers a draft whose site address is unavailable (${locale})`, async ({ page }) => {
    const state = await fixture(page, 'solar', locale, 2);
    const missingAddress = '90000000-0000-4000-8000-000000000001';
    const saved = {
      ...solarData,
      siteAddressId: missingAddress,
      gridType: 'on_grid',
      billIdentifier: '1234567890123',
    };
    state.draft.data = saved;
    let savedAddresses = [address];
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) =>
      route.fulfill({ json: { addresses: savedAddresses } })
    );
    await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId, canEdit: true } })
    );
    const recovery = page.getByText(solarIntakeText('savedAddressUnavailable', locale), {
      exact: true,
    });
    const picker = page.getByLabel(tSolar('address', locale), { exact: true });
    const next = button(page, 'electricity.order.next', locale);
    await page.goto(`${path('solar')}?step=2`);
    await expect(recovery).toBeVisible();
    await expect(page).toHaveURL(/step=1$/);
    await expect(picker).toHaveValue('');
    await expect(picker).toHaveAttribute('aria-invalid', 'true');
    await expect(picker).toHaveAccessibleDescription(
      solarIntakeText('savedAddressUnavailable', locale)
    );
    await expect(picker).toBeFocused();
    await expect(picker).toBeInViewport();
    await expect(input(page, 'solar', locale)).toHaveValue(saved.usableAreaSqm);
    await expect(next).toBeDisabled();
    expect(state.saves).toEqual([]);
    await picker.selectOption(address.id);
    await expect(recovery).toHaveCount(0);
    await expect(next).toBeEnabled();
    await next.click();
    await expect(page.locator('#solar-bill')).toHaveValue(saved.billIdentifier);
    expect(state.saves.at(-1)).toMatchObject({ data: { ...saved, siteAddressId: address.id } });
    expect(state.orders).toEqual([]);

    const saveCount = state.saves.length;
    state.draft = { currentStep: 2, data: saved };
    savedAddresses = [];
    await page.goto(`${path('solar')}?step=2`);
    await expect(recovery).toBeVisible();
    await expect(page.getByText(tSolar('noAddresses', locale), { exact: true })).toBeVisible();
    await expect(picker).toHaveCount(0);
    const addAddress = page.getByRole('link', { name: tSolar('addAddress', locale), exact: true });
    await expect(addAddress).toHaveAttribute('href', /\/settings\/addresses\/new/);
    await expect(addAddress).toBeFocused();
    await expect(addAddress).toBeInViewport();
    await expect(next).toBeDisabled();
    expect(state.saves).toHaveLength(saveCount);
    await addAddress.click();
    await expect(page).toHaveURL(/\/settings\/addresses\/new\?/);
    expect(state.saves.at(-1)).toMatchObject({ data: saved });
    const checkoutWrites = state.saves.length;
    const backToRequest = page.getByRole('main').getByRole('link', {
      name: t('settings.addresses.returnToSolarRequest', locale),
      exact: true,
    });
    await expect(backToRequest).toHaveAttribute('href', path('solar'));
    const street = page.locator('#addresses-field-3');
    await street.fill('Unfinished installation address');
    const cancelAddress = page.getByRole('button', {
      name: t('settings.addresses.form.cancel', locale),
      exact: true,
    });
    await cancelAddress.click();
    const leaveAddress = page.getByRole('dialog', {
      name: addressWorkspaceText('leaveTitle', locale),
    });
    await leaveAddress
      .getByRole('button', { name: addressWorkspaceText('keepEditing', locale) })
      .click();
    await expect(street).toHaveValue('Unfinished installation address');
    await cancelAddress.click();
    await leaveAddress
      .getByRole('button', { name: addressWorkspaceText('discardAddressChanges', locale) })
      .click();
    await expect(page).toHaveURL(/\/solar\/requests\/new\?step=1$/);
    await expect(recovery).toBeVisible();
    expect(state.saves).toHaveLength(checkoutWrites);
    expect(state.saves.at(-1)).toMatchObject({ data: saved });
  });
}

for (const locale of ['en', 'fa'] as const)
  test(`saving requires a replacement for an unavailable draft address (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'saving', locale, 2);
    const missingAddress = '90000000-0000-4000-8000-000000000001';
    state.draft.data = { ...savingData, addressId: missingAddress };
    await open(page, 'saving', locale);
    const notice = workspaceCopy('electricity.order.savedAddressUnavailable', locale);
    const addresses = page.getByRole('radiogroup', {
      name: tSaving('chooseAddress', locale),
      exact: true,
    });
    await expect(addresses).toHaveAccessibleDescription(notice);
    await expect(addresses).toHaveAttribute('aria-invalid', 'true');
    await expect(addresses.getByRole('radio')).toBeFocused();
    await expect(addresses.getByRole('radio')).not.toBeChecked();
    await expect(savingReviewButton(page, locale)).toBeDisabled();
    expect(state.saves.at(-1)?.data).toMatchObject({ addressId: missingAddress });
    await addresses.getByRole('radio').check();
    await expect(page.getByText(notice, { exact: true })).toHaveCount(0);
    await expect(savingReviewButton(page, locale)).toBeEnabled();
    await savingReviewButton(page, locale).click();
    await expect(page.locator('[data-review-section=bill]')).toContainText(
      savingData.billIdentifier
    );
    expect(state.saves.at(-1)?.data).toEqual(savingData);
    expect(state.orders).toEqual([]);
  });

for (const mode of ['saving', 'solar'] as const)
  for (const locale of ['en', 'fa'] as const) {
    test(
      `${mode} intake is accessible with its saved fields (${locale})`,
      { tag: '@a11y-critical' },
      async ({ page }) => {
        const state = await fixture(page, mode, locale, mode === 'saving' ? 2 : 1);
        await page.goto(`${path(mode)}?step=1`);
        if (mode === 'saving') {
          await expect(
            page.getByRole('radio', { name: locale === 'fa' ? /دستگاه/ : /Device/ })
          ).toBeChecked();
          const confirmation = page.getByRole('checkbox', {
            name: tSaving('confirmHardware', locale),
            exact: true,
          });
          await expect(confirmation).toBeEnabled();
          await expect(confirmation).not.toBeChecked();
        } else {
          await expect(input(page, mode, locale)).toHaveValue(solarData.usableAreaSqm);
        }
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
        await scanCriticalMain(page);
        expect(state.saves).toEqual([]);
        expect(state.orders).toEqual([]);
      }
    );

    test(`${mode} links localized field feedback and retains a corrected partial draft (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale);
      await open(page, mode, locale);
      const field = input(page, mode, locale);
      const invalidValue = mode === 'saving' ? '12' : '0.00001';
      await field.fill(invalidValue);
      await field.blur();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      const errorId = await field.getAttribute('aria-describedby');
      expect(errorId).toBeTruthy();
      const feedback =
        mode === 'saving' ? tSaving('invalidBill', locale) : solarIntakeText('areaFormat', locale);
      expect(
        await page
          .locator('[id]')
          .evaluateAll(
            (nodes, value) =>
              nodes.some(
                (node) => node.id === value.id && node.textContent?.includes(value.message)
              ),
            { id: errorId!, message: feedback }
          )
      ).toBe(true);
      if (mode === 'solar') {
        await page.locator('input[value="building_apartment"]').check();
        await expect(field).toHaveCount(0);
        expect(
          await page
            .locator('[id]')
            .evaluateAll((nodes, id) => nodes.some((node) => node.id === id), errorId!)
        ).toBe(false);
        await page.locator('input[value="non_household"]').check();
        await expect(field).toHaveValue(invalidValue);
      }
      const next =
        mode === 'saving'
          ? savingReviewButton(page, locale)
          : button(page, 'electricity.order.next', locale);
      if (mode === 'solar') {
        await field.fill(locale === 'fa' ? '۱۲٬۵۰٫۵' : '12,50.5');
        await next.click();
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveAccessibleDescription(feedback);
        await expect(page).toHaveURL(/step=1$/);
        expect(state.reviews).toEqual([]);
      } else {
        await field.clear();
        await next.click();
        await expect(field).toBeFocused();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toHaveAccessibleDescription(feedback);
        await expect(page).toHaveURL(/step=2$/);
        expect(state.saves).toHaveLength(1);
      }
      const corrected = mode === 'saving' ? '1234567890123' : '300.25';
      await field.fill(mode === 'solar' && locale === 'fa' ? '۳۰۰٫۲۵' : corrected);
      await expect(field).toHaveValue(corrected);
      await expect(field).not.toHaveAttribute('aria-invalid', 'true');
      await next.click();
      await expect(page).toHaveURL(new RegExp(`step=${mode === 'saving' ? 3 : 2}$`));
      expect(state.saves.at(-1)?.data).toEqual(
        expect.objectContaining(
          mode === 'saving' ? { billIdentifier: corrected } : { usableAreaSqm: corrected }
        )
      );
      await button(page, 'electricity.order.back', locale).click();
      await expect(field).toHaveValue(corrected);
    });

    test(`${mode} keeps saved values across history and renews consent on reload (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale, mode === 'saving' ? 6 : 4);
      await page.goto(mode === 'saving' ? '/savings/order?step=6' : `${path(mode)}?step=4`);
      await expect(page).toHaveURL(
        mode === 'saving' ? /\/savings\/orders\/new\?step=1$/ : /step=2$/
      );
      const consent = page.getByLabel(
        mode === 'saving' ? tSaving('confirmHardware', locale) : tSolar('agreement', locale),
        { exact: true }
      );
      await expect(consent).not.toBeChecked();
      if (mode === 'saving') {
        await checkChoiceTarget(consent);
        await clickOrTap(button(page, 'electricity.order.next', locale));
      }
      await clickOrTap(button(page, 'electricity.order.back', locale));
      await expect(page).toHaveURL(/step=1$/);
      if (mode === 'saving') await expect(consent).toBeChecked();
      await page.goBack();
      await expect(page).toHaveURL(/step=2$/);
      if (mode === 'saving')
        await expect(input(page, mode, locale)).toHaveValue(savingData.billIdentifier);
      await page.goForward();
      await page.reload();
      await expect(page).toHaveURL(/step=1$/);
      if (mode === 'saving') await expect(consent).not.toBeChecked();
      expect(state.saves.at(-1)?.currentStep).toBe(mode === 'saving' ? 2 : 1);
      await page.goto(`${path(mode)}?step=4.5`);
      await expect(page).toHaveURL(/step=1$/);
    });
    test(`${mode} refuses mismatched Save and leave receipts and preserves edits (${locale})`, async ({
      page,
      context,
    }) => {
      const state = await fixture(page, mode, locale);
      await open(page, mode, locale);
      state.mismatch = true;
      const value = mode === 'saving' ? '9876543210123' : '275';
      await input(page, mode, locale).fill(value);
      await leave(page, mode);
      await expect(page.getByRole('dialog')).toBeVisible();
      await context.addCookies([
        { name: 'barghsa_csrf', value: 'rotated', url: 'http://127.0.0.1:4173' },
      ]);
      const saving = page.waitForRequest((r) => r.method() === 'PUT');
      await wizardDialogButton(page, 'saveAndLeave', locale).click();
      expect((await saving).headers()['x-csrf-token']).toBe('rotated');
      await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
      await expect(page).toHaveURL(new RegExp(path(mode)));
      await wizardDialogButton(page, 'stay', locale).click();
      await expect(input(page, mode, locale)).toHaveValue(value);
      state.mismatch = false;
      await leave(page, mode);
      await wizardDialogButton(page, 'saveAndLeave', locale).click();
      await expect(page).toHaveURL(
        new RegExp(`${mode === 'saving' ? '/savings' : '/solar/requests'}$`)
      );
      expect(state.draft.data?.[mode === 'saving' ? 'billIdentifier' : 'usableAreaSqm']).toBe(
        value
      );
    });
    test(`${mode} locks Save and leave until its single write completes (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale);
      await open(page, mode, locale);
      await input(page, mode, locale).fill(mode === 'saving' ? '9876543210123' : '275');
      await leave(page, mode);
      let finish!: () => void;
      state.saveGate = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const before = state.saves.length;
      await wizardDialogButton(page, 'saveAndLeave', locale).click();
      await expect.poll(() => state.saves.length).toBe(before + 1);
      await expect(wizardDialogButton(page, 'saveAndLeave', locale)).toBeDisabled();
      await expect(wizardDialogButton(page, 'stay', locale)).toBeDisabled();
      await expect(wizardDialogButton(page, 'leave', locale)).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeVisible();
      finish();
      await expect(page).toHaveURL(
        new RegExp(`${mode === 'saving' ? '/savings' : '/solar/requests'}$`)
      );
      expect(state.saves.length).toBe(before + 1);
    });
    test(`${mode} validates final receipts and keeps the retry key (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale);
      await review(page, mode, locale);
      await expect(page.locator('li[aria-current="step"]')).toContainText(
        mode === 'saving' ? tSaving('stepReview', locale) : tSolar('reviewTitle', locale)
      );
      const submit = page.getByRole('button', {
        name: mode === 'saving' ? tSaving('submit', locale) : tSolar('submit', locale),
        exact: true,
      });
      if (mode === 'solar') await approveSolarRequestReview(page, locale);
      else await approveRiskConfirmation(page, locale, 'financial');
      state.invalidOrder = true;
      await submit.click();
      const main = page.getByRole('main');
      const unconfirmed =
        mode === 'saving'
          ? workspaceCopy('electricity.order.unconfirmed', locale)
          : tSolar('submissionUnconfirmed', locale);
      await expect(main.getByRole('alert').filter({ hasText: unconfirmed })).toHaveText(
        unconfirmed
      );
      const retry = main.getByRole('button', {
        name:
          mode === 'saving'
            ? workspaceCopy('electricity.order.retrySubmission', locale)
            : tSolar('retrySubmission', locale),
        exact: true,
      });
      await expect(retry).toBeFocused();
      await expect(submit).toBeDisabled();
      expect(state.orders).toHaveLength(1);
      state.invalidOrder = false;
      await retry.press('Enter');
      await expect(page).toHaveURL(
        new RegExp(`${mode === 'saving' ? '/savings/orders' : '/solar/requests'}/${receiptId}$`)
      );
      expect(state.orders).toHaveLength(2);
      expect(state.orders[1]).toEqual(state.orders[0]);
    });
    test(`${mode} fits the mobile viewport and has no serious accessibility findings (${locale})`, async ({
      page,
    }, testInfo) => {
      await fixture(page, mode, locale);
      await open(page, mode, locale);
      await expect(page.locator('main [dir]').first()).toHaveAttribute(
        'dir',
        locale === 'fa' ? 'rtl' : 'ltr'
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      const results = await new AxeBuilder({ page }).include('main').analyze();
      expect(
        results.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? ''))
      ).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`${mode}-${locale}.png`), fullPage: true });
    });
  }

for (const mode of ['saving', 'solar'] as const)
  test(`${mode} keeps a focused address visible above the mobile wizard actions`, async ({
    page,
  }) => {
    const locale = 'fa';
    await page.setViewportSize({ width: 390, height: mode === 'solar' ? 500 : 568 });
    await fixture(page, mode, locale);
    await open(page, mode, locale);
    if (mode === 'solar') {
      const note = page.locator('#solar-site-description');
      await page.locator('details').filter({ has: note }).locator('summary').click();
    } else {
      await expect(savingReviewButton(page, locale)).toBeEnabled();
    }
    const address = page.locator(
      mode === 'solar' ? '#solar-site-address-id' : 'input[name="addressId"]'
    );
    const actions = page.locator('[data-wizard-actions]');
    await expect(address).toBeVisible();
    if (mode === 'solar') {
      await expect(actions).toHaveCSS('position', 'static');
      await address.evaluate((field) => {
        const scroller = field.closest('.app-content');
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      });
      await expect(address).not.toBeInViewport();
    } else {
      await expect(actions).toHaveCSS('position', 'sticky');
      const barTop = (await actions.boundingBox())!.y;
      await address.evaluate((field, top) => {
        const scroller = field.closest('.app-content');
        if (scroller) scroller.scrollTop += field.getBoundingClientRect().top - top;
      }, barTop + 3);
      expect((await address.boundingBox())!.y).toBeGreaterThanOrEqual(
        (await actions.boundingBox())!.y
      );
    }

    await address.focus();
    await expect(address).toBeFocused();
    await expect
      .poll(async () => {
        const field = (await address.boundingBox())!;
        return field.y + field.height <= (await actions.boundingBox())!.y;
      })
      .toBe(true);
    expect(
      await address.evaluate((field) => {
        const rect = field.getBoundingClientRect();
        return field.contains(
          document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        );
      })
    ).toBe(true);
  });

test('solar rejects an authoritative review for another profile', async ({ page }) => {
  const state = await fixture(page, 'solar', 'en');
  state.badReview = true;
  await open(page, 'solar', 'en');
  await button(page, 'electricity.order.next', 'en').click();
  await page.getByLabel(tSolar('agreement', 'en'), { exact: true }).check();
  await solarReviewButton(page, 'en').click();
  await expect(page.getByRole('alert')).toContainText(solarIntakeText('reviewUnavailable', 'en'));
  await expect(page).toHaveURL(/step=2$/);
  expect(state.orders).toHaveLength(0);
});

test('solar rejects an address snapshot for another site and retains the selected request', async ({
  page,
}) => {
  const state = await fixture(page, 'solar', 'en');
  state.badSite = true;
  await review(page, 'solar', 'en');
  await expect(page).toHaveURL(/step=2$/);
  await expect(page.getByRole('alert')).toContainText(solarIntakeText('reviewUnavailable', 'en'));
  expect(state.reviews).toHaveLength(1);
  expect(state.reviews[0]).toMatchObject({ siteAddressId: address.id });
  expect(state.orders).toHaveLength(0);
  state.badSite = false;
  await solarReviewButton(page, 'en').click();
  await expect(page).toHaveURL(/step=3$/);
  expect(state.saves.at(-1)?.currentStep).toBe(4);
  await expect(page.locator('[data-review-section=property]')).toContainText(address.postalCode);
  expect(state.reviews[1]).toEqual(state.reviews[0]);
});

test('saving keeps the installation step on address return without saving unfinished address fields', async ({
  page,
}) => {
  const state = await fixture(page, 'saving', 'en');
  await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
    route.fulfill({ json: { profileId, canEdit: true } })
  );
  await open(page, 'saving', 'en');
  const bill = page.getByRole('textbox', { name: tSaving('billIdentifier', 'en'), exact: true });
  await bill.fill('12345');
  const newAddress = page.getByRole('button', { name: tSaving('newAddress', 'en'), exact: true });
  state.saveStatus = 503;
  await newAddress.click();
  await expect(
    page.getByRole('alert').filter({ hasText: tSaving('draftSaveError', 'en') })
  ).toBeVisible();
  await expect(page).toHaveURL(/step=2$/);
  await expect(bill).toHaveValue('12345');
  state.saveStatus = 200;
  await newAddress.click();
  await expect(page).toHaveURL(/\/settings\/addresses\/new/);
  await expect.poll(() => state.draft.data?.billIdentifier).toBe('12345');
  const street = page.locator('#addresses-field-3');
  await street.fill('Unfinished address');
  await page.evaluate(() => window.history.back());
  const dialog = page.getByRole('dialog', { name: addressWorkspaceText('leaveTitle', 'en') });
  await dialog.getByRole('button', { name: addressWorkspaceText('keepEditing', 'en') }).click();
  await expect(street).toHaveValue('Unfinished address');
  await page.getByRole('link', { name: addressWorkspaceText('returnToSavingOrder', 'en') }).click();
  await dialog
    .getByRole('button', { name: addressWorkspaceText('discardAddressChanges', 'en') })
    .click();
  await expect(page).toHaveURL(/\/savings\/orders\/new\?step=2$/);
  await expect(bill).toHaveValue('12345');
  await expect(page.locator(`input[name="addressId"][value="${address.id}"]`)).toBeChecked();
  await expect(page.getByText('Unfinished address')).toHaveCount(0);
  expect(state.orders).toHaveLength(0);
  await newAddress.click();
  await expect(page).toHaveURL(/\/settings\/addresses\/new/);
  await page.goBack();
  await expect(page).toHaveURL(/\/savings\/orders\/new\?step=2$/);
  await expect(bill).toHaveValue('12345');
  await page.reload();
  await expect(page).toHaveURL(/\/savings\/orders\/new\?step=1$/);
  await expect(
    page.getByRole('checkbox', { name: tSaving('confirmHardware', 'en') })
  ).not.toBeChecked();
});

for (const mode of ['saving', 'solar'] as const)
  test(`${mode} protects browser Back while the final command is pending`, async ({ page }) => {
    const state = await fixture(page, mode, 'en');
    await review(page, mode, 'en');
    if (mode === 'solar') await approveSolarRequestReview(page, 'en');
    else await approveRiskConfirmation(page, 'en', 'financial');
    let finish!: () => void;
    state.orderGate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page
      .getByRole('button', {
        name: mode === 'saving' ? tSaving('submit', 'en') : tSolar('submit', 'en'),
        exact: true,
      })
      .click();
    await expect.poll(() => state.orders.length).toBe(1);
    await page.evaluate(() => window.history.back());
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(wizardDialogButton(page, 'leave', 'en')).toBeDisabled();
    await expect(wizardDialogButton(page, 'saveAndLeave', 'en')).toBeDisabled();
    finish();
    await expect(page).toHaveURL(
      new RegExp(`${mode === 'saving' ? '/savings/orders' : '/solar/requests'}/${receiptId}$`)
    );
    expect(state.orders).toHaveLength(1);
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

test('solar keeps departure blocked while its authoritative review is pending', async ({
  page,
}) => {
  const state = await fixture(page, 'solar', 'en');
  await open(page, 'solar', 'en');
  await button(page, 'electricity.order.next', 'en').click();
  await page.getByLabel(tSolar('agreement', 'en'), { exact: true }).check();
  let finish!: () => void;
  state.reviewGate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await solarReviewButton(page, 'en').click();
  await expect.poll(() => state.reviews.length).toBe(1);
  await leave(page, 'solar');
  await expect(wizardDialogButton(page, 'leave', 'en')).toBeDisabled();
  await wizardDialogButton(page, 'stay', 'en').click();
  finish();
  await expect(page).toHaveURL(/step=3$/);
  await approveSolarRequestReview(page, 'en');
  await expect(
    page.getByRole('button', { name: tSolar('submit', 'en'), exact: true })
  ).toBeEnabled();
  expect(state.orders).toHaveLength(0);
});

for (const locale of ['en', 'fa'] as const)
  test(`solar retries a stalled authoritative review with the same submission key (${locale})`, async ({
    page,
  }) => {
    await page.clock.install();
    const state = await fixture(page, 'solar', locale);
    const reviews: unknown[] = [];
    await page.route('**/api/solar/requests/review', (route) => {
      reviews.push(route.request().postDataJSON());
      if (reviews.length > 1) return route.fallback();
    });
    await open(page, 'solar', locale);
    await button(page, 'electricity.order.next', locale).click();
    const next = solarReviewButton(page, locale);
    const agreement = page.getByLabel(tSolar('agreement', locale), { exact: true });
    await agreement.check();
    const draftWrites = state.saves.length;
    await next.click();
    await expect.poll(() => reviews.length).toBe(1);
    await page.clock.fastForward(15_001);
    await expect(page.getByRole('alert')).toContainText(
      solarIntakeText('reviewUnavailable', locale)
    );
    await expect(page).toHaveURL(/step=2$/);
    await expect(agreement).toBeChecked();
    expect(state.saves).toHaveLength(draftWrites);
    expect(state.orders).toEqual([]);
    await next.click();
    await expect(page).toHaveURL(/step=3$/);
    expect(reviews).toEqual([reviews[0], reviews[0]]);
    expect(reviews[0]).toMatchObject({
      siteAddressId: address.id,
      submissionKey: expect.any(String),
    });
    await expect(
      page.getByRole('button', { name: tSolar('submit', locale), exact: true })
    ).toBeDisabled();
    expect(state.orders).toEqual([]);
  });

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['saving', 'solar'] as const) {
    test(
      `${mode} final sections save before editing and refresh the reviewed input (${locale})`,
      { tag: '@a11y-critical' },
      async ({ page }) => {
        const state = await fixture(page, mode, locale);
        await review(page, mode, locale, true);
        const final = 3;
        const sections = page.locator('[data-review-section]:not([data-review-section=gift])');
        await expect(sections).toHaveCount(mode === 'saving' ? 6 : 4);
        await expect(sections.locator('input,select,textarea')).toHaveCount(0);
        const section = page.locator(
          `[data-review-section=${mode === 'saving' ? 'bill' : 'property'}]`
        );
        state.saveStatus = 503;
        await clickOrTap(section.getByRole('button'));
        await expect(page).toHaveURL(new RegExp(`step=${final}$`));
        await expect(
          page
            .getByRole('alert')
            .filter({
              hasText:
                mode === 'saving'
                  ? tSaving('draftSaveError', locale)
                  : tSolar('draftSaveError', locale),
            })
            .first()
        ).toBeVisible();
        state.saveStatus = 200;
        await clickOrTap(section.getByRole('button'));
        if (mode === 'saving') {
          await expect(page).toHaveURL(/step=2$/);
          await input(page, mode, locale).fill('1234567890999');
          await clickOrTap(savingReviewButton(page, locale));
          const priceGroup = page.locator('[data-review-group=price]');
          const disclosure = priceGroup
            .locator('summary')
            .filter({ hasText: tSaving('giftOptional', locale) });
          const agreementSection = page.locator('[data-review-section=agreement]');
          const consent = page.getByLabel(tSaving('acceptAgreement', locale), { exact: true });
          const staffReview = page.getByLabel(tSaving('submitForReview', locale), { exact: true });
          await expect(priceGroup.getByTestId('order-wallet-balance')).toBeVisible();
          await expect(agreementSection).toBeVisible();
          expect(
            await priceGroup.evaluate((group) => {
              const agreement = document.querySelector('[data-review-section=agreement]');
              return Boolean(
                agreement &&
                group.compareDocumentPosition(agreement) & Node.DOCUMENT_POSITION_FOLLOWING
              );
            })
          ).toBe(true);
          await checkChoiceTarget(consent);
          await checkChoiceTarget(staffReview);
          await clickOrTap(disclosure);
          const gift = page.getByRole('textbox', {
            name: tSaving('giftCode', locale),
            exact: true,
          });
          await gift.fill('SAVED');
          await expect(
            page.getByRole('button', { name: tSaving('submit', locale), exact: true })
          ).toBeDisabled();
          await clickOrTap(
            page.getByRole('button', { name: tSaving('apply', locale), exact: true })
          );
          await expect(consent).not.toBeChecked();
          await expect(staffReview).not.toBeChecked();
          await clickOrTap(disclosure);
          await expect(disclosure).toHaveAccessibleDescription('SAVED');
          await expect(page.locator('[data-review-section=bill]')).toContainText('1234567890999');
          await expect(page.locator('[data-review-section=gift]')).toContainText('SAVED');
          await expect(
            page.getByRole('textbox', { name: tSaving('giftCode', locale), exact: true })
          ).not.toBeVisible();
          await clickOrTap(disclosure);
          await gift.fill('REPLACEMENT');
          await expect(gift).toHaveAccessibleDescription(
            `${workspaceCopy('electricity.order.replacePendingGiftCode', locale)} ${workspaceCopy('electricity.order.currentQuoteGiftCode', locale)} SAVED`
          );
          await clickOrTap(
            page.getByRole('button', {
              name: workspaceCopy('electricity.order.keepAppliedGiftCode', locale),
              exact: true,
            })
          );
          await expect(gift).toHaveValue('SAVED');
          await expect(gift).toBeFocused();
          const clearing = page.waitForRequest('**/api/saving/orders/quote');
          await clickOrTap(
            page.getByRole('button', {
              name: locale === 'fa' ? 'پاک کردن کد' : 'Clear code',
              exact: true,
            })
          );
          expect((await clearing).postDataJSON()).not.toHaveProperty('giftCode');
          await expect(gift).toHaveValue('');
          await expect(disclosure).toHaveAccessibleDescription('');
          await page.route('**/api/saving/orders/quote', (route) =>
            route.request().postDataJSON().giftCode === 'SPRING-USED'
              ? route.fulfill({
                  status: 400,
                  json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] } },
                })
              : route.fallback()
          );
          await gift.fill('SPRING-USED');
          await clickOrTap(
            page.getByRole('button', { name: tSaving('apply', locale), exact: true })
          );
          const rejection = workspaceCopy('electricity.order.giftQuoteRejected', locale);
          await expect(gift).toHaveAccessibleDescription(rejection);
          await expect(
            page.getByRole('button', { name: tSaving('submit', locale), exact: true })
          ).toBeDisabled();
          await clickOrTap(disclosure);
          await expect(disclosure).toHaveAccessibleDescription(`SPRING-USED ${rejection}`);
          const recovered = page.waitForRequest('**/api/saving/orders/quote');
          await clickOrTap(
            page.getByRole('button', {
              name: locale === 'fa' ? 'پاک کردن کد' : 'Clear code',
              exact: true,
            })
          );
          expect((await recovered).postDataJSON()).not.toHaveProperty('giftCode');
          await expect(disclosure).toBeFocused();
          await expect(disclosure).toHaveAccessibleDescription('');
          await expect(page.getByRole('alert').filter({ hasText: rejection })).toHaveCount(0);
          expect(state.orders).toEqual([]);
        } else {
          await expect(page).toHaveURL(/step=1$/);
          const description = page.locator('#solar-site-description');
          const descriptionToggle = page
            .locator('details')
            .filter({ has: description })
            .locator('summary');
          await expect(description).toBeHidden();
          await expect(descriptionToggle).toHaveAccessibleDescription(solarData.siteDescription);
          await clickOrTap(descriptionToggle);
          await description.fill('Updated survey');
          await clickOrTap(descriptionToggle);
          await expect(descriptionToggle).toHaveAccessibleDescription('Updated survey');
          await clickOrTap(solarReviewButton(page, locale));
          await expect(page).toHaveURL(/step=3$/);
          await expect(section.getByText(address.fullAddress, { exact: true })).toBeVisible();
          const details = page.locator('[data-review-section=property-details]');
          const survey = details.getByText('Updated survey', { exact: true });
          await expect(survey).toBeHidden();
          await details.locator('summary').press('Enter');
          await expect(survey).toBeVisible();
          expect(state.reviews).toHaveLength(2);
        }
        expect(state.orders).toHaveLength(0);
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true);
        if (mode === 'saving' && locale === 'fa') {
          await page
            .getByRole('navigation', { name: tSaving('orderTitle', locale), exact: true })
            .scrollIntoViewIfNeeded();
          await page.screenshot({
            path: `/tmp/barghsa-wizard-framework-saving-fa-${test.info().project.name}.png`,
            fullPage: true,
          });
        }
      }
    );
  }
import { selectAddressLocation } from './address-location-fixture';
