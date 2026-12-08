import { addressesText } from '@barghsa/i18n/addresses';
import { wizardLeaveText } from '@barghsa/i18n/form-navigation';
import { selectAddressLocation } from './address-location-fixture';
import { randomUUID } from 'node:crypto';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { approveRiskConfirmation } from './confirmation-fixture';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from './coverage-fixture';
import { t } from '@barghsa/i18n/app';
import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { savedAddressPickerLabels } from '@barghsa/i18n/saved-address-picker';
import { shellText } from '@barghsa/i18n/shell';
import { t as fundingText } from '@barghsa/i18n/workspace';
import { fullNavigation } from './navigation-fixture';
import { checkRoutePresentation } from './route-presentation';
import { scanCriticalMain } from './critical-accessibility';
import { expectNoticeBelowPageHeader } from './notice-placement';
import { canPasteGiftCode } from './gift-code-paste';
import { giftCodePasteText } from '@barghsa/i18n/electricity-correction-fields';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import { advancedElectricityFormText } from '../src/lib/advanced-electricity-form-text';

type Mode = 'simple' | 'advanced';
type Locale = 'en' | 'fa';
const profileId = '11111111-1111-4111-8111-111111111111';
const receipt = {
  orderId: '66666666-6666-4666-8666-666666666666',
  contractId: '77777777-7777-4777-8777-777777777777',
  invoiceId: '88888888-8888-4888-8888-888888888888',
};
const address = {
  id: '22222222-2222-4222-8222-222222222222',
  profileId,
  provinceId: '33333333-3333-4333-8333-333333333333',
  cityId: '44444444-4444-4444-8444-444444444444',
  fullAddress: 'Saved Power Street',
  postalCode: '1234567890',
  mainAddress: true,
};
const products = (['thermal', 'green', 'free_market', 'energy_saving'] as const).map(
  (systemKey, index) => ({
    id: `${index + 5}5555555-5555-4555-8555-555555555555`,
    systemKey,
    title: { en: systemKey, fa: `برق ${systemKey}` },
    description: null,
    status: 'active',
    price: '100000',
    orderable: true,
    simpleOrderable: index === 0,
    simpleOrderBlockReasons: [],
    limits: { minKwh: '0', maxKwh: '10000' },
  })
);
const startAt = '2026-10-04T10:00:00.000Z';
const endAt = '2026-10-11T10:00:00.000Z';
const fixtureNow = new Date('2026-10-02T10:00:00.000Z');
const path = (mode: Mode) =>
  mode === 'simple' ? '/electricity/order' : '/electricity/orders/new/advanced';
const field = (page: Page, mode: Mode) =>
  page.locator(mode === 'simple' ? '#electricity-kwh' : '#advanced-thermal');

for (const locale of ['en', 'fa'] as const) {
  test(`fresh advanced electricity can continue with permitted delivery dates (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'advanced', locale, 1);
    // The Tehran date is March 2 even though UTC still shows March 1.
    await page.clock.setFixedTime(new Date('2026-03-01T21:01:00.000Z'));
    await page.route('**/api/electricity/periods/advanced', (route) =>
      route.fulfill({
        json: {
          limits: { leadTimeDays: 7, maxContractDuration: 1 },
          mandatoryGreenEnabled: false,
        },
      })
    );
    state.draftDiscarded = true;
    await page.goto(path('advanced'));
    const invalid = page.getByText(advancedElectricityFormText('deliveryStartTooSoon', locale), {
      exact: true,
    });
    const next = page.getByRole('button', {
      name: t('electricity.order.next', locale),
      exact: true,
    });
    await expect(next).toBeEnabled();
    await expect(invalid).toHaveCount(0);
    expect(state.saves).toHaveLength(0);
    await next.click();
    await expect(field(page, 'advanced')).toBeVisible();
    expect(state.saves[0]).toMatchObject({
      currentStep: 2,
      data: { startAt: '2026-03-08T20:30:00.000Z', endAt: '2026-04-05T20:30:00.000Z' },
    });

    const saved = {
      startAt: '2026-03-03T14:41:00.000Z',
      endAt: '2026-04-02T14:41:00.000Z',
      quantities: { thermal: '100' },
    };
    state.draft = { currentStep: 1, data: saved };
    await page.goto(path('advanced'));
    const start = page.locator('#advanced-start-date');
    await expect(invalid).toBeVisible();
    const firstDay = page.locator('#advanced-start-day-hint');
    await expect(firstDay).toHaveText(
      advancedElectricityFormText('earliestDeliveryDay', locale).replace(
        '{date}',
        locale === 'fa' ? '۱۸ اسفند ۱۴۰۴' : 'Mar 9, 2026'
      )
    );
    await expect(start).toHaveAccessibleDescription(
      `${advancedElectricityFormText('deliveryStartTooSoon', locale)} ${await firstDay.textContent()}`
    );
    const day = (gregorian: RegExp, jalali: RegExp) =>
      page.getByRole('dialog').getByRole('button', { name: locale === 'fa' ? jalali : gregorian });
    await start.click();
    await expect(day(/March 8th, 2026/, /۱۷-ام اسفند ۱۴۰۴/)).toBeDisabled();
    await expect(day(/March 9th, 2026/, /۱۸-ام اسفند ۱۴۰۴/)).toBeEnabled();
    await page.keyboard.press('Escape');
    await next.click();
    await expect(start).toBeFocused();
    await expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(state.saves).toHaveLength(1);
    await page
      .getByRole('button', { name: t('electricity.order.saveDraft', locale), exact: true })
      .click();
    await expect.poll(() => state.saves[1]).toMatchObject({ currentStep: 1, data: saved });
    const useSuggestedDates = page.getByRole('button', {
      name: advancedElectricityFormText('useSuggestedDeliveryDates', locale),
      exact: true,
    });
    await useSuggestedDates.click();
    await expect(useSuggestedDates).toHaveCount(0);
    await expect(start).toBeFocused();
    await expect(start).not.toHaveAttribute('aria-invalid', 'true');
    const end = page.locator('#advanced-end-date');
    await expect(end).toHaveAccessibleDescription(
      advancedElectricityFormText('latestDeliveryDay', locale).replace(
        '{date}',
        locale === 'fa' ? '۱۸ فروردین ۱۴۰۵' : 'Apr 7, 2026'
      )
    );
    await end.click();
    await expect(day(/April 7th, 2026/, /۱۸-ام فروردین ۱۴۰۵/)).toBeEnabled();
    await expect(day(/April 8th, 2026/, /۱۹-ام فروردین ۱۴۰۵/)).toBeDisabled();
    await page.keyboard.press('Escape');
    expect(state.saves).toHaveLength(2);
    await next.click();
    await expect(field(page, 'advanced')).toHaveValue('100');
    expect(state.saves[2]).toMatchObject({
      currentStep: 2,
      data: {
        startAt: '2026-03-08T20:30:00.000Z',
        endAt: '2026-04-05T20:30:00.000Z',
        quantities: { thermal: '100' },
      },
    });
    expect(state.orders).toHaveLength(0);
  });

  for (const savedStep of [4, 5]) {
    test(`advanced electricity opens saved delivery dates for correction (${locale}, step ${savedStep})`, async ({
      page,
    }) => {
      const state = await fixture(page, 'advanced', locale, savedStep);
      state.draft.data.giftCode = 'AUTUMN-POWER';
      const resumingReview = savedStep === 5;
      if (resumingReview) {
        await page.clock.setFixedTime(new Date('2026-10-06T10:00:00.000Z'));
      } else {
        state.draft.data.endAt = '2026-12-11T10:00:00.000Z';
        await page.route('**/api/electricity/periods/advanced', (route) =>
          route.fulfill({
            json: {
              limits: { leadTimeDays: 0, maxContractDuration: 1 },
              mandatoryGreenEnabled: false,
            },
          })
        );
      }
      const previews: Record<string, unknown>[] = [];
      await page.route('**/api/electricity/preview/advanced', (route) => {
        previews.push(route.request().postDataJSON());
        return route.fallback();
      });

      await page.goto(`${path('advanced')}?step=${savedStep}`);
      await expect(page).toHaveURL(/step=1$/);
      const affectedDate = page.locator(
        resumingReview ? '#advanced-start-date' : '#advanced-end-date'
      );
      const error = advancedElectricityFormText(
        resumingReview ? 'deliveryStartInPast' : 'deliveryEndAfterLimit',
        locale
      );
      await expect(page.getByText(error, { exact: true })).toBeVisible();
      await expect(affectedDate).toHaveAttribute('aria-invalid', 'true');
      expect(state.saves).toHaveLength(0);
      expect(previews).toHaveLength(0);

      await page
        .getByRole('button', {
          name: advancedElectricityFormText('useSuggestedDeliveryDates', locale),
          exact: true,
        })
        .click();
      await expect(affectedDate).not.toHaveAttribute('aria-invalid', 'true');
      await button(
        page,
        resumingReview ? 'electricity.order.review' : 'electricity.order.next',
        locale
      ).click();
      if (resumingReview) {
        await expect(page).toHaveURL(/step=5$/);
        await expect(page.locator('[data-review-section=address]')).toContainText(
          address.fullAddress
        );
      } else {
        await expect(page).toHaveURL(/step=4$/);
        await expect(page.getByText(address.fullAddress, { exact: true })).toBeVisible();
      }
      expect(state.saves).toHaveLength(1);
      expect(state.saves[0]).toMatchObject({
        currentStep: savedStep,
        data: { addressId: address.id, quantities: { thermal: '100' }, giftCode: 'AUTUMN-POWER' },
      });
      await expect
        .poll(() => previews.at(-1))
        .toMatchObject({
          startAt: state.saves[0]!.data.startAt,
          endAt: state.saves[0]!.data.endAt,
          giftCode: 'AUTUMN-POWER',
        });
      expect(state.orders).toHaveLength(0);
    });
  }

  test(`advanced electricity removes an unavailable product from a saved review (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'advanced', locale, 5);
    (state.draft.data.quantities as Record<string, string>).green = '400';
    await page.route('**/api/products/electricity', (route) =>
      route.fulfill({
        json: products.map((product) =>
          product.systemKey === 'green'
            ? { ...product, status: 'inactive', price: null, orderable: false }
            : product
        ),
      })
    );
    await page.route('**/api/electricity/periods/advanced', (route) =>
      route.fulfill({
        json: {
          limits: { leadTimeDays: 0, maxContractDuration: 24 },
          mandatoryGreenEnabled: false,
        },
      })
    );
    const previews: unknown[] = [];
    await page.route('**/api/electricity/preview/advanced', (route) => {
      previews.push(route.request().postDataJSON());
      return route.fallback();
    });
    const previousDraft = state.draft.data;
    await page.goto(`${path('advanced')}?step=5`);
    await expect(page).toHaveURL(/\?step=2$/);
    const thermal = field(page, 'advanced');
    await expect(thermal).toHaveValue('100');
    const remove = page.getByRole('button', {
      name: advancedElectricityFormText('removeUnavailableProduct', locale).replace(
        '{product}',
        products[1]!.title[locale]
      ),
      exact: true,
    });
    const review = page.getByRole('button', {
      name: t('electricity.order.review', locale),
      exact: true,
    });
    await expect(remove).toBeVisible();
    await expect(review).toBeDisabled();
    await expect(
      page.getByText(`${new Intl.NumberFormat(locale).format(400)} kWh`, { exact: true })
    ).toBeVisible();
    expect(state.saves).toHaveLength(0);
    await remove.press('Enter');
    await expect(
      page.getByRole('heading', {
        name: t('electricity.advanced.productQuantities', locale),
        exact: true,
      })
    ).toBeFocused();
    await expect(remove).toHaveCount(0);
    await expect(review).toBeEnabled();
    await expect(thermal).toHaveValue('100');
    expect(previews).toEqual([
      expect.objectContaining({
        startAt: previousDraft.startAt,
        endAt: previousDraft.endAt,
        quantities: { thermal: '100', green: '0', free_market: '0', energy_saving: '0' },
      }),
    ]);
    expect(state.saves).toHaveLength(0);
    await review.click();
    await expect(page).toHaveURL(/\?step=5$/);
    expect(state.saves).toEqual([
      expect.objectContaining({
        currentStep: 5,
        data: {
          ...previousDraft,
          quantities: { thermal: '100', green: '0', free_market: '0', energy_saving: '0' },
        },
      }),
    ]);
    expect(state.orders).toHaveLength(0);
  });
}

