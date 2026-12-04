import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { approveVisibleConfirmation } from '../test/confirmation.js';
import { QueryProvider, QueryComponentProvider } from '../test/query-provider.js';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '@barghsa/i18n/app';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { SimpleElectricityOrderPage as Page } from './SimpleElectricityOrderPage.js';

const notices = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const navigate = vi.hoisted(() => vi.fn(async (_options: unknown) => {}));
const wizardNavigate = async (options: {
  to: string;
  search?: { step?: number };
  params?: unknown;
  replace?: boolean;
}) => {
  if (options.to === '/electricity/orders/new') {
    window.history[options.replace ? 'replaceState' : 'pushState'](
      {},
      '',
      `${options.to}?step=${options.search?.step}`
    );
  } else await navigate(options);
};
vi.mock('../lib/toast-api.js', () => ({ toast: notices }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  createFileRoute: () => (options: unknown) => ({ options }),
  useBlocker: () => ({ status: 'idle' }),
  useNavigate: () => wizardNavigate,
  useSearch: ({ select }: { select: (search: { step?: number }) => unknown }) => {
    const step = new URLSearchParams(window.location.search).get('step');
    return select(step === null ? {} : { step: Number(step) });
  },
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({ money: String, number: String, irrDigits: String }),
}));

const profileId = 'profile-1';
const product = {
  id: 'product-1',
  systemKey: 'thermal',
  status: 'active',
  title: { en: 'Grid electricity', fa: 'برق' },
  price: '250000',
  simpleOrderable: true,
  limits: { minKwh: '0', maxKwh: '0' },
};
const address = {
  id: 'address-1',
  profileId,
  provinceId: 'province-1',
  cityId: 'city-1',
  fullAddress: 'Existing address',
  postalCode: '1234567890',
  mainAddress: true,
};
const quote = {
  reviewDigest: 'a'.repeat(64),
  periodStart: '2026-09-26T20:30:00.000Z',
  periodEnd: '2026-10-03T20:30:00.000Z',
  durationHours: '168',
  totalKwh: '10',
  averagePowerKw: '0.05952381',
  greenRuleApplies: false,
  lines: [
    {
      productId: product.id,
      systemKey: 'thermal',
      quantityKwh: '10',
      unitPriceIrR: '250000',
      subtotalIrR: '2500000',
      discountIrR: '0',
      vatIrR: '0',
      totalIrR: '2500000',
    },
  ],
  subtotalIrR: '2500000',
  discountIrR: '0',
  vatIrR: '0',
  totalIrR: '2500000',
};
const saved = {
  orderId: '11111111-1111-4111-8111-111111111111',
  contractId: '22222222-2222-4222-8222-222222222222',
  invoiceId: '33333333-3333-4333-8333-333333333333',
  ...quote,
};
const periods = [
  { key: 'current_month', start: '2026-09-23T00:00:00.000Z', end: '2026-09-30T20:30:00.000Z' },
  { key: 'next_month', start: '2026-09-30T20:30:00.000Z', end: '2026-10-30T20:30:00.000Z' },
  { key: 'current_week', start: '2026-09-23T00:00:00.000Z', end: '2026-09-25T20:30:00.000Z' },
  { key: 'next_week', start: '2026-09-25T20:30:00.000Z', end: '2026-10-02T20:30:00.000Z' },
  { key: 'week_after_next', start: '2026-10-02T20:30:00.000Z', end: '2026-10-09T20:30:00.000Z' },
];
const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

let container: HTMLDivElement;
let root: Root;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let orderReply: () => Promise<Response>;
let draftReply: (input: typeof draft & { revision: string }) => Promise<Response>;
let draftRevision: string | null;
let previewReply: () => Promise<Response>;
let billDataReply: () => Promise<Response>;
let accountTimezone: string;
let catalogue: unknown;
let draft: { currentStep: number; data: Record<string, string> | null };

