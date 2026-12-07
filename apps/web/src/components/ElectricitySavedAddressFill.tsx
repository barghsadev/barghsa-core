import { useEffect, useId, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import { Button } from '@barghsa/ui';
import { t } from '@barghsa/i18n/app';
import { validatePostalCode } from '@barghsa/shared/validation';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useServerDetailQuery } from '../hooks/useServerQuery.js';
import { ELECTRICITY_CORRECTION_ADDRESS_LIMIT } from '../lib/electricity-correction-limits.js';
import { electricitySavedAddressText } from '../lib/electricity-saved-address-text.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { queryKeys } from '../lib/query-keys.js';
import {
  intakeAddressLabels,
  readIntakeAddresses,
  type IntakeAddress,
} from '../lib/service-intake-records.js';
import { SavedServiceAddressPicker } from './SavedServiceAddressPicker.js';

export function ElectricitySavedAddressFill({
  profileId,
  fixedLocation,
  disabled,
  locale,
  onSelect,
}: {
  profileId: string;
  fixedLocation?: Pick<IntakeAddress, 'provinceId' | 'cityId'>;
  disabled: boolean;
  locale: 'en' | 'fa';
  onSelect: (address: IntakeAddress) => void;
}) {
  const id = useId();
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState(false);
  const [openResultsOnLoad, setOpenResultsOnLoad] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLElement | null>(null);
  const source = useServerDetailQuery({
    queryKey: open
      ? queryKeys.profiles.detail(
          { context: 'customer', ownerId: profileId, accountId: actor, revision },
          JSON.stringify(['electricity-saved-addresses', id])
        )
      : null,
    manual: true,
    read: async (signal) => {
      const response = await fetch(`/api/profiles/${encodeURIComponent(profileId)}/addresses`, {
        credentials: 'include',
        signal,
      });
      if (!response.ok) throw new Error('Saved addresses unavailable');
      return readIntakeAddresses(await response.json(), profileId);
    },
  });
  const addresses = (source.data ?? []).filter(
    (address) =>
      !!address.fullAddress.trim() &&
      address.fullAddress.trim().length <= ELECTRICITY_CORRECTION_ADDRESS_LIMIT &&
      validatePostalCode(address.postalCode.trim()) &&
      !!address.provinceId &&
      !!address.cityId &&
      (!fixedLocation ||
        (address.provinceId === fixedLocation.provinceId &&
          address.cityId === fixedLocation.cityId))
  );
  const ready = open && !source.isFetching && !source.isError && addresses.length > 0;
  useEffect(() => {
    if (ready && !disabled && document.activeElement === button.current) input.current?.focus();
  }, [ready, disabled]);
  const copy = (key: Parameters<typeof electricitySavedAddressText>[0]) =>
    electricitySavedAddressText(key, locale);

  return (
    <div className="min-w-0 space-y-2" data-testid="electricity-saved-address">
      <Button
        ref={button}
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        className="h-auto min-h-11 max-w-full whitespace-normal text-start"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        onBlur={() => setOpenResultsOnLoad(false)}
        onClick={() => {
          button.current?.focus();
          setApplied(false);
          setOpenResultsOnLoad(!open);
          setOpen(!open);
        }}
      >
        <MapPin aria-hidden="true" />
        {copy('choose')}
      </Button>
      <div id={`${id}-options`} hidden={!open}>
        {open && (
          <div className="min-w-0 max-w-xl space-y-2 rounded-lg border bg-muted/25 p-3">
            {fixedLocation && (
              <p className="text-sm text-muted-foreground">{copy('currentCity')}</p>
            )}
            {source.isError ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p role="status" className="text-sm text-muted-foreground">
                  {copy('loadError')}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11"
                  disabled={disabled || source.isFetching}
                  onClick={() => {
                    button.current?.focus();
                    setOpenResultsOnLoad(true);
                    void source.refetch();
                  }}
                >
                  {t('electricity.order.retry', locale)}
                </Button>
              </div>
            ) : source.isPending || source.isFetching ? (
              <p role="status" className="text-sm text-muted-foreground">
                {copy('loading')}
              </p>
            ) : addresses.length ? (
              <SavedServiceAddressPicker
                id={`${id}-search`}
                label={copy('choose')}
                addresses={addresses}
                selected=""
                required={false}
                defaultOpen={openResultsOnLoad}
                disabled={disabled}
                locale={locale}
                field={{
                  ref: (node) => {
                    input.current = node;
                  },
                }}
                locality={(address) => {
                  const { city, province } = intakeAddressLabels(address, locale);
                  return [...new Set([city, province].filter(Boolean))].join(' · ');
                }}
                onChange={(selected) => {
                  const address = addresses.find(({ id: addressId }) => addressId === selected);
                  if (!address || disabled) return;
                  onSelect(address);
                  setOpen(false);
                  setApplied(true);
                  button.current?.focus();
                }}
              />
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {copy(fixedLocation ? 'emptyCity' : 'empty')}
              </p>
            )}
          </div>
        )}
      </div>
      {applied && (
        <p role="status" className="text-xs text-muted-foreground">
          {copy('applied')}
        </p>
      )}
    </div>
  );
}
