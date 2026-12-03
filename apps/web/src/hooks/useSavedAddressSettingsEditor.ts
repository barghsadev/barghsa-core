import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useZodForm, useWatch } from '@barghsa/ui/form';
import { t, type Locale } from '@barghsa/i18n/app';
import { tSettingsForms } from '@barghsa/i18n/settings-forms';
import { useAccountUser } from './useAccountUser.js';
import { useOwnedProfileRead } from './useOwnedProfileRead.js';
import { useGeographyOptions } from './useGeographyOptions.js';
import { useSettingsCommand } from './useSettingsCommand.js';
import { useSettingsFormFeedback } from './useSettingsFormFeedback.js';
import { useCommandFeedback } from './useCommandFeedback.js';
import { useProfileContextReset, useProfileContextRevision } from '../lib/profile-context.js';
import { toast } from '../lib/toast-api.js';
import type { SettingsProfileSummary } from '../lib/settings-profile-directory.js';
import {
  addressFormFields,
  emptyAddress,
  addressPatch,
  addressReceipt,
  savedAddress,
  settingsAddresses,
  settingsContext,
  type AddressFormValues,
  type SavedAddress,
} from '../lib/settings-form.js';
export type SavedAddressView =
  { kind: 'list' | 'new' } | { kind: 'detail' | 'edit'; addressId: string };

