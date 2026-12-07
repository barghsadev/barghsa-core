import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { ConfirmationFields } from '@barghsa/ui';
import { Skeleton } from '@barghsa/ui';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { useRef } from 'react';
import { Link, useBlocker, useLocation, useNavigate } from '@tanstack/react-router';
import {
  useSavedAddressSettingsEditor,
  type SavedAddressView,
} from '../hooks/useSavedAddressSettingsEditor.js';
import type { SavedAddress as Address } from '../lib/settings-form.js';
import { normalizeProfileDigits, stripDigitSeparators } from '../lib/profile-digits.js';
import { STREET_ADDRESS_LIMIT, validatePostalCode } from '@barghsa/shared/validation';
import { t } from '@barghsa/i18n/app';
import { addressesText } from '@barghsa/i18n/addresses';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import {
  ArrowLeftIcon,
  MapPinIcon,
  PlusIcon,
  PencilIcon,
  Trash2Icon,
  StarIcon,
} from 'lucide-react';
import {
  Button,
  buttonVariants,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Alert,
  AlertDescription,
  EmptyState,
  Input,
  StatusBadge,
} from '@barghsa/ui';

import {
  Form,
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
  FormDescription,
  FormTextarea,
  FormSubmit,
  useWatch,
} from '@barghsa/ui/form';

import { useLocale } from '../hooks/useLocale.js';
import { GeographyPicker, StreetAddressCount } from '../components/GeographyPicker.js';
import { GeographyLoadError } from '../components/GeographyLoadError.js';
import { profileName } from '../components/ProfileIdentity.js';
import { addressWorkspaceText } from './address-workspace-text.js';
import { type AddressReturn } from '../lib/address-return.js';
import { RecordEditorSection, recordEditorGrid } from '../components/RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from '../components/StickyRecordEditorActions.js';

function addressLocality(province: string, city: string, locale: 'fa' | 'en') {
  return province === city ? city : [province, city].join(locale === 'fa' ? '، ' : ', ');
}

