import { useId, useState } from 'react';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { t as workspaceText } from '@barghsa/i18n/workspace';
import {
  Button,
  DatePicker,
  datePickerCalendarDate,
  dateRangePreset,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  Input,
  useFilterApply,
} from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import {
  authorizationAuditFilterKeys,
  type AuthorizationAuditFilters,
} from '../lib/authorization-audit-query.js';

export default function AuthorizationAuditFilterFields({
  draft,
  invalid,
  onChange,
}: {
  draft: AuthorizationAuditFilters;
  invalid: readonly (keyof AuthorizationAuditFilters)[];
  onChange: (patch: AuthorizationAuditFilters) => void;
}) {
  const locale = useLocale();
  const word = (key: string) => t(`admin.audit.authorization.${key}`, locale);
  const baseId = useId();
  const [submitted, setSubmitted] = useState(false);
  useFilterApply(() => {
    const first = invalid[0];
    if (!first) return () => {};
    setSubmitted(true);
    document.getElementById(`${baseId}-${first}`)?.focus();
    return null;
  });

  const renderField = (key: (typeof authorizationAuditFilterKeys)[number]) => {
    const id = `${baseId}-${key}`;
    const label = word(`filter.${key}`);
    const hasError = submitted && invalid.includes(key);
    const a11y = {
      'aria-invalid': hasError || undefined,
      'aria-describedby': hasError ? `${id}-error` : undefined,
    };
    return (
      <Field key={key} className="min-w-0">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {key === 'from' || key === 'through' ? (
          <DatePicker
            id={id}
            label={label}
            locale={locale}
            timezone="UTC"
            value={datePickerCalendarDate(draft[key] ?? '', 'UTC')}
            onChange={(date) => onChange({ [key]: date?.toISOString().slice(0, 10) ?? '' })}
            triggerProps={a11y}
          />
        ) : (
          <Input
            id={id}
            dir="ltr"
            spellCheck={false}
            autoComplete="off"
            placeholder={word(`filter.example.${key}`)}
            value={draft[key] ?? ''}
            onChange={(event) => onChange({ [key]: event.target.value })}
            {...a11y}
          />
        )}
        {hasError && <FieldError id={`${id}-error`}>{word(`filter.error.${key}`)}</FieldError>}
      </Field>
    );
  };
  const range = (preset: 'today' | 'last7', now?: Date) => {
    const { from, to } = dateRangePreset(preset, locale, 'UTC', now);
    // The shared filter ends at the next midnight. Audit filters use an inclusive UTC day.
    return {
      from: from?.slice(0, 10) ?? '',
      through: to ? new Date(Date.parse(to) - 1).toISOString().slice(0, 10) : '',
    };
  };
  const now = new Date();
  return (
    <div className="min-w-0 space-y-5">
      <FieldGroup className="grid gap-4 sm:grid-cols-2">
        {authorizationAuditFilterKeys.slice(0, 2).map(renderField)}
      </FieldGroup>
      <FieldSet className="min-w-0 gap-3">
        <FieldLegend variant="label">{workspaceText('historyDates.label', locale)}</FieldLegend>
        <p className="text-sm text-muted-foreground">{word('filter.periodHelp')}</p>
        <div className="flex flex-wrap gap-2">
          {(['today', 'last7'] as const).map((preset) => {
            const selected = range(preset, now);
            const pressed = selected.from === draft.from && selected.through === draft.through;
            return (
              <Button
                key={preset}
                type="button"
                aria-pressed={pressed}
                variant={pressed ? 'secondary' : 'outline'}
                className="min-h-11 border-border"
                onClick={() => onChange(range(preset))}
              >
                {workspaceText(`historyDates.${preset}`, locale)}
              </Button>
            );
          })}
        </div>
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          {authorizationAuditFilterKeys.slice(2).map(renderField)}
        </FieldGroup>
      </FieldSet>
    </div>
  );
}
