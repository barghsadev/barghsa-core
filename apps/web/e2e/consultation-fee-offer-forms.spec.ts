import { productionManifest } from './production-manifest';
import { approveRiskConfirmation } from './confirmation-fixture';
import { setFixedCalendarTime } from './fixed-calendar-time';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import type { ConsultationPaidFeeReview } from '@barghsa/shared/finance';
import { ErrorCodes } from '@barghsa/shared/errors';
import { t } from '@barghsa/i18n/app';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { tStaffConsultation } from '@barghsa/i18n/consultation-staff';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tConsultationFee } from '@barghsa/i18n/consultation-fee';
import { test, expect } from './coverage-fixture';
import {
  expectManualRecordDateTime,
  fillManualRecordDateTime,
  manualRecordDateTime,
} from './record-date-time-fixture';
import {
  setupConsultationFeeOffers,
  informationRequest,
  unpaidRequest,
  paidRequest,
  originalDeadline,
  originalInvoice,
  type FeeTerms,
  type PaidTerms,
} from './consultation-fee-offer-form-fixture';

const commandKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const generatedId = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const activateLink = (link: Locator) =>
  test.info().project.use.hasTouch ? link.tap() : link.click();
async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-description.*-message/);
}
async function inspect(page: Page, region: Locator, selector: string, button: Locator) {
  const focused = await page.evaluate(() => document.activeElement?.id);
  await button.hover();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focused);
  expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await region.locator('input,textarea,select,button').all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function fieldCapture(field: Locator, path: string) {
  const region = field.locator('..');
  await region.scrollIntoViewIfNeeded();
  await region.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 200));
  await region.screenshot({ path });
}
async function outcomeCapture(page: Page, region: Locator, path: string) {
  const total = region.locator(':scope > dl').last();
  const notice = region.locator(':scope > div').last();
  await notice.scrollIntoViewIfNeeded();
  const a = await total.boundingBox(),
    b = await notice.boundingBox();
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();
  await page.screenshot({
    path,
    clip: { x: b!.x, y: a!.y, width: b!.width, height: b!.y + b!.height - a!.y },
  });
}
async function holdSchema(page: Page) {
  const manifest = await productionManifest();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/' + manifest['src/lib/consultation-fee-form-schemas.ts'].file,
    async (route) => {
      await held;
      await route.continue();
    }
  );
  return release;
}
async function chooseExternally(page: Page, id: string) {
  await page.evaluate((id) => {
    const url = new URL(location.href);
    url.pathname = '/admin/consultations/' + id + '/fee';
    url.searchParams.delete('requestId');
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, id);
}
for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const copy = (key: string) => tStaffConsultation(key, locale);
  const formCopy = (key: string) => tConsultationFee(key, locale);
  const form = (page: Page) => page.getByTestId('consultation-fee-form');
  const fee = (page: Page) => page.locator('#consultation-fee');
  const deadline = (page: Page) => page.locator('#consultation-valid-until');
  const reason = (page: Page) => page.locator('#consultation-offer-reason');
  const staffReason = (page: Page) => page.locator('#consultation-reason');
  const backToRequest = (page: Page) =>
    page.getByRole('link', { name: copy('backToFeeRequest'), exact: true });
  async function openFee(page: Page) {
    const path = new URL(page.url()).pathname.replace(/\/$/, '') + '/fee';
    await activateLink(page.locator(`a[href="${path}"], a[href^="${path}?"]`));
    await expect(page).toHaveURL(new RegExp(path + '([?].*)?$'));
    await expect(form(page)).toBeVisible();
    await manualRecordDateTime(page, 'consultation-valid-until');
  }
  const openRejection = (page: Page) => activateLink(page.locator('a[href*="/decisions/reject"]'));
  async function fillStaffReason(page: Page, draft: string) {
    await openRejection(page);
    await staffReason(page).fill(draft);
    await backToRequest(page).click();
  }
  async function checkStaffReason(page: Page, draft: string, reopen = true) {
    await backToRequest(page).click();
    await openRejection(page);
    await expect(staffReason(page)).toHaveValue(draft);
    await backToRequest(page).click();
    if (reopen) await openFee(page);
  }
  const submit = (page: Page) => form(page).locator('button[type=submit]');
  const retry = (page: Page) => page.getByTestId('consultation-fee-retry');
  const dialog = (page: Page) => page.getByRole('dialog');
  const headline = (page: Page) =>
    dialog(page).getByTestId('consultation-fee-review-summary').locator('dl').first();
  const confirm = (page: Page) => dialog(page).locator('button[type=submit]');
  const cancel = (page: Page) =>
    dialog(page).getByRole('button', { name: t('team.cancel', locale), exact: true });
  const refresh = (page: Page) =>
    page.getByRole('button', { name: copy('refresh'), exact: true }).first();
  async function password(page: Page) {
    const field = dialog(page).getByLabel(t('team.password', locale), { exact: true });
    await expect(field).toBeVisible();
    await field.fill('Consultation-fee-proof-42!');
    await confirm(page).click();
  }
  for (const [mode, id] of [
    ['initial', informationRequest],
    ['replacement', unpaidRequest],
    ['paid', paidRequest],
  ] as const) {
    test(`consultation ${mode} fee draft keeps edits and restores saved terms (${locale})`, async ({
      page,
    }) => {
      const { state } = await setupConsultationFeeOffers(page, locale);
      await page.setViewportSize({ width: 320, height: 760 });
      const queue = '/admin/consultations';
      const record = `${queue}/${id}`;
      const filter = '?assignment=mine';
      await page.goto(record + '/fee' + filter);
      await expect(submit(page)).toBeEnabled();
      const amount = await fee(page).inputValue();
      const scope = page.locator('#consultation-scope');
      const results = page.locator('#consultation-deliverables');
      const originalScope = mode === 'paid' ? null : await scope.inputValue();
      const originalResults = mode === 'paid' ? null : await results.inputValue();
      const reset = form(page).getByRole('button', { name: formCopy('resetDraft'), exact: true });
      const workspace = page.locator('[data-slot="consultation-workspace"]');
      const back = (key: string) => workspace.getByRole('link', { name: copy(key), exact: true });
      const offerLink = workspace.locator(`a[href^="${record}/fee"]`);
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
        exact: true,
      });
      await expect(reset).toHaveCount(0);
      if (mode === 'replacement')
        await expect(form(page)).toContainText(formCopy('replacementHelp'));
      await fee(page).fill('680000');
      if (mode !== 'paid') {
        await scope.fill('A draft scope');
        await results.fill('A draft report');
      }
      if (mode !== 'initial') await reason(page).fill('A draft fee reason');
      await fillManualRecordDateTime(page, 'consultation-valid-until', '2030-04-01T13:45');
      await back('backToFeeRequest').click();
      await expect(page).toHaveURL(record + filter);
      await expect(offerLink).toContainText(formCopy('draft'));
      await back('backToStaffRequests').click();
      const keep = leave.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      await openFee(page);
      await expect(fee(page)).toHaveValue('680000');
      await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-04-01T13:45');
      await reset.click();
      await expect(fee(page)).toHaveValue(amount);
      await expect(fee(page)).toBeFocused();
      if (originalScope !== null) await expect(scope).toHaveValue(originalScope);
      if (originalResults !== null) await expect(results).toHaveValue(originalResults);
      if (mode !== 'initial') {
        await expect(reason(page)).toHaveValue('');
        await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
      }
      await expect(reset).toHaveCount(0);
      await back('backToFeeRequest').click();
      await expect(offerLink).not.toContainText(formCopy('draft'));
      await back('backToStaffRequests').click();
      await expect(page).toHaveURL(queue + filter);
      await expect(leave).toHaveCount(0);
      expect(state.previews).toEqual([]);
      expect(state.writes).toEqual([]);
    });
  }

  test(`consultation fee deadlines guide the account-zone date and time (${locale})`, async ({
    page,
  }) => {
    await setFixedCalendarTime(page, new Date('2029-12-29T08:30:00Z'));
    const { state } = await setupConsultationFeeOffers(page, locale);
    await page.goto(`/admin/consultations/${informationRequest}/fee`);
    const editor = form(page);
    const date = deadline(page);
    await expect(date).toHaveAccessibleDescription(`${formCopy('deadlineZone')} · Asia/Tehran`);
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2029-12-29T11:59');
    await expect(date).toHaveAttribute('min', '2029-12-29');
    await fee(page).fill('680000');
    await editor.locator('#consultation-scope').fill('Inspect electricity consumption');
    await editor.locator('#consultation-deliverables').fill('Written report');
    await submit(page).click();
    await focusedError(editor.locator('#consultation-valid-until-time'));
    expect(state.previews).toEqual([]);
    expect(state.writes).toEqual([]);
  });

  test(`consultation initial and unpaid replacement retain exact saved outcomes (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, feeReview, persist, acceptAndPay } = await setupConsultationFeeOffers(
      page,
      locale
    );
    const release = await holdSchema(page);
    await page.goto(`/admin/consultations?requestId=${informationRequest}`);
    await expect(form(page)).toHaveCount(0);
    const scope = page.locator('#consultation-scope'),
      deliverables = page.locator('#consultation-deliverables');
    await fillStaffReason(page, '  Independent nonfinancial decision draft  ');
    await openFee(page);
    await fee(page).fill('0');
    await scope.fill('  Supply assessment  ');
    await deliverables.fill('  Written energy report  ');
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2030-03-01T12:17');
    await submit(page).click();
    await expect(submit(page)).toBeDisabled();
    await form(page).dispatchEvent('submit');
    expect(state.previews).toEqual([]);
    release();
    await focusedError(fee(page));
    await expect(scope).toHaveValue('  Supply assessment  ');
    await fee(page).fill('9223372036854775808');
    await submit(page).click();
    await focusedError(fee(page));
    await fee(page).fill('600,00');
    await submit(page).click();
    await focusedError(fee(page));
    await expect(form(page).getByTestId('consultation-fee-exact-amount')).toHaveCount(0);
    await fee(page).fill(locale === 'fa' ? '۶۰۰٬۰۰۰' : '600,000');
    await expect(fee(page)).toHaveValue('600000');
    await fee(page).fill('650000');
    await fee(page).evaluate((element: HTMLInputElement) => element.setSelectionRange(1, 2));
    await page.keyboard.insertText('٠');
    await expect(fee(page)).toHaveValue('600000');
    expect(await fee(page).evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(2);
    await expect(form(page).getByTestId('consultation-fee-exact-amount')).toBeVisible();
    await scope.fill('x'.repeat(4001));
    await submit(page).click();
    await focusedError(scope);
    await scope.fill('  Supply assessment  ');
    await deliverables.fill('x'.repeat(4001));
    await submit(page).click();
    await focusedError(deliverables);
    await deliverables.fill('  Written energy report  ');
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2000-01-01T12:30');
    await submit(page).click();
    await focusedError(deadline(page));
    expect(state.previews).toEqual([]);
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2030-03-01T12:17');
    state.previewMode = 'owned';
    state.ownedFields = ['fee'];
    await submit(page).click();
    await focusedError(fee(page));
    await expect(form(page)).not.toContainText('PRIVATE_FEE_SERVER_TEXT');
    await checkStaffReason(page, '  Independent nonfinancial decision draft  ');
    await inspect(page, form(page), '[data-testid="consultation-fee-form"]', submit(page));
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ ...viewport, width: 320 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await expect(fee(page)).toBeVisible();
    await expect(deadline(page)).toBeVisible();
    await page.setViewportSize(viewport);
    expect(state.previews[0]!.body).toEqual({
      fee: '600000',
      scope: 'Supply assessment',
      deliverables: 'Written energy report',
      validUntil: '2030-03-01T08:47:00.000Z',
    });
    state.previewMode = 'mixed';
    await submit(page).click();
    await expect(page.locator('main[data-area=admin]').getByRole('alert')).toContainText(
      copy('loadError')
    );
    await expect(fee(page)).not.toHaveAttribute('aria-invalid', 'true');
    state.previewMode = 'foreign';
    await submit(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('main[data-area=admin]').getByRole('alert')).toContainText(
      copy('loadError')
    );
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'PRIVATE_FEE_SERVER_TEXT'
    );
    state.previewMode = 'success';
    await submit(page).click();
    await expect(dialog(page)).toContainText(copy('feeReviewIssueOutcome'));
    await expect(headline(page).getByRole('term')).toHaveText(copy('fee'));
    await expect(headline(page).getByRole('definition')).toHaveText(
      formatCurrencyIrr(600000n, locale)
    );
    await expect(dialog(page)).toContainText('Supply assessment');
    await expect(dialog(page)).toContainText('Written energy report');
    await approveRiskConfirmation(page, locale, 'financial');
    await inspect(page, dialog(page), '[role="dialog"]', confirm(page));
    state.writeMode = 'held';
    state.needsStepUp = true;
    await confirm(page).click();
    await password(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const command = state.writes.at(-1)!;
    const review = feeReview(informationRequest, command.body as unknown as FeeTerms);
    expect(command.body).toEqual({
      ...state.previews.at(-1)!.body,
      expectedReviewHash: review.hash,
      idempotencyKey: expect.stringMatching(commandKey),
    });
    await dialog(page).locator('form').dispatchEvent('submit');
    expect(state.writes).toHaveLength(2);
    const receipt = persist(command);
    expect(receipt).toEqual({
      requestId: informationRequest,
      status: 'offer_pending',
      invoiceId: expect.stringMatching(generatedId),
      financialReview: review,
    });
    // Payment progress does not change the result bound to the original key/body/hash.
    acceptAndPay(informationRequest);
    await state.heldWrite!.fulfill({
      json: { ...receipt, financialReview: { ...review, data: { ...review.data, fee: '600001' } } },
    });
    await expect(retry(page)).toHaveText(formCopy('retryCaptured'));
    await expect(dialog(page)).toHaveCount(0);
    await expect(fee(page)).toBeDisabled();
    const reads = state.reads.length;
    await refresh(page).dispatchEvent('click');
    await form(page).dispatchEvent('submit');
    expect(state.reads).toHaveLength(reads);
    expect(state.writes).toHaveLength(2);
    state.writeMode = 'rejected';
    await retry(page).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm(page).click();
    await expect(cancel(page)).toBeEnabled();
    await cancel(page).click();
    await expect(retry(page)).toBeEnabled();
    state.writeMode = 'success';
    await retry(page).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm(page).click();
    await expect(retry(page)).toHaveCount(0);
    await expect(form(page)).toHaveAccessibleName(copy('adjustPaidFee'));
    await checkStaffReason(page, '  Independent nonfinancial decision draft  ', false);
    expect(state.writes.map((call) => call.raw)).toEqual(Array(4).fill(command.raw));
    expect(state.writes.slice(1).map((call) => call.csrf)).toEqual(
      Array(3).fill('consultation-fee-rotated')
    );
    expect(state.effects).toBe(1);

    await page.clock.fastForward(6_000);
    await page.getByRole('link', { name: copy('backToStaffRequests'), exact: true }).click();
    await page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale), exact: true })
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await activateLink(page.getByRole('link', { name: /Replacement consultation buyer/ }));
    await expect(page).toHaveURL(new RegExp(`/admin/consultations/${unpaidRequest}([?].*)?$`));
    await openRejection(page);
    await expect(staffReason(page)).toHaveValue('');
    await staffReason(page).fill('  Keep the replacement decision draft  ');
    await backToRequest(page).click();
    await openFee(page);
    await expect(fee(page)).toHaveAccessibleName(formCopy('revisedFee'));
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
    await fee(page).fill('550000');
    await reason(page).fill('x'.repeat(2001));
    await submit(page).click();
    await focusedError(reason(page));
    await reason(page).fill('  Clarified work and replacement invoice  ');
    state.previewMode = 'owned';
    state.ownedFields = ['reason'];
    await submit(page).click();
    await focusedError(reason(page));
    await expect(reason(page)).toHaveValue('  Clarified work and replacement invoice  ');
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
    await inspect(page, form(page), '[data-testid="consultation-fee-form"]', submit(page));
    await fieldCapture(
      reason(page),
      info.outputPath(`consultation-replacement-fields-${locale}-${theme}.png`)
    );
    state.previewMode = 'success';
    const oldInvoice = state.rows[unpaidRequest]!.invoice_id;
    await scope.fill('Expanded onsite assessment');
    await deliverables.fill('Site report and a review call');
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2030-04-01T13:45');
    await expect(form(page).locator(`time[datetime="${originalDeadline}"]`)).toBeVisible();
    await form(page)
      .getByRole('button', { name: formCopy('restoreDeadline'), exact: true })
      .click();
    await expect(deadline(page)).toBeFocused();
    await expect(scope).toHaveValue('Expanded onsite assessment');
    await expect(deliverables).toHaveValue('Site report and a review call');
    await expect(reason(page)).toHaveValue('  Clarified work and replacement invoice  ');
    await submit(page).click();
    const replacement = state.previews.at(-1)!;
    expect(replacement.body.validUntil).toBe(originalDeadline);
    await expect(dialog(page)).toContainText(copy('feeReviewReplaceOutcome'));
    await expect(dialog(page)).toContainText(oldInvoice!);
    await expect(dialog(page).getByText('Supply assessment', { exact: true })).toBeVisible();
    await expect(
      dialog(page).getByText('Expanded onsite assessment', { exact: true })
    ).toBeVisible();
    await expect(dialog(page).getByText('Written report', { exact: true })).toBeVisible();
    await expect(
      dialog(page).getByText('Site report and a review call', { exact: true })
    ).toBeVisible();
    await approveRiskConfirmation(page, locale, 'financial');
    await inspect(page, dialog(page), '[role="dialog"]', confirm(page));
    await outcomeCapture(
      page,
      dialog(page).getByRole('region', { name: copy('feeReviewTitle'), exact: true }),
      info.outputPath(`consultation-replacement-outcome-${locale}-${theme}.png`)
    );
    state.writeMode = 'held';
    state.heldWrite = undefined;
    await page.clock.install();
    await confirm(page).click();
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const replaceCommand = state.writes.at(-1)!;
    const replaced = persist(replaceCommand);
    expect(replaced.invoiceId).not.toBe(oldInvoice);
    expect(state.invoices.get(oldInvoice!)!.state).toBe('Cancelled');
    const held = state.heldWrite!;
    await page.clock.fastForward(15_001);
    await expect(retry(page)).toBeVisible();
    await held.fulfill({ status: 503, json: {} }).catch(() => {});
    state.writeMode = 'success';
    await retry(page).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm(page).click();
    await expect(retry(page)).toHaveCount(0);
    await expect(reason(page)).toHaveValue('');
    await checkStaffReason(page, '  Keep the replacement decision draft  ');
    expect(
      state.writes.filter((call) => call.id === unpaidRequest).map((call) => call.raw)
    ).toEqual([replaceCommand.raw, replaceCommand.raw]);
    expect(state.effects).toBe(2);

    await fee(page).fill('560000');
    await reason(page).fill('  Old private replacement preview  ');
    state.previewMode = 'held';
    state.heldPreview = undefined;
    await submit(page).click();
    await expect.poll(() => !!state.heldPreview).toBe(true);
    const oldPreview = state.heldPreview!;
    await chooseExternally(page, paidRequest);
    await expect(form(page)).toHaveAccessibleName(copy('adjustPaidFee'));
    await expect(reason(page)).toHaveValue('');
    await oldPreview
      .fulfill({
        status: 403,
        json: {
          error: {
            code: ErrorCodes.AUTHZ_FORBIDDEN.code,
            correlationId: unpaidRequest,
            message: 'OLD_PRIVATE_FEE_TEXT',
          },
        },
      })
      .catch(() => {});
    await expect(fee(page)).toBeVisible();
    await expect(form(page)).not.toContainText('OLD_PRIVATE_FEE_TEXT');
    await fee(page).fill('550000');
    await reason(page).fill('  Current private fee adjustment  ');
    state.previewMode = locale === 'en' ? 'missing' : 'denied';
    await submit(page).click();
    await expect(fee(page)).toHaveCount(0);
    await expect(staffReason(page)).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  });

  test(`consultation paid increase and credit preserve full refund outcomes (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, paidReview, persist, acceptAndPay } = await setupConsultationFeeOffers(
      page,
      locale
    );
    await page.goto(`/admin/consultations?requestId=${paidRequest}`);
    await fillStaffReason(page, '  Independent paid consultation decision  ');
    await openFee(page);
    await expect(form(page)).toHaveAccessibleName(copy('adjustPaidFee'));
    await expect(fee(page)).toHaveAccessibleName(formCopy('revisedFee'));
    await expect(submit(page)).toHaveText(formCopy('reviewFee'));
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
    await submit(page).click();
    await focusedError(fee(page));
    await fee(page).fill('700000');
    await expect(form(page).getByTestId('consultation-fee-exact-amount')).toContainText(
      formCopy('increase')
    );
    await reason(page).fill('x'.repeat(1001));
    await submit(page).click();
    await focusedError(reason(page));
    await reason(page).fill('  Expanded paid consultation  ');
    state.previewMode = 'owned';
    state.ownedFields = ['reason'];
    await submit(page).click();
    await focusedError(reason(page));
    await expect(fee(page)).toHaveValue('700000');
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
    await expect(form(page)).not.toContainText('PRIVATE_FEE_SERVER_TEXT');
    await inspect(page, form(page), '[data-testid="consultation-fee-form"]', submit(page));
    await fieldCapture(
      reason(page),
      info.outputPath(`consultation-paid-fields-${locale}-${theme}.png`)
    );
    state.previewMode = 'success';
    await fillManualRecordDateTime(page, 'consultation-valid-until', '2030-04-01T13:45');
    await form(page)
      .getByRole('button', { name: formCopy('restoreDeadline'), exact: true })
      .click();
    await expect(deadline(page)).toBeFocused();
    await expect(fee(page)).toHaveValue('700000');
    await expect(reason(page)).toHaveValue('  Expanded paid consultation  ');
    await submit(page).click();
    const chargeReview = paidReview(
      paidRequest,
      state.previews.at(-1)!.body as unknown as PaidTerms
    );
    expect(chargeReview.data.refundPlan).toEqual([]);
    await expect(dialog(page)).toContainText(copy('paidFeeReviewChargeOutcome'));
    await expect(headline(page).getByRole('term')).toHaveText(copy('chargeAdjustment'));
    await expect(headline(page).getByRole('definition')).toHaveText(
      formatCurrencyIrr(200000n, locale)
    );
    const agreedTerms = dialog(page)
      .locator('summary')
      .filter({ hasText: copy('feeEditorSavedTerms') });
    await agreedTerms.click();
    await expect(dialog(page).getByText('Supply assessment', { exact: true })).toBeVisible();
    await expect(dialog(page).getByText('Written report', { exact: true })).toBeVisible();
    await agreedTerms.click();
    await expect(dialog(page)).toContainText(originalInvoice);
    await approveRiskConfirmation(page, locale, 'financial');
    await inspect(page, dialog(page), '[role="dialog"]', confirm(page));
    state.needsStepUp = true;
    state.writeMode = 'held';
    await confirm(page).click();
    await password(page);
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const charge = state.writes.at(-1)!;
    expect(charge.body).toEqual({
      fee: '700000',
      reason: 'Expanded paid consultation',
      validUntil: originalDeadline,
      expectedReviewHash: chargeReview.hash,
      idempotencyKey: expect.stringMatching(commandKey),
    });
    await dialog(page).locator('form').dispatchEvent('submit');
    expect(state.writes).toHaveLength(2);
    const charged = persist(charge);
    expect(charged).toEqual({
      requestId: paidRequest,
      status: 'offer_pending',
      invoiceId: expect.stringMatching(generatedId),
      adjustmentInvoiceId: charged.invoiceId,
      refundIds: [],
      financialReview: chargeReview,
    });
    expect(charged.adjustmentInvoiceId).not.toBe(originalInvoice);
    acceptAndPay(paidRequest);
    await state.heldWrite!.fulfill({ json: { ...charged, status: 'offer_accepted' } });
    await expect(retry(page)).toBeVisible();
    await expect(fee(page)).toBeDisabled();
    const reads = state.reads.length;
    // A preference refresh is not authority withdrawal and cannot erase an attempted command.
    state.timezone = 'Pacific/Kiritimati';
    state.holdTimezone = true;
    await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
    await expect.poll(() => !!state.heldTimezone).toBe(true);
    await expect(retry(page)).toBeEnabled();
    await expect(deadline(page)).toBeDisabled();
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T12:30');
    await state.heldTimezone!.fulfill({ json: { timezone: state.timezone } });
    state.holdTimezone = false;
    await refresh(page).dispatchEvent('click');
    await form(page).dispatchEvent('submit');
    expect(state.reads).toHaveLength(reads);
    expect(state.writes.at(-1)!.raw).toBe(charge.raw);
    state.writeMode = 'success';
    await retry(page).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm(page).click();
    await expect(retry(page)).toHaveCount(0);
    await expect(form(page)).toHaveAccessibleName(copy('adjustPaidFee'));
    await expect(fee(page)).toHaveValue('700000');
    await manualRecordDateTime(page, 'consultation-valid-until');
    await expectManualRecordDateTime(page, 'consultation-valid-until', '2030-01-01T23:00');
    await expect(reason(page)).toHaveValue('');
    await checkStaffReason(page, '  Independent paid consultation decision  ');
    expect(state.writes.map((call) => call.raw)).toEqual(Array(3).fill(charge.raw));
    expect(state.writes.slice(1).map((call) => call.csrf)).toEqual(
      Array(2).fill('consultation-fee-rotated')
    );
    expect(state.verifications).toEqual([{ password: 'Consultation-fee-proof-42!' }]);

    await fee(page).fill('300000');
    await expect(form(page).getByTestId('consultation-fee-exact-amount')).toContainText(
      formCopy('decrease')
    );
    await reason(page).fill('  Reduced paid consultation scope  ');
    await submit(page).click();
    await expect.poll(() => state.previews.at(-1)?.body.fee).toBe('300000');
    await expect(dialog(page)).toContainText(copy('paidFeeReviewCreditOutcome'));
    await expect(headline(page).getByRole('term')).toHaveText(copy('creditAdjustment'));
    await expect(headline(page).getByRole('definition')).toHaveText(
      formatCurrencyIrr(400000n, locale)
    );
    const creditReview = paidReview(
      paidRequest,
      state.previews.at(-1)!.body as unknown as PaidTerms
    );
    expect(creditReview.data).toMatchObject({
      previousFee: '700000',
      revisedFee: '300000',
      difference: '-400000',
      paidInvoice: { totalAmount: '200000', paidAmount: '200000' },
      refundPlan: [
        { invoiceId: charged.invoiceId, amount: '200000', availableBefore: '200000' },
        { invoiceId: originalInvoice, amount: '200000', availableBefore: '500000' },
      ],
    });
    await expect(dialog(page)).toContainText(copy('paidFeeReviewCreditOutcome'));
    await expect(dialog(page)).toContainText(String(charged.invoiceId));
    await expect(dialog(page)).toContainText(originalInvoice);
    await approveRiskConfirmation(page, locale, 'financial');
    await inspect(page, dialog(page), '[role="dialog"]', confirm(page));
    await outcomeCapture(
      page,
      dialog(page).getByRole('region', { name: copy('paidFeeReviewTitle'), exact: true }),
      info.outputPath(`consultation-credit-outcome-${locale}-${theme}.png`)
    );
    state.writeMode = 'held';
    state.heldWrite = undefined;
    await confirm(page).click();
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const credit = state.writes.at(-1)!;
    const credited = persist(credit),
      refundIds = credited.refundIds as string[];
    expect(refundIds).toHaveLength(2);
    expect(new Set(refundIds).size).toBe(2);
    expect(refundIds.every((id) => generatedId.test(id))).toBe(true);
    expect(credited.invoiceId).toBe(charged.invoiceId);
    expect(credited.adjustmentInvoiceId).not.toBe(credited.invoiceId);
    expect((credited.financialReview as ConsultationPaidFeeReview).data.refundPlan).toEqual(
      creditReview.data.refundPlan
    );
    await state.heldWrite!.fulfill({
      json: { ...credited, refundIds: [refundIds[0], refundIds[0]] },
    });
    await expect(retry(page)).toBeVisible();
    await expect(reason(page)).toHaveValue('  Reduced paid consultation scope  ');
    // The exact persisted receipt is returned even though the current fee/refund balances moved.
    state.writeMode = 'success';
    await retry(page).click();
    await approveRiskConfirmation(page, locale, 'financial');
    await confirm(page).click();
    await expect(retry(page)).toHaveCount(0);
    await expect(fee(page)).toHaveValue('300000');
    await expect(reason(page)).toHaveValue('');
    await checkStaffReason(page, '  Independent paid consultation decision  ');
    expect(state.writes.slice(3).map((call) => call.raw)).toEqual([credit.raw, credit.raw]);
    expect(state.effects).toBe(2);
    await fee(page).fill('350000');
    await reason(page).fill('  Private current credit request  ');
    state.previewMode = 'denied';
    await submit(page).click();
    await expect(fee(page)).toHaveCount(0);
    await expect(staffReason(page)).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  });
}
