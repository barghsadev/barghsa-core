import { useCommandFeedback } from '../hooks/useCommandFeedback.js';
import {
  DEFAULT_BRAND_CONFIG,
  brandColor,
  brandSloganLimit,
  getBrandTextColor,
  isBrandHexColor,
  isBrandName,
  isBrandSupportEmail,
  isBrandSupportPhone,
  isReadableBrandBackground,
  BRAND_SURFACES,
} from '../lib/brand-config.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import {
  LoadingSkeleton,
  LoadingStatus,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  ListRefreshButton,
  NativeSelect,
  NativeSelectOption,
  PageHeader,
  cn,
} from '@barghsa/ui';
import {
  getContrastForeground,
  useBrandConfig,
  parseBrandConfig,
  type BrandConfig,
} from '../providers/BrandThemeProvider.js';
import { formatCurrencyIrr } from '@barghsa/i18n/numbers';
import { uploadBrandingLogo } from '../lib/branding-logo-upload.js';
import { useState, useEffect, useCallback, useId, useRef, type ReactNode } from 'react';
import { brandingText } from '@barghsa/i18n/branding';
import { t as authText } from '@barghsa/i18n/auth';
import { dashboardText } from '@barghsa/i18n/dashboard';
import { Bell, ChevronDown, CircleUserRound, Eye, ImagePlus } from 'lucide-react';
import { shellText } from '@barghsa/i18n/shell';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import { useTimezone } from '../hooks/useTimezone.js';
import { useLocale } from '../hooks/useLocale.js';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { ConfigPreviewCard } from '../components/ConfigPreviewCard.js';
import { VersionedSettingsCard } from '../components/VersionedSettingsCard.js';
import { AuditLogViewer } from '../components/AuditLogViewer.js';
import { useCatalogueResource, useCatalogueScope } from '../hooks/useCatalogueResource.js';
import {
  parseConfigDto,
  validBrandConfig,
  validBrandHistory,
  coherentBrandHistory,
  brandingBasis,
  brandConfigCommand,
  acceptBrandRevision,
  type BrandConfigDto,
} from '../lib/branding-settings.js';
import { t } from '@barghsa/i18n/admin-ui';
import { resolveTheme } from '../lib/theme.js';
import {
  RecordEditorActions,
  RecordNoteHelp,
  recordEditorField,
  recordEditorGrid,
  recordEditorSurface,
  recordFilePickerAction,
  recordFilePickerHelp,
} from '../components/RecordEditorLayout.js';
import { RecordFileDropZone } from '../components/RecordFileDropZone.js';
import { RecordDraftGuard, RecordDraftPrompt } from '../components/RecordDraftGuard.js';
import { authIntroMessages } from '../components/auth-intro-copy.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG = DEFAULT_BRAND_CONFIG;
const cornerPresets = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5];
const spacingPresets = new Map<number, Parameters<typeof brandingText>[0]>([
  [0.875, 'spacingCompact'],
  [1, 'spacingStandard'],
  [1.125, 'spacingComfortable'],
  [1.25, 'spacingSpacious'],
]);

const brandNames = [
  { key: 'appTitle', id: 'adminbrandingconfig-field-2', language: 'en', direction: 'ltr' },
  { key: 'appTitleFa', id: 'branding-title-fa', language: 'fa', direction: 'rtl' },
] as const;
const contactFields = [
  { key: 'supportEmail', error: 'invalidSupportEmail', valid: isBrandSupportEmail },
  { key: 'supportPhone', error: 'invalidSupportPhone', valid: isBrandSupportPhone },
  { key: 'supportMobile', error: 'invalidSupportPhone', valid: isBrandSupportPhone },
] as const;
const brandingSections = [
  'identity',
  'supportContacts',
  'colors',
  'shapeAndType',
  'logo',
  'themePolicy',
  'numberStyle',
] as const;
const sectionHeading =
  'w-fit scroll-mt-[6rem] rounded-sm text-base font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-[359px]:scroll-mt-[8rem]';

// ---------------------------------------------------------------------------
// API helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Color picker component
// ---------------------------------------------------------------------------

const palettes = [
  {
    title: 'lightPalette',
    fields: [
      ['primary', 'primaryColor'],
      ['secondary', 'secondaryColor'],
      ['accent', 'accentColor'],
      ['background', 'backgroundColor'],
    ],
  },
  {
    title: 'darkPalette',
    fields: [
      ['darkPrimaryColor', 'darkPrimaryColor', 'primaryColor'],
      ['darkSecondaryColor', 'darkSecondaryColor', 'secondaryColor'],
      ['darkAccentColor', 'darkAccentColor', 'accentColor'],
      ['darkBackground', 'darkBackgroundColor'],
    ],
  },
] as const;

type BrandImageTarget = 'logo' | 'logoDark' | 'favicon';
type BrandImageIssue = { name?: string; message: Parameters<typeof brandingText>[0] };
const publicBrandAssetPrefix = '/api/public/branding/assets/';

function BrandImagePicker({
  id,
  title,
  label,
  hint,
  preview,
  previewLabel,
  fileName,
  busy,
  issue,
  target,
  disabled,
  removeLabel,
  onUpload,
  onRemove,
  children,
}: {
  id: string;
  title: string;
  label: string;
  hint: string;
  preview: string | null | undefined;
  previewLabel: string;
  fileName: string | undefined;
  busy: boolean;
  issue: BrandImageIssue | undefined;
  target: BrandImageTarget;
  disabled: boolean;
  removeLabel: string;
  onUpload: (files: File[]) => void;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const hintId = `${id}-hint`;
  const titleId = `${id}-title`;
  const issueId = `${id}-error`;
  const locale = useLocale();
  useEffect(() => {
    if (!busy) return;
    return () => {
      const button = trigger.current;
      if (
        restoreFocus.current &&
        button &&
        !button.disabled &&
        document.activeElement === document.body
      )
        button.focus({ preventScroll: true });
      restoreFocus.current = false;
    };
  }, [busy]);

  function chooseImages(files: File[]) {
    restoreFocus.current = document.activeElement === trigger.current;
    onUpload(files);
  }

  return (
    <section aria-labelledby={titleId} className="min-w-0 space-y-2 rounded-lg border p-3">
      <h3 id={titleId} className="text-sm font-medium">
        {title}
      </h3>
      <input
        ref={input}
        id={id}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        aria-label={label}
        aria-describedby={hintId}
        disabled={disabled}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          chooseImages(files);
        }}
      />
      {preview && (
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className={`grid h-11 w-20 shrink-0 place-items-center overflow-hidden rounded border ${target === 'logoDark' ? 'bg-slate-900' : 'bg-white'}`}
          >
            <img src={preview} alt={previewLabel} className="max-h-10 max-w-full object-contain" />
          </div>
          <div className="min-w-0 grow text-xs text-muted-foreground">
            {fileName && (
              <bdi className="block font-medium text-foreground [overflow-wrap:anywhere]">
                {fileName}
              </bdi>
            )}
            <p>{brandingText(fileName ? 'imageReady' : 'imagePreview', locale)}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`${removeLabel} · ${title}`}
            className="ms-auto shrink-0 text-destructive"
            disabled={disabled}
            onClick={() => {
              trigger.current?.focus();
              onRemove();
            }}
          >
            {removeLabel}
          </Button>
        </div>
      )}
      <RecordFileDropZone disabled={disabled} onFiles={chooseImages}>
        <Button
          ref={trigger}
          id={`${id}-pick`}
          type="button"
          variant="outline"
          className={recordFilePickerAction}
          aria-describedby={issue ? `${hintId} ${issueId}` : hintId}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <ImagePlus aria-hidden="true" />
          {label}
        </Button>
        <p id={hintId} className={cn(recordFilePickerHelp, 'basis-full sm:basis-20')}>
          {hint}
          <span className="hidden [@media(pointer:fine)]:inline">
            {' '}
            {brandingText('dropImage', locale)}
          </span>
        </p>
      </RecordFileDropZone>
      {busy && <LoadingStatus>{brandingText('uploading', locale)}</LoadingStatus>}
      {issue && (
        <p
          id={issueId}
          role="alert"
          className="rounded-md bg-destructive/5 px-3 py-2 text-sm text-destructive [overflow-wrap:anywhere]"
        >
          {issue.name && <bdi className="font-medium">{issue.name}</bdi>}{' '}
          {brandingText(issue.message, locale)} {preview && brandingText('imageKept', locale)}
        </p>
      )}
      {children && <div className="space-y-1.5 border-t pt-2.5">{children}</div>}
    </section>
  );
}

