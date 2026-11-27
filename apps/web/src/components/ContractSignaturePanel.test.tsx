import { fireEvent, within } from '@testing-library/react';
import { chooseComboboxOption } from '../test/choose-combobox-option.js';
import { tContractReviewSignature } from '@barghsa/i18n/contract-review-signature';
import { QueryProvider } from '../test/query-provider.js';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import {
  documentId,
  signingReview,
  signingReceipt,
  signingDocument,
  actor,
} from '../test/contract-review-signature-fixtures.js';
import { ContractSignaturePanel } from './ContractSignaturePanel.js';
import type { TeamAction } from './TeamActionDialog.js';
import { en, fa } from '@barghsa/i18n/contracts';
const harness = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'fa',
  action: null as TeamAction | null,
  result: null as unknown,
  staff: false,
  view: null as ContractSignatureData | null,
  docs: [] as ReturnType<typeof doc>[],
  review: null as ReturnType<typeof signingReview> | null,
}));
vi.mock('../hooks/useLocale.js', () => ({ useLocale: () => harness.locale }));
vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({ notice: null, format: (value: string) => value }),
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({ number: (value: number) => String(value) }),
}));
// Panel tests cover intent selection; the review dialog has its own boundary tests.
vi.mock('./ContractFinancialReviewDialog.js', async () => {
  const { TeamActionDialog } = await import('./TeamActionDialog.js');
  return { ContractFinancialReviewDialog: TeamActionDialog };
});
vi.mock('./TeamActionDialog.js', () => ({
  TeamActionDialog: ({
    action,
    onClose,
    onSuccess,
  }: {
    action: TeamAction;
    onClose: () => void;
    onSuccess: (result: unknown) => Promise<void>;
  }) => {
    harness.action = action;
    return (
      <div role="dialog">
        <button
          onClick={() =>
            void onSuccess(
              harness.result ??
                signingReceipt(
                  harness.view!,
                  harness.docs.find(
                    (doc) => doc.id === (action.body as Record<string, unknown>).signedDocumentId
                  )!,
                  harness.review!,
                  harness.staff
                )
            )
          }
        >
          Confirm action
        </button>
        <button onClick={onClose}>Close confirmation</button>
      </div>
    );
  },
}));
import type { ContractSignatureData } from '../lib/contracts.js';
const ids: Record<string, string> = Object.fromEntries(
  [
    'original',
    'signed',
    'image',
    'wrong-version',
    'wrong-contract',
    'unapproved',
    'amendment',
    'base',
    'first',
    'second',
  ].map((name, index) => [name, documentId(index + 1)])
);
const response = (data: unknown, status = 200) => {
  if (data && typeof data === 'object' && Object.hasOwn(data, 'contractId')) {
    const value = data as ContractSignatureData;
    if (harness.staff && value.request) value.request = { ...value.request, requestedBy: actor };
    harness.view = value;
  }
  if (data && typeof data === 'object' && Object.hasOwn(data, 'documents'))
    harness.docs = (data as { documents: ReturnType<typeof doc>[] }).documents;
  return new Response(JSON.stringify(data), { status });
};
function stubFetch(fetcher: (raw: string, options: RequestInit) => Promise<Response>) {
  vi.stubGlobal('fetch', (raw: string, options: RequestInit = {}) => {
    if (raw.includes('/signature/review')) {
      const selection = JSON.parse(String(options.body)) as Record<string, unknown>,
        request = selection.action === 'request';
      const selected = harness.docs.find(
        (doc) => doc.id === (request ? selection.originalDocumentId : selection.signedDocumentId)
      )!;
      harness.review = signingReview(harness.view!, selected, request);
      return Promise.resolve(response(harness.review));
    }
    return fetcher(raw, options);
  });
}
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  harness.locale = 'en';
  harness.action = null;
  harness.result = null;
  harness.staff = false;
  harness.view = null;
  harness.docs = [];
  harness.review = null;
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
  await act(async () =>
    root.render(
      <QueryProvider>
        {<AccountUserProvider value={actor}>{node}</AccountUserProvider>}
      </QueryProvider>
    )
  );
}
function button(text: string) {
  const match = [...container.querySelectorAll('button')].find((item) => item.textContent === text);
  expect(match, text).toBeDefined();
  return match!;
}
async function click(text: string) {
  await act(async () => button(text).click());
  await act(async () => vi.dynamicImportSettled());
}
async function value(selector: string, text: string) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  if (text) await chooseComboboxOption(input, text + '.pdf');
  else {
    const clear = within(input.parentElement!).getByRole('button', {
      name: tContractReviewSignature('clearSigningDocument', harness.locale),
    });
    await act(async () => fireEvent.click(clear));
  }
}

