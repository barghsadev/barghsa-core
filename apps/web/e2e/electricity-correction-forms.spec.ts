import { approveRiskConfirmation } from './confirmation-fixture';
import { canPasteGiftCode } from './gift-code-paste';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, Route } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import {
  electricityRevisionGift,
  giftCodePasteText,
} from '@barghsa/i18n/electricity-correction-fields';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { electricityStaffDecisionText } from '@barghsa/i18n/electricity-staff-decision';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import {
  electricityCorrectionModeText,
  electricityRevisionPriceText,
} from '../src/pages/electricity-correction-mode-text';
import { advancedElectricityFormText } from '../src/lib/advanced-electricity-form-text';
import { electricitySavedAddressText } from '../src/lib/electricity-saved-address-text';
import { checkpointBrowserCoverage, test, expect } from './coverage-fixture';
import {
  correctionOrder,
  correctionProfile,
  correctionContract,
  correctionInvoice,
  correctionVersion,
  correctionProvince,
  correctionCity,
  correctionPeriodStart,
  correctionPeriodEnd,
  otherCorrectionOrder,
  correctionQuote,
  correctionAdvancedOptions,
  correctionDetail,
  correctionStaffReview,
  correctionStaffOrder,
  setupElectricityCorrectionForms,
} from './electricity-correction-form-fixture';

function correctionTab(page: Page, locale: 'en' | 'fa', mode: 'address' | 'revision') {
  const text = electricityCorrectionModeText[locale];
  return page
    .getByRole('tablist', { name: text.label })
    .getByRole('tab', { name: text[mode], exact: true });
}

