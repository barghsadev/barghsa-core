import { electricityDraftDecisionText } from '@barghsa/i18n/electricity-draft-decision';
import { test, expect } from './coverage-fixture';
import { approveRiskConfirmation } from './confirmation-fixture';
import AxeBuilder from '@axe-core/playwright';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { t } from '@barghsa/i18n/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { productionManifest } from './production-manifest';
const orderId = '84000000-0000-4000-8000-000000000001',
  profileId = '85000000-0000-4000-8000-000000000001';
for (const locale of ['en', 'fa'] as const)
  for (const funded of [false, true])
    test(`raw draft keyboard confirmation, privacy and mobile layout (${locale}, funded=${funded})`, async ({
      page,
    }) => {
      const copy = (key: string) => t('electricity.rawDraft.' + key, locale);
      await setupCatalogueForms(page, locale, false);
      const writes: unknown[] = [];
      const draftEntry = 'src/components/ElectricityRawDraftQueue.tsx';
      const manifest = await productionManifest().catch(() => null);
      const draftAsset = manifest?.[draftEntry]?.file;
      let draftLoads = 0;
      let draftReads = 0;
      let previews = 0;
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname;
        if (path === `/${draftAsset}` || path === `/${draftEntry}`) draftLoads++;
      });
      await page.route('**/api/staff/electricity/orders**', (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/drafts')) {
          draftReads++;
          return route.fulfill({
            json: {
              drafts: [
                {
                  orderId,
                  profileId,
                  mode: 'simple',
                  createdAt: '2026-10-06T12:00:00Z',
                  updatedAt: '2026-10-06T12:00:00Z',
                  private: 'PRIVATE progress',
                },
              ],
              nextAfter: null,
            },
          });
        }
        if (path.endsWith('/draft-terminal/review')) {
          previews++;
          const command = route.request().postDataJSON();
          return route.fulfill({
            json: {
              hash: 'a'.repeat(64),
              scope: {
                action: 'electricity.draft-terminal.reject',
                resourceId: orderId,
                profileId,
              },
              data: {
                ...command,
                fromState: 'draft',
                toState: 'rejected',
                mode: 'simple',
                stateFingerprint: 'b'.repeat(64),
                createsContract: false,
                createsInvoice: false,
                collectsPayment: false,
                refundAmount: funded ? '100' : '0',
                ...(funded
                  ? {
                      paidOrder: true,
                      invoices: [
                        { id: '96000000-0000-4000-8000-000000000001', refundableAmount: '100' },
                      ],
                      existingReturns: [
                        {
                          refundId: '97000000-0000-4000-8000-000000000001',
                          invoiceId: '96000000-0000-4000-8000-000000000001',
                          amount: '100',
                          refundState: 'Failed',
                          job: { exhausted: true },
                        },
                      ],
                    }
                  : {}),
                changesSavedWizardProgress: false,
                gift: {
                  giftCodeId: '86000000-0000-4000-8000-000000000001',
                  redemptionId: '87000000-0000-4000-8000-000000000001',
                  status: 'consumed',
                  restoreOnCancel: true,
                  ...(funded ? { restoreAfterPayment: true } : {}),
                  outcome: 'release',
                },
              },
            },
          });
        }
        if (path.endsWith('/draft-terminal')) {
          writes.push(route.request().postDataJSON());
          if (funded && writes.length === 1) return route.fulfill({ status: 503, json: {} });
          return route.fulfill({
            json: {
              orderId,
              status: 'rejected',
              refundId: funded ? '97000000-0000-4000-8000-000000000001' : null,
              ...(funded
                ? {
                    financiallyClosed: false,
                    refunds: [
                      {
                        id: '97000000-0000-4000-8000-000000000001',
                        invoiceId: '96000000-0000-4000-8000-000000000001',
                        amount: '100',
                      },
                    ],
                  }
                : {}),
            },
          });
        }
        return route.fulfill({ json: { orders: [], nextAfter: null } });
      });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/admin/electricity-orders');
      const summary = page.locator('summary').filter({ hasText: copy('title') });
      await expect(summary).toBeVisible();
      expect(draftLoads).toBe(0);
      expect(draftReads).toBe(0);
      await summary.focus();
      await summary.press('Enter');
      const details = page.locator('details').filter({ has: summary });
      await expect(details).toHaveAttribute('open', '');
      await expect(details).not.toContainText('PRIVATE');
      await expect(details).toHaveAttribute('dir', locale === 'fa' ? 'rtl' : 'ltr');
      const reject = details.getByRole('button', { name: copy('reject'), exact: true });
      await expect(reject).toBeVisible();
      expect(draftLoads).toBe(1);
      expect(draftReads).toBe(1);
      await reject.click();
      await expect(details.getByRole('heading', { name: copy('reject'), level: 2 })).toBeVisible();
      const reason = details.getByLabel(copy('reason'), { exact: true });
      const help = electricityDraftDecisionText('reasonHelp', locale);
      const rejectHelp = `${help} ${electricityDraftDecisionText('rejectReasonExample', locale)}`;
      await expect(reason).toHaveAttribute('aria-required', 'true');
      await expect(reason).toHaveAccessibleDescription(rejectHelp);
      await expect(reason).toBeFocused();
      await reason.fill('   ');
      const review = details.getByRole('button', { name: copy('review'), exact: true });
      await review.click();
      await expect(reason).toBeFocused();
      await expect(reason).toHaveAccessibleDescription(`${copy('reasonInvalid')} ${rejectHelp}`);
      const longReason = `${'x'.repeat(998)} audit reference`;
      await reason.fill('');
      await page.keyboard.insertText(longReason);
      await expect(reason).toHaveValue(longReason);
      await expect(reason).toHaveAccessibleDescription(
        `${electricityDraftDecisionText('reasonTooLong', locale)} ${rejectHelp}`
      );
      await review.click();
      await expect(reason).toBeFocused();
      await expect(reason).toHaveValue(longReason);
      expect(previews).toBe(0);
      expect(writes).toEqual([]);
      await reason.fill('Discard this local draft text');
      await details
        .getByRole('button', {
          name: electricityDraftDecisionText('dismissDecision', locale),
          exact: true,
        })
        .click();
      await expect(reason).toHaveCount(0);
      await expect(reject).toBeFocused();
      await details.getByRole('button', { name: copy('cancel'), exact: true }).click();
      await expect(reason).toHaveAccessibleDescription(
        `${help} ${electricityDraftDecisionText('cancelReasonExample', locale)}`
      );
      await reject.click();
      await expect(reason).toHaveValue('');
      await reason.fill('Keyboard reviewed reason');
      await expect(reason).toHaveAccessibleDescription(rejectHelp);
      await reason.press('Tab');
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(orderId);
      await expect(dialog).toContainText(profileId);
      await expect(dialog).toContainText('Keyboard reviewed reason');
      await expect(dialog).toContainText(copy('gift.release'));
      await expect(dialog).toContainText('86000000-0000-4000-8000-000000000001');
      if (funded) {
        await expect(
          dialog.getByRole('region', {
            name: electricityDraftDecisionText('financialReview', locale),
          })
        ).toContainText(copy('walletReturn'));
        await expect(dialog).toContainText(copy('manualRetryRequired'));
        await expect(dialog).toContainText('97000000-0000-4000-8000-000000000001');
      } else
        await expect(dialog).toContainText(electricityDraftDecisionText('noWalletReturn', locale));
      expect(writes).toHaveLength(0);
      expect(
        (
          await new AxeBuilder({ page })
            .include('[role=dialog]')
            .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
            .analyze()
        ).violations
      ).toEqual([]);
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect(reason).toHaveValue('Keyboard reviewed reason');
      await expect(dialog).toContainText('Keyboard reviewed reason');
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(details.getByRole('table')).toHaveCount(0);
      const overflow = await page.evaluate(() => ({
        width: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        overflowing: [...document.querySelectorAll('*')]
          .map((el) => ({
            tag: el.tagName,
            text: el.textContent?.slice(0, 80),
            className: el.className,
            left: el.getBoundingClientRect().left,
            right: el.getBoundingClientRect().right,
          }))
          .filter((el) => el.left < 0 || el.right > innerWidth),
      }));
      expect(overflow.scrollWidth <= overflow.width, JSON.stringify(overflow)).toBe(true);
      await approveRiskConfirmation(page, locale, 'both');
      const confirm = dialog.getByRole('button', { name: t('team.confirm', locale), exact: true });
      await confirm.click();
      if (funded) {
        await expect(dialog.getByRole('alert')).toHaveText(confirmationText('unconfirmed', locale));
        await expect(confirm).toBeDisabled();
        expect(writes).toHaveLength(1);
        if (locale === 'fa' && test.info().project.name === 'mobile-safari')
          await page.screenshot({ path: test.info().outputPath('raw-draft-review-fa-mobile.png') });
        await dialog.getByRole('button', { name: copy('retry'), exact: true }).click();
        await expect(dialog.getByRole('alert')).toHaveCount(0);
        await expect(dialog).toContainText('97000000-0000-4000-8000-000000000001');
        await expect(confirm).toBeDisabled();
        expect(writes).toHaveLength(1);
        await approveRiskConfirmation(page, locale, 'both');
        await confirm.click();
      }
      await expect(dialog).toHaveCount(0);
      expect(writes).toHaveLength(funded ? 2 : 1);
      if (funded) expect(writes[1]).toEqual(writes[0]);
      expect(writes[0]).toMatchObject({
        action: 'reject',
        reason: 'Keyboard reviewed reason',
        expectedReviewHash: 'a'.repeat(64),
      });
    });
