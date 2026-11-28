import {
  verifyHistoryFilterReset,
  verifyHistoryFilterChips,
  openHistoryFilters,
  closeHistoryFilters,
  applyHistoryFilters,
} from './history-filter-reset';
import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import type { Route } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import { contractText } from '@barghsa/i18n/contracts';
import { dateRangePreset } from '@barghsa/ui';

const first = '40000000-0000-4000-8000-000000000001';
const older = '40000000-0000-4000-8000-000000000002';
const filtered = '40000000-0000-4000-8000-000000000003';
const searched = '40000000-0000-4000-8000-000000000004';
const invoice = '40000000-0000-4000-8000-000000000005';

for (const locale of ['en', 'fa'] as const) {
  test(`customer contract filters compose and reset pagination (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'contract-customer',
          isStaff: false,
          operatingContext: 'customer',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          activeProfileId: first,
          profiles: [
            {
              id: first,
              profileType: 'INDIVIDUAL',
              firstName: 'Test',
              lastName: 'Customer',
              status: 'ACTIVE',
            },
          ],
        },
      })
    );
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'Asia/Tehran' } })
    );
    const body = (id: string, nextBefore: string | null = null) => ({
      contracts: [
        {
          id,
          serviceType: 'electricity',
          state: 'Active',
          versionId: first,
          versionNumber: 1,
          publishedAt: '2026-09-30T09:00:00Z',
          initialInvoiceId: invoice,
          initialInvoiceAmount: '9007199254740993',
          initialInvoiceState: 'Paid',
          orderId: first,
        },
      ],
      nextBefore,
    });
    const queries: URLSearchParams[] = [];
    const version = {
      id: first,
      contractId: searched,
      versionNumber: 1,
      changeDescription: 'Published terms',
      createdAt: '2026-09-30T09:00:00Z',
      content: { summary: 'Effective electricity terms' },
    };
    await page.route(`**/api/contracts/${searched}`, (route) =>
      route.fulfill({
        json: {
          ...body(searched).contracts[0],
          profileId: first,
          serviceStartsAt: '2026-10-01T00:00:00Z',
          version,
        },
      })
    );
    await page.route(`**/api/contracts/${searched}/versions`, (route) =>
      route.fulfill({ json: { versions: [version], nextBefore: null } })
    );
    await page.route(`**/api/contracts/${searched}/activation?*`, (route) =>
      route.fulfill({
        json: {
          contractId: searched,
          versionId: first,
          checks: [],
          isCurrent: true,
          ready: true,
          evaluatedAt: version.createdAt,
        },
      })
    );
    await page.route(`**/api/contracts/${searched}/signature?*`, (route) =>
      route.fulfill({
        json: {
          contractId: searched,
          versionId: first,
          state: 'Active',
          isCurrent: true,
          request: null,
          signature: null,
          canRequest: false,
          canRecord: false,
        },
      })
    );
    let held: Route | undefined;
    let holdInitial = true;
    const initialRequests: Route[] = [];
    let hold = true;
    let fail = false;
    let malformed = false;
    let result: 'rows' | 'denied' | 'empty' = 'rows';
    await page.route(/\/api\/contracts(?:\?|$)/, (route) => {
      const params = new URL(route.request().url()).searchParams;
      queries.push(params);
      if (holdInitial) {
        initialRequests.push(route);
        return;
      }
      if (result === 'denied') return route.fulfill({ status: 403, json: {} });
      if (result === 'empty') return route.fulfill({ json: { contracts: [], nextBefore: null } });
      if (fail) return route.fulfill({ status: 503, json: {} });
      if (malformed)
        return route.fulfill({
          json: {
            contracts: [{ ...body(searched).contracts[0], initialInvoiceAmount: '1.50' }],
            nextBefore: null,
          },
        });
      if (params.get('serviceType') === 'solar' && hold) {
        held = route;
        return;
      }
      return route.fulfill({
        json: params.has('q')
          ? body(searched)
          : params.has('serviceType') ||
              params.has('statuses') ||
              params.has('from') ||
              params.has('sort')
            ? body(filtered)
            : params.has('before')
              ? body(older)
              : body(first, first),
      });
    });
    const copy = (key: string) => t(`contractHistory.${key}`, locale);
    const reference = (id: string) =>
      page
        .getByRole('main')
        .locator('li')
        .filter({ has: page.locator('bdi').getByText(id, { exact: true }) });
    await page.goto('/contracts?state=Active');
    await expect.poll(() => initialRequests.length).toBeGreaterThan(0);
    await expect(page.getByRole('main').getByText(contractText('loading', locale))).toBeVisible();
    await expect(page.getByText(contractText('empty', locale), { exact: true })).toHaveCount(0);
    holdInitial = false;
    await Promise.allSettled(
      initialRequests.map((route) => route.fulfill({ json: body(first, first) }))
    );
    await expect(reference(first)).toBeVisible();
    await page.getByRole('button', { name: contractText('next', locale), exact: true }).click();
    await expect(reference(older)).toBeVisible();
    await expect(reference(first)).toBeVisible();
    const initialUrl = page.url();
    const requestCount = queries.length;
    await openHistoryFilters(page, locale);
    const service = page.getByRole('combobox', {
      name: contractText('serviceType', locale),
      exact: true,
    });
    await service.click();
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(4);
    await service.fill('no-such-service');
    await expect(page.getByText(copy('noOptions'), { exact: true })).toBeVisible();
    await service.fill(contractText('solar', locale));
    await page.getByRole('option', { name: contractText('solar', locale), exact: true }).click();
    await page
      .locator('summary')
      .filter({ hasText: copy('state') })
      .click();
    await page.getByRole('checkbox', { name: contractText('Active', locale), exact: true }).click();
    await page
      .locator('summary')
      .filter({ hasText: copy('published') })
      .click();
    await page
      .getByRole('combobox', { name: t('historyDates.preset', locale), exact: true })
      .selectOption('today');
    const range = dateRangePreset(
      'today',
      locale,
      'Asia/Tehran',
      new Date(await page.evaluate(() => Date.now()))
    );
    const sort = page.getByRole('combobox', { name: t('historySearch.sort', locale), exact: true });
    await sort.selectOption('published_at:asc');
    const search = page.getByRole('searchbox', {
      name: t('historySearch.label', locale),
      exact: true,
    });
    await search.fill(searched);
    expect(queries.length).toBe(requestCount);
    await expect(page).toHaveURL(initialUrl);
    await applyHistoryFilters(page, locale);
    await expect.poll(() => !!held).toBe(true);
    expect(queries.slice(requestCount).map((query) => query.toString())).toHaveLength(1);
    expect(queries.at(-1)?.has('before')).toBe(false);
    expect(queries.at(-1)?.get('state')).toBe('Active');
    expect(queries.at(-1)?.get('q')).toBe(searched);
    expect(queries.at(-1)?.get('serviceType')).toBe('solar');
    expect(queries.at(-1)?.get('statuses')).toBe('Active');
    expect(queries.at(-1)?.get('from')).toBe(range.from);
    hold = false;
    await held!.fulfill({ json: body(searched) });
    await expect(reference(searched)).toBeVisible();
    await expect(reference(searched).locator(`a[href="/invoices/${invoice}"]`)).toBeVisible();
    await expect(
      reference(searched).locator(`a[href="/electricity/orders/${first}"]`)
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(initialUrl);
    await expect(reference(first)).toBeVisible();
    await page.goForward();
    await expect(reference(searched)).toBeVisible();
    await page.reload();
    await expect(reference(searched)).toBeVisible();
    const filteredUrl = new URL(page.url());
    const queueReads = queries.length;
    await reference(searched).locator(`a[href^="/contracts/${searched}"]`).click();
    const recordTitle = contractText('recordTitle', locale).replace(
      '{service}',
      contractText('electricity', locale)
    );
    await expect(page.getByRole('heading', { name: recordTitle, level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/contracts/${searched}`);
    expect(new URL(page.url()).searchParams.get('q')).toBe(searched);
    expect(queries.length).toBe(queueReads);
    await expect(page.locator('time[datetime="2026-10-01T00:00:00Z"]')).toBeVisible();
    await expect(page.getByText('Effective electricity terms', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: contractText('backToContracts', locale) }).click();
    await expect(reference(searched)).toBeVisible();
    expect(new URL(page.url()).searchParams.toString()).toBe(filteredUrl.searchParams.toString());
    await openHistoryFilters(page, locale);
    await expect(service).toHaveValue(contractText('solar', locale));
    expect(
      (await new AxeBuilder({ page }).include('[data-slot="sheet-content"]').analyze()).violations
    ).toEqual([]);
    await expect(sort).toHaveValue('published_at:asc');
    await closeHistoryFilters(page, locale);
    await verifyHistoryFilterChips(
      page,
      locale,
      queries,
      copy('published'),
      contractText('serviceType', locale)
    );
    await verifyHistoryFilterReset(page, locale, queries, 4);
    await service.fill(contractText('all', locale));
    await page.getByRole('option', { name: contractText('all', locale), exact: true }).click();
    await applyHistoryFilters(page, locale);
    await expect(page).not.toHaveURL(/serviceType=/);
    expect(queries.at(-1)?.get('q')).toBe(searched);
    fail = true;
    await openHistoryFilters(page, locale);
    await search.fill('retry');
    await applyHistoryFilters(page, locale);
    await expect(page.getByText(contractText('error', locale), { exact: true })).toBeVisible();
    fail = false;
    await page
      .getByRole('main')
      .getByRole('button', { name: contractText('refresh', locale), exact: true })
      .click();
    await expect(reference(searched)).toBeVisible();
    malformed = true;
    const main = page.getByRole('main');
    await main.getByRole('button', { name: contractText('refresh', locale), exact: true }).click();
    await expect(
      main.getByRole('alert').filter({ hasText: contractText('error', locale) })
    ).toBeVisible();
    await expect(reference(searched)).toBeVisible();
    const malformedQuery = queries.at(-1)!.toString();
    malformed = false;
    await main
      .getByRole('button', { name: workspaceText('historyPagination.retry', locale), exact: true })
      .click();
    await expect(
      main.getByRole('alert').filter({ hasText: contractText('error', locale) })
    ).toHaveCount(0);
    expect(queries.at(-1)!.toString()).toBe(malformedQuery);
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ status: 503, json: {} })
    );
    await page.reload();
    await expect(reference(searched)).toBeVisible();
    await openHistoryFilters(page, locale);
    await page
      .locator('summary')
      .filter({ hasText: copy('published') })
      .click();
    await expect(
      page.getByRole('combobox', { name: t('historyDates.preset', locale), exact: true })
    ).toBeDisabled();
    await closeHistoryFilters(page, locale);
    const refresh = main.getByRole('button', {
      name: contractText('refresh', locale),
      exact: true,
    });
    result = 'denied';
    await refresh.click();
    await expect(
      main.getByRole('alert').filter({ hasText: contractText('denied', locale) })
    ).toBeVisible();
    await expect(reference(searched)).toHaveCount(0);
    await expect(main.getByText(contractText('empty', locale), { exact: true })).toHaveCount(0);
    const deniedQuery = queries.at(-1)!;
    expect(deniedQuery.get('q')).toBe('retry');
    result = 'empty';
    const retryStart = queries.length;
    await refresh.focus();
    await page.keyboard.press('Enter');
    const results = main.locator('[data-slot="list-content"]');
    const empty = results.locator('[data-slot="queue-empty-state"]');
    await expect(
      empty.getByText(
        workspaceText('listStatus.none', locale).replace('{status}', contractText('Active', locale))
      )
    ).toBeVisible();
    await expect(
      main.getByRole('alert').filter({ hasText: contractText('denied', locale) })
    ).toHaveCount(0);
    const alternativeQuery = new URLSearchParams(deniedQuery);
    alternativeQuery.delete('state');
    alternativeQuery.delete('statuses');
    await expect
      .poll(() => queries.slice(retryStart).map((query) => query.toString()))
      .toEqual([deniedQuery.toString(), alternativeQuery.toString()]);
    const clear = main.getByRole('button', {
      name: t('historyFilters.clearAll', locale),
      exact: true,
    });
    result = 'rows';
    await clear.focus();
    await page.keyboard.press('Enter');
    await expect(reference(filtered)).toBeVisible();
    await expect(clear).toHaveCount(0);
    await expect(
      main.getByRole('button', { name: t('historyFilters.label', locale), exact: true })
    ).toBeFocused();
    expect(queries.at(-1)?.get('state')).toBe('Active');
    expect(queries.at(-1)?.has('q')).toBe(false);
    expect(queries.at(-1)?.get('sort')).toBe('published_at:asc');
    const views = main.getByRole('navigation', {
      name: contractText('title', locale),
      exact: true,
    });
    await expect(views.locator('[aria-current="page"]')).toHaveText(contractText('Active', locale));
    await views.getByRole('link', { name: contractText('needsAction', locale) }).click();
    await expect
      .poll(() => queries.at(-1)?.get('statuses'))
      .toBe('AwaitingCustomerAcceptance,AwaitingSignature');
    await expect(views.locator('[aria-current="page"]')).toHaveText(
      contractText('needsAction', locale)
    );
  });
}
