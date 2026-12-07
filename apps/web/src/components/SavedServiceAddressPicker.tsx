import { addressFormText } from '@barghsa/i18n/addresses';
import { savedAddressPickerLabels } from '@barghsa/i18n/saved-address-picker';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import type { IntakeAddress } from '../lib/service-intake-records.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

export const savedAddressSearchThreshold = 4;

export function SelectedServiceAddress({
  id,
  address,
  locale,
  locality,
}: {
  id: string;
  address: Pick<IntakeAddress, 'fullAddress' | 'postalCode'> & { mainAddress?: boolean };
  locale: 'en' | 'fa';
  locality?: string | undefined;
}) {
  return (
    <div id={id} className="min-w-0 space-y-1 rounded-lg border bg-muted/30 px-3 py-2">
      <bdi className="block text-sm font-medium whitespace-pre-line wrap-anywhere">
        {address.fullAddress}
      </bdi>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {locality && <bdi>{locality}</bdi>}
        <span>
          {addressFormText('settings.addresses.form.postalCode', locale)}{' '}
          <bdi dir="ltr" className="font-medium text-foreground">
            {address.postalCode}
          </bdi>
        </span>
        {address.mainAddress && <span>{savedAddressPickerLabels(locale).main}</span>}
      </p>
    </div>
  );
}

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
  required = true,
  defaultOpen,
  onChange,
}: {
  id: string;
  label: string;
  addresses: IntakeAddress[];
  selected: string;
  disabled: boolean;
  field?: Partial<WizardFieldBinding>;
  locale: 'en' | 'fa';
  unavailableNoticeId?: string | undefined;
  invalid?: boolean | undefined;
  locality?: (address: IntakeAddress) => string;
  required?: boolean;
  defaultOpen?: boolean;
  onChange: (id: string) => void;
}) {
  const current = addresses.find((address) => address.id === selected);
  const summaryId = `${id}-address`;
  const postalLabel = addressFormText('settings.addresses.form.postalCode', locale);
  const labels = savedAddressPickerLabels(locale);
  return (
    <div className="min-w-0 space-y-2">
      {current && (
        <SelectedServiceAddress
          id={summaryId}
          address={current}
          locale={locale}
          locality={locality?.(current)}
        />
      )}
      <CatalogueChoicePicker
        id={id}
        locale={locale}
        {...(field ? { field } : {})}
        selected={current?.id ?? ''}
        displaySelectedLabel={false}
        disabled={disabled}
        required={required}
        {...(defaultOpen === undefined ? {} : { defaultOpen })}
        aria-label={label}
        aria-invalid={invalid ?? field?.['aria-invalid']}
        aria-describedby={
          [unavailableNoticeId, field?.['aria-describedby'], current && summaryId]
            .filter(Boolean)
            .join(' ') || undefined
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
        labels={current ? { ...labels, search: labels.findAnother } : labels}
        onChange={onChange}
      />
    </div>
  );
}
