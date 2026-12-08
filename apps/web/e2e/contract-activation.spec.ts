import { test, expect } from './coverage-fixture';
import { checkChoiceTarget } from './route-presentation';
import { en, fa } from '../../../packages/i18n/src/contracts';
import { t } from '../../../packages/i18n/src/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
for (const locale of ['en', 'fa'] as const) {
  test(
    locale + ': staff configures optional prerequisites through password verification',
    async ({ page }) => {
      const words = locale === 'fa' ? fa : en;
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: {
            userId: 'contract-test-user',
            isStaff: true,
            operatingContext: 'staff',
            canSwitchContext: true,
            requiresTosAcceptance: false,
          },
        })
      );
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      await page.route('**/api/admin/contracts?*', (route) =>
        route.fulfill({ json: { contracts: [], nextBefore: null } })
      );
      const rules = [
        {
          serviceType: 'electricity',
          signatureRequired: false,
          paymentRequired: true,
          serviceStartRequired: false,
          revision: 2,
          updatedAt: '2026-09-21T00:00:00Z',
        },
        {
          serviceType: 'savings',
          signatureRequired: false,
          paymentRequired: false,
          serviceStartRequired: false,
          revision: 1,
          updatedAt: '2026-09-21T00:00:00Z',
        },
        {
          serviceType: 'solar',
          signatureRequired: true,
          paymentRequired: false,
          serviceStartRequired: false,
          revision: 3,
          updatedAt: '2026-09-21T00:00:00Z',
        },
      ];
      let readFailure = false,
        reads = 0;
      await page.route('**/api/admin/contract-activation-rules', (route) => {
        reads++;
        return route.fulfill(
          readFailure ? { status: 503, json: {} } : { json: { rules, canEdit: true } }
        );
      });
      let verified = false;
      let uncertain: 'unchanged' | 'applied' | null = null;
      const attempts: unknown[] = [];
      await page.route('**/api/admin/contract-activation-rules/electricity', (route) => {
        expect(route.request().method()).toBe('PUT');
        const body = route.request().postDataJSON();
        attempts.push(body);
        if (!verified)
          return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
        if (uncertain === 'unchanged') return route.fulfill({ status: 503, json: {} });
        rules[0] = {
          ...rules[0]!,
          signatureRequired: body.signatureRequired,
          serviceStartRequired: body.serviceStartRequired,
          revision: rules[0]!.revision + 1,
        };
        return route.fulfill({ json: uncertain === 'applied' ? {} : rules[0] });
      });
      await page.route('**/api/auth/step-up', (route) => {
        expect(route.request().postDataJSON()).toEqual({ password: 'Test-password' });
        verified = true;
        return route.fulfill({ json: { verified: true } });
      });
      const base = '/admin/contracts/activation-rules';
      const back = tContractAuthoring('backToActivationRules', locale);
      const review = tContractAuthoring('reviewActivationRules', locale);
      const edit = (name: string) =>
        tContractAuthoring('editActivationRules', locale).replace('{service}', name);
      await page.goto('/admin/contracts?state=Active');
      const overview = page.getByRole('link', { name: words.activationRules, exact: true });
      await expect(overview).toBeVisible();
      expect(reads).toBe(0);
      await overview.click();
      await expect(page).toHaveURL(base + '?state=Active');
      const main = page.getByRole('main');
      await expect(main.getByRole('checkbox')).toHaveCount(0);
      await expect(main.getByRole('article')).toHaveCount(3);
      await expect(
        main
          .getByRole('article')
          .filter({ has: page.getByRole('heading', { name: words.savings, exact: true }) })
      ).toContainText(tContractAuthoring('noAdditionalActivationRules', locale));
      await main.getByRole('link', { name: edit(words.savings), exact: true }).click();
      await expect(page).toHaveURL(base + '/savings/edit?state=Active');
      const savingRules = main.getByRole('group', { name: words.savings, exact: true });
      const savingStart = savingRules.getByRole('checkbox', {
        name: words['rule.serviceStartRequired'],
        exact: true,
      });
      await savingStart.check();
      await savingRules.getByRole('link', { name: confirmationText('cancel', locale) }).click();
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(savingStart).toBeChecked();
      await page.evaluate(() => history.back());
      await leave.getByRole('button', { name: formNavigationText('discardDraft', locale) }).click();
      await expect(page).toHaveURL(base + '?state=Active');
      expect(attempts).toHaveLength(0);
      await main.getByRole('link', { name: edit(words.solar), exact: true }).click();
      await expect(page).toHaveURL(base + '/solar/edit?state=Active');
      await expect(
        page
          .getByRole('group', { name: words.solar, exact: true })
          .getByRole('checkbox', { name: words['rule.signatureRequired'], exact: false })
      ).toBeDisabled();
      await main.getByRole('link', { name: back, exact: true }).click();
      await main.getByRole('link', { name: edit(words.electricity), exact: true }).click();
      await expect(page).toHaveURL(base + '/electricity/edit?state=Active');
      await page.reload();
      await expect(main.getByRole('heading', { name: edit(words.electricity) })).toBeFocused();
      const group = main.getByRole('group', { name: words.electricity, exact: true });
      await expect(main.getByRole('checkbox')).toHaveCount(3);
      await expect(
        group.getByRole('checkbox', { name: words['rule.paymentRequired'], exact: false })
      ).toBeDisabled();
      await expect(group.getByRole('button', { name: review })).toBeDisabled();
      await checkChoiceTarget(
        group.getByRole('checkbox', { name: words['rule.signatureRequired'], exact: true })
      );
      await group.getByRole('button', { name: review }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: words.saveActivationRules })).toBeFocused();
      const comparison = dialog.getByRole('region', {
        name: tContractAuthoring('rulesChanged', locale),
      });
      await expect(comparison).toContainText(tContractAuthoring('contextSaved', locale));
      await expect(comparison).toContainText(tContractAuthoring('contextProposed', locale));
      await expect(comparison).toContainText(tContractAuthoring('ruleOptional', locale));
      await expect(comparison).toContainText(tContractAuthoring('ruleRequired', locale));
      await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
      await dialog.locator('input[type=password]').fill('Test-password');
      await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
      await expect(dialog).toHaveCount(0);
      expect(attempts).toHaveLength(2);
      expect(attempts[0]).toEqual(attempts[1]);
      expect(attempts[0]).toMatchObject({
        expectedRevision: 2,
        signatureRequired: true,
        paymentRequired: true,
        serviceStartRequired: false,
        idempotencyKey: expect.any(String),
      });
      await expect(
        group.getByRole('checkbox', { name: words['rule.signatureRequired'], exact: true })
      ).toBeChecked();
      await expect(group.getByRole('button', { name: review })).toBeDisabled();
      const serviceStart = group.getByRole('checkbox', {
        name: words['rule.serviceStartRequired'],
        exact: true,
      });
      const save = group.getByRole('button', { name: review });
      const confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
      const refresh = dialog.getByRole('button', { name: words.refresh, exact: true });
      await serviceStart.check();
      uncertain = 'unchanged';
      await save.click();
      await confirm.click();
      await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
      await expect(confirm).toBeDisabled();
      readFailure = true;
      await refresh.click();
      await expect(dialog.getByText(words.error, { exact: true })).toBeVisible();
      await expect(confirm).toBeDisabled();
      expect(attempts).toHaveLength(3);
      readFailure = false;
      await refresh.click();
      await expect(dialog).toHaveCount(0);
      await expect(serviceStart).toBeChecked();
      expect(attempts).toHaveLength(3);
      uncertain = 'applied';
      await save.click();
      await confirm.click();
      await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
      expect(attempts).toHaveLength(4);
      expect(attempts[3]).toEqual(attempts[2]);
      await refresh.click();
      await expect(dialog).toHaveCount(0);
      await expect(serviceStart).toBeChecked();
      await expect(save).toBeDisabled();
      expect(attempts).toHaveLength(4);
      await main.getByRole('link', { name: back, exact: true }).click();
      await main.getByRole('link', { name: words.backToContracts, exact: true }).click();
      await expect(page).toHaveURL('/admin/contracts?state=Active');
    }
  );
  test(
    locale + ': customer sees missing payment separately from accepted contract',
    async ({ page }) => {
      const words = locale === 'fa' ? fa : en;
      await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
      await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
      await page.route('**/api/auth/user', (route) =>
        route.fulfill({
          json: {
            userId: 'contract-test-user',
            isStaff: false,
            operatingContext: 'customer',
            canSwitchContext: false,
            requiresTosAcceptance: false,
          },
        })
      );
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Asia/Tehran' } })
      );
      const id = '11111111-1111-4111-8111-111111111111',
        version = '22222222-2222-4222-8222-222222222222',
        orderId = '44444444-4444-4444-8444-444444444444',
        invoiceId = '55555555-5555-4555-8555-555555555555';
      await page.route('**/api/contracts?*', (route) =>
        route.fulfill({
          json: {
            contracts: [
              {
                id,
                serviceType: 'electricity',
                state: dto.state,
                versionId: version,
                versionNumber: 1,
              },
            ],
            nextBefore: null,
          },
        })
      );
      const dto = {
        id,
        orderId,
        profileId: '33333333-3333-4333-8333-333333333333',
        serviceType: 'electricity',
        state: 'Accepted',
        canAccept: false,
        version: {
          id: version,
          versionNumber: 1,
          content: { text: 'Accepted terms' },
          changeDescription: '',
          createdAt: '2026-09-21T00:00:00Z',
          publishedAt: '2026-09-21T00:00:00Z',
          acceptedAt: '2026-09-21T01:00:00Z',
        },
      };
      await page.route(`**/api/contracts/${id}`, (route) => route.fulfill({ json: dto }));
      await page.route(`**/api/contracts/${id}/versions`, (route) =>
        route.fulfill({ json: { versions: [dto.version], nextBefore: null } })
      );
      await page.route('**/api/documents?*', (route) =>
        route.fulfill({ json: { documents: [], nextBefore: null } })
      );
      await page.route(`**/api/contracts/${id}/signature?*`, (route) =>
        route.fulfill({
          json: {
            contractId: id,
            versionId: version,
            state: dto.state,
            isCurrent: true,
            isAmendment: false,
            request: null,
            signature: null,
            canRequest: false,
            canRecord: false,
          },
        })
      );
      let paid = false;
      await page.route(`**/api/contracts/${id}/activation?*`, (route) => {
        expect(new URL(route.request().url()).searchParams.get('versionId')).toBe(version);
        return route.fulfill({
          json: {
            contractId: id,
            versionId: version,
            state: dto.state,
            isCurrent: true,
            ready: paid && dto.state === 'Accepted',
            ruleRevision: 1,
            initialInvoiceId: invoiceId,
            serviceStartsAt: null,
            serviceEndsAt: '2026-09-21T00:00:00Z',
            evaluatedAt: '2026-09-21T12:00:00Z',
            checks: [
              { key: 'staffApproval', required: true, status: 'met' },
              { key: 'customerAcceptance', required: true, status: 'met' },
              { key: 'signature', required: false, status: 'not_required' },
              { key: 'initialPayment', required: true, status: paid ? 'met' : 'unmet' },
              { key: 'serviceStart', required: false, status: 'not_required' },
            ],
          },
        });
      });
      await page.goto('/contracts');
      await page
        .getByRole('link', {
          name: `${words.electricity} \u00b7 ${words.version} ${(1).toLocaleString(locale)}`,
          exact: true,
        })
        .click();
      await expect(page.getByRole('link', { name: words.openLinkedOrder })).toHaveAttribute(
        'href',
        `/electricity/orders/${orderId}`
      );
      const panel = page.getByRole('region', { name: words.activationTitle, exact: true });
      await expect(panel.getByRole('listitem')).toHaveCount(5);
      const invoiceLink = panel.getByRole('link', { name: words.openInitialInvoice });
      await expect(invoiceLink).toHaveAttribute('href', `/invoices/${invoiceId}`);
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
        const { width, height } = (await invoiceLink.boundingBox())!;
        expect(width).toBeGreaterThanOrEqual(44);
        expect(height).toBeGreaterThanOrEqual(44);
      }
      await expect(panel.getByText(words['prerequisite.unmet'], { exact: true })).toBeVisible();
      await expect(panel.getByText(words.activationNotice)).toBeVisible();
      paid = true;
      await panel.getByRole('button', { name: words.refresh, exact: true }).click();
      await expect(panel.getByText(words.prerequisitesReady, { exact: true })).toBeVisible();
      dto.state = 'Active';
      await page.getByRole('button', { name: words.refresh, exact: true }).first().click();
      await expect(panel.getByText(words.prerequisitesReady, { exact: true })).toHaveCount(0);
      await expect(
        page
          .getByRole('region', { name: words.terms, exact: true })
          .getByText(words.Active, { exact: true })
          .first()
      ).toBeVisible();
      await expect(panel.getByText(words.serviceEndsAt, { exact: false })).toBeVisible();
      dto.state = 'Completed';
      await page.getByRole('button', { name: words.refresh, exact: true }).first().click();
      await expect(panel.getByText(words.serviceCompleted, { exact: true })).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: words.terms, exact: true })
          .getByText(words.Completed, { exact: true })
          .first()
      ).toBeVisible();
    }
  );
}