async function openDocuments(selector: string, names: string[]) {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    input.focus();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
  });
  expect(
    within(document.body)
      .getAllByRole('option')
      .map((item) => item.getAttribute('aria-label'))
  ).toEqual(names);
  await act(async () => input.blur());
}

const ID = '11111111-1111-4111-8111-111111111111',
  VERSION = '22222222-2222-4222-8222-222222222222',
  PROFILE = '33333333-3333-4333-8333-333333333333';
const changed = vi.fn();
function view(extra: Partial<ContractSignatureData> = {}): ContractSignatureData {
  return {
    contractId: ID,
    versionId: VERSION,
    isCurrent: true,
    isAmendment: false,
    state: 'AwaitingSignature',
    canRequest: false,
    canRecord: true,
    request: {
      id: documentId(90),
      requestNumber: 2,
      originalDocumentId: ids.original!,
      originalName: 'original.pdf',
      documentState: 'Approved',
      requestedAt: '2026-09-21T00:00:00Z',
    },
    signature: null,
    ...extra,
  };
}
function doc(id: string, role = 'signed', extra = {}) {
  return signingDocument(1, role, { id: ids[id]!, originalName: id + '.pdf', ...extra });
}
function panel(staff = false, versionId = VERSION) {
  harness.staff = staff;
  return (
    <ContractSignaturePanel
      id={ID}
      versionId={versionId}
      profileId={PROFILE}
      staff={staff}
      onChanged={changed}
    />
  );
}
it('publishes the current signature action for customer guidance', async () => {
  const onStatus = vi.fn();
  stubFetch(
    vi.fn(async (raw: string) =>
      raw.includes('/signature?') ? response(view()) : response({ documents: [], nextBefore: null })
    )
  );
  await render(
    <ContractSignaturePanel
      id={ID}
      versionId={VERSION}
      profileId={PROFILE}
      staff={false}
      onChanged={changed}
      onStatus={onStatus}
    />
  );
  expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ canRecord: true }));
  expect(container.querySelector('#contract-signature')).not.toBeNull();
});
for (const locale of ['en', 'fa'] as const)
  it(`${locale}: captures exact request, version and copy only after acknowledgement`, async () => {
    harness.locale = locale;
    const words = locale === 'fa' ? fa : en;
    const fetcher = vi.fn(async (raw: string) =>
      raw.includes('/signature?')
        ? response(view())
        : response({
            documents: [
              doc('signed'),
              doc('original', 'original'),
              doc('wrong-version', 'signed', { contractVersionId: documentId(98) }),
              doc('wrong-contract', 'signed', { businessRecordId: documentId(99) }),
              doc('unapproved', 'signed', { state: 'Available' }),
            ],
            nextBefore: null,
          })
    );
    stubFetch(fetcher);
    await render(panel());
    expect(container.textContent).toContain('original.pdf');
    await openDocuments('#signature-signed', ['signed.pdf']);
    expect(button(words.recordSignature).disabled).toBe(false);
    await value('#signature-signed', 'signed');
    expect(button(words.recordSignature).disabled).toBe(false);
    await act(async () =>
      container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()
    );
    await click(words.recordSignature);
    await vi.waitFor(() => expect(harness.action).not.toBeNull());
    expect(harness.action?.path).toBe(`/api/contracts/${ID}/signature`);
    await vi.waitFor(() => expect(harness.action).not.toBeNull());
    expect(harness.action?.body).toMatchObject({
      expectedVersionId: VERSION,
      requestId: documentId(90),
      signedDocumentId: ids.signed!,
      idempotencyKey: expect.any(String),
    });
    await click('Close confirmation');
    await value('#signature-signed', '');
    expect(container.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);
    await value('#signature-signed', 'signed');
    await act(async () =>
      container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()
    );
    await click(words.recordSignature);
    await click('Confirm action');
    expect(changed).toHaveBeenCalled();
    const query = new URL(
      fetcher.mock.calls.find(([path]) => path.includes('/documents?'))![0],
      'https://app.test'
    ).searchParams;
    expect(query.get('contractVersionId')).toBe(VERSION);
    expect(query.get('state')).toBe('Approved');
  });
