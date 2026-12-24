import { fullNavigation } from './navigation-fixture';
import { crmShell } from './crm-shell-fixture';
import { cookieResponse } from './cookie-response';
import { fulfillDashboard } from './dashboard-fixture';
import AxeBuilder from '@axe-core/playwright';
import { formatBrowserDate } from './browser-date';
import { test, expect, type Page, type Route } from './coverage-fixture';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { contractText } from '@barghsa/i18n/contracts';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { shellText } from '@barghsa/i18n/shell';
import { t as teamText } from '@barghsa/i18n/team';
import { timezoneText } from '@barghsa/i18n/timezone';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import { teamCatalogue, teamInvitation } from '../src/test/team-catalogue-fixtures';

const profileId = '00000000-0000-4000-8000-000000000001';
const transferId = '00000000-0000-4000-8000-000000000002';
const namedMemberContact = `m***@${'long-department-'.repeat(5)}example.test`;
async function shell(
  page: Page,
  locale = 'en',
  canTransfer = true,
  memberName: string | null = null
) {
  await crmShell(page, locale);
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'member',
        isStaff: false,
        operatingContext: 'customer',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
  await page.route('**/api/user/settings/timezone', (route) =>
    route.fulfill({ json: { timezone: 'America/Los_Angeles' } })
  );
  await page.route('**/api/invitations/pending', (route) =>
    route.fulfill({ json: { invitations: [] } })
  );
  await page.route('**/api/v1/notifications**', (route) =>
    route.fulfill({ json: { data: [], unread_count: 0 } })
  );
  await page.route('**/api/profiles', (route) =>
    route.fulfill({
      json: {
        profiles: [{ id: profileId, profileType: 'LEGAL', title: 'Example company' }],
        activeProfileId: profileId,
        hasDefault: true,
      },
    })
  );
  await page.route('**/api/auth/step-up', (route) => route.fulfill({ json: { verified: true } }));
  await page.route('**/api/profiles/ownership-transfers', (route) =>
    route.fulfill({ json: { transfers: [] } })
  );
  await page.route(`**/api/profiles/${profileId}/agents`, (route) =>
    route.fulfill({
      json: {
        profileId,
        canTransferOwnership: canTransfer,
        agents: [
          {
            id: 'member-one',
            type: 'agent',
            userId: 'member',
            username: memberName ? namedMemberContact : 'm***@example.test',
            name: memberName,
            role: 'Manager',
            status: 'Active',
            joinedAt: '2026-08-01T01:00:00Z',
            createdAt: '2026-08-01T01:00:00Z',
          },
          ...(memberName
            ? [
                {
                  id: 'member-two',
                  type: 'agent',
                  userId: 'other-member',
                  username: 'other@example.test',
                  name: memberName,
                  role: 'Finance',
                  status: 'Active',
                  joinedAt: '2026-08-01T01:00:00Z',
                  createdAt: '2026-08-01T01:00:00Z',
                },
              ]
            : []),
          {
            id: 'invitation-one',
            type: 'invitation',
            userId: null,
            username: 'invited@example.test',
            name: null,
            role: 'Finance',
            status: 'Pending',
            joinedAt: null,
            createdAt: '2026-09-01T01:00:00Z',
          },
        ],
      },
    })
  );
}

function ownershipEditor(page: Page, locale: string) {
  return page.getByRole('form', { name: teamText('team.selectOwner', locale), exact: true });
}

function verifyOwnershipTrigger(page: Page, locale: string) {
  return page.getByRole('button', {
    name: teamText('team.beginTransferVerification', locale),
    exact: true,
  });
}

async function chooseOwner(page: Page, locale = 'en') {
  await verifyOwnershipTrigger(page, locale).click();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
    .fill('Team-password-123!');
  await dialog
    .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
    .click();
  const editor = ownershipEditor(page, locale);
  const recipient = editor.getByLabel(locale === 'fa' ? 'مالک جدید' : 'New owner');
  await expect(recipient).toHaveAttribute('aria-required', 'true');
  await recipient.fill('m***@example.test');
  await page.getByRole('option', { name: 'm***@example.test', exact: true }).click();
  await editor
    .getByRole('button', { name: teamText('team.reviewTransfer', locale), exact: true })
    .click();
}

async function authorizeAction(page: Page, locale: 'en' | 'fa' = 'en') {
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('button', { name: confirmationText('confirm', locale), exact: true })
  ).toBeDisabled();
  await dialog
    .getByLabel(confirmationText('typePhrase', locale), { exact: true })
    .fill(confirmationText('phrase', locale));
}

