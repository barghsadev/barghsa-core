export type TemplateCategory = 'general' | 'contract' | 'invoice';
export type TemplateMetadata = { title: string; description: string; category: TemplateCategory };
export type TemplateFile = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  placeholders: Array<{ name: string; context: string }>;
};
export type TemplateVersion = {
  id: string;
  versionNumber: number;
  changeSummary: string;
  placeholders: string[];
  missingRequired: string[];
  conflicts: Array<{ name: string; files: Array<{ fileName: string; context: string }> }>;
  createdAt: string;
  files: TemplateFile[];
};
export type DocumentTemplate = TemplateMetadata & {
  id: string;
  versionCount: number;
  updatedAt: string;
  versions?: TemplateVersion[];
};
export type TemplateVersionDraft = {
  retainedFileIds: string[];
  files: File[];
  changeSummary: string;
};
export const documentTemplateDescriptionMaxLength = 2000;
export const documentTemplateSummaryMaxLength = 500;
export const emptyTemplateMetadata = (
  category: TemplateCategory = 'general'
): TemplateMetadata => ({
  title: '',
  description: '',
  category,
});
export const emptyTemplateVersion = (): TemplateVersionDraft => ({
  retainedFileIds: [],
  files: [],
  changeSummary: '',
});
export function metadataErrors(value: TemplateMetadata): (keyof TemplateMetadata)[] {
  const invalid: (keyof TemplateMetadata)[] = [];
  if (!value.title.trim() || value.title.trim().length > 200) invalid.push('title');
  if (value.description.trim().length > documentTemplateDescriptionMaxLength)
    invalid.push('description');
  if (!['general', 'contract', 'invoice'].includes(value.category)) invalid.push('category');
  return invalid;
}

