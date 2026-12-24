import { tCatalogue } from '../../../packages/i18n/src/catalogue';
import { timezoneCityName } from '@barghsa/i18n/timezone';
import { tGift } from '@barghsa/i18n/gifts';
import { confirmDiscardDraft } from './catalogue-form-fixture';
import { checkChoiceTarget } from './route-presentation';
import { brandingText } from '@barghsa/i18n/branding';
import { tServiceSettings } from '@barghsa/i18n/service-settings';
import { notificationFormText } from '@barghsa/i18n/notification-forms';
import { aiModelFormText } from '@barghsa/i18n/ai-model-forms';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import { providerText, smsProviderText } from '@barghsa/i18n/providers';
import { emailProviderEntryText } from '@barghsa/i18n/email-provider-entry';
import { smsProviderEventLabel } from '@barghsa/i18n/provider-forms';
import { tVat } from '@barghsa/i18n/vat';
import { t as adminText } from '@barghsa/i18n/admin-ui';
import { tStaffTeams } from '@barghsa/i18n/staff-team-forms';
import { contractTemplatesText } from '@barghsa/i18n/contract-templates';
import { tWorkspace } from '@barghsa/i18n/workspace-admin';
import type { APIRequestContext, APIResponse, Page, Route } from '@playwright/test';
import { expandListFilters, test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import { isLoopbackUrl } from './local-network';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
let child: ChildProcess;
let fixtureLogs = '';
let http: {
  base: string;
  storageBrowserOrigin?: string;
  session: string;
  csrf: string;
  customerSession: string;
  customerCsrf: string;
  jobs: Record<string, { first: string; second: string; dead: string }>;
  readyAgentEditorModels: Record<string, { id: string; title: string }>;
  staffReviewActors: Record<string, { username: string; session: string; csrf: string }>;
};
let restoreNumberPreference: (() => Promise<void>) | null = null;

async function confirmDestructiveAction(page: Page, locale: 'en' | 'fa') {
  const dialog = page.getByRole('dialog');
  const confirm = dialog.getByRole('button', {
    name: locale === 'fa' ? 'تأیید' : 'Confirm',
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await approveRiskConfirmation(page, locale, 'destructive');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(dialog).toHaveCount(0);
}

async function publishNumericPreference(
  request: APIRequestContext,
  numberStyle: 'locale' | 'persian' | 'western',
  restoring = false
) {
  const headers = {
    cookie: `barghsa_session=${http.session}`,
    'x-csrf-token': http.csrf,
    origin: 'https://app.example.test',
  };
  const current = await request.get(`${http.base}/api/admin/branding/config`, { headers });
  expect(current.status()).toBe(200);
  const config = await current.json();
  if (!restoring)
    restoreNumberPreference = () =>
      publishNumericPreference(request, config.config.numberStyle ?? 'locale', true);
  const saved = await request.put(`${http.base}/api/admin/branding/config`, {
    headers,
    data: { expectedVersion: config.version, config: { ...config.config, numberStyle } },
  });
  expect(saved.status()).toBe(200);
  const draft = await saved.json();
  expect(
    (
      await request.post(`${http.base}/api/admin/branding/activate`, {
        headers,
        data: { draftId: draft.id, expectedVersion: draft.version },
      })
    ).status()
  ).toBe(200);
}

const pendingApiResponses = new Set<Promise<void>>();
async function forwardLiveRequest(
  route: Route,
  options: Parameters<Route['fetch']>[0],
  onResponse?: (response: APIResponse) => void
) {
  if (!isLoopbackUrl(new URL(options?.url ?? route.request().url())))
    throw new Error('Browser fixture can forward only to a loopback URL.');
  const pending = (async () => {
    const response = await route.fetch({ ...options, maxRedirects: 0 });
    onResponse?.(response);
    await route.fulfill({ response });
  })();
  pendingApiResponses.add(pending);
  try {
    await pending;
  } finally {
    pendingApiResponses.delete(pending);
  }
}
async function settleLiveRequests() {
  while (pendingApiResponses.size) await Promise.all([...pendingApiResponses]);
}
async function readFixtureOtp(challengeId: string, username: string): Promise<string> {
  const received = once(child, 'message', { signal: AbortSignal.timeout(5000) });
  child.send({ challengeId, username });
  const [reply] = await received;
  if (reply?.challengeId !== challengeId || !/^\d{6}$/.test(reply.code))
    throw new Error('The verified-contact fixture did not receive an OTP');
  return reply.code;
}

test.afterEach(async ({ page }) => {
  await settleLiveRequests();
  await page.unrouteAll({ behavior: 'wait' });
  const restore = restoreNumberPreference;
  restoreNumberPreference = null;
  if (restore) await restore();
});

test.beforeAll(async () => {
  test.setTimeout(90000);
  const require = createRequire(
    fileURLToPath(new URL('../../../packages/db/package.json', import.meta.url))
  );
  child = fork(
    require.resolve('tsx/cli'),
    [fileURLToPath(new URL('../../api/scripts/admin-ui-fixture.ts', import.meta.url))],
    { silent: true, env: { ...process.env, BARGHSA_BROWSER_FIXTURE_LOOPBACK: '1' } }
  );
  fixtureLogs = '';
  for (const stream of [child.stdout, child.stderr])
    stream?.on('data', (data) => {
      fixtureLogs = (fixtureLogs + String(data)).slice(-30000);
    });
  http = await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error(fixtureLogs || 'Fixture timeout')), 60000);
    child.once('message', (message) => {
      clearTimeout(timer);
      done(message as typeof http);
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', () => {
      clearTimeout(timer);
      reject(new Error(fixtureLogs || 'Fixture exited'));
    });
  });
});
test.afterAll(async ({}, testInfo) => {
  if (child && child.exitCode === null && child.connected)
    await new Promise<void>((done) => {
      const timer = setTimeout(() => child.kill('SIGTERM'), 15000);
      child.once('exit', () => {
        clearTimeout(timer);
        done();
      });
      child.send('stop');
    });
  if (testInfo.status !== testInfo.expectedStatus)
    await testInfo.attach('local-api-fixture.log', {
      body: fixtureLogs || 'No fixture output was captured.',
      contentType: 'text/plain',
    });
});

for (const locale of ['en', 'fa'])
  test(`team UI persists through the migrated API (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    // Forward to the isolated API without mocking any application response.
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      name = `Team live ${locale}`;
    await page.goto('/admin/staff-teams/new');
    await page.getByLabel(fa ? 'نام تیم' : 'Team name', { exact: true }).fill(name);
    await page.locator('#staff-team-skill').selectOption('ticket');
    await page.locator('#staff-team-tags').fill('collections');
    await page
      .getByRole('button', {
        name: tStaffTeams('admin.teams.addMember', fa ? 'fa' : 'en').replace('{name}', 'Member UI'),
        exact: true,
      })
      .click();
    await page
      .getByRole('combobox', { name: fa ? 'سرپرست تیم' : 'Team lead', exact: true })
      .click();
    await page.getByRole('option', { name: 'Member UI', exact: true }).click();
    await page.getByRole('button', { name: fa ? 'ذخیره تیم' : 'Save team', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const apiHeaders = { cookie: `barghsa_session=${http.session}` };
    const team = (
      (await (
        await page.request.get(`${http.base}/api/admin/staff-teams`, { headers: apiHeaders })
      ).json()) as Array<{
        id: string;
        name: string;
        memberUserIds: string[];
        leadUserId: string | null;
        skillTags: string[];
      }>
    ).find((item) => item.name === name)!;
    expect(team).toBeTruthy();
    expect(team.leadUserId).toBe('team-ui-member');
    expect(team.memberUserIds).toEqual(['team-ui-member']);
    expect(team.skillTags).toEqual(['ticket', 'collections']);
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await page.goto('/admin/staff-teams/assignment');
    const assignedTicketTeam = page.locator('#team-ticket');
    await assignedTicketTeam.click();
    await page.getByRole('option', { name, exact: true }).click();
    await page
      .getByRole('button', {
        name: fa ? 'ذخیره قوانین تخصیص' : 'Save assignment rules',
        exact: true,
      })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(
      (
        await (
          await page.request.get(`${http.base}/api/admin/config/assignment-rules`, {
            headers: apiHeaders,
          })
        ).json()
      ).ticket.teamId
    ).toBe(team.id);
    await settleLiveRequests();
    await page.reload();
    await expect(assignedTicketTeam).toHaveValue(name);
    await page.goto(`/admin/staff-teams/${team.id}`);
    await page.getByRole('link', { name: fa ? 'ویرایش تیم' : 'Edit team', exact: true }).click();
    await page.getByLabel(fa ? 'نام تیم' : 'Team name', { exact: true }).fill(`${name} revised`);
    await page.locator('#staff-team-skill').selectOption('invoice');
    await page.getByRole('button', { name: fa ? 'ذخیره تیم' : 'Save team', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('link', { name: `${name} revised`, exact: true }).click();
    await expect(page.getByRole('heading', { name: `${name} revised`, exact: true })).toBeVisible();
    expect(
      await (
        await page.request.get(`${http.base}/api/admin/staff-teams/${team.id}`, {
          headers: apiHeaders,
        })
      ).json()
    ).toMatchObject({ skillTags: ['ticket', 'collections', 'invoice'] });
    await page.screenshot({ path: `/tmp/barghsa-staff-teams-${locale}.png`, fullPage: true });
    await page.getByRole('button', { name: fa ? 'حذف تیم' : 'Delete team', exact: true }).click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      await (
        await page.request.get(`${http.base}/api/admin/staff-teams`, { headers: apiHeaders })
      ).json()
    ).toEqual([]);
  });

for (const locale of ['en', 'fa'] as const)
  test(`response targets persist and disable through the real API (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      enabled = fa ? 'فعال کردن هشدار — تیکت‌ها' : 'Enable alerts — Tickets',
      hours = fa ? 'ساعت — تیکت‌ها' : 'Hours — Tickets';
    const save = tServiceSettings('workflow.reviewChanges', locale),
      confirm = fa ? 'تأیید' : 'Confirm';
    await page.goto('/admin/service-targets/response-times/edit');
    await page.getByLabel(enabled, { exact: true }).check();
    await page.getByLabel(hours, { exact: true }).fill('48');
    await page.getByRole('button', { name: save, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: confirm, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByLabel(hours, { exact: true })).toHaveValue('48');
    await page.getByLabel(enabled, { exact: true }).uncheck();
    await page.getByRole('button', { name: save, exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: confirm, exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByLabel(enabled, { exact: true })).not.toBeChecked();
  });

for (const locale of ['en', 'fa'])
  test(`staff creation, role changes and disabling persist through the migrated API (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const actor = { ...http.staffReviewActors[locale]! };
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(
        route,
        {
          url: `${http.base}${url.pathname}${url.search}`,
          headers: {
            ...request.headers(),
            host: new URL(http.base).host,
            origin: 'https://app.example.test',
            cookie: `barghsa_session=${actor.session}`,
            'x-csrf-token': actor.csrf,
          },
        },
        (response) => {
          if (url.pathname !== '/api/auth/step-up/otp/verify' || !response.ok()) return;
          const cookies = Object.fromEntries(
            response
              .headersArray()
              .filter((header) => header.name.toLowerCase() === 'set-cookie')
              .map((header) => header.value.split(';', 1)[0]!.split('=', 2))
              .filter(([, value]) => value)
          );
          if (!cookies.barghsa_session || !cookies.barghsa_csrf)
            throw new Error('Verified step-up did not rotate the fixture session');
          actor.session = cookies.barghsa_session;
          actor.csrf = cookies.barghsa_csrf;
        }
      );
    });
    const fa = locale === 'fa',
      username = `new-staff-${locale}@example.test`;
    await page.goto('/admin/users/new');
    await page.locator('#staff-username').fill(username);
    await page.locator('#staff-firstName').fill('New');
    await page.locator('#staff-lastName').fill(`Staff ${locale}`);
    await page
      .getByRole('radio', {
        name: fa ? 'رمز عبور موقت یک‌بارمصرف' : 'One-time temporary password',
        exact: true,
      })
      .check();
    await page
      .locator('form')
      .getByRole('button', { name: fa ? 'ایجاد حساب کارمند' : 'Create staff user', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const password = await page.locator('#staff-created-password').inputValue();
    expect(password.length).toBeGreaterThanOrEqual(12);
    expect(
      await page.evaluate(() => JSON.stringify({ local: localStorage, session: sessionStorage }))
    ).not.toContain(password);
    await page
      .getByRole('link', { name: fa ? 'بستن نتیجه' : 'Dismiss result', exact: true })
      .click();
    await expect(page.locator('#staff-created-password')).toHaveCount(0);
    const row = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: username });
    await expect(row).toContainText(fa ? 'بدون نقش' : 'No roles');
    await row.locator('a').click();
    const accountUrl = page.url();
    const account = page.getByRole('region', {
      name: adminText('admin.staff.accountTitle', locale),
      exact: true,
    });
    await account
      .getByRole('link', { name: fa ? 'ویرایش نقش‌ها' : 'Edit roles', exact: true })
      .click();
    await expect(page.locator('form details')).toHaveAttribute('open', '');
    await page.getByRole('checkbox', { name: fa ? /مالی/ : /Finance/ }).check();
    await page.locator('#staff-role-reason').fill('Assign finance duties');
    await page
      .getByRole('button', { name: fa ? 'ذخیره نقش‌ها' : 'Save roles', exact: true })
      .click();
    const language = fa ? 'fa' : 'en';
    const stepUp = (key: string) => tWorkspace(`admin.stepUp.${key}`, language);
    const dialog = page.getByRole('dialog');
    const send = dialog.getByRole('button', { name: stepUp('send'), exact: true });
    await expect(send).toBeDisabled();
    await approveRiskConfirmation(page, language, 'destructive');
    await expect(send).toBeEnabled();
    const sent = page.waitForResponse('**/api/auth/step-up/otp/send');
    await send.click();
    const challenge = await sent;
    expect(challenge.status()).toBe(200);
    const { challengeId } = await challenge.json();
    await dialog
      .getByLabel(stepUp('code'), { exact: true })
      .fill(await readFixtureOtp(challengeId, actor.username));
    const verified = page.waitForResponse('**/api/auth/step-up/otp/verify');
    await dialog.getByRole('button', { name: stepUp('verify'), exact: true }).click();
    expect((await verified).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await page.goto(accountUrl);
    await expect(account).toContainText(fa ? 'مالی' : 'Finance');
    await account
      .getByRole('button', { name: fa ? 'تاریخچه مجوزها' : 'Permission history', exact: true })
      .click();
    const history = page.getByRole('region', {
      name: fa ? 'تاریخچه مجوزها' : 'Permission history',
      exact: true,
    });
    await expect(history).toContainText('Assign finance duties');
    await expect(history).toContainText(actor.username);
    await expect(history).toContainText(fa ? 'نقش‌های افزوده: مالی' : 'Roles added: Finance');
    await history
      .getByRole('button', { name: fa ? 'بستن تاریخچه' : 'Close history', exact: true })
      .click();
    await account
      .getByRole('button', { name: fa ? 'غیرفعال‌سازی حساب' : 'Disable account', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await settleLiveRequests();
    await page.reload();
    await expect(
      page.getByRole('main').getByText(fa ? 'غیرفعال' : 'Disabled', { exact: true })
    ).toBeVisible();
    await expect(page.locator('#staff-created-password')).toHaveCount(0);
    const response = await page.request.get(`${http.base}/api/admin/staff`, {
      headers: { cookie: `barghsa_session=${actor.session}` },
    });
    const result = await response.json();
    expect(
      result.items.find((user: { username: string }) => user.username === username)
    ).toMatchObject({ status: 'disabled', isAdmin: false, roles: [{ roleId: 'role-finance' }] });
  });

for (const locale of ['en', 'fa'])
  test(`expired staff activation can be reissued through the real API (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      username = `pending-${locale}@example.test`;
    await page.goto('/admin/users');
    const row = page.getByRole('row').or(page.getByRole('listitem')).filter({ hasText: username });
    await expect(row).toContainText(fa ? 'در انتظار فعال‌سازی' : 'Awaiting activation');
    await row.locator('a').click();
    await page
      .getByRole('button', {
        name: fa ? 'ارسال دوباره فعال‌سازی' : 'Resend activation',
        exact: true,
      })
      .click();
    await expect(page.getByRole('dialog')).toContainText(username);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByText(
        fa
          ? 'ایمیل فعال‌سازی در صف ارسال قرار گرفت.'
          : 'The activation email is queued for delivery.',
        { exact: true }
      )
    ).toBeVisible();
    const response = await page.request.get(`${http.base}/api/admin/staff`, {
      headers: { cookie: `barghsa_session=${http.session}` },
    });
    const result = await response.json();
    const account = result.items.find((user: { username: string }) => user.username === username);
    expect(account.activationPending).toBe(true);
    expect(new Date(account.activationExpiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(account).not.toHaveProperty('activationToken');
  });

for (const locale of ['en', 'fa'])
  test(`failed jobs can be retried in bulk, resolved, and recovered from dead letter (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      ids = http.jobs[locale]!;
    await page.goto('/admin/failed-jobs');
    const status = page.getByRole('combobox', {
      name: adminText('admin.jobs.status', locale),
      exact: true,
    });
    const savedJobs = await page.request.get(`${http.base}/api/admin/failed-jobs`, {
      headers: { cookie: `barghsa_session=${http.session}` },
    });
    expect(savedJobs.status()).toBe(200);
    const records = (await savedJobs.json()) as Array<{ id: string; jobType: string }>;
    const row = (id: string) => {
      const record = records.find((item) => item.id === id)!;
      const key = `admin.jobs.type.${record.jobType}`;
      const translated = adminText(key, locale);
      const name = translated === key ? record.jobType : translated;
      const accessibleName = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`);
      return page
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: accessibleName }) })
        .or(
          page
            .getByRole('list', { name: adminText('admin.jobs.title', locale), exact: true })
            .getByRole('listitem')
            .filter({ has: page.getByRole('heading', { name: accessibleName }) })
        );
    };
    await expect(row(ids.first)).toContainText('Local worker transport failed');
    await row(ids.first).getByRole('checkbox').check();
    await row(ids.second).getByRole('checkbox').check();
    await page
      .getByRole('button', { name: fa ? /اجرای دوباره موارد انتخاب‌شده/ : /Retry selected/ })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: adminText('admin.jobs.queueBulkRetry', locale), exact: true })
      .click();
    await expect(row(ids.first)).toHaveCount(0);
    await status.selectOption('retrying');
    await expect(row(ids.first)).toBeVisible();
    await expect(row(ids.second)).toBeVisible();
    await row(ids.first)
      .getByRole('button', { name: fa ? 'حل‌شده علامت زدن' : 'Resolve', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toContainText(
      adminText('admin.jobs.resolveConfirm', locale)
    );
    await expect(page.getByRole('dialog')).toContainText(
      adminText('admin.jobs.resolveScheduledRetry', locale)
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: adminText('admin.jobs.markResolved', locale), exact: true })
      .click();
    await expect(row(ids.first)).toHaveCount(0);
    await status.selectOption('resolved');
    await expect(page).toHaveURL((url) => url.searchParams.get('status') === 'resolved');
    const resolvedJob = row(ids.first).getByRole('link');
    await expect(resolvedJob).toHaveAttribute(
      'href',
      `/admin/failed-jobs/${ids.first}?status=resolved`
    );
    await resolvedJob.click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/admin/failed-jobs/${ids.first}` &&
        url.searchParams.get('status') === 'resolved'
    );
    await expect(page.getByRole('main')).toContainText('admin-ui@example.test');
    await page
      .getByRole('main')
      .getByRole('link', { name: tWorkspace('admin.jobs.title', locale), exact: true })
      .click();
    await expect(status).toHaveValue('resolved');
    await status.selectOption('dead_letter');
    await row(ids.dead)
      .getByRole('button', { name: fa ? 'اجرای دوباره' : 'Retry', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: adminText('admin.jobs.queueJobRetry', locale), exact: true })
      .click();
    await expect(row(ids.dead)).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await status.selectOption('retrying');
    await expect(row(ids.dead)).toBeVisible();
    await expect(row(ids.second)).toBeVisible();
  });

for (const locale of ['en', 'fa'])
  test(`failed notification actions persist through the migrated API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    await page.goto('/admin/failed-notifications');
    const recordRows = (event: string | RegExp) =>
      page
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: event, exact: true }) })
        .or(
          page
            .getByRole('list', {
              name: adminText('admin.notifications.deadLetter.title', locale),
              exact: true,
            })
            .getByRole('listitem')
            .filter({ has: page.getByRole('heading', { name: event, exact: true }) })
        );
    for (const [action, label, status] of [
      ['retry', fa ? 'تلاش مجدد' : 'Retry', 'retried'],
      ['resolve', fa ? 'حل‌شده' : 'Resolve', 'resolved'],
      ['dismiss', fa ? 'بستن' : 'Dismiss', 'dismissed'],
    ]) {
      const event = `triage.${locale}.${action}`;
      const row = recordRows(event);
      await expect(row).toBeVisible();
      await row.getByRole('link', { name: event, exact: true }).click();
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { name: event, exact: true })).toBeVisible();
      await main
        .getByText(adminText('admin.notifications.deadLetter.details', locale), {
          exact: true,
        })
        .click();
      await expect(main.locator('pre')).toContainText('***');
      await expect(main).not.toContainText('private-secret');
      await expect(main).not.toContainText('private@example.test');
      await page.goBack();
      await row.getByRole('button', { name: `${label} ${event}`, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(event);
      if (action === 'dismiss') await confirmDestructiveAction(page, fa ? 'fa' : 'en');
      else {
        await dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true }).click();
        await expect(dialog).toHaveCount(0);
      }
      await expect(row).toHaveCount(0);
      const response = await page.request.get(
        `${http.base}/api/admin/failed-notifications?status=${status}`,
        { headers: { cookie: `barghsa_session=${http.session}` } }
      );
      expect(response.status()).toBe(200);
      const records = (await response.json()) as Array<{
        eventKey: string;
        status: string;
        resolvedById: string;
      }>;
      expect(records.find((record) => record.eventKey === event)).toMatchObject({
        status,
        resolvedById: 'team-ui-admin',
      });
    }
    await settleLiveRequests();
    await page.reload();
    await expect(recordRows(new RegExp(`triage\\.${locale}\\.`))).toHaveCount(0);
  });

