import { openManualRecordDateTime } from '../test/record-date-time.js';
import { approveVisibleConfirmation } from '../test/confirmation.js';
import { QueryProvider } from '../test/query-provider.js';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AdminElectricityIncreasesPage from './AdminElectricityIncreasesPage.js';
import AdminElectricityPriceAdjustmentsPage from './AdminElectricityPriceAdjustmentsPage.js';
import type { TeamAction } from '../components/TeamActionDialog.js';
import {
  changeContractId,
  changeCursor,
  increaseRow,
  increaseReview as originalIncreaseReview,
  priceReview,
  priceRow,
  priceState,
} from '../test/electricity-change-fixtures.js';

vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({
    status: 'ready',
    timezone: 'Asia/Tehran',
    format: String,
    notice: null,
  }),
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({
    irrDigits: String,
    number: String,
    money: String,
    numberStyle: 'western',
  }),
}));
const increaseReview = (...args: Parameters<typeof originalIncreaseReview>) => {
  const review = originalIncreaseReview(...args);
  return args[0] === 'approve'
    ? { ...review, data: { ...review.data, reason: 'Capacity reviewed' } }
    : review;
};
const captured = vi.hoisted(() => ({
  action: null as TeamAction | null,
  success: null as (() => Promise<void>) | null,
}));
vi.mock('../components/TeamActionDialog.js', () => ({
  TeamActionDialog: ({
    action,
    summary,
    onSuccess,
  }: {
    action: TeamAction;
    summary: ReactNode;
    onSuccess: () => Promise<void>;
  }) => {
    captured.action = action;
    captured.success = onSuccess;
    return (
      <div role="dialog" aria-label="Confirmation">
        {summary}
      </div>
    );
  },
}));
let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-03T12:00:00.000Z'));
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.replaceState(
    {},
    '',
    `/admin/electricity-price-adjustments?contractId=${changeContractId}`
  );
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  captured.action = null;
  captured.success = null;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState({}, '', '/');
});
async function click(label: string) {
  if (label === 'Preview approval') {
    const input = document.querySelector<HTMLTextAreaElement>(
      'textarea[id^=increase-approval-reason-]'
    )!;
    expect(input).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        'Capacity reviewed'
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === label
  );
  expect(button, label).toBeDefined();
  await approveVisibleConfirmation();
  await act(async () => button!.click());
}
async function setField(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
  expect(input).not.toBeNull();
  await act(async () => {
    const prototype =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function set(id: string, value: string) {
  if (id === 'price-effective' || id.startsWith('increase-effective-')) {
    await openManualRecordDateTime(id);
    const [date, time] = value.split('T');
    await setField(id, date!);
    await setField(`${id}-time`, time!);
  } else {
    await setField(id, value);
  }
}
async function proposal() {
  await set('price-percent', '10');
  await set('price-effective', '2026-10-06T12:00');
  await set('price-reason', 'Draft reason');
  await set('price-basis', 'Draft basis');
  await approveVisibleConfirmation();
  await act(async () =>
    container
      .querySelectorAll('form')[1]!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  );
  await act(async () => vi.dynamicImportSettled());
}
async function waitForPriceConfirmation() {
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });
}
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('retries the exact increase cursor with rows, reasons and dates kept until denial clears them', async () => {
  let status = 200;
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
    status === 200
      ? Response.json({ requests: [increaseRow], nextBefore: changeCursor })
      : Response.json({}, { status })
  );
  vi.stubGlobal('fetch', fetcher);
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  await set(`increase-reason-${increaseRow.requestId}`, 'Capacity explanation');
  await set(`increase-effective-${increaseRow.requestId}`, '2026-10-06T12:00');
  const input = container.querySelector(`#increase-reason-${increaseRow.requestId}`);
  status = 503;
  await click('More requests');
  const failed = fetcher.mock.calls.at(-1);
  expect(container.textContent).toContain(increaseRow.orderId);
  expect(container.querySelector(`#increase-reason-${increaseRow.requestId}`)).toBe(input);
  status = 200;
  await click('Try again');
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe(failed?.[0]);
  expect(fetcher.mock.calls.at(-1)?.[1]).toMatchObject({ credentials: 'include' });
  expect((input as HTMLInputElement).value).toBe('Capacity explanation');
  expect(
    (container.querySelector(`#increase-effective-${increaseRow.requestId}`) as HTMLInputElement)
      .value
  ).toBe('2026-10-06');
  expect(
    container.querySelector<HTMLInputElement>(`#increase-effective-${increaseRow.requestId}-time`)
      ?.value
  ).toBe('12:00');
  status = 403;
  await click('Refresh');
  expect(container.textContent).not.toContain(increaseRow.orderId);
  expect(container.querySelector(`#increase-reason-${increaseRow.requestId}`)).toBeNull();
  expect(container.textContent).not.toContain('Try again');
});

