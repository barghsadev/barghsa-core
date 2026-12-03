import { QueryComponentProvider } from '../test/query-provider.js';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documentUploadPolicy } from '../test/document-list-fixtures.js';
import { DocumentsWorkspace } from './DocumentsWorkspace.js';
import { DocumentDetail } from './DocumentDetail.js';
import { DocumentUpload } from './DocumentUpload.js';
import { DocumentRetentionPolicies } from './DocumentRetentionPolicies.js';
import { DocumentLegalHolds } from './DocumentLegalHolds.js';
import { DocumentDestructionQueue } from './DocumentDestructionQueue.js';
import { refreshProfileContext } from '../lib/profile-context.js';
import type { BusinessDocument } from '../lib/documents.js';
import type { TeamAction } from './TeamActionDialog.js';
import { ErrorCodes } from '@barghsa/shared/errors';
import { documentText } from '@barghsa/i18n/documents';
import DocumentsPage from '../pages/DocumentsPage.js';
import AdminDocumentsPage from '../pages/AdminDocumentsPage.js';

const harness = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'fa',
  action: null as TeamAction | null,
  result: null as unknown,
  finish: null as ((result: unknown) => Promise<void | string>) | null,
}));
vi.mock('../hooks/useLocale.js', () => ({ useLocale: () => harness.locale }));
vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({
    notice: null,
    format: (value: string) => value,
  }),
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({
    number: (value: number) => String(value),
  }),
}));
vi.mock('./TeamActionDialog.js', () => ({
  TeamActionDialog: ({
    action,
    onSuccess,
    onClose,
    onDenied,
  }: {
    action?: TeamAction;
    onDenied?: () => void;
    onSuccess: (result: unknown) => Promise<void | string>;
    onClose: () => void;
  }) => {
    harness.action = action ?? null;
    harness.finish = onSuccess;
    return (
      <div role="dialog">
        <button onClick={() => void onSuccess(harness.result)}>Confirm action</button>
        <button onClick={onClose}>Close confirmation</button>
        {onDenied && <button onClick={onDenied}>Deny action</button>}
      </div>
    );
  },
}));
const PROFILE = '11111111-1111-4111-8111-111111111111';
const DOCUMENT = '22222222-2222-4222-8222-222222222222';
const row = (extra: Partial<BusinessDocument> = {}): BusinessDocument => ({
  id: DOCUMENT,
  profileId: PROFILE,
  businessRecordType: 'standalone',
  businessRecordId: null,
  contractVersionId: null,
  contractRole: null,
  category: 'document',
  state: 'Available',
  originalName: 'Proof.pdf',
  detectedMime: 'application/pdf',
  sizeBytes: 123,
  checksum: 'a'.repeat(64),
  uploadedBy: 'owner',
  uploadedByType: 'customer',
  supersedesDocumentId: null,
  rejectionReason: null,
  reviewComment: null,
  revision: 3,
  createdAt: '2026-09-21T00:00:00Z',
  updatedAt: '2026-09-21T00:00:00Z',
  ...extra,
});
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  harness.locale = 'en';
  harness.action = null;
  harness.result = null;
  harness.finish = null;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function render(node: ReactNode) {
  await act(async () => root.render(<QueryComponentProvider>{node}</QueryComponentProvider>));
}
function button(text: string) {
  const match = [...container.querySelectorAll('button')].find((item) => item.textContent === text);
  expect(match, text).toBeDefined();
  return match!;
}
async function click(text: string) {
  await act(async () => button(text).click());
}
async function value(selector: string, text: string) {
  const input = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    selector
  )!;
  const prototype =
    input instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })
    );
  });
}

it('shows the current policy and binds a legal approval note to the exact policy update', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response({
        canManage: true,
        policies: [
          {
            id: DOCUMENT,
            businessRecordType: 'contract',
            retentionYears: 10,
            legalHold: false,
            approvalNote: 'System default',
            effectiveDate: '2026-09-24T00:00:00Z',
          },
        ],
      })
    )
  );
  await render(<DocumentRetentionPolicies />);
  expect(container.textContent).toContain('Retention policies');
  await value('#retention-years', '12');
  await value('#retention-note', 'Approved by legal team');
  await act(async () =>
    container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
  );
  await click('Save new policy version');
  expect(harness.action).toMatchObject({
    path: '/api/admin/document-retention/policies/contract',
    body: { retentionYears: 12, legalHold: true, approvalNote: 'Approved by legal team' },
  });
});

