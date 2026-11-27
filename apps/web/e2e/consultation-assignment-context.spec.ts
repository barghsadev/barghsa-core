import { productionManifest } from './production-manifest';
import { t } from '@barghsa/i18n/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { tStaffConsultation } from '@barghsa/i18n/consultation-staff';
import {
  consultationContextRows,
  consultationContextDetail,
  consultationContextTones,
  privateConsultationOwnerId,
} from '../src/test/consultation-assignment-fixtures';

test.use({ viewport: { width: 390, height: 844 } });
for (const locale of ['en', 'fa'] as const)
  for (const theme of ['light', 'dark'] as const)
    test(`consultation assignment context and history (${locale}, ${theme})`, async ({
      page,
    }, info) => {
      await setupCatalogueForms(page, locale, theme === 'dark');
      await page.route('**/api/user/settings/timezone', (route) =>
        route.fulfill({ json: { timezone: 'Pacific/Kiritimati' } })
      );
      const copy = (key: string) => tStaffConsultation(key, locale);
      const requests = consultationContextRows();
      const selectedId = requests[0]!.id;
      let verified = false,
        denied = false,
        selectedDetailReceipts = 0;
      let detailReceiptsAtAssignment: number | null = null;
      let recovery: 'wrong-profile' | 'wrong-team' | 'exact' = 'exact';
      const writes: unknown[] = [];
      await page.route('**/api/admin/consultations/teams', (route) =>
        route.fulfill({ json: { teams: [{ name: 'Operations Team' }] } })
      );
      await page.route('**/api/admin/consultations/requests?*', (route) =>
        route.fulfill({ status: denied ? 403 : 200, json: { requests, nextAfter: null } })
      );
      await page.route('**/api/admin/consultations/requests/*', async (route) => {
        const request = requests.find((item) =>
          new URL(route.request().url()).pathname.endsWith(`/requests/${item.id}`)
        );
        const body = request && consultationContextDetail(request);
        if (request?.id === selectedId && body && detailReceiptsAtAssignment !== null) {
          if (recovery === 'wrong-profile') body.request.profile_id = requests[1]!.id;
          if (recovery === 'wrong-team') body.request.staff_team = 'Energy Team';
          body.history = [
            ...body.history,
            {
              status: 'submitted',
              actor_type: 'staff',
              actor_name: null,
              reason: 'Assigned to team Operations Team',
              created_at: '2026-09-24T10:00:00.000Z',
            },
          ];
        }
        await route.fulfill({
          status: denied ? 403 : request ? 200 : 404,
          json: denied ? {} : (body ?? {}),
        });
        if (request?.id === selectedId && route.request().method() === 'GET')
          selectedDetailReceipts += 1;
      });
      await page.route(`**/api/admin/consultations/requests/${selectedId}/assign`, (route) => {
        const body = route.request().postDataJSON();
        writes.push(body);
        expect(body).toEqual({ assignTo: 'team', team: 'Operations Team' });
        if (!verified) return route.fulfill({ status: 403, json: { requiresStepUp: true } });
        detailReceiptsAtAssignment = selectedDetailReceipts;
        requests[0] = {
          ...requests[0]!,
          staff_owner_id: null,
          staff_owner_name: null,
          staff_team: 'Operations Team',
        };
        return route.fulfill({
          json: {
            requestId: selectedId,
            status: 'submitted',
            staffOwnerId: null,
            staffTeam: theme === 'dark' ? 'Energy Team' : 'Operations Team',
          },
        });
      });
      await page.route('**/api/auth/step-up', (route) => {
        verified = true;
        return route.fulfill({ json: { verified: true } });
      });
      const picker = (await productionManifest())['src/components/ConsultationTeamPicker.tsx'].file;
      const pickerRequests: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/' + picker))
          pickerRequests.push(request.url());
      });
      await page.goto('/admin/consultations');
      const queue = page.getByRole('region', { name: copy('staffTitle'), exact: true });
      const detail = page.getByRole('region', { name: copy('details'), exact: true });
      const rows = queue.locator(
        'table:visible > tbody > tr:has(th[scope=row]), ol[role=list]:visible > li:has(h2,h3)'
      );
      await expect(rows).toHaveCount(10);
      expect(
        await rows
          .locator('[data-slot=badge]')
          .evaluateAll((badges) => badges.map((badge) => badge.getAttribute('data-variant')))
      ).toEqual(consultationContextTones);
      await expect(rows.nth(0)).toContainText('Reviewer <script>');
      await expect(rows.nth(1)).toContainText(copy('assignedStaff'));
      await expect(rows.nth(2)).toContainText(copy('assignedStaff'));
      await expect(rows.nth(3)).toContainText(copy('awaitingOwner'));
      await expect(rows.nth(3)).toContainText('Energy Team');
      await expect(rows.nth(4)).toContainText(copy('unassigned'));
      await expect(rows.nth(5)).toContainText(copy('unassigned'));
      await expect(rows.nth(9)).toContainText(copy('status_unknown'));
      for (const privateValue of [
        privateConsultationOwnerId,
        'Unbound private name',
        'private_future_status',
        'private_actor_type',
        'Private future actor',
      ]) {
        await expect(queue).not.toContainText(privateValue);
      }
      await rows.nth(1).getByRole('link').click();
      await expect(
        detail.getByRole('heading', {
          name: requests[1]!.product_snapshot.title[locale],
          exact: true,
        })
      ).toBeVisible();
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        copy('assignedStaff')
      );
      await page.getByRole('link', { name: copy('backToStaffRequests'), exact: true }).click();
      await rows.nth(3).getByRole('link').click();
      await expect(
        detail.getByRole('heading', {
          name: requests[3]!.product_snapshot.title[locale],
          exact: true,
        })
      ).toBeVisible();
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        copy('awaitingOwner')
      );
      await page.getByRole('link', { name: copy('backToStaffRequests'), exact: true }).click();
      await rows.nth(0).getByRole('link').click();
      await expect(
        detail.getByRole('heading', {
          name: requests[0]!.product_snapshot.title[locale],
          exact: true,
        })
      ).toBeVisible();
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        'Reviewer <script>'
      );
      const timeline = detail.locator('[data-slot=status-timeline]');
      await expect(timeline.locator('li')).toHaveCount(10);
      expect(
        await timeline
          .locator('[data-tone]')
          .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tone')))
      ).toEqual(consultationContextTones);
      await expect(timeline).toContainText(t('history.context.customer', locale));
      await expect(timeline).toContainText(t('history.context.staff', locale));
      await expect(timeline).toContainText(t('history.context.unknown', locale));
      await expect(timeline).toContainText('Reviewer <script>');
      await expect(timeline).toContainText('<img src=x onerror=alert(1)>');
      await expect(timeline.locator('time').first()).toHaveAttribute(
        'datetime',
        '2026-09-23T10:00:00.000Z'
      );
      if (locale === 'en')
        await expect(timeline.locator('time').first()).toContainText('Sep 24, 2026');
      for (const privateValue of [
        privateConsultationOwnerId,
        'Unbound private name',
        'private_future_status',
        'private_actor_type',
        'Private future actor',
      ]) {
        await expect(detail).not.toContainText(privateValue);
        await expect(timeline).not.toContainText(privateValue);
      }
      await expect(detail.locator('script, img')).toHaveCount(0);
      const assignment = detail.getByRole('region', {
        name: copy('assignmentHeading'),
        exact: true,
      });
      const team = assignment.getByLabel(copy('team'), { exact: true });
      const assign = assignment.getByRole('button', { name: copy('assignTeam'), exact: true });
      await expect(assign).toBeDisabled();
      expect(pickerRequests).toHaveLength(0);
      await team.click();
      await expect.poll(() => pickerRequests.length).toBe(1);
      await expect(assignment.getByRole('combobox')).toBeFocused();
      await expect(
        page.getByRole('option', { name: 'Operations Team', exact: true })
      ).toBeVisible();
      await team.fill('no-matching-team');
      await expect(page.getByText(copy('noMatchingTeams'), { exact: true })).toBeVisible();
      await team.fill('Operations');
      await page.getByRole('option', { name: 'Operations Team', exact: true }).click();
      await expect(team).toHaveValue('Operations Team');
      await expect(assign).toBeEnabled();
      await assignment.getByRole('button', { name: copy('clearTeam') }).click();
      await expect(team).toHaveValue('');
      await team.press('Escape');
      await expect(assign).toBeDisabled();
      await team.click();
      await team.fill('Operations');
      await page.getByRole('option', { name: 'Operations Team', exact: true }).click();
      await assign.click();
      const dialog = page.getByRole('dialog', { name: copy('assignTeam'), exact: true });
      await dialog.locator('button[type=submit]').click();
      await dialog.locator('input[type=password]').fill('synthetic-password');
      await dialog.locator('button[type=submit]').click();
      const notice = page.getByText(confirmationText('recorded', locale), { exact: true });
      if (theme === 'dark') {
        const unresolved = page.getByText(copy('actionUnconfirmed'), { exact: true });
        await expect(unresolved).toBeVisible();
        await expect(notice).toHaveCount(0);
        await expect(dialog.locator('button[type=submit]')).toBeDisabled();
        await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
        const retry = page
          .getByRole('alert')
          .filter({ hasText: copy('actionUnconfirmed') })
          .getByRole('button', { name: copy('retry'), exact: true });
        for (const mode of ['wrong-profile', 'wrong-team', 'exact'] as const) {
          recovery = mode;
          const before = selectedDetailReceipts;
          await retry.click();
          await expect.poll(() => selectedDetailReceipts).toBeGreaterThan(before);
          if (mode !== 'exact') {
            await expect(unresolved).toBeVisible();
            await expect(notice).toHaveCount(0);
          }
          expect(writes).toHaveLength(2);
        }
        await expect(unresolved).toHaveCount(0);
      }
      await expect(notice).toBeVisible();
      await expect(dialog).toHaveCount(0);
      expect(detailReceiptsAtAssignment).not.toBeNull();
      await expect.poll(() => selectedDetailReceipts).toBeGreaterThan(detailReceiptsAtAssignment!);
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        'Operations Team'
      );
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        copy('awaitingOwner')
      );
      await expect(detail.locator('[data-slot=consultation-assignment]')).not.toContainText(
        'Reviewer <script>'
      );
      await expect(page).toHaveURL(`/admin/consultations/${selectedId}`);
      await expect(page.getByRole('listbox')).toHaveCount(0);
      expect(writes).toEqual(Array(2).fill({ assignTo: 'team', team: 'Operations Team' }));
      expect(
        (
          await new AxeBuilder({ page })
            .include(`section[aria-label="${copy('details')}"]`)
            .analyze()
        ).violations
      ).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      if (
        (locale === 'en' && theme === 'light' && info.project.name === 'chromium') ||
        (locale === 'fa' && theme === 'dark' && info.project.name === 'mobile-safari')
      )
        await page.screenshot({
          path: info.outputPath(
            `consultation-assignment-${locale}-${theme}-${info.project.name}.png`
          ),
          fullPage: true,
        });
      const back = page.getByRole('link', { name: copy('backToStaffRequests'), exact: true });
      const notices = page.locator('[data-sonner-toast]:not([data-removed="true"])');
      for (const _ of await notices.all()) {
        const dismiss = notices.first().locator('[data-close-button]');
        if (await dismiss.isVisible()) await dismiss.press('Enter');
      }
      await back.click();
      await expect(rows.nth(0)).toContainText('Operations Team');
      expect(
        (
          await new AxeBuilder({ page })
            .include(`section[aria-label="${copy('staffTitle')}"]`)
            .analyze()
        ).violations
      ).toEqual([]);
      for (const node of await queue.getByRole('link').all()) {
        const bounds = await node.boundingBox();
        if (bounds) {
          expect(bounds.x).toBeGreaterThanOrEqual(0);
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
        }
      }
      await rows.nth(0).getByRole('link').click();
      await expect(detail.locator('[data-slot=consultation-assignment]')).toContainText(
        'Operations Team'
      );
      denied = true;
      await page.getByRole('button', { name: copy('refresh'), exact: true }).click();
      await expect(detail.getByRole('alert')).toContainText(copy('requestUnavailable'));
      await expect(detail.locator('[data-slot=consultation-assignment]')).toHaveCount(0);
      await expect(detail.locator('[data-slot=status-timeline]')).toHaveCount(0);
      await back.click();
      await expect(rows).toHaveCount(0);
      await expect(queue.getByRole('alert')).toContainText(copy('queueForbidden'));
      expect(writes).toHaveLength(2);
    });
