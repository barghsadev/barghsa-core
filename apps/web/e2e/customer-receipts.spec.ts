import { productionManifest } from './production-manifest';
import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { feedbackText } from '@barghsa/i18n/feedback';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/app';
import { t as workspaceCopy } from '@barghsa/i18n/workspace';
import { formatCurrencyIrr, formatNumber } from '@barghsa/i18n/numbers';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import {
  invoiceReceiptAllocationMessages,
  invoiceReceiptPageMessages,
  receiptUploadMessages,
} from '@barghsa/i18n/customer-receipt';
import { receiptReviewDetails } from '../src/lib/receipt-review-text';
import { test, expect, type Page } from './coverage-fixture';
import { selectCalendarDate } from './record-date-time-fixture';
import { pdfPreviewFixture, pdfPreviewImage } from './upload-fixture';

const profileId = '11111111-1111-4111-8111-111111111111';
const invoiceId = '22222222-2222-4222-8222-222222222222';
const walletNames = { en: 'Receipt account', fa: 'حساب رسید نمونه' };
const otherWalletName = 'Other profile';
const amount = '10000000000000001';
const pdf = {
  name: 'receipt.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.7 receipt'),
};

async function setup(
  page: Page,
  locale: 'en' | 'fa',
  kind: 'wallet' | 'invoice',
  interruptAcknowledgements = false,
  theme: 'light' | 'dark' = 'light',
  prefill = true
) {
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        isStaff: false,
        userId: profileId,
        requiresTosAcceptance: false,
        operatingContext: 'customer',
        canSwitchContext: false,
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Receipts',
        appTitleFa: 'رسیدها',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode: theme === 'dark',
      },
    })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [
          {
            id: '44444444-4444-4444-8444-444444444444',
            profileType: 'INDIVIDUAL',
            title: otherWalletName,
            status: 'ACTIVE',
            isDefault: false,
            firstName: null,
            lastName: null,
            nationalId: null,
          },
          {
            id: profileId,
            profileType: 'INDIVIDUAL',
            title: walletNames[locale],
            status: 'ACTIVE',
            isDefault: true,
            firstName: null,
            lastName: null,
            nationalId: null,
          },
        ],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'UTC' } })
  );
  await page.route(`**/api/wallet/${profileId}`, (route) =>
    route.fulfill({ json: { balance: '100', currency: 'IRR', onlineTopUpLimit: 0 } })
  );
  const receipts = new Map<string, Record<string, unknown>>();
  let invoiceReviewProfile = profileId;
  const invoice = {
    invoiceId,
    role: 'original',
    state: 'Unpaid',
    totalAmount: amount,
    paidAmount: '0',
    issuedAt: '2026-09-01T00:00:00Z',
    dueAt: null,
    explanation: null,
    lines: [],
    adjustmentKind: null,
  };
  await page.route(`**/api/invoices/${invoiceId}`, (route) =>
    route.fulfill({
      json: {
        invoice,
        chain: [invoice],
        viewedInvoiceId: invoiceId,
        originalInvoiceId: invoiceId,
        payments: [],
        refunds: [],
        bankReceipts: Array.from(receipts.entries()).map(([id, body]) => ({
          id,
          ...body,
          state: 'Submitted',
          rejectionReason: null,
          confirmedAt: null,
          createdAt: '2026-09-01T12:00:00Z',
        })),
      },
    })
  );
  const uploads: Record<string, unknown>[] = [];
  await page.route('**/api/upload/presigned-url', (route) => {
    uploads.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        key: `receipts/upload-${uploads.length}.pdf`,
        presignedUrl: new URL(`/__receipt-upload/${uploads.length}`, route.request().url()).href,
      },
    });
  });
  await page.route('**/__receipt-upload/*', (route) => route.fulfill({ status: 200 }));
  await page.route('**/api/upload/*/verify', (route) =>
    route.fulfill({ json: { status: 'confirmed' } })
  );
  await page.route('**/api/upload/*/record', (route) => route.fulfill({ status: 201, json: {} }));
  const submissions: { body: Record<string, unknown>; key: string | undefined }[] = [];
  const endpoint =
    kind === 'wallet'
      ? `/api/wallet/${profileId}/bank-receipt-top-ups`
      : `/api/invoices/${invoiceId}/bank-receipts`;
  if (kind === 'wallet') {
    await page.route(`**${endpoint}/review`, (route) => {
      const body = route.request().postDataJSON();
      return route.fulfill({
        json: {
          schemaVersion: 1,
          scope: {
            action: 'wallet.bank-receipt-topup-submission',
            profileId,
            resourceId: profileId,
          },
          data: {
            profileId,
            amountIrR: body.amount,
            paymentDate: body.paymentDate,
            payerReference: body.payerReference,
            ...(body.bankName ? { bankName: body.bankName } : {}),
            attachmentKey: body.attachmentKey,
            fileName: String(body.attachmentKey).split('/').at(-1),
            fileSizeBytes: null,
            customerNote: body.customerNote ?? null,
            stateAfterSubmission: 'Pending',
            creditRule: 'after_finance_confirmation',
          },
          hash: 'a'.repeat(64),
        },
      });
    });
  } else {
    await page.route(`**${endpoint}/review`, (route) => {
      const body = route.request().postDataJSON();
      return route.fulfill({
        json: {
          schemaVersion: 1,
          scope: {
            action: 'invoice.bank-receipt-submission',
            profileId: invoiceReviewProfile,
            resourceId: invoiceId,
          },
          data: {
            invoiceId,
            profileId: invoiceReviewProfile,
            invoiceState: invoice.state,
            invoiceTotalIrR: invoice.totalAmount,
            invoicePaidIrR: invoice.paidAmount,
            invoiceRemainingIrR: (
              BigInt(invoice.totalAmount) - BigInt(invoice.paidAmount)
            ).toString(),
            amountIrR: body.amount,
            paymentDate: body.paymentDate,
            payerReference: body.payerReference,
            bankName: body.bankName ?? null,
            attachmentKey: body.attachmentKey,
            fileName: String(body.attachmentKey).split('/').at(-1),
            fileSizeBytes: null,
            customerNote: body.customerNote ?? null,
            stateAfterSubmission: 'Submitted',
            settlementRule: 'after_finance_confirmation',
            excessRule: 'confirmed_excess_to_wallet',
          },
          hash: 'a'.repeat(64),
        },
      });
    });
  }
  await page.route(`**${endpoint}`, (route) => {
    const body = route.request().postDataJSON();
    const key = route.request().headers()['idempotency-key'];
    submissions.push({ body, key });
    const identity = kind === 'wallet' ? key! : body.attachmentKey;
    const existing = receipts.get(identity);
    if (existing && JSON.stringify(existing) !== JSON.stringify(body))
      return route.fulfill({ status: 409, json: {} });
    receipts.set(identity, body);
    if (interruptAcknowledgements && submissions.length === 1) return route.abort('failed');
    return route.fulfill({
      status: 201,
      json: {
        transactionId: '11111111-1111-7111-8111-111111111111',
        state: kind === 'wallet' ? 'Pending' : 'Submitted',
        amount: interruptAcknowledgements && submissions.length === 3 ? '1' : body.amount,
      },
    });
  });
  await page.goto(kind === 'wallet' ? '/wallet/top-up/bank-receipt' : `/invoices/${invoiceId}`);
  if (kind === 'invoice') {
    await expect(page.getByTestId('invoice-receipt-form')).toHaveCount(0);
    await page
      .getByRole('link', { name: t('invoices.details.receiptTitle', locale), exact: true })
      .click();
    await expect(page).toHaveURL(`/invoices/${invoiceId}/receipts/new`);
  }
  const prefix = `${kind}-receipt`;
  const form = page.getByTestId(`${prefix}-form`);
  await expect(form).toBeVisible();
  if (prefill) {
    await page
      .getByTestId(`${prefix}-amount`)
      .fill(locale === 'fa' ? '۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۱' : '10,000,000,000,000,001');
    await expect(page.getByTestId(`${prefix}-toman`)).toContainText(
      locale === 'fa' ? '۱٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰٫۱' : '1,000,000,000,000,000.1'
    );
    await selectCalendarDate(
      page,
      kind === 'wallet' ? 'receipt-date' : 'invoice-receipt-date',
      '2026-09-01',
      locale
    );
    await page.getByTestId(`${prefix}-payer-ref`).fill('  TRACK-123  ');
    const note = page.getByTestId(`${prefix}-note`);
    await expect(note).toBeHidden();
    await form.locator('details').filter({ has: note }).locator('summary').press('Enter');
    await note.fill('  Customer note  ');
    await page.getByTestId(`${prefix}-file`).setInputFiles(pdf);
  }
  return {
    form,
    prefix,
    uploads,
    submissions,
    receipts,
    invoice,
    endpoint,
    setInvoiceReviewProfile: (id: string) => {
      invoiceReviewProfile = id;
    },
  };
}

