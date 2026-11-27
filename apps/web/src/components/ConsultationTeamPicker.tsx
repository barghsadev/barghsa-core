import { useCallback, useRef, type ComponentProps } from 'react';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

export default function ConsultationTeamPicker({
  locale,
  teams,
  selected,
  disabled,
  openOnMount,
  onInitialOpen,
  labels,
  clearLabel,
  onChange,
}: {
  locale: 'en' | 'fa';
  teams: string[];
  selected: string;
  disabled: boolean;
  openOnMount: boolean;
  onInitialOpen: () => void;
  labels: ComponentProps<typeof CatalogueChoicePicker>['labels'];
  clearLabel: string;
  onChange: (team: string) => void;
}) {
  const focused = useRef(false);
  const focusInput = useCallback(
    (input: HTMLElement | null) => {
      if (!input || !openOnMount || focused.current) return;
      focused.current = true;
      onInitialOpen();
      if (!input.matches(':disabled')) input.focus();
    },
    [onInitialOpen, openOnMount]
  );
  return (
    <CatalogueChoicePicker
      id="consultation-team"
      locale={locale}
      field={{ ref: focusInput }}
      options={teams.map((name) => ({ id: name, title: name }))}
      selected={selected}
      required={false}
      disabled={disabled}
      defaultOpen={openOnMount && !disabled}
      clearLabel={clearLabel}
      labels={labels}
      onChange={onChange}
    />
  );
}