for (const locale of ['en', 'fa'])
  test(`upload policies edit, retain history and end through the real API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa',
      category = fa ? 'image' : 'document',
      name = fa ? 'تصاویر' : 'Documents';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    await page.goto('/admin/upload-policies');
    const row = page
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
      .or(
        page
          .getByRole('list', {
            name: fa ? 'محدودیت‌های مؤثر بارگذاری' : 'Effective upload limits',
            exact: true,
          })
          .getByRole('listitem')
          .filter({ has: page.getByRole('heading', { name, exact: true }) })
      );
    await expect(row).toContainText(fa ? 'پیش‌فرض استقرار' : 'Deployment defaults');
    await row
      .getByRole('link', { name: `${fa ? 'ایجاد سیاست' : 'Create policy'} ${name}`, exact: true })
      .click();
    const main = page.getByRole('main');
    const detail = `/admin/upload-policies/${category}`;
    for (const value of ['1', '2']) {
      await expect(main).toContainText(
        fa ? 'بارگذاری‌های در حال انجام' : 'uploads already in progress'
      );
      for (const checkbox of await main.getByRole('checkbox').all()) {
        if (await checkbox.isVisible()) await checkbox.uncheck();
      }
      await main.getByLabel(fa ? '.png' : '.pdf', { exact: true }).check();
      if (value === '2') {
        await main.locator('#upload-policy-size-unit').selectOption('bytes');
        await main.locator('#upload-policy-size').fill(fa ? '۲۰۹۷۱۵۲' : '2097152');
      } else {
        await main.locator('#upload-policy-size').fill(value);
      }
      await main
        .getByRole('button', { name: fa ? 'بازبینی سیاست' : 'Review policy', exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveCount(1);
      await dialog.getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.pathname.startsWith(`${detail}/versions/`));
      if (value === '1') {
        await main.getByRole('link', { name: fa ? 'ویرایش' : 'Edit', exact: true }).click();
        await expect(page).toHaveURL(`${detail}/edit`);
      }
    }
    const version = page.url();
    await main
      .getByRole('link', { name: fa ? 'تاریخچه نسخه‌ها' : 'Version history', exact: true })
      .click();
    const history = main.getByRole('list', {
      name: fa ? 'تاریخچه نسخه‌ها' : 'Version history',
      exact: true,
    });
    await expect(history.getByRole('listitem')).toHaveCount(2);
    await expect(history).toContainText(fa ? 'پایان‌یافته' : 'Ended');
    await settleLiveRequests();
    await page.goto(version);
    await main
      .getByRole('button', { name: fa ? 'پایان سیاست' : 'End policy', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(fa ? 'ممکن است فایل‌های بیشتری' : 'may allow more files');
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(main).toContainText(fa ? 'پایان‌یافته' : 'Ended');
    const response = await page.request.get(
      `${http.base}/api/admin/upload-policies?category=${category}`,
      { headers: { cookie: `barghsa_session=${http.session}` } }
    );
    const policies = (await response.json()) as Array<{
      status: string;
      maxSizeBytes: number;
      createdBy: string;
    }>;
    expect(policies).toHaveLength(2);
    expect(
      policies.every(
        (policy) => policy.status === 'expired' && policy.createdBy === 'team-ui-admin'
      )
    ).toBe(true);
    expect(policies.map((policy) => policy.maxSizeBytes)).toEqual([2 * 1024 * 1024, 1024 * 1024]);
  });

for (const locale of ['en', 'fa'] as const)
  test(`storage configuration persists through the real API (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    const status = page.getByRole('main').getByRole('status');
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    await page.goto('/admin/storage/edit');
    await expect(page.getByLabel(fa ? 'مخزن' : 'Bucket', { exact: true })).toHaveValue(
      'test-evidence'
    );
    await page
      .getByLabel(fa ? 'کلید دسترسی' : 'Access key', { exact: true })
      .fill(`browser-key-${locale}`);
    await page
      .getByLabel(fa ? 'کلید محرمانه' : 'Secret key', { exact: true })
      .fill(`browser-secret-${locale}`);
    await page
      .getByRole('button', { name: fa ? 'آزمایش اتصال' : 'Test connection', exact: true })
      .click();
    const testedResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/admin/storage/test-connection' &&
        response.request().method() === 'POST'
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    expect((await testedResponse).status()).toBe(200);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const tested = adminText('admin.storage.tested', locale);
    await expect(status.filter({ hasText: tested })).toContainText(tested);
    await page
      .getByRole('button', { name: fa ? 'ذخیره و فعال‌سازی' : 'Save and activate', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByLabel(fa ? 'کلید محرمانه' : 'Secret key', { exact: true })).toHaveValue(
      ''
    );
    const activated = adminText('admin.storage.saved', locale);
    await expect(status.filter({ hasText: activated })).toHaveText(activated);
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByLabel(fa ? 'کلید دسترسی' : 'Access key', { exact: true })).toHaveValue(
      `browser-key-${locale}`
    );
    const saved = await page.request.get(`${http.base}/api/admin/storage/config`, {
      headers: { cookie: `barghsa_session=${http.session}` },
    });
    expect(await saved.json()).toMatchObject({
      accessKeyId: `browser-key-${locale}`,
      hasSecretKey: true,
    });
    expect(await saved.text()).not.toContain(`browser-secret-${locale}`);
    await page
      .getByRole('link', { name: adminText('admin.storage.cleanupTitle', locale), exact: true })
      .click();
    await page.locator('#storage-cleanup-hours').fill('48');
    await page
      .getByRole('button', {
        name: fa ? 'ذخیره زمان پاک‌سازی' : 'Save cleanup age',
        exact: true,
      })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const cleanup = await page.request.get(
      `${http.base}/api/admin/storage/multipart-cleanup-policy`,
      {
        headers: { cookie: `barghsa_session=${http.session}` },
      }
    );
    expect(await cleanup.json()).toMatchObject({ hours: 48 });
    await settleLiveRequests();
    await page.reload();
    await expect(page.locator('#storage-cleanup-hours')).toHaveValue('48');
    await page.screenshot({ path: `/tmp/storage-config-${locale}.png`, fullPage: true });
  });