beforeEach(() => {
  accountTimezone = 'Asia/Tehran';
  document.documentElement.lang = 'en';
  window.history.replaceState({}, '', '/electricity/orders/new');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  catalogue = [product];
  draft = { currentStep: 1, data: null };
  draftRevision = null;
  orderReply = async () => response(saved, 201);
  draftReply = async (input) => response(input);
  previewReply = async () => response(quote);
  billDataReply = async () =>
    response({ available: false, reason: 'unconfigured', manualEntryAllowed: true });
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === '/api/user/settings/timezone') return response({ timezone: accountTimezone });
    if (url === '/api/profiles/verification-status')
      return response({
        activeProfileId: profileId,
        verificationRequired: true,
        isVerified: true,
      });
    if (url === '/api/products/electricity') return response(catalogue);
    if (url === `/api/profiles/${profileId}/addresses`) return response({ addresses: [address] });
    if (url === '/api/geography/provinces')
      return response([{ id: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' }]);
    if (url === `/api/geography/provinces/${address.provinceId}/cities`)
      return response([
        { id: address.cityId, provinceId: address.provinceId, nameFa: 'تهران', nameEn: 'Tehran' },
      ]);
    if (url === '/api/electricity/periods/simple') return response({ periods });
    if (url === `/api/electricity/drafts/simple/guarded?profileId=${profileId}`)
      return response({ ...draft, revision: draftRevision });
    if (url === '/api/electricity/drafts/simple/guarded' && init?.method === 'PUT') {
      expect(new Headers(init.headers).get('x-draft-revision')).toBe(draftRevision ?? 'initial');
      draft = JSON.parse(init.body as string);
      draftRevision = crypto.randomUUID();
      return draftReply({ ...draft, revision: draftRevision });
    }
    if (url === `/api/wallet/${profileId}`) return response({ balance: '500000', currency: 'IRR' });
    if (url.startsWith(`/api/electricity/bill-data/${profileId}`)) return billDataReply();
    if (url === '/api/electricity/preview/simple') return previewReply();
    if (url === '/api/electricity/orders/simple' && init?.method === 'POST') return orderReply();
    throw new Error(`Unexpected request: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const mount = async () => {
  await act(async () =>
    root.render(
      <QueryProvider>
        <Page />
      </QueryProvider>
    )
  );
  await act(async () => {
    await import('../components/SimpleElectricityReview.js');
  });
};
const submit = () =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.submit', 'en')
  )!;
const next = () =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.review', 'en')
  )!;
const advance = () => act(async () => next().click());
const orderCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/orders/simple');
async function fill(id: string, value: string) {
  const field = container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    `#${id}`
  )!;
  await act(async () => {
    const prototype = Object.getPrototypeOf(field);
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(
      new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })
    );
  });
}
const settlePreview = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });

it('keeps mixed-profile addresses out of simple checkout and recovers with an authorized list', async () => {
  const fallback = fetchMock.getMockImplementation()!;
  let addresses = [
    address,
    {
      ...address,
      id: 'foreign',
      profileId: 'another-profile',
      fullAddress: 'Private foreign street',
    },
  ];
  fetchMock.mockImplementation((url, init) =>
    String(url) === `/api/profiles/${profileId}/addresses`
      ? Promise.resolve(response({ addresses }))
      : fallback(url, init)
  );
  draft = { currentStep: 4, data: { period: 'next_week', totalKwh: '10' } };
  await mount();

  const error = [...container.querySelectorAll('[role="alert"]')].find((node) =>
    node.textContent?.includes(t('electricity.order.addressLoadFailed', 'en'))
  );
  expect(error).toBeDefined();
  expect(container.textContent).not.toContain('Private foreign street');
  expect(container.textContent).not.toContain(address.fullAddress);
  expect(next().disabled).toBe(true);
  addresses = [address];
  await act(async () => error!.querySelector('button')!.click());
  expect(container.textContent).toContain(address.fullAddress);
  expect(container.textContent).not.toContain('Private foreign street');
  expect(orderCalls()).toHaveLength(0);
  expect(
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        init?.method === 'PUT' || (init?.method === 'POST' && String(url).endsWith('/addresses'))
    )
  ).toEqual([]);
});

