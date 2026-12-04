import { routePostalRecords } from './solar-postal-record-fixture';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { test, expect } from './coverage-fixture';
import type { Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { documentText } from '@barghsa/i18n/documents';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSolar } from '@barghsa/i18n/solar';
import { checkRoutePresentation } from './route-presentation';
import {
  firstSolar,
  olderSolar,
  solarRequest,
  solarFile,
  solarDocuments,
  solarPostal,
  solarGuidance,
} from '../src/test/solar-staff-fixtures';

const cases = [
  {
    name: 'files',
    path: '/admin/solar-requests',
    base: '/api/admin/solar/document-review-queue',
    key: 'documents',
    row: solarFile,
    slot: 0,
    more: 'moreFiles',
  },
  {
    name: 'requests',
    path: '/admin/solar-requests',
    base: '/api/admin/solar/requests',
    key: 'requests',
    row: solarRequest,
    slot: 1,
    more: 'moreRequests',
  },
  {
    name: 'postal',
    path: '/admin/solar-postal',
    base: '/api/admin/solar/postal-queue',
    key: 'requests',
    row: solarPostal,
    slot: 0,
    more: 'moreRequests',
  },
];
for (const locale of ['en', 'fa'] as const) {
  for (const { name, path, base, key, row, slot, more } of cases) {
    test(`solar ${name} queue preserves staff work through retries and clears denied work (${locale})`, async ({
      page,
    }, testInfo) => {
      const copy = (key: string) => tSolar(key, locale);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: {
            userId: 'solar-staff',
            isStaff: true,
            operatingContext: 'staff',
            canSwitchContext: true,
            requiresTosAcceptance: false,
          },
        })
      );
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      let guidanceFail = name !== 'files',
        detailFail = name === 'requests',
        detailReads = 0;
      const otherReads: string[] = [],
        queries: string[] = [];
      await page.route('**/api/admin/solar/*-guidance', (route) => {
        otherReads.push(route.request().url());
        return guidanceFail
          ? route.fulfill({ status: 503, json: {} })
          : route.fulfill({ json: solarGuidance });
      });
      await page.route('**/api/admin/solar/document-review-queue', (route) => {
        otherReads.push(route.request().url());
        return route.fulfill({ json: { documents: [solarFile()], nextBefore: null } });
      });
      await page.route('**/api/admin/solar/requests', (route) => {
        otherReads.push(route.request().url());
        return route.fulfill({ json: { requests: [solarRequest()], nextBefore: null } });
      });
      await page.route(`**/api/admin/solar/requests/${firstSolar}/documents`, (route) => {
        detailReads++;
        return detailFail
          ? route.fulfill({ status: 503, json: {} })
          : route.fulfill({ json: solarDocuments() });
      });
      let held: Route | undefined,
        fail = true,
        denied = false;
      await page.route(
        (url) => url.pathname === base,
        (route) => {
          const params = new URL(route.request().url()).searchParams;
          queries.push(params.toString());
          if (denied) return route.fulfill({ status: 403, json: {} });
          if (params.has('before') && fail) {
            held = route;
            return;
          }
          return route.fulfill({
            json: {
              [key]: [row(params.has('before') ? olderSolar : firstSolar)],
              nextBefore: params.has('before') ? olderSolar : firstSolar,
            },
          });
        }
      );
      await routePostalRecords(page, () => [solarPostal(), solarPostal(olderSolar)]);
      await page.goto(path);
      const lists = page.locator('[data-slot="list-page"]');
      const list = lists.nth(slot),
        content = list.locator('[data-slot="list-content"]');
      const sibling = name === 'postal' ? null : lists.nth(1 - slot);
      await expect(content.getByRole('link').first()).toBeVisible();
      if (sibling) await expect(sibling.getByRole('link').first()).toBeVisible();
      if (guidanceFail) {
        await page
          .getByRole('link', {
            name: tSolarStaffRecord(
              name === 'postal' ? 'editPostalGuidance' : 'editDocumentGuidance',
              locale
            ),
            exact: true,
          })
          .click();
        const error = page.getByRole('alert').filter({ hasText: copy('staffGuidanceLoadError') });
        await expect(error).toBeVisible();
        const reads = queries.length;
        guidanceFail = false;
        await error.getByRole('button', { name: copy('retry'), exact: true }).click();
        await expect(
          page.getByRole('heading', {
            name: tSolarStaffRecord(
              name === 'postal' ? 'editPostalGuidance' : 'editDocumentGuidance',
              locale
            ),
            exact: true,
          })
        ).toBeVisible();
        expect(queries).toHaveLength(reads);
        await page
          .getByRole('link', {
            name: tSolarStaffRecord(name === 'postal' ? 'backToPostal' : 'backToRequests', locale),
            exact: true,
          })
          .click();
      }
      await (name === 'files' ? lists.nth(1) : list)
        .getByRole('link', { name: /First solar buyer/ })
        .click();
      if (detailFail) {
        const error = page.getByRole('alert').filter({ hasText: copy('staffDetailLoadError') });
        await expect(error).toBeVisible();
        await expect(error.getByRole('button', { name: copy('retry'), exact: true })).toBeVisible();
        const reads = queries.length;
        detailFail = false;
        await error.getByRole('button', { name: copy('retry'), exact: true }).click();
        await expect(
          page.getByRole('link', { name: copy('requestAdditional'), exact: true })
        ).toBeVisible();
        expect(queries).toHaveLength(reads);
      }
      const note = page.locator(
        name === 'postal' ? '#solar-postal-reason' : '#solar-review-reason'
      );
      if (name !== 'postal') {
        const detail = page.getByRole('group', { name: copy('staffDocuments'), exact: true });
        await expect(detail).toContainText(copy('status_documents_under_review'));
        await expect(detail).toContainText(documentText('SubmittedForReview', locale));
        await expect(detail).toContainText(copy('documentReview_pending'));
        await expect(detail).not.toContainText('documents_under_review');
        await page.getByRole('link', { name: copy('requestAdditional'), exact: true }).click();
      }
      if (name === 'postal') {
        await page.getByRole('link', { name: copy('postal_mark-incomplete'), exact: true }).click();
      }
      await note.fill('Keep this solar explanation');
      const guidance = page.locator('#solar-guidance-fa, #solar-postal-guidance-fa');
      const details = detailReads;
      await checkRoutePresentation(page, testInfo, locale);
      await expect(note).toHaveValue('Keep this solar explanation');
      if (locale === 'fa') {
        await note.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `/tmp/barghsa-solar-${name}-fa-${testInfo.project.name}.png`,
        });
      }
      await page
        .getByRole('link', {
          name: tSolarStaffRecord(
            name === 'postal' ? 'backToShipmentReview' : 'backToDocumentReview',
            locale
          ),
          exact: true,
        })
        .click();
      await page
        .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await page
        .getByRole('link', {
          name: tSolarStaffRecord(name === 'postal' ? 'backToPostal' : 'backToRequests', locale),
          exact: true,
        })
        .click();
      await expect(guidance).toHaveCount(0);
      await expect(content.getByRole('link').first()).toBeVisible();
      if (sibling) await expect(sibling.getByRole('link').first()).toBeVisible();
      const detailsBeforePagination = detailReads;
      expect(detailsBeforePagination).toBe(details + (name === 'postal' ? 0 : 1));
      const queueOnlyReads = otherReads.length;
      const moreButton = list.getByRole('button', { name: copy(more), exact: true });
      await moreButton.click();
      await expect.poll(() => !!held).toBe(true);
      await expect(content).toHaveAttribute('aria-busy', 'true');
      await expect(moreButton).toBeDisabled();
      await expect(content.getByRole('link').first()).toBeVisible();
      await held!.fulfill({ status: 503, json: {} });
      const retry = content.getByRole('button', { name: copy('retry'), exact: true });
      await expect(retry).toBeVisible();
      const failed = queries.at(-1);
      fail = false;
      await retry.click();
      await expect(
        content.getByRole('link', { name: name === 'files' ? /older.pdf/ : /Older solar buyer/ })
      ).toBeVisible();
      expect(queries.at(-1)).toBe(failed);
      expect(new URLSearchParams(failed).get('before')).toBe(firstSolar);
      if (name === 'postal') expect(new URLSearchParams(failed).get('lane')).toBe('needs_staff');
      expect(otherReads).toHaveLength(queueOnlyReads);
      expect(detailReads).toBe(detailsBeforePagination);
      await expect(guidance).toHaveCount(0);
      expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(
        (await new AxeBuilder({ page }).include('[data-slot="list-page"]').analyze()).violations
      ).toEqual([]);
      denied = true;
      await moreButton.click();
      await expect(content.getByRole('alert')).toHaveText(copy('staffQueueForbidden'));
      await expect(content.getByRole('link')).toHaveCount(0);
      await expect(note).toHaveCount(0);
      await expect(guidance).toHaveCount(0);
    });
  }
}
