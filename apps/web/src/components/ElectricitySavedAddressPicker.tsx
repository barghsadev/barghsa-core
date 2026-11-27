import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { t } from '@barghsa/i18n/workspace';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import type { IntakeAddress } from '../lib/service-intake-records.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

export const electricityAddressSearchThreshold = 4;

export function ElectricitySavedAddressPicker({
  id,
  addresses,
  selected,
  disabled,
  field,
  locale,
  unavailable,
  locality,
  onChange,
}: {
  id: string;
  addresses: IntakeAddress[];
  selected: string;
  disabled: boolean;
  field: WizardFieldBinding;
  locale: 'en' | 'fa';
  unavailable: boolean;
  locality?: (address: IntakeAddress) => string;
  onChange: (id: string) => void;
}) {
  const current = addresses.find((address) => address.id === selected);
  const summaryId = current ? `${id}-address` : undefined;
  const postalLabel = t('electricity.order.postalCode', locale);
  const mainLabel = t('electricity.order.mainAddress', locale);
  return (
    <>
      <CatalogueChoicePicker
        id={id}
        locale={locale}
        field={field}
        selected={current?.id ?? ''}
        disabled={disabled}
        aria-label={t('electricity.order.selectAddress', locale)}
        aria-describedby={
          [unavailable && 'draft-address-unavailable', field['aria-describedby'], summaryId]
            .filter(Boolean)
            .join(' ') || undefined
        }
        options={addresses.map((address) => {
          const description = [locality?.(address), address.mainAddress && mainLabel]
            .filter(Boolean)
            .join(' · ');
          return {
            id: address.id,
            title: address.fullAddress,
            description,
            detail: `${postalLabel} · ${address.postalCode}`,
            searchText: `${description} ${address.postalCode}`,
          };
        })}
        labels={{
          search: simpleElectricityOrderText('addressSearch', locale),
          noMatches: simpleElectricityOrderText('addressNoMatches', locale),
          empty: t('electricity.order.noAddresses', locale),
          unavailable: simpleElectricityOrderText('noAddress', locale),
        }}
        onChange={onChange}
      />
      {current && (
        <p id={summaryId} className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {locality && <span>{locality(current)}</span>}
          <span>
            {postalLabel} <bdi>{current.postalCode}</bdi>
          </span>
          {current.mainAddress && <span>{mainLabel}</span>}
        </p>
      )}
    </>
  );
}
