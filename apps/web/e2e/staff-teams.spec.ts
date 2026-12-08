import { fullNavigation } from './navigation-fixture';
import { test, expect } from './coverage-fixture';
import { DEFAULT_STAFF_ASSIGNMENT_RULES, type StaffAssignmentRules } from '@barghsa/shared/admin';
import { tStaffTeams as t } from '@barghsa/i18n/staff-team-forms';
import { approveRiskConfirmation } from './confirmation-fixture';
import { staffTeamReviewText } from '../src/components/staff-team-review-text';
const id = '11111111-1111-4111-8111-111111111111';
for (const locale of ['en', 'fa'] as const)
  test(`staff team and routing changes survive confirmation and failure (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'admin',
          isStaff: true,
          navigation: fullNavigation('staff'),
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    const text =
      locale === 'fa'
        ? {
            name: 'نام تیم',
            search: 'جستجوی کارکنان',
            save: 'ذخیره تیم',
            confirm: 'تأیید',
            password: 'رمز عبور خود را تأیید کنید',
            edit: 'ویرایش تیم',
            remove: 'حذف تیم',
            rules: 'ذخیره قوانین تخصیص',
            team: 'تیم مسئول',
            strategy: 'روش انتخاب عضو',
          }
        : {
            name: 'Team name',
            search: 'Search staff',
            save: 'Save team',
            confirm: 'Confirm',
            password: 'Confirm your password',
            edit: 'Edit team',
            remove: 'Delete team',
            rules: 'Save assignment rules',
            team: 'Assigned team',
            strategy: 'Member selection',
          };
    let teams: Array<{ id: string; name: string; memberUserIds: string[]; isActive: boolean }> = [],
      verified = false,
      fail = false;
    let rules = structuredClone(DEFAULT_STAFF_ASSIGNMENT_RULES);
    const bodies: unknown[] = [];
    await page.route('**/api/admin/staff-teams/members?*', (route) => {
      const member = { id: 'staff-a', name: 'Support Alice' };
      const teamId = new URL(route.request().url()).searchParams.get('teamId');
      const selected = teams.find((team) => team.id === teamId)?.memberUserIds.includes(member.id);
      return route.fulfill({
        json: { items: [member], selected: selected ? [member] : [], hasMore: false },
      });
    });
    await page.route('**/api/admin/staff-teams', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: teams });
      bodies.push(route.request().postDataJSON());
      if (!verified) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
      teams = [{ id, ...route.request().postDataJSON(), isActive: true }];
      return route.fulfill({ status: 201, json: teams[0] });
    });
    await page.route(`**/api/admin/staff-teams/${id}`, (route) => {
      if (route.request().method() === 'GET') {
        const [team] = teams;
        return route.fulfill(team ? { json: team } : { status: 404, json: {} });
      }
      if (fail) return route.fulfill({ status: 500, json: {} });
      if (route.request().method() === 'DELETE') teams = [];
      else teams = [{ ...teams[0], ...route.request().postDataJSON() }];
      return route.fulfill({
        json: route.request().method() === 'DELETE' ? { deleted: true } : teams[0],
      });
    });
    await page.route('**/api/admin/config/assignment-rules', (route) => {
      if (route.request().method() === 'PUT') rules = route.request().postDataJSON();
      return route.fulfill({ json: rules });
    });
    await page.route('**/api/auth/step-up', (route) => {
      verified = true;
      return route.fulfill({ json: { verified: true } });
    });
    await page.goto('/admin/staff-teams/new');
    await expect(page.locator('section').first()).toHaveAttribute(
      'dir',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await page.getByLabel(text.name, { exact: true }).fill('Support');
    await page
      .getByRole('button', {
        name: t('admin.teams.addMember', locale).replace('{name}', 'Support Alice'),
        exact: true,
      })
      .click();
    await page.getByRole('button', { name: text.save, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const review = dialog.getByTestId('staff-team-save-review');
    await expect(review.getByText(t('admin.teams.noLead', locale), { exact: true })).toBeVisible();
    await expect(
      review.getByRole('list', { name: staffTeamReviewText('reviewMembers', locale), exact: true })
    ).toHaveText('Support Alice');
    expect(bodies).toHaveLength(0);
    await dialog.getByRole('button', { name: text.confirm, exact: true }).click();
    await dialog.getByLabel(text.password).fill('Test-only-password');
    await dialog.getByRole('button', { name: text.confirm, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toEqual(bodies[1]);
    expect(teams[0].memberUserIds).toEqual(['staff-a']);
    await page.getByRole('link', { name: 'Support', exact: true }).click();
    await page.getByRole('link', { name: text.edit, exact: true }).click();
    await page.getByLabel(text.name, { exact: true }).fill('Support revised');
    fail = true;
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await dialog.getByRole('button', { name: text.confirm, exact: true }).click();
    const unverified = t('admin.teams.unverified', locale);
    const confirm = dialog.getByRole('button', { name: text.confirm, exact: true });
    await expect(dialog.getByRole('alert').filter({ hasText: unverified })).toBeVisible();
    await expect(confirm).toBeDisabled();
    expect(teams[0].name).toBe('Support');
    fail = false;
    await dialog
      .getByRole('button', { name: t('admin.teams.refresh', locale), exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel(text.name, { exact: true })).toHaveValue('Support revised');
    await page.getByRole('button', { name: text.save, exact: true }).click();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(teams[0].name).toBe('Support revised');
    await page.goto('/admin/staff-teams/assignment');
    await page.getByLabel(text.team, { exact: true }).first().click();
    await page.getByRole('option', { name: 'Support revised', exact: true }).click();
    await page.getByLabel(text.strategy, { exact: true }).first().selectOption('load');
    await page.getByRole('button', { name: text.rules, exact: true }).click();
    await dialog.getByRole('button', { name: text.confirm, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(rules.ticket).toEqual({ teamId: id, strategy: 'load' });
    await page.goto(`/admin/staff-teams/${id}`);
    await page.getByRole('button', { name: text.remove, exact: true }).click();
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(teams).toEqual([]);
    await page.goto('/admin/staff-teams/assignment');
    const unavailable = page.getByLabel(text.team, { exact: true }).first();
    await expect(unavailable).toHaveValue(t('admin.teams.unavailableTeam', locale));
    await expect(unavailable).toHaveAccessibleDescription(
      new RegExp(t('admin.teams.replacePrimary', locale))
    );
  });

test('denied team settings show a retry without mutation controls', async ({ page }) => {
  await page.route('**/api/**', (route) => route.fulfill({ status: 403, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'admin',
        isStaff: true,
        navigation: fullNavigation('staff'),
        operatingContext: 'staff',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
  await page.goto('/admin/staff-teams');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
});

for (const locale of ['en', 'fa'] as const) {
  test(`fallback priorities reorder, survive failed saves and clear on manual selection (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({
        json: {
          userId: 'admin',
          isStaff: true,
          navigation: fullNavigation('staff'),
          operatingContext: 'staff',
          canSwitchContext: false,
          requiresTosAcceptance: false,
        },
      })
    );
    const first = '11111111-1111-4111-8111-111111111111';
    const second = '22222222-2222-4222-8222-222222222222';
    const third = '33333333-3333-4333-8333-333333333333';
    const teams = [first, second, third].map((teamId, index) => ({
      id: teamId,
      name: ['Alpha', 'Beta', 'Gamma'][index],
      description: null,
      memberUserIds: [],
      skillTags: [],
      isActive: true,
    }));
    let rules: StaffAssignmentRules = {
      ...structuredClone(DEFAULT_STAFF_ASSIGNMENT_RULES),
      ticket: { teamId: first, strategy: 'load' },
    };
    let fail = true;
    let stall = false;
    const writes: unknown[] = [];
    await page.clock.install();
    await page.route('**/api/admin/staff-teams', (route) => route.fulfill({ json: teams }));
    await page.route('**/api/admin/staff-teams/members?*', (route) =>
      route.fulfill({ json: { items: [], selected: [], hasMore: false } })
    );
    await page.route('**/api/admin/config/assignment-rules', (route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        writes.push(body);
        if (fail) return route.fulfill({ status: 503, json: {} });
        if (stall) return;
        rules = body;
      }
      return route.fulfill({ json: rules });
    });
    await page.goto('/admin/staff-teams/assignment');
    await expect(
      page.locator('main').getByRole('button', {
        name: t('admin.teams.refreshRules', locale),
        exact: true,
      })
    ).toHaveCount(1);
    const add = page
      .getByRole('combobox', {
        name: t('admin.teams.addFallback', locale),
        exact: true,
      })
      .first();
    const rank = (value: number) => new Intl.NumberFormat(locale).format(value);
    const save = page.getByRole('button', {
      name: locale === 'fa' ? 'ذخیره قوانین تخصیص' : 'Save assignment rules',
      exact: true,
    });
    const movePriority = (direction: 'moveUp' | 'moveDown', value: number) =>
      page.getByRole('button', {
        name: `${t(`admin.teams.${direction}`, locale)} ${rank(value)}`,
        exact: true,
      });
    const primary = page.locator('#team-ticket');
    await expect(primary).toHaveValue('Alpha');
    await primary.click();
    await page.getByRole('option', { name: 'Alpha', exact: true }).click();
    rules = { ...rules, consultation: { teamId: first, strategy: 'round_robin' } };
    await page
      .getByRole('button', { name: t('admin.teams.refreshRules', locale), exact: true })
      .click();
    await expect(page.locator('#team-consultation')).toHaveValue('Alpha');
    await expect(add).toHaveValue('');
    await add.click();
    await expect(page.getByRole('option', { name: 'Alpha', exact: true })).toHaveCount(0);
    await add.fill('missing');
    await expect(
      page.getByText(t('admin.teams.noMatchingTeams', locale), { exact: true })
    ).toBeVisible();
    await add.fill('gam');
    await expect(page.getByRole('option')).toHaveCount(1);
    await add.press('Enter');
    await expect(page.locator('#fallback-team-ticket-2')).toHaveValue('Gamma');
    await expect(page.locator('#fallback-strategy-ticket-2')).toBeFocused();
    await add.click();
    await page.getByRole('option', { name: 'Beta', exact: true }).click();
    await expect(add).toBeDisabled();
    await page.locator('#fallback-strategy-ticket-3').selectOption('expertise');
    await movePriority('moveUp', 3).click();
    await expect(page.locator('#fallback-team-ticket-2')).toHaveValue('Beta');
    await movePriority('moveDown', 2).click();
    await movePriority('moveUp', 2).click();
    await expect(page.locator('#team-ticket')).toHaveValue('Gamma');
    await movePriority('moveDown', 1).click();
    await expect(page.locator('#team-ticket')).toHaveValue('Alpha');
    await page
      .getByRole('button', {
        name: `${t('admin.teams.removeFallback', locale)} ${rank(2)}`,
        exact: true,
      })
      .click();
    await expect(page.locator('#fallback-team-ticket-2')).toHaveValue('Beta');
    await expect(page.locator('#fallback-strategy-ticket-2')).toHaveValue('expertise');
    const consultationToggle = page.locator('[data-rule-toggle=consultation]');
    await consultationToggle.press('Enter');
    await expect(page.locator('#strategy-consultation')).toBeVisible();
    for (const select of await page.locator('form select').all())
      await expect(select).toHaveAccessibleName(/.+/);
    await consultationToggle.press('Enter');
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Alpha');
    await expect(dialog).toContainText('Beta');
    await expect(dialog).not.toContainText('Gamma');
    const confirm = dialog.getByRole('button', {
      name: locale === 'fa' ? 'تأیید' : 'Confirm',
      exact: true,
    });
    await confirm.click();
    const refresh = dialog.getByRole('button', {
      name: t('admin.teams.refreshRules', locale),
      exact: true,
    });
    const unverified = dialog
      .getByRole('alert')
      .filter({ hasText: t('admin.teams.unverified', locale) });
    await expect(unverified).toBeVisible();
    await expect(confirm).toBeDisabled();
    expect(rules.ticket.fallbacks).toBeUndefined();
    expect(writes).toHaveLength(1);
    fail = false;
    await refresh.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#fallback-strategy-ticket-2')).toHaveValue('expertise');
    stall = true;
    await save.click();
    await confirm.click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(refresh).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(unverified).toBeVisible();
    await expect(confirm).toBeDisabled();
    expect(rules.ticket.fallbacks).toBeUndefined();
    await refresh.click();
    await expect(dialog).toHaveCount(0);
    stall = false;
    await save.click();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(3);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[2]).toEqual(writes[0]);
    expect(rules.ticket).toEqual({
      teamId: first,
      strategy: 'load',
      fallbacks: [{ teamId: second, strategy: 'expertise' }],
    });
    const saved = t('admin.teams.saved', locale);
    const savedStatus = page.locator('main').getByRole('status').filter({ hasText: saved });
    await expect(savedStatus).toHaveText(saved);
    await page.locator('#fallback-strategy-ticket-2').selectOption('load');
    await expect(savedStatus).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#fallback-team-ticket-2')).toHaveValue('Beta');
    await page.locator('#team-ticket').click();
    await page.getByRole('option', { name: t('admin.teams.manual', locale), exact: true }).click();
    await expect(page.locator('#fallback-team-ticket-2')).toHaveCount(0);
    await save.click();
    const review = dialog.getByTestId('assignment-review');
    const current = review.getByRole('group', {
      name: t('admin.teams.routingCurrent', locale),
      exact: true,
    });
    const proposed = review.getByRole('group', {
      name: t('admin.teams.routingProposed', locale),
      exact: true,
    });
    await expect(current.getByRole('listitem')).toHaveCount(2);
    await expect(proposed).toContainText(t('admin.teams.manual', locale));
    await expect(proposed.getByRole('listitem')).toHaveCount(0);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(rules.ticket).toEqual({ teamId: null, strategy: 'load' });
  });
}
