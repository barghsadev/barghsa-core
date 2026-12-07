import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { fullNavigation } from './navigation-fixture';
import { checkpointBrowserCoverage, test, expect, type Page, type Route } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { crmShell } from './crm-shell-fixture';
import { tSolar } from '@barghsa/i18n/solar';
import { t } from '@barghsa/i18n/app';
import {
  constructionProgress,
  constructionRow,
  constructionRequest,
  constructionOlder,
  constructionContract,
  constructionProfile,
  constructionStages,
} from '../src/test/solar-progress-fixtures';
import { solarGuidance } from '../src/test/solar-staff-fixtures';
import { constructionReview, progressWithNotes } from './solar-operation-form-fixture';
const base = '/api/admin/solar/construction';
const scope = (page: Page, key: string, locale: 'en' | 'fa') =>
  page.getByRole('region', { name: tSolar(key, locale) });
for (const locale of ['en', 'fa'] as const) {
  const copy = (key: string) => tSolar(key, locale);
  test(`${locale}: staff records ordered progress with step-up and exact lost-response retry, then the customer sees dated evidence`, async ({
    page,
  }, info) => {
    await crmShell(page, locale);
    await page.route('**/api/public/branding/config', (route) =>
      route.fulfill({
        json: {
          appTitle: 'Barghsa',
          appTitleFa: 'برق‌آسا',
          supportEmail: 'support@example.test',
          supportPhone: '+982112345678',
          supportMobile: '+989121234567',
          slogan: '',
          primaryColor: '#2563eb',
          secondaryColor: '#64748b',
          accentColor: '#f59e0b',
          backgroundColor: '#f6f7f4',
          darkBackgroundColor: '#15201c',
          fontFamily: 'vazirmatn',
          borderRadiusRem: 0.75,
          spacingScale: 1,
          numberStyle: 'locale',
          logoUrl: null,
          faviconUrl: null,
          darkMode: locale === 'fa',
        },
      })
    );
    let revision = 0,
      needsStepUp = true,
      heldProgress: Route | undefined;
    const writes: Array<Record<string, unknown>> = [],
      previews: Array<Record<string, unknown>> = [];
    const saved = new Map<string, Record<string, unknown>>();
    const savedProgress = () =>
      progressWithNotes([...saved.values()].map((body) => String(body.note)));
    await page.route(
      (url) => url.pathname === base,
      (r) =>
        r.fulfill({
          json: {
            items: [
              { ...constructionRow(), revision, stage: constructionStages[revision - 1] ?? null },
            ],
            nextBefore: null,
          },
        })
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionRequest}`,
      async (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: savedProgress() });
        const body = r.request().postDataJSON() as Record<string, unknown>;
        writes.push(body);
        if (needsStepUp) return r.fulfill({ status: 403, json: { requiresStepUp: true } });
        const operation = String(body.operationId);
        if (!saved.has(operation)) {
          expect(body.stage).toBe(constructionStages[revision]);
          expect(body.expectedRevision).toBe(revision);
          saved.set(operation, body);
          revision++;
        } else expect(body).toEqual(saved.get(operation));
        if (!heldProgress) {
          heldProgress = r;
          return;
        }
        return r.fulfill({ json: savedProgress() });
      }
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionRequest}/review`,
      (r) => {
        const body = r.request().postDataJSON() as Record<string, unknown>;
        previews.push(body);
        return r.fulfill({ json: constructionReview(savedProgress(), body) });
      }
    );
    await page.route('**/api/auth/step-up', (r) => {
      expect(r.request().postDataJSON()).toEqual({ password: 'test-only-password' });
      needsStepUp = false;
      return r.fulfill({ json: { verified: true } });
    });
    await page.goto(`/admin/solar-construction?requestId=${constructionRequest}`);
    await expect(
      page
        .locator('[data-slot=solar-staff-construction]')
        .getByRole('heading', { level: 1, name: tSolarStaffRecord('constructionTitle', locale) })
    ).toBeVisible();
    const progress = scope(page, 'constructionTitle', locale);
    await expect(progress.locator('[data-slot=progress-stepper]>li')).toHaveCount(6);
    const openEditor = page.getByRole('link', {
      name: tSolarStaffRecord('recordMilestone', locale),
      exact: true,
    });
    const backToProgress = page.getByRole('link', {
      name: tSolarStaffRecord('backToConstructionRecord', locale),
      exact: true,
    });
    await page.clock.install();
    const examples = [
      'milestoneExampleWork',
      'milestoneExampleDelivery',
      'milestoneExampleInstallation',
    ] as const;
    for (const [index, stage] of constructionStages.entries()) {
      await openEditor.click();
      const note = page.getByLabel(copy('constructionNote'), { exact: true });
      const milestoneList = page
        .getByRole('form', { name: copy('constructionReviewTitle') })
        .getByRole('list', { name: copy('constructionTitle') });
      await expect(milestoneList.getByRole('listitem')).toHaveText(
        constructionStages.map(
          (milestone, position) =>
            copy(`construction_${milestone}`) +
            copy(
              position < index
                ? 'construction_complete'
                : position === index
                  ? 'construction_current'
                  : 'construction_pending'
            )
        )
      );
      await expect(milestoneList.getByRole('listitem').nth(index)).toHaveAttribute(
        'aria-current',
        'step'
      );
      await expect(milestoneList.locator('[aria-current=step]')).toHaveCount(1);
      const entry = `Verified <script> work ${index}`;
      const number = new Intl.NumberFormat(locale);
      await note.fill(entry);
      await expect(note).toHaveAccessibleDescription(
        `${copy('progressNoteHelp')} ${tSolarStaffRecord(examples[index]!, locale)} ${number.format(entry.length)}/${number.format(1000)}`
      );
      await page.getByRole('button', { name: copy('constructionReview'), exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText(copy(`construction_${stage}`));
      await expect(dialog).toContainText(copy('constructionReviewDescription'));
      await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
      if (index === 0) {
        await dialog
          .getByLabel(t('team.password', locale), { exact: true })
          .fill('test-only-password');
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
        await expect.poll(() => !!heldProgress).toBe(true);
        expect(writes).toHaveLength(2);
        await page.clock.fastForward(15_001);
        await expect(dialog.getByRole('alert')).toBeVisible();
        await heldProgress!.fulfill({ status: 503, json: {} }).catch(() => {});
        const cancel = dialog.getByRole('button', { name: t('team.cancel', locale), exact: true });
        await expect(cancel).toBeEnabled();
        await cancel.click();
        await expect(dialog).toHaveCount(0);
        await page.getByRole('button', { name: copy('progressRetryCommand'), exact: true }).click();
        await dialog.getByRole('button', { name: t('team.confirm', locale), exact: true }).click();
      }
      await expect(dialog).toHaveCount(0);
      await backToProgress.click();
      await expect(progress.locator('[data-slot=status-timeline]>li')).toHaveCount(index + 1);
    }
    expect(previews).toHaveLength(3);
    expect(saved.size).toBe(3);
    await expect(progress).toContainText(t('history.context.staff', locale));
    expect(writes[0]).toEqual(writes[1]);
    expect(writes[1]).toEqual(writes[2]);
    await expect(page.getByText(copy('constructionDone'), { exact: true })).toBeVisible();
    await expect(page.getByLabel(copy('constructionNote'), { exact: true })).toHaveCount(0);
    await expect(progress.locator('[aria-current=step]')).toHaveCount(0);
    await expect(progress.locator('script,img')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await checkpointBrowserCoverage(page);
    await page.route('**/api/auth/user', (r) =>
      r.fulfill({
        json: {
          userId: 'buyer',
          isStaff: false,
          operatingContext: 'customer',
          navigation: fullNavigation('customer'),
          requiresTosAcceptance: false,
        },
      })
    );
    await page.route('**/api/profiles', (r) =>
      r.fulfill({
        json: {
          profiles: [{ id: constructionProfile, profileType: 'INDIVIDUAL', title: 'Solar buyer' }],
          activeProfileId: constructionProfile,
          hasDefault: true,
        },
      })
    );
    let detailReads = 0;
    await page.route(`**/api/solar/requests/${constructionRequest}`, (r) => {
      detailReads++;
      return r.fulfill({
        json: {
          request: {
            id: constructionRequest,
            profile_id: constructionProfile,
            status: 'contract_created',
            status_reason: null,
            support_path: null,
            contract_id: constructionContract,
            contract_published: true,
            initial_invoice_id: null,
            initial_invoice_state: null,
            building_type: 'building_apartment',
            grid_type: 'off_grid',
            agreement_version: 'fixture-v1',
            agreement_snapshot: 'Accepted terms',
            agreement_accepted_at: '2026-09-20T23:00:00.000Z',
            submitted_at: '2026-09-20T23:00:00.000Z',
          },
          progress:
            detailReads === 2
              ? { ...savedProgress(), profileId: '89000000-0000-4000-8000-000000000004' }
              : savedProgress(),
          history: detailReads === 1 ? [null] : [],
        },
      });
    });
    await page.route(`**/api/solar/requests/${constructionRequest}/postal`, (r) =>
      r.fulfill({
        json: {
          guidance: solarGuidance,
          requestStatus: 'contract_created',
          postal: {
            status: 'received',
            courier: 'Post',
            tracking_number: 'TRACK-1',
            send_date: '2026-09-23',
            receipt_image_id: null,
            staff_notes: null,
          },
        },
      })
    );
    await page.goto(`/solar/requests/${constructionRequest}`);
    const main = page.getByRole('main');
    const detailError = main.getByRole('alert').filter({ hasText: copy('notFound') });
    for (const rejectedRead of [1, 2]) {
      await expect.poll(() => detailReads).toBe(rejectedRead);
      await expect(main.getByRole('heading', { level: 1 })).toHaveText(copy('details'));
      await expect(detailError).toBeVisible();
      await expect(scope(page, 'constructionTitle', locale)).toHaveCount(0);
      await expect(main.locator(`a[href="/contracts/${constructionContract}"]`)).toHaveCount(0);
      await main.getByRole('button', { name: copy('retry'), exact: true }).click();
    }
    await expect.poll(() => detailReads).toBe(3);
    await expect(detailError).toHaveCount(0);
    await expect(
      scope(page, 'constructionTitle', locale).locator(
        '[data-slot=progress-stepper]>li[data-state=complete]'
      )
    ).toHaveCount(6);
    await expect(
      scope(page, 'constructionTitle', locale).locator('[data-slot=status-timeline]>li')
    ).toHaveCount(3);
    await expect(
      scope(page, 'constructionTitle', locale)
        .locator('time[datetime="2026-09-26T23:00:00.000Z"]')
        .first()
    ).toBeVisible();
    await expect(page.getByLabel(copy('constructionNote'), { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
    await scope(page, 'constructionTitle', locale).screenshot({
      path: info.outputPath(`solar-progress-${locale}.png`),
    });
  });
  test(`${locale}: queue retry retains accepted rows, URL search/cursors restore, and read-only staff cannot record`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    let fail = true,
      malformed = false;
    const reads: URL[] = [];
    await page.route(
      (url) => url.pathname === base,
      (r) => {
        const url = new URL(r.request().url());
        reads.push(url);
        if (url.searchParams.get('before') === constructionRequest && fail)
          return r.fulfill({ status: 503, json: {} });
        const id = url.searchParams.has('before') ? constructionOlder : constructionRequest;
        return r.fulfill({
          json: {
            items: [
              malformed ? { ...constructionRow(id), contractNumber: {} } : constructionRow(id),
            ],
            nextBefore: id === constructionRequest ? constructionRequest : null,
          },
        });
      }
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionRequest}`,
      (r) => r.fulfill({ json: { ...constructionProgress(), canRecord: false } })
    );
    await page.goto(`/admin/solar-construction?requestId=${constructionRequest}&q=701`);
    await expect(page.getByText(copy('constructionBlocked'), { exact: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(
      `/admin/solar-requests/${constructionRequest}/construction`
    );
    expect(reads).toHaveLength(0);
    await expect(page.getByLabel(copy('constructionNote'), { exact: true })).toHaveCount(0);
    await page
      .getByRole('link', { name: tSolarStaffRecord('backToConstruction', locale), exact: true })
      .click();
    await page.getByRole('button', { name: copy('moreRequests'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(copy('staffQueueLoadError'));
    await expect(page.getByRole('link', { name: /701/ })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('cursor')).toBe(constructionRequest);
    fail = false;
    malformed = true;
    const retry = page.getByRole('button', { name: copy('retry'), exact: true });
    await retry.click();
    await expect(page.getByRole('alert')).toContainText(copy('staffQueueLoadError'));
    await expect(page.getByRole('link', { name: /701/ })).toBeVisible();
    expect(reads.at(-1)?.searchParams.get('before')).toBe(constructionRequest);
    malformed = false;
    await retry.click();
    await expect(page.getByRole('link', { name: /702/ })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('link', { name: /702/ })).toBeVisible();
    await Promise.all([
      page.waitForRequest((request) => {
        const { pathname, searchParams } = new URL(request.url());
        return (
          request.method() === 'GET' &&
          pathname === base &&
          searchParams.get('q') === '702' &&
          !searchParams.has('before')
        );
      }),
      page.getByLabel(copy('constructionSearch'), { exact: true }).fill(' 702 '),
    ]);
    await expect
      .poll(() => JSON.parse(new URL(page.url()).searchParams.get('q') ?? 'null'))
      .toBe('702');
    await expect.poll(() => new URL(page.url()).searchParams.has('cursor')).toBe(false);
    expect(new URL(page.url()).pathname).toBe('/admin/solar-construction');
  });
  test(`${locale}: changed selection suppresses late preview, and a denied queue suppresses late private detail`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    let denied = false,
      holdDetail = false;
    let releasePreview: () => void = () => {};
    const heldPreview = new Promise<void>((resolve) => {
      releasePreview = resolve;
    });
    let releaseDetail: () => void = () => {};
    const heldDetail = new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });
    await page.route(
      (url) => url.pathname === base,
      (r) =>
        denied
          ? r.fulfill({ status: 403, json: {} })
          : r.fulfill({
              json: {
                items: [constructionRow(), constructionRow(constructionOlder)],
                nextBefore: constructionRequest,
              },
            })
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionRequest}`,
      async (r) => {
        if (holdDetail) await heldDetail;
        return r.fulfill({ json: constructionProgress() });
      }
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionOlder}`,
      (r) => r.fulfill({ json: constructionProgress(0, constructionOlder) })
    );
    await page.route(
      (url) => url.pathname === `${base}/${constructionRequest}/review`,
      async (r) => {
        const body = r.request().postDataJSON();
        await heldPreview;
        return r.fulfill({ json: constructionReview(constructionProgress(), body) });
      }
    );
    await page.goto(`/admin/solar-construction?requestId=${constructionRequest}`);
    const openEditor = page.getByRole('link', {
      name: tSolarStaffRecord('recordMilestone', locale),
      exact: true,
    });
    const backToProgress = page.getByRole('link', {
      name: tSolarStaffRecord('backToConstructionRecord', locale),
      exact: true,
    });
    await openEditor.click();
    await page.getByLabel(copy('constructionNote'), { exact: true }).fill('Private draft');
    const reviewed = page.waitForRequest((request) => request.url().endsWith('/review'));
    await page.getByRole('button', { name: copy('constructionReview'), exact: true }).click();
    const preview = await reviewed;
    const cancelled = page.waitForEvent('requestfailed', (request) => request === preview);
    const back = page.getByRole('link', {
      name: tSolarStaffRecord('backToConstruction', locale),
      exact: true,
    });
    await backToProgress.click();
    const leave = page.getByRole('dialog', {
      name: formNavigationText('leaveDraftTitle', locale),
      exact: true,
    });
    await expect(leave).toBeVisible();
    await cancelled;
    await leave
      .getByRole('button', { name: formNavigationText('discardDraft', locale), exact: true })
      .click();
    await back.click();
    await page.getByRole('link', { name: /702/ }).click();
    await openEditor.click();
    await expect(page.getByLabel(copy('constructionNote'), { exact: true })).toHaveValue('');
    releasePreview();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    holdDetail = true;
    const requested = page.waitForRequest(
      (url) => new URL(url.url()).pathname === `${base}/${constructionRequest}`
    );
    await backToProgress.click();
    await back.click();
    await page.getByRole('link', { name: /701/ }).click();
    const pendingDetail = await requested;
    const detailCancelled = page.waitForEvent(
      'requestfailed',
      (request) => request === pendingDetail
    );
    denied = true;
    await back.click();
    await expect(page.getByRole('alert').first()).toContainText(copy('staffQueueForbidden'));
    await detailCancelled;
    releaseDetail();
    await expect(page.getByRole('region', { name: copy('constructionTitle') })).toHaveCount(0);
    await expect(page.getByLabel(copy('constructionNote'), { exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /701|702/ })).toHaveCount(0);
  });
}
