import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Eye, EyeOff, FileUp, X } from 'lucide-react';
import { Alert, Button, Label, Textarea, cn } from '@barghsa/ui';
import { t } from '@barghsa/i18n/crm';
import { verificationConfigText as copy } from '@barghsa/i18n/verification-config';
import { profileVerificationMethods } from '@barghsa/i18n/profile-verification-methods';
import { invoiceBankReceiptContentTypeFromName } from '@barghsa/shared/finance/browser';
import type {
  VerificationDocumentType,
  VerificationPolicy,
  VerificationProfileType,
} from '@barghsa/shared/verification';
import {
  uploadVerificationEvidence,
  isAllowedInvoiceReceiptFile,
  INVOICE_BANK_RECEIPT_FILE_ACCEPT,
} from '../lib/invoice-bank-receipt-upload.js';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { RecordEditorActions, RecordNoteHelp, recordEditorSurface } from './RecordEditorLayout.js';
import { RecordFileDropZone, syncSingleFileInput } from './RecordFileDropZone.js';
import type { TeamAction } from './TeamActionDialog.js';

type ReviewIssue =
  | { field: 'reason' | 'override' | 'upload' }
  | { field: 'document'; document: VerificationDocumentType };
type VerificationAction = 'verify' | 'unverify' | 'reverify';
type FileRejection = 'invalidEvidence' | 'singleEvidenceFile';
const verificationEffects = {
  verify: 'verifyEffect',
  unverify: 'removeEffect',
  reverify: 'recheckEffect',
} as const;
const noteLimit = 1000;
const FilePreview = lazy(() =>
  import('./FilePreview.js').then(({ FilePreview }) => ({ default: FilePreview }))
);

