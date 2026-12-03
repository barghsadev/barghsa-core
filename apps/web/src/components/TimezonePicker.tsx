import { useMemo, type ComponentProps } from 'react';
import { timezoneCityName, timezoneText } from '@barghsa/i18n/timezone';
import { tPreferenceSettingsForms } from '@barghsa/i18n/preference-settings-forms';
import { ALL_TIMEZONES, timezoneSearchTerms } from '../lib/timezone-options.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

type TimezonePickerProps = Pick<
  ComponentProps<typeof CatalogueChoicePicker>,
  | 'id'
  | 'locale'
  | 'selected'
  | 'disabled'
  | 'field'
  | 'onChange'
  | 'aria-describedby'
  | 'aria-invalid'
> & { savedTimezone?: string | undefined };

export function TimezonePicker({ savedTimezone, locale, ...props }: TimezonePickerProps) {
  const options = useMemo(() => {
    const zones = savedTimezone ? [...new Set([savedTimezone, ...ALL_TIMEZONES])] : ALL_TIMEZONES;
    return zones.map((id) => {
      const persianCity = timezoneCityName(id, 'fa');
      const title =
        (locale === 'fa' && persianCity) || id.slice(id.lastIndexOf('/') + 1).replaceAll('_', ' ');
      return {
        id,
        title,
        ...(title !== id && { description: id }),
        searchText: `${id} ${timezoneSearchTerms(id)} ${persianCity}`,
      };
    });
  }, [savedTimezone, locale]);
  const noMatches = tPreferenceSettingsForms('timezoneNoMatches', locale);
  return (
    <CatalogueChoicePicker
      {...props}
      locale={locale}
      options={options}
      labels={{
        search: timezoneText('searchPlaceholder', locale),
        noMatches,
        empty: noMatches,
        unavailable: timezoneText('error.invalid', locale),
      }}
    />
  );
}