for (const [locale, kind] of [
  ['fa', 'wallet'],
  ['en', 'invoice'],
] as const) {
  test(`${kind} receipt keeps its draft when leaving is cancelled (${locale})`, async ({
    page,
  }) => {
    const { form, prefix, uploads, submissions } = await setup(page, locale, kind);
    const back = page.getByRole('link', {
      name:
        kind === 'wallet'
          ? t('wallet.page.backToWallet', locale)
          : invoiceReceiptPageMessages[locale].back,
      exact: true,
    });
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    const file = form.getByTestId(`${prefix}-file`);
    await back.click();
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(leave).toHaveCount(0);
    await expect(form.getByTestId(`${prefix}-amount`)).toHaveValue(amount);
    await expect(form.getByTestId(`${prefix}-payer-ref`)).toHaveValue('  TRACK-123  ');
    expect(await file.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe(pdf.name);
    expect(uploads).toHaveLength(0);
    if (kind === 'invoice') {
      await form.getByTestId(`${prefix}-submit`).click();
      await expect(page.getByRole('dialog')).toContainText('TRACK-123');
      await page.evaluate(() => history.back());
      await expect(leave).toBeVisible();
      await keep.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(form.getByTestId(`${prefix}-amount`)).toHaveValue(amount);
      expect(await file.evaluate((input: HTMLInputElement) => input.files?.[0]?.name)).toBe(
        pdf.name
      );
      expect(uploads).toHaveLength(1);
      await file.setInputFiles({ ...pdf, name: 'empty.pdf', buffer: Buffer.alloc(0) });
      await expect(form.getByRole('alert')).toContainText(
        receiptUploadMessages[locale].fileRejection.empty
      );
      await expect(file).toHaveValue(/receipt\.pdf$/);
      await form.getByTestId(`${prefix}-submit`).click();
      const review = page.getByRole('dialog');
      await expect(review).toContainText('TRACK-123');
      expect(uploads).toHaveLength(1);
      await review
        .getByRole('button', {
          name: t('invoices.details.receiptReviewCancel', locale),
          exact: true,
        })
        .click();
    }
    await back.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL(kind === 'wallet' ? /\/wallet$/ : `/invoices/${invoiceId}`);
    await expect(form).toHaveCount(0);
    expect(submissions).toHaveLength(0);
  });
}

async function confirmReceipt(page: Page, locale: 'en' | 'fa', payerReference = 'TRACK-123') {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(payerReference);
  await expect(dialog.locator('time[datetime="2026-09-01"]')).toHaveText(
    locale === 'fa' ? '۱۰ شهریور ۱۴۰۵' : 'Sep 1, 2026'
  );
  const submit = dialog.getByRole('button', {
    name: /تأیید و ثبت رسید|Confirm and submit receipt/,
  });
  await expect(submit).toBeDisabled();
  await approveRiskConfirmation(page, locale, 'financial');
  await expect(submit).toBeEnabled();
  await submit.click();
}

for (const kind of ['wallet', 'invoice'] as const) {
  for (const locale of ['en', 'fa'] as const) {
    test(`${kind} customer inspects and removes a receipt without losing payment details (${locale})`, async ({
      page,
    }, testInfo) => {
      const { form, prefix, uploads, submissions } = await setup(page, locale, kind);
      const copy = receiptUploadMessages[locale];
      const file = page.getByTestId(`${prefix}-file`);
      const previewPdf = pdfPreviewFixture();
      await file.setInputFiles({ ...pdf, buffer: previewPdf });
      const preview = form.getByRole('button', { name: copy.previewReceipt, exact: true });
      const close = form.getByRole('button', { name: copy.hideReceiptPreview, exact: true });
      const remove = form.getByRole('button', { name: copy.removeReceipt, exact: true });
      const image = form.locator('[data-slot="file-preview"] img');
      let pdfPreviews = 0;
      await page.route('**/api/upload/preview', (route) => {
        pdfPreviews += 1;
        expect(route.request().method()).toBe('POST');
        expect(route.request().headers()['content-type']).toBe('application/pdf');
        if (testInfo.project.name === 'chromium')
          expect(route.request().postDataBuffer()).toEqual(previewPdf);
        return route.fulfill({ contentType: 'image/png', body: pdfPreviewImage });
      });

      await expect(preview).toHaveAttribute('aria-expanded', 'false');
      expect(pdfPreviews).toBe(0);
      await preview.press('Enter');
      await expect(close).toHaveAttribute('aria-expanded', 'true');
      await expect(form.getByText(copy.previewFirstPage)).toBeVisible();
      await expect(image).toBeVisible();
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
      expect(pdfPreviews).toBe(1);
      await file.setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('notes'),
      });
      const rejected = form.getByRole('alert');
      await expect(rejected).toContainText(copy.fileRejection.type);
      await expect(rejected).toContainText(copy.fileKept);
      await expect(file).toHaveAccessibleDescription(new RegExp(copy.fileKept));
      await expect(file).toHaveValue(/receipt\.pdf$/);
      await expect(file).not.toHaveAttribute('aria-invalid', 'true');
      await expect(close).toHaveAttribute('aria-expanded', 'true');
      await expect(image).toBeVisible();
      expect(pdfPreviews).toBe(1);
      const amountField = page.getByTestId(`${prefix}-amount`);
      const attachmentBox = (await file.boundingBox())!;
      const amountBox = (await amountField.boundingBox())!;
      if (page.viewportSize()!.width > 1000) {
        expect(Math.abs(attachmentBox.y - amountBox.y)).toBeLessThan(25);
        expect(
          attachmentBox.x >= amountBox.x + amountBox.width ||
            amountBox.x >= attachmentBox.x + attachmentBox.width
        ).toBe(true);
      } else {
        expect(attachmentBox.y).toBeLessThan(amountBox.y);
      }
      await close.press('Enter');
      await expect(image).toHaveCount(0);

      const zone = file.locator('..');
      const transfer = await page.evaluateHandle(
        (bytes) => {
          const data = new DataTransfer();
          data.items.add(new File([new Uint8Array(bytes)], 'transfer.png', { type: 'image/png' }));
          data.items.add(new File(['%PDF Extra'], 'extra.pdf', { type: 'application/pdf' }));
          return data;
        },
        [...pdfPreviewImage]
      );
      try {
        await zone.dispatchEvent('dragover', { dataTransfer: transfer });
        await expect(zone).toHaveAttribute('data-dragging', 'true');
        await zone.dispatchEvent('drop', { dataTransfer: transfer });
        await expect(rejected).toContainText(copy.fileRejection.multiple);
        await expect(file).toHaveValue(/receipt\.pdf$/);
        await transfer.evaluate((data) => data.items.remove(1));
        await zone.dispatchEvent('drop', { dataTransfer: transfer });
        await expect(zone).not.toHaveAttribute('data-dragging');
        await expect(rejected).toHaveCount(0);
        await expect(file).toHaveValue(/transfer\.png$/);
      } finally {
        await transfer.dispose();
      }
      await expect(preview).toHaveAttribute('aria-expanded', 'false');
      await preview.click();
      await expect(image).toHaveAttribute('alt', /transfer\.png/);
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
      expect(pdfPreviews).toBe(1);
      await remove.press('Enter');
      await expect(file).toHaveValue('');
      await expect(file).toBeFocused();
      await expect(image).toHaveCount(0);
      await expect(preview).toHaveCount(0);
      await expect(page.getByTestId(`${prefix}-amount`)).toHaveValue(amount);
      await expect(page.getByTestId(`${prefix}-payer-ref`)).toHaveValue('  TRACK-123  ');
      await expect(page.getByTestId(`${prefix}-note`)).toHaveValue('  Customer note  ');
      expect(uploads).toEqual([]);
      expect(submissions).toEqual([]);
    });

    test(`${kind} receipt retains the file and amount when storage record acknowledgement stalls (${locale})`, async ({
      page,
    }) => {
      const { prefix, uploads, submissions, receipts } = await setup(page, locale, kind);
      const amountInput = page.getByTestId(`${prefix}-amount`);
      const originalAmount = await amountInput.inputValue();
      await amountInput.fill('12345');
      await amountInput.evaluate((element: HTMLInputElement) => element.setSelectionRange(2, 2));
      await page.keyboard.insertText('۹');
      await page.keyboard.insertText('٨');
      await expect(amountInput).toHaveValue('1298345');
      expect(
        await amountInput.evaluate((element: HTMLInputElement) => element.selectionStart)
      ).toBe(4);
      await amountInput.fill(originalAmount);
      const file = page.getByTestId(`${prefix}-file`);
      const submit = page.getByTestId(`${prefix}-submit`);
      let recordRequests = 0;
      await page.route('**/api/upload/*/record', (route) => {
        if (++recordRequests > 1) return route.fallback();
      });
      await page.clock.install();
      await submit.click();
      await expect.poll(() => recordRequests).toBe(1);
      await expect(submit).toBeDisabled();
      if (kind === 'invoice') {
        await page.getByRole('link', { name: invoiceReceiptPageMessages[locale].back }).click();
        await expect(page).toHaveURL(`/invoices/${invoiceId}/receipts/new`);
      }
      await page.clock.fastForward(15_001);
      const error =
        kind === 'invoice'
          ? 'invoices.details.receiptUploadError'
          : 'wallet.page.receiptUploadError';
      await expect(page.getByTestId(`${prefix}-error`)).toContainText(t(error, locale));
      await expect(submit).toBeEnabled();
      await expect(amountInput).toHaveValue(originalAmount);
      await expect(file).toHaveValue(/receipt\.pdf$/);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(uploads).toHaveLength(1);
      expect(submissions).toHaveLength(0);
      await submit.click();
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 460 });
      const review = page.getByRole('dialog');
      const footer = review.locator('[data-slot="dialog-footer"]');
      const body = review.locator('[data-slot="dialog-review-body"]');
      await expect(review.getByRole('heading').first()).toBeFocused();
      await expect(footer).toBeInViewport({ ratio: 0.98 });
      await expect(footer.getByRole('button').last()).toBeDisabled();
      await body.focus();
      await body.press('PageDown');
      await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      await expect(footer).toBeInViewport({ ratio: 0.98 });
      await expect(review.getByRole('heading').first()).toBeInViewport({ ratio: 0.98 });
      await page.setViewportSize(viewport);
      await confirmReceipt(page, locale);
      await expect(page.getByTestId(`${prefix}-success`)).toBeVisible();
      expect(recordRequests).toBe(2);
      expect(submissions).toHaveLength(1);
      expect(submissions[0]?.body.attachmentKey).toBe('receipts/upload-2.pdf');
      expect(receipts.size).toBe(1);
    });

    test(`${kind} receipt retries a lost acknowledgement without creating another upload or receipt (${locale})`, async ({
      page,
    }) => {
      const receiptAction =
        kind === 'wallet'
          ? (await productionManifest())['src/lib/bank-receipt-topup-action.ts']
          : null;
      if (kind === 'wallet') expect(receiptAction).toBeDefined();
      let actionLoads = 0;
      page.on('request', (request) => {
        if (receiptAction && new URL(request.url()).pathname === '/' + receiptAction.file)
          actionLoads++;
      });
      const { prefix, uploads, submissions, receipts } = await setup(page, locale, kind, true);
      if (kind === 'wallet')
        await page.getByTestId('wallet-receipt-bank-name').fill('  بانک ملی  ');
      expect(actionLoads).toBe(0);
      await page.getByTestId(`${prefix}-submit`).click();
      if (kind === 'wallet') {
        await expect(page.getByRole('dialog')).toContainText('بانک ملی');
        expect(actionLoads).toBe(1);
      }
      await confirmReceipt(page, locale);
      const unconfirmed = confirmationText('unconfirmed', locale);
      const errors = page.locator('[data-sonner-toast][data-type="error"]');
      const successes = page.locator('[data-sonner-toast][data-type="success"]');
      await expect(page.getByTestId(`${prefix}-error`)).toContainText(unconfirmed);
      await expect(errors).toContainText(unconfirmed);
      await expect(successes).toHaveCount(0);
      await expect(page.getByTestId(`${prefix}-success`)).toHaveCount(0);
      expect(submissions).toHaveLength(1);
      expect(submissions[0]!.body).toEqual({
        amount,
        paymentDate: '2026-09-01',
        payerReference: 'TRACK-123',
        customerNote: 'Customer note',
        attachmentKey: 'receipts/upload-1.pdf',
        expectedReviewHash: 'a'.repeat(64),
        ...(kind === 'wallet' ? { bankName: 'بانک ملی' } : {}),
      });
      await page.getByTestId(`${prefix}-submit`).click();
      await confirmReceipt(page, locale);
      await expect.poll(() => submissions.length).toBe(2);
      expect(submissions[1]).toEqual(submissions[0]);
      expect(uploads).toHaveLength(1);
      expect(receipts.size).toBe(1);
      if (kind === 'invoice')
        await expect(page.getByTestId('invoice-activity').locator('li')).toHaveCount(1);
      await expect(page.getByTestId(`${prefix}-success`)).toBeVisible();
      await expect(successes).toContainText(
        (await page.getByTestId(`${prefix}-success`).innerText()).trim()
      );
      await successes.getByRole('button', { name: feedbackText('close', locale) }).click();
      await expect(successes).toHaveCount(0);
      await expect(page.getByTestId(`${prefix}-file`)).toHaveValue('');
      if (kind === 'wallet')
        await expect(page.getByTestId('wallet-balance')).toContainText(/۱۰۰|100/);
      await page.getByTestId(`${prefix}-amount`).fill('250000');
      await page.getByTestId(`${prefix}-payer-ref`).fill('TRACK-456');
      await page.getByTestId(`${prefix}-file`).setInputFiles({ ...pdf, name: 'other.pdf' });
      await page.getByTestId(`${prefix}-submit`).click();
      await confirmReceipt(page, locale, 'TRACK-456');
      await expect.poll(() => submissions.length).toBe(3);
      await expect(page.getByTestId(`${prefix}-error`)).toContainText(unconfirmed);
      await expect(page.getByTestId(`${prefix}-success`)).toHaveCount(0);
      await expect(successes).toHaveCount(0);
      await page.getByTestId(`${prefix}-submit`).click();
      await confirmReceipt(page, locale, 'TRACK-456');
      await expect.poll(() => submissions.length).toBe(4);
      expect(submissions[3]).toEqual(submissions[2]);
      await expect(page.getByTestId(`${prefix}-success`)).toBeVisible();
      await expect(successes).toContainText(
        (await page.getByTestId(`${prefix}-success`).innerText()).trim()
      );
      expect(uploads).toHaveLength(2);
      expect(receipts.size).toBe(2);
      if (kind === 'invoice')
        await expect(page.getByTestId('invoice-activity').locator('li')).toHaveCount(2);
      if (kind === 'wallet') expect(submissions[2]!.key).not.toBe(submissions[0]!.key);
      const accessibility = await new AxeBuilder({ page })
        .include(`[data-testid="${prefix}-form"]`)
        .analyze();
      expect(accessibility.violations).toEqual([]);
    });

    test(`${kind} receipt rejects malformed amounts and files before uploading (${locale})`, async ({
      page,
    }) => {
      const { form, prefix, uploads, submissions } = await setup(page, locale, kind);
      const submit = form.getByTestId(`${prefix}-submit`);
      if (locale === 'fa') {
        const id = kind === 'wallet' ? 'receipt-date' : 'invoice-receipt-date';
        const date = form.locator(`#${id}`);
        const label = t(
          kind === 'wallet' ? 'wallet.page.receiptDateLabel' : 'invoices.details.receiptDateLabel',
          locale
        );
        const copy = settingsDateEntryText[locale];
        const action = (word: 'manual' | 'calendar' | 'clear') =>
          form.getByRole('button', { name: `${label} · ${copy[word]}`, exact: true });
        await action('manual').press('Enter');
        await expect(date).toBeFocused();
        await expect(date).toHaveValue('2026-09-01');
        await expect(date).toHaveAttribute('max', /^\d{4}-\d{2}-\d{2}$/);
        await expect(date).toHaveAttribute('aria-required', 'true');
        await date.fill('2999-01-01');
        await submit.click();
        await expect(date).toHaveAttribute('aria-invalid', 'true');
        await expect(date).toBeFocused();
        await expect(date).toHaveValue('2999-01-01');
        expect(uploads).toEqual([]);
        await date.fill('2026-09-01');
        await action('calendar').press('Enter');
        await expect(date).toBeFocused();
        await expect(date).toContainText('شهریور');
        await action('clear').press('Enter');
        await expect(date).toBeFocused();
        await expect(date).toHaveAttribute('aria-invalid', 'true');
        await action('manual').press('Enter');
        await expect(date).toHaveValue('');
        await date.fill('2026-09-01');
      }
      for (const value of ['-10', '1.5', '1e3', '1,23', '9223372036854775808']) {
        await page.getByTestId(`${prefix}-amount`).fill(value);
        await page.getByTestId(`${prefix}-submit`).click();
        await expect(page.getByTestId(`${prefix}-amount`)).toHaveAttribute('aria-invalid', 'true');
        expect(uploads).toHaveLength(0);
        expect(submissions).toHaveLength(0);
      }
      await page.getByTestId(`${prefix}-amount`).fill('250000');
      if (kind === 'wallet') {
        const bank = page.getByTestId('wallet-receipt-bank-name');
        await expect(bank).toHaveAttribute('maxlength', '128');
        await bank.fill('Bank\tName');
        await page.getByTestId(`${prefix}-submit`).click();
        await expect(bank).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByTestId(`${prefix}-form`).getByRole('alert')).toContainText(
          locale === 'fa' ? '۱۲۸' : '128'
        );
        expect(uploads).toHaveLength(0);
        await bank.fill('');
      }
      await page
        .getByTestId(`${prefix}-form`)
        .getByRole('button', { name: receiptUploadMessages[locale].removeReceipt, exact: true })
        .click();
      const file = page.getByTestId(`${prefix}-file`);
      await file.setInputFiles({ ...pdf, mimeType: 'text/plain' });
      await expect(file).toHaveAttribute('aria-invalid', 'true');
      await expect(file).toHaveValue('');
      await page.getByTestId(`${prefix}-submit`).click();
      await expect(file).toBeFocused();
      await expect(file).toBeEnabled();
      expect(uploads).toHaveLength(0);
      await file.setInputFiles(pdf);
      await expect(file).toHaveValue(/receipt\.pdf$/);
      await page.getByTestId(`${prefix}-submit`).click();
      if (kind === 'wallet') {
        const destination = page.getByRole('dialog');
        await expect(destination.getByText(walletNames[locale], { exact: true })).toBeVisible();
        await expect(destination.getByText(profileId, { exact: true })).toBeVisible();
        await expect(destination.getByText(otherWalletName, { exact: true })).toHaveCount(0);
      }
      await confirmReceipt(page, locale);
      await expect(page.getByTestId(`${prefix}-success`)).toBeVisible();
      expect(submissions).toHaveLength(1);
      expect(submissions[0]?.body.paymentDate).toBe('2026-09-01');
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`invoice receipt errors lead to the correct recovery action (${locale})`, async ({
    page,
  }) => {
    const { submissions, uploads } = await setup(page, locale, 'invoice', false, 'light', false);
    let status = 503;
    const reads: string[] = [];
    await page.route(`**/api/invoices/${invoiceId}`, (route) => {
      reads.push(route.request().method());
      return status === 200
        ? route.fallback()
        : route.fulfill({ status, json: { message: 'Private invoice detail' } });
    });
    const recovery = page.getByTestId('invoice-load-error');
    const retry = recovery.getByRole('button', {
      name: t('invoices.activity.retry', locale),
      exact: true,
    });
    const back = recovery.getByRole('link', {
      name: t('invoices.details.back', locale),
    });
    await page.reload();
    await expect(recovery.getByRole('alert')).toContainText(t('invoices.details.error', locale));
    await expect(back).toHaveAttribute('href', '/invoices');
    const beforeRetry = reads.length;
    status = 200;
    await retry.press('Enter');
    await expect(page.getByTestId('invoice-receipt-form')).toBeVisible();
    expect(reads.slice(beforeRetry)).toEqual(['GET']);
    await expect(recovery).toHaveCount(0);

    status = 403;
    await page.reload();
    await expect(recovery.getByRole('alert')).toContainText(t('invoices.details.notFound', locale));
    await expect(retry).toHaveCount(0);
    await expect(page.getByTestId('invoice-receipt-form')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText('Private invoice detail');
    await expect(back).toHaveAttribute('href', '/invoices');
    expect(
      (await new AxeBuilder({ page }).include('[data-testid="invoice-load-error"]').analyze())
        .violations
    ).toEqual([]);
    await back.click();
    await expect(page).toHaveURL('/invoices');
    expect(reads.every((method) => method === 'GET')).toBe(true);
    expect(submissions).toEqual([]);
    expect(uploads).toEqual([]);
  });

  test(`invoice receipt route opens directly and rechecks eligibility (${locale})`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'));
    const { invoice, submissions, uploads } = await setup(
      page,
      locale,
      'invoice',
      false,
      'light',
      false
    );
    invoice.state = 'PartiallyFunded';
    invoice.paidAmount = '20';
    await page.reload();
    await expect(page.getByTestId('invoice-receipt-form')).toBeVisible();
    await expect(page.locator('#invoice-payment-summary')).toHaveCount(0);
    const transferAmount = page.getByTestId('invoice-receipt-amount');
    const copy = invoiceReceiptAllocationMessages[locale];
    const allocation = page.getByRole('region', { name: copy.title, exact: true });
    await expect(allocation).toHaveCount(0);
    const fullBalance = page.getByRole('button', {
      name: receiptUploadMessages[locale].useInvoiceBalance,
      exact: true,
    });
    await expect(transferAmount).toHaveValue('');
    await expect(fullBalance).toHaveAccessibleDescription(
      receiptUploadMessages[locale].invoiceBalanceHelp
    );
    await fullBalance.press('Enter');
    await expect(transferAmount).toBeFocused();
    await expect(transferAmount).toHaveValue('9999999999999981');
    await expect(fullBalance).toBeDisabled();
    await expect(
      allocation.getByText(copy.remaining, { exact: true }).locator('..').getByRole('definition')
    ).toHaveText(formatCurrencyIrr(0, locale));
    await expect(allocation.getByText(copy.wallet, { exact: true })).toHaveCount(0);
    await transferAmount.fill(locale === 'fa' ? '۱۲٬۳۴۵' : '12,345');
    await expect(transferAmount).toHaveValue('12345');
    await expect(fullBalance).toBeEnabled();
    await expect(
      allocation.getByText(copy.remaining, { exact: true }).locator('..').getByRole('definition')
    ).toHaveText(formatCurrencyIrr(9999999999987636n, locale));
    await transferAmount.fill(amount);
    await expect(
      allocation.getByText(copy.wallet, { exact: true }).locator('..').getByRole('definition')
    ).toHaveText(formatCurrencyIrr(20, locale));
    expect(uploads).toEqual([]);
    expect(submissions).toEqual([]);
    const date = page.locator('#invoice-receipt-date');
    await expect(date).toHaveAttribute('aria-required', 'true');
    if (locale === 'fa') {
      await date.press('ArrowDown');
      const calendar = page.getByRole('dialog', {
        name: t('invoices.details.receiptDateLabel', locale),
      });
      const tomorrow = new Intl.DateTimeFormat('fa-IR', { timeZone: 'UTC' }).format(
        new Date('2026-11-26T12:00:00Z')
      );
      await expect(calendar.locator(`button[data-day="${tomorrow}"]`)).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(date).toBeFocused();
    } else {
      await expect(date).toHaveAttribute('max', '2026-11-25');
    }
    const paid = { ...invoice, state: 'Paid', paidAmount: invoice.totalAmount };
    await page.route(`**/api/invoices/${invoiceId}`, (route) =>
      route.fulfill({
        json: {
          invoice: paid,
          chain: [paid],
          viewedInvoiceId: invoiceId,
          originalInvoiceId: invoiceId,
          payments: [],
          refunds: [],
          bankReceipts: [],
        },
      })
    );
    await page.reload();
    await expect(page.getByText(invoiceReceiptPageMessages[locale].unavailable)).toBeVisible();
    await expect(page.getByTestId('invoice-receipt-form')).toHaveCount(0);
    await page.getByRole('link', { name: invoiceReceiptPageMessages[locale].back }).click();
    await expect(page).toHaveURL(`/invoices/${invoiceId}`);
    await expect(page.getByTestId(`invoice-card-${invoiceId}`)).toBeVisible();
    await expect(
      page.getByRole('link', { name: t('invoices.details.receiptTitle', locale) })
    ).toHaveCount(0);
    expect(submissions).toEqual([]);
  });

  test(`saved invoice receipt retries only its history read (${locale})`, async ({ page }) => {
    const { submissions } = await setup(page, locale, 'invoice');
    let detailReads = 0;
    let finishRetry!: () => void;
    const retryResponse = new Promise<void>((resolve) => {
      finishRetry = resolve;
    });
    await page.route(`**/api/invoices/${invoiceId}`, async (route) => {
      if (++detailReads === 1) return route.fulfill({ status: 503, json: {} });
      await retryResponse;
      return route.fallback();
    });
    await page.getByTestId('invoice-receipt-submit').click();
    await confirmReceipt(page, locale);
    const success = page.getByTestId('invoice-receipt-success');
    const failure = page
      .getByRole('alert')
      .filter({ hasText: t('invoices.activity.refreshFailed', locale) });
    await expect(success).toBeVisible();
    await expect(failure).toBeVisible();
    expect(detailReads).toBe(1);

    const retry = page
      .locator('section[aria-labelledby="invoice-receipt-heading"]')
      .getByRole('button', { name: t('invoices.activity.retry', locale), exact: true });
    const loading = page
      .getByRole('status')
      .filter({ hasText: t('invoices.receipts.loading', locale) });
    await retry.click();
    await expect(retry).toBeDisabled();
    await expect(loading).toBeVisible();
    await expect(failure).toHaveCount(0);
    await expect(success).toBeVisible();
    await expect(page.getByTestId('invoice-activity')).toBeVisible();
    expect(detailReads).toBe(2);
    finishRetry();
    await expect(loading).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    await expect(page.getByTestId('invoice-activity')).toContainText('TRACK-123');
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.body.expectedReviewHash).toBe('a'.repeat(64));
  });

  test(`invoice receipt retries a held review and rejects a foreign profile snapshot (${locale})`, async ({
    page,
  }, info) => {
    const { endpoint, invoice, uploads, submissions, setInvoiceReviewProfile } = await setup(
      page,
      locale,
      'invoice'
    );
    // Use native dates for calendar selection before controlling the request deadline.
    await page.clock.install();
    const reviews: unknown[] = [];
    await page.route(`**${endpoint}/review`, (route) => {
      reviews.push(route.request().postDataJSON());
      if (reviews.length > 1) return route.fallback();
    });
    const submit = page.getByTestId('invoice-receipt-submit');
    const error = page.getByTestId('invoice-receipt-error');
    const file = page.getByTestId('invoice-receipt-file');
    const dialog = page.getByRole('dialog');
    await submit.click();
    await expect.poll(() => reviews.length).toBe(1);
    await expect(submit).toBeDisabled();
    await expect(dialog).toHaveCount(0);
    expect(submissions).toEqual([]);
    await page.clock.fastForward(15_200);
    await expect(error).toContainText(t('invoices.details.receiptReviewFailed', locale));
    await expect(submit).toBeEnabled();
    await expect(file).not.toHaveValue('');
    await expect(page.getByTestId('invoice-receipt-amount')).toHaveValue(amount);
    expect(reviews).toHaveLength(1);
    await error.screenshot({ path: info.outputPath('invoice-receipt-review-retry.png') });

    setInvoiceReviewProfile('33333333-3333-4333-8333-333333333333');
    await submit.click();
    await expect(error).toContainText(t('invoices.details.receiptConflict', locale));
    await expect(dialog).toHaveCount(0);
    expect(submissions).toEqual([]);

    setInvoiceReviewProfile(profileId);
    invoice.state = 'PartiallyFunded';
    invoice.paidAmount = '20000';
    await submit.click();
    await expect(dialog).toBeVisible();
    const copy = invoiceReceiptAllocationMessages[locale];
    const reviewAllocation = dialog.getByRole('region', { name: copy.title, exact: true });
    await expect(
      reviewAllocation.getByText(copy.wallet, { exact: true }).locator('..').getByRole('definition')
    ).toHaveText(formatCurrencyIrr(20000, locale));
    expect(reviews).toEqual([reviews[0], reviews[0], reviews[0]]);
    expect(uploads).toHaveLength(1);
    expect(submissions).toEqual([]);
    await confirmReceipt(page, locale);
    await expect(page.getByTestId('invoice-receipt-success')).toBeVisible();
    expect(submissions).toHaveLength(1);
    expect(submissions[0]!.body.expectedReviewHash).toBe('a'.repeat(64));
    expect(submissions[0]!.body.amount).toBe(amount);
  });

  test(`invoice activity remains readable and accessible on mobile (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { invoice } = await setup(page, locale, 'invoice');
    await page.route(`**/api/invoices/${invoiceId}`, (route) =>
      route.fulfill({
        json: {
          invoice,
          chain: [invoice],
          viewedInvoiceId: invoiceId,
          originalInvoiceId: invoiceId,
          payments: [
            {
              id: 'payment',
              amount,
              source: 'wallet',
              state: 'Completed',
              createdAt: '2026-09-01T12:00:00Z',
            },
          ],
          bankReceipts: [
            {
              id: 'receipt',
              amount,
              state: 'Rejected',
              paymentDate: '2026-09-01',
              payerReference: 'TRACK-123',
              customerNote: 'Customer note',
              rejectionReason: 'Please upload a clearer receipt.',
              confirmedAt: null,
              createdAt: '2026-09-01T12:00:00Z',
            },
          ],
          refunds: [
            {
              id: 'refund',
              amount: '250000',
              state: 'Processing',
              destination: 'external_bank',
              createdAt: '2026-09-01T12:00:00Z',
              updatedAt: '2026-09-02T12:00:00Z',
            },
          ],
        },
      })
    );
    await page.goto(`/invoices/${invoiceId}`);
    const activity = page.getByTestId('invoice-activity');
    await expect(activity.locator('li')).toHaveCount(3);
    await expect(activity).toContainText(/۱۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۰٬۰۰۱|10,000,000,000,000,001/);
    await expect(activity).toContainText('Please upload a clearer receipt.');
    await expect(activity.locator('time[datetime="2026-09-01"]')).toHaveText(
      locale === 'fa' ? '۱۰ شهریور ۱۴۰۵' : 'Sep 1, 2026'
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).include('[data-testid="invoice-activity"]').analyze())
        .violations
    ).toEqual([]);
    await activity.screenshot({ path: `/tmp/barghsa-invoice-activity-${locale}.png` });
  });
}

for (const locale of ['en', 'fa'] as const)
  for (const theme of ['light', 'dark'] as const) {
    for (const kind of ['wallet', 'invoice'] as const)
      test(`${kind} inline receipt feedback retains exact money and file through recovery (${locale}, ${theme})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const { form, prefix, uploads, submissions, endpoint } = await setup(
          page,
          locale,
          kind,
          false,
          theme
        );
        if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/);
        else await expect(page.locator('html')).not.toHaveClass(/dark/);
        const payer = page.getByTestId(`${prefix}-payer-ref`),
          bank = page.getByTestId(`${prefix}-bank-name`),
          note = page.getByTestId(`${prefix}-note`),
          submit = page.getByTestId(`${prefix}-submit`);
        const noteToggle = form.locator('details').filter({ has: note }).locator('summary');
        const bankReceiptPrefix = kind === 'wallet' ? 'wallet.page' : 'invoices.details';
        const date = form.getByLabel(
          t(
            kind === 'wallet'
              ? 'wallet.page.receiptDateLabel'
              : 'invoices.details.receiptDateLabel',
            locale
          ),
          { exact: true }
        );
        for (const field of [
          date,
          payer,
          page.getByTestId(`${prefix}-amount`),
          page.getByTestId(`${prefix}-file`),
        ])
          await expect(field).toHaveAttribute('aria-required', 'true');
        for (const field of [bank, page.getByTestId(`${prefix}-note`)])
          await expect(field).not.toHaveAttribute('aria-required', 'true');
        await expect(note).toHaveAccessibleDescription(
          `${t('invoices.details.receiptNoteHint', locale)} ${receiptUploadMessages[locale].noteExample}`
        );
        await expect(note.locator('..').locator('bdi')).toHaveText(
          `${formatNumber('Customer note'.length, locale)} / ${formatNumber(2000, locale)}`
        );
        const longNote = `${'x'.repeat(1999)} bank reference`;
        await note.fill('');
        await note.focus();
        await page.keyboard.insertText(longNote);
        await expect(note).toHaveValue(longNote);
        await expect(note).toHaveAttribute('aria-invalid', 'true');
        await expect(note).toHaveAccessibleDescription(
          `${t('invoices.details.receiptNoteHint', locale)} ${receiptUploadMessages[locale].noteExample} ${receiptUploadMessages[locale].noteTooLong}`
        );
        await submit.click();
        await expect(note).toBeFocused();
        await expect(note).toHaveValue(longNote);
        expect(uploads).toHaveLength(0);
        expect(submissions).toHaveLength(0);
        await note.fill('  Customer note  ');
        await payer.fill('');
        await bank.focus();
        await expect(payer).toHaveAttribute('aria-invalid', 'true');
        await submit.click();
        await expect(payer).toBeFocused();
        expect(uploads).toHaveLength(0);
        expect(submissions).toHaveLength(0);
        await payer.fill('TRACK-123');
        await expect(payer).not.toHaveAttribute('aria-invalid', 'true');
        let reviews = 0;
        await page.route(`**${endpoint}/review`, (route) => {
          reviews++;
          return reviews === 2
            ? route.fulfill({
                status: 400,
                json: {
                  error: {
                    code: 'VALIDATION:INPUT:INVALID',
                    fields: ['attachmentKey'],
                    message: 'private server copy',
                  },
                },
              })
            : route.fallback();
        });
        let confirmations = 0;
        await page.route(`**${endpoint}`, (route) => {
          confirmations++;
          return confirmations <= 2
            ? route.fulfill({
                status: 400,
                json: {
                  error: {
                    code: 'VALIDATION:INPUT:INVALID',
                    fields: [confirmations === 1 ? 'payerReference' : 'customerNote'],
                    message: 'private server copy',
                  },
                },
              })
            : route.fallback();
        });
        await submit.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toHaveCSS('opacity', '1');
        await expect(
          dialog.getByRole('heading', {
            name: t(`${bankReceiptPrefix}.receiptReviewTitle`, locale),
          })
        ).toBeFocused();
        const summary =
          kind === 'invoice'
            ? dialog.getByRole('region', {
                name: t('invoices.details.receiptReviewSummary', locale),
                exact: true,
              })
            : dialog;
        const receiptAmount = summary.locator('dt').first();
        await expect(receiptAmount).toHaveText(
          t(`${bankReceiptPrefix}.receiptAmountLabel`, locale)
        );
        await expect(receiptAmount).toBeInViewport();
        const moreDetails = dialog.locator('summary').filter({
          hasText: receiptReviewDetails[locale],
        });
        const initialNote = dialog.getByText('Customer note', { exact: true });
        await expect(initialNote).toBeHidden();
        await moreDetails.press('Enter');
        await expect(initialNote).toBeVisible();
        await expect(dialog.getByRole('checkbox')).toBeInViewport({ ratio: 0.99 });
        await moreDetails.press('Enter');
        await expect(initialNote).toBeHidden();
        expect(
          (await new AxeBuilder({ page }).include('[role=dialog]').analyze()).violations
        ).toEqual([]);
        await confirmReceipt(page, locale);
        await expect(dialog).toHaveCount(0);
        await expect(payer).toBeFocused();
        await expect(payer).toHaveAttribute('aria-invalid', 'true');
        await expect(page.getByTestId(`${prefix}-amount`)).toHaveValue(amount);
        await expect(page.getByTestId(`${prefix}-note`)).toHaveValue('  Customer note  ');
        await expect(page.getByTestId(`${prefix}-file`)).not.toHaveValue('');
        await expect(form).not.toContainText('private server copy');
        expect(
          (await new AxeBuilder({ page }).include(`[data-testid="${prefix}-form"]`).analyze())
            .violations
        ).toEqual([]);
        if (locale === 'fa' && theme === 'dark')
          await form.screenshot({
            path: `/tmp/barghsa-${prefix}-validation-${test.info().project.name}.png`,
          });
        await payer.fill('TRACK-456');
        await submit.click();
        const file = page.getByTestId(`${prefix}-file`);
        await expect(file).toHaveAttribute('aria-invalid', 'true');
        await expect(file).toBeFocused();
        expect(uploads).toHaveLength(1);
        await expect(file).not.toHaveValue('');
        await noteToggle.press('Enter');
        await expect(note).toBeHidden();
        await submit.click();
        await confirmReceipt(page, locale, 'TRACK-456');
        await expect(note).toBeFocused();
        await expect(note).toHaveAttribute('aria-invalid', 'true');
        await expect(note).toHaveValue('  Customer note  ');
        const correctedNote = 'Transfer at the branch.\nThe building manager sent it.';
        await note.fill(correctedNote);
        await submit.click();
        await moreDetails.press('Enter');
        const reviewedNote = dialog.locator('dd span[dir=auto]');
        await expect(reviewedNote).toHaveCSS('white-space', 'pre-wrap');
        expect(await reviewedNote.textContent()).toBe(correctedNote);
        await confirmReceipt(page, locale, 'TRACK-456');
        await expect(page.getByTestId(`${prefix}-success`)).toBeVisible();
        expect(uploads).toHaveLength(2);
        expect(submissions).toHaveLength(1);
        expect(submissions[0]!.body.amount).toBe(amount);
        expect(submissions[0]!.body.customerNote).toBe(correctedNote);
        expect(submissions[0]!.body.attachmentKey).toBe('receipts/upload-2.pdf');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
      });

    test(`online wallet validation corrects a stale limit and retries without duplicate writes (${locale}, ${theme})`, async ({
      page,
    }) => {
      await setup(page, locale, 'wallet', false, theme, false);
      await page.route(`**/api/wallet/${profileId}`, (route) =>
        route.fulfill({
          json: { balance: '100', currency: 'IRR', onlineTopUpLimit: 1000, configVersion: 1 },
        })
      );
      let reviews = 0;
      await page.route(`**/api/wallet/${profileId}/top-ups/review`, (route) => {
        reviews++;
        const body = route.request().postDataJSON();
        if (reviews === 1)
          return route.fulfill({
            status: 400,
            json: {
              error: {
                code: 'VALIDATION:INPUT:INVALID',
                message: 'Amount exceeds limit',
                onlineTopUpLimit: 500,
                configVersion: 2,
              },
            },
          });
        return route.fulfill({
          json: {
            schemaVersion: 1,
            scope: { action: 'wallet.online-topup-initiation', profileId, resourceId: profileId },
            data: {
              profileId,
              amountIrR: String(body.amount),
              onlineTopUpLimitIrR: '500',
              configVersion: 2,
              paymentSource: 'external_gateway',
              stateAfterInitiation: 'Pending',
              creditRule: 'after_verified_gateway_payment',
            },
            hash: 'a'.repeat(64),
          },
        });
      });
      const writes: unknown[] = [];
      await page.route(`**/api/wallet/${profileId}/top-ups`, (route) => {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ status: 502, json: {} });
      });
      await page.goto('/wallet/top-up/online');
      await expect(page.getByTestId('wallet-funding-context')).toContainText(walletNames[locale]);
      const input = page.getByTestId('wallet-amount'),
        submit = page.getByTestId('wallet-submit');
      await input.fill('1e3');
      await submit.focus();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await submit.click();
      await expect(input).toBeFocused();
      expect(reviews).toBe(0);
      expect(writes).toHaveLength(0);
      await input.fill('700');
      await input.evaluate((element: HTMLInputElement) => element.setSelectionRange(1, 2));
      await page.keyboard.insertText('۵');
      await expect(input).toHaveValue('750');
      expect(await input.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(2);
      await submit.click();
      await expect(input).toBeFocused();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#top-up-amount-hint')).toContainText(/۵۰۰|500/);
      await expect(input).toHaveValue('750');
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      await input.fill('250');
      await submit.click();
      const dialog = page.getByRole('dialog');
      const details = dialog.locator('summary').filter({
        hasText: workspaceCopy('wallet.page.reviewDetails', locale),
      });
      const reviewedProfileId = dialog.getByText(profileId, { exact: true });
      await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused();
      await expect(dialog.getByText(walletNames[locale], { exact: true })).toBeInViewport();
      await expect(reviewedProfileId).toBeHidden();
      await details.press('Enter');
      await expect(reviewedProfileId).toBeVisible();
      await expect(details.locator('..')).toContainText(formatCurrencyIrr('500', locale));
      await expect(dialog.getByRole('checkbox')).toBeInViewport({ ratio: 0.99 });
      await details.press('Enter');
      await expect(reviewedProfileId).toBeHidden();
      await expect(dialog.getByText(otherWalletName, { exact: true })).toHaveCount(0);
      await expect(dialog).toHaveCSS('opacity', '1');
      const confirm = dialog.getByRole('button', {
        name: /تأیید و رفتن به درگاه|Confirm and open gateway/,
      });
      await expect(confirm).toBeDisabled();
      expect(writes).toHaveLength(0);
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId('wallet-error')).toBeVisible();
      await expect(input).toHaveValue('250');
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(confirm).toBeDisabled();
      expect(writes).toHaveLength(1);
      await approveRiskConfirmation(page, locale, 'financial');
      await confirm.click();
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[1]).toEqual(writes[0]);
    });
  }

