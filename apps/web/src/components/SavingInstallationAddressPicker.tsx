import type { ComponentProps } from 'react';
import { tSaving } from '@barghsa/i18n/saving';
import { tSavingChange } from '@barghsa/i18n/saving-change';
import { savedAddressPickerLabels } from '@barghsa/i18n/saved-address-picker';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { SelectedServiceAddress } from './SavedServiceAddressPicker.js';

type AddressChoice = { id: string; fullAddress: string; postalCode: string };
type Props = Omit<
  ComponentProps<typeof CatalogueChoicePicker>,
  'options' | 'labels' | 'clearLabel' | 'displaySelectedLabel'
> & {
  addresses: AddressChoice[];
  unavailable: string;
};

export function SavingInstallationAddressPicker({ addresses, unavailable, ...props }: Props) {
  const { id, locale, selected } = props;
  const selectedAddress = addresses.find((address) => address.id === selected);
  const selectedId = `${id}-selected`;
  const postalLabel = tSaving('postalCode', locale);
  const copy = (key: string) => tSavingChange(key, locale);
  return (
    <div className="min-w-0 space-y-2">
      {selectedAddress && (
        <SelectedServiceAddress id={selectedId} address={selectedAddress} locale={locale} />
      )}
      <CatalogueChoicePicker
        {...props}
        displaySelectedLabel={!selectedAddress}
        options={addresses.map((address) => ({
          id: address.id,
          title: address.fullAddress,
          detail: postalLabel + ' · ' + address.postalCode,
          searchText: address.postalCode,
        }))}
        labels={{
          search: selectedAddress
            ? savedAddressPickerLabels(locale).findAnother
            : copy('addressSearch'),
          noMatches: copy('addressNoMatches'),
          empty: copy('addressEmpty'),
          unavailable,
        }}
        clearLabel={copy('clearAddress')}
        aria-describedby={
          [props['aria-describedby'], selectedAddress && selectedId].filter(Boolean).join(' ') ||
          undefined
        }
      />
    </div>
  );
}