for (const locale of ['fa', 'en'] as const) {
  test(`legal company invitation grants contract access and withholds wallet access (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await shell(page, locale);
    const fa = locale === 'fa';
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const company = 'Example company';
    const username = 'legal-agent@example.test';
    const actor = 'company-owner';
    let owner = true;
    let accepted = false;
    let selected = false;
    const steps: string[] = [];
    const setCsrf = (value: string) =>
      page.context().addCookies([{ name: 'barghsa_csrf', value, url: baseURL! }]);
    const post = (route: Route, csrf: string) => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers()['x-csrf-token']).toBe(csrf);
    };
    await page.route('**/api/auth/user', (r) => {
      const navigation = fullNavigation('customer', 'LEGAL');
      return r.fulfill({
        json: {
          userId: owner ? actor : 'invited-legal-agent',
          isStaff: false,
          operatingContext: 'customer',
          requiresTosAcceptance: false,
          navigation: owner
            ? { ...navigation, profileId }
            : {
                ...navigation,
                profileId: selected ? profileId : null,
                profileType: selected ? 'LEGAL' : null,
                paths: selected ? ['/app', '/contracts', '/settings'] : ['/app', '/settings'],
              },
        },
      });
    });
    await page.route('**/api/profiles', (r) =>
      r.fulfill({
        json: {
          profiles:
            owner || accepted
              ? [{ id: profileId, profileType: 'LEGAL', title: company, status: 'ACTIVE' }]
              : [],
          activeProfileId: owner || selected ? profileId : null,
          hasDefault: owner || selected,
        },
      })
    );
    await page.route('**/api/onboarding/drafts', (r) =>
      r.fulfill({ json: { drafts: [], nextAfter: null } })
    );
    await page.route('**/api/onboarding/journeys/active', (r) =>
      r.fulfill({ json: { journey: null } })
    );
    await page.route(`**/api/profiles/${profileId}/invitations`, (r) => {
      post(r, 'owner-invitation-csrf');
      expect(owner).toBe(true);
      expect(steps).toEqual([]);
      expect(r.request().postDataJSON()).toEqual({ username, role: 'Legal' });
      steps.push('invited');
      return r.fulfill({ status: 201, json: { id } });
    });
    await page.route('**/api/invitations/pending', (r) =>
      r.fulfill({
        json: {
          invitations:
            !owner && !accepted && steps.includes('invited')
              ? [
                  {
                    id,
                    profileId,
                    profileName: company,
                    role: 'Legal',
                    invitedBy: actor,
                    inviterName: 'Company owner',
                    createdAt: '2026-11-10T10:00:00Z',
                    expiresAt: null,
                  },
                ]
              : [],
        },
      })
    );
    await page.route(`**/api/invitations/${id}/accept`, (r) => {
      post(r, 'recipient-invitation-csrf');
      expect(owner).toBe(false);
      expect(steps).toEqual(['invited']);
      expect(r.request().postDataJSON()).toEqual({
        expectedProfileId: profileId,
        expectedRole: 'Legal',
      });
      accepted = true;
      steps.push('accepted');
      return cookieResponse(r, {
        headers: { 'set-cookie': 'barghsa_csrf=after-legal-invitation; Path=/; SameSite=Strict' },
        json: { invitation: { id, profileId, role: 'Legal', status: 'Accepted' } },
      });
    });
    await page.route(`**/api/profiles/switch/${profileId}`, (r) => {
      post(r, 'after-legal-invitation');
      expect(steps).toEqual(['invited', 'accepted']);
      expect(r.request().postDataJSON()).toEqual({});
      selected = true;
      steps.push('selected');
      return r.fulfill({ json: { activeProfileId: profileId } });
    });
    await page.route('**/api/dashboard{,/**}', (r) =>
      fulfillDashboard(r, {
        json: {
          profile: { id: profileId, name: company },
          access: { wallet: false, invoices: false, orders: false, contracts: true },
        },
      })
    );
    await page.route('**/api/contracts{,?*}', (r) => {
      expect(accepted && selected && !owner).toBe(true);
      expect(r.request().method()).toBe('GET');
      steps.push('read-contracts');
      return r.fulfill({ json: { contracts: [], nextBefore: null } });
    });
    await page.route(`**/api/wallet/${profileId}{,/**}`, (r) => {
      expect(accepted && selected && !owner).toBe(true);
      expect(r.request().method()).toBe('GET');
      steps.push('denied-wallet');
      return r.fulfill({ status: 403, json: { error: { code: 'AUTHZ:INSUFFICIENT_ROLE' } } });
    });

    await setCsrf('owner-invitation-csrf');
    await page.goto('/settings/team');
    await page
      .getByRole('link', { name: fa ? 'دعوت عضو تیم' : 'Invite a team member', exact: true })
      .click();
    const dialog = page.getByRole('form', { name: teamText('team.invite', locale) });
    await dialog.getByLabel(fa ? 'ایمیل یا شماره موبایل' : 'Email or mobile number').fill(username);
    await dialog.locator('input[name="role"][value="Legal"]').check();
    await expect(dialog.getByText(company, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: fa ? 'ارسال دعوت‌نامه' : 'Send invitation' }).click();
    await expect(dialog).toHaveCount(0);
    expect(steps).toEqual(['invited']);

    owner = false;
    await setCsrf('recipient-invitation-csrf');
    await page.goto('/onboarding');
    const invitations = page.getByRole('region', {
      name: fa ? 'دعوت‌نامه‌های شرکت' : 'Company invitations',
    });
    await expect(invitations).toContainText(company);
    await expect(invitations).toContainText(fa ? 'حقوقی' : 'Legal');
    await invitations.getByRole('button', { name: fa ? 'پذیرفتن' : 'Accept', exact: true }).click();
    const open = invitations.getByRole('button', {
      name: fa ? 'باز کردن پروفایل' : 'Open profile',
      exact: true,
    });
    await expect(open).toBeVisible();
    expect(steps).toEqual(['invited', 'accepted']);
    await open.click();
    await expect(page).toHaveURL(/\/app$/);
    const nav = page.locator('#dashboard-navigation');
    const contracts = nav.locator('a[href="/contracts"]');
    await expect(contracts).toHaveCount(1);
    for (const path of ['/wallet', '/invoices', '/settings/team']) {
      await expect(nav.locator(`a[href="${path}"]`)).toHaveCount(0);
    }
    if (!(await contracts.isVisible()))
      await page.getByRole('button', { name: shellText('menu', locale), exact: true }).click();
    await contracts.click();
    await expect(page).toHaveURL(/\/contracts$/);
    await expect(page.getByText(contractText('empty', locale), { exact: true })).toBeVisible();

    await page.goto('/wallet');
    await expect(page.getByTestId('wallet-error')).toBeVisible();
    for (const testId of ['wallet-balance', 'wallet-submit', 'wallet-receipt-form']) {
      await expect(page.getByTestId(testId)).toHaveCount(0);
    }
    expect(steps.slice(0, 3)).toEqual(['invited', 'accepted', 'selected']);
    expect(steps.at(-1)).toBe('denied-wallet');
    expect(new Set(steps.slice(3, -1))).toEqual(new Set(['read-contracts']));
  });

  test(`dashboard invitations stay visible until a decision and sit above the header (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    let decisions = 0;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/api/invitations/pending', (route) =>
      route.fulfill({
        json: {
          invitations: [
            {
              id,
              profileId,
              profileName: 'Dashboard company',
              role: 'Finance',
              invitedBy: 'owner',
              inviterName: 'owner@example.test',
              createdAt: '2026-09-01T01:00:00Z',
              expiresAt: '2099-09-08T01:00:00Z',
            },
          ],
        },
      })
    );
    const decision = locale === 'fa' ? 'decline' : 'accept';
    await page.route(`**/api/invitations/${id}/${decision}`, async (route) => {
      decisions++;
      expect(route.request().postDataJSON()).toEqual({
        expectedProfileId: profileId,
        expectedRole: 'Finance',
      });
      await pending;
      return route.fulfill({
        json: {
          message: `Invitation ${decision === 'accept' ? 'accepted' : 'declined'} successfully.`,
          invitation: {
            id,
            profileId,
            role: 'Finance',
            status: decision === 'accept' ? 'Accepted' : 'Declined',
          },
        },
      });
    });
    await page.goto('/dashboard');
    const banner = page.getByRole('alert').filter({ hasText: 'Dashboard company' });
    await expect(banner).toContainText('owner@example.test');
    await expect(banner).toContainText(locale === 'fa' ? 'مالی' : 'Finance');
    await expect(banner.getByRole('button')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(banner).toBeVisible();
    expect(decisions).toBe(0);
    const box = await banner.boundingBox(),
      header = await page.locator('header').first().boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(header!.y + 1);
    const action = banner.getByRole('button', {
      name: locale === 'fa' ? 'رد کردن' : 'Accept',
      exact: true,
    });
    await action.click();
    try {
      await expect.poll(() => decisions).toBe(1);
      await expect(banner).toBeVisible();
      for (const button of await banner.getByRole('button').all())
        await expect(button).toBeDisabled();
    } finally {
      finish();
    }
    await expect(banner).toHaveCount(0);
    expect(decisions).toBe(1);
    await expect(page.getByRole('status').filter({ hasText: 'Dashboard company' })).toBeVisible();
    if (decision === 'accept')
      await expect(page.getByRole('button', { name: 'Open profile', exact: true })).toBeVisible();
  });

  test(`invitation recovery keeps mobile workspace content reachable (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route('**/api/invoices{,?*}', (route) => route.fulfill({ json: { invoices: [] } }));
    let failInvitations = true;
    let failTimezone = true;
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill(
        failTimezone ? { status: 503, json: {} } : { json: { timezone: 'Asia/Tehran' } }
      )
    );
    await page.route('**/api/invitations/pending', (route) =>
      route.fulfill(
        failInvitations
          ? { status: 503, json: {} }
          : {
              json: {
                invitations: [1, 2, 3].map((index) => ({
                  id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index}`,
                  profileId,
                  profileName: `Dashboard company ${index}`,
                  role: 'Finance',
                  invitedBy: 'owner',
                  inviterName: 'owner@example.test',
                  createdAt: '2026-09-01T01:00:00Z',
                  expiresAt: '2099-09-08T01:00:00Z',
                })),
              },
            }
      )
    );
    await page.goto('/invoices');
    const main = page.getByRole('main');
    const invitations = page.getByRole('region', {
      name: workspaceText('invitation.banner.heading', locale),
    });
    const timezoneError = timezoneText('error.load', locale);
    await expect(
      invitations.getByText(workspaceText('invitation.banner.loadError', locale))
    ).toBeVisible();
    await expect(main.getByText(timezoneError, { exact: false })).toHaveCount(1);
    await expect(invitations.getByText(timezoneError, { exact: false })).toHaveCount(0);

    failInvitations = false;
    await invitations.getByRole('button', { name: workspaceText('team.retry', locale) }).click();
    await expect(invitations.getByText('Dashboard company 3', { exact: false })).toBeAttached();
    const dateError = invitations.getByRole('alert').filter({ hasText: timezoneError });
    await expect(dateError).toBeVisible();
    failTimezone = false;
    await dateError.getByRole('button', { name: timezoneText('retry', locale) }).click();
    await expect(dateError).toHaveCount(0);
    await expect(invitations.locator('time').first()).not.toHaveText(
      timezoneText('display.pending', locale)
    );
    expect((await main.boundingBox())?.height).toBeGreaterThan(160);
    await invitations.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(() => invitations.evaluate((region) => region.scrollTop)).toBeGreaterThan(0);
  });

  test(`invitation page previews the entity, cancels safely and retries without losing input (${locale})`, async ({
    page,
    baseURL,
  }) => {
    const fa = locale === 'fa';
    await page.setViewportSize({ width: 1280, height: 800 });
    await shell(page, locale);
    const sent: unknown[] = [];
    await page.route(`**/api/profiles/${profileId}/invitations`, (route) => {
      sent.push(route.request().postDataJSON());
      expect(route.request().headers()['x-csrf-token']).toBe('invitation-current-csrf');
      return route.fulfill(
        sent.length === 1
          ? { status: 429, json: {} }
          : { status: 201, json: { id: 'new-invitation' } }
      );
    });
    await page
      .context()
      .addCookies([{ name: 'barghsa_csrf', value: 'invitation-current-csrf', url: baseURL! }]);
    await page.goto('/settings/team/invitations');
    // Scope is a real accessible table; invitees expose no registration detail.
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveCount(5);
    const pendingRow = table.getByRole('row').filter({ hasText: 'i***@example.test' });
    await expect(pendingRow).toContainText(fa ? 'در انتظار' : 'Pending');
    const trigger = page.getByRole('link', {
      name: fa ? 'دعوت عضو تیم' : 'Invite a team member',
      exact: true,
    });
    await trigger.click();
    const dialog = page.getByRole('form', { name: teamText('team.invite', locale) });
    const input = dialog.getByLabel(fa ? 'ایمیل یا شماره موبایل' : 'Email or mobile number');
    await expect(input).toBeFocused();
    await input.fill('new@example.test');
    const role = dialog.locator('input[name="role"][value="Finance"]');
    await role.check();
    await expect(role).toBeChecked();
    await expect(dialog.getByText('Example company', { exact: true })).toBeVisible();
    await input.click();
    await expect(input).toBeFocused();
    await dialog
      .getByRole('button', { name: teamText('team.cancel', locale), exact: true })
      .click();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await expect(page.locator('#team-username')).toHaveValue('new@example.test');
    await expect(page.locator('input[name="role"][value="Finance"]')).toBeChecked();
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(leave).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    expect(sent).toEqual([]);
    await trigger.click();
    await input.fill('new@example.test');
    await expect(role).not.toBeChecked();
    await role.check();
    const send = dialog.getByRole('button', { name: fa ? 'ارسال دعوت‌نامه' : 'Send invitation' });
    await expect(input).toHaveValue('new@example.test');
    await send.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(input).toHaveValue('new@example.test');
    for (const dark of [false, true]) {
      await page.evaluate(async (value) => {
        document.documentElement.classList.toggle('dark', value);
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
            .map((a) => a.finished.catch(() => {}))
        );
      }, dark);
      expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    }
    await send.click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/settings\/team\/invitations\/new-invitation$/);
    await expect(page.getByText(teamText('team.invited', locale), { exact: true })).toBeVisible();
    expect(sent).toEqual([
      { username: 'new@example.test', role: 'Finance' },
      { username: 'new@example.test', role: 'Finance' },
    ]);
  });

  test(`a stalled invitation send finds the exact pending invitation without resending (${locale})`, async ({
    page,
  }) => {
    const word = (key: string) => teamText(`team.${key}`, locale);
    await shell(page, locale);
    let heldInvite: Route | undefined;
    let heldDirectory: Route | undefined;
    let recover = false;
    const writes: unknown[] = [];
    const directory = teamCatalogue();
    await page.route(`**/api/profiles/${profileId}/agents`, (route) => {
      if (!recover) return route.fulfill({ json: directory });
      heldDirectory = route;
    });
    await page.route(`**/api/profiles/${profileId}/invitations`, (route) => {
      writes.push(route.request().postDataJSON());
      heldInvite = route;
    });
    await page.goto('/settings/team');
    const invite = page.getByRole('link', { name: word('invite'), exact: true });
    await invite.click();
    const dialog = page.getByRole('form', { name: teamText('team.invite', locale) });
    const address = dialog.locator('#team-username');
    const message = dialog.locator('#invite-message');
    const submit = dialog.getByRole('button', { name: word('sendInvite'), exact: true });
    const enteredAddress = locale === 'fa' ? ' ۰۹١۲١۲۳۴۵٦۷ ' : ' 09121234567 ';
    await address.fill(enteredAddress);
    await dialog.locator('input[name="role"][value="Finance"]').check();
    await dialog
      .locator('summary')
      .filter({ hasText: word('message') })
      .click();
    await message.fill('  Reviewed invitation  ');
    await page.clock.install();
    await submit.click();
    await expect.poll(() => !!heldInvite).toBe(true);
    recover = true;
    await page.clock.fastForward(15_001);
    await expect(dialog.getByRole('alert')).toContainText(confirmationText('unconfirmed', locale));
    await expect.poll(() => !!heldDirectory).toBe(true);
    await expect(address).toHaveValue(enteredAddress);
    await expect(message).toHaveValue('  Reviewed invitation  ');
    await expect(submit).toBeDisabled();
    await heldInvite!
      .fulfill({ status: 201, json: { id: 'recovered-invitation' } })
      .catch(() => {});
    expect(writes).toEqual([
      { username: '+989121234567', role: 'Finance', message: 'Reviewed invitation' },
    ]);
    const failedRead = heldDirectory!;
    await failedRead.fulfill({ status: 503, json: {} });
    const refresh = dialog.getByRole('button', { name: word('refreshMembers'), exact: true });
    await expect(refresh).toBeEnabled();
    await expect(submit).toBeDisabled();
    await expect(message).toHaveValue('  Reviewed invitation  ');
    await refresh.click();
    await expect.poll(() => heldDirectory !== failedRead).toBe(true);
    await heldDirectory!.fulfill({
      json: {
        ...directory,
        agents: [
          ...directory.agents,
          {
            ...teamInvitation(),
            id: 'recovered-invitation',
            username: '+989121234567',
            message: 'Reviewed invitation',
          },
        ],
      },
    });
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(word('invitePendingFound'), { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/settings\/team\/invitations\/recovered-invitation$/);
    expect(writes).toHaveLength(1);
  });

  test(`invitation banner retries loading and shows private details before a decision (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await shell(page, locale);
    let invitationsAvailable = false,
      decisions = 0;
    let heldDecision: Route | undefined;
    const decision = fa ? 'decline' : 'accept';
    await page.route('**/api/invitations/pending', (route) =>
      route.fulfill(
        !invitationsAvailable
          ? { status: 503, json: {} }
          : {
              json: {
                invitations: [
                  {
                    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                    profileId,
                    profileName: 'Inviting company',
                    role: 'Finance',
                    invitedBy: 'owner',
                    inviterName: 'owner@example.test',
                    createdAt: '2026-09-01T01:00:00Z',
                    expiresAt: '2026-09-08T01:00:00Z',
                    entity: { nationalIdentifier: '12345678901', registrationNumber: '7654321' },
                  },
                ],
              },
            }
      )
    );
    await page.route(
      `**/api/invitations/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/${decision}`,
      (route) => {
        expect(route.request().method()).toBe('POST');
        expect(route.request().postDataJSON()).toEqual({
          expectedProfileId: profileId,
          expectedRole: 'Finance',
        });
        if (++decisions === 2) {
          heldDecision = route;
          return;
        }
        return route.fulfill(
          decisions === 1
            ? { status: 409, json: {} }
            : {
                json: {
                  invitation: {
                    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                    profileId,
                    role: 'Finance',
                    status: decision === 'accept' ? 'Accepted' : 'Declined',
                  },
                },
              }
        );
      }
    );
    await page.goto('/settings/team');
    const retry = page
      .getByRole('alert')
      .getByRole('button', { name: fa ? 'تلاش دوباره' : 'Retry' });
    await expect(retry).toBeVisible();
    invitationsAvailable = true;
    await retry.click();
    const banner = page.getByRole('region').filter({ hasText: 'Inviting company' });
    await expect(banner).toContainText(fa ? 'مالی' : 'Finance');
    const details = banner.locator('summary');
    await details.focus();
    await page.keyboard.press('Enter');
    const dialog = banner.locator('details');
    await expect(dialog).toHaveAttribute('open', '');
    await expect(dialog).toContainText('owner@example.test');
    await expect(dialog).toContainText('12345678901');
    await expect(dialog).toContainText('7654321');
    await expect(dialog).toContainText(fa ? 'کیف پول' : 'wallet');
    await expect(dialog).toHaveAttribute('dir', fa ? 'rtl' : 'ltr');
    await expect(dialog.locator('time')).toHaveCount(2);
    for (const dark of [false, true]) {
      await page.evaluate(async (value) => {
        document.documentElement.classList.toggle('dark', value);
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
            .map((a) => a.finished.catch(() => {}))
        );
      }, dark);
      expect((await new AxeBuilder({ page }).include('details').analyze()).violations).toEqual([]);
    }
    const box = await dialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    await details.focus();
    await page.keyboard.press('Enter');
    await expect(dialog).not.toHaveAttribute('open', '');
    await expect(details).toBeFocused();
    expect(decisions).toBe(0);
    const act = banner.getByRole('button', { name: fa ? 'رد کردن' : 'Accept', exact: true });
    await act.click();
    const decisionError = banner
      .getByRole('alert')
      .filter({ hasText: workspaceText('invitation.banner.error', locale) });
    await expect(decisionError).toBeVisible();
    await expect(act).toBeDisabled();
    await banner.getByRole('button', { name: fa ? 'تلاش دوباره' : 'Retry', exact: true }).click();
    await expect(act).toBeEnabled();
    await page.clock.install();
    await act.click();
    await expect.poll(() => !!heldDecision).toBe(true);
    await page.clock.fastForward(15_001);
    await expect(decisionError).toBeVisible();
    await expect(act).toBeDisabled();
    await heldDecision!
      .fulfill({
        json: {
          invitation: {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            profileId,
            role: 'Finance',
            status: decision === 'accept' ? 'Accepted' : 'Declined',
          },
        },
      })
      .catch(() => {});
    expect(decisions).toBe(2);
    await banner.getByRole('button', { name: fa ? 'تلاش دوباره' : 'Retry', exact: true }).click();
    await expect(act).toBeEnabled();
    await act.click();
    await expect(act).toHaveCount(0);
    await expect(banner.getByRole('status')).toContainText('Inviting company');
    expect(decisions).toBe(3);
  });

  test(`invite and save additive roles through password confirmation (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await shell(page, locale);
    const requests: unknown[] = [];
    let verified = false;
    const enteredEmail = 'New@Example.test';
    await page.route(`**/api/profiles/${profileId}/invitations`, (route) => {
      expect(route.request().postDataJSON()).toEqual({
        username: enteredEmail,
        role: 'Legal',
      });
      return route.fulfill({ status: 201, json: { id: 'new-invite' } });
    });
    await page.route(`**/api/profiles/${profileId}/agents/member/roles`, (route) => {
      requests.push(route.request().postDataJSON());
      return route.fulfill(
        verified
          ? { json: { roles: ['Manager', 'Finance'] } }
          : { status: 403, json: { requiresStepUp: true } }
      );
    });
    await page.route('**/api/auth/step-up', (route) => {
      expect(route.request().postDataJSON()).toEqual({ password: 'Team-password-123!' });
      verified = true;
      return route.fulfill({ json: { verified: true } });
    });
    await page.goto('/settings/team');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      locale === 'fa' ? 'تیم و مالکیت' : 'Team and ownership'
    );
    await page
      .getByRole('link', {
        name: locale === 'fa' ? 'دعوت عضو تیم' : 'Invite a team member',
        exact: true,
      })
      .click();
    await page
      .getByLabel(locale === 'fa' ? 'ایمیل یا شماره موبایل' : 'Email or mobile number')
      .fill(enteredEmail);
    await page.locator('input[name="role"][value="Legal"]').check();
    const invitationPreview =
      locale === 'fa'
        ? 'دعوت new@example.test به عنوان حقوقی برای Example company.'
        : 'Invite new@example.test as Legal to Example company.';
    await expect(
      page
        .getByRole('form', { name: teamText('team.invite', locale) })
        .getByText(invitationPreview, { exact: true })
    ).toBeVisible();
    await page
      .getByRole('button', { name: locale === 'fa' ? 'ارسال دعوت‌نامه' : 'Send invitation' })
      .click();
    await expect(page).toHaveURL(/settings\/team\/invitations\/new-invite$/);
    await expect(page.getByText(teamText('team.invited', locale), { exact: true })).toBeVisible();
    await page
      .getByRole('main')
      .getByRole('link', { name: teamText('team.membersOnly', locale), exact: true })
      .click();
    const member = page
      .getByRole('row')
      .filter({ has: page.getByRole('heading', { name: 'm***@example.test' }) });
    await expect(member.locator('time')).toHaveText(
      await formatBrowserDate(
        page,
        locale,
        {
          timeZone: 'America/Los_Angeles',
          dateStyle: 'medium',
        },
        '2026-08-01T01:00:00Z'
      )
    );
    await member
      .getByRole('link', { name: teamText('team.editRoles', locale), exact: true })
      .click();
    const editor = page.getByRole('main');
    await editor
      .getByRole('checkbox', { name: locale === 'fa' ? 'مالی' : 'Finance', exact: true })
      .check();
    await editor
      .getByRole('button', { name: locale === 'fa' ? 'ذخیره نقش‌ها' : 'Save roles' })
      .click();
    const dialog = page.getByRole('dialog');
    await authorizeAction(page, locale);
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await dialog
      .getByLabel(locale === 'fa' ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Team-password-123!');
    await dialog
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    expect(requests).toEqual([
      { roles: ['Manager', 'Finance'] },
      { roles: ['Manager', 'Finance'] },
    ]);
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(
      'Team-password-123!'
    );
  });
}

test('manager cannot initiate transfer and cancelling removal sends no request', async ({
  page,
}) => {
  await shell(page, 'en', false);
  let deletes = 0;
  await page.route(`**/api/profiles/${profileId}/agents/member`, (route) => {
    deletes++;
    return route.fulfill({ json: { removed: true } });
  });
  await page.goto('/settings/team/members/member');
  await expect(page.getByRole('button', { name: 'Remove member' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Transfer ownership' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove member' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(deletes).toBe(0);
  await page.goto('/settings/team/transfers/new');
  await expect(verifyOwnershipTrigger(page, 'en')).toBeDisabled();
  await expect(ownershipEditor(page, 'en')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('incoming ownership is visible and acceptance sends the bound transfer then signs out', async ({
  page,
}) => {
  await shell(page);
  let acceptances = 0;
  await page.route('**/api/auth/user', (route) =>
    acceptances > 0 ? route.fulfill({ status: 401, json: {} }) : route.fallback()
  );
  await page.route('**/api/profiles/ownership-transfers', (route) =>
    route.fulfill({
      json: {
        transfers: [
          {
            id: '00000000-0000-4000-8000-000000000004',
            profileId: '00000000-0000-4000-8000-000000000005',
            profileName: 'Other company',
            expiresAt: '2026-09-15T00:00:00Z',
            direction: 'incoming',
          },
          {
            id: transferId,
            profileId,
            profileName: 'Example company',
            expiresAt: '2026-09-13T00:00:00Z',
            direction: 'incoming',
          },
        ],
      },
    })
  );
  await page.route(`**/api/profiles/${profileId}/ownership-accept`, (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ transferId });
    acceptances++;
    return route.fulfill({ json: { profileId, transferId, status: 'Completed' } });
  });
  await page.goto('/dashboard');
  await page.getByRole('link', { name: /pending ownership request/ }).click();
  await expect(page.locator('time[datetime="2026-09-13T00:00:00Z"]')).toHaveText(
    await formatBrowserDate(
      page,
      'en',
      { timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short' },
      '2026-09-13T00:00:00Z'
    )
  );
  await page
    .getByRole('article', { name: 'Example company', exact: true })
    .getByRole('button', { name: 'Accept ownership', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  const review = dialog.getByTestId('ownership-decision-review');
  await expect(review).toContainText('Example company');
  await expect(review).not.toContainText('Other company');
  await expect(review.locator('time')).toHaveAttribute('datetime', '2026-09-13T00:00:00Z');
  await expect(dialog).toContainText('signs both owners out');
  await authorizeAction(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(acceptances).toBe(1);
});

test('stale transfer remains an error and never reports acceptance', async ({ page }) => {
  await shell(page);
  await page.route('**/api/profiles/ownership-transfers', (route) =>
    route.fulfill({
      json: {
        transfers: [
          {
            id: transferId,
            profileId,
            profileName: 'Example company',
            expiresAt: '2026-09-13T00:00:00Z',
            direction: 'incoming',
          },
        ],
      },
    })
  );
  await page.route(`**/api/profiles/${profileId}/ownership-accept`, (route) =>
    route.fulfill({ status: 409, json: { error: 'conflict' } })
  );
  await page.goto('/settings/team/transfers');
  await page.getByRole('button', { name: 'Accept ownership' }).click();
  await authorizeAction(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('changed or expired');
  await expect(page).toHaveURL(/\/settings\/team\/transfers$/);
});

test('an unconfirmed acceptance checks the revoked session without replaying the write', async ({
  page,
}) => {
  await shell(page);
  let attempts = 0;
  let transferReads = 0;
  let revoked = false;
  await page.route('**/api/profiles/ownership-transfers', (route) => {
    transferReads++;
    return route.fulfill(
      revoked
        ? { status: 401, json: {} }
        : {
            json: {
              transfers: [
                {
                  id: transferId,
                  profileId,
                  profileName: 'Example company',
                  expiresAt: '2026-09-13T00:00:00Z',
                  direction: 'incoming',
                },
              ],
            },
          }
    );
  });
  await page.route(`**/api/profiles/${profileId}/ownership-accept`, (route) => {
    attempts++;
    expect(route.request().postDataJSON()).toEqual({ transferId });
    return route.fulfill({
      json: { profileId, transferId: profileId, status: 'Completed', sessionRevoked: true },
    });
  });
  await page.goto('/settings/team/transfers');
  await page.getByRole('button', { name: 'Accept ownership' }).click();
  const readsBeforeDecision = transferReads;
  await authorizeAction(page);
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Confirm', exact: true });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', 'en'));
  await expect(confirm).toBeDisabled();
  await expect(page).toHaveURL(/\/settings\/team\/transfers$/);
  expect(transferReads).toBe(readsBeforeDecision);
  revoked = true;
  await dialog.getByRole('button', { name: 'Refresh ownership requests' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(attempts).toBe(1);
  expect(transferReads).toBe(readsBeforeDecision + 1);
});

test('a failed decline receipt and failed refresh keep the original write locked', async ({
  page,
}) => {
  const locale = 'fa';
  await shell(page, locale);
  const copy = (key: string) => teamText('team.' + key, locale);
  let attempts = 0;
  let readFailed = false;
  let stillPending = true;
  await page.route('**/api/profiles/ownership-transfers', (route) =>
    route.fulfill(
      readFailed
        ? { status: 503, json: {} }
        : {
            json: {
              transfers: stillPending
                ? [
                    {
                      id: transferId,
                      profileId,
                      profileName: 'شرکت نمونه',
                      expiresAt: '2026-09-13T00:00:00Z',
                      direction: 'incoming',
                    },
                  ]
                : [],
            },
          }
    )
  );
  await page.route(`**/api/profiles/${profileId}/ownership-decline`, (route) => {
    attempts++;
    expect(route.request().postDataJSON()).toEqual({ transferId });
    return route.fulfill({
      json: { profileId, transferId, status: 'Cancelled' },
    });
  });
  await page.goto('/settings/team/transfers');
  await page.getByRole('button', { name: copy('decline'), exact: true }).click();
  await authorizeAction(page, locale);
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', {
    name: confirmationText('confirm', locale),
    exact: true,
  });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
  await expect(confirm).toBeDisabled();
  if (test.info().project.name === 'mobile-safari')
    await page.screenshot({ path: test.info().outputPath('ownership-decision-fa-mobile.png') });
  readFailed = true;
  const refresh = dialog.getByRole('button', { name: copy('refreshTransfers'), exact: true });
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(confirm).toBeDisabled();
  expect(attempts).toBe(1);
  readFailed = false;
  stillPending = false;
  await refresh.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(copy('noTransfers'), { exact: true })).toBeVisible();
  await expect(page.getByText(copy('saved'), { exact: true })).toHaveCount(0);
  expect(attempts).toBe(1);
});

for (const action of [
  {
    label: 'Transfer ownership',
    suffix: 'transfer-ownership',
    method: 'POST',
    body: { newOwnerUserId: 'member' },
  },
  { label: 'Remove member', suffix: 'agents/member', method: 'DELETE', body: null },
  {
    label: 'Withdraw invitation',
    suffix: 'invitations/invitation-one',
    method: 'DELETE',
    body: null,
  },
  { label: 'Decline request', suffix: 'ownership-decline', method: 'POST', body: { transferId } },
  { label: 'Cancel transfer', suffix: 'ownership-cancel', method: 'POST', body: { transferId } },
]) {
  test(`${action.label} confirms the exact target and request`, async ({ page }) => {
    await shell(page);
    await page.route('**/api/profiles/ownership-transfers', (route) =>
      route.fulfill({
        json: {
          transfers: [
            {
              id: transferId,
              profileId,
              profileName: 'Example company',
              expiresAt: '2026-09-13T00:00:00Z',
              direction: action.suffix === 'ownership-cancel' ? 'outgoing' : 'incoming',
            },
          ],
        },
      })
    );
    let requests = 0;
    await page.route(`**/api/profiles/${profileId}/${action.suffix}`, (route) => {
      requests++;
      expect(route.request().method()).toBe(action.method);
      expect(route.request().postDataJSON()).toEqual(action.body);
      if (action.suffix === 'transfer-ownership')
        return route.fulfill({ status: 201, json: { id: transferId } });
      return route.fulfill({
        json: action.suffix.startsWith('invitations/')
          ? { id: 'invitation-one', status: 'Withdrawn' }
          : action.suffix.startsWith('agents/')
            ? { removed: true }
            : {
                profileId,
                transferId,
                status: action.suffix === 'ownership-cancel' ? 'Cancelled' : 'Declined',
              },
      });
    });
    const path = action.suffix.startsWith('agents/')
      ? '/settings/team/members/member'
      : action.suffix.startsWith('invitations/')
        ? '/settings/team/invitations/invitation-one'
        : action.suffix.startsWith('ownership-')
          ? '/settings/team/transfers'
          : '/settings/team';
    await page.goto(path);
    await page
      .getByRole(action.suffix === 'transfer-ownership' ? 'link' : 'button', {
        name: action.label,
        exact: true,
      })
      .click();
    expect(requests).toBe(0);
    if (action.suffix === 'transfer-ownership') await chooseOwner(page);
    if (action.suffix === 'ownership-cancel' || action.suffix === 'ownership-decline') {
      const dialog = page.getByRole('dialog');
      const review = dialog.getByTestId('ownership-decision-review');
      const warning =
        action.suffix === 'ownership-cancel' ? 'team.cancelTransferWarning' : 'team.declineWarning';
      await expect(review).toContainText('Example company');
      await expect(review.locator('time')).toHaveAttribute('datetime', '2026-09-13T00:00:00Z');
      await expect(dialog).toContainText(teamText(warning, 'en'));
    }
    expect(requests).toBe(0);
    await authorizeAction(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(requests).toBe(1);
    if (action.suffix === 'transfer-ownership')
      await expect(
        page.getByText('Transfer request sent to m***@example.test. They must accept.', {
          exact: true,
        })
      ).toBeVisible();
    else if (action.suffix.startsWith('ownership-'))
      await expect(page.getByRole('main').getByRole('status')).toContainText('Change saved');
    else await expect(page.getByText(teamText('team.saved', 'en'), { exact: true })).toBeVisible();
  });
}

test('an unconfirmed ownership transfer waits for the current outgoing transfer', async ({
  page,
}) => {
  await shell(page);
  let transfers = 0;
  let transferReads = 0;
  let releaseRead!: () => void;
  const heldRead = new Promise<void>((resolve) => {
    releaseRead = resolve;
  });
  let releaseResponse!: () => void;
  const heldResponse = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await page.route('**/api/profiles/ownership-transfers', async (route) => {
    transferReads++;
    if (transfers) await heldRead;
    return route.fulfill({
      json: {
        transfers: transfers
          ? [
              {
                id: transferId,
                profileId,
                profileName: 'Example company',
                expiresAt: '2026-09-13T00:00:00Z',
                direction: 'outgoing',
              },
            ]
          : [],
      },
    });
  });
  await page.route(`**/api/profiles/${profileId}/transfer-ownership`, async (route) => {
    transfers++;
    expect(route.request().postDataJSON()).toEqual({ newOwnerUserId: 'member' });
    await heldResponse;
    return route.fulfill({ status: 201, json: { id: 'invalid-transfer-id' } });
  });
  await page.goto('/settings/team');
  await page.getByRole('link', { name: 'Transfer ownership', exact: true }).click();
  const trigger = verifyOwnershipTrigger(page, 'en');
  await chooseOwner(page);
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', { name: 'Confirm', exact: true });
  const change = dialog.getByRole('button', {
    name: teamText('team.changeTransferRecipient', 'en'),
  });
  await authorizeAction(page);
  await confirm.click();
  try {
    await expect.poll(() => transfers).toBe(1);
    await expect(change).toBeDisabled();
    releaseResponse();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect(change).toBeDisabled();
    await expect(page.getByText(/transfer request sent to/i)).toHaveCount(0);
    await expect.poll(() => transferReads).toBeGreaterThan(1);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(trigger).toBeDisabled();
  } finally {
    releaseResponse();
    releaseRead();
  }
  await expect(trigger).toBeDisabled();
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Back to ownership requests', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Cancel transfer', exact: true })).toBeVisible();
  expect(transfers).toBe(1);
});

for (const locale of ['en', 'fa'] as const) {
  test(`ownership verifies before selection and preserves the recipient through expiry and retry (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa',
      recipientName = fa ? 'نماینده نمونه' : 'Example Agent';
    await shell(page, locale, true, recipientName);
    let verifies = 0;
    const attempts: unknown[] = [];
    await page.route('**/api/auth/step-up', (route) => {
      verifies++;
      expect(route.request().postDataJSON()).toEqual({ password: 'Team-password-123!' });
      return cookieResponse(
        route,
        verifies === 1
          ? { status: 401, json: { error: { code: 'AUTH:UNAUTHENTICATED' } } }
          : {
              json: { verified: true },
              headers: { 'Set-Cookie': `barghsa_csrf=verified-${verifies}; Path=/; SameSite=Lax` },
            }
      );
    });
    await page.route(`**/api/profiles/${profileId}/transfer-ownership`, (route) => {
      attempts.push(route.request().postDataJSON());
      expect(route.request().headers()['x-csrf-token']).toBe(`verified-${verifies}`);
      return route.fulfill(
        attempts.length === 1
          ? { status: 403, json: { error: { code: 'AUTHZ:STEP_UP_REQUIRED' } } }
          : attempts.length === 2
            ? { status: 409, json: { error: { code: 'CONFLICT:INVALID_STATE' } } }
            : { status: 201, json: { id: transferId } }
      );
    });
    await page.goto('/settings/team');
    const success = fa
      ? 'درخواست انتقال مالکیت برای نماینده نمونه ارسال شد. گیرنده باید آن را بپذیرد.'
      : 'Transfer request sent to Example Agent. They must accept.';
    await page
      .getByRole('link', { name: fa ? 'انتقال مالکیت' : 'Transfer ownership', exact: true })
      .click();
    await expect(page).toHaveURL(/\/settings\/team\/transfers\/new$/);
    await page.reload();
    await expect(ownershipEditor(page, locale)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(verifies).toBe(0);
    expect(attempts).toHaveLength(0);
    await verifyOwnershipTrigger(page, locale).click();
    const dialog = page.getByRole('dialog'),
      password = dialog.getByLabel(fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password');
    const confirm = dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true });
    await expect(password).toBeFocused();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    await password.fill('Team-password-123!');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('combobox')).toHaveCount(0);
    expect(attempts).toHaveLength(0);
    await password.fill('Team-password-123!');
    await confirm.click();
    const editor = ownershipEditor(page, locale);
    const picker = editor.getByLabel(fa ? 'مالک جدید' : 'New owner');
    await expect(picker).toBeFocused();
    await expect(picker).toHaveAttribute('aria-required', 'true');
    await expect(picker).toHaveValue('');
    const next = editor.getByRole('button', {
      name: teamText('team.reviewTransfer', locale),
      exact: true,
    });
    await expect(next).toBeDisabled();
    await picker.fill(recipientName);
    const matches = page.getByRole('option', { name: recipientName, exact: true });
    await expect(matches).toHaveCount(2);
    await expect(matches.first()).toHaveAccessibleDescription(namedMemberContact);
    await expect(matches.last()).toHaveAccessibleDescription('o***@example.test');
    await picker.fill('other@example.test');
    await expect(
      page.getByText(teamText('team.noMatchingOwners', locale), { exact: true })
    ).toBeVisible();
    await picker.press('Enter');
    await expect(picker).toHaveAttribute('aria-expanded', 'false');
    await expect(next).toBeDisabled();
    await picker.fill('long-department');
    await expect(page.getByRole('option')).toHaveCount(1);
    await expect(matches).toHaveAccessibleDescription(namedMemberContact);
    await matches.click();
    await picker.fill('no matching member');
    await picker.press('Escape');
    await expect(picker).toHaveAttribute('aria-expanded', 'false');
    await expect(picker).toHaveValue(recipientName);
    await expect(editor.getByText(namedMemberContact, { exact: true })).toBeVisible();
    await expect(picker).toHaveAccessibleDescription(
      `${teamText('team.selectOwnerHint', locale)} ${namedMemberContact}`
    );
    await editor
      .getByRole('button', { name: teamText('team.clearTransferRecipient', locale), exact: true })
      .click();
    await expect(picker).toHaveValue('');
    await expect(next).toBeDisabled();
    await expect(editor.getByText(namedMemberContact, { exact: true })).toHaveCount(0);
    await picker.fill('long-department');
    await matches.click();

    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keep = leave.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    await page
      .getByRole('link', { name: teamText('team.backToTransfers', locale), exact: true })
      .click();
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(page).toHaveURL(/\/settings\/team\/transfers\/new$/);
    await expect(picker).toHaveValue(recipientName);
    await expect(editor.getByText(namedMemberContact, { exact: true })).toBeVisible();
    for (const dark of [false, true]) {
      await page.evaluate(async (value) => {
        document.documentElement.classList.toggle('dark', value);
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
            .map((a) => a.finished.catch(() => {}))
        );
      }, dark);
      expect(
        (
          await new AxeBuilder({ page })
            .include('form[aria-labelledby="ownership-selection-title"]')
            .analyze()
        ).violations
      ).toEqual([]);
    }
    expect(await editor.evaluate((node) => getComputedStyle(node).direction)).toBe(
      fa ? 'rtl' : 'ltr'
    );
    await next.click();
    await expect(dialog).toContainText(recipientName);
    await expect(dialog).toContainText(namedMemberContact);
    await expect(dialog).not.toContainText('o***@example.test');
    const review = dialog.getByTestId('ownership-transfer-review');
    await expect(review).toContainText('Example company');
    await expect(dialog).toContainText(teamText('team.transferWarning', locale));
    const change = review.getByRole('button', {
      name: teamText('team.changeTransferRecipient', locale),
    });
    await page.goBack();
    await expect(leave).toBeVisible();
    await expect(review).toHaveCount(0);
    await expect(keep).toBeFocused();
    await keep.click();
    await expect(picker).toHaveValue(recipientName);
    await next.click();
    await expect(review).toContainText(namedMemberContact);
    await authorizeAction(page, locale);
    await change.click();
    await expect(picker).toBeFocused();
    await expect(picker).toHaveValue(recipientName);
    await expect(password).toHaveCount(0);
    await picker.fill('o***');
    await expect(matches).toHaveAccessibleDescription('o***@example.test');
    await matches.click();
    await next.click();
    await expect(review).toContainText('o***@example.test');
    await expect(review).not.toContainText(namedMemberContact);
    await expect(confirm).toBeDisabled();
    await change.click();
    await picker.fill('long-department');
    await matches.click();
    await next.click();
    await expect(review).toContainText(namedMemberContact);
    await expect(confirm).toBeDisabled();
    expect(verifies).toBe(2);
    expect(
      await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)
    ).toBeLessThanOrEqual(1);
    expect(
      (await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations
    ).toEqual([]);
    await expect(password).toHaveCount(0);
    expect(attempts).toHaveLength(0);
    await authorizeAction(page, locale);
    await confirm.click();
    await expect(password).toBeVisible();
    await password.fill('Team-password-123!');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(page.getByText(success, { exact: true })).toHaveCount(0);
    expect(verifies).toBe(3);
    await expect(password).toHaveCount(0);
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('main').getByText(success, { exact: true })).toBeVisible();
    await expect(
      page.locator('[data-sonner-toast]').getByText(success, { exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('status').filter({ hasText: success })
    ).toBeFocused();
    await expect(verifyOwnershipTrigger(page, locale)).toHaveCount(0);
    expect(attempts).toEqual(Array.from({ length: 3 }, () => ({ newOwnerUserId: 'member' })));
    expect(verifies).toBe(3);
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain(
      'Team-password-123!'
    );
    await expect(page).toHaveURL(/\/settings\/team\/transfers\/new$/);
    for (const dark of [false, true]) {
      await page.evaluate(async (value) => {
        document.documentElement.classList.toggle('dark', value);
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
            .map((a) => a.finished.catch(() => {}))
        );
      }, dark);
      expect(
        (await new AxeBuilder({ page }).include('main[data-area=dashboard]').analyze()).violations
      ).toEqual([]);
    }
  });
  test(`ownership cancellation at every stage sends no transfer (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await shell(page, locale);
    let sends = 0,
      verifies = 0;
    await page.route('**/api/auth/step-up', (route) => {
      verifies++;
      return route.fulfill({ json: { verified: true } });
    });
    await page.route(`**/api/profiles/${profileId}/transfer-ownership`, (route) => {
      sends++;
      return route.fulfill({ status: 201, json: { id: transferId } });
    });
    await page.goto('/settings/team');
    await page.getByRole('link', { name: teamText('team.transfer', locale), exact: true }).click();
    const start = verifyOwnershipTrigger(page, locale);
    await start.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(start).toBeFocused();
    expect(verifies).toBe(0);
    await start.click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel(fa ? 'رمز عبور خود را تأیید کنید' : 'Confirm your password')
      .fill('Team-password-123!');
    await dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true }).click();
    const editor = ownershipEditor(page, locale);
    await expect(editor.getByRole('combobox')).toBeVisible();
    await editor
      .getByRole('button', { name: teamText('team.cancel', locale), exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(start).toBeFocused();
    await chooseOwner(page, locale);
    await dialog
      .getByRole('button', { name: teamText('team.changeTransferRecipient', locale), exact: true })
      .click();
    const recipient = editor.getByRole('combobox');
    await expect(recipient).toHaveValue('m***@example.test');
    const cancelSelection = editor.getByRole('button', {
      name: teamText('team.cancel', locale),
      exact: true,
    });
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await cancelSelection.click();
    await expect(leave).toBeVisible();
    await leave
      .getByRole('button', { name: formNavigationText('keepEditing', locale), exact: true })
      .click();
    await expect(recipient).toHaveValue('m***@example.test');
    await page
      .getByRole('link', { name: teamText('team.backToTransfers', locale), exact: true })
      .click();
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL(/\/settings\/team\/transfers$/);
    await page
      .getByRole('link', { name: teamText('team.membersOnly', locale), exact: true })
      .click();
    await page.getByRole('link', { name: teamText('team.transfer', locale), exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/team\/transfers\/new$/);
    await expect(editor).toHaveCount(0);
    await chooseOwner(page, locale);
    await dialog.getByRole('button', { name: fa ? 'انصراف' : 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(start).toBeFocused();
    expect(sends).toBe(0);
    expect(verifies).toBe(3);
  });
}

for (const locale of ['en', 'fa']) {
  test(`invitation and terms review show account-local calendar dates (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const stamp = '2026-09-01T01:00:00Z';
    await page.route('**/api/invitations/pending', (route) =>
      route.fulfill({
        json: {
          invitations: [
            {
              id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              profileId,
              profileName: 'Inviting company',
              role: 'Manager',
              invitedBy: 'owner',
              inviterName: 'Owner',
              createdAt: stamp,
              expiresAt: null,
            },
          ],
        },
      })
    );
    await page.route('**/api/auth/user', (route) =>
      route.fulfill({ json: { isStaff: false, userId: 'user', requiresTosAcceptance: true } })
    );
    await page.route('**/api/tos/current?*', (route) =>
      route.fulfill({
        json: {
          id: 'terms-date',
          versionId: 'v1',
          content: 'Published terms',
          updatedAt: stamp,
          publishedAt: stamp,
        },
      })
    );
    await page.goto('/settings/team');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      await formatBrowserDate(
        page,
        locale,
        {
          timeZone: 'America/Los_Angeles',
          dateStyle: 'long',
        },
        stamp
      )
    );
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    const banner = page.getByRole('region').filter({ hasText: 'Inviting company' });
    await expect(banner).toContainText(
      await formatBrowserDate(
        page,
        locale,
        {
          timeZone: 'America/Los_Angeles',
          dateStyle: 'medium',
        },
        stamp
      )
    );
  });
}

for (const locale of ['en', 'fa'] as const) {
  for (const operation of ['roles', 'remove'] as const) {
    test(`own ${operation} change follows server sign-out (${locale})`, async ({ page }) => {
      await shell(page, locale, false);
      let revoked = false;
      await page.route('**/api/auth/user', (route) =>
        revoked ? route.fulfill({ status: 401, json: {} }) : route.fallback()
      );
      await page.route(
        `**/api/profiles/${profileId}/agents/member${operation === 'roles' ? '/roles' : ''}`,
        (route) => {
          expect(route.request().method()).toBe(operation === 'roles' ? 'PUT' : 'DELETE');
          revoked = true;
          return route.fulfill({
            json:
              operation === 'roles'
                ? { roles: ['Manager', 'Finance'], sessionRevoked: true }
                : { removed: true, sessionRevoked: true },
          });
        }
      );
      await page.goto(
        operation === 'roles'
          ? '/settings/team/members/member/edit'
          : '/settings/team/members/member'
      );
      const member = page.getByRole('main');
      if (operation === 'roles') {
        await member
          .getByRole('checkbox', { name: locale === 'fa' ? 'مالی' : 'Finance', exact: true })
          .check();
        await member
          .getByRole('button', { name: teamText('team.saveRoles', locale), exact: true })
          .click();
      } else {
        await member
          .getByRole('button', { name: teamText('team.remove', locale), exact: true })
          .click();
      }
      await authorizeAction(page, locale);
      await page
        .getByRole('dialog')
        .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page).toHaveURL(/\/login$/);
      expect(revoked).toBe(true);
    });
  }
}

test('an unconfirmed self role change checks session revocation before sign-in', async ({
  page,
}) => {
  const locale = 'fa';
  await shell(page, locale, false);
  let revoked = false;
  const writes: unknown[] = [];
  await page.route(`**/api/profiles/${profileId}/agents`, (route) =>
    revoked ? route.fulfill({ status: 401, json: {} }) : route.fallback()
  );
  await page.route(`**/api/profiles/${profileId}/agents/member/roles`, (route) => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: {} });
  });
  await page.goto('/settings/team/members/member/edit');
  const member = page.getByRole('main');
  await member.getByRole('checkbox', { name: 'مالی', exact: true }).check();
  await member.getByRole('button', { name: 'ذخیره نقش‌ها', exact: true }).click();
  await authorizeAction(page, locale);
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', {
    name: confirmationText('confirm', locale),
    exact: true,
  });
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
  await expect(confirm).toBeDisabled();
  await expect(page).toHaveURL(/\/settings\/team\/members\/member\/edit$/);
  expect(writes).toEqual([{ roles: ['Manager', 'Finance'] }]);
  if (test.info().project.name === 'mobile-safari')
    await page.screenshot({ path: test.info().outputPath('team-member-recovery-fa-mobile.png') });
  revoked = true;
  await dialog
    .getByRole('button', { name: teamText('team.refreshMembers', locale), exact: true })
    .click();
  await expect(page).toHaveURL(/\/login$/);
  expect(writes).toHaveLength(1);
});