it.each([
  { currentStep: 4, data: null },
  { currentStep: 4, data: { period: 'next_week', totalKwh: 'bad' } },
  { currentStep: 4, data: { period: 'unknown', totalKwh: '10' } },
])('keeps simple checkout closed until a malformed saved draft is replaced %#', async (value) => {
  const fallback = fetchMock.getMockImplementation()!;
  let invalid = true;
  fetchMock.mockImplementation((url, init) =>
    invalid && String(url).includes('/drafts/simple/guarded?')
      ? Promise.resolve(response(value))
      : fallback(url, init)
  );
  await mount();
  const error = container.querySelector('[role="alert"]');
  expect(error?.textContent).toContain(simpleElectricityOrderText('draftLoadFailed', 'en'));
  expect(container.querySelector('nav')).toBeNull();
  const retry = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.retry', 'en')
  )!;
  invalid = false;
  await act(async () => retry.click());
  expect(container.querySelector('#electricity-period')).not.toBeNull();
  expect(orderCalls()).toHaveLength(0);
});

it('shows manual entry, period dates and the server price before one submission', async () => {
  previewReply = async () =>
    response({
      ...quote,
      contractTemplate: {
        name: 'Electricity agreement',
        versionNumber: 2,
        text: 'Agreement for Buyer: 2500000 IRR.',
      },
    });
  await mount();
  expect(container.textContent).toContain(product.title.en);
  await fill('electricity-period', 'next_week');
  expect(container.textContent).toContain(t('electricity.order.manualQuantity', 'en'));
  await fill('electricity-kwh', '10');
  await settlePreview();
  expect(container.textContent).toContain('2500000');
  expect(container.textContent).toContain(t('electricity.order.giftCode', 'en'));
  expect(container.querySelector('#electricity-kwh')).not.toBeNull();
  expect(container.textContent).toContain(address.fullAddress);
  await advance();
  expect(window.location.search).toBe('?step=2');
  await approveVisibleConfirmation();
  expect(submit().disabled).toBe(false);
  const price = container.querySelector('[data-review-section="price"]');
  expect(price?.querySelector('dl dt')?.textContent).toBe(t('electricity.order.total', 'en'));
  expect(price?.querySelector('dl dd')?.textContent).toContain('2500000');
  expect(container.textContent).toContain('Electricity agreement · Template version 2');
  expect(container.textContent).toContain('Agreement for Buyer: 2500000 IRR.');
  let complete!: (value: Response) => void;
  orderReply = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  await approveVisibleConfirmation();
  await act(async () => {
    submit().click();
    submit().click();
  });
  expect(orderCalls()).toHaveLength(1);
  const sent = JSON.parse(orderCalls()[0]![1]!.body as string);
  expect(sent).toMatchObject({
    profileId,
    period: 'next_week',
    totalKwh: '10',
    expectedQuoteDigest: quote.reviewDigest,
    address: {
      provinceId: address.provinceId,
      cityId: address.cityId,
      fullAddress: address.fullAddress,
      postalCode: address.postalCode,
    },
  });
  expect(sent.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  await act(async () => complete(response(saved, 201)));
  expect(container.textContent).toContain(t('electricity.order.success.title', 'en'));
  expect(container.querySelector(`a[href="/invoices/${saved.invoiceId}"]`)).not.toBeNull();
  expect(navigate).toHaveBeenCalledWith({
    to: '/electricity/orders/$orderId',
    params: { orderId: saved.orderId },
  });
});

it('cancels an inline address edit without changing the selected verified address', async () => {
  draft = { currentStep: 4, data: { period: 'next_week', totalKwh: '10' } };
  await mount();
  const button = (key: string) =>
    [...container.querySelectorAll('button')].find((node) => node.textContent === t(key, 'en'))!;
  const add = 'electricity.order.addNewAddress';
  await act(async () => button(add).click());
  await fill('order-address-fullAddress', 'Unsaved address');
  await act(async () => button('electricity.order.cancel').click());
  expect(container.textContent).toContain(address.fullAddress);
  expect(
    container.querySelector<HTMLInputElement>('[role="radiogroup"] input[type="radio"]:checked')
      ?.value
  ).toBe(address.id);
  await act(async () => button(add).click());
  expect(container.querySelector<HTMLTextAreaElement>('#order-address-fullAddress')?.value).toBe(
    ''
  );
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  expect(orderCalls()).toHaveLength(0);
});

it('requires the applied gift code and its reviewed discount before advancing from delivery', async () => {
  draft = { currentStep: 4, data: { period: 'next_week', totalKwh: '10' } };
  await mount();
  await settlePreview();
  await fill('electricity-gift', ' OWNER-GIFT ');
  expect(next().disabled).toBe(true);
  const apply = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.applyGift', 'en')
  )!;
  previewReply = async () =>
    response({
      ...quote,
      lines: [{ ...quote.lines[0], discountIrR: '250000', totalIrR: '2250000' }],
      discountIrR: '250000',
      totalIrR: '2250000',
    });
  await act(async () => apply.click());
  await settlePreview();
  const preview = fetchMock.mock.calls
    .filter(([url]) => url === '/api/electricity/preview/simple')
    .at(-1);
  expect(JSON.parse(String(preview?.[1]?.body))).toMatchObject({ giftCode: 'OWNER-GIFT' });
  expect(container.querySelector('aside dl')?.textContent).toContain(
    t('electricity.order.discount', 'en')
  );
  expect(container.querySelector('aside dl')?.textContent).toContain('250000');
  expect(next().disabled).toBe(false);
  expect(orderCalls()).toHaveLength(0);
});

