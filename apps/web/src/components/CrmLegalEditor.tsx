import { Fragment, lazy, Suspense, useId, useRef, useState, type RefObject } from 'react';
import { z } from 'zod';
import { useWizardForm as useDraftForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { Button, Input, Label, Textarea } from '@barghsa/ui';
import { tCrmForm as t } from '@barghsa/i18n/crm-forms';
import { loadingText } from '@barghsa/i18n/loading-feedback';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import {
  STREET_ADDRESS_LIMIT,
  validateNationalId,
  validatePostalCode,
} from '@barghsa/shared/validation';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useGeographyOptions } from '../hooks/useGeographyOptions.js';
import { normalizeProfileDigits, stripDigitSeparators } from '../lib/profile-digits.js';
import { GeographyLoadError } from './GeographyLoadError.js';
import { GeographyPicker, StreetAddressCount } from './GeographyPicker.js';
import type { LegalReviewRow } from './CrmLegalReviewDialog.js';
import { CompanyRegistrationDateField } from './CompanyRegistrationDateField.js';
import type { LegalInfo } from '../pages/CrmProfileDetail.js';
import { RecordEditorSection, recordEditorField, recordEditorGrid } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';

const CrmLegalReviewDialog = lazy(() => import('./CrmLegalReviewDialog.js'));

const specs = {
  registrationNumber: [50, 'text', false],
  companyTypeId: [100, 'select', false],
  registrationDate: [10, 'date', true],
  economicCode: [50, 'text', true],
  officialPhone: [30, 'tel', true],
  officialEmail: [254, 'email', true],
  officialProvinceId: [36, 'select', false],
  officialCityId: [36, 'select', false],
  officialFullAddress: [STREET_ADDRESS_LIMIT, 'textarea', false],
  officialPostalCode: [10, 'postal', false],
  representativeHonorific: [50, 'text', true],
  representativeFirstName: [100, 'text', false],
  representativeLastName: [100, 'text', false],
  representativeNationalId: [10, 'national', false],
  representativeTitle: [100, 'text', false],
  representativeRelationship: [100, 'text', false],
  representativeProvinceId: [36, 'select', false],
  representativeCityId: [36, 'select', false],
  representativeFullAddress: [STREET_ADDRESS_LIMIT, 'textarea', false],
  representativePostalCode: [10, 'postal', false],
} as const;
type Field = keyof typeof specs;
type Changes = Partial<Record<Field, string | null>>;
const sections = [
  [
    'crm.legal.registrationDetails',
    ['registrationNumber', 'companyTypeId', 'registrationDate', 'economicCode'],
  ],
  [
    'crm.legal.companyContact',
    [
      'officialPhone',
      'officialEmail',
      'officialProvinceId',
      'officialCityId',
      'officialFullAddress',
      'officialPostalCode',
    ],
  ],
  [
    'crm.legal.representativeDetails',
    [
      'representativeHonorific',
      'representativeFirstName',
      'representativeLastName',
      'representativeNationalId',
      'representativeTitle',
      'representativeRelationship',
    ],
  ],
  [
    'crm.legal.representativeAddress',
    [
      'representativeProvinceId',
      'representativeCityId',
      'representativeFullAddress',
      'representativePostalCode',
    ],
  ],
] as const satisfies readonly (readonly [string, readonly Field[]])[];
const fields: Field[] = sections.flatMap(([, fields]) => [...fields]);
const companyAddressSources = [
  ['officialProvinceId', 'representativeProvinceId'],
  ['officialCityId', 'representativeCityId'],
  ['officialFullAddress', 'representativeFullAddress'],
  ['officialPostalCode', 'representativePostalCode'],
] as const;
const companyAddressFields = companyAddressSources.map(([field]) => field);
const sectionId = (heading: (typeof sections)[number][0]) =>
  heading.replace('crm.legal.', 'crm-legal-');
const labelKey = (field: Field) =>
  field === 'companyTypeId' ? 'companyType' : field.replace(/(Province|City)Id$/, '$1');

type PendingLegalUpdate = {
  expectedUpdatedAt: string;
  companyName: string;
  changes: Changes;
  rows: LegalReviewRow[];
};

