import {
  expectManualRecordDateTime,
  fillManualRecordDateTime,
  manualRecordDateTime,
  selectRecordDateTime,
} from './record-date-time-fixture';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ErrorCodes } from '@barghsa/shared/errors';
import { t } from '@barghsa/i18n/app';
import { contractText } from '@barghsa/i18n/contracts';
import { feedbackText } from '@barghsa/i18n/feedback';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
import { formatToman } from '@barghsa/i18n/numbers';
import { test, expect } from './coverage-fixture';
import {
  setupContractAuthoring,
  draftContractId,
  createdContractId,
  profileId,
  otherProfileId,
  draftVersionId,
  linkedOrderId,
  invoiceId,
  amendmentVersionId,
  originalContent,
  jsonbOrder,
} from './contract-authoring-form-fixture';

const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['new', 'edit', 'amendments/new'] as const) {
    test(`contract ${mode} previews draft terms while editing (${locale})`, async ({ page }) => {
      const fixture = await setupContractAuthoring(page, locale, locale === 'fa');
      if (mode === 'amendments/new') fixture.acceptCurrent();
      await page.goto(
        mode === 'new' ? '/admin/contracts/new' : `/admin/contracts/${draftContractId}/${mode}`
      );
      const copy = (key: string) => tContractAuthoring(key, locale);
      const section = page
        .getByTestId('contract-draft-form')
        .getByRole('region', { name: copy('termsSection'), exact: true });
      const terms = section.locator('textarea[name=text]');
      const title = section.locator('input[name=title]');
      const preview = section.locator('summary').filter({ hasText: copy('previewDraftTerms') });
      const proposed = section.getByRole('region', { name: copy('proposedTerms'), exact: true });
      const saved = section.getByRole('region', { name: copy('savedTerms'), exact: true });
      const paragraphs =
        locale === 'fa'
          ? 'بازه ارائه خدمت یک ماه است.\n\nهزینه براساس مصرف محاسبه می‌شود.'
          : 'The service period is one month.\n\nCharges are based on consumption.';
      const draftTitle = locale === 'fa' ? 'قرارداد ارائه خدمت' : 'Service agreement';
      const entered = `  ${paragraphs}\n  `;
      if (mode === 'new') await expect(preview).toHaveCount(0);
      await title.fill(`  ${draftTitle}  `);
      await terms.fill(entered);
      await expect(proposed).toBeHidden();
      await preview.press('Enter');
      await expect(preview).toBeFocused();
      await expect(section.getByText(draftTitle, { exact: true })).toBeVisible();
      await expect(proposed).toBeVisible();
      expect(await proposed.locator('p').textContent()).toBe(paragraphs);
      if (mode === 'new') {
        await expect(saved).toHaveCount(0);
      } else {
        await expect(saved).toHaveText(originalContent.text);
        await terms.fill('');
        await expect(saved).toBeVisible();
        await expect(section.getByText(copy('emptyDraftText'), { exact: true })).toBeVisible();
        await terms.fill(entered);
      }
      await expect(terms).toHaveValue(entered);
      await preview.press('Enter');
      await expect(proposed).toBeHidden();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(fixture.state.writes).toEqual([]);
    });
  }

  test(`service dates retain the selected instant after a timezone change (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupContractAuthoring(page, locale, locale === 'fa');
    const form = page.getByTestId('contract-context-form');
    const end = 'contract-context-end';
    const start = 'contract-context-start';
    await page.goto(`/admin/contracts/${draftContractId}/service-dates`);
    await manualRecordDateTime(page, start);
    await fillManualRecordDateTime(page, end, '2030-01-04T00:30');
    const reason = 'Revised end time';
    await page.locator('#contract-context-reason').fill(reason);
    state.timezone = 'America/New_York';
    await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
    await expect(
      form
        .getByRole('status')
        .filter({ hasText: tContractAuthoring('contextDatesConverted', locale) })
    ).toBeVisible();
    await expectManualRecordDateTime(page, start, '2030-01-02T03:00');
    await expectManualRecordDateTime(page, end, '2030-01-03T16:00');
    await expect(page.locator('#contract-context-reason')).toHaveValue(reason);
    await form.locator('button[type=submit]').click();
    const review = page.getByRole('dialog');
    await expect(review).toContainText('America/New_York');
    await expect(review.getByText(reason, { exact: true })).toBeVisible();
    expect(state.writes).toEqual([]);
    await review
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0]!.body.activationContext).toEqual({
      initialInvoiceId: invoiceId,
      serviceStartsAt: '2030-01-02T08:00:45.678Z',
      serviceEndsAt: '2030-01-03T21:00:00.000Z',
    });
    await expect(review).toHaveCount(0);
  });

  test(`service dates require a new selection for a time that did not exist (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupContractAuthoring(page, locale, locale === 'fa');
    state.timezone = 'America/New_York';
    const form = page.getByTestId('contract-context-form');
    const start = 'contract-context-start';
    await page.goto(`/admin/contracts/${draftContractId}/service-dates`);
    await fillManualRecordDateTime(page, start, '2027-03-14T02:30');
    await page.locator('#contract-context-reason').fill('Correct the start time');
    state.timezone = 'UTC';
    await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
    await expectManualRecordDateTime(page, start, '2027-03-14T02:30');
    const prompt = tContractAuthoring('contextDateNeedsReview', locale);
    await expect(form.getByRole('alert').filter({ hasText: prompt })).toBeVisible();
    await expect(page.locator(`#${start}-time`)).toHaveAccessibleDescription(new RegExp(prompt));
    const save = form.locator('button[type=submit]');
    await expect(save).toBeDisabled();
    await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(state.writes).toEqual([]);
    await page.locator(`#${start}-time`).fill('03:30');
    await expect(save).toBeEnabled();
    await save.click();
    const review = page.getByRole('dialog');
    await review
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await expect.poll(() => state.writes.length).toBe(1);
    expect(state.writes[0]!.body.activationContext).toMatchObject({
      serviceStartsAt: '2027-03-14T03:30:00.000Z',
      serviceEndsAt: '2030-01-03T08:00:45.678Z',
    });
  });

  for (const mode of ['new', 'edit', 'amendments/new', 'service-dates'] as const) {
    test(`contract ${mode} asks before leaving an unsaved form (${locale})`, async ({ page }) => {
      const fixture = await setupContractAuthoring(page, locale, true);
      if (mode === 'amendments/new') fixture.acceptCurrent();
      const { state } = fixture;
      const list = '/admin/contracts';
      const record = `${list}/${draftContractId}`;
      const destination = mode === 'new' ? list : record;
      const path = `${destination}/${mode}?state=Draft`;
      const form = page.getByTestId(
        mode === 'service-dates' ? 'contract-context-form' : 'contract-draft-form'
      );
      const field = form.locator(
        mode === 'service-dates' ? 'textarea[name=changeDescription]' : 'input[name=title]'
      );
      const cancel = form.getByRole('link', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const back = page.getByRole('link', {
        name: contractText(mode === 'new' ? 'backToContracts' : 'backToContract', locale),
        exact: true,
      });
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const raw =
        locale === 'fa'
          ? 'شرایط ارائه خدمت طبق توافق جدید بازبینی می‌شود.'
          : 'Review the service terms for the revised agreement.';
      const saved = mode === 'new' || mode === 'service-dates' ? '' : originalContent.title;
      await page.goto(path);
      await expect(field).toHaveValue(saved);
      await field.fill(raw);
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      await expect(field).toHaveValue(raw);
      await back.click();
      await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
      await expect(page).toHaveURL(destination + '?state=Draft');
      await expect(form).toHaveCount(0);
      await page.goto(path);
      await expect(field).toHaveValue(saved);
      await cancel.click();
      await expect(page).toHaveURL(destination + '?state=Draft');
      await expect(leave).toHaveCount(0);
      expect(state.writes).toEqual([]);
    });
  }

  for (const mode of ['new', 'edit'] as const) {
    test(`contract draft ${mode} reloads the form after a failed download (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const { state } = await setupContractAuthoring(page, locale, false);
      const manifest = await productionManifest();
      const asset = manifest['src/components/ContractDraftForm.tsx'].file;
      await page.route('**/' + asset, (route) => route.abort('failed'), { times: 1 });
      const path =
        mode === 'new' ? '/admin/contracts/new' : `/admin/contracts/${draftContractId}/edit`;
      const url = `${path}?state=Draft`;
      await page.goto(url);
      const notice = page
        .getByRole('alert')
        .filter({ hasText: feedbackText('chunkTitle', locale) });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText(feedbackText('chunkDescription', locale));
      expect(state.writes).toEqual([]);
      await notice.getByRole('button', { name: feedbackText('reload', locale) }).click();
      await expect(page).toHaveURL(url);
      const terms = page.getByRole('textbox', {
        name: contractText('draftTerms', locale),
        exact: true,
      });
      await expect(terms).toBeEditable();
      if (mode === 'edit') await expect(terms).toHaveValue(originalContent.text);
      await expect(notice).toHaveCount(0);
      expect(state.writes).toEqual([]);
    });
  }

  test(`contract invoice choices survive a failed page and retry the same cursor (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupContractAuthoring(page, locale, true);
    const firstInvoice = '87000000-0000-4000-8000-000000000017';
    const earlierInvoice = '87000000-0000-4000-8000-000000000007';
    const requests: Array<string | null> = [];
    const word = (key: string) => tContractAuthoring(key, locale);
    const retryMessage = word('invoiceOlderLookupError');
    const deniedMessage = word('invoiceLookupDenied');
    expect(retryMessage).not.toBe('invoiceOlderLookupError');
    expect(deniedMessage).not.toBe('invoiceLookupDenied');
    let fail = true;
    await page.route(
      `**/api/admin/contracts/${draftContractId}/activation/invoice-options?*`,
      (route) => {
        const query = new URL(route.request().url()).searchParams;
        const before = query.get('before');
        requests.push(before);
        if (before === earlierInvoice)
          return route.fulfill({ status: 403, json: { message: 'PRIVATE_INVOICE_MESSAGE' } });
        if (before && fail)
          return route.fulfill({ status: 503, json: { message: 'PRIVATE_INVOICE_MESSAGE' } });
        return route.fulfill({
          json: {
            contractId: draftContractId,
            versionId: query.get('versionId'),
            profileId,
            invoices: before
              ? [{ id: earlierInvoice, createdAt: '2026-08-14T10:00:00Z' }]
              : [
                  { id: firstInvoice, createdAt: '2026-09-14T10:00:00Z' },
                  { id: invoiceId, createdAt: '2026-09-01T10:00:00Z' },
                ],
            nextBefore: before ? earlierInvoice : invoiceId,
          },
        });
      }
    );
    await page.goto(`/admin/contracts/${draftContractId}/service-dates`);
    const picker = page.getByRole('combobox', { name: word('initialInvoice'), exact: true });
    const earlier = page.getByRole('button', { name: word('invoiceOlder'), exact: true });
    const retry = page.getByRole('button', { name: contractText('retry', locale), exact: true });
    const firstOption = page.getByRole('option', { name: /000000000017/ });
    const earlierOption = page.getByRole('option', { name: /000000000007/ });

    await expect(earlier).toBeVisible();
    await picker.click();
    await firstOption.click();
    const label = await picker.inputValue();
    await earlier.click();
    await expect(page.getByText(retryMessage, { exact: true })).toBeVisible();
    await expect(picker).toHaveValue(label);
    await expect(retry).toBeFocused();
    await picker.click();
    await expect(firstOption).toBeVisible();
    await picker.press('Escape');
    fail = false;
    await retry.click();
    await expect(picker).toBeFocused();
    expect(requests).toEqual([null, invoiceId, invoiceId]);
    await picker.click();
    await expect(firstOption).toBeVisible();
    await earlierOption.click();
    await expect(picker).toHaveValue(/000000000007/);
    await earlier.click();
    await expect(page.getByText(deniedMessage, { exact: true })).toBeVisible();
    await expect(retry).toHaveCount(0);
    await picker.click();
    await expect(firstOption).toHaveCount(0);
    await expect(earlierOption).toHaveCount(0);
    await expect(page.getByText('PRIVATE_INVOICE_MESSAGE')).toHaveCount(0);
    expect(state.writes).toEqual([]);
  });
}

async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-message/);
}
async function inspect(page: Page, form: Locator, selector: string, button: Locator) {
  const focused = await page.evaluate(() => document.activeElement?.id);
  await button.hover();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focused);
  expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const controls = form.locator(
    ':is(input,textarea,select,button,summary):not([type=hidden]):not([aria-hidden=true])'
  );
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function fieldCapture(page: Page, field: Locator, path: string) {
  const row = field.locator('..');
  await row.scrollIntoViewIfNeeded();
  await row.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 130));
  const box = await row.boundingBox();
  expect(box).not.toBeNull();
  // This is a compact field/linked-feedback frame, not a full-page or keyboard capture.
  await page.screenshot({
    path,
    clip: {
      x: box!.x,
      y: Math.max(0, box!.y),
      width: box!.width,
      height: Math.min(box!.height, page.viewportSize()!.height - Math.max(0, box!.y)),
    },
  });
}
async function holdSchema(page: Page) {
  const manifest = await productionManifest();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/' + manifest['src/lib/contract-review-signature-form-schemas.ts'].file,
    async (route) => {
      await held;
      await route.continue();
    }
  );
  return release;
}
for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const word = (key: string) => contractText(key, locale);
  const authoring = (key: string) => tContractAuthoring(key, locale);
  const number = new Intl.NumberFormat(locale);
  const characterUsage = (length: number, limit: number) =>
    `${number.format(length)} / ${number.format(limit)}`;
  const dialog = (page: Page) => page.getByRole('dialog');
  const reviewValue = (page: Page) =>
    dialog(page).getByRole('region', { name: authoring('contractValue') });
  const reviewTerms = (page: Page) =>
    dialog(page).getByRole('region', { name: authoring('termsSection') });
  const exactAmount = locale === 'fa' ? '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳' : '9,007,199,254,740,993';
  const exactToman = formatToman(9007199254740993n, locale);
  const draftForm = (page: Page) => page.getByTestId('contract-draft-form');
  const contextForm = (page: Page) => page.getByTestId('contract-context-form');
  const terms = (page: Page) => page.getByRole('region', { name: word('terms'), exact: true });
  const rowName = (n: number) =>
    `${word('electricity')} · ${word('version')} ${n.toLocaleString(locale)}`;
  const draftField = (page: Page, key: string) =>
    draftForm(page).getByLabel(key === 'creationReasonLabel' ? authoring(key) : word(key), {
      exact: true,
    });
  const draftSubmit = (page: Page) => draftForm(page).locator('button[type=submit]');
  const retry = (page: Page) => page.getByTestId('contract-draft-retry');
  const contextRetry = (page: Page) => page.getByTestId('contract-context-retry');
  async function confirm(page: Page) {
    await expect(dialog(page)).toBeVisible();
    const password = dialog(page).locator('input[type=password]');
    if (await password.count()) await password.fill('Authoring-password');
    await dialog(page).locator('button[type=submit]').click();
  }
  async function cancel(page: Page) {
    await dialog(page)
      .getByRole('button', { name: t('team.cancel', locale), exact: true })
      .click();
  }
  async function refresh(page: Page) {
    await terms(page)
      .getByRole('button', { name: word('refresh'), exact: true })
      .first()
      .click();
  }
  async function lockedWorkspace(page: Page, reads: string[]) {
    const count = reads.length;
    const path = page.url();
    const back = page.getByRole('link', {
      name:
        path.endsWith('/new') && !path.includes('/amendments/')
          ? word('backToContracts')
          : path.includes('/amendments/') ||
              path.endsWith('/edit') ||
              path.endsWith('/service-dates')
            ? word('backToContract')
            : word('backToContracts'),
      exact: true,
      includeHidden: true,
    });
    await back.dispatchEvent('click');
    await expect(page).toHaveURL(path);
    expect(reads).toHaveLength(count);
  }
  async function outcomeCapture(page: Page, text: string, path: string) {
    const item = terms(page).getByRole('definition').filter({ hasText: text }).first();
    await expect(item).toBeVisible();
    await item.scrollIntoViewIfNeeded();
    await item.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 130));
    await item.screenshot({ path });
  }

  test(`keeps an older linked order when the draft review closes (${locale})`, async ({ page }) => {
    const fixture = await setupContractAuthoring(page, locale, false);
    const productTitle = { en: 'Green electricity', fa: 'برق سبز' };
    const orderRow = {
      serviceType: 'electricity',
      createdAt: '2026-09-21T09:00:45.678Z',
      productTitle,
    };
    const firstPage = Array.from({ length: 50 }, (_, index) => ({
      ...orderRow,
      id: `be000000-0000-4000-8000-${String(1050 - index).padStart(12, '0')}`,
    }));
    const cursor = firstPage.at(-1)!.id;
    const orderOptions = '**/api/admin/contracts/authoring-options?*';
    await page.route(orderOptions, (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (!params.has('profileId')) return route.fallback();
      expect(params.get('profileId')).toBe(profileId);
      expect(params.get('serviceType')).toBe('electricity');
      return route.fulfill({
        json:
          params.get('before') === cursor
            ? { orders: [{ ...orderRow, id: linkedOrderId }], nextBefore: null }
            : { orders: firstPage, nextBefore: cursor },
      });
    });
    await page.goto('/admin/contracts/new');
    await draftField(page, 'draftProfile').click();
    await page.getByRole('option', { name: 'Authoring buyer', exact: true }).click();
    const older = draftForm(page).getByRole('button', {
      name: authoring('moreOrders'),
      exact: true,
    });
    await older.click();
    const select = draftField(page, 'draftOrder');
    await select.click();
    await select.fill('no matching product');
    await expect(page.getByText(authoring('orderNoMatches'), { exact: true })).toBeVisible();
    const reference = linkedOrderId.slice(-8);
    await select.fill(
      locale === 'fa'
        ? reference.replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]!)
        : reference
    );
    const match = page.getByRole('option', { name: productTitle[locale], exact: true });
    await expect(match).toHaveCount(1);
    await expect(match).toHaveAccessibleDescription(new RegExp(reference));
    await select.press('Enter');
    await expect(select).toHaveValue(productTitle[locale]);
    await expect(select).toHaveAccessibleDescription(new RegExp(reference));
    await draftField(page, 'titleField').fill('Supply contract');
    await draftField(page, 'draftTerms').fill('Supply terms');
    await draftField(page, 'creationReasonLabel').fill('Create the draft');
    await draftSubmit(page).click();
    const refreshed = page.waitForResponse(
      (response) => new URL(response.url()).searchParams.get('before') === cursor
    );
    await cancel(page);
    await refreshed;
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue(productTitle[locale]);
    await expect(select).toHaveAccessibleDescription(new RegExp(reference));
    await select.click();
    await expect(page.getByRole('option')).toHaveCount(52);
    await select.press('Escape');
    await draftSubmit(page).click();
    await confirm(page);
    await expect.poll(() => fixture.state.writes.length).toBe(1);
    expect(fixture.state.writes[0]!.body.orderId).toBe(linkedOrderId);
  });

  test(`draft create and imported revision preserve scope and exact commands (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const fixture = await setupContractAuthoring(page, locale, false);
    const { state, persist, error } = fixture;
    const release = await holdSchema(page);
    state.holdChoices = true;
    await page.goto('/admin/contracts');
    await page.getByRole('link', { name: word('draftCreate'), exact: true }).click();
    await expect.poll(() => !!state.heldChoices).toBe(true);
    const oldChoices = state.heldChoices!;
    state.holdChoices = false;
    const profile = draftField(page, 'draftProfile');
    await profile.fill('Other');
    const other = page.getByRole('option', { name: 'Other authorized buyer', exact: true });
    await expect(other).toBeVisible();
    await expect(profile).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(1);
    await error(oldChoices, 403, ErrorCodes.AUTHZ_FORBIDDEN.code);
    await expect(other).toBeVisible();
    await profile.fill('Authoring buyer');
    const authoringBuyer = page.getByRole('option', { name: 'Authoring buyer', exact: true });
    await expect(authoringBuyer).toBeVisible();
    await profile.press('ArrowDown');
    await expect(profile).toHaveAttribute(
      'aria-activedescendant',
      (await authoringBuyer.getAttribute('id'))!
    );
    await profile.press('Enter');
    for (const key of [
      'draftProfile',
      'serviceType',
      'titleField',
      'draftTerms',
      'creationReasonLabel',
    ])
      await expect(draftField(page, key)).toHaveAttribute('aria-required', 'true');
    await expect(draftField(page, 'draftOrder')).not.toHaveAttribute('aria-required', 'true');
    await draftField(page, 'draftOrder').click();
    await page.getByRole('option', { name: word('electricity'), exact: true }).click();
    await profile.fill('Other');
    await expect(other).toBeVisible();
    await profile.press('Escape');
    await expect(profile).toHaveValue('Authoring buyer');
    await expect(draftField(page, 'draftOrder')).toHaveValue(word('electricity'));
    const directory = Array.from({ length: 51 }, (_, index) => ({
      id: `87000000-0000-4000-8000-${String(950 - index).padStart(12, '0')}`,
      title: `Directory buyer ${index + 1}`,
      profileType: 'INDIVIDUAL',
    }));
    const cursor = directory[49]!.id;
    const pages: (string | null)[] = [];
    await page.route('**/api/admin/contracts/authoring-options?*', (route) => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('search') !== 'Directory') return route.fallback();
      const before = params.get('before');
      pages.push(before);
      return route.fulfill({
        json: {
          profiles: before === cursor ? directory.slice(50) : directory.slice(0, 50),
          nextBefore: before === cursor ? null : cursor,
        },
      });
    });
    await profile.fill('Directory');
    const moreProfiles = page.getByRole('button', { name: authoring('moreProfiles'), exact: true });
    await expect(moreProfiles).toBeVisible();
    await moreProfiles.focus();
    await moreProfiles.press('Enter');
    await expect.poll(() => pages).toEqual([null, cursor]);
    await profile.click();
    await expect(profile).toHaveValue('Directory');
    await expect(
      page.getByRole('option', { name: 'Directory buyer 51', exact: true })
    ).toBeVisible();
    await profile.press('Escape');
    await expect(profile).toHaveValue('Authoring buyer');
    await expect(draftField(page, 'draftOrder')).toHaveValue(word('electricity'));
    await draftField(page, 'serviceType').selectOption('savings');
    await expect(draftField(page, 'draftOrder')).toHaveValue(word('draftNoOrder'));
    await draftField(page, 'serviceType').selectOption('electricity');
    await draftField(page, 'draftOrder').click();
    await page.getByRole('option', { name: word('electricity'), exact: true }).click();
    await draftField(page, 'titleField').fill('  New staff contract  ');
    const newTerms = 'New staff terms\n\nMeter readings are recorded monthly.';
    const draftTerms = draftField(page, 'draftTerms');
    const usage = draftForm(page).getByTestId('contract-content-size');
    const contentUsage = (text: string, amount?: string) => {
      const bytes = Buffer.byteLength(
        JSON.stringify({
          title: 'New staff contract',
          text,
          ...(amount && { commercialValue: { kind: 'fixed', amountIrr: amount } }),
        }),
        'utf8'
      );
      return authoring('contentUsage')
        .replace('{used}', number.format(bytes))
        .replace('{limit}', number.format(65536));
    };
    await draftTerms.fill(`  ${newTerms}\n  `);
    await expect(draftTerms).toHaveAccessibleDescription(
      `${authoring('termsHelp')} ${contentUsage(newTerms)}`
    );
    await draftField(page, 'statedContractValue').selectOption('fixed');
    await expect(draftField(page, 'fixedContractAmount')).toHaveAttribute('aria-required', 'true');
    const amount = draftField(page, 'fixedContractAmount');
    await amount.fill(locale === 'fa' ? '۲۵۰٫۵' : '250.5');
    await expect(amount).toHaveAttribute('aria-invalid', 'true');
    await expect(amount.locator('..').getByRole('alert')).toHaveText(authoring('amountInvalid'));
    await draftField(page, 'fixedContractAmount').fill(exactAmount);
    await expect(amount).not.toHaveAttribute('aria-invalid', 'true');
    await expect(amount).toHaveAccessibleDescription(new RegExp(exactAmount));
    await expect(amount).toHaveAccessibleDescription(new RegExp(exactToman));
    await draftField(page, 'statedContractValue').selectOption('variable');
    await expect(draftField(page, 'fixedContractAmount')).toHaveCount(0);
    await expect(draftField(page, 'variableContractDescription')).toHaveAttribute(
      'aria-required',
      'true'
    );
    await draftField(page, 'variableContractDescription').fill('  Hidden variable draft  ');
    await expect(draftField(page, 'variableContractDescription')).toHaveAccessibleDescription(
      `${authoring('descriptionHelp')} ${authoring('variableExample')} ${characterUsage('Hidden variable draft'.length, 500)}`
    );
    await draftField(page, 'statedContractValue').selectOption('fixed');
    await expect(draftField(page, 'fixedContractAmount')).toHaveValue(exactAmount);
    const reason = draftField(page, 'creationReasonLabel');
    await expect(reason).toHaveAccessibleDescription(
      `${authoring('creationReasonHelp')} ${characterUsage(0, 1000)}`
    );
    await reason.fill('x'.repeat(1001));
    await draftField(page, 'titleField').focus();
    await draftForm(page).dispatchEvent('submit');
    await expect(draftSubmit(page)).toBeDisabled();
    await draftForm(page).dispatchEvent('submit');
    expect(state.writes).toEqual([]);
    release();
    await focusedError(reason);
    await expect(draftField(page, 'titleField')).toHaveValue('  New staff contract  ');
    await inspect(page, draftForm(page), '[data-testid="contract-draft-form"]', draftSubmit(page));
    await fieldCapture(page, reason, info.outputPath(`draft-field-${locale}.png`));
    await reason.fill('  Create the staff contract  ');
    const oversizedTerms = 'ک'.repeat(32768);
    await draftTerms.fill(oversizedTerms);
    await expect(usage).toHaveText(contentUsage(oversizedTerms, '9007199254740993'));
    await expect(usage).toHaveClass(/text-destructive/);
    await draftSubmit(page).click();
    await focusedError(draftTerms);
    await expect(draftTerms).toHaveValue(oversizedTerms);
    await expect(dialog(page)).toHaveCount(0);
    expect(state.writes).toEqual([]);
    await draftTerms.fill(`  ${newTerms}\n  `);
    state.writeMode = 'owned';
    await draftSubmit(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    await focusedError(reason);
    await expect(reason).toHaveValue('  Create the staff contract  ');
    await expect(draftForm(page)).not.toContainText('PRIVATE_AUTHORING_SERVER_TEXT');
    await draftField(page, 'statedContractValue').selectOption('variable');
    await expect(draftField(page, 'variableContractDescription')).toHaveValue(
      '  Hidden variable draft  '
    );
    await draftField(page, 'statedContractValue').selectOption('fixed');
    state.writeMode = 'mixed';
    await draftSubmit(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(draftForm(page).locator('..').getByRole('alert')).toContainText(word('error'));
    await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
    await expect(reason).toHaveValue('  Create the staff contract  ');
    await expect(draftField(page, 'titleField')).toHaveValue('  New staff contract  ');
    await expect(draftForm(page).locator('..')).not.toContainText('PRIVATE_AUTHORING_SERVER_TEXT');
    state.writeMode = 'held';
    await draftSubmit(page).click();
    await expect(reviewValue(page)).toContainText(exactAmount);
    await expect(reviewValue(page)).toContainText(exactToman);
    await expect(reviewValue(page).getByRole('term')).toHaveText(
      authoring('proposedContractValue')
    );
    const createReview = reviewTerms(page);
    await expect(createReview.getByText('New staff contract', { exact: true })).toBeVisible();
    await expect(
      createReview.getByText('Create the staff contract', { exact: true })
    ).toBeVisible();
    const disclosure = createReview.locator('summary');
    const writesBeforePreview = state.writes.length;
    await disclosure.press('Enter');
    await expect(createReview.locator('details')).toHaveAttribute('open', '');
    await expect(createReview.getByText(authoring('savedTerms'), { exact: true })).toHaveCount(0);
    expect(await createReview.locator('details dd').textContent()).toBe(newTerms);
    expect(state.writes).toHaveLength(writesBeforePreview);
    await confirm(page);
    await dialog(page).locator('form').dispatchEvent('submit');
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const captured = state.writes.at(-1)!;
    const capturedIndex = state.writes.length - 1;
    expect(captured.body).toEqual({
      profileId,
      serviceType: 'electricity',
      orderId: linkedOrderId,
      content: {
        title: 'New staff contract',
        text: newTerms,
        commercialValue: { kind: 'fixed', amountIrr: '9007199254740993' },
      },
      changeDescription: 'Create the staff contract',
      idempotencyKey: expect.stringMatching(keyPattern),
    });
    const receipt = persist(captured);
    expect(receipt.id).toBe(createdContractId);
    expect(receipt.currentVersion.id).toMatch(uuidPattern);
    expect(receipt).not.toHaveProperty('activationContext');
    expect(receipt).not.toHaveProperty('expectedReviewHash');
    const count = state.writes.length;
    await state.heldWrite!.abort('failed');
    await expect(retry(page)).toBeEnabled();
    await expect(reason).toBeDisabled();
    await lockedWorkspace(page, state.reads);
    await expect(page.locator('#contracts-number')).toHaveCount(0);
    await draftForm(page).dispatchEvent('submit');
    expect(state.writes).toHaveLength(count);
    state.heldWrite = undefined;
    await retry(page).click();
    await expect(reviewValue(page)).toContainText(exactAmount);
    await reviewTerms(page).locator('summary').click();
    expect(await reviewTerms(page).locator('details dd').textContent()).toBe(newTerms);
    await confirm(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const foreign = structuredClone(receipt);
    foreign.profileId = otherProfileId;
    await state.heldWrite!.fulfill({ status: 201, json: jsonbOrder(foreign) });
    await expect(retry(page)).toBeEnabled();
    await expect(reason).toBeDisabled();
    state.writeMode = 'rejected';
    await retry(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(draftForm(page).locator('..').getByRole('alert')).toHaveText(
      tContractAuthoring('uncertain', locale)
    );
    await expect(reason).toBeDisabled();
    await expect(draftForm(page).locator('..')).not.toContainText('PRIVATE_AUTHORING_SERVER_TEXT');
    await lockedWorkspace(page, state.reads);
    await retry(page).click();
    await expect(dialog(page)).toBeVisible();
    await cancel(page);
    await expect(retry(page)).toBeEnabled();
    state.writeMode = 'success';
    await retry(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    await expect(terms(page)).toContainText('New staff terms');
    const backToList = page.getByRole('link', { name: word('backToContracts'), exact: true });
    if (info.project.use.hasTouch) {
      const success = page.locator('[data-sonner-toast][data-type="success"]').last();
      await expect(success).toBeVisible();
      await expect
        .poll(async () => {
          const [notice, link] = await Promise.all([
            success.boundingBox(),
            backToList.boundingBox(),
          ]);
          return !!notice && !!link && notice.y >= link.y + link.height;
        })
        .toBe(true);
    }
    expect(state.effects).toBe(1);
    for (const command of state.writes.slice(capturedIndex)) expect(command.raw).toBe(captured.raw);
    expect(state.writes.every((command) => command.csrf === 'contract-authoring-rotated')).toBe(
      true
    );
    expect(state.verifications.every((value) => value.password === 'Authoring-password')).toBe(
      true
    );
    expect(state.verifications.length).toBeGreaterThan(0);
    await backToList.click();
    await page.getByRole('link', { name: rowName(2), exact: true }).click();
    await terms(page)
      .getByRole('link', { name: word('draftEdit'), exact: true })
      .click();
    await expect(draftField(page, 'draftTerms')).toHaveValue(originalContent.text);
    for (const key of ['titleField', 'draftTerms'])
      await expect(draftField(page, key)).not.toHaveAttribute('aria-required', 'true');
    await expect(draftField(page, 'contextReason')).toHaveAttribute('aria-required', 'true');
    await draftField(page, 'draftTerms').fill('  Revised imported delivery terms  ');
    await draftField(page, 'fixedContractAmount').fill(exactAmount);
    await draftField(page, 'contextReason').fill('  Correct the imported delivery  ');
    await expect(draftField(page, 'contextReason')).toHaveAccessibleDescription(
      `${authoring('reasonHelp')} ${authoring('reasonExample')} ${characterUsage('Correct the imported delivery'.length, 1000)}`
    );
    await draftSubmit(page).click();
    await expect(reviewValue(page).getByRole('term')).toHaveText(
      authoring('proposedContractValue')
    );
    await expect(reviewValue(page)).toContainText(exactAmount);
    await reviewTerms(page).locator('summary').click();
    expect(await reviewTerms(page).locator('details dd').allTextContents()).toEqual([
      originalContent.text,
      'Revised imported delivery terms',
    ]);
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    const revised = state.writes.at(-1)!;
    expect(revised.family).toBe('revise');
    expect(revised.body).toEqual({
      expectedVersionId: draftVersionId,
      content: { ...originalContent, text: 'Revised imported delivery terms' },
      changeDescription: 'Correct the imported delivery',
      idempotencyKey: expect.stringMatching(keyPattern),
    });
    expect(fixture.versions.get(draftVersionId)!.content).toEqual(originalContent);
    await expect(terms(page)).toContainText(word('AwaitingStaffReview'));
    await expect(terms(page)).toContainText('Revised imported delivery terms');
    await outcomeCapture(
      page,
      'Revised imported delivery terms',
      info.outputPath(`draft-outcome-${locale}.png`)
    );
    const refreshControl = terms(page)
      .getByRole('button', { name: word('refresh'), exact: true })
      .first();
    const resultToast = page.locator('[data-sonner-toast][data-type="success"][data-front="true"]');
    await expect(resultToast).toBeVisible();
    await expect
      .poll(async () => {
        const [notice, button] = await Promise.all([
          resultToast.boundingBox(),
          refreshControl.boundingBox(),
        ]);
        return !!notice && !!button && notice.y >= button.y + button.height;
      })
      .toBe(true);
    // A current authorized-read denial withdraws the selected private source, without echoing server text.
    state.denied = true;
    await refresh(page);
    await expect(terms(page).getByRole('alert')).toContainText(word('error'));
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'Revised imported delivery terms'
    );
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'PRIVATE_AUTHORING_SERVER_TEXT'
    );
  });

  test(`context versions and base amendments keep original instants and immutable retries (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const fixture = await setupContractAuthoring(page, locale, true);
    const { state, persist, error } = fixture;
    const release = await holdSchema(page);
    const alternativeInvoice = '87000000-0000-4000-8000-000000000017';
    await page.route(
      `**/api/admin/contracts/${draftContractId}/activation/invoice-options?*`,
      (route) => {
        const versionId = new URL(route.request().url()).searchParams.get('versionId');
        expect(fixture.versions.has(versionId ?? '')).toBe(true);
        return route.fulfill({
          json: {
            contractId: draftContractId,
            versionId,
            profileId,
            invoices: [
              { id: alternativeInvoice, createdAt: '2026-09-14T10:00:00Z' },
              { id: invoiceId, createdAt: '2026-09-01T10:00:00Z' },
            ],
            nextBefore: null,
          },
        });
      }
    );
    await page.goto('/admin/contracts');
    await page.getByRole('link', { name: rowName(2), exact: true }).click();
    await terms(page)
      .getByRole('link', { name: word('editContext'), exact: true })
      .click();
    await expect(page).toHaveURL(/\/service-dates$/);
    const start = await manualRecordDateTime(page, 'contract-context-start'),
      end = await manualRecordDateTime(page, 'contract-context-end'),
      invoice = page.locator('#contract-context-invoice'),
      reason = page.locator('#contract-context-reason');
    const contextSubmit = contextForm(page).locator('button[type=submit]');
    await expect(reason).toHaveAccessibleName(word('contextReason'));
    await expect(reason).toHaveAttribute('aria-required', 'true');
    for (const optional of [start, end, invoice])
      await expect(optional).not.toHaveAttribute('aria-required', 'true');
    await expectManualRecordDateTime(page, 'contract-context-start', '2030-01-02T11:30');
    await expectManualRecordDateTime(page, 'contract-context-end', '2030-01-03T11:30');
    await expect(invoice).toHaveAccessibleName(tContractAuthoring('initialInvoice', locale));
    await invoice.click();
    const alternative = page.getByRole('option', { name: /000000000017/ });
    await expect(alternative).toBeVisible();
    await invoice.fill(locale === 'fa' ? '۲۰۲۶-۰۹-۱۴' : '2026-09-14');
    await expect(page.getByRole('option', { name: /000000000008/ })).toHaveCount(0);
    await alternative.click();
    await expect(invoice).toHaveValue(/000000000017/);
    expect(state.writes).toEqual([]);
    await contextForm(page)
      .getByRole('button', { name: tContractAuthoring('invoiceEnterId', locale) })
      .click();
    await expect(invoice).toHaveValue(alternativeInvoice);
    await invoice.fill('invalid-invoice');
    await reason.fill('  Keep the original seconds  ');
    await expect(reason).toHaveAccessibleDescription(
      `${authoring('reasonHelp')} ${authoring('reasonExample')} ${characterUsage('Keep the original seconds'.length, 1000)}`
    );
    await end.focus();
    await contextForm(page).dispatchEvent('submit');
    await expect(contextSubmit).toBeDisabled();
    await contextForm(page).dispatchEvent('submit');
    expect(state.writes).toEqual([]);
    release();
    await focusedError(invoice);
    await expect(reason).toHaveValue('  Keep the original seconds  ');
    await inspect(page, contextForm(page), '[data-testid="contract-context-form"]', contextSubmit);
    await fieldCapture(page, invoice, info.outputPath(`context-field-${locale}.png`));
    await invoice.fill('');
    state.writeMode = 'held';
    state.needsStepUp = true;
    await contextSubmit.click();
    await expect(dialog(page).getByRole('heading', { name: word('saveContext') })).toBeFocused();
    await expect(dialog(page).getByText(invoiceId, { exact: true })).toBeVisible();
    await expect(
      dialog(page).getByText(authoring('noLinkedInvoice'), { exact: true })
    ).toBeVisible();
    await expect(dialog(page).getByText(authoring('contextSaved'), { exact: true })).toHaveCount(1);
    await expect(dialog(page).getByText(authoring('contextProposed'), { exact: true })).toHaveCount(
      1
    );
    await confirm(page);
    await expect(dialog(page).locator('input[type=password]')).toBeVisible();
    await confirm(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    await error(state.heldWrite!, 400, ErrorCodes.VALIDATION_INPUT_INVALID.code, [
      'initialInvoiceId',
    ]);
    await expect(dialog(page)).toHaveCount(0);
    await focusedError(invoice);
    await expectManualRecordDateTime(page, 'contract-context-start', '2030-01-02T11:30');
    await expectManualRecordDateTime(page, 'contract-context-end', '2030-01-03T11:30');
    await expect(reason).toHaveValue('  Keep the original seconds  ');
    await invoice.fill(invoiceId.toUpperCase());
    await page.locator('button[aria-controls="date-time-entry-contract-context-end"]').click();
    await selectRecordDateTime(page, 'contract-context-end', '2030-01-04T11:30', locale);
    await manualRecordDateTime(page, 'contract-context-end');
    state.heldWrite = undefined;
    await contextSubmit.click();
    const reviewDates = await page.evaluate((locale) => {
      const formatter = new Intl.DateTimeFormat(locale, {
        timeZone: 'Asia/Tehran',
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      return ['2030-01-03T08:00:00Z', '2030-01-04T08:00:00Z'].map((date) =>
        formatter.format(new Date(date))
      );
    }, locale);
    for (const date of reviewDates)
      await expect(dialog(page).getByText(date, { exact: true })).toBeVisible();
    await expect(dialog(page).getByText(invoiceId, { exact: true })).toHaveCount(1);
    await expect(dialog(page).getByText(authoring('contextSaved'), { exact: true })).toHaveCount(1);
    await confirm(page);
    await dialog(page).locator('form').dispatchEvent('submit');
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const captured = state.writes.at(-1)!;
    const capturedIndex = state.writes.length - 1;
    expect(captured.body).toEqual({
      expectedVersionId: draftVersionId,
      content: originalContent,
      activationContext: {
        initialInvoiceId: invoiceId,
        serviceStartsAt: '2030-01-02T08:00:45.678Z',
        serviceEndsAt: '2030-01-04T08:00:00.000Z',
      },
      changeDescription: 'Keep the original seconds',
      idempotencyKey: expect.stringMatching(keyPattern),
    });
    const receipt = persist(captured);
    expect(receipt.currentVersion.content).toEqual(originalContent);
    expect(receipt.currentVersion).not.toHaveProperty('activationContext');
    await state.heldWrite!.abort('failed');
    await expect(contextRetry(page)).toBeEnabled();
    await expect(start).toBeDisabled();
    const reads = state.reads.length;
    state.timezone = 'UTC';
    const preference = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/user/settings/timezone') &&
        response.request().method() === 'GET'
    );
    await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
    expect(await (await preference).json()).toEqual({ timezone: 'UTC' });
    // Captured wall-clock fields remain explicitly labelled with their original zone until confirmed.
    await expect(contextForm(page)).toContainText('Asia/Tehran');
    await expectManualRecordDateTime(page, 'contract-context-start', '2030-01-02T11:30');
    await expectManualRecordDateTime(page, 'contract-context-end', '2030-01-04T11:30');
    await expect(contextRetry(page)).toBeEnabled();
    await lockedWorkspace(page, state.reads);
    expect(state.reads).toHaveLength(reads);
    state.heldWrite = undefined;
    await contextRetry(page).click();
    await confirm(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const malformed = structuredClone(receipt);
    malformed.currentVersion.content.imported = { private: 'PRIVATE_FOREIGN_RECEIPT' };
    await state.heldWrite!.fulfill({ status: 200, json: malformed });
    await expect(contextRetry(page)).toBeEnabled();
    await expect(start).toBeDisabled();
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'PRIVATE_FOREIGN_RECEIPT'
    );
    state.writeMode = 'success';
    await contextRetry(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    expect(state.effects).toBe(1);
    for (const command of state.writes.slice(capturedIndex)) expect(command.raw).toBe(captured.raw);
    await terms(page)
      .getByRole('link', { name: word('editContext'), exact: true })
      .click();
    await expect(contextForm(page)).toContainText('UTC');
    await manualRecordDateTime(page, 'contract-context-start');
    await manualRecordDateTime(page, 'contract-context-end');
    await expectManualRecordDateTime(page, 'contract-context-start', '2030-01-02T08:00');
    await expectManualRecordDateTime(page, 'contract-context-end', '2030-01-04T08:00');
    await page.getByRole('link', { name: word('backToContract'), exact: true }).click();
    await expect(page).not.toHaveURL(/\/service-dates$/);
    const baseVersion = state.currentVersionId;
    expect(baseVersion).not.toBe(draftVersionId);
    fixture.acceptCurrent();
    await refresh(page);
    await expect(terms(page)).toContainText(word('Accepted'));
    await expect(
      terms(page).getByRole('link', { name: word('amendmentCreate'), exact: true })
    ).toBeEnabled();
    await terms(page)
      .getByRole('link', { name: word('amendmentCreate'), exact: true })
      .click();
    const revisedAmount = new Intl.NumberFormat(locale).format(9007199254740994n);
    const writesBeforeReview = state.writes.length;
    await draftField(page, 'fixedContractAmount').fill(revisedAmount);
    await draftField(page, 'contextReason').fill('Review a corrected fixed value');
    await draftSubmit(page).click();
    await expect(reviewValue(page).getByRole('definition').first()).toContainText(exactAmount);
    await expect(reviewValue(page).getByRole('definition').last()).toContainText(revisedAmount);
    await cancel(page);
    await expect(draftField(page, 'fixedContractAmount')).toHaveValue(revisedAmount);
    expect(state.writes).toHaveLength(writesBeforeReview);
    await draftField(page, 'statedContractValue').selectOption('variable');
    await draftField(page, 'variableContractDescription').fill('  Indexed delivery value  ');
    await draftField(page, 'contextReason').fill('  Propose indexed delivery  ');
    state.writeMode = 'held';
    state.heldWrite = undefined;
    await draftSubmit(page).click();
    await expect(reviewValue(page).getByRole('term')).toHaveText([
      authoring('savedContractValue'),
      authoring('proposedContractValue'),
    ]);
    await expect(reviewValue(page)).toContainText(exactAmount);
    await expect(reviewValue(page)).toContainText('Indexed delivery value');
    await confirm(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const amendmentCommand = state.writes.at(-1)!;
    expect(amendmentCommand.body).toEqual({
      expectedVersionId: baseVersion,
      content: {
        ...originalContent,
        commercialValue: { kind: 'variable', description: 'Indexed delivery value' },
      },
      changeDescription: 'Propose indexed delivery',
      idempotencyKey: expect.stringMatching(keyPattern),
    });
    const amendment = persist(amendmentCommand);
    expect(amendment.id).toBe(draftContractId);
    expect(amendment.currentVersionId).toBe(baseVersion);
    expect(amendment.currentVersion.content).toEqual(originalContent);
    expect(amendment.pendingAmendment).toEqual({
      versionId: amendmentVersionId,
      baseVersionId: baseVersion,
      state: 'Draft',
      proposedBy: state.actor,
      createdAt: expect.any(String),
      publishedAt: null,
    });
    const wrongBase = structuredClone(amendment);
    wrongBase.pendingAmendment!.baseVersionId = draftVersionId;
    await state.heldWrite!.fulfill({ status: 201, json: jsonbOrder(wrongBase) });
    await expect(retry(page)).toBeEnabled();
    await expect(draftField(page, 'variableContractDescription')).toBeDisabled();
    await lockedWorkspace(page, state.reads);
    state.writeMode = 'success';
    await retry(page).click();
    await confirm(page);
    await expect(dialog(page)).toHaveCount(0);
    expect(state.effects).toBe(2);
    for (const command of state.writes.filter((command) => command.family === 'amendment'))
      expect(command.raw).toBe(amendmentCommand.raw);
    expect(
      state.writes.slice(1).every((command) => command.csrf === 'contract-authoring-rotated')
    ).toBe(true);
    expect(state.verifications).toEqual([
      { password: 'Authoring-password' },
      { password: 'Authoring-password' },
      { password: 'Authoring-password' },
    ]);
    await expect(terms(page)).toContainText(word('amendmentDraftNotice'));
    await expect(terms(page)).toContainText(originalContent.text);
    await expect(terms(page)).not.toContainText('PRIVATE_AUTHORING_SERVER_TEXT');
    await outcomeCapture(
      page,
      originalContent.text.trim(),
      info.outputPath(`context-amendment-outcome-${locale}.png`)
    );
  });
}