export function AddressWorkspace({
  view,
  returnTo,
}: {
  view: SavedAddressView;
  returnTo?: AddressReturn;
}) {
  const locale = useLocale();
  const navigate = useNavigate();
  const addressId = 'addressId' in view ? view.addressId : undefined;
  const formMode = view.kind === 'new' || view.kind === 'edit';
  const simpleOrder = returnTo === '/electricity/orders/new';
  const savingOrder = returnTo === '/savings/orders/new';
  const returnStep = simpleOrder ? { step: 1 } : savingOrder ? { step: 2 } : undefined;
  const addressHistory = useLocation({ select: ({ state }) => state });
  const revision = addressHistory.savingRevisionAddress;
  const revisionOrderId =
    view.kind === 'new' && typeof revision?.orderId === 'string' ? revision.orderId : undefined;
  const orderReturn = revisionOrderId
    ? {
        to: '/savings/orders/$orderId/edit' as const,
        params: { orderId: revisionOrderId },
      }
    : returnTo
      ? { to: returnTo, search: returnStep }
      : undefined;
  const returnAfterSave = view.kind === 'new' ? orderReturn : undefined;
  const returnState =
    revisionOrderId && revision
      ? { savingRevisionAddress: revision }
      : savingOrder && addressHistory.savingAddressResume
        ? { savingAddressResume: addressHistory.savingAddressResume }
        : undefined;
  const returnLabels: Record<AddressReturn, string> = {
    '/electricity/orders/new': addressWorkspaceText('returnToSimpleOrder', locale),
    '/electricity/orders/new/advanced': t('settings.addresses.returnToAdvancedOrder', locale),
    '/savings/orders/new': addressWorkspaceText('returnToSavingOrder', locale),
    '/solar/requests/new': t('settings.addresses.returnToSolarRequest', locale),
  };
  const leavingForm = useRef(false);
  const openList = () => navigate({ to: '/settings/addresses', search: { returnTo } });
  const openRecord = (id: string) =>
    navigate({
      to: '/settings/addresses/$addressId',
      params: { addressId: id },
      search: { returnTo },
    });
  const leaveForm = async (go: () => Promise<void>) => {
    leavingForm.current = true;
    try {
      await go();
    } finally {
      leavingForm.current = false;
    }
  };
  const cancelForm = () =>
    void (addressId
      ? openRecord(addressId)
      : returnAfterSave
        ? navigate({ ...returnAfterSave, state: returnState })
        : openList());
  const editor = useSavedAddressSettingsEditor(
    locale,
    view,
    (id) => {
      void leaveForm(() => {
        if (returnAfterSave)
          return navigate({
            ...returnAfterSave,
            replace: true,
            state:
              id && profileId
                ? { ...returnState, savedOrderAddress: { profileId, id } }
                : returnState,
          });
        return id
          ? navigate({
              to: '/settings/addresses/$addressId',
              params: { addressId: id },
              search: { returnTo },
              replace: true,
            })
          : openList();
      });
    },
    () => {
      if (view.kind === 'detail') void openList();
    }
  );
  const {
    addresses,
    loading,
    loadError,
    denied,
    profileId,
    addressProfile,
    showForm,
    editingAddress,
    deleteConfirmId,
    form,
    feedback,
    command,
    locked,
    saving,
    copy,
    formProvinceId,
    provinceOptions,
    cityOptions,
    fetchAddresses,
    prepareSave,
    handleSetMain,
    confirmDelete,
    handleDelete,
  } = editor;
  const addressDirty = form.formState.isDirty;
  const hasUnsavedAddress = () =>
    formMode &&
    !leavingForm.current &&
    (command.coordination.isLocked() || (showForm && addressDirty));
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && hasUnsavedAddress(),
    enableBeforeUnload: hasUnsavedAddress,
    withResolver: true,
  });
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null),
    cancelDeleteRef = useRef<HTMLButtonElement | null>(null),
    headingRef = useRef<HTMLHeadingElement | null>(null);
  const provinces = provinceOptions.options,
    cities = cityOptions.options;
  const [formCityId, fullAddress, postalCode] = useWatch({
    control: form.control,
    name: ['cityId', 'fullAddress', 'postalCode'],
  });
  const historicalPair =
    !!editingAddress &&
    formProvinceId === editingAddress.provinceId &&
    formCityId === editingAddress.cityId;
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
              onClick={() => command.resetCapture()}
            >
              {copy('resetCapture')}
            </Button>
          </div>
        </div>
      )
    );
  }
  // ── Helpers ────────────────────────────────────────────────────────

  const getProvinceName = (address: Address): string => {
    const province = provinces.find((item) => item.id === address.provinceId);
    return (
      (locale === 'fa'
        ? (address.provinceNameFa ?? province?.nameFa)
        : (address.provinceNameEn ?? province?.nameEn)) ??
      t('settings.addresses.unknownProvince', locale)
    );
  };

  const getCityName = (address: Address): string =>
    (locale === 'fa' ? address.cityNameFa : address.cityNameEn) ??
    t('settings.addresses.unknownCity', locale);

  const nameKey = locale === 'fa' ? 'nameFa' : 'nameEn';
  const draftProvince =
    historicalPair && editingAddress
      ? getProvinceName(editingAddress)
      : provinces.find((province) => province.id === formProvinceId)?.[nameKey];
  const draftCity =
    historicalPair && editingAddress
      ? getCityName(editingAddress)
      : cities.find((city) => city.id === formCityId && city.provinceId === formProvinceId)?.[
          nameKey
        ];
  const draftStreet = (fullAddress ?? '').trim();
  const draftPostalCode = normalizeProfileDigits((postalCode ?? '').trim());
  const canPreview =
    !!draftProvince &&
    !!draftCity &&
    draftStreet.length > 0 &&
    draftStreet.length <= STREET_ADDRESS_LIMIT &&
    validatePostalCode(draftPostalCode) &&
    (!editingAddress || form.formState.isDirty);

  // ── Render ─────────────────────────────────────────────────────────
  const deletingAddress = addresses.find((address) => address.id === deleteConfirmId);
  const deletionGate = useRiskConfirmation(
    JSON.stringify([profileId, deleteConfirmId]),
    locale,
    'destructive'
  );

  return (
    <div
      className="mx-auto max-w-3xl min-w-0 space-y-4"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      onClickCapture={(event) => {
        if (
          command.coordination.isLocked() &&
          !(event.target instanceof Element && event.target.closest('[data-settings-recovery]'))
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
      {returnAfterSave ? (
        <Link
          {...returnAfterSave}
          state={returnState}
          className="touch-action inline-flex min-h-9 items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
          {revisionOrderId
            ? addressWorkspaceText('returnToSavingRevision', locale)
            : returnTo && returnLabels[returnTo]}
        </Link>
      ) : (
        view.kind !== 'list' && (
          <Link
            to="/settings/addresses"
            search={{ returnTo }}
            className="touch-action text-sm text-primary underline underline-offset-4"
          >
            {t('settings.addresses.title', locale)}
          </Link>
        )
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className={`min-w-0 wrap-anywhere font-semibold outline-none ${formMode ? 'text-2xl' : 'text-3xl leading-snug'}`}
        >
          {view.kind === 'edit'
            ? t('settings.addresses.form.editTitle', locale)
            : view.kind === 'new'
              ? t('settings.addresses.form.title', locale)
              : view.kind === 'detail'
                ? t('settings.addresses.detailTitle', locale)
                : t('settings.addresses.title', locale)}
        </h1>
        {view.kind === 'list' && !locked && !loading && profileId && (
          <Link
            to="/settings/addresses/new"
            search={{ returnTo }}
            className={buttonVariants({ className: 'min-h-11 gap-2' })}
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('settings.addresses.add', locale)}
          </Link>
        )}
      </div>
      {showForm && !loading && !loadError && addressProfile && (
        <div className="max-w-2xl space-y-1.5 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <p className="min-w-0 text-muted-foreground wrap-anywhere">
              {addressWorkspaceText('profile', locale)}{' '}
              <bdi className="font-medium text-foreground">
                {profileName(addressProfile, locale)}
              </bdi>
            </p>
            {editingAddress?.mainAddress && (
              <StatusBadge label={t('settings.addresses.main', locale)} tone="info" />
            )}
          </div>
          {returnAfterSave && (
            <p className="text-muted-foreground">
              {addressWorkspaceText(
                revisionOrderId
                  ? 'returnToSavingRevisionHint'
                  : savingOrder
                    ? 'returnToSavingHint'
                    : returnTo === '/solar/requests/new'
                      ? 'returnToSolarHint'
                      : 'returnToOrderHint',
                locale
              )}
            </p>
          )}
        </div>
      )}
      {returnTo && !formMode && (
        <Link
          to={returnTo}
          className="touch-action text-sm text-primary underline underline-offset-4"
        >
          {returnLabels[returnTo]}
        </Link>
      )}
      {blocker.status === 'blocked' && (
        <Dialog open onOpenChange={(open) => !open && blocker.reset()}>
          <DialogContent dir={locale === 'fa' ? 'rtl' : 'ltr'} showCloseButton={false}>
            <DialogTitle>{addressWorkspaceText('leaveTitle', locale)}</DialogTitle>
            <DialogDescription>
              {addressWorkspaceText('leaveDescription', locale)}
            </DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={blocker.reset}>
                {addressWorkspaceText('keepEditing', locale)}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={locked}
                onClick={blocker.proceed}
              >
                {addressWorkspaceText('discardAddressChanges', locale)}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {loading &&
        (formMode ? (
          <div className="py-8 text-muted-foreground" role="status">
            <Skeleton className="h-6 w-20" />
            <p className="text-sm">{t('settings.addresses.loading', locale)}</p>
          </div>
        ) : view.kind === 'list' ? (
          <RecordListSkeleton
            label={t('settings.addresses.loading', locale)}
            view="card"
            headings={[]}
          />
        ) : (
          <RecordDetailSkeleton label={t('settings.addresses.loading', locale)} />
        ))}

      {denied && <p role="alert">{copy('forbidden')}</p>}
      {command.locked === 'main' && recovery()}
      {/* Address list */}
      {!loading && !denied && loadError && (
        <div role="alert">
          <p>{t('settings.addresses.error.load', locale)}</p>
          <Button variant="outline" disabled={locked} onClick={() => void fetchAddresses(true)}>
            {t('settings.addresses.retry', locale)}
          </Button>
        </div>
      )}
      {!loading && !denied && !loadError && !profileId && (
        <EmptyState
          icon={<MapPinIcon />}
          title={addressWorkspaceText('profileRequired', locale)}
          description={addressWorkspaceText('profileRequiredHint', locale)}
          action={
            <Link to="/app" className="text-sm text-primary underline underline-offset-4">
              {addressWorkspaceText('openDashboard', locale)}
            </Link>
          }
        />
      )}
      {!formMode && !loading && !denied && !loadError && profileId && (
        <div className="space-y-3">
          {addresses.length === 0 && (
            <Card>
              <CardContent className="py-8 text-center">
                <MapPinIcon className="mx-auto h-8 w-8 text-muted-foreground mb-2" />
                <p className="text-sm text-muted-foreground">
                  {t('settings.addresses.noAddresses', locale)}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('settings.addresses.noAddressesHint', locale)}
                </p>
              </CardContent>
            </Card>
          )}

          {addresses.map((address) => {
            const province = getProvinceName(address);
            const city = getCityName(address);
            return (
              <Card key={address.id} className="py-0">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    {view.kind === 'list' && !locked ? (
                      <Link
                        to="/settings/addresses/$addressId"
                        params={{ addressId: address.id }}
                        search={{ returnTo }}
                        className="touch-action min-w-0 wrap-anywhere font-semibold text-primary underline-offset-4 hover:underline"
                      >
                        <bdi>{address.fullAddress}</bdi>
                      </Link>
                    ) : (
                      <p className="min-w-0 wrap-anywhere text-lg font-semibold">
                        <bdi>{address.fullAddress}</bdi>
                      </p>
                    )}
                    {address.mainAddress && (
                      <StatusBadge label={t('settings.addresses.main', locale)} tone="info" />
                    )}
                  </div>
                  {view.kind === 'list' ? (
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted-foreground">
                      <span>{addressLocality(province, city, locale)}</span>
                      <bdi>{address.postalCode}</bdi>
                    </p>
                  ) : (
                    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          {t('settings.addresses.form.province', locale)}
                        </dt>
                        <dd className="mt-1 font-medium">{province}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          {t('settings.addresses.form.city', locale)}
                        </dt>
                        <dd className="mt-1 font-medium">{city}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted-foreground">
                          {t('settings.addresses.form.postalCode', locale)}
                        </dt>
                        <dd className="mt-1 font-medium">
                          <bdi>{address.postalCode}</bdi>
                        </dd>
                      </div>
                    </dl>
                  )}
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    {!address.mainAddress && (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => void handleSetMain(address.id)}
                        className="touch-action inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-primary hover:bg-muted transition-colors"
                        title={t('settings.addresses.setMain', locale)}
                        aria-label={t('settings.addresses.setMain', locale)}
                      >
                        <StarIcon className="size-4" aria-hidden="true" />
                        {t('settings.addresses.setMain', locale)}
                      </button>
                    )}
                    {!locked && (
                      <Link
                        to="/settings/addresses/$addressId/edit"
                        params={{ addressId: address.id }}
                        search={{ returnTo }}
                        className="touch-action inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-primary underline-offset-4 hover:underline"
                        aria-label={t('settings.addresses.edit', locale)}
                      >
                        <PencilIcon className="size-4" aria-hidden="true" />
                        {t('settings.addresses.edit', locale)}
                      </Link>
                    )}
                    <button
                      type="button"
                      disabled={locked}
                      onClick={(event) => {
                        if (command.coordination.isLocked()) return;
                        deleteTriggerRef.current = event.currentTarget;
                        confirmDelete(address.id);
                      }}
                      className="touch-action inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:text-destructive hover:bg-muted transition-colors"
                      title={t('settings.addresses.delete', locale)}
                      aria-label={t('settings.addresses.delete', locale)}
                    >
                      <Trash2Icon className="size-4" aria-hidden="true" />
                      {t('settings.addresses.delete', locale)}
                    </button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(deletingAddress)}
        onOpenChange={(open) => {
          if (!open) confirmDelete(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          initialFocus={cancelDeleteRef}
          finalFocus={() =>
            deleteTriggerRef.current?.isConnected ? deleteTriggerRef.current : headingRef.current
          }
          dir={locale === 'fa' ? 'rtl' : 'ltr'}
        >
          <DialogTitle>{t('settings.addresses.deleteConfirm', locale)}</DialogTitle>
          <p className="break-words">{deletingAddress?.fullAddress}</p>
          <DialogDescription>
            {deletingAddress?.mainAddress
              ? t('settings.addresses.deleteConfirmMain', locale)
              : addressWorkspaceText('removalHistory', locale)}
          </DialogDescription>
          {command.locked === 'delete' && recovery()}
          <ConfirmationFields gate={deletionGate} disabled={locked} />
          <div className="flex justify-end gap-2">
            <Button
              ref={cancelDeleteRef}
              variant="outline"
              disabled={locked}
              onClick={() => confirmDelete(null)}
            >
              {t('settings.addresses.form.cancel', locale)}
            </Button>
            {!deletingAddress?.mainAddress && (
              <Button
                variant="destructive"
                disabled={locked || !profileId || !deletionGate.allowed}
                onClick={() => {
                  if (deletingAddress && deletionGate.allowed)
                    void handleDelete(deletingAddress.id);
                }}
              >
                {t('settings.addresses.delete', locale)}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {showForm && !loading && !loadError && (
        <Form {...form}>
          <form
            noValidate
            ref={feedback.element}
            data-slot="settings-address-form"
            aria-label={t('settings.addresses.form.save', locale)}
            onSubmit={(event) => void prepareSave(event)}
            className={`max-w-2xl ${recordEditorFormSurface}`}
            onFocus={keepRecordFieldVisible}
          >
            <RecordEditorSection title={addressWorkspaceText('location', locale)}>
              {form.formState.errors.root?.server?.message && (
                <Alert variant="destructive">
                  <AlertDescription>{form.formState.errors.root.server.message}</AlertDescription>
                </Alert>
              )}
              {form.formState.errors.root && !form.formState.errors.root.server && (
                <p role="alert">{copy('validationUnavailable')}</p>
              )}
              {recovery()}
              <fieldset
                disabled={locked}
                className="min-w-0 space-y-1.5 [&_[data-slot=form-message]]:min-h-4 [&_[data-slot=form-message]]:text-xs [&_[data-slot=form-message]]:leading-4"
              >
                <div className={recordEditorGrid}>
                  <FormField
                    control={form.control}
                    name="provinceId"
                    render={({ field }) => (
                      <FormItem id="addresses-field-1">
                        <FormLabel>{t('settings.addresses.form.province', locale)}</FormLabel>
                        <FormControl>
                          <GeographyPicker
                            kind="province"
                            locale={locale}
                            options={provinces}
                            selected={field.value}
                            savedLabel={
                              editingAddress && field.value === editingAddress.provinceId
                                ? getProvinceName(editingAddress)
                                : undefined
                            }
                            disabled={locked || !provinceOptions.ready}
                            loading={provinceOptions.loading}
                            aria-describedby={
                              provinceOptions.error ? 'addresses-field-1-lookup-error' : undefined
                            }
                            inputRef={field.ref}
                            onBlur={field.onBlur}
                            onChange={(id) => {
                              if (command.coordination.isLocked() || id === field.value) return;
                              form.setValue('cityId', '', { shouldDirty: true });
                              form.clearErrors(['provinceId', 'cityId']);
                              field.onChange(id);
                            }}
                          />
                        </FormControl>
                        <GeographyLoadError
                          {...provinceOptions}
                          locale={locale}
                          fieldId="addresses-field-1"
                          testId="address-province-retry"
                          message={t('settings.addresses.error.loadProvinces', locale)}
                          retryLabel={t('settings.addresses.retry', locale)}
                          disabled={locked}
                          retry={() => {
                            if (!command.coordination.isLocked()) provinceOptions.retry();
                          }}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="cityId"
                    render={({ field }) => (
                      <FormItem id="addresses-field-2">
                        <FormLabel>{t('settings.addresses.form.city', locale)}</FormLabel>
                        <FormControl>
                          <GeographyPicker
                            kind="city"
                            key={formProvinceId}
                            locale={locale}
                            options={cities}
                            selected={field.value}
                            savedLabel={
                              editingAddress && historicalPair
                                ? getCityName(editingAddress)
                                : undefined
                            }
                            hasProvince={!!formProvinceId}
                            disabled={locked || !cityOptions.ready}
                            loading={cityOptions.loading}
                            aria-describedby={
                              cityOptions.error ? 'addresses-field-2-lookup-error' : undefined
                            }
                            inputRef={field.ref}
                            onBlur={field.onBlur}
                            onChange={(id) => {
                              if (!command.coordination.isLocked()) field.onChange(id);
                            }}
                          />
                        </FormControl>
                        <GeographyLoadError
                          key={formProvinceId}
                          {...cityOptions}
                          locale={locale}
                          fieldId="addresses-field-2"
                          testId="address-city-retry"
                          message={t('settings.addresses.error.loadCities', locale)}
                          retryLabel={t('settings.addresses.retry', locale)}
                          disabled={locked}
                          retry={() => {
                            if (!command.coordination.isLocked()) cityOptions.retry();
                          }}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </fieldset>
            </RecordEditorSection>
            <RecordEditorSection title={addressWorkspaceText('postalDetails', locale)}>
              <fieldset
                disabled={locked}
                className="min-w-0 [&_[data-slot=form-message]]:min-h-4 [&_[data-slot=form-message]]:text-xs [&_[data-slot=form-message]]:leading-4"
              >
                <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.45fr)]">
                  <FormTextarea
                    control={form.control}
                    name="fullAddress"
                    id="addresses-field-3"
                    label={t('settings.addresses.form.fullAddress', locale)}
                    description={
                      <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                        <span>{addressesText('streetExample', locale)}</span>
                        <StreetAddressCount length={draftStreet.length} locale={locale} />
                      </span>
                    }
                    reserveMessageSpace={false}
                    inputProps={{
                      'aria-required': true,
                      dir: 'auto',
                      autoComplete: 'street-address',
                      rows: 2,
                      className: 'max-h-44 min-h-14 resize-y',
                    }}
                  />
                  <FormField
                    control={form.control}
                    name="postalCode"
                    render={({ field }) => (
                      <FormItem id="addresses-field-4">
                        <FormLabel>{t('settings.addresses.form.postalCode', locale)}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value ?? ''}
                            onChange={(event) =>
                              field.onChange(stripDigitSeparators(event.target.value))
                            }
                            aria-required="true"
                            inputMode="numeric"
                            autoComplete="postal-code"
                            placeholder={t('settings.addresses.form.postalCodePlaceholder', locale)}
                            dir="ltr"
                          />
                        </FormControl>
                        <FormDescription>
                          {tSettingsForms('postalCodeHelp', locale)}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </fieldset>
            </RecordEditorSection>
            {canPreview && (
              <section
                aria-label={addressWorkspaceText('draftPreview', locale)}
                data-testid="saved-address-preview"
                className="flex min-w-0 gap-3 border-t bg-muted/25 px-4 py-3 sm:px-6"
              >
                <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <h2 className="text-xs font-medium text-muted-foreground">
                    {addressWorkspaceText('draftPreview', locale)}
                  </h2>
                  <p className="whitespace-pre-wrap text-sm font-medium wrap-anywhere" dir="auto">
                    {draftStreet}
                  </p>
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm text-muted-foreground">
                    <bdi className="wrap-anywhere">
                      {addressLocality(draftProvince, draftCity, locale)}
                    </bdi>
                    <span className="flex items-baseline gap-1">
                      <span>{t('settings.addresses.form.postalCode', locale)}</span>
                      <bdi dir="ltr">{draftPostalCode}</bdi>
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {addressWorkspaceText(
                      editingAddress ? 'existingOrderAddresses' : 'mainAddressRule',
                      locale
                    )}
                  </p>
                </div>
              </section>
            )}
            <StickyRecordEditorActions>
              <Button type="button" variant="ghost" onClick={cancelForm} disabled={locked}>
                {t('settings.addresses.form.cancel', locale)}
              </Button>
              <FormSubmit
                disabled={
                  locked ||
                  ((!provinceOptions.ready || (!!formProvinceId && !cityOptions.ready)) &&
                    !historicalPair)
                }
              >
                {saving
                  ? t('settings.addresses.form.saving', locale)
                  : returnAfterSave
                    ? addressWorkspaceText('saveAndReturn', locale)
                    : t('settings.addresses.form.save', locale)}
              </FormSubmit>
            </StickyRecordEditorActions>
          </form>
        </Form>
      )}
    </div>
  );
}
