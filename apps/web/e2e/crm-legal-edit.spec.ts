import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import type { Page, Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { t } from '@barghsa/i18n/crm';
import { tCrmForm } from '@barghsa/i18n/crm-forms';
import { test, expect } from './coverage-fixture';
import { fullNavigation } from './navigation-fixture';
import { selectAddressLocation } from './address-location-fixture';
import { pasteOverlongStreet, streetCount } from './street-address-fixture';
import { productionManifest } from './production-manifest';

const profileId = '11111111-1111-4111-8111-111111111111';
const p1 = '33333333-3333-4333-8333-333333333333',
  p2 = '44444444-4444-4444-8444-444444444444';
const c1 = '55555555-5555-4555-8555-555555555555',
  c2 = '66666666-6666-4666-8666-666666666666';
type Locale = 'fa' | 'en';
const oldName = { nameFa: 'محل قبلی', nameEn: 'Original place' };
const newName = { nameFa: 'محل جدید', nameEn: 'New place' };
const oldCompany = { nameFa: 'سهامی خاص', nameEn: 'Private Joint Stock' };
const newCompany = { nameFa: 'مسئولیت محدود', nameEn: 'Limited Liability' };
const isLocationField = (field: string) => /(?:Province|City)Id$/.test(field);
const changes = {
  registrationNumber: 'REG-NEW',
  companyTypeId: 'new-company',
  registrationDate: '2026-08-02',
  economicCode: '123456789012',
  officialPhone: '02126658042',
  officialEmail: 'office@example.test',
  officialProvinceId: p2,
  officialCityId: c2,
  officialFullAddress: 'New office street',
  officialPostalCode: '2345678901',
  representativeHonorific: 'Dr',
  representativeFirstName: 'Sara',
  representativeLastName: 'Example',
  representativeNationalId: '0010350829',
  representativeTitle: 'Director',
  representativeRelationship: 'Employee',
  representativeProvinceId: p2,
  representativeCityId: c2,
  representativeFullAddress: 'New representative street',
  representativePostalCode: '3456789012',
};
const label = (key: string, locale: Locale) =>
  t(
    'crm.profile.field.' +
      (key === 'companyTypeId' ? 'companyType' : key.replace(/(Province|City)Id$/, '$1')),
    locale
  );
const registrationDay = new Date(changes.registrationDate);
const registrationDateLabel = (locale: Locale) =>
  new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: locale === 'fa' ? 'long' : 'short',
    day: 'numeric',
  }).format(registrationDay);

