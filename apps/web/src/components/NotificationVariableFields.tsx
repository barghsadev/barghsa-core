import {
  useEffect,
  useId,
  useRef,
  type Dispatch,
  type RefCallback,
  type SetStateAction,
} from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input, Label, Textarea } from '@barghsa/ui';
import { notificationFormText, type NotificationFormKey } from '@barghsa/i18n/notification-forms';
import type { Locale } from '@barghsa/i18n/app';
import { RecordCharacterCount } from './RecordEditorLayout.js';
import {
  NOTIFICATION_VARIABLE_DESCRIPTION_LIMIT,
  NOTIFICATION_VARIABLE_LIMIT,
  NOTIFICATION_VARIABLE_NAME_LIMIT,
  notificationVariableIssues,
  type NotificationVariableDraft,
} from '../lib/notification-form.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';

export function NotificationVariableFields({
  locale,
  rows,
  onChange,
  onBlur,
  fieldRef,
  disabled,
  error,
}: {
  locale: Locale;
  rows: NotificationVariableDraft[];
  onChange: Dispatch<SetStateAction<NotificationVariableDraft[]>>;
  onBlur: () => void;
  fieldRef: RefCallback<HTMLDivElement>;
  disabled: boolean;
  error?: string | undefined;
}) {
  const prefix = useId();
  const numbers = useNumberFormatting(locale);
  const pendingFocus = useRef<number | 'add' | null>(null);
  const copy = (key: NotificationFormKey) => notificationFormText(key, locale);
  const issues = error ? notificationVariableIssues(rows) : [];
  const nameId = (rowId: number) => `${prefix}-${rowId}-name`;
  const nameHelpId = `${prefix}-name-help`;
  const descriptionHelpId = `${prefix}-description-help`;
  const example = copy('variableExample');

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    document
      .getElementById(target === 'add' ? `${prefix}-add` : `${prefix}-${target}-name`)
      ?.focus();
  }, [prefix, rows]);

  function update(
    rowId: number,
    changes: Partial<Pick<NotificationVariableDraft, 'name' | 'description'>>
  ) {
    onChange((current) =>
      current.map((row) => (row.rowId === rowId ? { ...row, ...changes } : row))
    );
  }

  return (
    <div ref={fieldRef} className="@container min-w-0 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1 text-xs text-muted-foreground">
          {rows.length ? (
            <>
              <p id={nameHelpId}>
                {copy('variableHelp')
                  .split(/(\{name\}|\{token\})/)
                  .map((part, index) =>
                    part === '{name}' || part === '{token}' ? (
                      <bdi key={index} dir="ltr" className="font-mono">
                        {part === '{name}' ? example : `{{${example}}}`}
                      </bdi>
                    ) : (
                      part
                    )
                  )}
              </p>
              <p id={descriptionHelpId}>{copy('variableDescriptionExample')}</p>
            </>
          ) : (
            <p>{copy('variableEmpty')}</p>
          )}
        </div>
        <Button
          id={`${prefix}-add`}
          data-variable-add
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || rows.length >= NOTIFICATION_VARIABLE_LIMIT}
          onClick={() => {
            const rowId = (rows.at(-1)?.rowId ?? -1) + 1;
            pendingFocus.current = rowId;
            onChange((current) => [...current, { rowId, name: '', description: null }]);
          }}
        >
          <Plus aria-hidden="true" />
          {copy('addVariable')}
        </Button>
      </div>
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((row, index) => {
            const id = `${prefix}-${row.rowId}`;
            const issue = issues[index];
            const nameIssue = issue !== 'variableDescriptionTooLong' ? issue : undefined;
            const description = row.description ?? '';
            const overLimit = description.length > NOTIFICATION_VARIABLE_DESCRIPTION_LIMIT;
            const accessibleName = copy('variableRow').replace(
              '{number}',
              numbers.number(index + 1)
            );
            return (
              <li key={row.rowId} className="min-w-0 rounded-lg border bg-muted/25 p-2.5">
                <div
                  role="group"
                  aria-label={accessibleName}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1.5 @sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto]"
                >
                  <div className="col-start-1 row-start-1 min-w-0 space-y-1">
                    <Label htmlFor={nameId(row.rowId)}>{copy('variableName')}</Label>
                    <Input
                      id={nameId(row.rowId)}
                      data-variable-name
                      autoCapitalize="none"
                      spellCheck={false}
                      dir="ltr"
                      disabled={disabled}
                      aria-invalid={Boolean(nameIssue) || undefined}
                      aria-describedby={nameIssue ? `${id}-error ${nameHelpId}` : nameHelpId}
                      maxLength={NOTIFICATION_VARIABLE_NAME_LIMIT}
                      value={row.name}
                      onBlur={onBlur}
                      onChange={(event) => update(row.rowId, { name: event.target.value })}
                    />
                  </div>
                  <div className="col-span-full row-start-2 min-w-0 space-y-1 @sm:col-span-1 @sm:col-start-2 @sm:row-start-1">
                    <Label htmlFor={`${id}-description`}>{copy('variableDescription')}</Label>
                    <Textarea
                      id={`${id}-description`}
                      data-variable-description
                      rows={1}
                      dir="auto"
                      className="min-h-11 max-h-28 resize-y bg-card py-2.5"
                      disabled={disabled}
                      aria-invalid={overLimit || undefined}
                      aria-describedby={
                        overLimit
                          ? `${id}-description-error ${descriptionHelpId}`
                          : descriptionHelpId
                      }
                      value={description}
                      onBlur={onBlur}
                      onChange={(event) => update(row.rowId, { description: event.target.value })}
                    />
                    {description && (
                      <div className="flex flex-wrap items-baseline justify-end gap-x-2">
                        {overLimit && (
                          <p
                            id={`${id}-description-error`}
                            role="alert"
                            className="me-auto text-xs text-destructive"
                          >
                            {copy('variableDescriptionTooLong')}
                          </p>
                        )}
                        <RecordCharacterCount
                          length={description.length}
                          maxLength={NOTIFICATION_VARIABLE_DESCRIPTION_LIMIT}
                          locale={locale}
                        />
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled}
                    className="col-start-2 row-start-1 mt-[calc(1em+0.25rem)] text-muted-foreground @sm:col-start-3"
                    title={copy('removeVariable')}
                    aria-label={`${copy('removeVariable')} ${row.name.trim() || accessibleName}`}
                    onClick={() => {
                      pendingFocus.current = (rows[index + 1] ?? rows[index - 1])?.rowId ?? 'add';
                      onChange((current) => current.filter((entry) => entry.rowId !== row.rowId));
                    }}
                  >
                    <X aria-hidden="true" />
                  </Button>
                  {nameIssue && (
                    <p id={`${id}-error`} className="col-span-full text-xs text-destructive">
                      {copy(nameIssue)}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {error && !issues.some(Boolean) && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
