import { simpleElectricityOrderText } from '@barghsa/i18n/simple-electricity-order';
import { approveVisibleConfirmation } from '../test/confirmation.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { t } from '@barghsa/i18n/app';
import { AdvancedElectricityOrderPage } from './AdvancedElectricityOrderPage.js';
import { toast } from '../lib/toast-api.js';

const blockerConfig = vi.hoisted(() => ({
  current: null as null | {
    shouldBlockFn: (locations: {
      current: { pathname: string };
      next: { pathname: string };
    }) => boolean;
    enableBeforeUnload: () => boolean;
  },
}));
const navigateMock = vi.hoisted(() => vi.fn(async (_options: unknown) => {}));
const wizardNavigate = async (options: {
  to: string;
  search?: { step?: number };
  params?: unknown;
  replace?: boolean;
}) => {
  if (options.to === '/electricity/orders/new/advanced') {
    window.history[options.replace ? 'replaceState' : 'pushState'](
      {},
      '',
      `${options.to}?step=${options.search?.step}`
    );
  } else await navigateMock(options);
};
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => wizardNavigate,
  useBlocker: (options: NonNullable<typeof blockerConfig.current>) => {
    blockerConfig.current = options;
    return { status: 'idle' };
  },
  useSearch: ({ select }: { select: (search: { step?: number }) => unknown }) => {
    const step = new URLSearchParams(window.location.search).get('step');
    return select(step === null ? {} : { step: Number(step) });
  },
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: () => ({ money: String, number: String, irrDigits: String }),
}));

const profileId = 'profile-1';
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const catalogue = (['thermal', 'green', 'free_market', 'energy_saving'] as const).map(
  (systemKey) => ({
    id: systemKey,
    systemKey,
    title: { en: systemKey },
    description: null,
    price: '100',
    status: 'active',
    orderable: true,
    simpleOrderable: systemKey === 'thermal',
    simpleOrderBlockReasons: [],
    limits: { minKwh: '0', maxKwh: '0' },
  })
);

let root: Root;
let container: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let step: number;
let quantities: Record<string, string>;
let bootstrapLoadFailures: number;
let draftLoadFailures: number;
let draftRevision: string | null;
let draftReply: (input: object) => Promise<Response>;
let orderReply: (() => Promise<Response>) | null;
let savedStepOverride: number | null;
let quoteSuccess: boolean;
let contractTemplate: { name: string; versionNumber: number; text: string } | null;
let orderConflict: boolean;
let giftCode: string;
let addresses: Array<{
  id: string;
  profileId: string;
  provinceId: string;
  cityId: string;
  fullAddress: string;
  postalCode: string;
  mainAddress: boolean;
}>;
let quoteErrorDetails: Array<{
  code: string;
  systemKey?: string;
  requiredKwh?: string;
  limitKwh?: string;
}>;

