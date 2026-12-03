import { t } from '@barghsa/i18n/admin-ui';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import { approveRiskConfirmation } from './confirmation-fixture';
import { crmShell } from './crm-shell-fixture';
import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import type { Route } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 } });
const row = {
  id: '10000000-0000-4000-8000-000000000001',
  outboxId: '20000000-0000-4000-8000-000000000001',
  jobId: '30000000-0000-4000-8000-000000000001',
  eventKey: 'invoice.created',
  channel: 'email',
  severity: 'error',
  status: 'open',
  cause: 'Provider unavailable',
  attempts: 5,
  maxAttempts: 5,
  createdAt: '2026-09-01T01:00:00Z',
  recipientKey: 'ab...yz',
  data: { token: '***' },
  resolvedById: null,
  resolvedAt: null,
  errorCategory: 'transient',
};

for (const locale of ['en', 'fa'] as const) {
  const fa = locale === 'fa';
  test(`delivery history is scoped, paginated, accessible and recovers (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    await page.route('**/api/admin/notifications/templates**', (route) =>
      route.fulfill({ json: [] })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: { canView: true, canRetry: false } })
    );
    await page.route(`**/api/admin/failed-notifications/${row.id}`, (route) =>
      route.fulfill({ json: row })
    );
    let initialQueue: Route | undefined;
    await page.route('**/api/admin/failed-notifications?*', (route) => {
      if (!initialQueue) {
        initialQueue = route;
        return;
      }
      return route.fulfill({ json: [row] });
    });
    const entries = Array.from({ length: 26 }, (_, index) => ({
      id: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      notificationId: row.outboxId,
      channel: 'email',
      status: index === 0 ? 'delivered' : 'failed',
      attemptNumber: 26 - index,
      providerRef: index === 0 ? 'receipt-26' : null,
      latencyMs: 125,
      errorCategory: index === 0 ? null : 'transient',
      errorDetail: index === 0 ? null : '<img src=x onerror=alert(1)> token=***',
      createdAt: row.createdAt,
    }));
    let mode: 'unavailable' | 'wrong-record' | 'valid' | 'empty' | 'denied' = 'unavailable';
    let initialHistory: Route | undefined;
    const queries: URLSearchParams[] = [];
    await page.route('**/api/admin/notifications/delivery-logs?*', (route) => {
      const query = new URL(route.request().url()).searchParams;
      queries.push(query);
      if (!initialHistory) {
        initialHistory = route;
        return;
      }
      if (mode === 'unavailable') return route.fulfill({ status: 503, json: {} });
      if (mode === 'denied') return route.fulfill({ status: 403, json: {} });
      return route.fulfill({
        json:
          mode === 'wrong-record'
            ? [{ ...entries[0], notificationId: row.jobId }]
            : mode === 'empty'
              ? []
              : query.get('offset') === '25'
                ? [entries[25]]
                : entries,
      });
    });
    await page.goto('/admin/failed-notifications');
    await expect(
      page.getByRole('status').filter({
        hasText: fa ? 'در حال بارگذاری اعلان‌های ناموفق…' : 'Loading failed notifications…',
      })
    ).toBeVisible();
    await expect.poll(() => !!initialQueue).toBe(true);
    await initialQueue!.fulfill({ json: [row] });
    const recordPath = `/admin/failed-notifications/${row.id}`;
    await page.getByRole('link', { name: row.eventKey, exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === recordPath);
    const historyName = t('admin.notifications.history.title', locale);
    const history = page.getByRole('link', {
      name: historyName,
      exact: true,
    });
    await history.click();
    await expect(page).toHaveURL((url) => url.pathname === recordPath + '/history');
    const historyView = page.getByRole('region', { name: historyName });
    const error = historyView.getByRole('alert');
    await expect(historyView.getByRole('status')).toHaveText(
      fa ? 'در حال بارگذاری تاریخچه ارسال…' : 'Loading delivery history…'
    );
    await expect.poll(() => !!initialHistory).toBe(true);
    await initialHistory!.fulfill({ status: 503, json: {} });
    await expect(error).toBeVisible();
    mode = 'wrong-record';
    await error.getByRole('button').click();
    await expect(error).toBeVisible();
    await expect(
      historyView.locator('table:visible tbody tr, [data-slot=card-list-view]:visible > li')
    ).toHaveCount(0);
    mode = 'valid';
    await error.getByRole('button').click();
    await expect(
      historyView.locator('table:visible tbody tr, [data-slot=card-list-view]:visible > li')
    ).toHaveCount(25);
    await expect(historyView).toContainText('receipt-26');
    await expect(historyView).toContainText('<img src=x onerror=alert(1)> token=***');
    await expect(historyView.locator('img')).toHaveCount(0);
    expect(
      await new AxeBuilder({ page })
        .include('main[data-area=admin]')
        .analyze()
        .then((result) => result.violations)
    ).toEqual([]);
    expect(
      await historyView.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)
    ).toBe(true);
    await historyView.getByRole('button', { name: fa ? 'بعدی' : 'Next', exact: true }).click();
    await expect(
      historyView.locator('table:visible tbody tr, [data-slot=card-list-view]:visible > li')
    ).toHaveCount(1);
    expect(queries.at(-1)?.get('offset')).toBe('25');
    await historyView.getByRole('button', { name: fa ? 'قبلی' : 'Previous', exact: true }).click();
    await expect(
      historyView.locator('table:visible tbody tr, [data-slot=card-list-view]:visible > li')
    ).toHaveCount(25);
    for (const query of queries) {
      expect(query.get('notificationId')).toBe(row.outboxId);
      expect(query.get('channel')).toBe('email');
      expect(query.get('limit')).toBe('26');
    }
    const returnToRecord = page.getByRole('link', {
      name: t('admin.notifications.deadLetter.recordTitle', locale),
      exact: true,
    });
    await returnToRecord.click();
    await expect(page).toHaveURL((url) => url.pathname === recordPath);
    await expect(history).toBeVisible();
    mode = 'empty';
    await history.click();
    await expect(historyView).toContainText(
      fa ? 'هیچ تلاش ارسالی ثبت نشده است.' : 'No delivery attempts have been recorded.'
    );
    await returnToRecord.click();
    await expect(historyView).toHaveCount(0);
    mode = 'denied';
    await history.click();
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: t('admin.notifications.deadLetter.accessDenied', locale) })
    ).toBeVisible();
    await expect(historyView).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(row.eventKey);
  });
  test(`failed notification reads reject malformed authority and rows (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    let access: unknown = { canView: 'false', canRetry: 'false' };
    let data: unknown = [row];
    let reads = 0;
    await page.route('**/api/admin/failed-notifications/access', (route) =>
      route.fulfill({ json: access })
    );
    await page.route('**/api/admin/failed-notifications?*', (route) => {
      reads++;
      return route.fulfill({ json: data });
    });
    await page.goto('/admin/failed-notifications');
    const reload = page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true });
    const error = page.getByRole('alert').filter({
      hasText: fa ? 'خطا در بارگذاری صف پیام‌های ناموفق' : 'Failed to load dead-letter queue',
    });
    await expect(error).toBeVisible();
    expect(reads).toBe(0);
    access = { canView: true, canRetry: true };
    for (const malformed of [
      [null],
      [{ ...row, id: '../other' }],
      [{ ...row, channel: ['email'] }],
      [{ ...row, attempts: '5' }],
      [{ ...row, createdAt: 'bad date' }],
      [{ ...row, data: [] }],
      [row, row],
    ]) {
      data = malformed;
      await reload.click();
      await expect(reload).toBeEnabled();
      await expect(error).toBeVisible();
      await expect(
        page.locator(
          'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2, h3)'
        )
      ).toHaveCount(0);
    }
    data = [row];
    await reload.click();
    await expect(
      page.locator(
        'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2, h3)'
      )
    ).toHaveCount(1);
    await expect(error).toHaveCount(0);
  });

  for (const kind of ['retry', 'resolve', 'dismiss'] as const) {
    test(`failed notification ${kind} requires exact acknowledgment (${locale})`, async ({
      page,
    }) => {
      await crmShell(page, locale);
      if (kind === 'retry') await page.clock.install();
      await page.route('**/api/admin/failed-notifications/access', (route) =>
        route.fulfill({ json: { canView: true, canRetry: true } })
      );
      let saved = false;
      const status = { retry: 'retried', resolve: 'resolved', dismiss: 'dismissed' }[kind];
      const acknowledged = {
        ...row,
        status,
        resolvedById: 'staff',
        resolvedAt: '2026-09-09T01:00:00Z',
      };
      await page.route('**/api/admin/failed-notifications?*', (route) =>
        route.fulfill({ json: saved ? [] : [row] })
      );
      await page.route(`**/api/admin/failed-notifications/${row.id}`, (route) =>
        route.fulfill({ json: row })
      );
      const stalled = Symbol('stalled acknowledgement');
      const responses = [
        ...(kind === 'retry' ? [stalled] : []),
        null,
        { ...acknowledged, id: row.outboxId },
        { ...acknowledged, jobId: row.outboxId },
        { ...acknowledged, status: 'open' },
        acknowledged,
      ];
      let calls = 0;
      await page.route(`**/api/admin/failed-notifications/${row.id}/${kind}`, (route) => {
        expect(route.request().method()).toBe('POST');
        const response = responses[calls++];
        saved = calls === responses.length;
        if (response === stalled) return;
        return route.fulfill({ json: response });
      });
      await page.goto('/admin/failed-notifications');
      const label = fa
        ? { retry: 'تلاش مجدد', resolve: 'حل‌شده', dismiss: 'بستن' }[kind]
        : { retry: 'Retry', resolve: 'Resolve', dismiss: 'Dismiss' }[kind];
      await page.getByRole('button', { name: `${label} ${row.eventKey}`, exact: true }).click();
      const dialog = page.getByRole('dialog');
      const confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
      const selection = dialog.getByRole('list', {
        name: tWorkspace('admin.operationalReview.selected', locale),
      });
      const failure = selection.locator('details');
      await expect(
        failure.getByText(tWorkspace('admin.operationalReview.category.transient', locale), {
          exact: true,
        })
      ).toBeVisible();
      await expect(failure.locator('summary')).toContainText(row.cause);
      await failure.locator('summary').press('Enter');
      await expect(failure.locator('p')).toHaveText(row.cause);
      expect(calls).toBe(0);
      await failure.locator('summary').press('Enter');
      async function submitDecision() {
        if (kind === 'dismiss') {
          await expect(confirm).toBeDisabled();
          await approveRiskConfirmation(page, locale, 'destructive');
        }
        await confirm.click();
      }
      for (let index = 0; index < responses.length - 1; index++) {
        await submitDecision();
        if (responses[index] === stalled) {
          await expect.poll(() => calls).toBe(index + 1);
          await page.clock.fastForward(15_001);
        }
        await expect(dialog).toContainText(t('admin.operationalReview.title', locale));
        await expect(confirm).toHaveCount(0);
        await expect(
          page.locator(
            'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2, h3)'
          )
        ).toHaveCount(1);
        expect(calls).toBe(index + 1);
        await dialog
          .getByRole('button', { name: t('admin.operationalReview.reviewed', locale), exact: true })
          .click();
        await expect(dialog).toHaveCount(0);
        const decision = page.getByRole('button', {
          name: `${label} ${row.eventKey}`,
          exact: true,
        });
        await expect(decision).toBeEnabled();
        await decision.click();
      }
      await submitDecision();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.locator(
          'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2, h3)'
        )
      ).toHaveCount(0);
      expect(calls).toBe(responses.length);
    });
  }
}
