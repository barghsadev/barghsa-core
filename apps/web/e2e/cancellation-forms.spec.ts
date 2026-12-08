import { productionManifest } from './production-manifest';
import type { Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { ErrorCodes } from '@barghsa/shared/errors';
import { contractText } from '@barghsa/i18n/contracts';
import { cancellationEditorMessages } from '@barghsa/i18n/cancellation-editor';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/app';
import { test, expect, type Page } from './coverage-fixture';
import { crmShell, mockActiveCustomerProfile } from './crm-shell-fixture';
import { fullNavigation } from './navigation-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';

const id = '11111111-1111-4111-8111-111111111111';
const versionId = '22222222-2222-4222-8222-222222222222';
const profileId = '33333333-3333-4333-8333-333333333333';
const firstInvoice = '44444444-4444-4444-8444-444444444444';
const invoiceId = '55555555-5555-4555-8555-555555555555';
const requestId = '66666666-6666-4666-8666-666666666666';
const intentId = '77777777-7777-4777-8777-777777777777';
type Surface = 'customer' | 'rejection' | 'decision';
async function fixture(page: Page, locale: 'en' | 'fa', dark: boolean, surface: Surface) {
  await crmShell(page, locale);
  const staff = surface !== 'customer';
  if (!staff) await mockActiveCustomerProfile(page, profileId);
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'operator',
        isStaff: true,
        operatingContext: staff ? 'staff' : 'customer',
        navigation: fullNavigation(staff ? 'staff' : 'customer'),
        canSwitchContext: true,
      },
    })
  );
  await page.route('**/api/public/branding/config', (route) =>
    route.fulfill({
      json: {
        appTitle: 'Contracts',
        appTitleFa: 'قراردادها',
        slogan: '',
        supportEmail: 'support@example.test',
        supportPhone: '+982112345678',
        supportMobile: '+989121234567',
        backgroundColor: '#f6f7f4',
        darkBackgroundColor: '#15201c',
        fontFamily: 'vazirmatn',
        borderRadiusRem: 0.75,
        spacingScale: 1,
        numberStyle: 'locale',
        primaryColor: '#2563eb',
        secondaryColor: '#64748b',
        accentColor: '#f59e0b',
        logoUrl: null,
        faviconUrl: null,
        darkMode: dark,
      },
    })
  );
  await page.addInitScript((language) => {
    new MutationObserver(() => {
      document.documentElement.lang = language;
    }).observe(document, { childList: true });
  }, locale);
  const base = staff ? '/api/admin/contracts' : '/api/contracts';
  const version = {
    id: versionId,
    versionNumber: 1,
    content: { text: 'Published terms', price: '100' },
    changeDescription: 'Original',
    createdAt: '2026-09-21T00:00:00Z',
    acceptedAt: null,
  };
  const serviceType = surface === 'decision' ? 'solar' : 'electricity';
  const pending = {
    id: requestId,
    contractId: id,
    versionId,
    reason: 'Customer reason',
    preferredDestination: 'wallet',
    status: 'Pending',
    resolutionReason: null,
    contractState: 'Active',
    stale: false,
  };
  let resolved = false,
    cancelled = false,
    readFails = false;
  let currentRequest: Record<string, unknown> | null = surface === 'rejection' ? pending : null;
  await page.route(`**${base}?*`, (route) =>
    route.fulfill({
      json: {
        contracts: [{ id, serviceType, state: 'Active', versionId, versionNumber: 1 }],
        nextBefore: null,
      },
    })
  );
  await page.route(`**${base}/${id}`, (route) =>
    route.fulfill({
      json: {
        id,
        profileId,
        serviceType,
        state: cancelled ? 'Cancelled' : 'Active',
        ...(staff
          ? { currentVersionId: versionId, currentVersion: version }
          : { version, canAccept: false }),
      },
    })
  );
  await page.route(`**${base}/${id}/signature?*`, (route) =>
    route.fulfill({
      json: { request: null, signature: null, canRequest: false, canRecord: false },
    })
  );
  await page.route(staff ? '**/api/admin/documents?*' : '**/api/documents?*', (route) =>
    route.fulfill({ json: { documents: [], nextBefore: null } })
  );
  await page.route(`**${base}/${id}/versions`, (route) =>
    route.fulfill({ json: { versions: [version], nextBefore: null } })
  );
  await page.route(`**${base}/${id}/activation?*`, (route) =>
    route.fulfill({
      json: { checks: [], isCurrent: true, ready: false, evaluatedAt: '2026-09-21T00:00:00Z' },
    })
  );
  await page.route(`**${base}/${id}/cancellation-status`, (route) =>
    route.fulfill({
      json: {
        contractId: id,
        state: cancelled ? 'Cancelled' : 'Active',
        cancelledAt: null,
        financialStatus: cancelled ? 'refunds_pending' : 'not_cancelled',
        financiallyClosed: false,
        refundAmount: '0',
        returnedAmount: '0',
        refunds: [],
        canCancel: staff && !cancelled,
        canChooseRefund: staff,
      },
    })
  );
  await page.route(`**${base}/${id}/cancellation-requests`, (route) => {
    if (route.request().method() === 'GET')
      return readFails
        ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({ json: { request: currentRequest, canRequest: !resolved } });
    return write(route);
  });
  await page.route('**/api/admin/contract-cancellation-requests/*/reject', write);
  const preview = {
    contractId: id,
    profileId: 'profile',
    versionId,
    fingerprint: 'a'.repeat(64),
    serviceType,
    refundableAmount: '9007199254741093',
    blockers: [],
    invoices: [
      {
        id: firstInvoice,
        paidAmount: '100',
        refundedAmount: '0',
        availableRefundAmount: '100',
        refundableAmount: '100',
      },
      {
        id: invoiceId,
        paidAmount: '9007199254740993',
        refundedAmount: '0',
        availableRefundAmount: '9007199254740993',
        refundableAmount: '9007199254740993',
      },
    ],
  };
  await page.route(`**/api/admin/contracts/${id}/cancellation-preview`, (route) =>
    readFails ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: preview })
  );
  let intent: null | Record<string, unknown> = null;
  await page.route(`**/api/admin/contracts/${id}/cancellations`, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: { intent } }) : write(route)
  );
  const executions: unknown[] = [];
  let releaseExecution = () => {};
  const heldExecution = new Promise<void>((resolve) => (releaseExecution = resolve));
  await page.route(`**/api/admin/contracts/${id}/cancellations/execute`, async (route) => {
    const body = route.request().postDataJSON();
    executions.push(body);
    expect(body).toMatchObject({
      intentId,
      idempotencyKey: expect.any(String),
    });
    if (dark || executions.length > 1) {
      cancelled = true;
      intent = { ...intent, status: 'executed' };
    }
    if (executions.length === 1) {
      await heldExecution;
      return route.abort().catch(() => {});
    }
    return route.fulfill({
      status: 201,
      json: { contractId: id, versionId, intentId, state: 'Cancelled', financiallyClosed: false },
    });
  });
  let mode: 'owned' | 'mixed' | 'service' | 'mismatch' | 'denied' | 'success' = 'owned';
  let verified = false;
  const writes: unknown[] = [];
  await page.route('**/api/auth/step-up', (route) => {
    expect(route.request().postDataJSON()).toEqual({ password: 'Test-password' });
    verified = true;
    return route.fulfill({ json: { verified: true } });
  });
  async function write(route: Route) {
    const body = route.request().postDataJSON();
    writes.push(body);
    if (!verified)
      return route.fulfill({
        status: 403,
        json: { error: { code: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code } },
      });
    if (mode === 'owned' || mode === 'mixed')
      return route.fulfill({
        status: 400,
        json: {
          error: {
            code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
            fields:
              mode === 'mixed'
                ? ['reason', 'expectedVersionId']
                : surface === 'decision'
                  ? ['refundAmount0']
                  : ['reason'],
          },
          message: 'private-cancellation-diagnostic',
        },
      });
    if (mode === 'service')
      return route.fulfill({ status: 503, json: { message: 'private-cancellation-diagnostic' } });
    if (mode === 'denied')
      return route.fulfill({
        status: 403,
        json: { error: { code: ErrorCodes.AUTHZ_FORBIDDEN.code } },
      });
    let receipt: Record<string, unknown>;
    if (surface === 'decision')
      receipt = {
        id: intentId,
        contractId: id,
        versionId,
        financialFingerprint: preview.fingerprint,
        reason: body.reason,
        refundDecision: body.refundDecision,
        status: 'ready',
        approvalRequestId: null,
        customerRequestId: null,
      };
    else if (surface === 'rejection')
      receipt = { ...pending, status: 'Rejected', resolutionReason: body.reason };
    else
      receipt = {
        ...pending,
        reason: body.reason,
        preferredDestination: body.preferredDestination,
      };
    if (mode === 'mismatch')
      return route.fulfill({ status: 201, json: { ...receipt, contractId: 'other' } });
    resolved = true;
    if (surface === 'decision') intent = receipt;
    else currentRequest = receipt;
    return route.fulfill({ status: 201, json: receipt });
  }
  await page.goto(staff ? '/admin/contracts' : '/contracts');
  await page
    .getByRole('link', {
      name: `${contractText(serviceType, locale)} · ${contractText('version', locale)} ${(1).toLocaleString(locale)}`,
      exact: true,
    })
    .click();
  const action =
    surface === 'decision'
      ? 'cancellationReview'
      : surface === 'rejection'
        ? 'cancellationRequestReject'
        : 'cancellationRequestSubmit';
  await page.getByRole('link', { name: contractText(action, locale), exact: true }).click();
  const path =
    surface === 'customer'
      ? `/contracts/${id}/cancel`
      : `/admin/contracts/${id}/${surface === 'rejection' ? 'decline-cancellation/' + requestId : 'cancel'}`;
  await expect(page).toHaveURL(path);
  return {
    writes,
    executions,
    releaseExecution,
    setReadFailure: (fail: boolean) => {
      readFails = fail;
    },
    setMode: (next: typeof mode) => {
      mode = next;
    },
  };
}
for (const surface of ['customer', 'rejection', 'decision'] as const)
  for (const locale of ['en', 'fa'] as const)
    for (const dark of [false, true]) {
      test(`cancellation ${surface} corrects owned fields and retains exact drafts (${locale}, ${dark ? 'dark' : 'light'})`, async ({
        page,
      }, testInfo) => {
        const w = (key: string) => contractText(key, locale);
        const copy = cancellationEditorMessages[locale];
        const readError = surface === 'decision' ? copy.refundReadError : copy.requestReadError;
        const f = await fixture(page, locale, dark, surface);
        await expect(page.locator('html')).toHaveClass(dark ? /dark/ : /^(?!.*\bdark\b)/);
        const region = page.getByRole('region', {
          name: w(surface === 'decision' ? 'cancellationTitle' : 'cancellationRequestTitle'),
          exact: true,
          includeHidden: true,
        });
        const form = region.locator('form');
        const reason =
          surface === 'decision'
            ? page.locator('#cancellation-reason')
            : page.locator(`#request-reason-${id}`);
        const submitLabel = w(
          surface === 'decision'
            ? 'cancellationSave'
            : surface === 'rejection'
              ? 'cancellationRequestReject'
              : 'cancellationRequestSubmit'
        );
        const submit = () =>
          form.getByRole('button', { name: submitLabel, exact: true, includeHidden: true }).click();
        await submit();
        await expect(reason).toBeFocused();
        await expect(reason).toHaveAttribute('aria-invalid', 'true');
        const feedback = await reason.getAttribute('aria-describedby');
        expect(feedback).toBeTruthy();
        await expect(page.locator(`[id="${feedback}"]`)).toContainText(
          w('cancellationReasonInvalid')
        );
        expect(f.writes).toHaveLength(0);
        const longReason = `${'x'.repeat(998)} case reference`;
        await page.keyboard.insertText(longReason);
        await expect(reason).toHaveValue(longReason);
        await expect(reason).toHaveAccessibleDescription(copy.reasonTooLong);
        await submit();
        await expect(reason).toBeFocused();
        await expect(reason).toHaveValue(longReason);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(f.writes).toHaveLength(0);
        await reason.fill('  Raw reason  ');
        await expect(reason).toHaveAccessibleDescription(
          cancellationEditorMessages[locale][
            surface === 'decision'
              ? 'decisionExample'
              : surface === 'rejection'
                ? 'declineExample'
                : 'requestExample'
          ]
        );
        const amount = page.locator(`#return-${invoiceId}`);
        const groupedRefund = (4005).toLocaleString(locale);
        if (surface === 'customer') {
          const preference = form.getByRole('group', { name: w('cancellationRequestPreference') });
          await expect(preference).toHaveAccessibleDescription(copy.refundPreferenceHelp);
          const wallet = preference.getByRole('radio', { name: w('cancellation.wallet') });
          await expect(wallet).toBeChecked();
          await wallet.press('ArrowDown');
          await expect(
            preference.getByRole('radio', { name: w('cancellation.external_bank') })
          ).toBeChecked();
        }
        if (surface === 'decision') {
          const custom = form.getByRole('checkbox', { name: w('cancellationCustom'), exact: true });
          const destination = page.locator(`#destination-${invoiceId}`);
          await expect(amount).toHaveCount(0);
          await expect(destination).toHaveCount(0);
          if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
            const label = form.locator('label').filter({ hasText: w('cancellationCustom') });
            const bounds = await label.boundingBox();
            expect(bounds?.width).toBeGreaterThanOrEqual(44);
            expect(bounds?.height).toBeGreaterThanOrEqual(44);
            await label.tap({ position: { x: bounds!.width / 2, y: bounds!.height / 2 } });
            await expect(custom).toBeChecked();
          } else {
            await custom.check();
          }
          await expect(amount).toHaveAttribute('aria-required', 'true');
          await expect(destination).toHaveAttribute('aria-required', 'true');
          const firstAmount = page.locator(`#return-${firstInvoice}`);
          const plan = form.getByTestId('cancellation-planned-refund');
          const fullAmount = form.getByRole('button', {
            name: `${copy.useFullAmount} · ${w('cancellationInvoice')} ${(2).toLocaleString(locale)}`,
            exact: true,
          });
          await firstAmount.fill((0).toLocaleString(locale));
          await amount.fill(9007199254740994n.toLocaleString(locale));
          await submit();
          await expect(amount).toBeFocused();
          await expect(plan).toContainText(copy.invalidPlan);
          expect(f.writes).toHaveLength(0);
          await fullAmount.press('Enter');
          await expect(amount).toBeFocused();
          await expect(amount).toHaveValue('9007199254740993');
          await expect(plan).toContainText(9007199254740993n.toLocaleString(locale));
          expect(f.writes).toHaveLength(0);
          await amount.fill(groupedRefund);
          await page.locator(`#destination-${invoiceId}`).selectOption('external_bank');
          await firstAmount.fill('100');
          await expect(plan).toContainText((4105).toLocaleString(locale));
          await expect(plan).toContainText(w('cancellation.wallet'));
          await expect(plan).toContainText(w('cancellation.external_bank'));
          await firstAmount.fill('0');
          await expect(plan).toContainText(groupedRefund);
        }
        const refresh = region.getByRole('button', {
          name: w(surface === 'decision' ? 'cancellationRefresh' : 'refresh'),
          exact: true,
        });
        f.setReadFailure(true);
        await refresh.click();
        const recovery = region.getByRole('alert').filter({ hasText: readError });
        const retry = recovery.getByRole('button', { name: copy.retryRead, exact: true });
        await expect(retry).toBeVisible();
        await expect(refresh).toHaveCount(0);
        expect(f.writes).toHaveLength(0);
        f.setReadFailure(false);
        await retry.click();
        await expect(reason).toBeFocused();
        await expect(refresh).toBeEnabled();
        await expect(reason).toHaveValue('  Raw reason  ');
        if (surface === 'decision') {
          await expect(amount).toHaveValue(groupedRefund);
          await expect(page.locator(`#destination-${invoiceId}`)).toHaveValue('external_bank');
        }
        const draftUrl = page.url();
        const back = page.getByRole('link', { name: w('backToContract'), exact: true });
        await back.click();
        const exit = page.getByRole('dialog', {
          name: formNavigationText('leaveDraftTitle', locale),
          exact: true,
        });
        const keep = exit.getByRole('button', { name: formNavigationText('keepEditing', locale) });
        await expect(keep).toBeFocused();
        await keep.click();
        await expect(page).toHaveURL(draftUrl);
        await expect(reason).toHaveValue('  Raw reason  ');
        if (surface === 'decision') {
          await expect(amount).toHaveValue(groupedRefund);
          await expect(page.locator(`#destination-${invoiceId}`)).toHaveValue('external_bank');
        }
        if (surface === 'customer') {
          await expect(
            form.getByRole('radio', { name: w('cancellation.external_bank') })
          ).toBeChecked();
        }
        expect(f.writes).toHaveLength(0);
        await submit();
        const dialog = page.getByRole('dialog').last();
        if (surface !== 'decision')
          await expect(dialog.getByText('Raw reason', { exact: true })).toBeVisible();
        if (surface === 'customer')
          await expect(
            dialog.getByText(w('cancellation.external_bank'), { exact: true })
          ).toBeVisible();
        const confirm = () =>
          dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        const confirmNew = async (
          kind: 'financial' | 'destructive' | 'both' = surface === 'decision'
            ? 'financial'
            : 'destructive'
        ) => {
          await approveRiskConfirmation(page, locale, kind);
          await confirm();
        };
        await expect(reason).toBeDisabled();
        await confirmNew();
        await dialog.locator('input[type=password]').fill('Test-password');
        await confirm();
        await expect(dialog).toHaveCount(0);
        const owned = surface === 'decision' ? amount : reason;
        await expect(owned).toBeFocused();
        await expect(owned).toHaveAttribute('aria-invalid', 'true');
        await expect(reason).toHaveValue('  Raw reason  ');
        expect(f.writes).toHaveLength(2);
        expect(f.writes[0]).toEqual(f.writes[1]);
        if (surface === 'decision') {
          expect(f.writes[0]).toMatchObject({
            expectedVersionId: versionId,
            expectedFingerprint: 'a'.repeat(64),
            reason: 'Raw reason',
            refundDecision: {
              mode: 'custom',
              refunds: [{ invoiceId, amount: '4005', destination: 'external_bank' }],
            },
          });
          await amount.fill(groupedRefund);
        } else await reason.fill('  Raw reason  ');
        f.setMode('mixed');
        await submit();
        await confirmNew();
        await expect(dialog.getByRole('alert')).toBeVisible();
        await expect(reason).toHaveValue('  Raw reason  ');
        f.setMode('service');
        await confirm();
        await expect(dialog).toHaveCount(0);
        const unconfirmed = region.getByText(confirmationText('unconfirmed', locale), {
          exact: true,
        });
        const check = region.getByRole('button', {
          name: confirmationText('checkStatus', locale),
          exact: true,
        });
        await expect(unconfirmed).toBeVisible();
        await expect(
          page
            .locator('[data-sonner-toast]')
            .filter({ hasText: confirmationText('unconfirmed', locale) })
        ).toHaveCount(0);
        await expect(reason).toBeDisabled();
        f.setReadFailure(true);
        await check.click();
        await expect(recovery).toContainText(confirmationText('unconfirmed', locale));
        await expect(
          recovery.getByRole('button', {
            name: confirmationText('checkStatus', locale),
            exact: true,
          })
        ).toBeFocused();
        expect(f.writes).toHaveLength(4);
        f.setReadFailure(false);
        await check.click();
        await expect(reason).toHaveValue('  Raw reason  ');
        await expect(reason).toBeEnabled();
        f.setMode('mismatch');
        await submit();
        await confirmNew();
        await expect(dialog).toHaveCount(0);
        await expect(unconfirmed).toBeVisible();
        expect(f.writes[2]).toEqual(f.writes[3]);
        expect(f.writes[3]).toEqual(f.writes[4]);
        await expect(page.locator('body')).not.toContainText('private-cancellation-diagnostic');
        await check.click();
        await expect(reason).toHaveValue('  Raw reason  ');
        await expect(reason).toBeEnabled();
        expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
        expect(await page.locator('html').getAttribute('dir')).toBe(
          locale === 'fa' ? 'rtl' : 'ltr'
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true);
        if (
          surface === 'decision' &&
          locale === 'fa' &&
          dark &&
          testInfo.project.name === 'mobile-safari'
        )
          await page.screenshot({
            path: testInfo.outputPath('cancellation-fa-dark-mobile.png'),
            fullPage: true,
          });
        f.setMode('denied');
        await submit();
        await confirmNew();
        await expect(dialog).toHaveCount(0);
        await expect(reason).toHaveCount(0);
        await region
          .getByRole('button', {
            name: w(surface === 'decision' ? 'cancellationRefresh' : 'refresh'),
            exact: true,
          })
          .click();
        await expect(reason).toHaveValue('');
        await reason.fill('  Raw reason  ');
        if (surface === 'decision') {
          await form.getByRole('checkbox', { name: w('cancellationCustom'), exact: true }).check();
          await page.locator(`#return-${firstInvoice}`).fill('0');
          await amount.fill(groupedRefund);
          await page.locator(`#destination-${invoiceId}`).selectOption('external_bank');
        }
        f.setMode('success');
        await submit();
        await confirmNew();
        await expect(dialog).toHaveCount(0);
        if (surface === 'decision') {
          const execute = region.getByRole('button', {
            name: w('cancellationConfirm'),
            exact: true,
          });
          await execute.click();
          await page.clock.install();
          await confirmNew('both');
          try {
            await expect.poll(() => f.executions.length).toBe(1);
            await page.clock.runFor(15_100);
            await expect(dialog).toHaveCount(0);
            await expect(unconfirmed).toBeVisible();
            await expect(execute).toBeDisabled();
          } finally {
            f.releaseExecution();
          }
          await check.click();
          if (!dark) {
            await execute.click();
            await confirmNew('both');
            await expect(dialog).toHaveCount(0);
            expect(f.executions).toHaveLength(2);
            expect(f.executions[1]).toEqual(f.executions[0]);
          }
          await expect(
            region.getByText(w('cancellationServiceEnded'), { exact: true })
          ).toBeVisible();
          expect(f.executions).toHaveLength(dark ? 1 : 2);
        } else {
          await expect(
            region.getByText(
              w(`cancellationRequest.${surface === 'customer' ? 'Pending' : 'Rejected'}`),
              { exact: true }
            )
          ).toBeVisible();
        }
      });
    }