for (const [mode, locale] of [
  ['simple', 'fa'],
  ['advanced', 'en'],
] as const) {
  test(`${mode} electricity asks for a company profile before reading a draft (${locale})`, async ({
    page,
  }) => {
    await fixture(page, mode, locale);
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          isStaff: false,
          userId: 'buyer',
          requiresTosAcceptance: false,
          navigation: { ...fullNavigation('customer', 'INDIVIDUAL'), profileId },
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            { id: profileId, profileType: 'INDIVIDUAL', status: 'VERIFIED', isDefault: true },
          ],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    const draftReads: string[] = [];
    await page.route('**/api/electricity/drafts/**', (route) => {
      draftReads.push(route.request().method());
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND:RESOURCE' } } });
    });

    await page.goto(path(mode));
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { name: simpleElectricityOrderText('companyProfileTitle', locale) })
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: fundingText('dashboard.profile.manage', locale) })
    ).toHaveAttribute('href', '/settings/profile');
    expect(draftReads).toEqual([]);

    await page.goto('/electricity');
    await expect(
      main.getByRole('heading', { name: simpleElectricityOrderText('companyProfileTitle', locale) })
    ).toBeVisible();
    await expect(main.locator('a[href^="/electricity/orders/new"]')).toHaveCount(0);

    await page.goto('/app');
    await expect(main.getByRole('heading', { name: shellText('home', locale) })).toBeVisible();
    await expect(main.locator('a[href^="/electricity/orders/new"]')).toHaveCount(0);
    expect(draftReads).toEqual([]);
  });
}

for (const width of [342, 777]) {
  test(`checkout navigation overlays the page without shifting it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 716 });
    await fixture(page, 'advanced', 'fa', 4);
    const checkout = `${path('advanced')}?step=4`;
    await page.goto(checkout);
    await expect(page.locator('#advanced-address-title')).toBeVisible();

    const main = page.locator('#main-content');
    await main.evaluate((element) => (element.scrollTop = 80));
    const position = await main.boundingBox();
    const scroll = await main.evaluate((element) => element.scrollTop);
    const button = page.getByRole('button', { name: shellText('menu', 'fa'), exact: true });
    await button.click();

    const drawer = page.getByRole('dialog', { name: shellText('menu', 'fa') });
    await expect(drawer).toBeVisible();
    await page.keyboard.press('Tab');
    expect(await drawer.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await expect
      .poll(async () => {
        const bounds = await drawer.boundingBox();
        if (!bounds) return false;
        const expectedWidth = width === 342 ? bounds.width === width : bounds.width < width;
        return (
          expectedWidth &&
          bounds.x + bounds.width === width &&
          bounds.y === 0 &&
          bounds.height === 716
        );
      })
      .toBe(true);
    expect(await main.boundingBox()).toEqual(position);
    expect(await main.evaluate((element) => element.scrollTop)).toBe(scroll);

    await drawer.getByRole('button', { name: shellText('close', 'fa') }).click();
    await expect(drawer).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page).toHaveURL(checkout);
  });
}

for (const mode of ['simple', 'advanced'] as const)
  for (const locale of ['en', 'fa'] as const)
    test(`${mode} electricity searches saved delivery addresses and reviews the chosen address (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale, mode === 'simple' ? 2 : 4);
      await page.setViewportSize({ width: 320, height: 844 });
      const longAddress =
        locale === 'fa'
          ? 'تهران، خیابان ولیعصر، ساختمان سرو، ورودی دوم، طبقه سوم، واحد ۱۴'
          : 'West warehouse, Evergreen Avenue, second entrance, third floor, unit 14';
      const additional = ['North workshop', 'East branch', longAddress].map(
        (fullAddress, index) => ({
          ...address,
          id: `91000000-0000-4000-8000-00000000000${index}`,
          fullAddress,
          postalCode: ['3456789012', '4567890123', '7890123456'][index]!,
          mainAddress: false,
        })
      );
      const target = additional[2]!;
      await page.route(`**/api/profiles/${profileId}/addresses`, (route) =>
        route.fulfill({ json: { addresses: [address, ...additional] } })
      );
      const orderPath =
        mode === 'simple' ? '/electricity/orders/new' : '/electricity/orders/new/advanced';
      await page.goto(`${orderPath}?step=${mode === 'simple' ? 1 : 4}`);
      const picker = page.getByRole('combobox', {
        name: t('electricity.order.selectAddress', locale),
        exact: true,
      });
      const selectedAddress = page.locator(
        mode === 'simple' ? '#order-saved-address-address' : '#advanced-saved-address-address'
      );
      await expect(picker).toHaveValue('');
      await expect(picker).toHaveAttribute(
        'placeholder',
        savedAddressPickerLabels(locale).findAnother
      );
      await expect(selectedAddress).toContainText(address.fullAddress);
      await expect(picker).toHaveAccessibleDescription(new RegExp(address.postalCode));
      await picker.fill('missing address');
      await expect(
        page.getByText(savedAddressPickerLabels(locale).noMatches, { exact: true })
      ).toBeVisible();
      await picker.press('Escape');
      await expect(picker).toHaveValue('');
      await expect(selectedAddress).toContainText(address.fullAddress);
      await picker.fill(locale === 'fa' ? '۷۸۹۰۱۲۳۴۵۶' : '7890123456');
      await expect(page.getByRole('option')).toHaveCount(1);
      await expect(
        page.getByRole('option', { name: target.fullAddress, exact: true })
      ).toBeVisible();
      await picker.press('Enter');
      await expect(picker).toHaveValue('');
      await expect(selectedAddress).toContainText(target.fullAddress);
      await expect(selectedAddress).toContainText(target.postalCode);
      await expect(picker).toHaveAccessibleDescription(new RegExp(target.fullAddress));
      await expect(picker).toHaveAccessibleDescription(new RegExp(target.postalCode));
      expect(state.orders).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
      ).toBe(true);
      await next(page, mode, locale).click();
      await expect(page).toHaveURL(`${orderPath}?step=${mode === 'simple' ? 2 : 5}`);
      await expect(
        page.getByRole('definition').filter({ hasText: target.fullAddress })
      ).toBeVisible();
      expect(state.saves.at(-1)?.data).toMatchObject({ addressId: target.id });
      expect(state.orders).toEqual([]);

      state.draft.data.addressId = '90000000-0000-4000-8000-000000000001';
      await page.reload();
      await expect(page).toHaveURL(`${orderPath}?step=${mode === 'simple' ? 1 : 4}`);
      await expect(picker).toHaveValue('');
      await expect(picker).toHaveAccessibleDescription(
        fundingText('electricity.order.savedAddressUnavailable', locale)
      );
      await expect(picker).toHaveAttribute('aria-invalid', 'true');
      await expect(picker).toBeFocused();
      await expect(picker).toBeInViewport();
      await expect(next(page, mode, locale)).toBeDisabled();
    });

for (const mode of ['simple', 'advanced'] as const)
  for (const locale of ['en', 'fa'] as const)
    test(`${mode} electricity requires a replacement for an unavailable draft address (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale, 5);
      const missingAddress = '90000000-0000-4000-8000-000000000001';
      state.draft.data.addressId = missingAddress;
      const orderPath =
        mode === 'simple' ? '/electricity/orders/new' : '/electricity/orders/new/advanced';
      const addressStep = mode === 'simple' ? 1 : 4;
      const reviewStep = mode === 'simple' ? 2 : 5;
      let finishRead!: () => void;
      const addressesPending = new Promise<void>((resolve) => (finishRead = resolve));
      if (mode === 'simple')
        await page.route(`**/api/profiles/${profileId}/addresses`, async (route) => {
          await addressesPending;
          return route.fulfill({ json: { addresses: [address] } });
        });
      try {
        await page.goto(`${orderPath}?step=${addressStep}`);
        if (mode === 'simple') {
          await expect(field(page, mode)).toHaveValue('100');
          await field(page, mode).focus();
        }
      } finally {
        finishRead();
      }
      const notice = fundingText('electricity.order.savedAddressUnavailable', locale);
      expect(notice).not.toBe('electricity.order.savedAddressUnavailable');
      const group = page.getByRole('radiogroup', {
        name: t('electricity.order.selectAddress', locale),
        exact: true,
      });
      const replacement = group.getByRole('radio');
      await expect(group).toHaveAccessibleDescription(notice);
      if (mode === 'simple') await expect(field(page, mode)).toBeFocused();
      await expect(replacement).not.toBeChecked();
      expect(state.saves).toEqual([]);
      await page.goto(`${orderPath}?step=${reviewStep}`);
      await expect(page).toHaveURL(`${orderPath}?step=${addressStep}`);
      await expect(group).toHaveAccessibleDescription(notice);
      await expect(group).toHaveAttribute('aria-invalid', 'true');
      await expect(replacement).toBeFocused();
      await expect(next(page, mode, locale)).toBeDisabled();
      await replacement.check();
      await expect(page.getByText(notice, { exact: true })).toHaveCount(0);
      await expect(next(page, mode, locale)).toBeEnabled();
      await next(page, mode, locale).click();
      await expect(page).toHaveURL(`${orderPath}?step=${reviewStep}`);
      expect(state.saves.at(-1)?.data).toMatchObject({
        addressId: address.id,
        ...(mode === 'simple' ? { totalKwh: '100' } : { quantities: { thermal: '100' } }),
      });
      expect(state.orders).toEqual([]);
    });

for (const locale of ['en', 'fa'] as const)
  test(`simple electricity dependent address recovery keeps the draft city (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'simple', locale, 4);
    const provinceId = '99999999-9999-4999-8999-999999999999';
    const cityId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    let valid = false;
    let added: typeof address | null = null;
    const writes: Record<string, unknown>[] = [];
    await page.route('**/api/geography/provinces', (route) =>
      route.fulfill({ json: [{ id: provinceId, nameFa: 'فارس', nameEn: 'Fars' }] })
    );
    await page.route(`**/api/geography/provinces/${provinceId}/cities`, (route) =>
      route.fulfill({
        status: valid ? 200 : 503,
        json: [{ id: cityId, provinceId, nameFa: 'شیراز', nameEn: 'Shiraz' }],
      })
    );
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (route.request().method() !== 'POST')
        return route.fulfill({ json: { addresses: added ? [address, added] : [address] } });
      const body = route.request().postDataJSON();
      writes.push(body);
      const row = { id: receipt.invoiceId, profileId, ...body, mainAddress: false };
      added = row;
      return route.fulfill({
        status: 201,
        json: { ...row, createdAt: startAt, updatedAt: startAt },
      });
    });
    await page.goto('/electricity/order?step=4');
    await expect(
      page.getByRole('radiogroup', {
        name: t('electricity.order.selectAddress', locale),
        exact: true,
      })
    ).toHaveAttribute('aria-required', 'true');
    await page
      .getByRole('button', { name: t('electricity.order.addAddress', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/settings\/addresses\/new/);
    for (const field of [1, 2, 3, 4])
      await expect(page.locator(`#addresses-field-${field}`)).toHaveAttribute(
        'aria-required',
        'true'
      );
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-1'),
      locale === 'fa' ? 'فارس' : 'Fars'
    );
    const city = page.locator('#addresses-field-2');
    await expect(city).toBeDisabled();
    const error = page
      .getByRole('alert')
      .filter({ hasText: t('settings.addresses.error.loadCities', locale) });
    await expect(error).toBeVisible();
    await page.locator('#addresses-field-3').fill('Retained power address');
    const postalCode = page.locator('#addresses-field-4');
    await expect(postalCode).toHaveAttribute('inputmode', 'numeric');
    await postalCode.fill(locale === 'fa' ? '۰۳۴۵۶۷۸۹۰۱' : '0345678901');
    valid = true;
    await page
      .getByRole('button', { name: t('settings.addresses.retry', locale), exact: true })
      .click();
    await city.fill(locale === 'fa' ? 'Shir' : 'شیر');
    const cityName = locale === 'fa' ? 'شیراز' : 'Shiraz';
    await expect(page.getByRole('option', { name: cityName, exact: true })).toBeVisible();
    await city.press('Enter');
    await expect(city).toHaveValue(cityName);
    await expect(page.locator('#addresses-field-3')).toHaveValue('Retained power address');
    const saveAddress = page.getByRole('button', {
      name: addressWorkspaceText('saveAndReturn', locale),
      exact: true,
    });
    await saveAddress.click();
    await expect(postalCode).toHaveAttribute('aria-invalid', 'true');
    await expect(postalCode).toHaveAccessibleDescription(
      new RegExp(t('settings.addresses.validation.postalCode', locale).replace(/\.$/, ''))
    );
    await expect(postalCode).toBeFocused();
    expect(writes).toHaveLength(0);
    await postalCode.fill(locale === 'fa' ? '۲۳۴۵۶ - ۷۸۹۰۱' : '23456-78901');
    await expect(postalCode).toHaveValue(locale === 'fa' ? '۲۳۴۵۶۷۸۹۰۱' : '2345678901');
    await saveAddress.click();
    await expect(city).toHaveCount(0);
    expect(writes).toEqual([
      {
        provinceId,
        cityId,
        fullAddress: 'Retained power address',
        postalCode: '2345678901',
        idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
      },
    ]);
    await expect(page).toHaveURL(/\/electricity\/orders\/new\?step=1$/);
    await expect(page.locator(`#order-address-${receipt.invoiceId}`)).toBeChecked();
    await expect(page.locator('#electricity-address-title')).toBeFocused();
    expect(state.orders).toHaveLength(0);
  });

