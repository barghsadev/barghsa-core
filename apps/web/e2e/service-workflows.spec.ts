import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { fullNavigation } from './navigation-fixture';
import { DEFAULT_SERVICE_WORKFLOWS, type ServiceWorkflowView } from '@barghsa/shared/admin';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
import { t } from '@barghsa/i18n/admin-ui';
import { loginFormText } from '@barghsa/i18n/login-forms';
import { feedbackText } from '@barghsa/i18n/feedback';
import { formNavigationText } from '@barghsa/i18n/form-navigation';

const workflows = '/admin/service-targets/workflows';
const urgent = `${workflows}/ticket_urgent`;

for (const locale of ['en', 'fa'] as const) {
  test(`staff can turn a target or rule back on without losing the draft (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const text = (key: string) => tServiceSettings(`workflow.${key}`, locale);
    const team = { id: '10000000-0000-4000-8000-000000000001', name: 'Urgent support' };
    const view: ServiceWorkflowView = {
      policy: {
        ...DEFAULT_SERVICE_WORKFLOWS,
        ticket_urgent: {
          hours: 48,
          notification: 'escalation',
          email: true,
          escalation: {
            condition: 'ticket_priority',
            from: { id: 'reviewer', kind: 'role' },
            to: { kind: 'team', id: team.id },
            afterHours: 5,
            email: true,
          },
        },
      },
      version: 1,
      roles: [{ id: 'reviewer', name: 'Support reviewer' }],
      teams: [team],
    };
    await page.route('**/api/admin/config/service-workflows', (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({ json: view });
    });
    await page.goto(urgent);
    const editor = page.getByRole('region', { name: text('title'), exact: true });
    const enable = editor.getByRole('checkbox', { name: text('enabled'), exact: true });
    const rule = editor.getByRole('checkbox', { name: text('rule'), exact: true });
    const notification = editor.locator('#workflow-notification');
    const timeout = editor.locator('#workflow-timeout-ticket_urgent');
    const response = editor.getByRole('region', { name: text('responseSettings'), exact: true });
    const routing = editor.getByRole('region', { name: text('escalationSettings'), exact: true });

    await timeout.fill('۷');
    await rule.uncheck();
    await expect(rule).toHaveAccessibleDescription(text('resumeRuleDraft'));
    await expect(notification).toHaveAccessibleDescription(text('notificationNeedsRule'));
    const review = editor.getByRole('button', { name: text('reviewChanges'), exact: true });
    await review.click();
    await expect(notification).toBeFocused();
    await expect(notification).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await rule.check();
    await expect(notification).not.toHaveAttribute('aria-invalid', 'true');
    await expect(notification).toHaveValue('escalation');
    await expect(editor.locator('#workflow-condition')).toHaveValue('ticket_priority');
    await expect(editor.locator('#workflow-from-reference')).toHaveValue('Support reviewer');
    await expect(editor.locator('#workflow-to-reference')).toHaveValue(team.name);
    await expect(timeout).toHaveValue('۷');
    await expect(routing.getByRole('checkbox', { name: text('email'), exact: true })).toBeChecked();

    await enable.uncheck();
    await expect(enable).toHaveAccessibleDescription(text('resumeTargetDraft'));
    await expect(notification).toHaveCount(0);
    await enable.check();
    await expect(notification).toHaveValue('escalation');
    await expect(rule).toBeChecked();
    await expect(editor.locator('#workflow-to-reference')).toHaveValue(team.name);
    await expect(timeout).toHaveValue('۷');
    await expect(
      response.getByRole('checkbox', { name: text('email'), exact: true })
    ).toBeChecked();
    const reset = editor.getByRole('button', { name: text('reset'), exact: true });
    await reset.click();
    await expect(timeout).toHaveValue('5');
    await expect(review).toBeDisabled();

    const back = editor.getByRole('link', { name: text('backToWorkflows'), exact: true });
    const leave = page.getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) });
    const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
    await timeout.fill('');
    await expect(reset).toBeEnabled();
    await back.click();
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(timeout).toHaveValue('');
    await back.click();
    await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
    await expect(page).toHaveURL(workflows);

    await editor.locator(`a[href="${urgent}"]`).click();
    await expect(timeout).toHaveValue('5');
    const source = editor.locator('#workflow-from');
    await source.selectOption('any');
    await source.selectOption('role');
    await editor.locator('#workflow-from-reference').click();
    await page.getByRole('option', { name: 'Support reviewer', exact: true }).click();
    await expect(reset).toHaveCount(0);
    await editor.locator('#workflow-hours-ticket_urgent-unit').selectOption('hours');
    await editor.locator('#workflow-hours-ticket_urgent').fill(locale === 'fa' ? '۴۸' : '48');
    await expect(reset).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL(workflows);
  });

  test(`staff reviews and activates a previous workflow version (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: locale === 'fa' ? 390 : 1440, height: 900 });
    await setupCatalogueForms(page, locale, false);
    const copy = (key: string) => tServiceSettings(`workflow.${key}`, locale);
    const path = '/api/admin/config/service-workflows';
    const sourceId = '10000000-0000-4000-8000-000000000001';
    const prior = structuredClone(DEFAULT_SERVICE_WORKFLOWS);
    prior.ticket_urgent = { hours: 8, notification: 'breach', email: false, escalation: null };
    let view: ServiceWorkflowView = {
      policy: DEFAULT_SERVICE_WORKFLOWS,
      version: 2,
      roles: [],
      teams: [],
    };
    const requests: unknown[] = [];
    let stepUps = 0;
    let mismatch = true;
    await page.route(`**${path}`, (route) => {
      expect(route.request().method()).toBe('GET');
      return route.fulfill({ json: view });
    });
    await page.route(`**${path}/history?*`, (route) =>
      route.fulfill({
        json: { items: [{ id: sourceId, version: 1, value: prior }], nextBeforeVersion: null },
      })
    );
    await page.route('**/api/auth/step-up', (route) => {
      stepUps++;
      return route.fulfill({ json: { verified: true } });
    });
    await page.route(`**${path}/restore`, (route) => {
      expect(route.request().method()).toBe('POST');
      requests.push(route.request().postDataJSON());
      if (mismatch) return route.fulfill({ json: { ...view, version: 999 } });
      view = { ...view, policy: prior, version: 3 };
      return route.fulfill({ json: view });
    });
    await page.goto(workflows);
    const section = page.getByRole('region', { name: copy('title'), exact: true });
    await expect(section.locator('form')).toHaveCount(0);
    await expect(section.locator(`a[href^="${workflows}/"]`)).toHaveCount(12);
    await section.getByRole('button', { name: copy('history'), exact: true }).press('Enter');
    const restore = section.getByRole('button', {
      name: copy('restoreVersion').replace('{version}', '1'),
      exact: true,
    });
    await restore.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(copy('ticket_urgent'));
    await expect(
      dialog.getByRole('heading', { name: copy('ticket_urgent'), exact: true })
    ).toBeVisible();
    await expect(dialog.getByText(copy('ticket_low'), { exact: true })).toHaveCount(0);
    expect(requests).toEqual([]);
    const confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
    const password = dialog.locator('#team-step-up-password');
    await password.fill('test-only');
    await confirm.click();
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(section).toContainText(copy('unverified'));
    await expect(restore).toBeDisabled();
    await section.getByRole('button', { name: copy('reset'), exact: true }).click();
    mismatch = false;
    await restore.click();
    await password.fill('test-only');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await section.locator(`a[href="${urgent}"]`).click();
    await expect(page).toHaveURL(urgent);
    await expect(section.locator('#workflow-hours-ticket_urgent')).toHaveValue('8');
    expect(stepUps).toBe(2);
    expect(requests).toEqual([
      { sourceId, expectedVersion: 2 },
      { sourceId, expectedVersion: 2 },
    ]);
    await page.goto(`${workflows}/unknown-workflow`);
    await expect(
      page.getByRole('heading', { name: feedbackText('notFound', locale), exact: true })
    ).toBeVisible();
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`service workflow follows both grants and clears on session expiry (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    const copy = (key: string) => tServiceSettings(key, locale);
    const reads = { targets: 0, escalation: 0, workflows: 0 };
    let denied: 'targets' | 'escalation' | null = null;
    let expired = false;
    await page.route('**/api/admin/config/service-workflows', (route) => {
      expect(route.request().method()).toBe('GET');
      reads.workflows++;
      if (expired || denied) return route.fulfill({ status: expired ? 401 : 403, json: {} });
      return route.fulfill({
        json: {
          policy: DEFAULT_SERVICE_WORKFLOWS,
          version: 0,
          roles: [{ id: 'reviewer', name: 'Reviewer' }],
          teams: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Operations' }],
        },
      });
    });
    await page.route('**/api/admin/config/service-response-targets', (route) => {
      expect(route.request().method()).toBe('GET');
      reads.targets++;
      if (expired || denied === 'targets')
        return route.fulfill({ status: expired ? 401 : 403, json: {} });
      return route.fulfill({ json: { ticket: 24, verification_case: null, consultation: 48 } });
    });
    await page.route('**/api/admin/config/escalation-policy', (route) => {
      expect(route.request().method()).toBe('GET');
      reads.escalation++;
      if (denied === 'escalation') return route.fulfill({ status: 403, json: {} });
      return route.fulfill({
        json: {
          ticket: {
            level2: { delayHours: 36, channels: ['in_app'] },
            level3: { delayHours: null, channels: ['in_app'] },
          },
          verification_case: null,
          consultation: null,
        },
      });
    });
    await page.goto('/admin/service-targets');
    const main = page.getByRole('main');
    const workflow = main.getByRole('region', { name: copy('workflow.title'), exact: true });
    const enabled = workflow.getByRole('checkbox', { name: copy('workflow.enabled'), exact: true });
    const editor = (kind: 'targets' | 'escalation') =>
      main.getByRole('group', { name: copy(`admin.${kind}.formTitle`), exact: true });
    const workflowRefresh = workflow.getByRole('button', {
      name: copy('workflow.refresh'),
      exact: true,
    });
    const targets = editor('targets').locator('#target-ticket');
    const escalation = editor('escalation').locator('#escalation-ticketLevel2');
    await main.locator('a[href="/admin/service-targets/workflows"]').click();
    await workflow.locator(`a[href="${urgent}"]`).click();
    await expect(enabled).toBeEnabled();
    expect(reads.targets).toBe(0);
    expect(reads.escalation).toBe(0);
    const workflowReads = reads.workflows;
    expect(workflowReads).toBeGreaterThan(0);
    denied = 'targets';
    await workflowRefresh.press('Enter');
    await expect(workflow.getByRole('alert')).toHaveText(copy('workflow.forbidden'));
    await expect(enabled).toHaveCount(0);
    await page.goto('/admin/service-targets/response-times/edit');
    await expect(editor('targets').getByRole('alert')).toContainText(
      copy('admin.targets.forbidden')
    );
    await expect(targets).toHaveCount(0);
    await page.goto('/admin/service-targets/escalation/edit');
    await expect(escalation).toHaveValue('36');
    expect(reads).toEqual({ targets: 1, escalation: 1, workflows: workflowReads + 1 });
    denied = 'escalation';
    await editor('escalation')
      .getByRole('button', { name: copy('admin.escalation.refresh'), exact: true })
      .press('Enter');
    await expect(editor('escalation').getByRole('alert')).toContainText(
      copy('admin.escalation.forbidden')
    );
    await page.goto('/admin/service-targets/response-times/edit');
    await expect(targets).toHaveValue('24');
    denied = null;
    await page.goto(urgent);
    await expect(enabled).toBeEnabled();
    expired = true;
    await workflowRefresh.press('Enter');
    await expect(
      main.getByRole('alert').filter({ hasText: loginFormText('sessionEnded', locale) })
    ).toBeVisible();
    await expect(
      main.getByRole('link', { name: loginFormText('restart', locale) })
    ).toHaveAttribute('href', '/login');
    await expect(editor('targets')).toHaveCount(0);
    await expect(editor('escalation')).toHaveCount(0);
    await expect(workflow).toHaveCount(0);
  });
}

for (const width of [390, 1440])
  for (const locale of ['fa', 'en'] as const)
    for (const dark of [false, true])
      test(`workflow targets preserve routing, confirm exact settings and recover receipts (${width}, ${locale}, ${dark})`, async ({
        page,
      }, info) => {
        await page.setViewportSize({ width, height: 1000 });
        await setupCatalogueForms(page, locale, dark);
        await page.route('**/api/auth/user', (route) =>
          route.fulfill({
            json: {
              userId: 'workflow-browser-editor',
              isStaff: true,
              operatingContext: 'staff',
              canSwitchContext: true,
              requiresTosAcceptance: false,
              navigation: fullNavigation('staff'),
            },
          })
        );
        const text = (key: string) => tServiceSettings(`workflow.${key}`, locale);
        let view: ServiceWorkflowView = {
          policy: structuredClone(DEFAULT_SERVICE_WORKFLOWS),
          version: 0,
          roles: [
            { id: 'reviewer', name: 'Reviewer' },
            { id: 'billing-reviewer', name: 'Reviewer' },
          ],
          teams: [
            { id: '10000000-0000-4000-8000-000000000001', name: 'Operations' },
            { id: '10000000-0000-4000-8000-000000000002', name: 'Operations' },
          ],
        };
        let mismatch = false,
          denied = false;
        const writes: unknown[] = [];
        await page.route('**/api/admin/config/service-workflows', (route) => {
          if (route.request().method() === 'GET')
            return route.fulfill({ status: denied ? 403 : 200, json: denied ? {} : view });
          const body = route.request().postDataJSON();
          writes.push(body);
          if (mismatch) return route.fulfill({ json: { ...view, version: 999 } });
          view = { ...view, policy: body.policy, version: body.expectedVersion + 1 };
          return route.fulfill({ json: view });
        });
        await page.route('**/api/auth/step-up', (route) =>
          route.fulfill({ json: { verified: true } })
        );
        await page.goto(urgent);
        const section = page.getByRole('region', {
          name: text('title'),
          exact: true,
          includeHidden: true,
        });
        const save = section.getByRole('button', { name: text('reviewChanges'), exact: true });
        await expect(section.locator('#workflow-select')).toHaveCount(0);
        await expect(
          section.getByRole('link', { name: text('backToWorkflows'), exact: true })
        ).toHaveAttribute('href', workflows);
        await section.getByRole('checkbox', { name: text('enabled'), exact: true }).check();
        const hours = section.locator('#workflow-hours-ticket_urgent');
        const durationError = (unit: 'hours' | 'days', maximum: number) => {
          const numbers = new Intl.NumberFormat(locale);
          return text(unit === 'hours' ? 'durationHours' : 'durationDays')
            .replace('{min}', numbers.format(1))
            .replace('{max}', numbers.format(maximum));
        };
        await expect(hours).toHaveAttribute('aria-required', 'true');
        await section.locator('#workflow-hours-ticket_urgent-unit').selectOption('hours');
        await hours.fill('1e3');
        await save.click();
        await expect(hours).toBeFocused();
        await expect(hours).toHaveAccessibleDescription(durationError('hours', 8760));
        expect(writes).toHaveLength(0);
        await section.locator('#workflow-hours-ticket_urgent-unit').selectOption('days');
        await hours.fill('۳۶۶');
        await expect(hours).toHaveAccessibleDescription(durationError('days', 365));
        await hours.fill('۳۶۵');
        await expect(hours).not.toHaveAttribute('aria-invalid', 'true');
        await hours.fill('۲');
        await section.getByRole('checkbox', { name: text('rule'), exact: true }).check();
        await section.locator('#workflow-condition').selectOption('ticket_priority');
        await section.locator('#workflow-from').selectOption('role');
        const source = section.locator('#workflow-from-reference');
        await expect(source).toHaveAttribute('aria-required', 'true');
        await save.click();
        await expect(source).toBeFocused();
        await expect(source).toHaveAccessibleDescription(text('chooseAvailableRole'));
        await source.fill('rev');
        const reviewers = page.getByRole('option', { name: 'Reviewer', exact: true });
        await expect(reviewers).toHaveCount(2);
        const reviewer = reviewers.filter({
          has: page.locator('bdi').filter({ hasText: /^reviewer$/ }),
        });
        await expect(reviewer).toHaveAccessibleDescription('reviewer');
        await reviewer.click();
        await section.locator('#workflow-to').selectOption('team');
        const destination = section.locator('#workflow-to-reference');
        await expect(destination).toHaveAttribute('aria-required', 'true');
        await save.click();
        await expect(destination).toBeFocused();
        await expect(destination).toHaveAccessibleDescription(text('chooseAvailableTeam'));
        await destination.fill('000000000001');
        const team = page.getByRole('option', { name: 'Operations', exact: true });
        await expect(team).toHaveCount(1);
        await expect(team).toHaveAccessibleDescription(view.teams[0]!.id);
        await destination.press('Enter');
        await expect(destination).toHaveValue('Operations');
        const delay = section.locator('#workflow-timeout-ticket_urgent');
        const timing = section.getByRole('region', {
          name: text('notificationTiming'),
          exact: true,
        });
        await delay.fill('۳');
        await section.locator('#workflow-timeout-ticket_urgent-unit').selectOption('hours');
        const units = (value: number, unit: 'day' | 'hour') =>
          new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
        await expect(timing).toContainText(
          text('firstAtBreach').replace('{duration}', units(2, 'day'))
        );
        await expect(timing).toContainText(
          text('priorityEscalationTiming').replace('{duration}', units(2, 'day'))
        );
        await delay.fill('۴۹');
        await expect(timing).toContainText(
          text('priorityEscalationTiming').replace('{duration}', units(49, 'hour'))
        );
        await section.locator('#workflow-condition').selectOption('sla_breached');
        await section.locator('#workflow-notification').selectOption('escalation');
        await expect(timing).toContainText(text('firstAtEscalation'));
        await expect(timing).toContainText(
          text('breachEscalationTiming').replace('{duration}', units(49, 'hour'))
        );
        await delay.fill('0');
        await expect(timing).toHaveCount(0);
        await save.click();
        await expect(delay).toBeFocused();
        await expect(delay).toHaveAccessibleDescription(durationError('hours', 8760));
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(writes).toHaveLength(0);
        await delay.fill('۳');
        await section.locator('#workflow-condition').selectOption('ticket_priority');
        await section.locator('#workflow-notification').selectOption('breach');
        const preview = section.getByRole('region', { name: text('reviewCurrent'), exact: true });
        await expect(preview.getByText(text('from'), { exact: true })).toBeVisible();
        await expect(preview.getByText(text('to'), { exact: true })).toBeVisible();
        await save.click();
        const dialog = page.getByRole('dialog'),
          confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
        await expect(
          dialog.getByRole('heading', { name: text('reviewChanges'), exact: true })
        ).toBeFocused();
        await expect(dialog).toContainText(`${text('role')} · Reviewer`);
        await expect(dialog).toContainText(`${text('team')} · Operations`);
        await expect(hours).toBeDisabled();
        await dialog.locator('#team-step-up-password').fill('test-only');
        await confirm.click();
        await expect(dialog).toHaveCount(0);
        expect(view.policy.ticket_urgent).toEqual({
          hours: 48,
          notification: 'breach',
          email: false,
          escalation: {
            condition: 'ticket_priority',
            from: { kind: 'role', id: 'reviewer' },
            to: { kind: 'team', id: view.teams[0]!.id },
            afterHours: 3,
            email: false,
          },
        });
        expect(view.policy.ticket_low).toBeNull();
        expect(view.version).toBe(1);
        await expect(section.getByRole('status')).toHaveText(text('saved'));
        expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true
        );
        await section.locator('#workflow-condition').focus();
        await page.keyboard.press('Tab');
        await expect(section.locator('#workflow-from')).toBeFocused();
        if (width === 390) {
          await section.locator('#workflow-from').scrollIntoViewIfNeeded();
          await page.screenshot({
            path: info.outputPath(`workflows-${locale}-${dark ? 'dark' : 'light'}.png`),
          });
        }
        await hours.fill('3');
        mismatch = true;
        await save.click();
        await expect(dialog.getByText(text('threshold'), { exact: true })).toBeVisible();
        await expect(dialog.getByText(text('to'), { exact: true })).toHaveCount(0);
        await dialog.locator('#team-step-up-password').fill('test-only');
        await confirm.click();
        await expect(confirm).toBeDisabled();
        await expect(section).toContainText(text('unverified'));
        await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
        await expect(save).toBeDisabled();
        await section.getByRole('button', { name: text('reset'), exact: true }).click();
        await expect(hours).toHaveValue('2');
        expect(writes).toHaveLength(2);
        denied = true;
        await section.getByRole('button', { name: text('refresh'), exact: true }).click();
        await expect(hours).toHaveCount(0);
        await expect(section).toContainText(text('forbidden'));
      });
