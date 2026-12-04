import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page, type Route } from './coverage-fixture';
import { t } from '@barghsa/i18n/admin-ui';
import { t as appT } from '@barghsa/i18n/app';
import {
  knowledgeBase as kb,
  knowledgeGroup as kg,
  policyEntry as policy,
  policySecond,
  policyGroup as pg,
} from '../src/test/knowledge-policy-fixtures';
test.use({ viewport: { width: 390, height: 844 } });
async function shell(page: Page, locale: 'en' | 'fa') {
  await page.addInitScript((value) => localStorage.setItem('barghsa.locale', value), locale);
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, json: {} }));
  await page.route('**/api/auth/user', (route) =>
    route.fulfill({
      json: {
        userId: 'admin',
        isStaff: true,
        operatingContext: 'staff',
        canSwitchContext: false,
        requiresTosAcceptance: false,
      },
    })
  );
}
async function inspect(page: Page, name: string, locale: string, project: string) {
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (locale === 'fa' && project === 'mobile-safari')
    await page.screenshot({
      path: `/tmp/barghsa-knowledge-policy-${name}-fa-mobile-safari.png`,
      fullPage: true,
    });
}
for (const locale of ['en', 'fa'] as const) {
  const k = (key: string) => t(`admin.kb.${key}`, locale),
    p = (key: string) => t(`admin.policies.${key}`, locale);
  for (const kind of ['knowledge-bases', 'kb-groups'] as const) {
    test(`${kind} search times out, retries explicitly and retires old results (${locale})`, async ({
      page,
    }) => {
      await shell(page, locale);
      const group = kind === 'kb-groups';
      const target = group ? kg : kb;
      await page.route('**/api/admin/knowledge-bases', (route) => route.fulfill({ json: [kb] }));
      await page.route('**/api/admin/kb-groups', (route) => route.fulfill({ json: [kg] }));
      await page.route(`**/api/admin/${kind}/${target.id}`, (route) =>
        route.fulfill({ json: group ? { ...kg, members: [kb] } : kb })
      );
      const requests: unknown[] = [],
        held: Route[] = [];
      const matches = (excerpt: string) => [
        { id: 'passage', kbId: kb.id, excerpt, score: 0.9, metadata: {} },
      ];
      await page.route(`**/api/admin/${kind}/${target.id}/query`, (route) => {
        requests.push(route.request().postDataJSON());
        if (requests.length === 2) return route.fulfill({ json: matches('Fresh search result') });
        held.push(route);
      });
      await page.goto('/admin/knowledge-bases');
      if (group) await page.getByRole('button', { name: k(kind), exact: true }).click();
      await page.getByRole('link', { name: `${k('open')} ${target.title}`, exact: true }).click();
      if (!group) await page.getByRole('link', { name: k('ingestion'), exact: true }).click();
      const query = page.getByRole('searchbox', { name: k('testQuery'), exact: true });
      const submit = page.getByRole('button', { name: k('runQuery'), exact: true });
      const input = { query: 'retained passage', limit: 5 };
      await query.fill(input.query);
      await page.clock.install();
      try {
        await submit.click();
        await expect.poll(() => requests).toEqual([input]);
        await expect(query).toBeDisabled();
        await page.clock.fastForward(15_200);
        const error = page.getByRole('alert').filter({ hasText: k('queryError') });
        await expect(error).toBeVisible();
        await expect(query).toHaveValue(input.query);
        await expect(submit).toBeEnabled();
        await held[0]!.fulfill({ json: matches('Late search result') }).catch(() => {});
        await expect(error).toBeVisible();
        await expect(page.getByText('Late search result')).toHaveCount(0);
        expect(requests).toEqual([input]);

        await submit.click();
        await expect(page.getByText('Fresh search result')).toBeVisible();
        await expect(error).toHaveCount(0);
        expect(requests).toEqual([input, input]);

        await submit.click();
        await expect.poll(() => requests).toEqual([input, input, input]);
        await page.goto(group ? '/admin/knowledge-bases' : '/admin/knowledge-bases?kind=kb-groups');
        await expect(query).toHaveCount(0);
        await held[1]!.fulfill({ json: matches('Previous catalogue result') }).catch(() => {});
        await expect(page.getByText('Previous catalogue result')).toHaveCount(0);
      } finally {
        await Promise.all(held.map((route) => route.abort().catch(() => {})));
      }
    });
  }
  test(`knowledge retries retain query results and document-picker selection (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    const documentKb = { ...kb, sourceType: 'document' as const, sourceConfig: {} };
    const documentDetail = { ...documentKb, documents: [] };
    let failList = false,
      failDetail = false,
      listReads = 0,
      detailReads = 0;
    await page.route('**/api/admin/knowledge-bases', (route) => {
      listReads++;
      return route.fulfill(failList ? { status: 503, json: {} } : { json: [documentKb] });
    });
    await page.route(`**/api/admin/knowledge-bases/${kb.id}`, (route) => {
      detailReads++;
      return route.fulfill(failDetail ? { status: 503, json: {} } : { json: documentDetail });
    });
    await page.route('**/api/admin/knowledge-bases/documents/available**', (route) =>
      route.fulfill({
        json: [{ storageKey: 'uploads/document/guide.txt', fileName: 'Guide.txt' }],
      })
    );
    await page.route(`**/api/admin/knowledge-bases/${kb.id}/query`, (route) =>
      route.fulfill({
        json: [
          {
            id: 'chunk-one',
            kbId: kb.id,
            excerpt: 'Accepted guidance',
            score: 0.9,
            metadata: { fileName: 'Guide.txt' },
          },
        ],
      })
    );
    await page.goto('/admin/knowledge-bases');
    await page.getByRole('link', { name: `${k('open')} ${kb.title}`, exact: true }).click();
    await page.getByRole('link', { name: k('ingestion'), exact: true }).click();
    await page.locator('#kb-test-query').fill('meter charge');
    await page.getByRole('button', { name: k('runQuery'), exact: true }).click();
    await expect(page.getByText('Accepted guidance', { exact: true })).toBeVisible();
    expect(listReads).toBe(1);
    const detailsBefore = detailReads;
    failList = true;
    await page.getByRole('button', { name: k('refresh'), exact: true }).click();
    await expect.poll(() => detailReads).toBeGreaterThan(detailsBefore);
    await expect(page.locator('#kb-test-query')).toHaveValue('meter charge');
    await expect(page.getByText('Accepted guidance', { exact: true })).toBeVisible();
    expect(listReads).toBe(1);
    await page.getByRole('link', { name: k('documents'), exact: true }).click();
    await page
      .getByRole('link', { name: knowledgePolicyFormText('addDocument', locale), exact: true })
      .click();
    await page
      .locator('summary')
      .filter({ hasText: knowledgePolicyFormText('searchLibrary', locale) })
      .click();
    await page.locator('#kb-file-search').fill('Retained search');
    await page.locator('#kb-file').click();
    await page.getByRole('option', { name: 'Guide.txt', exact: true }).click();
    failDetail = true;
    await page.getByRole('button', { name: k('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(k('detailError'));
    failDetail = false;
    await page.getByRole('button', { name: k('detailRetry'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(listReads).toBe(1);
    await expect(page.locator('#kb-file-search')).toHaveValue('Retained search');
    await expect(page.locator('#kb-file')).toHaveValue('Guide.txt');
    await inspect(page, 'knowledge', locale, info.project.name);
  });
  test(`knowledge group choices recover independently and denial clears private inputs (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    let fail = false,
      denied = false,
      listReads = 0,
      detailReads = 0;
    await page.route('**/api/admin/knowledge-bases', (route) =>
      route.fulfill(
        denied ? { status: 403, json: {} } : fail ? { status: 503, json: {} } : { json: [kb] }
      )
    );
    await page.route('**/api/admin/kb-groups', (route) => {
      listReads++;
      return route.fulfill({ json: [kg] });
    });
    await page.route(`**/api/admin/kb-groups/${kg.id}`, (route) => {
      detailReads++;
      return route.fulfill({ json: { ...kg, members: [] } });
    });
    await page.goto('/admin/knowledge-bases');
    await page.getByRole('button', { name: k('kb-groups'), exact: true }).click();
    await page.getByRole('link', { name: `${k('open')} ${kg.title}`, exact: true }).click();
    await page.locator('#kb-member').fill(kb.title);
    await page.getByRole('option', { name: kb.title, exact: true }).click();
    await page.locator('#kb-test-query').fill('Keep group question');
    fail = true;
    await page.getByRole('button', { name: k('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(k('optionsError'));
    const before = [listReads, detailReads];
    fail = false;
    await page.getByRole('button', { name: k('optionsRetry'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect([listReads, detailReads]).toEqual(before);
    await expect(page.locator('#kb-member')).toHaveValue(kb.title);
    await expect(page.locator('#kb-test-query')).toHaveValue('Keep group question');
    await inspect(page, 'knowledge-group', locale, info.project.name);
    denied = true;
    await page.getByRole('button', { name: k('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText(k('denied'));
    await expect(page.locator('#kb-member')).toHaveCount(0);
    await expect(page.locator('#kb-test-query')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: `${k('open')} ${kg.title}`, exact: true })
    ).toHaveCount(0);
  });
  test(`policy drafts survive list recovery and frozen save waits for a valid read (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    let fail = false;
    const writes: unknown[] = [];
    await page.route('**/api/admin/policies', (route) => {
      if (route.request().method() !== 'GET') {
        writes.push(route.request().postDataJSON());
        return route.fulfill({
          status: 201,
          json: { ...policy, ...route.request().postDataJSON() },
        });
      }
      return route.fulfill(fail ? { status: 503, json: {} } : { json: [policy] });
    });
    await page.goto('/admin/policies');
    await page.getByRole('link', { name: p('addPolicy'), exact: true }).click();
    await page.locator('#policy-title').fill('Local draft');
    await page.locator('#policy-items').fill('energy');
    await page.locator('#policy-items').press('Enter');
    await page.locator('#policy-items-2').fill('billing');
    fail = true;
    await page.getByRole('button', { name: p('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(p('error'));
    const description = page.locator('#policy-description');
    await page.locator('details').filter({ has: description }).locator('summary').click();
    await description.fill('During recovery');
    await expect(page.getByRole('button', { name: p('save'), exact: true })).toBeDisabled();
    fail = false;
    await page.getByRole('button', { name: p('retry'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.locator('#policy-items')).toHaveValue('energy');
    await expect(page.locator('#policy-items-2')).toHaveValue('billing');
    await inspect(page, 'policy-draft', locale, info.project.name);
    await page.getByRole('button', { name: p('save'), exact: true }).click();
    const dialog = page.getByRole('dialog'),
      confirm = dialog.getByRole('button', { name: appT('team.confirm', locale), exact: true });
    fail = true;
    await dialog.getByRole('button', { name: p('refresh'), exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText(p('error'));
    await expect(confirm).toBeDisabled();
    fail = false;
    await dialog.getByRole('button', { name: p('retry'), exact: true }).click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toEqual([
      {
        title: 'Local draft',
        description: 'During recovery',
        policyType: 'allowed_topics',
        rules: { topics: ['energy', 'billing'] },
        enabled: true,
        priority: 100,
      },
    ]);
  });
  test(`policy group recovery preserves priority drafts and changed membership invalidates confirmation (${locale})`, async ({
    page,
  }, info) => {
    await shell(page, locale);
    let failDetail = false,
      failChoices = false,
      changed = false,
      listReads = 0,
      optionReads = 0;
    await page.route('**/api/admin/policies', (route) => {
      optionReads++;
      return route.fulfill(
        failChoices ? { status: 503, json: {} } : { json: [policy, policySecond] }
      );
    });
    await page.route('**/api/admin/policy-groups', (route) => {
      listReads++;
      return route.fulfill({ json: [pg] });
    });
    await page.route(`**/api/admin/policy-groups/${pg.id}`, (route) =>
      route.fulfill(
        failDetail
          ? { status: 503, json: {} }
          : { json: { ...pg, members: [{ ...policy, priorityOverride: changed ? 30 : null }] } }
      )
    );
    await page.goto('/admin/policies');
    await page.getByRole('button', { name: p('policy-groups'), exact: true }).click();
    await page.getByRole('link', { name: `${p('open')} ${pg.title}`, exact: true }).click();
    const override = page.locator(`#member-priority-${policy.id}`);
    const editor = page.getByLabel(
      `${knowledgePolicyFormText('editPriority', locale)} · ${policy.title}`,
      { exact: true }
    );
    await editor.click();
    await override.fill('25');
    await page.locator('#policy-member').fill(policySecond.title);
    await page.getByRole('option', { name: policySecond.title, exact: true }).click();
    await page.locator('#policy-member-priority').fill('75');
    failDetail = true;
    await page.getByRole('button', { name: p('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(p('detailError'));
    const before = [listReads, optionReads];
    failDetail = false;
    await page.getByRole('button', { name: p('detailRetry'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect([listReads, optionReads]).toEqual(before);
    await expect(override).toHaveValue('25');
    await expect(page.locator('#policy-member')).toHaveValue(policySecond.title);
    await expect(page.locator('#policy-member-priority')).toHaveValue('75');
    failChoices = true;
    await page.getByRole('button', { name: p('refresh'), exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(p('optionsError'));
    await expect(page.getByRole('button', { name: p('link'), exact: true })).toBeDisabled();
    await expect(
      page.getByRole('button', { name: p('updatePriority'), exact: true })
    ).toBeEnabled();
    failChoices = false;
    await page.getByRole('button', { name: p('optionsRetry'), exact: true }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await inspect(page, 'policy-group', locale, info.project.name);
    await page.getByRole('button', { name: p('updatePriority'), exact: true }).click();
    const dialog = page.getByRole('dialog');
    changed = true;
    await dialog.getByRole('button', { name: p('refresh'), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(override).toHaveValue('25');
    await page
      .getByRole('button', {
        name: locale === 'fa' ? 'بازنشانی به تنظیمات ذخیره‌شده' : 'Reset to saved settings',
        exact: true,
      })
      .click();
    await expect(override).toHaveValue('30');
    await expect(page.locator('#policy-member-priority')).toHaveValue('75');
  });
}