it('retries an unavailable estimate without clearing a manual quantity', async () => {
  accountTimezone = 'America/New_York';
  await mount();
  expect(container.textContent).toContain(t('electricity.order.manualQuantity', 'en'));
  await fill('electricity-kwh', '10');
  billDataReply = async () =>
    response({
      available: true,
      suggestedKwh: '24',
      dataSource: 'configured_bill_provider',
      dataPeriod: {
        start: '2026-09-20T00:00:00Z',
        end: '2026-09-21T00:00:00Z',
      },
      dataTimestamp: '2026-09-20T23:00:00Z',
      coverage: 0.75,
      manualEntryAllowed: true,
    });
  const retry = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.retryBillData', 'en')
  )!;
  await approveVisibleConfirmation();
  await act(async () => retry.click());
  expect(container.querySelector<HTMLInputElement>('#electricity-kwh')?.value).toBe('10');
  expect(container.textContent).toContain('Bill consumption data');
  expect(container.textContent).toContain('75% data coverage');
  expect(container.textContent).toContain('This is an estimate; you can change it.');
  expect(container.textContent).not.toContain('configured_bill_provider');
  const expectedTimestamp = new Intl.DateTimeFormat('en-US', {
    timeZone: accountTimezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date('2026-09-20T23:00:00Z'));
  expect(container.querySelector('time[datetime="2026-09-20T23:00:00Z"]')?.textContent).toBe(
    expectedTimestamp
  );
  expect(
    fetchMock.mock.calls.filter(([url]) =>
      String(url).startsWith(`/api/electricity/bill-data/${profileId}`)
    )
  ).toHaveLength(2);
});

it('shows the exact mandatory green limit conflict and blocks checkout', async () => {
  previewReply = async () =>
    response(
      {
        error: 'ELECTRICITY_QUOTE_INVALID',
        details: [{ code: 'PRODUCT_MAX_KWH', systemKey: 'green', requiredKwh: '5', limitKwh: '4' }],
      },
      400
    );
  await mount();
  await fill('electricity-kwh', '100');
  await settlePreview();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'The order needs 5 kWh of Green electricity. The limit is 4 kWh.'
  );
  expect(next().disabled).toBe(true);
  expect(orderCalls()).toHaveLength(0);
});

it('retries a failed submission with the same idempotency key', async () => {
  await mount();
  await fill('electricity-kwh', '10');
  await settlePreview();
  await advance();
  orderReply = async () => {
    throw new TypeError('offline');
  };
  await approveVisibleConfirmation();
  await act(async () => submit().click());
  const first = JSON.parse(orderCalls()[0]![1]!.body as string);
  expect(submit().disabled).toBe(true);
  expect(container.textContent).toContain(t('electricity.order.unconfirmed', 'en'));
  const retry = () =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('electricity.order.retrySubmission', 'en')
    )!;
  let release!: (value: unknown) => void;
  const stalled = response(saved, 201);
  stalled.json = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  orderReply = async () => stalled;
  vi.useFakeTimers();
  try {
    await act(async () => retry().click());
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(orderCalls()[1]![1]!.signal?.aborted).toBe(true);
    expect(retry().disabled).toBe(false);
    await act(async () => release(saved));
    expect(navigate).not.toHaveBeenCalled();
    expect(orderCalls()).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
  orderReply = async () => response(saved, 201);
  draftReply = async (input) => response(input);
  await act(async () => retry().click());
  const second = JSON.parse(orderCalls()[1]![1]!.body as string);
  expect(second.idempotencyKey).toBe(first.idempotencyKey);
  expect(orderCalls().map(([, options]) => options!.body)).toEqual(
    Array(3).fill(orderCalls()[0]![1]!.body)
  );
  expect(container.textContent).toContain(t('electricity.order.success.title', 'en'));
});