it('shows a Persian legal hold and binds release to the selected hold', async () => {
  harness.locale = 'fa';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response({
        held: true,
        canManage: true,
        holds: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            documentId: DOCUMENT,
            profileId: null,
            reason: 'Preserve for inquiry',
            initiatedAt: '2026-09-24T00:00:00Z',
            expiresAt: null,
            releasedAt: null,
            active: true,
          },
        ],
      })
    )
  );
  await render(<DocumentLegalHolds document={row()} />);
  expect(container.textContent).toContain('توقف حذف قانونی');
  expect(container.querySelector('#hold-release-note')).toBeNull();
  await click('رفع توقف');
  await value('#hold-release-note', 'Inquiry is complete');
  await click('رفع توقف');
  await act(async () => vi.dynamicImportSettled());
  expect(harness.action).toMatchObject({
    path: '/api/admin/document-retention/holds/33333333-3333-4333-8333-333333333333/release',
    body: { note: 'Inquiry is complete' },
  });
  const receipt = {
    id: '33333333-3333-4333-8333-333333333333',
    documentId: DOCUMENT,
    profileId: null,
    reason: 'Preserve for inquiry',
    expiresAt: null,
    releasedAt: '2026-09-25T00:00:00Z',
    active: false,
  };
  await expect(harness.finish!({ ...receipt, documentId: PROFILE })).rejects.toThrow('mismatch');
  expect(container.querySelector<HTMLTextAreaElement>('#hold-release-note')?.value).toBe(
    'Inquiry is complete'
  );
  await act(async () => expect(await harness.finish!(receipt)).toBe('به‌روزرسانی ثبت شد'));
});

it('binds destruction approval to the selected manifest and legal note', async () => {
  const itemId = '44444444-4444-4444-8444-444444444444';
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response({
        canManage: true,
        counts: [{ status: 'pending_approval', count: 1 }],
        items: [
          {
            id: itemId,
            documentId: DOCUMENT,
            businessRecordType: 'standalone',
            retentionDeadline: '2026-09-24T00:00:00Z',
            status: 'pending_approval',
            attempts: 0,
            lastError: null,
          },
        ],
      })
    )
  );
  await render(<DocumentDestructionQueue />);
  await click('Approve destruction');
  await value('#destruction-note', 'Approved by legal after record closure');
  await act(async () =>
    container.querySelector<HTMLButtonElement>('form button[type=submit]')!.click()
  );
  expect(harness.action).toMatchObject({
    path: `/api/admin/document-retention/destruction/${itemId}/approve`,
    body: { note: 'Approved by legal after record closure' },
  });
  await expect(
    harness.finish!({
      id: itemId,
      document_id: DOCUMENT,
      status: 'destroyed',
    })
  ).rejects.toThrow('mismatch');
  await act(async () =>
    expect(
      await harness.finish!({
        id: itemId,
        document_id: DOCUMENT,
        status: 'approved',
      })
    ).toBe('Update recorded')
  );
});

it.each(['en', 'fa'] as const)(
  'loads the selected profile and renders documents in %s',
  async (locale) => {
    harness.locale = locale;
    const fetcher = vi.fn(async (url: string) =>
      url === '/api/profiles'
        ? response({ activeProfileId: PROFILE })
        : response({ documents: [row()], nextBefore: null })
    );
    vi.stubGlobal('fetch', fetcher);
    await render(<DocumentsWorkspace />);
    expect(container.textContent).toContain('Proof.pdf');
    expect(container.querySelector('[dir]')?.getAttribute('dir')).toBe(
      locale === 'fa' ? 'rtl' : 'ltr'
    );
    expect(fetcher.mock.calls.some(([url]) => url.includes(`profileId=${PROFILE}`))).toBe(true);
  }
);