async function setup(page: Page, locale: Locale, dark = false, allowed = true, archived = false) {
  await page.addInitScript((locale) => {
    localStorage.setItem('barghsa.locale', locale);
    const apply = () => {
      document.documentElement.lang = locale;
      document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
    };
    if (document.documentElement) apply();
    new MutationObserver(apply).observe(document, { childList: true });
  }, locale);
  const current = {
    profile: {
      id: profileId,
      profileType: 'LEGAL',
      title: 'Legal customer',
      status: 'VERIFIED',
      archived,
      isDefault: true,
      archivedAt: null,
      archivedReason: null,
      firstName: null,
      lastName: null,
      nationalId: null,
      contactEmail: null,
      contactMobile: null,
      createdAt: '2026-08-01T01:00:00Z',
      updatedAt: '2026-08-01T01:00:00Z',
    },
    user: {
      userId: 'owner',
      username: 'owner@example.test',
      email: 'owner@example.test',
      mobile: null,
      isAdmin: false,
      lastLogin: null,
      lastPasswordChange: null,
      createdAt: '2026-08-01T01:00:00Z',
    },
    viewerPermissions: {
      canEdit: allowed,
      canEditIdentity: allowed,
      canVerify: false,
      canManageUser: false,
      canReadDocuments: false,
    },
    legalInfo: {
      ...changes,
      legalName: 'Protected company',
      nationalIdentifier: '12345678901',
      registrationNumber: 'REG-OLD',
      companyTypeId: 'old-company',
      registrationDate: null,
      economicCode: null,
      officialPhone: null,
      officialEmail: null,
      officialProvinceId: p1,
      officialCityId: c1,
      officialFullAddress: 'Old office street',
      officialPostalCode: null,
      representativeHonorific: null,
      representativeFirstName: null,
      representativeLastName: null,
      representativeNationalId: null,
      representativeTitle: 'CEO',
      representativeRelationship: 'Owner',
      representativeProvinceId: p1,
      representativeCityId: c1,
      representativeFullAddress: null,
      representativePostalCode: null,
      companyTypeName: oldCompany,
      officialProvinceName: oldName,
      officialCityName: oldName,
      representativeProvinceName: oldName,
      representativeCityName: oldName,
      createdAt: '2026-08-01T01:00:00Z',
      updatedAt: '2026-08-01T01:00:00.123456Z',
    },
    addresses: [],
    sessions: { count: 0, lastActive: null, entries: [] },
    siblingProfiles: [],
  };
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'staff-viewer',
        isStaff: true,
        requiresTosAcceptance: false,
        navigation: fullNavigation('staff'),
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'UTC' } })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'CRM validation',
        appTitleFa: 'بررسی پروفایل',
        supportEmail: 'support@example.test',
        supportPhone: '+98 21 12345678',
        supportMobile: '+98 912 1234567',
        slogan: '',
        primaryColor: '#176b5b',
        secondaryColor: '#547467',
        accentColor: '#d6a74e',
        logoUrl: null,
        faviconUrl: null,
        darkMode: dark,
      },
    })
  );
  let write: ((route: Route) => Promise<void>) | undefined;
  await page.route('**/api/crm/profiles/' + profileId, (route) =>
    route.request().method() === 'PUT' && write ? write(route) : route.fulfill({ json: current })
  );
  await page.route('**/api/geography/provinces', (route) =>
    route.fulfill({
      json: [
        { id: p1, ...oldName },
        { id: p2, ...newName },
      ],
    })
  );
  await page.route('**/api/geography/company-types', (route) =>
    route.fulfill({
      json: [
        { id: 'old-company', ...oldCompany },
        { id: 'new-company', ...newCompany },
      ],
    })
  );
  for (const [provinceId, cityId, names] of [
    [p1, c1, oldName],
    [p2, c2, newName],
  ] as const)
    await page.route('**/api/geography/provinces/' + provinceId + '/cities', (route) =>
      route.fulfill({ json: [{ id: cityId, provinceId, ...names }] })
    );
  const open = async () => {
    await page.goto('/admin/crm/profiles/' + profileId);
    await page
      .getByRole('tab', { name: t('crm.profile.tab.details', locale), exact: true })
      .click();
  };
  return {
    current,
    open,
    setWrite: (callback: (route: Route) => Promise<void>) => {
      write = callback;
    },
  };
}

