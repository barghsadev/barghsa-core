import AxeBuilder from '@axe-core/playwright';
import { t } from '@barghsa/i18n/admin-ui';
import { t as appText } from '@barghsa/i18n/app';
import { test, expect } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';
import { mockOppositeNumerals } from './number-preference-fixture';
import { formatBrowserDate } from './browser-date';
import { failedJob, deadLetter } from '../src/test/operational-queue-fixtures';

for (const locale of ['en', 'fa'] as const) {
  for (const kind of ['jobs', 'notifications'] as const) {
    test(`${kind} cards share details, selection and responsive command focus (${locale})`, async ({
      page,
    }, info) => {
      const prefix = kind === 'jobs' ? 'admin.jobs' : 'admin.notifications.deadLetter';
      const word = (key: string) => t(`${prefix}.${key}`, locale);
      const common = (key: string) => t(`admin.jobs.${key}`, locale);
      const endpoint = `/api/admin/failed-${kind}`;
      const queuePath = `/admin/failed-${kind}`;
      const row =
        kind === 'jobs'
          ? { ...failedJob, error: 'قطع ارتباط با سرویس آزمایشی' }
          : {
              ...deadLetter,
              cause: 'قطع ارتباط با سرویس آزمایشی',
              data: { token: '***', reference: 'synthetic-record' },
            };
      const recordPath = `${queuePath}/${row.id}`;
      let status = 200,
        reads = 0,
        writes = 0,
        historyReads = 0;
      await crmShell(page, locale);
      await mockOppositeNumerals(page, locale);
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      await page.route(`**${endpoint}/access`, (route) =>
        route.fulfill({ json: { canView: true, canRetry: true } })
      );
      await page.route(`**${endpoint}?*`, (route) => {
        reads++;
        return route.fulfill({ status, json: [row] });
      });
      await page.route(`**${endpoint}/${row.id}`, (route) => route.fulfill({ json: row }));
      await page.route(`**${endpoint}/*/retry`, (route) => {
        writes++;
        return route.fulfill({ status: 500, json: {} });
      });
      await page.route('**/api/admin/notifications/delivery-logs?*', (route) => {
        historyReads++;
        return route.fulfill({ json: [] });
      });
      await page.goto(queuePath);
      await page.setViewportSize({ width: 390, height: 844 });
      const cards = page.getByRole('list', { name: word('title'), exact: true });
      const card = cards.locator(':scope > li').first();
      await expect(card).toContainText('قطع ارتباط با سرویس آزمایشی');
      if (kind === 'jobs') await expect(card).toContainText(word('errorMessage'));
      await expect(card).toContainText(
        locale === 'fa' ? (kind === 'jobs' ? '5 / 5' : '5/5') : kind === 'jobs' ? '۵ / ۵' : '۵/۵'
      );
      const stamp = kind === 'jobs' ? failedJob.lastRunAt : deadLetter.createdAt;
      await expect(card.locator('time').last()).toHaveAttribute(
        'datetime',
        new Date(stamp).toISOString()
      );
      await expect(card.locator('time').last()).toContainText(
        await formatBrowserDate(
          page,
          locale,
          { timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short' },
          stamp
        )
      );
      const cardLink = card.locator(`a[href^="${recordPath}"]`);
      await expect(cardLink).toBeVisible();
      if (kind === 'jobs') {
        const checkbox = card.getByRole('checkbox');
        if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
          const target = checkbox.locator('..');
          const { width, height } = (await target.boundingBox())!;
          expect(width).toBeGreaterThanOrEqual(44);
          expect(height).toBeGreaterThanOrEqual(44);
          await target.click({ position: { x: 3, y: 22 } });
          await expect(checkbox).toBeChecked();
        } else {
          await checkbox.check();
        }
      }
      await page.setViewportSize({ width: 900, height: 900 });
      const desktop = page.getByRole('table', { name: word('title'), exact: true });
      const record = desktop.locator('tbody tr').first();
      await expect(record.getByRole('rowheader')).toBeVisible();
      await expect(record.locator(`a[href^="${recordPath}"]`)).toBeVisible();
      if (kind === 'jobs') await expect(record.getByRole('checkbox')).toBeChecked();
      expect(reads).toBe(1);
      const viewport = page.getByRole('region', { name: word('table'), exact: true });
      await viewport.focus();
      await expect(viewport).toBeFocused();
      expect(
        await desktop.locator('thead').evaluate((node) => getComputedStyle(node).position)
      ).toBe('sticky');
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      const retryName = kind === 'jobs' ? word('retry') : `${word('retry')} ${deadLetter.eventKey}`;
      await record.getByRole('button', { name: retryName, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .getByRole('dialog')
        .getByRole('button', { name: appText('team.cancel', locale), exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const refresh = page.getByRole('button', { name: common('refresh'), exact: true });
      await expect(refresh).toBeFocused();
      await expect(cardLink).toBeVisible();
      if (kind === 'jobs') await expect(card.getByRole('checkbox')).toBeChecked();
      status = 503;
      await refresh.click();
      await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
      await expect(cardLink).toBeVisible();
      await expect(card.getByRole('button', { name: retryName, exact: true })).toBeDisabled();
      if (kind === 'jobs') await expect(card.getByRole('checkbox')).toBeChecked();
      status = 200;
      await page.getByRole('button', { name: common('reload'), exact: true }).click();
      await expect(card.getByRole('button', { name: retryName, exact: true })).toBeEnabled();
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && info.project.name === 'mobile-safari')
        await card.screenshot({
          path: test.info().outputPath(`${kind}-card-fa.png`),
        });
      await cardLink.press('Enter');
      await expect(page).toHaveURL((url) => url.pathname === recordPath);
      const main = page.getByRole('main');
      if (kind === 'jobs') {
        await expect(main.getByText(row.id, { exact: true })).toBeVisible();
      } else {
        await expect(main.getByText('ab...yz', { exact: true })).toBeVisible();
        const summary = main.locator('summary');
        await summary.press('Space');
        await expect(main.locator('details')).toHaveAttribute('open', '');
        await expect(main.locator('pre')).toContainText('***');
        await main
          .getByRole('link', { name: t('admin.notifications.history.title', locale), exact: true })
          .click();
        await expect(page).toHaveURL((url) => url.pathname === `${recordPath}/history`);
        await expect(main.getByText(t('admin.notifications.history.empty', locale))).toBeVisible();
        await page.setViewportSize({ width: 900, height: 900 });
        await expect(main.getByText(t('admin.notifications.history.empty', locale))).toBeVisible();
        expect(historyReads).toBe(1);
      }
      await page.goto(queuePath);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(cardLink).toBeVisible();
      status = 403;
      await refresh.click();
      await expect(cards).toHaveCount(0);
      await expect(
        page.getByRole('table', { name: word('title'), includeHidden: true })
      ).toHaveCount(0);
      await expect(page.getByRole('main').getByText('قطع ارتباط با سرویس آزمایشی')).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
}