it('offers profile selection when the account has no active profile', async () => {
  const fetcher = vi.fn(async () => response({ activeProfileId: null }));
  vi.stubGlobal('fetch', fetcher);
  await render(<DocumentsWorkspace />);
  expect(container.querySelector('a[href="/app"]')?.textContent).toBe('Dashboard');
  expect(container.querySelector('[role=alert]')).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('sends search/category filters to the server and paginates without duplicate rows', async () => {
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/profiles') return response({ activeProfileId: PROFILE });
    const query = new URL(url, 'https://app.test').searchParams;
    return response({
      documents: query.has('before')
        ? [row(), row({ id: 'next', originalName: 'Next.pdf' })]
        : [row()],
      nextBefore: query.has('before') ? null : DOCUMENT,
    });
  });
  vi.stubGlobal('fetch', fetcher);
  await render(<DocumentsPage />);
  await value('#documents-search', '100%');
  await value('#documents-category', 'document');
  await click('Apply filters');
  const filtered = new URL(fetcher.mock.calls.at(-1)![0], 'https://app.test');
  expect(filtered.searchParams.get('q')).toBe('100%');
  expect(filtered.searchParams.get('category')).toBe('document');
  await click('Load more');
  expect(container.textContent).toContain('Next.pdf');
  expect(
    [...container.querySelectorAll('button')].filter((item) => item.textContent === 'Proof.pdf')
  ).toHaveLength(1);
});

it('abandons requests from the old profile and never renders a late result after switching', async () => {
  let selected = PROFILE;
  let resolveOld!: (response: Response) => void;
  let oldSignal: AbortSignal | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      if (url === '/api/profiles') return response({ activeProfileId: selected });
      if (url.includes(PROFILE)) {
        oldSignal = options.signal as AbortSignal;
        return new Promise<Response>((resolve) => {
          resolveOld = resolve;
        });
      }
      return response({
        documents: [row({ originalName: 'New profile.pdf', profileId: selected })],
        nextBefore: null,
      });
    })
  );
  await render(<DocumentsWorkspace />);
  selected = '33333333-3333-4333-8333-333333333333';
  await act(async () => refreshProfileContext());
  expect(oldSignal?.aborted).toBe(true);
  await act(async () =>
    resolveOld(
      response({ documents: [row({ originalName: 'Private old file.pdf' })], nextBefore: null })
    )
  );
  expect(container.textContent).toContain('New profile.pdf');
  expect(container.textContent).not.toContain('Private old file.pdf');
});

it('requires a rejection reason and binds the confirmed staff action to the displayed revision', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      response({
        ...row({ state: 'SubmittedForReview', revision: 7 }),
        history: [
          {
            id: 'event',
            state: 'SubmittedForReview',
            createdAt: '2026-09-21T00:00:00Z',
            reason: 'Review requested',
          },
        ],
      })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
  await click('Reject');
  expect(container.textContent).toContain('Enter a reason');
  expect(container.querySelector('#document-review-reason')?.getAttribute('aria-describedby')).toBe(
    'document-review-reason-error document-review-reason-help'
  );
  expect(container.querySelector('#document-review-reason')?.getAttribute('aria-required')).toBe(
    'true'
  );
  expect(harness.action).toBeNull();
  await value('#document-review-reason', 'Please upload a readable scan');
  await click('Reject');
  expect(harness.action).toMatchObject({
    path: `/api/admin/documents/${DOCUMENT}/reject`,
    body: {
      expectedRevision: 7,
      reason: 'Please upload a readable scan',
      idempotencyKey: expect.any(String),
    },
  });
});

it('blocks unsafe preview links and hides mutation controls on customer originals', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/download') || url.endsWith('/preview')
        ? response({ url: 'javascript:alert(1)' })
        : response({
            ...row({ businessRecordType: 'contract', contractRole: 'original' }),
            history: [],
          })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff={false}
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
  expect(container.textContent).not.toContain('Submit for review');
  expect(container.textContent).not.toContain('Replace document');
  await click('Get download link');
  await click('Preview');
  expect(container.querySelector('iframe, img, a')).toBeNull();
  expect(container.querySelector('[role=alert]')).not.toBeNull();
});

