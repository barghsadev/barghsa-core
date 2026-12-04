import { t as adminText } from '@barghsa/i18n/admin-ui';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tInvoiceCorrections } from '@barghsa/i18n/invoice-corrections';
import { tManualInvoice } from '@barghsa/i18n/manual-invoice';
import { test, expect } from './coverage-fixture';
import { crmShell } from './crm-shell-fixture';

const invoiceId = '22222222-2222-4222-8222-222222222222';
const profileId = '11111111-1111-4111-8111-111111111111';

for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['manual', 'replacement', 'adjustment'] as const) {
    test(`${mode} invoice draft can be kept or discarded (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 760 });
      await crmShell(page, locale);
      const manual = mode === 'manual';
      const state = mode === 'adjustment' ? 'Paid' : 'Unpaid';
      const source = {
        invoiceId,
        profileId,
        state,
        totalAmount: '1650000',
        paidAmount: state === 'Paid' ? '1650000' : '0',
        lines: [
          {
            description: 'Inspection',
            quantity: 1,
            unitPrice: '1500000',
            vatRate: 1000,
            isTaxable: true,
          },
        ],
      };
      const stamp = '2026-12-04T00:00:00Z';
      const record = {
        ...source,
        type: 'manual',
        refundedAmount: '0',
        issuedAt: stamp,
        dueAt: stamp,
        createdAt: stamp,
        activity: { payments: [], bankReceipts: [], refunds: [] },
      };
      await page.route('**/api/admin/invoices/manual/profiles?*', (route) =>
        route.fulfill({ json: { items: [], nextBefore: null } })
      );
      await page.route(`**/api/admin/invoices/${invoiceId}/corrections`, (route) =>
        route.fulfill({ json: source })
      );
      await page.route('**/api/admin/invoices/ledger?*', (route) =>
        route.fulfill({ json: { items: [record], nextCursor: null } })
      );
      await page.route(`**/api/admin/invoices/ledger/${invoiceId}`, (route) =>
        route.fulfill({ json: record })
      );
      const writes: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('/api/admin/invoices/') && request.method() === 'POST') {
          writes.push(request.url());
        }
      });

      const base = manual ? '/admin/invoices' : `/admin/invoices/${invoiceId}`;
      const search = '?state=Paid';
      const editor = `${base}/${manual ? 'new' : 'correction'}${search}`;
      await page.goto(editor);
      const panel = page.locator(manual ? '#manual-invoice-panel' : '#invoice-corrections-panel');
      const field = panel.getByLabel(
        manual
          ? tManualInvoice('admin.manualInvoice.lineDescription', locale)
          : tInvoiceCorrections('reason', locale)!,
        { exact: true }
      );
      const value = manual
        ? locale === 'fa'
          ? 'هزینه بازدید'
          : 'Inspection fee'
        : locale === 'fa'
          ? 'هزینه بازدید اصلاح شد.\nطبق قرارداد جدید.'
          : 'Corrected the inspection fee.\nSee the updated contract.';
      const cancel = panel.getByRole('link', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const back = page.getByRole('main').getByRole('link', {
        name: adminText(
          `admin.invoices.ledger.${manual ? 'backToInvoices' : 'backToInvoice'}`,
          locale
        ),
        exact: true,
      });
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
        exact: true,
      });
      const stay = dialog.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      await expect(cancel).toHaveAttribute('href', base + search);
      await field.fill(value);
      await back.click();
      await expect(stay).toBeFocused();
      await stay.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(field).toHaveValue(value);
      await field.fill('');
      await cancel.click();
      await expect(page).toHaveURL(base + search);
      await expect(panel).toHaveCount(0);
      await expect(dialog).toHaveCount(0);

      await page.goBack();
      await expect(page).toHaveURL(editor);
      await field.fill(value);
      await cancel.click();
      await expect(stay).toBeFocused();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
        .click();
      await expect(page).toHaveURL(base + search);
      await expect(panel).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(editor);
      await expect(field).toHaveValue('');
      expect(writes).toEqual([]);
    });
  }
}