it('staff prepares the first request or a numbered replacement using only approved original PDFs', async () => {
  let request: ContractSignatureData['request'] = null;
  stubFetch(
    vi.fn(async (raw: string) =>
      raw.includes('/signature?')
        ? response(view({ canRequest: true, canRecord: false, request }))
        : response({
            documents: [
              doc('original', 'original'),
              doc('image', 'original', { detectedMime: 'image/png' }),
              doc('signed'),
            ],
            nextBefore: null,
          })
    )
  );
  await render(panel(true));
  expect(container.textContent).toContain(en.noSignatureRequest);
  expect(button(en.prepareSignature).disabled).toBe(false);
  await value('#signature-original', 'original');
  await click(en.prepareSignature);
  await vi.waitFor(() => expect(harness.action).not.toBeNull());
  expect(harness.action?.body).toMatchObject({
    expectedRequestId: null,
    originalDocumentId: ids.original!,
    expectedVersionId: VERSION,
  });
  expect(harness.action?.path).toBe(`/api/admin/contracts/${ID}/signature-request`);
  await click('Close confirmation');
  request = view().request;
  await click(en.refresh);
  await value('#signature-original', 'original');
  await click(en.prepareSignature);
  await vi.waitFor(() => expect(harness.action).not.toBeNull());
  expect(harness.action?.body).toMatchObject({ expectedRequestId: documentId(90) });
});
it('selects the pending amendment PDF for a new signing request', async () => {
  stubFetch(
    vi.fn(async (raw: string) =>
      raw.includes('/signature?')
        ? response(
            view({
              isCurrent: false,
              isAmendment: true,
              state: 'Active',
              canRequest: true,
              canRecord: false,
              request: null,
            })
          )
        : response({
            documents: [doc('base', 'original'), doc('amendment', 'amendment'), doc('signed')],
            nextBefore: null,
          })
    )
  );
  await render(panel(true));
  await openDocuments('#signature-original', ['amendment.pdf']);
  await value('#signature-original', 'amendment');
  await click(en.prepareSignature);
  await vi.waitFor(() => expect(harness.action).not.toBeNull());
  expect(harness.action).toMatchObject({
    path: `/api/admin/contracts/${ID}/signature-request`,
    body: { originalDocumentId: ids.amendment!, expectedVersionId: VERSION },
  });
});
it('shows historical evidence with separate recorder and uploader roles without mutation controls', async () => {
  const fetcher = vi.fn(async () =>
    response(
      view({
        isCurrent: false,
        canRecord: false,
        signature: {
          requestId: documentId(90),
          signedDocumentId: ids.signed!,
          originalName: 'signed.pdf',
          documentState: 'Approved',
          recordedAt: '2026-09-21T01:00:00Z',
          recordedByType: 'staff',
          uploadedByType: 'customer',
        },
      })
    )
  );
  stubFetch(fetcher);
  await render(panel());
  expect(container.textContent).toContain('Recorded by: Staff');
  expect(container.textContent).toContain('Uploaded by: Customer');
  expect(container.querySelector('#signature-original, #signature-signed')).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('retries failed loads and paginated documents, deduplicating repeated rows', async () => {
  let moreFail = true;
  let finishInitial!: (value: Response) => void;
  const fetcher = vi.fn(async (raw: string) => {
    if (raw.includes('/signature?')) return response(view());
    if (raw.includes('before=')) {
      if (moreFail) return response({}, 503);
      return response({ documents: [doc('first'), doc('second')], nextBefore: null });
    }
    return response({ documents: [doc('first')], nextBefore: 'cursor' });
  });
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finishInitial = resolve;
      })
  );
  stubFetch(fetcher);
  await render(panel());
  expect(container.textContent).toContain(en.loading);
  await act(async () => finishInitial(response({}, 503)));
  expect(container.querySelector('[role=alert]')).not.toBeNull();
  expect(container.textContent).not.toContain(en.loading);
  await click(en.refresh);
  expect(fetcher.mock.calls[1]?.[0]).toBe(fetcher.mock.calls[0]?.[0]);
  await click(en.next);
  expect(container.querySelector('[role=alert]')).not.toBeNull();
  moreFail = false;
  await click(en.next);
  expect(container.querySelector('[role=alert]')).toBeNull();
  await openDocuments('#signature-signed', ['first.pdf', 'second.pdf']);
});
it('aborts old version loads and closes any confirmation when scope changes', async () => {
  const signals: AbortSignal[] = [];
  stubFetch(
    vi.fn(async (raw: string, options: RequestInit) => {
      signals.push(options.signal!);
      return raw.includes('/signature?')
        ? response(view())
        : response({ documents: [doc('signed')], nextBefore: null });
    })
  );
  await render(panel());
  await value('#signature-signed', 'signed');
  await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  await click(en.recordSignature);
  await vi.waitFor(() => expect(container.querySelector('[role=dialog]')).not.toBeNull());
  const old = signals[0]!;
  await render(panel(false, documentId(99)));
  expect(old.aborted).toBe(true);
  expect(container.querySelector('[role=dialog]')).toBeNull();
});

