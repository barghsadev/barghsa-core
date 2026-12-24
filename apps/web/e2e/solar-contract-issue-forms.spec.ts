import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { productionManifest } from './production-manifest';
import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { ErrorCodes } from '@barghsa/shared/errors';
import { t } from '@barghsa/i18n/app';
import { tSolar } from '@barghsa/i18n/solar';
import { tSolarContract } from '@barghsa/i18n/solar-contract';
import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
import { contractText } from '@barghsa/i18n/contracts';
import { formatCurrencyIrr, formatToman } from '@barghsa/i18n/numbers';
import { test, expect } from './coverage-fixture';
import { checkChoiceTarget } from './route-presentation';
import {
  setupSolarContractIssue,
  firstSolar,
  solarProfile,
  templateVersion,
  contractDocument,
  jsonbOrder,
} from './solar-contract-issue-form-fixture';

const commandKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const generatedId = /^[a-f0-9]{8}-[a-f0-9]{4}-7[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const terms =
  'Install the agreed solar equipment.\nStaff publication is required before customer disclosure.';
const maxAmount = '9223372036854775807';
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
  const controls = region.locator(
    ':is(input,textarea,select,button):not([type=hidden]):not([aria-hidden=true])'
  );
  for (const control of await controls.all()) {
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
  const total = region.locator(':scope > dl').last(),
    notice = region.locator(':scope > div').last();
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
    '**/' + manifest['src/lib/solar-contract-form-schemas.ts'].file,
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
  const copy = (key: string) => tSolar(key, locale);
  const typedNumber = (value: string) =>
    locale === 'fa'
      ? value.replace(/\d/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]!).replace('.', '٫')
      : value;
  const groupedFixedAmount = new Intl.NumberFormat(locale).format(BigInt(maxAmount));
  const templateUnitPrice = new Intl.NumberFormat(locale).format(125000);
  for (const kind of ['template', 'document'] as const) {
    test(`solar ${kind === 'template' ? 'template and fixed value' : 'uploaded terms and variable VAT rows'} retains its exact contract issue command (${locale}, ${theme})`, async ({
      page,
    }, info) => {
      const { state, options, review, persist, error } = await setupSolarContractIssue(
        page,
        locale
      );
      const release = await holdSchema(page);
      const form = page.getByTestId('solar-contract-form');
      const field = (name: string) => page.locator('#solar-contract-' + name);
      const line = (index: number, name: string) => field(`line-${index}-${name}`);
      const submit = form.locator('button[type=submit]');
      const retry = page.getByTestId('solar-contract-retry');
      const dialog = page.getByRole('dialog');
      const confirm = () => dialog.locator('button[type=submit]');
      const cancel = () =>
        dialog.getByRole('button', { name: t('team.cancel', locale), exact: true });
      const back = page.getByRole('link', {
        name: tSolarStaffRecord('backToPostal', locale),
        exact: true,
      });
      const shipmentBack = page.getByRole('link', {
        name: tSolarStaffRecord('backToShipmentReview', locale),
        exact: true,
      });
      const openEditor = () =>
        page.getByRole('link', { name: copy('solarCreateContract'), exact: true }).click();
      await page.goto('/admin/solar-postal');
      if (kind === 'document') {
        state.optionsMode = 'held';
        await page.getByRole('link', { name: /First solar buyer/ }).click();
        await openEditor();
        await expect.poll(() => !!state.heldOptions).toBe(true);
        const old = state.heldOptions!;
        state.optionsMode = 'success';
        await shipmentBack.click();
        await back.click();
        await page.getByRole('link', { name: /Older solar buyer/ }).click();
        await openEditor();
        await expect(field('source')).toBeEnabled();
        await field('source').click();
        await expect(
          page.getByRole('option', { name: 'signed-solar-terms.pdf', exact: true })
        ).toHaveCount(1);
        await field('source').press('Escape');
        await field('title').fill('Fresh selected private contract');
        await error(old, 403, ErrorCodes.AUTHZ_FORBIDDEN.code);
        await expect(field('title')).toHaveValue('Fresh selected private contract');
        await shipmentBack.click();
        await page
          .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale), exact: true })
          .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
          .click();
        await back.click();
      }
      await page.getByRole('link', { name: /First solar buyer/ }).click();
      await openEditor();
      await expect(field('source')).toBeEnabled();
      for (const name of ['source', 'title', 'text', 'reason', 'value-kind'])
        await expect(field(name)).toHaveAttribute('aria-required', 'true');
      const source = field('source');
      await source.click();
      await source.fill('No matching source');
      await expect(
        page.getByText(tSolarContract('noSourceMatches', locale), { exact: true })
      ).toBeVisible();
      const sourceType =
        kind === 'template'
          ? tSolarContract('sourceTemplateVersion', locale).replace('{version}', typedNumber('3'))
          : tSolarContract('sourceDocument', locale);
      const sourceName =
        kind === 'template' ? options.templates[0]!.name : options.documents[0]!.original_name;
      await source.fill(sourceType);
      await expect(page.getByRole('option')).toHaveCount(1);
      const option = page.getByRole('option', { name: sourceName, exact: true });
      await expect(option).toHaveAccessibleDescription(sourceType);
      await option.click();
      await expect(source).toHaveValue(sourceName);
      await expect(source).toHaveAccessibleDescription(sourceType);
      expect(state.previews).toEqual([]);
      // Native blur starts validation while the same lazy schema is held for duplicate submits.
      await field('title').focus();
      await field('title').fill('x'.repeat(201));
      await field('text').fill('  ' + terms + '  ');
      await expect(field('text')).toHaveAccessibleDescription(
        `${tSolarContract('termsExample', locale)} ${new Intl.NumberFormat(locale).format(terms.length)} / ${new Intl.NumberFormat(locale).format(60_000)}`
      );
      await expect(field('text')).toHaveAttribute('dir', 'auto');
      await field('reason').fill('  Initial solar contract terms and invoice  ');
      await expect(form).toContainText(contractText('commercialValueNotice', locale));
      await field('value-kind').selectOption('variable');
      await expect(field('variable-description')).toHaveAttribute('aria-required', 'true');
      await expect(field('fixed-amount')).toHaveCount(0);
      await field('variable-description').fill(
        '  Final value depends on measured installation work  '
      );
      await field('value-kind').selectOption('fixed');
      await expect(field('fixed-amount')).toHaveAttribute('aria-required', 'true');
      await expect(field('variable-description')).toHaveCount(0);
      await field('fixed-amount').fill(typedNumber('250.5'));
      await expect(field('fixed-amount')).toHaveAttribute('aria-invalid', 'true');
      await expect(field('fixed-amount').locator('..').getByRole('alert')).toHaveText(
        tSolarContract('amountInvalid', locale)
      );
      await field('fixed-amount').fill(groupedFixedAmount);
      await expect(field('fixed-amount')).not.toHaveAttribute('aria-invalid', 'true');
      await expect(field('fixed-amount')).toHaveAccessibleDescription(
        new RegExp(groupedFixedAmount)
      );
      await expect(field('fixed-amount')).toHaveAccessibleDescription(
        new RegExp(formatToman(maxAmount, locale))
      );
      if (kind === 'document') await field('value-kind').selectOption('variable');
      await line(0, 'description').fill('  Panel installation  ');
      await line(0, 'quantity').fill(typedNumber(kind === 'template' ? '2' : '3'));
      const unitPrice = kind === 'template' ? templateUnitPrice : typedNumber('00005');
      await line(0, 'unit-price').fill(unitPrice);
      await line(0, 'vat-rate').fill(typedNumber(kind === 'template' ? '9.25' : '10'));
      await expect(line(0, 'unit-price')).toHaveAccessibleDescription(
        tSolarContract('priceHelp', locale)
      );
      for (const name of ['description', 'quantity', 'unit-price', 'vat-rate'])
        await expect(line(0, name)).toHaveAttribute('aria-required', 'true');
      await expect(line(0, 'taxable')).not.toHaveAttribute('aria-required', 'true');
      await checkChoiceTarget(
        line(0, 'taxable'),
        form.locator('label[for="solar-contract-line-0-taxable"]')
      );
      if (kind === 'document') {
        await page.getByTestId('solar-contract-add-line').click();
        await expect(line(1, 'description')).toBeFocused();
        await line(1, 'description').fill('  Non-taxable permit  ');
        await line(1, 'quantity').fill('2');
        await line(1, 'unit-price').fill('10');
        await line(1, 'vat-rate').fill('50');
        await line(1, 'taxable').uncheck();
        await page.getByTestId('solar-contract-add-line').click();
        await expect(line(2, 'description')).toBeFocused();
        await line(2, 'description').fill('  Commissioning  ');
        await line(2, 'quantity').fill('1');
        await line(2, 'unit-price').fill('100');
        await line(2, 'vat-rate').fill('9');
        await line(2, 'taxable').check();
        await page.getByTestId('solar-contract-add-line').click();
        await expect(line(3, 'description')).toBeFocused();
        await line(3, 'description').fill('Remove this line');
        await page.getByTestId('solar-contract-remove-line-3').press('Enter');
        await expect(line(2, 'description')).toBeFocused();
        await expect(line(2, 'description')).toHaveValue('  Commissioning  ');
        await expect(line(2, 'unit-price')).toHaveValue('100');
        await expect(line(3, 'description')).toHaveCount(0);
      }
      const draftTotal = form.locator('dl').getByRole('definition').last();
      await line(0, 'taxable').check();
      const appliedVat = form.locator('#solar-contract-line-0-applied-vat');
      await expect(appliedVat).toContainText(tSolarContract('lineAppliedVat', locale));
      await expect(appliedVat).toContainText(
        formatCurrencyIrr(kind === 'template' ? '23125' : '2', locale)
      );
      await line(0, 'taxable').uncheck();
      await expect(appliedVat).toHaveText(tSolarContract('lineUntaxed', locale));
      await expect(line(0, 'vat-rate')).toHaveAccessibleDescription(
        new RegExp(tSolarContract('lineUntaxed', locale))
      );
      await expect(line(0, 'vat-rate')).toHaveValue(
        typedNumber(kind === 'template' ? '9.25' : '10')
      );
      await line(0, 'taxable').check();
      await expect(draftTotal).toHaveText(
        formatCurrencyIrr(kind === 'template' ? '273125' : '146', locale)
      );
      await expect(form.getByTestId(/^solar-contract-line-\d+-total$/)).toHaveText(
        (kind === 'template' ? ['273125'] : ['17', '20', '109']).map((amount) =>
          formatCurrencyIrr(amount, locale)
        )
      );
      for (const [fieldName, value, error] of [
        ['quantity', '1e2', 'quantityInvalid'],
        ['vat-rate', typedNumber('9.251'), 'vatInvalid'],
      ] as const) {
        const input = line(0, fieldName);
        const original = await input.inputValue();
        await input.fill(value);
        await expect(input).toHaveValue(value);
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(input).toHaveAccessibleDescription(new RegExp(tSolarContract(error, locale)));
        await expect(draftTotal).toHaveCount(0);
        await input.fill(original);
        await expect(input).not.toHaveAttribute('aria-invalid', 'true');
        await expect(draftTotal).toBeVisible();
      }
      await line(0, 'unit-price').fill('invalid');
      await expect(draftTotal).toHaveCount(0);
      await line(0, 'unit-price').fill(unitPrice);
      await expect(page.locator('#solar-postal-reason')).toHaveCount(0);
      await form.dispatchEvent('submit');
      await expect(submit).toBeDisabled();
      await form.dispatchEvent('submit');
      expect(state.previews).toEqual([]);
      release();
      await focusedError(field('title'));
      await expect(field('text')).toHaveValue('  ' + terms + '  ');
      await expect(line(0, 'unit-price')).toHaveValue(unitPrice);
      await field('title').fill('  Solar installation agreement  ');
      const draftPreview = form.locator('summary').filter({
        hasText: tContractAuthoring('previewDraftTerms', locale),
      });
      const previewTerms = form.getByRole('region', {
        name: tContractAuthoring('proposedTerms', locale),
        exact: true,
      });
      await expect(previewTerms).toBeHidden();
      await draftPreview.press('Enter');
      await expect(draftPreview).toBeFocused();
      await expect(form.getByText('Solar installation agreement', { exact: true })).toBeVisible();
      await expect(previewTerms).toBeVisible();
      expect(await previewTerms.locator('p').textContent()).toBe(terms);
      await expect(
        form.getByText(tSolarContract('templateDraftPreviewHelp', locale), { exact: true })
      ).toHaveCount(kind === 'template' ? 1 : 0);
      await expect(field('text')).toHaveValue('  ' + terms + '  ');
      expect(state.previews).toEqual([]);
      expect(state.writes).toEqual([]);
      await draftPreview.press('Enter');
      await expect(previewTerms).toBeHidden();
      if (kind === 'template') {
        const oversizedTerms = 'ش'.repeat(33_000);
        const count = form.getByTestId('solar-contract-content-size');
        await field('text').fill(oversizedTerms);
        await expect(field('text')).toHaveAttribute('aria-invalid', 'true');
        await expect(
          form.getByText(tSolarContract('textInvalid', locale), { exact: true })
        ).toBeVisible();
        await expect(count).toHaveClass(/text-destructive/);
        await submit.click();
        await focusedError(field('text'));
        expect(state.previews).toEqual([]);
        expect(state.writes).toEqual([]);
        await expect(field('text')).toHaveValue(oversizedTerms);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        await field('text').fill('  ' + terms + '  ');
        await expect(count).not.toHaveClass(/text-destructive/);
      }
      state.previewMode = 'owned';
      await submit.click();
      await focusedError(line(0, 'unit-price'));
      await expect(form).not.toContainText('PRIVATE_SOLAR_CONTRACT_SERVER_TEXT');
      await expect(field('reason')).toHaveValue('  Initial solar contract terms and invoice  ');
      await inspect(page, form, '[data-testid="solar-contract-form"]', submit);
      await fieldCapture(
        line(0, 'unit-price'),
        info.outputPath(`solar-contract-${kind}-fields-${locale}-${theme}.png`)
      );
      // Conditional raw drafts remain intact after server-owned feedback.
      await field('value-kind').selectOption('variable');
      await expect(field('variable-description')).toHaveValue(
        '  Final value depends on measured installation work  '
      );
      await field('value-kind').selectOption('fixed');
      await expect(field('fixed-amount')).toHaveValue(groupedFixedAmount);
      if (kind === 'document') await field('value-kind').selectOption('variable');
      state.previewMode = 'mixed';
      await submit.click();
      await expect(form.getByRole('alert')).toBeVisible();
      await expect(form).not.toContainText('PRIVATE_SOLAR_CONTRACT_SERVER_TEXT');
      await expect(line(0, 'unit-price')).not.toHaveAttribute('aria-invalid', 'true');
      for (const invalid of ['foreign', 'arithmetic'] as const) {
        state.previewMode = invalid;
        const count = state.previews.length + 1;
        await submit.click();
        await expect.poll(() => state.previews.length).toBe(count);
        await expect(submit).toBeEnabled();
        await expect(dialog).toHaveCount(0);
        await expect(field('text')).toHaveValue('  ' + terms + '  ');
      }
      state.previewMode = 'success';
      await submit.click();
      await expect(dialog).toContainText(copy('solarReviewOutcome'));
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 620 });
      const reviewBody = dialog.locator('[data-slot="dialog-review-body"]');
      const footer = dialog.locator('[data-slot="dialog-footer"]');
      await expect(footer).toBeInViewport({ ratio: 0.98 });
      await expect(dialog.getByRole('heading').first()).toBeInViewport({ ratio: 0.98 });
      await expect(confirm()).toBeDisabled();
      expect(await reviewBody.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
      await reviewBody.evaluate((node) => node.scrollTo(0, node.scrollHeight));
      await expect(footer).toBeInViewport({ ratio: 0.98 });
      await expect(dialog.getByRole('heading').first()).toBeInViewport({ ratio: 0.98 });
      await page.setViewportSize(viewport);
      const input = state.previews.at(-1)!.body;
      expect(input).toEqual({
        profileId: solarProfile,
        idempotencyKey: expect.stringMatching(commandKey),
        title: 'Solar installation agreement',
        text: terms,
        changeDescription: 'Initial solar contract terms and invoice',
        commercialValue:
          kind === 'template'
            ? { kind: 'fixed', amountIrr: maxAmount }
            : {
                kind: 'variable',
                description: 'Final value depends on measured installation work',
              },
        source:
          kind === 'template'
            ? { kind: 'template', templateVersionId: templateVersion }
            : { kind: 'document', documentId: contractDocument },
        invoiceLines:
          kind === 'template'
            ? [
                {
                  description: 'Panel installation',
                  quantity: 2,
                  unitPrice: '125000',
                  vatRate: 925,
                  isTaxable: true,
                },
              ]
            : [
                {
                  description: 'Panel installation',
                  quantity: 3,
                  unitPrice: '00005',
                  vatRate: 1000,
                  isTaxable: true,
                },
                {
                  description: 'Non-taxable permit',
                  quantity: 2,
                  unitPrice: '10',
                  vatRate: 5000,
                  isTaxable: false,
                },
                {
                  description: 'Commissioning',
                  quantity: 1,
                  unitPrice: '100',
                  vatRate: 900,
                  isTaxable: true,
                },
              ],
      });
      const quoted = review(firstSolar, input);
      expect(quoted.scope.resourceId).toBe(input.idempotencyKey);
      expect(quoted.data.totals).toEqual(
        kind === 'template'
          ? { currency: 'IRR', subtotal: '250000', vat: '23125', total: '273125' }
          : { currency: 'IRR', subtotal: '135', vat: '11', total: '146' }
      );
      if (kind === 'document')
        expect(quoted.data.invoiceLines.map((row) => row.vatAmount)).toEqual(['2', '0', '9']);
      await expect(dialog).toContainText(
        kind === 'template' ? options.templates[0]!.name : options.documents[0]!.original_name
      );
      await expect(dialog).toContainText(quoted.data.title);
      await expect(dialog).toContainText(quoted.data.changeDescription);
      await expect(dialog).toContainText(
        kind === 'template'
          ? formatCurrencyIrr(maxAmount, locale)
          : quoted.data.commercialValue.kind === 'variable'
            ? quoted.data.commercialValue.description
            : ''
      );
      if (kind === 'template') await expect(dialog).toContainText(formatToman(maxAmount, locale));
      for (const row of quoted.data.invoiceLines) {
        await expect(dialog).toContainText(row.description);
        await expect(dialog).toContainText(formatCurrencyIrr(row.lineTotal, locale));
      }
      await expect(dialog).toContainText(formatCurrencyIrr(quoted.data.totals.vat, locale));
      await expect(dialog).toContainText(formatCurrencyIrr(quoted.data.totals.total, locale));
      await expect(dialog).toContainText('7 ' + copy('solarReviewDaysAfterIssue'));
      await dialog.getByText(copy('solarContractText'), { exact: true }).click();
      const reviewedTerms = dialog.getByRole('region', {
        name: copy('solarContractText'),
        exact: true,
      });
      await expect(reviewedTerms).toBeVisible();
      expect(await reviewedTerms.locator('p').textContent()).toBe(
        kind === 'template' ? 'Rendered template source terms.\n\n' + terms : terms
      );
      await expect(reviewedTerms.locator('p')).toHaveCSS('direction', 'ltr');
      await expect(dialog).toContainText(contractText('prerequisite.signature', locale));
      await expect(dialog).toContainText(contractText('mandatoryRequirement', locale));

      await approveRiskConfirmation(page, locale, 'financial');
      await inspect(page, dialog, '[role="dialog"]', confirm());
      await outcomeCapture(
        page,
        dialog.getByRole('region', { name: copy('solarContractReviewTitle'), exact: true }),
        info.outputPath(`solar-contract-${kind}-outcome-${locale}-${theme}.png`)
      );
      state.needsStepUp = true;
      state.writeMode = 'held';
      await page.clock.install();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm().click();
      const password = dialog.getByLabel(t('team.password', locale), { exact: true });
      await expect(password).toBeVisible();
      await password.fill('Solar-contract-proof-42!');
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm().click();
      await expect.poll(() => !!state.heldWrite).toBe(true);
      const command = state.writes.at(-1)!;
      expect(command.body).toEqual({ ...input, expectedReviewHash: quoted.hash });
      expect(state.verifications).toEqual([{ password: 'Solar-contract-proof-42!' }]);
      await dialog.locator('form').dispatchEvent('submit');
      expect(state.writes).toHaveLength(2);
      const receipt = persist(command);
      expect(receipt).toEqual({
        status: 'contract_created',
        contractId: expect.stringMatching(generatedId),
        invoiceIds: [expect.stringMatching(generatedId)],
      });
      expect(receipt.contractId).not.toBe(receipt.invoiceIds[0]);
      const heldContract = state.heldWrite!;
      await page.clock.fastForward(15_001);
      await expect(retry).toBeEnabled();
      await expect(dialog).toHaveCount(0);
      await heldContract.fulfill({ json: receipt }).catch(() => {});
      expect(state.writes).toHaveLength(2);
      await expect(field('title')).toBeDisabled();
      const readCount = state.reads.length,
        optionCount = state.optionsReads.length,
        previewCount = state.previews.length;
      const close = page.getByRole('link', { name: copy('solarCloseNoContract'), exact: true });
      await expect(shipmentBack).toHaveAttribute('aria-disabled', 'true');
      await expect(page.locator('#solar-postal-lane')).toHaveCount(0);
      await expect(page.locator('#solar-postal-guidance-en')).toHaveCount(0);
      await expect(close).toHaveCount(0);
      await shipmentBack.dispatchEvent('click');
      await form.dispatchEvent('submit');
      expect(state.reads).toHaveLength(readCount);
      expect(state.optionsReads).toHaveLength(optionCount);
      expect(state.previews).toHaveLength(previewCount);
      expect(state.guidanceWrites).toEqual([]);
      expect(state.siblingWrites).toEqual([]);
      await expect(page.locator('#solar-postal-reason')).toHaveCount(0);
      await expect(page).toHaveURL(/\/postal\/create-contract$/);
      for (const malformed of [
        { ...receipt, status: 'published' },
        { ...receipt, invoiceIds: [] },
        { ...receipt, invoiceIds: [receipt.contractId] },
        { ...receipt, requestId: firstSolar },
      ]) {
        state.heldWrite = undefined;
        await retry.click();
        await approveRiskConfirmation(page, locale, 'financial');
        await confirm().click();
        await expect.poll(() => !!state.heldWrite).toBe(true);
        await state.heldWrite!.fulfill({ json: jsonbOrder(malformed) });
        await expect(retry).toBeEnabled();
        await expect(field('title')).toBeDisabled();
      }
      state.writeMode = 'owned';
      await retry.click();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm().click();
      await expect(cancel()).toBeEnabled();
      await cancel().click();
      await expect(retry).toBeEnabled();
      state.writeMode = 'success';
      await retry.click();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm().click();
      await expect(form).toHaveCount(0);
      await expect(page.getByText(copy('solarContractCreated'), { exact: false })).toBeVisible();
      await expect(
        page.getByRole('link', { name: copy('solarViewContract'), exact: true })
      ).toHaveAttribute('href', `/admin/contracts/${receipt.contractId}`);
      expect(state.writes.every((call) => call.raw === command.raw)).toBe(true);
      expect(state.writes.slice(1).every((call) => call.csrf === 'solar-contract-rotated')).toBe(
        true
      );
      expect(state.previews).toHaveLength(previewCount);
      expect(state.effects).toBe(1);
      // Current contract authority withdrawal removes the selected private editor.
      await back.click();
      await page.getByRole('link', { name: /Older solar buyer/ }).click();
      await openEditor();
      await expect(field('source')).toBeEnabled();
      await field('title').fill('PRIVATE_CURRENT_SOLAR_DRAFT');
      state.previewMode = 'denied';
      await field('source').click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await expect(page.locator('[data-sonner-toaster]:visible')).toHaveCount(0);
      await page.getByRole('option', { name: 'Solar construction template', exact: true }).click();
      await field('text').fill(terms);
      await field('reason').fill('Current denial proof');
      await field('value-kind').selectOption('fixed');
      await field('fixed-amount').fill('1');
      await line(0, 'description').fill('Current line');
      await line(0, 'quantity').fill('1');
      await line(0, 'unit-price').fill('1');
      await submit.click();
      await expect(form).toHaveCount(0);
      await expect(page.locator('main[data-area=admin]')).not.toContainText(
        'PRIVATE_CURRENT_SOLAR_DRAFT'
      );
    });
  }
}