async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-description.*-message/);
}
async function inspectForm(page: Page, form: Locator, testId: string) {
  expect(
    (await new AxeBuilder({ page }).include(`[data-testid="${testId}"]`).analyze()).violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const controls = form.locator(':is(input,textarea,select,button):not([aria-hidden=true])');
  for (const field of await controls.all()) {
    const bounds = await field.boundingBox();
    if (bounds) {
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const copy = (key: string) => t(key, locale);
  const staffText = (key: string) => adminText(`admin.electricityOrders.${key}`, locale);
  const number = new Intl.NumberFormat(locale);

  test(`electricity corrections fill an eligible saved address (${locale})`, async ({ page }) => {
    const { state } = await setupElectricityCorrectionForms(page, locale, theme === 'dark');
    const otherProvince = '86000000-0000-4000-8000-000000000050';
    const otherCity = '86000000-0000-4000-8000-000000000051';
    const currentCity = {
      id: 'same-city',
      profileId: correctionProfile,
      provinceId: correctionProvince,
      cityId: correctionCity,
      cityNameEn: 'Tehran',
      cityNameFa: 'تهران',
      fullAddress: '24 Bahar Lane',
      postalCode: '1939876543',
      mainAddress: true,
    };
    const otherAddress = {
      ...currentCity,
      id: 'other-city',
      provinceId: otherProvince,
      cityId: otherCity,
      provinceNameEn: 'Alborz',
      provinceNameFa: 'البرز',
      cityNameEn: 'Karaj',
      cityNameFa: 'کرج',
      fullAddress: '5 Golestan Avenue',
      postalCode: '3159876543',
      mainAddress: false,
    };
    let reads = 0;
    await page.route(`**/api/profiles/${correctionProfile}/addresses`, (route) =>
      route.fulfill({
        json: {
          addresses:
            ++reads === 1
              ? [{ ...currentCity, profileId: 'other-profile', fullAddress: 'Another profile' }]
              : [currentCity, otherAddress],
        },
      })
    );
    await page.route(`**/api/geography/provinces/${otherProvince}/cities`, (route) =>
      route.fulfill({ status: 503, json: {} })
    );
    await page.goto(`/electricity/orders/${correctionOrder}/edit`);
    const buttonName = electricitySavedAddressText('choose', locale);
    const draftNote = 'Please deliver to the updated address.';
    const addressForm = page.getByTestId('electricity-address-correction-form');
    const changeAddress = addressForm.getByRole('button', { name: buttonName, exact: true });
    await addressForm.locator('#correction-note').fill(draftNote);
    expect(reads).toBe(0);
    await changeAddress.click();
    await expect(
      addressForm.getByText(electricitySavedAddressText('loadError', locale), { exact: true })
    ).toBeVisible();
    await expect(page.getByText('Another profile', { exact: true })).toHaveCount(0);
    await expect(addressForm.locator('#correction-note')).toHaveValue(draftNote);
    await addressForm
      .getByRole('button', { name: copy('electricity.order.retry'), exact: true })
      .click();
    const search = addressForm.getByRole('combobox', { name: buttonName, exact: true });
    await expect(search).toBeFocused();
    await expect(page.getByRole('option', { name: otherAddress.fullAddress })).toHaveCount(0);
    await page.getByRole('option', { name: currentCity.fullAddress }).click();
    await expect(changeAddress).toBeFocused();
    await expect(addressForm.locator('#correction-address')).toHaveValue(currentCity.fullAddress);
    await expect(addressForm.locator('#correction-postal')).toHaveValue(currentCity.postalCode);
    await expect(addressForm.locator('#correction-note')).toHaveValue(draftNote);
    expect(state.addressWrites).toEqual([]);

    await correctionTab(page, locale, 'revision').click();
    const revision = page.getByTestId('electricity-revision-form');
    await revision.locator('#revision-note').fill(draftNote);
    expect(reads).toBe(2);
    await revision.getByRole('button', { name: buttonName, exact: true }).click();
    const revisionSearch = revision.getByRole('combobox', { name: buttonName, exact: true });
    await revisionSearch.fill(otherAddress.postalCode);
    await page.getByRole('option', { name: otherAddress.fullAddress }).click();
    await expect(revision.locator('#revision-province')).toHaveValue(
      locale === 'fa' ? otherAddress.provinceNameFa : otherAddress.provinceNameEn
    );
    await expect(revision.locator('#revision-city')).toHaveValue(
      locale === 'fa' ? otherAddress.cityNameFa : otherAddress.cityNameEn
    );
    await expect(revision.locator('#revision-address')).toHaveValue(otherAddress.fullAddress);
    await expect(revision.locator('#revision-postal')).toHaveValue(otherAddress.postalCode);
    await expect(revision.locator('#revision-note')).toHaveValue(draftNote);
    expect(state.quotePreviews).toEqual([]);
    expect(state.revisionWrites).toEqual([]);

    state.quoteMode = 'success';
    await revision
      .getByRole('button', { name: copy('electricity.order.revision.preview'), exact: true })
      .click();
    await expect(page.getByTestId('electricity-revision-review')).toBeVisible();
    await expect(page.getByTestId('electricity-revision-review')).toContainText(
      otherAddress.fullAddress
    );
    expect(state.revisionWrites).toEqual([]);
  });

  test(`advanced revision guides delivery dates before quoting (${locale})`, async ({ page }) => {
    const { state } = await setupElectricityCorrectionForms(page, locale, theme === 'dark', true);
    state.detail.periodEnd = '2026-11-19T20:30:00.000Z';
    await page.route('**/api/electricity/periods/advanced', (route) =>
      route.fulfill({
        json: {
          ...correctionAdvancedOptions,
          limits: { leadTimeDays: 7, maxContractDuration: 1 },
        },
      })
    );
    await page.goto(`/electricity/orders/${correctionOrder}/edit`);
    await correctionTab(page, locale, 'revision').click();
    const form = page.getByTestId('electricity-revision-form');
    const start = form.locator('#revision-start-date');
    const end = form.locator('#revision-end-date');
    const note = form.locator('#revision-note');
    const preview = form.getByRole('button', {
      name: copy('electricity.order.revision.preview'),
      exact: true,
    });
    const day = (gregorian: RegExp, jalali: RegExp) =>
      page.getByRole('dialog').getByRole('button', { name: locale === 'fa' ? jalali : gregorian });

    await expect(start).toHaveAccessibleDescription(
      new RegExp(advancedElectricityFormText('deliveryStartTooSoon', locale))
    );
    await note.fill('Keep this response while correcting the dates.');
    await preview.click();
    await focusedError(start);
    expect(state.quotePreviews).toEqual([]);

    await start.click();
    await expect(day(/October 9th, 2026/, /۱۷-ام مهر ۱۴۰۵/)).toBeDisabled();
    await day(/October 10th, 2026/, /۱۸-ام مهر ۱۴۰۵/).click();
    await expect(end).toHaveAccessibleDescription(
      new RegExp(advancedElectricityFormText('deliveryEndAfterLimit', locale))
    );
    await preview.click();
    await focusedError(end);
    expect(state.quotePreviews).toEqual([]);

    await end.click();
    await expect(day(/November 10th, 2026/, /۱۹-ام آبان ۱۴۰۵/)).toBeDisabled();
    await day(/November 9th, 2026/, /۱۸-ام آبان ۱۴۰۵/).click();
    await expect(note).toHaveValue('Keep this response while correcting the dates.');
    await preview.click();
    await expect
      .poll(() => state.quotePreviews[0])
      .toMatchObject({
        startAt: '2026-10-09T20:30:00.000Z',
        endAt: '2026-11-08T20:30:00.000Z',
      });
    expect(state.quotePreviews).toHaveLength(1);
    expect(state.revisionWrites).toEqual([]);
  });

  async function pasteOverLimit(page: Page, field: Locator, limit: number) {
    const draft = '  ' + 'ن'.repeat(limit + 1) + '  ';
    await field.fill('');
    await field.focus();
    await page.keyboard.insertText(draft);
    await expect(field).toHaveValue(draft);
    await expect(field.locator('..').locator('[data-reason-count]')).toHaveText(
      `${number.format(limit + 1)}/${number.format(limit)}`
    );
  }
  for (const kind of ['address', 'revision'] as const) {
    test(`electricity ${kind} correction recovers from a stalled write (${locale}, ${theme})`, async ({
      page,
    }) => {
      await page.clock.install();
      const { state, persistCorrection } = await setupElectricityCorrectionForms(
        page,
        locale,
        theme === 'dark'
      );
      state.quoteMode = 'success';
      await page.goto(`/electricity/orders/${correctionOrder}`);
      const edit = page.locator(`a[href="/electricity/orders/${correctionOrder}/edit"]`);
      await expect(edit).toBeVisible();
      await expect(page.getByTestId('electricity-address-correction-form')).toHaveCount(0);
      await edit.click();
      await expect(page).toHaveURL(`/electricity/orders/${correctionOrder}/edit`);
      const address = page.getByTestId('electricity-address-correction-form');
      const revision = page.getByTestId('electricity-revision-form');
      await expect(address).toBeVisible();
      await expect(revision).toBeHidden();
      if (kind === 'revision') await correctionTab(page, locale, 'revision').click();
      const addressSubmit = address.locator('button[type=submit]');
      const preview = revision.locator('button[type=submit]');
      const note = page.locator(kind === 'address' ? '#correction-note' : '#revision-note');
      const responseNote = 'Correction acknowledged after replay '.padEnd(1000, 'ن');
      const rawNote = `  ${responseNote}  `;
      await note.fill(rawNote);
      await expect(note).toHaveValue(rawNote);
      if (kind === 'address') {
        await addressSubmit.click();
      } else {
        await page.locator('#revision-quantity').fill('10');
        await preview.click();
        const review = page.getByTestId('electricity-revision-review');
        await expect(
          review.getByRole('heading', { name: copy('electricity.order.revision.review') })
        ).toBeFocused();
        await expect(review).toContainText(copy('electricity.order.revision.currentTotal'));
        await expect(review).toContainText(copy('electricity.order.revision.revisedTotal'));
        await expect(review).toContainText(copy('electricity.order.revision.deliveryWindow'));
        await approveRiskConfirmation(page, locale, 'financial');
        await revision
          .locator('..')
          .getByRole('button', { name: copy('electricity.order.correction.submit'), exact: true })
          .click();
      }
      const writes = kind === 'address' ? state.addressWrites : state.revisionWrites;
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]?.responseNote).toBe(responseNote);
      const stale = (kind === 'address' ? state.addressWrite : state.revisionWrite)!;
      const originalBody = stale.request().postData();
      expect(writes[0]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
      persistCorrection(kind);
      const retry = page.getByTestId(
        kind === 'address' ? 'electricity-address-correction-retry' : 'electricity-revision-retry'
      );
      await expect(retry).toHaveCount(0);
      await page.clock.fastForward(15_001);
      await expect(retry).toBeEnabled({ timeout: 2_000 });
      await expect(
        correctionTab(page, locale, kind === 'address' ? 'revision' : 'address')
      ).toBeDisabled();
      await expect(addressSubmit).toBeDisabled();
      await expect(preview).toBeDisabled();
      await expect(
        page.getByRole('link', { name: copy('electricity.order.detail.title'), exact: true })
      ).toHaveAttribute('aria-disabled', 'true');
      await expect(note).toHaveValue(rawNote);
      expect(writes).toHaveLength(1);
      await stale.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }).catch(() => {});
      await expect(retry).toBeEnabled();
      if (kind === 'address') state.addressWriteMode = 'success';
      else state.revisionWriteMode = 'success';
      const replay = page.waitForRequest(
        (request) => request.method() === 'POST' && request.url() === stale.request().url()
      );
      await retry.click();
      expect((await replay).postData()).toBe(originalBody);
      await expect(retry).toHaveCount(0);
      expect(writes).toEqual([writes[0], writes[0]]);
      await expect(page).toHaveURL(`/electricity/orders/${correctionOrder}`);
      await expect(page.locator('[data-slot=status-timeline]')).toContainText(
        'Correction acknowledged after replay'
      );
    });
  }

  test(`electricity staff changes and address correction preserve captured commands (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    const { state, persistCorrection } = await setupElectricityCorrectionForms(
      page,
      locale,
      theme === 'dark'
    );
    state.context = 'staff';
    const manifest = await productionManifest();
    let releaseSchema!: () => void;
    const schemaHeld = new Promise<void>((resolve) => {
      releaseSchema = resolve;
    });
    await page.route(
      '**/' + manifest['src/lib/electricity-staff-reason-form-schemas.ts'].file,
      async (route) => {
        await schemaHeld;
        await route.continue();
      }
    );
    await page.goto(`/admin/electricity-orders?orderId=${correctionOrder}`);
    const openDecision = (decision: string) =>
      page.locator(`a[href*="/decisions/${decision}"]`).click();
    const back = page.getByRole('link', { name: staffText('backToOrder'), exact: true });
    const queue = page.getByRole('link', { name: staffText('backToQueue'), exact: true });
    const decisionText = electricityStaffDecisionText(locale);
    const leaveDraft = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keepEditing = { name: formNavigationText('keepEditing', locale), exact: true };
    const discardDraft = { name: formNavigationText('discardDraft', locale), exact: true };
    await openDecision('request-changes');
    const staffForm = page.getByTestId('electricity-staff-reason-form');
    const terms = staffForm.getByRole('region', {
      name: copy('recordTable.orderTerms'),
      exact: true,
    });
    const reason = page.locator('#electricity-review-reason');
    await expect(terms).toContainText(state.staff.fullAddress);
    await expect(terms).toContainText(staffText('period'));
    await expect(terms).toContainText(`${number.format(10)} kWh`);
    await expect(terms).toContainText(decisionText['request-changes'].outcome);
    await expect(reason).toHaveAttribute('aria-required', 'true');
    const changes = page.getByRole('button', {
      name: decisionText['request-changes'].review,
      exact: true,
    });
    await expect(reason).toBeVisible();
    await expect(reason).not.toHaveAttribute('aria-invalid', 'true');
    await changes.click();
    await expect(changes).toBeDisabled();
    await changes.dispatchEvent('click');
    await changes.dispatchEvent('click');
    expect(state.staffPreviews).toEqual([]);
    releaseSchema();
    await focusedError(reason);
    expect(state.staffPreviews).toEqual([]);
    await reason.fill('x'.repeat(1001));
    await expect(reason).toHaveAttribute('aria-invalid', 'true');
    await expect(reason).toHaveAccessibleDescription(
      `${decisionText['request-changes'].prompt} ${decisionText.reasonAudience} ${decisionText.reasonTooLong}`
    );
    await changes.click();
    await focusedError(reason);
    await expect(reason).toHaveValue('x'.repeat(1001));
    await expect(staffForm.locator('[data-slot="form-item"] bdi')).toHaveText(
      `${number.format(1001)} / ${number.format(1000)}`
    );
    expect(state.staffPreviews).toEqual([]);
    await reason.fill('  Captured <script> delivery correction  ');
    await changes.click();
    await focusedError(reason);
    expect(state.staffPreviews).toEqual([
      { action: 'request-changes', reason: 'Captured <script> delivery correction' },
    ]);
    await expect(reason).toHaveValue('  Captured <script> delivery correction  ');
    state.staffReviewMode = 'unsafe';
    await changes.click();
    await expect.poll(() => state.staffPreviews.length).toBe(2);
    await expect(staffForm).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await expect(changes).toBeEnabled();
    await inspectForm(page, staffForm, 'electricity-staff-reason-form');
    await staffForm.screenshot({
      path: info.outputPath(`electricity-staff-reason-${locale}-${theme}.png`),
    });

    await back.click();
    await openDecision('reject');
    await expect(terms).toContainText(state.staff.fullAddress);
    await expect(terms).toContainText(decisionText.reject.outcome);
    await expect(reason).toHaveValue('');
    await reason.fill('An independent rejection draft');
    await back.click();
    await openDecision('request-changes');
    await expect(reason).toHaveValue('  Captured <script> delivery correction  ');
    await expect(reason).toHaveAccessibleDescription(
      new RegExp(decisionText.reasonAudience.replace('.', '\\.'))
    );
    await page.getByRole('button', { name: staffText('refresh'), exact: true }).click();
    const refreshDraft = page.getByRole('dialog', {
      name: decisionText.refreshDraftTitle,
      exact: true,
    });
    await expect(refreshDraft.getByRole('button', keepEditing)).toBeFocused();
    await refreshDraft.getByRole('button', keepEditing).click();
    await expect(reason).toHaveValue('  Captured <script> delivery correction  ');

    // A late preview for another selection cannot publish its private draft.
    state.staffReviewMode = 'held';
    await changes.click();
    await expect.poll(() => !!state.staffPreview).toBe(true);
    const stalePreview = state.staffPreview!;
    const staleCommand = state.staffPreviews.at(-1)!;
    const staleOrder = structuredClone(state.staff);
    const recordHeader = page.locator('[data-slot="electricity-staff-order"] header').first();
    await back.click();
    await queue.click();
    await expect(leaveDraft.getByRole('button', keepEditing)).toBeFocused();
    await leaveDraft.getByRole('button', keepEditing).click();
    await openDecision('reject');
    await expect(reason).toHaveValue('An independent rejection draft');
    await back.click();
    await queue.click();
    await leaveDraft.getByRole('button', discardDraft).click();
    await page.getByRole('link', { name: /Other Correction Buyer/ }).click();
    await expect(recordHeader.getByText('Other Correction Buyer', { exact: true })).toBeVisible();
    await openDecision('request-changes');
    await expect(terms).toContainText(correctionStaffOrder(otherCorrectionOrder).fullAddress);
    await expect(terms).not.toContainText(state.staff.fullAddress);
    await expect(reason).toHaveValue('');
    await reason.fill('PRIVATE_NEW_SELECTION_REASON');
    await stalePreview
      .fulfill({ json: correctionStaffReview(staleOrder, staleCommand) })
      .catch(() => {});
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(reason).toHaveValue('PRIVATE_NEW_SELECTION_REASON');
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'Captured <script> delivery correction'
    );
    await back.click();
    await queue.click();
    await leaveDraft.getByRole('button', discardDraft).click();
    await page.getByRole('link', { name: new RegExp(correctionOrder) }).click();
    await expect(recordHeader.getByText('Correction Buyer', { exact: true })).toBeVisible();
    await openDecision('request-changes');
    await expect(reason).toHaveValue('');
    await reason.fill('  Captured <script> delivery correction  ');
    state.staffPreview = undefined;
    await changes.click();
    await expect.poll(() => !!state.staffPreview).toBe(true);
    const capturedPreview = state.staffPreviews.at(-1)!;
    const capturedPreviewCount = state.staffPreviews.length;
    await changes.dispatchEvent('click');
    await changes.dispatchEvent('click');
    expect(state.staffPreviews).toHaveLength(capturedPreviewCount);
    const reviewSummaryPath =
      '**/' + manifest['src/components/ElectricityStaffDecisionSummary.tsx'].file;
    let releaseSummary!: () => void;
    const summaryHeld = new Promise<void>((resolve) => {
      releaseSummary = resolve;
    });
    await page.route(reviewSummaryPath, async (route) => {
      await summaryHeld;
      await route.continue();
    });
    const summaryRequested = page.waitForRequest(reviewSummaryPath);
    await state.staffPreview!.fulfill({
      json: correctionStaffReview(state.staff, capturedPreview),
    });
    let dialog = page.getByRole('dialog');
    await summaryRequested;
    await expect(dialog).toHaveCount(0);
    await expect(changes).toBeDisabled();
    expect(state.staffWrites).toEqual([]);
    releaseSummary();
    await expect(dialog).toContainText('Captured <script> delivery correction');
    const financialReview = dialog.getByRole('region', {
      name: staffText('reviewTitle'),
      exact: true,
    });
    await expect(financialReview.getByRole('term').first()).toHaveText(staffText('price'));
    const contract = financialReview.getByRole('region', {
      name: staffText('reviewContractText'),
      exact: true,
    });
    const contractDisclosure = financialReview
      .locator('summary')
      .filter({ hasText: staffText('reviewContractText') });
    await expect(contract).toBeHidden();
    await contractDisclosure.press('Enter');
    await contractDisclosure.press('Tab');
    await expect(contract).toBeFocused();
    expect(await contract.textContent()).toBe(state.staff.contractSnapshot.template.text);
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'both');
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.staffWrite).toBe(true);
    const staffCommand = state.staffWrites[0]!;
    expect(staffCommand).toEqual({
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      expectedVersionId: correctionVersion,
      expectedReviewHash: 'b'.repeat(64),
      reason: 'Captured <script> delivery correction',
    });
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.staffWrites).toEqual([staffCommand]);
    await state.staffWrite!.fulfill({
      json: {
        orderId: otherCorrectionOrder,
        contractId: correctionContract,
        invoiceId: correctionInvoice,
        status: 'changes_requested',
        refundId: null,
      },
    });
    await expect(dialog).toHaveCount(0);
    await expect(reason).toHaveValue('  Captured <script> delivery correction  ');
    await expect(changes).toBeDisabled();
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await back.dispatchEvent('click');
    await expect(reason).toHaveValue('  Captured <script> delivery correction  ');
    const staffPreviewCount = state.staffPreviews.length;
    await page
      .getByRole('button', { name: copy('electricity.staffReasonForm.retry'), exact: true })
      .click();
    dialog = page.getByRole('dialog');
    state.staffWriteMode = 'success';
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'both');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    expect(state.staffPreviews).toHaveLength(staffPreviewCount);
    expect(state.staffWrites).toEqual([staffCommand, staffCommand]);
    state.detail.timeline[0]!.reason = String(staffCommand.reason);

    state.context = 'customer';
    await page.goto(`/electricity/orders/${correctionOrder}/edit`);
    const addressForm = page.getByTestId('electricity-address-correction-form');
    const revisionForm = page.getByTestId('electricity-revision-form');
    const address = page.locator('#correction-address');
    const postal = page.locator('#correction-postal');
    const note = page.locator('#correction-note');
    const submit = addressForm.getByRole('button', {
      name: copy('electricity.order.correction.submit'),
      exact: true,
    });
    await expect(note).toBeVisible();
    for (const field of [address, postal, note])
      await expect(field).toHaveAttribute('aria-required', 'true');
    await postal.fill('123');
    await submit.click();
    await focusedError(postal);
    expect(state.addressWrites).toEqual([]);
    await postal.fill('12345-67890');
    await expect(postal).toHaveValue('1234567890');
    await submit.click();
    await focusedError(note);
    expect(state.addressWrites).toEqual([]);
    await pasteOverLimit(page, address, 500);
    await submit.click();
    await focusedError(address);
    await address.fill('  Captured <img> Electricity Street  ');
    await pasteOverLimit(page, note, 1000);
    await submit.click();
    await focusedError(note);
    expect(state.addressWrites).toEqual([]);
    await note.fill('  Address updated after staff feedback  ');
    state.addressOwnedError = true;
    await submit.click();
    await focusedError(postal);
    await expect(address).toHaveValue('  Captured <img> Electricity Street  ');
    await expect(note).toHaveValue('  Address updated after staff feedback  ');
    await expect(addressForm).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await inspectForm(page, addressForm, 'electricity-address-correction-form');
    await addressForm.screenshot({
      path: info.outputPath(`electricity-address-correction-${locale}-${theme}.png`),
    });
    state.addressOwnedError = false;
    await postal.fill('1234567890');
    await submit.click();
    await expect.poll(() => !!state.addressWrite).toBe(true);
    const addressCommand = state.addressWrites.at(-1)!;
    expect(addressCommand).toEqual({
      fullAddress: 'Captured <img> Electricity Street',
      postalCode: '1234567890',
      responseNote: 'Address updated after staff feedback',
      expectedVersionId: correctionVersion,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await addressForm.dispatchEvent('submit');
    await revisionForm.dispatchEvent('submit');
    expect(state.addressWrites).toHaveLength(2);
    expect(state.quotePreviews).toEqual([]);
    await state.addressWrite!.fulfill({
      json: { orderId: otherCorrectionOrder, status: 'awaiting_staff_review' },
    });
    await expect(page.getByTestId('electricity-address-correction-retry')).toBeEnabled();
    await expect(submit).toBeDisabled();
    await expect(revisionForm.locator('button[type=submit]')).toBeDisabled();
    await expect(address).toHaveValue('  Captured <img> Electricity Street  ');
    await expect(note).toHaveValue('  Address updated after staff feedback  ');
    persistCorrection('address');
    state.addressWriteMode = 'success';
    await page.getByTestId('electricity-address-correction-retry').click();
    await expect(addressForm).toHaveCount(0);
    expect(state.addressWrites.slice(1)).toEqual([addressCommand, addressCommand]);
    await expect(page.locator('[data-slot=status-timeline]')).toContainText(
      'Address updated after staff feedback'
    );
    await expect(page.locator('body')).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await expect(
      page.locator('[data-slot=status-timeline] script,[data-slot=status-timeline] img')
    ).toHaveCount(0);
    await checkpointBrowserCoverage(page);
    // Adjacent rejection keeps the same authoritative review and receipt contract.
    state.context = 'staff';
    state.staff = {
      ...correctionStaffOrder(),
      versionId: state.detail.versionId,
      fullAddress: state.detail.fullAddress,
    };
    state.staffReviewMode = 'success';
    await page.goto(`/admin/electricity-orders?orderId=${correctionOrder}`);
    await openDecision('reject');
    await expect(terms).toContainText(state.detail.fullAddress);
    await reason.fill('  Final rejection reason  ');
    await page
      .getByRole('button', {
        name: electricityStaffDecisionText(locale).reject.review,
        exact: true,
      })
      .click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Final rejection reason');
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'both');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    expect(state.staffWrites.at(-1)).toMatchObject({
      expectedVersionId: state.detail.versionId,
      expectedReviewHash: 'b'.repeat(64),
      reason: 'Final rejection reason',
    });
    await expect(page.locator('main[data-area=admin]')).toContainText(
      staffText('commercial.rejected')
    );
  });

  for (const advanced of [false, true]) {
    test(`electricity ${advanced ? 'advanced' : 'simple'} revision recovers from a stalled preview (${locale}, ${theme})`, async ({
      page,
    }) => {
      await page.clock.install();
      const { state } = await setupElectricityCorrectionForms(
        page,
        locale,
        theme === 'dark',
        advanced
      );
      state.quoteMode = 'held';
      const file = (await productionManifest())['src/pages/ElectricityOrderRevisionForm.tsx']!.file;
      let moduleRequest: Route | undefined;
      await page.route(`**/${file}`, (route) => {
        moduleRequest = route;
      });
      await page.goto(`/electricity/orders/${correctionOrder}/edit`);
      const form = page.getByTestId('electricity-revision-form');
      const loading = page
        .getByRole('status')
        .filter({ hasText: copy('electricity.correctionForm.loadingRevision') });
      await expect.poll(() => !!moduleRequest).toBe(true);
      await expect(page.getByTestId('electricity-address-correction-form')).toBeVisible();
      await expect(loading).toBeHidden();
      await correctionTab(page, locale, 'revision').click();
      await expect(page.getByTestId('electricity-address-correction-form')).toBeHidden();
      await expect(loading).toBeVisible();
      await expect(form).toHaveCount(0);
      expect(state.revisionWrites).toEqual([]);
      await moduleRequest!.continue();
      await expect(form).toBeVisible();
      await expect(loading).toHaveCount(0);
      const preview = form.getByRole('button', {
        name: copy('electricity.order.revision.preview'),
        exact: true,
      });
      const note = form.locator('#revision-note');
      const quantity = form.locator(advanced ? '#revision-thermal' : '#revision-quantity');
      const confirm = form
        .locator('..')
        .getByRole('button', { name: copy('electricity.order.correction.submit'), exact: true });
      await note.fill('  Retained correction reason  ');
      await quantity.fill('10');
      await preview.click();
      await expect.poll(() => state.quotePreviews.length).toBe(1);
      const request = state.quotePreviews[0];
      const stale = state.quotePreview!;
      await expect(preview).toBeDisabled();
      await page.clock.fastForward(15_001);
      await expect(form.getByRole('alert')).toHaveText(copy('electricity.order.revision.error'));
      await expect(preview).toBeEnabled();
      await expect(note).toHaveValue('  Retained correction reason  ');
      await expect(quantity).toHaveValue('10');
      await expect(confirm).toHaveCount(0);
      expect(state.revisionWrites).toEqual([]);
      state.quoteMode = 'success';
      await preview.click();
      await expect(confirm).toBeDisabled();
      await stale.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }).catch(() => {});
      await expect(confirm).toBeDisabled();
      expect(state.quotePreviews).toEqual([request, request]);
      expect(state.revisionWrites).toEqual([]);
    });

    test(`electricity ${advanced ? 'advanced' : 'simple'} revision validates and retries one reviewed command (${locale}, ${theme})`, async ({
      page,
    }, info) => {
      const { state, persistCorrection } = await setupElectricityCorrectionForms(
        page,
        locale,
        theme === 'dark',
        advanced
      );
      state.detail.totalIrR = advanced ? '150000' : '80000';
      if (!advanced) {
        state.detail.totalKwh = state.detail.effectiveTotalKwh = '8';
        state.detail.periodStart = '2026-09-28T20:30:00.000Z';
        state.detail.periodEnd = correctionPeriodStart;
      }
      await page.goto(`/electricity/orders/${correctionOrder}/edit`);
      const form = page.getByTestId('electricity-revision-form');
      const region = form.locator('..');
      const addressForm = page.getByTestId('electricity-address-correction-form');
      await correctionTab(page, locale, 'revision').click();
      const quantity = page.locator(advanced ? '#revision-thermal' : '#revision-quantity');
      const address = page.locator('#revision-address');
      const postal = page.locator('#revision-postal');
      const note = page.locator('#revision-note');
      const preview = form.getByRole('button', {
        name: copy('electricity.order.revision.preview'),
        exact: true,
      });
      await expect(note).toBeVisible();
      await expect(note).not.toHaveAttribute('aria-invalid', 'true');
      for (const field of [
        address,
        postal,
        note,
        form.locator('#revision-province'),
        form.locator('#revision-city'),
      ])
        await expect(field).toHaveAttribute('aria-required', 'true');
      await expect(form.locator('#revision-gift')).not.toHaveAttribute('aria-required', 'true');
      const delivery = form.getByRole('group', {
        name: copy('electricity.order.deliveryAddress'),
        exact: true,
      });
      await expect(delivery.locator('textarea#revision-address')).toBeVisible();
      await expect(delivery.locator('#revision-gift')).toHaveCount(0);
      if (advanced) {
        for (const [boundary, id] of [
          ['start', 'revision-start-date'],
          ['end', 'revision-end-date'],
        ] as const) {
          const date = form.getByRole('combobox', {
            name: copy(`electricity.advanced.${boundary}`),
            exact: true,
          });
          await expect(date).toHaveAttribute('id', id);
          await expect(date).toHaveAttribute('aria-required', 'true');
        }
        const products = form.getByRole('group', {
          name: copy('electricity.advanced.stepProducts'),
          exact: true,
        });
        await expect(products).toHaveAccessibleDescription(
          `${copy('electricity.correctionForm.quantitiesHelp')} ${simpleElectricityOrderText('quantityHint', locale)}`
        );
        await expect(products.getByRole('textbox')).toHaveCount(3);
        for (const field of await products.getByRole('textbox').all())
          await expect(field).not.toHaveAttribute('aria-required', 'true');
        const startClock = form.locator('fieldset').first();
        await expect(
          startClock.getByRole('combobox', { name: locale === 'fa' ? 'ساعت' : 'Hour', exact: true })
        ).toHaveValue(locale === 'fa' ? '0' : '12');
        await expect(
          startClock.getByRole('combobox', {
            name: locale === 'fa' ? 'دقیقه' : 'Minute',
            exact: true,
          })
        ).toHaveValue('0');
      } else {
        await expect(form.locator('#revision-period')).toHaveAttribute('aria-required', 'true');
        await expect(quantity).toHaveAttribute('aria-required', 'true');
      }
      // Isolate each local error so focus follows its owned field.
      await note.fill('Quantity validation companion note');
      await quantity.fill(locale === 'fa' ? '۱٬۲۰۰' : '1,200');
      await expect(quantity).toHaveValue('1200');
      await expect(quantity).toHaveAccessibleDescription(
        new RegExp(locale === 'fa' ? '۱٬۲۰۰' : '1,200')
      );
      const overlong = '12345678901234567890';
      await quantity.fill(overlong);
      await expect(quantity).toHaveValue(overlong);
      await preview.click();
      await focusedError(quantity);
      expect(state.quotePreviews).toEqual([]);
      await quantity.fill(locale === 'fa' ? '۱۰' : '١٠');
      await expect(quantity).toHaveValue('10');
      await postal.fill('۱۲۳۴۵-۶۷۸۹۰۱');
      await expect(postal).toHaveValue('12345678901');
      await preview.click();
      await focusedError(postal);
      expect(state.quotePreviews).toEqual([]);
      await postal.fill(locale === 'fa' ? '۱۲۳۴۵-۶۷۸۹۰' : '12345-67890');
      await expect(postal).toHaveValue('1234567890');
      await postal.fill(locale === 'fa' ? '۱۲۳۴۵-۶۷۸۹۴' : '12345-67894');
      await expect(postal).toHaveValue('1234567894');
      await note.fill('');
      await preview.click();
      await focusedError(note);
      await pasteOverLimit(page, address, 500);
      await preview.click();
      await focusedError(address);
      await address.fill('  Captured revision delivery  ');
      await pasteOverLimit(page, note, 1000);
      await preview.click();
      await focusedError(note);
      expect(state.quotePreviews).toEqual([]);
      await note.fill('  Revised terms after staff feedback  ');
      await preview.click();
      await focusedError(quantity);
      expect(state.quotePreviews).toHaveLength(1);
      await expect(note).toHaveValue('  Revised terms after staff feedback  ');
      if (advanced) {
        await expect(page.locator('#revision-green')).toHaveCount(0);
        await expect(region).toContainText(copy('electricity.advanced.greenDerived'));
        expect(state.quotePreviews[0]).toMatchObject({
          startAt: correctionPeriodStart,
          endAt: correctionPeriodEnd,
          quantities: { thermal: '10', green: '0', free_market: '0', energy_saving: '0' },
        });
      } else {
        expect(state.quotePreviews[0]).toMatchObject({ period: 'next_week', totalKwh: '10' });
      }
      state.quoteMode = 'unsafe';
      await preview.click();
      await expect.poll(() => state.quotePreviews.length).toBe(2);
      await expect(preview).toBeEnabled();
      await expect(form).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
      await expect(form).not.toContainText('expectedVersionId');
      await expect(note).toHaveValue('  Revised terms after staff feedback  ');
      await inspectForm(page, form, 'electricity-revision-form');
      await form.screenshot({
        path: info.outputPath(
          `electricity-${advanced ? 'advanced' : 'simple'}-revision-${locale}-${theme}.png`
        ),
      });

      state.quoteMode = 'held';
      await preview.click();
      await expect.poll(() => !!state.quotePreview).toBe(true);
      const capturedPreview = state.quotePreviews.at(-1)!;
      const previewCount = state.quotePreviews.length;
      await form.dispatchEvent('submit');
      await form.dispatchEvent('submit');
      expect(state.quotePreviews).toHaveLength(previewCount);
      await state.quotePreview!.fulfill({ json: correctionQuote(advanced) });
      const details = page.getByTestId('electricity-revision-order-details');
      const summaryRow = (key: string) =>
        details
          .getByRole('term')
          .filter({ hasText: copy(key) })
          .locator('..');
      const window = summaryRow('electricity.order.revision.deliveryWindow');
      await expect(window.getByRole('definition')).toHaveCount(advanced ? 1 : 2);
      await expect(window.locator('time').first()).toHaveAttribute(
        'datetime',
        advanced ? correctionPeriodStart : state.detail.periodStart
      );
      await expect(window.locator('time').last()).toHaveAttribute('datetime', correctionPeriodEnd);
      const quantities = summaryRow('electricity.order.quantity').getByRole('definition');
      await expect(quantities).toHaveCount(advanced ? 1 : 2);
      if (!advanced) await expect(quantities.first()).toContainText(`${number.format(8)} kWh`);
      await expect(quantities.last()).toContainText(`${number.format(advanced ? 11 : 10)} kWh`);
      const addresses = summaryRow('electricity.order.deliveryAddress').getByRole('definition');
      await expect(addresses.first()).toContainText(state.detail.fullAddress);
      await expect(addresses.first()).toContainText('1234567890');
      await expect(addresses.last()).toContainText('Captured revision delivery');
      await expect(addresses.last()).toContainText('1234567894');
      await expect(
        summaryRow('electricity.order.correction.responseNote').getByRole('definition')
      ).toHaveText('Revised terms after staff feedback');
      await inspectForm(page, details, 'electricity-revision-order-details');
      const confirm = region.getByRole('button', {
        name: copy('electricity.order.correction.submit'),
        exact: true,
      });
      const review = region.getByTestId('electricity-revision-review');
      const reviewHeading = review.getByRole('heading', {
        name: copy('electricity.order.revision.review'),
        exact: true,
      });
      await expect(reviewHeading).toBeFocused();
      await expect(form).toBeHidden();
      const priceText = electricityRevisionPriceText[locale];
      const price = review.getByRole('region', {
        name: priceText.comparison,
        exact: true,
      });
      const priceValue = (label: string) =>
        price.getByRole('term').filter({ hasText: label }).locator('..').getByRole('definition');
      await expect(priceValue(copy('electricity.order.revision.currentTotal'))).toHaveText(
        formatCurrencyIrr(state.detail.totalIrR, locale)
      );
      await expect(priceValue(copy('electricity.order.revision.revisedTotal'))).toContainText(
        formatCurrencyIrr(correctionQuote(advanced).totalIrR, locale)
      );
      await expect(priceValue(advanced ? priceText.decrease : priceText.increase)).toHaveText(
        formatCurrencyIrr(advanced ? '30000' : '20000', locale)
      );
      const priceBreakdown = price
        .locator('summary')
        .filter({ hasText: copy('electricity.order.revision.breakdown') });
      const subtotal = priceValue(copy('electricity.order.detail.subtotal'));
      await expect(subtotal).toBeHidden();
      await priceBreakdown.press('Enter');
      await expect(subtotal).toHaveText(
        formatCurrencyIrr(correctionQuote(advanced).subtotalIrR, locale)
      );
      await priceBreakdown.press('Enter');
      await expect(subtotal).toBeHidden();
      const backToEditing = review.getByRole('button', {
        name: copy('electricity.order.revision.backToEditing'),
        exact: true,
      });
      const returnToReview = form.getByRole('button', {
        name: locale === 'fa' ? 'بازگشت به بازبینی' : 'Return to review',
        exact: true,
      });
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await expect(confirm).toBeEnabled();
      await backToEditing.click();
      await expect(review).toHaveCount(0);
      await expect(form).toBeVisible();
      await expect(
        form.getByRole('heading', { name: copy('electricity.order.revision.title'), exact: true })
      ).toBeFocused();
      await expect(quantity).toHaveValue('10');
      await expect(address).toHaveValue('  Captured revision delivery  ');
      await note.fill('Updated response');
      await expect(preview).toBeEnabled();
      await expect(returnToReview).toHaveCount(0);
      await note.fill('  Revised terms after staff feedback  ');
      await returnToReview.click();
      await expect(reviewHeading).toBeFocused();
      await expect(form).toBeHidden();
      await expect(confirm).toBeDisabled();
      expect(state.quotePreviews).toHaveLength(previewCount);
      await approveRiskConfirmation(page, locale, 'financial');
      await expect(region).toContainText(copy('electricity.order.revision.replacesInvoice'));
      await confirm.click();
      await expect.poll(() => !!state.revisionWrite).toBe(true);
      const command = state.revisionWrites[0]!;
      expect(command).toEqual({
        ...capturedPreview,
        address: {
          provinceId: correctionProvince,
          cityId: correctionCity,
          fullAddress: 'Captured revision delivery',
          postalCode: '1234567894',
        },
        responseNote: 'Revised terms after staff feedback',
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
        expectedQuoteDigest: 'a'.repeat(64),
      });
      expect(command).toMatchObject({
        profileId: correctionProfile,
        expectedVersionId: correctionVersion,
      });
      await confirm.dispatchEvent('click');
      await form.dispatchEvent('submit');
      await addressForm.dispatchEvent('submit');
      expect(state.revisionWrites).toEqual([command]);
      expect(state.quotePreviews).toHaveLength(previewCount);
      expect(state.addressWrites).toEqual([]);
      await state.revisionWrite!.fulfill({
        json: {
          orderId: correctionOrder,
          contractId: correctionContract,
          versionId: correctionVersion,
          status: 'awaiting_staff_review',
        },
      });
      const retry = page.getByTestId('electricity-revision-retry');
      await expect(retry).toBeEnabled();
      await expect(retry).toBeFocused();
      await expect(review.getByRole('alert')).toHaveText(
        copy('electricity.correctionForm.uncertain')
      );
      await expect(backToEditing).toBeDisabled();
      await expect(form).toBeHidden();
      await expect(form.locator('button[type=submit]')).toBeDisabled();
      await expect(addressForm.locator('button[type=submit]')).toBeDisabled();
      await expect(address).toHaveValue('  Captured revision delivery  ');
      await expect(postal).toHaveValue('1234567894');
      await expect(note).toHaveValue('  Revised terms after staff feedback  ');
      persistCorrection('revision');
      state.revisionWriteMode = 'success';
      await retry.click();
      await expect(form).toHaveCount(0);
      expect(state.revisionWrites).toEqual([command, command]);
      expect(state.quotePreviews).toHaveLength(previewCount);
      expect(state.addressWrites).toEqual([]);
      await expect(page.locator('[data-slot=status-timeline]')).toContainText(
        'Revised terms after staff feedback'
      );
      if (!advanced) {
        await checkpointBrowserCoverage(page);
        // Missing-resource authority clears both independent drafts and the reviewed quote.
        state.detail = correctionDetail(false);
        state.quoteMode = 'success';
        state.revisionWriteMode = 'denied';
        await page.reload();
        await page.locator(`a[href="/electricity/orders/${correctionOrder}/edit"]`).click();
        await page.locator('#correction-note').fill('PRIVATE_WITHDRAWN_ADDRESS_DRAFT');
        const addressTab = correctionTab(page, locale, 'address');
        const revisionTab = correctionTab(page, locale, 'revision');
        await addressTab.focus();
        await page.keyboard.press(locale === 'fa' ? 'ArrowLeft' : 'ArrowRight');
        await expect(revisionTab).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(revisionTab).toHaveAttribute('aria-selected', 'true');
        await expect(addressForm).toBeHidden();
        await note.fill('PRIVATE_WITHDRAWN_REVISION_DRAFT');
        await addressTab.click();
        await expect(page.locator('#correction-note')).toHaveValue(
          'PRIVATE_WITHDRAWN_ADDRESS_DRAFT'
        );
        await revisionTab.click();
        await expect(note).toHaveValue('PRIVATE_WITHDRAWN_REVISION_DRAFT');
        await preview.click();
        await expect(confirm).toBeDisabled();
        await approveRiskConfirmation(page, locale, 'financial');
        await expect(confirm).toBeEnabled();
        await confirm.click();
        await expect(form).toHaveCount(0);
        await expect(addressForm).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText('PRIVATE_WITHDRAWN_REVISION_DRAFT');
        await expect(page.locator('body')).not.toContainText('PRIVATE_WITHDRAWN_ADDRESS_DRAFT');
      }
    });
  }
}

for (const [locale, advanced] of [
  ['en', false],
  ['fa', true],
] as const) {
  test(`electricity revision recovers a rejected gift code (${locale})`, async ({ page }) => {
    const { state } = await setupElectricityCorrectionForms(
      page,
      locale,
      locale === 'fa',
      advanced
    );
    const oldCode = 'SPRING-USED';
    const newCode = 'SUMMER-10';
    Object.assign(state.detail, { giftCode: oldCode });
    state.quoteMode = 'success';
    const root = `**/api/electricity/orders/${correctionOrder}`;
    const invalid = (route: Route) =>
      route.fulfill({
        status: 400,
        json: {
          error: {
            code: 'VALIDATION:INPUT:INVALID',
            fields: ['giftCode'],
            correlationId: '86000000-0000-4000-8000-000000000013',
            message: 'PRIVATE_CODE_ELIGIBILITY',
          },
        },
      });
    await page.route(`${root}/revision-preview`, (route) =>
      route.request().postDataJSON().giftCode === oldCode ? invalid(route) : route.fallback()
    );
    await page.route(`${root}/resubmit`, invalid);
    await page.goto(`/electricity/orders/${correctionOrder}/edit`);
    await correctionTab(page, locale, 'revision').click();
    const form = page.getByTestId('electricity-revision-form');
    const review = page.getByTestId('electricity-revision-review');
    const details = page.getByTestId('electricity-revision-order-details');
    const gift = form.locator('#revision-gift');
    const feedback = form.getByRole('alert').filter({
      hasText: t('electricity.order.giftQuoteRejected', locale),
    });
    const preview = form.getByRole('button', {
      name: t('electricity.order.revision.preview', locale),
      exact: true,
    });
    const submit = review.getByRole('button', {
      name: t('electricity.order.correction.submit', locale),
      exact: true,
    });
    const note = 'Delivery correction retained';
    await form.locator('#revision-note').fill(note);
    expect(await canPasteGiftCode(gift, 'NEW-GIFT-'.repeat(12))).toBe(false);
    await expect(gift).toHaveValue(oldCode);
    await expect(gift).toHaveAccessibleDescription(new RegExp(giftCodePasteText[locale]));
    await preview.click();
    await focusedError(gift);
    await expect(feedback).toBeVisible();
    await gift.fill(newCode);
    await expect(feedback).toHaveCount(0);
    await preview.click();
    await expect(details.getByText(oldCode, { exact: true })).toBeVisible();
    await expect(details.getByText(newCode, { exact: true })).toBeVisible();
    const unchanged = review
      .getByRole('term')
      .filter({ hasText: electricityRevisionPriceText[locale].unchanged })
      .locator('..');
    await expect(unchanged.getByRole('definition')).toHaveText(formatCurrencyIrr('0', locale));
    await approveRiskConfirmation(page, locale, 'financial');
    await submit.click();
    await focusedError(gift);
    await expect(feedback).toBeVisible();
    await expect(form.locator('#revision-note')).toHaveValue(note);
    await expect(review).toHaveCount(0);
    await expect(page.getByText('PRIVATE_CODE_ELIGIBILITY')).toHaveCount(0);
    await form.getByRole('button', { name: t('electricity.order.clearGiftCode', locale) }).click();
    await expect(gift).toBeFocused();
    await expect(gift).toHaveValue('');
    await preview.click();
    await expect(details.getByText(electricityRevisionGift[locale].none)).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(state.quotePreviews.at(-1)).not.toHaveProperty('giftCode');
    expect(state.revisionWrites).toHaveLength(0);
  });
}

for (const locale of ['en', 'fa'] as const)
  for (const advanced of [false, true]) {
    test(`revision options recover manually while retaining the draft (${locale}, advanced=${advanced})`, async ({
      page,
    }) => {
      const { state } = await setupElectricityCorrectionForms(
        page,
        locale,
        locale === 'fa',
        advanced
      );
      let reads = 0,
        releaseInitial!: () => void,
        release!: () => void;
      const initial = new Promise<void>((done) => {
        releaseInitial = done;
      });
      const held = new Promise<void>((done) => {
        release = done;
      });
      await page.route(
        `**/api/electricity/periods/${advanced ? 'advanced' : 'simple'}`,
        async (route) => {
          if (++reads === 1) {
            await initial;
            return route.fulfill({ status: 503, json: {} });
          }
          await held;
          return route.fulfill({
            json: advanced
              ? correctionAdvancedOptions
              : {
                  periods: [
                    { key: 'next_week', start: correctionPeriodStart, end: correctionPeriodEnd },
                  ],
                },
          });
        }
      );
      await page.goto(`/electricity/orders/${correctionOrder}/edit`);
      await correctionTab(page, locale, 'revision').click();
      const form = page.getByTestId('electricity-revision-form');
      const retry = page.getByTestId('electricity-revision-options-retry');
      const loading = form.getByRole('status').filter({
        hasText: t('electricity.order.period.loading', locale),
      });
      const preview = form.getByRole('button', {
        name: t('electricity.order.revision.preview', locale),
        exact: true,
      });
      try {
        await expect.poll(() => reads).toBe(1);
        await expect(loading).toBeVisible();
        await expect(preview).toBeDisabled();
      } finally {
        releaseInitial();
      }
      await expect(retry).toBeEnabled();
      await expect(retry).toHaveText(t('electricity.order.retry', locale));
      await expect(loading).toHaveCount(0);
      await page.locator('#revision-note').fill('Retained unsent revision');
      await expect(preview).toBeDisabled();
      await retry.focus();
      await page.keyboard.press('Enter');
      try {
        await expect.poll(() => reads).toBe(2);
        await expect(loading).toBeVisible();
        await expect(preview).toBeDisabled();
        await expect(page.locator('#revision-note')).toHaveValue('Retained unsent revision');
        expect(state.quotePreviews).toHaveLength(0);
        expect(state.revisionWrites).toHaveLength(0);
      } finally {
        release();
      }
      await expect(preview).toBeEnabled();
      await expect(retry).toHaveCount(0);
      await expect(loading).toHaveCount(0);
      await expect(page.locator('#revision-note')).toHaveValue('Retained unsent revision');
      await inspectForm(page, form, 'electricity-revision-form');
      expect(state.quotePreviews).toHaveLength(0);
      expect(state.revisionWrites).toHaveLength(0);
    });
  }
