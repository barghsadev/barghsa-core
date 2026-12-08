import { crmShell } from './crm-shell-fixture';
import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { notificationFormText } from '@barghsa/i18n/notification-forms';

const correctionsPage = '/admin/failed-notifications/corrections';
const recordUrl = '**/api/admin/notifications/customer-corrections/*';
const row = {
  id: '10000000-0000-4000-8000-000000000001',
  address: 'recipient@example.test',
  profileId: null,
  createdAt: '2026-09-01T10:00:00Z',
  resolvedAt: null,
  resolutionNote: null,
};
for (const locale of ['en', 'fa'] as const) {
  const fa = locale === 'fa';
  const copy = {
    title: fa ? 'پیگیری اصلاح اطلاعات مشتری' : 'Customer contact corrections',
    refresh: fa ? 'تازه‌سازی پیگیری‌ها' : 'Refresh corrections',
    next: fa ? 'صفحه بعد پیگیری‌ها' : 'Next corrections',
    previous: fa ? 'صفحه قبل پیگیری‌ها' : 'Previous corrections',
    resolve: fa ? 'ثبت نتیجه پیگیری' : 'Record follow-up',
    note: fa ? 'نتیجه پیگیری' : 'Follow-up outcome',
    save: fa ? 'بررسی نتیجه پیگیری' : 'Review follow-up',
    back: fa ? 'بازگشت به پیگیری‌های اطلاعات تماس' : 'Back to contact corrections',
    completed: fa ? 'کارهای انجام‌شده' : 'Completed tasks',
  };
  test(`correction queue guards access, validates pages and recovers (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await crmShell(page, locale);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    let canView = false,
      malformed = true;
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView, canRetry: false } })
    );
    await page.route('**/api/admin/failed-notifications?*', (route) => route.fulfill({ json: [] }));
    const requests: number[] = [];
    await page.route('**/api/admin/notifications/customer-corrections?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      const offset = Number(query.get('offset'));
      requests.push(offset);
      if (query.get('completed') === 'true') return route.fulfill({ json: [] });
      const rows = offset
        ? [{ ...row, address: 'second-page@example.test' }]
        : Array.from({ length: 26 }, (_, i) => ({
            ...row,
            id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
            address: `recipient${i}@example.test`,
          }));
      return route.fulfill({ json: malformed ? [{ ...row, id: 'wrong' }] : rows });
    });
    await page.route(recordUrl, (route) =>
      route.fulfill({ json: { ...row, address: 'second-page@example.test' } })
    );
    await page.goto('/admin/failed-notifications');
    await page.getByRole('link', { name: copy.title, exact: true }).click();
    await expect(page).toHaveURL(correctionsPage);
    const panel = page.getByRole('region', { name: copy.title });
    await expect(panel.getByRole('alert')).toBeVisible();
    expect(requests).toEqual([]);
    canView = true;
    await panel.getByRole('button', { name: copy.refresh }).click();
    await expect(panel.getByRole('alert')).toBeVisible();
    malformed = false;
    await panel.getByRole('button', { name: copy.refresh }).click();
    await expect(panel.getByRole('listitem')).toHaveCount(25);
    await expect(panel.getByRole('link', { name: copy.resolve })).toHaveCount(0);
    await panel.getByRole('button', { name: copy.next }).click();
    await expect(panel.getByText('second-page@example.test')).toBeVisible();
    expect(requests).toContain(25);
    await panel.getByRole('link', { name: 'second-page@example.test' }).click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === correctionsPage + '/' + row.id && url.searchParams.get('offset') === '25'
    );
    await expect(panel.getByText('second-page@example.test')).toBeVisible();
    await expect(panel.getByRole('link', { name: copy.resolve })).toHaveCount(0);
    await page.getByRole('link', { name: copy.back, exact: true }).click();
    await expect(panel.getByText('second-page@example.test')).toBeVisible();
    await panel.getByRole('button', { name: copy.previous }).click();
    await expect(panel.getByRole('listitem')).toHaveCount(25);
    await expect(panel).toHaveAttribute('dir', fa ? 'rtl' : 'ltr');
    expect(
      (await new AxeBuilder({ page }).include(`[aria-label="${copy.title}"]`).analyze()).violations
    ).toEqual([]);
    await panel.getByRole('link', { name: copy.completed, exact: true }).click();
    await expect(panel.getByRole('listitem')).toHaveCount(0);
  });

  test(`staff can keep or discard an unsaved correction note (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await crmShell(page, locale);
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView: true, canRetry: true } })
    );
    await page.route(recordUrl, (route) => route.fulfill({ json: row }));
    const record = `${correctionsPage}/${row.id}`;
    let writes = 0;
    await page.route(
      `**/api/admin/notifications/customer-corrections/${row.id}/resolve`,
      (route) => {
        writes++;
        return route.fulfill({ status: 409 });
      }
    );
    await page.goto(record);
    const resolve = page.getByRole('link', { name: copy.resolve, exact: true });
    const cancel = page.getByRole('link', {
      name: confirmationText('cancel', locale),
      exact: true,
    });
    const outcome = page.getByLabel(copy.note, { exact: true });
    const note = fa ? 'نشانی را بررسی کردم.' : 'Checked the contact address.';
    const dialog = page.getByRole('dialog', {
      name: notificationFormText('correctionLeaveTitle', locale),
    });
    const stay = dialog.getByRole('button', {
      name: notificationFormText('correctionKeepEditing', locale),
    });
    const discard = dialog.getByRole('button', {
      name: notificationFormText('correctionDiscardNote', locale),
    });

    await resolve.click();
    await outcome.fill(note);
    await cancel.click();
    await expect(stay).toBeFocused();
    await stay.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(outcome).toBeFocused();
    await expect(outcome).toHaveValue(note);
    await expect(page).toHaveURL(`${record}/resolve`);

    await page.evaluate(() => history.back());
    await expect(dialog).toBeVisible();
    await discard.click();
    await expect(page).toHaveURL(record);
    await resolve.click();
    await expect(outcome).toHaveValue('');
    await cancel.click();
    await expect(page).toHaveURL(record);
    await expect(dialog).toHaveCount(0);
    expect(writes).toBe(0);
  });

  test(`refresh keeps a correction note tied to its reported contact (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await crmShell(page, locale);
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView: true, canRetry: true } })
    );
    let current = row;
    await page.route(recordUrl, (route) => route.fulfill({ json: current }));
    let writes = 0;
    await page.route(
      `**/api/admin/notifications/customer-corrections/${row.id}/resolve`,
      (route) => {
        writes++;
        return route.fulfill({ status: 409 });
      }
    );
    await page.goto(`${correctionsPage}/${row.id}/resolve`);
    const panel = page.getByRole('region', { name: copy.title });
    const outcome = panel.getByLabel(copy.note, { exact: true });
    const review = panel.getByRole('button', { name: copy.save });
    const refresh = panel.getByRole('button', { name: copy.refresh });
    const previousNote = fa ? 'نشانی قبلی بررسی شد.' : 'Checked the previous address.';
    const newNote = fa ? 'نشانی جدید با مشتری تأیید شد.' : 'Confirmed the new address.';
    const changed = { ...row, address: 'changed@example.test' };
    await outcome.fill(previousNote);
    await refresh.click();
    await expect(review).toBeEnabled();
    await expect(outcome).toHaveValue(previousNote);

    current = changed;
    await refresh.click();
    const context = notificationFormText('correctionNoteChanged', locale);
    await expect(panel.getByText(changed.address, { exact: true })).toBeVisible();
    await expect(panel.getByRole('status').filter({ hasText: context })).toBeVisible();
    await expect(outcome).toHaveValue('');
    await expect(review).toBeDisabled();

    current = row;
    await refresh.click();
    await expect(outcome).toHaveValue(previousNote);
    await expect(review).toBeEnabled();

    current = changed;
    await refresh.click();
    await expect(outcome).toHaveValue('');
    await outcome.fill(newNote);
    await review.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(changed.address, { exact: true })).toBeVisible();
    await expect(dialog.getByText(newNote, { exact: true })).toBeVisible();
    await expect(dialog.getByText(previousNote, { exact: true })).toHaveCount(0);
    expect(writes).toBe(0);
  });

  test(`a different saved correction outcome is distinguished from the attempted submission (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView: true, canRetry: true } })
    );
    const attempted = fa ? 'با مشتری تماس گرفتم.' : 'Called the customer.';
    const saved = fa ? 'اطلاعات تماس در پرونده به‌روز شد.' : 'Updated the contact record.';
    let current = row;
    let writes = 0;
    await page.route(recordUrl, (route) => route.fulfill({ json: current }));
    await page.route(
      `**/api/admin/notifications/customer-corrections/${row.id}/resolve`,
      (route) => {
        expect(route.request().postDataJSON()).toEqual({ note: attempted });
        writes++;
        return route.fulfill({ json: {} });
      }
    );
    await page.goto(`${correctionsPage}/${row.id}/resolve?offset=25`);
    const panel = page.getByRole('region', { name: copy.title });
    const outcome = panel.getByLabel(copy.note, { exact: true });
    await outcome.fill(attempted);
    await panel.getByRole('button', { name: copy.save, exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: confirmationText('confirm', locale), exact: true })
      .click();
    await expect(panel.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
    await expect(outcome).toHaveValue(attempted);

    current = { ...row, resolvedAt: '2026-09-13T10:00:00Z', resolutionNote: saved };
    await panel.getByRole('button', { name: copy.refresh, exact: true }).click();
    await expect(panel.getByRole('alert')).toHaveText(
      notificationFormText('correctionRecoveryClosed', locale)
    );
    await expect(panel.getByText(saved, { exact: true })).toBeVisible();
    await expect(panel.getByText(attempted, { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('form')).toHaveCount(0);
    await expect(page.getByRole('link', { name: copy.back, exact: true })).toHaveAttribute(
      'href',
      `${correctionsPage}?offset=25`
    );
    expect(writes).toBe(1);
  });

  test(`correction completion retains notes through step-up and rejects a wrong acknowledgment (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 620 });
    await crmShell(page, locale);
    await page.clock.install();
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView: true, canRetry: true } })
    );
    await page.route('**/api/admin/failed-notifications?*', (route) => route.fulfill({ json: [] }));
    let saved = false,
      calls = 0,
      openRows = [row];
    const note = fa
      ? 'Verified recipient@example.test by phone.'
      : 'نشانی recipient@example.test تلفنی تأیید شد.';
    const acknowledgment = { ...row, resolvedAt: '2026-09-13T10:00:00Z', resolutionNote: note };
    await page.route('**/api/admin/notifications/customer-corrections?*', (route) => {
      const completed = new URL(route.request().url()).searchParams.get('completed') === 'true';
      return route.fulfill({
        json: completed ? (saved ? [acknowledgment] : []) : saved ? [] : openRows,
      });
    });
    await page.route(recordUrl, (route) =>
      route.fulfill(saved ? { json: acknowledgment } : { json: openRows[0] })
    );
    await page.route(
      `**/api/admin/notifications/customer-corrections/${row.id}/resolve`,
      (route) => {
        expect(route.request().postDataJSON()).toEqual({ note });
        expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf');
        calls++;
        if (calls === 1) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
        if (calls === 2)
          return route.fulfill({
            json: { ...acknowledgment, id: '10000000-0000-4000-8000-000000000002' },
          });
        if (calls === 3) return;
        saved = true;
        return route.fulfill({ json: acknowledgment });
      }
    );
    let stepUps = 0;
    await page.route('**/api/auth/step-up', (route) => {
      stepUps++;
      expect(route.request().postDataJSON()).toEqual({ password: 'fixture-password' });
      expect(route.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      return route.fulfill({ json: { verified: true } });
    });
    await page.route('**/api/admin/notifications/templates', (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto('/admin/failed-notifications');
    await page
      .context()
      .addCookies([
        { url: new URL(page.url()).origin, name: 'barghsa_csrf', value: 'fixture-csrf' },
      ]);
    await page.getByRole('link', { name: copy.title, exact: true }).click();
    await expect(page).toHaveURL(correctionsPage);
    const panel = page.getByRole('region', { name: copy.title });
    const refresh = panel.getByRole('button', { name: copy.refresh });
    const save = panel.getByRole('button', { name: copy.save });
    const retry = panel.getByRole('button', {
      name: notificationFormText('correctionReviewRetry', locale),
    });
    await panel.getByRole('link', { name: copy.resolve, exact: true }).click();
    await expect(page).toHaveURL(correctionsPage + '/' + row.id + '/resolve');
    await page.reload();
    const outcome = panel.getByLabel(copy.note, { exact: true });
    await expect(panel.getByRole('heading', { name: copy.resolve, exact: true })).toBeFocused();
    await expect(save).toBeInViewport({ ratio: 0.99 });
    await expect(save).toBeEnabled();
    await expect(outcome).toHaveAttribute('aria-required', 'true');
    await expect(outcome).toHaveAccessibleDescription(
      notificationFormText('correctionNotePrompt', locale)
    );
    await page.keyboard.press('Tab');
    await expect(refresh).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(outcome).toBeFocused();
    await expect
      .poll(() =>
        outcome.evaluate((field) => {
          const actions = field.closest('form')?.querySelector('.record-editor-sticky-actions');
          return (
            !!actions && field.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top
          );
        })
      )
      .toBe(true);
    await outcome.fill('   ');
    await save.press('Enter');
    await expect(outcome).toBeFocused();
    await expect(outcome).toHaveAttribute('aria-invalid', 'true');
    await expect(outcome).toHaveAccessibleDescription(
      notificationFormText('correctionNotePrompt', locale)
    );
    await expect(panel.getByRole('alert')).toHaveText(
      notificationFormText('correctionNotePrompt', locale)
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(calls).toBe(0);
    const tooLong = 'a'.repeat(2000) + ' retained ending';
    await outcome.fill(tooLong);
    await expect(outcome).toHaveValue(tooLong);
    await expect(outcome).toHaveAccessibleDescription(
      notificationFormText('correctionNoteLimit', locale)
    );
    await save.click();
    await expect(outcome).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(calls).toBe(0);
    await outcome.fill(`  ${note}  `);
    await expect(outcome).not.toHaveAttribute('aria-invalid', 'true');
    const numbers = new Intl.NumberFormat(locale);
    await expect(outcome.locator('..').locator('bdi')).toHaveText(
      `${numbers.format(note.length + 4)} / ${numbers.format(2000)}`
    );
    expect(
      (await new AxeBuilder({ page }).include('[data-slot="correction-record"]').analyze())
        .violations
    ).toEqual([]);
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: copy.resolve, exact: true })).toBeFocused();
    await expect(dialog.getByText(row.address, { exact: true })).toBeVisible();
    await expect(dialog.getByText(note, { exact: true })).toBeVisible();
    const confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await confirm.click();
    await dialog.locator('input[type="password"]').fill('fixture-password');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
    await expect(panel.getByText(row.address, { exact: true })).toBeVisible();
    await expect(outcome).toHaveValue(note);
    await expect(save).toBeDisabled();
    await expect(refresh).toBeFocused();
    expect(calls).toBe(2);
    await panel
      .getByRole('link', { name: confirmationText('cancel', locale), exact: true })
      .click();
    const leave = page.getByRole('dialog', {
      name: notificationFormText('correctionLeaveTitle', locale),
    });
    await expect(leave).toContainText(notificationFormText('correctionLeaveUnconfirmed', locale));
    await leave
      .getByRole('button', { name: notificationFormText('correctionKeepEditing', locale) })
      .click();
    await expect(outcome).toHaveValue(note);
    await expect(refresh).toBeFocused();
    await refresh.click();
    await expect(
      panel
        .getByRole('status')
        .filter({ hasText: notificationFormText('correctionRecoveryOpen', locale) })
    ).toBeVisible();
    await expect(outcome).toHaveAccessibleDescription(
      notificationFormText('correctionHeldNote', locale)
    );
    await expect(outcome).toHaveJSProperty('readOnly', true);
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(dialog.locator('input[type="password"]')).toHaveCount(0);
    await confirm.click();
    await expect.poll(() => calls).toBe(3);
    await page.clock.fastForward(15_001);
    await expect(dialog).toHaveCount(0);
    await expect(panel.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
    await expect(outcome).toHaveValue(note);
    await expect(outcome).toHaveJSProperty('readOnly', true);
    await expect(save).toBeDisabled();

    openRows = [{ ...row, address: 'changed@example.test' }];
    await refresh.click();
    await expect(panel.getByText('changed@example.test', { exact: true })).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveText(
      notificationFormText('correctionRecoveryChanged', locale)
    );
    await expect(outcome).toHaveValue('');
    await expect(outcome).toHaveJSProperty('readOnly', true);
    await expect(save).toBeDisabled();
    expect(calls).toBe(3);
    openRows = [row];
    await refresh.click();
    await expect(retry).toBeEnabled();
    await expect(outcome).toHaveValue(note);
    await retry.click();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(outcome).toHaveCount(0);
    const savedNotice = fa
      ? 'نتیجه پیگیری ثبت شد. ارسال ایمیل همچنان مسدود است.'
      : 'Follow-up recorded. Email remains suppressed.';
    await expect(panel.getByRole('status').filter({ hasText: savedNotice })).toHaveText(
      savedNotice
    );
    await expect(panel.getByText(note, { exact: true })).toHaveCSS('direction', fa ? 'ltr' : 'rtl');
    await page.getByRole('link', { name: copy.back, exact: true }).click();
    await panel.getByRole('link', { name: copy.completed, exact: true }).click();
    await expect(panel.getByText(note, { exact: true })).toBeVisible();
    expect(calls).toBe(4);
    expect(stepUps).toBe(1);
  });
}

test('a committed correction with a lost receipt reconciles its dedicated record without another write', async ({
  page,
}) => {
  await crmShell(page, 'en');
  await page.clock.install();
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'UTC' } })
  );
  let canView = true,
    committed = false,
    writes = 0;
  const note = 'Checked the customer contact record';
  await page.route('**/api/admin/failed-notifications/access', (route) =>
    route.fulfill({ json: { canView, canRetry: canView } })
  );
  await page.route('**/api/admin/failed-notifications?*', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/admin/notifications/customer-corrections?*', (route) => {
    const completed = new URL(route.request().url()).searchParams.get('completed') === 'true';
    return route.fulfill({
      json: completed
        ? committed
          ? [{ ...row, resolvedAt: '2026-09-13T10:00:00Z', resolutionNote: note }]
          : []
        : committed
          ? []
          : [row],
    });
  });
  await page.route(recordUrl, (route) =>
    route.fulfill({
      json: committed ? { ...row, resolvedAt: '2026-09-13T10:00:00Z', resolutionNote: note } : row,
    })
  );
  await page.route(`**/api/admin/notifications/customer-corrections/${row.id}/resolve`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ note });
    writes++;
    committed = true;
  });
  await page.goto(correctionsPage + '/' + row.id + '/resolve');
  const panel = page.getByRole('region', { name: 'Customer contact corrections' });
  const refresh = panel.getByRole('button', { name: 'Refresh corrections' });
  const save = panel.getByRole('button', { name: 'Review follow-up' });
  const outcome = panel.getByLabel('Follow-up outcome');
  await expect(panel.getByRole('heading', { name: 'Record follow-up', exact: true })).toBeFocused();
  await outcome.fill(note);
  await save.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect.poll(() => writes).toBe(1);
  await page.clock.fastForward(15_001);
  await expect(dialog).toHaveCount(0);
  await expect(outcome).toHaveValue(note);
  await expect(save).toBeDisabled();
  await refresh.click();
  await expect(outcome).toHaveCount(0);
  await expect(panel.getByText(note, { exact: true })).toBeVisible();
  await expect(panel.getByText('Follow-up recorded. Email remains suppressed.')).toBeVisible();
  expect(writes).toBe(1);

  canView = false;
  await refresh.click();
  await expect(panel.getByRole('alert')).toHaveText('You do not have permission for this action.');
  await expect(panel.getByText(row.address, { exact: true })).toHaveCount(0);
  canView = true;
  await refresh.click();
  await expect(panel.getByText(note, { exact: true })).toBeVisible();
  await expect(outcome).toHaveCount(0);
  expect(writes).toBe(1);
});