it('retains an increase confirmation across transient refresh and removes it when the request changes', async () => {
  let status = 200,
    changed = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/review')
        ? Response.json(increaseReview('approve'))
        : status === 200
          ? Response.json({
              requests: [{ ...increaseRow, requestedKwh: changed ? '13' : '12' }],
              nextBefore: null,
            })
          : Response.json({}, { status })
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  await click('Preview approval');
  await act(async () => vi.dynamicImportSettled());
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  const action = captured.action;
  status = 503;
  await click('Refresh');
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  status = 200;
  await click('Try again');
  expect(captured.action).toBe(action);
  changed = true;
  await click('Refresh');
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it('abandons an increase preview and clears drafts when the view changes', async () => {
  const pending = deferred();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.endsWith('/review')
        ? pending.promise
        : Promise.resolve(
            Response.json({
              requests: url.includes('expired') ? [] : [increaseRow],
              nextBefore: null,
            })
          )
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  await set(`increase-reason-${increaseRow.requestId}`, 'Draft');
  await click('Preview approval');
  await click('Expired');
  await act(async () => pending.resolve(Response.json(increaseReview('approve'))));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).not.toContain(increaseRow.orderId);
  await click('Pending review');
  expect(
    (container.querySelector(`#increase-reason-${increaseRow.requestId}`) as HTMLInputElement).value
  ).toBe('');
});

it('ignores a late increase preview after queue permission denial', async () => {
  const pending = deferred();
  let status = 200;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.endsWith('/review')
        ? pending.promise
        : Promise.resolve(
            status === 200
              ? Response.json({ requests: [increaseRow], nextBefore: null })
              : Response.json({}, { status })
          )
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  await click('Preview approval');
  status = 401;
  await click('Refresh');
  await act(async () => pending.resolve(Response.json(increaseReview('approve'))));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).not.toContain(increaseRow.orderId);
});

it('recovers malformed increase envelopes locally without discarding accepted rows', async () => {
  let malformed = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        malformed ? { requests: {}, nextBefore: 5 } : { requests: [increaseRow], nextBefore: null }
      )
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  malformed = true;
  await click('Refresh');
  expect(container.textContent).toContain(increaseRow.orderId);
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  malformed = false;
  await click('Try again');
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it('preserves price proposal drafts, confirmation and publish key through recovery', async () => {
  let status = 200;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) =>
    url.endsWith('/review')
      ? Response.json(priceReview(JSON.parse(String(init?.body))))
      : status === 200
        ? Response.json(priceState)
        : Response.json({}, { status })
  );
  vi.stubGlobal('fetch', fetcher);
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await proposal();
  await waitForPriceConfirmation();
  const action = captured.action;
  const input = container.querySelector('#price-reason');
  status = 503;
  await click('Refresh');
  expect(container.querySelector('#price-reason')).toBe(input);
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  const failed = fetcher.mock.calls.at(-1);
  status = 200;
  await click('Try again');
  expect(fetcher.mock.calls.at(-1)?.[0]).toBe(failed?.[0]);
  expect(fetcher.mock.calls.at(-1)?.[1]).toMatchObject({ credentials: 'include' });
  expect(captured.action).toBe(action);
  expect((input as HTMLInputElement).value).toBe('Draft reason');
  status = 403;
  await click('Refresh');
  expect(container.querySelector('#price-reason')).toBeNull();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it('keeps a failed price preview error while the separate list recovers', async () => {
  let status = 200;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/review')
        ? Response.json({}, { status: 503 })
        : status === 200
          ? Response.json(priceState)
          : Response.json({}, { status })
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await proposal();
  const message = container.querySelector('[role="alert"]')!.textContent;
  status = 503;
  await click('Refresh');
  status = 200;
  await click('Try again');
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(message);
  expect((container.querySelector('#price-reason') as HTMLInputElement).value).toBe('Draft reason');
});

it('invalidates price confirmation and its publish key when the version changes while keeping drafts', async () => {
  let changed = false;
  const nextVersion = '88888888-8888-4888-8888-888888888888';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/review')) {
        const review = priceReview(JSON.parse(String(init?.body)));
        if (changed) review.data.calculation.versionId = nextVersion;
        return Response.json(review);
      }
      return Response.json({
        ...priceState,
        versionId: changed ? nextVersion : priceState.versionId,
      });
    })
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await proposal();
  await waitForPriceConfirmation();
  const oldKey = (captured.action!.body as { idempotencyKey: string }).idempotencyKey;
  changed = true;
  await click('Refresh');
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect((container.querySelector('#price-reason') as HTMLInputElement).value).toBe('Draft reason');
  await proposal();
  await waitForPriceConfirmation();
  expect((captured.action!.body as { idempotencyKey: string }).idempotencyKey).not.toBe(oldKey);
});

