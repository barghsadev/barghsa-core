import { SearchIcon } from 'lucide-react';
import { ComboBox, ComboBoxClear, ComboBoxInput, ComboBoxItem, ComboBoxPopup } from '@barghsa/ui';
import type { WizardFieldBinding } from '../hooks/useWizardForm.js';
import { usePickerSearch } from '../hooks/usePickerSearch.js';
import { catalogueSearchText } from '../lib/catalogue-search.js';

export type CatalogueChoice = {
  id: string;
  title: string;
  description?: string;
  detail?: string | undefined;
  searchText?: string;
  disabled?: boolean;
};

export function CatalogueChoicePicker({
  id,
  locale,
  options,
  selected,
  displaySelectedLabel = true,
  required = true,
  disabled,
  defaultOpen,
  clearLabel,
  field,
  remoteSearch,
  'aria-label': ariaLabel,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
  labels,
  onChange,
}: {
  id: string;
  locale: 'en' | 'fa';
  options: CatalogueChoice[];
  selected: string;
  displaySelectedLabel?: boolean;
  required?: boolean;
  disabled: boolean;
  defaultOpen?: boolean;
  clearLabel?: string;
  field?: Partial<WizardFieldBinding>;
  remoteSearch?:
    | {
        query: string;
        onQueryChange: (query: string) => void;
        selectedOption?: CatalogueChoice | undefined;
        status?: string | undefined;
        maxLength: number;
      }
    | undefined;
  'aria-label'?: string;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  labels: { search: string; noMatches: string; empty: string; unavailable: string };
  onChange: (id: string) => void;
}) {
  const selectedOption =
    options.find((option) => option.id === selected) ??
    remoteSearch?.selectedOption ??
    (selected ? { id: selected, title: labels.unavailable } : null);
  const search = usePickerSearch(
    displaySelectedLabel ? (selectedOption?.title ?? '') : '',
    field?.onBlur
  );
  const terms = catalogueSearchText(search.query).split(' ').filter(Boolean);
  const matches =
    !remoteSearch && terms.length
      ? options.filter((option) => {
          const text = catalogueSearchText(
            `${option.title} ${option.description ?? ''} ${option.detail ?? ''} ${option.searchText ?? ''}`
          );
          return terms.every((term) => text.includes(term));
        })
      : options;

  return (
    <ComboBox
      items={options}
      filteredItems={matches}
      value={selectedOption}
      {...search.rootProps}
      {...(remoteSearch && {
        onInputValueChange(input, details) {
          search.rootProps.onInputValueChange(input, details);
          if (details.reason === 'input-change' || details.reason === 'input-clear')
            remoteSearch.onQueryChange(input);
        },
        onOpenChange(open, details) {
          search.rootProps.onOpenChange(open);
          if (open && remoteSearch.query && details.reason !== 'input-change')
            search.rootProps.onInputValueChange(remoteSearch.query, { reason: 'input-change' });
          if (!open && (details.reason === 'escape-key' || details.reason === 'item-press'))
            remoteSearch.onQueryChange('');
        },
      })}
      defaultOpen={defaultOpen}
      itemToStringLabel={(option) => option.title}
      itemToStringValue={(option) => option.id}
      isItemEqualToValue={(option, value) => option.id === value.id}
      openOnInputClick
      autoHighlight
      disabled={disabled}
      onValueChange={(option, details) => {
        if (
          disabled ||
          (option
            ? !options.some((row) => row.id === option.id && !row.disabled)
            : !clearLabel || details.reason !== 'clear-press')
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
        id={id}
        ref={field?.ref}
        {...search.inputProps}
        maxLength={remoteSearch?.maxLength}
        placeholder={labels.search}
        aria-label={ariaLabel}
        aria-required={required || undefined}
        aria-invalid={invalid ?? field?.['aria-invalid']}
        aria-describedby={describedBy ?? field?.['aria-describedby']}
        className={`h-11 ps-9 aria-invalid:border-destructive${clearLabel && selected ? ' pe-11' : ''}`}
      />
      {clearLabel && (
        <ComboBoxClear
          className="absolute end-0 top-1/2 size-11 -translate-y-1/2"
          clearLabel={clearLabel}
          title={clearLabel}
        />
      )}
      {/* Keep the portal inside the viewport while the app form scrolls independently. */}
      <ComboBoxPopup
        positionMethod="fixed"
        dir={locale === 'fa' ? 'rtl' : 'ltr'}
        emptyMessage={remoteSearch?.status ?? (options.length ? labels.noMatches : labels.empty)}
        className="max-h-[min(18rem,var(--available-height))] w-(--anchor-width) min-w-0 p-1 data-closed:animate-none"
      >
        {(option: CatalogueChoice) => (
          <ComboBoxItem
            key={option.id}
            value={option}
            disabled={option.disabled}
            className="min-h-11 data-highlighted:bg-primary/10 data-highlighted:text-foreground data-disabled:opacity-75"
            aria-label={option.title}
            aria-description={
              [option.description, option.detail].filter(Boolean).join(' · ') || undefined
            }
          >
            <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="min-w-0">
                <bdi className="block [overflow-wrap:anywhere]">{option.title}</bdi>
                {option.description && (
                  <bdi className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {option.description}
                  </bdi>
                )}
              </span>
              {option.detail && (
                <bdi className="min-w-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {option.detail}
                </bdi>
              )}
            </span>
          </ComboBoxItem>
        )}
      </ComboBoxPopup>
    </ComboBox>
  );
}