it('blocks submission when the thermal product is unavailable', async () => {
  catalogue = [{ ...product, id: null, title: null, status: 'missing', simpleOrderable: false }];
  await mount();
  expect(container.textContent).toContain(
    simpleElectricityOrderText('standardSupplyUnavailable', 'en')
  );
  expect(container.querySelector('a[href="/electricity/orders/new/advanced"]')).not.toBeNull();
  expect(container.querySelector('#electricity-kwh')).toBeNull();
  expect(next()).toBeUndefined();
  expect(orderCalls()).toHaveLength(0);
});

it('asks for a replacement period when the saved period is no longer offered', async () => {
  const fallback = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    url === '/api/electricity/periods/simple'
      ? Promise.resolve(response({ periods: periods.filter(({ key }) => key !== 'next_week') }))
      : fallback(url, init)
  );
  draft = { currentStep: 5, data: { period: 'next_week', totalKwh: '10', addressId: address.id } };
  window.history.replaceState({}, '', '?step=2');
  await mount();
  expect(new URLSearchParams(window.location.search).get('step')).toBe('1');
  const periodPicker = container.querySelector<HTMLSelectElement>('#electricity-period');
  expect(periodPicker?.value).toBe('');
  expect(document.activeElement).toBe(periodPicker);
  expect(container.textContent).toContain(simpleElectricityOrderText('replacePeriod', 'en'));
  expect(container.querySelector<HTMLInputElement>('#electricity-kwh')?.value).toBe('10');
  expect(next().disabled).toBe(true);
  expect(draft.data?.period).toBe('next_week');

  await fill('electricity-period', 'week_after_next');
  await settlePreview();
  expect(next().disabled).toBe(false);
  await advance();
  expect(draft).toMatchObject({
    currentStep: 5,
    data: { period: 'week_after_next', totalKwh: '10', addressId: address.id },
  });
  expect(orderCalls()).toHaveLength(0);
});

it('resumes saved period and quantity after remounting the page', async () => {
  await mount();
  await fill('electricity-period', 'next_week');
  await fill('electricity-kwh', '10');
  await settlePreview();
  await advance();
  expect(draft).toMatchObject({ currentStep: 5, data: { period: 'next_week', totalKwh: '10' } });
  expect(new URLSearchParams(window.location.search).get('step')).toBe('2');
  await act(async () =>
    root.render(
      <QueryProvider>
        <Page key="resumed" />
      </QueryProvider>
    )
  );
  expect(container.textContent).toContain(t('electricity.order.step3', 'en'));
  await settlePreview();
  expect(container.textContent).toContain('2500000');
});

it('saves an unfinished first step and restores it from a direct URL', async () => {
  await mount();
  await fill('electricity-period', 'next_week');
  const save = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.saveDraft', 'en')
  )!;
  await approveVisibleConfirmation();
  await act(async () => save.click());
  expect(draft).toMatchObject({ currentStep: 1, data: { period: 'next_week' } });
  window.history.replaceState({}, '', '?step=1');
  await act(async () =>
    root.render(
      <QueryProvider>
        <Page key="direct-link" />
      </QueryProvider>
    )
  );
  expect(container.querySelector<HTMLSelectElement>('#electricity-period')?.value).toBe(
    'next_week'
  );
});

