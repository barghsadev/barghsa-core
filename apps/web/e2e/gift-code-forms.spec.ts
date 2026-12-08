import { test, expect, type Page, type Route, type TestInfo } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { giftCode } from '../src/test/gift-code-fixtures';
import { tGift } from '@barghsa/i18n/gifts';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/admin-ui';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import AxeBuilder from '@axe-core/playwright';
import { setFixedCalendarTime } from './fixed-calendar-time';
async function setup(page: Page, locale: 'en' | 'fa') {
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
  let current = giftCode(),
    failed = false;
  await page.route('**/api/admin/promotions/gift-codes**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== 'GET') return route.fallback();
    if (path.endsWith('/profiles'))
      return route.fulfill({
        json: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Customer One',
            profileType: 'LEGAL',
            archived: false,
          },
        ],
      });
    return route.fulfill({
      status: failed ? 503 : 200,
      json: path.endsWith('/stats')
        ? { code: current, perProfile: [], recentRedemptions: [] }
        : [current],
    });
  });
  const word = (key: string) => tGift(`admin.gifts.${key}`, locale);
  const confirm = () =>
    page.getByRole('dialog').getByRole('button', { name: t('team.confirm', locale), exact: true });
  await page.goto('/admin/gift-codes');
  await expect(
    page.getByRole('link', { name: `${word('edit')} CODE00`, exact: true })
  ).toBeVisible();
  return {
    word,
    confirm,
    save: (value: typeof current) => {
      current = value;
    },
    fail: (value: boolean) => {
      failed = value;
    },
  };
}
async function inspect(page: Page, locale: string, info: TestInfo, name: string) {
  expect((await new AxeBuilder({ page }).include('main > div').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && info.project.name === 'chromium') {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.getByRole('main').getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`${name}-fa.png`),
      fullPage: true,
    });
  }
}
for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['create', 'edit'] as const) {
    test(`gift ${mode} guides expiry and accepts later times on the same day (${locale})`, async ({
      page,
    }) => {
      await setFixedCalendarTime(page, new Date('2027-01-14T22:00:00Z'));
      const { word, confirm, save } = await setup(page, locale);
      const current = { ...giftCode(), validFrom: '2027-01-15T10:30:47Z' };
      save(current);
      const base = '/admin/gift-codes';
      const detail = `${base}/${current.id}`;
      const create = mode === 'create';
      const endpoint = `/api/admin/promotions/gift-codes${create ? '' : `/${current.id}`}`;
      const writes: Array<Record<string, unknown>> = [];
      await page.route(
        (url) => url.pathname === endpoint,
        async (route) => {
          if (route.request().method() === 'GET') return route.fallback();
          const body = route.request().postDataJSON();
          writes.push(body);
          const updated = { ...current, ...body };
          save(updated);
          await route.fulfill({ status: create ? 201 : 200, json: updated });
        }
      );
      await page.goto(create ? `${base}/new` : `${detail}/edit`);
      const form = page.getByRole('form', { name: word('editor'), exact: true });
      const { manual, calendar } = settingsDateEntryText[locale];
      const entryMode = (field: 'start' | 'end', label: string) =>
        form.getByRole('button', { name: `${word(`${field}Date`)} · ${label}`, exact: true });
      const startDate = form.locator('#gift-start-date');
      const startTime = form.locator('#gift-start-time');
      const endDate = form.locator('#gift-end-date');
      const endTime = form.locator('#gift-end-time');
      const editEnd = form.getByRole('radio', { name: word('setEnd'), exact: true });
      const saveButton = form.getByRole('button', { name: word('save'), exact: true });
      const day = (value: string) => page.locator(`td[data-day="${value}"] button`);
      await editEnd.check();
      if (create) {
        await form.locator('#gift-code').fill('SAME-DAY');
        await form.locator('#gift-value').fill('1000');
        await expect(endDate).toHaveAccessibleDescription(new RegExp(word('expiryAfterSave')));
        await entryMode('end', manual).click();
        await expect(endDate).toBeFocused();
        await expect(endDate).toHaveAttribute('min', '2027-01-15');
        await entryMode('end', calendar).click();
        await form.getByRole('radio', { name: word('setStart'), exact: true }).check();
        await entryMode('start', manual).click();
        await expect(startDate).toBeFocused();
        await startDate.fill('2027-01-20');
        await startTime.fill('14:00');
      }
      await expect(endDate).toHaveAccessibleDescription(new RegExp(word('expiryAfterStart')));
      await endDate.click();
      const earlier = create ? ['2027-01-19', '۱۴۰۵-۱۰-۲۹'] : ['2027-01-14', '۱۴۰۵-۱۰-۲۴'];
      const same = create ? ['2027-01-20', '۱۴۰۵-۱۰-۳۰'] : ['2027-01-15', '۱۴۰۵-۱۰-۲۵'];
      const local = locale === 'en' ? 0 : 1;
      await expect(day(earlier[local]!)).toBeDisabled();
      await day(same[local]!).click();
      await entryMode('end', manual).click();
      await expect(endDate).toBeFocused();
      await expect(endDate).toHaveValue(same[0]!);
      await expect(endDate).toHaveAttribute('min', same[0]!);
      await endTime.fill('14:00');
      await saveButton.click();
      await expect(endTime).toHaveAccessibleDescription(word('invalidDate'));
      await expect(
        form
          .locator('div[role="group"]')
          .and(form.getByRole('group', { name: word('end'), exact: true }))
      ).toBeFocused();
      expect(writes).toHaveLength(0);
      if (create) {
        await startTime.fill('13:59');
      } else {
        await endTime.fill('14:01');
      }
      await expect(endTime).toHaveAccessibleDescription(new RegExp(word('expiryAfterStart')));
      await entryMode('end', calendar).click();
      await expect(endDate).toBeFocused();
      await saveButton.click();
      await confirm().click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({
        validFrom: create ? '2027-01-20T10:29:00.000Z' : current.validFrom,
        validUntil: create ? '2027-01-20T10:30:00.000Z' : '2027-01-15T10:31:00.000Z',
      });
      await expect(form).toHaveCount(0);
    });

    test(`gift ${mode} preserves alternate choices and confirms discarding (${locale})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const { word } = await setup(page, locale);
      const current = giftCode();
      const list = '/admin/gift-codes';
      const saved = `${list}/${current.id}`;
      const filters = '?status=active';
      const path = `${mode === 'create' ? `${list}/new` : `${saved}/edit`}${filters}`;
      const destination = `${mode === 'create' ? list : saved}${filters}`;
      const main = page.getByRole('main');
      const form = main.getByRole('form', { name: word('editor'), exact: true });
      const cancel = form.getByRole('button', { name: word('cancel'), exact: true });
      const back = main.locator(`nav a[href="${destination}"]`);
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });
      const eligibility = form.locator('#gift-eligibility');
      const selected = form.getByRole('checkbox', { name: /Customer One/ });
      const type = form.locator('#gift-type');
      const value = form.locator('#gift-value');
      const cap = form.locator('#gift-cap');
      let writes = 0;
      page.on('request', (request) => {
        if (
          request.url().includes('/api/admin/promotions/gift-codes') &&
          request.method() !== 'GET'
        )
          writes++;
      });

      await page.goto(path);
      await expect(back).toBeVisible();
      if (mode === 'create') {
        await eligibility.selectOption('profile');
        await selected.check();
        await eligibility.selectOption('public');
        await expect(selected).toHaveCount(0);
      } else {
        await type.selectOption('percentage');
        await value.fill('25');
        await cap.fill('500000');
        await type.selectOption('fixed_irr');
        await expect(value).toHaveValue(current.discountValue);
      }
      await expect(cancel).toBeInViewport();
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      if (mode === 'create') {
        await eligibility.selectOption('profile');
        await expect(selected).toBeChecked();
      } else {
        await type.selectOption('percentage');
        await expect(value).toHaveValue('25');
        await expect(cap).toHaveValue('500000');
      }
      await back.click();
      await discard.click();
      await expect(page).toHaveURL(destination);
      await expect(
        main.getByRole('heading', {
          level: 1,
          name: mode === 'create' ? word('title') : current.code,
        })
      ).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(path);
      await cancel.click();
      await expect(page).toHaveURL(destination);
      expect(writes).toBe(0);
    });
  }

  test(`gift profile retry preserves the failed search and selected profile (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const word = (key: string) => tGift(`admin.gifts.${key}`, locale);
    const profile = {
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Fixture customer',
      profileType: 'LEGAL',
      archived: false,
    };
    const secondProfile = {
      ...profile,
      id: '22222222-2222-4222-8222-222222222222',
      title: 'Second customer',
    };
    const searches: string[] = [];
    const selectedReads: string[] = [];
    const writes: string[] = [];
    let first: Route | undefined;
    let failed: Route | undefined;
    let selectedFirst: Route | undefined;
    await page.route(
      (url) => url.pathname === '/api/admin/promotions/gift-codes',
      (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: [] });
        writes.push(route.request().method());
        return route.fulfill({ status: 500, json: {} });
      }
    );
    await page.route(
      (url) => url.pathname === '/api/admin/promotions/gift-codes/profiles',
      (route) => {
        const url = new URL(route.request().url());
        const ids = url.searchParams.get('ids');
        if (ids !== null) {
          selectedReads.push(ids);
          if (selectedReads.length === 1) {
            selectedFirst = route;
            return;
          }
          return route.fulfill({ json: [profile] });
        }
        const search = url.searchParams.get('search')!;
        searches.push(search);
        if (searches.length === 1) {
          first = route;
          return;
        }
        if (searches.length === 2) {
          failed = route;
          return;
        }
        return route.fulfill({ json: [] });
      }
    );
    await page.goto('/admin/gift-codes');
    await page.getByRole('link', { name: word('add'), exact: true }).click();
    await page.locator('#gift-eligibility').selectOption('profile');
    const picker = page.getByRole('group', { name: word('profiles'), exact: true });
    const empty = picker.getByText(word('noProfiles'), { exact: true });
    const search = picker.getByRole('textbox', { name: word('searchProfiles'), exact: true });
    await expect.poll(() => first !== undefined).toBe(true);
    await expect(picker.getByRole('status')).toHaveText(word('loading'));
    await expect(empty).toHaveCount(0);
    await first!.fulfill({ json: [profile, secondProfile] });
    const choice = picker.getByRole('checkbox', { name: /Fixture customer/ });
    const secondChoice = picker.getByRole('checkbox', { name: /Second customer/ });
    const resultOffset = () =>
      secondChoice.evaluate(
        (input) =>
          input.getBoundingClientRect().top - input.closest('fieldset')!.getBoundingClientRect().top
      );
    const initialOffset = await resultOffset();
    await choice.press('Space');
    await expect(choice).toBeChecked();
    await expect(choice).toBeFocused();
    await expect.poll(() => selectedFirst !== undefined).toBe(true);
    await expect(picker.getByRole('status')).toHaveText(word('loading'));
    expect(await resultOffset()).toBeCloseTo(initialOffset, 0);
    await selectedFirst!.fulfill({
      status: 503,
      json: { message: 'Private selected lookup error' },
    });
    const alert = picker.getByRole('alert');
    const retry = alert.getByRole('button', { name: word('retry'), exact: true });
    await expect(alert).toContainText(word('profileError'));
    await expect(alert).not.toContainText('Private selected lookup error');
    await expect(choice).toBeChecked();
    await retry.press('Enter');
    await expect(alert).toHaveCount(0);
    await expect(picker.getByRole('status')).toHaveCount(0);
    await expect(choice).toBeChecked();
    expect(selectedReads).toEqual([profile.id, profile.id]);
    expect(searches).toEqual(['']);
    await page.locator('#gift-code').fill('PROFILE-25');
    await page.locator('#gift-value').fill('10000');
    await search.fill('failed term');
    await search.press('Enter');
    await expect.poll(() => failed !== undefined).toBe(true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(picker.getByRole('status')).toHaveText(word('loading'));
    await failed!.fulfill({ status: 503, json: { message: 'Private lookup error' } });
    await expect(alert).toContainText(word('profileError'));
    await expect(alert).not.toContainText('Private lookup error');
    await expect(choice).toBeChecked();
    await search.fill('unapplied search');
    await expect(retry).toBeEnabled();
    await retry.press('Enter');
    await expect(alert).toHaveCount(0);
    await expect(picker.getByRole('status')).toHaveCount(0);
    await expect(choice).toBeChecked();
    await expect(picker.getByRole('heading', { name: word('chosenProfiles') })).toBeVisible();
    await expect(empty).toBeVisible();
    await expect(search).toHaveValue('unapplied search');
    expect(searches).toEqual(['', 'failed term', 'failed term']);
    expect(selectedReads).toEqual([profile.id, profile.id]);
    await choice.press('Space');
    await expect(choice).toHaveCount(0);
    await expect(empty).toBeVisible();
    await expect(search).toBeFocused();
    await expect(picker.getByText(/Private .*lookup error/)).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test(`gift creation validates raw input and captures exact IRR once (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, save } = await setup(page, locale);
    const writes: Record<string, unknown>[] = [];
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      (url) => url.pathname === '/api/admin/promotions/gift-codes',
      async (route) => {
        if (route.request().method() === 'GET') return route.fallback();
        const body = route.request().postDataJSON();
        writes.push(body);
        await pending;
        const result = { ...giftCode(), ...body };
        save(result);
        await route.fulfill({ status: 201, json: result });
      }
    );
    await page.getByRole('link', { name: word('add'), exact: true }).click();
    const form = page.getByRole('form', { name: word('editor'), exact: true });
    const code = page.locator('#gift-code'),
      value = page.locator('#gift-value'),
      minimum = page.locator('#gift-minimum'),
      totalLimit = page.locator('#gift-totalLimit');
    const limits = form.getByRole('region', { name: word('usageLimits'), exact: true });
    const usageSummary = limits.locator('summary');
    await expect(usageSummary).toHaveAccessibleName(word('usageLimits'));
    await expect(usageSummary).toContainText(word('noMinimum'));
    await expect(totalLimit).toBeHidden();
    for (const id of ['gift-code', 'gift-type', 'gift-value', 'gift-eligibility', 'gift-minimum']) {
      await expect(form.locator(`#${id}`)).toHaveAttribute('aria-required', 'true');
    }
    const codeHelp = `${word('codeHelp')} WORKSHOP-25`;
    await expect(code).toHaveAccessibleDescription(codeHelp);
    await code.fill('   ');
    await value.fill('-1');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(code).toHaveAccessibleDescription(`${codeHelp} ${word('invalidCode')}`);
    await expect(value).toHaveAttribute('aria-invalid', 'true');
    await expect(code).toBeFocused();
    expect(writes).toHaveLength(0);
    await inspect(page, locale, info, 'validation');
    for (const invalidCode of ['A', '-SALE', 'SALE%', 'SPRING-25'.repeat(8)]) {
      await code.fill(invalidCode);
      await expect(code).toHaveValue(invalidCode);
      await form.getByRole('button', { name: word('save'), exact: true }).click();
      await expect(code).toHaveAttribute('aria-invalid', 'true');
      await expect(code).toBeFocused();
      expect(writes).toHaveLength(0);
    }
    await code.fill('  exact  ');
    await expect(code).toHaveAccessibleDescription(`${word('customerCode')} EXACT`);
    const exactIrr = '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳';
    await value.fill(exactIrr);
    const type = form.locator('#gift-type');
    await type.selectOption('percentage');
    await value.fill('25');
    await form.locator('#gift-cap').fill('500000');
    await type.selectOption('fixed_irr');
    await expect(type).toHaveAccessibleDescription(word('discountDraftHelp'));
    await expect(value).toHaveValue(exactIrr);
    await expect(value).toHaveAccessibleDescription(
      word('tomanEquivalent').replace(
        '{amount}',
        locale === 'fa' ? '۹۰۰٬۷۱۹٬۹۲۵٬۴۷۴٬۰۹۹٫۳' : '900,719,925,474,099.3'
      )
    );
    const eligibility = form.locator('#gift-eligibility');
    await eligibility.selectOption('profile');
    await form.getByRole('checkbox', { name: /Customer One/ }).check();
    await eligibility.selectOption('public');
    await expect(eligibility).toHaveAccessibleDescription(word('eligibilityPublicDraft'));
    await expect(form.getByRole('checkbox', { name: /Customer One/ })).toHaveCount(0);
    await usageSummary.press('Enter');
    for (const limit of ['gift-totalLimit', 'gift-perProfileLimit']) {
      await expect(form.locator(`#${limit}`)).toHaveAccessibleDescription(word('usageHelp'));
    }
    await totalLimit.fill('0');
    await usageSummary.press('Enter');
    await expect(totalLimit).toBeHidden();
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(totalLimit).toBeFocused();
    await expect(totalLimit).toHaveAttribute('aria-invalid', 'true');
    expect(writes).toHaveLength(0);
    await totalLimit.fill('٢');
    const perProfileLimit = form.locator('#gift-perProfileLimit');
    const usageHint = word('profileLimitedByTotal').replace(
      '{count}',
      new Intl.NumberFormat(locale).format(2)
    );
    await perProfileLimit.fill('5');
    await expect(perProfileLimit).toHaveAccessibleDescription(`${word('usageHelp')} ${usageHint}`);
    await usageSummary.press('Enter');
    await expect(usageSummary).toContainText(usageHint);
    await usageSummary.press('Enter');
    await perProfileLimit.fill('2');
    await expect(perProfileLimit).toHaveAccessibleDescription(word('usageHelp'));
    await perProfileLimit.fill('');
    await minimum.fill('1,005');
    await expect(minimum).toHaveAccessibleDescription(
      word('tomanEquivalent').replace('{amount}', locale === 'fa' ? '۱۰۰٫۵' : '100.5')
    );
    await minimum.fill('۰۰');
    await expect(minimum).toHaveAccessibleDescription(word('noMinimum'));
    await usageSummary.press('Enter');
    await expect(totalLimit).toBeHidden();
    await expect(usageSummary).toContainText(word('totalLimit'));
    const noExpiry = form.getByRole('radio', { name: word('noExpiry'), exact: true });
    const setEnd = form.getByRole('radio', { name: word('setEnd'), exact: true });
    await expect(form.getByRole('radio', { name: word('startImmediately') })).toBeChecked();
    await expect(noExpiry).toBeChecked();
    await setEnd.check();
    const endTime = form.locator('#gift-end-time');
    const endDate = form.getByRole('combobox', { name: word('endDate'), exact: true });
    await expect(endTime).toHaveAttribute('aria-required', 'true');
    await expect(endDate).toHaveAttribute('aria-required', 'true');
    await expect(endTime).toHaveValue('');
    await expect(endDate).toHaveText(word('chooseDate'));
    await endTime.fill(locale === 'fa' ? '١٥٣٠' : '15:30');
    await expect(endTime).toHaveValue('15:30');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(endTime).toHaveAccessibleDescription(word('invalidDate'));
    await expect(endDate).toHaveAccessibleDescription(word('invalidDate'));
    expect(writes).toHaveLength(0);
    await noExpiry.check();
    await expect(endTime).toHaveCount(0);
    await setEnd.check();
    await expect(endTime).toHaveValue('15:30');
    await noExpiry.check();
    const restoration = form.getByRole('region', { name: word('restorationPolicy'), exact: true });
    const unpaid = restoration.getByRole('radio', { name: word('restoreUnpaid'), exact: true });
    const keepUsage = restoration.getByRole('radio', { name: word('noRestoration'), exact: true });
    await expect(restoration).toContainText(word('restorationHelp'));
    await expect(unpaid).toBeChecked();
    await unpaid.focus();
    await unpaid.press('ArrowUp');
    await expect(keepUsage).toBeChecked();
    await expect(unpaid).not.toBeChecked();
    await form.evaluate((node) => {
      node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    const review = page.getByRole('dialog').getByRole('region', { name: word('reviewSettings') });
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'EXACT' })).toBeVisible();
    await expect(review.getByRole('region', { name: word('discount'), exact: true })).toContainText(
      locale === 'fa' ? '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳' : '9,007,199,254,740,993'
    );
    await expect(review.getByText(word('immediate'), { exact: true })).toBeVisible();
    await expect(review).not.toContainText('Customer One');
    await expect(
      review.getByRole('region', { name: word('reviewSchedule'), exact: true })
    ).toContainText(word('noRestoration'));
    await confirm().click();
    await expect.poll(() => writes.length).toBe(1);
    await expect(code).toBeDisabled();
    const refreshButtons = page.getByRole('button', {
      name: word('refresh'),
      exact: true,
      includeHidden: true,
    });
    await expect(refreshButtons).toHaveCount(2);
    for (const button of await refreshButtons.all()) await expect(button).toBeDisabled();
    await page
      .getByRole('dialog')
      .locator('form')
      .evaluate((node) =>
        node.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      );
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({
      code: 'EXACT',
      discountType: 'fixed_irr',
      discountValue: '9007199254740993',
      maxCapIrr: null,
      eligibility: 'public',
      profileIds: [],
      totalLimit: 2,
      minOrderAmount: '0',
      restoreOnCancel: false,
      restoreAfterPayment: false,
    });
    release();
    await expect(page.getByText(word('saved'), { exact: true })).toBeVisible();
    await expect(form).toHaveCount(0);
    const edit = page.getByRole('link', { name: word('edit'), exact: true });
    await expect(edit).toBeEnabled();
    await inspect(page, locale, info, 'creation');
    await edit.click();
    await type.selectOption('percentage');
    await expect(value).toHaveValue('');
    await expect(form.locator('#gift-cap')).toHaveValue('');
    await eligibility.selectOption('profile');
    await expect(form.getByRole('checkbox', { name: /Customer One/ })).not.toBeChecked();
    expect(writes).toHaveLength(1);
  });
  test(`gift editing rejects percentage rounding and preserves an unconfirmed draft (${locale})`, async ({
    page,
  }, info) => {
    const { word, confirm, save, fail } = await setup(page, locale);
    const expiry = '2031-06-05T09:30:00.000Z';
    save({
      ...giftCode(),
      totalLimit: 100,
      perProfileLimit: 3,
      minOrderAmount: '5000000',
      validUntil: expiry,
    });
    await page.getByRole('link', { name: `${word('edit')} CODE00`, exact: true }).click();
    const form = page.getByRole('form', { name: word('editor'), exact: true });
    const code = form.locator('#gift-code');
    await expect(code).toHaveAccessibleDescription(`${word('customerCode')} CODE00`);
    const tooLong = 'SPRING-25'.repeat(8);
    await code.fill(tooLong);
    await expect(code).toHaveValue(tooLong);
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(code).toBeFocused();
    await expect(code).toHaveAccessibleDescription(new RegExp(word('invalidCode')));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await code.fill(' code00 ');
    await expect(code).not.toHaveAttribute('aria-invalid', 'true');
    await expect(code).toHaveAccessibleDescription(`${word('customerCode')} CODE00`);
    const perProfileLimit = form.locator('#gift-perProfileLimit');
    const usageSummary = form.getByRole('region', { name: word('usageLimits') }).locator('summary');
    await expect(usageSummary).toContainText(word('perProfileLimit'));
    await expect(perProfileLimit).toBeHidden();
    const value = page.locator('#gift-value'),
      cap = page.locator('#gift-cap');
    const initialAmount = await value.inputValue();
    const type = form.locator('#gift-type');
    await type.selectOption('percentage');
    await expect(cap).toHaveAttribute('aria-required', 'true');
    await value.fill('1.005');
    await cap.fill('1,005');
    await expect(cap).toHaveAccessibleDescription(
      word('tomanEquivalent').replace('{amount}', locale === 'fa' ? '۱۰۰٫۵' : '100.5')
    );
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await expect(value).toHaveAttribute('aria-invalid', 'true');
    await expect(value).toHaveAccessibleDescription(
      `${word('percentHelp')} ${word('invalidPercent')}`
    );
    await expect(value).toBeFocused();
    await expect(form.getByText(word('capSubtotal'))).toHaveCount(0);
    await value.fill('۱۲٫۳۴');
    await expect(form.getByText(word('capSubtotal'))).toBeVisible();
    await cap.fill('9,223,372,036,854,775,807');
    await value.fill('100');
    await expect(form.getByText(word('capSubtotal'))).toBeVisible();
    await value.fill('99.99');
    const capHint = form.getByText(word('capBeyondSubtotalRange'), { exact: true });
    await expect(capHint).toBeVisible();
    await expect(form.getByText(word('capSubtotal'))).toHaveCount(0);
    await cap.fill('9,007,199,254,740,993');
    await value.fill('0.01');
    await expect(capHint).toBeVisible();
    await value.fill('۱۲٫۳۴');
    await expect(capHint).toHaveCount(0);
    await expect(form.getByText(word('capSubtotal'))).toBeVisible();
    await type.selectOption('fixed_irr');
    await expect(value).toHaveValue(initialAmount);
    await type.selectOption('percentage');
    await expect(value).toHaveValue('۱۲٫۳۴');
    await expect(cap).toHaveValue('9,007,199,254,740,993');
    const eligibility = form.locator('#gift-eligibility');
    await eligibility.selectOption('profile');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    const profiles = page.locator('#gift-profileIds');
    await expect(profiles).toHaveAttribute('aria-invalid', 'true');
    await expect(profiles).toBeFocused();
    await form.getByRole('checkbox', { name: /Customer One/ }).check();
    await expect(profiles).not.toHaveAttribute('aria-invalid', 'true');
    await eligibility.selectOption('public');
    await eligibility.selectOption('profile');
    await expect(form.getByRole('checkbox', { name: /Customer One/ })).toBeChecked();
    await form.getByRole('radio', { name: word('noExpiry'), exact: true }).check();
    const restoration = form.getByRole('region', { name: word('restorationPolicy'), exact: true });
    const paid = restoration.getByRole('radio', { name: word('restorePaid'), exact: true });
    await expect(
      restoration.getByRole('radio', { name: word('restoreUnpaid'), exact: true })
    ).toBeChecked();
    await paid.check();
    const writes: Record<string, unknown>[] = [];
    await page.route(`**/api/admin/promotions/gift-codes/${giftCode().id}`, async (route) => {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (writes.length === 1)
        return route.fulfill({
          status: 400,
          json: {
            error: {
              code: 'VALIDATION:INPUT:INVALID',
              fields: ['perProfileLimit', 'discountValue', 'privateUnknown'],
            },
          },
        });
      if (writes.length === 2) {
        fail(true);
        return route.fulfill({ json: { ...giftCode(), ...body, discountValue: '1235' } });
      }
      const result = { ...giftCode(), ...body };
      save(result);
      return route.fulfill({ json: result });
    });
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    const review = page.getByRole('dialog').getByRole('region', { name: word('reviewSettings') });
    await expect(review.getByText('Customer One', { exact: true })).toBeVisible();
    await expect(review).not.toContainText('11111111-1111-4111-8111-111111111111');
    await expect(review.locator(`time[datetime="${expiry}"]`)).toBeVisible();
    await expect(review.getByText(word('noExpiry'), { exact: true })).toBeVisible();
    const schedule = review.getByRole('region', { name: word('reviewSchedule'), exact: true });
    await expect(schedule).toContainText(word('restoreUnpaid'));
    await expect(schedule).toContainText(word('restorePaid'));
    await expect(
      page.getByRole('dialog').getByText(word('reviewExpiryRemoved'), { exact: true })
    ).toBeVisible();
    await expect(review.getByText(word('totalLimit'), { exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(0);
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(value).toHaveValue('۱۲٫۳۴');
    await expect(cap).toHaveValue('9,007,199,254,740,993');
    await expect(paid).toBeChecked();
    await expect(value).toHaveAttribute('aria-invalid', 'true');
    await expect(perProfileLimit).toBeFocused();
    await expect(perProfileLimit).toHaveValue('3');
    await expect(perProfileLimit).toHaveAttribute('aria-invalid', 'true');
    await perProfileLimit.fill('2');
    await value.fill(' 12.34 ');
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await confirm().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText(word('uncertain'), { exact: true })).toBeVisible();
    const resume = page.getByRole('button', { name: word('resumeEditing'), exact: true });
    await expect(resume).toBeDisabled();
    await expect(value).toHaveValue(' 12.34 ');
    await expect(value).toBeDisabled();
    expect(writes).toHaveLength(2);
    fail(false);
    await page.getByRole('button', { name: word('refreshStats'), exact: true }).click();
    await expect(resume).toBeEnabled();
    expect(writes).toHaveLength(2);
    await resume.click();
    await expect(value).toBeEnabled();
    await form.getByRole('button', { name: word('save'), exact: true }).click();
    await confirm().click();
    await expect(page.getByText(word('saved'), { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'CODE00', exact: true })).toBeVisible();
    expect(writes).toHaveLength(3);
    expect(writes[2]).toMatchObject({
      discountType: 'percentage',
      discountValue: '1234',
      maxCapIrr: '9007199254740993',
      perProfileLimit: 2,
      validUntil: null,
      restoreOnCancel: true,
      restoreAfterPayment: true,
    });
    await inspect(page, locale, info, 'editing');
  });
}
