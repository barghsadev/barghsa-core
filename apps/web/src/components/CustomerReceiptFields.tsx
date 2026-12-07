import { lazy, Suspense, useCallback, useState, type RefObject } from 'react';
import {
  Button,
  DatePicker,
  Input,
  Label,
  Textarea,
  cn,
  datePickerCalendarDate,
} from '@barghsa/ui';
import { FormField } from '@barghsa/ui/form';
import { t } from '@barghsa/i18n/workspace';
import { documentText } from '@barghsa/i18n/documents';
import { receiptUploadMessages } from '@barghsa/i18n/customer-receipt';
import { formatToman } from '@barghsa/i18n/numbers';
import {
  INVOICE_BANK_RECEIPT_FILE_ACCEPT,
  evaluateInvoiceBankReceiptClientFile,
  invoiceBankReceiptContentTypeFromName,
  parseBankReceiptTopUpAmountIrR,
} from '@barghsa/shared/finance/browser';
import { ChevronDown, CircleAlert, Eye, EyeOff, FileCheck, Paperclip, X } from 'lucide-react';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import type { useReceiptForm } from '../hooks/useReceiptForm.js';
import type { ReceiptFormValues } from '../lib/customer-finance-form-schemas.js';
import { normalizeIrrAmountDigits } from '../lib/invoice-bank-receipt-fields.js';
import { normalizeIrrAmountField } from '../lib/irr-amount-field.js';
import { InvoiceReceiptAllocation } from './InvoiceReceiptAllocation.js';
import { RecordNoteHelp } from './RecordEditorLayout.js';
import { RecordFileDropZone } from './RecordFileDropZone.js';

type ReceiptField = keyof ReceiptFormValues;
type RejectedSelection = {
  file: File | null;
  reason: keyof (typeof receiptUploadMessages)['en']['fileRejection'];
};
const RECEIPT_NOTE_MAX_LENGTH = 2000;
const FilePreview = lazy(() =>
  import('./FilePreview.js').then(({ FilePreview }) => ({ default: FilePreview }))
);

