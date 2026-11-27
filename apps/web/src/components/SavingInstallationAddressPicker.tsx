import type { ComponentProps } from 'react';
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingChange } from '@barghsa/i18n/saving-change';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

type AddressChoice = { id: string; fullAddress: string; postalCode: string };
type Props = Omit<
  ComponentProps<typeof CatalogueChoicePicker>,
  'options' | 'labels' | 'clearLabel'
> & {
  addresses: AddressChoice[];
  unavailable: string;
};

export function SavingInstallationAddressPicker({ addresses, unavailable, ...props }: Props) {
  const { id, locale, selected } = props;
  const selectedAddress = addresses.find((address) => address.id === selected);
  const postalId = selectedAddress ? id + '-postal-code' : undefined;
  const postalLabel = tSaving('postalCode', locale);
  const copy = (key: string) => tSavingChange(key, locale);
  return (
    <>
      <CatalogueChoicePicker
        {...props}
        options={addresses.map((address) => ({
          id: address.id,
          title: address.fullAddress,
          detail: postalLabel + ' · ' + address.postalCode,
          searchText: address.postalCode,
        }))}
        labels={{
          search: copy('addressSearch'),
          noMatches: copy('addressNoMatches'),
          empty: copy('addressEmpty'),
          unavailable,
        }}
        clearLabel={copy('clearAddress')}
        aria-describedby={
          [props['aria-describedby'], postalId].filter(Boolean).join(' ') || undefined
        }
      />
      {selectedAddress && (
        <p id={postalId} className="text-xs text-muted-foreground">
          {postalLabel} <bdi>{selectedAddress.postalCode}</bdi>
        </p>
      )}
    </>
  );
}