async function fixture(page: Page, mode: Mode, locale: Locale, step = 2) {
  const state = {
    draft: {
      currentStep: step,
      data:
        mode === 'simple'
          ? { period: 'next_week', totalKwh: '100', addressId: address.id }
          : {
              startAt,
              endAt,
              quantities: { thermal: '100', green: '0', free_market: '0', energy_saving: '0' },
              addressId: address.id,
            },
    } as { currentStep: number; data: Record<string, unknown> },
    saves: [] as Array<{ currentStep: number; data: Record<string, unknown> }>,
    orders: [] as Record<string, unknown>[],
    revision: null as string | null,
    draftDiscarded: false,
    saveMismatch: false,
    saveStatus: 200,
    saveGate: null as Promise<void> | null,
    orderGate: null as Promise<void> | null,
    invalidOrder: false,
    giftDiscountIrR: '0',
    orderBodies: [] as Array<string | null>,
    orderReplies: 0,
  };
  await page.clock.setFixedTime(fixtureNow);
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
        navigation: { ...fullNavigation('customer', 'LEGAL'), profileId },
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
            profileType: 'LEGAL',
            title: 'Buyer',
            status: 'ACTIVE',
            isDefault: true,
            firstName: null,
            lastName: null,
            nationalId: null,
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
  await page.route('**/api/products/electricity', (r) => r.fulfill({ json: products }));
  await page.route(`**/api/profiles/${profileId}/addresses`, (r) =>
    r.fulfill({ json: { addresses: [address] } })
  );
  await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
    route.fulfill({ json: { profileId, canEdit: true } })
  );
  await page.route('**/api/geography/provinces', (r) =>
    r.fulfill({ json: [{ id: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' }] })
  );
  await page.route(`**/api/geography/provinces/${address.provinceId}/cities`, (r) =>
    r.fulfill({
      json: [
        { id: address.cityId, provinceId: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' },
      ],
    })
  );
  await page.route('**/api/electricity/periods/simple', (r) =>
    r.fulfill({
      json: {
        periods: [
          'current_month',
          'next_month',
          'current_week',
          'next_week',
          'week_after_next',
        ].map((key) => ({ key, start: startAt, end: endAt })),
      },
    })
  );
  await page.route('**/api/electricity/periods/advanced', (r) =>
    r.fulfill({
      json: { limits: { leadTimeDays: 0, maxContractDuration: 24 }, mandatoryGreenEnabled: true },
    })
  );
  await page.route(`**/api/electricity/bill-data/${profileId}?*`, (r) =>
    r.fulfill({ json: { available: false, reason: 'unconfigured', manualEntryAllowed: true } })
  );
  await page.route(`**/api/wallet/${profileId}`, (r) =>
    r.fulfill({ json: { balance: '20000000', currency: 'IRR' } })
  );
  await page.route(`**/api/electricity/drafts/${mode}/guarded?*`, (r) => {
    if (r.request().method() === 'DELETE') {
      expect(r.request().headers()['x-draft-revision']).toBe(state.revision ?? 'initial');
      state.revision = randomUUID();
      state.draftDiscarded = true;
      state.draft = {
        currentStep: 1,
        data:
          mode === 'simple'
            ? { period: 'next_week', totalKwh: '', addressId: '' }
            : { startAt, endAt, quantities: {}, addressId: '' },
      };
      return r.fulfill({ json: { discarded: true, profileId, mode, revision: state.revision } });
    }
    return r.fulfill({
      json: {
        ...state.draft,
        ...(state.draftDiscarded ? { data: null } : {}),
        revision: state.revision,
      },
    });
  });
  await page.route(`**/api/electricity/drafts/${mode}/guarded`, async (r) => {
    const expectedRevision = r.request().headers()['x-draft-revision'];
    expect(expectedRevision).toBe(state.revision ?? 'initial');
    const input = r.request().postDataJSON();
    state.saves.push(input);
    await state.saveGate;
    if (expectedRevision !== (state.revision ?? 'initial'))
      return r.fulfill({ status: 409, json: {} }).catch(() => {});
    if (state.saveStatus !== 200) return r.fulfill({ status: state.saveStatus, json: {} });
    if (state.saveMismatch)
      return r.fulfill({
        json: { currentStep: input.currentStep, data: {}, revision: randomUUID() },
      });
    state.draft = input;
    state.draftDiscarded = false;
    state.revision = randomUUID();
    return r.fulfill({
      json: {
        currentStep: input.currentStep,
        data: input.data,
        updatedAt: '2026-10-02T10:00:00.000Z',
        revision: state.revision,
      },
    });
  });
  await page.route(`**/api/electricity/preview/${mode}`, (r) => {
    const input = r.request().postDataJSON();
    const quantity = input.totalKwh ?? input.quantities.thermal;
    const discountIrR = input.giftCode ? state.giftDiscountIrR : '0';
    const totalIrR = (10000000n - BigInt(discountIrR)).toString();
    return r.fulfill({
      json: {
        reviewDigest: 'a'.repeat(64),
        periodStart: startAt,
        periodEnd: endAt,
        durationHours: '168',
        totalKwh: quantity,
        averagePowerKw: '0.6',
        greenRuleApplies: false,
        mandatoryGreenEnabled: true,
        walletBalanceIrR: '20000000',
        lines: [
          {
            productId: products[0]!.id,
            systemKey: 'thermal',
            quantityKwh: quantity,
            unitPriceIrR: '100000',
            subtotalIrR: '10000000',
            discountIrR,
            vatIrR: '0',
            totalIrR,
          },
        ],
        subtotalIrR: '10000000',
        discountIrR,
        vatIrR: '0',
        totalIrR,
      },
    });
  });
  await page.route(`**/api/electricity/orders/${mode}`, async (r) => {
    state.orderBodies.push(r.request().postData());
    state.orders.push(r.request().postDataJSON());
    const json = state.invalidOrder ? { orderId: receipt.orderId } : receipt;
    await state.orderGate;
    await r.fulfill({ status: 201, json }).catch((error: unknown) => {
      if (state.orderReplies !== 0 || !state.orderGate) throw error;
    });
    state.orderReplies++;
  });
  return state;
}

for (const locale of ['en', 'fa'] as const) {
  test(`advanced electricity confirms the intended delivery address (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'advanced', locale, 4);
    delete state.draft.data.addressId;
    const timestamps = { createdAt: startAt, updatedAt: startAt };
    const saved = { ...address, ...timestamps, mainAddress: false };
    const alternate = {
      ...saved,
      id: 'aa111111-1111-4111-8111-111111111111',
      fullAddress: 'Other delivery site',
    };
    const added = {
      ...saved,
      id: receipt.invoiceId,
      fullAddress: 'New Power Street',
      postalCode: '2345678901',
      mainAddress: false,
    };
    let created = false;
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          profiles: [
            {
              id: profileId,
              profileType: 'LEGAL',
              title: 'Buyer',
              status: 'ACTIVE',
              isDefault: true,
              firstName: null,
              lastName: null,
              nationalId: null,
            },
          ],
          activeProfileId: profileId,
          hasDefault: true,
        },
      })
    );
    await page.route(`**/api/profiles/${profileId}/addresses/access`, (route) =>
      route.fulfill({ json: { profileId, canEdit: true } })
    );
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (route.request().method() === 'POST') {
        created = true;
        return route.fulfill({ status: 201, json: added });
      }
      return route.fulfill({
        json: { addresses: created ? [saved, alternate, added] : [saved, alternate] },
      });
    });
    await page.goto(`${path('advanced')}?step=4`);
    const oldRadio = page.locator(`input[type=radio][value="${saved.id}"]`);
    await expect(oldRadio).toBeVisible();
    await expect(page.locator('input[name="addressId"]:checked')).toHaveCount(0);
    const next = page.getByRole('button', {
      name: t('electricity.order.next', locale),
      exact: true,
    });
    await expect(next).toBeDisabled();
    const deliveryTimes = page.locator('main time');
    await expect(deliveryTimes.first()).toHaveAttribute('datetime', startAt);
    await expect(deliveryTimes.last()).toHaveAttribute('datetime', endAt);
    await expect(page.getByText('0.6 kW', { exact: true })).toBeVisible();
    await oldRadio.check();
    await expect(next).toBeEnabled();
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      await expect
        .poll(() =>
          next.evaluate((control) => {
            const { left, right, top, bottom } = control.getBoundingClientRect();
            const edges = [left, top, innerWidth - right, innerHeight - bottom];
            return (
              edges.every((edge) => Math.round(edge * devicePixelRatio) >= 0) &&
              control.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
            );
          })
        )
        .toBe(true);
    }
    await page
      .getByRole('button', { name: t('electricity.order.addAddress', locale), exact: true })
      .click();
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-1'),
      locale === 'fa' ? 'تهران' : 'Tehran'
    );
    await selectAddressLocation(
      page,
      page.locator('#addresses-field-2'),
      locale === 'fa' ? 'تهران' : 'Tehran'
    );
    await page.locator('#addresses-field-3').fill(added.fullAddress);
    await page.locator('#addresses-field-4').fill(added.postalCode);
    const backToOrder = page.getByRole('main').getByRole('link', {
      name: t('settings.addresses.returnToAdvancedOrder', locale),
      exact: true,
    });
    await expect(backToOrder).toHaveAttribute('href', path('advanced'));
    await backToOrder.click();
    const leaveAddress = page.getByRole('dialog', {
      name: addressWorkspaceText('leaveTitle', locale),
    });
    await leaveAddress
      .getByRole('button', { name: addressWorkspaceText('keepEditing', locale) })
      .click();
    await expect(page.locator('#addresses-field-3')).toHaveValue(added.fullAddress);
    expect(created).toBe(false);
    await page
      .getByRole('button', { name: addressWorkspaceText('saveAndReturn', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\/advanced\?step=4$/);
    await expect(page.locator(`input[type=radio][value="${added.id}"]`)).toBeChecked();
    expect(state.orders).toHaveLength(0);
    const save = page.getByRole('button', {
      name: t('electricity.order.saveDraft', locale),
      exact: true,
    });
    await save.click();
    await expect.poll(() => state.draft.data.addressId).toBe(added.id);
    expect(state.draft).toMatchObject({ currentStep: 4, data: { quantities: { thermal: '100' } } });
    await oldRadio.check();
    await save.click();
    await expect.poll(() => state.draft.data.addressId).toBe(saved.id);
    await page.reload();
    await expect(oldRadio).toBeChecked();
    await next.click();
    const reviewTimes = page.locator('[data-review-section="period"] time');
    await expect(reviewTimes.first()).toHaveAttribute('datetime', startAt);
    await expect(reviewTimes.last()).toHaveAttribute('datetime', endAt);
    await expect(page.getByText('0.6 kW', { exact: true })).toBeVisible();
  });

  for (const mode of ['simple', 'advanced'] as const) {
    test(
      `${mode} electricity quantity intake is accessible (${locale})`,
      { tag: '@a11y-critical' },
      async ({ page }) => {
        const state = await fixture(page, mode, locale);
        await page.goto(`${path(mode)}?step=2`);
        await expect(field(page, mode)).toHaveValue('100');
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
        await scanCriticalMain(page);
        expect(state.orders).toEqual([]);
      }
    );

    test(`${mode} delivery address rejects mixed profiles and retries without writing (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale, 4);
      const privateAddress = 'Private address from another profile';
      let includeForeignAddress = true;
      const methods: string[] = [];
      await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
        methods.push(route.request().method());
        const addresses = includeForeignAddress
          ? [
              address,
              {
                ...address,
                id: receipt.invoiceId,
                profileId: receipt.orderId,
                fullAddress: privateAddress,
              },
            ]
          : [address];
        return route.fulfill({ json: { addresses } });
      });
      await page.goto(`${path(mode)}?step=4`);
      const errorMessage =
        mode === 'simple'
          ? addressesText('loadSavedAddressesError', locale)
          : simpleElectricityOrderText('draftLoadFailed', locale);
      const alert = page.getByRole('alert').filter({ hasText: errorMessage });
      await expect(alert).toBeVisible();
      await expect(page.getByText(privateAddress)).toHaveCount(0);
      await expect(page.getByText(address.fullAddress)).toHaveCount(0);

      includeForeignAddress = false;
      await alert
        .getByRole('button', { name: t('electricity.order.retry', locale), exact: true })
        .press('Enter');
      const group = page.getByRole('radiogroup', {
        name: t('electricity.order.selectAddress', locale),
        exact: true,
      });
      await expect(group.getByRole('radio')).toHaveCount(1);
      await expect(group.getByRole('radio')).toBeChecked();
      await expect(group).toContainText(address.fullAddress);
      await expect(page.getByText(privateAddress)).toHaveCount(0);
      expect(methods).toEqual(['GET', 'GET']);
      expect(state.saves).toEqual([]);
      expect(state.orders).toEqual([]);
    });
  }
}