for (const locale of ['fa', 'en'] as const) {
  test(`CRM staff can copy a complete representative address into an empty company address (${locale})`, async ({
    page,
  }) => {
    const fixture = await setup(page, locale);
    const sourceStreet = locale === 'fa' ? 'خیابان بهار، پلاک ۱۲' : '12 Bahar Street';
    const sourcePostal = '2345678901';
    Object.assign(fixture.current.legalInfo, {
      officialProvinceId: null,
      officialProvinceName: null,
      officialCityId: null,
      officialCityName: null,
      officialFullAddress: null,
      officialPostalCode: null,
      representativeFullAddress: sourceStreet,
      representativePostalCode: sourcePostal,
    });
    const writes: unknown[] = [];
    fixture.setWrite((route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({
        json: {
          updated: true,
          profile: fixture.current.profile,
          legalInfo: {
            ...fixture.current.legalInfo,
            officialProvinceId: p1,
            officialProvinceName: oldName,
            officialCityId: c1,
            officialCityName: oldName,
            officialFullAddress: sourceStreet,
            officialPostalCode: sourcePostal,
            updatedAt: '2026-09-01T01:00:00.654321Z',
          },
        },
      });
    });
    await page.goto('/admin/crm/profiles/' + profileId + '/legal/edit');
    const editor = page.getByRole('form', { name: t('crm.legal.edit', locale), exact: true });
    const companyStreet = editor.getByLabel(label('officialFullAddress', locale), { exact: true });
    const representativePostal = editor.getByLabel(label('representativePostalCode', locale), {
      exact: true,
    });
    const copy = editor.getByRole('button', {
      name: tCrmForm('crm.legal.copyRepresentativeAddress', locale),
      exact: true,
    });
    await expect(copy).toHaveAccessibleDescription(new RegExp(sourcePostal));
    await companyStreet.fill('Separate office');
    await expect(copy).toHaveCount(0);
    await companyStreet.clear();
    await representativePostal.fill('123');
    await expect(copy).toHaveCount(0);
    await representativePostal.fill(sourcePostal);
    await copy.click();
    await expect(companyStreet).toBeFocused();
    await expect(companyStreet).toHaveValue(sourceStreet);
    await expect(
      editor.getByLabel(label('officialPostalCode', locale), { exact: true })
    ).toHaveValue(sourcePostal);
    await expect(copy).toHaveCount(0);
    await editor
      .getByRole('button', { name: tCrmForm('crm.legal.reviewChanges', locale), exact: true })
      .click();
    const review = page.getByRole('dialog');
    await expect(review).toContainText(fixture.current.legalInfo.legalName);
    await expect(review).toContainText(sourceStreet);
    expect(writes).toEqual([]);
    await review
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(review).toHaveCount(0);
    expect(writes).toEqual([
      {
        legal: {
          expectedUpdatedAt: fixture.current.legalInfo.updatedAt,
          changes: {
            officialProvinceId: p1,
            officialCityId: c1,
            officialFullAddress: sourceStreet,
            officialPostalCode: sourcePostal,
          },
        },
      },
    ]);
  });

  for (const dark of [false, true]) {
    test(
      'CRM legal fields validate, confirm and survive retries (' + locale + ', dark=' + dark + ')',
      async ({ page }) => {
        const fixture = await setup(page, locale, dark);
        const asset = (await productionManifest())['src/components/CrmLegalReviewDialog.tsx'].file;
        const reviewRequests: string[] = [];
        page.on('request', (request) => {
          if (new URL(request.url()).pathname.endsWith('/' + asset))
            reviewRequests.push(request.url());
        });
        let companies = 0;
        await page.route('**/api/geography/company-types', (route) =>
          ++companies === 1 ? route.fulfill({ status: 503, json: {} }) : route.fallback()
        );
        const writes: unknown[] = [];
        fixture.setWrite(async (route) => {
          const body = route.request().postDataJSON();
          writes.push(body);
          if (writes.length === 1)
            return route.fulfill({
              status: 403,
              json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } },
            });
          if (writes.length === 2) return route.fulfill({ status: 500, json: {} });
          const saved = {
            ...fixture.current.legalInfo,
            ...body.legal.changes,
            companyTypeName: newCompany,
            officialProvinceName: newName,
            officialCityName: newName,
            representativeProvinceName: newName,
            representativeCityName: newName,
            updatedAt: '2026-09-01T01:00:00.654321Z',
          };
          if (writes.length === 3)
            return route.fulfill({
              json: {
                updated: true,
                profile: fixture.current.profile,
                legalInfo: { ...saved, legalName: 'Wrong company' },
              },
            });
          fixture.current.legalInfo = saved;
          return route.fulfill({
            json: { updated: true, profile: fixture.current.profile, legalInfo: saved },
          });
        });
        await page.route('**/api/auth/step-up', (route) =>
          route.fulfill({ json: { success: true } })
        );
        await fixture.open();
        await expect
          .poll(() => page.locator('html').evaluate((n) => n.classList.contains('dark')))
          .toBe(dark);
        const panel = page.locator('main[data-area=admin]');
        const edit = panel.getByRole('link', { name: t('crm.legal.edit', locale), exact: true });
        await expect(
          page
            .locator('#panel-details')
            .getByRole('link', { name: t('crm.corrections.request', locale) })
        ).toHaveCount(2);
        await edit.click();
        await expect(page).toHaveURL(`/admin/crm/profiles/${profileId}/legal/edit`);
        // The open confirmation makes its background inert; still check that the draft survives.
        const form = panel.getByRole('form', {
          name: t('crm.legal.edit', locale),
          exact: true,
          includeHidden: true,
        });
        await expect(form.getByLabel(label('legalName', locale), { exact: true })).toHaveCount(0);
        const review = form.getByRole('button', {
          name: tCrmForm('crm.legal.reviewChanges', locale),
          exact: true,
        });
        const footer = form.locator('.record-editor-sticky-actions');
        await expect(review).toBeInViewport({ ratio: 0.99 });
        await expect(review).toBeDisabled();
        await expect(footer).toContainText(tCrmForm('crm.legal.noChanges', locale));
        const registry = form.getByLabel(label('registrationNumber', locale), { exact: true });
        const originalRegistry = await registry.inputValue();
        await registry.fill('Discard this draft');
        await expect(review).toBeEnabled();
        await expect(footer).toContainText(tCrmForm('crm.legal.oneChangedField', locale));
        await registry.fill(originalRegistry);
        await expect(review).toBeDisabled();
        await expect(footer).toContainText(tCrmForm('crm.legal.noChanges', locale));
        await registry.fill('Discard this draft');
        const sections = form.getByRole('navigation', {
          name: tCrmForm('crm.legal.formSections', locale),
        });
        const registration = sections.locator('a[href="#crm-legal-registrationDetails"]');
        const edits = (count: number) =>
          `${tCrmForm('crm.legal.registrationDetails', locale)} (${tCrmForm(
            'crm.legal.editedCount',
            locale
          ).replace('{count}', new Intl.NumberFormat(locale).format(count))})`;
        await expect(registration).toHaveAccessibleName(edits(1));
        await sections
          .getByRole('link', {
            name: tCrmForm('crm.legal.representativeDetails', locale),
            exact: true,
          })
          .press('Enter');
        await expect(form.locator('#crm-legal-representativeDetails')).toBeFocused();
        await expect(registry).toHaveValue('Discard this draft');
        await expect(page.getByTestId('crm-legal-companyTypeId-retry')).toBeVisible();
        await page.getByTestId('crm-legal-companyTypeId-retry').click();
        await expect(
          form.getByLabel(label('companyTypeId', locale), { exact: true })
        ).toBeEnabled();
        await expect(registry).toHaveValue('Discard this draft');
        await form
          .getByRole('button', { name: t('crm.profile.edit.cancel', locale), exact: true })
          .click();
        await expect(edit).toBeVisible();
        await edit.click();
        await expect(registry).toHaveValue('REG-OLD');
        const placeName = locale === 'fa' ? newName.nameFa : newName.nameEn;
        const companyName = locale === 'fa' ? newCompany.nameFa : newCompany.nameEn;
        for (const [field, value] of Object.entries(changes)) {
          const control = form.getByLabel(label(field, locale), { exact: true });
          if (isLocationField(field)) await selectAddressLocation(page, control, placeName);
          else if (field === 'companyTypeId') {
            await control.fill('unmatched-company');
            await expect(
              page.getByText(locale === 'fa' ? 'نوع شرکتی یافت نشد' : 'No matching company types', {
                exact: true,
              })
            ).toBeVisible();
            await control.press('Escape');
            await expect(control).toHaveValue(
              locale === 'fa' ? oldCompany.nameFa : oldCompany.nameEn
            );
            await control.fill(locale === 'fa' ? newCompany.nameEn : newCompany.nameFa);
            await page.getByRole('option', { name: companyName, exact: true }).click();
            await expect(control).toHaveValue(companyName);
          } else if (field === 'registrationDate') {
            const parts = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-nu-latn' : 'en-US', {
              timeZone: 'UTC',
              year: 'numeric',
              month: 'numeric',
              day: 'numeric',
            }).formatToParts(registrationDay);
            const part = (kind: string) => parts.find((entry) => entry.type === kind)!.value;
            await control.press('ArrowDown');
            const calendar = page.getByRole('dialog', { name: label(field, locale), exact: true });
            await calendar.locator('select[class*="years_dropdown"]').selectOption(part('year'));
            await calendar
              .locator('select[class*="months_dropdown"]')
              .selectOption(String(Number(part('month')) - 1));
            const day = locale === 'fa' ? Number(part('day')).toLocaleString('fa-IR') : part('day');
            const dayButton = calendar
              .locator('[role=gridcell]:not([data-outside]) button')
              .filter({ hasText: new RegExp(`^${day}$`) });
            if (test.info().project.use.hasTouch) await dayButton.tap();
            else await dayButton.click();
            await expect(control).toHaveText(registrationDateLabel(locale));
            await form
              .getByRole('button', {
                name: `${label(field, locale)} · ${settingsDateEntryText[locale].manual}`,
                exact: true,
              })
              .click();
            await expect(control).toBeFocused();
            await expect(control).toHaveValue(value);
            await form
              .getByRole('button', {
                name: `${label(field, locale)} · ${settingsDateEntryText[locale].calendar}`,
                exact: true,
              })
              .click();
            await expect(control).toBeFocused();
            await expect(control).toHaveText(registrationDateLabel(locale));
          } else if (locale === 'fa' && /(?:PostalCode|NationalId)$/.test(field))
            await control.fill(value.replace(/\d/g, (digit) => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]!));
          else await control.fill(value);
          if (field.endsWith('FullAddress'))
            await expect(control).toHaveAccessibleDescription(
              `${tCrmForm('crm.address.fullExample', locale)} ${streetCount(value.length, locale)}`
            );
          if (field === 'officialProvinceId') {
            await expect(
              form.getByLabel(label('officialCityId', locale), { exact: true })
            ).toHaveValue('');
            await expect(
              form.getByLabel(label('representativeCityId', locale), { exact: true })
            ).toHaveValue(locale === 'fa' ? oldName.nameFa : oldName.nameEn);
          }
        }
        await expect(page.getByRole('tablist')).toHaveCount(0);
        await expect(registry).toHaveValue('REG-NEW');
        const postal = form.getByLabel(label('officialPostalCode', locale), { exact: true });
        await postal.fill('0123456789');
        const save = form.getByRole('button', {
          name: tCrmForm('crm.legal.reviewChanges', locale),
          exact: true,
        });
        await save.click();
        await expect(postal).toHaveAttribute('aria-invalid', 'true');
        expect(writes).toEqual([]);
        await postal.fill(locale === 'fa' ? '۲۳۴۵۶ - ۷۸۹۰۱' : '23456-78901');
        for (const field of ['officialFullAddress', 'representativeFullAddress'] as const) {
          const address = form.getByLabel(label(field, locale), { exact: true });
          await pasteOverlongStreet(page, address);
          await save.click();
          await expect(address).toBeFocused();
          await expect(address).toHaveAttribute('aria-invalid', 'true');
          await expect(address).toHaveAccessibleDescription(new RegExp(streetCount(501, locale)));
          expect(writes).toHaveLength(0);
          await address.fill(changes[field]);
        }
        const widths = await form.evaluate((element) => ({
          editor: element.clientWidth,
          available:
            element.parentElement!.clientWidth -
            parseFloat(getComputedStyle(element.parentElement!).paddingInlineStart) -
            parseFloat(getComputedStyle(element.parentElement!).paddingInlineEnd),
        }));
        expect(widths.editor / widths.available).toBeGreaterThan(0.95);
        await registry.scrollIntoViewIfNeeded();
        await page.screenshot({
          path:
            '/tmp/barghsa-crm-legal-edit-' +
            locale +
            '-' +
            dark +
            '-' +
            test.info().project.name +
            '.png',
        });
        expect(
          (await new AxeBuilder({ page }).include('form[aria-label]').analyze()).violations
        ).toEqual([]);
        await expect(registration).toHaveAccessibleName(edits(4));
        expect(reviewRequests).toHaveLength(0);
        await save.click();
        const dialog = page.getByRole('dialog');
        await expect(
          dialog.getByRole('heading', { name: t('crm.legal.confirm', locale), exact: true })
        ).toBeFocused();
        expect(reviewRequests).toHaveLength(1);
        const summary = dialog.getByTestId('crm-legal-review');
        const group = (section: string) =>
          summary.getByRole('region', {
            name: tCrmForm('crm.legal.' + section, locale),
            exact: true,
          });
        const registryRow = group('registrationDetails')
          .getByText(label('registrationNumber', locale), { exact: true })
          .locator('..');
        await expect(registryRow.locator('dd')).toContainText('REG-OLD');
        await expect(registryRow.locator('dd')).toContainText('REG-NEW');
        await expect(group('registrationDetails')).toContainText(companyName);
        await expect(group('registrationDetails').locator('time')).toHaveAttribute(
          'datetime',
          changes.registrationDate
        );
        await expect(group('registrationDetails').locator('time')).toContainText(
          registrationDateLabel(locale)
        );
        await expect(group('companyContact')).toContainText(changes.officialFullAddress);
        await expect(group('representativeAddress')).toContainText(
          changes.representativeFullAddress
        );
        await expect(dialog).toContainText(fixture.current.legalInfo.legalName);
        await expect(summary).toContainText(locale === 'fa' ? newName.nameFa : newName.nameEn);
        await expect(
          summary.getByText(fixture.current.legalInfo.nationalIdentifier, { exact: true })
        ).toHaveCount(0);
        await expect(summary).not.toContainText(p2);
        const reviewRegion = dialog.getByRole('region', {
          name: locale === 'fa' ? 'فیلدهای تغییرکرده' : 'Changed fields',
          exact: true,
        });
        await reviewRegion.focus();
        await expect(reviewRegion).toBeFocused();
        const cancelReview = dialog.getByRole('button', {
          name: locale === 'fa' ? 'انصراف' : 'Cancel',
          exact: true,
        });
        await expect(cancelReview).toBeInViewport();
        await cancelReview.click();
        await expect(save).toBeFocused();
        await expect(registry).toHaveValue('REG-NEW');
        await save.click();
        const confirm = dialog.getByRole('button', {
          name: locale === 'fa' ? 'تأیید' : 'Confirm',
          exact: true,
        });
        await confirm.click();
        await expect(dialog.locator('input[type=password]')).toBeVisible();
        await dialog.locator('input[type=password]').fill('fixture-password-only');
        for (let i = 0; i < 3; i++) {
          await confirm.click();
          if (i < 2) {
            await expect(dialog.getByRole('alert')).toBeVisible();
            await expect(dialog.locator('input[type=password]')).toHaveCount(0);
            await expect(registry).toHaveValue('REG-NEW');
            await expect(panel.getByRole('status')).toHaveCount(0);
          }
        }
        await expect(dialog).toHaveCount(0);
        await expect(panel.getByRole('status')).toHaveText(t('crm.profile.edit.saved', locale));
        expect(writes).toEqual(
          Array(4).fill({ legal: { expectedUpdatedAt: '2026-08-01T01:00:00.123456Z', changes } })
        );
        await page
          .getByRole('link', { name: t('crm.profile.returnToProfile', locale), exact: true })
          .click();
        await expect(page.locator('#panel-details')).toBeVisible();
        await expect(panel).toContainText('REG-NEW');
        await edit.click();
        for (const [field, value] of Object.entries(changes)) {
          const control = form.getByLabel(label(field, locale), { exact: true });
          if (field === 'registrationDate')
            await expect(control).toHaveText(registrationDateLabel(locale));
          else if (field === 'companyTypeId') await expect(control).toHaveValue(companyName);
          else await expect(control).toHaveValue(isLocationField(field) ? placeName : value);
        }
        if (locale === 'fa' && !dark) {
          const date = form.getByLabel(label('registrationDate', locale), { exact: true });
          const clearDate = form.getByRole('button', {
            name: `${label('registrationDate', locale)} · ${settingsDateEntryText[locale].clear}`,
            exact: true,
          });
          await clearDate.click();
          await expect(date).toBeFocused();
          await expect(clearDate).toHaveCount(0);
          expect(writes).toHaveLength(4);
          await save.click();
          await expect(group('registrationDetails').locator('time')).toHaveAttribute(
            'datetime',
            changes.registrationDate
          );
          await expect(group('registrationDetails')).toContainText(
            locale === 'fa' ? 'پاک می‌شود' : 'Cleared'
          );
          await expect(
            summary.getByRole('region', {
              name: tCrmForm('crm.legal.companyContact', locale),
              exact: true,
            })
          ).toHaveCount(0);
          await confirm.click();
          await expect(panel.getByRole('status')).toHaveText(t('crm.profile.edit.saved', locale));
          expect(writes.at(-1)).toEqual({
            legal: {
              expectedUpdatedAt: '2026-09-01T01:00:00.654321Z',
              changes: { registrationDate: null },
            },
          });
        }
      }
    );
  }

  for (const archived of [false, true])
    test(
      'CRM legal editing unavailable without permission or after archive (' +
        locale +
        ', archived=' +
        archived +
        ')',
      async ({ page }) => {
        const fixture = await setup(page, locale, false, archived, archived);
        await fixture.open();
        await expect(
          page.getByRole('link', { name: t('crm.legal.edit', locale), exact: true })
        ).toHaveCount(0);
        await expect(page.locator('#panel-details')).toContainText('Protected company');
      }
    );

  test('CRM legal stale draft requires reload (' + locale + ')', async ({ page }) => {
    const fixture = await setup(page, locale);
    Object.assign(fixture.current.legalInfo, {
      officialEmail: 'LEGACY@example.test',
      economicCode: '',
    });
    fixture.setWrite(async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        legal: {
          expectedUpdatedAt: '2026-08-01T01:00:00.123456Z',
          changes: { registrationNumber: 'STALE' },
        },
      });
      fixture.current.legalInfo.registrationNumber = 'CONCURRENT';
      fixture.current.legalInfo.updatedAt = '2026-09-01T01:00:00.222222Z';
      return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT:STATE' } } });
    });
    await fixture.open();
    const panel = page.locator('main[data-area=admin]');
    const edit = panel.getByRole('link', { name: t('crm.legal.edit', locale), exact: true });
    await edit.click();
    const form = panel.getByRole('form');
    const registry = form.getByLabel(label('registrationNumber', locale), { exact: true });
    await registry.fill('STALE');
    await form
      .getByRole('button', { name: tCrmForm('crm.legal.reviewChanges', locale), exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog.getByRole('alert')).toHaveText(t('crm.legal.conflict', locale));
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
      .click();
    await expect(registry).toHaveValue('STALE');
    await form
      .getByRole('button', { name: t('crm.profile.edit.cancel', locale), exact: true })
      .click();
    await expect(edit).toBeVisible();
    await expect(panel).toContainText('CONCURRENT');
    await edit.click();
    await expect(registry).toHaveValue('CONCURRENT');
  });
}

