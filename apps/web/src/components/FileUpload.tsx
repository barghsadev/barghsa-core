import { useId, useRef, useState, type DragEvent } from 'react';
import { Alert, AlertDescription, Button, DynamicFieldArray, cn } from '@barghsa/ui';
import { FileText, Upload } from 'lucide-react';
import { useFileSelectionKey } from '../hooks/useFileSelectionKey.js';
import { FilePreview } from './FilePreview.js';
import {
  recordFilePicker,
  recordFilePickerAction,
  recordFilePickerHelp,
} from './RecordEditorLayout.js';
import { documentText } from '@barghsa/i18n/documents';
import type { Locale } from '@barghsa/i18n/app';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import {
  validateUploadFiles,
  uploadContentType,
  type FileUploadPolicy,
  type FileValidationError,
} from '../lib/file-upload.js';

export type FileUploadProgress = {
  loaded: number;
  total: number;
  phase: 'uploading' | 'confirming' | 'failed' | 'paused';
};
export function FileUpload({
  value,
  onChange,
  policy,
  policyUnavailable = false,
  onRetryPolicy,
  locale,
  maxFiles = 1,
  disabled = false,
  progress,
  onAccessDenied,
}: {
  value: readonly File[];
  onChange: (files: File[]) => void;
  policy: FileUploadPolicy | null;
  policyUnavailable?: boolean;
  onRetryPolicy?: () => void;
  locale: Locale;
  maxFiles?: number;
  disabled?: boolean;
  progress?: readonly (FileUploadProgress & { file: File })[];
  onAccessDenied?: (() => void) | undefined;
}) {
  const word = (key: string) => documentText(key, locale),
    numbers = useNumberFormatting(locale);
  const id = useId(),
    input = useRef<HTMLInputElement>(null);
  const browse = useRef<HTMLButtonElement>(null);
  const fileKey = useFileSelectionKey();
  const [rejection, setRejection] = useState<{
      policy: FileUploadPolicy;
      issue: FileValidationError;
    } | null>(null),
    [dragging, setDragging] = useState(false);
  const [previews, setPreviews] = useState<readonly File[]>([]);
  const blocked = disabled || !policy || !policy.formats.length;
  const retryPolicy = policyUnavailable ? onRetryPolicy : undefined;
  const noFormats = policy && !policy.formats.length;
  const interpolate = (key: string, values: Record<string, string>) =>
    word(key).replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => values[name] ?? whole);
  function size(bytes: number) {
    return bytes >= 1048576
      ? `${numbers.number(bytes / 1048576, { maximumFractionDigits: 1 })} ${word('sizeMb')}`
      : bytes >= 1024
        ? `${numbers.number(bytes / 1024, { maximumFractionDigits: 1 })} ${word('sizeKb')}`
        : `${numbers.number(bytes)} ${word('sizeBytes')}`;
  }
  const requirements = policy?.formats.length
    ? interpolate(maxFiles === 1 ? 'singleFileRequirements' : 'fileRequirements', {
        formats: `\u2066${policy.formats.map((format) => format.extension).join(', ')}\u2069`,
        size: size(policy.maxSizeBytes),
        count: numbers.number(maxFiles),
      })
    : noFormats
      ? word('noFileFormats')
      : !policy
        ? policyUnavailable
          ? retryPolicy && word('policyError')
          : word('policyLoading')
        : null;
  const selectedIssue = policy?.formats.length
    ? validateUploadFiles(value, policy, maxFiles)
    : null;
  const rejectedIssue =
    rejection && rejection.policy === policy && !(disabled && progress) ? rejection.issue : null;
  const issue = selectedIssue ?? rejectedIssue;
  const keptSelection = !!rejectedIssue && !selectedIssue && value.length > 0;
  const problem = issue
    ? interpolate(`fileError${issue.code[0]!.toUpperCase()}${issue.code.slice(1)}`, {
        name: issue.file?.name ?? '',
        count: numbers.number(maxFiles),
        size: policy ? size(policy.maxSizeBytes) : '',
        type: issue.file
          ? issue.file.name.lastIndexOf('.') >= 0
            ? issue.file.name.slice(issue.file.name.lastIndexOf('.')).toLowerCase()
            : issue.file.type || issue.file.name
          : '',
      })
    : null;
  const problemFile = selectedIssue?.file;
  const description = [requirements && `${id}-rules`, problem && `${id}-error`]
    .filter(Boolean)
    .join(' ');
  function choose(files: File[]) {
    if (blocked || !policy) return;
    const next = maxFiles > 1 ? [...new Set([...value, ...files])] : files;
    const issue = validateUploadFiles(next, policy, maxFiles);
    setRejection(issue ? { policy, issue } : null);
    if (!issue) {
      setPreviews((current) => current.filter((file) => next.includes(file)));
      onChange(next);
    }
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (!blocked && event.dataTransfer.files.length) choose([...event.dataTransfer.files]);
  }

  return (
    <div
      className="flex min-w-0 flex-col gap-2.5"
      data-slot="file-upload"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
    >
      <input
        ref={input}
        id={id}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label={word('file')}
        multiple={maxFiles > 1}
        accept={policy?.formats.map((format) => format.extension).join(',')}
        disabled={blocked}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.currentTarget.value = '';
          if (files.length) choose(files);
        }}
      />
      <div
        data-slot="record-file-drop"
        data-dragging={(dragging && !blocked) || undefined}
        className={cn(recordFilePicker, progress && 'hidden')}
        onDragOver={(event) => {
          event.preventDefault();
          if (event.dataTransfer.types.includes('Files')) setDragging(!blocked);
        }}
        onDragLeave={(event) => {
          if (
            !(event.relatedTarget instanceof Node) ||
            !event.currentTarget.contains(event.relatedTarget)
          )
            setDragging(false);
        }}
        onDrop={drop}
      >
        <Button
          ref={browse}
          type="button"
          variant="outline"
          disabled={disabled || (blocked && !retryPolicy)}
          focusableWhenDisabled
          aria-describedby={description || undefined}
          className={cn(recordFilePickerAction, 'aria-disabled:opacity-50')}
          onClick={retryPolicy ?? (() => input.current?.click())}
        >
          {!retryPolicy && <Upload aria-hidden="true" className="size-4 shrink-0" />}
          {word(
            retryPolicy
              ? 'retry'
              : maxFiles > 1
                ? 'chooseFiles'
                : value.length
                  ? 'changeSelectedFile'
                  : 'chooseFile'
          )}
        </Button>
        {requirements && (
          <div className={recordFilePickerHelp}>
            {!blocked && <p className="hidden [@media(pointer:fine)]:block">{word('dropHere')}</p>}
            <p
              id={`${id}-rules`}
              role={policyUnavailable || noFormats ? 'alert' : undefined}
              className={policyUnavailable || noFormats ? 'text-destructive' : undefined}
            >
              {requirements}
            </p>
          </div>
        )}
      </div>
      {problem && !problemFile && (
        <Alert id={`${id}-error`} variant="destructive" className="min-w-0">
          <AlertDescription className="wrap-anywhere">
            {problem}
            {keptSelection && (
              <span className="mt-1 block text-foreground">
                {word(value.length === 1 ? 'keptFileSelection' : 'keptFilesSelection')}
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      <DynamicFieldArray
        className={value.length ? '' : 'hidden'}
        emptyFocusRef={browse}
        value={value}
        getItemKey={fileKey}
        disabled={disabled}
        reorder={maxFiles > 1}
        maxItems={maxFiles}
        removeLabel={(file) => interpolate('removeFile', { name: file.name })}
        moveUpLabel={(file) => interpolate('moveFileUp', { name: file.name })}
        moveDownLabel={(file) => interpolate('moveFileDown', { name: file.name })}
        onChange={(files) => {
          setRejection(null);
          setPreviews((current) => current.filter((file) => files.includes(file)));
          onChange(files);
        }}
        renderItem={(file, _index, actions) => {
          const invalid = file === problemFile;
          const transfer = progress?.find((item) => item.file === file);
          const percent = transfer
            ? Math.min(
                100,
                Math.max(0, Math.floor((transfer.loaded / Math.max(1, transfer.total)) * 100))
              )
            : 0;
          return (
            <div
              className={cn(
                'min-w-0 space-y-2 rounded-lg border px-3 py-2.5',
                invalid && 'border-destructive/35'
              )}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex min-w-0 grow basis-52 items-center gap-2">
                  <FileText aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">
                      <bdi>{file.name}</bdi>
                    </p>
                    <p className="text-xs text-muted-foreground">{size(file.size)}</p>
                  </div>
                </div>
                <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
                  {!disabled && actions}
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-primary"
                    aria-label={`${word('preview')}: ${file.name}`}
                    aria-expanded={previews.includes(file)}
                    onClick={() =>
                      setPreviews((current) =>
                        current.includes(file)
                          ? current.filter((item) => item !== file)
                          : [...current, file]
                      )
                    }
                  >
                    {word(previews.includes(file) ? 'hidePreview' : 'preview')}
                  </Button>
                </div>
              </div>
              {invalid && problem && (
                <p
                  id={`${id}-error`}
                  role="alert"
                  className="wrap-anywhere text-sm text-destructive"
                >
                  {problem} {word('selectedFileUnavailable')}
                </p>
              )}
              {previews.includes(file) && (
                <FilePreview
                  file={file}
                  name={file.name}
                  locale={locale}
                  contentType={(policy && uploadContentType(file, policy)) || file.type}
                  onAccessDenied={onAccessDenied}
                />
              )}
              {transfer && transfer.phase !== 'failed' && (
                <>
                  <div
                    role="progressbar"
                    aria-label={interpolate('fileProgress', { name: file.name })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-valuetext={
                      transfer.phase === 'confirming'
                        ? word('confirming')
                        : `${numbers.number(percent)}%`
                    }
                    className="h-2 overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full bg-primary motion-safe:transition-[width]"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                  <p
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="text-sm text-muted-foreground"
                  >
                    {word(transfer.phase)} · {numbers.number(percent)}% · {size(transfer.loaded)} /{' '}
                    {size(transfer.total)}
                  </p>
                </>
              )}
            </div>
          );
        }}
      />
    </div>
  );
}
