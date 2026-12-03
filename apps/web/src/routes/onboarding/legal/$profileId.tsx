import { GeographyPicker, StreetAddressCount } from '../../../components/GeographyPicker.js';
import { CompanyRegistrationDateField } from '../../../components/CompanyRegistrationDateField.js';
import { Skeleton } from '@barghsa/ui';
import { useOnboardingForm } from '../../../hooks/useOnboardingForm.js';
import {
  OnboardingWizard,
  OnboardingProfileHeader,
  OnboardingReview,
  OnboardingSubmissionNotice,
} from '../../../components/OnboardingWizard.js';
import { useOnboardingSubmission } from '../../../hooks/useOnboardingSubmission.js';
import { useProfileContextRevision } from '../../../lib/profile-context.js';
import { wizardStepSearch } from '../../../lib/wizard-step.js';
import { useGeographyOptions } from '../../../hooks/useGeographyOptions.js';
import { GeographyLoadError } from '../../../components/GeographyLoadError.js';
import {
  recordFilePicker,
  recordFilePickerAction,
  recordFilePickerHelp,
} from '../../../components/RecordEditorLayout.js';
import { useNumberFormatting } from '../../../hooks/useNumberFormatting.js';
import { uploadLegalProfileDocument } from '../../../lib/invoice-bank-receipt-upload.js';
import { useOnboardingDraft } from '../../../hooks/useOnboardingDraft.js';
import { t } from '@barghsa/i18n/app';
import { companyUploadText } from '@barghsa/i18n/company-upload';
import { t as draftText } from '@barghsa/i18n/onboarding-drafts';
import { settingsDateEntryText } from '@barghsa/i18n/settings-forms';
import { normalizeProfileDigits, stripDigitSeparators } from '../../../lib/profile-digits.js';
import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { createFileRoute, useRouter, useParams } from '@tanstack/react-router';
import { useLocale } from '../../../hooks/useLocale.js';
import {
  STREET_ADDRESS_LIMIT,
  validateLegalNationalIdentifier,
  validatePostalCode,
  validateNationalId,
} from '@barghsa/shared/validation';
import {
  evaluateInvoiceBankReceiptClientFile,
  INVOICE_BANK_RECEIPT_FILE_ACCEPT,
} from '@barghsa/shared/finance/browser';
import { FileText, RotateCw, Trash2, UploadIcon, X } from 'lucide-react';
import {
  Button,
  Input,
  Label,
  NativeSelect,
  Textarea,
  cn,
  datePickerCalendarDate,
} from '@barghsa/ui';
import { addressesText } from '@barghsa/i18n/addresses';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';

export const Route = createFileRoute('/onboarding/legal/$profileId')({
  // Presentation-only input is bounded when the wizard component loads.
  validateSearch: (search): { step?: unknown } => ({ step: search.step }),
  component: LegalProfileFormPage,
});

interface FormErrors {
  representativeHonorific?: string | undefined;
  representativeFirstName?: string | undefined;
  representativeLastName?: string | undefined;
  representativeNationalId?: string | undefined;
  representativeProvinceId?: string | undefined;
  representativeCityId?: string | undefined;
  representativeFullAddress?: string | undefined;
  representativePostalCode?: string | undefined;

  legalName?: string | undefined;
  nationalIdentifier?: string | undefined;
  registrationNumber?: string | undefined;
  companyTypeId?: string | undefined;
  registrationDate?: string | undefined;
  economicCode?: string | undefined;
  officialPhone?: string | undefined;
  officialEmail?: string | undefined;
  officialProvinceId?: string | undefined;
  officialCityId?: string | undefined;
  officialFullAddress?: string | undefined;
  officialPostalCode?: string | undefined;
  representativeTitle?: string | undefined;
  representativeRelationship?: string | undefined;
}

const maximumDocuments = 5;
const companyAddressSources = [
  ['officialProvinceId', 'representativeProvinceId'],
  ['officialCityId', 'representativeCityId'],
  ['officialFullAddress', 'representativeFullAddress'],
  ['officialPostalCode', 'representativePostalCode'],
] as const;
const companyAddressFields = companyAddressSources.map(([field]) => field);
type CompanyUpload = { file: File; attempt: { verifiedKey?: string } };
type RejectedCompanyFile = {
  name: string;
  reason: Extract<ReturnType<typeof evaluateInvoiceBankReceiptClientFile>, { ok: false }>['reason'];
};

function documentList(value: string): Array<{ key: string; name: string }> {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (item): item is { key: string; name: string } =>
              !!item && typeof item.key === 'string' && typeof item.name === 'string'
          )
          .slice(0, maximumDocuments)
      : [];
  } catch {
    return [];
  }
}

function LegalProfileFormPage() {
  const { profileId } = useParams({ from: '/onboarding/legal/$profileId' });
  const { onboardingUserId } = Route.useRouteContext();
  const revision = useProfileContextRevision();
  return (
    <LegalProfileForm
      key={JSON.stringify([onboardingUserId, profileId, revision])}
      profileId={profileId}
    />
  );
}