for (const locale of ['en', 'fa'] as const) {
  test(`onboarding invitations recover, accept without creating a profile and open explicitly (${locale})`, async ({
    page,
  }) => {
    await shell(page, locale);
    const fa = locale === 'fa';
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    let accepted = false,
      selected = false,
      decisions = 0,
      switches = 0,
      creations = 0;
    await page.route('**/api/auth/user', (r) =>
      r.fulfill({
        json: {
          userId: 'invited-customer',
          isStaff: false,
          operatingContext: 'customer',
          requiresTosAcceptance: false,
          navigation: {
            ...fullNavigation('customer', 'LEGAL'),
            profileId: selected ? profileId : null,
          },
        },
      })
    );
    await page.route('**/api/profiles', (r) =>
      r.fulfill({
        json: {
          profiles: accepted
            ? [{ id: profileId, profileType: 'LEGAL', title: 'Invited company', status: 'ACTIVE' }]
            : [],
          activeProfileId: accepted ? profileId : null,
          hasDefault: accepted,
        },
      })
    );
    await page.route('**/api/onboarding/drafts', (r) =>
      r.fulfill({ json: { drafts: [], nextAfter: null } })
    );
    await page.route('**/api/onboarding/journeys/active', (r) =>
      r.fulfill({ json: { journey: null } })
    );
    await page.route('**/api/onboarding/journeys', (r) => {
      creations++;
      return r.fulfill({ status: 500, json: {} });
    });
    await page.route('**/api/invitations/pending', (r) =>
      r.fulfill({
        json: {
          invitations: accepted
            ? []
            : [
                {
                  id,
                  profileId,
                  profileName: 'Invited company',
                  role: 'Finance',
                  invitedBy: 'hidden-owner',
                  inviterName: 'Actual Inviter',
                  createdAt: '2026-09-01T00:00:00Z',
                  expiresAt: null,
                  message: 'Please join our finance team.',
                },
              ],
        },
      })
    );
    await page.route(`**/api/invitations/${id}/accept`, async (r) => {
      expect(r.request().postDataJSON()).toEqual({
        expectedProfileId: profileId,
        expectedRole: 'Finance',
      });
      decisions++;
      if (decisions === 1) return r.fulfill({ status: 503, json: {} });
      accepted = true;
      await page
        .context()
        .addCookies([{ name: 'barghsa_csrf', value: 'after-accept', url: page.url() }]);
      return r.fulfill({
        json: { invitation: { id, profileId, role: 'Finance', status: 'Accepted' } },
      });
    });
    await page.route(`**/api/profiles/switch/${profileId}`, (r) => {
      switches++;
      expect(r.request().headers()['x-csrf-token']).toBe('after-accept');
      selected = true;
      return r.fulfill({ json: { activeProfileId: profileId } });
    });
    await page.goto('/onboarding');
    const region = page.getByRole('region', {
      name: fa ? 'دعوت‌نامه‌های شرکت' : 'Company invitations',
    });
    await expect(region).toContainText('Actual Inviter');
    await expect(region).not.toContainText('hidden-owner');
    await page.keyboard.press('Escape');
    await expect(region).toBeVisible();
    await region.getByText(fa ? 'مشاهده جزئیات' : 'View details', { exact: true }).click();
    await expect(region).toContainText('Please join our finance team.');
    const axe = await new AxeBuilder({ page }).include('section[aria-label]').analyze();
    expect(axe.violations).toEqual([]);
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    expect(
      (await new AxeBuilder({ page }).include('section[aria-label]').analyze()).violations
    ).toEqual([]);
    if (fa && test.info().project.name === 'mobile-safari')
      await page.screenshot({ path: '/tmp/barghsa-invitation-widget-fa-dark.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await region.getByRole('button', { name: fa ? 'پذیرفتن' : 'Accept', exact: true }).click();
    await expect(
      region.getByRole('button', { name: fa ? 'پذیرفتن' : 'Accept', exact: true })
    ).toBeDisabled();
    await expect(region).toContainText('Invited company');
    await region.getByRole('button', { name: fa ? 'تلاش دوباره' : 'Retry', exact: true }).click();
    await region.getByRole('button', { name: fa ? 'پذیرفتن' : 'Accept', exact: true }).click();
    const open = region.getByRole('button', {
      name: fa ? 'باز کردن پروفایل' : 'Open profile',
      exact: true,
    });
    await expect(open).toBeVisible();
    expect(switches).toBe(0);
    expect(creations).toBe(0);
    await expect(page).toHaveURL(/\/onboarding\/?$/);
    await open.click();
    await expect(page).toHaveURL(/\/app\/?$/);
    expect(switches).toBe(1);
    expect(creations).toBe(0);
  });
}