beforeEach(() => {
  draftRevision = null;
  window.history.replaceState({}, '', '/electricity/orders/new/advanced');
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  navigateMock.mockReset();
  step = 2;
  quantities = { thermal: '0', green: '10', free_market: '0', energy_saving: '0' };
  bootstrapLoadFailures = 0;
  draftLoadFailures = 0;
  savedStepOverride = null;
  draftReply = async (input) => reply(input);
  orderReply = null;
  quoteSuccess = false;
  contractTemplate = null;
  orderConflict = false;
  giftCode = '';
  addresses = [];
  quoteErrorDetails = [
    { code: 'PRODUCT_MAX_KWH', systemKey: 'green', requiredKwh: '5', limitKwh: '4' },
  ];
  const startAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const endAt = new Date(Date.now() + 10 * 86_400_000).toISOString();
  fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === '/api/profiles/verification-status')
      return reply({ activeProfileId: profileId, verificationRequired: true, isVerified: true });
    if (url === '/api/products/electricity') {
      if (bootstrapLoadFailures > 0) {
        bootstrapLoadFailures -= 1;
        return reply({ error: 'Unavailable' }, 503);
      }
      return reply(catalogue);
    }
    if (url === '/api/electricity/periods/advanced')
      return reply({
        limits: { leadTimeDays: 0, maxContractDuration: 24 },
        mandatoryGreenEnabled: true,
      });
    if (url === `/api/profiles/${profileId}/addresses`) return reply({ addresses });
    if (url === `/api/electricity/drafts/advanced/guarded?profileId=${profileId}`) {
      if (draftLoadFailures > 0) {
        draftLoadFailures -= 1;
        return reply({ error: 'Unavailable' }, 503);
      }
      return reply({
        currentStep: step,
        data: { startAt, endAt, quantities, giftCode },
        revision: draftRevision,
      });
    }
    if (url === '/api/electricity/drafts/advanced/guarded') {
      const saved = JSON.parse((init?.body as string) ?? '{}') as {
        currentStep: number;
      };
      expect(new Headers(init?.headers).get('x-draft-revision')).toBe(draftRevision ?? 'initial');
      const revision = crypto.randomUUID();
      if (savedStepOverride === null) draftRevision = revision;
      return draftReply({
        ...saved,
        currentStep: savedStepOverride ?? saved.currentStep,
        revision,
      });
    }
    if (url === '/api/electricity/preview/advanced')
      return quoteSuccess
        ? reply({
            reviewDigest: 'review-1',
            contractTemplate,
            periodStart: startAt,
            periodEnd: endAt,
            durationHours: '192',
            totalKwh: '100',
            averagePowerKw: '0.52',
            greenRuleApplies: false,
            mandatoryGreenEnabled: true,
            walletBalanceIrR: '1000',
            lines: [
              {
                systemKey: 'thermal',
                quantityKwh: '100',
                unitPriceIrR: '100',
                subtotalIrR: '10000',
                discountIrR: '1000',
                vatIrR: '900',
                totalIrR: '9900',
              },
            ],
            subtotalIrR: '10000',
            discountIrR: '1000',
            vatIrR: '900',
            totalIrR: '9900',
          })
        : reply(
            {
              error: 'ELECTRICITY_QUOTE_INVALID',
              details: quoteErrorDetails,
            },
            400
          );
    if (url === '/api/electricity/orders/advanced' && init?.method === 'POST')
      return orderReply
        ? orderReply()
        : orderConflict
          ? reply({ message: 'Changed' }, 409)
          : reply(
              {
                orderId: '11111111-1111-4111-8111-111111111111',
                contractId: '22222222-2222-4222-8222-222222222222',
                invoiceId: '33333333-3333-4333-8333-333333333333',
              },
              201
            );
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
  vi.restoreAllMocks();
});

const mount = () => act(async () => root.render(<AdvancedElectricityOrderPage />));
const settlePreview = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
  });

it('retains the selected native address radio across form rerenders', async () => {
  step = 4;
  addresses = ['address-1', 'address-2'].map((id, index) => ({
    id,
    profileId,
    provinceId: 'province-1',
    cityId: 'city-1',
    fullAddress: `Saved Street ${index}`,
    postalCode: '1234567890',
    mainAddress: index === 0,
  }));
  await mount();
  const choices = Array.from(
    container.querySelectorAll<HTMLInputElement>('input[name="addressId"]')
  );
  expect(choices.map((choice) => choice.value)).toEqual(['address-1', 'address-2']);
  expect(choices[0]?.checked).toBe(true);
  await approveVisibleConfirmation();
  await act(async () => choices[1]!.click());
  await mount();
  expect(choices[0]?.checked).toBe(false);
  expect(choices[1]?.checked).toBe(true);
});

it('ignores a restored manual green amount when the mandatory rule locks green', async () => {
  await mount();
  await settlePreview();
  expect(container.querySelector<HTMLInputElement>('#advanced-green')?.value).toBe('0');
  expect(container.querySelector<HTMLInputElement>('#advanced-green')?.disabled).toBe(true);
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/electricity/preview/advanced')).toBe(
    false
  );
  const next = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.next', 'en')
  )!;
  expect(next.disabled).toBe(false);
  await act(async () => next.click());
  expect(container.querySelector('#advanced-thermal')?.getAttribute('aria-invalid')).toBe('true');
  expect(step).toBe(2);
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/electricity/preview/advanced')).toBe(
    false
  );
});

it('shows a quote conflict without a permanent loading message', async () => {
  step = 3;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  await mount();
  await settlePreview();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'The order needs 5 kWh of Green electricity. The limit is 4 kWh.'
  );
  expect(container.textContent).not.toContain('Calculating price');
});

