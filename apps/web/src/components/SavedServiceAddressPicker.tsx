import { addressFormText } from '@barghsa/i18n/addresses';
import { savedAddressPickerLabels } from '@barghsa/i18n/saved-address-picker';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import type { IntakeAddress } from '../lib/service-intake-records.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

export const savedAddressSearchThreshold = 4;

export function SavedServiceAddressPicker({
  id,
  label,
  addresses,
  selected,
  disabled,
  field,
  locale,
  unavailableNoticeId,
  invalid,
  locality,
  onChange,
}: {
  id: string;
  label: string;
  addresses: IntakeAddress[];
  selected: string;
  disabled: boolean;
  field: WizardFieldBinding;
  locale: 'en' | 'fa';
  unavailableNoticeId?: string | undefined;
  invalid?: boolean | undefined;
  locality?: (address: IntakeAddress) => string;
  onChange: (id: string) => void;
}) {
  const current = addresses.find((address) => address.id === selected);
  const summaryId = current ? `${id}-address` : undefined;
  const postalLabel = addressFormText('settings.addresses.form.postalCode', locale);
  const labels = savedAddressPickerLabels(locale);
  return (
    <>
      <CatalogueChoicePicker
        id={id}
        locale={locale}
        field={field}
        selected={current?.id ?? ''}
        disabled={disabled}
        aria-label={label}
        aria-invalid={invalid ?? field['aria-invalid']}
        aria-describedby={
          [unavailableNoticeId, field['aria-describedby'], summaryId].filter(Boolean).join(' ') ||
          undefined
        }
        options={addresses.map((address) => {
          const description = [locality?.(address), address.mainAddress && labels.main]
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
        labels={labels}
        onChange={onChange}
      />
      {current && (
        <p id={summaryId} className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {locality && <span>{locality(current)}</span>}
          <span>
            {postalLabel} <bdi>{current.postalCode}</bdi>
          </span>
          {current.mainAddress && <span>{labels.main}</span>}
        </p>
      )}
    </>
  );
}