for (const locale of ['en', 'fa'])
  test(`reconciliation review persists through the migrated API (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      description = `Reconciliation live ${locale}`;
    const word = (key: string) => adminText(`admin.reconciliation.${key}`, locale);
    async function applyStatus(status: 'investigating' | 'resolved') {
      await expandListFilters(page, fa ? 'fa' : 'en', word('filters'));
      await page.getByLabel(fa ? 'وضعیت' : 'Status', { exact: true }).selectOption(status);
      const filtered = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          response.request().method() === 'GET' &&
          url.pathname === '/api/admin/reconciliation/items' &&
          url.searchParams.get('status') === status
        );
      });
      await page
        .getByRole('button', { name: fa ? 'اعمال فیلترها' : 'Apply filters', exact: true })
        .click();
      expect((await filtered).status()).toBe(200);
      // The queue retains earlier rows while a URL-backed filter is loading.
      await expect(page.locator('[data-slot="list-content"]')).not.toHaveAttribute(
        'aria-busy',
        'true'
      );
    }
    await page.goto('/admin/reconciliation');
    await page.getByRole('link', { name: description, exact: true }).click();
    await expect(page.getByRole('main')).toContainText('9007199254740993');
    await page
      .getByRole('button', { name: fa ? 'شروع بررسی' : 'Investigate', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto('/admin/reconciliation');
    await applyStatus('investigating');
    await page.getByRole('link', { name: description, exact: true }).click();
    await page.getByRole('link', { name: word('resolve'), exact: true }).click();
    await page.getByLabel(word('resolutionNote'), { exact: true }).fill(`Reviewed ${locale}`);
    await page.getByRole('button', { name: word('reviewResolution'), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.goto('/admin/reconciliation');
    await applyStatus('resolved');
    await page.getByRole('link', { name: description, exact: true }).click();
    await expect(page.getByRole('main')).toContainText(`Reviewed ${locale}`);
    await page.screenshot({ path: `/tmp/reconciliation-${locale}.png`, fullPage: true });
    await page.getByRole('link', { name: word('close'), exact: true }).click();
    await page.getByLabel(word('closureReason'), { exact: true }).fill(`Closed ${locale}`);
    await page.getByRole('button', { name: word('reviewClosure'), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const records = (await (
      await page.request.get(`${http.base}/api/admin/reconciliation/items?status=closed`, {
        headers: { cookie: `barghsa_session=${http.session}` },
      })
    ).json()) as Array<{ description: string; resolutionNote: string }>;
    expect(records.find((row) => row.description === description)?.resolutionNote).toBe(
      `Reviewed ${locale}`
    );
  });

for (const locale of ['en', 'fa'])
  test(`green rules save independent modes and explain unusable products (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    async function confirmAndWaitForSavedRules() {
      const refreshed = Promise.all([
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === '/api/admin/config/green-electricity-rules' &&
            response.request().method() === 'PUT'
        ),
        page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname ===
              '/api/admin/config/green-electricity-rules/safety-status' &&
            response.request().method() === 'GET'
        ),
      ]);
      await page
        .getByRole('dialog')
        .getByRole('button', {
          name: locale === 'fa' ? 'تأیید' : 'Confirm',
          exact: true,
        })
        .click();
      for (const response of await refreshed) {
        expect(response.status()).toBe(200);
        expect(await response.finished()).toBeNull();
      }
    }
    const headers = {
        cookie: `barghsa_session=${http.session}`,
        'x-csrf-token': http.csrf,
        origin: 'https://app.example.test',
      },
      fa = locale === 'fa';
    const products = (await (
      await page.request.get(`${http.base}/api/admin/catalogue/products`, { headers })
    ).json()) as Array<{ id: string; systemKey: string }>;
    const product = products.find((p) => p.systemKey === 'green')!;
    expect(
      (
        await page.request.put(`${http.base}/api/admin/catalogue/products/${product.id}`, {
          headers,
          data: { status: 'active' },
        })
      ).status()
    ).toBe(200);
    await publishNumericPreference(page.request, fa ? 'western' : 'persian');
    await page.goto('/admin/electricity-rules/rules/edit');
    const simple = page.getByRole('group', {
        name: fa ? 'سفارش ساده' : 'Simple orders',
        exact: true,
      }),
      advanced = page.getByRole('group', {
        name: fa ? 'سفارش پیشرفته' : 'Advanced orders',
        exact: true,
      });
    await simple.getByRole('checkbox').check();
    await advanced.getByRole('checkbox').check();
    const simpleShare = simple.locator('#simpleOrder-share');
    const advancedShare = advanced.locator('#advancedOrder-share');
    await simple.locator('#simpleOrder-threshold').fill('1500');
    await advanced.locator('#advancedOrder-threshold').fill('2100');
    await simpleShare.fill(fa ? '۰٫۱' : '0.1');
    await advancedShare.fill('100');
    const readRules = async () => {
      const response = await page.request.get(
        `${http.base}/api/admin/config/green-electricity-rules`,
        { headers }
      );
      expect(response.status()).toBe(200);
      return response.json();
    };
    const beforeIncompatible = await readRules();
    const incompatible = await page.request.put(
      `${http.base}/api/admin/config/green-electricity-rules`,
      {
        headers,
        data: {
          simpleOrder: {
            mandatoryGreenEnabled: true,
            averagePowerThresholdKw: 1500,
            mandatoryGreenSharePercent: 0.1,
          },
          advancedOrder: {
            mandatoryGreenEnabled: true,
            averagePowerThresholdKw: 2100,
            mandatoryGreenSharePercent: 100,
          },
        },
      }
    );
    expect(incompatible.status()).toBe(400);
    expect(await readRules()).toEqual(beforeIncompatible);
    await expect(advancedShare).toHaveValue('100');
    await advancedShare.fill(fa ? '۹۹٫۹' : '99.9');
    await page
      .getByRole('button', { name: fa ? 'ذخیره قواعد' : 'Save rules', exact: true })
      .click();
    await confirmAndWaitForSavedRules();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await expect(simple.locator('#simpleOrder-threshold')).toHaveValue('1500');
    await expect(advanced.locator('#advancedOrder-threshold')).toHaveValue('2100');
    await expect(simpleShare).toHaveValue('0.1');
    await expect(advancedShare).toHaveValue('99.9');
    await expect(simple).toContainText(fa ? '0.1%' : '۰٫۱٪');
    await expect(advanced).toContainText(fa ? '99.9%' : '۹۹٫۹٪');
    const config = await (
      await page.request.get(`${http.base}/api/admin/config/green-electricity-rules`, { headers })
    ).json();
    expect(config).toMatchObject({
      simpleOrder: {
        mandatoryGreenEnabled: true,
        averagePowerThresholdKw: 1500,
        mandatoryGreenSharePercent: 0.1,
      },
      advancedOrder: {
        mandatoryGreenEnabled: true,
        averagePowerThresholdKw: 2100,
        mandatoryGreenSharePercent: 99.9,
      },
    });
    expect(
      (
        await page.request.put(`${http.base}/api/admin/catalogue/products/${product.id}`, {
          headers,
          data: { status: 'inactive' },
        })
      ).status()
    ).toBe(200);
    await page.getByRole('button', { name: fa ? 'تازه‌سازی' : 'Refresh', exact: true }).click();
    await expect(simple.getByRole('alert')).toContainText(
      fa ? 'محصول غیرفعال' : 'Product is inactive'
    );
    await page.screenshot({ path: `/tmp/green-rules-${locale}.png`, fullPage: true });
    await page
      .getByRole('button', { name: fa ? 'ذخیره قواعد' : 'Save rules', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(simple.getByRole('checkbox')).toBeFocused();
    await expect(simple.getByRole('checkbox')).toHaveAttribute('aria-invalid', 'true');
    await simple.getByRole('checkbox').uncheck();
    await advanced.getByRole('checkbox').uncheck();
    await page
      .getByRole('button', { name: fa ? 'ذخیره قواعد' : 'Save rules', exact: true })
      .click();
    await confirmAndWaitForSavedRules();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(simple.getByRole('alert')).toHaveCount(0);
  });