it('shows a source-backed PDF thumbnail from the authorized preview endpoint', async () => {
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith('/preview')
      ? response({ url: 'https://storage.example/previews/document.png' })
      : response({ ...row(), history: [] })
  );
  vi.stubGlobal('fetch', fetcher);
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff={false}
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
  await click('Preview');
  expect(fetcher).toHaveBeenCalledWith(
    expect.stringContaining(`/api/documents/${DOCUMENT}/preview`),
    expect.anything()
  );
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    'https://storage.example/previews/document.png'
  );
});

it.each([
  { staff: true, role: 'original' as const, canReplace: true },
  { staff: true, role: 'signed' as const, canReplace: false },
  { staff: false, role: 'original' as const, canReplace: false },
])('limits quarantined contract replacement to staff originals: %j', async (case_) => {
  const replace = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      response({
        ...row({
          businessRecordType: 'contract',
          businessRecordId: PROFILE,
          contractVersionId: DOCUMENT,
          contractRole: case_.role,
          state: 'Quarantined',
          uploadedByType: 'staff',
        }),
        history: [],
      })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff={case_.staff}
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={replace}
      onPrevious={vi.fn()}
    />
  );
  expect(container.textContent?.includes('Replace document')).toBe(case_.canReplace);
  if (case_.canReplace) {
    await click('Replace document');
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({ id: DOCUMENT, state: 'Quarantined', contractRole: 'original' })
    );
  }
});

it('retries a lost storage response and step-up with the same file and confirmation key', async () => {
  const uploaded = vi.fn();
  const file = new File(['%PDF-1.7'], 'proof.pdf', { type: 'application/pdf' });
  harness.result = {
    document: row({ state: 'Uploading', revision: 1 }),
    upload: {
      presignedUrl: 'https://storage.test/proof',
      headers: { 'If-None-Match': '*' },
    },
  };
  let puts = 0,
    confirmations = 0;
  const bodies: string[] = [];
  vi.stubGlobal('XMLHttpRequest', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      if (url.startsWith('/api/upload/policy/'))
        return response(documentUploadPolicy(url.split('/').at(-1)));
      if (url.startsWith('https://storage.test')) {
        expect(options.body).toBe(file);
        if (++puts === 1) throw new Error('Lost response');
        return new Response(null, { status: 412 });
      }
      bodies.push(String(options.body));
      if (++confirmations === 1)
        return response({ error: ErrorCodes.AUTHZ_STEP_UP_REQUIRED.code }, 403);
      return response(row());
    })
  );
  await render(
    <DocumentUpload
      staff={false}
      profileId={PROFILE}
      replacement={null}
      onClose={vi.fn()}
      onUploaded={uploaded}
    />
  );
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await act(async () => {
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click('Upload document');
  expect(harness.action).toMatchObject({ body: { profileId: PROFILE, fileName: file.name } });
  await click('Confirm action');
  expect(container.textContent).toContain('Upload did not finish');
  await click('Retry upload');
  await click('Confirm action');
  expect(puts).toBe(2);
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe(bodies[1]);
  expect(uploaded).toHaveBeenCalledWith(expect.objectContaining({ state: 'Available' }));
});

it('lets staff recover a denied queue and restricts upload context to a valid selected profile', async () => {
  let fail = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes('/document-retention/policies'))
      return response({ canManage: false, policies: [] });
    if (url.includes('/document-retention/destruction'))
      return response({ canManage: false, counts: [], items: [] });
    return fail ? response({}, 403) : response({ documents: [], nextBefore: null });
  });
  vi.stubGlobal('fetch', fetcher);
  await render(<AdminDocumentsPage />);
  expect(container.querySelector('[role=alert]')).not.toBeNull();
  expect(
    fetcher.mock.calls.filter(([url]) => String(url).startsWith('/api/admin/documents'))
  ).toHaveLength(1);
  fail = false;
  const list = container.querySelector('[aria-label="Document list"]')!;
  const refresh = [...list.querySelectorAll('button')].find(
    (button) => button.textContent === 'Refresh'
  )!;
  await act(async () => refresh.click());
  expect(container.textContent).toContain('No documents found');
  await value('#documents-profile', 'not-a-profile');
  await click('Apply filters');
  expect(container.textContent).toContain('Enter a valid reference');
  await value('#documents-profile', PROFILE);
  await click('Apply filters');
  await click('Upload document');
  expect(container.querySelector('input[type=file]')).not.toBeNull();
  await click('Cancel');
  await value('#documents-kind', 'invoice');
  await value('#documents-record', '44444444-4444-4444-8444-444444444444');
  await click('Apply filters');
  expect(container.querySelector('input[type=file]')).toBeNull();
});

