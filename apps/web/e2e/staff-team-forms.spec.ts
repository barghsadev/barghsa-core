import { checkRoutePresentation } from './route-presentation';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tStaffTeams as t } from '@barghsa/i18n/staff-team-forms';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import { staffTeamReviewText } from '../src/components/staff-team-review-text';
import {
  staffTeam,
  staffTeamId,
  staffMember,
  staffRoutingRules,
} from '../src/test/staff-directory-fixtures';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });

for (const locale of ['en', 'fa'] as const)
  for (const mode of ['create', 'edit', 'assignment'] as const) {
    test(`staff ${mode} confirms before leaving an unfinished draft (${locale})`, async ({
      page,
    }) => {
      await setupCatalogueForms(page, locale, false);
      const text = (key: string) => t(`admin.teams.${key}`, locale);
      const directory = '/admin/staff-teams';
      const saved = `${directory}/${staffTeamId}`;
      const path =
        mode === 'create'
          ? `${directory}/new`
          : mode === 'edit'
            ? `${saved}/edit`
            : `${directory}/assignment`;
      const destination = mode === 'edit' ? saved : directory;
      const heading = mode === 'edit' ? staffTeam.name : text('title');
      const writes: string[] = [];
      for (const [endpoint, json] of [
        [`/api${directory}`, [staffTeam]],
        [`/api${saved}`, staffTeam],
        ['/api/admin/config/assignment-rules', staffRoutingRules],
      ] as const) {
        await page.route(
          (url) => url.pathname === endpoint,
          (route) => {
            if (route.request().method() !== 'GET') writes.push(route.request().method());
            return route.fulfill({ json });
          }
        );
      }
      await page.route('**/api/admin/staff-teams/members?*', (route) =>
        route.fulfill({
          json: {
            items: [staffMember],
            selected: mode === 'edit' ? [staffMember] : [],
            hasMore: false,
          },
        })
      );
      await page.goto(path);
      const main = page.getByRole('main');
      const form = main.getByRole('form', {
        name: text(mode === 'create' ? 'new' : mode === 'edit' ? 'edit' : 'rules'),
        exact: true,
      });
      const cancel = form.getByRole('link', {
        name: confirmationText('cancel', locale),
        exact: true,
      });
      const name = form.locator('#staff-team-name');
      const primary = form.locator('#team-ticket');
      const strategy = form.locator('#strategy-ticket');
      const restore = form.getByRole('button', { name: text('restoreAutomatic'), exact: true });
      const saveRules = form.getByRole('button', { name: text('saveRules'), exact: true });
      const note = locale === 'fa' ? 'تیم فاکتورها' : 'Invoice team';
      if (mode === 'assignment') {
        await primary.click();
        await page.getByRole('option', { name: staffTeam.name, exact: true }).click();
        await strategy.selectOption('expertise');
        await primary.click();
        await page.getByRole('option', { name: text('manual'), exact: true }).click();
        await expect(restore).toBeVisible();
        await expect(saveRules).toBeDisabled();
        await expect(
          form.getByRole('status').filter({ hasText: text('routingHiddenDraft') })
        ).toBeVisible();
      } else {
        if (mode === 'edit') await expect(name).toHaveValue(staffTeam.name);
        await name.fill(note);
      }
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const stay = dialog.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      await cancel.click();
      await expect(stay).toBeFocused();
      await stay.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(path);
      if (mode === 'assignment') {
        await restore.click();
        await expect(primary).toHaveValue(staffTeam.name);
        await expect(strategy).toHaveValue('expertise');
        await expect(saveRules).toBeEnabled();
      } else {
        await expect(name).toHaveValue(note);
      }

      await main
        .getByRole('navigation', { name: text('title'), exact: true })
        .getByRole('link', { name: heading, exact: true })
        .click();
      await expect(stay).toBeFocused();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await expect(page).toHaveURL(destination);
      await expect(
        main.getByRole('heading', { name: heading, level: 1, exact: true })
      ).toBeVisible();
      await page.goBack();
      if (mode === 'assignment') {
        await expect(primary).toHaveValue(text('manual'));
        await expect(restore).toHaveCount(0);
      } else {
        await expect(name).toHaveValue(mode === 'edit' ? staffTeam.name : '');
      }
      await cancel.click();
      await expect(page).toHaveURL(destination);
      await expect(dialog).toHaveCount(0);
      expect(writes).toEqual([]);
    });
  }