function ColorInput({
  label,
  value,
  savedColor,
  background,
  onChange,
}: {
  label: string;
  value: string;
  savedColor: string;
  background?: 'light' | 'dark' | undefined;
  onChange: (v: string) => void;
}) {
  const controlId = useId();
  const locale = useLocale();
  const validHex = isBrandHexColor(value);
  const contrastError = !!background && validHex && !isReadableBrandBackground(value, background);
  const issue = !validHex
    ? 'hexInvalid'
    : contrastError
      ? background === 'dark'
        ? 'darkBackgroundInvalid'
        : 'lightBackgroundInvalid'
      : null;
  const formatHint = 'branding-color-format';
  const errorId = `${controlId}-error`;
  const description = issue ? `${errorId} ${formatHint}` : formatHint;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1.5">
      <label htmlFor={controlId} className="col-span-2 text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={controlId}
        type="color"
        value={validHex ? value : savedColor}
        aria-describedby={contrastError ? description : formatHint}
        aria-invalid={contrastError || undefined}
        onChange={(e) => onChange(e.target.value)}
        className="size-11 cursor-pointer rounded-md border border-input p-0.5"
      />
      <Input
        aria-label={brandingText('hex', locale).replace('{label}', label)}
        aria-describedby={description}
        aria-invalid={!!issue || undefined}
        type="text"
        dir="ltr"
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="bg-background font-mono text-sm"
      />
      {issue && (
        <p id={errorId} className="col-span-2 text-xs text-destructive" role="status">
          {brandingText(issue, locale)}
        </p>
      )}
    </div>
  );
}