it('keeps the current fields when the server confirms a different saved quantity', async () => {
  draft = { currentStep: 2, data: { period: 'next_week', totalKwh: '10' } };
  draftReply = async (input) => response({ ...input, data: { ...input.data, totalKwh: '11' } });
  await mount();
  await settlePreview();
  expect(next().disabled).toBe(false);
  await advance();
  expect(
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/drafts/simple/guarded')
  ).toHaveLength(1);
  expect(window.location.search).toBe('?step=1');
  expect(container.querySelector<HTMLInputElement>('#electricity-kwh')?.value).toBe('10');
  expect(
    [...container.querySelectorAll('[role=alert]')].map((alert) => alert.textContent)
  ).toContain(confirmationText('unconfirmed', 'en'));
  expect(notices.error).not.toHaveBeenCalled();
});

it('freezes the draft snapshot and sends one save until confirmation arrives', async () => {
  draft = { currentStep: 2, data: { period: 'next_week', totalKwh: '10' } };
  let finish!: (value: Response) => void;
  draftReply = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await mount();
  await settlePreview();
  await approveVisibleConfirmation();
  await act(async () => {
    next().click();
    next().click();
  });
  expect(
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/drafts/simple/guarded')
  ).toHaveLength(1);
  expect(container.querySelector('fieldset')?.disabled).toBe(true);
  await act(async () => finish(response({ ...draft, revision: draftRevision })));
  expect(window.location.search).toBe('?step=2');
});

it('retains the submission key when a success response has invalid order references', async () => {
  draft = { currentStep: 5, data: { period: 'next_week', totalKwh: '10' } };
  orderReply = async () => response({ ...saved, contractId: '' }, 201);
  await mount();
  await settlePreview();
  await approveVisibleConfirmation();
  await act(async () => submit().click());
  expect(navigate).not.toHaveBeenCalled();
  expect(submit().disabled).toBe(true);
  const first = JSON.parse(orderCalls()[0]![1]!.body as string);
  orderReply = async () => response(saved, 201);
  const retry = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.retrySubmission', 'en')
  )!;
  expect(retry.disabled).toBe(false);
  await act(async () => retry.click());
  const second = JSON.parse(orderCalls()[1]![1]!.body as string);
  expect(second.idempotencyKey).toBe(first.idempotencyKey);
  expect(navigate).toHaveBeenCalledWith({
    to: '/electricity/orders/$orderId',
    params: { orderId: saved.orderId },
  });
});

it('ignores a draft acknowledgement after the order form has unmounted', async () => {
  draft = { currentStep: 2, data: { period: 'next_week', totalKwh: '10' } };
  let finish!: (value: Response) => void;
  draftReply = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await mount();
  await settlePreview();
  await approveVisibleConfirmation();
  await act(async () => next().click());
  expect(
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/drafts/simple/guarded')
  ).toHaveLength(1);
  await act(async () => root.render(null));
  await act(async () => finish(response({ ...draft, revision: draftRevision })));
  expect(window.location.search).toBe('?step=1');
  expect(navigate).not.toHaveBeenCalled();
});

async function openFundingReview() {
  await mount();
  await fill('electricity-period', 'next_week');
  await fill('electricity-kwh', '10');
  await settlePreview();
  await advance();
}

it('keeps the simple financial review and named delivery profile after a definitive order rejection', async () => {
  catalogue = [{ ...product, limits: { minKwh: '5', maxKwh: '15' } }];
  const fallback = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    String(url) === '/api/profiles/verification-status'
      ? Promise.resolve(
          response({
            activeProfileId: profileId,
            activeProfileName: ' Delivery owner ',
            verificationRequired: true,
            isVerified: true,
          })
        )
      : fallback(url, init)
  );
  orderReply = async () => response({}, 422);
  await openFundingReview();
  await approveVisibleConfirmation();
  await act(async () => submit().click());
  expect(orderCalls()).toHaveLength(1);
  expect(notices.error).toHaveBeenCalledWith(t('electricity.order.error.create', 'en'));
  expect(container.querySelector('[data-review-section=profile] dd')?.textContent).toBe(
    'Delivery owner'
  );
  expect(container.querySelector('[data-review-section=quantity]')?.textContent).toContain(
    '0.05952381 kW'
  );
  expect(container.textContent).toContain(address.fullAddress);
  expect(container.textContent).not.toContain(t('electricity.order.retrySubmission', 'en'));
  expect(navigate).not.toHaveBeenCalled();
});

