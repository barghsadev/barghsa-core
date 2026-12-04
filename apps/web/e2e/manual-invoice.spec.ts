import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { tManualInvoice } from '@barghsa/i18n/manual-invoice';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { ErrorCodes } from '@barghsa/shared/errors';
import { fullNavigation } from './navigation-fixture';
import { catalogueSearchText } from '../src/lib/catalogue-search';

const profileId = '11111111-1111-7111-8111-111111111111';
const homonymId = '33333333-3333-7333-8333-333333333333';
const invoiceId = '22222222-2222-7222-8222-222222222222';
for (const locale of ['fa', 'en'] as const)
  for (const darkMode of [false, true])
    test(`manual invoice preview, verification and safe retry (${locale}, dark=${darkMode})`, async ({
      page,
    }) => {
      const fa = locale === 'fa';
      const exerciseTimeout = fa && !darkMode;
      if (exerciseTimeout) await page.clock.install();
      await page.addInitScript((locale) => {
        localStorage.setItem('barghsa.locale', locale);
        const apply = () => {
          document.documentElement.lang = locale;
          document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
        };
        if (document.documentElement) apply();
        new MutationObserver(apply).observe(document, { childList: true });
      }, locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: {
            userId: 'manual-invoice-staff',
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
            numberStyle: fa ? 'persian' : 'western',
          },
        })
      );
      const exactName = fa ? 'شرکت نمونه' : 'Example company';
      const profileLookups: string[] = [];
      await page.route('**/api/admin/invoices/manual/profiles?*', (route) => {
        const raw = new URL(route.request().url()).searchParams.get('search') ?? '';
        profileLookups.push(raw);
        const query = catalogueSearchText(raw);
        const items = [
          { id: homonymId, title: exactName, profileType: 'INDIVIDUAL' },
          { id: profileId, title: exactName, profileType: 'LEGAL' },
        ].filter((row) => catalogueSearchText(`${row.title} ${row.id}`).includes(query));
        return route.fulfill({ json: { items, nextBefore: null } });
      });
      const reviewHash = 'a'.repeat(64);
      const previews: Array<Record<string, unknown>> = [];
      const rejectedReviews: unknown[] = [];
      await page.route('**/api/admin/invoices/manual/review', (route) => {
        expect(route.request().headers()['x-csrf-token']).toBe('manual-csrf');
        const draft = route.request().postDataJSON() as {
          profileId: string;
          idempotencyKey: string;
          lines: Array<{
            description: string;
            quantity: number;
            unitPrice: string;
            vatRate: number;
            isTaxable: boolean;
          }>;
        };
        if (!rejectedReviews.length) {
          rejectedReviews.push(draft);
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
                fields: ['lineUnitPrice0'],
                message: 'private-manual-validation-copy',
              },
            },
          });
        }
        previews.push(draft);
        return route.fulfill({
          status: 201,
          json: {
            schemaVersion: 1,
            hash: reviewHash,
            scope: {
              action: 'invoice.manual-issue',
              profileId,
              resourceId: draft.idempotencyKey,
            },
            data: {
              currency: 'IRR',
              profile: {
                id: profileId,
                title: fa ? 'شرکت نمونه' : 'Example company',
                profileType: 'LEGAL',
              },
              contractId: null,
              lines: draft.lines.map((line) => ({
                ...line,
                lineTotal: (BigInt(line.quantity) * BigInt(line.unitPrice)).toString(),
                vatAmount: (
                  (BigInt(line.quantity) * BigInt(line.unitPrice) * BigInt(line.vatRate) + 5000n) /
                  10000n
                ).toString(),
              })),
              totals: { subtotal: '55255', vat: '5506', discount: '0', total: '60761' },
              dueRule: {
                source: 'config',
                configDays: 7,
                periodId: invoiceId,
                serviceType: 'manual',
              },
              outcome: 'issue_unpaid_invoice',
            },
          },
        });
      });
      const requests: Array<Record<string, unknown>> = [];
      await page.route('**/api/admin/invoices/manual', (route) => {
        expect(route.request().headers()['x-csrf-token']).toBe('manual-csrf');
        requests.push(route.request().postDataJSON() as Record<string, unknown>);
        if (requests.length === 1)
          return route.fulfill({
            status: 403,
            json: {
              error: {
                code: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code,
                message: 'Re-verify your identity to continue',
              },
            },
          });
        if (requests.length === 2)
          return darkMode
            ? route.fulfill({ json: { invoiceId, profileId, totalAmount: 'invalid' } })
            : route.fulfill({ status: 503, json: {} });
        if (exerciseTimeout && requests.length === 3) return;
        return route.fulfill({
          status: 201,
          json: { invoiceId, profileId, totalAmount: '60761', state: 'Unpaid' },
        });
      });
      let verificationRequests = 0;
      await page.route('**/api/auth/step-up', (route) => {
        verificationRequests++;
        expect(route.request().headers()['x-csrf-token']).toBe('manual-csrf');
        if (exerciseTimeout && verificationRequests === 1) return;
        return route.fulfill({ json: { success: true } });
      });
      await page.goto('/admin/invoices');
      await expect(page.locator('html')).toHaveClass(darkMode ? /dark/ : /^(?!.*\bdark\b)/);
      await page
        .context()
        .addCookies([
          { name: 'barghsa_csrf', value: 'manual-csrf', url: new URL(page.url()).origin },
        ]);
      const panel = page.locator('#manual-invoice-panel');
      await page
        .getByRole('link', { name: fa ? 'فاکتور دستی جدید' : 'New manual invoice', exact: true })
        .click();
      await expect(page).toHaveURL(/\/admin\/invoices\/new$/);
      const issue = panel.getByRole('button', {
        name: tManualInvoice('admin.manualInvoice.issue', locale),
        exact: true,
      });
      await expect(issue).toBeEnabled();
      await expect(issue).toBeInViewport({ ratio: 0.99 });
      await issue.click();
      await expect(panel.getByRole('combobox')).toHaveAttribute('aria-invalid', 'true');
      expect(previews).toHaveLength(0);
      const profile = panel.getByRole('combobox', {
        name: fa ? 'پروفایل مشتری' : 'Customer profile',
      });
      await expect(profile).toHaveAttribute('aria-required', 'true');
      await profile.click();
      await profile.fill(exactName);
      const matches = page.getByRole('option', { name: exactName, exact: true });
      await expect(matches).toHaveCount(2);
      await expect(matches.filter({ hasText: homonymId.slice(-8) })).toHaveAccessibleDescription(
        fa ? /حقیقی/ : /Individual/
      );
      const billedOption = matches.filter({ hasText: profileId.slice(-8) });
      await expect(billedOption).toHaveAccessibleDescription(fa ? /حقوقی/ : /Legal Entity/);
      const reference = fa ? '۱۱۱۱۱۱۱۱' : '11111111';
      await profile.fill(reference);
      await expect(matches).toHaveCount(1);
      expect(profileLookups).toContain(reference);
      await billedOption.click();
      await expect(profile).toHaveValue(exactName);
      await expect(profile).toHaveAccessibleDescription(/11111111/);
      const description = panel.getByRole('textbox', {
        name: fa ? 'شرح ردیف' : 'Description',
        exact: true,
      });
      const quantity = panel.getByRole('textbox', { name: fa ? 'تعداد' : 'Quantity', exact: true });
      const price = panel.getByRole('textbox', {
        name: fa ? 'قیمت واحد (ریال)' : 'Unit price (IRR)',
        exact: true,
      });
      const vat = panel.getByRole('textbox', {
        name: tManualInvoice('admin.manualInvoice.vat', locale),
        exact: true,
      });
      for (const field of [description, quantity, price, vat])
        await expect(field).toHaveAttribute('aria-required', 'true');
      await description.fill(fa ? 'برق مصرفی' : 'Electricity');
      await price.fill(fa ? '۵۵۰۵۵' : '55055');
      await vat.fill('100.01');
      await issue.click();
      await expect(vat).toHaveAttribute('aria-invalid', 'true');
      const breakdown = panel.getByTestId('invoice-draft-breakdown');
      await expect(breakdown).toHaveCount(0);
      expect(previews).toHaveLength(0);
      await vat.fill(fa ? '۱۰' : '10');
      await panel
        .getByRole('button', { name: fa ? 'افزودن ردیف' : 'Add line', exact: true })
        .click();
      for (const field of [description, quantity, price, vat])
        await expect(field.nth(1)).toHaveAttribute('aria-required', 'true');
      await description.nth(1).fill(fa ? 'خدمات بدون مالیات' : 'Untaxed service');
      await quantity.nth(1).fill(fa ? '۲' : '2');
      await price.nth(1).fill(fa ? '۱۰۰' : '100');
      await expect(breakdown.getByRole('definition')).toHaveText([
        formatCurrencyIrr('55255', locale),
        formatCurrencyIrr('5506', locale),
      ]);
      const firstDescription = fa ? 'برق مصرفی' : 'Electricity';
      const secondDescription = fa ? 'خدمات بدون مالیات' : 'Untaxed service';
      await panel.locator('[data-array-action=up]').nth(1).click();
      await expect(description.first()).toHaveValue(secondDescription);
      await expect(description.nth(1)).toHaveValue(firstDescription);
      await expect(panel.locator('[data-array-action=down]').first()).toBeFocused();
      await panel
        .getByRole('button', { name: fa ? 'افزودن ردیف' : 'Add line', exact: true })
        .click();
      await issue.click();
      await expect(description.nth(2)).toHaveAttribute('aria-invalid', 'true');
      expect(previews).toHaveLength(0);
      await panel.locator('[data-array-action=remove]').nth(2).click();
      await expect(issue).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      const total = formatCurrencyIrr(60761n, locale, { numberStyle: fa ? 'persian' : 'western' });
      await expect(panel).toContainText(total);
      const scan = await new AxeBuilder({ page })
        .include('#manual-invoice-panel')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze();
      expect(scan.violations).toEqual([]);
      expect(scan.incomplete.filter((item) => item.id === 'color-contrast')).toEqual([]);
      await issue.click();
      await expect(price.first()).toHaveAttribute('aria-invalid', 'true');
      await expect(price.first()).toBeFocused();
      await expect(
        page.locator('[data-sonner-toast][data-type="error"]').filter({
          hasText: tManualInvoice('admin.manualInvoice.invalid', locale),
        })
      ).toHaveCount(1);
      await expect(page.locator('body')).not.toContainText('private-manual-validation-copy');
      expect(rejectedReviews).toHaveLength(1);
      expect(requests).toHaveLength(0);
      await price.first().fill('101');
      await price.first().fill('100');
      await issue.click();
      const reviewDialog = page.getByRole('dialog', {
        name: fa ? 'بررسی مالی پیش از صدور فاکتور' : 'Financial review before issuing',
      });
      await expect(reviewDialog).toBeVisible();
      await expect(reviewDialog).toContainText(fa ? 'شرکت نمونه' : 'Example company');
      await expect(
        reviewDialog.getByText(fa ? 'حقوقی' : 'Legal Entity', { exact: true })
      ).toBeVisible();
      await expect(reviewDialog.getByText('…11111111', { exact: true })).toBeVisible();
      await expect(reviewDialog).toContainText(total);
      await expect(
        reviewDialog.getByText(tManualInvoice('admin.manualInvoice.total', locale), { exact: true })
      ).toBeInViewport();
      const reviewedLine = reviewDialog.getByText(secondDescription, { exact: false });
      await expect(reviewedLine).toBeHidden();
      const lineDetails = reviewDialog.getByText(
        tManualInvoice('admin.manualInvoice.manualReviewDetails', locale),
        { exact: true }
      );
      await lineDetails.press('Enter');
      await expect(reviewedLine).toBeVisible();
      await lineDetails.press('Enter');
      await expect(panel.locator('[data-array-action=up]').last()).toBeDisabled();
      await expect(panel.locator('[data-array-action=remove]').first()).toBeDisabled();
      await approveRiskConfirmation(page, locale, 'financial');
      await reviewDialog
        .getByRole('button', {
          name: fa ? 'تأیید و صدور فاکتور' : 'Confirm and issue invoice',
          exact: true,
        })
        .click();
      const dialog = page.getByRole('dialog', {
        name: fa ? 'تأیید هویت برای صدور فاکتور' : 'Verify before issuing',
      });
      await expect(dialog).toBeVisible();
      const password = dialog.getByLabel(fa ? 'رمز عبور' : 'Password', { exact: true });
      await expect(password).toHaveAttribute('aria-required', 'true');
      await expect(password).toBeFocused();
      await password.fill('test-only');
      await approveRiskConfirmation(page, locale, 'financial');
      const verify = dialog.getByRole('button', {
        name: fa ? 'تأیید و صدور' : 'Verify and issue',
        exact: true,
      });
      await verify.click();
      if (exerciseTimeout) {
        await expect.poll(() => verificationRequests).toBe(1);
        await page.clock.fastForward(15_001);
        await expect(
          dialog.getByText(tManualInvoice('admin.manualInvoice.verifyUnavailable', locale))
        ).toBeVisible();
        await expect(password).toHaveValue('');
        expect(requests).toHaveLength(1);
        await password.fill('test-only');
        await verify.click();
      }
      await expect(dialog).not.toBeVisible();
      await expect(panel.getByRole('alert')).toContainText(
        fa ? 'نتیجه صدور مشخص نیست' : 'The result is unknown'
      );
      await expect(price.first()).toBeDisabled();
      await expect(panel.getByRole('combobox')).toBeDisabled();
      const cancel = panel
        .locator('.record-editor-sticky-actions')
        .getByText(confirmationText('cancel', locale), { exact: true });
      await expect(cancel).toBeDisabled();
      const retry = panel.getByRole('button', {
        name: fa ? 'تلاش مجدد برای همین فاکتور' : 'Retry this invoice',
        exact: true,
      });
      await retry.click();
      if (exerciseTimeout) {
        await expect.poll(() => requests.length).toBe(3);
        await expect(
          panel.getByRole('button', {
            name: tManualInvoice('admin.manualInvoice.issuing', locale),
            exact: true,
          })
        ).toBeDisabled();
        await page.clock.fastForward(15_001);
        await expect(retry).toBeEnabled();
        expect(requests).toHaveLength(3);
        await retry.click();
      }
      await expect(panel.getByRole('status')).toContainText(invoiceId);
      await expect(panel.getByRole('status')).toContainText(total);
      await expect(
        page.locator('[data-sonner-toast][data-type="success"]').filter({
          hasText: tManualInvoice('admin.manualInvoice.created', locale),
        })
      ).toHaveCount(1);
      expect(verificationRequests).toBe(exerciseTimeout ? 2 : 1);
      expect(previews).toHaveLength(1);
      expect(requests).toHaveLength(exerciseTimeout ? 4 : 3);
      for (const attempt of requests.slice(1)) expect(attempt).toEqual(requests[0]);
      expect(requests[0]).toMatchObject({
        profileId,
        expectedReviewHash: reviewHash,
        lines: [
          { quantity: 2, unitPrice: '100', vatRate: 0, isTaxable: false },
          { quantity: 1, unitPrice: '55055', vatRate: 1000, isTaxable: true },
        ],
      });
      expect(await panel.evaluate((element) => getComputedStyle(element).direction)).toBe(
        fa ? 'rtl' : 'ltr'
      );
      await panel
        .getByRole('button', {
          name: tManualInvoice('admin.manualInvoice.another', locale),
          exact: true,
        })
        .click();
      await expect(description).toHaveCount(1);
      await expect(description).toHaveValue('');
      await expect(price).toHaveValue('');
      await cancel.click();
      await expect(page).toHaveURL(/\/admin\/invoices$/);
      await expect(panel).toHaveCount(0);
      await expect(
        page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
      ).toHaveCount(0);
    });