export function CrmLegalEditor({
  profileId,
  legalInfo,
  onCancel,
  onSaved,
  returnFocus,
  onDenied,
  onPendingChange,
}: {
  returnFocus: RefObject<HTMLButtonElement | null>;
  profileId: string;
  legalInfo: LegalInfo;
  onCancel: () => void;
  onSaved: (legalInfo: LegalInfo, updatedAt: string) => void;
  onDenied?: () => void;
  onPendingChange?: (value: boolean) => void;
}) {
  const locale = useLocale(),
    id = useId(),
    saveButton = useRef<HTMLButtonElement>(null);
  const numbers = useNumberFormatting(locale);
  const label = (field: Field) => t('crm.profile.field.' + labelKey(field), locale);
  const messages = Object.fromEntries(
    fields.map((field) => [field, t('crm.legal.invalid', locale).replace('{field}', label(field))])
  ) as Record<Field, string>;
  const draft = useDraftForm<Record<Field, string>>(
    z.record(z.enum(fields), z.string()).superRefine((values, context) => {
      for (const field of inspect(values).invalid)
        context.addIssue({ code: 'custom', path: [field], message: messages[field] });
    }),
    () =>
      Object.fromEntries(fields.map((key) => [key, legalInfo[key] ?? ''])) as Record<Field, string>
  );
  const values = draft.values;
  const errors = draft.errors;
  const onValidationError = useActionFieldErrors(
    draft.form,
    messages,
    t('crm.profile.error.generic', locale)
  );
  const [pending, setPending] = useState<PendingLegalUpdate | null>(null);
  const disabled = pending !== null || draft.form.formState.isSubmitting;
  const provinces = useGeographyOptions('/api/geography/provinces');
  const companies = useGeographyOptions('/api/geography/company-types');
  const sameProvince = values.officialProvinceId === values.representativeProvinceId;
  const separateOfficeProvince = sameProvince ? '' : values.officialProvinceId;
  const officeCities = useGeographyOptions(
    separateOfficeProvince
      ? '/api/geography/provinces/' + separateOfficeProvince + '/cities'
      : null,
    separateOfficeProvince || undefined
  );
  const representativeCities = useGeographyOptions(
    values.representativeProvinceId
      ? '/api/geography/provinces/' + values.representativeProvinceId + '/cities'
      : null,
    values.representativeProvinceId || undefined
  );
  const options = {
    companyTypeId: companies,
    officialProvinceId: provinces,
    officialCityId: sameProvince ? representativeCities : officeCities,
    representativeProvinceId: provinces,
    representativeCityId: representativeCities,
  };
  function display(field: Field, value: string) {
    const list = options[field as keyof typeof options];
    if (!list) return value;
    const name =
      list.options.find((row) => row.id === value) ??
      (value === legalInfo[field]
        ? legalInfo[(labelKey(field) + 'Name') as keyof LegalInfo]
        : null);
    return name && typeof name === 'object'
      ? locale === 'fa'
        ? name.nameFa
        : name.nameEn
      : t('crm.records.unknown', locale);
  }
  function change(field: Field, value: string) {
    if (values[field] === value) return;
    draft.field(field)[1](value);
    if (field === 'officialProvinceId') draft.field('officialCityId')[1]('');
    if (field === 'representativeProvinceId') draft.field('representativeCityId')[1]('');
  }
  const representativeStreet = values.representativeFullAddress.trim();
  const representativePostal = normalizeProfileDigits(values.representativePostalCode.trim());
  const canCopyRepresentativeAddress =
    companyAddressFields.every((field) => !values[field]) &&
    provinces.ready &&
    provinces.options.some((row) => row.id === values.representativeProvinceId) &&
    representativeCities.ready &&
    representativeCities.options.some((row) => row.id === values.representativeCityId) &&
    representativeStreet.length > 0 &&
    representativeStreet.length <= STREET_ADDRESS_LIMIT &&
    validatePostalCode(representativePostal);
  function copyRepresentativeAddress() {
    const current = draft.form.getValues();
    if (
      disabled ||
      !canCopyRepresentativeAddress ||
      companyAddressSources.some(
        ([field, source]) => current[field] || current[source] !== values[source]
      )
    )
      return;
    for (const [field, source] of companyAddressSources)
      draft.form.setValue(field, current[source], { shouldDirty: true });
    draft.form.clearErrors(companyAddressFields);
    draft.form.setFocus('officialFullAddress');
  }
  function inspect(values: Record<Field, string>) {
    const changes: Changes = {},
      invalid: Field[] = [];
    for (const field of fields) {
      if (values[field] === (legalInfo[field] ?? '')) continue;
      const [max, kind, nullable] = specs[field];
      let text = values[field].trim();
      if (kind === 'national' || kind === 'postal') text = normalizeProfileDigits(text);
      if (kind === 'email') text = text.toLowerCase();
      const value = nullable && !text ? null : text;
      if (value === (legalInfo[field] ?? null) || (!text && legalInfo[field] === null)) continue;
      changes[field] = value;
      const list = options[field as keyof typeof options];
      if (
        (!nullable && !text) ||
        text.length > max ||
        (text && kind === 'email' && !z.email().safeParse(text).success) ||
        (text &&
          kind === 'date' &&
          (!/^\d{4}-\d{2}-\d{2}$/.test(text) ||
            !Number.isFinite(Date.parse(text)) ||
            new Date(text).toISOString().slice(0, 10) !== text)) ||
        (kind === 'postal' && !validatePostalCode(text)) ||
        (kind === 'national' && !validateNationalId(text)) ||
        (list && (!list.ready || !list.options.some((row) => row.id === text)))
      )
        invalid.push(field);
    }
    return { changes, invalid };
  }
  const review = draft.form.handleSubmit((values) => {
    if (pending) return;
    const { changes } = inspect(values);
    const rows = Object.entries(changes).map(([key, after]) => {
      const field = key as Field;
      const before = legalInfo[field];
      return {
        field,
        label: label(field),
        before: before ? display(field, before) : null,
        after: after ? display(field, after) : null,
      };
    });
    if (rows.length)
      setPending({
        expectedUpdatedAt: legalInfo.updatedAt,
        companyName: legalInfo.legalName,
        changes,
        rows,
      });
  });
  async function saved(value: unknown) {
    if (!pending) throw new Error('Missing CRM legal update');
    const { verifiedLegalReceipt } = await import('./CrmLegalReviewDialog.js');
    const result = verifiedLegalReceipt(value, profileId, legalInfo, fields, pending.changes);
    onSaved(result.legalInfo, result.updatedAt);
  }
  function renderField(field: Field) {
    const [max, kind] = specs[field],
      fieldId = id + '-' + field,
      invalid = !!errors[field];
    const list = options[field as keyof typeof options];
    const binding = draft.bind(field);
    const value = values[field];
    const savedLabel = value && legalInfo[field] === value ? display(field, value) : undefined;
    const numeric = kind === 'national' || kind === 'postal';
    const inputType = kind === 'tel' || kind === 'email' ? kind : 'text';
    const help =
      kind === 'textarea'
        ? t('crm.address.fullExample', locale)
        : numeric
          ? tSettingsForms(kind === 'national' ? 'nationalIdHelp' : 'postalCodeHelp', locale)
          : null;
    const description =
      [help && fieldId + '-help', binding['aria-describedby']].filter(Boolean).join(' ') ||
      undefined;
    const inputProps = {
      ...binding,
      id: fieldId,
      value,
      onChange: (
        event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
      ) =>
        change(
          field,
          kind === 'postal' ? stripDigitSeparators(event.target.value) : event.target.value
        ),
    };
    const dependencyField =
      field === 'officialCityId'
        ? 'officialProvinceId'
        : field === 'representativeCityId'
          ? 'representativeProvinceId'
          : null;
    return (
      <div key={field} className={recordEditorField}>
        <Label htmlFor={fieldId}>{label(field)}</Label>
        {list ? (
          <>
            <GeographyPicker
              key={dependencyField ? values[dependencyField] : field}
              kind={
                field === 'companyTypeId' ? 'companyType' : dependencyField ? 'city' : 'province'
              }
              locale={locale}
              id={fieldId}
              inputRef={binding.ref}
              onBlur={binding.onBlur}
              aria-invalid={binding['aria-invalid']}
              aria-describedby={binding['aria-describedby']}
              options={list.options}
              selected={value}
              hasProvince={!dependencyField || !!values[dependencyField]}
              savedLabel={
                !dependencyField || values[dependencyField] === legalInfo[dependencyField]
                  ? savedLabel
                  : undefined
              }
              loading={list.loading}
              disabled={disabled || !list.ready}
              onChange={(value) => change(field, value)}
            />
            <GeographyLoadError
              {...list}
              locale={locale}
              message={t('crm.legal.optionsError', locale)}
              testId={'crm-legal-' + field + '-retry'}
            />
          </>
        ) : kind === 'date' ? (
          <CompanyRegistrationDateField
            id={fieldId}
            name={binding.name}
            label={label(field)}
            locale={locale}
            disabled={disabled}
            value={value}
            inputRef={binding.ref}
            aria-invalid={binding['aria-invalid']}
            aria-describedby={binding['aria-describedby']}
            onBlur={binding.onBlur}
            onChange={(value) => change(field, value)}
          />
        ) : kind === 'textarea' ? (
          <Textarea
            {...inputProps}
            aria-describedby={description}
            dir="auto"
            rows={2}
            className="max-h-44 min-h-14 resize-y"
          />
        ) : (
          <Input
            {...inputProps}
            aria-describedby={description}
            maxLength={kind === 'postal' ? undefined : max}
            dir={numeric || inputType !== 'text' ? 'ltr' : undefined}
            inputMode={numeric ? 'numeric' : undefined}
            autoComplete="off"
            type={inputType}
            className={help ? 'max-w-xs' : undefined}
          />
        )}
        {help && (
          <p
            id={fieldId + '-help'}
            className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground"
          >
            {help}
            {kind === 'textarea' && (
              <StreetAddressCount length={value.trim().length} locale={locale} />
            )}
          </p>
        )}
        {invalid && (
          <p id={draft.errorId(field)} role="alert" className="text-sm text-destructive">
            {errors[field]?.message}
          </p>
        )}
      </div>
    );
  }

  const edited = inspect(values).changes;
  const changedCount = Object.keys(edited).length;
  const changeSummary =
    changedCount === 0
      ? t('crm.legal.noChanges', locale)
      : changedCount === 1
        ? t('crm.legal.oneChangedField', locale)
        : t('crm.legal.changedFields', locale).replace('{count}', numbers.number(changedCount));

  const addressCopy = canCopyRepresentativeAddress && (
    <div className="col-span-full flex min-w-0 flex-wrap items-center gap-3 rounded-lg border bg-muted/35 px-3 py-2">
      <div className="min-w-0 flex-1 basis-44 space-y-0.5" id={id + '-address-source'}>
        <p className="text-xs text-muted-foreground">
          {t('crm.legal.representativeAddress', locale)}
        </p>
        <p dir="auto" className="text-sm wrap-anywhere">
          {representativeStreet}
        </p>
        <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          <bdi>{display('representativeProvinceId', values.representativeProvinceId)}</bdi>
          <bdi>{display('representativeCityId', values.representativeCityId)}</bdi>
          <bdi dir="ltr">{representativePostal}</bdi>
        </p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-auto min-h-11 max-w-full whitespace-normal"
        aria-describedby={id + '-address-source'}
        onClick={copyRepresentativeAddress}
      >
        {t('crm.legal.copyRepresentativeAddress', locale)}
      </Button>
    </div>
  );

  return (
    <>
      <form
        onSubmit={review}
        noValidate
        aria-label={t('crm.legal.edit', locale)}
        className={recordEditorFormSurface}
        onFocus={keepRecordFieldVisible}
      >
        <nav
          aria-label={t('crm.legal.formSections', locale)}
          className="grid grid-cols-2 gap-1.5 border-b p-3 sm:flex sm:flex-wrap sm:px-6"
        >
          {sections.map(([heading, sectionFields]) => {
            const count = sectionFields.filter((field) => field in edited).length;
            const title = t(heading, locale);
            const amount = count ? numbers.number(count) : '';
            return (
              <a
                key={heading}
                href={`#${sectionId(heading)}`}
                aria-label={
                  amount
                    ? `${title} (${t('crm.legal.editedCount', locale).replace('{count}', amount)})`
                    : undefined
                }
                className="inline-flex min-h-11 min-w-0 items-center justify-between gap-1.5 rounded-md bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-offset-2"
              >
                <span className="min-w-0 wrap-anywhere">{title}</span>
                {amount && (
                  <span
                    aria-hidden="true"
                    className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 tabular-nums text-primary"
                  >
                    {amount}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
        <fieldset disabled={disabled}>
          {sections.map(([heading, sectionFields], index) => (
            <RecordEditorSection
              key={heading}
              anchorId={sectionId(heading)}
              title={t(heading, locale)}
              {...(index === 0 ? { description: t('crm.legal.description', locale) } : {})}
            >
              <div className={recordEditorGrid}>
                {sectionFields.map((field) => (
                  <Fragment key={field}>
                    {field === 'officialProvinceId' && addressCopy}
                    {renderField(field)}
                  </Fragment>
                ))}
              </div>
            </RecordEditorSection>
          ))}
          <StickyRecordEditorActions
            secondary={
              <p aria-live="polite" className="text-xs text-muted-foreground">
                {changeSummary}
              </p>
            }
          >
            <Button type="button" variant="outline" onClick={onCancel}>
              {t('crm.profile.edit.cancel', locale)}
            </Button>
            <Button ref={saveButton} type="submit" disabled={changedCount === 0}>
              {t('crm.legal.reviewChanges', locale)}
            </Button>
          </StickyRecordEditorActions>
        </fieldset>
      </form>
      {pending && (
        <Suspense fallback={<p role="status">{loadingText('loading', locale)}</p>}>
          <CrmLegalReviewDialog
            profileId={profileId}
            companyName={pending.companyName}
            expectedUpdatedAt={pending.expectedUpdatedAt}
            changes={pending.changes}
            rows={pending.rows}
            sections={sections}
            finalFocus={() => saveButton.current ?? returnFocus.current}
            onClose={() => setPending(null)}
            onSuccess={saved}
            onValidationError={onValidationError}
            {...(onDenied ? { onDenied } : {})}
            {...(onPendingChange ? { onPendingChange } : {})}
          />
        </Suspense>
      )}
    </>
  );
}
