import AxeBuilder from '@axe-core/playwright';
import type { Locator } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { mockOtpStepUp, completeOtp } from './otp-step-up-fixture';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { t as appText } from '@barghsa/i18n/app';
import { tWalletLimit } from '@barghsa/i18n/wallet-limit';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tWalletReceipts } from '@barghsa/i18n/wallet-receipts';
import { retentionText } from '@barghsa/i18n/operational-retention';
import { defaultOperationalRetention } from '@barghsa/shared/admin';

async function expectRecoveryVersions(dialog: Locator, locale: 'en' | 'fa') {
  const versions = dialog.locator('dl').first();
  await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(versions.getByRole('term')).toHaveText([
    tServiceSettings('recovery.reviewActiveVersion', locale),
    tServiceSettings('recovery.reviewSourceVersion', locale),
  ]);
  await expect(versions.getByRole('definition')).toHaveText([
    (2).toLocaleString(locale),
    (1).toLocaleString(locale),
  ]);
}

for (const locale of ['en', 'fa'] as const)
  for (const wallet of [true, false])
    for (const amount of [250005, 0]) {
      test(`keeps the refreshed ${wallet ? 'top-up limit' : 'approval threshold'} draft (${locale}, ${amount})`, async ({
        page,
      }) => {
        await setupCatalogueForms(page, locale, locale === 'fa');
        const otp = await mockOtpStepUp(page);
        const label = (key: string) =>
          wallet
            ? tWalletLimit(`admin.walletLimit.${key}`, locale)
            : tWalletReceipts(`admin.receiptThreshold.${key}`, locale);
        const nav = (key: Parameters<typeof formNavigationText>[0]) =>
          formNavigationText(key, locale);
        const format = (value: number) => new Intl.NumberFormat(locale).format(value);
        const path = wallet ? 'wallet-top-up-limit' : 'dual-approval-threshold';
        const url = wallet
          ? '/admin/wallet-receipts/settings/edit'
          : '/admin/approval-requests/thresholds/edit';
        const risk = label(amount === 0 ? (wallet ? 'blocked' : 'disabled') : 'proposedEffect');
        let saved = 500000;
        let version = 0;
        const writes: unknown[] = [];
        await page.route('**/api/admin/approval-requests?*', (route) =>
          route.fulfill({ json: [] })
        );
        await page.route(`**/api/admin/config/${path}`, (route) => {
          if (route.request().method() === 'PUT') {
            if (!wallet) expect(otp.verified).toBe(true);
            writes.push(route.request().postDataJSON());
            saved = amount;
            version++;
          }
          return route.fulfill({
            json: wallet ? { limitIrR: saved, version } : { thresholdIrR: saved },
          });
        });

        await page.goto(url);
        const section = page
          .getByRole('main')
          .getByRole('region', { name: label('title'), exact: true });
        const form = section.getByRole('form', { name: label('title'), exact: true });
        const field = form.locator(wallet ? '#online-top-up-limit' : '#receipt-threshold');
        const refresh = section.getByRole('button', {
          name: label(wallet ? 'reload' : 'reloadValue'),
          exact: true,
        });
        const review = form.getByRole('button', {
          name: tWalletLimit('admin.walletLimit.review', locale),
          exact: true,
        });
        const keep = form.getByRole('button', { name: nav('keepChanges'), exact: true });
        await expect(field).toHaveValue('500000');
        await field.fill(` ${format(500000)} `);
        saved = 525000;
        version = 1;
        await refresh.click();
        await expect(field).toHaveValue('525000');
        await expect(keep).toHaveCount(0);

        const raw = ` ${format(amount)} `;
        await field.fill(raw);
        saved = 325000;
        version = 2;
        await refresh.click();
        await expect(keep).toBeEnabled();
        await expect(field).toHaveValue(raw);
        await expect(field).toHaveAttribute('readonly', '');
        await expect(review).toBeDisabled();
        if (!wallet)
          await expect(
            form.getByRole('button', {
              name: label(amount === 0 ? 'restoreSavedAmount' : 'turnOffThreshold'),
              exact: true,
            })
          ).toBeDisabled();
        await form.evaluate((node: HTMLFormElement) => node.requestSubmit());
        await expect(page.getByRole('dialog')).toHaveCount(0);

        await keep.click();
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(raw);
        await expect(form.getByRole('note')).toHaveText(risk);
        await review.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toContainText(format(325000));
        await expect(dialog).toContainText(format(amount));
        await expect(dialog.getByRole('note')).toHaveText(risk);
        const confirm = dialog.getByRole('button', {
          name: appText('team.confirm', locale),
          exact: true,
        });
        if (amount === 0) {
          const gate = wallet
            ? confirm
            : dialog.getByRole('button', {
                name: adminText('admin.stepUp.send', locale),
                exact: true,
              });
          await expect(gate).toBeDisabled();
          await dialog
            .getByLabel(confirmationText('typePhrase', locale))
            .fill(confirmationText('phrase', locale));
        }
        expect(writes).toEqual([]);
        if (wallet) await confirm.click();
        else await completeOtp(dialog, locale);
        await expect(field).toHaveValue(String(amount));
        expect(writes).toEqual([
          wallet ? { limit_irr: amount, expected_version: 2 } : { threshold_irr: amount },
        ]);
      });
    }

