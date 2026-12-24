import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ErrorCodes } from '@barghsa/shared/errors';
import { t } from '@barghsa/i18n/app';
import { contractText } from '@barghsa/i18n/contracts';
import { feedbackText } from '@barghsa/i18n/feedback';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tContractReviewSignature } from '@barghsa/i18n/contract-review-signature';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { documentUploadPolicy } from '../src/test/document-list-fixtures.js';
import {
  setupContractReviewSignatures,
  contractId,
  otherContract,
  reviewVersion,
  acceptedVersion,
  amendmentVersion,
  originalDocument,
  signedDocument,
  amendmentSignedDocument,
  jsonbOrder,
} from './contract-review-signature-form-fixture';

const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
async function focusedError(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-message/);
}
async function inspect(page: Page, region: Locator, selector: string, button: Locator) {
  const focused = await page.evaluate(() => document.activeElement?.id);
  await button.hover();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focused);
  expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await region
    .locator('input:not([aria-hidden=true]):not([type=hidden]),textarea,select,button')
    .all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function fieldCapture(field: Locator, path: string) {
  const region = field.locator('xpath=ancestor::*[@data-slot="form-item"][1]');
  await region.scrollIntoViewIfNeeded();
  await region.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 180));
  await region.screenshot({ path });
}
async function outcomeCapture(page: Page, region: Locator, path: string) {
  const total = region.locator(':scope > dl').first(),
    notice = region.locator(':scope > div').first();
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
  const held = new Promise<void>((resolve) => (release = resolve));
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
  const copy = (key: string) => tContractReviewSignature(key, locale);
  for (const staff of [true, false]) {
    test(`${staff ? 'staff' : 'customer'} can return from an unavailable contract operation (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const { state } = await setupContractReviewSignatures(page, locale, staff);
      const manifest = await productionManifest();
      await page.route('**/' + manifest['src/components/ContractDetail.tsx'].file, (route) =>
        route.abort('failed')
      );
      const record = staff ? `/admin/contracts/${contractId}` : `/contracts/${contractId}`;
      const operation = staff
        ? `request-changes/${reviewVersion}`
        : `record-signature/${acceptedVersion}`;
      const filters = staff ? '?state=AwaitingStaffReview' : '?q=BR-2048';
      await page.goto(`${record}/${operation}${filters}`);
      const notice = page
        .getByRole('alert')
        .filter({ hasText: feedbackText('chunkTitle', locale) });
      await expect(notice).toBeVisible();
      await notice.getByRole('link', { name: word('backToContract'), exact: true }).click();
      await expect(page).toHaveURL(record + filters);
      const queue = staff ? '/admin/contracts' : '/contracts';
      const back = page.getByRole('link', { name: word('backToContracts'), exact: true });
      await expect(back).toBeVisible();
      await back.click();
      await expect(page).toHaveURL(queue + filters);
      expect(state.writes).toEqual([]);
    });
  }

  const rowName = (number: number) =>
    `${word('electricity')} · ${word('version')} ${number.toLocaleString(locale)}`;
  const panel = (page: Page) => page.locator('#contract-signature');
  const dialog = (page: Page) => page.getByRole('dialog');
  const confirm = (page: Page) => dialog(page).locator('button[type=submit]');
  const approveSignatureReview = async (page: Page) => {
    await expect(confirm(page)).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'financial');
  };
  const cancel = (page: Page) =>
    dialog(page).getByRole('button', { name: t('team.cancel', locale), exact: true });
  const original = (page: Page) => page.locator('#signature-original');
  const signed = (page: Page) => page.locator('#signature-signed');
  const acknowledgement = (page: Page) => page.locator('#signature-acknowledgement');
  const requestForm = (page: Page) => page.getByTestId('contract-signature-request-form');
  const recordForm = (page: Page) => page.getByTestId('contract-signature-record-form');
  const fileOption = (page: Page, name: string) => page.getByRole('option', { name, exact: true });
  async function chooseFile(page: Page, field: Locator, name: string) {
    await field.fill(name);
    await fileOption(page, name).click();
    await expect(field).toHaveValue(name);
  }
  async function clearFile(form: Locator) {
    await form.getByRole('button', { name: copy('clearSigningDocument') }).click();
  }
  async function openSigning(page: Page, request: boolean, version = acceptedVersion) {
    const action = page.getByRole('link', {
      name: word(request ? 'prepareSignature' : 'recordSignature'),
      exact: true,
    });
    const prefix = new URL(page.url()).pathname.startsWith('/admin/')
      ? '/api/admin/contracts'
      : '/api/contracts';
    const [view] = await Promise.all([
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === prefix + '/' + contractId + '/signature' &&
          url.searchParams.get('versionId') === version
        );
      }),
      action.click(),
    ]);
    expect(view.ok()).toBe(true);
    await expect(page).toHaveURL(
      new RegExp(
        `/contracts/${contractId}/${request ? 'signature-request' : 'record-signature'}/${version}`
      )
    );
    await expect((request ? recordForm : requestForm)(page)).toHaveCount(0);
  }
  async function open(page: Page, staff: boolean, number: number) {
    await page.goto(staff ? '/admin/contracts' : '/contracts');
    await page.getByRole('link', { name: rowName(number), exact: true }).click();
  }
  async function financialDisclosure(page: Page, amendment: boolean, signedName: string | null) {
    const region = dialog(page).getByRole('region', { name: word('financialReview'), exact: true });
    await expect(region).toContainText('Contract buyer');
    await expect(region).toContainText(word('paymentNow'));
    await expect(region).toContainText(
      formatCurrencyIrr('0', locale, locale === 'fa' ? 'persian' : 'western')
    );
    await expect(region).toContainText(word('financialReviewNotice'));
    await expect(dialog(page)).toContainText('Published contract terms');
    await expect(dialog(page)).toContainText(
      formatCurrencyIrr('9007199254740993', locale, locale === 'fa' ? 'persian' : 'western')
    );
    await expect(dialog(page)).toContainText('Delivery before commissioning');
    await expect(dialog(page)).toContainText('Commissioning after delivery');
    await expect(dialog(page)).toContainText(
      amendment ? 'approved-amendment.pdf' : 'approved-original.pdf'
    );
    await expect(dialog(page)).toContainText((amendment ? 'e' : 'b').repeat(64));
    if (signedName) await expect(dialog(page)).toContainText(signedName);
    return region;
  }

  test(`a missing signed copy opens the matching upload and preserves access to older approved files (${locale})`, async ({
    page,
  }) => {
    const fixture = await setupContractReviewSignatures(page, locale, false);
    let olderFiles = false;
    let uploadWrites = 0;
    await page.route('**/api/upload/policy/contract', (request) =>
      request.fulfill({ json: documentUploadPolicy('contract') })
    );
    await page.route('**/api/documents', (request) => {
      uploadWrites++;
      return request.fulfill({ status: 500, json: {} });
    });
    const cursor = '2026-09-21T09:00:45.678Z';
    const requestedCursors: (string | null)[] = [];
    await page.route('**/api/documents?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      const before = query.get('before');
      requestedCursors.push(before);
      expect(query.get('contractVersionId')).toBe(acceptedVersion);
      return route.fulfill({
        json: {
          documents: before ? fixture.documents.filter((file) => file.id === signedDocument) : [],
          nextBefore: olderFiles && !before ? cursor : null,
        },
      });
    });
    const route = `/contracts/${contractId}/record-signature/${acceptedVersion}`;
    await page.goto(route);
    const empty = panel(page).getByRole('heading', {
      name: copy('signedCopyMissing'),
      exact: true,
    });
    await expect(empty).toBeVisible();
    await expect(recordForm(page)).toHaveCount(0);
    await panel(page)
      .getByRole('link', { name: word('uploadSigned'), exact: true })
      .click();
    await expect(page).toHaveURL(`/contracts/${contractId}/upload-signed/${acceptedVersion}`);
    await expect(
      page.getByRole('heading', { name: word('uploadSigned'), exact: true })
    ).toBeVisible();
    const editor = page.locator('[data-slot="contract-attachment"]');
    const file = editor.locator('input[type=file]');
    await expect(file).toBeEnabled();
    await file.setInputFiles({
      name: 'signed-draft.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    });
    await expect(editor.getByText('signed-draft.pdf', { exact: true })).toBeVisible();
    await page.evaluate(() => window.history.back());
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(empty).toBeVisible();
    expect(uploadWrites).toBe(0);
    olderFiles = true;
    await panel(page)
      .getByRole('button', { name: word('refresh'), exact: true })
      .click();
    await expect(empty).toHaveCount(0);
    await panel(page)
      .getByRole('button', { name: word('next'), exact: true })
      .click();
    await chooseFile(page, signed(page), 'approved-signed.png');
    expect(requestedCursors.filter(Boolean)).toEqual([cursor]);
    expect(fixture.state.previews).toEqual([]);
    expect(fixture.state.writes).toEqual([]);
  });

  test(`missing originals link to the correct original or amendment upload (${locale})`, async ({
    page,
  }) => {
    const fixture = await setupContractReviewSignatures(page, locale, true);
    fixture.revisedPublishedAccepted();
    fixture.pendingAmendment();
    await page.route('**/api/admin/documents?*', (route) =>
      route.fulfill({ json: { documents: [], nextBefore: null } })
    );
    for (const [version, label, action] of [
      [acceptedVersion, 'uploadOriginal', 'upload-original'],
      [amendmentVersion, 'uploadAmendment', 'upload-amendment'],
    ] as const) {
      fixture.state.status = version === acceptedVersion ? 'Accepted' : 'Signed';
      await page.goto(`/admin/contracts/${contractId}/signature-request/${version}`);
      await expect(
        panel(page).getByRole('heading', { name: copy('originalMissing'), exact: true })
      ).toBeVisible();
      await expect(requestForm(page)).toHaveCount(0);
      await panel(page)
        .getByRole('link', { name: word(label), exact: true })
        .click();
      await expect(page).toHaveURL(`/admin/contracts/${contractId}/${action}/${version}`);
      await expect(page.getByRole('heading', { name: word(label), exact: true })).toBeVisible();
    }
    expect(fixture.state.previews).toEqual([]);
    expect(fixture.state.writes).toEqual([]);
  });

  test(`staff change review and original/amendment signing preserve exact commands (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const fixture = await setupContractReviewSignatures(page, locale, true);
    const { state, error, persist } = fixture;
    const release = await holdSchema(page);
    const reason = page.locator('#contract-change-reason'),
      reasonForm = page.getByTestId('contract-request-changes-form');
    const reasonSubmit = reasonForm.locator('button[type=submit]');
    const correctionEntry = page.getByRole('link', { name: word('request-changes'), exact: true });
    const correctionsBack = page.getByRole('link', { name: word('backToContract'), exact: true });
    await page.goto(`/admin/contracts/${contractId}/request-changes/${acceptedVersion}`);
    await expect(
      page.getByRole('status').filter({ hasText: copy('changeUnavailable') })
    ).toBeVisible();
    await expect(reasonForm).toHaveCount(0);
    expect(state.writes).toEqual([]);
    state.holdRead = true;
    await open(page, true, 1);
    await expect.poll(() => !!state.heldRead).toBe(true);
    const oldRead = state.heldRead!;
    state.holdRead = false;
    const back = page.getByRole('link', { name: word('backToContracts'), exact: true });
    await back.click();
    await page.getByRole('link', { name: rowName(8), exact: true }).click();
    await correctionEntry.click();
    await expect(page).toHaveURL(new RegExp(`/admin/contracts/${otherContract}/request-changes/`));
    await expect(reason).toBeEnabled();
    await expect(reason).toHaveAccessibleName(word('reason'));
    await expect(reason).toHaveAttribute('aria-required', 'true');
    await reason.fill('Fresh private review draft');
    await expect(reason).toHaveAccessibleDescription(
      `${copy('reasonHelp')} ${copy('reasonExample')}`
    );
    await error(oldRead, 403, ErrorCodes.AUTHZ_FORBIDDEN.code);
    await expect(reason).toHaveValue('Fresh private review draft');
    await correctionsBack.click();
    await expect(page).toHaveURL(`/admin/contracts/${otherContract}`);
    await back.click();
    await page.getByRole('link', { name: rowName(1), exact: true }).click();
    await correctionEntry.click();
    await expect(page).toHaveURL(`/admin/contracts/${contractId}/request-changes/${reviewVersion}`);
    const terms = page.locator('summary').filter({ hasText: word('terms') });
    await expect(page.getByText('Published contract terms', { exact: true })).toBeHidden();
    await terms.click();
    await expect(page.getByText('Published contract terms', { exact: true })).toBeVisible();
    await terms.click();
    await expect(reason).toBeEnabled();
    await reason.focus();
    await reason.fill('x'.repeat(1001));
    // Native blur starts the deferred resolver before duplicate native submit events.
    await reason.blur();
    await reasonForm.dispatchEvent('submit');
    await expect(reasonSubmit).toBeDisabled();
    await reasonForm.dispatchEvent('submit');
    expect(state.writes).toEqual([]);
    release();
    await focusedError(reason);
    await expect(page.locator('#contracts-number')).toHaveCount(0);
    await expect(reasonForm).toContainText(copy('reasonHelp'));
    await inspect(page, reasonForm, '[data-testid="contract-request-changes-form"]', reasonSubmit);
    await fieldCapture(reason, info.outputPath(`contract-staff-fields-${locale}-${theme}.png`));
    await reason.fill('  Revise the delivery milestones  ');
    state.writeMode = 'held';
    await reasonSubmit.click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText('Revise the delivery milestones');
    await expect(dialog(page)).toContainText(copy('changeReviewHelp'));
    await confirm(page).click();
    await expect.poll(() => !!state.heldWrite).toBe(true);
    await error(state.heldWrite!, 400, ErrorCodes.VALIDATION_INPUT_INVALID.code, ['reason']);
    await expect(dialog(page)).toHaveCount(0);
    await focusedError(reason);
    await expect(reason).toHaveValue('  Revise the delivery milestones  ');
    await expect(reasonForm).not.toContainText('PRIVATE_CONTRACT_SERVER_TEXT');
    state.heldWrite = undefined;
    state.needsStepUp = true;
    await reasonSubmit.click();
    await page.clock.install();
    await confirm(page).click();
    await dialog(page).locator('input[type=password]').fill('Contract-password');
    await confirm(page).click();
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const captured = state.writes.at(-1)!;
    expect(captured.body).toEqual({
      expectedVersionId: reviewVersion,
      idempotencyKey: expect.stringMatching(keyPattern),
      reason: 'Revise the delivery milestones',
    });
    expect(captured.body).not.toHaveProperty('expectedReviewHash');
    const receipt = persist(captured);
    expect(receipt).not.toHaveProperty('history');
    expect(receipt.currentVersion).not.toHaveProperty('history');
    const heldChanges = state.heldWrite!;
    await page.clock.fastForward(15_001);
    const retry = page.getByTestId('contract-review-retry');
    await expect(retry).toBeEnabled();
    await heldChanges.fulfill({ json: receipt }).catch(() => {});
    await expect(reason).toBeDisabled();
    const before = page.url();
    await expect(page.getByRole('link', { name: rowName(8), exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: word('uploadSigned'), exact: true })).toHaveCount(
      0
    );
    for (const upload of await page
      .getByRole('button', { name: word('uploadSigned'), exact: true })
      .all())
      await expect(upload).toBeDisabled();
    const reads = state.reads.length;
    await correctionsBack.dispatchEvent('click');
    await expect(page).toHaveURL(before);
    for (const refresh of await page
      .getByRole('button', { name: word('refresh'), exact: true })
      .all())
      await refresh.dispatchEvent('click');
    await reasonForm.dispatchEvent('submit');
    expect(state.reads).toHaveLength(reads);
    // Another authorized workflow progresses the source; the durable saved write result is still original.
    fixture.revisedPublishedAccepted();
    state.writeMode = 'rejected';
    await retry.click();
    await confirm(page).click();
    await expect(dialog(page).getByRole('alert').first()).toBeVisible();
    await cancel(page).click();
    await expect(retry).toBeEnabled();
    await expect(reason).toBeDisabled();
    state.writeMode = 'success';
    await retry.click();
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: copy('changeRecorded') })
    ).toBeVisible();
    await expect(reasonForm).toHaveCount(0);
    await correctionsBack.click();
    await expect(back).toBeVisible();
    await expect(requestForm(page)).toHaveCount(0);
    await openSigning(page, true);
    await expect(original(page)).toBeEnabled();
    expect(state.effects).toBe(1);
    for (const command of state.writes.slice(1)) expect(command.raw).toBe(captured.raw);
    expect(state.verifications).toEqual([{ password: 'Contract-password' }]);
    expect(
      state.writes.slice(2).every((command) => command.csrf === 'contract-signature-rotated')
    ).toBe(true);
    await original(page).click();
    await expect(fileOption(page, 'approved-original.pdf')).toBeVisible();
    await expect(fileOption(page, 'ineligible-original.png')).toHaveCount(0);
    await original(page).press('Escape');
    await requestForm(page).dispatchEvent('submit');
    await focusedError(original(page));
    await chooseFile(page, original(page), 'approved-original.pdf');
    await expect(original(page)).toHaveAccessibleDescription(/PDF/);
    state.previewMode = 'owned';
    await requestForm(page).locator('button[type=submit]').click();
    await focusedError(original(page));
    await expect(original(page)).toHaveValue('approved-original.pdf');
    await expect(panel(page)).not.toContainText('PRIVATE_CONTRACT_SERVER_TEXT');
    for (const mode of ['mixed', 'foreign', 'checksum'] as const) {
      state.previewMode = mode;
      const count = state.previews.length + 1;
      await requestForm(page).locator('button[type=submit]').click();
      await expect.poll(() => state.previews.length).toBe(count);
      await expect(requestForm(page).locator('button[type=submit]')).toBeEnabled();
      await expect(dialog(page)).toHaveCount(0);
    }
    state.previewMode = 'held';
    await requestForm(page).locator('button[type=submit]').click();
    await expect.poll(() => !!state.heldPreview).toBe(true);
    const oldInput = state.previews.at(-1)!.body;
    await clearFile(requestForm(page));
    await state.heldPreview!.fulfill({ json: fixture.financialReview(oldInput) });
    await expect(requestForm(page).locator('button[type=submit]')).toBeEnabled();
    await expect(dialog(page)).toHaveCount(0);
    await chooseFile(page, original(page), 'approved-original.pdf');
    state.previewMode = 'success';
    await requestForm(page).locator('button[type=submit]').click();
    await financialDisclosure(page, false, null);
    expect(state.previews.at(-1)!.body).toEqual({
      action: 'request',
      expectedVersionId: acceptedVersion,
      originalDocumentId: originalDocument,
      expectedRequestId: null,
    });
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await openSigning(page, false);
    await expect(signed(page)).toBeEnabled();
    await expect(acknowledgement(page)).toBeDisabled();
    await expect(acknowledgement(page)).toHaveAccessibleDescription(
      copy('acknowledgementChooseFile')
    );
    await chooseFile(page, signed(page), 'approved-signed.png');
    await acknowledgement(page).check();
    await recordForm(page).locator('button[type=submit]').click();
    await financialDisclosure(page, false, 'approved-signed.png');
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toContainText('approved-signed.png');
    expect(state.status).toBe('Signed');
    await correctionsBack.click();
    fixture.pendingAmendment();
    await page
      .getByRole('region', { name: word('terms'), exact: true })
      .getByRole('button', { name: word('refresh'), exact: true })
      .first()
      .click();
    await page.getByRole('button', { name: word('amendmentReview'), exact: true }).click();
    await openSigning(page, true, amendmentVersion);
    await expect(original(page)).toBeEnabled();
    await original(page).click();
    await expect(fileOption(page, 'approved-amendment.pdf')).toBeVisible();
    await expect(fileOption(page, 'approved-original.pdf')).toHaveCount(0);
    await chooseFile(page, original(page), 'approved-amendment.pdf');
    await requestForm(page).locator('button[type=submit]').click();
    await financialDisclosure(page, true, null);
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await openSigning(page, false, amendmentVersion);
    await expect(signed(page)).toBeEnabled();
    await chooseFile(page, signed(page), 'approved-amendment-signed.png');
    await acknowledgement(page).check();
    state.writeMode = 'held';
    state.heldWrite = undefined;
    await recordForm(page).locator('button[type=submit]').click();
    const outcome = await financialDisclosure(page, true, 'approved-amendment-signed.png');
    await approveSignatureReview(page);
    await inspect(page, outcome, '[role="dialog"]', confirm(page));
    await outcomeCapture(
      page,
      outcome,
      info.outputPath(`contract-staff-outcome-${locale}-${theme}.png`)
    );
    await confirm(page).click();
    await dialog(page).locator('form').dispatchEvent('submit');
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const amendmentCommand = state.writes.at(-1)!;
    const amendmentReceipt = persist(amendmentCommand);
    expect(amendmentCommand.body).toMatchObject({
      expectedVersionId: amendmentVersion,
      signedDocumentId: amendmentSignedDocument,
      requestId: state.requests.get(amendmentVersion)!.id,
      expectedReviewHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    const count = state.writes.length;
    const malformed = structuredClone(amendmentReceipt);
    malformed.versionId = acceptedVersion;
    await state.heldWrite!.fulfill({ json: malformed });
    const signatureRetry = page.getByTestId('contract-signature-retry');
    await expect(signatureRetry).toBeEnabled();
    await expect(signed(page)).toBeDisabled();
    await expect(panel(page)).toContainText('approved-amendment.pdf');
    await expect(acknowledgement(page)).toBeChecked();
    state.writeMode = 'success';
    await signatureRetry.click();
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(state.writes).toHaveLength(count + 1);
    expect(state.writes.at(-1)!.raw).toBe(amendmentCommand.raw);
    await expect(panel(page).getByRole('status')).toContainText('approved-amendment-signed.png');
    expect(state.currentVersion).toBe(amendmentVersion);
    expect(state.status).toBe('Signed');
    expect(state.effects).toBe(5);
  });

  test(`customer signed image requires acknowledgement and retains an uncertain command (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const fixture = await setupContractReviewSignatures(page, locale, false),
      { state } = fixture;
    const release = await holdSchema(page);
    await open(page, false, 2);
    await expect(requestForm(page)).toHaveCount(0);
    await expect(original(page)).toHaveCount(0);
    await openSigning(page, false);
    const initialView = fixture.signingView(acceptedVersion);
    expect(initialView.request).not.toHaveProperty('requestedBy');
    expect(initialView.canRequest).toBe(false);
    await signed(page).focus();
    await expect(signed(page)).toHaveValue('');
    await expect(acknowledgement(page)).toBeDisabled();
    await recordForm(page).dispatchEvent('submit');
    await expect(recordForm(page).locator('button[type=submit]')).toBeDisabled();
    await recordForm(page).dispatchEvent('submit');
    expect(state.previews).toEqual([]);
    release();
    await focusedError(signed(page));
    await chooseFile(page, signed(page), 'approved-signed.png');
    await expect(signed(page)).toHaveAccessibleDescription(/PNG/);
    await recordForm(page).locator('button[type=submit]').click();
    await focusedError(acknowledgement(page));
    await expect(signed(page)).toHaveValue('approved-signed.png');
    await acknowledgement(page).check();
    state.previewMode = 'owned';
    await recordForm(page).locator('button[type=submit]').click();
    await focusedError(signed(page));
    await expect(acknowledgement(page)).toBeChecked();
    await signed(page).fill('PNG');
    await expect(fileOption(page, 'approved-signed.png')).toBeVisible();
    await signed(page).fill('no-matching-file');
    await expect(page.getByText(copy('noMatchingSigningDocuments'), { exact: true })).toBeVisible();
    await signed(page).press('Escape');
    await expect(signed(page)).toHaveValue('approved-signed.png');
    await expect(acknowledgement(page)).toBeChecked();
    await expect(panel(page)).not.toContainText('PRIVATE_CONTRACT_SERVER_TEXT');
    await inspect(
      page,
      recordForm(page),
      '[data-testid="contract-signature-record-form"]',
      recordForm(page).locator('button[type=submit]')
    );
    await fieldCapture(
      signed(page),
      info.outputPath(`contract-customer-fields-${locale}-${theme}.png`)
    );
    state.previewMode = 'held';
    await recordForm(page).locator('button[type=submit]').click();
    await expect.poll(() => !!state.heldPreview).toBe(true);
    const oldInput = state.previews.at(-1)!.body;
    await clearFile(recordForm(page));
    await state.heldPreview!.fulfill({ json: fixture.financialReview(oldInput) });
    await expect(recordForm(page).locator('button[type=submit]')).toBeEnabled();
    await expect(dialog(page)).toHaveCount(0);
    await expect(acknowledgement(page)).toBeDisabled();
    await expect(acknowledgement(page)).not.toBeChecked();
    await chooseFile(page, signed(page), 'approved-signed.png');
    await acknowledgement(page).check();
    state.previewMode = 'success';
    state.writeMode = 'held';
    state.needsStepUp = true;
    await recordForm(page).locator('button[type=submit]').click();
    const outcome = await financialDisclosure(page, false, 'approved-signed.png');
    await approveSignatureReview(page);
    await inspect(page, outcome, '[role="dialog"]', confirm(page));
    await outcomeCapture(
      page,
      outcome,
      info.outputPath(`contract-customer-outcome-${locale}-${theme}.png`)
    );
    expect(state.previews.at(-1)!.body).toEqual({
      action: 'record',
      expectedVersionId: acceptedVersion,
      signedDocumentId: signedDocument,
      requestId: initialView.request!.id,
    });
    await page.clock.install();
    await confirm(page).click();
    await dialog(page).locator('input[type=password]').fill('Contract-password');
    await confirm(page).click();
    await expect.poll(() => !!state.heldWrite).toBe(true);
    const captured = state.writes.at(-1)!;
    expect(captured.body).toEqual({
      expectedVersionId: acceptedVersion,
      signedDocumentId: signedDocument,
      requestId: initialView.request!.id,
      idempotencyKey: expect.stringMatching(keyPattern),
      expectedReviewHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(captured.body).not.toHaveProperty('action');
    const receipt = fixture.persist(captured);
    expect(receipt.request).not.toHaveProperty('requestedBy');
    expect(receipt.signature).not.toHaveProperty('recordedBy');
    expect(receipt.signature).not.toHaveProperty('uploadedBy');
    const heldSignature = state.heldWrite!;
    await page.clock.fastForward(15_001);
    const retry = page.getByTestId('contract-signature-retry');
    await expect(retry).toBeEnabled();
    await heldSignature.fulfill({ json: receipt }).catch(() => {});
    await expect(signed(page)).toBeDisabled();
    await expect(acknowledgement(page)).toBeChecked();
    const backToContract = page.getByRole('link', { name: word('backToContract'), exact: true });
    await expect(backToContract).toHaveAttribute('aria-disabled', 'true');
    await backToContract.dispatchEvent('click');
    await expect(page).toHaveURL(`/contracts/${contractId}/record-signature/${acceptedVersion}`);
    const previews = state.previews.length,
      reads = state.reads.length,
      effects = state.effects;
    await recordForm(page).dispatchEvent('submit');
    await panel(page)
      .getByRole('button', { name: word('refresh'), exact: true })
      .dispatchEvent('click');
    expect(state.reads).toHaveLength(reads);
    expect(state.previews).toHaveLength(previews);
    for (const invalid of ['foreign', 'ordered-terms', 'staff-only'] as const) {
      state.heldWrite = undefined;
      await retry.click();
      await approveSignatureReview(page);
      await confirm(page).click();
      await expect.poll(() => !!state.heldWrite).toBe(true);
      const malformed = structuredClone(receipt) as typeof receipt & {
        financialReview: { data: { contract: { content: { milestones: string[] } } } };
        signature: Record<string, unknown>;
      };
      if (invalid === 'foreign') malformed.contractId = otherContract;
      if (invalid === 'ordered-terms')
        malformed.financialReview.data.contract.content.milestones.reverse();
      if (invalid === 'staff-only') malformed.signature.recordedBy = 'PRIVATE_STAFF_ACTOR';
      await state.heldWrite!.fulfill({ json: jsonbOrder(malformed) });
      await expect(retry).toBeEnabled();
      await expect(signed(page)).toBeDisabled();
      await expect(panel(page)).not.toContainText('PRIVATE_STAFF_ACTOR');
    }
    state.writeMode = 'rejected';
    await retry.click();
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page).getByRole('alert').first()).toBeVisible();
    await cancel(page).click();
    await expect(retry).toBeEnabled();
    await expect(signed(page)).toBeDisabled();
    state.writeMode = 'success';
    await retry.click();
    await approveSignatureReview(page);
    await confirm(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(panel(page).getByRole('status')).toContainText('approved-signed.png');
    expect(state.effects).toBe(effects);
    expect(state.previews).toHaveLength(previews);
    expect(state.writes.every((command) => command.raw === captured.raw)).toBe(true);
    expect(
      state.writes.slice(1).every((command) => command.csrf === 'contract-signature-rotated')
    ).toBe(true);
    expect(state.verifications).toEqual([{ password: 'Contract-password' }]);
    await expect(recordForm(page)).toHaveCount(0);
    await expect(requestForm(page)).toHaveCount(0);
    // A current resource denial withdraws the selected private document/terms, not the authorized list.
    state.denied = true;
    await panel(page)
      .getByRole('button', { name: word('refresh'), exact: true })
      .click();
    await expect(page.getByRole('region', { name: word('terms'), exact: true })).toHaveCount(0);
    await expect(page.locator('#contract-signature')).toHaveCount(0);
    expect(state.reads.some((url) => url.includes(contractId))).toBe(true);
  });
}
