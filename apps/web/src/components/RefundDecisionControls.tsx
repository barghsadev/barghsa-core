import { useEffect } from 'react';
import { contractText } from '@barghsa/i18n/contracts';
import { refundEditorMessages } from '@barghsa/i18n/refund-editor';
import { Button, Field, FieldLabel, Input, Textarea } from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import {
  useRefundDecisionForm,
  type RefundDecisionValues,
  type RefundOperation,
} from '../hooks/useRefundForm.js';
import { RefundFieldFeedback, RefundFormAlert } from './RefundFormFeedback.js';
import { refundOperations } from '../lib/invoice-refund-route.js';
import { refundBankReferenceLimit, refundReasonLimit } from '../lib/refund-form-limits.js';
import {
  RecordCharacterCount,
  RecordEditorActions,
  RecordNoteHelp,
  recordEditorGrid,
} from './RecordEditorLayout.js';

export type RefundDecisionDraft = ReturnType<typeof useRefundDecisionForm>;
export function RefundDecisionControls({
  row,
  prefix,
  word,
  disabled,
  onChoose,
  initial,
  saveDraft,
  referenceOnly = false,
  operation,
}: {
  row: {
    id: string;
    destination: 'wallet' | 'external_bank';
    state: string;
    bankReference: string | null;
  };
  prefix: string;
  word: (key: string) => string;
  disabled: boolean;
  onChoose: (operation: RefundOperation, draft: RefundDecisionDraft) => void;
  initial: RefundDecisionValues;
  saveDraft: (values: RefundDecisionValues) => void;
  referenceOnly?: boolean;
  operation?: RefundOperation;
}) {
  const locale = useLocale();
  const editorText = refundEditorMessages[locale];
  const draft = useRefundDecisionForm(row.bankReference, initial, referenceOnly);
  const [reason, setReason] = draft.field('reason');
  const [reference, setReference] = draft.field('bankReference');
  useEffect(() => saveDraft({ reason, bankReference: reference }), [reason, reference]);
  const reasonVisible = operation
    ? operation === 'reject' || operation === 'cancel'
    : !referenceOnly && ['Requested', 'Approved'].includes(row.state);
  const referenceVisible = operation
    ? operation === 'record-transfer' || operation === 'reconcile'
    : row.destination === 'external_bank' &&
      (row.state === 'Approved' || (!referenceOnly && row.state === 'Processing'));
  const operations: RefundOperation[] = operation
    ? [operation]
    : referenceOnly
      ? row.destination === 'wallet'
        ? ['process']
        : row.state === 'Approved'
          ? ['record-transfer']
          : ['reconcile']
      : refundOperations(row);
  const choose = (operation: RefundOperation) => {
    if (!disabled && !draft.form.isSubmissionPending()) onChoose(operation, draft);
  };
  const bankId = referenceOnly ? 'bank-return-' + row.id : 'refund-bank-reference-' + row.id;
  const reasonId = prefix + '-reason-' + row.id;
  const reasonField = draft.bind('reason');
  const bankField = draft.bind('bankReference');
  const reasonLength = reason.trim().length;
  const referenceLength = reference.trim().length;
  const reasonTooLong = reasonLength > refundReasonLimit;
  const referenceTooLong = referenceLength > refundBankReferenceLimit;
  const recordedReference = operation === 'reconcile' ? row.bankReference : null;
  const bankError = !referenceVisible ? draft.errors.bankReference?.message : undefined;
  const formError = draft.errors.root?.validation?.message;
  const showDetails = reasonVisible || referenceVisible || bankError || formError;
  const ReasonInput = operation ? Textarea : Input;
  const buttons = operations.map((choice) => (
    <Button
      key={choice}
      type={operation ? 'submit' : 'button'}
      variant={
        choice === 'reject' || choice === 'cancel'
          ? 'destructive'
          : operation
            ? 'default'
            : 'outline'
      }
      disabled={disabled}
      onClick={operation ? undefined : () => choose(choice)}
      data-refund-decision-submit={operation || undefined}
    >
      {draft.form.formState.isSubmitting && draft.operation.current === choice && (
        <span
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {operation === 'record-transfer'
        ? editorText.reviewTransfer
        : operation === 'reconcile'
          ? editorText.reviewReconciliation
          : word(choice)}
    </Button>
  ));
  if (!operations.length) return null;
  return (
    <form
      noValidate
      className={operation ? undefined : 'space-y-3'}
      aria-busy={draft.form.formState.isSubmitting || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (operations[0]) choose(operations[0]);
      }}
    >
      <div
        className={
          operation ? (showDetails ? 'space-y-2.5 px-4 py-4 sm:px-6' : undefined) : 'space-y-2'
        }
      >
        {operation === 'reconcile' && (
          <p id={bankId + '-help'} className="text-sm text-muted-foreground">
            {word('secondReviewer')}
          </p>
        )}
        <div className={reasonVisible && referenceVisible ? recordEditorGrid : 'space-y-2'}>
          {reasonVisible && (
            <Field className="min-w-0 max-w-prose gap-1">
              <FieldLabel htmlFor={reasonId}>
                {operation === 'reject'
                  ? editorText.rejectionReason
                  : operation === 'cancel'
                    ? editorText.cancellationReason
                    : word('decisionReason')}
              </FieldLabel>
              <ReasonInput
                id={reasonId}
                dir={operation ? 'auto' : undefined}
                rows={operation ? 2 : undefined}
                className={operation ? 'min-h-14 max-h-36 resize-y' : undefined}
                value={reason}
                {...reasonField}
                aria-required={operation ? true : undefined}
                aria-invalid={reasonTooLong || reasonField['aria-invalid']}
                aria-describedby={[
                  reasonId + '-help',
                  reasonTooLong ? draft.errorId('reason') : reasonField['aria-describedby'],
                ]
                  .filter(Boolean)
                  .join(' ')}
                disabled={disabled}
                onChange={(event) => setReason(event.target.value)}
              />
              <RecordNoteHelp
                id={reasonId + '-help'}
                length={reasonLength}
                maxLength={refundReasonLimit}
                locale={locale}
              >
                {editorText.decisionReasonHelp}
              </RecordNoteHelp>
              <RefundFieldFeedback
                id={draft.errorId('reason')}
                error={reasonTooLong ? { message: editorText.reasonTooLong } : draft.errors.reason}
                message={contractText('cancellationReasonInvalid', locale)}
                reserveSpace={!operation}
              />
            </Field>
          )}
          {referenceVisible && (
            <div
              className={
                recordedReference
                  ? 'grid min-w-0 items-start gap-x-5 gap-y-3 sm:grid-cols-2'
                  : operation
                    ? 'sm:max-w-sm'
                    : undefined
              }
            >
              {recordedReference && (
                <dl className="min-w-0 space-y-1">
                  <dt className="text-sm font-medium text-muted-foreground">
                    {word('recordedReference')}
                  </dt>
                  <dd className="flex min-h-11 items-center rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-sm [overflow-wrap:anywhere]">
                    <bdi className="min-w-0">{recordedReference}</bdi>
                  </dd>
                </dl>
              )}
              <Field className="min-w-0 gap-1">
                <FieldLabel htmlFor={bankId}>
                  {operation === 'reconcile'
                    ? editorText.reconcileReference
                    : word('bankReference')}
                </FieldLabel>
                {operation === 'record-transfer' && (
                  <p id={bankId + '-help'} className="text-sm text-muted-foreground">
                    {editorText.recordTransferHelp}
                  </p>
                )}
                <Input
                  id={bankId}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  required={!!operation}
                  value={reference}
                  {...bankField}
                  aria-invalid={referenceTooLong || bankField['aria-invalid']}
                  aria-describedby={
                    [
                      operation && bankId + '-help',
                      referenceTooLong
                        ? draft.errorId('bankReference')
                        : bankField['aria-describedby'],
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  disabled={disabled}
                  onChange={(event) => setReference(event.target.value)}
                />
                <div className="flex justify-end">
                  <RecordCharacterCount
                    length={referenceLength}
                    maxLength={refundBankReferenceLimit}
                    locale={locale}
                  />
                </div>
                <RefundFieldFeedback
                  id={draft.errorId('bankReference')}
                  error={
                    referenceTooLong
                      ? { message: editorText.referenceTooLong }
                      : draft.errors.bankReference
                  }
                  message={contractText('refundBankReferenceInvalid', locale)}
                  reserveSpace={!operation}
                />
                {!operation && row.state === 'Processing' && (
                  <p className="text-sm text-muted-foreground">{word('secondReviewer')}</p>
                )}
              </Field>
            </div>
          )}
        </div>
        <RefundFormAlert message={bankError} />
        <RefundFormAlert message={formError} />
      </div>
      {operation ? (
        <RecordEditorActions className={showDetails ? '' : 'border-t-0'}>
          {buttons}
        </RecordEditorActions>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">{buttons}</div>
      )}
    </form>
  );
}