for (const locale of ['en', 'fa'] as const)
  test(`cancellation blocks submission when validation cannot load (${locale})`, async ({
    page,
  }) => {
    const f = await fixture(page, locale, false, 'customer');
    const manifest = await productionManifest();
    await page.route(`**/${manifest['src/lib/cancellation-form-schemas.ts'].file}`, (route) =>
      route.abort()
    );
    const reason = page.locator(`#request-reason-${id}`);
    await reason.fill('  Keep this draft  ');
    const region = page.getByRole('region', {
      name: contractText('cancellationRequestTitle', locale),
      exact: true,
    });
    await region
      .getByRole('button', { name: contractText('cancellationRequestSubmit', locale), exact: true })
      .click();
    await expect(region.getByRole('alert')).toContainText(
      contractText('cancellationValidationUnavailable', locale)
    );
    await expect(reason).toHaveValue('  Keep this draft  ');
    expect(f.writes).toHaveLength(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

test('a customer request targets the effective contract version while an amendment is displayed', async ({
  page,
}) => {
  const locale = 'en';
  const f = await fixture(page, locale, false, 'customer');
  await page.route(`**/api/contracts/${id}`, (route) =>
    route.fulfill({
      json: {
        id,
        profileId,
        serviceType: 'electricity',
        state: 'Active',
        currentVersionId: versionId,
        version: {
          id: '99999999-9999-4999-8999-999999999999',
          versionNumber: 2,
          content: { text: 'Proposed amendment' },
          changeDescription: 'Proposed amendment',
          createdAt: '2026-09-21T00:00:00Z',
          acceptedAt: null,
        },
      },
    })
  );
  await page.reload();
  await page.locator(`#request-reason-${id}`).fill('Please end the current service.');
  await page
    .getByRole('button', { name: contractText('cancellationRequestSubmit', locale), exact: true })
    .click();
  await approveRiskConfirmation(page, locale, 'destructive');
  await page
    .getByRole('dialog')
    .getByRole('button', {
      name: t('team.confirm', locale),
      exact: true,
    })
    .click();
  await expect.poll(() => f.writes[0]).toMatchObject({ expectedVersionId: versionId });
});