for (const locale of ['fa', 'en'] as const)
  test(`CRM legal server field errors retain all changed fields and focus correction (${locale})`, async ({
    page,
  }) => {
    const fixture = await setup(page, locale),
      writes: Record<string, unknown>[] = [];
    fixture.setWrite(async (route) => {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 1)
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDATION:INPUT:INVALID',
              fields: ['officialEmail'],
              message: 'private detail',
            },
          },
        });
      const saved = {
        ...fixture.current.legalInfo,
        ...body.legal.changes,
        updatedAt: '2026-09-01T01:00:00.654321Z',
      };
      fixture.current.legalInfo = saved;
      return route.fulfill({
        json: { updated: true, profile: fixture.current.profile, legalInfo: saved },
      });
    });
    await fixture.open();
    const panel = page.locator('main[data-area=admin]');
    await panel.getByRole('link', { name: t('crm.legal.edit', locale), exact: true }).click();
    const registry = panel.getByLabel(label('registrationNumber', locale), { exact: true });
    const email = panel.getByLabel(label('officialEmail', locale), { exact: true });
    await registry.fill('RETAINED-REG');
    await email.fill('broken');
    await registry.focus();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await email.fill('draft@example.test');
    await expect(email).not.toHaveAttribute('aria-invalid', 'true');
    const save = panel.getByRole('button', {
      name: tCrmForm('crm.legal.reviewChanges', locale),
      exact: true,
    });
    await save.click();
    const confirm = page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true });
    await confirm.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(email).toBeEnabled();
    await expect(email).toBeFocused();
    await expect(email).toHaveValue('draft@example.test');
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(registry).toHaveValue('RETAINED-REG');
    await expect(panel).not.toContainText('private detail');
    expect(
      (await new AxeBuilder({ page }).include('form[aria-label]').analyze()).violations
    ).toEqual([]);
    await email.fill('corrected@example.test');
    await save.click();
    await confirm.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(panel.getByRole('status')).toBeVisible();
    await page
      .getByRole('link', { name: t('crm.profile.returnToProfile', locale), exact: true })
      .click();
    await expect(panel).toContainText('RETAINED-REG');
    await expect(panel).toContainText('corrected@example.test');
    expect(writes).toHaveLength(2);
  });