export function useSavedAddressSettingsEditor(
  locale: Locale,
  view: SavedAddressView,
  onSaved: (id?: string) => void,
  onDeleted: () => void
) {
  const actor = useAccountUser(),
    revision = useProfileContextRevision(),
    copy = (key: string) => tSettingsForms(key, locale);
  const addressId = 'addressId' in view ? view.addressId : undefined;
  const identity = JSON.stringify([actor, revision, view.kind, addressId]),
    current = useRef(identity);
  current.current = identity;
  const alive = useRef(true),
    withdrawn = useRef(false),
    generation = useRef(0),
    accepted = useRef<SavedAddress[]>([]),
    acceptedProfile = useRef<string | null>(null);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]),
    [acceptedIdentity, setAcceptedIdentity] = useState(''),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(false),
    [denied, setDenied] = useState(false),
    [profileId, setProfileId] = useState<string | null>(null),
    [addressProfile, setAddressProfile] = useState<SettingsProfileSummary | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [editingAddress, setEditingAddress] = useState<SavedAddress | null>(null);
  const showForm =
    (view.kind === 'new' || !!editingAddress) && acceptedIdentity === identity && !denied;
  const command = useSettingsCommand(
    identity,
    () => {
      withdrawn.current = true;
      generation.current++;
      accepted.current = [];
      acceptedProfile.current = null;
      setAddresses([]);
      setAcceptedIdentity('');
      setProfileId(null);
      setAddressProfile(null);
      base.current = null;
      setEditingAddress(null);
      setDeleteConfirmId(null);
      form.reset(emptyAddress);
      setDenied(true);
      setLoading(false);
    },
    () => !!actor && !withdrawn.current
  );
  useCommandFeedback({
    error: command.error
      ? copy(command.error === 'confirmationMismatch' ? 'confirmationMismatch' : 'uncertain')
      : null,
    operation: identity,
  });
  const coordination = useRef(command.coordination);
  coordination.current = command.coordination;
  const base = useRef<SavedAddress | null>(null);
  const geography = useRef<{
    provinces: readonly { id: string }[];
    cities: readonly { id: string; provinceId?: string }[];
    provinceReady: boolean;
    cityReady: boolean;
  }>({ provinces: [], cities: [], provinceReady: false, cityReady: false });
  function validationCopy(key: string) {
    const legacy: Record<string, string> = {
      provinceIdInvalid: 'settings.addresses.validation.province',
      cityIdInvalid: 'settings.addresses.validation.city',
      fullAddressInvalid: 'settings.addresses.validation.fullAddress',
      postalCodeInvalid: 'settings.addresses.validation.postalCode',
    };
    return legacy[key] ? t(legacy[key], locale) : copy(key);
  }
  const form = useZodForm<AddressFormValues>(
    async () => {
      const token = identity,
        schema = await import('../lib/settings-form-schemas.js');
      return alive.current && current.current === token && coordination.current.isCurrent()
        ? schema.savedAddressSchema(
            validationCopy,
            () => base.current,
            (id) =>
              geography.current.provinceReady &&
              geography.current.provinces.some((row) => row.id === id),
            (id, parent) =>
              geography.current.cityReady &&
              geography.current.cities.some((row) => row.id === id && row.provinceId === parent)
          )
        : schema.settingsInactiveSchema;
    },
    { defaultValues: emptyAddress, validationUnavailableMessage: copy('validationUnavailable') }
  );
  const locked = !!command.locked,
    saving = command.busy || form.formState.isSubmitting;
  const feedback = useSettingsFormFeedback(
    form,
    JSON.stringify([identity, editingAddress?.id ?? null]),
    locked,
    command.coordination,
    Object.fromEntries(addressFormFields.map((key) => [key, validationCopy(key + 'Invalid')])),
    copy('error'),
    showForm && acceptedIdentity === identity && !denied
  );
  const formProvinceId = useWatch({ control: form.control, name: 'provinceId' }),
    provinceOptions = useGeographyOptions(
      view.kind === 'new' || view.kind === 'edit' ? '/api/geography/provinces' : null
    ),
    cityOptions = useGeographyOptions(
      showForm && formProvinceId
        ? '/api/geography/provinces/' + encodeURIComponent(formProvinceId) + '/cities'
        : null,
      formProvinceId || undefined
    );
  geography.current = {
    provinces: provinceOptions.options,
    cities: cityOptions.options,
    provinceReady: provinceOptions.ready,
    cityReady: cityOptions.ready,
  };
  function permitted(token: string) {
    return (
      alive.current &&
      !withdrawn.current &&
      current.current === token &&
      command.coordination.isCurrent()
    );
  }
  const privateRead = useOwnedProfileRead(
    identity,
    actor ? { context: 'account', ownerId: actor, accountId: actor, revision } : null,
    permitted,
    () => command.coordination.denied()
  );
  async function readAddresses(id: string, token: string) {
    const suffix = view.kind === 'new' ? '/access' : addressId ? '/' + addressId : '';
    const payload = await privateRead('/api/profiles/' + id + '/addresses' + suffix, token);
    const rows =
      view.kind === 'new'
        ? payload &&
          typeof payload === 'object' &&
          'profileId' in payload &&
          payload.profileId === id &&
          'canEdit' in payload &&
          payload.canEdit === true
          ? []
          : null
        : addressId
          ? savedAddress(payload, id) && payload.id === addressId
            ? [payload]
            : null
          : settingsAddresses(payload, id);
    if (!rows) throw new Error('Invalid addresses');
    if (permitted(token)) {
      accepted.current = rows;
      setAddresses(rows);
      setProfileId(id);
      acceptedProfile.current = id;
      setAcceptedIdentity(identity);
    }
    return rows;
  }
  function retireAddresses() {
    accepted.current = [];
    acceptedProfile.current = null;
    base.current = null;
    setEditingAddress(null);
    setAddresses([]);
    setProfileId(null);
    setAddressProfile(null);
    setAcceptedIdentity('');
    setDeleteConfirmId(null);
    form.reset(emptyAddress);
  }
  async function fetchAddresses(refresh = false) {
    if (!actor || withdrawn.current) return;
    if (refresh && !command.coordination.claim('read')) return;
    const token = identity,
      read = ++generation.current;
    setLoading(true);
    setLoadError(false);
    try {
      const context = settingsContext(await privateRead('/api/profiles', token));
      if (!context) throw new Error('Invalid profiles');
      if (!permitted(token) || generation.current !== read) return;
      if (!context.activeProfileId) {
        retireAddresses();
        return;
      }
      if (acceptedProfile.current && acceptedProfile.current !== context.activeProfileId)
        retireAddresses();
      const rows = await readAddresses(context.activeProfileId, token);
      if (!permitted(token) || generation.current !== read) return;
      setAddressProfile(
        context.profiles.find((profile) => profile.id === context.activeProfileId) ?? null
      );
      const row = view.kind === 'edit' ? rows[0] : undefined;
      if (row && !base.current) {
        base.current = row;
        setEditingAddress(row);
        form.reset({
          provinceId: row.provinceId,
          cityId: row.cityId,
          fullAddress: row.fullAddress,
          postalCode: row.postalCode,
        });
      }
    } catch {
      if (permitted(token) && generation.current === read) setLoadError(true);
    } finally {
      if (permitted(token) && generation.current === read) {
        setLoading(false);
        if (refresh) command.coordination.release('read');
      }
    }
  }
  useEffect(() => {
    alive.current = true;
    withdrawn.current = false;
    setDenied(false);
    setDeleteConfirmId(null);
    base.current = null;
    setEditingAddress(null);
    form.reset(emptyAddress);
    acceptedProfile.current = null;
    accepted.current = [];
    void fetchAddresses();
    return () => {
      alive.current = false;
      generation.current++;
    };
  }, [identity]);
  useProfileContextReset(() => {
    current.current = '';
    generation.current++;
    command.reset();
    setAddresses([]);
    setAcceptedIdentity('');
    setProfileId(null);
    setAddressProfile(null);
    base.current = null;
    setEditingAddress(null);
    setDeleteConfirmId(null);
    form.reset(emptyAddress);
  });
  async function prepareSave(event: FormEvent) {
    event.preventDefault();
    if (!profileId || !showForm || !command.coordination.claim('address')) return;
    const raw = { ...form.getValues() },
      source = editingAddress,
      target = profileId,
      token = identity,
      patch = addressPatch(raw, source),
      body = { ...patch, idempotencyKey: crypto.randomUUID() };
    try {
      await form.handleSubmit(
        async () => {
          if (!permitted(token)) return;
          if (!Object.keys(patch).length) {
            command.coordination.release('address');
            onSaved(source?.id);
            return;
          }
          await command.submit({
            owner: 'address',
            path: '/api/profiles/' + target + '/addresses' + (source ? '/' + source.id : ''),
            method: source ? 'PUT' : 'POST',
            status: source ? 200 : 201,
            keyed: true,
            body,
            receipt: (v) => addressReceipt(v, target, source, patch),
            fields: (names) => {
              if (!feedback.fields(names)) return false;
              toast.error(copy('error'));
              return true;
            },
            accepted: (value) => {
              if (!permitted(token)) return;
              const row = value as SavedAddress;
              toast.success(
                t(
                  source
                    ? 'settings.addresses.success.update'
                    : 'settings.addresses.success.create',
                  locale
                )
              );
              onSaved(row.id);
            },
          });
        },
        (errors) => {
          feedback.invalid(errors);
          command.coordination.release('address');
        }
      )(event);
    } finally {
      command.coordination.release('address');
    }
  }
  async function handleSetMain(id: string) {
    if (
      !profileId ||
      !accepted.current.some((row) => row.id === id && !row.mainAddress) ||
      !command.coordination.claim('main')
    )
      return;
    const target = profileId,
      token = identity;
    await command.submit({
      owner: 'main',
      path: '/api/profiles/' + target + '/addresses/' + id + '/set-main',
      method: 'POST',
      status: 200,
      keyed: false,
      receipt: (v) => savedAddress(v, target) && v.id === id && v.mainAddress,
      confirmation: () => readAddresses(target, token),
      confirmed: (v) =>
        Array.isArray(v) &&
        v.some((row) => savedAddress(row, target) && row.id === id && row.mainAddress),
      accepted: () => {
        if (permitted(token)) toast.success(t('settings.addresses.success.setMain', locale));
      },
    });
  }
  function confirmDelete(id: string | null) {
    if (command.coordination.isLocked()) return;
    setDeleteConfirmId(id);
  }
  async function handleDelete(id: string) {
    if (
      !profileId ||
      !accepted.current.some((row) => row.id === id && !row.mainAddress) ||
      !command.coordination.claim('delete')
    )
      return;
    const target = profileId,
      token = identity;
    await command.submit({
      owner: 'delete',
      path: '/api/profiles/' + target + '/addresses/' + id,
      method: 'DELETE',
      status: 200,
      keyed: false,
      receipt: (v) =>
        !!v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        'message' in v &&
        v.message === 'Address deleted successfully.',
      confirmation: async () => {
        const rows = settingsAddresses(
          await privateRead('/api/profiles/' + target + '/addresses', token),
          target
        );
        if (!rows) throw new Error('Invalid address list');
        return rows;
      },
      confirmed: (v) =>
        Array.isArray(v) && !v.some((row) => savedAddress(row, target) && row.id === id),
      accepted: () => {
        if (permitted(token)) {
          accepted.current = accepted.current.filter((row) => row.id !== id);
          setAddresses(accepted.current);
          setDeleteConfirmId(null);
          toast.success(t('settings.addresses.success.delete', locale));
          onDeleted();
        }
      },
    });
  }
  return {
    addresses: acceptedIdentity === identity ? addresses : [],
    profileId: acceptedIdentity === identity ? profileId : null,
    addressProfile: showForm && addressProfile?.id === profileId ? addressProfile : null,
    loading,
    loadError,
    denied,
    showForm: acceptedIdentity === identity && !denied && showForm,
    editingAddress: acceptedIdentity === identity && !denied ? editingAddress : null,
    deleteConfirmId: acceptedIdentity === identity && !denied ? deleteConfirmId : null,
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
  };
}
