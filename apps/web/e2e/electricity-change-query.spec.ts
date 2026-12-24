import { createHash } from 'node:crypto';
import { test, expect, type Page } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { crmShell } from './crm-shell-fixture';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { adminText as increaseText } from '@barghsa/i18n/electricity-increase-decision-forms';
import { adminText as priceText } from '@barghsa/i18n/electricity-price-forms';
import {
  changeContractId,
  changeCursor,
  increaseRow,
  increaseReview,
  priceState,
  priceRow,
} from '../src/test/electricity-change-fixtures';

test.use({ viewport: { width: 390, height: 844 } });
const params = (page: Page) => new URL(page.url()).searchParams;
async function shell(page: Page, locale: 'en' | 'fa') {
  await crmShell(page, locale);
  await page.route('**/api/public/branding/config', (r) =>
    r.fulfill({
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
}
async function accessible(page: Page, locale: 'en' | 'fa') {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(locale === 'fa');
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
for (const locale of ['en', 'fa'] as const) {
  test(`increase URLs restore status and exact cursor without private work (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    const copy = (key: string) => increaseText(`admin.electricityIncreases.${key}`, locale);
    let fail = true,
      deny = false;
    const reads: string[] = [],
      writes: string[] = [];
    await page.route(
      (url) => url.pathname === '/api/staff/electricity/increase-requests',
      (r) => {
        const url = new URL(r.request().url());
        reads.push(url.search);
        if (deny) return r.fulfill({ status: 403, json: {} });
        if (fail && url.searchParams.has('before')) return r.fulfill({ status: 503, json: {} });
        return r.fulfill({
          json: {
            requests: [{ ...increaseRow, status: url.searchParams.get('status') }],
            nextBefore: url.searchParams.has('before') ? null : changeCursor,
          },
        });
      }
    );
    await page.route(
      `**/api/staff/electricity/increase-requests/${increaseRow.requestId}`,
      (route) => route.fulfill({ json: { ...increaseRow, canReview: true } })
    );
    await page.route('**/increase-requests/*/approve/review', (r) => {
      const review = increaseReview('approve');
      review.data.reason = r.request().postDataJSON().reason;
      return r.fulfill({ json: review });
    });
    await page.route('**/increase-requests/*/approve', (r) => {
      writes.push(r.request().url());
      return r.fulfill({ json: {} });
    });
    await page.goto('/admin/electricity-increases');
    const list = page.getByRole('region', { name: copy('listTitle'), exact: true });
    const reason = page.locator('#increase-reason-' + increaseRow.requestId);
    await list.getByRole('button', { name: copy('more'), exact: true }).click();
    await expect(list.getByRole('alert')).toBeVisible();
    expect(params(page).get('cursor')).toBe(changeCursor);
    const failed = reads.at(-1);
    fail = false;
    await list.getByRole('button', { name: copy('retry'), exact: true }).click();
    await expect(list.getByRole('alert')).toHaveCount(0);
    expect(reads.at(-1)).toBe(failed);
    expect(new URLSearchParams(failed).get('before')).toBe(changeCursor);
    const open = list.getByRole('link', { name: new RegExp(increaseRow.requestId) });
    await open.click();
    const approveLink = page.getByRole('link', { name: copy('prepareApproval'), exact: true });
    await approveLink.click();
    const approvalReason = page.locator('#increase-approval-reason-' + increaseRow.requestId);
    await approvalReason.fill('PRIVATE-APPROVAL');
    await page.getByRole('button', { name: copy('previewApproval'), exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog')).toContainText('PRIVATE-APPROVAL');
    await page.goBack();
    await expect.poll(() => params(page).get('cursor')).toBe(changeCursor);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(reason).toHaveCount(0);
    await expect(approvalReason).toHaveCount(0);
    await page.goBack();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await expect(leave).toBeVisible();
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(open).toBeVisible();
    await page.goForward();
    await expect(approveLink).toBeVisible();
    await page.goForward();
    await expect(approvalReason).toHaveValue('');
    expect(new URL(page.url()).pathname).toBe(
      `/admin/electricity-increases/${increaseRow.requestId}/approve`
    );
    await page.reload();
    await expect(approvalReason).toHaveValue('');
    await page.getByRole('link', { name: copy('backToRequest'), exact: true }).click();
    await page.getByRole('link', { name: copy('backToQueue'), exact: true }).click();
    await expect.poll(() => params(page).get('cursor')).toBe(changeCursor);
    await expect(open).toBeVisible();
    expect(new URLSearchParams(reads.at(-1)).get('before')).toBe(changeCursor);
    await page.getByRole('button', { name: copy('expiredTab'), exact: true }).click();
    await expect.poll(() => params(page).get('status')).toBe('expired');
    expect(params(page).get('cursor')).toBeNull();
    await expect(page.getByTestId('electricity-increase-approve-form')).toHaveCount(0);
    await page.goBack();
    await expect(open).toBeVisible();
    expect(page.url()).not.toContain('PRIVATE-');
    expect(writes).toEqual([]);
    await accessible(page, locale);
    if (locale === 'fa' && info.project.name === 'mobile-safari')
      await page.screenshot({
        path: '/tmp/barghsa-electricity-query-increase-fa.png',
        fullPage: true,
      });
    deny = true;
    await page.getByRole('button', { name: copy('refresh'), exact: true }).click();
    await expect(list.getByRole('alert')).toContainText(copy('forbidden'));
    await expect(reason).toHaveCount(0);
  });
  test(`price URLs apply one contract and history discards obsolete drafts and confirmation (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    const copy = (key: string) => priceText(`admin.electricityPrice.${key}`, locale);
    const reads: string[] = [],
      writes: string[] = [];
    let fail = false;
    await page.route(
      (url) =>
        /\/api\/staff\/electricity\/contracts\/[^/]+\/price-adjustments(?:\/[^/]+)?$/.test(
          url.pathname
        ),
      (r) => {
        reads.push(r.request().url());
        const contractId = new URL(r.request().url()).pathname.split('/')[5];
        const calculation = { ...priceRow.calculation, contractId };
        return fail
          ? r.fulfill({ status: 503, json: {} })
          : r.fulfill({
              json: {
                ...priceState,
                contractId,
                canPropose: false,
                adjustments: [
                  {
                    ...priceRow,
                    contractId,
                    calculation,
                    calculationSha256: createHash('sha256')
                      .update(JSON.stringify(calculation))
                      .digest('hex'),
                  },
                ],
              },
            });
      }
    );
    await page.route('**/electricity/price-adjustments/*/finalize', (r) => {
      writes.push(r.request().url());
      return r.fulfill({ json: {} });
    });
    await page.goto(`/admin/electricity-price-adjustments?contractId=${changeContractId}`);
    const input = page.locator('#electricity-price-contract');
    const list = page.getByRole('region', { name: copy('listTitle'), exact: true });
    await expect(list).toContainText('Published tariff');
    expect(new URL(page.url()).pathname).toBe(
      `/admin/electricity-price-adjustments/${changeContractId}`
    );
    expect(params(page).has('contractId')).toBe(false);
    await page.getByRole('link', { name: copy('backToLookup'), exact: true }).click();
    const count = reads.length;
    await input.fill(changeCursor);
    expect(reads).toHaveLength(count);
    await page.getByRole('button', { name: copy('open'), exact: true }).click();
    await expect(list).toContainText('Published tariff');
    expect(new URL(page.url()).pathname).toBe(
      `/admin/electricity-price-adjustments/${changeCursor}`
    );
    await list.getByRole('link', { name: new RegExp(copy('viewCalculation')) }).click();
    const record = page.locator('[data-slot=electricity-price-record]');
    await expect(record).toContainText('Published tariff');
    expect(new URL(page.url()).pathname).toBe(
      `/admin/electricity-price-adjustments/${changeCursor}/${priceRow.adjustmentId}`
    );
    await record.getByRole('link', { name: copy('finalize'), exact: true }).click();
    const decision = page.getByRole('form', { name: copy('finalize'), exact: true });
    await expect(decision).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(
      `/admin/electricity-price-adjustments/${changeCursor}/${priceRow.adjustmentId}/finalize`
    );
    await page.reload();
    await expect(decision).toBeVisible();
    await page.goBack();
    await expect(decision).toHaveCount(0);
    await expect(record).toContainText('Published tariff');
    await page.goBack();
    await expect(
      list.getByRole('link', { name: new RegExp(copy('viewCalculation')) })
    ).toBeVisible();
    await page.goForward();
    await expect(record).toContainText('Published tariff');
    await page.reload();
    await expect(record).toContainText('Published tariff');
    fail = true;
    await list.getByRole('button', { name: copy('refresh'), exact: true }).click();
    await expect(list.getByRole('alert')).toBeVisible();
    const failed = reads.at(-1);
    fail = false;
    await list.getByRole('button', { name: copy('retry'), exact: true }).click();
    await expect(list.getByRole('alert')).toHaveCount(0);
    expect(reads.at(-1)).toBe(failed);
    expect(writes).toEqual([]);
    await accessible(page, locale);
    if (locale === 'fa' && info.project.name === 'mobile-safari')
      await page.screenshot({
        path: '/tmp/barghsa-electricity-query-price-fa.png',
        fullPage: true,
      });
    await page.goto(
      '/admin/electricity-price-adjustments?contractId=private-invalid&reason=SECRET'
    );
    await expect(page.getByRole('heading', { name: copy('title'), exact: true })).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(list).toHaveCount(0);
  });
}
