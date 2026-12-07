import { useRef, useState, type RefObject } from 'react';
import { Button, cn } from '@barghsa/ui';
import { FileText, Paperclip, X } from 'lucide-react';
import { tCorrectionForm } from '@barghsa/i18n/crm-correction-forms';
import type { Locale } from '@barghsa/i18n/app';
import { isAllowedInvoiceReceiptFile } from '../lib/invoice-bank-receipt-fields.js';
import { recordFilePickerAction, recordFilePickerHelp } from './RecordEditorLayout.js';
import { RecordFileDropZone } from './RecordFileDropZone.js';

export const verificationEvidenceLimit = 5;

export function VerificationEvidencePicker({
  id,
  pickerId = id + '-picker',
  locale,
  inputRef,
  accept,
  instructions,
  chooseLabel,
  emptyLabel,
  files,
  error,
  disabled,
  onChange,
}: {
  id: string;
  pickerId?: string;
  locale: Locale;
  inputRef: RefObject<HTMLInputElement | null>;
  accept: string;
  instructions: string;
  chooseLabel: string;
  emptyLabel: string;
  files: readonly File[];
  error?: string | undefined;
  disabled: boolean;
  onChange: (files: File[]) => void;
}) {
  const picker = useRef<HTMLButtonElement>(null);
  const [limitExceeded, setLimitExceeded] = useState(false);
  const text = (key: string) => tCorrectionForm('crm.evidence.' + key, locale);
  const message = limitExceeded ? text('fileLimit') : error;

  function reflectFiles(selected: readonly File[]) {
    const input = inputRef.current;
    if (!input) return;
    if (!selected.length || typeof DataTransfer !== 'function') {
      input.value = '';
      return;
    }
    const transfer = new DataTransfer();
    for (const file of selected) transfer.items.add(file);
    input.files = transfer.files;
  }

  function addFiles(added: File[], fromPicker = false) {
    if (disabled || !added.length) return;
    const selected = [...files, ...added];
    if (selected.length > verificationEvidenceLimit) {
      if (fromPicker) reflectFiles(files);
      setLimitExceeded(true);
      return;
    }
    setLimitExceeded(false);
    if (!fromPicker || files.length) reflectFiles(selected);
    onChange(selected);
  }

  return (
    <div className="min-w-0 space-y-2">
      <input
        ref={inputRef}
        hidden
        id={id}
        type="file"
        aria-labelledby={id + '-rules'}
        aria-required="true"
        multiple
        accept={accept}
        disabled={disabled}
        onChange={(event) => addFiles(Array.from(event.target.files ?? []), true)}
      />
      <RecordFileDropZone disabled={disabled} onFiles={addFiles}>
        <Button
          id={pickerId}
          ref={picker}
          type="button"
          variant="outline"
          className={recordFilePickerAction}
          disabled={disabled}
          aria-invalid={!!error || (limitExceeded && !files.length) || undefined}
          aria-describedby={[id + '-rules', id + '-selected', message && id + '-error']
            .filter(Boolean)
            .join(' ')}
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="size-4 shrink-0" aria-hidden="true" />
          {files.length ? text('addFiles') : chooseLabel}
        </Button>
        <div className={recordFilePickerHelp}>
          <p className="hidden [@media(pointer:fine)]:block">{text('dropFiles')}</p>
          <p id={id + '-rules'}>{instructions}</p>
        </div>
      </RecordFileDropZone>
      <p id={id + '-selected'} className="sr-only" aria-live="polite">
        {files.length ? files.map((file) => file.name).join(' · ') : emptyLabel}
      </p>
      {message && (
        <p id={id + '-error'} role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      {!!files.length && (
        <ul aria-label={text('selectedFiles')} className="divide-y rounded-lg border bg-card">
          {files.map((file, index) => {
            const invalid = !isAllowedInvoiceReceiptFile(file);
            const remove = text('removeFile').replace('{name}', file.name);
            return (
              <li key={index} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
                <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                  <bdi>{file.name}</bdi>
                  {invalid && <p className="text-xs text-destructive">{text('checkFile')}</p>}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn('touch-action size-9 shrink-0', invalid && 'text-destructive')}
                  aria-label={remove}
                  title={remove}
                  disabled={disabled}
                  onClick={() => {
                    const remaining = files.filter((_, fileIndex) => index !== fileIndex);
                    reflectFiles(remaining);
                    setLimitExceeded(false);
                    onChange(remaining);
                    picker.current?.focus();
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