for (const locale of ['en', 'fa'])
  test(`contract limits save and reload through the migrated API (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa';
    await page.goto('/admin/contract-limits/edit');
    await page
      .getByLabel(tWorkspace('admin.contractLimits.maxQuantityIncreasePercent', locale), {
        exact: true,
      })
      .fill('0');
    await page
      .getByLabel(tWorkspace('admin.contractLimits.maxContractDuration', locale), {
        exact: true,
      })
      .fill(fa ? '36' : '24');
    await page
      .getByLabel(tWorkspace('admin.contractLimits.leadTimeDays', locale), { exact: true })
      .fill('7');
    await page
      .getByRole('button', { name: fa ? 'ذخیره محدودیت‌ها' : 'Save limits', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await expect(
      page.getByLabel(tWorkspace('admin.contractLimits.maxQuantityIncreasePercent', locale), {
        exact: true,
      })
    ).toHaveValue('0');
    await expect(
      page.getByLabel(tWorkspace('admin.contractLimits.maxContractDuration', locale), {
        exact: true,
      })
    ).toHaveValue(fa ? '36' : '24');
    const config = await (
      await page.request.get(`${http.base}/api/admin/config/contract-electricity-limits`, {
        headers: { cookie: `barghsa_session=${http.session}` },
      })
    ).json();
    expect(config).toEqual({
      maxQuantityIncreasePercent: 0,
      maxContractDuration: fa ? 36 : 24,
      leadTimeDays: 7,
    });
    await page.screenshot({ path: `/tmp/contract-limits-${locale}.png`, fullPage: true });
  });

for (const locale of ['en', 'fa'] as const)
  test(`AI model UI persists through the migrated API (${locale})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const modelWrites: string[] = [];
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.pathname.startsWith('/api/admin/ai-models/') && request.method() === 'PUT')
        modelWrites.push(url.pathname);
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const fa = locale === 'fa',
      title = `Local AI ${locale}`;
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    await page.goto('/admin/ai-models');
    await page.getByRole('link', { name: fa ? 'افزودن مدل' : 'Add model', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان مدل' : 'Model title', { exact: true }).fill(title);
    await page
      .getByLabel(fa ? 'نشانی پایه' : 'Base URL', { exact: true })
      .fill('http://127.0.0.1:1/v1');
    await page
      .getByLabel(fa ? 'شناسه مدل نزد ارائه‌دهنده' : 'Provider model name', { exact: true })
      .fill('local-only-model');
    await page
      .getByLabel(fa ? 'کلید API' : 'API token', { exact: true })
      .fill('browser-test-private-token');
    await page
      .getByRole('group', { name: aiModelFormText('maxTokensPresets', locale), exact: true })
      .getByRole('button', { name: /^(512|۵۱۲)$/ })
      .click();
    await page
      .getByRole('group', { name: aiModelFormText('temperaturePresets', locale), exact: true })
      .getByRole('button', { name: new RegExp(aiModelFormText('temperatureBalanced', locale)) })
      .click();
    await page.getByRole('button', { name: fa ? 'ذخیره مدل' : 'Save model', exact: true }).click();
    await expect(page.getByRole('dialog').locator('#model-response-review')).toContainText('0.5');
    await confirm();
    const card = page.getByRole('main');
    const heading = card.getByRole('heading', { name: title, exact: true });
    await expect(heading).toBeVisible();
    const recordUrl = page.url();
    expect(new URL(recordUrl).pathname).toMatch(/^\/admin\/ai-models\/[a-z0-9-]+$/);
    await expect(card).not.toContainText('browser-test-private-token');
    await card.getByRole('link', { name: fa ? 'ویرایش' : 'Edit', exact: true }).click();
    await expect(page.locator('#ai-model-token')).toHaveCount(0);
    await expect(page.locator('#ai-model-max-tokens')).toHaveValue('512');
    await expect(page.locator('#ai-model-temperature')).toHaveValue('0.5');
    await page
      .getByLabel(fa ? 'نشانی پایه' : 'Base URL', { exact: true })
      .fill('http://127.0.0.1:2/v1');
    const beforeInvalidSave = modelWrites.length;
    await page.getByRole('button', { name: fa ? 'ذخیره مدل' : 'Save model', exact: true }).click();
    await expect(page.locator('#ai-model-token-choice')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('main[data-area=admin]')).toContainText(
      aiModelFormText('tokenChoice', locale)
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(modelWrites).toHaveLength(beforeInvalidSave);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    const catalogueResponse = await page.request.get(`${http.base}/api/admin/ai-models`, {
      headers,
    });
    expect(catalogueResponse.status()).toBe(200);
    const stored = (await catalogueResponse.json()).find(
      (model: { title: string }) => model.title === title
    );
    expect(stored.baseUrl).toBe('http://127.0.0.1:1/v1');
    expect(stored.config).toEqual({ max_tokens: 512, temperature: 0.5 });
    const unsafeDestination = await page.request.put(
      `${http.base}/api/admin/ai-models/${stored.id}`,
      {
        headers,
        data: { baseUrl: 'http://127.0.0.1:2/v1' },
      }
    );
    expect(unsafeDestination.status()).toBe(400);
    const refused = await unsafeDestination.json();
    expect(refused.error.code).toBe('AI_MODEL_TOKEN_REENTRY_REQUIRED');
    expect(refused.error.message).toBe('Invalid input value');
    await page
      .getByLabel(fa ? 'تغییر کلید' : 'Token change', { exact: true })
      .selectOption('clear');
    await page.getByRole('button', { name: fa ? 'ذخیره مدل' : 'Save model', exact: true }).click();
    await confirm();
    await expect(page).toHaveURL(recordUrl);
    await settleLiveRequests();
    await page.reload();
    await expect(card).toContainText('127.0.0.1:2');
    await expect(card).toContainText(fa ? 'بدون کلید' : 'No token');
    await card
      .getByRole('button', { name: fa ? 'آزمایش اتصال' : 'Test connection', exact: true })
      .click();
    await confirm();
    await expect(card).toContainText(fa ? 'اتصال ناموفق' : 'Unreachable');
    await page.screenshot({ path: `/tmp/ai-models-${locale}.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await page.screenshot({ path: `/tmp/ai-models-mobile-${locale}.png`, fullPage: true });
    const configureBudget = card.getByRole('link', {
      name: adminText('admin.aiModels.budgetEdit', locale),
      exact: true,
    });
    const saveBudget = card.getByRole('button', {
      name: adminText('admin.aiModels.budgetSave', locale),
      exact: true,
    });
    const tokenLimit = page.locator('#ai-model-monthlyTokenLimit');
    const budgetEndpoint = `${http.base}/api/admin/ai-models/${stored.id}`;
    await configureBudget.click();
    await tokenLimit.fill(fa ? '۱۰۰۰' : '1000');
    await saveBudget.click();
    await expect(page.getByRole('dialog').locator('#model-budget-review')).toContainText(
      aiModelFormText('budgetReview', locale)
    );
    await confirm();
    await expect(page).toHaveURL(recordUrl);
    const budgetReceipt = await page.request.get(budgetEndpoint, { headers });
    expect(await budgetReceipt.json()).toMatchObject({
      budget: { monthlyTokenLimit: 1000, monthlyCostLimitMicros: null, usedInputTokens: 0 },
    });
    await configureBudget.click();
    await expect(tokenLimit).toHaveValue('1000');
    await tokenLimit.fill('');
    await saveBudget.click();
    await expect(page.getByRole('dialog')).toContainText(aiModelFormText('budgetRemove', locale));
    await confirm();
    await expect(page).toHaveURL(recordUrl);
    const removedBudgetReceipt = await page.request.get(budgetEndpoint, { headers });
    expect(await removedBudgetReceipt.json()).toMatchObject({ budget: null });
    await card.getByRole('button', { name: fa ? 'حذف' : 'Delete', exact: true }).click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page).toHaveURL('/admin/ai-models');
    await expect(heading).toHaveCount(0);
  });

for (const locale of ['en', 'fa'])
  test(`knowledge-base UI persists through the migrated API (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const name = `KB live ${locale}`,
      renamed = `${name} edited`,
      groupName = `KB group ${locale}`;
    await page.goto('/admin/knowledge-bases');
    await page
      .getByRole('link', { name: fa ? 'افزودن پایگاه دانش' : 'Add knowledge base', exact: true })
      .click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(name);
    const description = page.locator('#kb-description');
    await page.locator('details').filter({ has: description }).locator('summary').click();
    await description.fill('Meter guidance');
    await expect(page.locator('#kb-chunk-size')).toBeHidden();
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    await confirm();
    await page
      .getByRole('link', { name: `${fa ? 'ویرایش' : 'Edit'} ${name}`, exact: true })
      .click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(renamed);
    await page.locator('#kb-indexing > summary').press('Enter');
    await page.locator('#kb-chunk-size').fill(fa ? '۱۲۰۰' : '1200');
    await page.locator('#kb-chunk-overlap').fill(fa ? '۱۸۰' : '180');
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    await confirm();
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
    const headers = { cookie: `barghsa_session=${http.session}` };
    const kbs = (await (
      await page.request.get(`${http.base}/api/admin/knowledge-bases`, { headers })
    ).json()) as Array<{ id: string; title: string; description: string }>;
    const kb = kbs.find((item) => item.title === renamed)!;
    expect(kb.description).toBe('Meter guidance');
    expect(kb).toMatchObject({
      chunkingStrategy: { size: 1200, overlap: 180 },
      vectorEmbeddingModel: null,
    });
    await expect(page).toHaveURL(`/admin/knowledge-bases/${kb.id}`);
    await page.getByRole('link', { name: fa ? 'اسناد' : 'Documents', exact: true }).click();
    await page
      .getByRole('link', {
        name: knowledgePolicyFormText('addDocument', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await page
      .getByRole('combobox', { name: fa ? 'انتخاب سند' : 'Choose a document', exact: true })
      .click();
    await page.getByRole('option', { name: 'Knowledge guide.pdf', exact: true }).click();
    await page
      .getByRole('button', { name: fa ? 'پیوست سند' : 'Attach document', exact: true })
      .click();
    await confirm();
    await page
      .getByRole('link', {
        name: knowledgePolicyFormText('backToDocuments', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await expect(page.getByText('Knowledge guide.pdf', { exact: true })).toBeVisible();
    const withDocument = await (
      await page.request.get(`${http.base}/api/admin/knowledge-bases/${kb.id}`, { headers })
    ).json();
    expect(withDocument.documents).toEqual([
      expect.objectContaining({
        storageKey: 'uploads/document/kb-ui.pdf',
        processingStatus: 'pending',
      }),
    ]);
    await page
      .getByRole('button', {
        name: `${fa ? 'حذف پیوند سند' : 'Detach document'} Knowledge guide.pdf`,
        exact: true,
      })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (
        await (
          await page.request.get(`${http.base}/api/admin/knowledge-bases/${kb.id}`, { headers })
        ).json()
      ).documents
    ).toEqual([]);
    const candidates = await (
      await page.request.get(`${http.base}/api/admin/knowledge-bases/documents/available`, {
        headers,
      })
    ).json();
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ storageKey: 'uploads/document/kb-ui.pdf' }),
      ])
    );
    await page.goto('/admin/knowledge-bases?kind=kb-groups');
    await page.getByRole('link', { name: fa ? 'افزودن گروه' : 'Add group', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(groupName);
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    await confirm();
    await expect(page).toHaveURL((url) =>
      url.pathname.startsWith('/admin/knowledge-bases/groups/')
    );
    await page
      .getByLabel(fa ? 'انتخاب پایگاه دانش' : 'Choose a knowledge base', { exact: true })
      .fill(renamed);
    await page.getByRole('option', { name: renamed, exact: true }).click();
    await page
      .getByRole('button', { name: fa ? 'افزودن به گروه' : 'Add to group', exact: true })
      .click();
    await confirm();
    const groups = (await (
      await page.request.get(`${http.base}/api/admin/kb-groups`, { headers })
    ).json()) as Array<{ id: string; title: string; memberCount: number }>;
    const group = groups.find((item) => item.title === groupName)!;
    expect(group.memberCount).toBe(1);
    await page
      .getByRole('button', {
        name: `${fa ? 'حذف از گروه' : 'Remove from group'} ${renamed}`,
        exact: true,
      })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (
        await (
          await page.request.get(`${http.base}/api/admin/kb-groups/${group.id}`, { headers })
        ).json()
      ).members
    ).toEqual([]);
    await page
      .getByRole('main')
      .getByRole('button', { name: fa ? 'حذف' : 'Delete', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page.getByRole('heading', { name: groupName, exact: true })).toHaveCount(0);
    await page
      .getByRole('button', { name: fa ? 'پایگاه‌های دانش' : 'Knowledge bases', exact: true })
      .click();
    await page
      .getByRole('button', { name: `${fa ? 'حذف' : 'Delete'} ${renamed}`, exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (
        await page.request.get(`${http.base}/api/admin/knowledge-bases/${kb.id}`, { headers })
      ).status()
    ).toBe(404);
  });

for (const locale of ['en', 'fa'])
  test(`AI policy UI persists through the migrated API (${locale})`, async ({ page, isMobile }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const name = `Policy live ${locale}`,
      renamed = `${name} edited`,
      groupName = `Policy group ${locale}`;
    const referenceTitle = `Policy reference ${locale}`;
    const reference = await page.request.post(`${http.base}/api/admin/knowledge-bases`, {
      headers: {
        cookie: `barghsa_session=${http.session}`,
        'x-csrf-token': http.csrf,
        origin: 'https://app.example.test',
      },
      data: {
        title: referenceTitle,
        audience: 'admin',
        sourceType: 'document',
        sourceConfig: {},
        chunkingStrategy: { size: 800, overlap: 100 },
        vectorEmbeddingModel: null,
      },
    });
    expect(reference.status()).toBe(201);
    const { id: referenceId } = (await reference.json()) as { id: string };
    await page.goto('/admin/policies');
    await page.getByRole('link', { name: fa ? 'افزودن سیاست' : 'Add policy', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(name);
    const description = page.locator('#policy-description');
    await page.locator('details').filter({ has: description }).locator('summary').click();
    await description.fill('Meter guidance');
    await page.locator('#policy-type').selectOption('data_access_scope');
    const scopePicker = page.locator('#policy-items');
    await scopePicker.scrollIntoViewIfNeeded();
    await scopePicker.fill(referenceTitle);
    const option = page.getByRole('option', { name: referenceTitle, exact: true });
    const selectedReferences = page.getByRole('list', {
      name: knowledgePolicyFormText('scopeSelected', locale),
      exact: true,
    });
    const savePolicy = page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true });
    if (isMobile) await option.tap();
    else await option.click();
    await expect(selectedReferences).toContainText(referenceTitle);
    if (isMobile) await savePolicy.tap();
    else await savePolicy.click();
    await confirm();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    const headers = { cookie: `barghsa_session=${http.session}` };
    const policyId = new URL(page.url()).pathname.split('/').at(-1);
    const persisted = await page.request.get(`${http.base}/api/admin/policies/${policyId}`, {
      headers,
    });
    expect(persisted.status()).toBe(200);
    expect(await persisted.json()).toMatchObject({
      policyType: 'data_access_scope',
      rules: { scopes: [`kb:${referenceId}`] },
    });
    await page
      .getByRole('link', { name: `${fa ? 'ویرایش' : 'Edit'} ${name}`, exact: true })
      .click();
    await expect(selectedReferences).toContainText(referenceTitle);
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(renamed);
    await page
      .getByLabel(fa ? 'نوع سیاست' : 'Policy type', { exact: true })
      .selectOption('response_style');
    await page.getByLabel(fa ? 'لحن' : 'Tone', { exact: true }).fill('Clear and concise');
    await page.locator('#policy-language').selectOption(locale);
    await page.locator('#policy-length').fill('1200');
    await page.getByLabel(fa ? 'فعال' : 'Enabled', { exact: true }).uncheck();
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByRole('heading', { name: renamed, exact: true })).toBeVisible();
    const kbs = (await (
      await page.request.get(`${http.base}/api/admin/policies`, { headers })
    ).json()) as Array<{ id: string; title: string; description: string }>;
    const kb = kbs.find((item) => item.title === renamed)!;
    expect(kb.description).toBe('Meter guidance');
    expect(kb).toMatchObject({
      policyType: 'response_style',
      enabled: false,
      rules: { tone: 'Clear and concise', language: locale, maxLength: 1200 },
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: `/tmp/ai-policies-${locale}.png`, fullPage: true });
    const rateTitle = `Policy rate ${locale}`;
    await page.goto('/admin/policies/new');
    await page.locator('#policy-title').fill(rateTitle);
    await page.locator('#policy-type').selectOption('rate_limit');
    await page.locator('#policy-max-requests').fill(fa ? '۷' : '7');
    await page.getByRole('button', { name: fa ? /^[۵5] دقیقه$/ : /^[۵5] min$/ }).click();
    await expect(page.locator('#policy-window-seconds')).toHaveValue('300');
    const rateSummary = await page.locator('#policy-rate-preview').innerText();
    await savePolicy.click();
    await expect(page.getByRole('dialog')).toContainText(rateSummary);
    await confirm();
    await expect(page.getByRole('heading', { name: rateTitle, exact: true })).toBeVisible();
    const rateId = new URL(page.url()).pathname.split('/').at(-1);
    const rateReceipt = await page.request.get(`${http.base}/api/admin/policies/${rateId}`, {
      headers,
    });
    expect(rateReceipt.status()).toBe(200);
    expect(await rateReceipt.json()).toMatchObject({
      policyType: 'rate_limit',
      rules: { maxRequests: 7, windowSeconds: 300 },
    });
    const formatTitle = `Policy format ${locale}`;
    await page.goto('/admin/policies/new');
    await page.locator('#policy-title').fill(formatTitle);
    await page.locator('#policy-type').selectOption('output_format');
    await page.locator('#policy-format input[value=json_object]').check();
    await savePolicy.click();
    await expect(page.getByRole('dialog')).toContainText(
      knowledgePolicyFormText('formatJsonHelp', locale)
    );
    await confirm();
    await expect(page.getByRole('heading', { name: formatTitle, exact: true })).toBeVisible();
    const formatId = new URL(page.url()).pathname.split('/').at(-1);
    const formatReceipt = await page.request.get(`${http.base}/api/admin/policies/${formatId}`, {
      headers,
    });
    expect(formatReceipt.status()).toBe(200);
    expect(await formatReceipt.json()).toMatchObject({
      policyType: 'output_format',
      rules: { format: 'json_object' },
    });
    await page.goto('/admin/policies?kind=policy-groups');
    await page.getByRole('link', { name: fa ? 'افزودن گروه' : 'Add group', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(groupName);
    await page.getByRole('button', { name: fa ? 'ذخیره' : 'Save', exact: true }).click();
    await confirm();
    await expect(page).toHaveURL((url) => url.pathname.startsWith('/admin/policies/groups/'));
    await page.getByLabel(fa ? 'انتخاب سیاست' : 'Choose a policy', { exact: true }).fill(renamed);
    await page.getByRole('option', { name: renamed, exact: true }).click();
    await page
      .getByRole('button', { name: fa ? 'افزودن به گروه' : 'Add to group', exact: true })
      .click();
    await confirm();
    const groups = (await (
      await page.request.get(`${http.base}/api/admin/policy-groups`, { headers })
    ).json()) as Array<{ id: string; title: string; memberCount: number }>;
    const group = groups.find((item) => item.title === groupName)!;
    expect(group.memberCount).toBe(1);
    await page
      .getByRole('button', {
        name: `${fa ? 'حذف از گروه' : 'Remove from group'} ${renamed}`,
        exact: true,
      })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (
        await (
          await page.request.get(`${http.base}/api/admin/policy-groups/${group.id}`, { headers })
        ).json()
      ).members
    ).toEqual([]);
    await page
      .getByRole('main')
      .getByRole('button', { name: fa ? 'حذف' : 'Delete', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page.getByRole('heading', { name: groupName, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: fa ? 'سیاست‌ها' : 'Policies', exact: true }).click();
    await page
      .getByRole('button', { name: `${fa ? 'حذف' : 'Delete'} ${renamed}`, exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (await page.request.get(`${http.base}/api/admin/policies/${kb.id}`, { headers })).status()
    ).toBe(404);
  });

for (const locale of ['en', 'fa'])
  test(`agent slot UI persists through the migrated API (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    const modelResponse = await page.request.post(`${http.base}/api/admin/ai-models`, {
      headers,
      data: {
        title: `Slot model ${locale}`,
        providerType: 'openai_compatible',
        baseUrl: 'https://example.test',
        modelName: 'test',
      },
    });
    expect(modelResponse.status()).toBe(201);
    const model = await modelResponse.json();
    const agentResponse = await page.request.post(`${http.base}/api/admin/agents`, {
      headers,
      data: {
        title: `Slot support ${locale}`,
        modelId: model.id,
        kbIds: [],
        policyIds: [],
        enabled: false,
      },
    });
    expect(agentResponse.status()).toBe(201);
    const agent = await agentResponse.json();
    expect(agent.enabled).toBe(false);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    await page.goto('/admin/agent-slots/individual_chatbot/edit');
    const individual = page.locator('#slot-individual_chatbot');
    await individual.fill(agent.title);
    await page.getByRole('option', { name: agent.title, exact: true }).click();
    await page
      .getByRole('button', {
        name: fa ? 'ذخیره تخصیص گفت‌وگوی شخص حقیقی' : 'Save assignment Individual chatbot',
        exact: true,
      })
      .click();
    await confirm();
    await expect(page).toHaveURL('/admin/agent-slots/individual_chatbot');
    await settleLiveRequests();
    await page.reload();
    await expect(page.getByRole('main')).toContainText(agent.title);
    await page.goto('/admin/agent-slots/staff_chatbot/edit');
    await page.locator('#slot-staff_chatbot').fill(agent.title);
    await page.getByRole('option', { name: agent.title, exact: true }).click();
    await expect(
      page.getByText(
        fa ? 'تخصیص‌یافته به: گفت‌وگوی شخص حقیقی' : 'Also assigned to: Individual chatbot',
        { exact: true }
      )
    ).toBeVisible();
    await page
      .getByRole('button', {
        name: fa ? 'ذخیره تخصیص گفت‌وگوی کارکنان' : 'Save assignment Staff chatbot',
        exact: true,
      })
      .click();
    await confirm();
    const slots = (await (
      await page.request.get(`${http.base}/api/admin/agent-slots`, { headers })
    ).json()) as Array<{ slotKey: string; agent: { id: string } | null; alsoUsedIn: string[] }>;
    expect(slots.find((slot) => slot.slotKey === 'staff_chatbot')).toMatchObject({
      agent: { id: agent.id },
      alsoUsedIn: ['individual_chatbot'],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: `/tmp/agent-slots-${locale}.png`, fullPage: true });
    await page.goto('/admin/agent-slots/individual_chatbot/edit');
    await expect(individual).toHaveValue(agent.title);
    await page
      .getByRole('button', {
        name: aiAgentFormText('clearAssignment', fa ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await page
      .getByRole('button', {
        name: fa ? 'ذخیره تخصیص گفت‌وگوی شخص حقیقی' : 'Save assignment Individual chatbot',
        exact: true,
      })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (
        (await (
          await page.request.get(`${http.base}/api/admin/agent-slots`, { headers })
        ).json()) as typeof slots
      ).find((slot) => slot.slotKey === 'individual_chatbot')?.agent
    ).toBeNull();
    await page.request.delete(`${http.base}/api/admin/agents/${agent.id}`, { headers });
    await page.request.delete(`${http.base}/api/admin/ai-models/${model.id}`, { headers });
  });

for (const locale of ['en', 'fa'])
  test(`agent editor persists all link types through the migrated API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    const create = async (path: string, data: unknown) => {
      const response = await page.request.post(`${http.base}/api/admin/${path}`, { headers, data });
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string; title: string };
    };
    const model = http.readyAgentEditorModels[locale]!;
    const kb = await create('knowledge-bases', {
      title: `Editor knowledge ${locale}`,
      description: '',
    });
    const policy = await create('policies', {
      title: `Editor policy ${locale}`,
      policyType: 'allowed_topics',
      rules: { topics: ['energy'] },
    });
    const kbGroup = await create('kb-groups', { title: `Editor knowledge group ${locale}` });
    const policyGroup = await create('policy-groups', { title: `Editor policy group ${locale}` });
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const title = `Editor assistant ${locale}`,
      renamed = `${title} revised`;
    await page.goto('/admin/agents');
    await page.getByRole('link', { name: fa ? 'افزودن عامل' : 'Add agent', exact: true }).click();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(title);
    await page.getByLabel(fa ? 'مدل' : 'Model', { exact: true }).fill(model.title);
    await page.getByRole('option', { name: model.title, exact: true }).click();
    for (const item of [kb, policy, kbGroup, policyGroup])
      await page.getByLabel(item.title, { exact: true }).check();
    await page.getByRole('button', { name: fa ? 'ذخیره عامل' : 'Save agent', exact: true }).click();
    await confirm();
    const agents = (await (
      await page.request.get(`${http.base}/api/admin/agents`, { headers })
    ).json()) as Array<{ id: string; title: string }>;
    const agent = agents.find((row) => row.title === title)!;
    await expect(page).toHaveURL(`/admin/agents/${agent.id}`);
    const detail = async () =>
      await (
        await page.request.get(`${http.base}/api/admin/agents/${agent.id}`, { headers })
      ).json();
    expect(await detail()).toMatchObject({
      modelId: model.id,
      enabled: true,
      kbs: [{ id: kb.id }],
      policies: [{ id: policy.id }],
      kbGroups: [{ id: kbGroup.id }],
      policyGroups: [{ id: policyGroup.id }],
    });
    await settleLiveRequests();
    await page.reload();
    await page
      .getByRole('link', { name: `${fa ? 'ویرایش' : 'Edit'} ${title}`, exact: true })
      .click();
    await expect(page.locator('#agent-model')).toHaveValue(model.title);
    for (const item of [kb, policy, kbGroup, policyGroup])
      await expect(page.getByLabel(item.title, { exact: true })).toBeChecked();
    await page.getByLabel(fa ? 'عنوان' : 'Title', { exact: true }).fill(renamed);
    await page.getByLabel(fa ? 'فعال' : 'Enabled', { exact: true }).uncheck();
    await page.getByLabel(kb.title, { exact: true }).uncheck();
    await page.getByLabel(policyGroup.title, { exact: true }).uncheck();
    const viewport = page.viewportSize();
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({ path: `/tmp/ai-agents-${locale}.png`, fullPage: true });
    } finally {
      // Restore the device viewport before performing protected actions.
      if (viewport) await page.setViewportSize(viewport);
    }
    await page.getByRole('button', { name: fa ? 'ذخیره عامل' : 'Save agent', exact: true }).click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(await detail()).toMatchObject({
      title: renamed,
      enabled: false,
      kbs: [],
      policies: [{ id: policy.id }],
      kbGroups: [{ id: kbGroup.id }],
      policyGroups: [],
    });
    await page
      .getByRole('button', { name: `${fa ? 'حذف' : 'Delete'} ${renamed}`, exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(
      (await page.request.get(`${http.base}/api/admin/agents/${agent.id}`, { headers })).status()
    ).toBe(404);
    for (const [path, item] of [
      ['kb-groups', kbGroup],
      ['policy-groups', policyGroup],
      ['knowledge-bases', kb],
      ['policies', policy],
      ['ai-models', model],
    ] as const)
      expect(
        (await page.request.delete(`${http.base}/api/admin/${path}/${item.id}`, { headers })).ok()
      ).toBe(true);
  });

for (const locale of ['en', 'fa'])
  test(`contract template UI persists versions through migrated API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    const templateText = (key: string) =>
      contractTemplatesText(`admin.templates.${key}`, fa ? 'fa' : 'en');
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const name = `Local template ${locale}`,
      renamed = `${name} revised`;
    await page.goto('/admin/contract-templates');
    await page
      .getByRole('link', { name: fa ? 'افزودن قالب' : 'Add template', exact: true })
      .click();
    await page.getByLabel(fa ? 'نام' : 'Name', { exact: true }).fill(name);
    await page
      .getByRole('button', { name: fa ? 'ذخیره قالب' : 'Save template', exact: true })
      .click();
    await confirm();
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name, exact: true })).toBeVisible();
    const list = '/admin/contract-templates';
    const detail = new URL(page.url()).pathname;
    const upload = detail + '/versions/new';
    await main.getByRole('link', { name: templateText('editor'), exact: true }).click();
    const status = page.locator('#template-status');
    await expect(status).toHaveAccessibleDescription(templateText('needsVersion'));
    await status.selectOption('inactive');
    await expect(status).toHaveAccessibleDescription(templateText('firstVersionActivates'));
    await main.getByRole('link', { name: templateText('backToTemplate'), exact: true }).click();
    await confirmDiscardDraft(page, fa ? 'fa' : 'en');
    await main.getByRole('link', { name: templateText('upload'), exact: true }).click();
    await expect(page).toHaveURL(upload);
    const input = main.locator('#template-file');
    await expect(
      main.getByRole('button', { name: templateText('chooseFile'), exact: true })
    ).toHaveAccessibleDescription(templateText('fileHelp'));
    await input.setInputFiles({
      name: 'bad.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7'),
    });
    const invalidTemplate = page.getByRole('alert');
    await expect(invalidTemplate).toContainText('bad.pdf');
    await expect(invalidTemplate).toContainText(templateText('fileTypeError'));
    await expect(
      page.getByRole('button', { name: fa ? 'بارگذاری نسخه' : 'Upload version', exact: true })
    ).toBeDisabled();
    for (const [index, [file, content, placeholders]] of [
      ['first.txt', 'Hello {{customerName}}', '{{customerName}}'],
      ['second.txt', '{{date}} {{amount}}', '{{date}}, {{amount}}'],
    ].entries()) {
      if (index > 0) {
        await main.getByRole('link', { name, exact: true }).click();
        await main.getByRole('link', { name: templateText('upload'), exact: true }).click();
        await expect(page).toHaveURL(upload);
      }
      await input.setInputFiles({
        name: file!,
        mimeType: 'text/plain',
        buffer: Buffer.from(content!),
      });
      await expect(main.getByText(placeholders!, { exact: true })).toBeVisible();
      await page
        .getByRole('button', { name: fa ? 'بارگذاری نسخه' : 'Upload version', exact: true })
        .click();
      await confirm();
      await expect(page).toHaveURL(detail + '/versions/' + (index + 1));
      await expect(main.locator('pre')).toHaveText(content!);
    }
    await page.goto(detail);
    await expect(main.locator(`a[href="${detail}/versions/1"]`)).toBeVisible();
    await expect(main.locator(`a[href="${detail}/versions/2"]`)).toBeVisible();
    await page.goto(detail + '/edit');
    await page.getByLabel(fa ? 'نام' : 'Name', { exact: true }).fill(renamed);
    await status.selectOption('inactive');
    await expect(status).toHaveAccessibleDescription(templateText('inactiveUse'));
    await page
      .getByRole('button', { name: fa ? 'ذخیره قالب' : 'Save template', exact: true })
      .click();
    await confirm();
    await settleLiveRequests();
    await expect(page).toHaveURL(detail);
    await page.reload();
    await expect(main.getByText(fa ? 'غیرفعال' : 'Inactive', { exact: true })).toBeVisible();
    const versionHistory = page.getByLabel(fa ? 'تاریخچه نسخه‌ها' : 'Version history', {
      exact: true,
    });
    await expect(versionHistory.getByText('first.txt', { exact: true })).toBeVisible();
    await expect(versionHistory.getByText('second.txt', { exact: true })).toBeVisible();
    const rows = (await (
      await page.request.get(`${http.base}/api/admin/contract-templates`, { headers })
    ).json()) as Array<{ id: string; name: string }>;
    const row = rows.find((item) => item.name === renamed)!;
    expect(
      await (
        await page.request.get(`${http.base}/api/admin/contract-templates/${row.id}`, { headers })
      ).json()
    ).toMatchObject({
      status: 'inactive',
      versionCount: 2,
      versions: [
        { fileName: 'first.txt', placeholders: ['customerName'] },
        { fileName: 'second.txt', placeholders: ['date', 'amount'] },
      ],
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({ path: `/tmp/contract-templates-${locale}.png`, fullPage: true });
    await page.goto(list);
    await expect(
      page.getByRole('button', { name: `${fa ? 'حذف' : 'Delete'} ${renamed}`, exact: true })
    ).toBeDisabled();
    await page
      .getByRole('link', { name: fa ? 'افزودن قالب' : 'Add template', exact: true })
      .click();
    await page.getByLabel(fa ? 'نام' : 'Name', { exact: true }).fill(`Empty ${locale}`);
    await page
      .getByRole('button', { name: fa ? 'ذخیره قالب' : 'Save template', exact: true })
      .click();
    await confirm();
    await page.goto(list);
    await page
      .getByRole('button', { name: `${fa ? 'حذف' : 'Delete'} Empty ${locale}`, exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page.getByRole('heading', { name: `Empty ${locale}`, exact: true })).toHaveCount(
      0
    );
  });

for (const locale of ['en', 'fa'])
  test(`VAT UI persists rates and product overrides through migrated API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    const productName = `VAT test ${locale}`;
    const productResponse = await page.request.post(`${http.base}/api/admin/catalogue/products`, {
      headers,
      data: {
        type: 'hardware',
        title: { en: productName, fa: productName },
        price: '1000',
        status: 'active',
      },
    });
    expect(productResponse.status()).toBe(201);
    const product = await productResponse.json();
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const save = async () => {
      await page.getByRole('button', { name: fa ? 'ذخیره نرخ' : 'Save rate', exact: true }).click();
      await confirm();
    };
    const category = fa ? 'saving_plan' : 'consultation';
    await publishNumericPreference(page.request, fa ? 'western' : 'persian');
    await page.goto('/admin/vat');
    await page.getByRole('link', { name: fa ? 'افزودن نرخ' : 'Add rate', exact: true }).click();
    await page.getByLabel(fa ? 'دسته' : 'Category', { exact: true }).selectOption(category);
    await page.getByLabel(fa ? 'نرخ (درصد)' : 'Rate (%)', { exact: true }).fill('7.25');
    await save();
    const rates = (await (
      await page.request.get(`${http.base}/api/admin/finance/vat`, { headers })
    ).json()) as Array<{ id: string; category: string; rateBasisPoints: number }>;
    const rate = rates.find((row) => row.category === category)!;
    expect(rate.rateBasisPoints).toBe(725);
    await expect(page.locator('main')).toContainText(fa ? '7.25%' : '۷٫۲۵٪');
    await expect(page).toHaveURL(`/admin/vat/rates/${rate.id}`);
    const catalogue = () =>
      page
        .getByRole('main')
        .getByRole('link', {
          name: fa ? 'تنظیمات مالیات بر ارزش افزوده' : 'VAT configuration',
          exact: true,
        })
        .click();
    await catalogue();
    await page
      .getByRole('link', {
        name: fa ? 'افزودن نرخ اختصاصی محصول' : 'Add product override',
        exact: true,
      })
      .click();
    await page.getByRole('combobox', { name: fa ? 'محصول' : 'Product', exact: true }).click();
    await page.getByRole('option', { name: productName, exact: true }).click();
    await page
      .getByRole('combobox', { name: fa ? 'نرخ ثبت‌شده' : 'Recorded rate', exact: true })
      .click();
    await page
      .getByRole('option', {
        name: `${fa ? '7.25%' : '۷٫۲۵٪'} · ${tVat(`admin.vat.category.${category}`, fa ? 'fa' : 'en')}`,
        exact: true,
      })
      .click();
    await save();
    const resolve = async () =>
      await (
        await page.request.get(
          `${http.base}/api/admin/finance/vat/resolve?productId=${product.id}`,
          { headers }
        )
      ).json();
    expect(await resolve()).toMatchObject({ rateBasisPoints: 725 });
    await settleLiveRequests();
    await page.reload();
    await page
      .getByRole('main')
      .getByRole('link', { name: fa ? 'پایان نرخ اختصاصی' : 'End override', exact: true })
      .click();
    await page
      .getByRole('button', { name: fa ? 'پایان دادن به نرخ' : 'End rate', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    expect(await resolve()).toMatchObject({ rateBasisPoints: 0 });
    await catalogue();
    const categoryName = fa ? 'طرح صرفه‌جویی' : 'Consultation';
    await page
      .getByRole('link', {
        name: `${fa ? 'پایان دادن به نرخ' : 'End rate'} ${categoryName}`,
        exact: true,
      })
      .click();
    await page
      .getByRole('button', { name: fa ? 'پایان دادن به نرخ' : 'End rate', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await catalogue();
    await page.getByRole('link', { name: fa ? 'افزودن نرخ' : 'Add rate', exact: true }).click();
    await page.getByLabel(fa ? 'دسته' : 'Category', { exact: true }).selectOption(category);
    await page.getByLabel(fa ? 'نرخ (درصد)' : 'Rate (%)', { exact: true }).fill('8');
    await page
      .getByLabel(fa ? 'تعیین تاریخ اجرا' : 'Use a specific effective date', { exact: true })
      .check();
    await page
      .getByRole('combobox', { name: fa ? 'تاریخ اجرا' : 'Effective date', exact: true })
      .click();
    await page.getByRole('grid').getByRole('button').last().click();
    await page.getByLabel(fa ? 'ساعت اجرا' : 'Effective time', { exact: true }).fill('23:59');
    await save();
    const persisted = (await (
      await page.request.get(`${http.base}/api/admin/finance/vat`, { headers })
    ).json()) as Array<{
      category: string;
      rateBasisPoints: number;
      status: string;
      effectiveFrom: string;
    }>;
    const scheduled = persisted.find(
      (row) => row.category === category && row.rateBasisPoints === 800
    )!;
    expect(scheduled.status).toBe('scheduled');
    expect(Date.parse(scheduled.effectiveFrom)).toBeGreaterThan(Date.now());
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: `/tmp/vat-${locale}.png`, fullPage: true });
  });

for (const locale of ['en', 'fa'])
  test(`gift-code UI persists discount scope and validity through migrated API (${locale})`, async ({
    page,
  }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
    }, locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const code = `LOCAL-${locale.toUpperCase()}`,
      form = page.getByRole('form', { name: fa ? 'تنظیمات کد تخفیف' : 'Gift-code settings' });
    const recipient = form.getByRole('checkbox', {
      name: fa ? 'Gift recipient حقیقی' : 'Gift recipient Individual',
      exact: true,
    });
    const save = async () => {
      await form.getByRole('button', { name: fa ? 'ذخیره کد' : 'Save code', exact: true }).click();
      await confirm();
    };
    await publishNumericPreference(page.request, fa ? 'western' : 'persian');
    await page.goto('/admin/gift-codes');
    await page.getByRole('link', { name: fa ? 'افزودن کد' : 'Add code', exact: true }).click();
    await form.getByLabel(fa ? 'کد' : 'Code', { exact: true }).fill(code.toLowerCase());
    await form
      .getByLabel(fa ? 'مبلغ تخفیف (ریال)' : 'Discount amount (IRR)', { exact: true })
      .fill('1000');
    const openUsageLimits = () =>
      form
        .getByRole('region', {
          name: tGift('admin.gifts.usageLimits', fa ? 'fa' : 'en'),
          exact: true,
        })
        .locator('summary')
        .click();
    await openUsageLimits();
    await form.getByLabel(fa ? 'حداکثر مصرف کل' : 'Total usage limit', { exact: true }).fill('3');
    await form
      .getByLabel(fa ? 'حداکثر مصرف هر پروفایل' : 'Per-profile usage limit', { exact: true })
      .fill('1');
    await form.getByLabel(fa ? 'تجهیزات' : 'Hardware', { exact: true }).check();
    await save();
    const list = (await (
      await page.request.get(`${http.base}/api/admin/promotions/gift-codes`, { headers })
    ).json()) as Array<{ id: string; code: string; validFrom: string }>;
    const created = list.find((row) => row.code === code)!;
    const detail = async () =>
      await (
        await page.request.get(`${http.base}/api/admin/promotions/gift-codes/${created.id}/stats`, {
          headers,
        })
      ).json();
    await page.getByRole('link', { name: fa ? 'ویرایش' : 'Edit', exact: true }).click();
    await form
      .getByLabel(fa ? 'نوع تخفیف' : 'Discount type', { exact: true })
      .selectOption('percentage');
    await form.getByLabel(fa ? 'درصد تخفیف' : 'Discount (%)', { exact: true }).fill('25');
    await form
      .getByLabel(fa ? 'سقف تخفیف (ریال)' : 'Discount cap (IRR)', { exact: true })
      .fill('5000');
    await expect(form.getByRole('note')).toBeVisible();
    await form
      .getByLabel(fa ? 'افراد مجاز' : 'Eligibility', { exact: true })
      .selectOption('profile');
    await recipient.check();
    await form.getByLabel(fa ? 'تعیین تاریخ پایان' : 'Set an expiry date', { exact: true }).check();
    await form
      .getByRole('combobox', { name: fa ? 'تاریخ پایان' : 'Expiry date', exact: true })
      .click();
    await page.getByRole('grid').getByRole('button').last().click();
    await form.getByLabel(fa ? 'ساعت پایان' : 'Expiry time', { exact: true }).fill('23:59');
    await save();
    const updated = await detail();
    await expect(page.locator('main')).toContainText(fa ? '25%' : '۲۵٪');
    await expect(page.locator('main')).toContainText(fa ? '5,000' : '۵٬۰۰۰');
    expect(updated.code).toMatchObject({
      discountType: 'percentage',
      discountValue: '2500',
      maxCapIrr: '5000',
      eligibility: 'profile',
      totalLimit: 3,
      perProfileLimit: 1,
      categories: ['hardware'],
      validFrom: created.validFrom,
    });
    expect(updated.code.profileIds).toHaveLength(1);
    expect(Date.parse(updated.code.validUntil)).toBeGreaterThan(Date.now());
    expect(updated.code.usage).toMatchObject({ consumed: 0, released: 0, totalDiscountIrr: '0' });
    await settleLiveRequests();
    await page.reload();
    await page.getByRole('link', { name: fa ? 'ویرایش' : 'Edit', exact: true }).click();
    await expect(recipient).toBeChecked();
    await form
      .getByLabel(fa ? 'افراد مجاز' : 'Eligibility', { exact: true })
      .selectOption('public');
    await openUsageLimits();
    await form.getByLabel(fa ? 'حداکثر مصرف کل' : 'Total usage limit', { exact: true }).fill('');
    await save();
    expect((await detail()).code).toMatchObject({
      eligibility: 'public',
      profileIds: [],
      totalLimit: null,
      validFrom: created.validFrom,
      validUntil: updated.code.validUntil,
    });
    await page
      .getByRole('button', { name: fa ? 'غیرفعال‌سازی' : 'Deactivate', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page.getByText(fa ? 'غیرفعال' : 'Inactive', { exact: true })).toBeVisible();
    await page
      .getByRole('link', { name: fa ? 'کدهای تخفیف' : 'Gift codes', exact: true })
      .last()
      .click();
    const filters = page.getByRole('form', { name: fa ? 'فیلتر کدها' : 'Gift-code filters' });
    await filters.getByLabel(fa ? 'جست‌وجوی کد' : 'Search code', { exact: true }).fill(code);
    await expandListFilters(filters, fa ? 'fa' : 'en', fa ? 'فیلتر کدها' : 'Gift-code filters');
    await filters.getByLabel(fa ? 'وضعیت' : 'Status', { exact: true }).selectOption('inactive');
    const filteredCodes = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/admin/promotions/gift-codes' &&
        url.searchParams.get('search') === code &&
        url.searchParams.get('status') === 'inactive'
      );
    });
    await filters.getByRole('button', { name: fa ? 'جست‌وجو' : 'Search', exact: true }).click();
    expect((await filteredCodes).status()).toBe(200);
    const savedRecord =
      (page.viewportSize()?.width ?? 1280) >= 768
        ? page.getByRole('row').filter({
            has: page.getByRole('link', {
              name: `${fa ? 'ویرایش' : 'Edit'} ${code}`,
              exact: true,
            }),
          })
        : page.getByRole('heading', { name: code, exact: true });
    await expect(savedRecord).toBeVisible();
    await expect(savedRecord).toContainText(code);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.screenshot({ path: `/tmp/gift-codes-${locale}.png`, fullPage: true });
    await page
      .getByRole('button', { name: `${fa ? 'فعال‌سازی' : 'Activate'} ${code}`, exact: true })
      .click();
    await confirm();
    await expect(page.getByRole('heading', { name: code, exact: true })).toHaveCount(0);
    expect((await detail()).code.status).toBe('active');
  });

for (const locale of ['en', 'fa'] as const)
  test(`catalogue UI persists products, prices and system limits (${locale})`, async ({ page }) => {
    // This full lifecycle repeats real password verification for each protected operation.
    test.setTimeout(60_000);
    const fa = locale === 'fa';
    const label = (key: string) => tCatalogue(key, locale);
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    const confirm = async () => {
      await page
        .getByRole('dialog')
        .getByRole('button', { name: fa ? 'تأیید' : 'Confirm', exact: true })
        .click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    };
    const form = page.getByRole('form', { name: fa ? 'ویرایش محصول' : 'Product editor' });
    const save = async () => {
      await form
        .getByRole('button', { name: fa ? 'ذخیره محصول' : 'Save product', exact: true })
        .click();
      await confirm();
    };
    const apiBase = `${http.base}/api/admin/catalogue/products`;
    // Other live checks change this singleton; establish this test's prerequisites explicitly.
    const productsResponse = await page.request.get(apiBase, { headers });
    expect(productsResponse.status()).toBe(200);
    const products = (await productsResponse.json()) as Array<{ id: string; systemKey: string }>;
    const greenProduct = products.find((product) => product.systemKey === 'green');
    expect(greenProduct).toBeDefined();
    expect(
      (
        await page.request.put(`${apiBase}/${greenProduct!.id}`, {
          headers,
          data: { status: 'active' },
        })
      ).status()
    ).toBe(200);
    expect(
      (
        await page.request.put(`${http.base}/api/admin/config/green-electricity-rules`, {
          headers,
          data: {
            simple_order: {
              mandatory_green_enabled: true,
              average_power_threshold_kw: 1000,
              mandatory_green_share_percent: 4,
            },
            advanced_order: {
              mandatory_green_enabled: false,
              average_power_threshold_kw: 1000,
              mandatory_green_share_percent: 4,
            },
          },
        })
      ).status()
    ).toBe(200);
    await publishNumericPreference(page.request, fa ? 'western' : 'persian');
    await page.goto('/admin/catalogue');
    for (const [type, tab] of [
      ['consultation', fa ? 'مشاوره' : 'Consultation'],
      ['hardware', fa ? 'تجهیزات' : 'Hardware'],
      ['saving_plan', fa ? 'طرح‌های صرفه‌جویی' : 'Saving plans'],
    ]) {
      const name = `Catalogue ${type} ${locale}`;
      if (type === 'saving_plan') {
        const hardware = (await (
          await page.request.get(`${apiBase}?type=hardware`, { headers })
        ).json()) as Array<{ id: string; title: { en: string } }>;
        const compatible = hardware.find((row) => row.title.en === `Catalogue hardware ${locale}`);
        expect(compatible).toBeDefined();
        expect(
          (
            await page.request.put(`${apiBase}/${compatible!.id}`, {
              headers,
              data: { status: 'active' },
            })
          ).status()
        ).toBe(200);
      }
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await page
        .getByRole('link', { name: fa ? 'افزودن محصول' : 'Add product', exact: true })
        .click();
      await form.getByLabel(fa ? 'عنوان فارسی' : 'Persian title', { exact: true }).fill(name);
      await form.getByLabel(fa ? 'عنوان انگلیسی' : 'English title', { exact: true }).fill(name);
      await form
        .getByLabel(label(type === 'hardware' ? 'initialHardwarePrice' : 'initialPrice'), {
          exact: true,
        })
        .fill('9007199254740993');
      if (type === 'consultation')
        await form
          .getByLabel(fa ? 'مشاوره نیروگاه' : 'Generation station consultation', { exact: true })
          .check();
      if (type === 'saving_plan')
        await checkChoiceTarget(
          form.getByRole('checkbox', { name: new RegExp(`Catalogue hardware ${locale}`) })
        );
      await save();
      await page
        .getByRole('link', { name: fa ? 'ویرایش محصول' : 'Edit product', exact: true })
        .click();
      await expect(
        form.getByLabel(fa ? 'عنوان انگلیسی' : 'English title', { exact: true })
      ).toHaveValue(name);
      const list = (await (
        await page.request.get(`${apiBase}?type=${type}`, { headers })
      ).json()) as Array<{ id: string; title: { en: string } }>;
      const id = list.find((row) => row.title.en === name)!.id;
      const productPath = `/admin/catalogue/${type}/${id}`;
      const detail = async () =>
        await (await page.request.get(`${apiBase}/${id}`, { headers })).json();
      expect(await detail()).toMatchObject({
        type,
        status: 'inactive',
        price: '9007199254740993',
        categories: type === 'consultation' ? ['electricity_generation_station_consultation'] : [],
      });
      await page.goto(productPath);
      await expect(page.locator('main')).toContainText(
        fa ? '9,007,199,254,740,993' : '۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳'
      );
      if (type === 'saving_plan') {
        const agreementBase = `${http.base}/api/admin/catalogue/saving-plans/${id}/agreements`;
        const drafted = await page.request.post(`${agreementBase}/draft`, {
          headers,
          data: {
            title: `Catalogue agreement ${locale}`,
            body: 'The customer accepts this plan and its compatible equipment.',
          },
        });
        expect(drafted.status()).toBe(201);
        const agreement = (await drafted.json()) as { id: string };
        expect(
          (
            await page.request.post(`${agreementBase}/${agreement.id}/activate`, { headers })
          ).status()
        ).toBe(201);
        await settleLiveRequests();
        await page.reload();
      }
      await page.getByRole('button', { name: fa ? 'فعال‌سازی' : 'Activate', exact: true }).click();
      await confirm();
      expect(await detail()).toMatchObject({ status: 'active' });
      await page
        .getByRole('link', { name: fa ? 'ویرایش محصول' : 'Edit product', exact: true })
        .click();
      const descriptionLabel = fa ? 'توضیحات انگلیسی' : 'English description';
      await form.locator('summary').filter({ hasText: descriptionLabel }).click();
      await form
        .getByRole('textbox', { name: descriptionLabel, exact: true })
        .fill('Saved description');
      await save();
      expect(await detail()).toMatchObject({ description: { en: 'Saved description' } });
      await page
        .getByRole('link', { name: fa ? 'افزودن نسخه قیمت' : 'Add price version', exact: true })
        .click();
      const priceForm = page.getByRole('form', { name: fa ? 'ویرایش قیمت' : 'Price editor' });
      await priceForm
        .getByLabel(`${label('newPrice')} (${label('irr')})`, { exact: true })
        .fill('9007199254740995');
      await priceForm.getByRole('radio', { name: label('schedule'), exact: true }).check();
      await priceForm
        .getByRole('combobox', { name: fa ? 'تاریخ اجرا' : 'Effective date', exact: true })
        .click();
      await page.getByRole('grid').getByRole('button').last().click();
      await priceForm
        .getByRole('button', { name: fa ? 'ذخیره قیمت' : 'Save price', exact: true })
        .click();
      await confirm();
      const priced = await detail();
      expect(priced.price).toBe('9007199254740993');
      expect(priced.priceHistory).toHaveLength(2);
      expect(priced.priceHistory[1].price).toBe('9007199254740995');
      expect(Date.parse(priced.priceHistory[1].effectiveFrom)).toBeGreaterThan(Date.now());
      expect(new Date(priced.priceHistory[1].effectiveFrom).toISOString()).toMatch(
        /T20:30:00\.000Z$/
      );
      await expect(
        page
          .getByRole('region', { name: fa ? 'تاریخچه قیمت' : 'Price history' })
          .getByRole('listitem')
      ).toHaveCount(2);
      await page.getByRole('button', { name: fa ? 'بایگانی' : 'Archive', exact: true }).click();
      await confirmDestructiveAction(page, fa ? 'fa' : 'en');
      expect(await detail()).toMatchObject({ status: 'archived' });
      await page
        .getByRole('button', {
          name: fa ? 'بازگردانی به غیرفعال' : 'Restore as inactive',
          exact: true,
        })
        .click();
      await confirmDestructiveAction(page, fa ? 'fa' : 'en');
      expect(await detail()).toMatchObject({ status: 'inactive' });
      await page.goto(`/admin/catalogue/${type}`);
    }
    await page.getByRole('tab', { name: fa ? 'برق' : 'Electricity', exact: true }).click();
    await expect(
      page.getByRole('link', { name: fa ? 'افزودن محصول' : 'Add product', exact: true })
    ).toHaveCount(0);
    const greenPath = `/admin/catalogue/electricity/${greenProduct!.id}`;
    await page.goto(greenPath);
    await page
      .getByRole('link', { name: fa ? 'ویرایش محصول' : 'Edit product', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: fa ? 'بایگانی' : 'Archive', exact: true })
    ).toHaveCount(0);
    const minimum = form.getByLabel(fa ? 'حداقل (کیلووات‌ساعت)' : 'Minimum (kWh)', { exact: true });
    await expect(form).toBeVisible();
    const configured = form.getByRole('radio', { name: label('configureLimits'), exact: true });
    await configured.check();
    await expect(configured).toBeChecked();
    await minimum.fill('100');
    await form
      .getByLabel(fa ? 'حداکثر (کیلووات‌ساعت)' : 'Maximum (kWh)', { exact: true })
      .fill('0');
    await save();
    await page
      .getByRole('link', { name: fa ? 'ویرایش محصول' : 'Edit product', exact: true })
      .click();
    await expect(minimum).toHaveValue('100');
    await page.goto(greenPath);
    await expect(
      page.getByRole('note').filter({ hasText: fa ? 'قواعد فعال' : 'Enabled or scheduled rules' })
    ).toBeVisible();
    await page
      .getByRole('button', { name: fa ? 'غیرفعال‌سازی' : 'Deactivate', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toContainText(fa ? 'قاعده برق سبز' : 'green rule');
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await page.getByRole('button', { name: fa ? 'فعال‌سازی' : 'Activate', exact: true }).click();
    await confirm();
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('link', { name: fa ? 'ویرایش محصول' : 'Edit product', exact: true })
      .click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    await expect(form).toBeVisible();
    await page.screenshot({ path: `/tmp/catalogue-${locale}.png`, fullPage: true });
  });

for (const locale of ['en', 'fa'] as const) {
  test(`dashboard displays exact live profile balances and recovers failed reads (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('barghsa.locale', value);
      if (document.documentElement) document.documentElement.lang = value;
      new MutationObserver(() => {
        if (document.documentElement) document.documentElement.lang = value;
      }).observe(document, { childList: true });
    }, locale);
    let failDashboard = false;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (failDashboard && url.pathname === '/api/dashboard/context') {
        await route.fulfill({ status: 503, json: { message: 'test outage' } });
        return;
      }
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.customerSession}`,
          'x-csrf-token': http.customerCsrf,
        },
      });
    });
    const fa = locale === 'fa';
    await page.goto('/dashboard');
    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: fa ? 'خانه' : 'Home', level: 1 })).toBeVisible();
    await expect(main.getByText('Dashboard Example', { exact: true })).toBeVisible();
    await expect(main).toContainText(new Intl.NumberFormat(locale).format(9007199254740993n));
    await expect(main).toContainText(new Intl.NumberFormat(locale).format(900719925474099n));
    await expect(main).toContainText(
      fa
        ? 'موجودی کیف پول شما برای پرداخت صورتحساب‌های جاری کافی نیست'
        : 'Your wallet balance is too low to cover pending invoices'
    );
    await expect(
      main.getByRole('link', { name: fa ? 'شارژ کیف پول' : 'Charge Wallet' })
    ).toHaveAttribute('href', '/wallet');
    failDashboard = true;
    await settleLiveRequests();
    await page.reload();
    await expect(main.getByRole('alert').locator('p')).toHaveText(
      fa
        ? 'دریافت اطلاعات داشبورد انجام نشد. دوباره تلاش کنید.'
        : 'Could not load dashboard data. Try again.'
    );
    await expect(main).not.toContainText(new Intl.NumberFormat(locale).format(9007199254740993n));
    failDashboard = false;
    await main.getByRole('button', { name: fa ? 'تلاش دوباره' : 'Try again' }).click();
    await expect(main).toContainText(new Intl.NumberFormat(locale).format(9007199254740993n));
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`branding publishes only the saved reviewed version (${locale})`, async ({ page }) => {
    const fa = locale === 'fa';
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    let failTimezone = false;
    const accountTimezone = fa ? 'Asia/Tokyo' : 'America/Los_Angeles';
    expect(
      (
        await page.request.put(`${http.base}/api/user/settings/timezone`, {
          headers: {
            cookie: `barghsa_session=${http.session}`,
            'x-csrf-token': http.csrf,
            origin: 'https://app.example.test',
          },
          data: { timezone: accountTimezone },
        })
      ).status()
    ).toBe(200);
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/user/settings/timezone' && failTimezone) {
        await route.fulfill({ status: 503, json: { error: 'fixture-timezone-unavailable' } });
        return;
      }
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const titleField = fa ? 'appTitleFa' : 'appTitle';
    const publicTitle = async () =>
      (await (await page.request.get(`${http.base}/api/public/branding/config`)).json())[
        titleField
      ];
    const before = await publicTitle();
    const publicStyle = async () =>
      (await (await page.request.get(`${http.base}/api/public/branding/config`)).json())
        .numberStyle;
    const beforeStyle = await publicStyle();
    const numberStyle = fa ? 'western' : 'persian';
    await page.goto('/admin/branding');
    const edit = page.getByRole('button', {
      name: adminText('admin.settings.edit', locale),
      exact: true,
    });
    const title = page.getByLabel(brandingText(titleField, locale), { exact: true });
    const savedTitle = `Brand published ${locale}`;
    await edit.click();
    await title.fill(savedTitle);
    const style = page.getByLabel(fa ? 'نمایش اعداد' : 'Number display', { exact: true });
    await style.selectOption(numberStyle);
    await expect(
      page
        .getByRole('group', { name: brandingText('title', locale), exact: true })
        .getByLabel(brandingText('numberPreview', locale), { exact: true })
    ).toContainText(fa ? '123,456,789' : '۱۲۳٬۴۵۶٬۷۸۹');
    await page
      .getByLabel(fa ? 'کد هگز رنگ اصلی' : 'Primary hex value', { exact: true })
      .fill('#777777');
    await page
      .getByLabel(fa ? 'بارگذاری نشان' : 'Upload logo', { exact: true })
      .setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') });
    const invalidLogo = page.getByRole('alert');
    await expect(invalidLogo).toContainText('bad.svg');
    await expect(invalidLogo).toContainText(brandingText('invalidImage', locale));
    await page.getByLabel(fa ? 'بارگذاری نشان' : 'Upload logo', { exact: true }).setInputFiles({
      name: 'brand.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
        'base64'
      ),
    });
    await expect(
      page.getByRole('img', { name: fa ? 'پیش‌نمایش نشان' : 'Logo preview', exact: true })
    ).toHaveAttribute('src', /^blob:/);

    await page
      .getByRole('button', { name: fa ? 'ذخیره پیش‌نویس' : 'Save Draft', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await publicTitle()).toBe(before);
    expect(await publicStyle()).toBe(beforeStyle);
    await settleLiveRequests();
    await page.reload();
    await expect(title).toHaveCount(0);
    const draftPreview = page.getByTestId('config-preview').getByRole('group', {
      name: adminText('admin.settings.draft', locale),
      exact: true,
    });
    await expect(draftPreview).toContainText(savedTitle);
    const savedTime = page.getByTestId('branding-draft-saved-at');
    await expect(savedTime).toHaveCount(1);
    const instant = await savedTime.getAttribute('datetime');
    expect(instant).toBeTruthy();
    const formatted = await page.evaluate(
      ({ language, zone, date }) =>
        new Intl.DateTimeFormat(language, {
          timeZone: zone,
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(new Date(date)),
      { language: locale, zone: accountTimezone, date: instant! }
    );
    await expect(savedTime).toContainText(formatted);
    failTimezone = true;
    await page.evaluate(() => window.dispatchEvent(new Event('barghsa:timezone-changed')));
    await expect(page.getByRole('alert')).toContainText(
      fa ? 'دریافت منطقه زمانی ناموفق بود' : 'Could not load your timezone'
    );
    await expect(savedTime).toHaveCount(0);
    failTimezone = false;
    await page
      .getByRole('button', {
        name: fa ? 'تلاش دوباره برای منطقه زمانی' : 'Retry timezone',
        exact: true,
      })
      .click();
    await expect(savedTime).toContainText(formatted);

    const preview = page.getByRole('img', {
      name: fa ? 'پیش‌نمایش نشان' : 'Logo preview',
      exact: true,
    });
    await expect(preview).toHaveAttribute('src', /^\/api\/admin\/branding\/assets\//);
    await expect
      .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);

    await edit.click();
    await expect(title).toHaveValue(savedTitle);
    await expect(style).toHaveValue(numberStyle);
    await title.fill('Unsaved change');
    const activate = page.getByRole('button', {
      name: brandingText('activate', locale),
      exact: true,
    });
    await expect(activate).toHaveCount(0);
    expect(await publicTitle()).toBe(before);
    await page
      .getByRole('button', {
        name: adminText('admin.settings.cancelEdit', locale),
        exact: true,
      })
      .click();
    await confirmDiscardDraft(page, locale);
    await expect(page).toHaveURL(/\/admin\/branding$/);
    await expect(title).toHaveCount(0);
    await expect(draftPreview).toContainText(savedTitle);
    await activate.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await publicTitle()).toBe(savedTitle);
    expect(await publicStyle()).toBe(numberStyle);
    await expect(page).toHaveTitle(savedTitle);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--primary')))
      .toBe('#777777');
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue('--primary-foreground'))
      )
      .toBe('#000000');
    await edit.click();
    await title.fill(`Next draft ${locale}`);
    await style.selectOption('locale');
    await page
      .getByRole('button', { name: fa ? 'ذخیره پیش‌نویس' : 'Save Draft', exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settleLiveRequests();
    await page.reload();
    await expect(title).toHaveCount(0);
    await expect(draftPreview).toContainText(`Next draft ${locale}`);
    expect(await publicTitle()).toBe(savedTitle);
    expect(await publicStyle()).toBe(numberStyle);
  });
}

