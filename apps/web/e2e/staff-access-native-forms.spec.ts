import { test, expect } from './coverage-fixture';
import AxeBuilder from '@axe-core/playwright';
import { t } from '@barghsa/i18n/admin-ui';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { staffAccessText } from '@barghsa/i18n/staff-access-forms';
import { staffAccess, staffUser, staffRoles } from '../src/test/staff-directory-fixtures';
import { crmShell } from './crm-shell-fixture';

for (const locale of ['en', 'fa'] as const) {
  for (const mode of ['create', 'roles'] as const) {
    test(`staff ${mode} protects the draft and its return route (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 780 });
      await crmShell(page, locale);
      const label = (key: string) => t(`admin.staff.${key}`, locale);
      const search = '?page=2';
      const directory = '/admin/users';
      const account = `${directory}/${staffUser.userId}`;
      const destination = mode === 'create' ? directory : account;
      const path = (mode === 'create' ? `${directory}/new` : `${account}/roles`) + search;
      const operations = {
        roleId: 'role-operations',
        name: 'Operations',
        description: 'Operations access',
      };
      let current = staffUser;
      let writes = 0;
      await page.route('**/api/admin/staff-access', (route) =>
        route.fulfill({ json: staffAccess })
      );
      await page.route('**/api/admin/staff-role-options', (route) =>
        route.fulfill({ json: [...staffRoles, operations] })
      );
      await page.route('**/api/admin/staff?*', (route) =>
        route.fulfill({ json: { items: [current], total: 51 } })
      );
      await page.route(`**/api/admin/staff/accounts/${staffUser.userId}`, (route) =>
        route.fulfill({ json: current })
      );
      await page.route(/\/api\/admin\/users\/(create-staff|[^/]+\/roles)$/, (route) => {
        writes++;
        return route.fulfill({ status: 409 });
      });
      await page.goto(path);
      const main = page.getByRole('main');
      const form = main.getByRole('form', {
        name: label(mode === 'create' ? 'create' : 'editRoles'),
        exact: true,
      });
      const field = form.locator(mode === 'create' ? '#staff-firstName' : '#staff-role-reason');
      const cancel = form.getByRole('link', { name: label('cancel'), exact: true });
      const note = locale === 'fa' ? 'وظایف جدید' : 'New responsibilities';
      const dialog = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      await field.fill(note);
      await expect(cancel).toBeInViewport();
      await cancel.click();
      const stay = dialog.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      await expect(stay).toBeFocused();
      await stay.press('Enter');
      await expect(dialog).toHaveCount(0);
      await expect(page).toHaveURL(path);
      await expect(field).toHaveValue(note);

      if (mode === 'roles') {
        const save = form.getByRole('button', { name: label('saveRoles'), exact: true });
        const operationsName = label('role.role-operations.name');
        const operationsRole = form.getByRole('checkbox', { name: operationsName });
        const selectedRoles = form.getByRole('list', { name: label('selectedRoles'), exact: true });
        await expect(save).toBeEnabled();
        current = { ...staffUser, roles: [operations] };
        await main.getByRole('button', { name: label('refresh'), exact: true }).click();
        const stale = form
          .getByRole('alert')
          .filter({ hasText: staffAccessText('roleDraftStale', locale) });
        await expect(stale).toBeVisible();
        await expect(field).toHaveValue(note);
        await expect(field).toHaveJSProperty('readOnly', true);
        await expect(save).toBeDisabled();
        await expect(selectedRoles).toContainText(label('role.role-finance.name'));
        await expect(selectedRoles).not.toContainText(operationsName);
        await form
          .getByRole('button', { name: staffAccessText('reloadRoles', locale), exact: true })
          .click();
        await expect(form.locator('summary')).toBeFocused();
        await expect(stale).toHaveCount(0);
        await expect(field).toHaveValue('');
        await expect(operationsRole).toBeChecked();
        await expect(save).toBeEnabled();
        await field.fill(note);
      }

      const heading =
        mode === 'create' ? label('title') : `${staffUser.firstName} ${staffUser.lastName}`;
      await main
        .getByRole('navigation', { name: label('title'), exact: true })
        .getByRole('link', { name: heading, exact: true })
        .click();
      await expect(stay).toBeFocused();
      await dialog
        .getByRole('button', { name: formNavigationText('discardDraft', locale) })
        .click();
      await expect(page).toHaveURL(destination + search);
      await expect(
        main.getByRole('heading', { name: heading, level: 1, exact: true })
      ).toBeVisible();
      await page.goBack();
      await expect(field).toHaveValue('');
      await cancel.click();
      await expect(page).toHaveURL(destination + search);
      await expect(dialog).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`temporary-password staff accounts show and submit the sign-in number (${locale})`, async ({
    page,
  }) => {
    await crmShell(page, locale);
    const label = (key: string) => t(`admin.staff.${key}`, locale);
    await page.route('**/api/admin/staff-access', (route) => route.fulfill({ json: staffAccess }));
    await page.route('**/api/admin/staff-role-options', (route) =>
      route.fulfill({ json: staffRoles })
    );
    await page.route('**/api/admin/staff?*', (route) =>
      route.fulfill({ json: { items: [staffUser], total: 1 } })
    );
    const usernames: string[] = [];
    await page.route('**/api/admin/users/create-staff', (route) => {
      usernames.push(route.request().postDataJSON().username);
      return route.fulfill({
        status: 400,
        json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['firstName'] } },
      });
    });

    await page.goto('/admin/users/new');
    const form = page.getByRole('form', { name: label('create'), exact: true });
    const activation = form.getByRole('radiogroup');
    const username = form.locator('#staff-username');
    const firstName = form.locator('#staff-firstName');
    const create = form.getByRole('button', { name: label('create'), exact: true });
    const review = page.getByRole('dialog');
    const localNumber = locale === 'fa' ? '۰۹۱۲۱۲۳۴۵۶۷' : '09121234567';
    const signInNumber = '+989121234567';
    await firstName.fill('Mina');
    await form.locator('#staff-lastName').fill('Rezaei');
    await username.fill(localNumber);
    await create.click();
    await expect(username).toBeFocused();
    await expect(username).toHaveAccessibleDescription(label('invalidActivation'));
    await expect(review).toHaveCount(0);
    expect(usernames).toEqual([]);

    await activation.getByRole('radio', { name: label('tempPassword'), exact: true }).check();
    await expect(username).toHaveValue(localNumber);
    await expect(username).toHaveAccessibleDescription(
      staffAccessText('signInNumber', locale) + ' ' + signInNumber
    );
    await create.click();
    await expect(review.getByText(signInNumber, { exact: true })).toBeVisible();
    expect(usernames).toEqual([]);
    await review
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(review).toHaveCount(0);
    await expect(firstName).toBeFocused();
    await expect(username).toHaveValue(localNumber);
    expect(usernames).toEqual([signInNumber]);
  });

  test(`staff forms keep drafts, link errors and focus after validation (${locale})`, async ({
    page,
  }, testInfo) => {
    const label = (key: string) => t(`admin.staff.${key}`, locale);
    const operations = {
      roleId: 'role-test-operations',
      name: 'Operations',
      description: 'Review orders',
    };
    const support = { roleId: 'role-test-support', name: 'Support', description: 'Review tickets' };
    const otherRoles = [
      { roleId: 'role-test-legal', name: 'Legal', description: 'Review contracts' },
      { roleId: 'role-test-crm', name: 'Verification', description: 'Review profiles' },
      { roleId: 'role-test-audit', name: 'Audit', description: 'Review access history' },
    ];
    const account = { ...staffUser, roles: [...staffRoles, support] };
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
    await page.route('**/api/user/settings/locale', (route) => route.fulfill({ json: { locale } }));
    await page.route('**/api/user/settings/timezone', (route) =>
      route.fulfill({ json: { timezone: 'UTC' } })
    );
    await page.route('**/api/admin/staff-access', (route) => route.fulfill({ json: staffAccess }));
    await page.route('**/api/admin/staff?*', (route) =>
      route.fulfill({ json: { items: [staffUser], total: 1 } })
    );
    await page.route('**/api/admin/staff-role-options', (route) =>
      route.fulfill({ json: [...staffRoles, operations, support, ...otherRoles] })
    );
    let writes = 0;
    await page.route('**/api/admin/users/create-staff', (route) => {
      writes++;
      return route.fulfill({
        status: 400,
        json: { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['firstName'] } },
      });
    });
    await page.route(`**/api/admin/staff/accounts/${staffUser.userId}`, (route) =>
      route.fulfill({ json: account })
    );
    await page.goto('/admin/users');
    await page.getByRole('link', { name: label('create'), exact: true }).click();
    const form = page.locator('form');
    const searchRoles = form.getByRole('searchbox', {
      name: staffAccessText('searchRoles', locale),
    });
    const rolesDisclosure = form.locator('details').filter({ hasText: label('chooseRoles') });
    const roleChoiceTop = () =>
      rolesDisclosure.evaluate(
        (disclosure) =>
          disclosure.getBoundingClientRect().top -
          disclosure.closest('fieldset')!.getBoundingClientRect().top
      );
    const selectedCount = (count: number) =>
      staffAccessText('selectedRoleCount', locale).replace(
        '{count}',
        new Intl.NumberFormat(locale).format(count)
      );
    await form.getByText(label('chooseRoles'), { exact: true }).click();
    await searchRoles.fill('REVIEW ORDERS');
    await searchRoles.press('Enter');
    await expect(form.getByRole('checkbox')).toHaveCount(1);
    const initialRoleChoiceTop = await roleChoiceTop();
    await form.getByRole('checkbox', { name: /Operations/ }).check();
    expect(await roleChoiceTop()).toBeCloseTo(initialRoleChoiceTop, 0);
    await expect(rolesDisclosure.locator('summary')).toHaveAccessibleDescription(selectedCount(1));
    await expect(form.getByRole('list', { name: label('selectedRoles') })).toContainText(
      'Operations'
    );
    await form.getByRole('button', { name: /Operations/ }).click();
    await expect(rolesDisclosure.locator('summary')).toBeFocused();
    await expect(rolesDisclosure.locator('summary')).toHaveAccessibleDescription(selectedCount(0));
    await expect(searchRoles).toHaveValue('REVIEW ORDERS');
    await form.getByRole('checkbox', { name: /Operations/ }).check();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toBe(0);
    await form.getByText(label('chooseRoles'), { exact: true }).click();
    await form.locator('#staff-lastName').fill('  Retained surname  ');
    await form.getByRole('button', { name: label('create'), exact: true }).click();
    const username = form.locator('#staff-username');
    for (const id of ['staff-username', 'staff-firstName', 'staff-lastName']) {
      await expect(form.locator(`#${id}`)).toHaveAttribute('aria-required', 'true');
    }
    await expect(form.getByRole('radiogroup')).toHaveAttribute('aria-required', 'true');
    await expect(username).toBeFocused();
    await expect(username).toHaveAttribute('aria-invalid', 'true');
    await expect(
      page.locator(`[id="${await username.getAttribute('aria-describedby')}"]`)
    ).toHaveText(label('invalidActivation'));
    await expect(form.locator('#staff-lastName')).toHaveValue('  Retained surname  ');
    expect(writes).toBe(0);
    await form.screenshot({ path: testInfo.outputPath('staff-create-validation.png') });
    await form.locator('#staff-firstName').fill('First name');
    const phone = '+989121234567';
    await username.fill(phone);
    await form.getByRole('button', { name: label('create'), exact: true }).click();
    await expect(username).toBeFocused();
    await expect(username).toHaveAccessibleDescription(label('invalidActivation'));
    const activation = form.getByRole('radiogroup');
    await expect(activation).not.toHaveAttribute('aria-invalid', 'true');
    await activation.getByRole('radio', { name: label('tempPassword'), exact: true }).check();
    await expect(username).toHaveAccessibleName(label('username'));
    await expect(username).toHaveValue(phone);
    await expect(username).not.toHaveAttribute('aria-invalid', 'true');
    await expect(username).toHaveAccessibleDescription(staffAccessText('usernameExample', locale));
    await activation.getByRole('radio', { name: label('link'), exact: true }).check();
    await expect(username).toHaveAccessibleName(label('activationEmailAddress'));
    await expect(username).toHaveValue(phone);
    const longEmail = 'a'.repeat(245) + '@example.test';
    await username.fill('');
    await username.focus();
    await page.keyboard.insertText(longEmail);
    await expect(username).toHaveValue(longEmail);
    await form.getByRole('button', { name: label('create'), exact: true }).click();
    await expect(username).toBeFocused();
    await expect(username).toHaveAccessibleDescription(staffAccessText('usernameTooLong', locale));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toBe(0);
    await username.fill('  Staff@Example.Test  ');
    for (const field of ['firstName', 'lastName'] as const) {
      const name = form.locator(`#staff-${field}`);
      const original = await name.inputValue();
      const raw = ' ' + 'ن'.repeat(101) + ' ';
      await name.fill('');
      await name.focus();
      await page.keyboard.insertText(raw);
      await expect(name).toHaveValue(raw);
      await form.getByRole('button', { name: label('create'), exact: true }).click();
      await expect(name).toBeFocused();
      await expect(name).toHaveAccessibleDescription(label('invalidName'));
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(writes).toBe(0);
      await name.fill(original);
    }
    await form.getByRole('button', { name: label('create'), exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: locale === 'fa' ? 'تأیید' : 'Confirm', exact: true })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(form.locator('#staff-firstName')).toBeFocused();
    await expect(form.locator('#staff-firstName')).toHaveAttribute('aria-invalid', 'true');
    await expect(username).toHaveValue('  Staff@Example.Test  ');
    await expect(form.locator('#staff-lastName')).toHaveValue('  Retained surname  ');
    expect(writes).toBe(1);
    await form.getByRole('link', { name: label('cancel'), exact: true }).click();
    await page
      .getByRole('dialog', { name: formNavigationText('leaveDraftTitle', locale) })
      .getByRole('button', { name: formNavigationText('discardDraft', locale) })
      .click();
    await page.locator(`main a[href="/admin/users/${staffUser.userId}"]:visible`).click();
    await page.getByRole('link', { name: label('editRoles'), exact: true }).click();
    await form.getByRole('button', { name: label('saveRoles'), exact: true }).click();
    await expect(form.locator('#staff-role-reason')).toBeFocused();
    await expect(form.locator('#staff-role-reason')).toHaveCSS(
      'direction',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await expect(form.locator('#staff-role-reason')).toHaveAttribute('aria-required', 'true');
    await expect(form.locator('#staff-role-reason')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await form.screenshot({ path: testInfo.outputPath('staff-role-validation.png') });
    const report = await new AxeBuilder({ page }).include('form').analyze();
    expect(report.violations).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
    const selected = form.getByRole('list', { name: label('selectedRoles'), exact: true });
    const editRoleChoiceTop = await roleChoiceTop();
    await selected
      .getByRole('button', { name: locale === 'fa' ? /مالی|Finance/ : /Finance/ })
      .click();
    await expect(selected.getByRole('button', { name: /Support/ })).toBeFocused();
    expect(await roleChoiceTop()).toBeCloseTo(editRoleChoiceTop, 0);
    await expect(selected).not.toContainText(/مالی|Finance/);
    await expect(searchRoles).toBeVisible();
    await searchRoles.fill('no-such-role');
    await expect(form.getByRole('status')).toHaveText(staffAccessText('noMatchingRoles', locale));
    await expect(form.getByRole('checkbox')).toHaveCount(0);
    await expect(selected).toContainText('Support');
    await searchRoles.fill('Review orders');
    await form.getByRole('checkbox', { name: /Operations/ }).check();
    const reasonInput = form.locator('#staff-role-reason');
    const longReason = ' ' + 'ن'.repeat(501) + ' ';
    const numbers = new Intl.NumberFormat(locale);
    const count = (length: number) => `${numbers.format(length)}/${numbers.format(500)}`;
    await reasonInput.focus();
    await page.keyboard.insertText(longReason);
    await expect(reasonInput).toHaveValue(longReason);
    await form.getByRole('button', { name: label('saveRoles'), exact: true }).click();
    await expect(reasonInput).toBeFocused();
    await expect(reasonInput).toHaveAccessibleDescription(
      `${label('reasonExample')} ${count(501)} ${label('invalidReason')}`
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const reason =
      locale === 'fa'
        ? 'مسئولیت بررسی سفارش‌ها به این کارمند واگذار شد.'
        : 'Assigned to order review.';
    await form.locator('#staff-role-reason').fill(reason);
    await expect(form.locator('#staff-role-reason')).toHaveCSS(
      'direction',
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    await expect(reasonInput).toHaveAccessibleDescription(
      `${label('reasonExample')} ${count(reason.length)}`
    );
    await form.getByRole('button', { name: label('saveRoles'), exact: true }).click();
    const review = page.getByRole('dialog');
    for (const [key, expected] of [
      ['rolesAdded', /Operations/],
      ['rolesRemoved', /مالی|Finance/],
    ] as const)
      await expect(review.getByRole('region', { name: label(key), exact: true })).toContainText(
        expected
      );
    const retained = review.locator('summary').filter({ hasText: label('rolesRetained') });
    const retainedSupport = review.getByText('Support', { exact: true });
    await expect(retainedSupport).toBeHidden();
    await retained.press('Enter');
    await expect(retainedSupport).toBeVisible();
    await expect(review.getByText(label('auditReason'), { exact: true })).toBeVisible();
    await expect(review.getByText(reason, { exact: true })).toBeVisible();
    await review.getByRole('button', { name: label('cancel'), exact: true }).click();
    await expect(selected).toContainText('Operations');
    await expect(selected).toContainText('Support');
    await expect(form.locator('#staff-role-reason')).toHaveValue(reason);
  });

  test(`effective permission lookup validates a blank ID without a read (${locale})`, async ({
    page,
  }, testInfo) => {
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
    await page.route('**/api/user/settings/locale', (route) => route.fulfill({ json: { locale } }));
    await page.route('**/api/admin/roles', (route) =>
      route.fulfill({
        json: staffRoles.map((role) => ({
          ...role,
          permissions: ['finance:view'],
          predefined: true,
        })),
      })
    );
    let reads = 0;
    await page.route('**/api/admin/users/*/effective-permissions', (route) => {
      reads++;
      return route.fulfill({ status: 404, json: {} });
    });
    await page.goto('/admin/roles/effective');
    await page.locator('[data-permission-id-toggle]').click();
    const input = page.locator('#staffUserId');
    await expect(input).toBeVisible();
    await input.fill('   ');
    await page
      .getByRole('button', { name: t('admin.roles.effective.lookup', locale), exact: true })
      .click();
    await expect(input).toBeFocused();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator(`[id="${await input.getAttribute('aria-describedby')}"]`)).toHaveText(
      t('admin.roles.effective.invalidUserId', locale)
    );
    expect(reads).toBe(0);
    const feedback = page.locator(`[id="${await input.getAttribute('aria-describedby')}"]`);
    expect(await feedback.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true
    );
    await page
      .locator('form')
      .screenshot({ path: testInfo.outputPath('staff-permission-validation.png') });
    const report = await new AxeBuilder({ page }).include('form').analyze();
    expect(report.violations).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
  });
}
