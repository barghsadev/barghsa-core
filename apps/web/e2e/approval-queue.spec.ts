import { test, expect, type Page } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { scanCriticalDialog } from './critical-accessibility';
import { t } from '@barghsa/i18n/app';
import { t as approvalText } from '@barghsa/i18n/admin-ui';
import { contractText } from '@barghsa/i18n/contracts';
import { t as workspaceText } from '@barghsa/i18n/workspace';
const id = '11111111-1111-4111-8111-111111111111';
const request = {
  id,
  actionType: 'bank_payment_confirmation',
  amountIrR: '10000000000000001',
  initiatorId: 'initiator',
  initiatorUsername: 'finance@example.test',
  reason: 'Bank evidence reviewed',
  status: 'pending',
  reviewerId: null,
  reviewerUsername: null,
  reviewReason: null,
  details: { entityType: 'wallet_bank_receipt' },
};
async function shell(page: Page, locale = 'en') {
  await page.addInitScript((value) => {
    localStorage.setItem('barghsa.locale', value);
  }, locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({ json: { isStaff: true, operatingContext: 'staff', canSwitchContext: true } })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Finance',
        slogan: '',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode: false,
      },
    })
  );
  await page.route('**/api/admin/config/dual-approval-threshold', (route) =>
    route.fulfill({ json: { thresholdIrR: 100000 } })
  );
}
async function openRequest(page: Page, locale: 'fa' | 'en') {
  await page
    .getByRole('link', {
      name: `${approvalText('admin.approvals.openRequest', locale)} · ${id}`,
      exact: true,
    })
    .click();
  await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${id}$`));
}
for (const locale of ['fa', 'en'] as const) {
  test(`empty approval queue shows which other status has requests (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const reads: URLSearchParams[] = [];
    await page.route(/\/api\/admin\/approval-requests\?/, (route) => {
      const query = new URL(route.request().url()).searchParams;
      reads.push(query);
      const status = query.get('status');
      return route.fulfill({ json: status === 'approved' ? [{ ...request, status }] : [] });
    });
    await page.goto('/admin/approval-requests');
    const result = page.locator('[data-slot=queue-empty-state]');
    const viewStatus = (status: 'approved' | 'rejected') =>
      workspaceText('listStatus.view', locale).replace(
        '{status}',
        approvalText(`admin.approvals.${status}`, locale)
      );
    const approved = result.getByRole('button', { name: viewStatus('approved'), exact: true });
    await expect(approved).toBeVisible();
    await expect(
      result.getByRole('button', { name: viewStatus('rejected'), exact: true })
    ).toHaveCount(0);
    const checkedStatuses = new Set(
      reads.filter((query) => query.get('limit') === '1').map((query) => query.get('status'))
    );
    expect(checkedStatuses).toEqual(new Set(['approved', 'rejected']));
    await approved.click();
    await expect(page).toHaveURL((url) => url.searchParams.get('status') === 'approved');
    await expect(
      page.getByRole('link', {
        name: `${approvalText('admin.approvals.openRequest', locale)} · ${id}`,
        exact: true,
      })
    ).toBeVisible();
    await expect(result).toHaveCount(0);
  });

  test(
    `staff approval review dialog is accessible (${locale})`,
    { tag: '@a11y-critical' },
    async ({ page }, info) => {
      await shell(page, locale);
      const amount = '250000';
      const receiptId = '22222222-2222-4222-8222-222222222222';
      const record = { ...request, amountIrR: amount, details: { ...request.details, receiptId } };
      await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
        route.fulfill({ json: [record] })
      );
      await page.route(`**/api/admin/approval-requests/${id}`, (route) =>
        route.fulfill({ json: record })
      );
      const writes: string[] = [];
      await page.route(`**/api/admin/approval-requests/${id}/approve`, (route) => {
        writes.push(route.request().method());
        return route.fulfill({ status: 409, json: {} });
      });
      await page.goto('/admin/approval-requests');
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
      await openRequest(page, locale);
      const title = approvalText('admin.approvals.approve', locale);
      const trigger = page.getByRole('button', { name: title, exact: true });
      await trigger.press('Enter');
      const dialog = page.getByRole('dialog', { name: title, exact: true });
      await expect(dialog.getByText(receiptId, { exact: true })).toBeInViewport();
      const details = dialog.locator('details');
      await expect(details.getByText(id, { exact: true })).toBeHidden();
      await details.locator('summary').press('Enter');
      await expect(details.getByText(id, { exact: true })).toBeVisible();
      await expect(dialog.getByRole('checkbox')).toBeInViewport();
      await expect(dialog).toContainText(new Intl.NumberFormat(locale).format(BigInt(amount)));
      await expect(
        dialog.getByRole('button', { name: t('team.confirm', locale), exact: true })
      ).toBeDisabled();
      await scanCriticalDialog(page);
      if (locale === 'fa' && info.project.name === 'chromium')
        await dialog.screenshot({ path: info.outputPath('staff-approval-review-fa.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(writes).toEqual([]);
    }
  );

  test(`approval retains exact amount and request across step-up (${locale})`, async ({ page }) => {
    await shell(page, locale);
    let verified = false,
      resolved = false;
    const actions: string[] = [];
    await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
      route.fulfill({ json: resolved ? [] : [request] })
    );
    await page.route(`**/api/admin/approval-requests/${id}`, (route) =>
      route.fulfill({ json: resolved ? { ...request, status: 'approved' } : request })
    );
    await page.route(`**/api/admin/approval-requests/${id}/approve`, (route) => {
      actions.push(route.request().url());
      if (!verified) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
      resolved = true;
      return route.fulfill({ json: { ...request, status: 'approved' } });
    });
    await page.route('**/api/auth/step-up', (route) => {
      verified = true;
      return route.fulfill({ json: { verified: true } });
    });
    await page.goto('/admin/approval-requests');
    await openRequest(page, locale);
    await expect(
      page.locator('dd').filter({
        hasText: new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(
          10000000000000001n
        ),
      })
    ).toHaveCount(1);
    await page
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Approve', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(id);
    await approveRiskConfirmation(page, locale, 'financial');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await dialog
      .getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Test-password-123!');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(actions).toHaveLength(2);
    expect(actions[0]).toBe(actions[1]);
    await expect(
      page
        .locator('main[data-area=admin]')
        .getByRole('status')
        .filter({
          hasText:
            locale === 'fa' ? 'باید در روند مربوط به خود تکمیل شود' : 'must still be completed',
        })
    ).toContainText(
      locale === 'fa' ? 'باید در روند مربوط به خود تکمیل شود' : 'must still be completed'
    );
  });
}
test('rejection requires a reason and conflict never reports success', async ({ page }) => {
  await shell(page);
  await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
    route.fulfill({ json: [request] })
  );
  await page.route(`**/api/admin/approval-requests/${id}`, (route) =>
    route.fulfill({ json: request })
  );
  await page.route(`**/api/admin/approval-requests/${id}/reject`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ reason: 'Evidence does not match' });
    return route.fulfill({ status: 409, json: {} });
  });
  await page.goto('/admin/approval-requests');
  await openRequest(page, 'en');
  await page.getByRole('link', { name: 'Reject', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/approval-requests/${id}/reject$`));
  await page.getByRole('button', { name: 'Review rejection', exact: true }).click();
  await expect(page.getByLabel('Reason for rejection')).toBeFocused();
  await expect(page.getByLabel('Reason for rejection')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Reason for rejection').fill('  Evidence does not match  ');
  await page.getByRole('button', { name: 'Review rejection', exact: true }).click();
  await approveRiskConfirmation(page, 'en', 'both');
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('already reviewed');
  await expect(page.getByText('Decision saved.', { exact: false })).toHaveCount(0);
});
test('pagination and history expose no decision controls', async ({ page }) => {
  await shell(page);
  await page.route(/\/api\/admin\/approval-requests\?/, (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get('status');
    if (status === 'approved')
      return route.fulfill({
        json: [
          { ...request, status, reviewerId: 'reviewer', reviewerUsername: 'reviewer@example.test' },
        ],
      });
    return route.fulfill({
      json:
        url.searchParams.get('offset') === '0'
          ? Array.from({ length: 26 }, (_, n) => ({
              ...request,
              id: `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`,
            }))
          : [],
    });
  });
  await page.goto('/admin/approval-requests');
  await expect(page.getByRole('link', { name: /^Open request/ })).toHaveCount(25);
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('No requests in this queue.')).toBeVisible();
  await page.getByLabel('Status', { exact: true }).selectOption('approved');
  await expect(page.getByText('reviewer@example.test')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Previous', exact: true })).toHaveCount(0);
});
test('a refund approval link loads its exact request beyond the queue page', async ({ page }) => {
  await shell(page);
  const requests: string[] = [];
  const invoiceId = '22222222-2222-4222-8222-222222222222';
  await page.route(/\/api\/admin\/approval-requests\?/, (route) => {
    requests.push('queue');
    return route.fulfill({ json: [] });
  });
  await page.route(`**/api/admin/approval-requests/${id}`, (route) => {
    requests.push('detail');
    return route.fulfill({
      json: {
        ...request,
        actionType: 'refund',
        details: { entityType: 'refund', invoiceId, destination: 'external_bank' },
      },
    });
  });
  await page.goto(`/admin/approval-requests?requestId=${id}`);
  await expect(page.getByText('Selected request')).toBeVisible();
  await expect(page.getByText(id, { exact: true })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible();
  await expect(page.getByText('External bank refunds')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Continue refund in invoice workspace' })
  ).toHaveAttribute('href', `/admin/invoices/${invoiceId}/refunds/bank`);
  await expect(page.getByLabel('Status', { exact: true })).toHaveCount(0);
  expect(requests).not.toContain('queue');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('region', { name: 'Refund' })).toContainText(invoiceId);
  await expect(
    dialog
      .getByRole('region', { name: 'Refund' })
      .getByText(contractText('cancellation.external_bank', 'en'), { exact: true })
  ).toBeInViewport();
  await expect(dialog.getByRole('region', { name: 'Refund' })).toContainText(
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency: 'IRR',
      currencyDisplay: 'code',
      maximumFractionDigits: 0,
    }).format(BigInt(request.amountIrR))
  );
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Continue refund in invoice workspace' }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/invoices/${invoiceId}/refunds/bank$`));
  await expect(page.getByRole('region', { name: 'External bank refunds' })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Back to approval queue' }).click();
  await expect(
    page.getByText(
      workspaceText('listStatus.none', 'en').replace(
        '{status}',
        approvalText('admin.approvals.pending', 'en')
      )
    )
  ).toBeVisible();
  expect(requests).toContain('queue');
});
test('wallet refund approval confirms its destination in Persian', async ({ page }) => {
  await shell(page, 'fa');
  await page.route(`**/api/admin/approval-requests/${id}`, (route) =>
    route.fulfill({
      json: {
        ...request,
        actionType: 'refund',
        details: { entityType: 'refund', destination: 'wallet' },
      },
    })
  );
  await page.goto(`/admin/approval-requests?requestId=${id}`);
  await page.getByRole('button', { name: 'تأیید', exact: true }).click();
  const summary = page.getByRole('dialog').getByRole('region', { name: 'بازپرداخت' });
  await expect(summary).toContainText('مقصد بازپرداخت');
  await expect(
    summary.getByText(contractText('cancellation.wallet', 'fa'), { exact: true })
  ).toBeInViewport();
});
test('an approval link normalizes a valid request ID before loading it', async ({ page }) => {
  await shell(page);
  const linkedId = 'abcdefab-cdef-4abc-8abc-abcdefabcdef';
  await page.route(`**/api/admin/approval-requests/${linkedId}`, (route) =>
    route.fulfill({ json: { ...request, id: linkedId } })
  );
  await page.goto(`/admin/approval-requests?requestId=%20${linkedId.toUpperCase()}%20`);
  await expect(page.getByText('Selected request')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible();
});
test('an obsolete pending response cannot replace selected history', async ({ page }) => {
  await shell(page);
  let release!: () => void;
  let started!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const arrived = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(/\/api\/admin\/approval-requests\?/, async (route) => {
    if (new URL(route.request().url()).searchParams.get('status') === 'pending') {
      started();
      await pending;
      await route.fulfill({ json: [request] });
    } else await route.fulfill({ json: [] });
  });
  await page.goto('/admin/approval-requests');
  await arrived;
  await page.getByLabel('Status', { exact: true }).selectOption('rejected');
  await expect(
    page.getByText(
      workspaceText('listStatus.none', 'en').replace(
        '{status}',
        approvalText('admin.approvals.rejected', 'en')
      )
    )
  ).toBeVisible();
  release();
  await expect(
    page.locator('[data-slot=queue-empty-state]').getByRole('button', {
      name: workspaceText('listStatus.view', 'en').replace(
        '{status}',
        approvalText('admin.approvals.pending', 'en')
      ),
      exact: true,
    })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve', exact: true })).toHaveCount(0);
});

for (const locale of ['fa', 'en'] as const)
  test(`invoice adjustment approval shows exact signed credit and source (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const invoiceId = '22222222-2222-4222-8222-222222222222';
    const adjustment = {
      ...request,
      actionType: 'manual_adjustment',
      details: {
        invoiceId,
        adjustmentAmount: '-10000000000000001',
        invoiceAdjustment: { originalInvoiceId: invoiceId },
      },
    };
    await page.route(/\/api\/admin\/approval-requests\?/, (route) =>
      route.fulfill({ json: [adjustment] })
    );
    await page.route(`**/api/admin/approval-requests/${id}`, (route) =>
      route.fulfill({ json: adjustment })
    );
    await page.route(`**/api/admin/approval-requests/${id}/approve`, (route) =>
      route.fulfill({
        json: {
          ...adjustment,
          status: 'approved',
          details: { ...adjustment.details, adjustmentInvoiceId: id },
        },
      })
    );
    await page.goto('/admin/approval-requests');
    await openRequest(page, locale);
    const signed = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'IRR',
      currencyDisplay: locale === 'fa' ? 'symbol' : 'code',
      maximumFractionDigits: 0,
    }).format(-10000000000000001n);
    await expect(page.locator('dd').filter({ hasText: signed })).toHaveCount(1);
    await expect(page.locator('dd').filter({ hasText: invoiceId })).toHaveCount(1);
    await page
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Approve', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(signed);
    await expect(dialog).toContainText(
      locale === 'fa' ? 'فاکتور اصلاحی صادر می‌شود' : 'issues the invoice adjustment'
    );
    await approveRiskConfirmation(page, locale, 'financial');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(
      page
        .locator('main[data-area=admin]')
        .getByRole('status')
        .filter({
          hasText:
            locale === 'fa' ? 'اصلاح تأییدشده صادر می‌شود' : 'Approved adjustments are issued',
        })
    ).toContainText(
      locale === 'fa' ? 'اصلاح تأییدشده صادر می‌شود' : 'Approved adjustments are issued'
    );
  });
