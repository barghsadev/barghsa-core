import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { fullNavigation } from './navigation-fixture';
import { tManualInvoice as manualText } from '../../../packages/i18n/src/manual-invoice';
import { tInvoiceCorrections as correctionText } from '../../../packages/i18n/src/invoice-corrections';
import { invoiceToolsText } from '../src/pages/invoice-tools-text';
import {
  manualInvoiceReviewFixture,
  type ManualReviewCommand,
} from '../src/test/manual-invoice-review-fixture';

const profileId = '11111111-1111-4111-8111-111111111111';
const originalId = '22222222-2222-4222-8222-222222222222';
const nextId = '33333333-3333-4333-8333-333333333333';
async function setup(page: Page, locale: 'fa' | 'en', darkMode: boolean) {
  await page.addInitScript((locale) => localStorage.setItem('barghsa.locale', locale), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: true,
        operatingContext: 'staff',
        canSwitchContext: true,
        requiresTosAcceptance: false,
        navigation: fullNavigation('staff'),
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        appTitleFa: 'امور مالی',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode,
        numberStyle: locale === 'fa' ? 'persian' : 'western',
      },
    })
  );
}
function publicError(fields: string[]) {
  return { error: { code: 'VALIDATION:INPUT:INVALID', fields } };
}
for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true]) {
    const m = (key: string) => manualText('admin.manualInvoice.' + key, locale);
    const c = (key: string) => correctionText(key, locale)!;
    test(`invoice form: reordered feedback, retained drafts and corrected issuance (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await setup(page, locale, darkMode);
      let readStatus = 200,
        reviewStatus = 400,
        commitStatus = 400;
      const manifest = (await productionManifest()) as Record<string, { file: string }>;
      let editorLoads = 0;
      await page.route('**/' + manifest['src/components/ManualInvoiceForm.tsx']!.file, (route) => {
        editorLoads++;
        return route.continue();
      });
      const previews: ManualReviewCommand[] = [],
        commands: ManualReviewCommand[] = [];
      const recipientQuery = locale === 'fa' ? '۱۱۱۱ cus' : '1111 cus';
      const lookups: string[] = [];
      let abandonedLookup: Route | undefined;
      await page.route('**/api/admin/invoices/manual/profiles?*', (route) => {
        const search = new URL(route.request().url()).searchParams.get('search') ?? '';
        lookups.push(search);
        if (search === 'Abandoned lookup') {
          abandonedLookup = route;
          return;
        }
        return route.fulfill({
          status: readStatus,
          json: {
            items:
              !search || search === recipientQuery
                ? [{ id: profileId, title: 'Customer', profileType: 'LEGAL' }]
                : [],
            nextBefore: null,
          },
        });
      });
      await page.route('**/api/admin/invoices/manual/review', (route) => {
        const body = route.request().postDataJSON() as ManualReviewCommand;
        previews.push(body);
        return route.fulfill({
          status: reviewStatus,
          json:
            reviewStatus === 400
              ? publicError(['lineQuantity0'])
              : manualInvoiceReviewFixture(body),
        });
      });
      await page.route('**/api/admin/invoices/manual', (route) => {
        const body = route.request().postDataJSON() as ManualReviewCommand;
        commands.push(body);
        return route.fulfill({
          status: commitStatus,
          json:
            commitStatus === 400
              ? publicError(['lineUnitPrice0'])
              : {
                  invoiceId: nextId,
                  profileId,
                  state: 'Unpaid',
                  totalAmount: manualInvoiceReviewFixture(body).data.totals.total,
                },
        });
      });
      await page.goto('/admin/invoices');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      const panel = page.locator('#manual-invoice-panel');
      await expect(page.getByRole('link', { name: m('new'), exact: true })).toBeVisible();
      expect(editorLoads).toBe(0);
      await page.getByRole('link', { name: m('new'), exact: true }).click();
      const customer = panel.getByRole('combobox'),
        issue = panel.getByRole('button', { name: m('issue'), exact: true });
      await expect(customer).toBeEnabled();
      expect(editorLoads).toBe(1);
      await issue.click();
      await expect(customer).toBeFocused();
      await expect(customer).toHaveAttribute('aria-invalid', 'true');
      expect(previews).toHaveLength(0);
      await customer.click();
      await customer.fill(recipientQuery);
      const customerOption = page.getByRole('option', { name: 'Customer', exact: true });
      await expect(customerOption).toBeVisible();
      await customer.press('ArrowDown');
      await expect(customer).toHaveAttribute(
        'aria-activedescendant',
        (await customerOption.getAttribute('id'))!
      );
      await customer.press('Enter');
      await expect(customer).toHaveValue('Customer');
      expect(lookups).toContain(recipientQuery);
      const description = panel.getByLabel(m('lineDescription'), { exact: true });
      const price = panel.getByLabel(m('unitPrice'), { exact: true });
      const quantity = panel.getByLabel(m('quantity'), { exact: true });
      const lineTotals = panel
        .getByRole('term')
        .filter({ hasText: m('lineTotalWithVat') })
        .locator('xpath=following-sibling::dd');
      const formatted = new Intl.NumberFormat(locale);
      await description.fill('  First line  ');
      const totals = panel.locator('.record-editor-sticky-actions');
      await price.fill('۰');
      await expect(totals.getByText(m('totalZero'), { exact: true })).toBeVisible();
      await issue.click();
      await expect(totals.getByRole('alert')).toHaveText(m('totalZero'));
      expect(previews).toHaveLength(0);
      expect(commands).toHaveLength(0);
      await price.fill('۴۰');
      await expect(totals.getByText(m('draftTotal'), { exact: true })).toBeVisible();
      const rawQuantity = '۱۰۰۰۰۰۰۰۰۰۰';
      await quantity.fill(rawQuantity);
      await expect(quantity).toHaveValue(rawQuantity);
      await expect(quantity).toHaveAccessibleDescription(m('quantityInvalid'));
      await expect(lineTotals).toHaveCount(0);
      await issue.click();
      await expect(quantity).toBeFocused();
      expect(previews).toHaveLength(0);
      expect(commands).toHaveLength(0);
      await quantity.fill('۱');
      await description.fill('');
      const pastedDescription = `${'x'.repeat(998)} INV-0417`;
      await page.keyboard.insertText(pastedDescription);
      await expect(description).toHaveValue(pastedDescription);
      await expect(description).toHaveAttribute('aria-invalid', 'true');
      await expect(description).toHaveAccessibleDescription(
        `${m('descriptionTooLong')} ${m('lineDescriptionHelp')}`
      );
      await issue.click();
      await expect(description).toBeFocused();
      expect(previews).toHaveLength(0);
      await description.fill('  First line  ');
      await panel.getByRole('button', { name: m('addLine'), exact: true }).click();
      await expect(lineTotals).toHaveCount(1);
      await expect(lineTotals.first()).toContainText(formatted.format(40));
      await description.nth(1).fill('  Second line  ');
      await expect(description.first()).toHaveAccessibleDescription(m('lineDescriptionHelp'));
      await expect(description.nth(1)).toHaveAccessibleDescription(m('lineDescriptionHelp'));
      await price.first().fill('5000000000000000000');
      await price.nth(1).fill('5000000000000000000');
      await expect(lineTotals).toHaveCount(2);
      await expect(totals.getByText(m('totalLimit'), { exact: true })).toBeVisible();
      await price.first().fill('۴۰');
      await price.nth(1).fill('۵۰');
      const secondId = await quantity.nth(1).getAttribute('id');
      await panel.locator('[data-array-action=up]').nth(1).click();
      await expect(lineTotals).toHaveText([
        new RegExp(formatted.format(50)),
        new RegExp(formatted.format(40)),
      ]);
      await issue.click();
      await expect(quantity.first()).toHaveAttribute('id', secondId!);
      await expect(quantity.first()).toBeFocused();
      await expect(quantity.first()).toHaveAttribute('aria-invalid', 'true');
      expect(previews[0]?.lines.map((line) => line.description)).toEqual([
        'Second line',
        'First line',
      ]);
      await expect(description.first()).toHaveValue('  Second line  ');
      await expect(price.first()).toHaveValue('۵۰');
      await quantity.first().fill('۲');
      await expect(lineTotals.first()).toContainText(formatted.format(100));
      await customer.fill('Abandoned lookup');
      await expect.poll(() => Boolean(abandonedLookup)).toBe(true);
      readStatus = 503;
      await customer.fill('Unmatched billing profile');
      await expect(panel.getByRole('alert')).toContainText(m('lookup'));
      await abandonedLookup!.fulfill({ status: 403, json: {} });
      await price.first().focus();
      await expect(customer).toHaveValue('Customer');
      await expect(price.first()).toHaveValue('۵۰');
      await expect(issue).toBeDisabled();
      readStatus = 200;
      await panel.getByRole('button', { name: m('retryLookup'), exact: true }).click();
      await expect(issue).toBeEnabled();
      await customer.click();
      await expect(customer).toHaveValue('Unmatched billing profile');
      await expect(page.getByText(m('noProfiles'), { exact: true })).toBeVisible();
      await customer.press('Enter');
      await price.first().focus();
      await expect(customer).toHaveValue('Customer');
      await expect(customer).toHaveAccessibleDescription(new RegExp(m('recipientRetained')));
      expect(previews).toHaveLength(1);
      await expect(issue).toBeEnabled();
      reviewStatus = 201;
      await issue.click();
      const review = page.getByRole('dialog', { name: m('manualReviewTitle') });
      await expect(review).toBeVisible();
      expect(previews.at(-1)?.profileId).toBe(profileId);
      const confirm = review.getByRole('button', { name: m('manualReviewConfirm'), exact: true });
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      await expect(review).not.toBeVisible();
      await expect(price.first()).toHaveAttribute('aria-invalid', 'true');
      await expect(price.first()).toBeFocused();
      await expect(price.first()).toHaveValue('۵۰');
      await expect(price.nth(1)).toHaveValue('۴۰');
      const pastedPrice = locale === 'fa' ? '۶۰٬۰۰۰' : '60,000';
      await price.first().fill(pastedPrice);
      await expect(price.first()).toHaveValue(pastedPrice);
      // Check contrast with the sticky summary at the end of the scroll area.
      await page.locator('main').evaluate((main) => {
        main.scrollTop = main.scrollHeight;
      });
      const scan = await new AxeBuilder({ page })
        .include('#manual-invoice-panel')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(scan.violations).toEqual([]);
      expect(scan.incomplete.filter((item) => item.id === 'color-contrast')).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      expect(await panel.evaluate((element) => getComputedStyle(element).direction)).toBe(
        locale === 'fa' ? 'rtl' : 'ltr'
      );
      commitStatus = 201;
      await issue.click();
      await expect(review).toBeVisible();
      await expect(confirm).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      await expect(panel.getByRole('status').filter({ hasText: nextId })).toBeVisible();
      expect(commands).toHaveLength(2);
      expect(commands[1]?.lines).toEqual([
        {
          description: 'Second line',
          quantity: 2,
          unitPrice: '60000',
          vatRate: 0,
          isTaxable: false,
        },
        { description: 'First line', quantity: 1, unitPrice: '40', vatRate: 0, isTaxable: false },
      ]);
    });
    test(`invoice correction form: failed reads, scope changes and denial (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      await setup(page, locale, darkMode);
      let readStatus = 200,
        reviewStatus = 400,
        reads = 0;
      const previews: Array<Record<string, unknown>> = [];
      await page.route('**/api/admin/invoices/*/corrections', (route) => {
        expect(route.request().method()).toBe('GET');
        reads++;
        const id = route.request().url().split('/').at(-2)!;
        return route.fulfill({
          status: readStatus,
          json: {
            invoiceId: id,
            profileId,
            state: id === originalId ? 'Unpaid' : 'Paid',
            totalAmount: '10000',
            paidAmount: id === originalId ? '0' : '10000',
            lines: [
              {
                description: 'Original line',
                quantity: 1,
                unitPrice: '10000',
                vatRate: 0,
                isTaxable: false,
              },
            ],
          },
        });
      });
      await page.route('**/api/admin/invoices/*/corrections/review', (route) => {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        previews.push(body);
        return route.fulfill({
          status: reviewStatus,
          json: publicError(
            body.kind === 'replacement' ? ['reason', 'lineUnitPrice0'] : ['amount']
          ),
        });
      });
      await page.goto('/admin/invoices#invoice-corrections-panel');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      await page.getByRole('button', { name: invoiceToolsText('enterId', locale) }).click();
      const locator = page.locator('form').filter({ has: page.locator('#tools-invoice-id') });
      const lookup = locator.locator('#tools-invoice-id');
      const open = locator.locator('button[type=submit]');
      await expect(locator.locator('select')).toHaveValue('correction');
      await open.click();
      await expect(lookup).toBeFocused();
      await expect(lookup).toHaveAttribute('aria-invalid', 'true');
      expect(reads).toBe(0);
      await lookup.fill(originalId);
      await open.click();
      await expect(page).toHaveURL(`/admin/invoices/${originalId}/correction`);
      const panel = page.locator('#invoice-corrections-panel');
      const load = panel.getByRole('button', { name: c('load'), exact: true });
      const reason = panel.getByLabel(c('reason'), { exact: true });
      await expect(reason).toBeVisible();
      const issue = panel.getByRole('button', { name: c('replacementIssue'), exact: true });
      await issue.click();
      await expect(reason).toBeFocused();
      expect(previews).toHaveLength(0);
      const pastedReason = `${'x'.repeat(998)} INV-0417`;
      await page.keyboard.insertText(pastedReason);
      await expect(reason).toHaveValue(pastedReason);
      await expect(reason).toHaveAccessibleDescription(
        `${c('reasonTooLong')} ${c('replacementReasonExample')}`
      );
      await issue.click();
      await expect(reason).toBeFocused();
      expect(previews).toHaveLength(0);
      await reason.fill('  Retained explanation  ');
      const description = panel.getByLabel(m('lineDescription'), { exact: true }),
        price = panel.getByLabel(m('unitPrice'), { exact: true });
      await description.fill('  Retained line  ');
      const qty = panel.getByLabel(m('quantity'), { exact: true });
      const totals = panel.locator('.record-editor-sticky-actions');
      await price.fill('5000000000000000000');
      await qty.fill('2');
      await expect(totals.getByText(m('totalLimit'), { exact: true })).toBeVisible();
      await issue.click();
      await expect(totals.getByRole('alert')).toHaveText(m('totalLimit'));
      expect(previews).toHaveLength(0);
      await qty.fill('1');
      await price.fill('۵۰٬۰۰۰');
      const vat = panel.getByLabel(m('vat'), { exact: true });
      await vat.fill('۹٫۲۵');
      const lineTotal = panel
        .getByRole('term')
        .filter({ hasText: m('lineTotalWithVat') })
        .locator('xpath=following-sibling::dd');
      await expect(lineTotal).toContainText((54625).toLocaleString(locale));
      const rawVat = '۱۰۰٫۰۰۱';
      await vat.fill(rawVat);
      await expect(vat).toHaveValue(rawVat);
      await expect(vat).toHaveAccessibleDescription(m('vatInvalid'));
      await expect(lineTotal).toHaveCount(0);
      await issue.click();
      await expect(vat).toBeFocused();
      expect(previews).toHaveLength(0);
      await vat.fill('۹٫۲۵');
      await expect(lineTotal).toContainText((54625).toLocaleString(locale));
      const breakdown = panel.getByTestId('invoice-draft-breakdown');
      await expect(breakdown.getByRole('definition')).toHaveText([
        new RegExp((50000).toLocaleString(locale)),
        new RegExp((4625).toLocaleString(locale)),
      ]);
      readStatus = 503;
      await load.click();
      await expect(panel.getByRole('alert')).toContainText(c('loadError'));
      await expect(reason).toHaveValue('  Retained explanation  ');
      await expect(price).toHaveValue('۵۰٬۰۰۰');
      await expect(issue).toBeDisabled();
      readStatus = 200;
      await load.click();
      await expect(issue).toBeEnabled();
      await expect(reason).toHaveValue('  Retained explanation  ');
      await issue.click();
      await expect(reason).toHaveAttribute('aria-invalid', 'true');
      await expect(price).toHaveAttribute('aria-invalid', 'true');
      await expect(price).toHaveValue('۵۰٬۰۰۰');
      await expect(description).toHaveValue('  Retained line  ');
      expect(previews.at(-1)?.lines).toEqual([
        {
          description: 'Retained line',
          quantity: 1,
          unitPrice: '50000',
          vatRate: 925,
          isTaxable: true,
        },
      ]);
      await page.goto(`/admin/invoices/${nextId}/correction`);
      await expect(reason).toHaveValue('');
      await expect(description).toHaveCount(0);
      await expect(breakdown).toHaveCount(0);
      const amount = panel.getByLabel(c('amount'), { exact: true }),
        adjust = panel.getByRole('button', { name: c('adjustmentIssue'), exact: true });
      await reason.fill('  Credit explanation  ');
      await amount.fill('-۲۵');
      const previewsBeforeAmount = previews.length;
      await adjust.click();
      await expect(amount).toBeFocused();
      expect(previews).toHaveLength(previewsBeforeAmount);
      await panel.getByRole('radio', { name: c('creditAdjustment'), exact: true }).check();
      await amount.fill('۲٬۵۰۰');
      await adjust.click();
      await expect(amount).toHaveAttribute('aria-invalid', 'true');
      await expect(amount).toBeFocused();
      await expect(amount).toHaveValue('۲٬۵۰۰');
      await expect(reason).toHaveValue('  Credit explanation  ');
      expect(previews.at(-1)).toEqual({
        kind: 'adjustment',
        reason: 'Credit explanation',
        amount: '-2500',
      });
      const totalFooter = panel.locator('.record-editor-sticky-actions');
      const stickyTotal = totalFooter.locator('strong');
      await expect(stickyTotal).toBeVisible();
      // WebKit can report a fractional intersection for a fully visible, subpixel-aligned box.
      await expect
        .poll(() =>
          stickyTotal.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const scrollArea = element.closest('main')!.getBoundingClientRect();
            return (
              box.top >= Math.max(0, scrollArea.top) &&
              box.left >= Math.max(0, scrollArea.left) &&
              box.bottom <= Math.min(innerHeight, scrollArea.bottom) &&
              box.right <= Math.min(innerWidth, scrollArea.right)
            );
          })
        )
        .toBe(true);
      const viewport = page.viewportSize()!;
      const contentHeight = await panel.evaluate((element) => {
        const main = element.closest('main')!;
        return Math.ceil(main.getBoundingClientRect().top + main.scrollHeight);
      });
      // Include the whole editor in the contrast scan without the sticky footer over the fields.
      await page.setViewportSize({
        ...viewport,
        height: Math.max(viewport.height, contentHeight),
      });
      const scan = await new AxeBuilder({ page })
        .include('#invoice-corrections-panel')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(scan.violations).toEqual([]);
      expect(scan.incomplete.filter((item) => item.id === 'color-contrast')).toEqual([]);
      await page.setViewportSize(viewport);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && darkMode && test.info().project.name === 'mobile-safari')
        await page.screenshot({ path: '/tmp/barghsa-invoice-forms-fa-dark-mobile.png' });
      await amount.fill('۳۰');
      reviewStatus = 403;
      await adjust.click();
      await expect(panel.getByRole('alert')).toContainText(c('denied'));
      await expect(reason).toHaveCount(0);
      await expect(amount).toHaveCount(0);
      await expect(panel.locator('#correction-invoice-id')).toHaveCount(0);
    });
  }