function staffBrandImage(url: string | null | undefined) {
  return url?.startsWith(publicBrandAssetPrefix)
    ? url.replace('/api/public/', '/api/admin/')
    : (url ?? null);
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function AdminBrandingConfig({
  routeEditing,
  onEditingChange,
}: {
  routeEditing?: boolean;
  onEditingChange?: (open: boolean) => void;
} = {}) {
  const [previewMode, setPreviewMode] = useState<'auto' | 'light' | 'dark'>('auto');
  const [previewSurface, setPreviewSurface] = useState<'workspace' | 'signin'>('workspace');
  const [previewLanguage, setPreviewLanguage] = useState<'fa' | 'en' | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewTrigger = useRef<HTMLButtonElement>(null);
  const previewTitle = useRef<HTMLHeadingElement>(null);
  const sectionDestination = useRef<HTMLElement | null>(null);
  const [draftConfig, setConfig] = useState<BrandConfig | null>(null);
  const config = draftConfig ?? DEFAULT_CONFIG;
  const locale = useLocale();
  const text = (key: Parameters<typeof brandingText>[0]) => brandingText(key, locale);
  const timezone = useTimezone();
  const numbers = useNumberFormatting(locale);
  const versionText = (version: number) => numbers.number(version, { useGrouping: false });
  const [action, setAction] = useState<TeamAction | null>(null);
  const [pendingAction, setPendingAction] = useState<TeamAction | null>(null);
  const [requiredRead, setRequiredRead] = useState<{
    config: number;
    history: number;
    publishedId: string | undefined;
  } | null>(null);
  const [localEditing, setLocalEditing] = useState(false),
    [needsReset, setNeedsReset] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const draftDirty = useRef(false);
  const editing = routeEditing ?? localEditing;
  const setEditing = onEditingChange ?? setLocalEditing;
  useEffect(() => {
    if (!editing) setPreviewOpen(false);
  }, [editing]);
  const accepted = useRef<BrandConfigDto | null>(null),
    generation = useRef(0),
    actionRef = useRef<TeamAction | null>(null);
  const word = (key: string) => t(`admin.settings.${key}`, locale);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useCommandFeedback({
    success: message?.type === 'success' ? message.text : null,
    error: message?.type === 'error' ? message.text : null,
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoUploadKey, setLogoUploadKey] = useState<string | null>(null);
  const [logoDarkFile, setLogoDarkFile] = useState<File | null>(null);
  const [logoDarkPreview, setLogoDarkPreview] = useState<string | null>(null);
  const [logoDarkUploadKey, setLogoDarkUploadKey] = useState<string | null>(null);
  const [faviconFile, setFaviconFile] = useState<File | null>(null);
  const [faviconPreview, setFaviconPreview] = useState<string | null>(null);
  const [faviconUploadKey, setFaviconUploadKey] = useState<string | null>(null);
  const [uploadTarget, setUploadTarget] = useState<BrandImageTarget | null>(null);
  const [uploadIssues, setUploadIssues] = useState<
    Partial<Record<BrandImageTarget, BrandImageIssue>>
  >({});
  const uploading = uploadTarget !== null;
  const imageControlsDisabled = action !== null || uploading;
  const uploadRequest = useRef<AbortController | null>(null);
  useEffect(() => () => uploadRequest.current?.abort(), []);
  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);
  useEffect(() => {
    if (!faviconFile) {
      setFaviconPreview(null);
      return;
    }
    const url = URL.createObjectURL(faviconFile);
    setFaviconPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [faviconFile]);

  useEffect(() => {
    if (!logoDarkFile) {
      setLogoDarkPreview(null);
      return;
    }
    const url = URL.createObjectURL(logoDarkFile);
    setLogoDarkPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoDarkFile]);

  const closeAction = useCallback(() => {
    generation.current++;
    actionRef.current = null;
    setAction(null);
  }, []);
  const clear = useCallback(() => {
    closeAction();
    draftDirty.current = false;
    setDiscardOpen(false);
    setPreviewOpen(false);
    setRequiredRead(null);
    uploadRequest.current?.abort();
    uploadRequest.current = null;
    setUploadTarget(null);
    setUploadIssues({});
    accepted.current = null;
    setLogoFile(null);
    setLogoUploadKey(null);
    setLogoDarkFile(null);
    setLogoDarkUploadKey(null);
    setFaviconFile(null);
    setFaviconUploadKey(null);
    setMessage(null);
    setConfig(null);
    setEditing(false);
    setNeedsReset(false);
  }, [closeAction, setEditing]);
  const scope = useCatalogueScope(clear);
  const currentRead = useCatalogueResource(scope, '/api/admin/branding/config', validBrandConfig);
  const historyRead = useCatalogueResource(scope, '/api/admin/branding/configs', validBrandHistory);
  const activeConfig = currentRead.data,
    history = historyRead.data ?? [],
    published = history.find((row) => row.status === 'active') ?? null;
  const loading = currentRead.loading,
    loadError = currentRead.error;
  const coherent =
    !!activeConfig && !!historyRead.data && coherentBrandHistory(activeConfig, historyRead.data);
  const readsReady =
    !scope.denied && !loading && !loadError && !historyRead.loading && !historyRead.error;
  const historyMismatch = readsReady && !coherent;
  const coherentRead = readsReady && coherent;
  const ready = coherentRead && requiredRead === null;
  const preparingEditor =
    !draftConfig && !scope.denied && !loadError && !historyRead.error && !historyMismatch;
  const commandPending = action !== null && action === pendingAction;
  const draftInfo =
    activeConfig?.status === 'draft' && activeConfig.version > 0 ? activeConfig : null;
  const work = useRef({
    config,
    editing,
    logoUploadKey,
    logoDarkUploadKey,
    faviconUploadKey,
    ready,
  });
  work.current = { config, editing, logoUploadKey, logoDarkUploadKey, faviconUploadKey, ready };
  useEffect(() => {
    if (
      activeConfig &&
      accepted.current &&
      brandingBasis(activeConfig) !== brandingBasis(accepted.current)
    )
      closeAction();
  }, [activeConfig, closeAction]);
  useEffect(
    () => () => {
      generation.current++;
      actionRef.current = null;
    },
    []
  );
  useEffect(() => {
    if (
      !requiredRead ||
      !coherentRead ||
      (currentRead.readAttempt ?? -1) < requiredRead.config ||
      (historyRead.readAttempt ?? -1) < requiredRead.history
    )
      return;
    if (published && published.id !== requiredRead.publishedId)
      window.dispatchEvent(new Event('barghsa:branding-activated'));
    closeAction();
    setRequiredRead(null);
  }, [
    requiredRead,
    coherentRead,
    currentRead.readAttempt,
    historyRead.readAttempt,
    published,
    closeAction,
  ]);
  useEffect(() => {
    if (!ready || !activeConfig) return;
    const previous = accepted.current;
    if (!previous || brandingBasis(previous) !== brandingBasis(activeConfig)) {
      closeAction();
      if (
        previous &&
        work.current.editing &&
        (work.current.logoUploadKey ||
          work.current.logoDarkUploadKey ||
          work.current.faviconUploadKey ||
          JSON.stringify(work.current.config) !== JSON.stringify(parseBrandConfig(previous.config)))
      )
        setNeedsReset(true);
      else {
        setConfig(parseBrandConfig(activeConfig.config)!);
        setLogoFile(null);
        setLogoUploadKey(null);
        setLogoDarkFile(null);
        setLogoDarkUploadKey(null);
        setFaviconFile(null);
        setFaviconUploadKey(null);
        setNeedsReset(false);
      }
      accepted.current = activeConfig;
    }
  }, [ready, activeConfig, closeAction]);
  function refresh() {
    if (scope.denied) scope.recover();
    else {
      currentRead.retry();
      historyRead.retry();
    }
  }
  function resetEditor() {
    if (!accepted.current) return;
    draftDirty.current = false;
    setConfig(parseBrandConfig(accepted.current.config));
    setLogoFile(null);
    setLogoUploadKey(null);
    setLogoDarkFile(null);
    setLogoDarkUploadKey(null);
    setFaviconFile(null);
    setFaviconUploadKey(null);
    setNeedsReset(false);
    setMessage(null);
    setUploadIssues({});
  }
  function prepare(next: TeamAction) {
    if (!ready || needsReset || uploading || actionRef.current) return;
    setMessage(null);
    actionRef.current = next;
    setAction(next);
  }
  const completionGeneration = generation.current,
    completionScope = scope.version;
  const updateConfig = useCallback(
    (key: keyof BrandConfig, value: string | number | boolean | null) => {
      setMessage(null);
      setConfig((prev) =>
        prev
          ? {
              ...prev,
              [key]: value,
              ...(key === 'themeMode' ? { darkMode: value === 'dark' } : {}),
            }
          : prev
      );
    },
    []
  );

  const handleSave = () => {
    if (!activeConfig || !editing || !isDirty || !validConfig) return;
    prepare({
      title: text('save'),
      description: text('saveConfirm'),
      path: '/api/admin/branding/config',
      method: 'PUT',
      body: {
        config: brandConfigCommand(config),
        expectedVersion: activeConfig.version,
        ...(logoUploadKey ? { logoUploadKey } : {}),
        ...(logoDarkUploadKey ? { logoDarkUploadKey } : {}),
        ...(faviconUploadKey ? { faviconUploadKey } : {}),
      },
      conflictMessage: text('changed'),
    });
  };

  const handleActivate = () => {
    if (!draftInfo || draftInfo.version < 1) return;
    prepare({
      title: text('activate'),
      description: text('activateConfirm').replace('{version}', versionText(draftInfo.version)),
      path: '/api/admin/branding/activate',
      method: 'POST',
      body: { draftId: draftInfo.id, expectedVersion: draftInfo.version },
      conflictMessage: text('changed'),
    });
  };

  function setImageIssue(target: BrandImageTarget, issue?: BrandImageIssue) {
    setUploadIssues((current) => ({ ...current, [target]: issue }));
  }

  const handleImageUpload = async (files: File[], target: BrandImageTarget) => {
    const file = files[0];
    if (!file || !ready || needsReset || !editing || actionRef.current || uploadRequest.current)
      return;
    if (files.length > 1) {
      setImageIssue(target, { message: 'singleImage' });
      return;
    }
    if (!file.size) {
      setImageIssue(target, { name: file.name, message: 'emptyImage' });
      return;
    }
    const controller = new AbortController();
    uploadRequest.current = controller;
    setUploadTarget(target);
    setImageIssue(target);
    const setKey =
      target === 'logo'
        ? setLogoUploadKey
        : target === 'logoDark'
          ? setLogoDarkUploadKey
          : setFaviconUploadKey;
    const setFile =
      target === 'logo' ? setLogoFile : target === 'logoDark' ? setLogoDarkFile : setFaviconFile;
    setMessage(null);
    try {
      const key = await uploadBrandingLogo(file, controller.signal);
      if (controller.signal.aborted) return;
      setKey(key);
      setFile(file);
    } catch (error) {
      if (controller.signal.aborted) return;
      const message =
        error instanceof Error && error.message === 'INVALID_LOGO'
          ? 'invalidImage'
          : target === 'favicon'
            ? 'faviconUploadFailed'
            : 'uploadFailed';
      setImageIssue(target, { name: file.name, message });
    } finally {
      if (uploadRequest.current === controller) {
        uploadRequest.current = null;
        if (!controller.signal.aborted) setUploadTarget(null);
      }
    }
  };

  const savedConfig = activeConfig ? parseBrandConfig(activeConfig.config) : null;
  const savedAppearance = savedConfig ?? DEFAULT_CONFIG;
  const changedConfig =
    !savedConfig ||
    Object.keys({ ...savedConfig, ...config }).some((name) => {
      const key = name as keyof BrandConfig;
      return config[key] !== savedConfig[key];
    });
  const hasDraftChanges =
    Boolean(logoUploadKey) ||
    Boolean(logoDarkUploadKey) ||
    Boolean(faviconUploadKey) ||
    (!!draftConfig && changedConfig);
  draftDirty.current = editing && !scope.denied && hasDraftChanges;
  const isDirty = hasDraftChanges || !activeConfig || activeConfig.version === 0;
  const validConfig = parseBrandConfig(config) !== null;
  const sloganTooLong = config.slogan.length > brandSloganLimit;
  const invalidIdentity =
    sloganTooLong ||
    brandNames.some(({ key, language }) => !isBrandName(config[key], language)) ||
    contactFields.some(({ key, valid }) => !valid(config[key]));

  const displayedLogo = logoPreview ?? staffBrandImage(config.logoUrl);
  const displayedLogoDark = logoDarkPreview ?? staffBrandImage(config.logoDarkUrl);
  const displayedFavicon = faviconPreview ?? staffBrandImage(config.faviconUrl);
  const savedImages = (
    [
      ['lightLogo', 'logoPreview', savedAppearance.logoUrl],
      ['darkLogo', 'darkLogoPreview', savedAppearance.logoDarkUrl],
      ['browserIcon', 'faviconPreview', savedAppearance.faviconUrl],
    ] as const
  ).filter(([, , url]) => !!url);
  const comparisonConfig = editing ? (validConfig ? config : savedAppearance) : draftInfo?.config;
  const renderPreview = (id: string, inDialog = false) =>
    activeConfig && (
      <ConfigPreviewCard
        title={text('preview')}
        hideTitle={inDialog}
        stacked={editing}
        controls={
          <div className="grid min-w-0 gap-3">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-surface`} className="block text-sm font-medium">
                {text('previewSurface')}
              </label>
              <NativeSelect
                id={`${id}-surface`}
                value={previewSurface}
                onChange={(event) =>
                  setPreviewSurface(event.target.value === 'signin' ? 'signin' : 'workspace')
                }
                className="w-full"
              >
                <NativeSelectOption value="workspace">
                  {text('previewWorkspace')}
                </NativeSelectOption>
                <NativeSelectOption value="signin">{text('previewSignIn')}</NativeSelectOption>
              </NativeSelect>
            </div>
            <div className="grid min-w-0 grid-cols-2 items-end gap-2">
              <div className="min-w-0 space-y-1.5">
                <label htmlFor={`${id}-mode`} className="block text-sm font-medium">
                  {text('previewMode')}
                </label>
                <NativeSelect
                  id={`${id}-mode`}
                  value={previewMode}
                  className="w-full"
                  onChange={(event) => {
                    const mode = event.target.value;
                    setPreviewMode(mode === 'light' || mode === 'dark' ? mode : 'auto');
                  }}
                >
                  <NativeSelectOption value="auto">{text('previewAutomatic')}</NativeSelectOption>
                  <NativeSelectOption value="light">
                    {shellText('themeLight', locale)}
                  </NativeSelectOption>
                  <NativeSelectOption value="dark">
                    {shellText('themeDark', locale)}
                  </NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="min-w-0 space-y-1.5">
                <label htmlFor={`${id}-language`} className="block text-sm font-medium">
                  {text('previewLanguage')}
                </label>
                <NativeSelect
                  id={`${id}-language`}
                  value={previewLanguage ?? locale}
                  onChange={(event) =>
                    setPreviewLanguage(event.target.value === 'en' ? 'en' : 'fa')
                  }
                  className="w-full"
                >
                  <NativeSelectOption value="fa" lang="fa">
                    فارسی
                  </NativeSelectOption>
                  <NativeSelectOption value="en" lang="en">
                    English
                  </NativeSelectOption>
                </NativeSelect>
              </div>
            </div>
          </div>
        }
        current={
          published || activeConfig.version === 0 ? (
            <BrandingPreview
              config={published?.config ?? activeConfig.config}
              locale={previewLanguage ?? locale}
              mode={previewMode}
              surface={previewSurface}
            />
          ) : (
            <p>{word('noActive')}</p>
          )
        }
        draft={
          comparisonConfig && (
            <>
              {editing && !validConfig && (
                <p className="mb-2 text-xs text-muted-foreground" role="status">
                  {text('previewSavedWhileInvalid')}
                </p>
              )}
              <BrandingPreview
                config={comparisonConfig}
                locale={previewLanguage ?? locale}
                mode={previewMode}
                surface={previewSurface}
                logo={
                  editing && validConfig ? displayedLogo : staffBrandImage(comparisonConfig.logoUrl)
                }
                logoDark={
                  editing && validConfig
                    ? displayedLogoDark
                    : staffBrandImage(comparisonConfig.logoDarkUrl)
                }
              />
            </>
          )
        }
      />
    );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {editing && !scope.denied && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => draftDirty.current}
          saving={() => !!uploadRequest.current || !!actionRef.current}
          onDiscard={resetEditor}
        />
      )}
      {discardOpen && (
        <RecordDraftPrompt
          locale={locale}
          onKeep={() => setDiscardOpen(false)}
          onDiscard={() => {
            setDiscardOpen(false);
            resetEditor();
            setEditing(false);
          }}
        />
      )}
      {action && (
        <TeamActionDialog
          action={action}
          onClose={closeAction}
          onDenied={scope.deny}
          onPendingChange={(pending) => setPendingAction(pending ? action : null)}
          onUnconfirmed={() =>
            setRequiredRead({
              config: currentRead.nextReadAttempt(),
              history: historyRead.nextReadAttempt(),
              publishedId: published?.id,
            })
          }
          confirmationDisabled={!ready || needsReset}
          summary={
            <Button
              type="button"
              variant="outline"
              onClick={refresh}
              disabled={commandPending || loading || historyRead.loading}
            >
              {text('refresh')}
            </Button>
          }
          onSuccess={async (result) => {
            if (
              generation.current !== completionGeneration ||
              scope.live.current !== completionScope ||
              actionRef.current !== action ||
              !work.current.ready
            )
              return;
            const dto = parseConfigDto(result);
            const submitted = action.body as {
              expectedVersion: number;
              draftId?: string;
              config?: BrandConfig;
              logoUploadKey?: string;
              logoDarkUploadKey?: string;
              faviconUploadKey?: string;
            };
            if (action.method === 'PUT') {
              if (
                dto.status !== 'draft' ||
                dto.version !== submitted.expectedVersion + 1 ||
                history.some((row) => row.id === dto.id) ||
                !submitted.config
              )
                throw new Error('Unconfirmed branding draft');
              for (const key of Object.keys(submitted.config) as Array<keyof BrandConfig>) {
                if (
                  (key === 'logoUrl' && submitted.logoUploadKey) ||
                  (key === 'logoDarkUrl' && submitted.logoDarkUploadKey) ||
                  (key === 'faviconUrl' && submitted.faviconUploadKey)
                ) {
                  if (!dto.config[key]?.startsWith('/api/public/branding/assets/'))
                    throw new Error('Unconfirmed branding asset');
                  continue;
                }
                if (dto.config[key] !== submitted.config[key])
                  throw new Error('Unconfirmed branding settings');
              }
            } else if (
              JSON.stringify(dto.config) !==
                JSON.stringify(parseBrandConfig(activeConfig?.config)) ||
              dto.status !== 'active' ||
              dto.id !== submitted.draftId ||
              dto.version !== submitted.expectedVersion
            ) {
              throw new Error('Unconfirmed branding activation');
            }
            if (dto.status === 'active')
              window.dispatchEvent(new Event('barghsa:branding-activated'));
            setLogoFile(null);
            setLogoUploadKey(null);
            setLogoDarkFile(null);
            setLogoDarkUploadKey(null);
            setFaviconFile(null);
            setFaviconUploadKey(null);
            setUploadIssues({});
            accepted.current = dto;
            currentRead.accept(dto);
            historyRead.accept(acceptBrandRevision(history, dto));
            setNeedsReset(false);
            setConfig(dto.config);
            setMessage({ type: 'success', text: text('saved') });
            draftDirty.current = false;
            closeAction();
            setEditing(false);
          }}
        />
      )}
      <PageHeader
        title={text(editing ? 'editTitle' : 'title')}
        description={text('description')}
        actions={
          <>
            {!editing && !scope.denied && activeConfig && historyRead.data && (
              <Button
                type="button"
                disabled={!ready || !!action || uploading}
                onClick={() => setEditing(true)}
              >
                {word('edit')}
              </Button>
            )}
            <ListRefreshButton
              label={text('refresh')}
              refreshing={loading || historyRead.loading}
              onClick={refresh}
              disabled={action !== null || uploading}
            />
          </>
        }
      />
      {requiredRead && !action && <p role="alert">{confirmationText('unconfirmed', locale)}</p>}
      {(draftInfo || (editing && activeConfig?.status === 'active')) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          {editing && activeConfig?.status === 'active' && (
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium">
              {text('activeVersion').replace('{version}', versionText(activeConfig.version))}
            </span>
          )}
          {draftInfo && (
            <span className="rounded-md bg-muted px-2.5 py-1 font-medium">
              {text('draftVersion').replace('{version}', versionText(draftInfo.version))}
            </span>
          )}
          {draftInfo && timezone.status === 'ready' && (
            <time
              data-testid="branding-draft-saved-at"
              dateTime={draftInfo.updatedAt}
              className="text-muted-foreground"
            >
              {text('savedAt').replace(
                '{date}',
                formatInTimezone(draftInfo.updatedAt, timezone.timezone, locale)
              )}
            </time>
          )}
          {!editing && draftInfo && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              onClick={handleActivate}
              disabled={!ready || needsReset || uploading || !!action || isDirty}
            >
              {text('activate')}
            </Button>
          )}
        </div>
      )}

      {loadError && (
        <div role="alert">
          {text('loadFailed')}{' '}
          <Button
            type="button"
            variant="outline"
            disabled={commandPending || uploading}
            onClick={currentRead.retry}
          >
            {t('admin.jobs.reload', locale)}
          </Button>
        </div>
      )}
      {preparingEditor ? (
        <div className={`${recordEditorSurface} w-full max-w-2xl p-4 sm:p-6`}>
          <LoadingSkeleton label={text('loading')} variant="form" />
        </div>
      ) : (
        (loading || historyRead.loading) && <LoadingStatus>{text('loading')}</LoadingStatus>
      )}
      {timezone.status === 'error' && (
        <div role="alert">
          {text('timezoneFailed')}{' '}
          <Button type="button" onClick={timezone.retry}>
            {text('retryTimezone')}
          </Button>
        </div>
      )}
      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3 rounded-lg text-sm ${
            message.type === 'success'
              ? 'bg-muted text-foreground border border-border'
              : 'bg-destructive/10 text-destructive border border-destructive'
          }`}
        >
          {message.text}
        </div>
      )}

      {scope.denied && <p role="alert">{word('denied')}</p>}
      {!scope.denied && (historyRead.error || historyMismatch) && (
        <div role="alert">
          {word('historyError')}{' '}
          <Button
            type="button"
            variant="outline"
            disabled={commandPending || uploading}
            onClick={historyMismatch ? refresh : historyRead.retry}
          >
            {word('retryHistory')}
          </Button>
        </div>
      )}
      {!scope.denied && activeConfig && historyRead.data && !editing && (
        <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="min-w-0 space-y-4">
            <VersionedSettingsCard
              title={text('publishedBrand')}
              active={published}
              versions={history}
              formatDate={(iso) =>
                timezone.status === 'ready'
                  ? formatInTimezone(iso, timezone.timezone, locale)
                  : word('none')
              }
              renderConfig={(row) => (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3">
                  <span
                    className="size-7 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: row.config.primaryColor }}
                    aria-hidden="true"
                  />
                  <p className="min-w-0 break-words text-base font-semibold" dir="auto">
                    {locale === 'fa' ? row.config.appTitleFa : row.config.appTitle}
                  </p>
                </div>
              )}
              disabled={!ready || needsReset || uploading || !!action}
              onRollback={(source) =>
                prepare({
                  title: word('rollback'),
                  description: word('rollbackConfirm').replace(
                    '{version}',
                    versionText(source.version)
                  ),
                  path: '/api/admin/branding/config',
                  method: 'PUT',
                  body: {
                    config: brandConfigCommand(source.config),
                    expectedVersion: activeConfig.version,
                  },
                  conflictMessage: text('changed'),
                })
              }
            />
            {savedImages.length > 0 && (
              <section
                aria-labelledby="branding-saved-assets"
                className="rounded-xl border bg-card p-4"
              >
                <h2 id="branding-saved-assets" className="text-base font-semibold">
                  {text('brandImages')}
                </h2>
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {savedImages.map(([label, alt, url]) => (
                    <li key={label} className="min-w-0 space-y-1.5">
                      <div
                        className={`grid h-12 place-items-center rounded-md border p-1.5 ${label === 'darkLogo' ? 'bg-slate-900' : 'bg-white'}`}
                      >
                        <img
                          className="max-h-full max-w-full object-contain"
                          alt={text(alt)}
                          src={staffBrandImage(url) ?? undefined}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">{text(label)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          {renderPreview('branding-overview-preview')}
        </div>
      )}
      {needsReset && (
        <div role="alert">
          {word('resetRequired')}{' '}
          <Button
            type="button"
            variant="outline"
            disabled={!ready || uploading}
            onClick={resetEditor}
          >
            {word('resetDraft')}
          </Button>
        </div>
      )}
      {editing && !scope.denied && activeConfig && draftConfig && (
        <div
          className={`grid min-w-0 items-start gap-6 ${historyRead.data ? 'xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]' : ''}`}
        >
          <form
            aria-label={text('title')}
            className="min-w-0 space-y-2"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              handleSave();
            }}
          >
            <div className="sticky top-0 z-10 overflow-hidden rounded-lg border bg-card">
              <RecordEditorActions
                className="gap-1 px-2 py-2 sm:gap-2 sm:px-6 sm:py-3"
                secondary={
                  <div className="flex flex-wrap items-center gap-1">
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger
                        render={<Button variant="ghost" size="sm" className="min-h-11 px-2" />}
                      >
                        {text('sections')}
                        <ChevronDown aria-hidden="true" className="size-3.5 opacity-70" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        aria-label={text('sections')}
                        className="w-max max-w-[calc(100vw-2rem)]"
                        finalFocus={() => {
                          const destination = sectionDestination.current;
                          sectionDestination.current = null;
                          if (!destination) return true;
                          destination.scrollIntoView({ block: 'start', inline: 'nearest' });
                          return destination;
                        }}
                      >
                        {brandingSections.map((section) => (
                          <DropdownMenuItem
                            key={section}
                            className="min-h-9 px-2.5 pointer-coarse:min-h-11"
                            onClick={() => {
                              sectionDestination.current = document.getElementById(
                                `branding-section-${section}`
                              );
                            }}
                          >
                            {text(section)}
                          </DropdownMenuItem>
                        ))}
                        {historyRead.data && (
                          <>
                            <DropdownMenuSeparator className="hidden xl:block" />
                            <DropdownMenuItem
                              className="hidden min-h-9 px-2.5 pointer-coarse:min-h-11 xl:flex"
                              onClick={() => {
                                sectionDestination.current =
                                  document.getElementById('branding-preview');
                              }}
                            >
                              {text('preview')}
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {historyRead.data && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-11 px-2 text-primary xl:hidden"
                        aria-haspopup="dialog"
                        onClick={(event) => {
                          previewTrigger.current = event.currentTarget;
                          setPreviewOpen(true);
                        }}
                      >
                        <Eye aria-hidden="true" className="hidden size-4 sm:block" />
                        {text('preview')}
                      </Button>
                    )}
                  </div>
                }
              >
                <Button
                  type="button"
                  variant="ghost"
                  className="min-h-11 px-2 sm:px-3"
                  aria-label={word('cancelEdit')}
                  disabled={!ready || !!action || uploading}
                  onClick={() => {
                    if (!onEditingChange && draftDirty.current) setDiscardOpen(true);
                    else setEditing(false);
                  }}
                >
                  <span className="sm:hidden">{text('cancel')}</span>
                  <span className="hidden sm:inline">{word('cancelEdit')}</span>
                </Button>
                <Button
                  type="submit"
                  className="min-h-11 px-2 sm:px-3"
                  disabled={
                    !ready || needsReset || uploading || !!action || !isDirty || !validConfig
                  }
                >
                  {text('save')}
                </Button>
              </RecordEditorActions>
            </div>
            <div className={recordEditorSurface}>
              <fieldset
                disabled={!!action || uploading}
                className="m-0 flex min-w-0 flex-col divide-y border-0 p-0"
              >
                <legend className="sr-only">{text('title')}</legend>
                {/* ── App Identity ──────────────────────────────────────────────── */}
                <section className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2 id="branding-section-identity" tabIndex={-1} className={sectionHeading}>
                    {text('identity')}
                  </h2>
                  <div className={recordEditorGrid}>
                    {(locale === 'fa' ? [brandNames[1], brandNames[0]] : brandNames).map(
                      ({ key, id, language, direction }) => {
                        const invalid = !isBrandName(config[key], language);
                        return (
                          <div key={key} className={recordEditorField}>
                            <label
                              htmlFor={id}
                              className="block text-sm font-medium text-foreground"
                            >
                              {text(key)}
                            </label>
                            <Input
                              id={id}
                              dir={direction}
                              lang={language}
                              type="text"
                              required
                              maxLength={100}
                              aria-invalid={invalid || undefined}
                              aria-describedby={invalid ? `${id}-error` : undefined}
                              value={config[key]}
                              onChange={(event) => updateConfig(key, event.target.value)}
                            />
                            {invalid && (
                              <p id={`${id}-error`} className="text-xs text-destructive">
                                {text('invalidBrandName')}
                              </p>
                            )}
                          </div>
                        );
                      }
                    )}
                  </div>
                  <div className={recordEditorField}>
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <label htmlFor="adminbrandingconfig-field-3" className="text-sm font-medium">
                        {text('slogan')}
                      </label>
                      {historyRead.data && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="min-h-11 px-2 text-primary"
                          onClick={(event) => {
                            setPreviewSurface('signin');
                            if (window.matchMedia('(min-width: 80rem)').matches) {
                              document.getElementById('branding-preview')?.focus();
                            } else {
                              previewTrigger.current = event.currentTarget;
                              setPreviewOpen(true);
                            }
                          }}
                        >
                          <Eye aria-hidden="true" />
                          {text('previewSlogan')}
                        </Button>
                      )}
                    </div>
                    <Input
                      id="adminbrandingconfig-field-3"
                      dir="auto"
                      type="text"
                      aria-invalid={sloganTooLong || undefined}
                      aria-describedby="branding-slogan-help"
                      value={config.slogan}
                      onChange={(e) => updateConfig('slogan', e.target.value)}
                    />
                    <RecordNoteHelp
                      id="branding-slogan-help"
                      length={config.slogan.length}
                      maxLength={brandSloganLimit}
                      locale={locale}
                      invalid={sloganTooLong}
                    >
                      {text(sloganTooLong ? 'sloganTooLong' : 'sloganHint')}
                    </RecordNoteHelp>
                  </div>
                </section>

                <section className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2
                    id="branding-section-supportContacts"
                    tabIndex={-1}
                    className={sectionHeading}
                  >
                    {text('supportContacts')}
                  </h2>
                  <div className={recordEditorGrid}>
                    {contactFields.map(({ key, valid, error }) => {
                      const email = key === 'supportEmail';
                      const invalid = !valid(config[key]);
                      return (
                        <div key={key} className={recordEditorField}>
                          <label htmlFor={key} className="block text-sm font-medium mb-1">
                            {text(key)}
                          </label>
                          <Input
                            id={key}
                            type={email ? 'email' : 'tel'}
                            required
                            maxLength={email ? 254 : 25}
                            aria-invalid={invalid || undefined}
                            aria-describedby={invalid ? `${key}-error` : undefined}
                            dir="ltr"
                            value={config[key]}
                            onChange={(e) => updateConfig(key, e.target.value)}
                          />
                          {invalid && (
                            <p id={`${key}-error`} className="text-xs text-destructive">
                              {text(error)}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* ── Colors ────────────────────────────────────────────────────── */}
                <section className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2 id="branding-section-colors" tabIndex={-1} className={sectionHeading}>
                    {text('colors')}
                  </h2>
                  <p id="branding-color-format" className="text-xs text-muted-foreground">
                    {text('colorFormat')}
                  </p>
                  <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                    {palettes.map(({ title, fields }) => (
                      <div
                        key={title}
                        className="min-w-0 space-y-4 rounded-lg border bg-muted/25 p-3"
                      >
                        <h3 className="text-sm font-semibold">{text(title)}</h3>
                        {fields.map(([label, field, fallback]) => (
                          <ColorInput
                            key={field}
                            label={text(label)}
                            value={config[field] ?? (fallback ? config[fallback] : '')}
                            savedColor={
                              savedAppearance[field] ??
                              (fallback ? savedAppearance[fallback] : DEFAULT_CONFIG.primaryColor)
                            }
                            background={
                              field === 'backgroundColor'
                                ? 'light'
                                : field === 'darkBackgroundColor'
                                  ? 'dark'
                                  : undefined
                            }
                            onChange={(value) => updateConfig(field, value)}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                  {validConfig &&
                    (['light', 'dark'] as const).some(
                      (mode) =>
                        getBrandTextColor(brandColor(config, 'primary', mode), [
                          mode === 'dark' ? config.darkBackgroundColor : config.backgroundColor,
                          ...BRAND_SURFACES[mode],
                        ]) === 'var(--foreground)'
                    ) && (
                      <p role="status" className="text-sm text-muted-foreground">
                        {text('contrastAdjusted')}
                      </p>
                    )}
                  <p className="text-xs text-muted-foreground">{text('backgroundHint')}</p>
                </section>

                <section className="@container min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2 id="branding-section-shapeAndType" tabIndex={-1} className={sectionHeading}>
                    {text('shapeAndType')}
                  </h2>
                  <div className="grid min-w-0 gap-3 @min-[29rem]:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
                    <div className={recordEditorField}>
                      <label htmlFor="branding-font-family">{text('fontFamily')}</label>
                      <NativeSelect
                        id="branding-font-family"
                        value={config.fontFamily}
                        onChange={(event) => updateConfig('fontFamily', event.target.value)}
                        className="w-full"
                      >
                        <option value="vazirmatn">Vazirmatn</option>
                        <option value="tahoma">Tahoma</option>
                      </NativeSelect>
                    </div>
                    <div className={recordEditorField}>
                      <label htmlFor="branding-border-radius">{text('borderRadius')}</label>
                      <NativeSelect
                        id="branding-border-radius"
                        aria-describedby="branding-border-radius-help"
                        value={config.borderRadiusRem}
                        onChange={(event) =>
                          updateConfig('borderRadiusRem', Number(event.target.value))
                        }
                        className="w-full"
                      >
                        {[
                          ...new Set([
                            ...cornerPresets,
                            savedAppearance.borderRadiusRem,
                            config.borderRadiusRem,
                          ]),
                        ].map((value) => {
                          const size = numbers.number(value, { maximumFractionDigits: 6 });
                          const label =
                            value === 0
                              ? text('cornerSquare')
                              : !cornerPresets.includes(value)
                                ? text('cornerCustom')
                                : text('cornerSize');
                          return (
                            <NativeSelectOption key={value} value={value}>
                              {label.replace('{value}', size)}
                            </NativeSelectOption>
                          );
                        })}
                      </NativeSelect>
                      <p id="branding-border-radius-help" className="text-xs text-muted-foreground">
                        {text('cornerHelp')}
                      </p>
                    </div>
                    <div className={recordEditorField}>
                      <label htmlFor="branding-spacing-scale">{text('spacingScale')}</label>
                      <NativeSelect
                        id="branding-spacing-scale"
                        aria-describedby="branding-spacing-scale-help"
                        value={config.spacingScale}
                        onChange={(event) =>
                          updateConfig('spacingScale', Number(event.target.value))
                        }
                        className="w-full"
                      >
                        {[
                          ...new Set([
                            ...spacingPresets.keys(),
                            savedAppearance.spacingScale,
                            config.spacingScale,
                          ]),
                        ].map((value) => (
                          <NativeSelectOption key={value} value={value}>
                            {text(spacingPresets.get(value) ?? 'spacingCustom').replace(
                              '{value}',
                              numbers.percent(value, { maximumFractionDigits: 4 })
                            )}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                      <p id="branding-spacing-scale-help" className="text-xs text-muted-foreground">
                        {text('spacingHelp')}
                      </p>
                    </div>
                  </div>
                  {!validConfig && !invalidIdentity && (
                    <p role="alert" className="text-sm text-destructive">
                      {text('invalidTheme')}
                    </p>
                  )}
                </section>

                {/* ── Logo ──────────────────────────────────────────────────────── */}
                <section id="branding-assets" className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2 id="branding-section-logo" tabIndex={-1} className={sectionHeading}>
                    {text('brandImages')}
                  </h2>

                  <BrandImagePicker
                    id="adminbrandingconfig-field-4"
                    target="logo"
                    title={text('lightLogo')}
                    label={text('upload')}
                    hint={text('logoHint')}
                    preview={displayedLogo}
                    previewLabel={text('logoPreview')}
                    fileName={logoFile?.name}
                    busy={uploadTarget === 'logo'}
                    issue={uploadIssues.logo}
                    disabled={imageControlsDisabled}
                    removeLabel={text('remove')}
                    onUpload={(files) => void handleImageUpload(files, 'logo')}
                    onRemove={() => {
                      setImageIssue('logo');
                      setLogoFile(null);
                      setLogoUploadKey(null);
                      updateConfig('logoUrl', null);
                    }}
                  />
                  <BrandImagePicker
                    id="branding-dark-logo-upload"
                    title={text('darkLogo')}
                    target="logoDark"
                    label={text('uploadDarkLogo')}
                    hint={`${text('logoHint')} ${text('darkLogoHint')}`}
                    preview={displayedLogoDark}
                    previewLabel={text('darkLogoPreview')}
                    fileName={logoDarkFile?.name}
                    busy={uploadTarget === 'logoDark'}
                    issue={uploadIssues.logoDark}
                    disabled={imageControlsDisabled}
                    removeLabel={text('remove')}
                    onUpload={(files) => void handleImageUpload(files, 'logoDark')}
                    onRemove={() => {
                      setImageIssue('logoDark');
                      setLogoDarkFile(null);
                      setLogoDarkUploadKey(null);
                      updateConfig('logoDarkUrl', null);
                    }}
                  />
                  <BrandImagePicker
                    id="branding-favicon-upload"
                    target="favicon"
                    title={text('browserIcon')}
                    label={text('uploadFavicon')}
                    hint={text('logoHint')}
                    preview={displayedFavicon}
                    previewLabel={text('faviconPreview')}
                    fileName={faviconFile?.name}
                    busy={uploadTarget === 'favicon'}
                    issue={uploadIssues.favicon}
                    disabled={imageControlsDisabled}
                    removeLabel={text('remove')}
                    onUpload={(files) => void handleImageUpload(files, 'favicon')}
                    onRemove={() => {
                      setImageIssue('favicon');
                      setFaviconFile(null);
                      setFaviconUploadKey(null);
                      updateConfig('faviconUrl', null);
                    }}
                  >
                    <label
                      htmlFor="adminbrandingconfig-field-5"
                      className="block text-sm font-medium text-foreground mb-1"
                    >
                      {text('favicon')}
                    </label>
                    <Input
                      id="adminbrandingconfig-field-5"
                      type="text"
                      dir="ltr"
                      inputMode="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      aria-describedby="branding-favicon-url-hint"
                      disabled={imageControlsDisabled}
                      value={
                        faviconFile || config.faviconUrl?.startsWith(publicBrandAssetPrefix)
                          ? ''
                          : (config.faviconUrl ?? '')
                      }
                      onChange={(e) => {
                        setImageIssue('favicon');
                        setFaviconFile(null);
                        setFaviconUploadKey(null);
                        updateConfig('faviconUrl', e.target.value || null);
                      }}
                    />
                    <p
                      id="branding-favicon-url-hint"
                      className="text-xs text-muted-foreground [overflow-wrap:anywhere]"
                    >
                      {text('faviconUrlHint')}
                    </p>
                  </BrandImagePicker>
                </section>

                {/* ── Dark Mode ─────────────────────────────────────────────────── */}
                <section className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h2
                        id="branding-section-themePolicy"
                        tabIndex={-1}
                        className={sectionHeading}
                      >
                        {text('themePolicy')}
                      </h2>
                      <p id="branding-theme-policy-hint" className="text-sm text-muted-foreground">
                        {text('themePolicyHint')}
                      </p>
                    </div>
                    <NativeSelect
                      aria-label={text('themePolicy')}
                      aria-describedby="branding-theme-policy-hint"
                      value={config.themeMode ?? (config.darkMode ? 'dark' : 'light')}
                      onChange={(event) => updateConfig('themeMode', event.target.value)}
                    >
                      <NativeSelectOption value="light">{text('themeLight')}</NativeSelectOption>
                      <NativeSelectOption value="dark">{text('themeDark')}</NativeSelectOption>
                      <NativeSelectOption value="system">{text('themeSystem')}</NativeSelectOption>
                    </NativeSelect>
                  </div>
                  {config.themeMode === 'system' && (
                    <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                      <label htmlFor="branding-theme-default" className="text-sm font-medium">
                        {text('themeDefault')}
                      </label>
                      <NativeSelect
                        id="branding-theme-default"
                        value={config.themeDefault ?? 'system'}
                        onChange={(event) => updateConfig('themeDefault', event.target.value)}
                      >
                        <NativeSelectOption value="system">
                          {text('themeDevice')}
                        </NativeSelectOption>
                        <NativeSelectOption value="light">
                          {shellText('themeLight', locale)}
                        </NativeSelectOption>
                        <NativeSelectOption value="dark">
                          {shellText('themeDark', locale)}
                        </NativeSelectOption>
                      </NativeSelect>
                    </div>
                  )}
                </section>

                <section className="min-w-0 space-y-3 px-4 py-4 sm:px-6">
                  <h2 id="branding-section-numberStyle" tabIndex={-1} className={sectionHeading}>
                    <label htmlFor="branding-number-style">{text('numberStyle')}</label>
                  </h2>
                  <p id="branding-number-style-help" className="text-sm text-muted-foreground">
                    {text('numberStyleHint')}
                  </p>
                  <NativeSelect
                    id="branding-number-style"
                    aria-describedby="branding-number-style-help"
                    value={config.numberStyle}
                    onChange={(event) => updateConfig('numberStyle', event.target.value)}
                    className="max-w-full"
                  >
                    <option value="locale">{text('numberLocale')}</option>
                    <option value="persian">{text('numberPersian')}</option>
                    <option value="western">{text('numberWestern')}</option>
                  </NativeSelect>
                  <p>
                    <output aria-label={text('numberPreview')}>
                      {formatCurrencyIrr('123456789', locale, { numberStyle: config.numberStyle })}
                    </output>
                  </p>
                </section>
              </fieldset>
            </div>
          </form>
          {historyRead.data && (
            <>
              <div
                id="branding-preview"
                tabIndex={-1}
                className="min-w-0 scroll-mt-20 xl:top-20 xl:[@media(min-height:800px)]:sticky xl:[@media(min-height:800px)]:max-h-[calc(100dvh-6rem)] xl:[@media(min-height:800px)]:overflow-y-auto"
              >
                {renderPreview('branding-preview')}
              </div>
              <Dialog open={editing && previewOpen} onOpenChange={setPreviewOpen}>
                <DialogContent
                  size="fullscreen"
                  showCloseButton={false}
                  initialFocus={previewTitle}
                  finalFocus={previewTrigger}
                  className="gap-0 p-0"
                >
                  <DialogHeader className="sticky top-0 z-10 flex-row flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-popover px-4 py-2">
                    <DialogTitle ref={previewTitle} tabIndex={-1} className="font-semibold">
                      {text('preview')}
                    </DialogTitle>
                    <DialogClose
                      render={
                        <Button type="button" variant="ghost" className="min-h-11 text-primary" />
                      }
                    >
                      {text('backToEditor')}
                    </DialogClose>
                  </DialogHeader>
                  <div className="mx-auto w-full max-w-lg px-3 py-3">
                    {renderPreview('branding-dialog-preview', true)}
                  </div>
                </DialogContent>
              </Dialog>
            </>
          )}
        </div>
      )}
      {!scope.denied && activeConfig && (
        <AuditLogViewer
          scope="branding"
          refreshKey={brandingBasis(activeConfig)}
          onDenied={scope.deny}
        />
      )}
    </div>
  );
}

function BrandingPreview({
  config,
  locale,
  mode,
  surface,
  logo,
  logoDark,
}: {
  config: BrandConfig;
  locale: 'fa' | 'en';
  mode: 'auto' | 'light' | 'dark';
  surface: 'workspace' | 'signin';
  logo?: string | null;
  logoDark?: string | null;
}) {
  const safe = parseBrandConfig(config) ?? DEFAULT_CONFIG;
  const { systemTheme } = useBrandConfig();
  const theme =
    mode === 'auto'
      ? resolveTheme(
          safe.themeMode ?? (safe.darkMode ? 'dark' : 'light'),
          'system',
          systemTheme === 'dark',
          safe.themeDefault
        )
      : mode;
  const previewDark = theme === 'dark';
  const background = previewDark ? safe.darkBackgroundColor : safe.backgroundColor;
  const cardBackground = BRAND_SURFACES[theme][0];
  const mainColor = brandColor(safe, 'primary', theme);
  const accent = {
    backgroundColor: mainColor,
    color: getContrastForeground(mainColor),
    borderRadius: `${safe.borderRadiusRem / 2}rem`,
  };
  const image =
    (previewDark
      ? (logoDark ??
        safe.logoDarkUrl?.replace('/api/public/branding/assets/', '/api/admin/branding/assets/'))
      : null) ??
    logo ??
    safe.logoUrl?.replace('/api/public/branding/assets/', '/api/admin/branding/assets/');
  const identity = (
    <div className="flex min-w-0 items-center gap-2">
      {image && <img src={image} alt="" className="max-h-8 max-w-16 shrink-0 object-contain" />}
      <p className="min-w-0 font-semibold [overflow-wrap:anywhere]">
        {locale === 'fa' ? safe.appTitleFa : safe.appTitle}
      </p>
    </div>
  );
  const intro = authIntroMessages[locale];
  return (
    <div
      lang={locale}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
      className="min-w-0 overflow-hidden rounded-lg border text-sm leading-snug"
      style={{
        backgroundColor: background,
        color: getContrastForeground(background),
        borderColor: mainColor,
        borderRadius: `${safe.borderRadiusRem}rem`,
        fontFamily: safe.fontFamily === 'tahoma' ? 'Tahoma, sans-serif' : 'Vazirmatn, sans-serif',
      }}
    >
      {surface === 'signin' ? (
        <div className="space-y-3" style={{ padding: `${safe.spacingScale}rem` }}>
          {identity}
          <div
            className="space-y-2 border border-black/10 p-3"
            style={{
              backgroundColor: cardBackground,
              color: getContrastForeground(cardBackground),
              borderRadius: `${safe.borderRadiusRem * 0.75}rem`,
            }}
          >
            <h4 className="font-semibold">{authText('auth.login.title', locale)}</h4>
            <div className="grid gap-2 text-xs">
              <div className="space-y-1">
                <p>{authText('auth.register.emailLabel', locale)}</p>
                <p className="rounded border border-current/25 px-2 py-1">
                  <bdi>sample@example.test</bdi>
                </p>
              </div>
              <div className="space-y-1">
                <p>{authText('auth.register.passwordLabel', locale)}</p>
                <p className="rounded border border-current/25 px-2 py-1" aria-hidden="true">
                  ••••••••
                </p>
              </div>
            </div>
            <p className="px-2 py-1.5 text-center text-xs font-semibold" style={accent}>
              {authText('auth.login.submit', locale)}
            </p>
          </div>
          <div className="space-y-1 border-t border-current/15 pt-2.5">
            <p dir="auto" className="wrap-anywhere text-xs">
              {safe.slogan || intro.eyebrow}
            </p>
            <p className="font-semibold">
              {intro.title} {intro.titleAccent}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b border-current/15 p-3"
            style={{
              backgroundColor: cardBackground,
              color: getContrastForeground(cardBackground),
            }}
          >
            {identity}
            <div aria-hidden="true" className="flex shrink-0 items-center gap-2">
              <span className="relative">
                <Bell className="size-4" />
                <span
                  className="absolute -end-0.5 -top-0.5 size-1.5 rounded-full"
                  style={{ backgroundColor: brandColor(safe, 'accent', theme) }}
                />
              </span>
              <span
                className="rounded-full p-1"
                style={{
                  backgroundColor: brandColor(safe, 'secondary', theme),
                  color: getContrastForeground(brandColor(safe, 'secondary', theme)),
                }}
              >
                <CircleUserRound className="size-4" />
              </span>
            </div>
          </div>
          <div className="space-y-2" style={{ padding: `${safe.spacingScale}rem` }}>
            <h4 className="text-base font-semibold">{shellText('home', locale)}</h4>
            <p className="inline-block px-2 py-1.5 text-xs font-semibold" style={accent}>
              {dashboardText('home.start', locale)}
            </p>
            <p className="text-xs">
              <output aria-label={brandingText('numberPreview', locale)}>
                {formatCurrencyIrr('123456789', locale, { numberStyle: safe.numberStyle })}
              </output>
            </p>
          </div>
        </>
      )}
    </div>
  );
}
