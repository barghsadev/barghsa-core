import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { checkRoutePresentation } from './route-presentation';
import { approveRiskConfirmation } from './confirmation-fixture';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { electricityStaffDecisionText } from '@barghsa/i18n/electricity-staff-decision';
import { t as appText } from '@barghsa/i18n/app';
import {
  correctionStaffOrder,
  correctionStaffReview,
  correctionOrder,
  otherCorrectionOrder,
} from './electricity-correction-form-fixture';

const western = (text: string) =>
  text.replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))).replace(/[^0-9]/g, '');
for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true])
    for (const lane of ['review', 'conversations'] as const) {
      test(`electricity staff tables retain ${lane} facts and one decision owner (${locale}, dark=${dark})`, async ({
        page,
      }, info) => {
        const copy = (key: string) => adminText(`admin.electricityOrders.${key}`, locale);
        await setupCatalogueForms(page, locale, dark, {
          numberStyle: locale === 'fa' ? 'western' : 'persian',
        });
        const rows = [
          {
            ...correctionStaffOrder(),
            customerName:
              locale === 'fa'
                ? 'لورم ایپسوم شرکت بهره‌برداری و توسعهٔ انرژی پایدار برای تأمین برق صنایع <script>'
                : 'Operations <script> Buyer',
            totalKwh: '900719925474099123',
            totalIrR: '900719925474099321',
            paidIrR: '0',
            ageHours: 73,
            priority: 'urgent',
            latestCommentAt: '2026-10-05T00:30:00.000Z',
          },
          {
            ...correctionStaffOrder(otherCorrectionOrder),
            customerName: 'Second Buyer',
            financialStatus: 'paid',
            invoiceState: 'Paid',
            paidIrR: '100000',
            ageHours: 0,
            priority: 'normal',
            latestCommentAt: '2026-10-04T10:00:00.000Z',
          },
        ];
        let failed = false,
          denied = false,
          queueReads = 0,
          detailReads = 0;
        const writes: unknown[] = [];
        const passwords: unknown[] = [];
        await page.route('**/api/auth/step-up', (route) => {
          passwords.push(route.request().postDataJSON());
          return route.fulfill({ status: 204 });
        });
        await page.route('**/api/staff/electricity/orders**', (route) => {
          const url = new URL(route.request().url());
          const base = '/api/staff/electricity/orders';
          if (url.pathname === base || url.pathname === `${base}/conversations`) {
            queueReads++;
            return denied
              ? route.fulfill({ status: 403, json: {} })
              : failed
                ? route.fulfill({ status: 503, json: {} })
                : route.fulfill({ json: { orders: rows, nextAfter: null } });
          }
          if (url.pathname.endsWith('/comments')) return route.fulfill({ json: { comments: [] } });
          if (url.pathname.endsWith('/financial-review')) {
            const command = route.request().postDataJSON();
            return route.fulfill({ json: correctionStaffReview(rows[0]!, command) });
          }
          if (
            route.request().method() === 'GET' &&
            [correctionOrder, otherCorrectionOrder].some((id) => url.pathname === `${base}/${id}`)
          ) {
            detailReads++;
            return route.fulfill({ json: rows.find((row) => url.pathname.endsWith(row.orderId)) });
          }
          writes.push(route.request().postDataJSON());
          return passwords.length === 0
            ? route.fulfill({ status: 403, json: { requiresStepUp: true } })
            : route.fulfill({ status: 503, json: {} });
        });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(
          `/admin/electricity-orders${lane === 'conversations' ? '?view=conversations' : ''}`
        );
        const content = page.locator('[data-slot=list-content]');
        const records = content.locator(
          'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2)'
        );
        const caption = copy(
          lane === 'conversations' ? 'conversationDirectory' : 'reviewDirectory'
        );
        await expect(records).toHaveCount(2);
        await expect(content.getByRole('table')).toHaveAccessibleName(caption);
        await expect(
          content.getByRole('columnheader', {
            name: appText('recordTable.progress', locale),
            exact: true,
          })
        ).toBeVisible();
        const inspect = async () => {
          await expect(records.first()).toContainText(rows[0]!.customerName);
          await expect(records.first()).toContainText(correctionOrder);
          expect(western(await records.first().innerText())).toContain(rows[0]!.totalKwh);
          expect(western(await records.first().innerText())).toContain(rows[0]!.totalIrR);
          for (const status of ['commercial', 'financial']) {
            await expect(records.first().getByText(copy(status), { exact: true })).toBeVisible();
          }
          await expect(records.first()).toContainText(copy('commercial.awaiting_staff_review'));
          await expect(records.first()).toContainText(copy('financial.unpaid'));
          await expect(records.nth(1)).toContainText(copy('financial.paid'));
          await expect(
            records.first().locator(`time[datetime="${rows[0]!.submittedAt}"]`)
          ).toBeVisible();
          if (lane === 'review') {
            await expect(records.first()).toContainText(copy('priority.urgent'));
            expect(western(await records.first().innerText())).toContain('73');
          } else
            await expect(
              records.first().locator(`time[datetime="${rows[0]!.latestCommentAt}"]`)
            ).toBeVisible();
          expect(await content.locator('script').count()).toBe(0);
          await expect(content).not.toContainText('Original Electricity Street');
          expect(
            (
              await new AxeBuilder({ page })
                .include('[data-slot=list-content]')
                .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
                .analyze()
            ).violations
          ).toEqual([]);
        };
        await inspect();
        const acceptedReads = queueReads;
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(content.getByRole('table')).toHaveCount(0);
        await inspect();
        expect(queueReads).toBe(acceptedReads);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        expect(
          await records
            .first()
            .getByRole('link')
            .evaluate((button) => button.getBoundingClientRect().height)
        ).toBeGreaterThanOrEqual(44);
        if (
          locale === 'fa' &&
          info.project.name === 'mobile-safari' &&
          process.env.BARGHSA_SCREENSHOT_DIR &&
          ((lane === 'review' && !dark) || (lane === 'conversations' && dark))
        ) {
          const last = await records.last().boundingBox();
          expect(last).not.toBeNull();
          await page.setViewportSize({
            width: 390,
            height: Math.ceil(last!.y + last!.height + 120),
          });
          await page.screenshot({
            path: `${process.env.BARGHSA_SCREENSHOT_DIR}/electricity-${lane}-fa-${dark ? 'dark' : 'light'}.png`,
            fullPage: true,
          });
          await page.setViewportSize({ width: 390, height: 844 });
        }
        failed = true;
        await page.getByRole('button', { name: copy('refresh'), exact: true }).click();
        const retry = content.getByRole('button', {
          name: appText('historyPagination.retry', locale),
          exact: true,
        });
        await expect(retry).toBeVisible();
        await expect(records).toHaveCount(0);
        failed = false;
        await retry.click();
        await expect(records).toHaveCount(2);
        await expect(retry).toHaveCount(0);
        denied = true;
        await page.getByRole('button', { name: copy('refresh'), exact: true }).click();
        await expect(content.getByText(copy('forbidden'))).toBeVisible();
        await expect(records).toHaveCount(0);

        denied = false;
        await page.reload();
        await expect(records).toHaveCount(2);
        const commandReads = queueReads;
        await records.first().getByRole('link').click();
        const openChanges = page.getByRole('link', { name: copy('request-changes'), exact: true });
        await expect(openChanges).toBeVisible();
        const selectedReads = detailReads;
        await checkRoutePresentation(page, info, locale);
        if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
          const summaries = page.locator('main summary:visible');
          await expect(summaries.first()).toBeVisible();
          for (const summary of await summaries.all()) {
            const box = await summary.boundingBox();
            expect(box?.width).toBeGreaterThanOrEqual(44);
            expect(box?.height).toBeGreaterThanOrEqual(44);
          }
        }
        await openChanges.click();
        const reason = page.locator('#electricity-review-reason');
        await expect(reason).toBeVisible();
        await reason.fill('  Keep the exact staff draft  ');
        await checkRoutePresentation(page, info, locale);
        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(reason).toHaveValue('  Keep the exact staff draft  ');
        expect(detailReads).toBe(selectedReads);
        expect(queueReads).toBe(commandReads);
        await expect(page).toHaveURL(
          `/admin/electricity-orders/${correctionOrder}/decisions/request-changes${lane === 'conversations' ? '?view=conversations' : ''}`
        );
        await expect(content).toHaveCount(0);
        const reviewChanges = page.getByRole('button', {
          name: electricityStaffDecisionText(locale)['request-changes'].review,
          exact: true,
        });
        await reviewChanges.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const confirm = dialog.getByRole('button', {
          name: locale === 'fa' ? 'تأیید' : 'Confirm',
          exact: true,
        });
        await expect(confirm).toBeDisabled();
        await approveRiskConfirmation(page, locale, 'both');
        await confirm.click();
        await dialog.locator('input[type=password]').fill('synthetic-only-password');
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(dialog.locator('input[type=password]')).toHaveValue('synthetic-only-password');
        await expect(reason).toHaveValue('  Keep the exact staff draft  ');
        await expect(reason).toHaveCount(1);
        expect(detailReads).toBe(selectedReads);
        expect(writes).toHaveLength(1);
        await dialog
          .getByRole('button', { name: appText('team.cancel', locale), exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        await expect(reason).toHaveValue('  Keep the exact staff draft  ');
        const refresh = page.getByRole('button', { name: copy('refresh'), exact: true });
        await expect(refresh).toBeEnabled();
        expect(passwords).toEqual([]);
        expect(writes).toHaveLength(1);

        await reviewChanges.click();
        await expect(confirm).toBeDisabled();
        await approveRiskConfirmation(page, locale, 'both');
        await confirm.click();
        await dialog.locator('input[type=password]').fill('synthetic-only-password');
        await confirm.click();
        await expect(dialog).toHaveCount(0);
        await expect(refresh).toBeDisabled();
        const back = page.getByRole('link', { name: copy('backToOrder'), exact: true });
        await expect(back).toHaveAttribute('aria-disabled', 'true');
        await expect(reason).toHaveValue('  Keep the exact staff draft  ');
        expect(passwords).toEqual([{ password: 'synthetic-only-password' }]);
        expect(writes).toHaveLength(3);
        expect(writes[2]).toEqual(writes[1]);
        expect(queueReads).toBe(commandReads);
      });
    }
