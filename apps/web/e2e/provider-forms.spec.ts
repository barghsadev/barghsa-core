import { test, expect } from './coverage-fixture';
import { setupCatalogueForms } from './catalogue-form-fixture';
import { providerText, smsProviderText } from '@barghsa/i18n/providers';
import { providerFormText, smsProviderEventLabel } from '@barghsa/i18n/provider-forms';
import { emailProviderEntryText } from '@barghsa/i18n/email-provider-entry';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { t } from '@barghsa/i18n/admin-ui';
import { providerSaveReviewText } from '../src/components/ProviderSaveReview';
import AxeBuilder from '@axe-core/playwright';
test.use({ viewport: { width: 390, height: 844 } });

const providerEditors = [
  { mode: 'new SMTP', channel: 'email', action: 'new' },
  { mode: 'new Resend', channel: 'email', action: 'new' },
  { mode: 'edit SMTP', channel: 'email', action: 'edit', id: 'smtp-draft' },
  { mode: 'edit Resend', channel: 'email', action: 'edit', id: 'resend-draft' },
  { mode: 'new SMS', channel: 'sms', action: 'new' },
  { mode: 'edit SMS', channel: 'sms', action: 'edit', id: 'sms-draft' },
  { mode: 'copy SMS', channel: 'sms', action: 'duplicate', id: 'sms-active' },
] as const;

for (const locale of ['en', 'fa'] as const) {
  for (const entry of providerEditors) {
    test(`provider ${entry.mode} confirms before discarding local changes (${locale})`, async ({
      page,
    }) => {
      await setupCatalogueForms(page, locale, locale === 'fa');
      let writes = 0;
      const savedMail = {
        label: 'Account email',
        status: 'draft',
        lastTestStatus: 'pending',
      };
      const smsDraft = {
        id: 'sms-draft',
        label: 'Account SMS',
        transport: 'smsir',
        status: 'draft',
        lastTestStatus: 'pending',
        createdAt: '2026-10-04T00:00:00Z',
        maskedConfig: {
          api_key: '********fixture',
          sender: '3000',
          template_mappings: [
            { event_key: 'auth.otp', template_id: '42', variables: { code: 'CODE' } },
          ],
        },
      };
      await page.route('**/api/admin/email-providers', (route) => {
        if (route.request().method() !== 'GET') writes++;
        return route.fulfill({
          json: [
            {
              ...savedMail,
              id: 'smtp-draft',
              transport: 'smtp',
              maskedConfig: { from_email: 'sender@example.test', host: 'smtp.example.test' },
            },
            {
              ...savedMail,
              id: 'resend-draft',
              transport: 'resend',
              maskedConfig: { from_email: 'sender@example.test' },
            },
          ],
        });
      });
      await page.route('**/api/admin/sms-providers', (route) => {
        if (route.request().method() !== 'GET') writes++;
        return route.fulfill({
          json: [smsDraft, { ...smsDraft, id: 'sms-active', status: 'active' }],
        });
      });
      await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
        route.fulfill({ json: ['auth.otp'] })
      );
      await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
        route.fulfill({ json: [] })
      );
      await page.route(/\/api\/admin\/(email|sms)-providers\/[^/]+-draft$/, (route) => {
        if (route.request().method() !== 'GET') writes++;
        return route.fulfill({ status: 404, json: {} });
      });

      const list = `/admin/providers/${entry.channel}`;
      const destination = 'id' in entry ? `${list}/${entry.id}` : list;
      const path = `${destination}/${entry.action}`;
      const field = page.locator(
        entry.channel === 'email' ? '#email-provider-label' : '#sms-label'
      );
      const form = page.getByRole('form').filter({ has: field });
      const cancel = form.getByRole('button', {
        name: providerText('admin.providers.cancel', locale),
        exact: true,
      });
      const back = page.getByRole('link', {
        name: providerText(
          entry.action === 'new' ? 'admin.providers.backToList' : 'admin.providers.backToDetail',
          locale
        ),
        exact: true,
      });
      const leave = page.getByRole('dialog', {
        name: formNavigationText('leaveDraftTitle', locale),
      });
      const keep = leave.getByRole('button', { name: formNavigationText('keepEditing', locale) });
      const discard = leave.getByRole('button', {
        name: formNavigationText('discardDraft', locale),
      });
      const value = locale === 'fa' ? 'اعلان‌های حساب کاربری' : 'Account update delivery';
      const transport = form.locator('#email-provider-transport');

      await page.goto(path);
      await expect(field).toBeEnabled();
      const initial = await field.inputValue();
      if (entry.mode === 'new Resend') {
        await transport.selectOption('resend');
        await cancel.click();
        await expect(keep).toBeFocused();
        await keep.click();
        await expect(transport).toHaveValue('resend');
      }
      await field.fill(value);
      if (entry.mode === 'new SMTP') {
        await form.locator('#email-provider-password').fill('fixture-password');
        await transport.selectOption('resend');
        await transport.selectOption('smtp');
        await expect(form.locator('#email-provider-password')).toHaveValue('');
      }
      await cancel.click();
      await expect(keep).toBeFocused();
      await keep.click();
      await expect(page).toHaveURL(path);
      await expect(field).toHaveValue(value);
      await back.click();
      await discard.click();
      await expect(page).toHaveURL(destination);
      await expect(field).toHaveCount(0);

      await page.goto(path);
      await expect(field).toHaveValue(initial);
      await cancel.click();
      await expect(page).toHaveURL(destination);
      await expect(leave).toHaveCount(0);
      expect(writes).toBe(0);
    });
  }
}

