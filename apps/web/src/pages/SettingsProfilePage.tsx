import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordChangeReview, type ChangeReviewRow } from '../components/RecordChangeReview.js';

import { LegalProfileDocuments } from '../components/LegalProfileDocuments.js';
import { useCallback, useRef, useState } from 'react';
import { Link, useBlocker } from '@tanstack/react-router';

import { t, type Locale } from '@barghsa/i18n/crm';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { profileCorrectionText } from '@barghsa/i18n/profile-correction';
import { LockIcon, AlertCircleIcon, Loader2Icon } from 'lucide-react';
import {
  Button,
  buttonVariants,
  ListRefreshButton,
  Textarea,
  Input,
  Label,
  Alert,
  AlertTitle,
  AlertDescription,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@barghsa/ui';
import {
  Form,
  FormField,
  FormItem,
  FormControl,
  FormDescription,
  FormMessage,
} from '@barghsa/ui/form';
import { useProfileSettingsEditor } from '../hooks/useProfileSettingsEditor.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNavigation } from '../hooks/useNavigation.js';
import { addressesText } from '@barghsa/i18n/addresses';
import { stripDigitSeparators } from '../lib/profile-digits.js';
import { RecordEditorSection, recordEditorGrid } from '../components/RecordEditorLayout.js';
import { GeographyPicker, StreetAddressCount } from '../components/GeographyPicker.js';
import { GeographyLoadError } from '../components/GeographyLoadError.js';
import { CatalogueChoicePicker } from '../components/CatalogueChoicePicker.js';
import { useProfileContextReset } from '../lib/profile-context.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from '../components/StickyRecordEditorActions.js';
import { addressFormFields, profileCanEditIdentity } from '../lib/settings-form.js';
import { defaultProfileText } from './profile-default-text.js';

// ─── Types ────────────────────────────────────────────────────────────

// ─── Helpers ──────────────────────────────────────────────────────────

function getStatusBadge(status: string, locale: Locale): { label: string; variant: string } {
  switch (status) {
    case 'VERIFIED':
      return {
        label: locale === 'fa' ? 'تأیید شده' : 'Verified',
        variant: 'bg-success-soft text-success dark:bg-green-900/30 dark:text-green-400',
      };
    case 'ACTIVE':
      return {
        label: locale === 'fa' ? 'فعال' : 'Active',
        variant: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
      };
    case 'PENDING_VERIFICATION':
      return {
        label: t('crm.list.PENDING_VERIFICATION', locale),
        variant: 'bg-warning-soft text-warning dark:bg-yellow-900/30 dark:text-yellow-400',
      };
    case 'DRAFT':
      return {
        label: locale === 'fa' ? 'پیش‌نویس' : 'Draft',
        variant: 'bg-warning-soft text-warning dark:bg-yellow-900/30 dark:text-yellow-400',
      };
    case 'SUSPENDED':
      return {
        label: locale === 'fa' ? 'مسدود' : 'Suspended',
        variant: 'bg-danger-soft text-destructive dark:bg-red-900/30 dark:text-red-400',
      };
    default:
      return { label: status, variant: 'bg-muted text-foreground' };
  }
}

function VerifiedProfileNotice({
  locale,
  profileId,
  disabled,
}: {
  locale: Locale;
  profileId: string;
  disabled: boolean;
}) {
  const canRequest = useNavigation()?.paths.includes('/tickets');
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <p className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
        <LockIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        {canRequest
          ? profileCorrectionText('verifiedIdentityLocked', locale)
          : tSettingsForms('verifiedIdentity', locale)}
      </p>
      {canRequest && (
        <Link
          to="/tickets/new"
          search={{ identityCorrectionFor: profileId }}
          disabled={disabled}
          className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline underline-offset-4"
        >
          {profileCorrectionText('requestIdentityCorrection', locale)}
        </Link>
      )}
    </div>
  );
}