it('shows a support path when required electricity supply is unavailable', async () => {
  step = 3;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteErrorDetails = [{ code: 'PRODUCT_UNAVAILABLE', systemKey: 'thermal' }];
  await mount();
  await settlePreview();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    'Ordering this product is temporarily unavailable.'
  );
  expect(container.querySelector('a[href="/support"]')?.textContent).toBe('Contact support');
});

it('keeps an unavailable draft closed until a retry restores the saved step', async () => {
  draftLoadFailures = 1;
  await mount();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    simpleElectricityOrderText('draftLoadFailed', 'en')
  );
  expect(container.querySelector('nav')).toBeNull();

  const retry = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.retry', 'en')
  );
  await approveVisibleConfirmation();
  await act(async () => retry?.click());
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepProducts', 'en')
  );
});

it('retries initial order context before opening the wizard', async () => {
  bootstrapLoadFailures = 1;
  await mount();
  expect(container.querySelector('nav')).toBeNull();
  const retry = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.retry', 'en')
  );
  await approveVisibleConfirmation();
  await act(async () => retry?.click());
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepProducts', 'en')
  );
});

it.each([
  ['/api/profiles/verification-status', {}, 200],
  ['/api/profiles/verification-status', {}, 401],
  ['/api/products/electricity', {}, 200],
  ['/api/products/electricity', [], 200],
  [
    '/api/products/electricity',
    [{ ...catalogue[0], title: { en: { private: 'Malformed title' } } }, ...catalogue.slice(1)],
    200,
  ],
  ['/api/products/electricity', [{ ...catalogue[0], limits: null }, ...catalogue.slice(1)], 200],
  ['/api/electricity/periods/advanced', {}, 200],
  ['/api/electricity/periods/advanced', {}, 503],
] as const)('blocks malformed or failed advanced setup at %s (%#)', async (path, body, status) => {
  const fallback = fetchMock.getMockImplementation()!;
  let invalid = true;
  fetchMock.mockImplementation((url, init) =>
    invalid && String(url) === path ? Promise.resolve(reply(body, status)) : fallback(url, init)
  );
  await mount();
  const error = container.querySelector('[role="alert"]');
  expect(error?.textContent).toContain(simpleElectricityOrderText('draftLoadFailed', 'en'));
  expect(container.querySelector('nav')).toBeNull();
  invalid = false;
  await act(async () => error!.querySelector('button')!.click());
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepProducts', 'en')
  );
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
});

it.each([
  ['missing draft', null],
  ['invalid step', { currentStep: 6, data: null }],
  ['missing saved fields', { currentStep: 4, data: null }],
  ['invalid field container', { currentStep: 2, data: [] }],
  ['invalid quantities', { currentStep: 2, data: { quantities: [] } }],
  ['unknown product', { currentStep: 2, data: { quantities: { foreign: '10' } } }],
  ['non-numeric quantity', { currentStep: 2, data: { quantities: { thermal: 'bad' } } }],
  ['invalid start date', { currentStep: 2, data: { quantities: {}, startAt: 'invalid' } }],
  ['invalid gift code', { currentStep: 2, data: { quantities: {}, giftCode: 12 } }],
  ['invalid address ID', { currentStep: 2, data: { quantities: {}, addressId: 34 } }],
] as const)('requires a fresh valid advanced draft after %s', async (_case, value) => {
  const fallback = fetchMock.getMockImplementation()!;
  let invalid = true;
  fetchMock.mockImplementation((url, init) =>
    invalid && String(url).includes('/drafts/advanced/guarded?')
      ? Promise.resolve(reply(value))
      : fallback(url, init)
  );
  await mount();
  const error = container.querySelector('[role="alert"]');
  expect(error?.textContent).toContain(simpleElectricityOrderText('draftLoadFailed', 'en'));
  expect(container.querySelector('nav')).toBeNull();
  invalid = false;
  await act(async () => error!.querySelector('button')!.click());
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepProducts', 'en')
  );
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
});

