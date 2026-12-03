import { STREET_ADDRESS_LIMIT } from '@barghsa/shared/validation';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import type { ComponentProps, Ref } from 'react';
import { SearchIcon } from 'lucide-react';
import { ComboBox, ComboBoxClear, ComboBoxInput, ComboBoxItem, ComboBoxPopup } from '@barghsa/ui';
import { addressesText } from '@barghsa/i18n/addresses';
import type { GeographyOption } from '../hooks/useGeographyOptions.js';
import { usePickerSearch } from '../hooks/usePickerSearch.js';

const pickerCopy = {
  province: { clear: 'clearProvince', loading: 'loadingProvinces', empty: 'noMatch' },
  city: { clear: 'clearCity', loading: 'loadingCities', empty: 'noMatch' },
  companyType: {
    clear: 'clearCompanyType',
    loading: 'loadingCompanyTypes',
    empty: 'noMatchingCompanyTypes',
  },
} as const;

function matchableName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ');
}

export function GeographyPicker({
  kind,
  locale,
  options,
  selected,
  savedLabel,
  hasProvince = true,
  required = true,
  disabled,
  loading,
  inputRef,
  onChange,
  onBlur,
  ...inputProps
}: {
  kind: keyof typeof pickerCopy;
  locale: 'fa' | 'en';
  options: readonly GeographyOption[];
  selected: string;
  savedLabel?: string | undefined;
  hasProvince?: boolean;
  required?: boolean;
  disabled: boolean;
  loading?: boolean;
  inputRef: Ref<HTMLInputElement>;
  onChange: (id: string) => void;
  onBlur: () => void;
} & Pick<ComponentProps<typeof ComboBoxInput>, 'id' | 'aria-invalid' | 'aria-describedby'>) {
  const label = (option: GeographyOption) => (locale === 'fa' ? option.nameFa : option.nameEn);
  const value =
    options.find((option) => option.id === selected) ??
    (savedLabel ? { id: selected, nameFa: savedLabel, nameEn: savedLabel } : null);
  const search = usePickerSearch(value ? label(value) : '', onBlur);
  const term = matchableName(search.query);
  const matches = term
    ? options.filter(
        (option) =>
          matchableName(option.nameFa).includes(term) || matchableName(option.nameEn).includes(term)
      )
    : options;
  const direction = locale === 'fa' ? 'rtl' : 'ltr';
  const copy = pickerCopy[kind];
  const clearLabel = addressesText(copy.clear, locale);
  const placeholder = addressesText(
    !hasProvince ? 'provinceFirst' : loading ? copy.loading : kind,
    locale
  );

  return (
    <ComboBox
      items={options}
      filteredItems={matches}
      value={value}
      {...search.rootProps}
      itemToStringLabel={label}
      itemToStringValue={(option) => option.id}
      isItemEqualToValue={(option, selection) => option.id === selection.id}
      autoHighlight
      openOnInputClick
      disabled={disabled}
      onValueChange={(option, details) => {
        if (
          disabled ||
          (option ? !options.some(({ id }) => id === option.id) : details.reason !== 'clear-press')
        ) {
          if (details.reason === 'escape-key' && !search.searching) details.allowPropagation();
          details.cancel();
          return;
        }
        onChange(option?.id ?? '');
      }}
    >
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <ComboBoxInput
        {...inputProps}
        {...search.inputProps}
        ref={inputRef}
        aria-required={required || undefined}
        aria-busy={loading || undefined}
        placeholder={placeholder}
        className={`h-11 ps-9 aria-invalid:border-destructive${value ? ' pe-11' : ''}`}
        dir={direction}
      />
      <ComboBoxClear
        className="absolute end-0 top-1/2 size-11 -translate-y-1/2"
        clearLabel={clearLabel}
        title={clearLabel}
      />
      <ComboBoxPopup
        positionMethod="fixed"
        dir={direction}
        emptyMessage={addressesText(copy.empty, locale)}
        className="max-h-[min(15rem,var(--available-height))] w-(--anchor-width) min-w-0 overscroll-y-contain p-1 sm:max-h-[min(18rem,var(--available-height))] data-closed:animate-none"
      >
        {(option: GeographyOption) => (
          <ComboBoxItem
            key={option.id}
            value={option}
            aria-label={label(option)}
            className="min-h-11 data-highlighted:bg-primary/10 data-highlighted:text-foreground"
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2">
              <bdi className="min-w-0 font-medium wrap-anywhere">{label(option)}</bdi>
              {option.nameFa !== option.nameEn && (
                <bdi className="min-w-0 text-xs wrap-anywhere" lang={locale === 'fa' ? 'en' : 'fa'}>
                  {locale === 'fa' ? option.nameEn : option.nameFa}
                </bdi>
              )}
            </span>
          </ComboBoxItem>
        )}
      </ComboBoxPopup>
    </ComboBox>
  );
}

export function StreetAddressCount({
  id,
  length,
  locale,
}: {
  id?: string;
  length: number;
  locale: 'en' | 'fa';
}) {
  const { number } = useNumberFormatting(locale);
  return (
    <bdi
      id={id}
      dir="ltr"
      className={`shrink-0 tabular-nums ${length > STREET_ADDRESS_LIMIT ? 'text-destructive' : ''}`}
    >
      {number(length)}/{number(STREET_ADDRESS_LIMIT)}
    </bdi>
  );
}