for (const locale of ['en', 'fa'] as const)
  test(`advanced electricity retries stalled settings and draft reads (${locale})`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-10-02T10:00:00Z') });
    const state = await fixture(page, 'advanced', locale);
    const draftUrl = `**/api/electricity/drafts/advanced/guarded?profileId=${profileId}`;
    const settingsUrl = '**/api/electricity/periods/advanced';
    let settingsReads = 0;
    let draftReads = 0;
    await page.route(settingsUrl, (route) => {
      if (++settingsReads > 1) return route.fallback();
    });
    await page.route(draftUrl, (route) => {
      if (++draftReads > 1) return route.fallback();
    });
    await page.goto('/electricity/advanced?step=2');
    const retry = page.getByRole('button', { name: t('electricity.order.retry', locale) });
    const heading = page.getByRole('main').getByRole('heading', { level: 1 });
    for (const reads of [() => settingsReads, () => draftReads]) {
      await expect.poll(reads).toBe(1);
      await expect(heading).toHaveText(t('electricity.advanced.title', locale));
      await expect(field(page, 'advanced')).toHaveCount(0);
      await page.clock.fastForward(15_001);
      await expect(retry).toBeVisible();
      await expect(heading).toHaveText(t('electricity.advanced.title', locale));
      await expect(field(page, 'advanced')).toHaveCount(0);
      await retry.click();
    }
    await expect(field(page, 'advanced')).toHaveValue('100');
    await expect(retry).toHaveCount(0);
    expect(settingsReads).toBe(2);
    expect(draftReads).toBe(2);
    expect(state.saves).toHaveLength(0);
    expect(state.orders).toHaveLength(0);
  });
const checkDraft = (page: Page, locale: Locale) =>
  page.getByRole('button', { name: confirmationText('checkStatus', locale), exact: true });
const retryDraft = (page: Page, locale: Locale) =>
  page.getByRole('button', {
    name: locale === 'fa' ? 'تلاش دوباره برای تغییر بررسی‌شده' : 'Retry the reviewed draft change',
    exact: true,
  });

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['simple', 'advanced'] as const)
    test(`${mode} retains local fields and reloads a newer saved draft after timeout (${locale})`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date('2026-10-02T10:00:00Z') });
      const state = await fixture(page, mode, locale);
      let release!: () => void;
      state.saveGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.goto(`${path(mode)}?step=2`);
      await expect(field(page, mode)).toHaveValue('100');
      await field(page, mode).fill('120');
      try {
        const advance = next(page, mode, locale);
        await advance.click();
        await expect.poll(() => state.saves.length).toBe(1);
        await expect(advance).toBeDisabled();
        await expect(button(page, 'electricity.order.saveDraft', locale)).toBeDisabled();
        await expect(
          page
            .locator('[data-wizard-actions]')
            .getByRole('status')
            .filter({ hasText: t('electricity.order.savingDraft', locale) })
        ).toHaveCount(1);
        await page.clock.fastForward(15_001);
        await expect(checkDraft(page, locale)).toBeVisible();
        await expect(
          page
            .locator('[data-sonner-toast]')
            .filter({ hasText: confirmationText('unconfirmed', locale) })
        ).toHaveCount(0);
        expect(state.saves).toHaveLength(1);
        state.revision = randomUUID();
        if (mode === 'simple') state.draft.data.totalKwh = '160';
        else (state.draft.data.quantities as Record<string, string>).thermal = '160';
        await checkDraft(page, locale).click();
        await expect(field(page, mode)).toHaveValue('120');
        await expect(retryDraft(page, locale)).toHaveCount(0);
        await page
          .getByRole('button', {
            name: locale === 'fa' ? 'بارگذاری دوباره پیشرفت ذخیره‌شده' : 'Reload saved progress',
            exact: true,
          })
          .click();
        await expect(field(page, mode)).toHaveValue('160');
        await expect(page).toHaveURL(mode === 'simple' ? /\?step=1$/ : /\?step=2$/);
        expect(state.saves).toHaveLength(1);
        expect(state.orders).toHaveLength(0);
      } finally {
        release();
      }
    });

const button = (page: Page, key: Parameters<typeof t>[0], locale: Locale) =>
  page.getByRole('button', { name: t(key, locale), exact: true });
const next = (page: Page, mode: Mode, locale: Locale) =>
  button(page, mode === 'simple' ? 'electricity.order.review' : 'electricity.order.next', locale);
const back = (page: Page, mode: Mode, locale: Locale) =>
  button(page, mode === 'simple' ? 'electricity.order.edit' : 'electricity.order.back', locale);

for (const mode of ['simple', 'advanced'] as const) {
  test(`${mode} electricity recovers when a gift code expires at submission`, async ({ page }) => {
    const locale = 'en';
    const code = 'SUMMER-10';
    const state = await fixture(page, mode, locale, 5);
    state.draft.data.giftCode = code;
    const rejected: Record<string, unknown>[] = [];
    await page.route(`**/api/electricity/orders/${mode}`, (route) => {
      const body = route.request().postDataJSON();
      if (body.giftCode !== code) return route.fallback();
      rejected.push(body);
      return route.fulfill({
        status: 400,
        json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] } },
      });
    });
    await page.goto(`${path(mode)}?step=5`);
    const submit = button(page, 'electricity.order.submit', locale);
    const giftSummary = page.locator('[data-review-section=gift] summary');
    const acknowledge = page.getByRole('checkbox', {
      name: confirmationText('acknowledge', locale),
      exact: true,
    });
    await approveRiskConfirmation(page, locale, 'financial');
    await submit.click();
    await expect(giftSummary).toBeFocused();
    await expect(giftSummary).toHaveAccessibleDescription(
      `${code} ${t('electricity.order.giftQuoteRejected', locale)}`
    );
    await expect(submit).toBeDisabled();
    await expect(acknowledge).not.toBeChecked();
    expect(rejected).toHaveLength(1);
    expect(state.orders).toHaveLength(0);
    const quote = page.waitForRequest(`**/api/electricity/preview/${mode}`);
    await page.getByRole('button', { name: 'Clear code', exact: true }).click();
    expect((await quote).postDataJSON()).not.toHaveProperty('giftCode');
    await expect(submit).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
    await submit.click();
    await expect.poll(() => state.orders.length).toBe(1);
    expect(state.orders[0]).not.toHaveProperty('giftCode');
    expect(state.orders[0]!.idempotencyKey).not.toBe(rejected[0]!.idempotencyKey);
    expect(state.saves).toHaveLength(0);
  });
}