for (const locale of ['en', 'fa'] as const) {
  test(`SMS version copies keep mappings compact and reveal the invalid template (${locale})`, async ({
    page,
    baseURL,
  }) => {
    await setupCatalogueForms(page, locale, locale === 'fa');
    await page
      .context()
      .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'sms-copy-form-fixture' }]);
    const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
    const original = {
      id: 'source-sms',
      label: 'Customer SMS',
      transport: 'smsir',
      status: 'active',
      lastTestStatus: 'passed',
      createdAt: '2026-10-04T00:00:00Z',
      maskedConfig: {
        api_key: '********source',
        sender: '3000',
        timeout: 15,
        throughput_limit: 100,
        low_credit_threshold: 0,
        template_mappings: [
          { event_key: 'auth.otp', locale: 'en', template_id: '42', variables: { code: 'CODE' } },
          { event_key: 'auth.otp', locale: 'fa', template_id: '43', variables: { code: 'CODE' } },
        ],
      },
    };
    const draftLabel = `${original.label} · ${text('draft')}`;
    const providers = [
      original,
      { ...original, id: 'existing-sms-draft', label: draftLabel, status: 'draft' },
    ];
    const writes: Array<{ label: string; config: typeof original.maskedConfig }> = [];
    let challenged = false;
    await page.route('**/api/admin/sms-providers', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: providers });
      const body = route.request().postDataJSON();
      writes.push(body);
      if (!challenged) {
        challenged = true;
        return route.fulfill({ status: 403, json: { error: 'AUTHZ:STEP_UP_REQUIRED' } });
      }
      const draft = {
        ...original,
        id: 'copied-sms',
        status: 'draft',
        lastTestStatus: 'pending',
        label: body.label,
        maskedConfig: { ...body.config, api_key: '********copy' },
      };
      providers.push(draft);
      return route.fulfill({ json: draft });
    });
    await page.route('**/api/admin/sms-providers/template-event-keys', (route) =>
      route.fulfill({ json: ['auth.otp'] })
    );
    await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
      route.fulfill({ json: [] })
    );
    await page.goto('/admin/providers/sms/source-sms/duplicate');
    const form = page.getByRole('form', { name: text('clone'), exact: true });
    const originalTemplate = form.getByRole('textbox', {
      name: `${text('template')} 1`,
      exact: true,
      includeHidden: true,
    });
    const template = form.getByRole('textbox', {
      name: `${text('template')} 2`,
      exact: true,
      includeHidden: true,
    });
    const disclosure = template.locator('xpath=ancestor::details[1]').locator('summary');
    const key = form.locator('#sms-key');
    const save = form.locator('button[type=submit]');
    await expect(form.getByText(original.label, { exact: true })).toBeVisible();
    await expect(form.locator('#sms-label')).toHaveValue(
      `${draftLabel} ${new Intl.NumberFormat(locale).format(2)}`
    );
    await expect(form).toContainText(providerFormText('smsCopyDraftHelp', locale));
    await expect(key).toHaveValue('');
    await expect(key).toHaveAccessibleDescription(providerFormText('smsCopyKey', locale));
    await expect(originalTemplate).toBeHidden();
    await expect(template).toBeHidden();
    await expect(disclosure).toContainText('code → CODE');
    await form.getByRole('button', { name: text('addMapping'), exact: true }).click();
    await expect(
      form.getByRole('combobox', { name: `${text('event')} 3`, exact: true })
    ).toBeFocused();
    const removeMapping = form.getByRole('button', {
      name: `${text('remove')} ${text('event')} 3`,
      exact: true,
    });
    const actionBox = await removeMapping.boundingBox();
    const headerBox = await removeMapping
      .locator('xpath=ancestor::details[1]')
      .locator('summary')
      .boundingBox();
    expect(actionBox?.width).toBeGreaterThanOrEqual(44);
    expect(actionBox?.height).toBeGreaterThanOrEqual(44);
    expect(actionBox!.y).toBeGreaterThanOrEqual(headerBox!.y - 1);
    expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(
      headerBox!.y + headerBox!.height + 1
    );
    await removeMapping.click();
    await save.click();
    await expect(key).toBeFocused();
    const apiKey = 'test-key-for-new-version';
    await key.fill(apiKey);
    await expect(key).toHaveAccessibleDescription(providerFormText('credentialToSave', locale));
    await disclosure.click();
    await expect(template).toHaveValue('43');
    const language = form.getByRole('combobox', { name: `${text('language')} 2`, exact: true });
    await language.selectOption('en');
    await save.click();
    await expect(language).toBeFocused();
    await expect(language).toHaveAttribute('aria-invalid', 'true');
    await expect(language).toHaveAccessibleDescription(
      providerFormText('mappingDuplicateLanguage', locale)
    );
    await expect(language.locator('xpath=ancestor::details[1]').getByRole('alert')).toHaveText(
      providerFormText('mappingDuplicateLanguage', locale)
    );
    expect(writes).toEqual([]);
    await language.selectOption('fa');
    await template.fill('0');
    await disclosure.click();
    await save.click();
    await expect(template).toBeFocused();
    await expect(template).toHaveAttribute('aria-invalid', 'true');
    await expect(template).toHaveAccessibleDescription(
      `${providerFormText('smsTemplateHint', locale)} ${providerFormText('mappingTemplateInvalid', locale)}`
    );
    await expect(originalTemplate).toBeHidden();
    expect(writes).toEqual([]);
    await template.fill('51');
    await disclosure.click();
    const label = 'Customer SMS v2';
    await form.locator('#sms-label').fill(label);
    await save.click();
    const proposed = {
      label,
      config: {
        ...original.maskedConfig,
        api_key: apiKey,
        template_mappings: [
          original.maskedConfig.template_mappings[0],
          { ...original.maskedConfig.template_mappings[1], template_id: '51' },
        ],
      },
    };
    const dialog = page.getByRole('dialog');
    const review = dialog.getByTestId('provider-save-review');
    await expect(review.locator('dl').first().locator('dd')).toHaveText([
      label,
      original.label,
      proposed.config.sender,
      new Intl.NumberFormat(locale).format(2),
      providerSaveReviewText[locale].credentialEntered,
    ]);
    const comparison = review.locator('details').filter({
      has: page.getByText(providerSaveReviewText[locale].mappingChanges, { exact: true }),
    });
    await comparison.locator('summary').press('Enter');
    const editedMapping = comparison
      .locator('dl > div')
      .filter({ has: page.getByText(providerSaveReviewText[locale].savedValue, { exact: true }) });
    await expect(editedMapping.locator('bdi')).toHaveText(['43 code → CODE', '51 code → CODE']);
    await comparison.locator('summary').press('Enter');
    await expect(dialog).not.toContainText(apiKey);
    await expect(dialog).not.toContainText(original.maskedConfig.api_key);
    expect(writes).toEqual([proposed]);
    await dialog.getByRole('button', { name: t('team.cancel', locale), exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(key).toHaveValue(apiKey);
    await save.click();
    await expect(page).toHaveURL(/\/providers\/sms\/copied-sms$/);
    expect(writes).toEqual([proposed, proposed]);
  });
}