it('keeps mixed-profile addresses out of advanced checkout and recovers with an authorized list', async () => {
  step = 4;
  const owned = {
    id: 'address-1',
    profileId,
    provinceId: 'province-1',
    cityId: 'city-1',
    fullAddress: 'Owned advanced address',
    postalCode: '1234567890',
    mainAddress: true,
  };
  addresses = [
    owned,
    {
      ...owned,
      id: 'foreign',
      profileId: 'another-profile',
      fullAddress: 'Private foreign street',
    },
  ];
  await mount();

  const error = container.querySelector('[role="alert"]');
  expect(error?.textContent).toContain(simpleElectricityOrderText('draftLoadFailed', 'en'));
  expect(container.querySelector('nav')).toBeNull();
  expect(container.textContent).not.toContain('Private foreign street');
  expect(container.textContent).not.toContain(owned.fullAddress);
  addresses = [owned];
  await act(async () => error!.querySelector('button')!.click());
  expect(container.textContent).toContain(owned.fullAddress);
  expect(container.textContent).not.toContain('Private foreign street');
  expect(
    fetchMock.mock.calls.filter(
      ([url, init]) =>
        init?.method === 'PUT' ||
        (init?.method === 'POST' && /\/(?:orders\/advanced|addresses)$/.test(String(url)))
    )
  ).toEqual([]);
});

it('explains an empty saved-address list before adding a delivery address', async () => {
  step = 4;
  await mount();
  expect(container.querySelector('[role="status"]')?.textContent).toBe(
    t('electricity.order.noAddresses', 'en')
  );
  expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toContain(
    t('electricity.order.addAddress', 'en')
  );
  expect(container.querySelector('[role="radiogroup"]')).toBeNull();
});

it('opens a new advanced checkout without inventing a saved period or quantity', async () => {
  const fallback = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url, init) =>
    String(url).includes('/drafts/advanced/guarded?')
      ? Promise.resolve(reply({ currentStep: 1, data: null, revision: null }))
      : fallback(url, init)
  );
  await mount();
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepDates', 'en')
  );
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/preview/advanced'))).toBe(
    false
  );
});

it.each(['DRAFT', 'SUSPENDED', 'ACTIVE'] as const)(
  'keeps the advanced checkout closed for an ineligible %s profile',
  async (profileStatus) => {
    const fallback = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url, init) =>
      String(url) === '/api/profiles/verification-status'
        ? Promise.resolve(
            reply({
              activeProfileId: profileId,
              activeProfileName: 'Verified owner',
              profileStatus,
              verificationRequired: true,
              isVerified: false,
            })
          )
        : fallback(url, init)
    );
    await mount();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      t('electricity.order.verificationRequired', 'en')
    );
    expect(container.querySelector('nav')).toBeNull();
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === 'POST' || init?.method === 'PUT')
    ).toBe(false);
  }
);

async function retryReviewedDraft() {
  const action = (label: string) =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === label)!;
  await act(async () => action('Check current status').click());
  await act(async () => action('Retry the reviewed draft change').click());
}

it('does not advance until the server confirms the saved step', async () => {
  step = 1;
  quantities = { thermal: '0', green: '0', free_market: '0', energy_saving: '0' };
  savedStepOverride = 1;
  await mount();

  const next = () =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('electricity.order.next', 'en')
    );
  await approveVisibleConfirmation();
  await act(async () => next()?.click());
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepDates', 'en')
  );
  expect(
    fetchMock.mock.calls.some(([url]) => url === '/api/electricity/drafts/advanced/guarded')
  ).toBe(true);

  savedStepOverride = null;
  await retryReviewedDraft();
  expect(container.querySelector('li[aria-current="step"]')?.textContent).toContain(
    t('electricity.advanced.stepProducts', 'en')
  );
});

it('saves the address step before opening address settings', async () => {
  step = 4;
  savedStepOverride = 3;
  await mount();

  const gift = container.querySelector<HTMLInputElement>('#advanced-gift')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(gift, 'POWER');
    gift.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const locations = {
    current: { pathname: '/electricity/orders/new/advanced' },
    next: { pathname: '/settings/addresses' },
  };
  expect(blockerConfig.current!.shouldBlockFn(locations)).toBe(true);
  navigateMock.mockImplementation(async () => {
    expect(blockerConfig.current!.shouldBlockFn(locations)).toBe(false);
    expect(blockerConfig.current!.enableBeforeUnload()).toBe(false);
  });
  const addAddress = () =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('electricity.order.addAddress', 'en')
    );
  await approveVisibleConfirmation();
  await act(async () => addAddress()?.click());
  expect(navigateMock).not.toHaveBeenCalled();

  savedStepOverride = null;
  await retryReviewedDraft();
  await approveVisibleConfirmation();
  await act(async () => addAddress()?.click());
  expect(navigateMock).toHaveBeenCalledWith({
    to: '/settings/addresses/new',
    search: { returnTo: '/electricity/orders/new/advanced' },
  });
});