function LockedProfileIdentity({
  entries,
  locale,
  profileId,
  disabled,
}: {
  entries: ReadonlyArray<readonly [string, string | null | undefined]>;
  locale: Locale;
  profileId: string;
  disabled: boolean;
}) {
  return (
    <div
      data-slot="profile-locked-identity"
      className="space-y-3 rounded-lg bg-muted/50 px-3 py-3 text-sm"
    >
      <VerifiedProfileNotice locale={locale} profileId={profileId} disabled={disabled} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-3 sm:grid-cols-3">
        {entries.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="break-words font-medium">
              <bdi>{value?.trim() || t('settings.profile.notProvided', locale)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function SettingsProfilePage({ edit = true }: { edit?: boolean } = {}) {
  const locale = useLocale(),
    numbers = useNumberFormatting(locale),
    editor = useProfileSettingsEditor(locale, edit);
  const {
    profile,
    loading,
    error,
    denied,
    confirmOpen,
    saveReview,
    defaultProfileId,
    availableProfiles,
    defaultError,
    form,
    addressRequired,
    feedback,
    command,
    locked,
    copy,
    provinceOptions,
    cityOptions,
    fetchProfile,
    documentsDenied,
    changeDefault,
    prepareSave,
    change,
    cancelConfirmation,
    resetCapture,
  } = editor;
  const {
    title,
    firstName,
    lastName,
    nationalId,
    provinceId,
    cityId,
    legalName,
    nationalIdentifier,
    fullAddress,
    postalCode,
  } = editor.values;
  const profileDirty = form.formState.isDirty;
  const [pendingDefaultId, setPendingDefaultId] = useState<string | null>(null);
  const defaultField = useRef<HTMLElement>(null);
  const bindDefaultField = useCallback((node: HTMLElement | null) => {
    defaultField.current = node;
  }, []);
  const keepEditing = useRef<HTMLButtonElement>(null);
  useProfileContextReset(() => setPendingDefaultId(null));
  const correctionNavigation = useBlocker({
    shouldBlockFn: ({ next }) => edit && profileDirty && next.pathname === '/tickets/new',
    enableBeforeUnload: false,
    withResolver: true,
  });
  const saving = command.busy || form.formState.isSubmitting;
  const saveButton = useRef<HTMLButtonElement>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null);
  const profileChanges: ChangeReviewRow[] = [],
    addressChanges: ChangeReviewRow[] = [];
  for (const { field, saved, proposed } of saveReview ?? []) {
    const addressField = addressFormFields.some((key) => key === field);
    const labelKey =
      field === 'title'
        ? 'title.label'
        : field === 'provinceId'
          ? 'province'
          : field === 'cityId'
            ? 'city'
            : field;
    (addressField ? addressChanges : profileChanges).push({
      label: t(`settings.profile.${labelKey}`, locale),
      saved,
      proposed,
    });
  }
  const reviewCopy = {
    saved: t('crm.profile.edit.current', locale),
    proposed: t('crm.profile.edit.proposed', locale),
  };
  const provinces = provinceOptions.options,
    cities = cityOptions.options;
  const addressLookupPending =
    addressRequired && (!provinceOptions.ready || (!!provinceId && !cityOptions.ready));
  function recovery() {
    return (
      command.phase !== 'ready' && (
        <div role="alert" className="space-y-2">
          <p>
            {copy(command.error === 'confirmationMismatch' ? 'confirmationMismatch' : 'uncertain')}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              data-settings-recovery
              disabled={command.busy}
              onClick={() =>
                void (command.phase === 'confirmation'
                  ? command.refreshConfirmation()
                  : command.send())
              }
            >
              {copy(command.phase === 'confirmation' ? 'refreshConfirmation' : 'retryOriginal')}
            </Button>
            <Button
              type="button"
              data-settings-recovery
              variant="outline"
              disabled={command.busy}
              onClick={resetCapture}
            >
              {copy('resetCapture')}
            </Button>
          </div>
        </div>
      )
    );
  }
  // ── Render ──────────────────────────────────────────────────────────

  const isLegal = profile?.profileType === 'LEGAL';
  const isIdentityLocked =
    !!profile && (isLegal ? profile.status === 'VERIFIED' : !profileCanEditIdentity(profile));
  const savedMainAddress = profile?.addresses.find((address) => address.mainAddress);
  const displayName =
    profile?.displayName?.trim() ||
    profile?.title?.trim() ||
    (isLegal
      ? profile?.legalInfo?.legalName
      : [profile?.firstName, profile?.lastName].filter(Boolean).join(' ')) ||
    t('dashboard.profile.unnamed', locale);
  const profileType = t(`settings.profile.profileType.${isLegal ? 'LEGAL' : 'INDIVIDUAL'}`, locale);
  const badge = profile ? getStatusBadge(profile.status, locale) : null;
  const legalNameForDisplay = isLegal ? profile?.legalInfo?.legalName : null;
  const distinctLegalName = legalNameForDisplay === displayName ? null : legalNameForDisplay;

  const profileChoices = availableProfiles.map((item) => ({
    id: item.id,
    title:
      item.displayName?.trim() ||
      [item.title, item.firstName, item.lastName].filter(Boolean).join(' ') ||
      t('dashboard.profile.unnamed', locale),
    detail: t(`settings.profile.profileType.${item.profileType}`, locale),
    searchText: item.id,
  }));
  const profileNames = new Map<string, number>();
  for (const choice of profileChoices) {
    profileNames.set(choice.title, (profileNames.get(choice.title) ?? 0) + 1);
  }
  const defaultChoices = profileChoices.map((choice) => ({
    ...choice,
    ...((profileNames.get(choice.title) ?? 0) > 1 && { description: choice.id }),
  }));
  const pendingDefault = defaultChoices.find((choice) => choice.id === pendingDefaultId);
  const defaultCopy = defaultProfileText[locale];

  function selectDefault(id: string) {
    if (id === defaultProfileId || command.coordination.isLocked()) return;
    if (edit && profileDirty) setPendingDefaultId(id);
    else void changeDefault(id);
  }

  const defaultProfileControl = availableProfiles.length > 0 && (
    <section
      aria-labelledby="default-profile-title"
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <h2 id="default-profile-title" className="text-base font-semibold">
        <label htmlFor="settings-profile-switcher">
          {t('dashboard.profile.default.title', locale)}
        </label>
      </h2>
      <p id="settings-default-profile-help" className="text-sm text-muted-foreground">
        {defaultCopy.help}
      </p>
      <CatalogueChoicePicker
        id="settings-profile-switcher"
        locale={locale}
        options={defaultChoices}
        selected={defaultProfileId ?? ''}
        required={false}
        disabled={loading || locked}
        field={{ ref: bindDefaultField }}
        aria-describedby="settings-default-profile-help"
        labels={{
          search: defaultCopy.search,
          noMatches: defaultCopy.noMatches,
          empty: defaultCopy.noMatches,
          unavailable: t('dashboard.profile.unnamed', locale),
        }}
        onChange={selectDefault}
      />
      {defaultError && (
        <p role="alert" className="text-sm text-destructive">
          {defaultError}
        </p>
      )}
      {command.locked === 'default' && recovery()}
      <Dialog open={!!pendingDefault} onOpenChange={(open) => !open && setPendingDefaultId(null)}>
        <DialogContent
          dir={locale === 'fa' ? 'rtl' : 'ltr'}
          initialFocus={keepEditing}
          finalFocus={defaultField}
          className="max-h-[90dvh] overflow-y-auto"
          showCloseButton={false}
        >
          <DialogHeader>
            <DialogTitle>{defaultCopy.discardTitle}</DialogTitle>
            <DialogDescription>{defaultCopy.discardDescription}</DialogDescription>
          </DialogHeader>
          {pendingDefault && (
            <p className="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">
              <bdi className="block font-medium">{pendingDefault.title}</bdi>
              <bdi className="block text-muted-foreground">{pendingDefault.detail}</bdi>
              {pendingDefault.description && (
                <bdi className="block">{pendingDefault.description}</bdi>
              )}
            </p>
          )}
          <DialogFooter>
            <Button
              ref={keepEditing}
              type="button"
              variant="outline"
              onClick={() => setPendingDefaultId(null)}
            >
              {profileCorrectionText('keepEditingProfile', locale)}
            </Button>
            <Button
              type="button"
              disabled={locked || !pendingDefault}
              onClick={() => {
                setPendingDefaultId(null);
                if (pendingDefault) void changeDefault(pendingDefault.id);
              }}
            >
              {defaultCopy.discardAndSwitch}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );

  return (
    <div
      className="mx-auto max-w-2xl min-w-0 space-y-4"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      onClickCapture={(event) => {
        if (
          command.coordination.isLocked() &&
          !(
            event.target instanceof Element &&
            event.target.closest('[data-settings-recovery], [data-settings-confirm]')
          )
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onAuxClickCapture={(event) => {
        if (command.coordination.isLocked()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onChangeCapture={(event) => {
        if (command.coordination.isLocked()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          {edit && (
            <Link className="text-sm text-primary hover:underline" to="/settings/profile">
              {t('settings.profile.title', locale)}
            </Link>
          )}
          <h1 className="wrap-anywhere text-2xl font-semibold sm:text-3xl">
            {edit ? (
              copy('editProfile')
            ) : profile ? (
              <bdi>{displayName}</bdi>
            ) : (
              t('settings.profile.title', locale)
            )}
          </h1>
          {profile && badge && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {edit && <bdi className="font-medium">{displayName}</bdi>}
              <span className="text-muted-foreground">{profileType}</span>
              <span className={`rounded-full px-3 py-1 text-xs font-medium ${badge.variant}`}>
                {badge.label}
              </span>
            </div>
          )}
        </div>
        {!edit && !loading && profile && !denied && (
          <Link
            to="/settings/profile/edit"
            disabled={locked}
            className={buttonVariants({ className: 'min-h-11' })}
          >
            {copy('editProfile')}
          </Link>
        )}
      </header>

      {loading && <RecordDetailSkeleton label={t('settings.profile.loading', locale)} />}

      {/* Error */}
      {!loading && error && (
        <Alert variant="destructive">
          <AlertCircleIcon className="h-4 w-4" />
          <AlertTitle>{t('settings.security.error.title', locale)}</AlertTitle>
          <AlertDescription>
            {error}
            {!denied && (
              <Button
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => void fetchProfile(true)}
              >
                {copy('refreshProfile')}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Profile detail form */}
      {!edit && !loading && profile && (
        <div className="space-y-4">
          {(isIdentityLocked || distinctLegalName) && (
            <section className="space-y-3 rounded-xl border bg-card p-4">
              <h2 className="font-semibold">{t('settings.profile.identitySection', locale)}</h2>
              {distinctLegalName && (
                <dl>
                  <dt className="text-sm text-muted-foreground">
                    {t('settings.profile.legalName', locale)}
                  </dt>
                  <dd className="break-words font-medium">
                    <bdi>{distinctLegalName}</bdi>
                  </dd>
                </dl>
              )}
              {isIdentityLocked && (
                <VerifiedProfileNotice locale={locale} profileId={profile.id} disabled={locked} />
              )}
            </section>
          )}
          <section className="space-y-3 rounded-xl border bg-card p-4">
            <h2 className="font-semibold">{t('settings.profile.addressSection', locale)}</h2>
            {savedMainAddress && (
              <p className="break-words text-sm">
                <bdi>{savedMainAddress.fullAddress}</bdi>
              </p>
            )}
            <Link
              to="/settings/addresses"
              className="text-sm font-medium text-primary hover:underline"
            >
              {t('settings.addresses.title', locale)}
            </Link>
          </section>
          {isLegal && (
            <Link
              to="/documents"
              className="block w-fit text-sm font-medium text-primary hover:underline"
            >
              {copy('viewDocuments')}
            </Link>
          )}
        </div>
      )}
      {!edit && defaultProfileControl}
      {edit && !loading && profile && (
        <Form {...form}>
          <form
            ref={feedback.element}
            data-slot="settings-profile-form"
            noValidate
            aria-label={t('settings.profile.save', locale)}
            onSubmit={(event) => void prepareSave(event)}
            onFocus={keepRecordFieldVisible}
            className={`${recordEditorFormSurface} [&_[data-slot=form-message]]:min-h-4 [&_[data-slot=form-message]]:text-xs [&_[data-slot=form-message]]:leading-4`}
          >
            <RecordEditorSection title={copy('profileDetails')}>
              <div className="max-w-xs space-y-1">
                <Label htmlFor="profile-title" className="text-xs">
                  {t('settings.profile.title.label', locale)}
                </Label>

                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem id="profile-title">
                      <FormControl>
                        <Input
                          {...field}
                          id="profile-title"
                          disabled={locked}
                          dir={title ? 'auto' : undefined}
                          value={title}
                          onChange={(e) => change('title', e.target.value)}
                          className="text-sm"
                        />
                      </FormControl>
                      <FormDescription className="text-xs">
                        {copy(isLegal ? 'companyTitleHelp' : 'personalTitleHelp')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </RecordEditorSection>

            {/* Legal entity identity */}
            {isLegal && profile.legalInfo && (
              <RecordEditorSection title={copy('companyDetails')}>
                {isIdentityLocked ? (
                  <LockedProfileIdentity
                    locale={locale}
                    profileId={profile.id}
                    disabled={locked}
                    entries={[
                      [t('settings.profile.legalName', locale), profile.legalInfo.legalName],
                      [
                        t('settings.profile.nationalIdentifier', locale),
                        profile.legalInfo.nationalIdentifier,
                      ],
                      [copy('registrationNumber'), profile.legalInfo.registrationNumber],
                    ]}
                  />
                ) : (
                  <>
                    <div className={recordEditorGrid}>
                      <div className="space-y-1.5">
                        <Label htmlFor="profile-legalName" className="text-xs">
                          {t('settings.profile.legalName', locale)}
                        </Label>

                        <FormField
                          control={form.control}
                          name="legalName"
                          render={({ field }) => (
                            <FormItem id="profile-legalName">
                              <FormControl>
                                <Input
                                  {...field}
                                  id="profile-legalName"
                                  value={legalName}
                                  onChange={(event) => change('legalName', event.target.value)}
                                  disabled={locked}
                                />
                              </FormControl>
                              <FormMessage reserveSpace />
                            </FormItem>
                          )}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="profile-nationalIdentifier" className="text-xs">
                          {t('settings.profile.nationalIdentifier', locale)}
                        </Label>

                        <FormField
                          control={form.control}
                          name="nationalIdentifier"
                          render={({ field }) => (
                            <FormItem id="profile-nationalIdentifier" className="max-w-xs">
                              <FormControl>
                                <Input
                                  {...field}
                                  id="profile-nationalIdentifier"
                                  dir="ltr"
                                  inputMode="numeric"
                                  value={nationalIdentifier}
                                  onChange={(event) =>
                                    change(
                                      'nationalIdentifier',
                                      stripDigitSeparators(event.target.value)
                                    )
                                  }
                                  disabled={locked}
                                />
                              </FormControl>
                              <FormDescription className="text-xs">
                                {copy('nationalIdentifierHelp')}
                              </FormDescription>
                              <FormMessage reserveSpace />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                    {profile.legalInfo.registrationNumber && (
                      <dl className="flex flex-wrap items-baseline gap-x-2 text-sm">
                        <dt className="text-muted-foreground">{copy('registrationNumber')}</dt>
                        <dd>
                          <bdi>{profile.legalInfo.registrationNumber}</bdi>
                        </dd>
                      </dl>
                    )}
                  </>
                )}
              </RecordEditorSection>
            )}

            {/* Identity section */}
            {!isLegal && (
              <RecordEditorSection
                title={t('settings.profile.identitySection', locale)}
                description={
                  isIdentityLocked ? '' : t('settings.profile.identityDescription', locale)
                }
              >
                {isIdentityLocked ? (
                  <LockedProfileIdentity
                    locale={locale}
                    profileId={profile.id}
                    disabled={locked}
                    entries={[
                      [t('settings.profile.firstName', locale), profile.firstName],
                      [t('settings.profile.lastName', locale), profile.lastName],
                      [t('settings.profile.nationalId', locale), profile.nationalId],
                    ]}
                  />
                ) : (
                  <>
                    <div className={recordEditorGrid}>
                      {/* First name */}
                      <div className="space-y-1.5">
                        <Label htmlFor="profile-first-name" className="text-xs">
                          {t('settings.profile.firstName', locale)}
                        </Label>

                        <FormField
                          control={form.control}
                          name="firstName"
                          render={({ field }) => (
                            <FormItem id="profile-first-name">
                              <FormControl>
                                <Input
                                  {...field}
                                  id="profile-first-name"
                                  autoComplete="given-name"
                                  value={firstName}
                                  onChange={(e) => change('firstName', e.target.value)}
                                  disabled={locked}
                                  className="text-sm"
                                />
                              </FormControl>
                              <FormMessage reserveSpace />
                            </FormItem>
                          )}
                        />
                      </div>

                      {/* Last name */}
                      <div className="space-y-1.5">
                        <Label htmlFor="profile-last-name" className="text-xs">
                          {t('settings.profile.lastName', locale)}
                        </Label>

                        <FormField
                          control={form.control}
                          name="lastName"
                          render={({ field }) => (
                            <FormItem id="profile-last-name">
                              <FormControl>
                                <Input
                                  {...field}
                                  id="profile-last-name"
                                  autoComplete="family-name"
                                  value={lastName}
                                  onChange={(e) => change('lastName', e.target.value)}
                                  disabled={locked}
                                  className="text-sm"
                                />
                              </FormControl>
                              <FormMessage reserveSpace />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>

                    {/* National ID */}
                    <div className="space-y-1.5 max-w-xs">
                      <Label htmlFor="profile-national-id" className="text-xs">
                        {t('settings.profile.nationalId', locale)}
                      </Label>

                      <FormField
                        control={form.control}
                        name="nationalId"
                        render={({ field }) => (
                          <FormItem id="profile-national-id">
                            <FormControl>
                              <Input
                                {...field}
                                id="profile-national-id"
                                dir="ltr"
                                inputMode="numeric"
                                value={nationalId}
                                onChange={(e) =>
                                  change('nationalId', stripDigitSeparators(e.target.value))
                                }
                                disabled={locked}
                                className="text-sm"
                              />
                            </FormControl>
                            <FormDescription className="text-xs">
                              {copy('nationalIdHelp')}
                            </FormDescription>
                            <FormMessage reserveSpace />
                          </FormItem>
                        )}
                      />
                    </div>
                  </>
                )}
              </RecordEditorSection>
            )}

            <RecordEditorSection
              title={t('settings.profile.addressSection', locale)}
              description={copy('mainAddressDescription')}
            >
              <div className={recordEditorGrid}>
                {/* Province */}
                <div className="space-y-1.5">
                  <Label htmlFor="profile-province" className="text-xs">
                    {t('settings.profile.province', locale)}
                  </Label>

                  <FormField
                    control={form.control}
                    name="provinceId"
                    render={({ field }) => (
                      <FormItem id="profile-province">
                        <FormControl>
                          <GeographyPicker
                            kind="province"
                            locale={locale}
                            id="profile-province"
                            options={provinces}
                            selected={provinceId}
                            savedLabel={
                              savedMainAddress?.provinceId === provinceId
                                ? (locale === 'fa'
                                    ? savedMainAddress?.provinceNameFa
                                    : savedMainAddress?.provinceNameEn) ||
                                  t('settings.addresses.unknownProvince', locale)
                                : undefined
                            }
                            required={addressRequired}
                            loading={provinceOptions.loading}
                            disabled={locked || saving || !provinceOptions.ready}
                            aria-describedby={
                              provinceOptions.error ? 'profile-province-lookup-error' : undefined
                            }
                            inputRef={field.ref}
                            onBlur={field.onBlur}
                            onChange={(id) => {
                              if (id === provinceId) return;
                              change('provinceId', id);
                              change('cityId', '');
                            }}
                          />
                        </FormControl>
                        <GeographyLoadError
                          {...provinceOptions}
                          locale={locale}
                          fieldId="profile-province"
                          testId="profile-province-retry"
                          message={t('settings.addresses.error.loadProvinces', locale)}
                          retryLabel={t('settings.addresses.retry', locale)}
                          disabled={locked || saving}
                          retry={() => {
                            if (!command.coordination.isLocked()) provinceOptions.retry();
                          }}
                        />
                        <FormMessage reserveSpace={!provinceOptions.error} />
                      </FormItem>
                    )}
                  />
                </div>

                {/* City */}
                <div className="space-y-1.5">
                  <Label htmlFor="profile-city" className="text-xs">
                    {t('settings.profile.city', locale)}
                  </Label>

                  <FormField
                    control={form.control}
                    name="cityId"
                    render={({ field }) => (
                      <FormItem id="profile-city">
                        <FormControl>
                          <GeographyPicker
                            key={provinceId}
                            kind="city"
                            locale={locale}
                            id="profile-city"
                            options={cities}
                            selected={cityId}
                            hasProvince={!!provinceId}
                            required={addressRequired}
                            loading={cityOptions.loading}
                            savedLabel={
                              savedMainAddress?.provinceId === provinceId &&
                              savedMainAddress.cityId === cityId
                                ? (locale === 'fa'
                                    ? savedMainAddress.cityNameFa
                                    : savedMainAddress.cityNameEn) ||
                                  t('settings.addresses.unknownCity', locale)
                                : undefined
                            }
                            inputRef={field.ref}
                            onBlur={field.onBlur}
                            onChange={(id) => change('cityId', id)}
                            disabled={locked || saving || !cityOptions.ready}
                            aria-describedby={
                              cityOptions.error ? 'profile-city-lookup-error' : undefined
                            }
                          />
                        </FormControl>
                        <GeographyLoadError
                          key={provinceId}
                          {...cityOptions}
                          locale={locale}
                          fieldId="profile-city"
                          testId="profile-city-retry"
                          message={t('settings.addresses.error.loadCities', locale)}
                          retryLabel={t('settings.addresses.retry', locale)}
                          disabled={locked || saving}
                          retry={() => {
                            if (!command.coordination.isLocked()) cityOptions.retry();
                          }}
                        />
                        <FormMessage reserveSpace={!cityOptions.error} />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.45fr)]">
                {/* Full address */}
                <div className="space-y-1.5">
                  <Label htmlFor="profile-address" className="text-xs">
                    {t('settings.profile.fullAddress', locale)}
                  </Label>

                  <FormField
                    control={form.control}
                    name="fullAddress"
                    render={({ field }) => (
                      <FormItem id="profile-address">
                        <FormControl>
                          <Textarea
                            {...field}
                            id="profile-address"
                            aria-required={addressRequired || undefined}
                            disabled={locked}
                            value={fullAddress}
                            onChange={(e) => change('fullAddress', e.target.value)}
                            rows={2}
                            autoComplete="street-address"
                            className="max-h-44 min-h-14 resize-y"
                            dir="auto"
                          />
                        </FormControl>
                        <FormDescription className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                          <span>{addressesText('streetExample', locale)}</span>
                          <StreetAddressCount length={fullAddress.trim().length} locale={locale} />
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Postal code */}
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="profile-postal-code" className="text-xs">
                    {t('settings.profile.postalCode', locale)}
                  </Label>

                  <FormField
                    control={form.control}
                    name="postalCode"
                    render={({ field }) => (
                      <FormItem id="profile-postal-code">
                        <FormControl>
                          <Input
                            {...field}
                            id="profile-postal-code"
                            dir="ltr"
                            inputMode="numeric"
                            autoComplete="postal-code"
                            placeholder={t('settings.addresses.form.postalCodePlaceholder', locale)}
                            aria-required={addressRequired || undefined}
                            disabled={locked}
                            value={postalCode}
                            onChange={(e) =>
                              change('postalCode', stripDigitSeparators(e.target.value))
                            }
                            className="text-sm"
                          />
                        </FormControl>
                        <FormDescription className="text-xs">
                          {copy('postalCodeHelp')}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
              {/* Address history */}
              {profile.addresses.length > 1 && (
                <div className="pt-2 border-t">
                  <p className="text-xs text-muted-foreground mb-2">
                    {locale === 'fa'
                      ? `تعداد کل آدرس‌ها: ${numbers.number(profile.addresses.length)}`
                      : `Total addresses: ${numbers.number(profile.addresses.length)}`}
                  </p>
                </div>
              )}
              {form.formState.errors.root && <p role="alert">{copy('validationUnavailable')}</p>}
            </RecordEditorSection>
            <StickyRecordEditorActions
              secondary={
                <ListRefreshButton
                  label={copy('refreshProfile')}
                  disabled={locked}
                  onClick={() => void fetchProfile(true)}
                />
              }
            >
              <Link
                to="/settings/profile"
                disabled={locked}
                className={buttonVariants({ variant: 'ghost' })}
              >
                {t('crm.profile.edit.cancel', locale)}
              </Link>
              <Button
                ref={saveButton}
                type="submit"
                loading={saving}
                disabled={locked || addressLookupPending}
              >
                {t('settings.profile.save', locale)}
              </Button>
            </StickyRecordEditorActions>
            <Dialog
              open={confirmOpen}
              onOpenChange={(open) => {
                if (!open) cancelConfirmation();
              }}
            >
              <DialogContent
                size="lg"
                initialFocus={reviewTitle}
                className="flex max-h-[90dvh] flex-col overflow-hidden"
                finalFocus={() => {
                  const name = Object.keys(form.formState.errors).find((key) => key !== 'root');
                  const field = name ? feedback.element.current?.elements.namedItem(name) : null;
                  return field instanceof HTMLElement ? field : saveButton.current;
                }}
                showCloseButton={false}
                dir={locale === 'fa' ? 'rtl' : 'ltr'}
              >
                <DialogHeader className="shrink-0">
                  <DialogTitle ref={reviewTitle} tabIndex={-1} className="w-fit rounded-sm">
                    {t('crm.profile.edit.confirm.title', locale)}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    {t('crm.profile.edit.confirm.message', locale)}
                  </DialogDescription>
                </DialogHeader>
                {command.phase !== 'ready'
                  ? recovery()
                  : command.error && (
                      <Alert variant="destructive">
                        <AlertDescription>{copy('error')}</AlertDescription>
                      </Alert>
                    )}
                <div className="-mx-1 min-h-0 min-w-0 space-y-3 overflow-y-auto px-1">
                  <div data-testid="profile-save-review" className="min-w-0 space-y-3">
                    {profileChanges.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-sm font-medium">{copy('profileDetails')}</h3>
                        <RecordChangeReview rows={profileChanges} copy={reviewCopy} />
                      </div>
                    )}
                    {addressChanges.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-sm font-medium">
                          {t('settings.profile.addressSection', locale)}
                        </h3>
                        <RecordChangeReview
                          rows={addressChanges}
                          copy={reviewCopy}
                          note={copy('mainAddressDescription')}
                        />
                      </div>
                    )}
                    {!profileChanges.length && !addressChanges.length && (
                      <p className="text-sm text-muted-foreground">
                        {t('crm.profile.edit.noChanges', locale)}
                      </p>
                    )}
                  </div>
                </div>
                <DialogFooter className="shrink-0">
                  <Button
                    type="button"
                    data-settings-confirm
                    variant="outline"
                    disabled={command.busy || command.phase !== 'ready'}
                    onClick={cancelConfirmation}
                  >
                    {t('crm.profile.edit.cancel', locale)}
                  </Button>
                  <Button
                    type="button"
                    data-settings-confirm
                    disabled={command.busy || command.phase !== 'ready'}
                    onClick={() => void command.send()}
                  >
                    {saving && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {t(command.busy ? 'settings.profile.saving' : 'settings.profile.save', locale)}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </form>
        </Form>
      )}
      {edit && !loading && profile && (
        <div className="space-y-3">
          {isLegal && profile.legalInfo && (
            <details className="rounded-xl border bg-card px-4 py-3">
              <summary className="cursor-pointer font-medium">
                {copy('representativeDetails')}
              </summary>
              <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                {(
                  [
                    'representativeFirstName',
                    'representativeLastName',
                    'representativeNationalId',
                    'representativeFullAddress',
                    'representativePostalCode',
                  ] as const
                ).map((field) => (
                  <div key={field}>
                    <dt className="text-xs text-muted-foreground">
                      {t(`onboarding.legal.${field}`, locale)}
                    </dt>
                    <dd>
                      {profile.legalInfo?.[field] || t('settings.profile.notProvided', locale)}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
          {isLegal && (
            <LegalProfileDocuments
              profileId={profile.id}
              disabled={locked}
              canInteract={() => !command.coordination.isLocked()}
              onAccessDenied={() => documentsDenied(profile.id)}
            />
          )}
        </div>
      )}
      {edit && defaultProfileControl}
      {correctionNavigation.status === 'blocked' && (
        <Dialog open onOpenChange={(open) => !open && correctionNavigation.reset()}>
          <DialogContent dir={locale === 'fa' ? 'rtl' : 'ltr'} showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{profileCorrectionText('leaveForCorrection', locale)}</DialogTitle>
              <DialogDescription>
                {profileCorrectionText('leaveForCorrectionDescription', locale)}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={correctionNavigation.reset}>
                {profileCorrectionText('keepEditingProfile', locale)}
              </Button>
              <Button type="button" onClick={correctionNavigation.proceed}>
                {profileCorrectionText('continueToSupport', locale)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