test('new SMTP drafts follow the chosen security default until a custom port is entered', async ({
  page,
}) => {
  await setupCatalogueForms(page, 'en', false);
  await page.route('**/api/admin/email-providers', (r) => r.fulfill({ json: [] }));
  await page.goto('/admin/providers/email/new');
  const port = page.locator('#email-provider-port');
  const security = page.locator('#email-provider-security');
  const timeout = page.locator('#email-provider-connectionTimeout');
  const timeouts = page.locator('details').filter({ has: timeout }).locator('summary');
  await expect(timeouts).toHaveAccessibleDescription('Connect 10 s · Command 15 s');
  await expect(timeout).toBeHidden();
  await expect(port).toHaveValue('587');
  await security.selectOption('TLS');
  await expect(port).toHaveValue('465');
  await security.selectOption('STARTTLS');
  await expect(port).toHaveValue('587');
  await port.fill('2525');
  await security.selectOption('TLS');
  await expect(port).toHaveValue('2525');
  await page.getByRole('button', { name: 'Use port 465' }).click();
  await expect(port).toHaveValue('465');
  await security.selectOption('STARTTLS');
  await expect(port).toHaveValue('465');
  await page.locator('#email-provider-label').fill('SMTP defaults');
  const host = page.locator('#email-provider-host');
  await host.fill('smtp.example.test');
  await expect(host).toHaveAccessibleDescription(providerFormText('hostHint', 'en'));
  await page.locator('#email-provider-fromEmail').fill('sender@example.test');
  await timeouts.press('Enter');
  await timeout.fill('601');
  await timeouts.click();
  await page.locator('form button[type=submit]').click();
  await expect(timeout).toBeFocused();
  await expect(timeout).toHaveAttribute('aria-invalid', 'true');
});