test('simple electricity applies and clears gift codes on final review', async ({ page }) => {
  const locale = 'en';
  const state = await fixture(page, 'simple', locale, 1);
  state.giftDiscountIrR = '1000000';
  await page.goto('/electricity/orders/new');
  const review = next(page, 'simple', locale);
  await expect(review).toBeEnabled();
  const disclosure = page.locator('#electricity-gift-details');
  const gift = page.locator('#electricity-gift');
  const hint = page.getByText(t('electricity.order.applyGiftFirst', locale), { exact: true });
  await expect(gift).toBeHidden();
  await disclosure.click();
  expect(await canPasteGiftCode(gift, 'POWER-START-'.repeat(9))).toBe(false);
  await expect(gift).toHaveValue('');
  await expect(gift).toHaveAccessibleDescription(giftCodePasteText[locale]);
  await expect(gift).toBeFocused();
  expect(await canPasteGiftCode(gift, 'A'.repeat(100))).toBe(true);
  await expect(gift).not.toHaveAttribute('aria-describedby');
  await gift.fill('POWER-START');
  await expect(gift).toHaveAccessibleDescription(t('electricity.order.applyGiftFirst', locale));
  await expect(review).toBeDisabled();
  await disclosure.click();
  await expect(hint).toBeVisible();
  await expect(disclosure).toHaveAccessibleDescription(
    `POWER-START ${t('electricity.order.pendingGiftCode', locale)} ${t('electricity.order.applyGiftFirst', locale)}`
  );
  await disclosure.click();
  const applying = page.waitForRequest('**/api/electricity/preview/simple');
  await gift.press('Enter');
  expect((await applying).postDataJSON()).toMatchObject({ giftCode: 'POWER-START' });
  await expect(review).toBeEnabled();
  await expect(disclosure).toHaveAccessibleDescription(/POWER-START.*Discount.*1,000,000/);
  expect(state.saves).toEqual([]);
  expect(state.orders).toEqual([]);
  await review.click();
  await expect(page).toHaveURL(/step=2$/);
  const submit = button(page, 'electricity.order.submit', locale);
  const acknowledge = page.getByRole('checkbox', {
    name: confirmationText('acknowledge', locale),
    exact: true,
  });
  await approveRiskConfirmation(page, locale, 'financial');
  await expect(submit).toBeEnabled();
  await page.locator('[data-review-section=gift] summary').press('Enter');
  await expect(gift).toBeFocused();
  await expect(gift).toHaveValue('POWER-START');
  await gift.fill('POWER-REVISED');
  await expect(page.locator('#electricity-gift-discount')).toHaveCount(0);
  const replacementHint = t('electricity.order.replacePendingGiftCode', locale);
  await expect(page.getByText(replacementHint, { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  const currentQuote = `${t('electricity.order.currentQuoteGiftCode', locale)} POWER-START`;
  await expect(gift).toHaveAccessibleDescription(`${replacementHint} ${currentQuote}`);
  const giftSummary = page.locator('[data-review-section=gift] summary');
  await giftSummary.click();
  await expect(giftSummary).toHaveAccessibleDescription(
    `POWER-REVISED ${t('electricity.order.pendingGiftCode', locale)} ${replacementHint} ${currentQuote}`
  );
  await page
    .getByRole('button', { name: t('electricity.order.keepAppliedGiftCode', locale), exact: true })
    .click();
  await expect(gift).toHaveValue('POWER-START');
  await expect(gift).toBeHidden();
  await expect(giftSummary).toBeFocused();
  await expect(acknowledge).toBeChecked();
  await expect(submit).toBeEnabled();
  await giftSummary.click();
  await gift.fill('POWER-REVISED');
  const reapplying = page.waitForRequest('**/api/electricity/preview/simple');
  await gift.press('Enter');
  expect((await reapplying).postDataJSON()).toMatchObject({ giftCode: 'POWER-REVISED' });
  await expect(acknowledge).not.toBeChecked();
  await expect(submit).toBeDisabled();
  const clearing = page.waitForRequest('**/api/electricity/preview/simple');
  await page.getByRole('button', { name: 'Clear code', exact: true }).click();
  expect((await clearing).postDataJSON()).not.toHaveProperty('giftCode');
  await expect(gift).toHaveValue('');
  await expect(gift).toBeFocused();
  await expect(page).toHaveURL(/step=2$/);
  await page.route('**/api/electricity/preview/simple', (route) =>
    route.request().postDataJSON().giftCode === 'SPRING-USED'
      ? route.fulfill({
          status: 400,
          json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] } },
        })
      : route.fallback()
  );
  await gift.fill('SPRING-USED');
  await gift.press('Enter');
  await expect(gift).toHaveAccessibleDescription(t('electricity.order.giftQuoteRejected', locale));
  await expect(submit).toBeDisabled();
  await giftSummary.click();
  const requote = page.waitForRequest('**/api/electricity/preview/simple');
  await page.getByRole('button', { name: 'Clear code', exact: true }).click();
  expect((await requote).postDataJSON()).not.toHaveProperty('giftCode');
  await expect(giftSummary).toBeFocused();
  expect(state.saves.map(({ currentStep }) => currentStep)).toEqual([5]);
  expect(state.orders).toEqual([]);
});

test('advanced gift rejection can be corrected from a saved quantity step', async ({ page }) => {
  const locale = 'en';
  const state = await fixture(page, 'advanced', locale, 2);
  state.draft.data = { ...state.draft.data, giftCode: 'SPRING-USED' };
  await page.route('**/api/electricity/preview/advanced', (route) =>
    route.request().postDataJSON().giftCode === 'SPRING-USED'
      ? route.fulfill({
          status: 400,
          json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['giftCode'] } },
        })
      : route.fallback()
  );
  await page.goto('/electricity/orders/new/advanced?step=2');
  const gift = page.locator('#advanced-gift');
  const summary = page.locator('details').filter({ has: gift }).locator('summary');
  const rejection = page.getByRole('alert').filter({
    hasText: t('electricity.order.giftQuoteRejected', locale),
  });
  const advance = next(page, 'advanced', locale);
  await expect(advance).toBeDisabled();
  await expect(gift).toBeHidden();
  await expect(summary).toHaveAccessibleDescription(
    `SPRING-USED ${t('electricity.order.giftQuoteRejected', locale)}`
  );
  await rejection.scrollIntoViewIfNeeded();
  const requote = page.waitForRequest('**/api/electricity/preview/advanced');
  await page.getByRole('button', { name: 'Clear code', exact: true }).click();
  expect((await requote).postDataJSON()).not.toHaveProperty('giftCode');
  await expect(summary).toBeFocused();
  await expect(rejection).toHaveCount(0);
  await expect(advance).toBeEnabled();
  expect(state.saves).toEqual([]);
  expect(state.orders).toEqual([]);
});

test('advanced electricity refreshes the gift quote without an extra apply step', async ({
  page,
  isMobile,
}) => {
  const locale = 'en';
  const state = await fixture(page, 'advanced', locale, 3);
  state.giftDiscountIrR = '1000000';
  let release: (() => void) | undefined;
  await page.route('**/api/electricity/preview/advanced', async (route) => {
    if (route.request().postDataJSON().giftCode !== 'UNAVAILABLE') return route.fallback();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return route.fulfill({ status: 400, json: {} });
  });
  try {
    await page.goto('/electricity/orders/new/advanced?step=3');
    await expect(page).toHaveURL(/\/electricity\/orders\/new\/advanced\?step=4$/);
    const continueOrder = next(page, 'advanced', locale);
    const gift = page.locator('#advanced-gift');
    const summary = page.locator('details').filter({ has: gift }).locator('summary');
    const mobileTotal = page
      .getByRole('status')
      .filter({ hasText: t('electricity.order.total', locale) });
    await expect(continueOrder).toBeEnabled();
    if (isMobile) await expect(mobileTotal).toBeInViewport();
    await expect(gift).toBeHidden();
    await summary.click();
    await expect(gift).toHaveAccessibleDescription(
      'The price updates automatically when you change the code.'
    );
    await gift.fill('UNAVAILABLE');
    await expect.poll(() => !!release).toBe(true);
    await expect(continueOrder).toBeDisabled();
    if (isMobile) await expect(mobileTotal).toHaveCount(0);
    await gift.press('Enter');
    expect(state.saves).toEqual([]);
    release?.();
    await expect(
      page.getByRole('alert').filter({ hasText: t('electricity.order.previewUnavailable', locale) })
    ).toBeVisible();
    const refreshing = page.waitForRequest('**/api/electricity/preview/advanced');
    await page.getByRole('button', { name: 'Clear code', exact: true }).click();
    expect((await refreshing).postDataJSON()).not.toHaveProperty('giftCode');
    await expect(gift).toHaveValue('');
    await expect(gift).toBeFocused();
    await expect(continueOrder).toBeEnabled();
    if (isMobile) await expect(mobileTotal).toBeInViewport();
    expect(state.saves).toEqual([]);
    expect(state.orders).toEqual([]);
    await gift.fill('POWER-START');
    await expect(continueOrder).toBeEnabled();
    await summary.click();
    await expect(gift).toBeHidden();
    await expect(summary).toHaveAccessibleDescription(/POWER-START.*Discount.*1,000,000/);
    await continueOrder.click();
    await expect(page).toHaveURL(/step=5$/);
    const submit = button(page, 'electricity.order.submit', locale);
    const acknowledge = page.getByRole('checkbox', {
      name: confirmationText('acknowledge', locale),
      exact: true,
    });
    await approveRiskConfirmation(page, locale, 'financial');
    await expect(submit).toBeEnabled();
    await page.locator('[data-review-section=gift] summary').press('Enter');
    await expect(gift).toBeFocused();
    await expect(gift).toHaveValue('POWER-START');
    expect(await canPasteGiftCode(gift, 'POWER-REVISED-'.repeat(8))).toBe(false);
    await expect(gift).toHaveValue('POWER-START');
    await expect(gift).toHaveAccessibleDescription(new RegExp(giftCodePasteText[locale]));
    await expect(acknowledge).toBeChecked();
    await expect(submit).toBeEnabled();
    const refreshed = page.waitForRequest('**/api/electricity/preview/advanced');
    await gift.fill('POWER-REVISED');
    expect((await refreshed).postDataJSON()).toMatchObject({ giftCode: 'POWER-REVISED' });
    await expect(acknowledge).not.toBeChecked();
    await expect(submit).toBeDisabled();
    await expect(page).toHaveURL(/step=5$/);
    expect(state.saves.map(({ currentStep }) => currentStep)).toEqual([5]);
    expect(state.orders).toEqual([]);
  } finally {
    release?.();
  }
});

test('advanced electricity updates the visible total after a quantity edit', async ({ page }) => {
  await fixture(page, 'advanced', 'fa');
  await page.goto('/electricity/orders/new/advanced');
  const continueOrder = next(page, 'advanced', 'fa');
  const price = page.getByRole('status').filter({ hasText: t('electricity.order.total', 'fa') });
  await expect(price).toBeVisible();

  let releaseQuote!: () => void;
  const heldQuote = new Promise<void>((resolve) => (releaseQuote = resolve));
  await page.route('**/api/electricity/preview/advanced', async (route) => {
    await heldQuote;
    await route.fallback();
  });
  try {
    const request = page.waitForRequest('**/api/electricity/preview/advanced');
    const amount = field(page, 'advanced');
    await amount.fill('۱٬۲۳۴');
    await expect(amount).toHaveValue('1234');
    await expect(amount).toHaveAccessibleDescription(/۱٬۲۰۰/);
    expect((await request).postDataJSON().quantities.thermal).toBe('1234');
    await expect(price).toHaveCount(0);
    await expect(continueOrder).toBeDisabled();
  } finally {
    releaseQuote();
  }

  await expect(price).toBeVisible();
  await expect(continueOrder).toBeEnabled();
});