for (const locale of ['en', 'fa'])
  test(`TOS rich draft preview and publication persist through the migrated API (${locale})`, async ({
    page,
  }, testInfo) => {
    const fa = locale === 'fa';
    const versionId = `live-terms-${locale}`;
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const acceptTermsIfRequired = async () => {
      const actor = await page.request.get(`${http.base}/api/auth/user`, {
        headers: { cookie: `barghsa_session=${http.session}` },
      });
      expect(actor.status()).toBe(200);
      if ((await actor.json()).requiresTosAcceptance !== true) return;
      const consent = page.getByRole('dialog', {
        name: fa ? 'قوانین استفاده' : 'Terms of Service',
        exact: true,
      });
      const acceptance = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.startsWith('/api/tos/accept/') &&
          response.request().method() === 'POST'
      );
      await consent
        .getByRole('button', { name: fa ? 'می‌پذیرم' : 'I Accept', exact: true })
        .click();
      expect((await acceptance).status()).toBe(200);
      await expect(consent).toHaveCount(0);
    };
    await page.goto('/admin/tos');
    await acceptTermsIfRequired();
    await page.getByRole('link', { name: fa ? 'پیش‌نویس جدید' : 'New Draft', exact: true }).click();
    await page.getByLabel(fa ? 'شناسه نسخه' : 'Version ID').fill(versionId);
    const editLanguages = page.getByRole('tablist', {
      name: fa ? 'زبان پیش‌نویس' : 'Draft language',
    });
    const persianTab = editLanguages.getByRole('tab', {
      name: fa ? 'محتوای فارسی' : 'Persian content',
    });
    const englishTab = editLanguages.getByRole('tab', {
      name: fa ? 'محتوای انگلیسی' : 'English content',
    });
    const persian = page.getByRole('textbox', {
      name: fa ? 'محتوای فارسی' : 'Persian content',
      exact: true,
    });
    const english = page.getByRole('textbox', {
      name: fa ? 'محتوای انگلیسی' : 'English content',
      exact: true,
    });
    const createDraft = page.getByRole('button', {
      name: fa ? 'ایجاد پیش‌نویس' : 'Create Draft',
      exact: true,
    });
    await persianTab.click();
    await expect(english).toHaveCount(0);
    await persian.fill('شرایط انتشار');
    await expect(persianTab).toHaveAccessibleDescription(fa ? 'متن وارد شده' : 'Text added');
    await createDraft.click();
    await expect(englishTab).toHaveAttribute('aria-selected', 'true');
    await expect(english).toBeFocused();
    await expect(english).toHaveAttribute('aria-invalid', 'true');
    await english.fill('Published terms');
    await english.focus();
    await english.evaluate((element) => {
      const selection = window.getSelection()!;
      const range = document.createRange();
      range.selectNodeContents(element);
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page
      .getByRole('group', {
        name: fa ? 'محتوای انگلیسی: قالب‌بندی' : 'English content: Formatting',
      })
      .getByRole('button', { name: fa ? 'پررنگ' : 'Bold', exact: true })
      .click();
    await expect(english.locator('strong')).toHaveText('Published terms');
    await persianTab.click();
    await expect(persian).toHaveText('شرایط انتشار');
    await englishTab.click();
    await expect(english.locator('strong')).toHaveText('Published terms');
    await createDraft.click();
    const editDraft = page.getByRole('link', {
      name: fa ? 'ویرایش پیش‌نویس' : 'Edit Draft',
      exact: true,
    });
    await editDraft.click();
    await persianTab.click();
    await expect(persian).toHaveText('شرایط انتشار');
    await persian.fill('شرایط انتشار نهایی');
    await englishTab.click();
    await expect(english.locator('strong')).toHaveText('Published terms');
    await page
      .getByRole('button', { name: fa ? 'ذخیره پیش‌نویس' : 'Update Draft', exact: true })
      .click();
    await expect(editDraft).toBeVisible();
    await settleLiveRequests();
    await page.reload();
    await page.getByRole('link', { name: fa ? 'انتشار' : 'Publish', exact: true }).click();
    const preview = page.getByRole('region', {
      name: fa ? 'انتشار نسخه شرایط' : 'Publish TOS Version',
      exact: true,
    });
    if (fa) await preview.getByRole('button', { name: 'محتوای انگلیسی', exact: true }).click();
    // When a prior locale already published the same translation, the review
    // starts with the diff and puts both full texts behind the disclosure.
    const fullVersions = preview.locator('summary').filter({
      hasText: fa ? 'خواندن متن کامل نسخه‌ها' : 'Read full versions',
    });
    const draftPreview = preview.getByRole('region', {
      name: fa ? 'پیش‌نمایش پیش‌نویس' : 'Draft preview',
      exact: true,
    });
    await expect(draftPreview.or(fullVersions)).toBeVisible();
    if (await fullVersions.isVisible()) await fullVersions.click();
    await expect(draftPreview.locator('strong')).toHaveText('Published terms');
    await page.screenshot({ path: testInfo.outputPath('tos-preview.png'), fullPage: true });
    await preview.getByRole('button', { name: fa ? 'انتشار' : 'Publish', exact: true }).click();
    await expect(preview).toHaveCount(0);
    const current = await page.request.get(`${http.base}/api/tos/current?locale=en`);
    expect(current.status()).toBe(200);
    expect(await current.json()).toMatchObject({
      versionId,
      content: '**Published terms**',
    });
    await expect(
      page.getByRole('link', { name: fa ? 'ویرایش پیش‌نویس' : 'Edit Draft', exact: true })
    ).toHaveCount(0);
    await acceptTermsIfRequired();
    const termsRecord = page.getByRole('main');
    await expect(termsRecord.getByRole('heading', { level: 1 })).toContainText(versionId);
    await settleLiveRequests();
    await page.reload();
    await termsRecord.getByRole('button', { name: 'English', exact: true }).click();
    await expect(termsRecord.locator('strong')).toHaveText('Published terms');
    await termsRecord
      .getByRole('link', {
        name: fa ? 'تاریخچه نسخه‌های شرایط' : 'Terms version history',
        exact: true,
      })
      .click();
    await page.getByRole('link', { name: fa ? 'پیش‌نویس جدید' : 'New Draft', exact: true }).click();
    await page.getByLabel(fa ? 'شناسه نسخه' : 'Version ID').fill(versionId);
    await persianTab.click();
    await page
      .getByRole('textbox', { name: fa ? 'محتوای فارسی' : 'Persian content', exact: true })
      .fill('پیش‌نویس موقت');
    await englishTab.click();
    await page
      .getByRole('textbox', { name: fa ? 'محتوای انگلیسی' : 'English content', exact: true })
      .fill('Temporary draft');
    await page
      .getByRole('button', { name: fa ? 'ایجاد پیش‌نویس' : 'Create Draft', exact: true })
      .click();
    await expect(
      page.getByRole('alert').filter({
        hasText: fa ? 'شناسه نسخه قبلاً استفاده شده است' : 'This version ID is already used',
      })
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: fa ? 'محتوای انگلیسی' : 'English content', exact: true })
    ).toHaveText('Temporary draft');
    await page.getByLabel(fa ? 'شناسه نسخه' : 'Version ID').fill(`discard-${locale}`);
    await page
      .getByRole('button', { name: fa ? 'ایجاد پیش‌نویس' : 'Create Draft', exact: true })
      .click();
    await expect(termsRecord.getByRole('heading', { level: 1 })).toContainText(`discard-${locale}`);
    await termsRecord
      .getByRole('button', { name: fa ? 'حذف پیش‌نویس' : 'Discard', exact: true })
      .click();
    await confirmDestructiveAction(page, fa ? 'fa' : 'en');
    await expect(page).toHaveURL('/admin/tos');
    await expect(
      termsRecord.getByRole('link', { name: `discard-${locale}`, exact: true })
    ).toHaveCount(0);
    await page.context().clearCookies();
    await page.goto(`/terms?lang=${locale}`);
    const document = page.getByRole('article');
    await expect(document).toContainText(fa ? 'شرایط انتشار' : 'Published terms');
    if (!fa) await expect(document.locator('strong')).toHaveText('Published terms');
    await expect(document.locator('[lang]').last()).toHaveAttribute('dir', fa ? 'rtl' : 'ltr');
    await page.screenshot({ path: testInfo.outputPath('public-terms.png'), fullPage: true });
  });