for (const locale of ['en', 'fa'] as const)
  test(`team editors distinguish members with the same name (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const text = (key: string) => t(`admin.teams.${key}`, locale);
    const name = locale === 'fa' ? 'سارا احمدی' : 'Sara Ahmadi';
    const first = { ...staffMember, name };
    const second = { ...first, id: '44444444-4444-4444-8444-444444444444' };
    const memberLabel = (id: string) =>
      `${name} · ${text('memberReferenceEnding').replace('{id}', id.slice(-8))}`;
    const writes: unknown[] = [];
    await page.route('**/api/admin/staff-teams', (route) => {
      if (route.request().method() !== 'GET') writes.push(route.request().postDataJSON());
      return route.fulfill({ json: [staffTeam] });
    });
    await page.route(`**/api/admin/staff-teams/${staffTeamId}`, (route) => {
      if (route.request().method() !== 'GET') writes.push(route.request().postDataJSON());
      return route.fulfill({ json: staffTeam });
    });
    await page.route('**/api/admin/staff-teams/members?*', (route) =>
      route.fulfill({
        json: {
          items: [first, second],
          selected: new URL(route.request().url()).searchParams.has('teamId') ? [first] : [],
          hasMore: false,
        },
      })
    );

    for (const mode of ['create', 'edit'] as const) {
      await page.goto(
        mode === 'create' ? '/admin/staff-teams/new' : `/admin/staff-teams/${staffTeamId}/edit`
      );
      const form = page.locator('form').filter({ has: page.locator('#staff-team-name') });
      const add = (id: string) =>
        form.getByRole('button', {
          name: text('addMember').replace('{name}', memberLabel(id)),
          exact: true,
        });
      if (mode === 'create') {
        await form.locator('#staff-team-name').fill('Review team');
        await expect(add(first.id)).toBeVisible();
        await add(first.id).click();
      }
      await expect(add(second.id)).toContainText(second.id.slice(-8));
      await add(second.id).click();
      const members = form.getByRole('list', { name: text('selected'), exact: true });
      for (const id of [first.id, second.id]) {
        await expect(members.getByText(id.slice(-8), { exact: false })).toBeVisible();
        await expect(
          members.getByRole('button', { name: `${text('remove')} ${memberLabel(id)}`, exact: true })
        ).toBeVisible();
      }
      const lead = form.getByRole('combobox', { name: text('lead'), exact: true });
      await lead.fill(second.id);
      await page.getByRole('option', { name: memberLabel(second.id), exact: true }).click();
      await expect(lead).toHaveValue(memberLabel(second.id));
      await form.getByRole('button', { name: text('saveTeam'), exact: true }).click();
      const review = page.getByTestId('staff-team-save-review');
      await expect(review.getByText(memberLabel(first.id), { exact: true }).first()).toBeVisible();
      await expect(review.getByText(memberLabel(second.id), { exact: true }).first()).toBeVisible();
      expect(writes).toEqual([]);
      await page
        .getByRole('dialog')
        .getByRole('button', { name: workspaceText('team.cancel', locale), exact: true })
        .click();
      await expect(lead).toHaveValue(memberLabel(second.id));
    }
  });

for (const locale of ['en', 'fa'] as const)
  test(`changed staff membership blocks the stale team draft until it is reset (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, false);
    const text = (key: string) => t(`admin.teams.${key}`, locale);
    const currentMember = {
      ...staffMember,
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Current member',
    };
    const replacement = {
      ...staffMember,
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Replacement member',
    };
    let listedTeam = staffTeam;
    let memberReads = 0;
    const writes: unknown[] = [];
    await page.route('**/api/admin/staff-teams', (route) => route.fulfill({ json: [listedTeam] }));
    await page.route('**/api/admin/staff-teams/members?*', (route) => {
      const editing = new URL(route.request().url()).searchParams.get('teamId');
      if (editing) memberReads++;
      const selected = editing ? [currentMember] : [];
      return route.fulfill({
        json: { items: [...selected, replacement], selected, hasMore: false },
      });
    });
    await page.route('**/api/admin/config/assignment-rules', (route) =>
      route.fulfill({ json: staffRoutingRules })
    );
    await page.route(`**/api/admin/staff-teams/${staffTeamId}`, (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: listedTeam });
      writes.push(route.request().postDataJSON());
      return route.fulfill({ status: 409, json: {} });
    });
    await page.goto(`/admin/staff-teams/${staffTeamId}/edit`);
    const form = page.locator('form').filter({ has: page.locator('#staff-team-name') });
    const description = page.locator('#staff-team-description');
    const descriptionToggle = form
      .locator('details')
      .filter({ has: description })
      .locator('summary');
    const save = form.getByRole('button', { name: text('saveTeam'), exact: true });
    const retry = form.getByRole('button', { name: text('memberRetry'), exact: true });
    const selected = form.getByRole('list', { name: text('selected') });
    await expect(description).toBeHidden();
    await expect(descriptionToggle).toHaveAccessibleDescription(staffTeam.description);
    await descriptionToggle.press('Enter');
    const draftDescription = 'Keep unsent team description';
    const number = new Intl.NumberFormat(locale);
    const descriptionHelp = `${text('descriptionExample')} ${number.format(draftDescription.length)} / ${number.format(2000)}`;
    const pasted = 'Coordinate meter and invoice requests. '.repeat(60).slice(0, 2000) + ' END';
    await description.fill('');
    await page.keyboard.insertText(pasted);
    await expect(description).toHaveValue(pasted);
    await expect(description).toHaveAttribute('aria-invalid', 'true');
    await expect(
      form.getByRole('alert').filter({ hasText: text('invalidDescription') })
    ).toBeVisible();
    await description.fill(draftDescription);
    await expect(description).toHaveAccessibleDescription(descriptionHelp);
    await expect.poll(() => memberReads).toBe(1);
    await expect(retry).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(selected.getByText(loadingText('recordUnavailable', locale))).toBeVisible();
    await expect(selected.getByText(text('loading'))).toHaveCount(0);
    expect(writes).toEqual([]);

    listedTeam = { ...staffTeam, memberUserIds: [currentMember.id], leadUserId: currentMember.id };
    await page.getByRole('button', { name: text('refresh'), exact: true }).click();
    await expect(form.getByText(text('staleTeam'))).toBeVisible();
    await expect.poll(() => memberReads).toBe(2);
    await expect(retry).toHaveCount(0);
    await expect(description).toHaveValue(draftDescription);
    await expect(description).toHaveAccessibleDescription(descriptionHelp);
    await expect(save).toBeDisabled();
    await expect(form.locator('#staff-team-lead')).toBeDisabled();
    await form.getByRole('button', { name: text('resetTeam'), exact: true }).click();
    await expect(form.locator('#staff-team-lead')).toHaveValue(currentMember.name);
    await expect(selected.getByText(currentMember.name)).toBeVisible();
    await expect(save).toBeEnabled();
    expect(writes).toEqual([]);
    await form
      .getByRole('button', { name: `${text('remove')} ${currentMember.name}`, exact: true })
      .click();
    await form
      .getByRole('button', {
        name: text('addMember').replace('{name}', replacement.name),
        exact: true,
      })
      .click();
    const lead = form.getByRole('combobox', { name: text('lead'), exact: true });
    await lead.click();
    await lead.fill(replacement.name);
    await page.getByRole('option', { name: replacement.name, exact: true }).click();
    await form.getByRole('button', { name: `${text('remove')} finance`, exact: true }).click();
    await form.locator('#staff-team-skill').selectOption('invoice');
    await save.click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: staffTeamReviewText('reviewTeamTitle', locale) })
    ).toBeFocused();
    const review = dialog.getByTestId('staff-team-save-review');
    for (const [key, value] of [
      ['reviewMembersAdded', replacement.name],
      ['reviewMembersRemoved', currentMember.name],
      ['reviewSkillsAdded', text('skill.invoice')],
      ['reviewSkillsRemoved', 'finance'],
    ] as const) {
      await expect(
        review.getByRole('list', { name: staffTeamReviewText(key, locale), exact: true })
      ).toHaveText(value);
    }
    await dialog
      .getByRole('button', { name: workspaceText('team.cancel', locale), exact: true })
      .click();
    await expect(lead).toHaveValue(replacement.name);
    expect(writes).toEqual([]);
  });