it('preserves exact contract version and role when opening a replacement upload', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response(documentUploadPolicy('contract')))
  );
  const replacement = row({
    businessRecordType: 'contract',
    businessRecordId: 'contract-id',
    contractVersionId: 'version-id',
    contractRole: 'signed',
    category: 'contract',
    state: 'Rejected',
  });
  await render(
    <DocumentUpload
      staff={false}
      profileId={PROFILE}
      replacement={replacement}
      onClose={vi.fn()}
      onUploaded={vi.fn()}
    />
  );
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await act(async () => {
    Object.defineProperty(input, 'files', {
      value: [new File(['copy'], 'signed.pdf', { type: 'application/pdf' })],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click('Replace document');
  expect(harness.action).toMatchObject({
    body: {
      profileId: PROFILE,
      businessRecordId: 'contract-id',
      contractVersionId: 'version-id',
      contractRole: 'signed',
      supersedesDocumentId: DOCUMENT,
      category: 'contract',
    },
  });
});

it('shows retained history, a safe image preview and replacement navigation', async () => {
  const replace = vi.fn(),
    previous = vi.fn();
  const document = row({
    detectedMime: 'image/png',
    supersedesDocumentId: 'previous',
    reviewComment: 'Please update the evidence',
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/download')
        ? response({ url: 'https://storage.test/verified.png' })
        : url.endsWith('/preview')
          ? response({ url: 'https://storage.test/previews/derived.png' })
          : response({
              ...document,
              history: [
                {
                  id: 'event',
                  state: 'Available',
                  createdAt: document.createdAt,
                  reason: 'Verified upload',
                },
              ],
            })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={replace}
      onPrevious={previous}
    />
  );
  expect(container.textContent).toContain('Verified upload');
  await click('Previous document');
  expect(previous).toHaveBeenCalledWith('previous');
  await click('Get download link');
  expect(container.querySelector('img, iframe')).toBeNull();
  expect(container.querySelector('a')?.getAttribute('href')).toBe(
    'https://storage.test/verified.png'
  );
  await click('Preview');
  expect(container.querySelector('img')?.getAttribute('src')).toBe(
    'https://storage.test/previews/derived.png'
  );
  expect(container.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');
  await click('Replace document');
  expect(replace).toHaveBeenCalledWith(expect.objectContaining({ id: DOCUMENT }));
});

it('keeps original PDF bytes out of inline frames while retaining the explicit protected download link', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/download')
        ? response({ url: 'https://storage.test/original.pdf' })
        : response({ ...row({ detectedMime: 'application/pdf' }), history: [] })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
  await click('Get download link');
  expect(container.querySelector('iframe, img, embed, object')).toBeNull();
  const link = container.querySelector('a');
  expect(link?.getAttribute('href')).toBe('https://storage.test/original.pdf');
  expect(link?.getAttribute('target')).toBe('_blank');
  expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
  expect(link?.getAttribute('referrerpolicy')).toBe('no-referrer');
});

it.each(['Quarantined', 'Superseded'] as const)(
  'keeps customer %s scanner details and historical reasons private',
  async (state) => {
    harness.locale = 'fa';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        response({
          ...row({
            state,
            scanState: 'Quarantined',
            rejectionReason: 'private scanner signature',
            reviewComment: 'private scanner note',
          }),
          history: [
            {
              id: 'event',
              state: 'Quarantined',
              createdAt: row().createdAt,
              reason: 'private scanner event',
            },
          ],
        })
      )
    );
    await render(
      <DocumentDetail
        id={DOCUMENT}
        staff={false}
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onReplace={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    expect(container.textContent).toContain(
      'این فایل قابل پذیرش نیست. لطفاً فایل جایگزین بارگذاری کنید.'
    );
    expect(container.textContent).not.toContain('private scanner');
    expect(
      [...container.querySelectorAll('button')].map((element) => element.textContent)
    ).not.toContain('پیش‌نمایش');
  }
);

it('replaces an inline staff document using its profile when the queue spans all profiles', async () => {
  const item = row({ permissions: { download: true, write: true, remove: false, replace: true } });
  const fetcher = vi.fn(async (url: string) =>
    url.startsWith('/api/upload/policy/')
      ? response(documentUploadPolicy())
      : url.startsWith('/api/admin/document-retention/')
        ? response({ policies: [], items: [], counts: [], canManage: false })
        : response({ documents: [item], nextBefore: null })
  );
  vi.stubGlobal('fetch', fetcher);
  await render(<DocumentsWorkspace staff />);
  await click('Replace document');
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  await act(async () => {
    Object.defineProperty(input, 'files', {
      value: [new File(['%PDF-1.7'], 'replacement.pdf', { type: 'application/pdf' })],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () =>
    input.closest('form')!.querySelector<HTMLButtonElement>('button[type=submit]')!.click()
  );
  expect(harness.action).toMatchObject({
    path: '/api/admin/documents',
    body: { profileId: PROFILE, supersedesDocumentId: DOCUMENT, businessRecordType: 'standalone' },
  });
  expect(fetcher.mock.calls.every(([url]) => url !== `/api/admin/documents/${DOCUMENT}`)).toBe(
    true
  );
});
it.each([
  [200, { originalName: { private: 'Invalid document name' } }],
  [200, { reviewComment: { private: 'Invalid review comment' } }],
  [200, { permissions: { download: 'false' } }],
  [200, { profileId: '33333333-3333-4333-8333-333333333333' }],
  [200, { history: [{ id: 'invalid-event', state: 'Available', createdAt: 'yesterday' }] }],
  [503, { message: 'Private upstream diagnostic' }],
] as const)(
  'keeps malformed or unavailable document details inside local retry %#',
  async (status, fields) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ ...row(), history: [], ...fields }, status))
      .mockResolvedValueOnce(response({ ...row(), history: [] }));
    vi.stubGlobal('fetch', fetcher);
    await render(
      <DocumentDetail
        id={DOCUMENT}
        profileId={PROFILE}
        staff={false}
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onReplace={vi.fn()}
        onPrevious={vi.fn()}
      />
    );

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      documentText('error', 'en')
    );
    expect(container.textContent).not.toContain('Proof.pdf');
    expect(container.textContent).not.toMatch(
      /Private upstream|Invalid document name|Invalid review comment/
    );
    expect(container.textContent).not.toContain(documentText('download', 'en'));
    await click(documentText('refresh', 'en'));
    expect(container.textContent).toContain('Proof.pdf');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  }
);

it.each([401, 403, 404])(
  'withdraws document detail on a terminal read response %s',
  async (status) => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(response({ message: 'Private upstream diagnostic' }, status));
    vi.stubGlobal('fetch', fetcher);
    await render(
      <DocumentDetail
        id={DOCUMENT}
        staff={false}
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onReplace={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      documentText('denied', 'en')
    );
    expect(container.textContent).not.toContain(documentText('refresh', 'en'));
    expect(container.textContent).not.toContain('Private upstream');
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
);

it.each(['download', 'preview'] as const)(
  'clears both signed links when a %s read loses authority',
  async (operation) => {
    let denied = false;
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith('/download') || path.endsWith('/preview'))
        return denied && path.endsWith(`/${operation}`)
          ? response({ message: 'Private denial' }, 403)
          : response({ url: 'https://storage.test/private.png' });
      return response({ ...row({ state: 'SubmittedForReview' }), history: [] });
    });
    vi.stubGlobal('fetch', fetcher);
    await render(
      <DocumentDetail
        id={DOCUMENT}
        staff
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onReplace={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    await value('#document-review-reason', 'Private review draft');
    await click(documentText('download', 'en'));
    await click(documentText('preview', 'en'));
    expect(container.querySelector('a[href="https://storage.test/private.png"]')).not.toBeNull();
    expect(container.querySelector('img[src="https://storage.test/private.png"]')).not.toBeNull();
    denied = true;
    await click(documentText(operation, 'en'));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      documentText('denied', 'en')
    );
    expect(container.querySelector('a[href="https://storage.test/private.png"], img')).toBeNull();
    expect(container.querySelector('#document-review-reason')).toBeNull();
    expect(container.textContent).not.toMatch(/Proof\.pdf|Private denial|Private review draft/);
    expect(fetcher.mock.calls).toHaveLength(4);
  }
);

