import { productionManifest } from './production-manifest';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { t } from '@barghsa/i18n/app';
import { t as staffText } from '@barghsa/i18n/admin-ui';
import { tOrderComments } from '@barghsa/i18n/order-comments';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { test, expect } from './coverage-fixture';
import { completeOtp } from './otp-step-up-fixture';
import { checkRoutePresentation } from './route-presentation';
import { expectNoticeBelowPageHeader } from './notice-placement';
import {
  setupOrderCommentForms,
  electricityOrder,
  savingOrder,
  buyerId,
  staffId,
} from './order-comment-form-fixture';
async function focusedError(field: Locator, validation = field) {
  await expect(field).toBeFocused();
  await expect(validation).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAttribute('aria-describedby', /-description.*-message/);
}
async function inspect(page: Page, region: Locator) {
  const focusedId = await page.evaluate(() => document.activeElement?.id);
  await region.getByTestId('order-comment-form').locator('button[type=submit]').hover();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focusedId);
  expect(
    (await new AxeBuilder({ page }).include('[data-testid="order-comments"]').analyze()).violations
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await region.locator('textarea,input[type=radio],button').all()) {
    const box = await control.boundingBox();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
  }
}
async function holdSchema(page: Page) {
  const manifest = await productionManifest();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/' + manifest['src/lib/order-comment-form-schemas.ts'].file,
    async (route) => {
      await held;
      await route.continue();
    }
  );
  return release;
}
const key = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
for (const [locale, theme] of [
  ['en', 'light'],
  ['fa', 'dark'],
] as const) {
  const copy = (name: string) => t(`electricity.comments.${name}`, locale);
  const common = (name: string) => tOrderComments(name, locale);
  for (const staff of [false, true]) {
    test(`${staff ? 'staff' : 'customer'} can keep and discard order drafts (${locale})`, async ({
      page,
    }) => {
      const { state } = await setupOrderCommentForms(page, locale, staff);
      await page.setViewportSize({ width: 320, height: 740 });
      const queue = staff ? '/admin/electricity-orders' : '/electricity/orders';
      await page.goto(`${queue}/${electricityOrder}`);
      await page.getByTestId('order-discussion').scrollIntoViewIfNeeded();
      const form = page.getByTestId('order-comment-form');
      const body = form.locator('textarea');
      const reset = form.getByRole('button', { name: common('resetChanges'), exact: true });
      const back = page.locator('main').getByRole('link', {
        name: staff
          ? staffText('admin.electricityOrders.backToQueue', locale)
          : t('electricity.order.detail.back', locale),
        exact: true,
      });
      const draft = 'Check the meter and scheduling notes.';
      const internal = form.getByRole('radio', { name: copy('internal'), exact: true });
      const publicReply = form.getByRole('radio', { name: copy('public'), exact: true });
      if (staff) await internal.check();
      await body.fill(draft);
      if (staff) {
        await publicReply.check();
        await expect(body).toHaveValue('');
        await expect(form.getByRole('status')).toHaveText(
          common('otherDraft').replace('{audience}', copy('internal'))
        );
      }
      await back.click();
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
        exact: true,
      });
      const keep = dialog.getByRole('button', {
        name: formNavigationText('keepEditing', locale),
        exact: true,
      });
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      if (staff) {
        const publicMessage = 'We will confirm a start date soon.';
        await body.fill(publicMessage);
        state.writeMode = 'success';
        await form.getByRole('button', { name: common('reviewMessage'), exact: true }).click();
        const review = page.getByRole('dialog', { name: common('reviewMessage'), exact: true });
        await expect(review.getByRole('heading')).toBeFocused();
        await expect(review.getByTestId('order-message-audience')).toContainText(copy('public'));
        await expect(review).toContainText(publicMessage);
        await expect(review).not.toContainText(draft);
        await review.locator('button[type=submit]').click();
        await expect(review).toHaveCount(0);
        await expect(publicReply).toBeChecked();
        await expect(body).toHaveValue('');
        expect(state.writes.map(({ body }) => [body.visibility, body.body])).toEqual([
          ['public', publicMessage],
        ]);
        await internal.check();
      }
      await expect(body).toHaveValue(draft);
      await reset.click();
      await expect(body).toBeFocused();
      await expect(body).toHaveValue('');
      await expect(reset).toHaveCount(0);
      await body.fill('Another draft');
      await back.click();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(queue + '(?:\\?|$)'));
      await expect(form).toHaveCount(0);
      expect(state.writes).toHaveLength(staff ? 1 : 0);
    });
  }

  test(`customer electricity comments preserve paging and exact receipts (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, persist } = await setupOrderCommentForms(page, locale, false);
    const release = await holdSchema(page);
    const manifest = await productionManifest();
    const discussionChunks = Object.values(manifest).filter(
      (entry) => entry.isDynamicEntry && entry.name === 'SavingOrderComments'
    );
    expect(discussionChunks).toHaveLength(1);
    const discussionChunk = discussionChunks[0]!.file;
    const discussionLoads: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith(`/${discussionChunk}`))
        discussionLoads.push(request.url());
    });
    await page.goto(`/electricity/orders/${electricityOrder}`);
    const discussion = page.getByTestId('order-discussion');
    await expect(discussion).toBeAttached();
    expect(discussionLoads).toHaveLength(0);
    expect(state.reads).toHaveLength(0);
    await discussion.scrollIntoViewIfNeeded();
    const section = page.getByTestId('order-comments');
    const form = section.getByTestId('order-comment-form');
    const body = page.locator('#electricity-comment-customer');
    const reviewButton = form.getByRole('button', { name: common('reviewMessage'), exact: true });
    const history = section.locator('ol');
    await expect(section.locator('ol>li')).toHaveCount(50);
    expect(discussionLoads).toHaveLength(1);
    expect(
      await history.evaluate(
        (list, composer) =>
          list.getBoundingClientRect().top > composer.getBoundingClientRect().bottom,
        await form.elementHandle()
      )
    ).toBe(true);
    expect(
      await history.evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop)
    ).toBeLessThan(2);
    await expect(section.locator('ol>li').first()).toContainText('Chronological comment 2');
    await expect(section.locator('ol>li').last()).toContainText('Chronological comment 51');
    await expect(section).not.toContainText('PRIVATE_INTERNAL_NOTE');
    await expect(body).toHaveAttribute('aria-required', 'true');
    await expect(body).toHaveAccessibleDescription(
      `${common('electricityCustomerPrompt')} ${common('bodyHelp')}`
    );
    await expect(body).not.toHaveAttribute('aria-invalid', 'true');
    await reviewButton.click();
    await expect(reviewButton).toBeDisabled();
    await form.dispatchEvent('submit');
    expect(state.writes).toEqual([]);
    release();
    await focusedError(body);
    await body.fill('x'.repeat(10001));
    await reviewButton.click();
    await focusedError(body);
    expect(state.writes).toEqual([]);
    await body.fill('  Existing <script> reply  ');
    const older = section.getByRole('button', { name: copy('olderComments'), exact: true });
    state.readMode = 'held';
    await older.click();
    await expect.poll(() => !!state.readRoute).toBe(true);
    const failedPage = state.reads.at(-1)!;
    await state.readRoute!.fulfill({ status: 503, json: {} });
    await expect(section.getByRole('alert')).toBeVisible();
    await expect(section.locator('ol>li')).toHaveCount(50);
    await expect(body).toHaveValue('  Existing <script> reply  ');
    const reload = section.getByTestId('order-comment-reload');
    const retryNotice = page.locator('[data-sonner-toast][data-type="info"]').filter({
      hasText: loadingText('connectionRetry', locale),
    });
    const httpRead = state.readRoute;
    await reload.click();
    await expect.poll(() => state.readRoute !== httpRead).toBe(true);
    await expect(retryNotice).toHaveCount(0);
    await state.readRoute!.abort('failed');
    await expect(section.getByRole('alert')).toBeVisible();
    await expect(retryNotice).toHaveCount(0);
    expect(state.reads.at(-1)).toEqual(failedPage);
    state.readMode = 'success';
    await reload.click();
    await expect(retryNotice).toBeVisible();
    await expectNoticeBelowPageHeader(retryNotice);
    await expect(section.locator('ol>li')).toHaveCount(52);
    expect(await history.evaluate((list) => list.scrollTop)).toBe(0);
    await expect(section.locator('ol>li').first()).toContainText('Chronological comment 0');
    expect(state.reads.at(-1)).toEqual(failedPage);
    expect(state.reads.at(-1)!.before).toBe(state.threads.get(electricityOrder)![2]!.id);
    await expect(body).toHaveValue('  Existing <script> reply  ');
    await reviewButton.click();
    let dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('region', { name: copy('writeComment') })).toHaveText(
      'Existing <script> reply'
    );
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await focusedError(body);
    await expect(body).toHaveValue('  Existing <script> reply  ');
    expect(state.writes[0]!.body).toEqual({
      body: 'Existing <script> reply',
      idempotencyKey: expect.stringMatching(key),
    });
    await expect(section).not.toContainText('PRIVATE_SERVER_COMMENT_TEXT');
    await inspect(page, section);
    await checkRoutePresentation(page, info, locale);
    await expect(body).toHaveValue('  Existing <script> reply  ');
    await body
      .locator('..')
      .screenshot({ path: info.outputPath(`comment-customer-${locale}-${theme}.png`) });
    state.writeMode = 'held';
    await reviewButton.click();
    dialog = page.getByRole('dialog');
    await dialog.locator('button[type=submit]').click();
    await expect.poll(() => !!state.writeRoute).toBe(true);
    const captured = state.writes.at(-1)!;
    const total = state.writes.length;
    await dialog.locator('form').dispatchEvent('submit');
    expect(state.writes).toHaveLength(total);
    const receipt = persist(captured.body, electricityOrder, 'electricity');
    await state.writeRoute!.fulfill({ status: 503, json: {} });
    await expect(dialog).toHaveCount(0);
    const retry = section.getByTestId('order-comment-retry');
    await expect(retry).toHaveText(common('retryCaptured'));
    await expect(body).toHaveValue('  Existing <script> reply  ');
    await expect(section.getByTestId('order-comment-reload')).toBeDisabled();
    const reads = state.reads.length;
    await form.dispatchEvent('submit');
    await section.getByTestId('order-comment-reload').dispatchEvent('click');
    expect(state.reads).toHaveLength(reads);
    expect(state.writes).toHaveLength(total);
    expect(receipt.authorUserId).toBe(buyerId);
    state.writeMode = 'success';
    await retry.click();
    dialog = page.getByRole('dialog');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(body).toHaveValue('');
    expect(state.writes.slice(-2)).toEqual([captured, captured]);
    await expect(
      section.locator('ol>li').filter({ hasText: 'Existing <script> reply' })
    ).toHaveCount(2);
    await expect(section.locator('script')).toHaveCount(0);
    // Customer data must never contain internal electricity rows, even from a malformed server page.
    state.readMode = 'leak';
    await section.getByTestId('order-comment-reload').click();
    await expect(section.getByRole('alert')).toBeVisible();
    await expect(section).not.toContainText('PRIVATE_INTERNAL_NOTE');
    state.readMode = locale === 'en' ? 'denied' : 'missing';
    await section.getByTestId('order-comment-reload').click();
    await expect(section).toContainText(common(locale === 'en' ? 'forbidden' : 'missing'));
    await expect(section).not.toContainText('Existing <script> reply');
    await expect(section).not.toContainText('Chronological comment');
  });
  test(`customer saving comments preserve the exact receipt (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state } = await setupOrderCommentForms(page, locale, false);
    state.writeMode = 'success';
    await page.goto(`/savings/orders/${savingOrder}`);
    await page.getByTestId('order-discussion').scrollIntoViewIfNeeded();
    const section = page.getByTestId('order-comments');
    const form = section.getByTestId('order-comment-form');
    const body = page.locator('#saving-comment-customer');
    await expect(body).toHaveAttribute('aria-required', 'true');
    await expect(form.getByRole('radio')).toHaveCount(0);
    await body.fill('  Saving customer <script> message  ');
    await expect(body).toHaveAccessibleDescription(
      `${common('savingCustomerPrompt')} ${common('bodyHelp')}`
    );
    await checkRoutePresentation(page, info, locale);
    await expect(body).toHaveValue('  Saving customer <script> message  ');
    const reviewButton = form.getByRole('button', { name: common('reviewMessage'), exact: true });
    await reviewButton.click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('button[type=submit]').click();
    await expect(body).toHaveValue('');
    expect(state.writes).toHaveLength(1);
    expect(state.writes.at(-1)!.path).toBe(`/api/saving/orders/${savingOrder}/comments`);
    expect(state.writes.at(-1)!.body).toEqual({
      body: 'Saving customer <script> message',
      idempotencyKey: expect.stringMatching(key),
    });
    await expect(section).toContainText('Saving customer <script> message');
    await inspect(page, section);
    await body
      .locator('..')
      .screenshot({ path: info.outputPath(`comment-saving-customer-${locale}-${theme}.png`) });
  });
  test(`staff electricity comments preserve visibility, OTP and the captured command (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state, persist } = await setupOrderCommentForms(page, locale, true);
    const release = await holdSchema(page);
    await page.goto(`/admin/electricity-orders?orderId=${electricityOrder}`);
    await page.getByTestId('order-discussion').scrollIntoViewIfNeeded();
    const section = page.getByTestId('order-comments');
    const form = section.getByTestId('order-comment-form');
    const body = page.locator('#electricity-comment-staff');
    const visibility = form.getByRole('radiogroup', { name: copy('visibility'), exact: true });
    const customerAndStaff = visibility.getByRole('radio', {
      name: copy('public'),
      exact: true,
    });
    const staffOnly = visibility.getByRole('radio', {
      name: copy('internal'),
      exact: true,
    });
    const reviewButton = form.getByRole('button', { name: common('reviewMessage'), exact: true });
    await expect(section).toContainText('PRIVATE_INTERNAL_NOTE');
    await expect(body).toHaveAttribute('aria-required', 'true');
    await expect(customerAndStaff).toHaveAttribute('required', '');
    await expect(customerAndStaff).not.toBeChecked();
    await expect(staffOnly).not.toBeChecked();
    await reviewButton.click();
    await expect(reviewButton).toBeDisabled();
    await form.dispatchEvent('submit');
    expect(state.writes).toEqual([]);
    release();
    await focusedError(body);
    await body.fill('  Private <script> reply  ');
    await reviewButton.click();
    await focusedError(customerAndStaff, visibility);
    await expect(body).toHaveValue('  Private <script> reply  ');
    expect(state.writes).toEqual([]);
    await customerAndStaff.press('ArrowDown');
    await expect(staffOnly).toBeChecked();
    await customerAndStaff.check();
    await expect(form.getByText(common('staffPublicVisibility'), { exact: true })).toBeVisible();
    await staffOnly.check();
    await expect(body).toHaveValue('  Private <script> reply  ');
    await expect(body).toHaveAccessibleDescription(
      `${common('staffInternalPrompt')} ${common('bodyHelp')}`
    );
    state.writeMode = 'owned-visibility';
    await reviewButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('order-message-audience')).toContainText(copy('internal'));
    await expect(
      dialog.getByRole('button', { name: common('postInternalNote'), exact: true })
    ).toBeEnabled();
    await expect(dialog.getByRole('region', { name: copy('writeComment') })).toHaveText(
      'Private <script> reply'
    );
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await focusedError(staffOnly, visibility);
    await expect(body).toHaveValue('  Private <script> reply  ');
    await expect(staffOnly).toBeChecked();
    expect(state.writes[0]!.body).toEqual({
      body: 'Private <script> reply',
      visibility: 'internal',
      idempotencyKey: expect.stringMatching(key),
    });
    await expect(section).not.toContainText('PRIVATE_SERVER_COMMENT_TEXT');
    await inspect(page, section);
    await form.screenshot({ path: info.outputPath(`comment-staff-${locale}-${theme}.png`) });
    state.writeMode = 'held';
    state.needsStepUp = true;
    await reviewButton.click();
    await dialog.locator('button[type=submit]').click();
    await completeOtp(dialog, locale);
    await expect.poll(() => !!state.writeRoute).toBe(true);
    expect(state.writes.slice(-2)[1]).toEqual(state.writes.slice(-2)[0]);
    const captured = state.writes.at(-1)!;
    const receipt = persist(captured.body, electricityOrder, 'electricity');
    expect(receipt.authorUserId).toBe(staffId);
    expect(receipt.visibility).toBe('internal');
    await state.writeRoute!.fulfill({ status: 200, json: { ...receipt, authorUserId: buyerId } });
    await expect(dialog).toHaveCount(0);
    await expect(section.getByTestId('order-comment-retry')).toBeEnabled();
    await expect(body).toHaveValue('  Private <script> reply  ');
    await expect(staffOnly).toBeChecked();
    await expect(customerAndStaff).toBeDisabled();
    await expect(staffOnly).toBeDisabled();
    const count = state.writes.length;
    await form.dispatchEvent('submit');
    expect(state.writes).toHaveLength(count);
    state.writeMode = 'success';
    await section.getByTestId('order-comment-retry').click();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await expect(body).toHaveValue('');
    await expect(customerAndStaff).not.toBeChecked();
    await expect(staffOnly).not.toBeChecked();
    expect(state.writes.slice(-2)).toEqual([captured, captured]);
    await expect(section).toContainText('Private <script> reply');
    // An old selected-order read cannot deny or disclose thread data after selection changes.
    state.readMode = 'held';
    await section.getByTestId('order-comment-reload').click();
    await expect.poll(() => !!state.readRoute).toBe(true);
    const stale = state.readRoute!;
    state.readMode = 'success';
    await page
      .getByRole('link', {
        name: staffText('admin.electricityOrders.backToQueue', locale),
        exact: true,
      })
      .click();
    await page.getByRole('link', { name: /Other Comment Buyer/ }).click();
    const recordHeader = page.locator('[data-slot="electricity-staff-order"] header').first();
    await expect(recordHeader.getByText('Other Comment Buyer', { exact: true })).toBeVisible();
    await page.getByTestId('order-discussion').scrollIntoViewIfNeeded();
    await expect(body).toHaveValue('');
    await stale
      .fulfill({
        status: 403,
        json: {
          error: {
            code: 'AUTHZ:FORBIDDEN',
            message: 'OBSOLETE_PRIVATE_DENIAL',
            correlationId: '89000000-0000-4000-8000-000000000005',
          },
        },
      })
      .catch(() => {});
    await expect(section).toContainText('Chronological comment');
    await expect(section).not.toContainText('Private <script> reply');
    await expect(section).not.toContainText('OBSOLETE_PRIVATE_DENIAL');
    await expect(section.getByRole('alert')).toHaveCount(0);
  });
  test(`staff saving comments keep the public audience and retry the rejected body (${locale}, ${theme})`, async ({
    page,
  }, info) => {
    const { state } = await setupOrderCommentForms(page, locale, true);
    state.writeMode = 'owned-body';
    await page.goto(`/admin/saving-orders?orderId=${savingOrder}`);
    await page.getByTestId('order-discussion').scrollIntoViewIfNeeded();
    const section = page.getByTestId('order-comments');
    const form = section.getByTestId('order-comment-form');
    const body = page.locator('#saving-comment-staff');
    await expect(body).toHaveAttribute('aria-required', 'true');
    await expect(form.getByRole('radio')).toHaveCount(0);
    await body.fill('  Saving expert reply  ');
    await expect(body).toHaveAccessibleDescription(
      `${common('staffPublicVisibility')} ${common('savingStaffPrompt')} ${common('bodyHelp')}`
    );
    const reviewButton = form.getByRole('button', { name: common('reviewMessage'), exact: true });
    await reviewButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('order-message-audience')).toContainText(copy('public'));
    await expect(
      dialog.getByRole('button', { name: copy('sendComment'), exact: true })
    ).toBeEnabled();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    await focusedError(body);
    await expect(body).toHaveValue('  Saving expert reply  ');
    state.writeMode = 'success';
    await reviewButton.click();
    await expect(dialog.getByTestId('order-message-audience')).toContainText(copy('public'));
    await dialog.locator('button[type=submit]').click();
    await expect(body).toHaveValue('');
    expect(state.writes.at(-1)!.path).toBe(`/api/staff/saving/orders/${savingOrder}/comments`);
    expect(state.writes.at(-1)!.body).toEqual({
      body: 'Saving expert reply',
      idempotencyKey: expect.stringMatching(key),
    });
    await expect(section).toContainText('Saving expert reply');
    await inspect(page, section);
    await body
      .locator('..')
      .screenshot({ path: info.outputPath(`comment-saving-staff-${locale}-${theme}.png`) });
  });
}
