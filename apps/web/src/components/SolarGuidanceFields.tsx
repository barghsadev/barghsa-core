import { tSolarStaffRecord } from '@barghsa/i18n/solar-staff-record';
import { Button, Textarea } from '@barghsa/ui';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from '@barghsa/ui/form';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useLocale } from '../hooks/useLocale.js';
import {
  RecordCharacterCount,
  RecordEditorSection,
  recordEditorField,
  recordEditorGrid,
} from './RecordEditorLayout.js';

export function SolarGuidanceField<Values extends FieldValues>({
  form,
  name,
  id,
  label,
  direction,
  maxLength,
  help,
  descriptionId,
  disabled,
  required,
}: {
  form: UseFormReturn<Values>;
  name: FieldPath<Values>;
  id: string;
  label: string;
  direction: 'rtl' | 'ltr' | 'auto';
  maxLength: number;
  help?: string;
  descriptionId?: string;
  disabled: boolean;
  required?: boolean;
}) {
  const locale = useLocale();
  const multiline = !!(help || descriptionId);
  const countId = `${id}-count`;
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => {
        const value = typeof field.value === 'string' ? field.value : '';
        const length = value.trim().length;
        const overLimit = length > maxLength;
        return (
          <FormItem id={id} className={recordEditorField}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <FormLabel>{label}</FormLabel>
              <span id={countId} className="shrink-0">
                <RecordCharacterCount length={length} maxLength={maxLength} locale={locale} />
              </span>
            </div>
            <FormControl>
              <Textarea
                {...field}
                value={value}
                aria-required={required}
                aria-invalid={overLimit || undefined}
                aria-describedby={descriptionId ? `${descriptionId} ${countId}` : countId}
                disabled={disabled}
                dir={direction}
                rows={multiline ? 2 : 1}
                className={
                  multiline ? 'min-h-14 max-h-40 resize-y' : 'min-h-10 max-h-24 resize-none'
                }
              />
            </FormControl>
            {help && <FormDescription>{help}</FormDescription>}
            <FormMessage>
              {overLimit ? tSolarStaffRecord('guidanceFieldTooLong', locale) : undefined}
            </FormMessage>
          </FormItem>
        );
      }}
    />
  );
}

export function SolarGuidanceItems({
  title,
  rows,
  disabled,
  error,
  onAdd,
  onMove,
  onRemove,
  renderField,
}: {
  title: string;
  rows: { id: string }[];
  disabled: boolean;
  error: string | undefined;
  onAdd: () => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
  renderField: (index: number, language: 'fa' | 'en', label: string) => ReactNode;
}) {
  const locale = useLocale();
  const add = useRef<HTMLButtonElement>(null);
  const [moved, setMoved] = useState<{ from: number; to: number } | null>(null);
  const atLimit = rows.length >= 30;
  const copy = (key: Parameters<typeof tSolarStaffRecord>[0]) => tSolarStaffRecord(key, locale);
  const numbers = new Intl.NumberFormat(locale);
  function move(from: number, offset: -1 | 1, button: HTMLButtonElement) {
    const to = from + offset;
    if (disabled || to < 0 || to >= rows.length) return;
    const row = button.closest('fieldset');
    onMove(from, to);
    setMoved({ from: from + 1, to: to + 1 });
    requestAnimationFrame(() => {
      const next = button.disabled
        ? row?.querySelector<HTMLButtonElement>('[data-guidance-move]:not(:disabled)')
        : button;
      next?.focus();
    });
  }
  return (
    <RecordEditorSection title={title} description={copy('guidancePairHelp')}>
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {moved &&
          copy('guidanceDocumentMoved')
            .replace('{from}', numbers.format(moved.from))
            .replace('{to}', numbers.format(moved.to))}
      </span>
      {rows.map(({ id }, index) => {
        const number = numbers.format(index + 1);
        const name = copy('guidanceDocumentNumber').replace('{number}', number);
        const removeLabel = copy('guidanceRemoveDocument').replace('{number}', number);
        return (
          <fieldset key={id} className="min-w-0 rounded-lg border px-3 pb-3 pt-1">
            <legend className="sr-only">{name}</legend>
            <div className="mb-2 flex min-h-9 items-center justify-between gap-2 border-b pb-1">
              <span aria-hidden className="text-sm font-medium">
                {name}
              </span>
              <div className="ms-auto flex shrink-0 gap-1 text-muted-foreground">
                {rows.length > 1 &&
                  (
                    [
                      [-1, 'guidanceMoveDocumentUp', ArrowUp],
                      [1, 'guidanceMoveDocumentDown', ArrowDown],
                    ] as const
                  ).map(([offset, key, Icon]) => {
                    const label = copy(key).replace('{number}', number);
                    return (
                      <Button
                        key={key}
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="pointer-coarse:size-9"
                        aria-label={label}
                        title={label}
                        data-guidance-move
                        disabled={disabled || index + offset < 0 || index + offset >= rows.length}
                        onClick={(event) => move(index, offset, event.currentTarget)}
                      >
                        <Icon aria-hidden />
                      </Button>
                    );
                  })}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="pointer-coarse:size-9"
                  aria-label={removeLabel}
                  title={removeLabel}
                  disabled={disabled}
                  onClick={() => {
                    onRemove(index);
                    requestAnimationFrame(() => add.current?.focus());
                  }}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </div>
            <div className={recordEditorGrid}>
              {renderField(index, 'fa', copy('guidanceDocumentFa'))}
              {renderField(index, 'en', copy('guidanceDocumentEn'))}
            </div>
          </fieldset>
        );
      })}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {atLimit && (
        <p role="status" className="text-sm text-muted-foreground">
          {copy('guidancePairLimit')}
        </p>
      )}
      <Button
        ref={add}
        type="button"
        size="sm"
        variant="outline"
        onClick={onAdd}
        disabled={disabled || atLimit}
      >
        <Plus aria-hidden />
        {copy('guidanceAddDocument')}
      </Button>
    </RecordEditorSection>
  );
}
