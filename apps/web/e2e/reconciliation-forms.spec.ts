import { test, expect, type Page } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { fillManualRecordDateTime, manualRecordDateTime } from './record-date-time-fixture';
import { t } from '@barghsa/i18n/admin-ui';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import AxeBuilder from '@axe-core/playwright';
import {
  reconciliationItem,
  paymentProfileId,
  paymentInvoiceId,
} from '../src/test/payment-review-fixtures';
import type { ReconciliationItem } from '../src/lib/reconciliation-form';

test.use({ timezoneId: 'Asia/Tehran' });
async function setup(page: Page, locale: 'en' | 'fa') {
  await crmShell(page, locale);
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Barghsa',
        appTitleFa: 'برق‌آسا',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        logoUrl: null,
        faviconUrl: null,
        darkMode: locale === 'fa',
      },
    })
  );
  let current: ReconciliationItem = {
    ...reconciliationItem,
    details: {
      postedBalance: '9007199254740993',
      ledgerPostedSum: '9007199254740000',
      postedDelta: '993',
      walletId: paymentProfileId,
      invoiceId: paymentInvoiceId,
    },
  };
  let detailStatus = 200;
  const queries: string[] = [];
  const reads: string[] = [];
  await page.route('**/api/admin/reconciliation/items**', (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/access'))
      return route.fulfill({ json: { canView: true, canResolve: true } });
    if (url.pathname.endsWith(`/${current.id}`)) {
      reads.push(url.pathname);
      return route.fulfill({ status: detailStatus, json: detailStatus === 200 ? current : {} });
    }
    queries.push(url.search);
    return route.fulfill({
      json:
        !url.searchParams.get('status') || url.searchParams.get('status') === current.status
          ? [current]
          : [],
    });
  });
  const word = (key: string) => t(`admin.reconciliation.${key}`, locale);
  const dialog = () => page.getByRole('dialog');
  const record = () => page.getByTestId('reconciliation-record');
  const button = (key: string) => record().getByRole('button', { name: word(key), exact: true });
  const openAction = async (action: 'resolve' | 'close') => {
    await record()
      .getByRole('link', { name: word(action), exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/admin/reconciliation/${current.id}/${action}(?:[?]|$)`)
    );
    await expect(record().locator('#rex-note')).toBeVisible();
  };
  const confirm = () =>
    dialog().getByRole('button', { name: t('team.confirm', locale), exact: true });
  const cancel = () =>
    dialog().getByRole('button', { name: t('team.cancel', locale), exact: true });
  const open = async () => {
    await page.getByRole('link', { name: current.description, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/reconciliation/${current.id}`));
    await expect(record()).toBeVisible();
  };
  await page.goto('/admin/reconciliation');
  await expect(page.getByRole('link', { name: current.description, exact: true })).toBeVisible();
  return {
    word,
    dialog,
    record,
    button,
    confirm,
    cancel,
    open,
    openAction,
    queries,
    reads,
    row: () => current,
    save: (next: ReconciliationItem) => {
      current = next;
    },
    readStatus: (value: number) => {
      detailStatus = value;
    },
  };
}
async function inspect(page: Page, locale: string, project: string, name: string) {
  const target =
    name === 'validation'
      ? '[data-testid="reconciliation-record"]'
      : '[data-slot="dialog-content"][data-open]';
  const dialog = page.locator(target);
  await expect(dialog).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).include(target).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && project === 'chromium') {
    await page.setViewportSize({ width: 1600, height: 2000 });
    await dialog.scrollIntoViewIfNeeded();
    await dialog.evaluate(async (node) => {
      node.scrollTop = 0;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
    });
    await expect.poll(async () => (await dialog.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
    await dialog.screenshot({
      path: test.info().outputPath(`${name}-fa.png`),
    });
  }
}
for (const locale of ['en', 'fa'] as const) {
  const number = new Intl.NumberFormat(locale);
  const noteUsage = (length: number) => `${number.format(length)} / ${number.format(1000)}`;
  for (const verb of ['resolve', 'close'] as const) {
    test(`reconciliation ${verb} protects the note and keeps the case filters (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 760 });
      const s = await setup(page, locale);
      const record = `/admin/reconciliation/${s.row().id}`;
      const search = '?severity=high';
      const path = `${record}/${verb}${search}`;
      const savedResolution =
        'The bank statement and ledger match. '.repeat(8) + 'Checked the archived entry.';
      if (verb === 'close') {
        s.save({ ...s.row(), status: 'resolved', resolutionNote: savedResolution });
      }
      const writes: unknown[] = [];
      await page.route('**/api/admin/reconciliation/items/*/*', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        writes.push(route.request().postDataJSON());
        return route.fulfill({ status: 409 });
      });
      await page.goto(path);
      const form = s.record().getByRole('form', { name: s.word(verb), exact: true });
      const cancel = form.getByRole('link', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const note = form.locator('#rex-note');
      const draft =
        locale === 'fa'
          ? ' اختلاف را با دفتر گردش بررسی کردم. '
          : ' Checked the difference against the ledger. ';
      const review = form.getByRole('button', {
        name: s.word(verb === 'close' ? 'reviewClosure' : 'reviewResolution'),
        exact: true,
      });
      await form
        .locator('summary')
        .filter({ hasText: s.word('balanceEvidence') })
        .click();
      await note.focus();
      const pasted = `  ${'x'.repeat(1000)}!  `;
      await page.keyboard.insertText(pasted);
      await expect(note).toHaveValue(pasted);
      await expect(note).toHaveAccessibleDescription(
        `${s.word('noteOverflow')} ${noteUsage(1001)}`
      );
      await review.click();
      await expect(note).toBeFocused();
      await expect(note).toHaveAttribute('aria-invalid', 'true');
      await expect(note).toHaveValue(pasted);
      await expect(s.dialog()).toHaveCount(0);
      await note.fill(draft);
      await expect(note).not.toHaveAttribute('aria-invalid', 'true');
      await expect(form.getByText(noteUsage(draft.trim().length), { exact: true })).toBeVisible();
      if (verb === 'close') {
        const saved = form.locator('summary').filter({ hasText: s.word('resolution') });
        await expect(saved).toContainText('The bank statement and ledger match.');
        await expect(form.getByText(savedResolution, { exact: true })).toBeHidden();
        await saved.press('Enter');
        await expect(form.getByText(savedResolution, { exact: true })).toBeVisible();
        await saved.press('Enter');
        await expect(note).toHaveValue(draft);
      }
      await expect(cancel).toBeInViewport();
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
        exact: true,
      });
      const stay = dialog.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      await cancel.click();
      await expect(stay).toBeFocused();
      await stay.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(path);
      await expect(note).toHaveValue(draft);

      await page.getByRole('link', { name: s.word('backToCase'), exact: true }).click();
      await expect(stay).toBeFocused();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
        .click();
      await expect(page).toHaveURL(record + search);
      await expect(
        page.getByRole('heading', { name: s.word('reviewTitle'), level: 1, exact: true })
      ).toBeVisible();
      await expect(s.record()).toContainText(s.row().description);
      await page.goBack();
      await expect(note).toHaveValue('');
      await cancel.click();
      await expect(page).toHaveURL(record + search);
      await expect(dialog).toHaveCount(0);
      expect(writes).toEqual([]);
    });
  }

  test(`reconciliation validates native fields and owns an exact lifecycle (${locale})`, async ({
    page,
  }, info) => {
    const s = await setup(page, locale);
    const writes: { verb: string; body: Record<string, unknown> }[] = [];
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/admin/reconciliation/items/*/*', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      const verb = new URL(route.request().url()).pathname.split('/').at(-1)!;
      const body = route.request().postDataJSON();
      writes.push({ verb, body });
      if (verb === 'resolve') await hold;
      const next = {
        ...s.row(),
        status:
          verb === 'investigate' ? 'investigating' : verb === 'resolve' ? 'resolved' : 'closed',
        assignedToUsername: 'reviewer',
        resolvedByUsername: verb === 'investigate' ? null : 'reviewer',
        resolutionNote: verb === 'investigate' ? null : (s.row().resolutionNote ?? body.note),
      } as ReconciliationItem;
      s.save(next);
      await route.fulfill({ json: next });
    });
    await page.getByRole('button', { name: s.word('filters'), exact: true }).click();
    const from = await manualRecordDateTime(page, 'rex-from');
    const before = await manualRecordDateTime(page, 'rex-before');
    await fillManualRecordDateTime(page, 'rex-from', '2026-03-08T02:30');
    await fillManualRecordDateTime(page, 'rex-before', '2026-03-08T04:30');
    const count = s.queries.length;
    await page.getByRole('button', { name: s.word('apply'), exact: true }).click();
    await expect(from).toBeFocused();
    await expect(from).toHaveAttribute('aria-invalid', 'true');
    expect(s.queries).toHaveLength(count);
    await fillManualRecordDateTime(page, 'rex-from', '2026-09-03T00:00');
    await fillManualRecordDateTime(page, 'rex-before', '2026-09-01T00:00');
    await page.getByRole('button', { name: s.word('apply'), exact: true }).click();
    await expect(before).toHaveAttribute('aria-invalid', 'true');
    expect(s.queries).toHaveLength(count);
    await fillManualRecordDateTime(page, 'rex-from', '2026-09-01T00:00');
    await fillManualRecordDateTime(page, 'rex-before', '2026-09-03T00:00');
    await page.getByRole('button', { name: s.word('apply'), exact: true }).click();
    await expect
      .poll(() => new URLSearchParams(s.queries.at(-1)).get('createdFrom'))
      .toBe('2026-09-01T07:00:00.000Z');
    expect(new URLSearchParams(s.queries.at(-1)).get('createdBefore')).toBe(
      '2026-09-03T07:00:00.000Z'
    );
    const priorQueueReads = s.queries.length;
    await s.open();
    expect(s.queries).toHaveLength(priorQueueReads);
    expect(s.reads).toEqual([`/api/admin/reconciliation/items/${s.row().id}`]);
    await expect(s.record().getByText(s.word('walletAmount'), { exact: true })).toBeVisible();
    await s.record().getByText(s.word('diagnostics'), { exact: true }).click();
    await expect(s.record().locator('pre')).toContainText('9007199254740993');
    await expect(s.record().getByRole('link', { name: s.word('walletLink') })).toHaveAttribute(
      'href',
      `/admin/wallet-ledger/${paymentProfileId}`
    );
    await expect(s.record().getByRole('link', { name: s.word('invoiceLink') })).toHaveAttribute(
      'href',
      `/admin/invoices/${paymentInvoiceId}`
    );
    await expect(s.record().locator('#rex-note')).toHaveCount(0);
    await s.openAction('close');
    const closure = page.getByLabel(s.word('closureReason'), { exact: true });
    await expect(closure).toHaveValue('');
    await expect(closure).toHaveAccessibleDescription(
      `${s.word('closureOpenHelp')} ${s.word('closureOpenExample')} ${noteUsage(0)}`
    );
    await closure.fill('Closure draft belongs to this action');
    await page.getByRole('link', { name: s.word('backToCase'), exact: true }).click();
    await s
      .dialog()
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await s.button('investigate').click();
    await s.confirm().click();
    await expect(page.getByRole('status').filter({ hasText: s.word('saved') })).toBeVisible();
    expect(writes).toEqual([{ verb: 'investigate', body: {} }]);
    await expect(s.record()).toContainText(s.word('investigating'));
    await expect(page.locator('#rex-status')).toHaveCount(0);
    await s.openAction('resolve');
    const note = page.getByLabel(s.word('resolutionNote'), { exact: true });
    await expect(note).toHaveValue('');
    await expect(note).toHaveAttribute('aria-required', 'true');
    const form = s.record().getByRole('form', { name: s.word('resolve'), exact: true });
    const balances = form.locator('details');
    await expect(balances.locator('summary')).toContainText(s.word('postedDifference'));
    await expect(balances.locator('summary')).toContainText(formatCurrencyIrr('993', locale));
    await expect(balances.getByText(s.word('walletAmount'), { exact: true })).toBeHidden();
    await balances.locator('summary').click();
    await expect(balances.getByText(s.word('walletAmount'), { exact: true })).toBeVisible();
    await expect(
      balances.getByText(formatCurrencyIrr('9007199254740993', locale), { exact: true })
    ).toBeVisible();
    await balances.locator('summary').click();
    await note.fill('  ');
    await s.button('reviewResolution').click();
    await expect(note).toBeFocused();
    await expect(note).toHaveAttribute('aria-invalid', 'true');
    await expect(note).toHaveAccessibleDescription(
      `${s.word('resolutionHelp')} ${s.word('noteExample')} ${noteUsage(0)} ${s.word('invalidNote')}`
    );
    await expect(note).toHaveValue('  ');
    expect(writes).toEqual([{ verb: 'investigate', body: {} }]);
    await inspect(page, locale, info.project.name, 'validation');
    await note.fill('  Ledger checked  ');
    await s.button('reviewResolution').click();
    await expect(s.dialog().getByText('Ledger checked', { exact: true })).toBeVisible();
    const confirmationEvidence = s
      .dialog()
      .locator('details')
      .filter({ hasText: s.word('balanceEvidence') });
    await expect(confirmationEvidence.locator('summary')).toContainText(
      formatCurrencyIrr('993', locale)
    );
    await confirmationEvidence.locator('summary').press('Enter');
    await expect(
      confirmationEvidence.getByText(formatCurrencyIrr('9007199254740993', locale), { exact: true })
    ).toBeVisible();
    await expect(
      confirmationEvidence.getByText(formatCurrencyIrr('9007199254740000', locale), { exact: true })
    ).toBeVisible();
    await expect(s.dialog().getByText(s.word('investigating'), { exact: true })).toBeVisible();
    await expect(s.dialog().getByText(s.word('resolved'), { exact: true })).toBeVisible();
    expect(writes).toEqual([{ verb: 'investigate', body: {} }]);
    await s.cancel().click();
    await expect(note).toHaveValue('  Ledger checked  ');
    await s
      .record()
      .locator('form')
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    await expect(s.dialog().getByText('Ledger checked', { exact: true })).toBeVisible();
    await inspect(page, locale, info.project.name, 'confirmation');
    await s.confirm().click();
    await expect.poll(() => writes.length).toBe(2);
    await s
      .dialog()
      .locator('form')
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    expect(writes[1]).toEqual({ verb: 'resolve', body: { note: 'Ledger checked' } });
    expect(writes).toHaveLength(2);
    release();
    await expect(page.getByRole('status').filter({ hasText: s.word('saved') })).toBeVisible();
    await expect(s.record().getByText('Ledger checked', { exact: true })).toBeVisible();
    await expect(s.button('reviewResolution')).toHaveCount(0);
    await expect(note).toHaveCount(0);
    await s.openAction('close');
    await expect(closure).toHaveValue('');
    await expect(closure).toHaveAccessibleDescription(
      `${s.word('closureHelp')} ${s.word('closureExample')} ${noteUsage(0)}`
    );
    const closureForm = s.record().getByRole('form', { name: s.word('close'), exact: true });
    await expect(closureForm.getByText(s.word('resolution'), { exact: true })).toBeVisible();
    await expect(
      closureForm.locator('summary').filter({ hasText: s.word('resolution') })
    ).toContainText('Ledger checked');
    await closure.fill('  Close after checking  ');
    await s.button('reviewClosure').click();
    await expect(confirmationEvidence.locator('summary')).toContainText(
      formatCurrencyIrr('993', locale)
    );
    await expect(s.dialog()).toContainText(s.word('retainedResolution'));
    await expect(s.dialog()).toContainText('Ledger checked');
    await s.confirm().click();
    await expect(page.getByRole('status').filter({ hasText: s.word('saved') })).toBeVisible();
    expect(writes[2]).toEqual({ verb: 'close', body: { note: 'Close after checking' } });
    expect(s.row().resolutionNote).toBe('Ledger checked');
    await expect(closure).toHaveCount(0);
    await expect(s.record().getByText(s.word('closed'), { exact: true })).toBeVisible();
  });

  test(`reconciliation links safe server feedback to the retained note (${locale})`, async ({
    page,
  }) => {
    const s = await setup(page, locale);
    const writes: unknown[] = [];
    await page.route('**/api/admin/reconciliation/items/*/resolve', (route) => {
      writes.push(route.request().postDataJSON());
      return route.fulfill({
        status: 400,
        json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['note'] } },
      });
    });
    await s.open();
    await s.openAction('resolve');
    const note = page.getByLabel(s.word('resolutionNote'), { exact: true });
    await note.fill('  Keep this raw draft  ');
    await s.button('reviewResolution').click();
    await s.confirm().click();
    await expect(note).toBeFocused();
    await expect(note).toHaveValue('  Keep this raw draft  ');
    await expect(note).toHaveAttribute('aria-invalid', 'true');
    const described = await note.getAttribute('aria-describedby');
    expect(described).toBeTruthy();
    await expect(page.locator(`[id="${described!.split(' ').at(-1)}"]`)).toContainText(
      s.word('invalidNote')
    );
    expect(writes).toEqual([{ note: 'Keep this raw draft' }]);
    await expect(page.getByRole('status').filter({ hasText: s.word('saved') })).toHaveCount(0);
  });

  for (const result of ['wrong-receipt', 'lost-response', 'stalled-response'] as const)
    test(`reconciliation requires exact saved-state recovery after ${result} (${locale})`, async ({
      page,
    }) => {
      const s = await setup(page, locale);
      const writes: string[] = [];
      let releaseResolve!: () => void;
      const held = new Promise<void>((resolve) => {
        releaseResolve = resolve;
      });
      if (result === 'stalled-response') await page.clock.install();
      await page.route('**/api/admin/reconciliation/items/*/*', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        const verb = new URL(route.request().url()).pathname.split('/').at(-1)!;
        writes.push(verb);
        if (verb === 'resolve') {
          s.save({
            ...s.row(),
            status: 'resolved',
            resolutionNote: 'Saved original',
            resolvedByUsername: 'reviewer',
          });
          if (result === 'stalled-response') {
            await held;
            return route.fulfill({ json: s.row() }).catch(() => {});
          }
          return route.fulfill(
            result === 'wrong-receipt'
              ? { json: { ...s.row(), id: paymentInvoiceId } }
              : { status: 503, json: {} }
          );
        }
        s.save({ ...s.row(), status: 'closed' });
        return route.fulfill({ json: s.row() });
      });
      await s.open();
      await s.openAction('resolve');
      s.readStatus(503);
      const note = page.getByLabel(s.word('resolutionNote'), { exact: true });
      await note.fill('  Retained raw explanation  ');
      await s.button('reviewResolution').click();
      await s.confirm().click();
      if (result === 'stalled-response') {
        try {
          await expect.poll(() => writes).toEqual(['resolve']);
          await expect(s.dialog().locator('button[type=submit]')).toHaveAttribute(
            'aria-busy',
            'true'
          );
          await page.clock.fastForward(15_200);
          await expect(s.record()).toContainText(s.word('unconfirmed'));
        } finally {
          releaseResolve();
        }
      }
      await expect(s.record()).toContainText(s.word('unconfirmed'));
      await expect(note).toHaveValue('  Retained raw explanation  ');
      await expect(note).toBeDisabled();
      await expect(s.button('returnToEditing')).toBeDisabled();
      await expect(s.button('reviewRetry')).toBeVisible();
      expect(s.reads).toEqual(Array(3).fill(`/api/admin/reconciliation/items/${s.row().id}`));
      expect(writes).toEqual(['resolve']);
      s.readStatus(200);
      await s.button('reviewRetry').click();
      await expect(s.record()).toContainText('Saved original');
      await expect(note).toBeDisabled();
      await expect(s.button('reviewResolution')).toBeDisabled();
      await s.button('reviewedStatus').click();
      await expect(note).toHaveCount(0);
      await expect(s.button('reviewResolution')).toHaveCount(0);
      await s.openAction('close');
      const reason = page.getByLabel(s.word('closureReason'), { exact: true });
      await expect(reason).toHaveValue('');
      await reason.fill('Verified the saved resolution');
      await s.button('reviewClosure').click();
      await expect(s.dialog()).toContainText(s.word('retainedResolution'));
      await s.confirm().click();
      await expect(page.getByRole('status').filter({ hasText: s.word('saved') })).toBeVisible();
      expect(writes).toEqual(['resolve', 'close']);
      expect(s.row().resolutionNote).toBe('Saved original');
    });

  test(`reconciliation clears private draft after an exact-read denial (${locale})`, async ({
    page,
  }) => {
    const s = await setup(page, locale);
    let writes = 0;
    await page.route('**/api/admin/reconciliation/items/*/resolve', (route) => {
      writes++;
      return route.fulfill({ status: 503, json: {} });
    });
    await s.open();
    await s.openAction('resolve');
    s.readStatus(403);
    await page.getByLabel(s.word('resolutionNote'), { exact: true }).fill('Private raw draft');
    await s.button('reviewResolution').click();
    await s.confirm().click();
    await expect(s.dialog()).toHaveCount(0);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText(s.word('forbidden'));
    await expect(page.getByText('Private raw draft', { exact: true })).toHaveCount(0);
    expect(writes).toBe(1);
    expect(s.reads).toEqual(Array(3).fill(`/api/admin/reconciliation/items/${s.row().id}`));
  });
}