export function inspectTemplateVersionFiles(
  { retainedFileIds, files }: Pick<TemplateVersionDraft, 'retainedFileIds' | 'files'>,
  latest: TemplateFile[]
) {
  const retained = latest.filter((file) => retainedFileIds.includes(file.id));
  const normalize = (name: string) => name.toLocaleLowerCase('en');
  const names = [...retained.map((file) => file.originalName), ...files.map((file) => file.name)];
  const counts = new Map<string, number>();
  for (const originalName of names) {
    const name = normalize(originalName);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const fileIssues = files.map((file) => {
    if (!/\.(pdf|docx)$/i.test(file.name)) return 'selectedFileTypeError';
    if (file.size === 0 || file.size > 10 * 1024 * 1024) return 'selectedFileSizeError';
    if ((counts.get(normalize(file.name)) ?? 0) > 1) return 'selectedFileDuplicateError';
    return null;
  });
  return {
    retainedCount: retained.length,
    fileIssues,
    filesValid:
      names.length > 0 &&
      names.length <= 5 &&
      counts.size === names.length &&
      fileIssues.every((issue) => issue === null) &&
      files.reduce((sum, file) => sum + file.size, 0) <= 30 * 1024 * 1024,
  };
}

export function versionErrors(
  value: TemplateVersionDraft,
  latest: TemplateFile[]
): (keyof TemplateVersionDraft)[] {
  const invalid: (keyof TemplateVersionDraft)[] = [];
  if (value.changeSummary.trim().length > documentTemplateSummaryMaxLength)
    invalid.push('changeSummary');
  const selection = inspectTemplateVersionFiles(value, latest);
  if (selection.retainedCount !== value.retainedFileIds.length) invalid.push('retainedFileIds');
  if (!selection.filesValid) invalid.push('files');
  return invalid;
}
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export function templateReceipt(value: unknown): value is DocumentTemplate {
  if (!value || typeof value !== 'object') return false;
  const row = value as DocumentTemplate;
  return (
    uuid(row.id) &&
    typeof row.title === 'string' &&
    typeof row.description === 'string' &&
    ['general', 'contract', 'invoice'].includes(row.category) &&
    Number.isSafeInteger(row.versionCount) &&
    row.versionCount >= 0 &&
    typeof row.updatedAt === 'string' &&
    Number.isFinite(Date.parse(row.updatedAt))
  );
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

function validTemplateFile(value: unknown): value is TemplateFile {
  if (!value || typeof value !== 'object') return false;
  const file = value as TemplateFile;
  return (
    uuid(file.id) &&
    typeof file.originalName === 'string' &&
    typeof file.mimeType === 'string' &&
    Number.isSafeInteger(file.sizeBytes) &&
    file.sizeBytes >= 0 &&
    typeof file.checksum === 'string' &&
    Array.isArray(file.placeholders) &&
    file.placeholders.every(
      (item) => item && typeof item.name === 'string' && typeof item.context === 'string'
    )
  );
}

function validTemplateVersion(value: unknown): value is TemplateVersion {
  if (!value || typeof value !== 'object') return false;
  const version = value as TemplateVersion;
  return (
    uuid(version.id) &&
    Number.isSafeInteger(version.versionNumber) &&
    version.versionNumber > 0 &&
    typeof version.changeSummary === 'string' &&
    typeof version.createdAt === 'string' &&
    Number.isFinite(Date.parse(version.createdAt)) &&
    strings(version.placeholders) &&
    strings(version.missingRequired) &&
    Array.isArray(version.conflicts) &&
    version.conflicts.every(
      (conflict) =>
        conflict &&
        typeof conflict.name === 'string' &&
        Array.isArray(conflict.files) &&
        conflict.files.every(
          (file) => file && typeof file.fileName === 'string' && typeof file.context === 'string'
        )
    ) &&
    Array.isArray(version.files) &&
    version.files.every(validTemplateFile)
  );
}

export function templateDetailReceipt(
  value: unknown
): value is DocumentTemplate & { versions: TemplateVersion[] } {
  return (
    templateReceipt(value) &&
    Array.isArray(value.versions) &&
    value.versions.every(validTemplateVersion)
  );
}

export function metadataReceipt(
  value: unknown,
  draft: TemplateMetadata,
  id: string | null
): value is DocumentTemplate {
  return (
    templateReceipt(value) &&
    (!id || value.id === id) &&
    value.title === draft.title.trim() &&
    value.description === draft.description.trim() &&
    value.category === draft.category
  );
}
export function versionReceipt(
  value: unknown,
  draft: TemplateVersionDraft,
  base: DocumentTemplate
): value is DocumentTemplate {
  if (!templateReceipt(value) || value.id !== base.id || !Array.isArray(value.versions))
    return false;
  const version = value.versions[0];
  const previous = base.versions?.[0];
  if (
    !version ||
    !uuid(version.id) ||
    version.id === previous?.id ||
    version.versionNumber !== (previous?.versionNumber ?? 0) + 1 ||
    value.versionCount !== base.versionCount + 1 ||
    // Browsers serialize multipart text fields with CRLF line endings.
    version.changeSummary.replace(/\r\n/g, '\n') !== draft.changeSummary.trim() ||
    !Array.isArray(version.files) ||
    version.files.length !== draft.files.length + draft.retainedFileIds.length
  )
    return false;
  const expected = [
    ...(previous?.files ?? [])
      .filter((file) => draft.retainedFileIds.includes(file.id))
      .map((file) => ({ name: file.originalName, size: file.sizeBytes, checksum: file.checksum })),
    ...draft.files.map((file) => ({ name: file.name, size: file.size, checksum: undefined })),
  ];
  return expected.every((file) =>
    version.files.some(
      (saved) =>
        saved !== null &&
        typeof saved === 'object' &&
        uuid(saved.id) &&
        saved.originalName === file.name &&
        Number(saved.sizeBytes) === Number(file.size) &&
        /^[a-f0-9]{64}$/i.test(saved.checksum) &&
        (!file.checksum || file.checksum === saved.checksum)
    )
  );
}
