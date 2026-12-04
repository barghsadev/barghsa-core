import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tGift } from '@barghsa/i18n/gifts';
import { t } from '@barghsa/i18n/admin-ui';
import { crmShell } from './crm-shell-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { mockOppositeNumerals } from './number-preference-fixture';
import { formatBrowserDate } from './browser-date';
import { giftCode } from '../src/test/gift-code-fixtures';

const exactIrr = '9007199254740993';
const fixed = {
  ...giftCode(),
  code: 'BARGHSA_EXACT',
  discountValue: exactIrr,
  usage: { consumed: 12, released: 2, totalDiscountIrr: exactIrr },
};
const percentage = {
  ...giftCode(1),
  code: 'BARGHSA_SAMPLE',
  discountType: 'percentage' as const,
  discountValue: '1250',
  maxCapIrr: '500000',
  eligibility: 'profile' as const,
  profileIds: ['11111111-1111-4111-8111-111111111111'],
  restoreAfterPayment: true,
  validFrom: '2026-09-24T00:00:00.000Z',
  validUntil: '2026-10-31T00:00:00.000Z',
  usage: { consumed: 3, released: 1, totalDiscountIrr: '125000' },
};
const normalizedDigits = (value: string) =>
  value
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)))
    .replace(/[^0-9]/g, '');