export function ProfileVerificationReview({
  profileId,
  profileType,
  status,
  title,
  current,
  policy,
  canOverride,
  disabled,
  onReview,
  onPendingChange,
}: {
  profileId: string;
  profileType: VerificationProfileType;
  status: string;
  title: string;
  current: boolean;
  policy: VerificationPolicy['INDIVIDUAL'] & { allowManualOverride: boolean };
  canOverride: boolean;
  disabled: boolean;
  onReview: (action: TeamAction, summary: ReactNode) => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const locale = useLocale(),
    text = (key: Parameters<typeof copy>[0]) => copy(key, locale);
  const { number } = useNumberFormatting(locale);
  const [selected, setSelected] = useState<VerificationAction>('verify');
  const [reasons, setReasons] = useState<Partial<Record<VerificationAction, string>>>({});
  const [override, setOverride] = useState(false),
    [overrideReason, setOverrideReason] = useState('');
  const [files, setFiles] = useState<Partial<Record<VerificationDocumentType, File>>>({});
  const [rejections, setRejections] = useState<
    Partial<Record<VerificationDocumentType, FileRejection>>
  >({});
  const [preview, setPreview] = useState<VerificationDocumentType | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const failPreview = useCallback(() => setPreviewFailed(true), []);
  const uploaded = useRef(new Map<File, string>()),
    live = useRef(false),
    sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<ReviewIssue | null>(null);
  const fileInputs = useRef<Partial<Record<VerificationDocumentType, HTMLInputElement>>>({});
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const overrideInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (sending.current) onPendingChange?.(false);
    };
  }, []);
  const renewal = status === 'VERIFIED' && !current;
  const choices: VerificationAction[] =
    status === 'VERIFIED'
      ? [...(renewal ? (['verify'] as const) : []), 'unverify', 'reverify']
      : ['verify'];
  const action = choices.includes(selected)
    ? selected
    : choices.includes('verify')
      ? 'verify'
      : null;
  const verifying = action === 'verify';
  const statusLabel = renewal
    ? text('expiredVerification')
    : status === 'DRAFT' || status === 'ACTIVE'
      ? text('unverifiedProfile')
      : t(`crm.list.${status}`, locale);
  const reason = action ? (reasons[action] ?? '') : '';
  const reasonLength = reason.trim().length;
  const overrideLength = overrideReason.trim().length;
  const reasonTooLong = reasonLength > noteLimit;
  const overrideTooLong = overrideLength > noteLimit;
  const reasonError = reasonTooLong
    ? text('verificationNoteTooLong')
    : issue?.field === 'reason'
      ? text('decisionReasonRequired')
      : undefined;
  const overrideError = overrideTooLong
    ? text('overrideReasonTooLong')
    : issue?.field === 'override'
      ? text('overrideRequired')
      : undefined;
  const reasonLabel = text(verifying ? 'optionalReviewNote' : 'decisionReason');
  const verificationNote =
    profileType === 'LEGAL' ? 'legalVerificationNoteExample' : 'verificationNoteExample';
  const choiceLabel = (value: VerificationAction) =>
    value === 'verify' && renewal
      ? text('renewVerification')
      : t(`crm.profile.verification.${value}`, locale);
  const overrideAllowed = canOverride && policy.allowManualOverride;
  const useOverride = verifying && override && overrideAllowed;
  const methodText = profileVerificationMethods[locale];
  const standardMethod = policy.documents.length ? methodText.documents : methodText.standard;
  const attachmentCount = policy.documents.filter((type) => files[type]).length;

  function selectFile(type: VerificationDocumentType, file?: File) {
    setFiles((current) => ({ ...current, [type]: file }));
    setRejections((current) => ({ ...current, [type]: undefined }));
    if (preview === type) setPreview(null);
    if (issue?.field === 'upload' || (issue?.field === 'document' && issue.document === type))
      setIssue(null);
  }

  function chooseFile(type: VerificationDocumentType, choices: File[]) {
    const file = choices[0];
    if (disabled || sending.current || !file) return;
    const rejection =
      choices.length > 1
        ? 'singleEvidenceFile'
        : !isAllowedInvoiceReceiptFile(file)
          ? 'invalidEvidence'
          : null;
    syncSingleFileInput(fileInputs.current[type], rejection ? (files[type] ?? null) : file);
    if (rejection) {
      setRejections((current) => ({ ...current, [type]: rejection }));
      return;
    }
    selectFile(type, file);
  }

  async function review() {
    if (!action || disabled || sending.current) return;
    if (useOverride && (!overrideLength || overrideTooLong)) {
      setIssue({ field: 'override' });
      overrideInput.current?.focus();
      return;
    }
    if (reasonTooLong || (!verifying && !reasonLength)) {
      setIssue({ field: 'reason' });
      reasonInput.current?.focus();
      return;
    }
    const invalidFile = policy.documents.find(
      (type) => !files[type] || !isAllowedInvoiceReceiptFile(files[type]!)
    );
    if (verifying && !useOverride && invalidFile) {
      setIssue({ field: 'document', document: invalidFile });
      fileInputs.current[invalidFile]?.focus();
      return;
    }
    sending.current = true;
    onPendingChange?.(true);
    setBusy(true);
    setIssue(null);
    try {
      const evidence: { type: VerificationDocumentType; key: string }[] = [];
      if (verifying)
        for (const type of policy.documents) {
          const file = files[type];
          if (!file || useOverride) continue;
          let key = uploaded.current.get(file);
          if (!key) {
            const result = await uploadVerificationEvidence(file, profileId);
            if (!live.current) return;
            if (!result) throw new Error('Evidence upload failed');
            key = result;
            uploaded.current.set(file, key);
          }
          evidence.push({ type, key });
        }
      if (!live.current) return;
      onReview(
        {
          title: choiceLabel(action),
          description: text(verificationEffects[action]),
          path: `/api/crm/profiles/${profileId}/verify`,
          method: 'POST',
          body: {
            action,
            ...(reason.trim() ? { reason: reason.trim() } : {}),
            ...(evidence.length ? { evidence } : {}),
            ...(useOverride ? { overrideReason: overrideReason.trim() } : {}),
          },
        },
        <dl className="divide-y rounded-lg bg-muted/45 px-3 text-sm wrap-anywhere [&>div]:py-2">
          <div>
            <dt className="text-muted-foreground">{t('crm.corrections.profile', locale)}</dt>
            <dd className="font-medium">
              <bdi>{title}</bdi>
            </dd>
          </div>
          {verifying && overrideAllowed && (
            <div>
              <dt className="text-muted-foreground">{methodText.method}</dt>
              <dd className="font-medium">
                {useOverride ? text('useEvidenceOverride') : standardMethod}
              </dd>
            </div>
          )}
          {evidence.map(({ type }) => (
            <div key={type}>
              <dt className="text-muted-foreground">{text(type)}</dt>
              <dd>
                <bdi>{files[type]?.name}</bdi>
              </dd>
            </div>
          ))}
          {useOverride && (
            <div>
              <dt className="text-muted-foreground">{text('overrideReason')}</dt>
              <dd className="whitespace-pre-wrap" dir="auto">
                {overrideReason.trim()}
              </dd>
            </div>
          )}
          {!!reason.trim() && (
            <div>
              <dt className="text-muted-foreground">{reasonLabel}</dt>
              <dd className="whitespace-pre-wrap" dir="auto">
                {reason.trim()}
              </dd>
            </div>
          )}
        </dl>
      );
    } catch {
      if (live.current) setIssue({ field: 'upload' });
    } finally {
      if (live.current) {
        sending.current = false;
        onPendingChange?.(false);
        setBusy(false);
      }
    }
  }
  return (
    <form
      className={recordEditorSurface}
      aria-label={text('identityReview')}
      aria-busy={busy || undefined}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void review();
      }}
    >
      <fieldset disabled={disabled || busy} className="min-w-0">
        <div className="space-y-4 p-4 sm:p-5">
          <dl className="flex flex-wrap justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">
                {t('crm.corrections.profile', locale)}
              </dt>
              <dd className="font-semibold wrap-anywhere">
                <bdi>{title}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{text('currentVerificationStatus')}</dt>
              <dd className="font-medium">{statusLabel}</dd>
            </div>
          </dl>
          {choices.length > 1 ? (
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-medium">
                {t('crm.profile.verification.action', locale)}
              </legend>
              <div
                className={
                  choices.length === 3 ? 'grid gap-2 sm:grid-cols-3' : 'grid gap-2 sm:grid-cols-2'
                }
              >
                {choices.map((value) => {
                  const id = `crm-verify-${value}`;
                  return (
                    <label
                      key={value}
                      className="flex min-h-11 min-w-0 cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm has-checked:border-primary has-checked:bg-primary/5 has-disabled:cursor-not-allowed has-disabled:opacity-60"
                    >
                      <input
                        type="radio"
                        name="crm-verification-action"
                        value={value}
                        checked={value === action}
                        aria-labelledby={`${id}-label`}
                        aria-describedby={`${id}-effect`}
                        className="mt-0.5 size-4 shrink-0 accent-primary"
                        onChange={() => {
                          setSelected(value);
                          setPreview(null);
                          setIssue(null);
                        }}
                      />
                      <span className="min-w-0">
                        <span id={`${id}-label`} className="block font-medium">
                          {choiceLabel(value)}
                        </span>
                        <span id={`${id}-effect`} className="block text-xs text-muted-foreground">
                          {text(verificationEffects[value])}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : (
            <p className="text-sm text-muted-foreground">{text('verifyEffect')}</p>
          )}
          <div hidden={!verifying} className="space-y-3">
            {overrideAllowed && (
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">{methodText.method}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ['documents', standardMethod],
                      ['override', text('useEvidenceOverride')],
                    ] as const
                  ).map(([method, label]) => (
                    <label
                      key={method}
                      className="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium has-checked:border-primary has-checked:bg-primary/5 has-disabled:cursor-not-allowed has-disabled:opacity-60"
                    >
                      <input
                        type="radio"
                        name="crm-verification-method"
                        value={method}
                        checked={override === (method === 'override')}
                        className="size-4 shrink-0 accent-primary"
                        onChange={() => {
                          setOverride(method === 'override');
                          setPreview(null);
                          setIssue(null);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {policy.documents.length > 0 && (
              <div hidden={useOverride} className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h2 className="text-sm font-medium">{text('policyDocuments')}</h2>
                  {policy.documents.length > 1 && (
                    <p role="status" className="text-xs tabular-nums text-muted-foreground">
                      {text('evidenceProgress')
                        .replace('{selected}', number(attachmentCount))
                        .replace('{total}', number(policy.documents.length))}
                    </p>
                  )}
                </div>
                <p id="verification-evidence-formats" className="text-xs text-muted-foreground">
                  {text('evidenceFormats')}
                  <span className="hidden [@media(pointer:fine)]:inline">
                    {' '}
                    {text('dropEvidence')}
                  </span>
                </p>
                <div
                  className={
                    policy.documents.length > 1
                      ? 'grid items-start gap-3 md:grid-cols-2'
                      : 'grid gap-3'
                  }
                >
                  {policy.documents.map((type) => {
                    const id = `verification-file-${type}`;
                    const file = files[type];
                    const rejection = rejections[type];
                    const missing = issue?.field === 'document' && issue.document === type;
                    const invalid = missing || (!!rejection && !file);
                    const message = rejection ?? (missing ? 'missingEvidence' : null);
                    const contentType =
                      file?.type || invoiceBankReceiptContentTypeFromName(file?.name);
                    const previewable =
                      file &&
                      contentType?.startsWith('image/') &&
                      isAllowedInvoiceReceiptFile(file);
                    const open = preview === type;
                    const PreviewIcon = open ? EyeOff : Eye;
                    return (
                      <div key={type} className="min-w-0 space-y-1.5">
                        <Label htmlFor={id} id={`${id}-label`}>
                          {text(type)}
                        </Label>
                        <RecordFileDropZone
                          disabled={disabled || busy}
                          onFiles={(choices) => chooseFile(type, choices)}
                          className={cn(
                            'relative min-h-11 flex-nowrap gap-2 py-2 text-sm text-primary hover:bg-muted/55 focus-within:ring-2 focus-within:ring-foreground focus-within:ring-offset-2',
                            invalid && 'border-destructive',
                            (disabled || busy) && 'opacity-70'
                          )}
                        >
                          <input
                            ref={(node) => {
                              if (node) fileInputs.current[type] = node;
                              else delete fileInputs.current[type];
                            }}
                            id={id}
                            type="file"
                            className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                            aria-labelledby={`${id}-label`}
                            aria-required={verifying && !useOverride}
                            aria-invalid={invalid || undefined}
                            aria-describedby={
                              message
                                ? `${id}-error verification-evidence-formats`
                                : 'verification-evidence-formats'
                            }
                            accept={INVOICE_BANK_RECEIPT_FILE_ACCEPT}
                            onChange={(event) =>
                              chooseFile(type, Array.from(event.currentTarget.files ?? []))
                            }
                          />
                          <FileUp className="size-4 shrink-0" aria-hidden="true" />
                          <span
                            aria-hidden="true"
                            className="min-w-0 flex-1 truncate"
                            title={file?.name}
                          >
                            {file ? (
                              <bdi className="text-foreground">{file.name}</bdi>
                            ) : (
                              text('selectEvidence')
                            )}
                          </span>
                          {file && (
                            <span aria-hidden="true" className="shrink-0 text-xs font-medium">
                              {text('replaceEvidence')}
                            </span>
                          )}
                        </RecordFileDropZone>
                        {message && (
                          <p
                            id={`${id}-error`}
                            role="alert"
                            className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive"
                          >
                            {text(message).replace('{document}', text(type))}{' '}
                            {rejection && file && text('evidenceKept')}
                          </p>
                        )}
                        {file && (
                          <div className="flex flex-wrap gap-x-1">
                            {previewable && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-11 px-2 text-primary"
                                aria-label={text(
                                  open ? 'hideEvidencePreview' : 'previewEvidence'
                                ).replace('{document}', text(type))}
                                aria-expanded={open}
                                aria-controls={`${id}-preview`}
                                onClick={() => {
                                  setPreviewFailed(false);
                                  setPreview(open ? null : type);
                                }}
                              >
                                <PreviewIcon aria-hidden="true" />
                                {text(open ? 'hidePreview' : 'showPreview')}
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-11 px-2 text-muted-foreground"
                              aria-label={text('removeEvidence').replace('{document}', text(type))}
                              onClick={() => {
                                const input = fileInputs.current[type];
                                if (input) input.value = '';
                                selectFile(type);
                                input?.focus();
                              }}
                            >
                              <X aria-hidden="true" />
                              {text('removeSelection')}
                            </Button>
                          </div>
                        )}
                        {previewable && (
                          <div
                            id={`${id}-preview`}
                            hidden={!open}
                            className="rounded-lg border bg-muted/25 p-2 [&_img]:mx-auto [&_img]:max-h-72"
                          >
                            {open &&
                              (previewFailed ? (
                                <p role="status" className="text-sm text-muted-foreground">
                                  {text('evidencePreviewUnavailable')}
                                </p>
                              ) : (
                                <Suspense
                                  fallback={
                                    <p role="status" className="text-sm text-muted-foreground">
                                      {text('loadingEvidencePreview')}
                                    </p>
                                  }
                                >
                                  <FilePreview
                                    file={file}
                                    name={file.name}
                                    locale={locale}
                                    contentType={contentType ?? undefined}
                                    onError={failPreview}
                                  />
                                </Suspense>
                              ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {useOverride && (
              <div className="max-w-prose space-y-1.5 rounded-lg border bg-muted/30 px-3 py-2.5">
                <Label htmlFor="verification-override-reason">{text('overrideReason')}</Label>
                <p id="verification-override-audit" className="text-xs text-muted-foreground">
                  {text('overrideAuditHelp')}
                </p>
                <Textarea
                  ref={overrideInput}
                  id="verification-override-reason"
                  aria-required="true"
                  aria-invalid={Boolean(overrideError) || undefined}
                  aria-describedby={
                    overrideError
                      ? 'verification-override-error verification-override-audit verification-override-help'
                      : 'verification-override-audit verification-override-help'
                  }
                  rows={2}
                  className="min-h-14 max-h-36 resize-y bg-background"
                  dir="auto"
                  value={overrideReason}
                  onChange={(event) => {
                    setOverrideReason(event.target.value);
                    if (issue?.field === 'override') setIssue(null);
                  }}
                />
                {overrideError && (
                  <p
                    id="verification-override-error"
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {overrideError}
                  </p>
                )}
                <RecordNoteHelp
                  id="verification-override-help"
                  locale={locale}
                  length={overrideLength}
                  maxLength={noteLimit}
                >
                  {text('overrideExample')}
                </RecordNoteHelp>
              </div>
            )}
          </div>
          {action && (
            <div className="max-w-prose space-y-1.5">
              <Label htmlFor="crm-verify-reason">{reasonLabel}</Label>
              <Textarea
                ref={reasonInput}
                id="crm-verify-reason"
                aria-required={!verifying || undefined}
                aria-invalid={Boolean(reasonError) || undefined}
                aria-describedby={
                  reasonError
                    ? 'verification-decision-error verification-decision-help'
                    : 'verification-decision-help'
                }
                rows={2}
                className="min-h-14 max-h-36 resize-y bg-background"
                dir="auto"
                value={reason}
                onChange={(event) => {
                  const value = event.target.value;
                  setReasons((current) => ({ ...current, [action]: value }));
                  if (issue?.field === 'reason') setIssue(null);
                }}
              />
              {reasonError && (
                <p
                  id="verification-decision-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {reasonError}
                </p>
              )}
              <RecordNoteHelp
                id="verification-decision-help"
                locale={locale}
                length={reasonLength}
                maxLength={noteLimit}
              >
                {text(
                  verifying
                    ? verificationNote
                    : action === 'unverify'
                      ? 'unverifyExample'
                      : 'reverifyExample'
                )}
              </RecordNoteHelp>
            </div>
          )}
          {issue?.field === 'upload' && (
            <Alert variant="destructive">{text('evidenceError')}</Alert>
          )}
        </div>
        <RecordEditorActions>
          <Button type="submit" disabled={!action || disabled || busy} loading={busy}>
            {busy ? text('preparingEvidence') : t('crm.profile.verification.review', locale)}
          </Button>
        </RecordEditorActions>
      </fieldset>
    </form>
  );
}