it('keeps the accepted page after a malformed cursor reply and withdraws it on denial', async () => {
  let denied = false;
  let expired = false;
  const onDenied = vi.fn();
  const onStatus = vi.fn();
  const fetcher = vi.fn(async (raw: string) => {
    if (raw.includes('/signature?')) return expired ? response({}, 401) : response(view());
    if (raw.includes('before='))
      return denied ? response({}, 403) : response({ documents: null, nextBefore: null });
    return response({ documents: [doc('first')], nextBefore: 'cursor' });
  });
  stubFetch(fetcher);
  await render(
    <ContractSignaturePanel
      id={ID}
      versionId={VERSION}
      profileId={PROFILE}
      staff={false}
      onChanged={changed}
      onDenied={onDenied}
      onStatus={onStatus}
    />
  );
  await click(en.next);
  expect(container.querySelector('[role=alert]')).not.toBeNull();
  await openDocuments('#signature-signed', ['first.pdf']);
  expect(onDenied).not.toHaveBeenCalled();

  denied = true;
  await click(en.next);
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe(fetcher.mock.calls.at(-2)?.[0]);
  expect(onDenied).toHaveBeenCalledOnce();
  expect(onStatus).toHaveBeenLastCalledWith(null);
  expect(container.querySelector('#signature-original, #signature-signed')).toBeNull();
  expect(container.textContent).not.toContain('original.pdf');
  expect(container.textContent).not.toContain(en.loading);
  expect(container.querySelector('[role=alert]')).not.toBeNull();

  expired = true;
  await click(en.refresh);
  expect(onDenied).toHaveBeenCalledTimes(2);
  expect(container.textContent).not.toContain(en.loading);
  expect(container.querySelector('#signature-original, #signature-signed')).toBeNull();
});

it('checks the current review claim before paging, refreshing or preparing a signature', async () => {
  let blocked = false;
  const coordination = {
    blocked: () => blocked,
    acquire: vi.fn(() => false),
    release: vi.fn(),
  };
  const fetcher = vi.fn(async (raw: string) => {
    if (raw.includes('/signature?')) return response(view());
    return response({ documents: [doc('first')], nextBefore: 'cursor' });
  });
  stubFetch(fetcher);
  await render(
    <ContractSignaturePanel
      id={ID}
      versionId={VERSION}
      profileId={PROFILE}
      staff={false}
      onChanged={changed}
      coordination={coordination}
    />
  );
  await value('#signature-signed', 'first');
  await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  await click(en.recordSignature);
  expect(coordination.acquire).toHaveBeenCalledOnce();
  expect(harness.review).toBeNull();
  expect(container.querySelector('[role=dialog]')).toBeNull();

  // A parent claim can change before the next render disables the controls.
  blocked = true;
  await act(async () => {
    button(en.next).click();
    button(en.refresh).click();
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(container.querySelector<HTMLInputElement>('#signature-signed')?.value).toBe('first.pdf');
});