it('suppresses detail file and mutation actions when the current server projection denies them', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      response({
        ...row({
          state: 'PendingScan',
          permissions: { download: false, write: false, remove: false, replace: false },
        }),
        history: [],
      })
    )
  );
  await render(
    <DocumentDetail
      id={DOCUMENT}
      staff
      onClose={vi.fn()}
      onChanged={vi.fn()}
      onReplace={vi.fn()}
      onPrevious={vi.fn()}
    />
  );
  for (const text of [
    'Remove',
    'Replace document',
    'Quarantine',
    'Submit for review',
    'Get download link',
  ])
    expect(
      [...container.querySelectorAll('button')].some((button) => button.textContent === text)
    ).toBe(false);
});

it.each(['PendingScan', 'Available'] as const)(
  'honors explicit mutation denial in a writable %s detail',
  async (state) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        response({
          ...row({
            state,
            permissions: { download: true, write: true, remove: false, replace: false },
          }),
          history: [],
        })
      )
    );
    await render(
      <DocumentDetail
        id={DOCUMENT}
        staff
        onClose={vi.fn()}
        onChanged={vi.fn()}
        onReplace={vi.fn()}
        onPrevious={vi.fn()}
      />
    );
    expect(
      [...container.querySelectorAll('button')].map((button) => button.textContent)
    ).not.toContain('Remove');
    expect(
      [...container.querySelectorAll('button')].map((button) => button.textContent)
    ).not.toContain('Replace document');
  }
);

