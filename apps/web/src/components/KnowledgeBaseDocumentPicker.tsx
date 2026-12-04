import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Alert,
  LoadingStatus,
  Button,
  Label,
  ListSearchInput,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  buttonVariants,
} from '@barghsa/ui';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { knowledgePolicyFormText } from '@barghsa/i18n/knowledge-policy-forms';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useCatalogueResource, useCatalogueScope } from '../hooks/useCatalogueResource.js';
import {
  CatalogueFieldFeedback,
  CatalogueSaveButton,
  catalogueRootMessage,
} from './CatalogueEditorFeedback.js';
import type { RelationOwner } from '../lib/catalogue-membership.js';
import {
  validAvailableKnowledgeDocuments,
  type AvailableKnowledgeDocument,
} from '../lib/knowledge-documents.js';
import { KnowledgeBaseUpload, type KnowledgeUploadDraft } from './KnowledgeBaseUpload.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import {
  RecordEditorActions,
  RecordEditorDisclosure,
  recordEditorSurface,
} from './RecordEditorLayout.js';
import { RecordDraftGuard } from './RecordDraftGuard.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from './StickyRecordEditorActions.js';
interface Props {
  attachedKeys: string[];
  headingLevel?: 2 | 3;
  disabled?: boolean;
  cancel?: ReactNode;
  saving?: () => boolean;
  onDenied?: () => void;
  onAttach: (document: AvailableKnowledgeDocument, owner: RelationOwner) => void;
}
export function KnowledgeBaseDocumentPicker(props: Props) {
  const locale = useLocale(),
    label = (key: string) => t(`admin.kb.${key}`, locale);
  const copy = (key: Parameters<typeof knowledgePolicyFormText>[0]) =>
    knowledgePolicyFormText(key, locale);
  const { number } = useNumberFormatting(locale);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<AvailableKnowledgeDocument[]>([]);
  const [method, setMethod] = useState('library');
  const uploadDraft = useRef<KnowledgeUploadDraft>(null);
  const live = useRef(props);
  live.current = props;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const search = useWizardForm<{ search: string }>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema<{ search: string }>({ search: copy('search') }, (value) =>
        value.search.trim().length > 200 ? ['search'] : []
      );
    },
    { search: '' },
    copy('unavailable')
  );
  const selection = useWizardForm<{ storageKey: string }>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema<{ storageKey: string }>(
        { storageKey: copy('storageKey') },
        (value) =>
          !availableRef.current.some((row) => row.storageKey === value.storageKey)
            ? ['storageKey']
            : []
      );
    },
    { storageKey: '' },
    copy('unavailable')
  );
  const fields = useActionFieldErrors(
    selection.form,
    { storageKey: copy('storageKey') },
    copy('invalid')
  );
  const clear = useCallback(() => {
    setFiles([]);
    live.current.onDenied?.();
  }, []);
  const scope = useCatalogueScope(clear);
  const read = useCatalogueResource(
    scope,
    `/api/admin/knowledge-bases/documents/available?search=${encodeURIComponent(query)}`,
    validAvailableKnowledgeDocuments
  );
  useEffect(() => {
    if (read.data) setFiles(read.data);
  }, [read.data]);
  const available = (read.data ?? files).filter(
    (row) => !props.attachedKeys.includes(row.storageKey)
  );
  const availableRef = useRef(available);
  availableRef.current = available;
  const blocked = !!props.disabled || scope.denied || read.loading || read.error;
  const current = useRef({ blocked, query, attached: JSON.stringify(props.attachedKeys) });
  current.current = { blocked, query, attached: JSON.stringify(props.attachedKeys) };
  async function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (props.disabled || search.isPending() || read.loading) return;
    search.setValidationPending(true);
    try {
      await search.form.handleSubmit((value) => {
        if (!mounted.current || live.current.disabled || scope.denied) return;
        if (value.search.trim() === query) read.retry();
        else setQuery(value.search.trim());
      })();
    } finally {
      if (mounted.current) search.setValidationPending(false);
    }
  }
  async function submitSelection(event: FormEvent) {
    event.preventDefault();
    if (blocked || selection.isPending()) return;
    const captured = current.current;
    selection.setValidationPending(true);
    try {
      await selection.form.handleSubmit((value) => {
        if (
          !mounted.current ||
          current.current.blocked ||
          current.current.query !== captured.query ||
          current.current.attached !== captured.attached
        )
          return;
        const document = availableRef.current.find((row) => row.storageKey === value.storageKey);
        if (!document) return;
        const reset = () => selection.form.reset({ storageKey: '' });
        props.onAttach(document, { fields, reset, verified: reset });
      })();
    } finally {
      if (mounted.current) selection.setValidationPending(false);
    }
  }
  if (scope.denied) return <p role="alert">{label('denied')}</p>;
  const chosen = selection.values.storageKey;
  const options = available.map(({ storageKey, fileName, sizeBytes }) => {
    const extension = fileName.match(/\.([a-z0-9]{1,7})$/i)?.[1]?.toUpperCase();
    let size: string | undefined;
    if (sizeBytes != null) {
      const [factor, unit] =
        sizeBytes >= 1_000_000
          ? ([1_000_000, 'documentMegabytes'] as const)
          : sizeBytes >= 1_000
            ? ([1_000, 'documentKilobytes'] as const)
            : ([1, 'documentBytes'] as const);
      size = copy(unit).replace(
        '{value}',
        number(sizeBytes / factor, { maximumFractionDigits: 1 })
      );
    }
    return {
      id: storageKey,
      title: fileName,
      detail: [extension, size].filter(Boolean).join(' · ') || undefined,
    };
  });
  const selectedDetail = options.find((option) => option.id === chosen)?.detail;
  const selectionBinding = selection.bind('storageKey');
  const saving = () =>
    selection.isPending() || !!uploadDraft.current?.saving() || !!props.saving?.();
  const Actions = props.cancel ? StickyRecordEditorActions : RecordEditorActions;
  const Heading = props.headingLevel === 3 ? 'h3' : 'h2';
  const methodLink = buttonVariants({
    variant: 'ghost',
    className: 'h-auto min-h-11 min-w-0 justify-center whitespace-normal px-2 text-center',
  });
  const library = (
    <section
      id="kb-library-documents"
      data-slot="knowledge-document-method"
      tabIndex={-1}
      aria-labelledby="kb-library-title"
      className={
        (props.cancel ? recordEditorFormSurface : recordEditorSurface) +
        ' flex scroll-mt-4 flex-col'
      }
    >
      <header className="space-y-1 border-b bg-muted/30 px-4 py-3">
        <Heading id="kb-library-title" className="text-base font-semibold">
          {copy('libraryDocuments')}
        </Heading>
        <p className="text-xs leading-relaxed text-muted-foreground">{label('pickerHelp')}</p>
      </header>
      <RecordEditorDisclosure label={copy('searchLibrary')}>
        <form
          noValidate
          className="space-y-2 px-2"
          aria-busy={search.pending || read.loading}
          onSubmit={(event) => void submitSearch(event)}
        >
          {catalogueRootMessage(search.errors) && (
            <p role="alert">{catalogueRootMessage(search.errors)}</p>
          )}
          <fieldset
            disabled={props.disabled || search.pending || read.loading}
            className="min-w-0 space-y-1"
          >
            <Label htmlFor="kb-file-search">{label('searchFiles')}</Label>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-32">
                <ListSearchInput
                  {...search.bind('search')}
                  id="kb-file-search"
                  label={label('searchFiles')}
                  className="min-w-0"
                  value={search.values.search}
                  onChange={(event) => search.field('search')[1](event.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" aria-busy={search.pending || undefined}>
                {label('search')}
              </Button>
            </div>
            <CatalogueFieldFeedback
              id={search.errorId('search')}
              error={search.errors.search}
              message={copy('search')}
              compact
            />
          </fieldset>
        </form>
      </RecordEditorDisclosure>
      <form
        noValidate
        aria-label={label('attach')}
        className="flex flex-1 flex-col"
        aria-busy={selection.pending}
        onSubmit={(event) => void submitSelection(event)}
        onFocus={props.cancel ? keepRecordFieldVisible : undefined}
      >
        <div className="flex-1 space-y-3 px-4 pb-4 pt-1">
          {catalogueRootMessage(selection.errors) && (
            <p role="alert">{catalogueRootMessage(selection.errors)}</p>
          )}
          {read.loading && <LoadingStatus>{label('loadingFiles')}</LoadingStatus>}
          {read.error && (
            <Alert className="space-y-2" variant="warning">
              <p>{label('fileError')}</p>
              <Button
                type="button"
                variant="outline"
                disabled={props.disabled}
                onClick={read.retry}
              >
                {label('retry')}
              </Button>
            </Alert>
          )}
          {query && (
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <p className="min-w-0 [overflow-wrap:anywhere]">
                {copy('libraryQuery').replace('{query}', query)}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 text-primary"
                disabled={props.disabled || search.pending || read.loading}
                onClick={() => {
                  search.form.reset({ search: '' });
                  setQuery('');
                }}
              >
                {copy('recentUploads')}
              </Button>
            </div>
          )}
          <fieldset disabled={blocked || selection.pending} className="min-w-0 space-y-1">
            <Label htmlFor="kb-file">{label('selectFile')}</Label>
            <CatalogueChoicePicker
              id="kb-file"
              field={selectionBinding}
              locale={locale}
              options={options}
              selected={chosen}
              disabled={blocked || selection.pending}
              clearLabel={copy('clearUpload')}
              aria-describedby={
                [selectionBinding['aria-describedby'], selectedDetail && 'kb-file-details']
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              labels={{
                search: copy('findUpload'),
                noMatches: copy('noRecentUploads'),
                empty: label('noFiles'),
                unavailable: label('unavailable'),
              }}
              onChange={(storageKey) => {
                if (!blocked && !selection.isPending() && storageKey !== chosen)
                  selection.field('storageKey')[1](storageKey);
              }}
            />
            {selectedDetail && (
              <p id="kb-file-details" className="text-xs text-muted-foreground">
                {selectedDetail}
              </p>
            )}
            <CatalogueFieldFeedback
              id={selection.errorId('storageKey')}
              error={selection.errors.storageKey}
              message={copy('storageKey')}
              compact
            />
          </fieldset>
          {!read.loading && !read.error && !available.length && (
            <p className="text-sm text-muted-foreground">{label('noFiles')}</p>
          )}
        </div>
        <Actions secondary={props.cancel}>
          <CatalogueSaveButton
            label={label('attach')}
            pending={selection.pending}
            disabled={blocked || selection.pending}
          />
        </Actions>
      </form>
    </section>
  );
  const upload = (
    <KnowledgeBaseUpload
      headingLevel={props.headingLevel ?? 2}
      disabled={!!props.disabled}
      attachedKeys={props.attachedKeys}
      onDenied={scope.deny}
      onAttach={props.onAttach}
      draftRef={uploadDraft}
      cancel={props.cancel}
    />
  );
  if (props.cancel) {
    return (
      <Tabs
        value={method}
        onValueChange={(value, event) => {
          if (saving()) event.cancel();
          else setMethod(value);
        }}
        className="min-w-0 gap-3"
        dir={locale === 'fa' ? 'rtl' : 'ltr'}
      >
        <RecordDraftGuard
          locale={locale}
          dirty={() => !!selection.form.getValues('storageKey') || !!uploadDraft.current?.dirty()}
          saving={saving}
        />
        <TabsList
          variant="boxed"
          aria-label={copy('attachmentMethods')}
          className="grid w-full max-w-md grid-cols-2 gap-1 group-data-[orientation=horizontal]/tabs:h-auto"
        >
          <TabsTrigger value="library" className="min-h-10 min-w-0 whitespace-normal text-center">
            {copy('fileLibrary')}
          </TabsTrigger>
          <TabsTrigger value="upload" className="min-h-10 min-w-0 whitespace-normal text-center">
            {copy('newUploadShort')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="library" keepMounted hidden={method !== 'library'} className="min-w-0">
          {library}
        </TabsContent>
        <TabsContent value="upload" keepMounted hidden={method !== 'upload'} className="min-w-0">
          {upload}
        </TabsContent>
      </Tabs>
    );
  }
  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-2">
      <nav
        aria-label={copy('attachmentMethods')}
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted/60 p-1 md:hidden"
      >
        <a href="#kb-library-documents" className={methodLink}>
          {copy('fileLibrary')}
        </a>
        <a href="#kb-new-document-upload" className={methodLink}>
          {copy('newUploadShort')}
        </a>
      </nav>
      {library}
      {upload}
    </div>
  );
}