it.each([9007199254740992, '9007199254740993123456'])(
  'electricity funding preview preserves decimal-string money and refuses numeric JSON %s',
  async (balance) => {
    const previous = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      String(url) === `/api/wallet/${profileId}`
        ? Promise.resolve(response({ balance, currency: 'IRR' }))
        : previous(url, init)
    );
    await openFundingReview();
    if (typeof balance === 'number')
      expect(container.textContent).toContain(t('electricity.order.walletUnavailable', 'en'));
    else expect(container.textContent).toContain(balance);
    expect(orderCalls()).toHaveLength(0);
  }
);
it('electricity funding preview cancels pending wallet bytes on unmount without submitting an order', async () => {
  const previous = fetchMock.getMockImplementation()!;
  let signal!: AbortSignal, finish!: (value: unknown) => void;
  fetchMock.mockImplementation(async (url, init) => {
    if (String(url) !== `/api/wallet/${profileId}`) return previous(url, init);
    signal = init!.signal as AbortSignal;
    const result = response({});
    result.json = () =>
      new Promise((done) => {
        finish = done;
      });
    return result;
  });
  await openFundingReview();
  expect(signal.aborted).toBe(false);
  const before = fetchMock.mock.calls.filter(
    ([url]) => String(url) === `/api/wallet/${profileId}`
  ).length;
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  expect(
    fetchMock.mock.calls.filter(([url]) => String(url) === `/api/wallet/${profileId}`)
  ).toHaveLength(before);
  await act(async () => root.render(<QueryProvider>{null}</QueryProvider>));
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ balance: '999999999999999999', currency: 'IRR' }));
  expect(orderCalls()).toHaveLength(0);
});

it.each([
  '/api/profiles/verification-status',
  '/api/products/electricity',
  `/api/profiles/${profileId}/addresses`,
  '/api/electricity/periods/simple',
  `/api/electricity/bill-data/${profileId}?period=current_month`,
  `/api/electricity/drafts/simple/guarded?profileId=${profileId}`,
])('cancels pending intake bytes for %s on page-only removal', async (path) => {
  const previous = fetchMock.getMockImplementation()!;
  let signal!: AbortSignal, finish!: (value: unknown) => void;
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input) === path) {
      signal = init!.signal as AbortSignal;
      return {
        ok: true,
        status: 200,
        json: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      } as Response;
    }
    return previous(input, init);
  });
  await mount();
  expect(finish).toBeDefined();
  expect(signal.aborted).toBe(false);
  const count = fetchMock.mock.calls.filter(([url]) => String(url) === path).length;
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  expect(fetchMock.mock.calls.filter(([url]) => String(url) === path)).toHaveLength(count);
  await act(async () => root.render(<QueryProvider>{null}</QueryProvider>));
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ private: 'obsolete private data' }));
  expect(container.textContent).toBe('');
  expect(orderCalls()).toHaveLength(0);
});
it.each(['/api/profiles/verification-status', '/api/products/electricity'])(
  'refuses old account %s bytes after replacement under a stable query client',
  async (path) => {
    const previous = fetchMock.getMockImplementation()!;
    let first = true,
      signal!: AbortSignal,
      finish!: (value: unknown) => void;
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input) === path && first) {
        first = false;
        signal = init!.signal as AbortSignal;
        return {
          ok: true,
          status: 200,
          json: () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        } as Response;
      }
      return previous(input, init);
    });
    const actor = async (id: string) =>
      act(async () =>
        root.render(
          <QueryComponentProvider>
            <AccountUserProvider value={id}>
              <Page />
            </AccountUserProvider>
          </QueryComponentProvider>
        )
      );
    await actor('buyer');
    expect(signal.aborted).toBe(false);
    await actor('replacement');
    expect(signal.aborted).toBe(true);
    await act(async () =>
      finish(
        path.includes('verification')
          ? {
              activeProfileId: 'old-private-profile',
              verificationRequired: false,
              isVerified: true,
              activeProfileName: 'Private obsolete',
            }
          : [{ ...product, title: { en: 'Private obsolete', fa: 'Private obsolete' } }]
      )
    );
    expect(container.textContent).not.toContain('Private obsolete');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('old-private-profile'))).toBe(
      false
    );
    expect(orderCalls()).toHaveLength(0);
  }
);
