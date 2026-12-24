import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page, Route } from '@playwright/test';
import { test, expect } from './coverage-fixture';
import {
  setupTicketForms,
  initialTicket,
  ticketId,
  otherTicketId,
  profileId,
  otherProfileId,
  customerActor,
} from './ticket-forms-fixture';
import {
  actualLifecyclePreview,
  actualClosurePreview,
  actualStepUp,
  lifecycleInstant,
  lifecycleJobId as jobId,
} from '../src/components/profile-lifecycle-test-fixture';
import { t } from '@barghsa/i18n/app';
import { lifecycleFormText } from '@barghsa/i18n/profile-lifecycle-forms';
import { confirmationText } from '@barghsa/i18n/confirmation';
const rawPassword = [' Raw synthetic ', '12A '].join('');
const warning = (page: Page) => page.locator('[data-sonner-toast][data-type=warning]');
const success = (page: Page) => page.locator('[data-sonner-toast][data-type=success]');
async function capture(page: Page, owner: Locator, path: string) {
  await owner.scrollIntoViewIfNeeded();
  const box = await owner.boundingBox();
  expect(box).not.toBeNull();
  await page.screenshot({
    path,
    clip: {
      x: Math.max(0, box!.x),
      y: Math.max(0, box!.y),
      width: Math.min(box!.width, page.viewportSize()!.width - Math.max(0, box!.x)),
      height: Math.min(box!.height, page.viewportSize()!.height - Math.max(0, box!.y)),
    },
  });
}
async function quality(page: Page, slot: string) {
  expect(
    (
      await new AxeBuilder({ page })
        .include(`[data-slot=${slot}]`)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
for (const locale of ['en', 'fa'] as const) {
  test(`staff can leave an untouched or filled closure review without submitting (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const { state } = await setupTicketForms(page, locale, true);
    const ticket = `/admin/tickets/${ticketId}`;
    const search = '?status=active';
    await page.goto(`${ticket}/closure${search}`);
    const panel = page.locator('[data-slot=profile-closure-review]');
    const back = panel.getByRole('link', {
      name: lifecycleFormText('backToTicket', locale),
      exact: true,
    });
    const password = panel.locator('input[type=password]');
    const consent = panel.getByRole('checkbox');
    await expect(back).toHaveAttribute('href', ticket + search);
    await back.click();
    await expect(page).toHaveURL(ticket + search);
    await expect(panel).toHaveCount(0);

    await page.goBack();
    await consent.check();
    await password.fill(rawPassword);
    await back.click();
    await expect(page).toHaveURL(ticket + search);
    await expect(panel).toHaveCount(0);
    await page.goBack();
    await expect(consent).not.toBeChecked();
    await expect(password).toHaveValue('');
    expect(state.stepUpWrites).toBe(0);
    expect(state.closureWrites).toBe(0);
  });

  test(`lifecycle ${locale}: complete blockers and original customer request retry`, async ({
    page,
  }, info) => {
    await setupTicketForms(page, locale, false);
    const name = locale === 'fa' ? 'شرکت سپهر' : 'Sepehr Energy';
    await page.route('**/api/profiles', (route) =>
      route.fulfill({
        json: {
          hasDefault: true,
          activeProfileId: profileId,
          profiles: [
            {
              id: profileId,
              profileType: 'LEGAL',
              status: 'ACTIVE',
              title: name,
              firstName: null,
              lastName: null,
              nationalId: null,
              isDefault: true,
            },
            {
              id: otherProfileId,
              profileType: 'LEGAL',
              status: 'ACTIVE',
              title: 'Other workspace',
              firstName: null,
              lastName: null,
              nationalId: null,
              isDefault: false,
            },
          ],
        },
      })
    );
    const value = { ...actualLifecyclePreview(), profileId },
      writes: Record<string, unknown>[] = [];
    let previews = 0;
    let retry: Route | undefined;
    await page.route('**/api/tickets/lifecycle-preview', (r) => {
      if (++previews === 1) return;
      if (previews === 2) {
        retry = r;
        return;
      }
      return r.fulfill({ json: value });
    });
    await page.route('**/api/tickets/lifecycle-requests', async (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      writes.push(body);
      if (writes.length === 1) return r.fulfill({ status: 201, json: { ticketId } });
      value.requests = [
        {
          ticketId,
          type: 'closure',
          status: 'open',
          createdAt: lifecycleInstant,
          exportJobId: null,
          exportExpiresAt: null,
        },
      ];
      return r.fulfill({
        status: 201,
        json: { ticketId, profileId, type: 'closure', created: false },
      });
    });
    await page.clock.install();
    await page.goto('/settings/privacy/requests');
    const owner = page.locator('[data-slot=profile-lifecycle]');
    await expect.poll(() => previews).toBe(1);
    await page.clock.fastForward(15_001);
    await expect(owner.getByRole('alert')).toContainText(t('settings.privacy.error', locale));
    expect(writes).toHaveLength(0);
    await owner
      .getByRole('button', { name: lifecycleFormText('refresh', locale), exact: true })
      .click();
    await expect.poll(() => !!retry).toBe(true);
    await expect(owner.getByRole('status')).toContainText(t('settings.privacy.loading', locale));
    await expect(owner.getByRole('alert')).toHaveCount(0);
    await retry!.fulfill({ json: value });
    await expect(owner.getByText(name, { exact: true })).toBeVisible();
    await expect(owner.getByText('Other workspace', { exact: true })).toHaveCount(0);
    const requestHeadings = await owner.getByRole('heading', { level: 2 }).allTextContents();
    expect(requestHeadings).toEqual([
      t('settings.privacy.requests', locale),
      t('settings.privacy.export.title', locale),
      t('settings.privacy.closure.title', locale),
    ]);
    const clear = owner.locator('details');
    const supportChecks = owner.getByRole('region', {
      name: lifecycleFormText('supportClosureChecks', locale),
      exact: true,
    });
    const activeOrder = owner.getByText(t('settings.privacy.blocker.activeOrder', locale), {
      exact: true,
    });
    await expect(
      owner.getByText(lifecycleFormText('noRequests', locale), { exact: true })
    ).toBeVisible();
    await expect(
      supportChecks.getByText(t('settings.privacy.blocker.securityReview', locale), { exact: true })
    ).toBeVisible();
    await expect(
      owner.getByText(lifecycleFormText('noClosureItems', locale), { exact: true })
    ).toBeVisible();
    await expect(supportChecks.locator('[data-slot=badge]')).toHaveCount(0);
    await expect(activeOrder).toBeHidden();
    await clear.locator('summary').press('Enter');
    await expect(activeOrder).toBeVisible();
    await expect(owner.locator('li')).toHaveCount(11);
    await quality(page, 'profile-lifecycle');
    await clear.locator('summary').press('Enter');
    await expect(activeOrder).toBeHidden();
    await capture(page, owner, info.outputPath('customer-blockers.png'));
    const closure = owner.getByRole('button', {
      name: t('settings.privacy.closure.action', locale),
      exact: true,
    });
    await closure.click();
    await expect(
      owner.getByText(lifecycleFormText('uncertain', locale), { exact: true })
    ).toBeVisible();
    await expect(warning(page)).toHaveText(lifecycleFormText('uncertain', locale));
    await expect(success(page)).toHaveCount(0);
    await expect(closure).toBeDisabled();
    await closure.dispatchEvent('click');
    await expect(
      owner.getByRole('button', { name: t('settings.privacy.export.action', locale), exact: true })
    ).toBeDisabled();
    expect(writes).toHaveLength(1);
    const resume = owner.getByRole('button', {
      name: lifecycleFormText('retry', locale),
      exact: true,
    });
    await expect(resume).toBeFocused();
    await resume.press('Enter');
    const closureRequest = owner.getByRole('link', {
      name: lifecycleFormText('openClosureRequest', locale),
      exact: true,
    });
    await expect(closureRequest).toHaveAttribute('href', `/tickets/${ticketId}`);
    await expect(closureRequest).toBeFocused();
    await expect(closure).toHaveCount(0);
    await expect(
      owner.getByText(lifecycleFormText('noRequests', locale), { exact: true })
    ).toHaveCount(0);
    await expect(success(page)).toHaveText(confirmationText('recorded', locale));
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]).toMatchObject({ type: 'closure', locale });
    await capture(page, owner, info.outputPath('customer-confirmed.png'));
    await page.reload();
    await expect(closureRequest).toBeVisible();
    await expect(closure).toHaveCount(0);
    expect(writes).toHaveLength(2);
    value.requests[0]!.status = 'closed';
    for (const blocker of value.blockers) {
      if (blocker.code === 'unpaidInvoice') blocker.count = 2;
      if (blocker.code === 'walletBalance' || blocker.code === 'pendingVerification')
        blocker.count = 1;
      if (blocker.code === 'activeContract') blocker.count = 3;
    }
    await page.reload();
    await expect(closure).toBeEnabled();
    await expect(closureRequest).toHaveCount(0);
    const outstanding = owner.getByRole('region', {
      name: lifecycleFormText('outstandingClosureItems', locale),
      exact: true,
    });
    await expect(outstanding.getByRole('listitem')).toHaveCount(3);
    await expect(supportChecks.getByRole('listitem')).toHaveCount(2);
    await expect(supportChecks.locator('[data-slot=badge]')).toHaveCount(1);
    for (const [label, path] of [
      ['viewClosureInvoices', '/invoices'],
      ['viewClosureWallet', '/wallet'],
      ['viewClosureContracts', '/contracts'],
    ] as const) {
      await expect(
        outstanding.getByRole('link', { name: lifecycleFormText(label, locale), exact: true })
      ).toHaveAttribute('href', path);
    }
    await quality(page, 'profile-lifecycle');
    await outstanding
      .getByRole('link', { name: lifecycleFormText('viewClosureInvoices', locale), exact: true })
      .press('Enter');
    await expect(page).toHaveURL(/\/invoices\/?$/);
    expect(writes).toHaveLength(2);
  });
  test(`lifecycle ${locale}: saved export ticket retry and confirmed live job`, async ({
    page,
  }, info) => {
    await setupTicketForms(page, locale, false);
    const value = { ...actualLifecyclePreview(), profileId };
    let creates = 0,
      exports = 0;
    await page.route('**/api/tickets/lifecycle-preview', (r) => r.fulfill({ json: value }));
    await page.route('**/api/tickets/lifecycle-requests', (r) => {
      creates++;
      return r.fulfill({
        status: 201,
        json: { ticketId, profileId, type: 'export', created: true },
      });
    });
    await page.route(`**/api/tickets/lifecycle-requests/${ticketId}/export`, (r) => {
      if (++exports <= 2) return r.fulfill({ status: 503, json: {} });
      value.requests = [
        {
          ticketId,
          type: 'export',
          status: 'open',
          createdAt: lifecycleInstant,
          exportJobId: jobId,
          exportExpiresAt: null,
        },
      ];
      return r.fulfill({ status: 202, json: { ticketId, jobId, created: false } });
    });
    await page.route(`**/api/jobs/${jobId}`, (r) =>
      r.fulfill({
        json: {
          id: jobId,
          type: 'profile-export',
          status: 'queued',
          progress_pct: 0,
          result_url: null,
          error_message: null,
          created_at: lifecycleInstant,
          started_at: null,
          completed_at: null,
        },
      })
    );
    await page.goto('/settings/privacy/requests');
    const owner = page.locator('[data-slot=profile-lifecycle]');
    await owner
      .getByRole('button', { name: t('settings.privacy.export.action', locale), exact: true })
      .click();
    await expect(
      owner.getByText(lifecycleFormText('uncertain', locale), { exact: true })
    ).toBeVisible();
    await expect(warning(page)).toHaveText(lifecycleFormText('uncertain', locale));
    await expect(success(page)).toHaveCount(0);
    const retry = owner.getByRole('button', {
      name: lifecycleFormText('retry', locale),
      exact: true,
    });
    await retry.click();
    await expect.poll(() => exports).toBe(2);
    await expect(retry).toBeEnabled();
    await expect(warning(page)).toHaveCount(1);
    await expect(success(page)).toHaveCount(0);
    await capture(page, owner, info.outputPath('export-unconfirmed.png'));
    await retry.click();
    await expect(owner.locator(`a[href="/tickets/${ticketId}"]`)).toBeFocused();
    await expect(owner.getByRole('progressbar')).toBeVisible();
    await expect(
      owner.getByText(lifecycleFormText('exportQueued', locale), { exact: true })
    ).toBeVisible();
    expect(creates).toBe(1);
    expect(exports).toBe(3);
    await expect(success(page)).toHaveText(confirmationText('recorded', locale));
    await quality(page, 'profile-lifecycle');
    await capture(page, owner, info.outputPath('export-queued.png'));
  });
  test(`lifecycle ${locale}: stalled export steps recover with the same ticket and job`, async ({
    page,
  }) => {
    await setupTicketForms(page, locale, false);
    const value = { ...actualLifecyclePreview(), profileId };
    const creates: unknown[] = [],
      held: Route[] = [];
    let exports = 0,
      statusReads = 0,
      jobRetries = 0;
    let resultAvailable = true;
    const exportPath = `/api/tickets/lifecycle-requests/${ticketId}/export`;
    await page.route('**/api/tickets/lifecycle-preview', (route) => route.fulfill({ json: value }));
    await page.route('**/api/tickets/lifecycle-requests', (route) => {
      creates.push(route.request().postDataJSON());
      if (creates.length === 1) {
        held.push(route);
        return;
      }
      return route.fulfill({
        status: 201,
        json: { ticketId, profileId, type: 'export', created: false },
      });
    });
    await page.route(`**${exportPath}`, (route) => {
      if (++exports === 1) {
        held.push(route);
        return;
      }
      value.requests = [
        {
          ticketId,
          type: 'export',
          status: 'open',
          createdAt: lifecycleInstant,
          exportJobId: jobId,
          exportExpiresAt: null,
        },
      ];
      return route.fulfill({ status: 202, json: { ticketId, jobId, created: false } });
    });
    await page.route(`**/api/jobs/${jobId}`, (route) => {
      if (++statusReads === 1) {
        held.push(route);
        return;
      }
      return route.fulfill({
        json: {
          id: jobId,
          type: 'profile-export',
          status: 'completed',
          progress_pct: 100,
          result_url: resultAvailable ? exportPath : null,
        },
      });
    });
    await page.route(`**/api/jobs/${jobId}/retry`, (route) => {
      jobRetries++;
      return route.fulfill({ status: 500, json: {} });
    });
    await page.goto('/settings/privacy/requests');
    const owner = page.locator('[data-slot=profile-lifecycle]');
    const start = owner.getByRole('button', {
      name: t('settings.privacy.export.action', locale),
      exact: true,
    });
    const retry = owner.getByRole('button', {
      name: lifecycleFormText('retry', locale),
      exact: true,
    });
    await expect(start).toBeEnabled();
    await page.clock.install();
    try {
      await start.click();
      await expect.poll(() => held.length).toBe(1);
      await page.clock.fastForward(15_200);
      await expect(retry).toBeEnabled();
      expect(creates).toHaveLength(1);
      expect(exports).toBe(0);
      await expect(success(page)).toHaveCount(0);

      await retry.click();
      await expect.poll(() => held.length).toBe(2);
      expect(creates[1]).toEqual(creates[0]);
      await page.clock.fastForward(15_200);
      await expect(retry).toBeEnabled();
      expect(exports).toBe(1);
      expect(statusReads).toBe(0);

      await retry.click();
      await expect.poll(() => held.length).toBe(3);
      await page.clock.fastForward(15_200);
      const reload = owner.getByRole('button', { name: t('jobs.retryLoad', locale), exact: true });
      await expect(reload).toBeEnabled();
      await expect(owner.locator(`a[href="${exportPath}"]`)).toHaveCount(0);
      expect(statusReads).toBe(1);
      await reload.click();
      const download = owner.getByRole('link', {
        name: lifecycleFormText('downloadExport', locale),
        exact: true,
      });
      await expect(download).toHaveAttribute('href', exportPath);
      await expect(owner.getByRole('progressbar')).toHaveCount(0);
      await expect(
        owner.getByText(lifecycleFormText('exportReady', locale), { exact: true })
      ).toBeVisible();
      expect(creates).toHaveLength(2);
      expect(exports).toBe(2);
      expect(statusReads).toBe(2);
      expect(jobRetries).toBe(0);
      resultAvailable = false;
      await page.reload();
      await expect(
        owner.getByText(lifecycleFormText('exportUnavailable', locale), { exact: true })
      ).toBeVisible();
      await expect(download).toHaveCount(0);
      value.requests[0]!.exportExpiresAt = '2020-01-01T00:00:00.000Z';
      await page.reload();
      await expect(
        owner.getByText(t('settings.privacy.export.expired', locale), { exact: true })
      ).toBeVisible();
      await expect(download).toHaveCount(0);
      expect(statusReads).toBe(3);
    } finally {
      await Promise.all(held.map((route) => route.abort().catch(() => {})));
    }
  });
  test(`lifecycle ${locale}: native staff errors and changed-review consent`, async ({
    page,
  }, info) => {
    const f = await setupTicketForms(page, locale, true);
    let reads = 0;
    const value = { ...actualClosurePreview(), ticketId, profileId, ownerUserId: customerActor };
    await page.route(`**/api/staff/tickets/${ticketId}/closure-preview`, (r) => {
      if (++reads === 1) return;
      return r.fulfill({
        json: { ...value, previewVersion: reads === 2 ? 'a'.repeat(64) : 'b'.repeat(64) },
      });
    });
    await page.clock.install();
    await page.goto('/admin/tickets?status=active&ticketId=' + ticketId);
    const openReview = page.getByRole('link', {
      name: lifecycleFormText('openClosureReview', locale),
      exact: true,
    });
    await expect(openReview).toHaveAttribute(
      'href',
      new RegExp(`/admin/tickets/${ticketId}/closure\\?status=active`)
    );
    expect(reads).toBe(0);
    await openReview.click();
    const owner = page.locator('[data-slot=profile-closure-review]'),
      form = owner.locator('form');
    await expect(
      page.getByRole('heading', { name: t('tickets.closure.review', locale), exact: true })
    ).toBeFocused();
    await expect.poll(() => reads).toBe(1);
    await page.clock.fastForward(15_001);
    await expect(owner.getByRole('alert')).toContainText(t('settings.privacy.error', locale));
    await expect(form).toHaveCount(0);
    expect(f.state.closureWrites).toBe(0);
    await owner
      .getByRole('button', { name: t('tickets.closure.refresh', locale), exact: true })
      .click();
    await owner
      .getByRole('button', { name: t('tickets.closure.execute', locale), exact: true })
      .click();
    const confirmed = owner.getByRole('checkbox');
    await expect(confirmed).toHaveAttribute('aria-required', 'true');
    await expect(owner.locator('input[type=password]')).toHaveAttribute('aria-required', 'true');
    await expect(confirmed).toBeFocused();
    await expect(confirmed).toHaveAttribute('aria-invalid', 'true');
    expect(
      await confirmed.evaluate((n) =>
        (n.getAttribute('aria-describedby') ?? '')
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join(' ')
      )
    ).toContain(lifecycleFormText('confirmationRequired', locale));
    expect(f.state.stepUpWrites).toBe(0);
    expect(f.state.closureWrites).toBe(0);
    await quality(page, 'profile-closure-review');
    await capture(page, owner, info.outputPath('closure-native-errors.png'));
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      const label = owner.locator('label').filter({ has: page.getByRole('checkbox') });
      const area = await label.boundingBox();
      expect(area?.width).toBeGreaterThanOrEqual(44);
      expect(area?.height).toBeGreaterThanOrEqual(44);
      await label.tap({ position: { x: 4, y: 40 } });
      await expect(confirmed).toBeChecked();
    } else {
      await confirmed.check();
    }
    await owner.locator('input[type=password]').fill(rawPassword);
    await form.dispatchEvent('submit');
    await expect(
      owner.getByText(lifecycleFormText('changed', locale), { exact: true })
    ).toBeVisible();
    expect(f.state.closureWrites).toBe(1);
    await owner
      .getByRole('button', { name: t('tickets.closure.refresh', locale), exact: true })
      .click();
    await expect(owner.getByRole('checkbox')).not.toBeChecked();
    await expect(owner.locator('input[type=password]')).toHaveValue(rawPassword);
    await form.dispatchEvent('submit');
    await expect(owner.getByRole('checkbox')).toBeFocused();
    expect(f.state.closureWrites).toBe(1);
    await capture(page, owner, info.outputPath('closure-renewed-consent.png'));
    await page.goto(`/admin/tickets/${otherTicketId}/closure`);
    await expect(page.getByRole('alert')).toContainText(
      lifecycleFormText('closureUnavailable', locale)
    );
    await expect(owner).toHaveCount(0);
    expect(f.state.closureReads).toBe(0);
    expect(reads).toBe(3);
  });
  test(`lifecycle ${locale}: closure ownership and exact committed replay`, async ({
    page,
  }, info) => {
    const f = await setupTicketForms(page, locale, true),
      writes: Record<string, unknown>[] = [];
    const value = { ...actualClosurePreview(), ticketId, profileId, ownerUserId: customerActor };
    let stepUps = 0;
    const correctedPassword = rawPassword + 'corrected';
    await page.route('**/api/auth/step-up', (r) => {
      expect(r.request().postDataJSON().password).toBe(
        ++stepUps < 3 ? rawPassword : correctedPassword
      );
      if (stepUps === 2) return r.fulfill({ status: 422, json: {} });
      return r.fulfill({ json: actualStepUp() });
    });
    await page.route(`**/api/staff/tickets/${ticketId}/closure-preview`, (r) =>
      r.fulfill({ json: value })
    );
    await page.route(`**/api/staff/tickets/${ticketId}/execute-closure`, (r) => {
      writes.push(r.request().postDataJSON() as Record<string, unknown>);
      if (writes.length === 1) return r.fulfill({ json: { created: true } });
      const ticket = f.tickets.get(ticketId)!;
      ticket.privacyClosureCompletedAt = lifecycleInstant;
      ticket.status = 'closed';
      return r.fulfill({
        json: {
          ...value,
          eligible: false,
          completedAt: lifecycleInstant,
          anonymized: false,
          created: false,
          previewVersion: 'b'.repeat(64),
        },
      });
    });
    await page.goto(`/admin/tickets/${ticketId}/closure`);
    const owner = page.locator('[data-slot=profile-closure-review]');
    await owner.getByRole('checkbox').check();
    await owner.locator('input[type=password]').fill(rawPassword);
    await owner.locator('form').dispatchEvent('submit');
    await expect(
      owner.getByText(lifecycleFormText('uncertain', locale), { exact: true })
    ).toBeVisible();
    await expect(warning(page)).toHaveText(lifecycleFormText('uncertain', locale));
    await expect(success(page)).toHaveCount(0);
    const back = page.getByRole('link', {
      name: lifecycleFormText('backToTicket', locale),
      exact: true,
    });
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await back.dispatchEvent('click');
    await expect(page).toHaveURL(`/admin/tickets/${ticketId}/closure`);
    await expect(page.locator('[data-slot=ticket-status-form]')).toHaveCount(0);
    expect(f.state.writes).toHaveLength(0);
    expect(writes).toHaveLength(1);
    await quality(page, 'profile-closure-review');
    await capture(page, owner, info.outputPath('closure-unconfirmed.png'));
    await expect(
      owner.getByRole('link', { name: lifecycleFormText('backToTicket', locale), exact: true })
    ).toHaveCount(0);
    await expect(
      owner.getByRole('button', { name: t('tickets.closure.execute', locale), exact: true })
    ).toHaveCount(0);
    const retry = owner
      .locator('form')
      .getByRole('button', { name: lifecycleFormText('retry', locale), exact: true });
    const password = owner.locator('input[type=password]');
    await password.fill('');
    await retry.click();
    await expect(password).toBeFocused();
    await expect(password).toHaveAccessibleDescription(
      lifecycleFormText('passwordRequired', locale)
    );
    expect(stepUps).toBe(1);
    await password.fill(rawPassword);
    await retry.click();
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    expect(writes).toHaveLength(1);
    await password.fill(correctedPassword);
    await retry.click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(
      owner.getByRole('status').filter({ hasText: lifecycleFormText('completedReview', locale) })
    ).toBeVisible();
    await expect(owner.locator('input[type=password]')).toHaveCount(0);
    await capture(page, owner, info.outputPath('closure-confirmed.png'));
    await owner
      .getByRole('link', { name: lifecycleFormText('backToTicket', locale), exact: true })
      .click();
    await expect(
      page
        .locator('article[data-slot="ticket-detail"] > header')
        .getByText(t('tickets.closed', locale), { exact: true })
    ).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]).toEqual({ previewVersion: 'a'.repeat(64), confirmation: 'CLOSE_PROFILE' });
  });
}

for (const locale of ['en', 'fa'] as const) {
  for (const code of ['pendingExport', 'profileOwnershipChanged'] as const) {
    test(`closure blocks ${code} with owner and next step (${locale})`, async ({ page }, info) => {
      const f = await setupTicketForms(page, locale, true);
      const value = {
        ...actualClosurePreview(),
        ticketId,
        profileId,
        ownerUserId: customerActor,
        eligible: false,
      };
      value.blockers = value.blockers.map((b) => (b.code === code ? { ...b, count: 1 } : b));
      await page.route(`**/api/staff/tickets/${ticketId}/closure-preview`, (r) =>
        r.fulfill({ json: value })
      );
      await page.goto(`/admin/tickets/${ticketId}/closure`);
      const owner = page.locator('[data-slot=profile-closure-review]');
      await expect(owner).toContainText(t(`settings.privacy.blocker.${code}`, locale));
      await expect(owner).toContainText(
        t(
          code === 'pendingExport'
            ? 'settings.privacy.owner.customer'
            : 'settings.privacy.owner.privacy',
          locale
        )
      );
      await expect(owner).toContainText(
        t(
          code === 'pendingExport'
            ? 'settings.privacy.step.prepareExport'
            : 'settings.privacy.step.staffReview',
          locale
        )
      );
      await expect(
        owner.getByRole('button', { name: t('tickets.closure.execute', locale), exact: true })
      ).toHaveCount(0);
      await expect(owner.locator('input[type=password]')).toHaveCount(0);
      expect(f.state.closureWrites).toBe(0);
      expect(f.state.stepUpWrites).toBe(0);
      await quality(page, 'profile-closure-review');
      await capture(page, owner, info.outputPath(code + '-blocked.png'));
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`closed profile keeps its support and export request references without an active profile (${locale})`, async ({
    page,
  }) => {
    const f = await setupTicketForms(page, locale, false);
    f.tickets.set(ticketId, initialTicket(ticketId, false));
    f.tickets.set(otherTicketId, initialTicket(otherTicketId, false));
    const closed = f.tickets.get(ticketId)!;
    closed.category = 'privacy';
    closed.privacyRequestType = 'closure';
    closed.status = 'closed';
    closed.privacyClosureCompletedAt = lifecycleInstant;
    closed.privacyClosureAnonymized = false;
    closed.privacyClosureRetained = { wallets: 1 };
    closed.privacyClosureExportTicketId = otherTicketId;
    await page.route('**/api/profiles', (r) =>
      r.fulfill({ json: { profiles: [], activeProfileId: null, hasDefault: false } })
    );
    await page.route(`**/api/tickets/${otherTicketId}`, (r) =>
      r.fulfill({
        json: {
          ...f.tickets.get(otherTicketId),
          category: 'privacy',
          privacyRequestType: 'export',
        },
      })
    );
    await page.goto('/tickets?ticketId=' + ticketId);
    const article = page.locator('article');
    await expect(article).toContainText(t('tickets.closure.completed', locale));
    await expect(article).toContainText(t('tickets.closure.supportHistory', locale));
    await expect(article).toContainText(t('tickets.closure.consequences', locale));
    const reference = article.getByRole('link', {
      name: t('tickets.closure.export', locale) + ' · ' + otherTicketId,
      exact: true,
    });
    await expect(reference).toHaveAttribute('href', '/tickets/' + otherTicketId);
    await reference.click();
    await expect(page).toHaveURL('/tickets/' + otherTicketId);
    await expect(page.locator('article')).toContainText('Other ticket source');
    expect(f.state.closureWrites).toBe(0);
  });
}
