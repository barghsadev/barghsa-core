import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { crmShell } from './crm-shell-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { geographyText } from '@barghsa/i18n/geography';
import { ErrorCodes } from '@barghsa/shared/errors';

const province = { id: 'province-1', nameFa: 'تهران', nameEn: 'Tehran', status: 'active' };
for (const locale of ['en', 'fa'] as const) {
  const t = (key: Parameters<typeof geographyText>[0]) => geographyText(key, locale);
  test(`geography creation and editing keep owned feedback and raw drafts (${locale})`, async ({
    page,
  }, testInfo) => {
    await crmShell(page, locale);
    const writes: { method: string; body: Record<string, unknown> }[] = [];
    let release!: () => void;
    const held = new Promise<void>((done) => {
      release = done;
    });
    await page.route('**/api/admin/geography/provinces**', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        const exact = new URL(route.request().url()).pathname.endsWith('/province-1');
        return route.fulfill({ json: exact ? province : { provinces: [province], total: 1 } });
      }
      writes.push({ method, body: route.request().postDataJSON() });
      if (method === 'POST') await held;
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
            fields: [method === 'PATCH' ? 'status' : 'nameEn'],
            message: 'private server detail',
          },
        },
      });
    });
    await page.goto('/admin/geography');
    const add = page.getByRole('link', { name: t('add'), exact: true });
    await add.click();
    let dialog = page.getByRole('form', { name: t('add'), exact: true });
    await expect(dialog.getByText(t('createActiveStatus'), { exact: true })).toBeVisible();
    const availability = page.getByRole('region', { name: t('addressAvailability'), exact: true });
    await expect(availability.getByText(t('addressAvailable'), { exact: true })).toBeVisible();
    const nameFa = dialog.getByLabel(t('nameFa'), { exact: true });
    const nameEn = dialog.getByLabel(t('nameEn'), { exact: true });
    await expect(nameFa).toHaveAttribute('aria-required', 'true');
    await expect(nameEn).toHaveAttribute('aria-required', 'true');
    await expect(nameFa).toHaveAccessibleDescription(`${t('nameFaFormat')} البرز`);
    await expect(nameEn).toHaveAccessibleDescription(`${t('nameEnFormat')} Alborz`);
    await dialog.getByRole('button', { name: t('create'), exact: true }).click();
    await expect(nameFa).toHaveAttribute('aria-invalid', 'true');
    await expect(nameEn).toHaveAttribute('aria-invalid', 'true');
    await expect(nameFa).toBeFocused();
    await expect(nameFa).toHaveAccessibleDescription(/\S/);
    await expect(nameEn).toHaveAccessibleDescription(/\S/);
    expect(writes).toHaveLength(0);
    await nameFa.fill('  تهران  ');
    await nameEn.fill('  Tehran  ');
    try {
      await dialog.evaluate((element) => {
        element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });
      await expect.poll(() => writes.length).toBe(1);
      await expect(nameEn).toBeDisabled();
      await expect(dialog.getByRole('button', { name: t('cancel'), exact: true })).toBeDisabled();
      const breadcrumb = page.getByRole('navigation', { name: t('title'), exact: true });
      await breadcrumb.getByRole('link', { name: t('title'), exact: true }).click();
      await expect(page).toHaveURL('/admin/geography/provinces/new');
      await expect(
        page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
      ).toHaveCount(0);
      expect(writes[0]).toEqual({ method: 'POST', body: { nameFa: 'تهران', nameEn: 'Tehran' } });
    } finally {
      release();
    }
    await expect(nameEn).toHaveAttribute('aria-invalid', 'true');
    await expect(nameEn).toBeFocused();
    await nameEn.blur();
    await expect(nameEn).toHaveAttribute('aria-invalid', 'true');
    await expect(nameEn).toHaveAccessibleDescription(t('invalidEn'));
    await expect(nameEn).toHaveValue('  Tehran  ');
    await expect(nameFa).toHaveValue('  تهران  ');
    await expect(dialog).not.toContainText('private server detail');
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await dialog.screenshot({ path: testInfo.outputPath('geography-name-feedback.png') });
    const cancel = dialog.getByRole('button', { name: t('cancel'), exact: true });
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    await cancel.click();
    const keepEditing = leave.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
    });
    await expect(keepEditing).toBeFocused();
    await keepEditing.click();
    await expect(nameEn).toHaveValue('  Tehran  ');
    await cancel.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(add).toBeVisible();
    await page
      .locator('table:visible tbody tr, ol[role=list]:visible > li')
      .filter({ hasText: 'Tehran' })
      .getByRole('link', { name: t('edit'), exact: true })
      .click();
    dialog = page.getByRole('form', { name: t('editTitle'), exact: true });
    const options = dialog.getByRole('radiogroup', { name: t('status'), exact: true });
    const active = options.getByRole('radio', { name: t('active'), exact: true });
    const status = options.getByRole('radio', { name: t('inactive'), exact: true });
    await expect(active).toBeChecked();
    await expect(active).toHaveAccessibleDescription(t('addressStatusHelp'));
    await expect(status).toHaveAccessibleDescription(t('inactiveAddressStatusHelp'));
    await status.check();
    await expect(availability.getByText(t('addressUnavailable'), { exact: true })).toBeVisible();
    await expect(availability.getByText(t('inactiveProvinceAddressHelp'))).toBeVisible();
    const save = dialog.getByRole('button', { name: t('save'), exact: true });
    await expect(save).toBeDisabled();
    expect(writes).toHaveLength(1);
    await approveRiskConfirmation(page, locale, 'destructive');
    await save.click();
    await expect(options).toHaveAttribute('aria-invalid', 'true');
    await expect(status).toBeFocused();
    await expect(status).toBeChecked();
    expect(writes[1]).toEqual({
      method: 'PATCH',
      body: { nameFa: 'تهران', nameEn: 'Tehran', status: 'inactive' },
    });
    await status.blur();
    await expect(options).toHaveAttribute('aria-invalid', 'true');
    await expect(status).toHaveAccessibleDescription(t('invalidStatus'));
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await dialog.screenshot({ path: testInfo.outputPath('geography-status-feedback.png') });
  });
  test(`city import validates rows, preserves the draft and focuses owned rejection (${locale})`, async ({
    page,
  }, testInfo) => {
    await crmShell(page, locale);
    const writes: { path: string; body: unknown }[] = [];
    await page.route('**/api/admin/geography/provinces**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'GET')
        return route.fulfill({
          json: path.endsWith('/cities')
            ? { cities: [], total: 0 }
            : path.endsWith('/province-1')
              ? province
              : { provinces: [province], total: 1 },
        });
      writes.push({ path, body: route.request().postDataJSON() });
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
            fields: ['cities'],
            message: 'private import detail',
          },
        },
      });
    });
    await page.goto('/admin/geography');
    await page.getByRole('link', { name: t('cities'), exact: true }).click();
    await page.getByRole('link', { name: t('importCities'), exact: true }).click();
    const dialog = page.getByRole('form', { name: t('importCities'), exact: true }),
      rows = dialog.getByLabel(t('importRows'), { exact: true });
    const submit = dialog.locator('button[type=submit]');
    const rowNumber = new Intl.NumberFormat(locale);
    await rows.fill(' ');
    await dialog.getByRole('button', { name: t('importCities'), exact: true }).click();
    await expect(rows).toHaveAttribute('aria-invalid', 'true');
    await expect(rows).toBeFocused();
    expect(writes).toHaveLength(0);
    await rows.fill('شهر نمونه');
    await expect(submit).toHaveText(t('importFixRow').replace('{row}', rowNumber.format(1)));
    await submit.click();
    const missingName = dialog.locator('#city-row-name-en');
    await expect(missingName).toBeFocused();
    await expect(missingName).toHaveValue('');
    await missingName.press('Escape');
    await expect(rows).toHaveValue('شهر نمونه');
    expect(writes).toHaveLength(0);
    const firstRow = '  شهر نخست\t First City  ';
    const invalidRow = 'شهر دوم\tFirst City';
    const rawDraft = `${firstRow}\n\n${invalidRow}`;
    await rows.fill(rawDraft);
    const preview = dialog.getByRole('table');
    await expect(preview).toContainText(t('importDuplicate'));
    const editRow = preview.getByRole('button', {
      name: t('importEditRow').replace('{row}', new Intl.NumberFormat(locale).format(3)),
      exact: true,
    });
    await expect(editRow).toHaveAccessibleDescription(t('importDuplicate'));
    await expect(submit).toHaveText(t('importFixRow').replace('{row}', rowNumber.format(3)));
    await submit.click();
    const correction = preview.getByRole('group', {
      name: t('importEditRow').replace('{row}', new Intl.NumberFormat(locale).format(3)),
    });
    const cityName = correction.getByLabel(t('nameEn'), { exact: true });
    await expect(cityName).toBeFocused();
    await expect(
      correction.getByRole('button', { name: t('importApplyRow'), exact: true })
    ).toBeInViewport();
    await expect(cityName).toHaveValue('First City');
    await expect(cityName).toHaveAccessibleDescription(t('importDuplicate'));
    await expect(submit).toBeDisabled();
    await cityName.fill('Discarded correction');
    await cityName.press('Escape');
    await expect(editRow).toBeFocused();
    await expect(rows).toHaveValue(rawDraft);
    await editRow.click();
    await cityName.fill('Second City 2');
    await cityName.press('Enter');
    await expect(cityName).toBeFocused();
    await expect(cityName).toHaveAccessibleDescription(t('invalidEn'));
    expect(writes).toHaveLength(0);
    expect(
      await preview.evaluate((table) => table.scrollWidth <= table.parentElement!.clientWidth + 1)
    ).toBe(true);
    await cityName.fill(' Second City ');
    await correction.getByRole('button', { name: t('importApplyRow'), exact: true }).click();
    await expect(correction).toHaveCount(0);
    await expect(submit).toBeFocused();
    await expect(submit).toHaveText(t('importCities'));
    const draft = `${firstRow}\n\nشهر دوم\t Second City `;
    await expect(rows).toHaveValue(draft);
    await expect(preview).toContainText('Second City');
    await rows.evaluate(
      (input: HTMLTextAreaElement, pasted) => {
        input.focus();
        input.select();
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', pasted);
        input.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
        );
      },
      draft.replaceAll('\n', '\r\n')
    );
    await expect(rows).toBeHidden();
    const previewHeading = dialog.getByRole('heading', { name: t('importPreview'), exact: true });
    await expect(previewHeading).toBeFocused();
    await dialog.getByRole('button', { name: t('importShowSource'), exact: true }).click();
    await expect(rows).toBeFocused();
    await expect(rows).toHaveValue(draft);
    await dialog.getByRole('button', { name: t('importHideSource'), exact: true }).click();
    await expect(previewHeading).toBeFocused();
    const firstEdit = preview.getByRole('button', {
      name: t('importEditRow').replace('{row}', new Intl.NumberFormat(locale).format(1)),
      exact: true,
    });
    await firstEdit.click();
    const firstCity = preview.getByLabel(t('nameEn'), { exact: true });
    await firstCity.fill('Second City');
    await firstCity.press('Enter');
    await expect(firstCity).toHaveAccessibleDescription(t('importDuplicate'));
    await firstCity.fill('First New City');
    await firstCity.press('Enter');
    await expect(firstEdit).toBeFocused();
    await expect(rows).toBeHidden();
    await expect(preview).toContainText('First New City');
    const editedDraft = draft.replace(firstRow, 'شهر نخست\tFirst New City');
    expect(writes).toHaveLength(0);
    await dialog.evaluate((element) => {
      element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      element.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await expect.poll(() => writes.length).toBe(1);
    await expect(rows).toHaveAttribute('aria-invalid', 'true');
    await expect(rows).toBeFocused();
    await expect(rows).toHaveValue(editedDraft);
    await expect(dialog).not.toContainText('private import detail');
    await rows.blur();
    await expect(rows).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.locator('[role=alert]')).toContainText(t('importInvalid'));
    expect(writes[0]).toEqual({
      path: '/api/admin/geography/provinces/province-1/cities/import',
      body: {
        cities: [
          { nameFa: 'شهر نخست', nameEn: 'First New City' },
          { nameFa: 'شهر دوم', nameEn: 'Second City' },
        ],
      },
    });
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(
      await dialog
        .locator('[role=alert]')
        .evaluateAll((alerts) => alerts.every((node) => node.scrollWidth <= node.clientWidth))
    ).toBe(true);
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await dialog.screenshot({ path: testInfo.outputPath('geography-import-feedback.png') });
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    await page.evaluate(() => window.history.back());
    await leave.getByRole('button', { name: formNavigationText('keepEditing', locale) }).click();
    await expect(rows).toHaveValue(editedDraft);
    await dialog.getByRole('button', { name: t('cancel'), exact: true }).click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL('/admin/geography/provinces/province-1');
    expect(writes).toHaveLength(1);
  });

  test(`city import removes and restores pasted rows before submitting (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const writes: unknown[] = [];
    await page.route('**/api/admin/geography/provinces**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'POST') {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ json: { imported: 2 } });
      }
      return route.fulfill({
        json: path.endsWith('/cities') ? { cities: [], total: 0 } : province,
      });
    });
    await page.goto('/admin/geography/provinces/province-1/cities/import');
    const form = page.getByRole('form', { name: t('importCities'), exact: true });
    const source = form.getByLabel(t('importRows'), { exact: true });
    const table = form.getByRole('table');
    const rowAction = (action: 'importEditRow' | 'importRemoveRow', row: number) =>
      table.getByRole('button', {
        name: t(action).replace('{row}', new Intl.NumberFormat(locale).format(row)),
        exact: true,
      });
    const undo = form.getByRole('button', { name: t('importUndoRemoval'), exact: true });
    const showSource = form.getByRole('button', { name: t('importShowSource'), exact: true });
    const first = '  کرج\t Karaj  ';
    const duplicate = 'کرج\tKaraj';
    const last = 'نظرآباد\tNazarabad';
    const raw = [first, '', duplicate, last].join('\n');
    const paste = (value: string, replace = true) =>
      source.evaluate(
        (node: HTMLTextAreaElement, { text, replace }) => {
          node.focus();
          node.setSelectionRange(replace ? 0 : node.value.length, node.value.length);
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/plain', text);
          return !node.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
          );
        },
        { text: value.replaceAll('\n', '\r\n'), replace }
      );

    const number = new Intl.NumberFormat(locale);
    const usage = (count: number) =>
      t('importRowUsage')
        .replace('{count}', number.format(count))
        .replace('{limit}', number.format(200));
    const overLimit = Array(201).fill(first).join('\n');
    await source.fill(overLimit);
    await expect(form.getByText(usage(201), { exact: true })).toBeVisible();
    await expect(form.getByText(t('importTooManyRows'), { exact: true })).toBeVisible();
    await form.getByRole('button', { name: t('importCities'), exact: true }).click();
    await expect(source).toBeFocused();
    await expect(source).toHaveValue(overLimit);
    expect(writes).toEqual([]);

    await source.fill(first);
    expect(await paste('x'.repeat(41001))).toBe(true);
    await expect(source).toHaveValue(first);
    await expect(form.getByText(t('importPasteTooLong'), { exact: true })).toBeVisible();
    expect(await paste('x'.repeat(41000), false)).toBe(true);
    await expect(source).toHaveValue(first);
    const importButton = form.getByRole('button', { name: t('importCities'), exact: true });
    await expect(importButton).toBeDisabled();
    await form.dispatchEvent('submit');
    expect(writes).toEqual([]);
    await form.getByRole('button', { name: t('importKeepDraft'), exact: true }).click();
    await expect(importButton).toBeEnabled();
    await expect(source).toBeFocused();
    await paste(first);
    await expect(source).toBeHidden();
    await rowAction('importRemoveRow', 1).press('Enter');
    await expect(source).toBeFocused();
    await expect(source).toHaveValue('');
    await undo.press('Enter');
    await expect(rowAction('importEditRow', 1)).toBeFocused();
    await expect(source).toBeHidden();
    await showSource.click();
    await paste(raw);
    await expect(source).toBeHidden();
    await expect(rowAction('importEditRow', 3)).toBeFocused();
    await expect(table).toContainText(t('importDuplicate'));
    const primary = form.locator('button[type=submit]');
    await expect(primary).toHaveText(t('importFixRow').replace('{row}', number.format(3)));
    await primary.press('Enter');
    const duplicateName = form.locator('#city-row-name-en');
    await expect(duplicateName).toBeFocused();
    await expect(duplicateName).toHaveAccessibleDescription(t('importDuplicate'));
    await expect(source).toBeHidden();
    expect(writes).toEqual([]);
    await duplicateName.press('Escape');
    await expect(rowAction('importEditRow', 3)).toBeFocused();
    await rowAction('importRemoveRow', 3).press('Enter');
    await expect(table).not.toContainText(t('importDuplicate'));
    await expect(rowAction('importEditRow', 3)).toBeFocused();
    await rowAction('importEditRow', 3).press('Enter');
    await form.locator('#city-row-name-en').fill('Nazarabad Central');
    await form.getByRole('button', { name: t('importApplyRow'), exact: true }).click();
    await undo.press('Enter');
    await expect(rowAction('importEditRow', 3)).toBeFocused();
    await expect(table).toContainText(t('importDuplicate'));
    await showSource.click();
    await expect(source).toHaveValue(raw.replace(last, 'نظرآباد\tNazarabad Central'));
    await expect(form.getByText(usage(3), { exact: true })).toBeVisible();
    await expect(form.getByText(t('importPasteTooLong'), { exact: true })).toHaveCount(0);
    await form.getByRole('button', { name: t('importHideSource'), exact: true }).click();
    await rowAction('importRemoveRow', 3).click();
    expect(writes).toEqual([]);
    await form.getByRole('button', { name: t('importCities'), exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/geography\/provinces\/province-1$/);
    expect(writes).toEqual([
      {
        cities: [
          { nameFa: 'کرج', nameEn: 'Karaj' },
          { nameFa: 'نظرآباد', nameEn: 'Nazarabad Central' },
        ],
      },
    ]);
  });
}
