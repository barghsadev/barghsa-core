import {
  Eye as TableEyeIcon,
  FileText,
  FileUp,
  Pencil as TablePencilIcon,
  Trash2 as TableTrash2Icon,
  X,
} from 'lucide-react';
import { TableActionIcon } from '../components/TableActionIcon.js';
import { CommandFeedback } from '../components/CommandFeedback.js';
import { Link } from '@tanstack/react-router';
import { contentFormText } from '@barghsa/i18n/content-forms';
import { LoadingStatus, Alert } from '@barghsa/ui';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import {
  CatalogueFieldFeedback,
  CatalogueSaveButton,
  catalogueRootMessage,
} from '../components/CatalogueEditorFeedback.js';
import {
  emptyContractTemplateDraft,
  contractTemplateInvalidFields,
  type ContractTemplateDraft,
} from '../lib/content-form.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  Button,
  Badge,
  DateCell,
  TextCell,
  Input,
  Label,
  ListPage,
  ListRefreshButton,
  NativeSelect,
  Textarea,
  buttonVariants,
} from '@barghsa/ui';
import { OperationalQueueTable } from '../components/OperationalQueueTable.js';
import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import {
  RecordCharacterCount,
  RecordEditorActions,
  RecordEditorDisclosure,
  RecordEditorSection,
  recordEditorField,
  recordEditorSurface,
  recordFilePickerAction,
  recordFilePickerHelp,
} from '../components/RecordEditorLayout.js';
import { RecordFileDropZone } from '../components/RecordFileDropZone.js';
import { RecordDraftGuard } from '../components/RecordDraftGuard.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from '../components/StickyRecordEditorActions.js';
import { RecordDescriptionDisclosure } from '../components/RecordSummaryDisclosure.js';
import { contractTemplatesText } from '@barghsa/i18n/contract-templates';
import { extractContractTemplatePlaceholders } from '@barghsa/shared/admin';
import type {
  ContractTemplateDto,
  ContractTemplateDetailDto,
  ContractTemplateVersionDto,
} from '@barghsa/shared/admin';
import { useLocale } from '../hooks/useLocale.js';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import {
  TemplateMetadataReview,
  TemplateMetadataUnchanged,
} from '../components/TemplateMetadataReview.js';
import {
  TemplateVersionReview,
  templateVersionReviewText,
} from '../components/TemplateVersionReview.js';
import { useCatalogueResource, useCatalogueScope } from '../hooks/useCatalogueResource.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import {
  contractTemplateRoutes as routes,
  type ContractTemplateView,
} from '../lib/template-catalogue-routes.js';
type Draft = ContractTemplateDraft;
type MetadataPayload = Pick<Draft, 'name' | 'description'> & Partial<Pick<Draft, 'status'>>;
type Upload = { fileName: string; contentType: string; content: string };
type UploadReview = Upload & { size: number; placeholders: string[] };
type FileError = {
  name: string;
  reason: 'fileEmptyError' | 'fileSizeError' | 'fileTypeError' | 'fileReadError' | 'fileCountError';
};
type TemplateAction = TeamAction & {
  metadataReview?: { base: Draft | null; draft: MetadataPayload; versionCount: number };
  versionReview?: {
    template: string;
    previous: Pick<ContractTemplateVersionDto, 'versionNumber' | 'fileName'> | null;
    fileName: string;
    placeholders: number;
  };
};
const MAX_BYTES = 10 * 1024 * 1024;
const descriptionMaxLength = 2000;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const integer = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
function validVersion(value: unknown): value is ContractTemplateVersionDto {
  return (
    record(value) &&
    integer(value.versionNumber, 1) &&
    typeof value.storageKey === 'string' &&
    typeof value.fileName === 'string' &&
    (value.contentType === null || typeof value.contentType === 'string') &&
    (value.fileSize === null || integer(value.fileSize)) &&
    Array.isArray(value.placeholders) &&
    value.placeholders.every((item) => typeof item === 'string') &&
    typeof value.createdBy === 'string' &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt))
  );
}
function validTemplate(value: unknown): value is ContractTemplateDto {
  return (
    record(value) &&
    typeof value.id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.id) &&
    typeof value.name === 'string' &&
    (value.description === null || typeof value.description === 'string') &&
    (value.status === 'active' || value.status === 'inactive') &&
    integer(value.versionCount) &&
    (value.latestVersion === null || validVersion(value.latestVersion))
  );
}
const validList = (value: unknown): value is ContractTemplateDto[] =>
  Array.isArray(value) &&
  value.every(validTemplate) &&
  new Set(value.map((row) => row.id)).size === value.length;
const validDetail = (value: unknown): value is ContractTemplateDetailDto =>
  validTemplate(value) &&
  record(value) &&
  Array.isArray(value.versions) &&
  value.versions.every(validVersion) &&
  value.versions.length === value.versionCount &&
  new Set(value.versions.map((v) => v.versionNumber)).size === value.versions.length;
const metadata = (row: ContractTemplateDto) =>
  JSON.stringify([row.id, row.name, row.description, row.status]);
const basis = (row: ContractTemplateDto) =>
  JSON.stringify([metadata(row), row.versionCount, row.latestVersion]);
const draftOf = (row: ContractTemplateDto): Draft => ({
  name: row.name,
  description: row.description ?? '',
  status: row.status,
});
const matchesTemplateDraft = (saved: ContractTemplateDto, draft: Draft) =>
  saved.name === draft.name.trim() &&
  (saved.description ?? '') === draft.description &&
  saved.status === draft.status;
type WorkspaceProps = {
  view?: ContractTemplateView;
  templateId?: string;
  onSettled?: (id?: string, version?: number) => void;
};

export default function AdminContractTemplatesPage(props: WorkspaceProps = {}) {
  const account = useAccountUser();
  const revision = useProfileContextRevision();
  return <OwnedContractTemplatesPage key={JSON.stringify([account, revision])} {...props} />;
}