for (const locale of ['en', 'fa'] as const) {
  test(`reconciles unsaved monitoring retention periods after refresh in ${locale}`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, false);
    const label = (key: string) => retentionText(key, locale);
    let saved = { version: 0, policy: defaultOperationalRetention, canEdit: true };
    const writes: unknown[] = [];
    await page.route('**/api/admin/config/operational-retention', (route) => {
      if (route.request().method() === 'PUT') {
        writes.push(route.request().postDataJSON());
        saved = { version: 2, policy: { ...saved.policy, searchableLogsDays: 45 }, canEdit: true };
      }
      return route.fulfill({ json: saved });
    });
    await page.goto('/admin/operational-retention/edit');
    const main = page.getByRole('main');
    const form = main.getByRole('form', { name: label('periods'), exact: true });
    const logs = form.getByLabel(label('searchableLogsDays'), { exact: true });
    const priority = form.getByLabel(label('priorityTracesDays'), { exact: true });
    const refresh = main.getByRole('button', { name: label('refresh'), exact: true });
    const save = form.getByRole('button', { name: label('save'), exact: true });
    const keep = form.getByRole('button', { name: label('keepDraftPeriods'), exact: true });
    const discard = form.getByRole('button', {
      name: formNavigationText('discardDraft', locale),
      exact: true,
    });
    await expect(logs).toHaveValue('30');
    const draft = locale === 'fa' ? '۴۵' : '45';
    await logs.fill(draft);
    // An equivalent input must not override a real change made by another operator.
    await priority.fill(locale === 'fa' ? '۳۰' : '030');
    saved = {
      version: 1,
      policy: { ...defaultOperationalRetention, searchableLogsDays: 60, priorityTracesDays: 90 },
      canEdit: true,
    };
    await refresh.click();
    await expect(keep).toBeEnabled();
    await expect(logs).toHaveValue(draft);
    await expect(logs).toBeEnabled();
    await expect(logs).toHaveAttribute('readonly', '');
    await expect(save).toBeDisabled();
    expect(writes).toEqual([]);
    await keep.click();
    await expect(logs).toHaveValue(draft);
    await expect(logs).not.toHaveAttribute('readonly');
    await expect(priority).toHaveValue('90');
    await expect(
      form.getByText(label('savedVersion').replace('{version}', (1).toLocaleString(locale)))
    ).toBeFocused();
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('listitem')).toHaveCount(1);
    await expect(dialog.getByRole('listitem').getByRole('definition')).toHaveText(
      [60, 45].map((days) => label('days').replace('{days}', days.toLocaleString(locale)))
    );
    expect(writes).toEqual([]);
    await dialog
      .getByRole('button', { name: appText('team.confirm', locale), exact: true })
      .click();
    await expect(main.getByText(label('saved'), { exact: true }).first()).toBeVisible();
    expect(writes).toEqual([{ expectedVersion: 1, policy: saved.policy }]);

    await logs.fill('80');
    saved = { ...saved, version: 3, policy: { ...saved.policy, searchableLogsDays: 70 } };
    await refresh.click();
    await expect(discard).toBeEnabled();
    await discard.click();
    await expect(logs).toHaveValue('70');
    await expect(keep).toHaveCount(0);
    expect(writes).toHaveLength(1);

    await logs.fill('85');
    saved = { ...saved, canEdit: false };
    await refresh.click();
    await expect(logs).toHaveValue('70');
    await expect(logs).toBeDisabled();
    await expect(keep).toHaveCount(0);
  });

  test(`reviews a monitoring retention change in ${locale}`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const label = (key: string) => retentionText(key, locale);
    let saved = { version: 0, policy: defaultOperationalRetention, canEdit: true };
    const path = '**/api/admin/config/operational-retention';
    await page.route(path, (route) => {
      if (route.request().method() === 'PUT') {
        const policy = { ...defaultOperationalRetention, searchableLogsDays: 45 };
        expect(route.request().postDataJSON()).toEqual({ expectedVersion: 0, policy });
        saved = { version: 1, policy, canEdit: true };
      }
      return route.fulfill({ json: saved });
    });
    await page.goto('/admin/operational-retention');
    const section = page.getByRole('form', { name: label('periods') });
    const edit = page.getByRole('link', { name: label('editTitle'), exact: true });
    await expect(edit).toBeVisible();
    await expect(section).toHaveCount(0);
    await edit.click();
    await expect(page).toHaveURL('/admin/operational-retention/edit');
    const input = section.getByLabel(label('searchableLogsDays'));
    const save = section.getByRole('button', { name: label('save') });
    const number = (days: number) => days.toLocaleString(locale);
    const period = (days: number) => label('days').replace('{days}', number(days));
    const range = (min: number, max: number) =>
      label('allowedDays').replace('{min}', number(min)).replace('{max}', number(max));
    const savedPeriod = (days: number) => label('savedDays').replace('{period}', period(days));
    await expect(section).toContainText(label('legal'));
    await expect(section.getByRole('link', { name: label('export') })).toBeVisible();
    await expect(input).toHaveValue('30');
    await expect(input).toHaveAccessibleDescription(range(30, 365) + ' ' + savedPeriod(30));
    await input.fill(locale === 'fa' ? '۲۹' : '29');
    await save.click();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await input.fill(number(45));
    await expect(input).toHaveAccessibleDescription(range(30, 365) + ' ' + savedPeriod(30));
    const ordinary = section.getByLabel(label('ordinaryTracesDays'), { exact: true });
    const priority = section.getByLabel(label('priorityTracesDays'), { exact: true });
    await ordinary.fill(number(60));
    await expect(priority).toHaveAccessibleDescription(
      [range(60, 365), savedPeriod(30), label('traceHelp')].join(' ')
    );
    await save.click();
    await expect(priority).toBeFocused();
    await expect(priority).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await ordinary.fill(number(7));
    await expect(priority).not.toHaveAttribute('aria-invalid', 'true');
    await expect(priority).toHaveValue('30');
    await expect(priority).toHaveAccessibleDescription(
      [range(30, 365), savedPeriod(30), label('traceHelp')].join(' ')
    );
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(label('confirm'));
    const review = dialog.getByRole('region', { name: label('periodChanges') });
    const row = review.getByRole('listitem');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(label('searchableLogsDays'));
    await expect(row.getByRole('definition')).toHaveText([period(30), period(45)]);
    expect(
      (await new AxeBuilder({ page }).include('#retention-change-review').analyze()).violations
    ).toEqual([]);
    await dialog
      .getByRole('button', { name: appText('team.confirm', locale), exact: true })
      .click();
    await expect(input).toHaveValue('45');
    await expect(input).toHaveAccessibleDescription(range(30, 365) + ' ' + savedPeriod(45));
    await expect(page.getByText(label('saved'), { exact: true }).first()).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).include('form[aria-labelledby]').analyze()).violations
    ).toEqual([]);
    saved = { ...saved, canEdit: false };
    await page.getByRole('button', { name: label('refresh'), exact: true }).click();
    await expect(input).toBeDisabled();
    await expect(save).toHaveCount(0);
    await page
      .getByRole('main')
      .getByRole('link', { name: label('title'), exact: true })
      .click();
    await expect(page).toHaveURL('/admin/operational-retention');
    await expect(section).toHaveCount(0);
    await expect(edit).toHaveCount(0);
    await expect(page.getByText(label('readOnly'), { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: label('export'), exact: true })).toBeVisible();
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`contract limit recovery activates a reviewed draft separately (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const label = (key: string) => adminText(`admin.contractLimits.${key}`, locale);
    const config = { maxQuantityIncreasePercent: 20, maxContractDuration: 24, leadTimeDays: 3 };
    const sourceId = '73c785ad-6059-4055-9a19-5ad1d4b534c3';
    const draftId = '03899b68-02b2-4ff9-a52f-420ae91d5df0';
    const draft = { id: draftId, baseVersion: 2, sourceId, sourceVersion: 1, config };
    let active = { ...config, leadTimeDays: 14 };
    let baseVersion = 2;
    let pending: typeof draft | null = null;
    const path = '**/api/admin/config/contract-electricity-limits';
    await page.route(path, (route) => route.fulfill({ json: active }));
    await page.route(`${path}/rollback-history`, (route) =>
      route.fulfill({
        json: {
          baseVersion,
          items: [{ id: sourceId, version: 1, config }],
          draft: pending,
          nextBeforeVersion: null,
        },
      })
    );
    await page.route(`${path}/rollback-draft`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ sourceId, expectedVersion: 2 });
      pending = draft;
      return route.fulfill({ status: 201, json: draft });
    });
    await page.route(`${path}/rollback-activate`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ draftId, expectedVersion: 2 });
      pending = null;
      active = config;
      baseVersion = 3;
      return route.fulfill({ json: { config, version: 3, draftId } });
    });
    const history = page
      .getByRole('main')
      .getByRole('link', { name: label('recoveryTitle'), exact: true });
    const saved = page.getByRole('region', { name: label('savedLimits'), exact: true });
    const lead = saved.locator('div').filter({
      has: page.getByText(label('leadTimeDays'), { exact: true }),
    });
    const value = (days: number) => days.toLocaleString(locale);
    const activate = page.getByRole('button', { name: label('recoveryActivate'), exact: true });
    const dialog = page.getByRole('dialog');
    await page.goto('/admin/contract-limits');
    await expect(lead.locator('dd')).toContainText(value(14));
    await history.focus();
    await history.press('Enter');
    await expect(page).toHaveURL('/admin/contract-limits/history');
    await page
      .getByRole('button', {
        name: label('recoveryStage').replace('{version}', locale === 'fa' ? '۱' : '1'),
        exact: true,
      })
      .click();
    await expect(dialog).toContainText(label('recoveryStageConfirm'));
    await expectRecoveryVersions(dialog, locale);
    await dialog
      .getByRole('button', { name: tServiceSettings('recovery.createDraft', locale), exact: true })
      .click();
    await expect(activate).toBeVisible();
    expect(active.leadTimeDays).toBe(14);
    const section = page.getByRole('region', { name: label('recoveryTitle'), exact: true });
    await expect(section).toContainText(
      label('recoveryCurrent').replace('{version}', locale === 'fa' ? '۲' : '2')
    );
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await activate.click();
    await expect(dialog).toContainText(label('recoveryActivateConfirm'));
    await expectRecoveryVersions(dialog, locale);
    await dialog.getByRole('button', { name: label('recoveryActivate'), exact: true }).click();
    await expect(activate).toHaveCount(0);
    await page
      .getByRole('main')
      .getByRole('link', { name: label('title'), exact: true })
      .click();
    await expect(lead.locator('dd')).toContainText(value(3));
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`wallet top-up recovery restores the zero ceiling after a separate review (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const label = (key: string) => tWalletLimit(`admin.walletLimit.${key}`, locale);
    const recovery = (key: string) => tServiceSettings(`recovery.${key}`, locale);
    const config = { limitIrR: 0 };
    const sourceId = '73c785ad-6059-4055-9a19-5ad1d4b534c3';
    const draftId = '03899b68-02b2-4ff9-a52f-420ae91d5df0';
    const draft = { id: draftId, baseVersion: 2, sourceId, sourceVersion: 1, config };
    let active = { limitIrR: 250_000, version: 2 };
    let pending: typeof draft | null = null;
    const path = '**/api/admin/config/wallet-top-up-limit';
    await page.route(path, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({ json: active });
    });
    await page.route(`${path}/rollback-history`, (route) =>
      route.fulfill({
        json: {
          baseVersion: active.version,
          items: [{ id: sourceId, version: 1, config }],
          draft: pending,
          nextBeforeVersion: null,
        },
      })
    );
    await page.route(`${path}/rollback-draft`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ sourceId, expectedVersion: 2 });
      pending = draft;
      return route.fulfill({ status: 201, json: draft });
    });
    await page.route(`${path}/rollback-activate`, (route) => {
      expect(route.request().postDataJSON()).toEqual({ draftId, expectedVersion: 2 });
      pending = null;
      active = { ...config, version: 3 };
      return route.fulfill({ json: { config, version: 3, draftId } });
    });
    const settings = '/admin/wallet-receipts/settings';
    const search = '?queue_q=fixture';
    await page.goto(settings + search);
    const main = page.getByRole('main');
    const history = main.getByRole('link', { name: label('recoveryTitle'), exact: true });
    const current = page.getByTestId('wallet-top-up-limit-current');
    const field = page.locator('#online-top-up-limit');
    const savedAmount = (amount: number) => amount.toLocaleString(locale);
    await expect(current).toContainText(savedAmount(250_000));
    await expect(field).toHaveCount(0);
    await history.focus();
    await history.press('Enter');
    await expect(page).toHaveURL(settings + '/history' + search);
    await expect(field).toHaveCount(0);
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', {
      name: recovery('recoveryActivate'),
      exact: true,
    });
    const activate = page.getByRole('button', { name: recovery('recoveryActivate'), exact: true });
    await page
      .getByRole('button', {
        name: recovery('recoveryStage').replace('{version}', locale === 'fa' ? '۱' : '1'),
        exact: true,
      })
      .click();
    await expect(dialog).toContainText(label('blocked'));
    await expectRecoveryVersions(dialog, locale);
    await dialog.getByRole('button', { name: recovery('createDraft'), exact: true }).click();
    await expect(activate).toBeVisible();
    await expect(current).toContainText(savedAmount(250_000));
    expect(
      (await new AxeBuilder({ page }).include('#wallet-limit-recovery').analyze()).violations
    ).toEqual([]);
    await activate.click();
    await expect(dialog).toContainText(label('recoveryActivateConfirm'));
    await expect(dialog).toContainText(label('blocked'));
    await expectRecoveryVersions(dialog, locale);
    await expect(confirm).toBeDisabled();
    await dialog
      .getByLabel(confirmationText('typePhrase', locale))
      .fill(confirmationText('phrase', locale));
    await confirm.click();
    await expect(main.getByText(label('blockedCurrent'), { exact: true })).toBeVisible();
    await expect(activate).toHaveCount(0);
    await main.getByRole('link', { name: label('title'), exact: true }).click();
    await expect(page).toHaveURL(settings + search);
    await expect(main.getByText(label('blockedCurrent'), { exact: true })).toBeVisible();
  });
}