it('scope changes clear price drafts and block late previews for the old contract', async () => {
  const pending = deferred();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.endsWith('/review')
        ? pending.promise
        : Promise.resolve(
            Response.json({
              ...priceState,
              contractId: url.includes('/88888888-8888-4888-8888-888888888888/')
                ? '88888888-8888-4888-8888-888888888888'
                : changeContractId,
            })
          )
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await proposal();
  await set('electricity-price-contract', '88888888-8888-4888-8888-888888888888');
  await click('Open contract');
  await act(async () =>
    pending.resolve(
      Response.json(
        priceReview({
          reason: 'Draft reason',
          contractualBasis: 'Draft basis',
          effectiveFrom: '2026-10-06T08:30:00.000Z',
          percentageBps: '1000',
        })
      )
    )
  );
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect((container.querySelector('#price-reason') as HTMLInputElement).value).toBe('');
});

it('closes price finalization when fresh data removes the permission and keeps rows', async () => {
  let allowed = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        ...priceState,
        canPropose: false,
        canFinalize: allowed,
        adjustments: [priceRow],
      })
    )
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await click('Finalize and issue adjustment');
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  allowed = false;
  await click('Refresh');
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.textContent).toContain('Published tariff');
});

it('an obsolete price write cannot clear new drafts after permission recovery', async () => {
  let status = 200;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) =>
    url.endsWith('/review')
      ? Response.json(priceReview(JSON.parse(String(init?.body))))
      : status === 200
        ? Response.json(priceState)
        : Response.json({}, { status })
  );
  vi.stubGlobal('fetch', fetcher);
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityPriceAdjustmentsPage />
      </QueryProvider>
    )
  );
  await proposal();
  await waitForPriceConfirmation();
  const oldSuccess = captured.success!;
  expect(oldSuccess).toBeTypeOf('function');
  status = 403;
  await click('Refresh');
  status = 200;
  await click('Refresh');
  await set('price-reason', 'New authorized draft');
  const reads = fetcher.mock.calls.length;
  await act(async () => oldSuccess());
  expect((container.querySelector('#price-reason') as HTMLInputElement).value).toBe(
    'New authorized draft'
  );
  expect(fetcher.mock.calls.length).toBe(reads);
});
it('an obsolete increase write cannot reload a different queue view', async () => {
  const fetcher = vi.fn(async (url: string) =>
    url.endsWith('/review')
      ? Response.json(increaseReview('approve'))
      : Response.json({ requests: url.includes('expired') ? [] : [increaseRow], nextBefore: null })
  );
  vi.stubGlobal('fetch', fetcher);
  await act(async () =>
    root.render(
      <QueryProvider>
        <AdminElectricityIncreasesPage />
      </QueryProvider>
    )
  );
  await click('Preview approval');
  const oldSuccess = captured.success!;
  expect(oldSuccess).toBeTypeOf('function');
  await click('Expired');
  const reads = fetcher.mock.calls.length;
  await act(async () => oldSuccess());
  expect(fetcher.mock.calls.length).toBe(reads);
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});