for (const locale of ['en', 'fa'] as const)
  for (const dark of [false, true]) {
    test(`provider linked feedback and retained drafts (${locale}, ${dark ? 'dark' : 'light'})`, async ({
      page,
      baseURL,
    }, info) => {
      await setupCatalogueForms(page, locale, dark);
      await page
        .context()
        .addCookies([{ url: baseURL!, name: 'barghsa_csrf', value: 'provider-forms-fixture' }]);
      let email = {
        id: 'email',
        transport: 'smtp',
        label: 'Saved email',
        status: 'draft',
        lastTestStatus: 'pending',
        maskedConfig: {
          host: 'smtp.example.test',
          port: 587,
          from_email: 'sender@example.test',
          security: 'STARTTLS',
          connection_timeout: 10,
          command_timeout: 15,
        },
      };
      let sms = {
        id: 'sms',
        transport: 'smsir',
        label: 'Saved SMS',
        status: 'draft',
        lastTestStatus: 'pending',
        createdAt: '2026-10-04T00:00:00Z',
        maskedConfig: {
          api_key: '********cret',
          sender: '3000',
          timeout: 15,
          throughput_limit: 100,
          low_credit_threshold: 0,
          template_mappings: [
            { event_key: 'auth.otp', template_id: '42', variables: { code: 'CODE' } },
          ],
        },
      };
      const emailWrites: unknown[] = [],
        smsWrites: unknown[] = [];
      let invalid = true;
      await page.route('**/api/admin/email-providers', (r) => r.fulfill({ json: [email] }));
      await page.route('**/api/admin/email-providers/email', (r) => {
        const body = r.request().postDataJSON();
        emailWrites.push(body);
        if (invalid)
          return r.fulfill({
            status: 400,
            json: { error: { fields: ['replyTo'], message: 'untrusted-secret' } },
          });
        email = {
          ...email,
          label: body.label,
          maskedConfig: { ...email.maskedConfig, ...body.config },
        };
        return r.fulfill({ json: email });
      });
      await page.route('**/api/admin/sms-providers', (r) => r.fulfill({ json: [sms] }));
      await page.route('**/api/admin/sms-providers/template-variable-choices', (route) =>
        route.fulfill({
          json: [
            { eventKey: 'auth.otp', locale: 'en', variables: ['code'] },
            { eventKey: 'auth.otp', locale: 'fa', variables: ['code'] },
          ],
        })
      );
      await page.route('**/api/admin/sms-providers/template-event-keys', (r) =>
        r.fulfill({ json: ['auth.otp'] })
      );
      await page.route('**/api/admin/sms-providers/sms', (r) => {
        const body = r.request().postDataJSON();
        smsWrites.push(body);
        sms = { ...sms, label: body.label, maskedConfig: { ...sms.maskedConfig, ...body.config } };
        return r.fulfill({ json: sms });
      });
      await page.goto('/admin/providers');
      const emailText = (key: string) => providerText(`admin.providers.${key}`, locale);
      await page.getByRole('link', { name: 'Saved email', exact: true }).click();
      await page.getByRole('link', { name: emailText('update.title'), exact: true }).click();
      const save = page.locator('main form button[type=submit]');
      await expect(save).toBeInViewport({ ratio: 0.99 });
      const password = page.locator('#email-provider-password');
      await expect(password).toHaveValue('');
      await expect(password).toHaveAccessibleDescription(
        providerFormText('smtpPasswordOptional', locale)
      );
      await password.fill('sample-draft-password');
      await expect(password).toHaveAccessibleDescription(
        providerFormText('credentialToSave', locale)
      );
      await password.clear();
      await expect(password).toHaveAccessibleDescription(
        providerFormText('smtpPasswordOptional', locale)
      );
      const port = page.locator('#email-provider-port');
      await expect(port).toHaveAttribute('aria-required', 'true');
      await page.locator('#email-provider-security').selectOption('TLS');
      await expect(port).toHaveValue('587');
      await expect(
        page.getByRole('button', {
          name: providerFormText('usePort', locale).replace('{port}', '465'),
        })
      ).toBeVisible();
      await page.locator('#email-provider-security').selectOption('STARTTLS');
      await expect(page.locator('#email-provider-transport')).toHaveAttribute(
        'aria-required',
        'true'
      );
      const emailLabel = page.locator('#email-provider-label');
      await expect(emailLabel).toHaveAttribute('aria-required', 'true');
      await expect(emailLabel).toHaveAccessibleName(emailText('label'));
      await port.fill('0');
      await page.locator('form button[type=submit]').click();
      await expect(port).toBeFocused();
      await expect(port).toHaveAttribute('aria-invalid', 'true');
      await expect(port).toHaveAccessibleName(emailText('field.port'));
      const portFeedback = providerFormText('port', locale);
      await expect(page.getByRole('alert').filter({ hasText: portFeedback })).toBeVisible();
      await expect(port).toHaveAccessibleDescription(portFeedback);
      expect(emailWrites).toHaveLength(0);
      const senderOptions = page.getByText(emailProviderEntryText('emailSenderOptions', locale), {
        exact: true,
      });
      const disclosureOffset = () =>
        senderOptions.evaluate((node) => {
          const form = node.closest('form')!;
          return node.getBoundingClientRect().top - form.getBoundingClientRect().top;
        });
      const beforeCorrection = await disclosureOffset();
      await port.fill(locale === 'fa' ? '۴۶۵' : '465');
      const replyTo = page.locator('#email-provider-replyTo');
      await expect(page.locator('#email-provider-fromEmail')).toBeVisible();
      await expect(replyTo).not.toBeVisible();
      await senderOptions.click();
      await expect(port).not.toHaveAttribute('aria-invalid', 'true');
      expect(await disclosureOffset()).toBeCloseTo(beforeCorrection, 0);
      await replyTo.fill('support@example.test');
      await senderOptions.click();
      await expect(replyTo).not.toBeVisible();
      const senderPreview = page.getByRole('region', {
        name: emailProviderEntryText('emailSenderPreview', locale),
        exact: true,
      });
      await expect(senderPreview.getByText('support@example.test', { exact: true })).toBeVisible();
      await page.locator('#email-provider-label').fill('Local email');
      await page.locator('form button[type=submit]').click();
      await expect(replyTo).toBeFocused();
      await expect(replyTo).toHaveValue('support@example.test');
      await expect(replyTo).toHaveAccessibleDescription(
        new RegExp(providerFormText('replyTo', locale))
      );
      await expect(page.locator('#email-provider-label')).toHaveValue('Local email');
      await expect(page.locator('form')).not.toContainText('untrusted-secret');
      if (locale === 'fa' && dark)
        await page
          .locator('form')
          .screenshot({ path: `/tmp/barghsa-provider-email-form-${info.project.name}.png` });
      invalid = false;
      await port.fill(locale === 'fa' ? '۴۶۵' : '465');
      await page.locator('form button[type=submit]').click();
      await expect(page.locator('#email-provider-label')).toHaveCount(0);
      expect(emailWrites).toHaveLength(2);
      expect(emailWrites[1]).toMatchObject({ config: { reply_to: 'support@example.test' } });
      await page.goto('/admin/providers/sms/sms/edit');
      await expect(save).toBeInViewport({ ratio: 0.99 });
      const text = (key: Parameters<typeof smsProviderText>[0]) => smsProviderText(key, locale);
      await expect(page.locator('#sms-key')).toHaveValue('');
      await expect(page.locator('#sms-key')).not.toHaveAttribute('aria-required', 'true');
      const timeout = page.locator('#sms-timeout');
      const limits = page.locator('details').filter({ has: timeout }).locator('summary');
      await expect(timeout).toBeHidden();
      await limits.click();
      await expect(timeout).toHaveAttribute('aria-required', 'true');
      await timeout.fill('301');
      await limits.click();
      await page.locator('form button[type=submit]').click();
      await expect(timeout).toBeFocused();
      expect(smsWrites).toHaveLength(0);
      await timeout.fill(locale === 'fa' ? '۲۵' : '25');
      const mapping = page.getByRole('textbox', { name: `${text('template')} 1`, exact: true });
      await expect(mapping).toHaveAttribute('aria-required', 'true');
      await mapping.fill('0');
      await page.locator('form button[type=submit]').click();
      const event = page.getByRole('combobox', { name: `${text('event')} 1`, exact: true });
      await expect(event).toHaveAttribute('aria-required', 'true');
      await expect(mapping).toBeFocused();
      await expect(mapping).toHaveAttribute('aria-invalid', 'true');
      expect(smsWrites).toHaveLength(0);
      await event.click();
      const options = page.getByRole('listbox').getByRole('option');
      await expect(options).toHaveCount(1);
      await expect(options.first()).toContainText(smsProviderEventLabel('auth.otp', locale));
      await event.press('Escape');
      await mapping.fill('42');
      await page.locator('#sms-label').fill('Local SMS');
      expect((await new AxeBuilder({ page }).include('form').analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true
      );
      await page.screenshot({
        path: `/tmp/barghsa-provider-forms-${locale}-${dark ? 'dark' : 'light'}-${info.project.name}.png`,
        fullPage: true,
      });
      await page.locator('form button[type=submit]').click();
      await expect(page.locator('#sms-key')).toHaveCount(0);
      expect(smsWrites).toHaveLength(1);
      expect((smsWrites[0] as { config: Record<string, unknown> }).config).not.toHaveProperty(
        'api_key'
      );
    });
  }