for (const locale of ['en', 'fa'] as const) {
  test(`simple electricity reloads delivery periods without discarding an edit (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'simple', locale);
    let reads = 0;
    let finishMalformedRead!: () => void;
    const malformedRead = new Promise<void>((resolve) => {
      finishMalformedRead = resolve;
    });
    await page.route('**/api/electricity/periods/simple', async (route) => {
      reads++;
      if (reads === 1) return route.fulfill({ status: 503, json: {} });
      if (reads === 2) {
        await malformedRead;
        return route.fulfill({
          json: { periods: [{ key: 'next_week', start: 'invalid', end: endAt }] },
        });
      }
      return route.fallback();
    });
    await page.goto('/electricity/orders/new');
    const retry = page.getByRole('button', {
      name: simpleElectricityOrderText('retryPeriods', locale),
      exact: true,
    });
    const period = page.locator('#electricity-period');
    const quantity = field(page, 'simple');
    await expect(retry).toBeEnabled();
    await expect(period).toBeDisabled();
    await quantity.fill(locale === 'fa' ? '۱٬۲۳۴' : '1,234');
    await retry.press('Enter');
    try {
      await expect.poll(() => reads).toBe(2);
      await expect(retry).toBeDisabled();
    } finally {
      finishMalformedRead();
    }
    await expect(retry).toBeEnabled();
    await expect(period).toBeDisabled();
    await retry.press('Enter');
    await expect(period).toHaveValue('next_week');
    await expect(period).toBeFocused();
    await expect(quantity).toHaveValue('1234');
    await expect(quantity).toHaveAccessibleDescription(
      new RegExp(locale === 'fa' ? '۱٬۲۰۰' : '1,200')
    );
    await expect(next(page, 'simple', locale)).toBeEnabled();
    const dates = page.locator('#electricity-period-dates');
    for (const calendar of ['jalaliCalendar', 'gregorianCalendar'] as const)
      await expect(dates).toContainText(simpleElectricityOrderText(calendar, locale));
    expect(reads).toBe(3);
    expect(state.saves).toHaveLength(0);
    expect(state.orders).toHaveLength(0);
  });

  test(`simple electricity reloads delivery periods from a restored review (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'simple', locale, 5);
    let reads = 0;
    await page.route('**/api/electricity/periods/simple', (route) =>
      ++reads === 1 ? route.fulfill({ status: 503, json: {} }) : route.fallback()
    );
    await page.goto('/electricity/orders/new?step=2');
    const price = page.locator('[data-review-section="price"]');
    const retry = price.getByRole('button', {
      name: simpleElectricityOrderText('retryPeriods', locale),
      exact: true,
    });
    await expect(retry).toBeVisible();
    const quantity = page.locator('[data-review-section="quantity"]');
    await expect(quantity).toContainText(new Intl.NumberFormat(locale).format(100));
    await expect(
      price.getByText(t('electricity.order.total', locale), { exact: true })
    ).toHaveCount(0);
    const preview = page.waitForRequest('**/api/electricity/preview/simple');
    await retry.press('Enter');
    expect((await preview).postDataJSON()).toMatchObject({ period: 'next_week', totalKwh: '100' });
    await expect(page.locator('[data-review-section="period"]')).toContainText(
      simpleElectricityOrderText('gregorianCalendar', locale)
    );
    await expect(
      price.getByText(t('electricity.order.total', locale), { exact: true })
    ).toBeInViewport();
    await expect(page).toHaveURL(/\?step=2$/);
    await expect(button(page, 'electricity.order.submit', locale)).toBeDisabled();
    expect(reads).toBe(2);
    expect(state.saves).toHaveLength(0);
    expect(state.orders).toHaveLength(0);
  });

  test(`simple electricity keeps the review action within reach (${locale})`, async ({
    page,
    isMobile,
  }) => {
    await page.setViewportSize({ width: isMobile ? 390 : 1227, height: 716 });
    const state = await fixture(page, 'simple', locale);
    await page.goto('/electricity/orders/new');
    const review = next(page, 'simple', locale);
    await expect(review).toBeEnabled();
    await expect(review).toBeInViewport({ ratio: 1 });

    if (isMobile) {
      await page.getByRole('main').evaluate((main) => {
        main.scrollTop = 230;
      });
      await expect(review).toBeInViewport({ ratio: 1 });
    }

    await review.click();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\?step=2$/);
    const reviewedPeriod = page.locator('[data-review-section="period"]');
    for (const calendar of ['jalaliCalendar', 'gregorianCalendar'] as const)
      await expect(reviewedPeriod).toContainText(simpleElectricityOrderText(calendar, locale));
    expect(state.saves).toHaveLength(1);
    expect(state.orders).toHaveLength(0);
  });
}

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['simple', 'advanced'] as const) {
    test(`${mode} retries a stalled price preview without submitting (${locale})`, async ({
      page,
    }) => {
      await page.clock.install({ time: new Date('2026-10-02T10:00:00Z') });
      const state = await fixture(page, mode, locale, 5);
      const previews: unknown[] = [];
      await page.route(`**/api/electricity/preview/${mode}`, (route) => {
        previews.push(route.request().postDataJSON());
        if (previews.length > 1) return route.fallback();
      });
      await page.goto(`${path(mode)}?step=5`);
      await expect.poll(() => previews.length).toBe(1);
      const submit = button(page, 'electricity.order.submit', locale);
      await expect(submit).toBeDisabled();
      await expect(
        page.getByRole('status').filter({ hasText: t('electricity.order.previewLoading', locale) })
      ).toBeVisible();
      await page.clock.fastForward(15_001);
      const error = page
        .getByRole('alert')
        .filter({ hasText: t('electricity.order.previewUnavailable', locale) });
      await expect(error).toBeVisible();
      await expect(error.getByRole('link')).toHaveAttribute('href', '/support');
      await expect(submit).toBeDisabled();
      if (mode === 'advanced') {
        await expect(page.locator('[data-review-section=products]')).toContainText(
          `${new Intl.NumberFormat(locale).format(100)} kWh`
        );
        await expect(page.locator('[data-review-section=address]')).toContainText(
          address.fullAddress
        );
        await expect(
          page
            .locator('[data-review-section=price]')
            .getByText(t('electricity.order.total', locale), { exact: true })
        ).toHaveCount(0);
      }
      expect(previews).toHaveLength(1);
      await error
        .getByRole('button', { name: t('electricity.order.retry', locale), exact: true })
        .click();
      await expect.poll(() => previews.length).toBe(2);
      await expect(page.locator('[data-review-section=address]')).toContainText(
        address.fullAddress
      );
      await expect(
        page
          .locator('[data-review-section=price]')
          .getByText(t('electricity.order.total', locale), { exact: true })
      ).toBeVisible();
      expect(previews).toEqual([previews[0], previews[0]]);
      await expect(submit).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await expect(submit).toBeEnabled();
      expect(state.saves).toHaveLength(0);
      expect(state.orders).toHaveLength(0);
    });
  }

