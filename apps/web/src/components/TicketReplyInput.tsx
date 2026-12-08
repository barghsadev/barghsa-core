import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { Bold, ChevronDown, Italic, List, Link as LinkIcon } from 'lucide-react';
import { Button, Input, Label, Textarea } from '@barghsa/ui';
import { t, type Locale } from '@barghsa/i18n/app';
import { documentText } from '@barghsa/i18n/documents';
import TosContent from './TosContent.js';
import {
  isAllowedInvoiceReceiptFile,
  uploadTicketReplyAttachment,
} from '../lib/invoice-bank-receipt-upload.js';

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@barghsa/ui/form';
import { tTicketForms } from '@barghsa/i18n/ticket-forms';
import { useTicketFormFeedback } from '../hooks/useTicketFormFeedback.js';
import {
  ticketTextLimits,
  type TicketCoordination,
  type TicketReplyValues,
} from '../lib/ticket-form.js';
import { RecordCharacterCount } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';
import { TicketFileField } from './TicketFileField.js';
import { MessageAudience } from './MessageAudience.js';
import { RecordDraftPrompt } from './RecordDraftGuard.js';
type ReplyPayload = {
  body: string;
  visibility: 'public' | 'internal';
  bodyFormat: 'markdown';
  attachments: string[];
  submissionId: string;
};
type LinkDraft = {
  scope: string;
  body: string;
  start: number;
  end: number;
  address: string;
  text: string;
};

