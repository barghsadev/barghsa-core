import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { tSolar } from '@barghsa/i18n/solar';
import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { expect, test } from './coverage-fixture';
import { setupSolarDocumentForms } from './solar-document-review-form-fixture';
import { setupSolarPostalForms } from './solar-postal-form-fixture';

const savedDocuments = [
  { fa: 'تصویر سند مالکیت', en: 'Property deed copy' },
  { fa: 'مجوز نصب', en: 'Installation permit' },
  { fa: 'نقشه سقف', en: 'Roof plan' },
  { fa: 'قبض برق', en: 'Electricity bill' },
];

for (const locale of ['en', 'fa'] as const) {
  for (const editor of ['documents', 'postal'] as const) {
    test(`solar ${editor} guidance keeps or restores an unsent draft (${locale})`, async ({
      page,
    }) => {
      const postal = editor === 'postal';
      const dark = locale === 'fa';
      const { state } = postal
        ? await setupSolarPostalForms(page, locale, dark)
        : await setupSolarDocumentForms(page, locale, dark);
      if ('originals' in state.guidance) state.guidance.originals = structuredClone(savedDocuments);
      else state.guidance.suggestions = structuredClone(savedDocuments);
      const savedFa = state.guidance.fa;
      const savedEn = state.guidance.en;
      const path = '/admin/solar-requests/guidance' + (postal ? '/postal' : '');
      const queue = postal ? '/admin/solar-postal' : '/admin/solar-requests';
      const prefix = postal ? 'solar-postal-guidance' : 'solar-guidance';
      const copy = (key: string) => tSolar(key, locale);
      const nav = (key: Parameters<typeof formNavigationText>[0]) =>
        formNavigationText(key, locale);
      const staff = (key: Parameters<typeof tSolarStaffRecord>[0]) =>
        tSolarStaffRecord(key, locale);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(path);

      const form = page.getByRole('group', {
        name: copy(postal ? 'postalGuidance' : 'documentGuidance'),
        exact: true,
      });
      const fa = form.locator(`#${prefix}-fa`);
      const en = form.locator(`#${prefix}-en`);
      const firstDocument = form.locator(`#${prefix}-item-0-en`);
      const save = form.getByRole('button', {
        name: copy(postal ? 'postalSaveGuidance' : 'saveGuidance'),
        exact: true,
      });
      const restore = form.getByRole('button', {
        name: staff('restoreSavedGuidance'),
        exact: true,
      });
      const back = page.getByRole('link', {
        name: staff(postal ? 'backToPostal' : 'backToRequests'),
        exact: true,
      });
      const leave = page.getByRole('dialog', { name: nav('leaveDraftTitle'), exact: true });

      const number = (value: number) => new Intl.NumberFormat(locale).format(value);
      const count = (value: string, limit: number) =>
        `${number(value.trim().length)} / ${number(limit)}`;
      const instructionHelp = copy('documentGuidanceHelp');
      await expect(fa).toHaveAccessibleDescription(`${instructionHelp} ${count(savedFa, 4000)}`);
      await expect(en).toHaveAccessibleDescription(`${instructionHelp} ${count(savedEn, 4000)}`);
      await expect(form.getByText(copy('documentGuidanceHelp'), { exact: true })).toHaveCount(1);

      for (const [input, limit] of [
        [en, 4000],
        [firstDocument, 200],
        ...(postal
          ? ([
              [form.locator('#solar-postal-guidance-destination-address'), 2000],
              [form.locator('#solar-postal-guidance-contact-details'), 1000],
            ] as const)
          : []),
      ] as const) {
        const saved = await input.inputValue();
        const long = 'x'.repeat(limit + 1);
        await input.fill(long);
        await expect(input).toHaveValue(long);
        await expect(input).toHaveAttribute('aria-invalid', 'true');
        await expect(input.locator('..').getByRole('alert')).toHaveText(
          staff('guidanceFieldTooLong')
        );
        await input.fill('  ' + 'x'.repeat(limit) + '  ');
        await expect(input).not.toHaveAttribute('aria-invalid', 'true');
        await expect(input.locator('..').getByRole('alert')).toHaveCount(0);
        await input.fill(saved);
      }
      await firstDocument.fill('x'.repeat(201));
      await save.click();
      await expect(firstDocument).toBeFocused();
      expect(state.guidanceWrites).toEqual([]);
      await fa.fill('  لطفاً مدارک را بازبینی کنید.  ');
      await en.fill('  Check the documents before sending.  ');
      await firstDocument.fill('Different first document');
      await expect(save).toBeInViewport({ ratio: 0.99 });
      await expect(restore).toBeInViewport({ ratio: 0.99 });

      await back.click();
      const keep = leave.getByRole('button', { name: nav('keepEditing'), exact: true });
      await expect(keep).toBeFocused();
      await keep.press('Enter');
      await expect(fa).toHaveValue('  لطفاً مدارک را بازبینی کنید.  ');
      await expect(en).toHaveValue('  Check the documents before sending.  ');
      await expect(firstDocument).toHaveValue('Different first document');
      await restore.click();
      await expect(locale === 'fa' ? fa : en).toBeFocused();
      await expect(fa).toHaveValue(savedFa);
      await expect(en).toHaveValue(savedEn);
      await expect(firstDocument).toHaveValue(savedDocuments[0]!.en);
      await expect(restore).toHaveCount(0);

      await en.fill('An unfinished update');
      await back.click();
      await leave.getByRole('button', { name: nav('discardDraft'), exact: true }).click();
      await expect(page).toHaveURL(queue);
      await page
        .getByRole('link', {
          name: staff(postal ? 'editPostalGuidance' : 'editDocumentGuidance'),
          exact: true,
        })
        .click();
      await expect(en).toHaveValue(savedEn);
      await back.click();
      await expect(page).toHaveURL(queue);
      await expect(leave).toHaveCount(0);
      expect(state.guidanceWrites).toEqual([]);
    });
  }
}
