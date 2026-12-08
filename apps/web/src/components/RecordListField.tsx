import { useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input, Label, Textarea } from '@barghsa/ui';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { httpsUrl, policyListItemMaxLength } from '../lib/knowledge-policy-form.js';
import { RecordNoteHelp } from './RecordEditorLayout.js';

/** Present the same draft as individual entries or as a pasteable list. */
export function RecordListField({
  id,
  label,
  value,
  onChange,
  onBlur,
  focusRef,
  limit,
  rowHelp,
  bulkHelp,
  guidance,
  descriptionId,
  invalid,
  urls = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  focusRef: (element: HTMLElement | null) => void;
  limit: number;
  rowHelp: string;
  bulkHelp: string;
  guidance?: string;
  descriptionId?: string | undefined;
  invalid: boolean;
  urls?: boolean;
}) {
  const locale = useLocale();
  const { number } = useNumberFormatting(locale);
  const copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
    knowledgePolicyFormText(key, locale);
  const lines = value.split(/\r?\n/);
  const entries = lines.filter((item) => item.trim());
  const excess = Math.max(0, entries.length - limit);
  const [editingBulk, setEditingBulk] = useState(false);
  const bulk = editingBulk || lines.length > limit;
  const invalidLine = (line: string) => {
    const item = line.trim();
    return item !== '' && (urls ? !httpsUrl(item) : item.length > policyListItemMaxLength);
  };
  const invalidRows = !bulk && invalid ? lines.map(invalidLine) : [];
  const firstInvalidRow = bulk ? lines.findIndex(invalidLine) : invalidRows.indexOf(true);
  const focusRow = Math.max(0, firstInvalidRow);
  const rowErrors = firstInvalidRow < 0 ? [invalid] : invalidRows;
  const focusId = useRef<string | null>(null);
  const helpId = `${id}-help`;
  const guidanceId = guidance ? `${id}-guidance` : undefined;
  const lineErrorId = bulk && firstInvalidRow >= 0 ? `${id}-line-error` : undefined;
  const guidanceAndHelp = [guidanceId, helpId].filter(Boolean).join(' ');
  const describedBy = [lineErrorId, descriptionId, guidanceAndHelp].filter(Boolean).join(' ');
  const rowId = (index: number) => (index === 0 ? id : `${id}-${index + 1}`);
  useEffect(() => {
    if (!focusId.current) return;
    document.getElementById(focusId.current)?.focus();
    focusId.current = null;
  }, [value, bulk]);

  function add() {
    focusId.current = rowId(lines.length);
    onChange(`${value}\n`);
  }
  function remove(index: number) {
    focusId.current = rowId(Math.max(0, Math.min(index, lines.length - 2)));
    onChange(lines.filter((_, row) => row !== index).join('\n'));
  }
  function toggleBulk() {
    focusId.current = id;
    if (bulk) onChange(entries.join('\n'));
    setEditingBulk(!bulk);
  }

  function selectInvalidLine() {
    const field = document.getElementById(id);
    if (!(field instanceof HTMLTextAreaElement) || firstInvalidRow < 0) return;
    const start = lines
      .slice(0, firstInvalidRow)
      .reduce((offset, line) => offset + line.length + 1, 0);
    field.focus();
    field.setSelectionRange(start, start + lines[firstInvalidRow]!.length);
    if (field.scrollHeight <= field.clientHeight) return;

    // WebKit can select a line without scrolling it into view.
    const style = getComputedStyle(field);
    const measure = document.createElement('div');
    Object.assign(measure.style, {
      position: 'fixed',
      visibility: 'hidden',
      boxSizing: 'border-box',
      width: `${field.clientWidth}px`,
      paddingLeft: style.paddingLeft,
      paddingRight: style.paddingRight,
      paddingTop: style.paddingTop,
      font: style.font,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      whiteSpace: style.whiteSpace,
      overflowWrap: style.overflowWrap,
      wordBreak: style.wordBreak,
      tabSize: style.tabSize,
      direction: style.direction,
    });
    measure.textContent = field.value.slice(0, start) + '\u200b';
    document.body.append(measure);
    field.scrollTop = measure.getBoundingClientRect().height - field.clientHeight / 2;
    measure.remove();
  }

  function pasteRows(event: ClipboardEvent<HTMLInputElement>, index: number) {
    const pasted = event.clipboardData
      .getData('text/plain')
      .split(/\r\n?|\n/)
      .filter((line) => line.trim());
    if (pasted.length < 2) return;

    event.preventDefault();
    const { value: current, selectionStart, selectionEnd } = event.currentTarget;
    const append = Boolean(current.trim()) && selectionStart === selectionEnd;
    if (!append) {
      pasted[0] = current.slice(0, selectionStart ?? 0) + pasted[0];
      pasted[pasted.length - 1] += current.slice(selectionEnd ?? current.length);
    }
    const start = append ? index + 1 : index;
    const next = [...lines.slice(0, start), ...pasted, ...lines.slice(index + 1)];
    focusId.current = next.length > limit ? id : rowId(start + pasted.length - 1);
    onChange(next.join('\n'));
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id}>{label}</Label>
        <Button type="button" variant="ghost" size="sm" disabled={excess > 0} onClick={toggleBulk}>
          {copy(bulk ? 'editIndividualItems' : 'editPastedList')}
        </Button>
      </div>
      {guidance && (
        <p id={guidanceId} className="text-sm text-muted-foreground">
          {guidance}
        </p>
      )}
      {bulk ? (
        <Textarea
          id={id}
          ref={focusRef}
          value={value}
          rows={3}
          className="max-h-48 resize-y"
          dir={urls ? 'ltr' : 'auto'}
          aria-required="true"
          aria-invalid={invalid || excess > 0 || !!lineErrorId || undefined}
          aria-describedby={describedBy}
          onBlur={onBlur}
          onChange={(event) => {
            setEditingBulk(true);
            onChange(event.target.value);
          }}
        />
      ) : (
        <>
          <div className="max-h-72 space-y-1.5 overflow-y-auto px-1 py-1">
            {lines.map((line, index) => (
              <div key={index} className="flex min-w-0 items-center gap-1.5">
                <Input
                  id={rowId(index)}
                  ref={index === focusRow ? focusRef : undefined}
                  inputMode={urls ? 'url' : undefined}
                  autoCapitalize={urls ? 'none' : undefined}
                  autoCorrect={urls ? 'off' : undefined}
                  spellCheck={urls ? false : undefined}
                  dir={urls ? 'ltr' : line ? 'auto' : undefined}
                  aria-label={
                    index
                      ? copy(urls ? 'webAddressNumber' : 'listItemNumber').replace(
                          '{number}',
                          number(index + 1)
                        )
                      : undefined
                  }
                  className="min-w-0"
                  value={line}
                  aria-required={lines.length === 1 || undefined}
                  aria-invalid={rowErrors[index] || undefined}
                  aria-describedby={
                    firstInvalidRow < 0 || rowErrors[index] ? describedBy : guidanceAndHelp
                  }
                  onBlur={onBlur}
                  onPaste={(event) => pasteRows(event, index)}
                  onChange={(event) => {
                    const next = [...lines];
                    next[index] = event.target.value;
                    onChange(next.join('\n'));
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    if (index < lines.length - 1)
                      document.getElementById(rowId(index + 1))?.focus();
                    else if (line.trim() && lines.length < limit) add();
                  }}
                />
                {(line || lines.length > 1) && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                    aria-label={copy('removeListItem').replace('{number}', number(index + 1))}
                    title={copy('removeListItem').replace('{number}', number(index + 1))}
                    onClick={() => remove(index)}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="bg-card"
            disabled={lines.length >= limit || !lines.at(-1)?.trim()}
            onClick={add}
          >
            <Plus aria-hidden="true" className="size-4" />
            {copy(urls ? 'addSourceAddress' : 'addPolicyItem')}
          </Button>
        </>
      )}
      {lineErrorId && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p id={lineErrorId} className="text-sm text-destructive">
            {copy(urls ? 'listInvalidWebLine' : 'listLongItemLine')
              .replace('{number}', number(firstInvalidRow + 1))
              .replace('{limit}', number(policyListItemMaxLength))}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-describedby={lineErrorId}
            onClick={selectInvalidLine}
          >
            {copy('selectListLine')}
          </Button>
        </div>
      )}
      <RecordNoteHelp
        id={helpId}
        locale={locale}
        length={entries.length}
        maxLength={limit}
        invalid={excess > 0}
      >
        {excess > 0
          ? copy('listRemoveExcess').replace('{count}', number(excess))
          : bulk
            ? bulkHelp
            : rowHelp}
      </RecordNoteHelp>
    </div>
  );
}