it('aborts a pending list refresh after mutation denial and refuses a late private response', async () => {
  let finish: (result: Response) => void = () => {};
  let signal: AbortSignal | undefined;
  let reads = 0;
  const item = row({
    state: 'Superseded',
    permissions: { download: true, write: true, remove: true, replace: false },
  });
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    if (url === '/api/profiles') return response({ activeProfileId: PROFILE });
    if (url === '/api/auth/user')
      return response({ userId: 'owner', operatingContext: 'customer' });
    if (url.endsWith('/download')) return response({ url: 'https://storage.test/private.pdf' });
    if (!url.startsWith('/api/documents?')) throw new Error(`Unexpected route: ${url}`);
    if (++reads === 2) {
      signal = options.signal as AbortSignal;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    return response({
      documents: [
        {
          ...item,
          permissions: reads > 2 ? { ...item.permissions!, remove: false } : item.permissions,
        },
      ],
      nextBefore: null,
    });
  });
  vi.stubGlobal('fetch', fetcher);
  await render(<DocumentsWorkspace />);
  await click('Get download link');
  expect(container.querySelector('a')).not.toBeNull();
  await click('Remove');
  await click('Refresh');
  await click('Deny action');
  expect(signal?.aborted).toBe(true);
  expect(container.querySelector('[data-slot=document-records]')).toBeNull();
  expect(container.querySelector('a')).toBeNull();
  expect(container.textContent).toContain('These documents are unavailable');
  await act(async () => finish(response({ documents: [item], nextBefore: null })));
  expect(container.querySelector('[data-slot=document-records]')).toBeNull();
  await click('Refresh');
  expect(container.querySelector('[data-slot=document-records]')).not.toBeNull();
  expect(container.querySelector('[role=dialog]')).toBeNull();
  expect(
    [...container.querySelectorAll('button')].map((button) => button.textContent)
  ).not.toContain('Remove');
});
