import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSolar } from '@barghsa/i18n/solar';
import { tSolarContract } from '@barghsa/i18n/solar-contract';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { expect, test } from './coverage-fixture';
import { firstSolar, setupSolarContractIssue } from './solar-contract-issue-form-fixture';
import { setupSolarOperationForms } from './solar-operation-form-fixture';

test.use({ viewport: { width: 320, height: 740 } });
const postal = `/admin/solar-requests/${firstSolar}/postal`;

for (const locale of ['en', 'fa'] as const) {
  const copy = (key: string) => tSolar(key, locale);
  const raw = '  Keep the exact note.\nThe second line matters.  ';
  const backLabel = tSolarStaffRecord('backToShipmentReview', locale);
  const leaveLabel = formNavigationText('leaveDraftTitle', locale);
  const keepLabel = formNavigationText('keepEditing', locale);

  test(`tracking preserves an unsent update and restores the latest saved details (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupSolarOperationForms(page, locale, locale === 'fa');
    const savedUrl = state.tracking.trackingUrl;
    await page.goto(`${postal}/tracking`);
    const form = page.locator('#postal-tracking-form');
    const note = form.locator('#postal-tracking-note');
    const url = form.locator('#postal-tracking-url');
    const estimate = form.getByRole('button', { name: copy('postalClearEstimate'), exact: true });
    const restore = form.getByRole('button', {
      name: tSolarStaffRecord('restoreSavedTracking', locale),
      exact: true,
    });
    const back = page.getByRole('link', { name: backLabel, exact: true });
    await expect(restore).toHaveCount(0);
    const date = form.getByRole('combobox', { name: copy('postalArrivalEstimate'), exact: true });
    await date.press('ArrowDown');
    await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
    const selectedDate = form.locator('#postal-arrival-estimate-selected-date');
    await expect(selectedDate).toHaveAttribute('datetime', state.tracking.estimatedArrivalDate!);
    await expect(date).toHaveAttribute('aria-describedby', /postal-arrival-estimate-selected-date/);
    await expect(restore).toHaveCount(0);
    await estimate.click();
    await expect(selectedDate).toHaveCount(0);
    await expect(date).toBeFocused();
    await url.fill('https://courier.example/parcel/123');
    await note.fill(raw);
    await expect(restore).toBeInViewport({ ratio: 0.98 });
    await back.click();
    const keep = page
      .getByRole('dialog', { name: leaveLabel, exact: true })
      .getByRole('button', { name: keepLabel, exact: true });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(note).toHaveValue(raw);
    await expect(url).toHaveValue('https://courier.example/parcel/123');
    await expect(estimate).toHaveCount(0);

    const savedNote = 'Tracking confirmed by the distribution centre';
    state.tracking = { ...state.tracking, note: savedNote };
    await page.getByRole('button', { name: copy('postalTrackingReload'), exact: true }).click();
    await expect(note).toHaveValue(raw);
    await restore.click();
    await expect(url).toBeFocused();
    await expect(url).toHaveValue(savedUrl ?? '');
    await expect(note).toHaveValue(savedNote);
    await expect(estimate).toBeVisible();
    await expect(restore).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(postal);
    expect(state.trackingPreviews).toEqual([]);
    expect(state.trackingWrites).toEqual([]);
  });

  test(`contract creation preserves both terms and invoice inputs until cleared or discarded (${locale})`, async ({
    page,
  }) => {
    const { state, options } = await setupSolarContractIssue(page, locale);
    await page.goto(`${postal}/create-contract`);
    const form = page.getByTestId('solar-contract-form');
    const field = (name: string) => form.locator(`#solar-contract-${name}`);
    const source = field('source');
    const clear = form.getByRole('button', {
      name: tSolarContract('clearDraft', locale),
      exact: true,
    });
    const back = page.getByRole('link', { name: backLabel, exact: true });
    const leave = page.getByRole('dialog', { name: leaveLabel, exact: true });
    await source.click();
    await page.getByRole('option', { name: options.templates[0]!.name, exact: true }).click();
    await field('title').fill('Sample installation agreement');
    await field('text').fill(raw);
    await field('value-kind').selectOption('fixed');
    await field('fixed-amount').fill('71000000');
    await form.getByRole('button', { name: copy('solarAddLine'), exact: true }).click();
    await field('line-1-description').fill('Installation');
    await expect(form.locator('button[type=submit]')).toBeInViewport({ ratio: 0.98 });
    await back.click();
    const keep = leave.getByRole('button', { name: keepLabel, exact: true });
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(source).toHaveValue(options.templates[0]!.name);
    await expect(field('text')).toHaveValue(raw);
    await expect(field('fixed-amount')).toHaveValue('71000000');
    await expect(field('line-1-description')).toHaveValue('Installation');
    await clear.click();
    await expect(field('title')).toBeFocused();
    await expect(source).toHaveValue('');
    await expect(field('text')).toHaveValue('');
    await expect(field('fixed-amount')).toHaveCount(0);
    await expect(field('line-1-description')).toHaveCount(0);
    await expect(clear).toHaveCount(0);

    await field('title').fill('An unfinished replacement');
    await back.click();
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL(postal);
    await page.getByRole('link', { name: copy('solarCreateContract'), exact: true }).click();
    await expect(field('title')).toHaveValue('');
    await back.click();
    await expect(page).toHaveURL(postal);
    expect(state.previews).toEqual([]);
    expect(state.writes).toEqual([]);
  });
}
