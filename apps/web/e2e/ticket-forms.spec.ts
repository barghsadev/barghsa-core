import { profileCorrectionText } from '@barghsa/i18n/profile-correction';
import { checkRoutePresentation } from './route-presentation';
import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { documentText } from '@barghsa/i18n/documents';
import { tTicketForms } from '@barghsa/i18n/ticket-forms';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { test, expect } from './coverage-fixture';
import { pdfPreviewFixture } from './upload-fixture';
import {
  setupTicketForms,
  initialTicket,
  profileId,
  relatedId,
  ticketId,
  otherTicketId,
  teamId,
  assigneeId,
  customerActor,
  staffActor,
  privateText,
  instant,
  type Family,
  type Command,
} from './ticket-forms-fixture';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: pdfPreviewFixture() });
const form = (page: Page, slot: string) => page.locator(`[data-slot=${slot}]`);
const retry = (page: Page, locale: 'en' | 'fa') =>
  page.getByRole('button', { name: tTicketForms('retryOriginal', locale), exact: true });
const submit = (owner: Locator) => owner.locator('button[type=submit]');

for (const locale of ['en', 'fa'] as const) {
  test(`ticket intake shows writing limits before typing (${locale})`, async ({ page }) => {
    await setupTicketForms(page, locale, false);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/tickets/new');
    const intake = form(page, 'ticket-intake-form');
    const count = new Intl.NumberFormat(locale);
    for (const [name, limit] of [
      ['subject', 200],
      ['body', 10000],
    ] as const) {
      const field = intake.locator('#ticket-' + name);
      const usage = field.locator('..').locator('bdi');
      await expect(usage).toHaveText(`${count.format(0)} / ${count.format(limit)}`);
      await field.fill(locale === 'fa' ? ' پرداخت ' : ' Charge ');
      await expect(usage).toHaveText(`${count.format(6)} / ${count.format(limit)}`);
    }
  });

  test(`ticket intake keeps files and resets to its original context (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupTicketForms(page, locale, false);
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/tickets/new?status=active&identityCorrectionFor=' + profileId);
    const intake = form(page, 'ticket-intake-form');
    const subject = intake.locator('#ticket-subject');
    const body = intake.locator('#ticket-body');
    const profile = intake.locator('#ticket-profile');
    const copy = (key: string) => tTicketForms(key, locale);
    const back = page
      .locator('[data-slot=tickets-page]')
      .getByRole('link', { name: copy('backToTickets'), exact: true });
    const reset = intake.getByRole('button', { name: copy('resetChanges'), exact: true });
    const dialog = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const keep = dialog.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    const initialSubject = profileCorrectionText('identityCorrectionSubject', locale);

    await expect(profile).toHaveValue('Owned profile');
    await expect(reset).toHaveCount(0);
    await intake.locator('#ticket-files').setInputFiles(pdf('draft-evidence.pdf'));
    await back.click();
    await expect(keep).toBeFocused();
    await keep.press('Enter');
    await expect(intake.getByText('draft-evidence.pdf', { exact: true })).toBeVisible();

    await subject.fill('Correct the billing contact');
    await body.fill('Please update the identity information for this profile.');
    await profile.click();
    await page.getByRole('option', { name: 'Second owned profile', exact: true }).click();
    await expect(profile).toHaveValue('Second owned profile');
    await expect(submit(intake)).toBeEnabled();
    await reset.click();
    await expect(subject).toHaveValue(initialSubject);
    await expect(subject).toBeFocused();
    await expect(body).toHaveValue('');
    await expect(profile).toHaveValue('Owned profile');
    await expect(intake.getByText('draft-evidence.pdf', { exact: true })).toHaveCount(0);
    await expect(reset).toHaveCount(0);
    await back.click();
    await expect(page).toHaveURL('/tickets?status=active');
    await expect(dialog).toHaveCount(0);
    expect(state.uploadedNames).toEqual([]);
    expect(state.writes).toEqual([]);
  });

  for (const staff of [false, true]) {
    test(`${staff ? 'staff' : 'customer'} can recover when reply formatting exceeds its limit (${locale})`, async ({
      page,
    }) => {
      const { state, tickets } = await setupTicketForms(page, locale, staff);
      tickets.set(ticketId, { ...initialTicket(ticketId, staff), status: 'in_progress' });
      await page.goto(`${staff ? '/admin' : ''}/tickets/${ticketId}`);
      const composer = form(page, 'ticket-reply-input');
      const body = composer.locator('#ticket-reply');
      const notice = composer.getByRole('status').filter({
        hasText: tTicketForms('formatTooLong', locale),
      });
      const bold = composer.getByRole('button', { name: t('tickets.bold', locale), exact: true });
      const bulletList = composer.getByRole('button', {
        name: t('tickets.bulletList', locale),
        exact: true,
      });
      const longDraft = (locale === 'fa' ? 'پرداخت ' : 'Charge ').repeat(1500).slice(0, 10000);
      const pastedMessage = longDraft + ' INV-0417';
      await body.focus();
      await page.keyboard.insertText(pastedMessage);
      await expect(body).toHaveValue(pastedMessage);
      await expect(body).toHaveAttribute('aria-invalid', 'true');
      await expect(composer.getByRole('alert')).toHaveText(tTicketForms('replyTooLong', locale));
      await submit(composer).click();
      await expect(body).toBeFocused();
      await expect(body).toHaveValue(pastedMessage);
      expect(state.writes).toHaveLength(0);
      await body.fill(longDraft);
      await body.press('End');
      await bold.focus();
      await bold.press('Enter');
      await expect(notice).toBeVisible();
      await expect(body).toBeFocused();
      await expect(body).toHaveValue(longDraft);
      await expect(body).toHaveAttribute('aria-describedby', /ticket-reply-format-limit/);
      await bulletList.click();
      await expect(body).toHaveValue(longDraft);
      if (staff) {
        await composer.getByRole('radio', { name: tTicketForms('internalNote', locale) }).click();
        await expect(notice).toHaveCount(0);
        await expect(body).toHaveValue('');
        await composer
          .getByRole('radio', { name: tTicketForms('replyToCustomer', locale) })
          .click();
        await expect(body).toHaveValue(longDraft);
      }
      const shorter = locale === 'fa' ? 'پرداخت' : 'Charge';
      await body.fill(shorter);
      await expect(notice).toHaveCount(0);
      await body.selectText();
      await bold.click();
      await expect(body).toHaveValue(`**${shorter}**`);
      await expect(body).toBeFocused();
      expect(state.writes).toHaveLength(0);
    });

    test(`${staff ? 'staff' : 'customer'} keeps unsent ticket replies and attachments (${locale})`, async ({
      page,
    }) => {
      const { state, tickets } = await setupTicketForms(page, locale, staff);
      tickets.set(ticketId, { ...initialTicket(ticketId, staff), status: 'in_progress' });
      await page.setViewportSize({ width: 320, height: 740 });
      const queue = staff ? '/admin/tickets' : '/tickets';
      const search = '?status=active';
      const path = `${queue}/${ticketId}${search}`;
      await page.goto(path);
      const composer = form(page, 'ticket-reply-input');
      const body = composer.locator('#ticket-reply');
      const files = composer.locator('#ticket-reply-files');
      const attach = composer.getByText('payment-receipt.pdf', { exact: true });
      const copy = (key: string) => tTicketForms(key, locale);
      const back = page.getByRole('link', {
        name: copy(staff ? 'backToStaffQueue' : 'backToTickets'),
        exact: true,
      });
      const reset = composer.getByRole('button', { name: copy('resetChanges'), exact: true });
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
        exact: true,
      });
      const keep = dialog.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      const discard = dialog.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
        exact: true,
      });
      const internal = composer.getByRole('radio', { name: copy('internalNote'), exact: true });
      const publicReply = composer.getByRole('radio', {
        name: copy('replyToCustomer'),
        exact: true,
      });
      const addLink = composer.getByRole('button', { name: copy('addLink'), exact: true });
      const linkAddress = composer.locator('#ticket-reply-link');
      const publicAddress = 'https://example.test/payment-guide';
      const internalAddress = 'https://example.test/internal-reference';
      const note =
        locale === 'fa'
          ? 'تیم مالی پرداخت دوم را بررسی کند.'
          : 'Ask Finance to reconcile the second payment.';

      if (staff) {
        await addLink.click();
        await linkAddress.fill(publicAddress);
        await internal.check();
        await back.click();
        await keep.click();
        await publicReply.check();
        await expect(linkAddress).toHaveValue(publicAddress);
        await linkAddress.press('Escape');
      }
      await files.setInputFiles(pdf('payment-receipt.pdf'));
      if (staff) await body.fill('A draft reply to the customer');
      await addLink.click();
      await expect(linkAddress).toBeFocused();
      await linkAddress.fill(publicAddress);
      await expect(submit(composer)).toBeDisabled();
      await expect(composer.getByText(copy('pendingLinkHelp'), { exact: true })).toBeVisible();
      if (staff) {
        await internal.check();
        await body.fill(note);
        await files.setInputFiles(pdf('internal-evidence.pdf'));
        await addLink.click();
        await linkAddress.fill(internalAddress);
        await publicReply.check();
        await expect(linkAddress).toHaveValue(publicAddress);
      }
      await expect(attach).toBeVisible();
      await back.click();
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      await expect(attach).toBeVisible();
      await reset.click();
      const resetPrompt = page.getByRole('dialog', {
        name: copy('discardReplyTitle'),
        exact: true,
      });
      const keepReply = resetPrompt.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      const discardReply = resetPrompt.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
        exact: true,
      });
      await expect(keepReply).toBeFocused();
      await keepReply.click();
      await expect(linkAddress).toHaveValue(publicAddress);
      await expect(attach).toBeVisible();
      await reset.click();
      await discardReply.click();
      await expect(body).toHaveValue('');
      await expect(body).toBeFocused();
      await expect(attach).toHaveCount(0);
      if (staff) {
        const status = form(page, 'ticket-status-form').locator('#ticket-status-reason');
        await status.fill('A separate status edit');
        await back.click();
        await expect(keep).toBeFocused();
        await keep.click();
        await internal.check();
        await expect(body).toHaveValue(note);
        await expect(composer.getByText('internal-evidence.pdf', { exact: true })).toBeVisible();
        await expect(linkAddress).toHaveValue(internalAddress);
        await linkAddress.press('Enter');
        const linkedNote = await body.inputValue();
        expect(linkedNote).toContain(note);
        expect(linkedNote).toContain(internalAddress);
        await expect(submit(composer)).toBeEnabled();
        await expect(status).toHaveValue('A separate status edit');
        await back.click();
        await discard.click();
      } else {
        await back.click();
      }
      await expect(page).toHaveURL(queue + search);
      await expect(composer).toHaveCount(0);
      await expect(dialog).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(path);
      await expect(body).toHaveValue('');
      await expect(reset).toHaveCount(0);
      if (staff) {
        await internal.check();
        await expect(body).toHaveValue('');
        await expect(composer.getByText('internal-evidence.pdf', { exact: true })).toHaveCount(0);
      }
      expect(state.uploadedNames).toEqual([]);
      expect(state.writes).toEqual([]);
    });
  }

  test(`staff ticket management protects independent edits (${locale})`, async ({ page }) => {
    const { state, tickets } = await setupTicketForms(page, locale, true);
    const ticket = { ...initialTicket(ticketId, true), status: 'in_progress' as const };
    tickets.set(ticketId, ticket);
    await page.setViewportSize({ width: 320, height: 740 });
    const queue = '/admin/tickets';
    const search = '?status=active';
    const record = `${queue}/${ticketId}${search}`;
    await page.goto(record);
    const management = tTicketForms('manageTicket', locale);
    const shortcut = page.getByRole('button', { name: management, exact: true });
    await expect(shortcut).toBeInViewport();
    await shortcut.press('Enter');
    await expect(page.getByRole('heading', { name: management, exact: true })).toBeFocused();
    const status = form(page, 'ticket-status-form');
    const assignment = form(page, 'ticket-assignment-form');
    const reason = status.locator('#ticket-status-reason');
    const team = assignment.locator('#ticket-team');
    const operator = assignment.locator('#ticket-assignee');
    const next = status.locator('#ticket-next-status');
    const reset = (owner: Locator) =>
      owner.getByRole('button', {
        name: tTicketForms('resetChanges', locale),
        exact: true,
      });
    const back = page.getByRole('link', {
      name: tTicketForms('backToStaffQueue', locale),
      exact: true,
    });
    const discard = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    const stay = discard.getByRole('button', {
      name: formNavigationText('keepEditing', locale),
      exact: true,
    });
    const note =
      locale === 'fa' ? 'تیم مالی در حال بررسی پرداخت است.' : 'Finance is checking the payment.';

    await expect(operator).toHaveValue('Current support actor');
    await expect(submit(assignment)).toBeDisabled();
    await assignment.dispatchEvent('submit');
    await next.selectOption('waiting_staff');
    await reason.fill(note);
    await team.click();
    await team.fill('Dispatch');
    await page.getByRole('option', { name: 'Dispatch team', exact: true }).click();
    await operator.click();
    await page.getByRole('option', { name: 'Dispatch operator', exact: true }).click();
    await back.click();
    await expect(stay).toBeFocused();
    await stay.press('Enter');
    await expect(reason).toHaveValue(note);
    await expect(next).toHaveValue('waiting_staff');
    await expect(operator).toHaveValue('Dispatch operator');

    await reset(assignment).click();
    await expect(operator).toHaveValue('Current support actor');
    await expect(submit(assignment)).toBeDisabled();
    await expect(reason).toHaveValue(note);
    await reset(status).click();
    await expect(next).toBeFocused();
    await expect(reason).toHaveValue('');
    await back.click();
    await expect(page).toHaveURL(queue + search);
    await expect(status).toHaveCount(0);
    await expect(discard).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(record);
    await reason.fill(note);
    await back.click();
    await discard
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL(queue + search);
    await expect(status).toHaveCount(0);
    expect(state.writes).toEqual([]);
  });

  test(`customer reaches the reply directly and only resumes a closed thread after verified reopening (${locale})`, async ({
    page,
  }) => {
    const { state, tickets, finishHeld } = await setupTicketForms(page, locale, false);
    const ticket = { ...initialTicket(ticketId, false), status: 'waiting_customer' as const };
    tickets.set(ticketId, ticket);
    const path = `/tickets/${ticketId}`;
    await page.goto(path);
    const write = page.getByRole('button', {
      name: tTicketForms('writeReply', locale),
      exact: true,
    });
    const reopen = page.getByRole('button', {
      name: tTicketForms('reopenToReply', locale),
      exact: true,
    });
    const field = form(page, 'ticket-reply-input').locator('#ticket-reply');
    await expect(write).toHaveAttribute('aria-controls', 'ticket-reply-area');
    await expect(
      page.getByRole('button', { name: t('tickets.reopen', locale), exact: true })
    ).toBeVisible();
    await write.press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport({ ratio: 0.95 });
    await field.fill('Here is the payment reference.');
    await write.click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Here is the payment reference.');
    expect(tickets.get(ticketId)?.status).toBe('waiting_customer');
    expect(state.writes).toEqual([]);
    await expect(page).toHaveURL(path);

    tickets.set(ticketId, { ...ticket, status: 'resolved' });
    await page.reload();
    await expect(reopen).toBeEnabled();
    await expect(write).toHaveCount(0);
    await expect(field).toBeHidden();
    state.modes.status = 'hold';
    await reopen.click();
    await expect.poll(() => state.held?.command.family).toBe('status');
    const captured = state.held!.command;
    expect(captured.body).toEqual({
      status: 'open',
      idempotencyKey: expect.stringMatching(uuidPattern),
    });
    await expect(reopen).toBeDisabled();
    await expect(field).toBeHidden();
    await finishHeld('foreign');
    await expect(retry(page, locale)).toBeEnabled();
    await expect(field).toBeHidden();

    state.modes.status = 'success';
    await retry(page, locale).click();
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport({ ratio: 0.95 });
    await expect(write).toBeEnabled();
    await expect(reopen).toHaveCount(0);
    await expect(page).toHaveURL(path);
    expect(state.effects.status).toBe(1);
    expect(state.writes).toEqual([captured, captured]);
  });
}

async function chooseRecord(page: Page, name: string | RegExp) {
  await page.locator('#ticket-record').click();
  await page.getByRole('option', { name, exact: true }).click();
}
async function chooseProfile(page: Page, name: string) {
  await page.locator('#ticket-profile').click();
  await page.getByRole('option', { name, exact: true }).click();
}
async function linkedError(field: Locator, message: string) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /\S+/);
  expect(
    await field.evaluate((node) =>
      (node.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    )
  ).toContain(message);
}
async function quality(page: Page, owner: Locator, selector: string) {
  expect(
    (
      await new AxeBuilder({ page })
        .include(selector)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const controls = owner.locator(
    ':is(input, textarea, select, button):not([type="hidden"]):not([aria-hidden="true"])'
  );
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function crop(page: Page, owner: Locator, path: string) {
  await owner.scrollIntoViewIfNeeded();
  await owner.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 130));
  const box = await owner.boundingBox();
  expect(box).not.toBeNull();
  // Original compact field/outcome pixels only; not full-page/dialog/device coverage.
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
async function holdFirstSchema(page: Page) {
  const manifest = (await productionManifest()) as Record<string, { file: string }>;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/' + manifest['src/lib/ticket-form-schemas.ts']!.file, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}
async function lockedCompanions(
  page: Page,
  locale: 'en' | 'fa',
  state: Awaited<ReturnType<typeof setupTicketForms>>['state'],
  owning: string
) {
  const before = {
    reads: state.readLog.length,
    writes: state.writes.length,
    effects: { ...state.effects },
    closure: state.closureWrites,
    stepUp: state.stepUpWrites,
  };
  const back = page.locator('[data-slot=tickets-page]').getByRole('link', {
    name: new RegExp(
      `^(${tTicketForms('backToTickets', locale)}|${tTicketForms('backToStaffQueue', locale)})$`
    ),
  });
  if (await back.count()) {
    const location = page.url();
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await back.dispatchEvent('click');
    await expect(page).toHaveURL(location);
    await expect(page.locator('[data-slot=list-toolbar]')).toHaveCount(0);
  }
  const queueRefresh = page
    .locator('[data-slot=list-toolbar]')
    .getByRole('button', { name: t('tickets.refresh', locale), exact: true });
  if (await queueRefresh.count()) {
    for (const id of ['ticket-search', 'ticket-filter', 'ticket-sort'])
      await expect(page.locator('#' + id)).toBeDisabled();
    await expect(queueRefresh).toBeDisabled();
    await queueRefresh.dispatchEvent('click');
  }
  const other = page.getByRole('button', { name: 'Other ticket source', exact: true });
  if (await other.count()) {
    await expect(other).toBeDisabled();
    await other.dispatchEvent('click');
  }
  const views = page.getByRole('group', { name: t('historyView.group', locale), exact: true });
  for (const button of await views.getByRole('button').all()) {
    await expect(button).toBeDisabled();
    await button.dispatchEvent('click');
  }
  for (const slot of [
    'ticket-intake-form',
    'ticket-status-form',
    'ticket-assignment-form',
    'ticket-reply-input',
  ]) {
    if (slot === owning) continue;
    const sibling = form(page, slot);
    if (await sibling.count()) {
      for (const button of await sibling.locator('button[type=submit]').all()) {
        await expect(button).toBeDisabled();
        await button.dispatchEvent('click');
      }
      await sibling.dispatchEvent('submit');
    }
  }
  const closure = page.getByRole('region', {
    name: t('tickets.closure.review', locale),
    exact: true,
  });
  if (await closure.count()) {
    const refresh = closure.getByRole('button', {
      name: t('tickets.closure.refresh', locale),
      exact: true,
    });
    await expect(refresh).toBeDisabled();
    await refresh.dispatchEvent('click');
    if (await closure.locator('form').count())
      await closure.locator('form').dispatchEvent('submit');
  }
  // The actual selected staff customer-profile anchor is a page-owned companion.
  // Intake has no page-owned anchor; global shell navigation is outside this assertion.
  const navigation = page.locator('[data-slot=ticket-detail] a[href^="/admin/crm/profiles/"]');
  if (await navigation.count()) {
    const location = page.url();
    await navigation.click();
    await expect(page).toHaveURL(location);
    await navigation.dispatchEvent('click');
    await expect(page).toHaveURL(location);
  }
  expect({
    reads: state.readLog.length,
    writes: state.writes.length,
    effects: { ...state.effects },
    closure: state.closureWrites,
    stepUp: state.stepUpWrites,
  }).toEqual(before);
}
function exactRetry(commands: Command[], family: Family, first: Command) {
  const attempts = commands.filter(
    (command) =>
      command.family === family &&
      (family === 'reply'
        ? command.body.submissionId === first.body.submissionId
        : command.body.idempotencyKey === first.body.idempotencyKey)
  );
  expect(attempts.length).toBeGreaterThanOrEqual(2);
  expect(
    attempts.every((command) => command.raw === first.raw && command.ticket === first.ticket)
  ).toBe(true);
  expect(String(family === 'reply' ? first.body.submissionId : first.body.idempotencyKey)).toMatch(
    uuidPattern
  );
  expect(attempts.at(-1)!.csrf).toBe('ticket-forms-rotated');
}

for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const text = (key: string) => t(`tickets.${key}`, locale);
  test(`new ticket attachments can be added, corrected and sent in order (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupTicketForms(page, locale, false);
    await page.goto('/tickets/new');
    const intake = form(page, 'ticket-intake-form');
    await intake.locator('#ticket-subject').fill('Payment evidence');
    await intake.locator('#ticket-body').fill('Please check these payment records.');
    const picker = intake.locator('#ticket-files');
    const rows = intake.locator('[data-slot=dynamic-field-array] [role=listitem] bdi');
    await picker.setInputFiles(pdf('invoice.pdf'));
    await picker.setInputFiles(pdf('wrong.pdf'));
    await expect(rows).toHaveText(['invoice.pdf', 'wrong.pdf']);
    const preview = intake.getByRole('button', {
      name: `${documentText('preview', locale)}: wrong.pdf`,
      exact: true,
    });
    await preview.click();
    await expect(preview).toHaveAttribute('aria-expanded', 'true');
    await intake
      .getByRole('button', { name: `${text('removeFile')} wrong.pdf`, exact: true })
      .click();
    await expect(preview).toHaveCount(0);

    const dropped = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['%PDF-1.4\n'], 'payment.pdf', { type: 'application/pdf' }));
      return transfer;
    });
    const drop = intake.locator('[data-slot=record-file-drop]');
    await drop.dispatchEvent('dragover', { dataTransfer: dropped });
    await expect(drop).toHaveAttribute('data-dragging', 'true');
    await drop.dispatchEvent('drop', { dataTransfer: dropped });
    await expect(drop).not.toHaveAttribute('data-dragging');
    await dropped.dispose();
    await expect(rows).toHaveText(['invoice.pdf', 'payment.pdf']);
    await picker.setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Test'),
    });
    await expect(
      intake.getByRole('alert').filter({ hasText: tTicketForms('filesInvalid', locale) })
    ).toBeVisible();
    await expect(picker).toHaveAttribute('aria-describedby', /ticket-files-message/);
    await expect(rows).toHaveText(['invoice.pdf', 'payment.pdf']);
    const move = intake.getByRole('button', {
      name: documentText('moveFileUp', locale).replace('{name}', 'payment.pdf'),
      exact: true,
    });
    await move.press('Enter');
    await expect(rows).toHaveText(['payment.pdf', 'invoice.pdf']);
    await expect(picker).not.toHaveAttribute('aria-invalid', 'true');
    expect(state.uploadRequests).toHaveLength(0);

    await submit(intake).click();
    await expect(intake).toHaveCount(0);
    expect(state.uploadedNames).toEqual(['payment.pdf', 'invoice.pdf']);
    expect(state.writes.at(-1)?.body.attachments).toEqual(state.verifiedKeys);
  });

  test(`identity correction prepares the requested profile and confirms a reviewed support request (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupTicketForms(page, locale, false);
    const unavailable = '86000000-0000-4000-8000-0000000000ff';
    await page.goto('/tickets/new?identityCorrectionFor=' + unavailable);
    const intake = form(page, 'ticket-intake-form');
    const subject = intake.locator('#ticket-subject');
    const body = intake.locator('#ticket-body');
    const profile = intake.locator('#ticket-profile');
    await expect(intake.getByRole('status')).toHaveText(
      profileCorrectionText('correctionProfileUnavailable', locale)
    );
    await expect(profile).toHaveValue('');
    await expect(profile).toHaveAttribute('aria-required', 'true');
    await expect(subject).toHaveValue(profileCorrectionText('identityCorrectionSubject', locale));
    await expect(body).toHaveAccessibleDescription(
      profileCorrectionText('identityCorrectionBodyHelp', locale)
    );
    await body.fill('The company name needs to match the new registration.');
    await submit(intake).click();
    await linkedError(profile, profileCorrectionText('chooseCorrectionProfile', locale));
    expect(state.writes).toHaveLength(0);

    await page
      .locator('[data-slot=tickets-page]')
      .getByRole('link', { name: tTicketForms('backToTickets', locale), exact: true })
      .click();
    await page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale), exact: true })
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await expect(page).toHaveURL('/tickets');
    await expect(page.getByRole('link', { name: text('create'), exact: true })).toBeVisible();
    await page.goto('/tickets/new?identityCorrectionFor=' + profileId);
    await expect(profile).toHaveValue('Owned profile');
    await expect(submit(intake)).toBeEnabled();
    for (const id of ['ticket-record', 'ticket-category', 'ticket-priority'])
      await expect(intake.locator('#' + id)).toHaveCount(0);
    expect(state.writes).toHaveLength(0);
    await body.fill('The company name needs to match the new registration.');
    await submit(intake).click();
    await expect(page).toHaveURL('/tickets/' + ticketId);
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]?.body).toMatchObject({
      subject: profileCorrectionText('identityCorrectionSubject', locale),
      body: 'The company name needs to match the new registration.',
      category: 'general',
      priority: 'normal',
      profileId,
    });
  });

  test(`ticket profile stays usable while its related records load (${locale})`, async ({
    page,
  }) => {
    const fixture = await setupTicketForms(page, locale, false);
    const { state } = fixture;
    await page.goto('/tickets/new');
    const intake = form(page, 'ticket-intake-form');
    await intake.locator('#ticket-subject').fill('Private request in progress');
    const profile = intake.locator('#ticket-profile');
    const record = intake.locator('#ticket-record');
    await expect(profile).toBeEnabled();
    state.holdOptions = true;
    await chooseProfile(page, 'Owned profile');
    await expect.poll(() => Boolean(state.heldOptions)).toBe(true);
    await expect(profile).toBeFocused();
    await expect(profile).toHaveValue('Owned profile');
    await expect(record).toBeDisabled();
    await expect(record).toHaveCSS('opacity', '1');
    await expect(record).toHaveValue(tTicketForms('recordsLoading', locale));
    await expect(submit(intake)).toBeDisabled();

    state.holdOptions = false;
    await profile.fill('Second');
    await expect(page.getByRole('option')).toHaveCount(1);
    await page.getByRole('option', { name: 'Second owned profile', exact: true }).click();
    await expect(record).toHaveValue(tTicketForms('recordsEmpty', locale));
    await fixture.releaseOldOptionsDenied();
    await expect(profile).toHaveValue('Second owned profile');
    await expect(intake.locator('#ticket-subject')).toHaveValue('Private request in progress');

    state.optionsMode = 'failed';
    await profile.fill('No matching profile');
    await expect(
      page.getByText(tTicketForms('profileNoMatches', locale), { exact: true })
    ).toBeVisible();
    await profile.press('Escape');
    await expect(profile).toHaveValue('Second owned profile');
    await chooseProfile(page, 'Owned profile');
    await expect(record).toHaveValue(tTicketForms('recordsUnavailable', locale));
    await expect(profile).toBeEnabled();
    await expect(submit(intake)).toBeDisabled();
    state.optionsMode = 'success';
    await chooseProfile(page, t('tickets.noProfile', locale));
    await expect(record).toHaveCount(0);
    await expect(submit(intake)).toBeEnabled();
    expect(state.writes).toHaveLength(0);
  });

  test(`ticket keeps its selected record while loading older records (${locale})`, async ({
    page,
  }) => {
    const { state } = await setupTicketForms(page, locale, false);
    const older = '86000000-0000-4000-8000-000000000099';
    const contract = {
      id: relatedId,
      type: 'contract',
      created_at: instant,
      contractNumber: '10482',
    };
    const reads: number[] = [];
    let failOlder = true;
    await page.route('**/api/tickets/options**', (route) => {
      const url = new URL(route.request().url());
      const chosen = url.searchParams.get('profileId') === profileId;
      const recordPage = Number(url.searchParams.get('recordPage'));
      if (chosen) reads.push(recordPage);
      if (chosen && recordPage === 2 && failOlder) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({
        json: {
          profiles: [{ id: profileId, title: 'Owned profile' }],
          records: !chosen
            ? []
            : recordPage === 1
              ? [contract]
              : [contract, { id: older, type: 'invoice', created_at: '2026-08-20T10:00:00Z' }],
          hasMoreRecords: chosen && recordPage === 1,
        },
      });
    });

    await page.goto('/tickets/new');
    const intake = form(page, 'ticket-intake-form');
    const record = intake.locator('#ticket-record');
    await intake.locator('#ticket-subject').fill('Contract question');
    await intake.locator('#ticket-body').fill('Please explain the delivery charge.');
    await chooseProfile(page, 'Owned profile');
    await expect(record).toHaveAttribute('placeholder', tTicketForms('recordSearch', locale));
    await record.click();
    await record.fill(locale === 'fa' ? '۱۰۴۸۲' : '10482');
    const contractOption = page.getByRole('option', { name: /10482/ });
    await expect(contractOption).toBeVisible();
    await record.press('Enter');
    await expect(record).toHaveValue(/10482/);
    await record.press('Enter');
    expect(state.writes).toEqual([]);
    await record.click();
    await record.fill('No matching record');
    await expect(
      page.getByText(tTicketForms('recordNoMatches', locale), { exact: true })
    ).toBeVisible();
    await record.press('Enter');
    await record.press('Escape');
    await expect(record).toHaveValue(/10482/);
    expect(state.writes).toEqual([]);
    await intake
      .getByRole('button', { name: tTicketForms('loadOlderRecords', locale), exact: true })
      .click();
    const retryRead = intake.getByRole('button', { name: text('retry'), exact: true });
    await expect(retryRead).toBeVisible();
    await expect(record).toHaveValue(/10482/);
    await expect(record).toBeDisabled();
    await expect(submit(intake)).toBeDisabled();
    failOlder = false;
    await retryRead.click();
    await expect(
      intake.getByRole('status').filter({ hasText: tTicketForms('allRecordsLoaded', locale) })
    ).toBeVisible();
    await record.click();
    await expect(contractOption).toHaveCount(1);
    await record.fill('2026-08-20');
    await expect(page.getByRole('option', { name: /00000099/ })).toBeVisible();
    await expect(contractOption).toHaveCount(0);
    await record.press('Escape');
    await expect(record).toHaveValue(/10482/);
    await expect(intake.locator('#ticket-body')).toHaveValue('Please explain the delivery charge.');
    expect(reads).toEqual([1, 2, 2]);
    expect(state.writes).toEqual([]);
    await submit(intake).click();
    await expect(intake).toHaveCount(0);
    expect(state.writes.at(-1)?.body).toMatchObject({
      profileId,
      relatedEntityType: 'contract',
      relatedEntityId: relatedId,
      body: 'Please explain the delivery charge.',
    });
  });

  test(`customer intake and public replies retain captured commands, ordered files and current privacy (${locale}, ${theme})`, async ({
    page,
  }, testInfo) => {
    const fixture = await setupTicketForms(page, locale, false),
      { state } = fixture;
    const releaseSchema = await holdFirstSchema(page);
    await page.goto('/tickets');
    await page.getByRole('link', { name: text('create'), exact: true }).click();
    const intake = form(page, 'ticket-intake-form');
    await expect(intake).toBeVisible();
    await checkRoutePresentation(page, testInfo, locale);
    await expect(intake.locator('#ticket-category')).toHaveAttribute('aria-required', 'true');
    await expect(intake.locator('#ticket-priority')).toHaveAttribute('aria-required', 'true');
    await intake.locator('#ticket-subject').fill('   ');
    await intake.locator('#ticket-body').fill('  Explain this contract and attachment  ');
    await expect(intake.locator('#ticket-body')).toHaveAccessibleDescription(
      tTicketForms('bodyHelp', locale)
    );
    await expect(intake.locator('#ticket-body')).toHaveAttribute(
      'placeholder',
      tTicketForms('bodyExample', locale)
    );
    await intake.locator('#ticket-subject').press('Enter');
    await expect(submit(intake)).toBeDisabled();
    await lockedCompanions(page, locale, state, 'ticket-intake-form');
    expect(state.writes).toHaveLength(0);
    releaseSchema();
    await linkedError(intake.locator('#ticket-subject'), tTicketForms('subjectInvalid', locale));
    await crop(
      page,
      intake.locator('#ticket-subject').locator('..'),
      testInfo.outputPath(`ticket-customer-field-${locale}.png`)
    );
    await quality(page, intake, '[data-slot=ticket-intake-form]');
    await intake.locator('#ticket-subject').fill('  Ticket form journey  ');
    await expect(intake.locator('#ticket-subject')).toHaveAttribute(
      'placeholder',
      tTicketForms('subjectExample', locale)
    );
    const number = new Intl.NumberFormat(locale);
    await expect(intake.locator('#ticket-subject').locator('..').locator('bdi')).toHaveText(
      `${number.format('Ticket form journey'.length)} / ${number.format(200)}`
    );
    await intake.locator('#ticket-category').selectOption('orders');
    await chooseProfile(page, 'Owned profile');
    await chooseRecord(page, /10482/);
    await expect(intake.locator('#ticket-record')).toHaveValue(/10482/);
    await chooseRecord(page, tTicketForms('recordNone', locale));
    await expect(intake.locator('#ticket-record')).toHaveValue('');
    await chooseRecord(page, /10482/);
    await chooseProfile(page, 'Second owned profile');
    await expect(intake.locator('#ticket-record')).toHaveValue(
      tTicketForms('recordsEmpty', locale)
    );
    await chooseProfile(page, 'Owned profile');
    await chooseRecord(page, /10482/);
    await intake
      .locator('#ticket-files')
      .setInputFiles([pdf('first-proof.pdf'), pdf('second-proof.pdf')]);
    state.modes.create = 'owned';
    await submit(intake).click();
    await linkedError(intake.locator('#ticket-subject'), tTicketForms('subjectInvalid', locale));
    await expect(intake.locator('#ticket-body')).toHaveValue(
      '  Explain this contract and attachment  '
    );
    await expect(intake).toContainText('first-proof.pdf');
    await expect(intake).toContainText('second-proof.pdf');
    expect(state.effects.create).toBe(0);
    await intake.locator('#ticket-subject').fill('  Ticket form journey  ');
    state.modes.create = 'mixed';
    await submit(intake).click();
    const warning = page
      .locator('[data-sonner-toast][data-type=warning]')
      .filter({ hasText: tTicketForms('uncertain', locale) });
    const success = page.locator('[data-sonner-toast][data-type=success]').filter({
      hasText: text('saved'),
    });
    await expect(
      page.getByRole('main').getByText(tTicketForms('uncertain', locale), { exact: true })
    ).toBeVisible();
    await expect(warning).toHaveCount(1);
    await expect(success).toHaveCount(0);
    await expect(page.getByText('MUST-NOT-ECHO-SERVER-INPUT', { exact: false })).toHaveCount(0);
    const capturedCreate = state.writes.at(-1)!;
    expect(capturedCreate.body).toMatchObject({
      subject: 'Ticket form journey',
      body: 'Explain this contract and attachment',
      category: 'orders',
      priority: 'normal',
      profileId,
      relatedEntityType: 'contract',
      relatedEntityId: relatedId,
    });
    expect(capturedCreate.body.attachments).toEqual(state.verifiedKeys);
    state.modes.create = 'hold';
    await retry(page, locale).click();
    await expect.poll(() => state.held?.command.family).toBe('create');
    await lockedCompanions(page, locale, state, 'ticket-intake-form');
    await fixture.finishHeld('foreign');
    await expect(retry(page, locale)).toBeEnabled();
    await expect(intake.locator('#ticket-subject')).toHaveValue('  Ticket form journey  ');
    await fixture.rotateCsrf();
    state.modes.create = 'rejected';
    await retry(page, locale).click();
    await expect(retry(page, locale)).toBeEnabled();
    await expect(success).toHaveCount(0);
    expect(await warning.count()).toBeLessThanOrEqual(1);
    state.modes.create = 'success';
    await retry(page, locale).click();
    await expect(
      page.getByRole('heading', { name: 'Ticket form journey', level: 1 })
    ).toBeVisible();
    await expect(intake).toBeHidden();
    await expect(success).toHaveCount(1);
    exactRetry(state.writes, 'create', capturedCreate);
    expect(state.effects.create).toBe(1);
    expect(state.uploadedNames).toEqual(['first-proof.pdf', 'second-proof.pdf']);
    expect(fixture.tickets.get(ticketId)!.status).toBe('in_progress');
    // Defense in depth: even a complete but wrongly projected internal row stays private.
    fixture.injectCustomerPrivateNote();
    const reply = form(page, 'ticket-reply-input');
    await expect(
      reply.getByRole('radiogroup', { name: tTicketForms('messageType', locale), exact: true })
    ).toHaveCount(0);
    await expect(reply.locator('#ticket-reply')).toHaveAccessibleDescription(
      `${tTicketForms('replyExample', locale)} ${tTicketForms('replyAttachmentHelp', locale)}`
    );
    await expect(
      reply.getByRole('group', { name: text('formatting') })
    ).toHaveAccessibleDescription(text('formatHelp'));
    await expect(reply.locator('#ticket-reply')).not.toHaveAttribute('aria-required', 'true');
    const draftReply = '  **Public evidence** remains ordered  ';
    await reply.locator('#ticket-reply').fill(draftReply);
    await expect(reply.locator('#ticket-reply').locator('..').locator('bdi')).toHaveText(
      `${number.format(draftReply.length)} / ${number.format(10000)}`
    );
    await reply
      .locator('#ticket-reply-files')
      .setInputFiles([pdf('reply-first.pdf'), pdf('reply-second.pdf')]);
    await reply
      .getByRole('button', {
        name: documentText('moveFileUp', locale).replace('{name}', 'reply-second.pdf'),
        exact: true,
      })
      .click();
    state.modes.reply = 'hold';
    await page.clock.install();
    await submit(reply).click();
    await expect.poll(() => state.held?.command.family).toBe('reply');
    const capturedReply = state.held!.command;
    expect(capturedReply.body).toMatchObject({
      body: '**Public evidence** remains ordered',
      visibility: 'public',
      bodyFormat: 'markdown',
    });
    expect(state.uploadedNames.slice(-2)).toEqual(['reply-second.pdf', 'reply-first.pdf']);
    expect(
      state.recordRequests
        .slice(-2)
        .every(
          (request) =>
            request.purpose === 'ticket_reply_attachment' &&
            request.ticketId === ticketId &&
            request.profileId === profileId
        )
    ).toBe(true);
    await lockedCompanions(page, locale, state, 'ticket-reply-input');
    await page.clock.fastForward(15_001);
    await expect(retry(page, locale)).toBeEnabled();
    expect(state.effects.reply).toBe(0);
    await fixture.finishHeld('timed-out');
    await expect(retry(page, locale)).toBeEnabled();
    await expect(reply.locator('#ticket-reply')).toHaveValue(
      '  **Public evidence** remains ordered  '
    );
    state.modes.reply = 'success';
    await retry(page, locale).click();
    await expect(reply.locator('#ticket-reply')).toHaveValue('');
    exactRetry(state.writes, 'reply', capturedReply);
    expect(state.effects.reply).toBe(1);
    expect(state.uploadedNames).toHaveLength(4);
    expect(state.putPreconditions).toEqual(['*', '*', '*', '*']);
    const conversation = page.getByRole('region', { name: text('conversation'), exact: true });
    await expect(conversation).toContainText('Public evidence');
    expect(
      fixture.comments
        .get(ticketId)!
        .some((comment) => comment.visibility === 'internal' && comment.body === privateText)
    ).toBe(true);
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(0);
    await expect(page.getByText('Private staff identity', { exact: true })).toHaveCount(0);
    await expect(conversation).toContainText(text('filesUnavailable'));
    await expect(
      conversation.getByRole('link', { name: 'reply-first.pdf', exact: true })
    ).toHaveCount(0);
    await crop(page, conversation, testInfo.outputPath(`ticket-customer-outcome-${locale}.png`));
    await quality(page, reply, '[data-slot=ticket-reply-input]');
    // A real profile epoch invalidates old local work before an obsolete denied options reply.
    await page
      .locator('[data-slot=tickets-page]')
      .getByRole('link', { name: tTicketForms('backToTickets', locale), exact: true })
      .click();
    await page.getByRole('link', { name: text('create'), exact: true }).click();
    await intake.locator('#ticket-subject').fill('Old private draft');
    await expect(intake.locator('#ticket-profile')).toBeEnabled();
    state.holdOptions = true;
    await chooseProfile(page, 'Owned profile');
    await expect.poll(() => !!state.heldOptions).toBe(true);
    state.holdOptions = false;
    await page.evaluate(() => {
      const channel = new BroadcastChannel('barghsa-profile-context');
      channel.postMessage({ type: 'profile-changed' });
      channel.close();
    });
    await expect(intake.locator('#ticket-subject')).toHaveValue('');
    await intake.locator('#ticket-subject').fill('Fresh authorized draft');
    await fixture.releaseOldOptionsDenied();
    await expect(intake.locator('#ticket-subject')).toHaveValue('Fresh authorized draft');
    await intake.locator('#ticket-body').fill('New private request');
    state.denied = true;
    await submit(intake).click();
    await expect(intake).toHaveCount(0);
    await expect(page.locator('#ticket-reply')).toHaveCount(0);
    await expect(page.getByText(privateText, { exact: true })).toHaveCount(0);
    expect(state.writes.filter((command) => command.family === 'create').at(-1)!.csrf).toBe(
      state.csrf
    );
    expect(customerActor).not.toMatch(uuidPattern);
  });

  test(`staff assignment, reasons and public/internal replies keep independent drafts and exact receipts (${locale}, ${theme})`, async ({
    page,
  }, testInfo) => {
    const fixture = await setupTicketForms(page, locale, true),
      { state } = fixture;
    const releaseSchema = await holdFirstSchema(page);
    await page.goto('/admin/tickets');
    await page.getByRole('link', { name: 'Ticket form journey', exact: true }).click();
    const status = form(page, 'ticket-status-form'),
      assignment = form(page, 'ticket-assignment-form'),
      reply = form(page, 'ticket-reply-input');
    const nextStatus = status.locator('#ticket-next-status');
    const reason = status.locator('#ticket-status-reason');
    const reasonDescription = (destination: string) =>
      `${tTicketForms('statusReasonAudit', locale)} ${tTicketForms(`statusReason.${destination}`, locale)}`;
    await expect(nextStatus).toHaveAttribute('aria-required', 'true');
    await expect(
      status.getByText(tTicketForms('currentStatus', locale), { exact: true }).locator('..')
    ).toContainText(text('open'));
    await expect(assignment.locator('#ticket-assignee')).toHaveAttribute('aria-required', 'true');
    await checkRoutePresentation(page, testInfo, locale);
    await status.locator('#ticket-status-reason').fill('   ');
    await status.locator('#ticket-next-status').focus();
    releaseSchema();
    await submit(status).click();
    await linkedError(
      status.locator('#ticket-status-reason'),
      tTicketForms('reasonInvalid', locale)
    );
    await crop(
      page,
      status.locator('#ticket-status-reason').locator('..'),
      testInfo.outputPath(`ticket-staff-field-${locale}.png`)
    );
    await quality(page, status, '[data-slot=ticket-status-form]');
    await reason.fill('');
    const pastedReason = `${'x'.repeat(1998)} INV-0417`;
    await page.keyboard.insertText(pastedReason);
    await expect(reason).toHaveValue(pastedReason);
    await expect(status.getByRole('alert')).toHaveText(tTicketForms('statusReasonTooLong', locale));
    await submit(status).click();
    await expect(reason).toBeFocused();
    await expect(reason).toHaveValue(pastedReason);
    expect(state.writes).toHaveLength(0);
    await status
      .locator('#ticket-status-reason')
      .fill('  Keep this independent resolution reason  ');
    await expect(reason).toHaveAccessibleDescription(reasonDescription('in_progress'));
    const modes = reply.getByRole('radiogroup', { name: tTicketForms('messageType', locale) });
    const customerReply = modes.getByRole('radio', {
      name: tTicketForms('replyToCustomer', locale),
      exact: true,
    });
    const internalNote = modes.getByRole('radio', {
      name: tTicketForms('internalNote', locale),
      exact: true,
    });
    await expect(customerReply).toBeChecked();
    await reply.locator('#ticket-reply').fill('  Public branch draft  ');
    await expect(reply.locator('#ticket-reply')).toHaveAccessibleDescription(
      ['publicVisibility', 'replyExample', 'replyAttachmentHelp']
        .map((key) => tTicketForms(key, locale))
        .join(' ')
    );
    await reply
      .locator('#ticket-reply-files')
      .setInputFiles([pdf('public-first.pdf'), pdf('public-second.pdf')]);
    await customerReply.focus();
    await customerReply.press('ArrowDown');
    await expect(internalNote).toBeFocused();
    await expect(internalNote).toBeChecked();
    await expect(reply.locator('#ticket-reply')).toHaveAccessibleName(
      tTicketForms('internalNoteBody', locale)
    );
    await expect(reply.locator('#ticket-reply')).toHaveValue('');
    await reply.locator('#ticket-reply').fill('  **Private branch** draft  ');
    await expect(reply.locator('#ticket-reply')).toHaveAccessibleDescription(
      ['internalVisibility', 'internalExample', 'replyAttachmentHelp']
        .map((key) => tTicketForms(key, locale))
        .join(' ')
    );
    await reply.locator('#ticket-reply-files').setInputFiles(pdf('internal-proof.pdf'));
    await customerReply.check();
    await expect(reply.locator('#ticket-reply')).toHaveValue('  Public branch draft  ');
    await expect(reply).toContainText('public-first.pdf');
    await expect(reply).not.toContainText('internal-proof.pdf');
    const team = assignment.locator('#ticket-team');
    const staff = assignment.locator('#ticket-assignee');
    const direct = text('directAssignment');
    const option = (name: string) => page.getByRole('option', { name, exact: true });
    await expect(
      assignment.getByText(tTicketForms('assignmentStartEffect', locale), { exact: true })
    ).toBeVisible();
    await expect(team).toHaveValue(direct);
    await expect(staff).toHaveValue('Current support actor');
    await expect(submit(assignment)).toBeEnabled();
    await team.click();
    await team.fill('Dispatch');
    await option('Dispatch team').click();
    await expect(staff).toHaveValue('');
    await expect(staff).toHaveAccessibleDescription(
      tTicketForms('teamMemberHelp', locale).replace('{team}', 'Dispatch team')
    );
    await staff.click();
    await expect(option('Dispatch operator')).toBeVisible();
    await expect(option('Current support actor')).toHaveCount(0);
    await staff.fill('no-matching-staff-member');
    await expect(
      page.getByText(tTicketForms('assigneeNoMatches', locale), { exact: true })
    ).toBeVisible();
    await staff.fill('Dispatch');
    await option('Dispatch operator').click();
    await team.click();
    await option(direct).click();
    await expect(team).toHaveValue(direct);
    await expect(staff).toHaveValue('');
    await staff.click();
    await expect(option('Current support actor')).toBeVisible();
    await staff.press('Escape');
    await team.click();
    await team.fill('Dispatch');
    await option('Dispatch team').click();
    await staff.click();
    await staff.fill('Dispatch');
    await option('Dispatch operator').click();
    await quality(page, assignment, '[data-slot=ticket-assignment-form]');
    state.modes.assignment = 'hold';
    await submit(assignment).click();
    await expect.poll(() => state.held?.command.family).toBe('assignment');
    const capturedAssignment = state.held!.command;
    expect(capturedAssignment.body).toMatchObject({ assigneeId, teamId });
    expect(assigneeId).not.toMatch(uuidPattern);
    await lockedCompanions(page, locale, state, 'ticket-assignment-form');
    await fixture.finishHeld('malformed');
    await expect(retry(page, locale)).toBeEnabled();
    await fixture.rotateCsrf();
    state.modes.assignment = 'success';
    await retry(page, locale).click();
    await expect(retry(page, locale)).toHaveCount(0);
    exactRetry(state.writes, 'assignment', capturedAssignment);
    expect(state.effects.assignment).toBe(1);
    await expect(status.locator('#ticket-status-reason')).toHaveValue(
      '  Keep this independent resolution reason  '
    );
    await expect(reply.locator('#ticket-reply')).toHaveValue('  Public branch draft  ');
    await expect(reply).toContainText('public-second.pdf');
    // API-owned reply errors retain all fields/files; success clears only its public branch.
    state.modes.reply = 'owned';
    await submit(reply).click();
    await linkedError(reply.locator('#ticket-reply'), tTicketForms('replyInvalid', locale));
    await expect(reply).toContainText('public-first.pdf');
    await reply.locator('#ticket-reply').fill('  **Public answer** with evidence  ');
    state.replyDetailsAvailable = true;
    state.modes.reply = 'success';
    await submit(reply).click();
    await expect(reply.locator('#ticket-reply')).toHaveValue('');
    await expect(status.locator('#ticket-status-reason')).toHaveValue(
      '  Keep this independent resolution reason  '
    );
    expect(state.effects.reply).toBe(1);
    const publicComment = fixture.comments.get(ticketId)![0]!;
    expect(publicComment.authorId).toBe(staffActor);
    expect(publicComment.visibility).toBe('public');
    expect(publicComment.attachmentCount).toBe(2);
    expect(publicComment.attachments).toHaveLength(1);
    expect(publicComment.attachments[0]!.fileIndex).toBe(1);
    expect(publicComment).not.toHaveProperty('submissionId');
    expect(publicComment).not.toHaveProperty('hash');
    await nextStatus.selectOption('waiting_customer');
    await expect(nextStatus).toHaveAccessibleDescription(
      tTicketForms('statusWaitingCustomerEffect', locale)
    );
    await expect(reason).toHaveAccessibleDescription(reasonDescription('waiting_customer'));
    await nextStatus.selectOption('waiting_staff');
    await expect(reason).toHaveAccessibleDescription(reasonDescription('waiting_staff'));
    await expect(reason).toHaveValue('  Keep this independent resolution reason  ');
    // Change the server after the UI captures a permitted next status.
    fixture.tickets.get(ticketId)!.status = 'waiting_staff';
    const unchangedStatusInstant = fixture.tickets.get(ticketId)!.updatedAt;
    state.modes.status = 'hold';
    await submit(status).click();
    await expect.poll(() => state.held?.command.family).toBe('status');
    const capturedStatus = state.held!.command;
    expect(capturedStatus.body).toMatchObject({
      status: 'waiting_staff',
      reason: 'Keep this independent resolution reason',
    });
    await lockedCompanions(page, locale, state, 'ticket-status-form');
    await fixture.finishHeld('foreign');
    await expect(retry(page, locale)).toBeEnabled();
    state.modes.status = 'success';
    await retry(page, locale).click();
    await expect(status.locator('#ticket-status-reason')).toHaveValue('');
    exactRetry(state.writes, 'status', capturedStatus);
    expect(state.effects.status).toBe(0);
    expect(fixture.tickets.get(ticketId)!.updatedAt).toBe(unchangedStatusInstant);
    expect(fixture.tickets.get(ticketId)!.createdAt).toBe(instant);
    await internalNote.check();
    await expect(reply.locator('#ticket-reply')).toHaveValue('  **Private branch** draft  ');
    await expect(reply).toContainText('internal-proof.pdf');
    await expect(reply).not.toContainText('public-first.pdf');
    state.modes.reply = 'hold';
    await page.clock.install();
    await submit(reply).click();
    await expect.poll(() => state.held?.command.family).toBe('reply');
    await expect(customerReply).toBeDisabled();
    await expect(internalNote).toBeDisabled();
    const capturedInternal = state.held!.command;
    expect(capturedInternal.body.visibility).toBe('internal');
    expect(capturedInternal.body.attachments).toHaveLength(1);
    await page.clock.fastForward(15_001);
    await expect(retry(page, locale)).toBeEnabled();
    expect(state.effects.reply).toBe(1);
    await fixture.finishHeld('timed-out');
    await expect(retry(page, locale)).toBeEnabled();
    state.modes.reply = 'success';
    await retry(page, locale).click();
    await expect(reply.locator('#ticket-reply')).toHaveValue('');
    exactRetry(state.writes, 'reply', capturedInternal);
    expect(state.effects.reply).toBe(2);
    expect(state.uploadedNames).toEqual([
      'public-first.pdf',
      'public-second.pdf',
      'internal-proof.pdf',
    ]);
    expect(state.putPreconditions).toEqual(['*', '*', '*']);
    const conversation = page.getByRole('region', { name: text('conversation'), exact: true });
    await expect(conversation).toContainText('Public answer');
    await expect(conversation).toContainText('Private branch');
    await expect(conversation).toContainText(text('internalBadge'));
    await crop(page, conversation, testInfo.outputPath(`ticket-staff-outcome-${locale}.png`));
    await quality(page, reply, '[data-slot=ticket-reply-input]');
    // Explicit current denial clears both branches and selected private source.
    await reply.locator('#ticket-reply').fill('Private work after successful save');
    state.denied = true;
    await submit(reply).click();
    await expect(page.locator('[data-slot=ticket-detail]')).toHaveCount(0);
    await expect(page.getByText('Private work after successful save', { exact: true })).toHaveCount(
      0
    );
    expect(state.closureWrites).toBe(0);
    expect(state.stepUpWrites).toBe(0);
    expect(
      state.writes.every(
        (command) => command.ticket === null || [ticketId, otherTicketId].includes(command.ticket)
      )
    ).toBe(true);
  });
}