it.each(['en', 'fa'] as const)(
  'shows the selected profile, address, gift code and cancellation terms before submission in %s',
  async (locale) => {
    document.documentElement.lang = locale;
    step = 5;
    quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
    quoteSuccess = true;
    giftCode = 'SAVE10';
    addresses = [
      {
        id: 'address-1',
        profileId,
        provinceId: 'province-1',
        cityId: 'city-1',
        fullAddress: 'Example Street 4',
        postalCode: '1234567890',
        mainAddress: true,
      },
    ];
    await mount();
    await settlePreview();

    expect(container.querySelector('[data-review-section=profile] dd')?.textContent).toBe(
      profileId
    );
    const reviewFields = container.querySelectorAll(
      '[data-review-section] input, [data-review-section] select'
    );
    expect(Array.from(reviewFields, (element) => element.id)).toEqual(['advanced-gift']);
    expect(reviewFields[0]?.closest('details')?.open).toBe(false);
    expect(container.textContent).toContain('SAVE10');
    expect(container.textContent).toContain('Example Street 4');
    expect(container.textContent).toContain('1234567890');
    expect(container.textContent).toContain(t('electricity.order.cancellationRules', locale));
    expect(container.textContent).toContain(t('electricity.order.cancellationRulesText', locale));
    expect(container.textContent).toContain(t('electricity.order.paymentAfterSubmit', locale));
  }
);

it('refreshes the advanced contract terms after a submission conflict', async () => {
  step = 5;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteSuccess = true;
  orderConflict = true;
  contractTemplate = { name: 'Electricity agreement', versionNumber: 1, text: 'Original terms' };
  addresses = [
    {
      id: 'address-1',
      profileId,
      provinceId: 'province-1',
      cityId: 'city-1',
      fullAddress: 'Example Street 4',
      postalCode: '1234567890',
      mainAddress: true,
    },
  ];
  await mount();
  await settlePreview();
  expect(container.textContent).toContain('Original terms');
  expect(
    container.querySelector(`[aria-label="${t('electricity.order.total', 'en')}"]`)
  ).not.toBeNull();
  contractTemplate = { name: 'Electricity agreement', versionNumber: 2, text: 'Updated terms' };
  const submit = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.submit', 'en')
  );
  await approveVisibleConfirmation();
  await act(async () => submit?.click());
  await settlePreview();
  expect(container.textContent).toContain('Updated terms');
  expect(container.textContent).not.toContain('Original terms');
  expect(navigateMock).not.toHaveBeenCalled();
  expect(
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/preview/advanced')
  ).toHaveLength(2);
});

it('keeps the verified delivery address and does not start payment after an advanced order rejection', async () => {
  const error = vi.spyOn(toast, 'error').mockImplementation(() => {});
  step = 5;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteSuccess = true;
  addresses = [
    {
      id: 'address-1',
      profileId,
      provinceId: 'province-1',
      cityId: 'city-1',
      fullAddress: 'Verified street',
      postalCode: '1234567890',
      mainAddress: true,
    },
  ];
  orderReply = async () => reply({}, 422);
  await mount();
  await settlePreview();
  const submit = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.submit', 'en')
  )!;
  await approveVisibleConfirmation();
  await act(async () => submit.click());
  expect(error).toHaveBeenCalledWith(t('electricity.order.error.create', 'en'));
  expect(container.textContent).toContain('Verified street');
  expect(container.textContent).not.toContain(t('electricity.order.retrySubmission', 'en'));
  expect(navigateMock).not.toHaveBeenCalled();
  expect(
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/orders/advanced')
  ).toHaveLength(1);
});