for (const locale of ['en', 'fa'] as const)
  test(`notification template and minute window persist through the real API (${locale})`, async ({
    page,
  }, info) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const text = (key: string) => adminText(`admin.notifications.${key}`, locale);
    const channel = locale === 'fa' ? 'in_app' : 'email';
    const eventKey = `forms.live.${locale}.${info.project.name}.${Date.now()}`;
    await page.goto('/admin/notifications');
    await page.getByRole('link', { name: text('newTemplate'), exact: true }).click();
    const editor = page
      .locator('form')
      .filter({ has: page.locator('#notification-template-eventKey') });
    await editor
      .getByRole('button', { name: notificationFormText('customEvent', locale), exact: true })
      .click();
    await editor.locator('#notification-template-eventKey').fill(eventKey);
    await editor.locator('#notification-template-channel').selectOption(channel);
    await editor.locator('#notification-template-locale').selectOption(locale);
    const description = 'Recipient, as printed on the invoice.\nKeep the original spelling.';
    await editor.getByRole('button', { name: notificationFormText('addVariable', locale) }).click();
    await editor.locator('[data-variable-name]').fill('name');
    await editor.locator('[data-variable-description]').fill(description);
    await editor.locator('#notification-template-subject').fill('For {{name}}');
    await editor.locator('#notification-template-bodyTemplate').fill('Hello {{name}}');
    await editor.locator('button[type=submit]').click();
    await expect(editor).toHaveCount(0);
    const apiHeaders = { cookie: `barghsa_session=${http.session}` };
    let templates = await (
      await page.request.get(`${http.base}/api/admin/notifications/templates`, {
        headers: apiHeaders,
      })
    ).json();
    let saved = templates.find((item: { eventKey: string }) => item.eventKey === eventKey);
    expect(saved).toMatchObject({
      eventKey,
      channel,
      locale,
      subject: 'For {{name}}',
      bodyTemplate: 'Hello {{name}}',
      variables: [{ name: 'name', description }],
      status: 'draft',
      version: 1,
    });
    await expect(page).toHaveURL(`/admin/notifications/${saved.id}`);
    await page
      .getByRole('main')
      .getByRole('link', { name: text('title'), exact: true })
      .click();
    await page.locator('#notification-event-filter').fill(eventKey);
    await page.getByRole('button', { name: text('applyEventFilter'), exact: true }).click();
    await expect.poll(() => new URL(page.url()).searchParams.get('eventKey')).toBe(eventKey);
    const row = page
      .locator(
        'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2,h3)'
      )
      .filter({ hasText: eventKey });
    await row.getByRole('link', { name: text('edit'), exact: true }).click();
    await expect(editor.locator('#notification-template-subject')).toHaveValue('For {{name}}');
    await expect(editor.locator('[data-variable-description]')).toHaveValue(description);
    await editor.locator('#notification-template-bodyTemplate').fill('Updated {{name}}');
    const editedDescription = `${description}\nUpdated spelling, if provided.`;
    await editor.locator('[data-variable-description]').fill(editedDescription);
    await editor.locator('button[type=submit]').click();
    await expect(editor).toHaveCount(0);
    templates = await (
      await page.request.get(`${http.base}/api/admin/notifications/templates`, {
        headers: apiHeaders,
      })
    ).json();
    saved = templates.find((item: { eventKey: string }) => item.eventKey === eventKey);
    expect(saved.bodyTemplate).toBe('Updated {{name}}');
    expect(saved.variables).toEqual([{ name: 'name', description: editedDescription }]);
    expect(saved.version).toBe(1);

    const headers = {
      ...apiHeaders,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    for (const operation of ['publish', 'unpublish']) {
      const response = await page.request.post(
        `${http.base}/api/admin/notifications/templates/${saved.id}/${operation}`,
        { headers, data: {} }
      );
      expect(response.status()).toBe(200);
    }
    const main = page.getByRole('main');
    await main.getByRole('button', { name: text('refresh'), exact: true }).click();
    await expect(main.getByText(text('archived'), { exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: text('edit'), exact: true })).toHaveCount(0);
    await expect(main.getByText('Updated {{name}}', { exact: true })).toBeVisible();
    await main.getByRole('link', { name: text('title'), exact: true }).click();
    await expandListFilters(page, locale);
    await page
      .getByRole('combobox', { name: text('allStatus'), exact: true })
      .selectOption('archived');
    await expect(row).toHaveCount(1);
    await row.getByRole('link', { name: text('view'), exact: true }).click();
    await expect(main.getByText('Updated {{name}}', { exact: true })).toBeVisible();
    await expect(editor).toHaveCount(0);
    // Both locales share a database. Start with distinct hours so each save
    // exercises a real change, including the draft preview.
    const baseline = await page.request.put(`${http.base}/api/admin/config/delivery-window`, {
      headers,
      data: { timezone: 'UTC', start_hour: 9, end_hour: 21 },
    });
    expect(baseline.status()).toBe(200);
    await page.goto('/admin/notifications/settings');

    const windowForm = page.locator('form').filter({ has: page.locator('#delivery-window-start') });
    const zone = page.locator('#delivery-window-timezone');
    await expect(zone).toBeEnabled();
    const savedHours = ['09:00', '21:00'];
    await expect(windowForm.locator('time')).toHaveText(savedHours);
    await zone.click();
    await zone.fill('UTC');
    const utc = timezoneCityName('UTC', locale) || 'UTC';
    await page.getByRole('option').filter({ hasText: utc }).click();
    await expect(zone).toHaveValue(utc);
    await page.locator('#delivery-window-start').fill('10:15');
    await page.locator('#delivery-window-end').fill('14:15');
    await expect(windowForm.locator('time')).toHaveText([...savedHours, '10:15', '14:15']);
    const written = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        new URL(response.url()).pathname === '/api/admin/config/delivery-window'
    );
    await windowForm.locator('button[type=submit]').click();
    expect((await written).status()).toBe(200);
    await expect(windowForm.getByText(text('window.saved'), { exact: true })).toBeVisible();
    expect(
      await (
        await page.request.get(`${http.base}/api/admin/config/delivery-window`, {
          headers: apiHeaders,
        })
      ).json()
    ).toEqual({ timezone: 'UTC', startHour: 10.25, endHour: 14.25 });
    await settleLiveRequests();
    await page.reload();
    await expect(page.locator('#delivery-window-start')).toHaveValue('10:15');
  });