for (const locale of ['fa', 'en'] as const)
  test(`invoice forms: missing validator prevents review and lookup (${locale})`, async ({
    page,
  }) => {
    await setup(page, locale, false);
    let profileReads = 0,
      writes = 0,
      invoiceReads = 0,
      blocked = 0;
    const manifest = (await productionManifest()) as Record<string, { file: string }>;
    await page.route('**/' + manifest['src/lib/invoice-form-schemas.ts']!.file, (route) => {
      blocked++;
      return route.abort();
    });
    await page.route('**/api/admin/invoices/manual/profiles?*', (route) => {
      profileReads++;
      return route.fulfill({
        json: { items: [{ id: profileId, title: 'Customer', profileType: 'LEGAL' }] },
      });
    });
    await page.route('**/api/admin/invoices/manual/review', (route) => {
      writes++;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.route('**/api/admin/invoices/*/corrections', (route) => {
      invoiceReads++;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.goto('/admin/invoices');
    const m = (key: string) => manualText('admin.manualInvoice.' + key, locale);
    const manual = page.locator('#manual-invoice-panel');
    await page.getByRole('link', { name: m('new'), exact: true }).click();
    const customer = manual.getByRole('combobox');
    await expect(customer).toBeEnabled();
    await customer.click();
    await page.getByRole('option', { name: 'Customer', exact: true }).click();
    await manual.getByLabel(m('lineDescription'), { exact: true }).fill('  Retained line  ');
    const price = manual.getByLabel(m('unitPrice'), { exact: true });
    await price.fill('۴۰');
    await manual.getByRole('button', { name: m('issue'), exact: true }).click();
    await expect(manual.getByRole('alert')).toContainText(m('validationUnavailable'));
    await expect(price).toHaveValue('۴۰');
    await expect(customer).toHaveValue('Customer');
    await page.goto(`/admin/invoices/${originalId}/correction`);
    const correction = page.locator('#invoice-corrections-panel');
    await expect(correction.getByRole('alert')).toContainText(m('validationUnavailable'));
    expect(blocked).toBeGreaterThan(0);
    expect(profileReads).toBe(1);
    expect(writes).toBe(0);
    expect(invoiceReads).toBe(0);
  });