async function inspect(page: Page) {
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const locale of ['en', 'fa'] as const) {
  const word = (key: string) => tGift(`admin.gifts.${key}`, locale);

  test(`gift-code tables preserve exact terms, usage and one edit draft through responsive recovery (${locale})`, async ({
    page,
  }, info) => {
    let status = 200,
      listReads = 0,
      statsReads = 0,
      writes = 0;
    await crmShell(page, locale);
    await mockOppositeNumerals(page, locale);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    await page.route('**/api/admin/promotions/gift-codes**', (route) => {
      if (route.request().method() !== 'GET') {
        writes++;
        return route.fulfill({ status: 500, json: {} });
      }
      const isStats = new URL(route.request().url()).pathname.endsWith('/stats');
      if (isStats) statsReads++;
      else listReads++;
      return route.fulfill({
        status,
        json:
          status !== 200
            ? {}
            : isStats
              ? { code: fixed, perProfile: [], recentRedemptions: [] }
              : [fixed, percentage],
      });
    });
    await page.goto('/admin/gift-codes');
    await page.setViewportSize({ width: 900, height: 900 });
    const table = page.getByRole('table', { name: word('title'), exact: true });
    const records = table.locator('tbody tr:has(th[scope=row])');
    await expect(records).toHaveCount(2);
    await expect(records.first().getByRole('rowheader')).toHaveText(fixed.code);
    expect(
      await records
        .first()
        .getByRole('rowheader')
        .locator('bdi')
        .evaluate((code) => {
          const range = document.createRange();
          range.selectNodeContents(code);
          return range.getClientRects().length;
        })
    ).toBe(1);
    const headings = await table.locator('thead th').allTextContents();
    const cell = (row: Locator, key: string) => {
      const index = headings.findIndex((value) => value.trim() === word(key));
      return index === -1
        ? row.getByText(word(key), { exact: true }).locator('..').locator('dd')
        : row.locator('th,td').nth(index);
    };
    expect(
      normalizedDigits(await cell(records.first(), 'discount').locator('bdi').innerText())
    ).toBe(exactIrr);
    expect(normalizedDigits(await cell(records.first(), 'totalDiscount').innerText())).toBe(
      exactIrr
    );
    const count = locale === 'fa' ? '12' : '۱۲';
    await expect(cell(records.first(), 'consumed')).toHaveText(count);
    await expect(records.last()).toContainText(word('restricted'));
    await expect(records.last()).toContainText(word('restorePaid'));
    expect(
      normalizedDigits(await cell(records.last(), 'discount').locator('bdi').first().innerText())
    ).toBe('125');
    expect(
      normalizedDigits(await cell(records.last(), 'discount').locator('bdi').last().innerText())
    ).toBe(percentage.maxCapIrr);
    expect(await table.locator('thead').evaluate((node) => getComputedStyle(node).position)).toBe(
      'sticky'
    );
    expect(
      await table.locator('thead').evaluate((node) => {
        const canvas = document.createElement('canvas');
        const pixel = canvas.getContext('2d')!;
        pixel.fillStyle = getComputedStyle(node).backgroundColor;
        pixel.fillRect(0, 0, 1, 1);
        return pixel.getImageData(0, 0, 1, 1).data[3];
      })
    ).toBe(255);
    const viewport = page.getByRole('region', { name: word('tableTitle'), exact: true });
    const edit = records
      .first()
      .getByRole('link', { name: `${word('edit')} ${fixed.code}`, exact: true });
    const actions = records.first().locator('[data-table-actions]');
    const actionHeading = table.locator('thead [data-table-actions]');
    await expect(actions).toHaveCSS('position', 'sticky');
    await expect(edit.locator('[data-table-action-icon]')).toBeVisible();
    await expect(edit.locator('[data-table-action-label]')).toHaveCSS('position', 'absolute');
    const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    await expect(edit).toHaveCSS('width', coarse ? '44px' : '32px');
    const before = (await actions.boundingBox())!;
    await viewport.focus();
    await viewport.press(locale === 'fa' ? 'ArrowLeft' : 'ArrowRight');
    await expect(viewport).toBeFocused();
    await expect
      .poll(() => viewport.evaluate((node) => Math.abs(node.scrollLeft)))
      .toBeGreaterThan(0);
    expect((await actions.boundingBox())!.x).toBeCloseTo(before.x, 2);
    expect((await actionHeading.boundingBox())!.x).toBeCloseTo(before.x, 2);
    await inspect(page);
    const tooltip = page.getByRole('tooltip').filter({ hasText: word('edit') });
    if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
      await edit.hover();
      await expect(tooltip).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(tooltip).toBeHidden();
    }
    await edit.focus();
    await expect(tooltip).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tooltip).toBeHidden();
    await expect(edit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#gift-value')).toHaveValue(exactIrr);
    await page.locator('#gift-value').fill('۰۰۰۱۲۳۴۵');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('#gift-value')).toHaveValue('۰۰۰۱۲۳۴۵');
    await expect(table).toHaveCount(0);
    expect([listReads, statsReads, writes]).toEqual([1, 1, 0]);
    await inspect(page);
    status = 503;
    await page.getByRole('button', { name: word('refreshStats'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(word('statsError'));
    await expect(page.getByRole('button', { name: word('save'), exact: true })).toBeDisabled();
    await expect(page.locator('#gift-value')).toHaveValue('۰۰۰۱۲۳۴۵');
    status = 200;
    await page.getByRole('button', { name: word('retry'), exact: true }).click();
    await expect(page.getByRole('button', { name: word('save'), exact: true })).toBeEnabled();
    await expect(page.locator('#gift-value')).toHaveValue('۰۰۰۱۲۳۴۵');
    await page
      .getByRole('link', { name: word('title'), exact: true })
      .last()
      .click();
    const discard = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
    });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();

    const cards = page.getByRole('list', { name: word('title'), exact: true });
    const card = cards.locator(':scope > li').first();
    const sample = cards.locator(':scope > li').last();
    const field = (record: Locator, key: string) =>
      record.getByText(word(key), { exact: true }).locator('..').locator('dd');
    await expect(cards.locator(':scope > li')).toHaveCount(2);
    await expect(card.getByRole('heading', { name: fixed.code, exact: true })).toBeVisible();
    expect(normalizedDigits(await field(card, 'discount').locator('bdi').innerText())).toBe(
      exactIrr
    );
    expect(normalizedDigits(await field(card, 'totalDiscount').innerText())).toBe(exactIrr);
    await expect(field(card, 'consumed')).toHaveText(count);
    await expect(sample).toContainText(word('restricted'));
    await expect(sample).toContainText(word('restorePaid'));
    expect(
      normalizedDigits(await field(sample, 'discount').locator('bdi').last().innerText())
    ).toBe(percentage.maxCapIrr);
    for (const [index, stamp] of [percentage.validFrom, percentage.validUntil].entries()) {
      await expect(sample.locator('time').nth(index)).toHaveAttribute('datetime', stamp);
      await expect(sample.locator('time').nth(index)).toContainText(
        await formatBrowserDate(
          page,
          locale,
          { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' },
          stamp
        )
      );
    }
    await expect(card).toContainText(word('noExpiry'));
    await expect(page.locator('#gift-value')).toHaveCount(0);
    await inspect(page);
    if (locale === 'fa' && info.project.name === 'mobile-safari')
      await sample.screenshot({ path: test.info().outputPath('gift-code-card-fa.png') });
    status = 403;
    await page.getByRole('button', { name: word('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(word('denied'));
    await expect(cards).toHaveCount(0);
    expect(writes).toBe(0);
  });

  test(`gift-code table actions retain one captured status review across screen sizes (${locale})`, async ({
    page,
  }) => {
    let current = { ...percentage },
      listReads = 0;
    const writes: unknown[] = [];
    await crmShell(page, locale);
    await page.route('**/api/admin/promotions/gift-codes**', (route) => {
      if (route.request().method() === 'GET') {
        listReads++;
        return route.fulfill({ json: [current] });
      }
      writes.push(route.request().postDataJSON());
      current = { ...current, status: 'inactive' };
      return route.fulfill({ json: current });
    });
    await page.goto('/admin/gift-codes');
    await page.setViewportSize({ width: 900, height: 900 });
    const table = page.getByRole('table', { name: word('title'), exact: true });
    const dialog = page.getByRole('dialog');
    const toggleName = `${word('deactivate')} ${current.code}`;
    await table.getByRole('button', { name: toggleName, exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toContainText(word('confirmStatus'));
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog).toHaveCount(1);
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    const refresh = page.getByRole('button', { name: word('refresh'), exact: true });
    await expect(refresh).toBeFocused();
    const cards = page.getByRole('list', { name: word('title'), exact: true });
    await cards.getByRole('button', { name: toggleName, exact: true }).click();
    await page.setViewportSize({ width: 900, height: 900 });
    await expect(dialog).toHaveCount(1);
    expect([listReads, writes.length]).toEqual([1, 0]);
    const confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([{ status: 'inactive' }]);
    await expect(
      table.getByRole('button', { name: `${word('activate')} ${current.code}`, exact: true })
    ).toBeVisible();
    await expect(table.locator('tbody tr:has(th[scope=row])')).toContainText(word('inactive'));
    await expect(page.getByRole('status').filter({ hasText: word('saved') })).toBeVisible();
    await expect(refresh).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(cards).toContainText(word('inactive'));
    expect(writes).toHaveLength(1);
  });
}