function OwnedContractTemplatesPage({ view, templateId, onSettled }: WorkspaceProps) {
  const showList = !view || view === 'list';
  const showEditor = !view || view === 'new' || view === 'edit';
  const catalogueNeeded = showList || view === 'new';
  const time = useAccountTime(undefined, showList || view === 'detail');
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const label = (key: string) => contractTemplatesText(`admin.templates.${key}`, locale);
  const [localSelected, setLocalSelected] = useState<string | null>(null);
  const selected = view ? (view === 'new' ? 'new' : (templateId ?? null)) : localSelected;
  const editorSelection = useRef(selected);
  const select = useCallback((id: string | null) => {
    editorSelection.current = id;
    setLocalSelected(id);
  }, []);
  const formText = (key: Parameters<typeof contentFormText>[0]) => contentFormText(key, locale);
  const messages = {
    name: formText('name'),
    description: formText('description'),
    status: formText('status'),
  };
  const editor = useWizardForm<Draft>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema(messages, contractTemplateInvalidFields);
    },
    emptyContractTemplateDraft,
    formText('validationUnavailable')
  );
  const resetTemplate = editor.form.reset;
  const metadataDirty = editor.form.formState.isDirty;
  const verifiedReceipt = useRef(false);
  const draft = selected && showEditor ? editor.values : null;
  const descriptionLength = draft?.description.length ?? 0;
  const descriptionWarning =
    descriptionLength > descriptionMaxLength ? messages.description : undefined;
  const setDraft = (value: Draft) => {
    for (const field of ['name', 'description', 'status'] as const)
      editor.form.setValue(field, value[field], {
        shouldDirty: true,
        shouldValidate:
          editor.form.getFieldState(field).isTouched || editor.form.getFieldState(field).invalid,
      });
  };
  const applyFieldErrors = useActionFieldErrors(editor.form, messages, formText('invalid'));
  const [needsReset, setNeedsReset] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const validationBusy = useRef(false);
  const invalidFocus = useRef<{ field: keyof Draft; generation: number } | null>(null);

  const [action, setAction] = useState<TemplateAction | null>(null),
    [saved, setSaved] = useState(false);
  const [upload, setUpload] = useState<UploadReview | null>(null),
    [fileError, setFileError] = useState<FileError | null>(null),
    [reading, setReading] = useState(false);
  const fileGeneration = useRef(0),
    workGeneration = useRef(0),
    fileInput = useRef<HTMLInputElement>(null),
    chooseFileButton = useRef<HTMLButtonElement>(null);
  const fileFeedback = useRef<HTMLDivElement>(null);
  const actionRef = useRef<TeamAction | null>(null),
    acceptedDetail = useRef<ContractTemplateDetailDto | null>(null);
  const acceptedRows = useRef<ContractTemplateDto[] | null>(null);
  const closeAction = useCallback(() => {
    workGeneration.current++;
    validationBusy.current = false;
    editor.setValidationPending(false);
    actionRef.current = null;
    setAction(null);
  }, [editor.setValidationPending]);
  const resetEditor = useCallback(() => {
    closeAction();
    fileGeneration.current++;
    acceptedDetail.current = null;
    resetTemplate(emptyContractTemplateDraft());
    setNeedsReset(false);
    setUncertain(false);
    setRecoveryReady(false);
    setUpload(null);
    setFileError(null);
    setReading(false);
    setSaved(false);
    if (fileInput.current) fileInput.current.value = '';
  }, [closeAction, resetTemplate]);
  const clearEditor = useCallback(() => {
    resetEditor();
    if (!view && editorSelection.current !== null) select(null);
  }, [resetEditor, select, view]);
  useLayoutEffect(() => {
    if (editorSelection.current === selected) return;
    editorSelection.current = selected;
    resetEditor();
  }, [selected, resetEditor]);
  const denied = useCallback(() => {
    acceptedRows.current = null;
    clearEditor();
  }, [clearEditor]);
  const scope = useCatalogueScope(denied);
  const catalogue = useCatalogueResource(
    scope,
    catalogueNeeded ? '/api/admin/contract-templates' : null,
    validList
  );
  const validateSelected = useCallback(
    (value: unknown): value is ContractTemplateDetailDto =>
      validDetail(value) && value.id === selected,
    [selected]
  );
  const history = useCatalogueResource(
    scope,
    selected && selected !== 'new' ? `/api/admin/contract-templates/${selected}` : null,
    validateSelected,
    { clearOnMissing: !!view }
  );
  const rows = catalogue.data ?? [],
    detail = history.data;
  const statusHelp = (status: Draft['status'], versionCount = detail?.versionCount ?? 0) => {
    if (versionCount) return label(status === 'active' ? 'activeUse' : 'inactiveUse');
    return label(status === 'active' ? 'needsVersion' : 'firstVersionActivates');
  };
  const listReady =
    !scope.denied &&
    (!catalogueNeeded || (!catalogue.loading && !catalogue.error && catalogue.data !== null));
  const detailReady =
    selected === 'new' ||
    (!!detail && !history.loading && !history.error && acceptedDetail.current?.id === detail.id);
  const ready = listReady && detailReady && !needsReset && !uncertain;
  const metadataUnchanged =
    ready && selected !== 'new' && !!draft && !!detail && matchesTemplateDraft(detail, draft);
  useEffect(() => {
    if (editor.pending || !ready || action) return;
    const target = invalidFocus.current;
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      invalidFocus.current = null;
      if (target.generation === workGeneration.current) editor.form.setFocus(target.field);
    });
    return () => cancelAnimationFrame(frame);
  }, [editor.pending, editor.errors, editor.form.setFocus, ready, action]);
  useEffect(
    () => () => {
      workGeneration.current++;
      fileGeneration.current++;
      actionRef.current = null;
    },
    []
  );
  useEffect(() => {
    if (!catalogue.data || catalogue.loading || catalogue.error) return;
    const previous = acceptedRows.current;
    acceptedRows.current = catalogue.data;
    if (actionRef.current?.method === 'DELETE') {
      const id = actionRef.current.path.split('/').at(-1);
      const before = previous?.find((row) => row.id === id),
        after = catalogue.data.find((row) => row.id === id);
      if (!after || (before && basis(before) !== basis(after))) closeAction();
    }
    if (!selected || selected === 'new') return;
    const next = catalogue.data.find((row) => row.id === selected);
    if (!next) {
      clearEditor();
      return;
    }
    const before = previous?.find((row) => row.id === selected);
    if (before && basis(before) !== basis(next)) {
      closeAction();
      setNeedsReset(true);
      setRecoveryReady(false);
      history.retry();
    }
  }, [
    catalogue.data,
    catalogue.loading,
    catalogue.error,
    selected,
    closeAction,
    clearEditor,
    history.retry,
  ]);
  useEffect(() => {
    if (history.missing) resetEditor();
  }, [history.missing, resetEditor]);
  useEffect(() => {
    if (!detail || history.loading || history.error) return;
    const previous = acceptedDetail.current;
    if (!previous) resetTemplate(draftOf(detail));
    else if (metadata(previous) !== metadata(detail)) {
      setNeedsReset(true);
      setRecoveryReady(true);
    }
    if (
      previous &&
      (basis(previous) !== basis(detail) ||
        JSON.stringify(previous.versions) !== JSON.stringify(detail.versions))
    )
      closeAction();
    acceptedDetail.current = detail;
  }, [detail, history.loading, history.error, closeAction, resetTemplate]);
  function chooseEditor(value: string | null) {
    if (value === selected) {
      if (history.error) history.retry();
      return;
    }
    resetEditor();
    select(value);
  }
  function refresh() {
    if (validationBusy.current || uncertain) closeAction();
    setRecoveryReady(false);
    if (scope.denied) scope.recover();
    else {
      if (catalogueNeeded) catalogue.retry();
      if (selected && selected !== 'new') history.retry();
    }
  }
  useEffect(() => {
    if ((uncertain || needsReset) && listReady && detailReady) setRecoveryReady(true);
  }, [uncertain, needsReset, listReady, detailReady]);
  function resetSaved() {
    if (!listReady || !detailReady || !recoveryReady || actionRef.current || validationBusy.current)
      return;
    closeAction();
    resetTemplate(
      selected === 'new'
        ? emptyContractTemplateDraft()
        : detail
          ? draftOf(detail)
          : emptyContractTemplateDraft()
    );
    fileGeneration.current++;
    setUpload(null);
    setReading(false);
    setNeedsReset(false);
    setUncertain(false);
  }
  function unconfirmed() {
    setUncertain(true);
    setRecoveryReady(false);
    catalogue.retry();
    if (selected !== 'new') history.retry();
  }
  function propose(
    path: string,
    method: TeamAction['method'],
    title: string,
    description: string,
    body?: unknown,
    review?: Pick<TemplateAction, 'metadataReview' | 'versionReview'>
  ) {
    if (
      !listReady ||
      uncertain ||
      needsReset ||
      validationBusy.current ||
      actionRef.current ||
      (method !== 'DELETE' && !detailReady)
    )
      return;
    closeAction();
    setSaved(false);
    const next: TemplateAction = {
      path,
      method,
      title,
      description,
      ...(body === undefined ? {} : { body }),
      ...review,
      forbiddenMessage: label('denied'),
      conflictMessage: label('conflict'),
      errorMessages: {
        'VALIDATION:PARSE:ZOD_ERROR': label('invalid'),
        CONTRACT_TEMPLATE_ALREADY_EXISTS: label('duplicate'),
        CONTRACT_TEMPLATE_VERSIONED: label('versioned'),
        CONTRACT_TEMPLATE_REFERENCED: label('referenced'),
        CONTRACT_TEMPLATE_STORAGE_DISABLED: label('storageUnavailable'),
        CONTRACT_TEMPLATE_NOT_FOUND: label('missing'),
      },
    };
    actionRef.current = next;
    setAction(next);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !selected || !ready || actionRef.current || validationBusy.current) return;
    const descriptionSection = event.currentTarget.querySelector<HTMLDetailsElement>(
      'details:has(#template-description)'
    );
    const generation = workGeneration.current;
    validationBusy.current = true;
    editor.setValidationPending(true);
    try {
      let captured: Draft | undefined;
      await editor.form.handleSubmit(
        (value) => {
          captured = value;
        },
        (errors) => {
          // Safari needs the fieldset's unlocked DOM commit before native focus.
          if (generation === workGeneration.current) {
            if (errors.description && descriptionSection) descriptionSection.open = true;
            const field = (['name', 'description', 'status'] as const).find(
              (field) => errors[field]
            );
            invalidFocus.current = field ? { field, generation } : null;
            validationBusy.current = false;
            editor.setValidationPending(false);
          }
        }
      )();
      if (generation !== workGeneration.current || scope.denied || !captured) return;
      validationBusy.current = false;
      editor.setValidationPending(false);
      const creating = selected === 'new';
      const base = creating ? null : detail;
      if (base && matchesTemplateDraft(base, captured)) return;
      const body: MetadataPayload = {
        name: captured.name.trim(),
        description: captured.description,
        ...(!creating && { status: captured.status }),
      };
      propose(
        `/api/admin/contract-templates${creating ? '' : `/${selected}`}`,
        creating ? 'POST' : 'PATCH',
        label(creating ? 'reviewCreate' : 'reviewEdit'),
        label('confirmSave'),
        body,
        {
          metadataReview: {
            base: base ? draftOf(base) : null,
            draft: body,
            versionCount: base?.versionCount ?? 0,
          },
        }
      );
    } finally {
      if (generation === workGeneration.current) {
        validationBusy.current = false;
        editor.setValidationPending(false);
      }
    }
  }
  async function readFiles(files: File[]) {
    const file = files[0];
    if (
      !file ||
      scope.denied ||
      validationBusy.current ||
      uncertain ||
      needsReset ||
      actionRef.current ||
      !selected ||
      selected === 'new'
    )
      return;
    const generation = ++fileGeneration.current;
    setFileError(null);
    if (files.length > 1) {
      setFileError({ name: '', reason: 'fileCountError' });
      setReading(false);
      return;
    }
    const reason =
      file.size === 0
        ? 'fileEmptyError'
        : file.size > MAX_BYTES
          ? 'fileSizeError'
          : file.type && !/^text\/[a-z0-9.+-]+$/i.test(file.type)
            ? 'fileTypeError'
            : null;
    if (reason) {
      setFileError({ name: file.name, reason });
      setReading(false);
      return;
    }
    setReading(true);
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (generation !== fileGeneration.current) return;
      const size = new TextEncoder().encode(content).byteLength;
      if (size > MAX_BYTES) {
        setFileError({ name: file.name, reason: 'fileSizeError' });
        return;
      }
      if (content.includes('\0')) {
        setFileError({ name: file.name, reason: 'fileReadError' });
        return;
      }
      setUpload({
        fileName: file.name,
        contentType: file.type || 'text/plain',
        content,
        size: file.size,
        placeholders: extractContractTemplatePlaceholders(content),
      });
    } catch {
      if (generation === fileGeneration.current)
        setFileError({ name: file.name, reason: 'fileReadError' });
    } finally {
      if (generation === fileGeneration.current) setReading(false);
    }
  }
  function removeFile() {
    if (validationBusy.current || actionRef.current) return;
    fileGeneration.current++;
    setUpload(null);
    setFileError(null);
    setReading(false);
    chooseFileButton.current?.focus();
  }
  const completionGeneration = workGeneration.current;
  const metadataReview = action?.metadataReview;
  const versionReview = action?.versionReview;
  const reviewText = templateVersionReviewText[locale];
  const heading =
    view === 'new'
      ? label('add')
      : view === 'edit'
        ? label('editor')
        : view === 'upload'
          ? label('upload')
          : (detail?.name ?? label('title'));
  const taskView = view === 'new' || view === 'edit' || view === 'upload';
  useEffect(() => {
    if (taskView) listHeading.current?.focus({ preventScroll: true });
  }, [taskView, view, templateId]);
  useEffect(() => {
    const feedback = fileFeedback.current;
    if (!taskView || reading || !feedback) return;
    const actions = feedback.closest('form')?.querySelector('.record-editor-sticky-actions');
    if (actions && feedback.getBoundingClientRect().bottom > actions.getBoundingClientRect().top) {
      feedback.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
  }, [fileError, reading, taskView, upload]);
  const Actions = taskView ? StickyRecordEditorActions : RecordEditorActions;
  const cancel = (
    <Button
      type="button"
      variant={taskView ? 'ghost' : 'outline'}
      disabled={!!action || editor.pending}
      onClick={() => (onSettled ? onSettled(templateId) : chooseEditor(null))}
    >
      {label('cancel')}
    </Button>
  );
  return (
    <div
      className={`mx-auto flex w-full min-w-0 flex-col gap-4 ${taskView ? 'max-w-3xl' : 'max-w-6xl'}`}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {time.notice}
      {taskView && !scope.denied && (
        <RecordDraftGuard
          locale={locale}
          dirty={() =>
            !verifiedReceipt.current && (view === 'upload' ? !!upload || reading : metadataDirty)
          }
          saving={() => !verifiedReceipt.current && (validationBusy.current || !!actionRef.current)}
        />
      )}
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {view && view !== 'list' && (
            <Link
              to={templateId && view !== 'detail' ? routes.detail : routes.list}
              params={templateId ? { templateId } : {}}
              className="touch-action self-start text-sm text-primary underline underline-offset-4"
            >
              {templateId && view !== 'detail' ? label('backToTemplate') : label('title')}
            </Link>
          )}
          <h1
            ref={listHeading}
            data-slot="editor-heading"
            tabIndex={-1}
            className="min-w-0 text-2xl font-semibold outline-none! [overflow-wrap:anywhere]"
          >
            {heading}
          </h1>
        </div>
        <ListRefreshButton
          label={label('refresh')}
          refreshing={catalogue.loading || history.loading}
          onClick={refresh}
        />
      </header>
      <CommandFeedback message={saved ? label('saved') : null} />
      <ListPage>
        {scope.denied && <p role="alert">{label('denied')}</p>}
        <ListPage.Content
          empty={false}
          emptyView={null}
          loading={catalogue.loading}
          error={catalogue.error}
          retainContent={catalogue.data !== null}
          loadingView={
            <>
              <div className="md:hidden">
                <RecordListSkeleton label={label('loading')} view="card" headings={[]} />
              </div>
              <div className="hidden md:block">
                <RecordListSkeleton
                  label={label('loading')}
                  view="table"
                  headings={[
                    label('name'),
                    label('description'),
                    label('status'),
                    label('versions'),
                    label('latestFile'),
                    label('actions'),
                  ]}
                />
              </div>
            </>
          }
          errorView={
            <div role="alert">
              {label('error')}{' '}
              <Button variant="outline" onClick={catalogue.retry}>
                {label('listRetry')}
              </Button>
            </div>
          }
        >
          {!scope.denied && (!catalogueNeeded || catalogue.data !== null) && (
            <>
              {showList && (
                <ListPage.Toolbar>
                  {view ? (
                    listReady && (
                      <Link to={routes.new} className={buttonVariants()}>
                        {label('add')}
                      </Link>
                    )
                  ) : (
                    <Button
                      disabled={!listReady || !!action || editor.pending || uncertain || needsReset}
                      onClick={() => chooseEditor('new')}
                    >
                      {label('add')}
                    </Button>
                  )}
                </ListPage.Toolbar>
              )}
              {history.loading &&
                (detail ? (
                  <LoadingStatus>{label('loading')}</LoadingStatus>
                ) : (
                  <RecordDetailSkeleton label={label('loading')} />
                ))}
              {history.error && (
                <div role="alert">
                  {label(history.missing ? 'missing' : 'error')}{' '}
                  <Button variant="outline" onClick={history.retry}>
                    {label('detailRetry')}
                  </Button>
                </div>
              )}
              {(uncertain || needsReset) && (
                <Alert variant="destructive">
                  {formText(uncertain ? 'unverified' : 'changed')}
                </Alert>
              )}
              {draft && (uncertain || needsReset) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!listReady || !detailReady || !recoveryReady || !!action}
                  onClick={resetSaved}
                >
                  {formText('reset')}
                </Button>
              )}
              {draft && (!templateId || detail) && (
                <form
                  noValidate
                  aria-busy={editor.pending || undefined}
                  aria-label={label(selected === 'new' ? 'add' : 'editor')}
                  onSubmit={save}
                  onFocus={taskView ? keepRecordFieldVisible : undefined}
                  className={taskView ? recordEditorFormSurface : recordEditorSurface}
                >
                  {catalogueRootMessage(editor.errors) && (
                    <Alert variant="destructive" className="m-4">
                      {catalogueRootMessage(editor.errors)}
                    </Alert>
                  )}
                  <fieldset disabled={!!action || editor.pending || !ready} className="min-w-0">
                    <legend className="sr-only">
                      {label(selected === 'new' ? 'add' : 'editor')}
                    </legend>
                    <RecordEditorSection
                      title={label('details')}
                      {...(selected === 'new'
                        ? { description: label('firstVersionAfterSave') }
                        : {})}
                    >
                      <div className={recordEditorField}>
                        <Label htmlFor="template-name">{label('name')}</Label>
                        <Input
                          {...editor.bind('name')}
                          id="template-name"
                          dir={draft.name === '' ? undefined : 'auto'}
                          required
                          aria-required="true"
                          maxLength={200}
                          aria-describedby={[
                            'template-name-help',
                            editor.errors.name && editor.errorId('name'),
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          value={draft.name}
                          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                        />
                        <p id="template-name-help" className="text-xs text-muted-foreground">
                          {label('nameExample')}
                        </p>
                        {editor.errors.name && (
                          <CatalogueFieldFeedback
                            compact
                            id={editor.errorId('name')}
                            error={editor.errors.name}
                            message={messages.name}
                          />
                        )}
                      </div>
                      <RecordDescriptionDisclosure
                        title={label('description')}
                        value={draft.description}
                        hint={label('descriptionHelp')}
                        warning={descriptionWarning}
                        invalid={!!editor.errors.description && !descriptionWarning}
                      >
                        <div className={recordEditorField}>
                          <Label htmlFor="template-description" className="sr-only">
                            {label('description')}
                          </Label>
                          <Textarea
                            {...editor.bind('description')}
                            id="template-description"
                            dir="auto"
                            className="max-h-40 min-h-14 resize-y"
                            rows={2}
                            aria-describedby={[
                              'template-description-help',
                              editor.errors.description && editor.errorId('description'),
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            value={draft.description}
                            onChange={(event) =>
                              setDraft({ ...draft, description: event.target.value })
                            }
                          />
                          <p
                            id="template-description-help"
                            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground"
                          >
                            {descriptionWarning && !editor.errors.description ? (
                              <span className="min-w-0 grow basis-40 text-destructive">
                                {descriptionWarning}
                              </span>
                            ) : (
                              <span className="min-w-0 grow basis-40">
                                {label('descriptionHelp')} {label('descriptionExample')}
                              </span>
                            )}{' '}
                            <RecordCharacterCount
                              length={descriptionLength}
                              maxLength={descriptionMaxLength}
                              locale={locale}
                            />
                          </p>
                          {editor.errors.description && (
                            <CatalogueFieldFeedback
                              compact
                              id={editor.errorId('description')}
                              error={editor.errors.description}
                              message={messages.description}
                            />
                          )}
                        </div>
                      </RecordDescriptionDisclosure>
                    </RecordEditorSection>
                    {selected !== 'new' && (
                      <RecordEditorSection title={label('availability')}>
                        <div className={recordEditorField}>
                          <Label htmlFor="template-status">{label('status')}</Label>
                          <NativeSelect
                            {...editor.bind('status')}
                            id="template-status"
                            className="w-full sm:max-w-60"
                            value={draft.status}
                            aria-describedby={editor.errorId('status')}
                            onChange={(event) =>
                              setDraft({ ...draft, status: event.target.value as Draft['status'] })
                            }
                          >
                            <option value="active">{label('active')}</option>
                            <option value="inactive">{label('inactive')}</option>
                          </NativeSelect>
                          <CatalogueFieldFeedback
                            compact
                            id={editor.errorId('status')}
                            error={editor.errors.status}
                            message={messages.status}
                            hint={statusHelp(draft.status)}
                          />
                        </div>
                      </RecordEditorSection>
                    )}
                    {taskView && metadataUnchanged && (
                      <div className="px-4 py-2 sm:px-6">
                        <TemplateMetadataUnchanged locale={locale} />
                      </div>
                    )}
                    <Actions
                      secondary={
                        taskView
                          ? cancel
                          : metadataUnchanged && <TemplateMetadataUnchanged locale={locale} />
                      }
                    >
                      {!taskView && cancel}
                      <CatalogueSaveButton
                        label={label('save')}
                        pending={editor.pending}
                        disabled={!ready || metadataUnchanged || editor.pending || !!action}
                      />
                    </Actions>
                  </fieldset>
                </form>
              )}
              {detail && (view === 'detail' || !view) && (
                <section aria-label={label('history')} className="flex flex-col gap-4">
                  {view === 'detail' && (
                    <div className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
                      <Badge variant={detail.status === 'active' ? 'secondary' : 'outline'}>
                        {label(detail.status)}
                      </Badge>
                      {detail.description && (
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {detail.description}
                        </p>
                      )}
                      <div className="flex min-w-0 flex-wrap items-center gap-3">
                        <Link
                          to={routes.edit}
                          params={{ templateId: detail.id }}
                          className={buttonVariants({ variant: 'outline' })}
                        >
                          {label('editor')}
                        </Link>
                        <Link
                          to={routes.version}
                          params={{ templateId: detail.id, version: 'new' }}
                          className={buttonVariants()}
                        >
                          {label('upload')}
                        </Link>
                      </div>
                    </div>
                  )}
                  <h2 className="text-xl font-semibold">{label('history')}</h2>
                  {!detail.versions.length && <p>{label('noVersions')}</p>}
                  {view === 'detail' && (
                    <ol className="divide-y rounded-xl border bg-card px-4">
                      {detail.versions
                        .slice()
                        .sort((a, b) => b.versionNumber - a.versionNumber)
                        .map((version) => (
                          <li
                            key={version.versionNumber}
                            className="flex flex-wrap items-start justify-between gap-3 py-4"
                          >
                            <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                              <h3 className="font-semibold">
                                <Link
                                  to={routes.version}
                                  params={{
                                    templateId: detail.id,
                                    version: String(version.versionNumber),
                                  }}
                                  className="touch-action text-primary underline underline-offset-4"
                                >
                                  {label('version')} {numbers.number(version.versionNumber)}
                                </Link>
                              </h3>
                              <p className="text-sm" dir="auto">
                                {version.fileName}
                              </p>
                              {version.placeholders.length > 0 && (
                                <p className="text-xs text-muted-foreground">
                                  {label('placeholders')} ·{' '}
                                  {numbers.number(version.placeholders.length)}
                                </p>
                              )}
                            </div>
                            <time
                              dateTime={version.createdAt}
                              className="text-sm text-muted-foreground"
                            >
                              {time.format(version.createdAt)}
                            </time>
                          </li>
                        ))}
                    </ol>
                  )}
                </section>
              )}
              {detail && (!view || view === 'upload') && (
                <form
                  className={taskView ? recordEditorFormSurface : recordEditorSurface}
                  onFocus={taskView ? keepRecordFieldVisible : undefined}
                  aria-label={label('upload')}
                  aria-busy={reading || undefined}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!upload || reading || !ready || action) return;
                    propose(
                      `/api/admin/contract-templates/${detail.id}/versions`,
                      'POST',
                      label('upload'),
                      label('confirmUpload'),
                      {
                        fileName: upload.fileName,
                        contentType: upload.contentType,
                        content: upload.content,
                      },
                      {
                        versionReview: {
                          template: detail.name,
                          previous: detail.latestVersion,
                          fileName: upload.fileName,
                          placeholders: upload.placeholders.length,
                        },
                      }
                    );
                  }}
                >
                  <RecordEditorSection title={label('file')}>
                    {view === 'upload' && (
                      <>
                        <dl className="grid min-w-0 gap-2 rounded-lg bg-muted/30 p-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-2 sm:gap-4">
                          <div>
                            <dt className="text-xs text-muted-foreground">{label('template')}</dt>
                            <dd className="font-medium">
                              <bdi>{detail.name}</bdi>
                            </dd>
                          </div>
                          {detail.latestVersion && (
                            <div>
                              <dt className="text-xs text-muted-foreground">
                                {label('latestFile')}
                              </dt>
                              <dd>
                                <bdi>{detail.latestVersion.fileName}</bdi>
                              </dd>
                            </div>
                          )}
                        </dl>
                        {!detail.latestVersion && (
                          <p className="text-sm text-muted-foreground">
                            {label('firstVersionActivates')}
                          </p>
                        )}
                      </>
                    )}
                    <RecordFileDropZone
                      disabled={!!action || editor.pending || !ready}
                      onFiles={(files) => void readFiles(files)}
                    >
                      <Button
                        ref={chooseFileButton}
                        type="button"
                        variant="outline"
                        className={recordFilePickerAction}
                        aria-invalid={!!fileError && !upload ? true : undefined}
                        aria-describedby={
                          fileError
                            ? 'template-file-help template-file-error'
                            : 'template-file-help'
                        }
                        disabled={!!action || editor.pending || uncertain || needsReset}
                        onClick={() => fileInput.current?.click()}
                      >
                        <FileUp aria-hidden="true" className="size-4 shrink-0" />
                        {label(upload ? 'changeFile' : 'chooseFile')}
                      </Button>
                      <div className={recordFilePickerHelp}>
                        <p className="hidden [@media(pointer:fine)]:block">{label('dropHint')}</p>
                        <p id="template-file-help">{label('fileHelp')}</p>
                      </div>
                      <input
                        id="template-file"
                        aria-label={label('file')}
                        ref={fileInput}
                        type="file"
                        accept="text/*,.txt,.html,.md,.csv"
                        className="hidden"
                        disabled={!!action || editor.pending || uncertain || needsReset}
                        onChange={(event) => {
                          void readFiles(Array.from(event.target.files ?? []));
                          event.target.value = '';
                        }}
                      />
                    </RecordFileDropZone>
                    {fileError && (
                      <div
                        ref={upload ? undefined : fileFeedback}
                        id="template-file-error"
                        role="alert"
                        className="min-w-0 space-y-0.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive wrap-anywhere"
                      >
                        {fileError.name && (
                          <p className="font-medium">
                            <bdi>{fileError.name}</bdi>
                          </p>
                        )}
                        <p>{label(fileError.reason)}</p>
                        {upload && <p className="text-foreground">{label('keptFileSelection')}</p>}
                      </div>
                    )}
                    {reading && <p role="status">{label('reading')}</p>}
                    {upload && (
                      <div className="space-y-2">
                        <div
                          ref={fileFeedback}
                          className="flex min-w-0 items-center gap-2 rounded-lg border bg-card px-3 py-1.5 text-sm"
                        >
                          <FileText
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground"
                          />
                          <div role="status" className="min-w-0 flex-1 wrap-anywhere">
                            <bdi className="font-medium">{upload.fileName}</bdi>
                            <p className="text-xs text-muted-foreground">
                              {new Intl.NumberFormat(locale, {
                                style: 'unit',
                                unit: upload.size < 1024 ? 'byte' : 'kilobyte',
                                maximumFractionDigits: 1,
                              }).format(upload.size < 1024 ? upload.size : upload.size / 1024)}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-9 shrink-0 touch-action"
                            aria-label={label('removeFile')}
                            title={label('removeFile')}
                            disabled={!!action || editor.pending || uncertain || needsReset}
                            onClick={removeFile}
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </div>
                        <dl className="space-y-0.5 text-sm [overflow-wrap:anywhere]">
                          <dt className="font-medium">{label('placeholders')}</dt>
                          <dd className="text-muted-foreground">
                            {upload.placeholders.length > 0 ? (
                              <bdi dir="ltr">
                                {upload.placeholders.map((name) => '{{' + name + '}}').join(', ')}
                              </bdi>
                            ) : (
                              label('noPlaceholders')
                            )}
                          </dd>
                        </dl>
                      </div>
                    )}
                  </RecordEditorSection>
                  {upload && (
                    <RecordEditorDisclosure label={label('sourcePreview')}>
                      <pre
                        dir="auto"
                        role="region"
                        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The source preview scrolls independently and needs keyboard access.
                        tabIndex={0}
                        aria-label={label('sourcePreview')}
                        className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {upload.content.slice(0, 12000)}
                      </pre>
                      {upload.content.length > 12000 && (
                        <p className="mt-2 text-sm text-muted-foreground">
                          {label('previewTruncated')}
                        </p>
                      )}
                    </RecordEditorDisclosure>
                  )}
                  <Actions secondary={taskView ? cancel : undefined}>
                    <Button type="submit" disabled={!upload || reading || !ready || !!action}>
                      {label('upload')}
                    </Button>
                  </Actions>
                  {!view && (
                    <ol className="divide-y">
                      {detail.versions.map((version) => (
                        <li key={version.versionNumber} className="flex flex-col gap-2 py-4">
                          <h3 className="font-semibold">
                            {label('version')} {numbers.number(version.versionNumber)}
                          </h3>
                          <p className="break-words">{version.fileName}</p>
                          <time dateTime={version.createdAt}>{time.format(version.createdAt)}</time>
                          <p>{label('placeholders')}</p>
                          <p className="break-words" dir="ltr">
                            {version.placeholders.length
                              ? version.placeholders.map((value) => `{{${value}}}`).join(', ')
                              : label('noPlaceholders')}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </form>
              )}
              {showList && (
                <OperationalQueueTable
                  locale={locale}
                  cardHeading="h2"
                  rows={rows}
                  caption={label('title')}
                  scrollLabel={label('tableTitle')}
                  nameHeader={label('name')}
                  loading={catalogue.loading}
                  emptyMessage={label('empty')}
                  renderName={(row) =>
                    view ? (
                      <Link
                        to={routes.detail}
                        params={{ templateId: row.id }}
                        className="touch-action text-primary underline underline-offset-4 [overflow-wrap:anywhere]"
                      >
                        {row.name}
                      </Link>
                    ) : (
                      <TextCell value={row.name} />
                    )
                  }
                  fieldGroups={[{ label: label('latestFile'), fields: ['file', 'created'] }]}
                  fields={[
                    {
                      id: 'description',
                      label: label('description'),
                      render: (row) => (
                        <span className="whitespace-pre-wrap">
                          <TextCell value={row.description} />
                        </span>
                      ),
                    },
                    {
                      id: 'status',
                      label: label('status'),
                      render: (row) => (
                        <Badge variant={row.status === 'active' ? 'secondary' : 'outline'}>
                          {label(row.status)}
                        </Badge>
                      ),
                    },
                    {
                      id: 'versions',
                      label: label('versions'),
                      render: (row) => (
                        <bdi className="tabular-nums">{numbers.number(row.versionCount)}</bdi>
                      ),
                    },
                    {
                      id: 'file',
                      label: label('latestFile'),
                      render: (row) => <TextCell value={row.latestVersion?.fileName} />,
                    },
                    {
                      id: 'created',
                      label: label('latestCreated'),
                      render: (row) => (
                        <DateCell
                          value={row.latestVersion?.createdAt}
                          format={(stamp) => time.format(stamp)}
                        />
                      ),
                    },
                  ]}
                  actionHeader={label('actions')}
                  renderActions={(row) => (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {view ? (
                        <Link
                          to={routes.edit}
                          params={{ templateId: row.id }}
                          aria-label={`${label('editor')} ${row.name}`}
                          className={buttonVariants({ variant: 'outline' })}
                          data-table-action-tooltip={label('editor')}
                        >
                          <TableActionIcon icon={TablePencilIcon}>
                            {label('editor')}
                          </TableActionIcon>
                        </Link>
                      ) : (
                        <Button
                          variant="outline"
                          aria-label={`${label('open')} ${row.name}`}
                          disabled={
                            !listReady || !!action || editor.pending || uncertain || needsReset
                          }
                          onClick={() => chooseEditor(row.id)}
                          data-table-action-tooltip={label('open')}
                        >
                          <TableActionIcon icon={TableEyeIcon}>{label('open')}</TableActionIcon>
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        disabled={
                          row.versionCount > 0 ||
                          !listReady ||
                          !!action ||
                          editor.pending ||
                          uncertain ||
                          needsReset
                        }
                        aria-label={`${label('delete')} ${row.name}`}
                        onClick={(event) => {
                          deleteTrigger.current = event.currentTarget;
                          propose(
                            `/api/admin/contract-templates/${row.id}`,
                            'DELETE',
                            label('delete'),
                            `${row.name}. ${label('confirmDelete')}`
                          );
                        }}
                        data-table-action-tooltip={label('delete')}
                      >
                        <TableActionIcon icon={TableTrash2Icon}>{label('delete')}</TableActionIcon>
                      </Button>
                    </div>
                  )}
                />
              )}
            </>
          )}
        </ListPage.Content>
      </ListPage>
      {action && (
        <TeamActionDialog
          action={action}
          focusSummary={!!(metadataReview || versionReview)}
          onClose={closeAction}
          finalFocus={
            action.method === 'DELETE'
              ? () =>
                  deleteTrigger.current?.isConnected &&
                  deleteTrigger.current.getClientRects().length > 0 &&
                  listReady &&
                  !editor.pending &&
                  !uncertain &&
                  !needsReset
                    ? deleteTrigger.current
                    : listHeading.current
              : undefined
          }
          onDenied={() => {
            deleteTrigger.current = null;
            scope.deny();
          }}
          onUnconfirmed={unconfirmed}
          onValidationError={(fields) =>
            !action.path.endsWith('/versions') &&
            action.method !== 'DELETE' &&
            applyFieldErrors(fields)
          }
          confirmationDisabled={
            uncertain || needsReset || !listReady || (action.method !== 'DELETE' && !detailReady)
          }
          summary={
            <div className="space-y-2">
              {metadataReview && (
                <TemplateMetadataReview
                  rows={[
                    {
                      label: label('name'),
                      proposed: metadataReview.draft.name,
                      ...(metadataReview.base && { saved: metadataReview.base.name }),
                    },
                    ...(metadataReview.draft.status
                      ? [
                          {
                            label: label('availability'),
                            proposed: label(metadataReview.draft.status),
                            ...(metadataReview.base && {
                              saved: label(metadataReview.base.status),
                            }),
                            hint: statusHelp(
                              metadataReview.draft.status,
                              metadataReview.versionCount
                            ),
                          },
                        ]
                      : []),
                    {
                      label: label('description'),
                      proposed: metadataReview.draft.description || label('noDescription'),
                      ...(metadataReview.base && {
                        saved: metadataReview.base.description || label('noDescription'),
                      }),
                    },
                  ]}
                  {...(!metadataReview.base && { note: label('firstVersionAfterSave') })}
                />
              )}
              {versionReview && (
                <TemplateVersionReview
                  template={versionReview.template}
                  currentVersion={versionReview.previous?.versionNumber ?? null}
                  placeholders={versionReview.placeholders}
                  files={[
                    {
                      label: reviewText.currentFile,
                      names: versionReview.previous ? [versionReview.previous.fileName] : [],
                    },
                    { label: reviewText.added, names: [versionReview.fileName] },
                  ]}
                  {...(!versionReview.previous && { effect: label('firstVersionActivates') })}
                />
              )}
              <ListRefreshButton
                label={label('refresh')}
                refreshing={catalogue.loading || history.loading}
                onClick={refresh}
              />
              {catalogue.error && (
                <div role="alert">
                  {label('error')}{' '}
                  <Button type="button" variant="outline" onClick={catalogue.retry}>
                    {label('listRetry')}
                  </Button>
                </div>
              )}
              {history.error && (
                <div role="alert">
                  {label('error')}{' '}
                  <Button type="button" variant="outline" onClick={history.retry}>
                    {label('detailRetry')}
                  </Button>
                </div>
              )}
            </div>
          }
          onSuccess={async (result) => {
            if (
              completionGeneration !== workGeneration.current ||
              actionRef.current !== action ||
              scope.denied
            )
              return;
            if (action.method === 'DELETE') {
              if (!record(result) || result.deleted !== true)
                throw new Error('Invalid deletion acknowledgement');
            } else if (action.path.endsWith('/versions')) {
              if (
                !validVersion(result) ||
                result.fileName !== (action.body as Upload).fileName ||
                result.versionNumber <= (detail?.latestVersion?.versionNumber ?? 0)
              )
                throw new Error('Invalid version acknowledgement');
            } else {
              const expected = action.body as Draft;
              if (
                !validTemplate(result) ||
                (selected !== 'new' && result.id !== selected) ||
                result.name !== expected.name ||
                (result.description ?? '') !== expected.description ||
                (selected !== 'new' && result.status !== expected.status)
              )
                throw new Error('Invalid template acknowledgement');
            }
            // Accept this command's receipt as the refresh baseline. Our own saved
            // version must not be mistaken for a concurrent editor's change.
            if (action.path.endsWith('/versions') && validVersion(result) && detail) {
              const next = {
                ...detail,
                versionCount: detail.versionCount + 1,
                latestVersion: result,
                versions: [...detail.versions, result],
              };
              acceptedDetail.current = next;
              acceptedRows.current =
                acceptedRows.current?.map((row) => (row.id === detail.id ? next : row)) ?? null;
            } else if (validTemplate(result)) {
              acceptedRows.current =
                acceptedRows.current?.map((row) => (row.id === result.id ? result : row)) ?? null;
            }
            closeAction();
            if (
              onSettled &&
              action.path.endsWith('/versions') &&
              validVersion(result) &&
              templateId
            ) {
              verifiedReceipt.current = true;
              onSettled(templateId, result.versionNumber);
              return label('saved');
            }
            if (onSettled && (view === 'new' || view === 'edit') && validTemplate(result)) {
              verifiedReceipt.current = true;
              onSettled(result.id);
              return label('saved');
            }
            if (
              selected === 'new' ||
              (action.method === 'DELETE' && action.path.endsWith(`/${selected}`))
            )
              clearEditor();
            else if (action.method !== 'DELETE') {
              if (action.path.endsWith('/versions')) {
                fileGeneration.current++;
                setUpload(null);
              }
              if (!action.path.endsWith('/versions')) acceptedDetail.current = null;
              history.retry();
            }
            setSaved(true);
            catalogue.retry();
            return undefined;
          }}
        />
      )}
    </div>
  );
}