export function TicketReplyInput({
  ticketId,
  profileId,
  locale,
  staff,
  busy,
  body,
  onBodyChange,
  internal,
  onInternalChange,
  onSubmit,
  coordination,
  scope,
  editorDraftPresent,
}: {
  ticketId: string;
  profileId: string | null;
  locale: Locale;
  staff: boolean;
  busy: boolean;
  body: string;
  onBodyChange: (v: string, visibility?: 'public' | 'internal') => void;
  internal: boolean;
  onInternalChange: (v: boolean) => void;
  onSubmit: (
    prepare: () => Promise<ReplyPayload>,
    fields?: (names: unknown[]) => boolean,
    onAccepted?: () => void
  ) => Promise<boolean>;
  coordination?: TicketCoordination | undefined;
  scope?: string | undefined;
  editorDraftPresent?: RefObject<boolean>;
}) {
  const copy = (k: string) => t('tickets.' + k, locale),
    feedback = (k: string) => tTicketForms(k, locale),
    branch = staff && internal ? 'internal' : 'public',
    sendLabel = branch === 'internal' ? feedback('saveInternalNote') : copy('send'),
    identity = scope ?? JSON.stringify([ticketId, profileId, staff]);
  const current = useRef(identity);
  current.current = identity;
  const branchRef = useRef(branch);
  branchRef.current = branch;
  const [fileDrafts, setFileDrafts] = useState<{ public: File[]; internal: File[] }>({
      public: [],
      internal: [],
    }),
    [linkDrafts, setLinkDrafts] = useState<{
      public: LinkDraft | null;
      internal: LinkDraft | null;
    }>({
      public: null,
      internal: null,
    }),
    [previewFile, setPreviewFile] = useState<File | null>(null),
    [discardScope, setDiscardScope] = useState<string | null>(null);
  const files = fileDrafts[branch];
  const bodyTooLong = body.length > ticketTextLimits.body;
  const [formatLimitReached, setFormatLimitReached] = useState(false);
  const setFiles = (next: File[]) => setFileDrafts((old) => ({ ...old, [branch]: next }));
  const linkDraft = linkDrafts[branch];
  const setLinkDraft = (next: LinkDraft | null) =>
    setLinkDrafts((old) => ({ ...old, [branch]: next }));
  const textarea = useRef<HTMLTextAreaElement | null>(null),
    uploadDrafts = useRef({ public: new Map<File, string>(), internal: new Map<File, string>() }),
    selection = useRef<[number, number] | null>(null),
    alive = useRef(true),
    submitting = useRef(false);
  const linkAddress = useRef<HTMLInputElement>(null);
  const linkTrigger = useRef<HTMLButtonElement>(null);
  const focusLink = useRef(false);
  const uploaded = uploadDrafts.current[branch];
  const attempts = useRef<{
    public: { signature: string; id: string } | null;
    internal: { signature: string; id: string } | null;
  }>({ public: null, internal: null });
  const form = useZodForm<TicketReplyValues>(
    async () => {
      const token = identity,
        visibility = branch;
      const schema = await import('../lib/ticket-form-schemas.js');
      return alive.current && current.current === token && branchRef.current === visibility
        ? schema.ticketReplySchema(feedback, isAllowedInvoiceReceiptFile, ticketTextLimits.body)
        : schema.inactiveTicketSchema;
    },
    {
      defaultValues: { body, files: [] },
      validationUnavailableMessage: feedback('validationUnavailable'),
    }
  );
  const locked = busy || form.formState.isSubmitting || !!coordination?.isLocked();
  const feedbackScope = JSON.stringify([identity, branch]);
  const editLink = linkDraft?.scope === feedbackScope && linkDraft.body === body ? linkDraft : null;
  const linkOpen = editLink !== null;
  const linkEdited = Boolean(editLink?.address || editLink?.text);
  const editorDraft =
    fileDrafts.public.length > 0 ||
    fileDrafts.internal.length > 0 ||
    Object.values(linkDrafts).some((draft) => draft?.address || draft?.text);
  useLayoutEffect(() => {
    if (!editorDraftPresent) return;
    editorDraftPresent.current = editorDraft;
    return () => {
      editorDraftPresent.current = false;
    };
  }, [editorDraftPresent, editorDraft]);
  const address = editLink?.address.trim() ?? '';
  const linkText = (editLink?.text.trim() || address).replace(/[\\[\]*_`~<>]/g, '\\$&');
  const linkMarkup = /^https?:\/\/[^\s<>()[\]\\]+$/i.test(address)
    ? `[${linkText}](${address})`
    : '';
  const linkAddressInvalid = !!address && !linkMarkup;
  const linkTooLong =
    !!editLink &&
    body.length - (editLink.end - editLink.start) + linkMarkup.length > ticketTextLimits.body;
  const formFeedback = useTicketFormFeedback(
    form,
    feedbackScope,
    locked,
    coordination,
    { body: feedback('replyInvalid') },
    copy('error')
  );
  const denyPreview = useCallback(() => {
    setFileDrafts({ public: [], internal: [] });
    setPreviewFile(null);
    setLinkDrafts({ public: null, internal: null });
    setDiscardScope(null);
    uploadDrafts.current.public.clear();
    uploadDrafts.current.internal.clear();
    attempts.current = { public: null, internal: null };
    form.reset({ body: '', files: [] });
    onBodyChange('');
    coordination?.denied();
  }, [onBodyChange, coordination]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      uploadDrafts.current.public.clear();
      uploadDrafts.current.internal.clear();
      attempts.current = { public: null, internal: null };
    };
  }, []);
  useEffect(() => {
    form.setValue('body', body);
    setFormatLimitReached(false);
  }, [body, branch]);
  useEffect(() => {
    form.setValue('files', files);
  }, [files]);
  useEffect(() => {
    setPreviewFile(null);
    form.clearErrors();
  }, [branch]);
  useLayoutEffect(() => {
    if (!selection.current || !textarea.current) return;
    textarea.current.focus();
    textarea.current.setSelectionRange(...selection.current);
    selection.current = null;
  }, [body]);
  useLayoutEffect(() => {
    if (!linkOpen || !focusLink.current) return;
    focusLink.current = false;
    linkAddress.current?.focus();
  }, [linkOpen]);

  function closeLink() {
    setLinkDraft(null);
    linkTrigger.current?.focus();
  }

  function openLink() {
    if (locked || coordination?.isLocked()) return;
    const start = textarea.current?.selectionStart ?? body.length;
    const end = textarea.current?.selectionEnd ?? start;
    focusLink.current = true;
    setLinkDraft({
      scope: feedbackScope,
      body,
      start,
      end,
      address: '',
      text: body.slice(start, end).trim().replace(/\s+/g, ' '),
    });
  }

  function addLink() {
    if (!editLink || !linkMarkup || linkTooLong || locked || coordination?.isLocked()) return;
    const next = body.slice(0, editLink.start) + linkMarkup + body.slice(editLink.end);
    const caret = editLink.start + linkMarkup.length;
    selection.current = [caret, caret];
    setLinkDraft(null);
    onBodyChange(next);
  }

  function linkKeys(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      addLink();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeLink();
    }
  }

  function applyFormatting(next: string, start: number, end: number) {
    if (locked || coordination?.isLocked()) return;
    if (next.length > ticketTextLimits.body) {
      setFormatLimitReached(true);
      textarea.current?.focus();
      return;
    }
    setLinkDraft(null);
    selection.current = [start, end];
    onBodyChange(next);
  }
  function insert(before: string, after = '') {
    const start = textarea.current?.selectionStart ?? body.length,
      end = textarea.current?.selectionEnd ?? start,
      next = body.slice(0, start) + before + body.slice(start, end) + after + body.slice(end);
    applyFormatting(next, start + before.length, end + before.length);
  }
  function clearDraft(visibility: 'public' | 'internal') {
    setFileDrafts((old) => ({ ...old, [visibility]: [] }));
    setLinkDrafts((old) => ({ ...old, [visibility]: null }));
    uploadDrafts.current[visibility].clear();
    attempts.current[visibility] = null;
    onBodyChange('', visibility);
    if (branchRef.current === visibility) {
      setPreviewFile(null);
      form.reset({ body: '', files: [] });
    }
  }
  async function submit() {
    const owner = branch === 'internal' ? 'reply-internal' : 'reply-public';
    if (
      submitting.current ||
      locked ||
      linkEdited ||
      !alive.current ||
      (coordination && !coordination.claim(owner))
    )
      return;
    submitting.current = true;
    const rawBody = body,
      rawFiles = [...files],
      rawBranch = branch,
      token = identity;
    try {
      const submitValidated = async () => {
        if (
          !alive.current ||
          current.current !== token ||
          branchRef.current !== rawBranch ||
          (coordination && !coordination.isCurrent())
        )
          return;
        let cleared = false;
        const clearAccepted = () => {
          if (cleared || !alive.current || current.current !== token) return;
          cleared = true;
          clearDraft(rawBranch);
        };
        const accepted = await onSubmit(
          async (): Promise<ReplyPayload> => {
            const keys: string[] = [],
              cache = uploadDrafts.current[rawBranch];
            for (const file of rawFiles) {
              let key = cache.get(file);
              if (!key) {
                key = (await uploadTicketReplyAttachment(file, profileId, ticketId)) ?? undefined;
                if (!key) throw new Error('Reply attachment upload failed');
                if (
                  !alive.current ||
                  current.current !== token ||
                  branchRef.current !== rawBranch ||
                  (coordination && !coordination.isCurrent())
                )
                  throw new Error('Ticket selection changed');
                cache.set(file, key);
              }
              if (
                !alive.current ||
                current.current !== token ||
                branchRef.current !== rawBranch ||
                (coordination && !coordination.isCurrent())
              )
                throw new Error('Ticket selection changed');
              keys.push(key);
            }
            const payload: Omit<ReplyPayload, 'submissionId'> = {
                body: rawBody.trim(),
                visibility: rawBranch,
                bodyFormat: 'markdown' as const,
                attachments: keys,
              },
              signature = JSON.stringify(payload);
            if (attempts.current[rawBranch]?.signature !== signature)
              attempts.current[rawBranch] = { signature, id: crypto.randomUUID() };
            return { ...payload, submissionId: attempts.current[rawBranch]!.id };
          },
          formFeedback.fields,
          clearAccepted
        );
        if (accepted) clearAccepted();
      };
      await form.handleSubmit(submitValidated, (errors) => {
        formFeedback.invalid(errors);
        coordination?.release(owner);
      })();
    } finally {
      submitting.current = false;
      coordination?.release(owner);
    }
  }
  return (
    <Form {...form}>
      <form
        ref={formFeedback.element}
        data-slot="ticket-reply-input"
        noValidate
        aria-label={sendLabel}
        className={recordEditorFormSurface}
        onFocus={keepRecordFieldVisible}
        onSubmit={(e) => {
          e.preventDefault();
          if (!locked) void submit();
        }}
      >
        {staff && (
          <div className="min-w-0 space-y-1.5 border-b px-4 py-3 sm:px-6">
            <MessageAudience
              name="ticket-reply-mode"
              value={branch}
              disabled={locked}
              legend={feedback('messageType')}
              publicLabel={feedback('replyToCustomer')}
              internalLabel={feedback('internalNote')}
              onChange={(value) => {
                if (!locked && !coordination?.isLocked()) {
                  setDiscardScope(null);
                  onInternalChange(value === 'internal');
                }
              }}
            />
            <p
              id="ticket-reply-visibility"
              aria-live="polite"
              className="mt-1 text-sm text-muted-foreground"
            >
              {feedback(branch === 'internal' ? 'internalVisibility' : 'publicVisibility')}
            </p>
          </div>
        )}
        <div className="space-y-3 px-4 py-3 sm:px-6">
          <FormField
            control={form.control}
            name="body"
            render={({ field }) => (
              <FormItem id="ticket-reply">
                <FormLabel>
                  {branch === 'internal' ? feedback('internalNoteBody') : copy('reply')}
                </FormLabel>
                <FormControl>
                  <Textarea
                    {...field}
                    ref={(node) => {
                      field.ref(node);
                      textarea.current = node;
                    }}
                    disabled={locked}
                    aria-invalid={bodyTooLong || undefined}
                    rows={2}
                    dir="auto"
                    aria-describedby={
                      [
                        staff ? 'ticket-reply-visibility' : '',
                        formatLimitReached ? 'ticket-reply-format-limit' : '',
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    className="min-h-14 max-h-48 resize-y"
                    value={body}
                    onChange={(e) => {
                      if (coordination?.isLocked()) return;
                      setLinkDraft(null);
                      field.onChange(e);
                      onBodyChange(e.target.value);
                    }}
                  />
                </FormControl>
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <div className="min-w-0 grow basis-36">
                    <FormDescription className="text-xs">
                      {`${feedback(branch === 'internal' ? 'internalExample' : 'replyExample')} ${feedback('replyAttachmentHelp')}`}
                    </FormDescription>
                    <FormMessage>{bodyTooLong ? feedback('replyTooLong') : undefined}</FormMessage>
                  </div>
                  <RecordCharacterCount
                    length={body.length}
                    maxLength={ticketTextLimits.body}
                    locale={locale}
                  />
                </div>
              </FormItem>
            )}
          />
          <div
            role="group"
            aria-label={copy('formatting')}
            title={copy('formatHelp')}
            className="flex flex-wrap items-center gap-0.5 rounded-lg bg-muted/40 px-1 py-0.5"
          >
            {(
              [
                ['bold', Bold, () => insert('**', '**')],
                ['italic', Italic, () => insert('_', '_')],
                [
                  'bulletList',
                  List,
                  () => {
                    const start = textarea.current?.selectionStart ?? body.length,
                      end = textarea.current?.selectionEnd ?? start;
                    const selected = body.slice(start, end);
                    const before = start && body[start - 1] !== '\n' ? '\n' : '';
                    const formatted = before + '- ' + selected.replaceAll('\n', '\n- ');
                    const next = body.slice(0, start) + formatted + body.slice(end);
                    applyFormatting(next, start + before.length + 2, start + formatted.length);
                  },
                ],
              ] as const
            ).map(([key, Icon, action]) => (
              <Button
                key={key}
                type="button"
                variant="ghost"
                size="icon-sm"
                className="pointer-coarse:size-11"
                disabled={locked}
                aria-label={copy(key)}
                title={copy(key)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={action}
              >
                <Icon aria-hidden="true" />
              </Button>
            ))}
            <Button
              ref={linkTrigger}
              type="button"
              variant={linkOpen ? 'secondary' : 'ghost'}
              size="icon-sm"
              className="pointer-coarse:size-11"
              disabled={locked}
              aria-label={feedback('addLink')}
              title={feedback('addLink')}
              aria-expanded={linkOpen}
              aria-controls={linkOpen ? 'ticket-reply-link-editor' : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={linkOpen ? closeLink : openLink}
            >
              <LinkIcon aria-hidden="true" />
            </Button>
            {body.trim() && (
              <details className="group ms-auto min-w-0 open:basis-full">
                <summary
                  aria-label={copy('previewReply')}
                  className="ms-auto flex min-h-8 w-fit cursor-pointer list-none items-center gap-1 rounded-md px-2 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden"
                >
                  {documentText('preview', locale)}
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3.5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
                </summary>
                <div className="mb-1 mt-0.5 rounded-md border bg-card p-3">
                  <TosContent content={body} language={locale} />
                </div>
              </details>
            )}
          </div>
          {formatLimitReached && (
            <p id="ticket-reply-format-limit" role="status" className="text-xs text-destructive">
              {feedback('formatTooLong')}
            </p>
          )}
          {editLink && (
            <fieldset
              id="ticket-reply-link-editor"
              disabled={locked}
              className="grid min-w-0 gap-3 rounded-lg border bg-muted/25 p-3"
            >
              <legend className="sr-only">{feedback('addLink')}</legend>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="ticket-reply-link">{copy('linkAddress')}</Label>
                  <Input
                    ref={linkAddress}
                    id="ticket-reply-link"
                    type="url"
                    dir="ltr"
                    autoComplete="off"
                    placeholder="https://"
                    value={editLink.address}
                    aria-required="true"
                    aria-invalid={linkAddressInvalid || undefined}
                    aria-describedby={
                      linkAddressInvalid ? 'ticket-reply-link-address-error' : undefined
                    }
                    onKeyDown={linkKeys}
                    onChange={(event) => setLinkDraft({ ...editLink, address: event.target.value })}
                  />
                  {linkAddressInvalid && (
                    <p id="ticket-reply-link-address-error" className="text-xs text-destructive">
                      {feedback('linkAddressInvalid')}
                    </p>
                  )}
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="ticket-reply-link-text">{feedback('linkText')}</Label>
                  <Input
                    id="ticket-reply-link-text"
                    dir="auto"
                    value={editLink.text}
                    aria-describedby="ticket-reply-link-text-help"
                    onKeyDown={linkKeys}
                    onChange={(event) => setLinkDraft({ ...editLink, text: event.target.value })}
                  />
                  <p id="ticket-reply-link-text-help" className="text-xs text-muted-foreground">
                    {feedback('linkTextHelp')}
                  </p>
                </div>
              </div>
              {linkTooLong && (
                <p role="status" className="text-sm text-destructive">
                  {feedback('linkTooLong')}
                </p>
              )}
              {linkEdited && (
                <p className="text-xs text-muted-foreground">{feedback('pendingLinkHelp')}</p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:min-h-11"
                  onClick={closeLink}
                >
                  {t('team.cancel', locale)}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="pointer-coarse:min-h-11"
                  disabled={!linkMarkup || linkTooLong}
                  onClick={addLink}
                >
                  {copy('insertLink')}
                </Button>
              </div>
            </fieldset>
          )}
          <FormField
            control={form.control}
            name="files"
            render={({ field }) => (
              <FormItem id="ticket-reply-files">
                <TicketFileField
                  locale={locale}
                  input={field}
                  files={files}
                  preview={previewFile}
                  disabled={locked}
                  isLocked={() => !!coordination?.isLocked()}
                  emptyFocusRef={textarea}
                  onChange={(next) => {
                    for (const file of files) if (!next.includes(file)) uploaded.delete(file);
                    if (previewFile && !next.includes(previewFile)) setPreviewFile(null);
                    form.clearErrors('files');
                    setFiles(next);
                  }}
                  onInvalid={() =>
                    form.setError('files', { type: 'validate', message: copy('invalidReplyFiles') })
                  }
                  onPreview={setPreviewFile}
                  onAccessDenied={denyPreview}
                />
              </FormItem>
            )}
          />
          {form.formState.errors.root && <p role="alert">{feedback('validationUnavailable')}</p>}
        </div>
        <StickyRecordEditorActions>
          {(body.length > 0 || files.length > 0 || linkEdited) && (
            <Button
              type="button"
              variant="ghost"
              disabled={locked}
              onClick={() => {
                if (!locked && !coordination?.isLocked()) setDiscardScope(feedbackScope);
              }}
            >
              {feedback('resetChanges')}
            </Button>
          )}
          <Button
            disabled={locked || linkEdited}
            type="submit"
            variant={branch === 'internal' ? 'warning' : 'default'}
          >
            {locked && (
              <span
                aria-hidden="true"
                className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
              />
            )}
            {locked ? copy('saving') : sendLabel}
          </Button>
        </StickyRecordEditorActions>
      </form>
      {discardScope === feedbackScope && (
        <RecordDraftPrompt
          locale={locale}
          title={feedback('discardReplyTitle')}
          description={feedback('discardReplyDescription')}
          onKeep={() => setDiscardScope(null)}
          onDiscard={() => {
            setDiscardScope(null);
            if (locked || coordination?.isLocked()) return;
            clearDraft(branch);
            requestAnimationFrame(() => textarea.current?.focus());
          }}
        />
      )}
    </Form>
  );
}