async function leave(page: Page, locale: Locale) {
  const catalogue = page.getByRole('main').locator('a[href="/electricity"]');
  if (await catalogue.isVisible()) {
    await catalogue.click();
    return;
  }
  const menu = page.getByRole('button', { name: locale === 'fa' ? 'فهرست' : 'Menu', exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) === 'false')
    await menu.click();
  await page.locator('#dashboard-navigation a[href="/electricity"]').click();
}
function controls(page: Page, locale: Locale) {
  const dialog = page.getByRole('dialog');
  const wizardAction = (key: Parameters<typeof wizardLeaveText>[0]) =>
    dialog.getByRole('button', { name: wizardLeaveText(key, locale), exact: true });
  return {
    dialog,
    save: wizardAction('saveAndLeave'),
    stay: wizardAction('stay'),
    discard: wizardAction('leave'),
  };
}

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['simple', 'advanced'] as const) {
    test(`${mode} validates blurred quantities with linked localized feedback and preserves corrections (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale);
      if (mode === 'simple') {
        await page.route('**/api/products/electricity', (route) =>
          route.fulfill({
            json: products.map((product) =>
              product.simpleOrderable
                ? { ...product, limits: { minKwh: '100', maxKwh: '2500' } }
                : product
            ),
          })
        );
      }
      await page.goto(`${path(mode)}?step=2`);
      const quantity = field(page, mode);
      const quantityMessage =
        mode === 'simple'
          ? simpleElectricityOrderText('quantityRequired', locale)
          : advancedElectricityFormText('quantityBundleRequired', locale);
      await expect(quantity).toHaveValue('100');
      if (mode === 'simple') await expect(quantity).toHaveAttribute('aria-required', 'true');
      else await expect(quantity).not.toHaveAttribute('aria-required', 'true');
      if (mode === 'simple') {
        await quantity.clear();
        await next(page, mode, locale).click();
        await expect(quantity).toBeFocused();
        await expect(quantity).toHaveAttribute('aria-invalid', 'true');
        await expect(quantity).toHaveAttribute('aria-describedby', /electricity-kwh-error/);
        await expect(page.locator('#electricity-kwh-error')).toHaveText(quantityMessage);
      } else {
        await quantity.fill('0');
        await quantity.blur();
      }
      await expect(quantity).toHaveAttribute('aria-invalid', 'true');
      const errorId = await quantity.getAttribute('aria-describedby');
      expect(errorId).toBeTruthy();
      const feedback = page.locator('[id]').filter({ hasText: quantityMessage });
      await expect(feedback.first()).toBeVisible();
      expect(
        await feedback.evaluateAll(
          (nodes, ids) => nodes.some((node) => ids.split(' ').includes(node.id)),
          errorId!
        )
      ).toBe(true);
      if (mode === 'simple') {
        expect(state.saves).toHaveLength(0);
        for (const [value, limit, key] of [
          ['99', '100', 'quantityBelowMinimum'],
          ['2501', '2500', 'quantityAboveMaximum'],
        ] as const) {
          await quantity.fill(value);
          const limitLabel = new Intl.NumberFormat(locale).format(Number(limit));
          await expect(quantity).toHaveAccessibleDescription(
            simpleElectricityOrderText(key, locale).replace('{limit}', limitLabel)
          );
          await page
            .getByRole('button', {
              name: simpleElectricityOrderText('useQuantityLimit', locale).replace(
                '{limit}',
                limitLabel
              ),
              exact: true,
            })
            .click();
          await expect(quantity).toBeFocused();
          await expect(quantity).toHaveValue(limit);
          await expect(quantity).not.toHaveAttribute('aria-invalid', 'true');
        }
        await quantity.fill(locale === 'fa' ? '۱۲٬۵' : '12,5');
        await expect(quantity).toHaveValue(locale === 'fa' ? '12٬5' : '12,5');
        await expect(quantity).toHaveAccessibleDescription(
          simpleElectricityOrderText('quantityFormat', locale)
        );
        await expect(button(page, 'electricity.order.saveDraft', locale)).toBeDisabled();
        await next(page, mode, locale).click();
        await expect(quantity).toBeFocused();
        await expect(page).toHaveURL(/step=1$/);
        await leave(page, locale);
        const actions = controls(page, locale);
        await expect(actions.dialog.getByRole('alert')).toHaveText(
          simpleElectricityOrderText('correctQuantityBeforeSaving', locale)
        );
        await expect(actions.save).toBeDisabled();
        await actions.stay.click();
        expect(state.saves).toHaveLength(0);
        expect(state.orders).toHaveLength(0);
      } else {
        await next(page, mode, locale).click();
        await expect(quantity).toBeFocused();
        await expect(page).toHaveURL(/step=2$/);
        await quantity.fill(locale === 'fa' ? '۱۲٬۵' : '12,5');
        await expect(quantity).toHaveValue(locale === 'fa' ? '12٬5' : '12,5');
        await expect(quantity).toHaveAttribute('aria-invalid', 'true');
        await expect(
          page.getByText(advancedElectricityFormText('quantityFormat', locale), { exact: true })
        ).toBeVisible();
        await expect(button(page, 'electricity.order.saveDraft', locale)).toBeDisabled();
        await next(page, mode, locale).click();
        await expect(quantity).toBeFocused();
        await expect(page).toHaveURL(/step=2$/);
        expect(state.saves).toHaveLength(0);
        expect(state.orders).toHaveLength(0);
        await leave(page, locale);
        const actions = controls(page, locale);
        await expect(actions.dialog.getByRole('alert')).toHaveText(
          advancedElectricityFormText('quantityFixBeforeSaving', locale)
        );
        await expect(actions.save).toBeDisabled();
        await actions.stay.click();
        await expect(quantity).toHaveValue(locale === 'fa' ? '12٬5' : '12,5');
      }
      await quantity.fill(locale === 'fa' ? '۱٬۲۰۰' : '1,200');
      await expect(quantity).toHaveValue('1200');
      await expect(quantity).not.toHaveAttribute('aria-invalid', 'true');
      await next(page, mode, locale).click();
      await expect(page).toHaveURL(mode === 'simple' ? /step=2$/ : /step=4$/);
      expect(state.saves.at(-1)?.data[mode === 'simple' ? 'totalKwh' : 'quantities']).toEqual(
        mode === 'simple' ? '1200' : expect.objectContaining({ thermal: '1200' })
      );
      await back(page, mode, locale).click();
      await expect(quantity).toHaveValue('1200');
    });

    test(`${mode} restores safe steps and browser history without dropping fields (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale);
      await page.goto(`${path(mode)}?step=${mode === 'advanced' ? 3 : 2}`);
      await expect(field(page, mode)).toHaveValue('100');
      await expect(page).toHaveURL(mode === 'simple' ? /step=1$/ : /step=2$/);
      await field(page, mode).fill('120');
      await next(page, mode, locale).click();
      const reviewUrl =
        mode === 'simple'
          ? /\/electricity\/orders\/new\?step=2$/
          : /\/electricity\/orders\/new\/advanced\?step=4$/;
      await expect(page).toHaveURL(reviewUrl);
      await page.goBack();
      await expect(field(page, mode)).toHaveValue('120');
      await page.goForward();
      await expect(page).toHaveURL(reviewUrl);
      await page.reload();
      if (mode === 'simple')
        await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
          t('electricity.order.review', locale)
        );
      else
        await expect(page.locator('li[aria-current="step"]')).toContainText(
          t('electricity.order.step4', locale)
        );
      await page.goto(`${path(mode)}?step=5`);
      await expect(page).toHaveURL(reviewUrl);
      state.saveStatus = 503;
      await back(page, mode, locale).click();
      await expect(page).toHaveURL(reviewUrl);
      await expect(
        page.getByRole('alert').filter({ hasText: confirmationText('unconfirmed', locale) })
      ).toBeVisible();
      await page.goto(`${path(mode)}?step=garbage`);
      await expect(page).toHaveURL(/\?step=1$/);
      if (mode === 'simple') {
        await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
          t('electricity.order.title', locale)
        );
        await expect(page.getByRole('main')).toContainText(products[0]!.title[locale]);
        await expect(page.locator('#electricity-period')).toHaveAttribute('aria-required', 'true');
      } else {
        await expect(page.locator('li[aria-current="step"]')).toContainText(
          t('electricity.advanced.stepDates', locale)
        );
        for (const id of ['start', 'end'])
          await expect(page.locator(`#advanced-${id}-date`)).toHaveAttribute(
            'aria-required',
            'true'
          );
      }
      await page.goto(`${path(mode)}?step=2`);
      await expect(field(page, mode)).toHaveValue('120');
    });

    test(`${mode} leaves only after a confirmed save and supports explicit discard (${locale})`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const state = await fixture(page, mode, locale);
      await page.goto(`${path(mode)}?step=2`);
      await expect(field(page, mode)).toHaveValue('100');
      await field(page, mode).fill('120');
      await leave(page, locale);
      const actions = controls(page, locale);
      await expect(actions.dialog).toBeVisible();
      await expect(actions.dialog).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
      await expect(page.locator('html')).toHaveClass(locale === 'fa' ? /dark/ : /^(?!.*dark)/);
      if (locale === 'fa')
        await page.screenshot({
          path: `/tmp/barghsa-electricity-${mode}-fa-dialog.png`,
          fullPage: true,
        });

      expect(
        (await new AxeBuilder({ page }).include('[data-slot="dialog-content"]').analyze())
          .violations
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await actions.stay.click();
      await expect(field(page, mode)).toHaveValue('120');
      state.saveMismatch = true;
      await leave(page, locale);
      await actions.save.click();
      await expect(actions.dialog.getByRole('alert')).toBeVisible();
      await expect(page).toHaveURL(mode === 'simple' ? /\?step=1$/ : /\?step=2$/);
      state.saveMismatch = false;
      let finish!: () => void;
      state.saveGate = new Promise((resolve) => {
        finish = resolve;
      });
      await context.addCookies([
        { name: 'barghsa_csrf', value: 'current-draft-token', url: 'http://127.0.0.1:4173' },
      ]);
      const request = page.waitForRequest(
        (r) => r.method() === 'PUT' && r.url().includes(`/electricity/drafts/${mode}/guarded`)
      );
      await checkDraft(page, locale).click();
      await retryDraft(page, locale).click();
      expect((await request).headers()['x-csrf-token']).toBe('current-draft-token');
      await expect(actions.save).toBeDisabled();
      await expect(actions.discard).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(actions.dialog).toBeVisible();
      expect(state.saves).toHaveLength(2);
      finish();
      await expect(page).toHaveURL(/\/electricity$/);
      expect(
        mode === 'simple'
          ? state.draft.data.totalKwh
          : (state.draft.data.quantities as Record<string, string>).thermal
      ).toBe('120');
      await page.goto(`${path(mode)}?step=2`);
      await expect(field(page, mode)).toHaveValue('120');
      await field(page, mode).fill('140');
      await leave(page, locale);
      await actions.discard.click();
      await expect(page).toHaveURL(/\/electricity$/);
      expect(state.saves).toHaveLength(2);
      await page.goto(`${path(mode)}?step=2`);
      await expect(field(page, mode)).toHaveValue('120');
    });

    test(`${mode} protects a clean draft during submission and retries the same order (${locale})`, async ({
      page,
    }) => {
      const state = await fixture(page, mode, locale, 5);
      let finish!: () => void;
      state.orderGate = new Promise((resolve) => {
        finish = resolve;
      });
      await page.goto(`${path(mode)}?step=5`);
      const submit = button(page, 'electricity.order.submit', locale);
      // Acknowledgment belongs to the loaded quote and resets when its scope changes.
      await expect(
        page
          .locator('[data-review-section="price"]')
          .getByText(t('electricity.order.total', locale), { exact: true })
      ).toBeVisible();
      if (mode === 'advanced') {
        const review = page.getByRole('region', {
          name: t('electricity.order.review', locale),
          exact: true,
        });
        await expect(review.getByText(address.fullAddress, { exact: true })).toBeVisible();
      }
      await expect(submit).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await expect(submit).toBeEnabled();
      await page.clock.install({ time: fixtureNow });
      await submit.click();
      await expect.poll(() => state.orders.length).toBe(1);
      await leave(page, locale);
      const actions = controls(page, locale);
      await expect(actions.dialog).toBeVisible();
      await expect(actions.save).toBeDisabled();
      await expect(actions.discard).toBeDisabled();
      await actions.stay.click();
      expect(state.orders).toHaveLength(1);
      const alert = page
        .getByRole('alert')
        .filter({ hasText: t('electricity.order.unconfirmed', locale) });
      const retry = button(page, 'electricity.order.retrySubmission', locale);
      await page.clock.fastForward(15_001);
      await expect(alert).toBeVisible();
      await expect(retry).toBeEnabled();
      await expect(retry).toBeFocused();
      await expect(submit).toBeDisabled();
      await expect(back(page, mode, locale)).toBeDisabled();
      await expect(button(page, 'electricity.order.saveDraft', locale)).toBeDisabled();
      expect(state.orders).toHaveLength(1);
      finish();
      await expect.poll(() => state.orderReplies).toBe(1);
      state.orderGate = null;
      await expect(alert).toBeVisible();
      await expect(page).toHaveURL(mode === 'simple' ? /\?step=2$/ : /\?step=5$/);
      state.invalidOrder = true;
      await retry.click();
      await expect.poll(() => state.orderReplies).toBe(2);
      await expect(alert).toBeVisible();
      await expect(retry).toBeEnabled();
      await expect(page).toHaveURL(mode === 'simple' ? /\?step=2$/ : /\?step=5$/);
      state.invalidOrder = false;
      await retry.click();
      await expect(page).toHaveURL(new RegExp(`/electricity/orders/${receipt.orderId}$`));
      expect(state.orders).toHaveLength(3);
      expect(state.orders[0]!.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
      expect(state.orderBodies[0]).not.toBeNull();
      expect(state.orderBodies).toEqual(Array(3).fill(state.orderBodies[0]));
      await expect(page.getByRole('dialog')).not.toBeVisible();
    });
  }

for (const locale of ['en', 'fa'] as const)
  test(`simple ordering protects an unfinished new address (${locale})`, async ({ page }) => {
    const state = await fixture(page, 'simple', locale, 4);
    await page.goto('/electricity/order?step=4');
    const quantity = field(page, 'simple');
    await quantity.fill('225');
    const add = button(page, 'electricity.order.addAddress', locale);
    state.saveStatus = 422;
    await add.click();
    await expect.poll(() => state.saves.length).toBe(1);
    await expect(add).toBeEnabled();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\?step=1$/);
    await expect(quantity).toHaveValue('225');
    state.saveStatus = 200;
    await add.click();
    await expect(page).toHaveURL(/\/settings\/addresses\/new/);
    expect(state.saves).toHaveLength(2);
    expect(state.draft.data.totalKwh).toBe('225');
    const street = page.locator('#addresses-field-3');
    await street.fill('Unfinished address');
    const back = page.getByRole('link', {
      name: addressWorkspaceText('returnToSimpleOrder', locale),
    });
    await back.click();
    const dialog = page.getByRole('dialog', { name: addressWorkspaceText('leaveTitle', locale) });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: addressWorkspaceText('keepEditing', locale) }).click();
    await expect(street).toHaveValue('Unfinished address');
    await back.click();
    await dialog
      .getByRole('button', { name: addressWorkspaceText('discardAddressChanges', locale) })
      .click();
    await expect(page).toHaveURL(/\/electricity\/orders\/new\?step=1$/);
    await expect(quantity).toHaveValue('225');
    expect(state.saves).toHaveLength(2);
    expect(state.orders).toHaveLength(0);
  });