for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`team fields, membership, lead and captured step-up (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const text = (key: string) => t(`admin.teams.${key}`, locale);
      let saved = structuredClone(staffTeam),
        verified = false,
        invalid = true;
      const writes: unknown[] = [];
      await page.route('**/api/admin/staff-teams', (route) => route.fulfill({ json: [saved] }));
      await page.route('**/api/admin/staff-teams/members?*', (route) =>
        route.fulfill({ json: { items: [staffMember], selected: [staffMember], hasMore: false } })
      );
      await page.route('**/api/admin/config/assignment-rules', (route) =>
        route.fulfill({ json: staffRoutingRules })
      );
      await page.route(`**/api/admin/staff-teams/${staffTeamId}`, (route) => {
        if (route.request().method() === 'GET') return route.fulfill({ json: saved });
        const body = route.request().postDataJSON();
        writes.push(body);
        if (!verified)
          return route.fulfill({
            status: 403,
            json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } },
          });
        if (invalid)
          return route.fulfill({
            status: 400,
            json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['tags'] } },
          });
        saved = { ...saved, ...body };
        return route.fulfill({ json: saved });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return route.fulfill({ json: { verified: true } });
      });
      await page.goto(`/admin/staff-teams/${staffTeamId}/edit`);
      await expect(page.locator('#staff-team-name')).toHaveValue(staffTeam.name);
      await expect
        .poll(() => page.locator('html').evaluate((element) => element.classList.contains('dark')))
        .toBe(dark);
      await checkRoutePresentation(page, test.info(), locale);
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: 844 });
      for (const field of ['#staff-team-lead', '#staff-team-name']) {
        const control = page.locator(field);
        await expect(control).toBeVisible();
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await page.setViewportSize(viewport);
      const form = page.locator('form').filter({ has: page.locator('#staff-team-name') });
      const name = page.locator('#staff-team-name'),
        tags = page.locator('#staff-team-tags');
      const skills = form.getByRole('list', { name: text('chosenSkills'), exact: true });
      const skill = page.locator('#staff-team-skill');
      const save = form.getByRole('button', { name: text('saveTeam'), exact: true });
      await name.fill(' ');
      await save.click();
      await expect(name).toBeFocused();
      await expect(name).toHaveAttribute('aria-invalid', 'true');
      expect(writes).toEqual([]);
      await name.fill(' Finance updated ');
      await tags.fill('finance');
      await save.click();
      await expect(tags).toBeFocused();
      await expect(tags).toHaveAttribute('aria-invalid', 'true');
      await skills
        .getByRole('button', { name: `${text('remove')} finance`, exact: true })
        .press('Enter');
      await expect(tags).toBeFocused();
      await tags.fill('');
      await skill.selectOption('invoice');
      await expect(skills.getByText(text('skill.invoice'), { exact: true })).toBeVisible();
      await expect(skill.locator('option[value=invoice]')).toBeDisabled();
      await tags.fill(' internal، escalated ');
      await tags.press('Enter');
      await expect(tags).toHaveValue('');
      await expect(skills.getByText('internal', { exact: true })).toBeVisible();
      await expect(skills.getByText('escalated', { exact: true })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const leadPicker = form.getByRole('combobox', { name: text('lead'), exact: true });
      await expect(leadPicker).toHaveValue(staffMember.name);
      await expect(leadPicker).toHaveAccessibleDescription(text('leadHelp'));
      const search = form.locator('#staff-team-search');
      await search.focus();
      await page.keyboard.press('Tab');
      await expect(
        form.getByRole('button', { name: `${text('remove')} ${staffMember.name}`, exact: true })
      ).toBeFocused();
      const add = form.getByRole('button', {
        name: text('addMember').replace('{name}', staffMember.name),
        exact: true,
      });
      const remove = form.getByRole('button', {
        name: `${text('remove')} ${staffMember.name}`,
        exact: true,
      });
      await expect(add).toHaveCount(0);
      await remove.press('Enter');
      await expect(leadPicker).toHaveValue(text('leaveLeadUnassigned'));
      await expect(leadPicker).toBeDisabled();
      await expect(search).toBeFocused();
      await expect(add).toBeVisible();
      const { width, height } = (await add.boundingBox())!;
      expect(width).toBeGreaterThanOrEqual(44);
      expect(height).toBeGreaterThanOrEqual(44);
      await add.press('Enter');
      await expect(add).toHaveCount(0);
      await expect(search).toBeFocused();
      await search.press('Enter');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toEqual([]);
      await leadPicker.click();
      await leadPicker.fill('No matching name');
      await expect(page.getByText(text('noMatchingLead'), { exact: true })).toBeVisible();
      await leadPicker.fill(staffMember.name.slice(0, -2));
      await expect(page.getByRole('option')).toHaveCount(1);
      await leadPicker.press('Enter');
      await expect(leadPicker).toHaveValue(staffMember.name);
      expect(writes).toEqual([]);
      await tags.fill(' finance, billing ');
      await save.click();
      let dialog = page.getByRole('dialog');
      await expect(dialog.getByText(staffTeam.description, { exact: true })).toBeVisible();
      await expect(dialog.getByText(text('skill.invoice'), { exact: true })).toBeVisible();
      const lead = dialog
        .locator('dl > div')
        .filter({ has: page.getByText(text('lead'), { exact: true }) });
      await expect(lead.locator('dd')).toHaveText(staffMember.name);
      await expect(page.locator('#team-ticket')).toHaveCount(0);
      await dialog.locator('button[type=submit]').click();
      await dialog.locator('input[type=password]').fill('synthetic-password');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      await expect(tags).toBeFocused();
      await expect(tags).toHaveValue(' finance, billing ');
      invalid = false;
      await save.click();
      dialog = page.getByRole('dialog');
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(3);
      expect(writes[0]).toEqual(writes[1]);
      expect(writes[1]).toEqual(writes[2]);
      expect(saved).toMatchObject({
        name: 'Finance updated',
        skillTags: ['invoice', 'internal', 'escalated', 'finance', 'billing'],
        leadUserId: staffMember.id,
        memberUserIds: [staffMember.id],
      });
      await expect(tags).toHaveValue('');
      await page.reload();
      await expect(tags).toHaveValue('');
      await expect(skills.getByText('finance', { exact: true })).toBeVisible();
      await expect(skills.getByText(text('skill.invoice'), { exact: true })).toBeVisible();
      await page.evaluate(async () => {
        const animations = [...document.querySelectorAll('[data-sonner-toast]')].flatMap((notice) =>
          notice.getAnimations()
        );
        await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
      });
      const result = await new AxeBuilder({ page })
        .include('section')
        .withTags(['wcag2a', 'wcag2aa'])
        .analyze();
      expect(result.violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (locale === 'fa' && dark && info.project.name === 'mobile-safari') {
        await page.setViewportSize({ width: 390, height: 1800 });
        await form.screenshot({ path: '/tmp/barghsa-staff-team-form-fa-dark.png' });
      }
    });
    test(`team and routing stale drafts, unverified receipts and priority recovery (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      const text = (key: string) => t(`admin.teams.${key}`, locale);
      const alternate = '33333333-3333-4333-8333-333333333333';
      let team = structuredClone(staffTeam),
        rules = structuredClone(staffRoutingRules);
      let fail = false,
        malformed = false,
        wrongReceipt = true,
        invalidRule = false,
        denied = false;
      const bodies: unknown[] = [];
      await page.route('**/api/admin/staff-teams', (route) =>
        route.fulfill({ json: [team, { ...staffTeam, id: alternate, name: 'Fallback team' }] })
      );
      await page.route('**/api/admin/staff-teams/members?*', (route) =>
        route.fulfill({ json: { items: [staffMember], selected: [staffMember], hasMore: false } })
      );
      await page.route('**/api/admin/config/assignment-rules', (route) => {
        if (route.request().method() === 'GET')
          return route.fulfill({
            status: denied ? 403 : fail ? 503 : 200,
            json: malformed ? { ticket: {} } : rules,
          });
        const body = route.request().postDataJSON();
        bodies.push(body);
        if (invalidRule)
          return route.fulfill({
            status: 400,
            json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['consultationRule'] } },
          });
        if (wrongReceipt) return route.fulfill({ json: { ok: true } });
        rules = body;
        return route.fulfill({ json: rules });
      });
      await page.route(`**/api/admin/staff-teams/${staffTeamId}`, (route) =>
        route.fulfill({ json: team })
      );
      await page.goto(`/admin/staff-teams/${staffTeamId}/edit`);
      await page.locator('#staff-team-name').fill('Retained team');
      team = { ...team, name: 'Concurrent team' };
      await page.getByRole('button', { name: text('refresh'), exact: true }).click();
      await expect(page.locator('#staff-team-name')).toHaveValue('Retained team');
      await expect(page.locator('#staff-team-name')).toBeDisabled();
      await page.getByRole('button', { name: text('resetTeam'), exact: true }).click();
      await expect(page.locator('#staff-team-name')).toHaveValue('Concurrent team');
      await page.goto('/admin/staff-teams/assignment');
      const consultationToggle = page.locator('[data-rule-toggle=consultation]');
      const save = page.getByRole('button', { name: text('saveRules'), exact: true });
      await expect(save).toBeDisabled();
      await expect(page.getByText(text('routingNoChanges'), { exact: true })).toBeVisible();
      await expect(consultationToggle).toContainText(text('manual'));
      await expect(page.locator('#team-consultation')).toBeHidden();
      await consultationToggle.press('Enter');
      await page.locator('#team-consultation').click();
      await page.getByRole('option', { name: 'Concurrent team', exact: true }).click();
      await page
        .getByRole('group', { name: text('consultation'), exact: true })
        .getByRole('combobox', { name: text('addFallback'), exact: true })
        .click();
      await page.getByRole('option', { name: 'Fallback team', exact: true }).click();
      await page.locator('#fallback-strategy-consultation-2').selectOption('expertise');
      const primaryPicker = page.locator('#team-consultation');
      const restore = page.getByRole('button', { name: text('restoreAutomatic'), exact: true });
      const dialog = page.getByRole('dialog');
      await primaryPicker.click();
      await page.getByRole('option', { name: text('manual'), exact: true }).click();
      await expect(primaryPicker).toHaveAccessibleDescription(text('manualAssignmentHelp'));
      await expect(page.locator('#fallback-strategy-consultation-2')).toHaveCount(0);
      await expect(save).toBeDisabled();
      await expect(dialog).toHaveCount(0);
      await restore.press('Enter');
      await expect(primaryPicker).toBeFocused();
      await expect(primaryPicker).toHaveValue('Concurrent team');
      await expect(page.locator('#fallback-strategy-consultation-2')).toHaveValue('expertise');
      await primaryPicker.click();
      await page.getByRole('option', { name: text('manual'), exact: true }).click();
      await primaryPicker.click();
      await page.getByRole('option', { name: 'Concurrent team', exact: true }).click();
      await expect(page.locator('#fallback-strategy-consultation-2')).toHaveValue('expertise');
      await consultationToggle.press('Enter');
      await expect(consultationToggle).toContainText('Concurrent team');
      await expect(consultationToggle).toContainText(
        text('fallbackCount').replace('{count}', new Intl.NumberFormat(locale).format(1))
      );
      await expect(page.locator('#fallback-strategy-consultation-2')).toBeHidden();
      await consultationToggle.press('Enter');
      await expect(page.locator('#fallback-strategy-consultation-2')).toHaveValue('expertise');
      await save.click();
      await expect(
        dialog.getByRole('heading', { name: text('saveRules'), exact: true })
      ).toBeFocused();
      const review = dialog.getByTestId('assignment-review');
      const consultation = review.getByRole('region', { name: text('consultation'), exact: true });
      await expect(review.getByRole('region')).toHaveCount(1);
      const current = consultation.getByRole('group', {
        name: text('routingCurrent'),
        exact: true,
      });
      await expect(current).toContainText(text('manual'));
      const proposed = consultation.getByRole('group', {
        name: text('routingProposed'),
        exact: true,
      });
      const priorities = proposed.getByRole('listitem');
      await expect(priorities).toHaveCount(2);
      await expect(priorities.nth(0)).toContainText('Concurrent team');
      await expect(priorities.nth(1)).toContainText('Fallback team');
      await expect(priorities.nth(1)).toContainText(text('expertise'));
      await expect(consultation).toContainText(text('manualFallback'));
      expect(bodies).toEqual([]);
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await consultationToggle.press('Enter');
      await expect(page.locator('#team-consultation')).toBeHidden();
      invalidRule = true;
      await save.click();
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('#team-consultation')).toBeFocused();
      await expect(page.locator('#team-consultation')).toHaveAttribute('aria-invalid', 'true');
      await expect(page.locator('#fallback-strategy-consultation-2')).toHaveValue('expertise');
      expect(bodies).toHaveLength(1);
      invalidRule = false;
      await save.click();
      fail = true;
      await dialog.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await expect(dialog.locator('button[type=submit]')).toBeDisabled();
      fail = false;
      malformed = true;
      await dialog.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await expect(dialog.locator('button[type=submit]')).toBeDisabled();
      malformed = false;
      await dialog.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await expect(dialog.locator('button[type=submit]')).toBeEnabled();
      rules = { ...staffRoutingRules, consultation: { teamId: null, strategy: 'load' } };
      await dialog.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('#team-consultation')).toHaveValue('Concurrent team');
      await expect(save).toBeDisabled();
      await expect(page.getByRole('alert').filter({ hasText: text('staleRules') })).toBeVisible();
      await page.getByRole('button', { name: text('resetRules'), exact: true }).click();
      await page.locator('#team-consultation').click();
      await page.getByRole('option', { name: 'Concurrent team', exact: true }).click();
      await save.click();
      await dialog.locator('button[type=submit]').click();
      await expect(dialog).toContainText(text('unverified'));
      await expect(dialog.locator('button[type=submit]')).toBeDisabled();
      await dialog
        .getByRole('button', { name: locale === 'fa' ? 'انصراف' : 'Cancel', exact: true })
        .click();
      await expect(save).toBeDisabled();
      await page.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await page.getByRole('button', { name: text('resetRules'), exact: true }).click();
      await page.locator('#team-consultation').click();
      await page.getByRole('option', { name: 'Concurrent team', exact: true }).click();
      wrongReceipt = false;
      await save.click();
      await page.getByRole('dialog').locator('button[type=submit]').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(bodies).toHaveLength(3);
      expect(bodies[2]).toEqual({
        ...staffRoutingRules,
        consultation: { teamId: staffTeamId, strategy: 'load' },
      });
      await expect(page.locator('#team-consultation')).toHaveValue('Concurrent team');
      expect(
        (await new AxeBuilder({ page }).include('form:has(#team-consultation)').analyze())
          .violations
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (
        (locale === 'fa' && dark && info.project.name === 'mobile-safari') ||
        (locale === 'en' && !dark && info.project.name === 'chromium')
      )
        await page
          .locator('form')
          .filter({ has: page.locator('#team-consultation') })
          .screenshot({
            path: info.outputPath(
              `consultation-rules-${locale}-${dark ? 'dark' : 'light'}-${info.project.name}.png`
            ),
          });
      denied = true;
      await page.getByRole('button', { name: text('refreshRules'), exact: true }).click();
      await expect(page.locator('#staff-team-name')).toHaveCount(0);
      await expect(page.locator('#team-consultation')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
    });
  }

