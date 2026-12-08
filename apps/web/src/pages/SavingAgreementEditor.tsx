import {
  RecordEditorActions,
  RecordEditorDisclosure,
  RecordEditorSection,
  RecordNoteHelp,
  recordEditorField,
  recordEditorSurface,
} from '../components/RecordEditorLayout.js';
import { CommandFeedback } from '../components/CommandFeedback.js';
import { CatalogueDraftRecovery } from '../components/CatalogueEditorFeedback.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import { SavingAgreementTerms } from '../components/SavingAgreementTerms.js';
import { RecordChangeReview } from '../components/RecordChangeReview.js';
import { lazy, Suspense, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { tCatalogue } from '@barghsa/i18n/catalogue';
import {
  LoadingStatus,
  Button,
  ListRefreshButton,
  Label,
  Input,
  Textarea,
  Alert,
  buttonVariants,
} from '@barghsa/ui';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { useLocale } from '../hooks/useLocale.js';
import { useCatalogueEditor, type CatalogueEditorProps } from '../hooks/useCatalogueEditor.js';
import {
  agreementDefaults,
  agreementFieldLimits,
  agreementValues,
  agreementBasis,
  validAgreementConfig,
  matchesAgreementReceipt,
  type AgreementConfig,
  type AgreementDraft,
} from '../lib/saving-catalogue-form.js';
import { record } from '../lib/catalogue-form.js';

const TextChangesReview = lazy(() => import('../components/TextChangesReview.js'));

function AgreementComparison({
  active,
  proposed,
  label,
  savedLabel = label('activeAgreement'),
  showChanges = false,
}: {
  active: AgreementDraft | undefined;
  proposed: AgreementDraft;
  label: (key: string) => string;
  savedLabel?: string;
  showChanges?: boolean;
}) {
  const titleChanged = active?.title !== proposed.title;
  const bodyChanged = active?.body !== proposed.body;
  const difference = titleChanged
    ? bodyChanged
      ? 'agreementTitleAndTextChanged'
      : 'agreementTitleChanged'
    : bodyChanged
      ? 'agreementTextChanged'
      : 'agreementUnchanged';
  const versions = (
    <div className="@container min-w-0">
      <div className={active ? 'grid min-w-0 gap-2 @min-[32rem]:grid-cols-2' : undefined}>
        {active && (
          <section aria-label={savedLabel} className="min-w-0 space-y-2 rounded-lg border p-3">
            <h3 className="text-sm font-semibold">{savedLabel}</h3>
            <SavingAgreementTerms
              title={active.title}
              body={active.body}
              bodyLabel={label('agreementBody')}
              previewLabel={`${savedLabel} · ${label('agreementBody')}`}
            />
          </section>
        )}
        <section
          aria-label={label('draftAgreement')}
          className="min-w-0 space-y-2 rounded-lg border bg-primary/5 p-3"
        >
          <h3 className="text-sm font-semibold">{label('draftAgreement')}</h3>
          {proposed.title || proposed.body ? (
            <SavingAgreementTerms
              title={proposed.title}
              body={proposed.body}
              bodyLabel={label('agreementBody')}
              previewLabel={`${label('draftAgreement')} · ${label('agreementBody')}`}
            />
          ) : (
            <p className="text-sm text-muted-foreground">{label('agreementPreviewEmpty')}</p>
          )}
        </section>
      </div>
    </div>
  );
  return (
    <div className="min-w-0 space-y-2">
      {active && <p className="text-sm text-muted-foreground">{label(difference)}</p>}
      {showChanges && active ? (
        <>
          <RecordChangeReview
            rows={[
              { label: label('agreementTitle'), saved: active.title, proposed: proposed.title },
            ]}
            copy={{ saved: savedLabel, proposed: label('draftAgreement') }}
          />
          {bodyChanged && (
            <Suspense fallback={<LoadingStatus>{label('loading')}</LoadingStatus>}>
              <TextChangesReview
                current={active.body}
                proposed={proposed.body}
                copy={{
                  heading: label('agreementChangedText'),
                  legend: label('agreementChangeLegend'),
                  unchanged: label('agreementTermsUnchanged'),
                  tooLarge: label('agreementLargeComparison'),
                }}
                scrollable
              />
            </Suspense>
          )}
          <RecordEditorDisclosure label={label('agreementFullVersions')}>
            {versions}
          </RecordEditorDisclosure>
        </>
      ) : (
        versions
      )}
    </div>
  );
}

export function SavingAgreementEditor({
  planId,
  onChanged,
  onProductRefresh,
  heading,
  mode = 'inline',
  search = {},
  ...props
}: CatalogueEditorProps & {
  planId: string;
  onChanged: () => void;
  onProductRefresh?: () => void;
  heading?: ReactNode;
  mode?: 'overview' | 'agreement' | 'activate-agreement' | 'inline';
  search?: Record<string, unknown>;
}) {
  const locale = useLocale();
  const label = (key: string) => tCatalogue(key, locale);
  const base = `/api/admin/catalogue/saving-plans/${encodeURIComponent(planId)}`;
  const validate = useCallback(
    (value: unknown): value is AgreementConfig =>
      validAgreementConfig(value) && value.planId === planId,
    [planId]
  );
  const messages = { title: label('invalidAgreementTitle'), body: label('invalidAgreementBody') };
  const editor = useCatalogueEditor<AgreementConfig, AgreementDraft>({
    ...props,
    identity: planId,
    path: `${base}/configuration`,
    validate,
    basis: agreementBasis,
    defaults: agreementDefaults,
    values: agreementValues,
    retainChangedDraft: () => mode === 'agreement' || mode === 'inline',
    normalizeDraftField: (_, value) => (typeof value === 'string' ? value.trim() : value),
    messages,
    label,
    schema: async () => {
      const { agreementFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return agreementFormSchema(messages, agreementFieldLimits);
    },
  });
  const rootError = editor.errors.root?.validation?.message ?? editor.errors.root?.message;
  const config = editor.resource.data;
  const agreements = config?.agreements ?? [];
  const draft = agreements.find((row) => row.status === 'draft');
  const active = agreements.find((row) => row.status === 'active');
  const inline = mode === 'inline';
  const overview = mode === 'overview';
  const editing = mode === 'agreement';
  const publishing = mode === 'activate-agreement';
  const [title, setTitle] = editor.field('title'),
    [body, setBody] = editor.field('body');
  const titleBinding = editor.bind('title');
  const bodyBinding = editor.bind('body');
  const action = (
    path: string,
    title: string,
    description: string,
    body?: unknown
  ): TeamAction => ({
    path,
    method: 'POST',
    title: label(title),
    description: label(description),
    ...(body === undefined ? {} : { body }),
    forbiddenMessage: label('denied'),
    conflictMessage: label('agreementConflict'),
  });
  const activation = editor.action?.path.endsWith('/activate');
  const baseline = draft ?? active ?? agreementDefaults;
  const comparingDraft = editor.stale && !editor.draftRecoveryDisabled;
  const unsaved = title.trim() !== baseline.title.trim() || body.trim() !== baseline.body.trim();
  const savedDraft = !!draft && !unsaved;
  const canNavigate = editor.ready && !editor.busy && !editor.uncertain;
  const activationLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (editing && editor.saved && savedDraft && canNavigate)
      activationLink.current?.focus({ preventScroll: true });
  }, [editing, editor.saved, savedDraft, canNavigate]);
  const reviewActivation = (
    <Link
      ref={activationLink}
      to="/admin/catalogue/$category/$productId/configuration/{-$operation}"
      params={{ category: 'saving_plan', productId: planId, operation: 'activate-agreement' }}
      search={search}
      disabled={!canNavigate}
      className={buttonVariants(overview ? { size: 'sm', variant: 'outline' } : {})}
    >
      {label('openAgreementActivation')}
    </Link>
  );
  const summary = activation
    ? draft
    : editor.action && record(editor.action.body)
      ? editor.action.body
      : null;
  return (
    <section className="space-y-3" aria-label={label('agreement')}>
      {!inline && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => editing && unsaved && editor.navigation.dirty()}
          saving={() => editor.navigation.saving() || editor.uncertain}
        />
      )}
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        {heading ??
          (overview || inline ? (
            <h2 className="text-lg font-semibold">{label('agreement')}</h2>
          ) : null)}
        {(!overview || editor.resource.error || editor.denied) && (
          <ListRefreshButton
            label={label(editor.resource.error || editor.denied ? 'retry' : 'refresh')}
            disabled={
              props.disabled ||
              !!editor.action ||
              editor.commandPending ||
              (!onProductRefresh && editor.pending)
            }
            onClick={editor.pending && onProductRefresh ? onProductRefresh : editor.refresh}
          />
        )}
      </header>
      {editor.denied && <Alert variant="destructive">{label('denied')}</Alert>}
      {editor.resource.loading && <LoadingStatus>{label('loading')}</LoadingStatus>}
      {editor.resource.error && <Alert variant="destructive">{label('agreementLoadError')}</Alert>}
      <CommandFeedback message={editor.saved ? label('saved') : null} />
      {editor.uncertain && <Alert variant="destructive">{label('unverifiedSaving')}</Alert>}
      {config && (
        <>
          {(overview || inline) && (
            <p className="text-sm text-muted-foreground">{label('agreementHelp')}</p>
          )}
          {(overview || inline || (publishing && !draft)) && active && (
            <details className="rounded-md border p-3">
              <summary className="cursor-pointer font-medium">
                {label('activeAgreement')}: {active.title}
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{active.body}</p>
            </details>
          )}
          {(inline || editing) && (
            <form
              aria-label={label('agreement')}
              noValidate
              aria-busy={editor.pending || undefined}
              onSubmit={(event) => {
                if (editing && savedDraft) {
                  event.preventDefault();
                  return;
                }
                void editor.submit(event, (values) =>
                  action(`${base}/agreements/draft`, 'saveAgreement', 'confirmAgreementDraft', {
                    title: values.title.trim(),
                    body: values.body.trim(),
                  })
                );
              }}
              className={recordEditorSurface}
            >
              <CatalogueDraftRecovery locale={locale} {...editor} />
              {rootError && (
                <Alert variant="destructive" className="m-4">
                  {rootError}
                </Alert>
              )}
              <fieldset disabled={editor.disabled && !comparingDraft} className="min-w-0">
                <legend className="sr-only">{label('agreement')}</legend>
                <RecordEditorSection
                  title={label(
                    inline
                      ? 'agreementDraftDetails'
                      : draft
                        ? 'editAgreementDraft'
                        : 'createAgreementDraft'
                  )}
                  description={
                    inline
                      ? undefined
                      : label(
                          savedDraft
                            ? 'agreementActivationHelp'
                            : active && !draft
                              ? 'agreementDraftFromActive'
                              : 'agreementDraftHelp'
                        )
                  }
                >
                  <div className={recordEditorField}>
                    <Label htmlFor="saving-agreement-title">{label('agreementTitle')}</Label>
                    <Input
                      id="saving-agreement-title"
                      dir={title === '' ? undefined : 'auto'}
                      aria-required="true"
                      {...titleBinding}
                      aria-describedby={[
                        'saving-agreement-title-help',
                        titleBinding['aria-describedby'],
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      value={title}
                      readOnly={comparingDraft}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                    <RecordNoteHelp
                      id="saving-agreement-title-help"
                      length={title.trim().length}
                      maxLength={agreementFieldLimits.title}
                      locale={locale}
                    >
                      {label('agreementTitleExample')}
                    </RecordNoteHelp>
                    {(inline || editor.errors.title) && editor.feedback('title')}
                  </div>
                  <div className={recordEditorField}>
                    <Label htmlFor="saving-agreement-body">{label('agreementBody')}</Label>
                    <Textarea
                      id="saving-agreement-body"
                      {...bodyBinding}
                      aria-describedby={[
                        'saving-agreement-body-help',
                        bodyBinding['aria-describedby'],
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      value={body}
                      readOnly={comparingDraft}
                      dir="auto"
                      aria-required="true"
                      rows={3}
                      className="min-h-20 max-h-72 resize-y"
                      onChange={(event) => setBody(event.target.value)}
                    />
                    <RecordNoteHelp
                      id="saving-agreement-body-help"
                      length={body.trim().length}
                      maxLength={agreementFieldLimits.body}
                      locale={locale}
                    >
                      {label('agreementBodyHelp')} {label('agreementBodyExample')}
                    </RecordNoteHelp>
                    {(inline || editor.errors.body) && editor.feedback('body')}
                  </div>
                </RecordEditorSection>
                {editor.stale && (draft || active) ? (
                  <RecordEditorDisclosure label={label('compareSavedAgreement')}>
                    <AgreementComparison
                      active={draft ?? active}
                      proposed={{ title: title.trim(), body: body.trim() }}
                      label={label}
                      savedLabel={label(draft ? 'savedAgreementDraft' : 'activeAgreement')}
                    />
                  </RecordEditorDisclosure>
                ) : (
                  !inline && (
                    <RecordEditorDisclosure
                      label={label(active ? 'compareActiveAgreement' : 'agreementCustomerPreview')}
                    >
                      <AgreementComparison
                        active={active}
                        proposed={{ title: title.trim(), body: body.trim() }}
                        label={label}
                      />
                    </RecordEditorDisclosure>
                  )
                )}
                <RecordEditorActions
                  secondary={
                    editing && (
                      <Link
                        to="/admin/catalogue/$category/$productId/configuration/{-$operation}"
                        params={{
                          category: 'saving_plan',
                          productId: planId,
                          operation: undefined,
                        }}
                        search={search}
                        disabled={editor.busy || editor.uncertain}
                        className={buttonVariants({ variant: 'ghost' })}
                      >
                        {label('cancel')}
                      </Link>
                    )
                  }
                >
                  {editing && savedDraft ? (
                    reviewActivation
                  ) : (
                    <Button
                      type="submit"
                      aria-busy={editor.pending || undefined}
                      disabled={editor.disabled}
                    >
                      {editor.pending && (
                        <span
                          aria-hidden="true"
                          className="size-4 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-t-transparent"
                        />
                      )}
                      {label(editor.pending ? 'working' : 'saveAgreement')}
                    </Button>
                  )}
                </RecordEditorActions>
              </fieldset>
            </form>
          )}
          {overview && canNavigate && (
            <div className="flex flex-wrap gap-2">
              <Link
                to="/admin/catalogue/$category/$productId/configuration/{-$operation}"
                params={{ category: 'saving_plan', productId: planId, operation: 'agreement' }}
                search={search}
                className={buttonVariants({ size: 'sm' })}
              >
                {label(draft ? 'editAgreementDraft' : 'createAgreementDraft')}
              </Link>
              {savedDraft && reviewActivation}
            </div>
          )}
          {editing && draft && unsaved && (
            <p className="text-sm text-muted-foreground">{label('saveAgreementFirst')}</p>
          )}
          {publishing && !draft && (
            <p role="status" className="rounded-lg border bg-card p-4 text-sm">
              {label(active ? 'activeAgreementInUse' : 'noSavedDraft')}
            </p>
          )}
          {draft && (inline || publishing) && (
            <div className="min-w-0 space-y-3 rounded-lg border bg-card p-3 sm:p-4">
              {publishing ? (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {label('agreementActivationHelp')}
                  </p>
                  <AgreementComparison active={active} proposed={draft} label={label} showChanges />
                </div>
              ) : (
                <p className="font-medium wrap-anywhere">
                  {label('draftAgreement')}: {draft.title}
                </p>
              )}
              {inline && unsaved && (
                <p className="mt-2 text-sm text-muted-foreground">{label('saveAgreementFirst')}</p>
              )}
              <Button
                disabled={editor.disabled || unsaved}
                onClick={() => {
                  if (!unsaved && !editor.disabled)
                    editor.propose(
                      action(
                        `${base}/agreements/${encodeURIComponent(draft.id)}/activate`,
                        'activateAgreement',
                        'confirmAgreementActivation'
                      )
                    );
                }}
              >
                {label('activateAgreement')}
              </Button>
            </div>
          )}
          {(overview || inline) && agreements.some((row) => row.status === 'superseded') && (
            <details>
              <summary className="cursor-pointer">{label('agreementHistory')}</summary>
              <ol className="space-y-2">
                {agreements
                  .filter((row) => row.status === 'superseded')
                  .map((row) => (
                    <li key={row.id} className="border-b py-2">
                      <p className="font-medium break-words">{row.title}</p>
                      <p className="whitespace-pre-wrap break-words">{row.body}</p>
                    </li>
                  ))}
              </ol>
            </details>
          )}
        </>
      )}
      {editor.action && (
        <TeamActionDialog
          action={editor.action}
          focusSummary={!!activation}
          toastErrors={inline}
          confirmationDisabled={!editor.ready || editor.uncertain}
          onClose={editor.close}
          onDenied={editor.onDenied}
          onPendingChange={editor.onPendingChange}
          onUnconfirmed={editor.onUnconfirmed}
          {...(activation ? {} : { onValidationError: editor.onValidationError })}
          summary={
            <div className="space-y-2">
              {activation && draft ? (
                <AgreementComparison active={active} proposed={draft} label={label} showChanges />
              ) : (
                <div className="rounded-md border p-3 [&_section]:max-h-48">
                  <SavingAgreementTerms
                    title={String(summary?.title ?? '')}
                    body={String(summary?.body ?? '')}
                    bodyLabel={label('agreementBody')}
                  />
                </div>
              )}
              {editor.uncertain && <Alert variant="destructive">{label('unverifiedSaving')}</Alert>}
            </div>
          }
          onSuccess={async (result) => {
            const expected = activation ? draft : editor.action?.body;
            if (
              !record(expected) ||
              typeof expected.title !== 'string' ||
              typeof expected.body !== 'string' ||
              !editor.verifyReceipt(
                matchesAgreementReceipt(
                  result,
                  planId,
                  { title: expected.title, body: expected.body },
                  activation ? draft?.id : undefined
                )
              )
            )
              return;
            const received = result as NonNullable<typeof draft>;
            const next = agreements
              .filter((row) => row.status !== 'draft')
              .map((row) =>
                activation && row.status === 'active'
                  ? { ...row, status: 'superseded' as const }
                  : row
              );
            editor.complete({ planId, agreements: [received, ...next] });
            if (activation) onChanged();
            else editor.resource.retry();
          }}
        />
      )}
    </section>
  );
}