test('simple order submission waits for the financial review code to load', async ({ page }) => {
  await fixture(page, 'simple', 'en', 5);
  const output = process.env['BARGHSA_BROWSER_COVERAGE'] === '1' ? 'dist-coverage' : 'dist';
  const manifest = JSON.parse(
    readFileSync(new URL(`../${output}/.vite/manifest.json`, import.meta.url), 'utf8')
  ) as Record<string, { file: string }>;
  const asset = manifest['src/components/SimpleElectricityReview.tsx']!.file;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = 0;
  await page.route(`**/${asset}`, async (r) => {
    requested++;
    await gate;
    await r.continue();
  });
  try {
    await page.goto('/electricity/order?step=5', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => requested).toBe(1);
    await expect(button(page, 'electricity.order.submit', 'en')).not.toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: t('electricity.order.previewLoading', 'en') })
    ).toBeVisible();
  } finally {
    release();
  }
  await expect(
    page.getByRole('region', { name: t('electricity.order.detail.title', 'en'), exact: true })
  ).toBeVisible();
  await approveRiskConfirmation(page, 'en', 'financial');
  await expect(button(page, 'electricity.order.submit', 'en')).toBeEnabled();
});

for (const locale of ['en', 'fa'] as const) {
  test(`simple final review distinguishes pending, failed and denied wallet reads (${locale})`, async ({
    page,
  }) => {
    const state = await fixture(page, 'simple', locale, 5);
    const reads: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/api/wallet/${profileId}`, async (route) => {
      reads.push(route.request().method());
      if (reads.length === 1) {
        await held;
        return route.fulfill({ status: 503, json: {} });
      }
      if (reads.length === 2) return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: { balance: '0', currency: 'IRR' } });
    });
    const panel = page.getByTestId('order-wallet-balance');
    const link = panel.locator('a[href="/wallet"]');
    const refresh = panel.getByRole('button', {
      name: fundingText('wallet.funding.refresh', locale),
      exact: true,
    });
    try {
      await page.goto('/electricity/order?step=5');
      await expect.poll(() => reads).toEqual(['GET']);
      await expect(panel).toContainText(fundingText('wallet.funding.loading', locale));
      await expect(link).toHaveCount(0);
    } finally {
      release();
    }
    await expect(panel).toContainText(fundingText('wallet.funding.unknown', locale));
    await expect(link).toBeVisible();
    await refresh.press('Enter');
    await expect(panel).toContainText(fundingText('wallet.funding.denied', locale));
    await expect(link).toHaveCount(0);
    await refresh.press('Enter');
    await expect(link).toBeVisible();
    await expect(panel).not.toContainText(fundingText('wallet.funding.denied', locale));
    await expect(page.locator('[data-review-section=address]')).toContainText(address.fullAddress);
    expect(reads).toEqual(['GET', 'GET', 'GET']);
    expect(state.orders).toHaveLength(0);
  });
}

for (const locale of ['en', 'fa'] as const) {
  for (const outcome of ['ready', 'rejected'] as const) {
    test(`advanced delivery edits wait for the updated quote (${locale}, ${outcome})`, async ({
      page,
    }) => {
      const state = await fixture(page, 'advanced', locale, 5);
      const route = path('advanced');
      const period = page.locator('[data-review-section=period]');
      await page.goto(`${route}?step=5`);
      await period.getByRole('button').click();
      await expect(page).toHaveURL(`${route}?step=1`);
      const review = button(page, 'electricity.order.review', locale);
      await expect(review).toBeEnabled();

      let releaseQuote!: () => void;
      const pendingQuote = new Promise<void>((resolve) => {
        releaseQuote = resolve;
      });
      await page.route('**/api/electricity/preview/advanced', async (request) => {
        await pendingQuote;
        return outcome === 'ready'
          ? request.fallback()
          : request.fulfill({ status: 422, json: {} });
      });
      const quoteRequest = page.waitForRequest('**/api/electricity/preview/advanced');
      const minute = page
        .getByRole('group', { name: t('electricity.advanced.end', locale), exact: true })
        .getByRole('combobox', { name: locale === 'fa' ? 'دقیقه' : 'Minute', exact: true });
      let changedEnd: string;
      try {
        await minute.selectOption((await minute.inputValue()) === '45' ? '15' : '45');
        changedEnd = (await quoteRequest).postDataJSON().endAt;
        expect(changedEnd).not.toBe(endAt);
        await expect(review).toBeDisabled();
        expect(state.saves.map(({ currentStep }) => currentStep)).toEqual([1]);
      } finally {
        releaseQuote();
      }

      if (outcome === 'ready') {
        await review.click();
        await expect(page).toHaveURL(`${route}?step=5`);
        await expect(period.locator('time').last()).toHaveAttribute('datetime', changedEnd);
        await expect(page.locator('[data-review-section=address]')).toContainText(
          address.fullAddress
        );
        await expect(button(page, 'electricity.order.submit', locale)).toBeDisabled();
      } else {
        await button(page, 'electricity.order.next', locale).click();
        await expect(page).toHaveURL(`${route}?step=2`);
        await expect(field(page, 'advanced')).toHaveValue('100');
      }
      expect(state.saves.map(({ currentStep }) => currentStep)).toEqual([
        1,
        outcome === 'ready' ? 5 : 2,
      ]);
      expect(state.draft.data).toMatchObject({
        endAt: changedEnd,
        addressId: address.id,
        quantities: { thermal: '100' },
      });
      expect(state.orders).toHaveLength(0);
    });
  }
}

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['simple', 'advanced'] as const) {
    test(
      `${mode} final review preserves order details on failed edits (${locale})`,
      { tag: '@a11y-critical' },
      async ({ page }, info) => {
        const state = await fixture(page, mode, locale, 5);
        await page.goto(`${path(mode)}?step=5`);
        const sections = page.locator('[data-review-section]');
        await expect(sections).toHaveCount(7);
        await expect(sections.locator('input,select,textarea')).toHaveCount(1);
        const gift = page.locator('[data-review-section=gift] input');
        await expect(gift).toHaveCount(1);
        await expect(gift).toBeHidden();
        await expect(page.locator('[data-review-section=address]')).toContainText(
          address.fullAddress
        );
        await checkRoutePresentation(page, info, locale);
        const quantity = page.locator(
          `[data-review-section=${mode === 'simple' ? 'quantity' : 'products'}]`
        );
        state.saveStatus = 503;
        await quantity.getByRole('button').click();
        const recoveryNotice = page
          .getByRole('alert')
          .filter({ hasText: confirmationText('unconfirmed', locale) });
        await expect(recoveryNotice).toBeVisible();
        await expect(page).toHaveURL(mode === 'simple' ? /step=2$/ : /step=5$/);
        await expect(quantity).toBeVisible();
        if (mode === 'advanced') await expectNoticeBelowPageHeader(recoveryNotice);
        state.saveStatus = 200;
        await checkDraft(page, locale).click();
        await retryDraft(page, locale).click();
        await expect(page).toHaveURL(mode === 'simple' ? /step=1$/ : /step=2$/);
        await expect(field(page, mode)).toHaveValue('100');
        await checkRoutePresentation(page, info, locale);
        let releaseQuote: (() => void) | undefined;
        if (mode === 'advanced') {
          const heldQuote = new Promise<void>((resolve) => {
            releaseQuote = resolve;
          });
          await page.route('**/api/electricity/preview/advanced', async (route) => {
            await heldQuote;
            await route.fallback();
          });
        }
        const beforeReturn = state.saves.length;
        const reviewOrder = button(page, 'electricity.order.review', locale);
        await field(page, mode).fill('120');
        if (mode === 'advanced') {
          try {
            await expect(reviewOrder).toBeDisabled();
            expect(state.saves).toHaveLength(beforeReturn);
          } finally {
            releaseQuote?.();
          }
        } else {
          await expect(page.locator(`#order-address-${address.id}`)).toBeChecked();
        }
        await reviewOrder.click();
        await expect(page).toHaveURL(mode === 'simple' ? /step=2$/ : /step=5$/);
        if (mode === 'advanced') {
          expect(state.saves.slice(beforeReturn)).toEqual([
            expect.objectContaining({
              currentStep: 5,
              data: expect.objectContaining({
                addressId: address.id,
                quantities: expect.objectContaining({ thermal: '120' }),
              }),
            }),
          ]);
        }
        await expect(
          page.locator(`[data-review-section=${mode === 'simple' ? 'quantity' : 'products'}]`)
        ).toContainText(locale === 'fa' ? '۱۲۰' : '120');
        if (mode === 'advanced' && (page.viewportSize()?.width ?? 0) >= 1024) {
          const period = await page.locator('[data-review-section=period]').boundingBox();
          const delivery = await page.locator('[data-review-section=address]').boundingBox();
          expect(period?.y).toBe(delivery?.y);
        }
        expect(state.orders).toHaveLength(0);
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true);
        await page.locator('[data-review-section=address]').getByRole('button').click();
        await expect(page).toHaveURL(mode === 'simple' ? /step=1$/ : /step=4$/);
        await expect(
          page.locator(
            mode === 'simple' ? `#order-address-${address.id}` : 'input[name="addressId"]'
          )
        ).toBeChecked();
      }
    );
  }

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['simple', 'advanced'] as const) {
    test(`${mode} explicitly deletes persisted private progress only after server confirmation (${locale})`, async ({
      page,
      context,
    }) => {
      const state = await fixture(page, mode, locale);
      await page.goto(`${path(mode)}?step=2`);
      await field(page, mode).fill('130');
      await leave(page, locale);
      const action = page.getByRole('button', {
        name: wizardLeaveText('discardSaved', locale),
        exact: true,
      });
      await context.addCookies([
        { name: 'barghsa_csrf', value: 'discard-token', url: 'http://127.0.0.1:4173' },
      ]);
      let fail = true;
      await page.route(`**/api/electricity/drafts/${mode}/guarded?*`, (r) =>
        r.request().method() === 'DELETE' && fail
          ? r.fulfill({ status: 503, json: {} })
          : r.fallback()
      );
      await expect(action).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'destructive');
      await action.click();
      await expect(controls(page, locale).dialog.getByRole('alert')).toBeVisible();
      await expect(field(page, mode)).toHaveValue('130');
      expect(state.orders).toHaveLength(0);
      fail = false;
      const request = page.waitForRequest(
        (r) =>
          r.method() === 'DELETE' &&
          r.url().includes(`/electricity/drafts/${mode}/guarded?profileId=${profileId}`)
      );
      await checkDraft(page, locale).click();
      await expect(retryDraft(page, locale)).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'destructive');
      await retryDraft(page, locale).click();
      expect((await request).headers()['x-csrf-token']).toBe('discard-token');
      await expect(page).toHaveURL(/\/electricity$/);
      expect(state.draft.currentStep).toBe(1);
      expect(state.saves).toHaveLength(0);
      expect(state.orders).toHaveLength(0);
    });
  }