it('does not advance when the saved bundle differs from the reviewed quantities', async () => {
  step = 2;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteSuccess = true;
  draftReply = async (input) => reply({ ...input, data: { quantities: { thermal: '101' } } });
  await mount();
  await settlePreview();
  const next = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.next', 'en')
  )!;
  await approveVisibleConfirmation();
  await act(async () => next.click());
  expect(window.location.search).toBe('?step=2');
  expect(container.querySelector<HTMLInputElement>('#advanced-thermal')?.value).toBe('100');
});

it('sends one submission and retains its key until all order references are confirmed', async () => {
  const success = vi.spyOn(toast, 'success').mockImplementation(() => {});
  const error = vi.spyOn(toast, 'error').mockImplementation(() => {});
  step = 5;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteSuccess = true;
  addresses = [
    {
      id: 'address-1',
      profileId,
      provinceId: 'province-1',
      cityId: 'city-1',
      fullAddress: 'Example Street',
      postalCode: '1234567890',
      mainAddress: true,
    },
  ];
  let finish!: (value: Response) => void;
  orderReply = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await mount();
  await settlePreview();
  const submit = () =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('electricity.order.submit', 'en')
    )!;
  await approveVisibleConfirmation();
  await act(async () => {
    submit().click();
    submit().click();
  });
  const orderCalls = () =>
    fetchMock.mock.calls.filter(([url]) => url === '/api/electricity/orders/advanced');
  expect(orderCalls()).toHaveLength(1);
  expect(container.querySelector('fieldset')?.disabled).toBe(true);
  await act(async () => finish(reply({ orderId: '11111111-1111-4111-8111-111111111111' }, 201)));
  expect(navigateMock).not.toHaveBeenCalled();
  expect(submit().disabled).toBe(true);
  const retry = () =>
    [...container.querySelectorAll('button')].find(
      (button) => button.textContent === t('electricity.order.retrySubmission', 'en')
    )!;
  expect(retry().disabled).toBe(false);
  expect(success).not.toHaveBeenCalled();
  const unconfirmed = t('electricity.order.unconfirmed', 'en');
  expect(error).toHaveBeenCalledExactlyOnceWith(unconfirmed);
  orderReply = () => Promise.reject(new TypeError('Internal transport detail'));
  await act(async () => retry().click());
  expect(navigateMock).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
  expect(error.mock.calls).toEqual([[unconfirmed], [unconfirmed]]);
  orderReply = null;
  navigateMock.mockRejectedValueOnce(new Error('Navigation failed after the receipt'));
  await act(async () => retry().click());
  expect(orderCalls()).toHaveLength(3);
  expect(orderCalls().map(([, options]) => options!.body)).toEqual(
    Array(3).fill(orderCalls()[0]![1]!.body)
  );
  expect(JSON.parse(orderCalls()[0]![1]!.body as string).idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(success).toHaveBeenCalledExactlyOnceWith('Electricity order submitted.');
  expect(error).toHaveBeenCalledTimes(2);
  expect(navigateMock).toHaveBeenCalledWith({
    to: '/electricity/orders/$orderId',
    params: { orderId: '11111111-1111-4111-8111-111111111111' },
  });
});

it('ignores an order receipt after the advanced form has unmounted', async () => {
  const success = vi.spyOn(toast, 'success').mockImplementation(() => {});
  step = 5;
  quantities = { thermal: '100', green: '0', free_market: '0', energy_saving: '0' };
  quoteSuccess = true;
  addresses = [
    {
      id: 'address-1',
      profileId,
      provinceId: 'province-1',
      cityId: 'city-1',
      fullAddress: 'Example Street',
      postalCode: '1234567890',
      mainAddress: true,
    },
  ];
  let finish!: (value: Response) => void;
  orderReply = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await mount();
  await settlePreview();
  const submit = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === t('electricity.order.submit', 'en')
  )!;
  await approveVisibleConfirmation();
  await act(async () => submit.click());
  await act(async () => root.render(null));
  await act(async () =>
    finish(
      reply(
        {
          orderId: '11111111-1111-4111-8111-111111111111',
          contractId: '22222222-2222-4222-8222-222222222222',
          invoiceId: '33333333-3333-4333-8333-333333333333',
        },
        201
      )
    )
  );
  expect(navigateMock).not.toHaveBeenCalled();
  expect(success).not.toHaveBeenCalled();
});