for (const locale of ['en', 'fa'] as const)
  test(`provider forms persist write-only credentials through the migrated API (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    const headers = {
      cookie: `barghsa_session=${http.session}`,
      'x-csrf-token': http.csrf,
      origin: 'https://app.example.test',
    };
    const eventKey = `provider.forms.${locale}`;
    const template = await page.request.post(`${http.base}/api/admin/notifications/templates`, {
      headers,
      data: {
        eventKey,
        channel: 'sms',
        locale,
        subject: '',
        bodyTemplate: 'Code {{code}}',
        variables: [{ name: 'code', description: 'Verification code' }],
      },
    });
    expect(template.status()).toBe(201);
    const createdTemplate = await template.json();
    expect(
      (
        await page.request.post(
          `${http.base}/api/admin/notifications/templates/${createdTemplate.id}/publish`,
          { headers, data: {} }
        )
      ).ok()
    ).toBe(true);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: { ...request.headers(), ...headers, host: new URL(http.base).host },
      });
    });
    await page.goto('/admin/providers');
    const emailText = (key: string) => providerText(`admin.providers.${key}`, locale);
    const senderOptions = page.getByText(emailProviderEntryText('emailSenderOptions', locale), {
      exact: true,
    });
    await page.getByRole('link', { name: emailText('new'), exact: true }).click();
    await page.locator('#email-provider-label').fill(`Live SMTP ${locale}`);
    await page.locator('#email-provider-host').fill('smtp.example.test');
    await page.locator('#email-provider-fromEmail').fill('sender@example.test');
    await senderOptions.click();
    await page.locator('#email-provider-replyTo').fill('reply@example.test');
    await page.locator('#email-provider-password').fill('fixture-smtp-write-only');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('#email-provider-label')).toHaveCount(0);
    const emails = async () =>
      await (await page.request.get(`${http.base}/api/admin/email-providers`, { headers })).json();
    let saved = (await emails()).find(
      (row: { label: string }) => row.label === `Live SMTP ${locale}`
    );
    expect(saved.maskedConfig.password).toMatch(/^\*+/);
    expect(JSON.stringify(saved)).not.toContain('fixture-smtp-write-only');
    const secret = saved.maskedConfig.password;
    await expect(page).toHaveURL(`/admin/providers/email/${saved.id}`);
    await page.getByRole('link', { name: emailText('update.title'), exact: true }).click();
    await expect(page).toHaveURL(`/admin/providers/email/${saved.id}/edit`);
    await expect(page.locator('#email-provider-password')).toHaveValue('');
    await senderOptions.click();
    await page.locator('#email-provider-replyTo').fill('');
    await page.locator('#email-provider-port').fill('465');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('#email-provider-label')).toHaveCount(0);
    saved = (await emails()).find((row: { label: string }) => row.label === `Live SMTP ${locale}`);
    expect(saved.maskedConfig.port).toBe(465);
    expect(saved.maskedConfig).not.toHaveProperty('reply_to');
    expect(saved.maskedConfig.password).toBe(secret);
    expect(saved.lastTestStatus).toBe('pending');
    await page.getByRole('link', { name: emailText('backToList'), exact: true }).click();
    await expect(page).toHaveURL('/admin/providers/email');
    await page.getByRole('tab', { name: smsProviderText('sms', locale), exact: true }).click();
    await expect(page).toHaveURL('/admin/providers/sms');
    const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
    await page.getByRole('link', { name: text('new'), exact: true }).click();
    await page.locator('#sms-label').fill(`Live SMS ${locale}`);
    await page.locator('#sms-key').fill('fixture-sms-write-only');
    await page.locator('#sms-sender').fill('3000');
    await page.getByRole('combobox', { name: `${text('event')} 1`, exact: true }).click();
    await page
      .getByRole('option', {
        name: smsProviderEventLabel(eventKey, locale === 'fa' ? 'fa' : 'en'),
        exact: true,
      })
      .click();
    await page.getByRole('textbox', { name: `${text('template')} 1`, exact: true }).fill('42');
    await page.getByRole('combobox', { name: `${text('variable')} 1.1`, exact: true }).fill('code');
    await page.getByRole('textbox', { name: `${text('parameter')} 1.1`, exact: true }).fill('CODE');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('#sms-key')).toHaveCount(0);
    const messages = async () =>
      await (await page.request.get(`${http.base}/api/admin/sms-providers`, { headers })).json();
    let sms = (await messages()).find(
      (row: { label: string }) => row.label === `Live SMS ${locale}`
    );
    expect(JSON.stringify(sms)).not.toContain('fixture-sms-write-only');
    const key = sms.maskedConfig.api_key;
    await expect(page).toHaveURL(`/admin/providers/sms/${sms.id}`);
    await page.getByRole('link', { name: text('edit'), exact: true }).click();
    await expect(page).toHaveURL(`/admin/providers/sms/${sms.id}/edit`);
    await expect(page.locator('#sms-key')).toHaveValue('');
    await page.locator('details:has(#sms-timeout) > summary').click();
    await page.locator('#sms-timeout').fill('25');
    await page.locator('form button[type=submit]').click();
    await expect(page.locator('#sms-key')).toHaveCount(0);
    sms = (await messages()).find((row: { label: string }) => row.label === `Live SMS ${locale}`);
    expect(sms.maskedConfig.timeout).toBe(25);
    expect(sms.maskedConfig.api_key).toBe(key);
    expect(sms.maskedConfig.template_mappings).toEqual([
      { event_key: eventKey, template_id: '42', variables: { code: 'CODE' } },
    ]);
    await settleLiveRequests();
    await expect(
      page.getByRole('heading', { name: `Live SMS ${locale}`, exact: true })
    ).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(`/admin/providers/sms/${sms.id}`);
    await expect(
      page.getByRole('heading', { name: `Live SMS ${locale}`, exact: true })
    ).toBeVisible();
  });

for (const locale of ['en', 'fa'] as const) {
  test(`favicon upload stays private until exact saved activation (${locale})`, async ({
    page,
  }, testInfo) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const readPublic = async () => {
      const response = await page.request.get(`${http.base}/api/public/branding/config`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const before = await readPublic();
    if (process.env.WEB_CSP_MODE === 'enforce') {
      expect(http.storageBrowserOrigin).toBeTruthy();
      const shell = await page.goto(new URL('/admin/branding', http.storageBrowserOrigin).href);
      expect(shell?.headers()['content-security-policy']).toContain("connect-src 'self'");
    } else {
      await page.goto('/admin/branding');
    }
    await page
      .getByRole('button', { name: adminText('admin.settings.edit', locale), exact: true })
      .click();
    const upload = page.getByLabel(brandingText('uploadFavicon', locale), { exact: true });
    await upload.setInputFiles({
      name: 'blocked.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg/>'),
    });
    await expect(page.getByRole('alert')).toContainText(brandingText('invalidImage', locale));
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
      'base64'
    );
    await upload.setInputFiles({ name: 'favicon.png', mimeType: 'image/png', buffer: bytes });
    const preview = page.getByRole('img', {
      name: brandingText('faviconPreview', locale),
      exact: true,
    });
    await expect(preview).toHaveAttribute('src', /^blob:/);
    const { default: AxeBuilder } = await import('@axe-core/playwright');
    expect(
      (
        await new AxeBuilder({ page })
          .include('#branding-assets')
          .withRules(['color-contrast'])
          .analyze()
      ).violations
    ).toEqual([]);
    const saveResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/admin/branding/config' &&
        response.request().method() === 'PUT'
    );
    await page.getByRole('button', { name: brandingText('save', locale), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    const response = await saveResponse;
    expect(response.status()).toBe(200);
    const draft = await response.json();
    expect(draft.status).toBe('draft');
    expect(draft.config.faviconUrl).toMatch(/^\/api\/public\/branding\/assets\//);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await readPublic()).faviconUrl).toBe(before.faviconUrl);
    expect((await page.request.get(`${http.base}${draft.config.faviconUrl}`)).status()).toBe(404);
    await expect(preview).toHaveAttribute(
      'src',
      draft.config.faviconUrl.replace('/public/', '/admin/')
    );
    await expect
      .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1);
    await settleLiveRequests();
    await expect(page).toHaveURL(/\/admin\/branding$/);
    await page.reload();
    await expect(preview).toHaveAttribute(
      'src',
      draft.config.faviconUrl.replace('/public/', '/admin/')
    );
    await page
      .getByRole('region', { name: brandingText('brandImages', locale), exact: true })
      .filter({ has: preview })
      .screenshot({
        path: testInfo.outputPath(`favicon-private-${locale}.png`),
      });
    await page.getByRole('button', { name: brandingText('activate', locale), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await readPublic()).faviconUrl).toBe(draft.config.faviconUrl);
    const published = await page.request.get(`${http.base}${draft.config.faviconUrl}`);
    expect(published.status()).toBe(200);
    expect(published.headers()['content-type']).toBe('image/png');
    expect(await published.body()).toEqual(bytes);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', draft.config.faviconUrl);
  });
}

for (const locale of ['en', 'fa'] as const) {
  test(`staff search opens the matching permissions through the real API (${locale})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      await forwardLiveRequest(route, {
        url: `${http.base}${url.pathname}${url.search}`,
        headers: {
          ...request.headers(),
          host: new URL(http.base).host,
          origin: 'https://app.example.test',
          cookie: `barghsa_session=${http.session}`,
          'x-csrf-token': http.csrf,
        },
      });
    });
    const { username } = http.staffReviewActors[locale]!;
    await page.goto('/admin/roles/effective');
    const search = page.getByRole('searchbox', {
      name: adminText('admin.roles.lookup.searchLabel', locale),
      exact: true,
    });
    const searched = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/admin/staff/search')
    );
    await search.fill(username);
    const staff = await searched;
    expect(staff.status()).toBe(200);
    const { items } = (await staff.json()) as { items: { userId: string; username: string }[] };
    const account = items.find((item) => item.username === username)!;
    expect(account.userId).toBeTruthy();
    const permissions = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
        `/api/admin/users/${account.userId}/effective-permissions`
    );
    await page.getByRole('button').filter({ hasText: username }).click();
    expect((await permissions).status()).toBe(200);
    await expect(page.getByTestId('effective-permissions')).toContainText(account.userId);
  });
}