for (const locale of ['en', 'fa'] as const) {
  test(`repairing an inactive primary and missing fallback (${locale})`, async ({ page }) => {
    await setupCatalogueForms(page, locale, false);
    const text = (key: string) => t(`admin.teams.${key}`, locale);
    const inactive = { ...staffTeam, isActive: false };
    const replacement = {
      ...staffTeam,
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Support team',
    };
    const missing = '44444444-4444-4444-8444-444444444444';
    let rules = {
      ...staffRoutingRules,
      ticket: {
        teamId: inactive.id,
        strategy: 'load',
        fallbacks: [{ teamId: missing, strategy: 'round_robin' }],
      },
    };
    const writes: unknown[] = [];
    await page.route('**/api/admin/staff-teams', (route) =>
      route.fulfill({ json: [inactive, replacement] })
    );
    await page.route('**/api/admin/config/assignment-rules', (route) => {
      if (route.request().method() !== 'GET') {
        rules = route.request().postDataJSON();
        writes.push(rules);
      }
      return route.fulfill({ json: rules });
    });
    await page.goto('/admin/staff-teams/assignment');
    const primary = page.locator('#team-ticket');
    const fallback = page.locator('#fallback-team-ticket-2');
    const toggle = page.locator('[data-rule-toggle=ticket]');
    const save = page.getByRole('button', { name: text('saveRules'), exact: true });
    await expect(primary).toHaveValue(inactive.name);
    await expect(primary).toHaveAccessibleDescription(new RegExp(text('savedTeamInactive')));
    await expect(fallback).toHaveAccessibleDescription(new RegExp(text('savedTeamMissing')));
    await toggle.click();
    await expect(toggle).toContainText(text('reviewRoutingTeams'));
    await expect(toggle).toContainText(inactive.name);
    await toggle.click();
    await page.locator('#strategy-ticket').selectOption('round_robin');
    await save.click();
    await expect(primary).toBeFocused();
    expect(writes).toEqual([]);
    await primary.click();
    await expect(page.getByRole('option', { name: inactive.name, exact: true })).toBeDisabled();
    await page.getByRole('option', { name: replacement.name, exact: true }).click();
    await save.click();
    await expect(fallback).toBeFocused();
    expect(writes).toEqual([]);
    await page.getByRole('button', { name: new RegExp(text('removeFallback')) }).click();
    await save.click();
    const dialog = page.getByRole('dialog');
    const review = dialog.getByTestId('assignment-review');
    await expect(review).toContainText(`${inactive.name} · ${text('inactive')}`);
    await expect(review).toContainText(text('unavailableTeam'));
    await expect(review).toContainText(replacement.name);
    expect(writes).toEqual([]);
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([
      { ...staffRoutingRules, ticket: { teamId: replacement.id, strategy: 'round_robin' } },
    ]);
  });

  test(`lost team creation and deletion replies require fresh review (${locale})`, async ({
    page,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    await page.clock.install();
    const text = (key: string) => t(`admin.teams.${key}`, locale);
    const name = 'Settlement review';
    let teams: (typeof staffTeam)[] = [];
    const writes: string[] = [];
    await page.route('**/api/admin/staff-teams', (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: teams });
      expect(route.request().method()).toBe('POST');
      const body = route.request().postDataJSON();
      expect(body).toMatchObject({
        name,
        memberUserIds: [staffMember.id],
        leadUserId: null,
        skillTags: ['consultation'],
      });
      writes.push('create');
      teams = [{ ...staffTeam, ...body }];
    });
    await page.route(`**/api/admin/staff-teams/${staffTeamId}`, (route) => {
      if (route.request().method() === 'GET') {
        const [team] = teams;
        return route.fulfill(team ? { json: team } : { status: 404, json: {} });
      }
      expect(route.request().method()).toBe('DELETE');
      writes.push('delete');
      teams = [];
    });
    await page.route('**/api/admin/staff-teams/members?*', (route) =>
      route.fulfill({ json: { items: [staffMember], selected: [], hasMore: false } })
    );
    await page.route('**/api/admin/config/assignment-rules', (route) =>
      route.fulfill({ json: staffRoutingRules })
    );
    await page.goto('/admin/staff-teams/new');
    const input = page.locator('#staff-team-name');
    const save = page.getByRole('button', { name: text('saveTeam'), exact: true });
    const dialog = page.getByRole('dialog');
    const confirm = dialog.locator('button[type=submit]');
    const refresh = dialog.getByRole('button', { name: text('refresh'), exact: true });
    const unverified = dialog.getByRole('alert').filter({ hasText: text('unverified') });
    await input.fill(name);
    const leadPicker = page.getByRole('combobox', { name: text('lead'), exact: true });
    await expect(leadPicker).toBeDisabled();
    const skillList = page.getByRole('list', { name: text('chosenSkills'), exact: true });
    await page.locator('#staff-team-skill').selectOption('consultation');
    await expect(skillList.getByText(text('consultation'), { exact: true })).toBeVisible();
    await page
      .getByRole('button', {
        name: text('addMember').replace('{name}', staffMember.name),
        exact: true,
      })
      .click();
    await leadPicker.click();
    await page.getByRole('option', { name: staffMember.name, exact: true }).click();
    await expect(leadPicker).toHaveValue(staffMember.name);
    await leadPicker.click();
    await page.getByRole('option', { name: text('leaveLeadUnassigned'), exact: true }).click();
    await expect(leadPicker).toHaveValue(text('leaveLeadUnassigned'));
    await save.click();
    await expect(dialog.getByText(text('consultation'), { exact: true })).toBeVisible();
    await expect(dialog.getByText(text('noLead'), { exact: true })).toBeVisible();
    await confirm.click();
    await expect.poll(() => writes).toEqual(['create']);
    await expect(refresh).toBeDisabled();
    await page.clock.fastForward(15_001);
    await expect(unverified).toBeVisible();
    await expect(confirm).toBeDisabled();
    await refresh.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(input).toHaveValue(name);
    await expect(save).toBeDisabled();
    await expect(skillList.getByText(text('consultation'), { exact: true })).toBeVisible();
    await expect(page.getByText(text('saved'), { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: text('resetTeam'), exact: true }).click();
    await expect(input).toHaveValue('');
    await expect(skillList).toHaveCount(0);

    await page.getByRole('link', { name, exact: true }).click();
    await page.getByRole('button', { name: text('delete'), exact: true }).click();
    await expect(confirm).toBeDisabled();
    await approveRiskConfirmation(page, locale, 'destructive');
    await confirm.click();
    await expect.poll(() => writes).toEqual(['create', 'delete']);
    await page.clock.fastForward(15_001);
    await expect(unverified).toBeVisible();
    await expect(confirm).toBeDisabled();
    await refresh.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
    await expect(page.getByText(text('saved'), { exact: true })).toHaveCount(0);
    expect(writes).toEqual(['create', 'delete']);
  });
}