for (const locale of ['en', 'fa'] as const)
  test(`wallet loads validation assets only on interaction (${locale})`, async ({ page }) => {
    const manifest = (await productionManifest()) as Record<string, { file: string }>;
    const asset = manifest['src/lib/customer-finance-form-schemas.ts']!.file;
    const topUpAsset = manifest['src/lib/wallet-top-up-form-schema.ts']!.file;
    const paymentReturnAsset = manifest['src/components/OnlinePaymentReturnPanel.tsx']!.file;
    const requests: string[] = [];
    const paymentReturnRequests: string[] = [];
    const topUpRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/' + asset)) requests.push(request.url());
      if (new URL(request.url()).pathname.endsWith('/' + topUpAsset))
        topUpRequests.push(request.url());
      if (new URL(request.url()).pathname.endsWith('/' + paymentReturnAsset))
        paymentReturnRequests.push(request.url());
    });
    await setup(page, locale, 'wallet', false, 'light', false);
    expect(requests).toHaveLength(0);
    expect(paymentReturnRequests).toHaveLength(0);
    expect(topUpRequests).toHaveLength(0);
    const payer = page.getByTestId('wallet-receipt-payer-ref');
    await payer.focus();
    await page.getByTestId('wallet-receipt-bank-name').focus();
    await expect(payer).toHaveAttribute('aria-invalid', 'true');
    expect(requests).toHaveLength(1);
    await page.getByTestId('wallet-receipt-amount').fill('250');
    await expect(page.getByTestId('wallet-receipt-form')).not.toContainText('private server copy');
    expect(paymentReturnRequests).toHaveLength(0);
    expect(topUpRequests).toHaveLength(0);
  });
