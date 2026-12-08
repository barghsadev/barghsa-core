import { selectAddressLocation } from './address-location-fixture';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, Route } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { t as crmText } from '@barghsa/i18n/crm';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { profileCorrectionText } from '@barghsa/i18n/profile-correction';
import { addressWorkspaceText } from '../src/pages/address-workspace-text';
import { defaultProfileText } from '../src/pages/profile-default-text';
import { test, expect } from './coverage-fixture';
import {
  setupSettingsForms,
  profileId,
  otherProfileId,
  otherCityId,
  privateText,
  type Command,
} from './profile-address-forms-fixture';

type Locale = 'en' | 'fa';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const form = (page: Page, surface: 'profile' | 'address') =>
  page.locator(`[data-slot=settings-${surface}-form]`);
const submit = (owner: Locator) => owner.locator('button[type=submit]');
const commandToast = (page: Page, type: 'error' | 'success', message: string) =>
  page.locator(`[data-sonner-toast][data-type="${type}"]`).filter({ hasText: message });
const action = (page: Page, locale: Locale, key: string) =>
  page.getByRole('button', { name: tSettingsForms(key, locale), exact: true });
async function confirm(page: Page, locale: Locale) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole('button', { name: crmText('settings.profile.save', locale), exact: true })
    .click();
}
async function linkedError(field: Locator, message: string) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /\S+/);
  expect(
    await field.evaluate((node) =>
      (node.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    )
  ).toContain(message);
}
async function quality(page: Page, owner: Locator, selector: string) {
  expect(
    (
      await new AxeBuilder({ page })
        .include(selector)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await owner
    .locator(':is(input,textarea,select,button):not([aria-hidden="true"])')
    .all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function crop(page: Page, owner: Locator, path: string) {
  await owner.scrollIntoViewIfNeeded();
  const box = await owner.boundingBox();
  expect(box).not.toBeNull();
  // Original compact field/outcome pixels; not complete viewport or native-dialog coverage.
  const x = Math.max(0, box!.x),
    y = Math.max(0, box!.y);
  await page.screenshot({
    path,
    clip: {
      x,
      y,
      width: Math.min(box!.width, page.viewportSize()!.width - x),
      height: Math.min(box!.height, page.viewportSize()!.height - y),
    },
  });
}
async function holdFirstSchema(page: Page) {
  const manifest = (await productionManifest()) as Record<string, { file: string }>;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/' + manifest['src/lib/settings-form-schemas.ts']!.file, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
async function rotateCsrf(page: Page, value: string) {
  await page.context().addCookies([{ name: 'barghsa_csrf', value, url: 'http://127.0.0.1:4173' }]);
}
async function profileEpoch(page: Page) {
  await page.evaluate(() => {
    const channel = new BroadcastChannel('barghsa-profile-context');
    channel.postMessage({ type: 'profile-changed' });
    channel.close();
  });
}
function sameCapture(commands: Command[]) {
  const first = commands[0]!;
  expect(first.body.idempotencyKey).toMatch(uuidPattern);
  for (const next of commands.slice(1)) {
    expect(next.raw).toBe(first.raw);
    expect(next.path).toBe(first.path);
    expect(next.method).toBe(first.method);
    expect(next.body.idempotencyKey).toBe(first.body.idempotencyKey);
  }
}
async function profileCompanions(
  page: Page,
  locale: Locale,
  state: Awaited<ReturnType<typeof setupSettingsForms>>['state']
) {
  const before = {
    reads: state.reads.length,
    writes: state.writes.length,
    documents: state.documentReads,
    companions: state.companionWrites.length,
  };
  const defaults = page.locator('#settings-profile-switcher');
  await expect(defaults).toBeDisabled();
  await defaults.evaluate((node: HTMLInputElement, value) => {
    node.value = value;
    node.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }, otherProfileId);
  const documents = page.getByRole('region', {
    name: t('onboarding.documents.title', locale),
    exact: true,
    includeHidden: true,
  });
  const refresh = documents.getByRole('button', {
    name: t('onboarding.documents.refresh', locale),
    exact: true,
    includeHidden: true,
  });
  await expect(refresh).toBeDisabled();
  await refresh.dispatchEvent('click');
  const profileRefresh = form(page, 'profile').getByRole('button', {
    name: tSettingsForms('refreshProfile', locale),
    exact: true,
    includeHidden: true,
  });
  await expect(profileRefresh).toBeDisabled();
  await profileRefresh.dispatchEvent('click');
  await form(page, 'profile').dispatchEvent('submit');
  expect({
    reads: state.reads.length,
    writes: state.writes.length,
    documents: state.documentReads,
    companions: state.companionWrites.length,
  }).toEqual(before);
}
async function addressCompanions(
  page: Page,
  locale: Locale,
  state: Awaited<ReturnType<typeof setupSettingsForms>>['state']
) {
  const before = {
    location: page.url(),
    reads: state.reads.length,
    writes: state.writes.length,
    companions: state.companionWrites.length,
  };
  const owner = form(page, 'address');
  for (const key of ['add', 'edit', 'setMain', 'delete']) {
    await expect(
      page.getByRole('main').getByRole('button', {
        name: t(`settings.addresses.${key}`, locale),
        exact: true,
      })
    ).toHaveCount(0);
  }
  const cancel = owner.getByRole('button', {
    name: t('settings.addresses.form.cancel', locale),
    exact: true,
  });
  await expect(cancel).toBeDisabled();
  await cancel.dispatchEvent('click');
  await owner.dispatchEvent('submit');
  await page.keyboard.press('Escape');
  await expect(owner).toBeVisible();
  await page
    .getByRole('main')
    .getByRole('link', {
      name: t('settings.addresses.title', locale),
      exact: true,
    })
    .dispatchEvent('click');
  await expect(page).toHaveURL(before.location);
  expect({
    location: page.url(),
    reads: state.reads.length,
    writes: state.writes.length,
    companions: state.companionWrites.length,
  }).toEqual(before);
}

for (const locale of ['en', 'fa'] as const) {
  test(`changing the default profile protects unsaved profile edits (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupSettingsForms(page, locale, 'profile');
    const target = '/api/profiles/default/' + otherProfileId;
    let attempts = 0;
    await page.route('**' + target, (route) => {
      expect(route.request().method()).toBe('POST');
      attempts++;
      return attempts === 1 ? route.fulfill({ status: 503, json: {} }) : route.fallback();
    });
    await page.goto('/settings/profile/edit');
    const picker = page.locator('#settings-profile-switcher');
    const title = form(page, 'profile').locator('[name="title"]');
    const draft = locale === 'fa' ? 'دفتر مرکزی، تغییر پیشنهادی' : 'Head office draft';
    const dialog = page.getByRole('dialog', {
      name: defaultProfileText[locale].discardTitle,
    });
    const keep = dialog.getByRole('button', {
      name: profileCorrectionText('keepEditingProfile', locale),
    });
    const discard = dialog.getByRole('button', {
      name: defaultProfileText[locale].discardAndSwitch,
    });
    async function chooseTarget() {
      await picker.fill(otherProfileId);
      await expect(page.getByRole('option')).toHaveCount(1);
      await picker.press('Enter');
      await expect(dialog).toContainText('Fresh profile Fresh Customer');
      await expect(keep).toBeFocused();
    }

    await expect(picker).toHaveValue('Original profile');
    await title.fill(draft);
    await chooseTarget();
    await keep.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(title).toHaveValue(draft);
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue('Original profile');
    expect(attempts).toBe(0);

    await chooseTarget();
    await discard.click();
    await expect(picker).toBeDisabled();
    await expect(title).toHaveValue(draft);
    await action(page, locale, 'resetCapture').click();
    await expect(title).toHaveValue(draft);
    await expect(picker).toHaveValue('Original profile');
    expect(attempts).toBe(1);

    await chooseTarget();
    await discard.click();
    await expect(title).toHaveValue('Fresh profile');
    expect(attempts).toBe(2);
    expect(state.companionWrites).toEqual([target]);
    expect(state.writes).toEqual([]);
  });

  test(`legal profile documents recover locally and withdraw denied links (${locale})`, async ({
    page,
  }) => {
    await setupSettingsForms(page, locale, 'profile');
    let first: Route | undefined;
    let reads = 0;
    const url = 'https://files.test/legal-document.pdf';
    await page.route(`**/api/onboarding/documents/${profileId}`, (route) => {
      switch (++reads) {
        case 1:
          first = route;
          return;
        case 2:
          return route.fulfill({
            json: {
              documents: [{ key: 'bad', name: 'Unexpected link', url: 'javascript:void(0)' }],
            },
          });
        case 3:
          return route.fulfill({ json: { documents: [] } });
        case 4:
          return route.fulfill({
            json: { documents: [{ key: 'legal', name: 'Legal document', url }] },
          });
        default:
          return route.fulfill({ status: 403, json: {} });
      }
    });
    await page.goto('/settings/profile/edit');
    const panel = page.getByRole('region', {
      name: t('onboarding.documents.title', locale),
      exact: true,
    });
    const refresh = panel.getByRole('button', { name: t('onboarding.documents.refresh', locale) });
    const owner = form(page, 'profile');
    await expect(panel.getByRole('status')).toHaveText(t('onboarding.draft.loading', locale));
    await expect(refresh).toBeDisabled();
    await expect.poll(() => !!first).toBe(true);
    await first!.fulfill({ status: 503, json: {} });
    await expect(panel.getByRole('alert')).toHaveText(t('onboarding.documents.loadError', locale));
    await refresh.click();
    await expect.poll(() => reads).toBe(2);
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(panel.getByRole('link')).toHaveCount(0);
    await expect(owner).toBeVisible();
    await refresh.click();
    await expect(panel.getByText(t('onboarding.documents.empty', locale))).toBeVisible();
    await refresh.click();
    const link = panel.getByRole('link', { name: 'Legal document', exact: true });
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
    await refresh.click();
    await expect(panel).toHaveCount(0);
    await expect(owner).toHaveCount(0);
    expect(reads).toBe(5);
  });

  test(`settings profile editor confirms actual legal/address values and original captured retries (${locale})`, async ({
    page,
  }) => {
    const fixture = await setupSettingsForms(page, locale, 'profile');
    const { state } = fixture;
    const releaseSchema = await holdFirstSchema(page);
    await page.goto('/settings/profile/edit');
    await expect.poll(() => state.shellProfileReads).toBe(2);
    await expect
      .poll(() => page.locator('html').evaluate((root) => root.classList.contains('dark')))
      .toBe(locale === 'fa');
    const owner = form(page, 'profile');
    const title = page.locator('#profile-title'),
      legal = page.locator('#profile-legalName');
    const national = page.locator('#profile-nationalIdentifier');
    const full = page.locator('#profile-address'),
      postal = page.locator('#profile-postal-code');
    const addressFields = [
      page.locator('#profile-province'),
      page.locator('#profile-city'),
      full,
      postal,
    ];
    await expect(legal).toHaveValue('Original Company');
    await expect(
      owner.getByRole('button', { name: crmText('settings.profile.save', locale), exact: true })
    ).toBeInViewport({ ratio: 0.999 });
    await expect(page.locator('#profile-city')).toHaveValue(locale === 'fa' ? 'تهران' : 'Tehran');
    await expect(page.locator('#profile-city')).toBeEnabled();
    await title.fill('  Captured profile  ');
    await expect(title).toHaveAccessibleDescription(tSettingsForms('companyTitleHelp', locale));
    await legal.fill(' ');
    for (const field of addressFields)
      await expect(field).not.toHaveAttribute('aria-required', 'true');
    const originalAddress = await full.inputValue();
    await full.fill('Temporary address edit');
    for (const field of addressFields) await expect(field).toHaveAttribute('aria-required', 'true');
    await full.fill(originalAddress);
    for (const field of addressFields)
      await expect(field).not.toHaveAttribute('aria-required', 'true');
    await full.fill('  Retained main address  ');
    await postal.fill(locale === 'fa' ? '\u2066۲۳۴۵۶٬۷۸۹۰۱\u2069' : '\u200e23456,78901');
    await expect(postal).toHaveValue(locale === 'fa' ? '۲۳۴۵۶۷۸۹۰۱' : '2345678901');
    await national.fill(locale === 'fa' ? '۱۰۱۲۳-۴۵۶۷۸۹' : '10123-456789');
    await expect(national).toHaveValue(locale === 'fa' ? '۱۰۱۲۳۴۵۶۷۸۹' : '10123456789');
    await expect(national).toHaveAccessibleDescription(
      tSettingsForms('nationalIdentifierHelp', locale)
    );
    await owner
      .getByRole('button', { name: tSettingsForms('refreshProfile', locale), exact: true })
      .click();
    await expect(title).toBeEnabled();
    await expect(title).toHaveValue('  Captured profile  ');
    await expect(legal).toHaveValue(' ');
    await expect(full).toHaveValue('  Retained main address  ');
    await title.press('Enter');
    await profileCompanions(page, locale, state);
    expect(state.writes).toHaveLength(0);
    releaseSchema();
    await linkedError(legal, tSettingsForms('legalNameInvalid', locale));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(full).toHaveValue('  Retained main address  ');
    await quality(page, owner, '[data-slot=settings-profile-form]');
    await crop(
      page,
      page.locator('[data-slot=form-item]').filter({ has: legal }),
      test.info().outputPath(`settings-profile-field-${locale}.png`)
    );

    await legal.fill('  Captured Company  ');
    await selectAddressLocation(page, addressFields[0]!, locale === 'fa' ? 'فارس' : 'Fars');
    await selectAddressLocation(page, addressFields[1]!, locale === 'fa' ? 'شیراز' : 'Shiraz');
    state.modes.profile = 'owned';
    await title.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused();
    const review = dialog.getByTestId('profile-save-review');
    for (const value of [
      'Original Company',
      'Captured Company',
      '12345678901',
      '10123456789',
      'Original main address',
      'Retained main address',
      '2345678901',
      locale === 'fa' ? 'تهران' : 'Tehran',
      locale === 'fa' ? 'فارس' : 'Fars',
      locale === 'fa' ? 'شیراز' : 'Shiraz',
    ]) {
      await expect(review.getByText(value, { exact: true }).first()).toBeVisible();
    }
    await expect(review).not.toContainText(otherCityId);
    expect(state.writes).toHaveLength(0);
    await confirm(page, locale);
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0]!.body).toMatchObject({
      nationalIdentifier: '10123456789',
      postalCode: '2345678901',
    });
    await linkedError(legal, tSettingsForms('legalNameInvalid', locale));
    await expect(commandToast(page, 'error', tSettingsForms('error', locale))).toHaveCount(1);
    await expect(full).toHaveValue('  Retained main address  ');
    await expect(page.locator('body')).not.toContainText(privateText);

    state.modes.profile = 'mixed';
    await title.press('Enter');
    await confirm(page, locale);
    await expect.poll(() => state.writes.length).toBe(2);
    await expect(action(page, locale, 'retryOriginal')).toBeVisible();
    await expect(review.getByText('Retained main address', { exact: true })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(privateText);
    await expect(full).toHaveValue('  Retained main address  ');
    const uncertain = commandToast(page, 'error', tSettingsForms('uncertain', locale));
    await expect(uncertain).toHaveCount(1);
    const earlierNotice = await uncertain.elementHandle();
    state.modes.profile = 'hold';
    await rotateCsrf(page, 'settings-profile-retry-one');
    await action(page, locale, 'retryOriginal').click();
    await expect.poll(() => state.writes.length).toBe(3);
    await expect.poll(() => Boolean(state.held)).toBe(true);
    await profileCompanions(page, locale, state);
    const result = fixture.commitHeld();
    expect(result).not.toHaveProperty('legalInfo');
    expect(result).not.toHaveProperty('addresses');
    expect(result).not.toHaveProperty('idempotencyKey');
    await fixture.finishHeld(result, true);
    await expect(action(page, locale, 'retryOriginal')).toBeVisible();
    await expect
      .poll(() =>
        uncertain.evaluateAll(
          (notices, prior) => notices.some((notice) => notice !== prior),
          earlierNotice
        )
      )
      .toBe(true);
    await earlierNotice.dispose();
    await expect(
      commandToast(page, 'success', crmText('settings.profile.success', locale))
    ).toHaveCount(0);
    expect(state.effects).toEqual({ profile: 1, create: 0, edit: 0, history: 1, audit: 1 });

    state.modes.profile = 'success';
    state.detailMode = 'malformed';
    await rotateCsrf(page, 'settings-profile-retry-two');
    await action(page, locale, 'retryOriginal').click();
    await expect.poll(() => state.writes.length).toBe(4);
    await expect(action(page, locale, 'refreshConfirmation')).toBeVisible();
    await expect(full).toHaveValue('  Retained main address  ');
    await expect(legal).toHaveValue('  Captured Company  ');
    await expect(page.locator('body')).not.toContainText(privateText);
    sameCapture(state.writes.slice(1, 4));
    expect(state.writes[2]!.csrf).toBe('settings-profile-retry-one');
    expect(state.writes[3]!.csrf).toBe('settings-profile-retry-two');
    state.detailMode = 'success';
    const writesBeforeConfirmation = state.writes.length;
    await action(page, locale, 'refreshConfirmation').click();
    await expect(action(page, locale, 'refreshConfirmation')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(legal).toHaveValue('Captured Company');
    await expect(national).toHaveValue('10123456789');
    await expect(
      commandToast(page, 'success', crmText('settings.profile.success', locale))
    ).toHaveCount(1);
    await expect(full).toHaveValue('Retained main address');
    expect(state.writes).toHaveLength(writesBeforeConfirmation);
    expect(state.effects).toEqual({ profile: 1, create: 0, edit: 0, history: 1, audit: 1 });
    expect(
      state.reads.filter((path) => path === `/api/profiles/${profileId}`).length
    ).toBeGreaterThanOrEqual(3);
    await crop(
      page,
      page.locator('[data-slot=form-item]').filter({ has: full }),
      test.info().outputPath(`settings-profile-outcome-${locale}.png`)
    );

    await title.fill(privateText);
    state.modes.profile = 'hold';
    await title.press('Enter');
    await confirm(page, locale);
    await expect.poll(() => Boolean(state.held)).toBe(true);
    const oldReceipt = fixture.commitHeld();
    state.actor = 'settings/new-customer:opaque';
    state.activeProfileId = otherProfileId;
    await profileEpoch(page);
    await expect(title).toHaveValue('Fresh profile');
    await expect(legal).toHaveCount(0);
    await fixture.finishHeld(oldReceipt);
    await expect(title).toHaveValue('Fresh profile');
    await expect(page.locator('body')).not.toContainText(privateText);
    await expect(action(page, locale, 'retryOriginal')).toHaveCount(0);
    expect(state.companionWrites).toEqual([]);
  });

  test(`new address names its return destination and resumes the draft (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupSettingsForms(page, locale, 'addresses');
    const solar = locale === 'fa';
    const destination = solar ? '/solar/requests/new' : '/electricity/orders/new/advanced';
    await page.goto(`/settings/addresses/new?returnTo=${encodeURIComponent(destination)}`);
    const owner = form(page, 'address');
    await expect(
      page.getByRole('main').getByText('Original profile', { exact: true })
    ).toBeVisible();
    await expect(
      page.getByText(
        addressWorkspaceText(solar ? 'returnToSolarHint' : 'returnToOrderHint', locale),
        { exact: true }
      )
    ).toBeVisible();
    await selectAddressLocation(
      page,
      owner.locator('#addresses-field-1'),
      solar ? 'تهران' : 'Tehran'
    );
    await selectAddressLocation(
      page,
      owner.locator('#addresses-field-2'),
      solar ? 'تهران' : 'Tehran'
    );
    await owner.locator('#addresses-field-3').fill('Address for a draft order');
    const postal = owner.locator('#addresses-field-4');
    const preview = owner.getByTestId('saved-address-preview');
    await postal.fill('0000000000');
    await expect(preview).toHaveCount(0);
    await postal.fill(solar ? '۲۳۴۵۶۷۸۹۰۱' : '2345678901');
    await expect(preview.getByText('Address for a draft order', { exact: true })).toBeVisible();
    await expect(preview.getByText('2345678901', { exact: true })).toBeVisible();
    await expect(
      preview.getByText(addressWorkspaceText('mainAddressRule', locale), { exact: true })
    ).toBeVisible();
    expect(state.writes).toHaveLength(0);
    await owner
      .getByRole('button', { name: addressWorkspaceText('saveAndReturn', locale), exact: true })
      .click();
    await expect(page).toHaveURL((url) => url.pathname === destination);
    expect(state.writes.map((write) => write.family)).toEqual(['create']);
    expect(state.writes[0]?.path).toBe(`/api/profiles/${profileId}/addresses`);
  });

  test(`settings saved address editor confirms original receipts and current privacy (${locale})`, async ({
    page,
  }) => {
    const fixture = await setupSettingsForms(page, locale, 'addresses');
    const { state } = fixture;
    const releaseSchema = await holdFirstSchema(page);
    let initialAddressRead = true,
      allowReads = false,
      heldRetry: Route | undefined;
    await page.route(`**/api/profiles/${profileId}/addresses`, (route) => {
      if (allowReads || route.request().method() !== 'GET') return route.fallback();
      if (initialAddressRead) {
        initialAddressRead = false;
        return route.fulfill({ status: 503, json: {} });
      }
      heldRetry = route;
    });
    await page.goto('/settings/addresses');
    // Wait for the guard and modal JSON reads. Later no-read checks count every request.
    await expect.poll(() => state.shellProfileReads).toBe(2);
    await expect
      .poll(() => page.locator('html').evaluate((root) => root.classList.contains('dark')))
      .toBe(locale === 'fa');
    const add = page.getByRole('link', {
      name: t('settings.addresses.add', locale),
      exact: true,
    });
    const empty = page.getByText(t('settings.addresses.noAddresses', locale), { exact: true });
    const noProfile = page.getByText(addressWorkspaceText('profileRequired', locale), {
      exact: true,
    });
    const loadError = page
      .getByRole('alert')
      .filter({ hasText: t('settings.addresses.error.load', locale) });
    await expect(loadError).toBeVisible();
    await expect(add).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    await loadError.getByRole('button', { name: t('settings.addresses.retry', locale) }).click();
    await expect.poll(() => Boolean(heldRetry)).toBe(true);
    await expect(
      page.getByRole('status').filter({ hasText: t('settings.addresses.loading', locale) })
    ).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(noProfile).toHaveCount(0);
    allowReads = true;
    await heldRetry!.fulfill({ json: { addresses: [] } });
    await expect(empty).toBeVisible();
    await add.click();
    const owner = form(page, 'address');
    const recipient = page.getByRole('main').getByText('Original profile', { exact: true });
    await expect(recipient).toBeVisible();
    const province = page.locator('#addresses-field-1'),
      city = page.locator('#addresses-field-2');
    const full = page.locator('#addresses-field-3'),
      postal = page.locator('#addresses-field-4');
    for (const [field, key] of [
      [province, 'province'],
      [city, 'city'],
      [full, 'fullAddress'],
      [postal, 'postalCode'],
    ] as const) {
      await expect(field).toHaveAccessibleName(t(`settings.addresses.form.${key}`, locale));
      await expect(field).toHaveAttribute('aria-required', 'true');
    }
    await selectAddressLocation(page, province, locale === 'fa' ? 'تهران' : 'Tehran');
    await selectAddressLocation(page, city, locale === 'fa' ? 'تهران' : 'Tehran');
    await full.fill(' ');
    await postal.fill('0000000000');
    await postal.press('Enter');
    await addressCompanions(page, locale, state);
    expect(state.writes).toHaveLength(0);
    releaseSchema();
    await linkedError(full, t('settings.addresses.validation.fullAddress', locale));
    await quality(page, owner, '[data-slot=settings-address-form]');
    await crop(
      page,
      page.locator('[data-slot=form-item]').filter({ has: full }),
      test.info().outputPath(`settings-address-field-${locale}.png`)
    );

    await full.fill('  First saved address  ');
    await postal.fill(locale === 'fa' ? '\u2066۲۳۴۵۶٬۷۸۹۰۱\u2069' : '\u200e23456,78901');
    await expect(postal).toHaveValue(locale === 'fa' ? '۲۳۴۵۶۷۸۹۰۱' : '2345678901');
    await expect(postal).toHaveAccessibleDescription(tSettingsForms('postalCodeHelp', locale));
    state.ownedFields = ['postalCode'];
    state.modes.create = 'owned';
    await submit(owner).click();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0]!.body.postalCode).toBe('2345678901');
    await linkedError(postal, t('settings.addresses.validation.postalCode', locale));
    await expect(commandToast(page, 'error', tSettingsForms('error', locale))).toHaveCount(1);
    await expect(full).toHaveValue('  First saved address  ');
    await expect(owner).not.toContainText(privateText);
    state.modes.create = 'mixed';
    await submit(owner).click();
    await expect.poll(() => state.writes.length).toBe(2);
    await expect(action(page, locale, 'retryOriginal')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(privateText);
    state.modes.create = 'hold';
    await rotateCsrf(page, 'settings-address-retry-one');
    await action(page, locale, 'retryOriginal').click();
    await expect.poll(() => state.writes.length).toBe(3);
    await expect.poll(() => Boolean(state.held)).toBe(true);
    await addressCompanions(page, locale, state);
    const created = fixture.commitHeld();
    expect(created.mainAddress).toBe(true);
    expect(created).not.toHaveProperty('idempotencyKey');
    await fixture.finishHeld(created, true);
    await expect(action(page, locale, 'retryOriginal')).toBeVisible();
    state.modes.create = 'success';
    await rotateCsrf(page, 'settings-address-retry-two');
    await action(page, locale, 'retryOriginal').click();
    await expect(owner).toHaveCount(0);
    sameCapture(state.writes.slice(1, 4));
    expect(state.writes[2]!.csrf).toBe('settings-address-retry-one');
    expect(state.writes[3]!.csrf).toBe('settings-address-retry-two');
    expect(state.effects).toEqual({ profile: 0, create: 1, edit: 0, history: 0, audit: 1 });
    await expect(
      commandToast(page, 'success', t('settings.addresses.success.create', locale))
    ).toHaveCount(1);
    const card = page.locator('[data-slot=card]').filter({ hasText: 'First saved address' });
    await expect(card).toContainText(t('settings.addresses.main', locale));
    expect(state.reads).not.toContain(`/api/profiles/${profileId}`); // Manager address editing never invents owner-only detail access.

    fixture.addConcurrentAddress();
    const shellReadsBeforeReload = state.shellProfileReads;
    await page.reload();
    await expect.poll(() => state.shellProfileReads).toBe(shellReadsBeforeReload + 2);
    const switcher = page.locator('#profile-switcher');
    await expect(switcher).toBeAttached();
    const compact = !(await switcher.isVisible());
    const menu = page.locator('button[aria-controls="dashboard-menu"]');
    if (compact) await menu.click();
    await switcher.click();
    const active = page
      .getByRole('radiogroup', { name: t('dashboard.profile.switchLabel', locale), exact: true })
      .locator(`[role="radio"][data-profile-id="${profileId}"]`);
    await expect(active).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(active).toHaveCount(0);
    if (compact) {
      const closeMenu = page.getByRole('dialog').locator('[data-slot=sheet-close]');
      await closeMenu.click();
      await expect(closeMenu).toHaveCount(0);
    }
    await card
      .getByRole('link', { name: t('settings.addresses.edit', locale), exact: true })
      .click();
    await expect(full).toHaveValue('First saved address');
    await expect(recipient).toBeVisible();
    const preview = owner.getByTestId('saved-address-preview');
    await expect(preview).toHaveCount(0);
    await full.fill('  Edited saved address  ');
    await postal.fill(locale === 'fa' ? '٣٤٥٦٧٨٩٠١٢' : '3456789012');
    await expect(preview.getByText('Edited saved address', { exact: true })).toBeVisible();
    await expect(preview.getByText('3456789012', { exact: true })).toBeVisible();
    await expect(
      preview.getByText(addressWorkspaceText('existingOrderAddresses', locale), { exact: true })
    ).toBeVisible();
    state.modes.edit = 'hold';
    await submit(owner).click();
    await expect.poll(() => state.writes.length).toBe(5);
    await addressCompanions(page, locale, state);
    expect(state.writes[4]!.body).not.toHaveProperty('provinceId');
    expect(state.writes[4]!.body).not.toHaveProperty('cityId');
    expect(state.writes[4]!.body.postalCode).toBe('3456789012');
    const edited = fixture.commitHeld();
    await fixture.finishHeld(edited, true);
    await expect(action(page, locale, 'retryOriginal')).toBeVisible();
    state.modes.edit = 'success';
    await rotateCsrf(page, 'settings-address-edit-retry');
    await action(page, locale, 'retryOriginal').click();
    await expect(owner).toHaveCount(0);
    sameCapture(state.writes.slice(4, 6));
    expect(state.writes[5]!.csrf).toBe('settings-address-edit-retry');
    expect(state.effects).toEqual({ profile: 0, create: 1, edit: 1, history: 0, audit: 2 });
    const outcome = page.locator('[data-slot=card]').filter({ hasText: 'Edited saved address' });
    await expect(outcome).toContainText('3456789012');
    await crop(page, outcome, test.info().outputPath(`settings-address-outcome-${locale}.png`));

    await outcome
      .getByRole('link', { name: t('settings.addresses.edit', locale), exact: true })
      .click();
    await full.fill(privateText);
    state.modes.edit = 'success';
    state.denied = true;
    await submit(owner).click();
    await expect.poll(() => state.writes.length).toBe(7);
    await expect(owner).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(privateText);
    await expect(page.locator('body')).not.toContainText('Edited saved address');
    await expect(recipient).toHaveCount(0);
    await expect(action(page, locale, 'retryOriginal')).toHaveCount(0);
    await expect(
      page.getByRole('alert').filter({ hasText: tSettingsForms('forbidden', locale) })
    ).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(add).toHaveCount(0);
    state.denied = false;
    state.actor = 'settings/new-customer:opaque';
    state.activeProfileId = otherProfileId;
    await profileEpoch(page);
    await page.goto('/settings/addresses');
    await expect(page.locator('body')).toContainText(t('settings.addresses.noAddresses', locale));
    state.activeProfileId = null;
    await profileEpoch(page);
    await expect(noProfile).toBeVisible();
    await expect(empty).toHaveCount(0);
    await expect(add).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: addressWorkspaceText('openDashboard', locale), exact: true })
    ).toHaveAttribute('href', '/app');
    expect(state.effects).toEqual({ profile: 0, create: 1, edit: 1, history: 0, audit: 2 });
    expect(state.companionWrites).toEqual([]);
  });
}