for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    const contract = (key: string) => adminText(`admin.contractLimits.${key}`, locale);
    const wallet = (key: string) => tWalletLimit(`admin.walletLimit.${key}`, locale);
    const threshold = (key: string) => tWalletReceipts(`admin.receiptThreshold.${key}`, locale);
    const cases = [
      {
        name: 'contract',
        url: '/admin/contract-limits/edit',
        path: 'contract-electricity-limits',
        form: adminText('admin.settings.contractTerms', locale),
        label: contract,
        selector: '#contract-limit-leadTimeDays',
        field: 'leadTimeDays',
        raw: locale === 'fa' ? ' ۱۴ ' : ' 14 ',
        invalid: '1e3',
        initial: { maxQuantityIncreasePercent: 20, maxContractDuration: 24, leadTimeDays: 0 },
        receipt: { maxQuantityIncreasePercent: 20, maxContractDuration: 24, leadTimeDays: 14 },
        body: {
          max_quantity_increase_percent: 20,
          max_contract_duration_months: 24,
          lead_time_days: 14,
        },
      },
      {
        name: 'wallet',
        url: '/admin/wallet-receipts/settings/edit',
        path: 'wallet-top-up-limit',
        form: wallet('title'),
        label: wallet,
        selector: '#online-top-up-limit',
        field: 'limitIrR',
        raw: locale === 'fa' ? ' ۲۵۰٬۰۰۵ ' : ' 250,005 ',
        invalid: '12,5',
        initial: { limitIrR: 2_000_000_000, version: 0 },
        receipt: { limitIrR: 250005, version: 1 },
        body: { limit_irr: 250005, expected_version: 0 },
      },
      {
        name: 'threshold',
        url: '/admin/approval-requests/thresholds/edit',
        path: 'dual-approval-threshold',
        form: threshold('title'),
        label: threshold,
        selector: '#receipt-threshold',
        field: 'thresholdIrR',
        raw: locale === 'fa' ? ' ٢٥٠٬٠٠٥ ' : ' 250,005 ',
        invalid: '9007199254740992',
        initial: { thresholdIrR: 100000 },
        receipt: { thresholdIrR: 250005 },
        body: { threshold_irr: 250005 },
      },
    ];
    for (const item of cases) {
      test(`${item.name} limit retains raw input and saves reviewed values (${locale}, dark=${dark})`, async ({
        page,
      }, info) => {
        await setupCatalogueForms(page, locale, dark);
        const otp = await mockOtpStepUp(page);
        await page.route('**/api/admin/approval-requests?*', (route) =>
          route.fulfill({ json: [] })
        );
        let value: unknown = item.initial,
          mode = 'field',
          reads = 0;
        const writes: unknown[] = [];
        await page.route(`**/api/admin/config/${item.path}`, (route) => {
          if (route.request().method() === 'GET') {
            reads++;
            return route.fulfill({ json: value });
          }
          if (item.name === 'threshold') expect(otp.verified).toBe(true);
          writes.push(route.request().postDataJSON());
          if (mode === 'field')
            return route.fulfill({
              status: 400,
              json: {
                error: { code: 'VALIDATION:INPUT:INVALID', fields: [item.field] },
                message: 'private-config-diagnostic',
              },
            });
          value = item.receipt;
          return route.fulfill({ json: value });
        });
        await page.goto(item.url);
        await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*\bdark\b)/);
        const form = page.getByRole('form', { name: item.form, exact: true, includeHidden: true });
        const field = page.locator(item.selector),
          save = form.getByRole('button', {
            name:
              item.name === 'contract'
                ? item.label('save')
                : tWalletLimit('admin.walletLimit.review', locale),
            exact: true,
            includeHidden: true,
          });
        await field.fill(item.invalid);
        await save.click();
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(item.invalid);
        expect(writes).toEqual([]);
        if (item.name !== 'contract') {
          await field.fill(locale === 'fa' ? '۰' : '0');
          const zero = item.label(item.name === 'threshold' ? 'disabled' : 'blocked');
          await expect(form.getByRole('note')).toHaveText(zero);
          await save.click();
          const zeroReview = page.getByRole('dialog');
          await expect(zeroReview.getByRole('note')).toHaveText(zero);
          await zeroReview
            .getByRole('button', { name: appText('team.cancel', locale), exact: true })
            .click();
          await expect(zeroReview).toHaveCount(0);
          expect(writes).toEqual([]);
        }
        await field.fill(item.raw);
        const exactToman = locale === 'fa' ? '۲۵٬۰۰۰٫۵' : '25,000.5';
        if (item.name !== 'contract') {
          const proposed =
            item.name === 'wallet' ? '#online-top-up-limit-toman' : '#receipt-threshold-value';
          await expect(form.locator(proposed)).toContainText(exactToman);
          await expect(form.getByRole('note')).toHaveText(item.label('proposedEffect'));
        }
        await save.click();
        let dialog = page.getByRole('dialog');
        if (item.name === 'contract') {
          const review = dialog.locator('dl');
          const unit = item.label('unit.leadTimeDays');
          await expect(review.locator('dt')).toHaveText([item.label('leadTimeDays')]);
          await expect(review.locator('bdi')).toHaveText(
            locale === 'fa' ? [`۰ ${unit}`, `۱۴ ${unit}`] : [`0 ${unit}`, `14 ${unit}`]
          );
        } else {
          await expect(dialog).toContainText(exactToman);
          await expect(dialog.getByRole('note')).toHaveText(item.label('proposedEffect'));
        }
        if (item.name === 'threshold') await completeOtp(dialog, locale);
        else
          await dialog
            .getByRole('button', { name: appText('team.confirm', locale), exact: true })
            .click();
        await expect(dialog).toHaveCount(0);
        await expect(field).toBeFocused();
        await expect(field).toHaveValue(item.raw);
        await expect(field).toBeEnabled();
        expect(writes).toEqual([item.body]);
        expect(reads).toBe(1);
        await expect(page.getByText('private-config-diagnostic')).toHaveCount(0);
        const error = form.getByRole('alert');
        await expect(error).toBeVisible();
        expect((await field.getAttribute('aria-describedby'))!.split(' ')).toContain(
          await error.getAttribute('id')
        );
        expect(
          (await new AxeBuilder({ page }).include(`form:has(${item.selector})`).analyze())
            .violations
        ).toEqual([]);
        const bounds = await field.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
        if (locale === 'fa' && dark && info.project.name === 'mobile-safari') {
          const viewport = page.viewportSize()!;
          await page.setViewportSize({ ...viewport, height: 1400 });
          await form.screenshot({
            path: `/tmp/barghsa-limit-settings-${item.name}-fa-dark-mobile.png`,
          });
          await page.setViewportSize(viewport);
        }
        mode = 'success';
        await save.click();
        dialog = page.getByRole('dialog');
        if (item.name === 'threshold') await completeOtp(dialog, locale);
        else
          await dialog
            .getByRole('button', { name: appText('team.confirm', locale), exact: true })
            .click();
        await expect(dialog).toHaveCount(0);
        expect(writes).toEqual([item.body, item.body]);
        await expect(field).toBeEnabled();
        await expect(
          page
            .getByRole('status')
            .filter({ hasText: item.label('saved') })
            .first()
        ).toBeVisible();
        await field.fill('2');
        await expect(
          page
            .locator('main')
            .getByRole('status')
            .filter({ hasText: item.label('saved') })
        ).toHaveCount(0);
      });
    }
  }
