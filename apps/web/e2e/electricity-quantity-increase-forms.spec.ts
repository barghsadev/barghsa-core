import {
  expectManualRecordDateTime,
  fillManualRecordDateTime,
  manualRecordDateTime,
} from './record-date-time-fixture';
import { productionManifest } from './production-manifest';
import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import {
  adminText,
  editorText,
  t as increaseDecisionText,
} from '@barghsa/i18n/electricity-increase-decision-forms';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { accountTimeInputText } from '@barghsa/i18n/account-time-input';
import { formatCurrencyIrr, formatNumber } from '@barghsa/i18n/numbers';
import { test, expect } from './coverage-fixture';
import { increaseSigningText } from '../src/pages/electricity-increase-signing-text';
import {
  approvedIncrease,
  contractId,
  increaseDecisionReview,
  increaseRequest,
  increaseRequestId,
  increaseStaffId,
  increaseSigningReview,
  invoiceId,
  orderId,
  otherIncreaseRequestId,
  setupElectricityQuantityIncreaseForms,
  versionId,
} from './electricity-quantity-increase-form-fixture';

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
  for (const field of await form.locator('input,textarea,button').all()) {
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
  const staffText = (key: string) => adminText(`admin.electricityIncreases.${key}`, locale);
  test(`quantity request explains single and unavailable totals (${locale})`, async ({ page }) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.originalKwh = '5';
    await page.goto(`/electricity/orders/${orderId}/increases/new`);
    const form = page.getByTestId('electricity-increase-form');
    const quantity = form.locator('#electricity-increase-kwh');
    await expect(quantity).toHaveAccessibleDescription(
      copy('electricity.increaseForm.quantityOnly').replace('{max}', formatNumber(6, locale))
    );
    await expect(quantity).toHaveValue('6');
    await expect(
      form.getByRole('status', { name: copy('electricity.increaseForm.additionalEnergy') })
    ).toContainText(`${formatNumber(1, locale)} kWh`);
    expect(state.requestWrites).toEqual([]);
    await form
      .getByRole('button', { name: copy('electricity.increase.submit'), exact: true })
      .click();
    await focusedError(quantity);
    expect(state.requestWrites).toEqual([
      {
        requestedKwh: '6',
        expectedVersionId: versionId,
        idempotencyKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
      },
    ]);
    state.originalKwh = '4';
    await page.reload();
    await expect(
      page.getByRole('status').filter({ hasText: copy('electricity.increaseForm.limitTooSmall') })
    ).toBeVisible();
    await expect(form).toHaveCount(0);
    await page
      .getByRole('link', { name: copy('electricity.increaseForm.backToOrder'), exact: true })
      .click();
    await expect(page).toHaveURL(`/electricity/orders/${orderId}`);
    await expect(
      page.getByRole('link', { name: copy('electricity.increaseForm.openRequest'), exact: true })
    ).toHaveCount(0);
    expect(state.requestWrites).toHaveLength(1);
  });
  test(`quantity request leaves an untouched suggested total without prompting (${locale})`, async ({
    page,
  }) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.originalKwh = '5';
    const order = `/electricity/orders/${orderId}`;
    await page.goto(`${order}/increases/new`);
    await expect(page.locator('#electricity-increase-kwh')).toHaveValue('6');
    await page
      .getByRole('link', { name: copy('electricity.increaseForm.backToOrder'), exact: true })
      .click();
    await expect(page).toHaveURL(order);
    expect(state.requestWrites).toEqual([]);
  });
  test(`quantity request keeps typed totals until customers choose to discard them (${locale})`, async ({
    page,
  }) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    const order = `/electricity/orders/${orderId}`;
    await page.goto(order);
    await page
      .getByRole('link', { name: copy('electricity.increaseForm.openRequest'), exact: true })
      .click();
    const quantity = page
      .getByTestId('electricity-increase-form')
      .locator('#electricity-increase-kwh');
    await expect(quantity).toHaveValue('');
    await quantity.fill(locale === 'fa' ? '۱۲' : '12');
    await page.evaluate(() => history.back());
    const prompt = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
    });
    const keep = prompt.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL(`${order}/increases/new`);
    await expect(quantity).toHaveValue('12');
    await page
      .getByRole('link', { name: copy('electricity.increaseForm.backToOrder'), exact: true })
      .click();
    await prompt.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL(order);
    expect(state.requestWrites).toEqual([]);
  });
  test(`an existing increase request cannot reopen the editor (${locale})`, async ({ page }) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.request = increaseRequest();
    await page.goto(`/electricity/orders/${orderId}/increases/sign`);
    await expect(
      page.getByText(copy('electricity.increase.status.pending'), { exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: copy('electricity.increase.sign'), exact: true })
    ).toHaveCount(0);
    await page.goto(`/electricity/orders/${orderId}/increases/new`);
    await expect(page.getByText(copy('electricity.increaseForm.requestUnavailable'))).toBeVisible();
    await expect(page.getByTestId('electricity-increase-form')).toHaveCount(0);
    await page
      .getByRole('link', { name: copy('electricity.increaseForm.backToOrder'), exact: true })
      .click();
    await expect(page).toHaveURL(`/electricity/orders/${orderId}`);
    await expect(
      page.getByText(copy('electricity.increase.requested'), { exact: false }).first()
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: copy('electricity.increaseForm.openRequest'), exact: true })
    ).toHaveCount(0);
    expect(state.requestWrites).toEqual([]);
    expect(state.signWrites).toEqual([]);
  });
  test(`quantity request and adjacent signing retain exact attempts (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    const manifest = await productionManifest();
    let releaseSchema!: () => void;
    const schemaHeld = new Promise<void>((resolve) => {
      releaseSchema = resolve;
    });
    await page.route(
      '**/' + manifest['src/lib/electricity-increase-form-schemas.ts'].file,
      async (route) => {
        await schemaHeld;
        await route.continue();
      }
    );
    await page.goto(`/electricity/orders/${orderId}`);
    const form = page.getByTestId('electricity-increase-form');
    const requestLink = page.getByRole('link', {
      name: copy('electricity.increaseForm.openRequest'),
      exact: true,
    });
    await expect(requestLink).toBeVisible();
    await expect(form).toHaveCount(0);
    await requestLink.click();
    await expect(page).toHaveURL(`/electricity/orders/${orderId}/increases/new`);
    const quantity = page.locator('#electricity-increase-kwh');
    const submit = form.getByRole('button', {
      name: copy('electricity.increase.submit'),
      exact: true,
    });
    await expect(quantity).toBeVisible();
    await expect(quantity).toHaveAccessibleDescription(
      copy('electricity.increaseForm.quantityHint')
        .replace('{min}', formatNumber(11, locale))
        .replace('{max}', formatNumber(12, locale))
    );
    const additional = form.getByRole('status', {
      name: copy('electricity.increaseForm.additionalEnergy'),
    });
    await expect(additional).toHaveText(/—/);
    await expect(quantity).toHaveAttribute('aria-required', 'true');
    await expect(quantity).not.toHaveAttribute('aria-invalid', 'true');
    await submit.click();
    await expect(submit).toBeDisabled();
    await form.dispatchEvent('submit');
    await form.dispatchEvent('submit');
    expect(state.requestWrites).toEqual([]);
    releaseSchema();
    await focusedError(quantity);
    await quantity.fill(locale === 'fa' ? '۱٬۲۰۰' : '1,200');
    await expect(quantity).toHaveValue('1200');
    await expect(additional).toHaveText(/—/);
    await submit.click();
    await focusedError(quantity);
    await expect(
      form.getByText(
        copy('electricity.increaseForm.quantityTooHigh').replace('{max}', formatNumber(12, locale)),
        { exact: true }
      )
    ).toBeVisible();
    await quantity.fill('10');
    await submit.click();
    await focusedError(quantity);
    await expect(
      form.getByText(
        copy('electricity.increaseForm.quantityTooLow').replace('{min}', formatNumber(11, locale)),
        { exact: true }
      )
    ).toBeVisible();
    expect(state.requestWrites).toEqual([]);
    const overlong = '1234567890123456789012';
    await quantity.fill(overlong);
    await expect(quantity).toHaveValue(overlong);
    await expect(additional).toHaveText(/—/);
    await quantity.fill(locale === 'fa' ? ' ۱۲ ' : ' ١٢ ');
    await expect(quantity).toHaveValue(' 12 ');
    await expect(additional).toContainText(locale === 'fa' ? '۲ kWh' : '2 kWh');
    await submit.click();
    await focusedError(quantity);
    await expect(quantity).toHaveValue(' 12 ');
    expect(state.requestWrites).toHaveLength(1);
    expect(state.requestWrites[0]).toMatchObject({
      requestedKwh: '12',
      expectedVersionId: versionId,
    });
    await expect(form).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await expect(quantity).toHaveValue(' 12 ');
    await inspectForm(page, form, 'electricity-increase-form');
    await quantity.locator('..').screenshot({
      path: info.outputPath(`increase-quantity-${locale}-${theme}.png`),
    });

    state.requestMode = 'held';
    await submit.click();
    await expect.poll(() => !!state.requestRoute).toBe(true);
    const command = state.requestWrites.at(-1)!;
    expect(command).toEqual({
      requestedKwh: '12',
      expectedVersionId: versionId,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await form.dispatchEvent('submit');
    await submit.dispatchEvent('click');
    expect(state.requestWrites).toHaveLength(2);
    await state.requestRoute!.fulfill({
      status: 201,
      json: increaseRequest(otherIncreaseRequestId),
    });
    const retry = page.getByTestId('electricity-increase-retry');
    await expect(retry).toBeEnabled();
    await expect(submit).toBeDisabled();
    await expect(
      page.getByRole('link', { name: copy('electricity.increaseForm.backToOrder'), exact: true })
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(quantity).toHaveValue(' 12 ');
    const readsBefore = state.customerReads;
    const refresh = page.getByTestId('electricity-increase-refresh');
    await expect(refresh).toHaveCount(0);
    expect(state.customerReads).toBe(readsBefore);
    await page.clock.install();
    await retry.click();
    await expect.poll(() => state.requestWrites.length).toBe(3);
    const lateRequest = state.requestRoute!;
    await page.clock.fastForward(15_001);
    await expect(retry).toBeEnabled();
    await lateRequest.fulfill({ status: 201, json: increaseRequest() }).catch(() => {});
    await expect(quantity).toHaveValue(' 12 ');
    await expect(submit).toBeDisabled();
    expect(state.customerReads).toBe(readsBefore);
    // Exact request replay returns the live row, which may have progressed to approval.
    state.request = approvedIncrease();
    state.requestMode = 'success';
    await retry.click();
    await expect(form).toHaveCount(0);
    await expect(page).toHaveURL(`/electricity/orders/${orderId}`);
    expect(state.requestWrites.slice(1)).toEqual([command, command, command]);
    const sign = page.getByRole('button', { name: copy('electricity.increase.sign'), exact: true });
    await expect(sign).toHaveCount(0);
    const openSigning = page.getByRole('link', {
      name: increaseSigningText('open', locale),
      exact: true,
    });
    await expect(openSigning).toHaveAttribute(
      'href',
      `/electricity/orders/${orderId}/increases/sign`
    );
    await openSigning.click();
    await expect(page).toHaveURL(`/electricity/orders/${orderId}/increases/sign`);
    const review = increaseSigningReview(state.request);
    const quote = page.getByRole('region', { name: copy('electricity.increase.reviewTitle') });
    const adjustmentTotal = quote
      .getByText(copy('electricity.increase.adjustment'), { exact: true })
      .locator('..');
    await expect(adjustmentTotal).toContainText(
      formatCurrencyIrr(review.data.adjustmentIrR, locale)
    );
    const contractReference = quote.getByText(contractId, { exact: true });
    await expect(contractReference).toBeHidden();
    const references = quote
      .locator('summary')
      .filter({ hasText: increaseSigningText('references', locale) });
    await references.press('Enter');
    await expect(contractReference).toBeVisible();
    await references.press('Enter');
    await expect(contractReference).toBeHidden();
    await expect(sign).toBeDisabled();
    const consent = page.getByRole('checkbox', {
      name: copy('electricity.increase.agree'),
      exact: true,
    });
    await consent.check();
    await sign.click();
    await expect.poll(() => !!state.signRoute).toBe(true);
    const signCommand = state.signWrites[0]!;
    expect(signCommand).toEqual({
      expectedAmendmentSha256: state.request.amendmentSha256,
      expectedAdjustmentIrR: review.data.adjustmentIrR,
      expectedReviewHash: review.hash,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await sign.dispatchEvent('click');
    expect(state.signWrites).toEqual([signCommand]);
    await state.signRoute!.fulfill({ status: 201, json: state.request });
    const signRetry = page.getByTestId('electricity-increase-sign-retry');
    await expect(signRetry).toBeEnabled();
    await expect(sign).toBeDisabled();
    await expect(
      page.getByRole('link', {
        name: copy('electricity.increaseForm.backToOrder'),
        exact: true,
      })
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(consent).toBeChecked();
    state.signMode = 'stepup';
    await signRetry.click();
    await expect(
      page.getByRole('link', { name: copy('electricity.increase.security'), exact: true })
    ).toBeVisible();
    await expect(consent).toBeChecked();
    await expect(signRetry).toBeEnabled();
    await expect(sign).toBeDisabled();
    state.signMode = 'success';
    await signRetry.click();
    await expect(sign).toHaveCount(0);
    expect(state.signWrites).toEqual([signCommand, signCommand, signCommand]);
    await expect(page.locator('body')).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    expect(state.request!.status).toBe('awaiting_effective_date');
    expect(state.request!.contractState).toBe('Active');
    expect(state.request).toMatchObject({
      versionId,
      adjustmentAmount: review.data.adjustmentIrR,
      signatureEvidence: {
        amendmentSha256: signCommand.expectedAmendmentSha256,
        adjustmentIrR: review.data.adjustmentIrR,
      },
      pricingSnapshot: { originalInvoiceId: invoiceId, financialReview: review },
    });
    const adjustmentId = state.request!.adjustmentInvoiceId!;
    const invoiceLink = page.locator(`a[href="/invoices/${adjustmentId}"]`);
    await expect(invoiceLink).toBeVisible();
    const original = {
      invoiceId,
      role: 'original',
      state: 'Paid',
      totalAmount: '100000',
      paidAmount: '100000',
      refundedAmount: '0',
      issuedAt: '2026-10-04T10:00:00.000Z',
      dueAt: null,
      cancelledAt: null,
      replacesInvoiceId: null,
      adjustmentForInvoiceId: null,
      explanation: null,
      lines: [],
    };
    const adjustment = {
      ...original,
      invoiceId: adjustmentId,
      role: 'adjustment',
      adjustmentKind: 'charge',
      totalAmount: review.data.adjustmentIrR,
      paidAmount: state.request!.adjustmentPaidAmount,
      adjustmentForInvoiceId: invoiceId,
    };
    await page.route(`**/api/invoices/${adjustmentId}`, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({
        json: {
          viewedInvoiceId: adjustmentId,
          originalInvoiceId: invoiceId,
          contractId,
          electricityOrderId: orderId,
          invoice: adjustment,
          chain: [original, adjustment],
          payments: [],
          bankReceipts: [],
          refunds: [],
        },
      });
    });
    await invoiceLink.click();
    await expect(page).toHaveURL(new RegExp(`/invoices/${adjustmentId}$`));
    const chain = page.getByRole('region', { name: copy('invoices.details.chain') });
    const charge = chain.getByTestId(`invoice-card-${adjustmentId}`);
    await expect(charge).toHaveAttribute('aria-current', 'page');
    await expect(
      charge.getByText(copy('invoices.details.total'), { exact: true }).locator('..')
    ).toContainText(formatCurrencyIrr(review.data.adjustmentIrR, locale));
    await expect(
      chain.getByTestId(`invoice-card-${invoiceId}`).locator(`a[href="/invoices/${invoiceId}"]`)
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: copy('invoices.details.openContract') })
    ).toHaveAttribute('href', `/contracts/${contractId}`);
  });

  test(`staff electricity increase approval recovers from a stalled acknowledgement (${locale}, ${theme})`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-10-06T08:30:00.000Z') });
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.auth.context = 'staff';
    state.auth.actor = increaseStaffId;
    state.decisionMode = 'success';
    await page.goto(`/admin/electricity-increases/${increaseRequestId}/approve`);
    const approveForm = page.getByTestId('electricity-increase-approve-form').first();
    const dateId = `increase-effective-${increaseRequestId}`;
    const dateTrigger = approveForm.locator(`#${dateId}`);
    await expect(dateTrigger).toBeEnabled();
    await dateTrigger.press('ArrowDown');
    const calendar = page.locator('[data-slot="calendar"]');
    const day = (value: string) => {
      const number = new Intl.DateTimeFormat(locale, {
        calendar: locale === 'fa' ? 'persian' : 'gregory',
        timeZone: 'UTC',
        day: 'numeric',
      }).format(new Date(`${value}T12:00:00Z`));
      return calendar
        .locator('[role=gridcell]:not([data-outside]) button')
        .filter({ hasText: new RegExp(`^${number}$`) });
    };
    await expect(day('2026-10-12')).toBeEnabled();
    await expect(day('2026-10-05')).toBeDisabled();
    await expect(day('2026-10-13')).toBeDisabled();
    await page.keyboard.press('Escape');
    const date = await manualRecordDateTime(page, dateId);
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-12T12:00'
    );
    await page.locator(`#increase-approval-reason-${increaseRequestId}`).fill('Capacity reviewed');
    const approve = approveForm.getByRole('button', {
      name: staffText('previewApproval'),
      exact: true,
    });
    await expect(date).toHaveAttribute('max', '2026-10-12');
    await expect(date).toHaveAttribute('min', '2026-10-06');
    await expect(approveForm.locator('time[datetime="2026-10-09T08:30:00.000Z"]')).toBeVisible();
    await expect(
      approveForm.locator(`#increase-effective-${increaseRequestId}-delivery-end`)
    ).toBeVisible();
    await fillManualRecordDateTime(page, dateId, '2026-10-05T12:00');
    await approve.click();
    await focusedError(date);
    await fillManualRecordDateTime(page, dateId, '2026-10-06T11:59');
    await approve.click();
    await focusedError(approveForm.locator(`#${dateId}-time`));
    expect(state.decisionPreviews).toEqual([]);
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-13T00:00'
    );
    await approve.click();
    await focusedError(date);
    await expect(
      approveForm.getByText(accountTimeInputText('beforeDeliveryEnd', locale))
    ).toBeVisible();
    expect(state.decisionPreviews).toEqual([]);
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-12T12:00'
    );
    await approve.click();
    const dialog = page.getByRole('dialog');
    await approveRiskConfirmation(page, locale, 'financial');
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.decisionWriteRoute).toBe(true);
    const stale = state.decisionWriteRoute!;
    const original = stale.request().postData();
    const captured = state.decisionWrites[0];
    expect(captured?.body.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    await page.clock.fastForward(15_001);
    const retry = page.getByRole('button', {
      name: copy('electricity.increaseDecisionForm.retryCaptured'),
      exact: true,
    });
    await expect(retry).toBeEnabled({ timeout: 2_000 });
    await expect(dialog).toHaveCount(0);
    await expectManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-12T12:00'
    );
    await expect(approve).toBeDisabled();
    expect(state.decisionWrites).toEqual([captured]);
    await stale.fulfill({ status: 403, json: { error: 'AUTHZ:FORBIDDEN' } }).catch(() => {});
    await expect(retry).toBeEnabled();
    state.decisionWriteMode = 'success';
    await retry.click();
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
    const replay = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url() === stale.request().url()
    );
    await dialog.locator('button[type=submit]').click();
    expect((await replay).postData()).toBe(original);
    await expect(dialog).toHaveCount(0);
    await expect(date).toHaveCount(0);
    await expect(page.getByText(staffText('approvalRecorded'), { exact: true })).toBeVisible();
    expect(state.decisionWrites).toEqual([captured, captured]);
    expect(state.decisionPreviews).toHaveLength(1);
  });

  test(`staff increase draft stays until staff choose to discard it (${locale}, ${theme})`, async ({
    page,
  }) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.auth.context = 'staff';
    state.auth.actor = increaseStaffId;
    const record = `/admin/electricity-increases/${increaseRequestId}`;
    const back = page.getByRole('link', { name: staffText('backToRequest'), exact: true });
    const queue = page.getByRole('link', { name: staffText('backToQueue'), exact: true });
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keep = leave.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });

    for (const decision of ['approve', 'reject'] as const) {
      const approving = decision === 'approve';
      await page.goto(`${record}/${decision}`);
      const form = page.getByTestId(`electricity-increase-${decision}-form`);
      const note = form.getByRole('textbox', {
        name: staffText(approving ? 'approvalReason' : 'reason'),
        exact: true,
      });
      const dateId = `increase-effective-${increaseRequestId}`;
      const start = '2026-10-11T12:00';
      const openEditor = page.getByRole('link', {
        name: staffText(approving ? 'prepareApproval' : 'reject'),
        exact: true,
      });
      await expect(form.locator('textarea, input').first()).toHaveAttribute(
        'id',
        `increase-${approving ? 'approval-' : ''}reason-${increaseRequestId}`
      );
      if (approving) await fillManualRecordDateTime(page, dateId, start);
      const preview = form.getByRole('button', {
        name: staffText(approving ? 'previewApproval' : 'previewRejection'),
        exact: true,
      });
      const longReason = `  ${'ر'.repeat(1001)}  `;
      await note.fill(longReason);
      await expect(note).toHaveAttribute('aria-invalid', 'true');
      await expect(note).toHaveAccessibleDescription(
        increaseDecisionText('electricity.increaseDecisionForm.reasonInvalid', locale)
      );
      await preview.click();
      await focusedError(note);
      await expect(note).toHaveValue(longReason);
      expect(state.decisionPreviews).toHaveLength(0);
      await note.fill('Capacity reviewed for the requested period.');
      await expect(preview).toBeInViewport();

      await back.click();
      await expect(page).toHaveURL(record);
      await queue.click();
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      await expect(page).toHaveURL(record);
      await openEditor.click();
      await expect(note).toHaveValue('Capacity reviewed for the requested period.');
      if (approving) {
        await manualRecordDateTime(page, dateId);
        await expectManualRecordDateTime(page, dateId, start);
      }

      await back.click();
      await queue.click();
      await leave
        .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
        .click();
      await expect(page).toHaveURL(/\/admin\/electricity-increases$/);
      await page.getByRole('link', { name: new RegExp(increaseRequestId) }).click();
      await expect(page).toHaveURL(record);
      await openEditor.click();
      await expect(note).toHaveValue('');
      if (approving) {
        await manualRecordDateTime(page, dateId);
        await expectManualRecordDateTime(page, dateId, '');
      }
    }
    expect(state.decisionPreviews).toHaveLength(0);
    expect(state.decisionWrites).toHaveLength(0);
  });

  test(`staff increase date and rejection forms preserve bound decisions (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const state = await setupElectricityQuantityIncreaseForms(page, locale, theme === 'dark');
    state.auth.context = 'staff';
    state.auth.actor = increaseStaffId;
    state.decisionMode = 'conflict';
    await page.goto(`/admin/electricity-increases/${increaseRequestId}/approve`);
    const approveForm = page.getByTestId('electricity-increase-approve-form');
    const rejectForm = page.getByTestId('electricity-increase-reject-form');
    const date = await manualRecordDateTime(page, `increase-effective-${increaseRequestId}`);
    const approvalReason = page.locator(`#increase-approval-reason-${increaseRequestId}`);
    const number = (value: number) =>
      formatNumber(value, locale, { numberStyle: locale === 'fa' ? 'persian' : 'western' });
    await expect(date).not.toHaveAttribute('aria-required', 'true');
    await expect(approvalReason).toHaveAttribute('aria-required', 'true');
    await approvalReason.fill('  Capacity reviewed  ');
    await expect(approvalReason.locator('..').locator('bdi')).toHaveText(
      `${number('Capacity reviewed'.length)} / ${number(1000)}`
    );
    await expect(approvalReason).toHaveAccessibleDescription(
      `${editorText('approvalReasonUse', locale)} ${editorText('approvalExample', locale)}`
    );
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-12T12:00'
    );
    const approve = approveForm.getByRole('button', {
      name: staffText('previewApproval'),
      exact: true,
    });
    await approve.click();
    await expect(page.getByRole('alert')).toContainText(staffText('reviewError'));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(date).not.toHaveAttribute('aria-invalid', 'true');
    await expectManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-12T12:00'
    );
    expect(state.decisionPreviews).toHaveLength(1);
    expect(state.decisionPreviews[0]!.body).toEqual({
      effectiveFrom: '2026-10-12T08:30:00.000Z',
      reason: 'Capacity reviewed',
    });
    await expect(rejectForm).toHaveCount(0);
    await expect(approveForm).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await inspectForm(page, approveForm, 'electricity-increase-approve-form');
    await date
      .locator('..')
      .screenshot({ path: info.outputPath(`increase-date-${locale}-${theme}.png`) });

    // Editing during a read-only preview fences its old result and keeps the new date.
    state.decisionMode = 'held';
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-09T12:00'
    );
    await approve.click();
    await expect.poll(() => !!state.decisionRoute).toBe(true);
    const staleRoute = state.decisionRoute!;
    const stalePreview = state.decisionPreviews.at(-1)!;
    await fillManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-10T12:00'
    );
    await staleRoute.fulfill({
      json: increaseDecisionReview(state.rows[0]!, 'approve', stalePreview.body),
    });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(approve).toBeEnabled();
    await expectManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-10T12:00'
    );
    state.decisionRoute = undefined;
    await approve.click();
    await expect.poll(() => !!state.decisionRoute).toBe(true);
    const capturedPreview = state.decisionPreviews.at(-1)!;
    const previewCount = state.decisionPreviews.length;
    await approveForm.dispatchEvent('submit');
    await approve.dispatchEvent('click');
    expect(state.decisionPreviews).toHaveLength(previewCount);
    await state.decisionRoute!.fulfill({
      json: increaseDecisionReview(state.rows[0]!, 'approve', capturedPreview.body),
    });
    let dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(staffText('reviewTitle'));
    for (const term of [
      'contractedQuantity',
      'requestedQuantity',
      'increment',
      'requestedStart',
      'amendmentStart',
    ]) {
      await expect(dialog.getByText(staffText(term), { exact: true })).toBeVisible();
    }
    await approveRiskConfirmation(page, locale, 'financial');
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.decisionWriteRoute).toBe(true);
    const approvalCommand = state.decisionWrites[0]!;
    expect(approvalCommand).toEqual({
      id: increaseRequestId,
      action: 'approve',
      body: {
        effectiveFrom: capturedPreview.body.effectiveFrom,
        reason: capturedPreview.body.reason,
        expectedReviewHash: 'a'.repeat(64),
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    });
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.decisionWrites).toEqual([approvalCommand]);
    await state.decisionWriteRoute!.fulfill({ status: 201, json: {} });
    await expect(dialog).toHaveCount(0);
    const retry = page.getByRole('button', {
      name: copy('electricity.increaseDecisionForm.retryCaptured'),
      exact: true,
    });
    await expect(retry).toBeEnabled();
    await expectManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-10T12:00'
    );
    const refresh = page.getByRole('button', { name: staffText('refresh'), exact: true });
    await expect(refresh).toBeDisabled();
    const back = page.getByRole('link', { name: staffText('backToRequest'), exact: true });
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await back.dispatchEvent('click');
    await expectManualRecordDateTime(
      page,
      `increase-effective-${increaseRequestId}`,
      '2026-10-10T12:00'
    );
    state.decisionWriteMode = 'success';
    await retry.click();
    dialog = page.getByRole('dialog');
    await approveRiskConfirmation(page, locale, 'financial');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(date).toHaveCount(0);
    expect(state.decisionPreviews).toHaveLength(previewCount);
    expect(state.decisionWrites).toEqual([approvalCommand, approvalCommand]);

    const queue = page.getByRole('link', { name: staffText('backToQueue'), exact: true });
    const rejectLink = page.getByRole('link', { name: staffText('reject'), exact: true });
    await back.click();
    await queue.click();
    await page.getByRole('link', { name: new RegExp(otherIncreaseRequestId) }).click();
    await rejectLink.click();
    const reason = page.locator(`#increase-reason-${otherIncreaseRequestId}`);
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await expect(reason).toHaveValue('');
    const reject = rejectForm.getByRole('button', {
      name: staffText('previewRejection'),
      exact: true,
    });
    await reason.fill('  ');
    await reject.click();
    await focusedError(reason);
    await expect(reason.locator('..').locator('bdi')).toHaveText(`${number(0)} / ${number(1000)}`);
    expect(state.decisionPreviews).toHaveLength(previewCount);
    const declineReason = 'Rejection <script> explanation\nThe contracted quantity stays the same.';
    await reason.fill(`  ${declineReason}  `);
    await expect(reason).toHaveAccessibleDescription(
      `${editorText('declineReasonUse', locale)} ${editorText('declineExample', locale)}`
    );
    state.decisionMode = 'owned';
    await reject.click();
    await focusedError(reason);
    await expect(reason).toHaveValue(`  ${declineReason}  `);
    await expect(rejectForm).not.toContainText('PRIVATE_SERVER_VALIDATION_TEXT');
    await inspectForm(page, rejectForm, 'electricity-increase-reject-form');
    await reason
      .locator('..')
      .screenshot({ path: info.outputPath(`increase-reason-${locale}-${theme}.png`) });
    state.decisionMode = 'success';
    await reject.click();
    dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Rejection <script> explanation');
    const displayedReason = dialog.locator('dd span[dir=auto]');
    await expect(displayedReason).toHaveCSS('white-space', 'pre-wrap');
    expect(await displayedReason.textContent()).toBe(declineReason);
    await expect(dialog.getByText(staffText('amendmentStart'), { exact: true })).toHaveCount(0);
    await expect(dialog.locator('script')).toHaveCount(0);
    await approveRiskConfirmation(page, locale, 'both');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(reason).toHaveCount(0);
    await expect(page.getByText(staffText('rejectionRecorded'), { exact: true })).toBeVisible();
    expect(state.decisionWrites.at(-1)).toMatchObject({
      id: otherIncreaseRequestId,
      action: 'reject',
      body: {
        reason: declineReason,
        expectedReviewHash: 'a'.repeat(64),
      },
    });
    // A fresh denied queue read withdraws every retained private row/draft.
    state.rows = [increaseRequest()];
    await back.click();
    await queue.click();
    await page.getByRole('link', { name: new RegExp(increaseRequestId) }).click();
    await rejectLink.click();
    await page.locator(`#increase-reason-${increaseRequestId}`).fill('PRIVATE_WITHDRAWN_REASON');
    state.queueDenied = true;
    await refresh.click();
    await expect(page.getByTestId('electricity-increase-reject-form')).toHaveCount(0);
    await expect(page.locator('main[data-area=admin]')).not.toContainText(
      'PRIVATE_WITHDRAWN_REASON'
    );
    await expect(page.locator('main[data-area=admin]')).toContainText(staffText('forbidden'));
  });
}