export function CustomerReceiptFields({
  kind,
  invoiceRemainingAmount,
  draft,
  disabled,
  maxDate,
  fileInput,
  onEdit,
}: {
  kind: 'wallet' | 'invoice';
  invoiceRemainingAmount?: string | null;
  draft: ReturnType<typeof useReceiptForm>;
  disabled: boolean;
  maxDate: string;
  fileInput: RefObject<HTMLInputElement | null>;
  onEdit: (name: ReceiptField) => void;
}) {
  const locale = useLocale();
  const { numberStyle } = useNumberFormatting(locale);
  const copy = receiptUploadMessages[locale];
  const prefix = kind === 'wallet' ? 'wallet.page' : 'invoices.details';
  const label = (key: string) => t(`${prefix}.${key}`, locale);
  const id = kind === 'wallet' ? 'receipt' : 'invoice-receipt';
  const testId = `${kind}-receipt`;
  const file = draft.values.file;
  const contentType =
    file && evaluateInvoiceBankReceiptClientFile(file).ok
      ? invoiceBankReceiptContentTypeFromName(file.name)
      : null;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [rejectedSelection, setRejectedSelection] = useState<RejectedSelection | null>(null);
  const rejection =
    rejectedSelection && rejectedSelection.file === file ? rejectedSelection.reason : null;
  const showFileError = !!draft.errors.file && (!!file || !rejection);
  const fileInvalid = showFileError || (!!rejection && !file);
  const showPreview = previewOpen && !!contentType;
  const handlePreviewError = useCallback(() => setPreviewFailed(true), []);
  const AttachmentIcon = file ? FileCheck : Paperclip;
  const PreviewIcon = previewOpen ? EyeOff : Eye;
  const amountIrR = parseBankReceiptTopUpAmountIrR(normalizeIrrAmountDigits(draft.values.amount));
  const remainingIrR =
    kind === 'invoice' ? parseBankReceiptTopUpAmountIrR(invoiceRemainingAmount) : null;
  const amountHelp =
    amountIrR === null
      ? remainingIrR === null
        ? copy.amountHelp
        : copy.invoiceBalanceHelp
      : copy.tomanEquivalent.replace('{amount}', formatToman(amountIrR, locale, { numberStyle }));
  const { register } = draft.form;
  const noteRef = useCallback(
    (element: HTMLTextAreaElement | null) =>
      register('customerNote').ref(
        element
          ? {
              focus: () => {
                const disclosure = element.closest('details');
                if (disclosure) disclosure.open = true;
                element.focus();
              },
            }
          : null
      ),
    [register]
  );

  function changeFile(nextFile: File | null) {
    setPreviewOpen(false);
    setPreviewFailed(false);
    setRejectedSelection(null);
    draft.field('file')[1](nextFile);
    onEdit('file');
  }

  function chooseFiles(files: File[]) {
    const next = files[0];
    if (disabled || !next) return;
    const result = evaluateInvoiceBankReceiptClientFile(next);
    const reason = files.length > 1 ? 'multiple' : result.ok ? null : result.reason;
    const selected = reason ? file : next;
    const input = fileInput.current;
    if (input && (input.files?.[0] ?? null) !== selected) {
      if (selected) {
        const transfer = new DataTransfer();
        transfer.items.add(selected);
        input.files = transfer.files;
      } else {
        input.value = '';
      }
    }
    if (reason) {
      setRejectedSelection({ file, reason });
      return;
    }
    changeFile(next);
  }

  function feedback(name: ReceiptField) {
    const error = draft.errors[name];
    return error ? (
      <p id={draft.errorId(name)} role="alert" className="text-sm text-destructive">
        {error.message}
      </p>
    ) : null;
  }

  function textInput(
    name: Exclude<ReceiptField, 'file' | 'customerNote'>,
    suffix: string,
    inputLabel: string
  ) {
    const fieldId = `${id}-${suffix}`;
    const [value, setValue] = draft.field(name);
    const amount = name === 'amount';
    const date = name === 'paymentDate';
    const canUseBalance = amount && remainingIrR !== null;
    const help = amount ? amountHelp : name === 'payerReference' ? copy.bankReferenceHelp : null;
    const { onBlur, ...binding } = draft.bind(name);
    return (
      <div className="min-w-0 space-y-1">
        <Label htmlFor={fieldId}>{inputLabel}</Label>
        {date && locale === 'fa' ? (
          <DatePicker
            id={fieldId}
            label={inputLabel}
            locale={locale}
            // Receipts use a date-only value and the existing UTC day limit.
            timezone="UTC"
            value={datePickerCalendarDate(value, 'UTC')}
            maxDate={datePickerCalendarDate(maxDate, 'UTC')}
            showYearSelect
            compactLabel
            disabled={disabled}
            className="min-h-11"
            triggerProps={{ ...binding, 'aria-required': true }}
            onBlur={onBlur}
            onChange={(selected) => {
              setValue(
                selected
                  ? `${selected.getFullYear()}-${String(selected.getMonth() + 1).padStart(2, '0')}-${String(selected.getDate()).padStart(2, '0')}`
                  : ''
              );
              onEdit(name);
            }}
          />
        ) : (
          <Input
            {...binding}
            onBlur={onBlur}
            id={fieldId}
            data-testid={`${testId}-${suffix}`}
            type={date ? 'date' : 'text'}
            inputMode={amount ? 'numeric' : undefined}
            dir={amount ? 'ltr' : undefined}
            autoComplete={date ? undefined : 'off'}
            max={date ? maxDate : undefined}
            maxLength={!date && !amount ? 128 : undefined}
            aria-required={name !== 'bankName' || undefined}
            aria-describedby={
              [help ? `${fieldId}-hint` : null, binding['aria-describedby']]
                .filter(Boolean)
                .join(' ') || undefined
            }
            value={value}
            disabled={disabled}
            onChange={(event) => {
              setValue(
                amount ? normalizeIrrAmountField(event.currentTarget) : event.currentTarget.value
              );
              onEdit(name);
            }}
          />
        )}
        {feedback(name)}
        {help && (
          <div
            className={
              canUseBalance ? 'flex min-w-0 items-center justify-between gap-2' : undefined
            }
          >
            <p
              id={`${fieldId}-hint`}
              data-testid={amount && amountIrR !== null ? `${testId}-toman` : undefined}
              className={cn(
                'min-w-0 text-xs text-muted-foreground',
                amount && amountIrR !== null && 'font-medium text-foreground'
              )}
            >
              <bdi>{help}</bdi>
            </p>
            {canUseBalance && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 shrink-0 px-2 text-primary"
                disabled={disabled || amountIrR === remainingIrR}
                aria-describedby={amountIrR === null ? `${fieldId}-hint` : undefined}
                onClick={() => {
                  setValue(remainingIrR.toString());
                  onEdit('amount');
                  draft.form.setFocus('amount');
                }}
              >
                {copy.useInvoiceBalance}
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  const attachment = (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={`${id}-file`}>{label('receiptFileLabel')}</Label>
      <FormField
        control={draft.form.control}
        name="file"
        render={({ field }) => (
          <RecordFileDropZone
            disabled={disabled}
            onFiles={chooseFiles}
            className={cn(
              'relative min-h-11 flex-nowrap gap-2 py-2 text-sm focus-within:ring-2 focus-within:ring-foreground focus-within:ring-offset-2',
              disabled ? 'bg-muted/45 opacity-70' : 'hover:bg-muted/55',
              fileInvalid && 'border-destructive'
            )}
          >
            <AttachmentIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span aria-hidden="true" className="min-w-0 flex-1 truncate" title={file?.name}>
              {file ? <bdi>{file.name}</bdi> : t('invoices.details.receiptChooseFile', locale)}
            </span>
            {file && (
              <span aria-hidden="true" className="shrink-0 text-xs font-medium text-primary">
                {t('invoices.details.receiptChangeFile', locale)}
              </span>
            )}
            <input
              ref={(element) => {
                field.ref(element);
                fileInput.current = element;
              }}
              onBlur={field.onBlur}
              aria-required="true"
              aria-invalid={fileInvalid || undefined}
              aria-describedby={[
                `${id}-file-hint`,
                showFileError ? draft.errorId('file') : null,
                rejection ? `${id}-file-rejection` : null,
              ]
                .filter(Boolean)
                .join(' ')}
              id={`${id}-file`}
              data-testid={`${testId}-file`}
              name="receiptFile"
              type="file"
              accept={INVOICE_BANK_RECEIPT_FILE_ACCEPT}
              disabled={disabled}
              onChange={(event) => chooseFiles(Array.from(event.currentTarget.files ?? []))}
              className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </RecordFileDropZone>
        )}
      />
      <p id={`${id}-file-hint`} className="text-xs text-muted-foreground">
        {label('receiptFileHint')}
        {!file && <span className="hidden [@media(pointer:fine)]:inline"> {copy.dropReceipt}</span>}
      </p>
      {showFileError && feedback('file')}
      {rejection && (
        <p
          id={`${id}-file-rejection`}
          role="alert"
          className="flex items-start gap-2 rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {copy.fileRejection[rejection]} {file && copy.fileKept}
          </span>
        </p>
      )}
      {file && (
        <>
          <div className="flex flex-wrap items-center gap-x-2">
            {contentType && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 px-2 text-primary"
                aria-expanded={previewOpen}
                aria-controls={`${id}-file-preview`}
                disabled={disabled}
                onClick={() => {
                  setPreviewFailed(false);
                  setPreviewOpen(!previewOpen);
                }}
              >
                <PreviewIcon aria-hidden="true" />
                {previewOpen ? copy.hideReceiptPreview : copy.previewReceipt}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 px-2 text-muted-foreground"
              disabled={disabled}
              onClick={() => {
                const input = fileInput.current;
                if (input) input.value = '';
                changeFile(null);
                input?.focus();
              }}
            >
              <X aria-hidden="true" />
              {copy.removeReceipt}
            </Button>
          </div>
          {contentType && (
            <div
              id={`${id}-file-preview`}
              hidden={!previewOpen}
              className="space-y-2 rounded-lg border bg-muted/25 p-3 [&_img]:max-h-96"
            >
              {previewOpen && (
                <>
                  {contentType === 'application/pdf' && (
                    <p className="text-xs text-muted-foreground">{copy.previewFirstPage}</p>
                  )}
                  <Suspense
                    fallback={
                      <p role="status" className="text-sm text-muted-foreground">
                        {documentText('previewLoading', locale)}
                      </p>
                    }
                  >
                    <FilePreview
                      file={file}
                      name={file.name}
                      locale={locale}
                      contentType={contentType}
                      onError={handlePreviewError}
                    />
                  </Suspense>
                  {previewFailed && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {documentText('previewUnavailable', locale)}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );

  return (
    <div className="@container min-w-0">
      <div className={cn('grid items-start gap-4', showPreview && '@min-[36rem]:grid-cols-2')}>
        {attachment}
        <div
          className={cn(
            'grid min-w-0 gap-x-4 gap-y-3 @min-[28rem]:grid-cols-2',
            showPreview && '@min-[36rem]:grid-cols-1'
          )}
        >
          {textInput('amount', 'amount', label('receiptAmountLabel'))}
          {textInput('paymentDate', 'date', label('receiptDateLabel'))}
          {amountIrR !== null && remainingIrR !== null && (
            <InvoiceReceiptAllocation
              amount={amountIrR}
              remaining={remainingIrR}
              locale={locale}
              className="col-span-full"
            />
          )}
          {textInput('payerReference', 'payer-ref', copy.bankReference)}
          {textInput('bankName', 'bank-name', t('invoices.details.receiptBankNameLabel', locale))}
          <div className="col-span-full min-w-0 space-y-1">
            <details className="group min-w-0 rounded-lg border bg-muted/20">
              <summary
                aria-labelledby={`${id}-note-label`}
                aria-describedby={
                  draft.errors.customerNote ? draft.errorId('customerNote') : undefined
                }
                className="flex min-h-11 min-w-0 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
              >
                <span className="min-w-0">
                  <span id={`${id}-note-label`} className="block font-medium text-primary">
                    {label('receiptNoteLabel')}
                  </span>
                  {draft.values.customerNote.trim() && (
                    <bdi className="mt-0.5 line-clamp-1 text-xs text-muted-foreground [overflow-wrap:anywhere] group-open:hidden">
                      {draft.values.customerNote}
                    </bdi>
                  )}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="min-w-0 space-y-1 px-3 pb-2">
                <Label htmlFor={`${id}-note`} className="sr-only">
                  {label('receiptNoteLabel')}
                </Label>
                <Textarea
                  {...draft.bind('customerNote')}
                  ref={noteRef}
                  id={`${id}-note`}
                  data-testid={`${testId}-note`}
                  rows={2}
                  dir="auto"
                  maxLength={RECEIPT_NOTE_MAX_LENGTH}
                  value={draft.values.customerNote}
                  disabled={disabled}
                  className="min-h-14 max-h-36"
                  aria-describedby={[
                    `${id}-note-hint`,
                    draft.errors.customerNote ? draft.errorId('customerNote') : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onChange={(event) => {
                    draft.field('customerNote')[1](event.target.value);
                    onEdit('customerNote');
                  }}
                />
                <RecordNoteHelp
                  id={`${id}-note-hint`}
                  locale={locale}
                  length={draft.values.customerNote.length}
                  maxLength={RECEIPT_NOTE_MAX_LENGTH}
                >
                  {t('invoices.details.receiptNoteHint', locale)} {copy.noteExample}
                </RecordNoteHelp>
              </div>
            </details>
            {feedback('customerNote')}
          </div>
        </div>
      </div>
    </div>
  );
}