function LegalProfileForm({ profileId }: { profileId: string }) {
  const router = useRouter();
  const { step = 1 } = wizardStepSearch(Route.useSearch(), 5);
  const changeStep = (step: number) =>
    router.navigate({
      to: '/onboarding/legal/$profileId',
      params: { profileId },
      search: { step },
    });
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const isRtl = locale === 'fa';

  const fields = useOnboardingForm(
    {
      documentKeys: '[]',
      representativeHonorific: '',
      representativeFirstName: '',
      representativeLastName: '',
      representativeNationalId: '',
      representativeProvinceId: '',
      representativeCityId: '',
      representativeFullAddress: '',
      representativePostalCode: '',
      representativeTitle: '',
      representativeRelationship: '',
      legalName: '',
      nationalIdentifier: '',
      registrationNumber: '',
      companyTypeId: '',
      registrationDate: '',
      economicCode: '',
      officialPhone: '',
      officialEmail: '',
      officialProvinceId: '',
      officialCityId: '',
      officialFullAddress: '',
      officialPostalCode: '',
    },
    (name, value) => validateField(name, value)
  );
  const { form, errors, touched } = fields;
  const representative = {
    representativeHonorific: fields.values.representativeHonorific ?? '',
    representativeFirstName: fields.values.representativeFirstName ?? '',
    representativeLastName: fields.values.representativeLastName ?? '',
    representativeNationalId: fields.values.representativeNationalId ?? '',
    representativeProvinceId: fields.values.representativeProvinceId ?? '',
    representativeCityId: fields.values.representativeCityId ?? '',
    representativeFullAddress: fields.values.representativeFullAddress ?? '',
    representativePostalCode: fields.values.representativePostalCode ?? '',
  };
  const setRepresentative = (
    update: typeof representative | ((previous: typeof representative) => typeof representative)
  ) => {
    const previous = {
      representativeHonorific: form.getValues('representativeHonorific') ?? '',
      representativeFirstName: form.getValues('representativeFirstName') ?? '',
      representativeLastName: form.getValues('representativeLastName') ?? '',
      representativeNationalId: form.getValues('representativeNationalId') ?? '',
      representativeProvinceId: form.getValues('representativeProvinceId') ?? '',
      representativeCityId: form.getValues('representativeCityId') ?? '',
      representativeFullAddress: form.getValues('representativeFullAddress') ?? '',
      representativePostalCode: form.getValues('representativePostalCode') ?? '',
    };
    const next = typeof update === 'function' ? update(previous) : update;
    for (const [name, value] of Object.entries(next)) fields.setField(name, value);
  };
  const [representativeTitle, setRepresentativeTitle] = fields.field('representativeTitle');
  const [representativeRelationship, setRepresentativeRelationship] = fields.field(
    'representativeRelationship'
  );
  const [legalName, setLegalName] = fields.field('legalName');
  const [nationalIdentifier, setNationalIdentifier] = fields.field('nationalIdentifier');
  const [registrationNumber, setRegistrationNumber] = fields.field('registrationNumber');
  const [companyTypeId, setCompanyTypeId] = fields.field('companyTypeId');
  const [registrationDate, setRegistrationDate] = fields.field('registrationDate');
  const [economicCode, setEconomicCode] = fields.field('economicCode');
  const [officialPhone, setOfficialPhone] = fields.field('officialPhone');
  const [officialEmail, setOfficialEmail] = fields.field('officialEmail');
  const [officialProvinceId, setOfficialProvinceId] = fields.field('officialProvinceId');
  const [officialCityId, setOfficialCityId] = fields.field('officialCityId');
  const [officialFullAddress, setOfficialFullAddress] = fields.field('officialFullAddress');
  const [officialPostalCode, setOfficialPostalCode] = fields.field('officialPostalCode');

  const provinceOptions = useGeographyOptions('/api/geography/provinces');
  const companyTypeOptions = useGeographyOptions('/api/geography/company-types');
  const cityOptions = useGeographyOptions(
    officialProvinceId
      ? `/api/geography/provinces/${encodeURIComponent(officialProvinceId)}/cities`
      : null,
    officialProvinceId || undefined
  );
  const representativeCityOptions = useGeographyOptions(
    representative.representativeProvinceId
      ? `/api/geography/provinces/${encodeURIComponent(representative.representativeProvinceId)}/cities`
      : null,
    representative.representativeProvinceId || undefined
  );
  const provinces = provinceOptions.options;
  const cities = cityOptions.options;
  const representativeCities = representativeCityOptions.options;
  const companyTypes = companyTypeOptions.options;
  const loadingCompanyTypes = companyTypeOptions.loading;
  const companyTypesError = companyTypeOptions.error;
  const fetchCompanyTypes = companyTypeOptions.retry;
  const geographyUnavailable = [
    provinceOptions,
    companyTypeOptions,
    cityOptions,
    representativeCityOptions,
  ].some((options) => options.loading || options.error);

  const [documentKeys] = fields.field('documentKeys');
  const documents = useMemo(() => documentList(documentKeys), [documentKeys]);
  const setDocuments = (
    update: typeof documents | ((previous: typeof documents) => typeof documents)
  ) => {
    const previous = documentList(form.getValues('documentKeys') ?? '[]');
    const next = typeof update === 'function' ? update(previous) : update;
    fields.setField('documentKeys', JSON.stringify(next));
  };
  const [uploading, setUploading] = useState(false);
  const documentInput = useRef<HTMLInputElement>(null);
  const uploadInFlight = useRef<AbortController | null>(null);
  const [failedUploads, setFailedUploads] = useState<CompanyUpload[]>([]);
  const [rejectedFiles, setRejectedFiles] = useState<RejectedCompanyFile[]>([]);
  const [documentCapacityError, setDocumentCapacityError] = useState(false);
  const [documentDrag, setDocumentDrag] = useState(false);
  useEffect(() => () => uploadInFlight.current?.abort(), []);
  const restoreDraft = useCallback(
    (data: Record<string, string>) => {
      if (
        Object.entries(data).every(
          ([key, value]) => !value || (key === 'documentKeys' && value === '[]')
        )
      )
        void router
          .navigate({
            to: '/onboarding/legal/$profileId',
            params: { profileId },
            search: { step: 1 },
            replace: true,
          })
          .catch(() => {});
      form.reset({
        documentKeys: JSON.stringify(documentList(data.documentKeys || '[]')),
        representativeHonorific: data.representativeHonorific ?? '',
        representativeFirstName: data.representativeFirstName ?? '',
        representativeLastName: data.representativeLastName ?? '',
        representativeNationalId: normalizeProfileDigits(data.representativeNationalId ?? ''),
        representativeProvinceId: data.representativeProvinceId ?? '',
        representativeCityId: data.representativeCityId ?? '',
        representativeFullAddress: data.representativeFullAddress ?? '',
        representativePostalCode: normalizeProfileDigits(data.representativePostalCode ?? ''),
        representativeTitle: data.representativeTitle ?? '',
        representativeRelationship: data.representativeRelationship ?? '',
        legalName: data.legalName ?? '',
        nationalIdentifier: normalizeProfileDigits(data.nationalIdentifier ?? ''),
        registrationNumber: data.registrationNumber ?? '',
        companyTypeId: data.companyTypeId ?? '',
        registrationDate: data.registrationDate ?? '',
        economicCode: data.economicCode ?? '',
        officialPhone: data.officialPhone ?? '',
        officialEmail: data.officialEmail ?? '',
        officialProvinceId: data.officialProvinceId ?? '',
        officialCityId: data.officialCityId ?? '',
        officialFullAddress: data.officialFullAddress ?? '',
        officialPostalCode: normalizeProfileDigits(data.officialPostalCode ?? ''),
      });
    },
    [router, profileId, form.reset]
  );
  const draft = useOnboardingDraft(
    profileId,
    {
      ...representative,
      documentKeys,
      legalName,
      nationalIdentifier,
      registrationNumber,
      companyTypeId,
      registrationDate,
      economicCode,
      officialPhone,
      officialEmail,
      officialProvinceId,
      officialCityId,
      officialFullAddress,
      officialPostalCode,
      representativeTitle,
      representativeRelationship,
    },
    restoreDraft
  );

  // ── Field-level validation ──────────────────────────────
  const validateField = useCallback(
    (field: string, value: string): string | undefined => {
      if (
        [
          'representativeHonorific',
          'representativeFirstName',
          'representativeLastName',
          'representativeNationalId',
          'representativeProvinceId',
          'representativeCityId',
          'representativeFullAddress',
          'representativePostalCode',
        ].includes(field)
      ) {
        if (field === 'representativeHonorific')
          return value.length > 50
            ? t('onboarding.individual.error.maxChars', locale).replace(
                '{count}',
                numbers.number(50)
              )
            : undefined;
        if (!value.trim()) return t('onboarding.individual.error.required', locale);
        if (field === 'representativeProvinceId' && !provinces.some((row) => row.id === value))
          return t('onboarding.individual.error.required', locale);
        if (
          field === 'representativeCityId' &&
          !representativeCities.some((row) => row.id === value)
        )
          return t('onboarding.individual.error.required', locale);
        if (field === 'representativeNationalId' && !validateNationalId(value.trim()))
          return t('onboarding.individual.error.invalidNationalId', locale);
        if (field === 'representativePostalCode' && !validatePostalCode(value.trim()))
          return t('onboarding.individual.error.invalidPostalCode', locale);
        const max = field === 'representativeFullAddress' ? STREET_ADDRESS_LIMIT : 100;
        return value.length > max
          ? t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(max)
            )
          : undefined;
      }
      switch (field) {
        case 'legalName':
          if (!value.trim()) return isRtl ? 'نام شخص حقوقی الزامی است' : 'Legal name is required';
          if (value.length > 200)
            return t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(200)
            );
          return undefined;
        case 'nationalIdentifier':
          if (!value.trim())
            return isRtl ? 'شناسه ملی الزامی است' : 'National identifier is required';
          if (!validateLegalNationalIdentifier(value.trim()))
            return isRtl
              ? 'شناسه ملی معتبر نیست (۱۱ رقم)'
              : 'Invalid national identifier (11 digits)';
          return undefined;
        case 'registrationNumber':
          if (!value.trim())
            return isRtl ? 'شماره ثبت الزامی است' : 'Registration number is required';
          if (value.length > 50)
            return t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(50)
            );
          return undefined;
        case 'companyTypeId':
          if (!value || !companyTypes.some((row) => row.id === value))
            return isRtl ? 'نوع شرکت الزامی است' : 'Company type is required';
          return undefined;
        case 'registrationDate':
          return value && !datePickerCalendarDate(value, 'Asia/Tehran')
            ? settingsDateEntryText[locale].invalid
            : undefined;
        case 'economicCode':
          return undefined; // optional
        case 'officialPhone':
          return undefined; // optional
        case 'officialEmail':
          if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
            return isRtl ? 'ایمیل معتبر نیست' : 'Invalid email format';
          return undefined;
        case 'officialProvinceId':
          return value && provinces.some((row) => row.id === value)
            ? undefined
            : t('onboarding.legal.required.province', locale);
        case 'officialCityId':
          return value && cities.some((row) => row.id === value)
            ? undefined
            : t('onboarding.legal.required.city', locale);
        case 'officialFullAddress':
          if (!value.trim()) return t('onboarding.legal.required.fullAddress', locale);
          if (value && value.length > STREET_ADDRESS_LIMIT)
            return t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(STREET_ADDRESS_LIMIT)
            );
          return undefined;
        case 'officialPostalCode':
          if (!value.trim()) return t('onboarding.legal.required.postalCode', locale);
          if (!validatePostalCode(value.trim()))
            return isRtl ? 'کد پستی معتبر نیست' : 'Invalid postal code';
          return undefined;
        case 'representativeTitle':
          if (!value.trim())
            return isRtl ? 'عنوان نماینده الزامی است' : 'Representative title is required';
          if (value.length > 100)
            return t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(100)
            );
          return undefined;
        case 'representativeRelationship':
          if (!value.trim())
            return isRtl ? 'نسبت نماینده الزامی است' : 'Representative relationship is required';
          if (value.length > 100)
            return t('onboarding.individual.error.maxChars', locale).replace(
              '{count}',
              numbers.number(100)
            );
          return undefined;
        default:
          return undefined;
      }
    },
    [isRtl, locale, numbers, provinces, cities, representativeCities, companyTypes]
  );

  const handleBlur = fields.blur;
  const values = fields.values;

  const submission = useOnboardingSubmission(profileId, 'LEGAL', draft);
  const { submitting } = submission;
  const locked = submitting || submission.unconfirmed;
  const canCopyRepresentativeAddress =
    draft.ready &&
    provinceOptions.ready &&
    representativeCityOptions.ready &&
    companyAddressSources.every(
      ([field, source]) => !values[field] && !validateField(source, representative[source])
    );

  function copyRepresentativeAddress() {
    if (
      !canCopyRepresentativeAddress ||
      companyAddressFields.some((field) => form.getValues(field))
    )
      return;
    for (const [field, source] of companyAddressSources) {
      form.setValue(field, representative[source], { shouldDirty: true });
    }
    form.clearErrors(companyAddressFields);
    form.setFocus('officialFullAddress');
  }

  async function handleSubmit() {
    if (geographyUnavailable || uploadInFlight.current) return;
    await submission.submit({
      documents: documents.map((document) => document.key),
      ...Object.fromEntries(
        Object.entries(representative).map(([key, value]) => [key, value.trim()])
      ),
      legalName: legalName.trim(),
      nationalIdentifier: nationalIdentifier.trim(),
      registrationNumber: registrationNumber.trim(),
      companyTypeId: companyTypeId || undefined,
      registrationDate: registrationDate || undefined,
      economicCode: economicCode.trim() || undefined,
      officialPhone: officialPhone.trim() || undefined,
      officialEmail: officialEmail.trim() || undefined,
      officialProvinceId: officialProvinceId || undefined,
      officialCityId: officialCityId || undefined,
      officialFullAddress: officialFullAddress.trim() || undefined,
      officialPostalCode: officialPostalCode.trim() || undefined,
      representativeTitle: representativeTitle.trim(),
      representativeRelationship: representativeRelationship.trim(),
    });
  }

  const uploadWord = (key: Parameters<typeof companyUploadText>[0]) =>
    companyUploadText(key, locale).replace('{limit}', numbers.number(maximumDocuments));
  const documentCapacityFull = documents.length + failedUploads.length >= maximumDocuments;

  async function uploadDocuments(batch: CompanyUpload[]) {
    if (uploadInFlight.current || locked || !draft.ready || !batch.length) return;
    const controller = new AbortController();
    uploadInFlight.current = controller;
    setUploading(true);
    try {
      for (const upload of batch) {
        const { file, attempt } = upload;
        const key = await uploadLegalProfileDocument(
          file,
          profileId,
          controller.signal,
          attempt
        ).catch(() => null);
        if (controller.signal.aborted) return;
        if (key) {
          setDocuments((previous) => [...previous, { key, name: file.name }]);
          setFailedUploads((previous) => previous.filter((item) => item !== upload));
        } else {
          setFailedUploads((previous) =>
            previous.includes(upload) ? previous : [...previous, upload]
          );
        }
      }
    } finally {
      uploadInFlight.current = null;
      if (!controller.signal.aborted) setUploading(false);
    }
  }
  function chooseDocuments(files: File[]) {
    if (uploadInFlight.current || locked || !draft.ready || !files.length) return;
    setRejectedFiles([]);
    if (documents.length + failedUploads.length + files.length > maximumDocuments) {
      setDocumentCapacityError(true);
      return;
    }
    setDocumentCapacityError(false);
    const batch: CompanyUpload[] = [];
    const rejected: RejectedCompanyFile[] = [];
    for (const file of files) {
      const validation = evaluateInvoiceBankReceiptClientFile(file);
      if (validation.ok) batch.push({ file, attempt: {} });
      else rejected.push({ name: file.name, reason: validation.reason });
    }
    setRejectedFiles(rejected);
    void uploadDocuments(batch);
  }
  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    chooseDocuments(files);
  }
  function removeDocument(index: number) {
    setDocuments((previous) => previous.filter((_, i) => i !== index));
    setDocumentCapacityError(false);
  }

  // ── Render helpers ──────────────────────────────────────
  function renderField(
    field: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    options?: {
      type?: string;
      required?: boolean;
      maxLength?: number;
      placeholder?: string;
      description?: string;
      inputMode?: 'text' | 'numeric' | 'email' | 'tel' | undefined;
      autoComplete?: string | undefined;
    }
  ) {
    const isTouched = touched[field];
    const error = errors[field as keyof FormErrors];

    return (
      <div className="min-w-0 space-y-1">
        <Label htmlFor={field}>
          {label}
          {options?.required && (
            <span aria-hidden="true" className="text-destructive ms-0.5">
              *
            </span>
          )}
        </Label>
        {field === 'representativeFullAddress' ? (
          <>
            <Textarea
              id={field}
              ref={form.register(field).ref}
              required
              aria-required="true"
              rows={2}
              dir="auto"
              autoComplete="section-representative street-address"
              value={value}
              onChange={(event) => onChange(event.target.value)}
              onBlur={() => handleBlur(field)}
              disabled={locked}
              aria-invalid={isTouched && !!error}
              aria-describedby={
                isTouched && error
                  ? `${field}-error ${field}-hint ${field}-count`
                  : `${field}-hint ${field}-count`
              }
              className="max-h-44 min-h-14 resize-y"
            />
            <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
              <p id={field + '-hint'}>{addressesText('streetExample', locale)}</p>
              <StreetAddressCount id={field + '-count'} length={value.length} locale={locale} />
            </div>
          </>
        ) : field === 'registrationDate' ? (
          <CompanyRegistrationDateField
            id={field}
            name={field}
            label={label}
            locale={locale}
            timezone="Asia/Tehran"
            numerals={numbers.number(1) === '1' ? 'latn' : 'arabext'}
            value={value}
            disabled={locked}
            inputRef={form.register(field).ref}
            aria-invalid={isTouched && !!error}
            aria-describedby={isTouched && error ? `${field}-error` : undefined}
            onBlur={() => handleBlur(field)}
            onChange={onChange}
          />
        ) : (
          <Input
            id={field}
            ref={form.register(field).ref}
            type={options?.type ?? 'text'}
            inputMode={options?.inputMode}
            dir={options?.inputMode === 'numeric' ? 'ltr' : undefined}
            autoComplete={options?.autoComplete}
            required={options?.required}
            aria-required={options?.required || undefined}
            maxLength={options?.maxLength}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={() => handleBlur(field)}
            disabled={locked}
            placeholder={options?.placeholder}
            aria-invalid={isTouched && !!error}
            aria-describedby={
              [isTouched && error && `${field}-error`, options?.description && `${field}-hint`]
                .filter(Boolean)
                .join(' ') || undefined
            }
          />
        )}
        {isTouched && error && (
          <p id={`${field}-error`} className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        {options?.description && (
          <p id={field + '-hint'} className="text-xs text-muted-foreground">
            {options.description}
          </p>
        )}
      </div>
    );
  }

  return (
    <div
      className="container mx-auto flex min-h-dvh items-start justify-center px-4 py-4 sm:py-8"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      <div className="w-full min-w-0 max-w-3xl">
        <OnboardingProfileHeader
          title={t('onboarding.legal.title', locale)}
          description={t('onboarding.legal.subtitle', locale)}
        />

        <OnboardingSubmissionNotice {...submission} />

        <GeographyLoadError
          {...provinceOptions}
          message={t('onboarding.individual.error.loadProvinces', locale)}
          locale={locale}
          testId="onboarding-provinces-retry"
        />
        <OnboardingWizard
          form={form}
          step={step}
          onStepChange={changeStep}
          working={uploading}
          draft={draft}
          submitting={submitting}
          disabled={uploading || submission.unconfirmed}
          onSubmit={handleSubmit}
          steps={[
            {
              label: t('onboarding.wizard.representative', locale),
              fields: [
                ...Object.keys(representative),
                'representativeTitle',
                'representativeRelationship',
              ],
              content: (
                <>
                  {' '}
                  <fieldset disabled={!draft.ready || locked}>
                    <legend className="mb-3 w-full border-b pb-2 text-base font-semibold">
                      {isRtl ? 'اطلاعات نماینده' : 'Authorized Representative'}
                    </legend>
                    <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                      {(
                        [
                          'representativeFirstName',
                          'representativeLastName',
                          'representativeNationalId',
                          'representativeHonorific',
                        ] as const
                      ).map((field) => (
                        <div key={field}>
                          {renderField(
                            field,
                            t(`onboarding.legal.${field}`, locale),
                            representative[field],
                            (value) =>
                              setRepresentative((prev) => ({
                                ...prev,
                                [field]:
                                  field === 'representativeNationalId'
                                    ? normalizeProfileDigits(stripDigitSeparators(value))
                                    : value,
                              })),
                            {
                              required: field !== 'representativeHonorific',
                              ...(field === 'representativeNationalId'
                                ? {
                                    inputMode: 'numeric',
                                    description: tSettingsForms('nationalIdHelp', locale),
                                  }
                                : { maxLength: field === 'representativeHonorific' ? 50 : 100 }),
                              autoComplete:
                                field === 'representativeFirstName'
                                  ? 'given-name'
                                  : field === 'representativeLastName'
                                    ? 'family-name'
                                    : field === 'representativeHonorific'
                                      ? 'honorific-prefix'
                                      : undefined,
                            }
                          )}
                        </div>
                      ))}
                      {renderField(
                        'representativeTitle',
                        isRtl ? 'عنوان/سمت نماینده' : 'Representative Title',
                        representativeTitle,
                        setRepresentativeTitle,
                        {
                          required: true,
                          maxLength: 100,
                          description: tSettingsForms('representativeRoleHelp', locale),
                        }
                      )}
                      {renderField(
                        'representativeRelationship',
                        isRtl ? 'نسبت/ارتباط نماینده' : 'Representative Relationship',
                        representativeRelationship,
                        setRepresentativeRelationship,
                        {
                          required: true,
                          maxLength: 100,
                          description: tSettingsForms('representativeRelationshipHelp', locale),
                        }
                      )}
                    </div>
                    <fieldset className="mt-4 space-y-3">
                      <legend className="mb-2 w-full border-t pt-3 text-sm font-semibold">
                        {t('onboarding.wizard.representativeAddress', locale)}
                      </legend>
                      <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                        {(['representativeProvinceId', 'representativeCityId'] as const).map(
                          (field) => (
                            <div key={field} className="min-w-0 space-y-1">
                              <Label htmlFor={field}>
                                {t(`onboarding.legal.${field}`, locale)}
                                <span aria-hidden="true" className="text-destructive ms-0.5">
                                  *
                                </span>
                              </Label>
                              <GeographyPicker
                                key={
                                  field === 'representativeCityId'
                                    ? representative.representativeProvinceId
                                    : field
                                }
                                kind={field === 'representativeCityId' ? 'city' : 'province'}
                                locale={locale}
                                id={field}
                                inputRef={form.register(field).ref}
                                selected={representative[field]}
                                options={
                                  field === 'representativeCityId'
                                    ? representativeCities
                                    : provinces
                                }
                                disabled={
                                  locked ||
                                  !(field === 'representativeCityId'
                                    ? representativeCityOptions.ready
                                    : provinceOptions.ready)
                                }
                                loading={
                                  field === 'representativeCityId'
                                    ? representativeCityOptions.loading
                                    : provinceOptions.loading
                                }
                                hasProvince={
                                  field !== 'representativeCityId' ||
                                  !!representative.representativeProvinceId
                                }
                                onChange={(id) =>
                                  setRepresentative((previous) =>
                                    previous[field] === id
                                      ? previous
                                      : {
                                          ...previous,
                                          [field]: id,
                                          ...(field === 'representativeProvinceId'
                                            ? { representativeCityId: '' }
                                            : {}),
                                        }
                                  )
                                }
                                onBlur={() => handleBlur(field)}
                                aria-invalid={touched[field] && !!errors[field]}
                                aria-describedby={
                                  touched[field] && errors[field] ? `${field}-error` : undefined
                                }
                              />
                              {field === 'representativeCityId' && (
                                <GeographyLoadError
                                  {...representativeCityOptions}
                                  message={t('onboarding.individual.error.loadCities', locale)}
                                  locale={locale}
                                  testId="onboarding-representative-cities-retry"
                                />
                              )}
                              {touched[field] && errors[field] && (
                                <p
                                  id={`${field}-error`}
                                  role="alert"
                                  className="text-sm text-destructive"
                                >
                                  {errors[field]}
                                </p>
                              )}
                            </div>
                          )
                        )}
                      </div>
                      <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.45fr)]">
                        {renderField(
                          'representativeFullAddress',
                          t('onboarding.legal.representativeFullAddress', locale),
                          representative.representativeFullAddress,
                          (value) =>
                            setRepresentative((previous) => ({
                              ...previous,
                              representativeFullAddress: value,
                            })),
                          { required: true }
                        )}
                        {renderField(
                          'representativePostalCode',
                          t('onboarding.legal.representativePostalCode', locale),
                          representative.representativePostalCode,
                          (value) =>
                            setRepresentative((previous) => ({
                              ...previous,
                              representativePostalCode: normalizeProfileDigits(
                                stripDigitSeparators(value)
                              ),
                            })),
                          {
                            required: true,
                            inputMode: 'numeric',
                            autoComplete: 'section-representative postal-code',
                            description: addressesText('postalCodeFormat', locale),
                          }
                        )}
                      </div>
                    </fieldset>
                  </fieldset>
                </>
              ),
            },
            {
              label: t('onboarding.wizard.company', locale),
              fields: [
                'legalName',
                'nationalIdentifier',
                'registrationNumber',
                'companyTypeId',
                'registrationDate',
                'economicCode',
                'officialPhone',
                'officialEmail',
              ],
              content: (
                <>
                  {' '}
                  <fieldset disabled={!draft.ready || locked}>
                    <legend className="mb-3 w-full border-b pb-2 text-base font-semibold">
                      {isRtl ? 'اطلاعات شخص حقوقی' : 'Legal Entity'}
                    </legend>
                    <div className="space-y-3">
                      {renderField(
                        'legalName',
                        isRtl ? 'نام شخص حقوقی' : 'Legal Name',
                        legalName,
                        setLegalName,
                        {
                          required: true,
                          maxLength: 200,
                          placeholder: isRtl ? 'نام شرکت را وارد کنید' : 'Enter company name',
                        }
                      )}

                      <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                        {renderField(
                          'nationalIdentifier',
                          isRtl ? 'شناسه ملی' : 'National Identifier',
                          nationalIdentifier,
                          (v) =>
                            setNationalIdentifier(normalizeProfileDigits(stripDigitSeparators(v))),
                          {
                            required: true,
                            inputMode: 'numeric',
                            description: tSettingsForms('nationalIdentifierHelp', locale),
                          }
                        )}
                        {renderField(
                          'registrationNumber',
                          isRtl ? 'شماره ثبت' : 'Registration Number',
                          registrationNumber,
                          setRegistrationNumber,
                          {
                            required: true,
                            maxLength: 50,
                            description: tSettingsForms('registrationNumberHelp', locale),
                          }
                        )}
                      </div>

                      <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                        {/* Company type (select) */}
                        <div className="min-w-0 space-y-1">
                          <Label htmlFor="companyTypeId">
                            {isRtl ? 'نوع شرکت' : 'Company Type'}
                            <span aria-hidden="true" className="text-destructive ms-0.5">
                              *
                            </span>
                          </Label>
                          {loadingCompanyTypes ? (
                            <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
                              <Skeleton className="h-6 w-20 shrink-0" />
                              {isRtl ? 'در حال بارگذاری...' : 'Loading...'}
                            </div>
                          ) : companyTypesError ? (
                            <div className="flex h-10 items-center gap-2 text-sm text-destructive">
                              <span>{isRtl ? 'خطا در بارگذاری' : 'Failed to load'}</span>
                              <button
                                type="button"
                                data-testid="onboarding-company-types-retry"
                                onClick={fetchCompanyTypes}
                                disabled={loadingCompanyTypes}
                                className="rounded border border-input px-2 py-1 text-xs hover:bg-muted"
                              >
                                {isRtl ? 'تلاش مجدد' : 'Retry'}
                              </button>
                            </div>
                          ) : (
                            <NativeSelect
                              id="companyTypeId"
                              aria-required="true"
                              ref={form.register('companyTypeId').ref}
                              value={companyTypeId}
                              onChange={(e) => setCompanyTypeId(e.target.value)}
                              onBlur={() => handleBlur('companyTypeId')}
                              disabled={locked}
                              className="w-full"
                              aria-invalid={touched.companyTypeId && !!errors.companyTypeId}
                              aria-describedby={
                                touched.companyTypeId && errors.companyTypeId
                                  ? 'companyTypeId-error'
                                  : undefined
                              }
                            >
                              <option value="">
                                {isRtl ? 'نوع شرکت را انتخاب کنید' : 'Select company type'}
                              </option>
                              {companyTypes.map((ct) => (
                                <option key={ct.id} value={ct.id}>
                                  {isRtl ? ct.nameFa : ct.nameEn}
                                </option>
                              ))}
                            </NativeSelect>
                          )}
                          {touched.companyTypeId && errors.companyTypeId && (
                            <p
                              id="companyTypeId-error"
                              className="text-sm text-destructive"
                              role="alert"
                            >
                              {errors.companyTypeId}
                            </p>
                          )}
                        </div>

                        {renderField(
                          'registrationDate',
                          t('onboarding.legal.registrationDate', locale),
                          registrationDate,
                          setRegistrationDate
                        )}
                      </div>

                      <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                        {renderField(
                          'economicCode',
                          isRtl ? 'کد اقتصادی' : 'Economic Code',
                          economicCode,
                          setEconomicCode,
                          {
                            placeholder: isRtl
                              ? 'کد اقتصادی (اختیاری)'
                              : 'Economic code (optional)',
                          }
                        )}
                        {renderField(
                          'officialPhone',
                          isRtl ? 'تلفن رسمی' : 'Official Phone',
                          officialPhone,
                          setOfficialPhone,
                          {
                            type: 'tel',
                            inputMode: 'tel',
                            placeholder: isRtl
                              ? 'تلفن رسمی (اختیاری)'
                              : 'Official phone (optional)',
                          }
                        )}
                      </div>

                      {renderField(
                        'officialEmail',
                        isRtl ? 'ایمیل رسمی' : 'Official Email',
                        officialEmail,
                        setOfficialEmail,
                        {
                          type: 'email',
                          inputMode: 'email',
                          placeholder: isRtl ? 'ایمیل رسمی (اختیاری)' : 'Official email (optional)',
                        }
                      )}
                    </div>
                  </fieldset>
                </>
              ),
            },
            {
              label: t('onboarding.wizard.address', locale),
              fields: companyAddressFields,
              content: (
                <>
                  {' '}
                  <fieldset disabled={!draft.ready || locked}>
                    <legend className="mb-3 w-full border-b pb-2 text-base font-semibold">
                      {isRtl ? 'آدرس رسمی' : 'Official Address'}
                    </legend>
                    {canCopyRepresentativeAddress && (
                      <div className="mb-3 flex min-w-0 flex-wrap items-center gap-2 rounded-lg border bg-muted/35 px-3 py-2">
                        <p className="min-w-0 flex-1 basis-44 space-y-0.5">
                          <span className="block text-xs text-muted-foreground">
                            {t('onboarding.wizard.representativeAddress', locale)}
                          </span>
                          <span dir="auto" className="line-clamp-2 text-sm wrap-anywhere">
                            {representative.representativeFullAddress}
                          </span>
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto min-h-11 max-w-full whitespace-normal"
                          onClick={copyRepresentativeAddress}
                        >
                          {draftText('copyRepresentativeAddress', locale)}
                        </Button>
                      </div>
                    )}

                    <div className="grid min-w-0 gap-x-4 gap-y-3 min-[380px]:grid-cols-2">
                      {/* Province */}
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor="officialProvinceId">
                          {isRtl ? 'استان' : 'Province'}
                          <span aria-hidden="true" className="text-destructive ms-0.5">
                            *
                          </span>
                        </Label>
                        <GeographyPicker
                          kind="province"
                          locale={locale}
                          id="officialProvinceId"
                          inputRef={form.register('officialProvinceId').ref}
                          selected={officialProvinceId}
                          options={provinces}
                          disabled={locked || !provinceOptions.ready}
                          loading={provinceOptions.loading}
                          onChange={(id) => {
                            if (id === officialProvinceId) return;
                            setOfficialProvinceId(id);
                            setOfficialCityId('');
                          }}
                          onBlur={() => handleBlur('officialProvinceId')}
                          aria-invalid={touched.officialProvinceId && !!errors.officialProvinceId}
                          aria-describedby={
                            touched.officialProvinceId && errors.officialProvinceId
                              ? 'officialProvinceId-error'
                              : undefined
                          }
                        />
                        {touched.officialProvinceId && errors.officialProvinceId && (
                          <p
                            id="officialProvinceId-error"
                            className="text-sm text-destructive"
                            role="alert"
                          >
                            {errors.officialProvinceId}
                          </p>
                        )}
                      </div>

                      {/* City */}
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor="officialCityId">
                          {isRtl ? 'شهر' : 'City'}
                          <span aria-hidden="true" className="text-destructive ms-0.5">
                            *
                          </span>
                        </Label>
                        <GeographyPicker
                          key={officialProvinceId}
                          kind="city"
                          locale={locale}
                          id="officialCityId"
                          inputRef={form.register('officialCityId').ref}
                          selected={officialCityId}
                          options={cities}
                          disabled={locked || !cityOptions.ready}
                          loading={cityOptions.loading}
                          hasProvince={!!officialProvinceId}
                          onChange={setOfficialCityId}
                          onBlur={() => handleBlur('officialCityId')}
                          aria-invalid={touched.officialCityId && !!errors.officialCityId}
                          aria-describedby={
                            touched.officialCityId && errors.officialCityId
                              ? 'officialCityId-error'
                              : undefined
                          }
                        />
                        <GeographyLoadError
                          {...cityOptions}
                          message={t('onboarding.individual.error.loadCities', locale)}
                          locale={locale}
                          testId="onboarding-official-cities-retry"
                        />
                        {touched.officialCityId && errors.officialCityId && (
                          <p
                            id="officialCityId-error"
                            className="text-sm text-destructive"
                            role="alert"
                          >
                            {errors.officialCityId}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.45fr)]">
                      {/* Full Address */}
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor="officialFullAddress">
                          {isRtl ? 'آدرس کامل' : 'Full Address'}
                          <span aria-hidden="true" className="text-destructive ms-0.5">
                            *
                          </span>
                        </Label>
                        <Textarea
                          id="officialFullAddress"
                          ref={form.register('officialFullAddress').ref}
                          required
                          aria-required="true"
                          rows={2}
                          value={officialFullAddress}
                          onChange={(e) => setOfficialFullAddress(e.target.value)}
                          onBlur={() => handleBlur('officialFullAddress')}
                          disabled={locked}
                          dir="auto"
                          autoComplete="section-company street-address"
                          className="max-h-44 min-h-14 resize-y"
                          aria-invalid={touched.officialFullAddress && !!errors.officialFullAddress}
                          aria-describedby={
                            touched.officialFullAddress && errors.officialFullAddress
                              ? 'officialFullAddress-error officialFullAddress-hint officialFullAddress-count'
                              : 'officialFullAddress-hint officialFullAddress-count'
                          }
                        />
                        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                          <p id="officialFullAddress-hint">
                            {addressesText('streetExample', locale)}
                          </p>
                          <StreetAddressCount
                            id="officialFullAddress-count"
                            length={officialFullAddress.length}
                            locale={locale}
                          />
                        </div>
                        {touched.officialFullAddress && errors.officialFullAddress && (
                          <p
                            id="officialFullAddress-error"
                            className="text-sm text-destructive"
                            role="alert"
                          >
                            {errors.officialFullAddress}
                          </p>
                        )}
                      </div>

                      {/* Postal Code */}
                      <div className="min-w-0 space-y-1">
                        <Label htmlFor="officialPostalCode">
                          {isRtl ? 'کد پستی' : 'Postal Code'}
                          <span aria-hidden="true" className="text-destructive ms-0.5">
                            *
                          </span>
                        </Label>
                        <Input
                          id="officialPostalCode"
                          dir="ltr"
                          autoComplete="section-company postal-code"
                          aria-required="true"
                          ref={form.register('officialPostalCode').ref}
                          type="text"
                          inputMode="numeric"
                          value={officialPostalCode}
                          onChange={(e) =>
                            setOfficialPostalCode(
                              normalizeProfileDigits(stripDigitSeparators(e.target.value))
                            )
                          }
                          onBlur={() => handleBlur('officialPostalCode')}
                          disabled={locked}
                          aria-invalid={touched.officialPostalCode && !!errors.officialPostalCode}
                          aria-describedby={
                            touched.officialPostalCode && errors.officialPostalCode
                              ? 'officialPostalCode-error'
                              : 'officialPostalCode-hint'
                          }
                        />
                        <div className="text-xs leading-4">
                          {touched.officialPostalCode && errors.officialPostalCode ? (
                            <p
                              id="officialPostalCode-error"
                              className="text-destructive"
                              role="alert"
                            >
                              {errors.officialPostalCode}
                            </p>
                          ) : (
                            <p id="officialPostalCode-hint" className="text-muted-foreground">
                              {addressesText('postalCodeFormat', locale)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </fieldset>
                </>
              ),
            },
            {
              label: t('onboarding.wizard.documents', locale),
              content: (
                <fieldset disabled={!draft.ready || locked} className="min-w-0 space-y-3">
                  <legend className="mb-3 w-full border-b pb-2 text-base font-semibold">
                    {uploadWord('title')}
                  </legend>
                  <p className="text-sm text-muted-foreground">
                    {t('onboarding.documents.optional', locale)}
                  </p>

                  <div
                    className={cn(recordFilePicker, documentDrag && 'border-primary bg-accent')}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (!locked && !uploading && !documentCapacityFull && draft.ready)
                        setDocumentDrag(true);
                    }}
                    onDragLeave={(event) => {
                      if (
                        !(event.relatedTarget instanceof Node) ||
                        !event.currentTarget.contains(event.relatedTarget)
                      )
                        setDocumentDrag(false);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDocumentDrag(false);
                      chooseDocuments(Array.from(event.dataTransfer.files));
                    }}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => documentInput.current?.click()}
                      disabled={uploading || documentCapacityFull}
                      className={recordFilePickerAction}
                      aria-describedby={
                        documentCapacityError || rejectedFiles.length
                          ? 'document-upload-rules document-selection-error'
                          : 'document-upload-rules'
                      }
                    >
                      <UploadIcon aria-hidden="true" className="size-4 shrink-0" />
                      {t('onboarding.documents.choose', locale)}
                    </Button>
                    <div
                      id="document-upload-rules"
                      className={cn(recordFilePickerHelp, 'basis-full sm:basis-20')}
                    >
                      <p>
                        {uploadWord(documentCapacityFull ? 'capacity' : 'max')}{' '}
                        {!documentCapacityFull && (
                          <span className="hidden [@media(pointer:fine)]:inline">
                            {t('onboarding.documents.dropHint', locale)}
                          </span>
                        )}
                      </p>
                      <p>{uploadWord('formats')}</p>
                    </div>
                    <input
                      ref={documentInput}
                      id="document-upload"
                      type="file"
                      hidden
                      multiple
                      accept={INVOICE_BANK_RECEIPT_FILE_ACCEPT}
                      onChange={handleFileChange}
                      disabled={uploading || documentCapacityFull}
                    />
                  </div>

                  {uploading && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {t('onboarding.documents.uploading', locale)}
                    </p>
                  )}
                  {(documentCapacityError || rejectedFiles.length > 0) && (
                    <div
                      id="document-selection-error"
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {documentCapacityError ? (
                        <p>{uploadWord('capacity')}</p>
                      ) : (
                        <ul className="space-y-1">
                          {rejectedFiles.map(({ name, reason }, index) => (
                            <li key={index} className="[overflow-wrap:anywhere]">
                              <bdi className="font-medium">{name}</bdi> · {uploadWord(reason)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {failedUploads.length > 0 && (
                    <div className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p role="alert" className="text-sm font-medium text-destructive">
                          {uploadWord('failed')}
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-border bg-card"
                          disabled={uploading}
                          onClick={() => void uploadDocuments(failedUploads)}
                        >
                          <RotateCw aria-hidden="true" /> {uploadWord('retry')}
                        </Button>
                      </div>
                      <ul className="mt-1 divide-y">
                        {failedUploads.map((upload, index) => (
                          <li
                            key={index}
                            className="flex items-center justify-between gap-2 text-sm"
                          >
                            <bdi className="min-w-0 [overflow-wrap:anywhere]">
                              {upload.file.name}
                            </bdi>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              disabled={uploading}
                              className="shrink-0"
                              aria-label={uploadWord('dismiss').replace('{name}', upload.file.name)}
                              onClick={() => {
                                setFailedUploads((previous) =>
                                  previous.filter((item) => item !== upload)
                                );
                                setDocumentCapacityError(false);
                              }}
                            >
                              <X aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {documents.length > 0 && (
                    <div className="space-y-1.5">
                      <p role="status" className="text-sm font-medium">
                        {uploadWord('count').replace('{count}', numbers.number(documents.length))}
                      </p>
                      <ul className="divide-y rounded-lg border bg-card">
                        {documents.map((doc, idx) => (
                          <li
                            key={`${doc.name}-${idx}`}
                            className="flex items-center justify-between gap-2 px-3 py-1 text-sm"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <FileText
                                aria-hidden="true"
                                className="size-4 shrink-0 text-muted-foreground"
                              />
                              <bdi className="min-w-0 [overflow-wrap:anywhere]">{doc.name}</bdi>
                            </span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => removeDocument(idx)}
                              disabled={locked || uploading}
                              className="text-destructive hover:text-destructive"
                              aria-label={t('onboarding.documents.remove', locale).replace(
                                '{name}',
                                doc.name
                              )}
                              title={t('onboarding.documents.remove', locale).replace(
                                '{name}',
                                doc.name
                              )}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </fieldset>
              ),
            },
            {
              label: t('onboarding.wizard.review', locale),
              content: ({ onEdit, disabled }) => (
                <OnboardingReview
                  onEdit={onEdit}
                  disabled={disabled}
                  sectionTitles={['representative', 'company', 'address', 'documents'].map((key) =>
                    t(`onboarding.wizard.${key}`, locale)
                  )}
                  rows={[
                    ...Object.entries(values)
                      .filter(([field]) => field !== 'documentKeys')
                      .map(([field, value]) => ({
                        step: field.startsWith('representative')
                          ? 1
                          : field.startsWith('official')
                            ? 3
                            : 2,
                        fullWidth: field.endsWith('FullAddress'),
                        label: t(`onboarding.legal.${field}`, locale),
                        value:
                          field === 'companyTypeId'
                            ? ((isRtl
                                ? companyTypes.find((p) => p.id === value)?.nameFa
                                : companyTypes.find((p) => p.id === value)?.nameEn) ?? '')
                            : field.endsWith('ProvinceId')
                              ? ((isRtl
                                  ? provinces.find((p) => p.id === value)?.nameFa
                                  : provinces.find((p) => p.id === value)?.nameEn) ?? '')
                              : field.endsWith('CityId')
                                ? ((isRtl
                                    ? [...cities, ...representativeCities].find(
                                        (p) => p.id === value
                                      )?.nameFa
                                    : [...cities, ...representativeCities].find(
                                        (p) => p.id === value
                                      )?.nameEn) ?? '')
                                : value,
                      })),
                    {
                      step: 4,
                      fullWidth: true,
                      label: t('onboarding.wizard.documents', locale),
                      value: documents.map((document) => document.name).join('\n'),
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
