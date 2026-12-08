import { checkRoutePresentation } from './route-presentation';
import { test, expect, type Page, type TestInfo } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { tMaintenance } from '@barghsa/i18n/maintenance';
import { standardMaintenanceNotice } from '@barghsa/i18n/maintenance-public';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import { setFixedCalendarTime } from './fixed-calendar-time';
import { t } from '@barghsa/i18n/admin-ui';
import AxeBuilder from '@axe-core/playwright';
import type { MaintenanceSetting } from '../src/lib/maintenance-form';

test.use({ timezoneId: 'America/Los_Angeles' });
async function setup(page: Page, locale: 'en' | 'fa', initial?: Partial<MaintenanceSetting>) {
  await crmShell(page, locale);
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
  let current: MaintenanceSetting = {
    capability: 'electricity_checkout',
    active: true,
    reason: { fa: 'در حال بررسی خدمت', en: 'Service is being checked' },
    estimatedUntil: '2099-01-01T00:00:32.000Z',
    owner: 'Operations',
    version: 1,
    updatedAt: '2026-10-05T00:00:00.000Z',
    ...initial,
  };
  let status = 200,
    malformed = false;
  await page.route('**/api/admin/maintenance', (route) =>
    route.fulfill({
      status,
      json: malformed
        ? []
        : [
            current,
            ...(['saving_orders', 'solar_requests', 'wallet_topup', 'ai_chat'] as const).map(
              (capability) => ({
                capability,
                active: false,
                reason: null,
                estimatedUntil: null,
                owner: null,
                version: 0,
                updatedAt: null,
              })
            ),
          ],
    })
  );
  let canEdit = true;
  let detailReads = 0;
  await page.route('**/api/admin/maintenance/electricity_checkout', (route) => {
    detailReads++;
    return route.fulfill({ status, json: malformed ? {} : { ...current, canEdit } });
  });
  const word = (key: string) => tMaintenance(key, locale);
  const confirm = () =>
    page.getByRole('dialog').getByRole('button', { name: t('team.confirm', locale), exact: true });
  const confirmPause = async () => {
    await expect(confirm()).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm().click();
  };
  await page.goto('/admin/maintenance');
  await expect(page.getByRole('heading', { name: word('adminTitle'), exact: true })).toBeVisible();
  await page
    .getByRole('link', { name: `${word('manage')} · ${word('electricity_checkout')}`, exact: true })
    .click();
  await expect(page.getByRole('heading', { name: word('editSetting'), exact: true })).toBeVisible();
  return {
    word,
    confirm,
    confirmPause,
    save: (value: MaintenanceSetting) => {
      current = value;
    },
    row: () => current,
    reads: () => detailReads,
    allowEdit: (value: boolean) => {
      canEdit = value;
    },
    read: (value: number, bad = false) => {
      status = value;
      malformed = bad;
    },
  };
}
async function inspect(page: Page, locale: string, info: TestInfo, name: string) {
  const dialog = page.getByRole('dialog');
  const inDialog = (await dialog.count()) > 0;
  if (inDialog) await expect(dialog).toHaveCSS('opacity', '1');
  expect(
    (await new AxeBuilder({ page }).include(inDialog ? '[role="dialog"]' : 'main > div').analyze())
      .violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && info.project.name === 'chromium') {
    await page.setViewportSize({ width: 1600, height: 2000 });
    if (inDialog) await dialog.scrollIntoViewIfNeeded();
    else
      await page
        .getByRole('heading', { name: tMaintenance('electricity_checkout', 'fa'), exact: true })
        .scrollIntoViewIfNeeded();
    const path = info.outputPath(`${name}-fa.png`);
    if (inDialog) await dialog.screenshot({ path });
    else
      await page
        .locator('section')
        .filter({
          has: page.getByRole('heading', {
            name: tMaintenance('electricity_checkout', 'fa'),
            exact: true,
          }),
        })
        .screenshot({ path });
  }
}
for (const locale of ['en', 'fa'] as const) {
  test(`maintenance settings reopen the same capability after refresh (${locale})`, async ({
    page,
  }) => {
    const { word, row, reads, allowEdit } = await setup(page, locale);
    await expect(page).toHaveURL(`/admin/maintenance/${row().capability}/edit`);
    expect(reads()).toBe(1);
    const owner = page.getByRole('textbox', { name: word('owner'), exact: true });
    await owner.fill('Temporary reviewer');
    await page.reload();
    await expect(owner).toHaveValue(row().owner ?? '');
    await page.goBack();
    await expect(owner).toHaveCount(0);
    await page.goto(`/admin/maintenance?selected=${row().capability}`);
    await expect(page).toHaveURL(`/admin/maintenance/${row().capability}/edit`);
    await expect(owner).toHaveValue(row().owner ?? '');
    allowEdit(false);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(word('readOnly'));
    await expect(owner).toHaveCount(0);
  });

  test(`maintenance restores history into a separate reviewed draft (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, confirmPause, save, row } = await setup(page, locale, {
      active: false,
      reason: null,
      estimatedUntil: null,
      owner: null,
      version: 3,
    });
    const source = {
      id: '01900000-0000-7000-8000-000000000001',
      setting: {
        ...row(),
        active: true,
        reason: { fa: 'در حال بازبینی', en: 'Reviewing the service' },
        owner: 'Operations',
        estimatedUntil: '2099-01-01T00:00:32.000Z',
        version: 2,
      },
    };
    const recovery = {
      id: '01900000-0000-7000-8000-000000000002',
      sourceId: source.id,
      baseVersion: 3,
      setting: source.setting,
    };
    let stored = false;
    const stages: unknown[] = [],
      activations: unknown[] = [];
    await page.route('**/api/admin/maintenance/electricity_checkout/history', (route) =>
      route.fulfill({
        json: {
          baseVersion: 3,
          items: [source],
          nextBeforeVersion: null,
          draft: stored ? recovery : null,
        },
      })
    );
    await page.route('**/api/admin/maintenance/electricity_checkout/rollback-draft', (route) => {
      stages.push(route.request().postDataJSON());
      stored = true;
      return route.fulfill({ status: 201, json: locale === 'fa' ? {} : recovery });
    });
    await page.route('**/api/admin/maintenance/electricity_checkout', (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      activations.push(route.request().postDataJSON());
      const next = { ...source.setting, version: 4 };
      save(next);
      return route.fulfill({ json: next });
    });
    await page.getByRole('button', { name: word('history'), exact: true }).click();
    const version = new Intl.NumberFormat(locale, { useGrouping: false }).format(2);
    await page
      .getByRole('button', {
        name: word('restoreRevision').replace('{version}', version),
        exact: true,
      })
      .click();
    await confirm().click();
    if (locale === 'fa') {
      await expect(page.getByText(word('unconfirmedDraft'), { exact: true })).toBeVisible();
      await page
        .getByRole('button', {
          name: word('resumeRecovery').replace('{version}', version),
          exact: true,
        })
        .click();
    }
    await expect(page.getByRole('radio', { name: word('active'), exact: true })).toBeChecked();
    await expect(page.getByLabel(word('reasonEn'), { exact: true })).toHaveValue(
      source.setting.reason.en
    );
    expect(stages).toEqual([{ sourceId: source.id, expectedVersion: 3 }]);
    expect(activations).toEqual([]);
    expect(row()).toMatchObject({ version: 3, active: false });
    await inspect(page, locale, info, 'maintenance-recovery-draft');
    await page.getByRole('button', { name: word('activateRecovery'), exact: true }).click();
    await confirmPause();
    await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
    expect(activations).toEqual([
      {
        active: true,
        reason: source.setting.reason,
        owner: source.setting.owner,
        estimatedUntil: source.setting.estimatedUntil,
        expectedVersion: 3,
        rollbackDraftId: recovery.id,
      },
    ]);
    expect(row()).toMatchObject({ version: 4, active: true });
  });
  test(`maintenance can keep the pause rationale private (${locale})`, async ({ page }, info) => {
    const { word, confirmPause, save, row } = await setup(page, locale);
    const standard = page.getByRole('radio', { name: word('standardNotice'), exact: true });
    const custom = page.getByRole('radio', { name: word('writeNotice'), exact: true });
    const publicReason = row().reason!;
    const number = new Intl.NumberFormat(locale);
    const usage = (length: number) => `${number.format(length)} / ${number.format(500)}`;
    await expect(custom).toBeChecked();
    await expect(standard).toHaveAccessibleDescription(word('privateMessageHelp'));
    await expect(custom).toHaveAccessibleDescription(word('publicMessageHelp'));
    await expect(page.getByLabel(word('reasonEn'), { exact: true })).toHaveAccessibleDescription(
      `${tMaintenance('reasonExample', 'en')} ${usage(publicReason.en.length)}`
    );
    await expect(page.getByLabel(word('owner'), { exact: true })).toHaveAccessibleDescription(
      word('ownerExample')
    );
    await standard.focus();
    await standard.press('Space');
    await expect(standard).toBeChecked();
    await expect(page.getByLabel(word('privateReasonEn'), { exact: true })).toHaveValue('');
    const privateReason = { fa: 'دلیل داخلی آزمایشی', en: 'Private fixture rationale' };
    const persianRationale = page.getByLabel(word('privateReasonFa'), { exact: true });
    const englishRationale = page.getByLabel(word('privateReasonEn'), { exact: true });
    await expect(persianRationale).toHaveAttribute('lang', 'fa');
    await expect(englishRationale).toHaveAttribute('lang', 'en');
    await persianRationale.fill(privateReason.fa);
    await englishRationale.fill(privateReason.en);
    await expect(englishRationale).toHaveAccessibleDescription(
      `${tMaintenance('privateExample', 'en')} ${usage(privateReason.en.length)}`
    );
    const longRationale =
      'Reviewing the service after maintenance. '.repeat(15).slice(0, 500) + ' END';
    await englishRationale.fill('');
    await page.keyboard.insertText(longRationale);
    await expect(englishRationale).toHaveValue(longRationale);
    await expect(englishRationale).toHaveAttribute('aria-invalid', 'true');
    await expect(englishRationale).toHaveAccessibleDescription(
      `${word('invalidReason')} ${usage(longRationale.length)}`
    );
    await custom.check();
    await standard.check();
    await expect(englishRationale).toHaveValue(longRationale);
    await englishRationale.fill(privateReason.en);
    const preview = page.getByRole('region', { name: word('publicNotice'), exact: true });
    await expect(
      preview
        .getByRole('heading', { name: word('publicNotice'), exact: true })
        .or(page.getByRole('heading', { name: word('returnPlan'), exact: true }))
    ).toHaveText([word('publicNotice'), word('returnPlan')]);
    const languageGroup = preview.getByRole('group', {
      name: word('noticeLanguage'),
      exact: true,
    });
    await expect(
      languageGroup.getByRole('button', { name: locale === 'fa' ? 'فارسی' : 'English' })
    ).toHaveAttribute('aria-pressed', 'true');
    for (const [language, name, direction] of [
      ['en', 'English', 'ltr'],
      ['fa', 'فارسی', 'rtl'],
    ] as const) {
      const button = languageGroup.getByRole('button', { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(preview.getByText(publicReason[language], { exact: true })).toBeVisible();
      const notice = preview.getByText(standardMaintenanceNotice[language], { exact: true });
      await expect(notice).toHaveAttribute('lang', language);
      await expect(notice).toHaveAttribute('dir', direction);
      await expect(preview.getByText(privateReason[language], { exact: true })).toHaveCount(0);
    }
    await custom.check();
    await expect(page.getByLabel(word('reasonFa'), { exact: true })).toHaveValue(publicReason.fa);
    await expect(page.getByLabel(word('reasonEn'), { exact: true })).toHaveValue(publicReason.en);
    const customReason = page.getByLabel(word('reasonFa'), { exact: true });
    const longNotice = 'در حال بازبینی خدمت هستیم. '.repeat(22).slice(0, 500) + ' پایان';
    await customReason.fill('');
    await page.keyboard.insertText(longNotice);
    await expect(customReason).toHaveValue(longNotice);
    await expect(
      preview.getByText(tMaintenance('invalidReason', 'fa'), { exact: true })
    ).toBeVisible();
    await customReason.fill('خرید برق فردا در دسترس است.');
    await expect(preview.getByText('خرید برق فردا در دسترس است.', { exact: true })).toBeVisible();
    await standard.check();
    await expect(page.getByLabel(word('privateReasonFa'), { exact: true })).toHaveValue(
      privateReason.fa
    );
    await expect(page.getByLabel(word('privateReasonEn'), { exact: true })).toHaveValue(
      privateReason.en
    );
    const writes: unknown[] = [];
    await page.route('**/api/admin/maintenance/electricity_checkout', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      writes.push(route.request().postDataJSON());
      const next = {
        ...row(),
        reason: standardMaintenanceNotice,
        version: 2,
        updatedAt: '2026-10-05T12:00:00.000Z',
      };
      save(next);
      await route.fulfill({ json: next });
    });
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { level: 2 }).first()).toBeFocused();
    await expect(dialog.getByText(word('standardNotice'), { exact: true })).toBeVisible();
    await expect(dialog.getByText(privateReason.en, { exact: true })).toBeVisible();
    const customer = dialog.getByRole('region', { name: word('publicNotice'), exact: true });
    for (const [language, name] of [
      ['fa', 'فارسی'],
      ['en', 'English'],
    ] as const) {
      await customer.getByRole('button', { name, exact: true }).click();
      await expect(
        customer.getByText(standardMaintenanceNotice[language], { exact: true })
      ).toBeVisible();
      await expect(customer.getByText(privateReason[language], { exact: true })).toHaveCount(0);
    }
    expect(writes).toHaveLength(0);
    await inspect(page, locale, info, 'private-reason-confirmation');
    await confirmPause();
    await expect
      .poll(() => writes)
      .toMatchObject([
        { active: true, publishReason: false, reason: privateReason, expectedVersion: 1 },
      ]);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(privateReason.en, { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
    await page.getByRole('link', { name: word('manage'), exact: true }).click();
    await expect(standard).toBeChecked();
    await expect(page.getByLabel(word('privateReasonEn'), { exact: true })).toHaveValue('');
  });

  test(`maintenance validates raw fields and owns an account-zone save (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirmPause, save, row } = await setup(page, locale);
    const status = page.getByRole('radiogroup', { name: word('status'), exact: true });
    const paused = status.getByRole('radio', { name: word('active'), exact: true });
    const available = status.getByRole('radio', { name: word('inactive'), exact: true });
    await expect(paused).toBeChecked();
    await expect(paused).toHaveAccessibleDescription(word('pausedHelp'));
    await expect(available).toHaveAccessibleDescription(word('availableHelp'));
    const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    if (touch) {
      for (const choice of [available, paused]) {
        const { width, height } = await choice.evaluate((input: HTMLInputElement) =>
          input.labels![0]!.getBoundingClientRect().toJSON()
        );
        expect(width).toBeGreaterThanOrEqual(44);
        expect(height).toBeGreaterThanOrEqual(44);
      }
    }
    await checkRoutePresentation(page, info, locale);
    const writes: Record<string, unknown>[] = [];
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/admin/maintenance/electricity_checkout', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postDataJSON();
      writes.push(body);
      await pending;
      const next = {
        ...row(),
        ...body,
        version: body.expectedVersion + 1,
        updatedAt: '2026-10-05T12:00:00.000Z',
      };
      save(next);
      await route.fulfill({ json: next });
    });
    const fa = page.getByLabel(word('reasonFa'), { exact: true });
    const en = page.getByLabel(word('reasonEn'), { exact: true });
    const owner = page.getByLabel(word('owner'), { exact: true });
    const date = page.getByRole('combobox', { name: word('returnDate'), exact: true });
    const time = page.getByLabel(word('returnTime'), { exact: true });
    await en.fill('Reviewing the billing service.');
    if (touch) await available.locator('..').tap();
    else await paused.press('ArrowUp');
    await expect(available).toBeChecked();
    await expect(en).toBeHidden();
    if (touch) await paused.locator('..').tap();
    else await available.press('ArrowDown');
    await expect(paused).toBeChecked();
    await expect(en).toHaveValue('Reviewing the billing service.');
    expect(writes).toHaveLength(0);
    for (const field of [fa, en, owner, date, time])
      await expect(field).toHaveAttribute('aria-required', 'true');
    const pasted =
      'صورت‌حساب‌ها پس از به‌روزرسانی بررسی می‌شوند. '.repeat(15).slice(0, 500) + ' پایان';
    await fa.fill('');
    await page.keyboard.insertText(pasted);
    await expect(fa).toHaveValue(pasted);
    await expect(fa).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(fa).toBeFocused();
    await expect(fa).toHaveValue(pasted);
    expect(writes).toHaveLength(0);
    await fa.fill(' ');
    await en.fill(' ');
    await owner.fill(' ');
    await time.fill(locale === 'fa' ? '۰۴۱' : '');
    if (locale === 'fa') await expect(time).toHaveValue('04:1');
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(fa).toBeFocused();
    await expect(fa).toHaveAttribute('aria-invalid', 'true');
    await expect(
      page.getByRole('group', { name: word('estimatedUntil'), exact: true })
    ).toHaveAttribute('aria-invalid', 'true');
    const selectedDate = new Intl.DateTimeFormat(locale, {
      calendar: locale === 'fa' ? 'persian' : 'gregory',
      dateStyle: 'long',
      timeZone: 'Asia/Tehran',
    }).format(new Date('2099-01-01T00:00:32.000Z'));
    await expect(date).toHaveAccessibleDescription(`${word('invalidDeadline')} ${selectedDate}`);
    await expect(time).toHaveAccessibleDescription(word('invalidDeadline'));
    expect(writes).toHaveLength(0);
    await inspect(page, locale, info, 'validation');
    await fa.fill('  پیام تازه مشتری  ');
    await en.fill('  A new customer message  ');
    await owner.fill('  Operations  ');
    await time.fill(locale === 'fa' ? '۰۴۱۵' : '04:15');
    await expect(time).toHaveValue('04:15');
    const timeDescription = `${word('accountTime')}: Asia/Tehran`;
    await expect(date).toHaveAccessibleDescription(`${timeDescription} ${selectedDate}`);
    await expect(time).toHaveAccessibleDescription(timeDescription);
    await page.locator('form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'English', exact: true }).click();
    await expect(dialog.getByText('A new customer message', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Asia/Tehran', { exact: true })).toBeVisible();
    await expect(page.locator('main button[type=submit]')).toBeDisabled();
    await inspect(page, locale, info, 'confirmation');
    await confirmPause();
    await expect.poll(() => writes.length).toBe(1);
    await dialog.locator('form').evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({
      active: true,
      reason: { fa: 'پیام تازه مشتری', en: 'A new customer message' },
      owner: 'Operations',
      estimatedUntil: '2099-01-01T00:45:00.000Z',
      expectedVersion: 1,
    });
    release();
    await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
    await expect(fa).toHaveCount(0);
  });
  test(`maintenance preserves server feedback and requires review after an unknown save (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, confirmPause, row, save, read } = await setup(page, locale);
    const writes: Record<string, unknown>[] = [];
    await page.route('**/api/admin/maintenance/electricity_checkout', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 1)
        return route.fulfill({
          status: 400,
          json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['owner'] } },
        });
      const next = {
        ...row(),
        ...body,
        version: body.expectedVersion + 1,
        updatedAt: '2026-10-05T12:00:00.000Z',
      };
      save(next);
      if (writes.length === 2) {
        read(503);
        return route.fulfill({ json: { ...next, version: body.expectedVersion } });
      }
      return route.fulfill({ json: next });
    });
    const owner = page.getByLabel(word('owner'), { exact: true });
    await owner.fill('  Revised Operations  ');
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    await confirmPause();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(owner).toBeFocused();
    await expect(owner).toHaveValue('  Revised Operations  ');
    await expect(owner).toHaveAttribute('aria-invalid', 'true');
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    await confirmPause();
    await expect(page.getByText(word('unconfirmed'), { exact: true })).toBeVisible();
    await expect(page.getByText(word('loadError'), { exact: true })).toBeVisible();
    await expect(owner).toHaveValue('  Revised Operations  ');
    await expect(owner).toBeDisabled();
    await expect(
      page.getByRole('button', { name: word('returnToEditing'), exact: true })
    ).toBeDisabled();
    await page.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
    expect(writes).toHaveLength(2);
    read(200);
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(
      page.getByRole('button', { name: word('returnToEditing'), exact: true })
    ).toBeEnabled();
    await inspect(page, locale, info, 'recovery');
    await page.getByRole('button', { name: word('returnToEditing'), exact: true }).click();
    await expect(owner).toBeEnabled();
    await expect(owner).toHaveValue('  Revised Operations  ');
    await page.getByRole('radio', { name: word('inactive'), exact: true }).check();
    for (const key of ['reasonFa', 'reasonEn', 'owner', 'returnDate', 'returnTime'])
      await expect(page.getByLabel(word(key), { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: word('save'), exact: true }).click();
    const review = page.getByRole('dialog').getByTestId('maintenance-save-review');
    await expect(review.getByText(word('active'), { exact: true })).toBeVisible();
    await expect(review.getByText(word('inactive'), { exact: true })).toBeVisible();
    await confirm().click();
    await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
    expect(writes[2]).toEqual({
      active: false,
      reason: null,
      owner: null,
      estimatedUntil: null,
      expectedVersion: 2,
    });
  });
  test(`maintenance retains stale drafts and clears private work on denied reads (${locale})`, async ({
    page,
  }) => {
    const { word, row, save, read } = await setup(page, locale);
    const owner = page.getByLabel(word('owner'), { exact: true });
    await owner.fill('  My unsaved draft  ');
    save({ ...row(), version: 2, owner: 'Other operator' });
    await page
      .getByRole('button', { name: word('refresh'), exact: true })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        document.querySelector('form')?.requestSubmit();
      });
    await expect(page.getByText(word('versionConflict'), { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(owner).toBeDisabled();
    await expect(owner).toHaveValue('  My unsaved draft  ');
    await page.getByRole('button', { name: word('reset'), exact: true }).click();
    await expect(owner).toHaveValue('Other operator');
    read(200, true);
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(page.getByText(word('loadError'), { exact: true })).toBeVisible();
    await expect(owner).toBeDisabled();
    await expect(owner).toHaveValue('Other operator');
    read(403);
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(page.getByText(word('denied'), { exact: true })).toBeVisible();
    await expect(owner).toHaveCount(0);
    await expect(page.getByText('Other operator')).toHaveCount(0);
  });

  test(`maintenance edits and confirms quick return estimates in the account zone (${locale})`, async ({
    page,
  }) => {
    await setFixedCalendarTime(page, new Date('2026-12-08T16:30:20.000Z'));
    const { word, confirmPause, row, save } = await setup(page, locale, {
      estimatedUntil: '2026-12-08T17:30:32.000Z',
    });
    const section = page.getByRole('region', { name: word('returnPlan'), exact: true });
    const choices = section.getByRole('group', { name: word('quickReturnEstimates'), exact: true });
    const date = section.locator('#maintenance-date');
    const time = section.locator('#maintenance-time');
    const submit = page.getByRole('button', { name: word('save'), exact: true });
    const dialog = page.getByRole('dialog');
    const updates: unknown[] = [];
    await page.route('**/api/admin/maintenance/electricity_checkout', (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postDataJSON();
      updates.push(body);
      const next = { ...row(), ...body, version: body.expectedVersion + 1 };
      save(next);
      return route.fulfill({ json: next });
    });
    await date.click();
    const grid = page.getByRole('grid');
    await expect(grid.locator('td:has(+ .rdp-today) button')).toBeDisabled();
    await page.keyboard.press('Escape');
    await section
      .getByRole('button', {
        name: `${word('returnDate')} · ${settingsDateEntryText[locale].manual}`,
        exact: true,
      })
      .click();
    await expect(date).toBeFocused();
    await expect(date).toHaveValue('2026-12-08');
    await expect(date).toHaveAttribute('min', '2026-12-08');
    for (const [key, expected] of [
      ['returnIn30Minutes', '20:31'],
      ['returnIn1Hour', '21:01'],
      ['returnIn2Hours', '22:01'],
    ] as const) {
      await choices.getByRole('button', { name: word(key), exact: true }).click();
      await expect(time).toHaveValue(expected);
      await expect(dialog).toHaveCount(0);
    }
    await date.fill('2026-12-07');
    await submit.click();
    await expect(
      section.getByRole('group', { name: word('estimatedUntil'), exact: true })
    ).toBeFocused();
    await expect(date).toHaveAccessibleDescription(word('invalidDeadline'));
    await expect(dialog).toHaveCount(0);
    expect(updates).toEqual([]);
    await choices.getByRole('button', { name: word('returnIn30Minutes'), exact: true }).click();
    await expect(date).toHaveValue('2026-12-08');
    await expect(time).toHaveValue('20:31');
    await submit.click();
    const until = '2026-12-08T17:01:00.000Z';
    await expect(dialog.locator(`time[datetime="${until}"]`)).toBeVisible();
    expect(updates).toEqual([]);
    await confirmPause();
    await expect(page).toHaveURL('/admin/maintenance/electricity_checkout');
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ estimatedUntil: until, expectedVersion: 1, active: true });
  });

  test(`maintenance inherits the deadline and reviews a late save (${locale})`, async ({
    page,
  }) => {
    const { word, confirmPause, row, save, read } = await setup(page, locale);
    await page.clock.install();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const writes: unknown[] = [];
    await page.route('**/api/admin/maintenance/electricity_checkout', async (route) => {
      if (route.request().method() === 'GET') return route.fallback();
      const body = route.request().postDataJSON();
      writes.push(body);
      const next = { ...row(), ...body, version: body.expectedVersion + 1 };
      save(next);
      read(503);
      await held;
      return route.fulfill({ json: next }).catch(() => {});
    });
    try {
      const owner = page.getByLabel(word('owner'), { exact: true });
      await owner.fill('Reviewed Operations');
      await page.getByRole('button', { name: word('save'), exact: true }).click();
      await confirmPause();
      await expect.poll(() => writes.length).toBe(1);
      await expect(page.getByRole('dialog').locator('button[type=submit]')).toHaveAttribute(
        'aria-busy',
        'true'
      );
      await page.clock.fastForward(15_200);
      await expect(page.getByText(word('unconfirmed'), { exact: true })).toBeVisible();
      await expect(page.getByText(word('loadError'), { exact: true })).toBeVisible();
      await expect(owner).toHaveValue('Reviewed Operations');
      await expect(owner).toBeDisabled();
      const resume = page.getByRole('button', { name: word('returnToEditing'), exact: true });
      await expect(resume).toBeDisabled();
      release();
      read(200);
      await page.getByRole('button', { name: word('refresh'), exact: true }).click();
      await expect(resume).toBeEnabled();
      await resume.click();
      await expect(owner).toBeEnabled();
      expect(writes).toHaveLength(1);
      expect(row().version).toBe(2);
    } finally {
      release();
    }
  });

  test(`maintenance retries a stalled refresh without writing the retained draft (${locale})`, async ({
    page,
  }) => {
    await page.clock.install();
    const { word } = await setup(page, locale);
    let reads = 0;
    let writes = 0;
    await page.route('**/api/admin/maintenance/electricity_checkout', (route) => {
      if (route.request().method() !== 'GET') {
        writes++;
        return route.fulfill({ status: 500 });
      }
      if (++reads > 1) return route.fallback();
    });
    const owner = page.getByLabel(word('owner'), { exact: true });
    const refresh = page.getByRole('button', { name: word('refresh'), exact: true });
    await owner.fill('Keep this private draft');
    await refresh.click();
    await expect.poll(() => reads).toBe(1);
    await page.clock.fastForward(15_001);
    await expect(page.getByText(word('loadError'), { exact: true })).toBeVisible();
    await expect(owner).toBeDisabled();
    await expect(owner).toHaveValue('Keep this private draft');
    await refresh.click();
    await expect(owner).toBeEnabled();
    await expect(owner).toHaveValue('Keep this private draft');
    expect(reads).toBe(2);
    expect(writes).toBe(0);
  });
}
