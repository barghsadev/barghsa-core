import { QueryProvider } from '../test/query-provider.js';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Limits from './AdminContractLimitsPage.js';
import History from './ContractLimitsHistoryPage.js';
import Retention from './AdminOperationalRetentionPage.js';
import Wallet from '../components/WalletTopUpLimitConfigPanel.js';
import Threshold from '../components/DualApprovalThresholdPanel.js';
import type { TeamAction } from '../components/TeamActionDialog.js';
import { defaultOperationalRetention } from '@barghsa/shared/admin';

interface Confirmation {
  action: TeamAction;
  confirmationDisabled: boolean;
  onClose: () => void;
  onSuccess: (result: unknown) => Promise<void>;
  onValidationError: (fields: unknown[]) => boolean;
}
const harness = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'fa',
  confirmation: null as Confirmation | null,
}));
type RouterModule = typeof import('@tanstack/react-router');

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<RouterModule>()),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('../hooks/useLocale.js', () => ({ useLocale: () => harness.locale }));
vi.mock('../components/TeamActionDialog.js', () => ({
  TeamActionDialog: (props: Confirmation) => {
    harness.confirmation = props;
    return <div data-testid="confirmation">{props.action.description}</div>;
  },
}));
const cases = [
  {
    name: 'contract',
    Page: () => <Limits view="edit" />,
    field: 'leadTimeDays',
    selector: '#contract-limit-leadTimeDays',
    initial: { maxQuantityIncreasePercent: 20, maxContractDuration: 24, leadTimeDays: 0 },
    saved: { maxQuantityIncreasePercent: 20, maxContractDuration: 24, leadTimeDays: 14 },
    raw: ' ۱۴ ',
    invalid: '1e3',
    normalized: '14',
    body: {
      max_quantity_increase_percent: 20,
      max_contract_duration_months: 24,
      lead_time_days: 14,
    },
  },
  {
    name: 'wallet',
    Page: Wallet,
    field: 'limitIrR',
    selector: '#online-top-up-limit',
    initial: { limitIrR: 2_000_000_000, version: 0 },
    saved: { limitIrR: 250000, version: 1 },
    raw: ' ۲۵۰٬۰۰۰ ',
    invalid: '12,5',
    normalized: '250000',
    body: { limit_irr: 250000, expected_version: 0 },
  },
  {
    name: 'threshold',
    Page: Threshold,
    field: 'thresholdIrR',
    selector: '#receipt-threshold',
    initial: { thresholdIrR: 100000 },
    saved: { thresholdIrR: 250000 },
    raw: ' ٢٥٠٬٠٠٠ ',
    invalid: '9007199254740992',
    normalized: '250000',
    body: { threshold_irr: 250000 },
  },
  {
    name: 'retention',
    Page: () => <Retention view="edit" />,
    field: 'searchableLogsDays',
    selector: '#retention-searchableLogsDays',
    initial: { version: 0, policy: defaultOperationalRetention, canEdit: true },
    saved: {
      version: 1,
      policy: { ...defaultOperationalRetention, searchableLogsDays: 45 },
      canEdit: true,
    },
    raw: ' ۴۵ ',
    invalid: '29',
    normalized: '45',
    body: {
      expectedVersion: 0,
      policy: { ...defaultOperationalRetention, searchableLogsDays: 45 },
    },
  },
] as const;
let host: HTMLDivElement, root: Root, readValue: unknown, failed: boolean;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  harness.locale = 'en';
  harness.confirmation = null;
  failed = false;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(readValue, { status: failed ? 503 : 200 }))
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
function field(selector: string) {
  return host.querySelector<HTMLInputElement>(selector)!;
}
async function fill(selector: string, raw: string) {
  await act(async () => {
    const input = field(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, raw);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () =>
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  );
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(host.querySelector('form')?.getAttribute('aria-busy')).not.toBe('true');
  });
}
async function reload() {
  const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    /^(Refresh|Reload current value|Retry loading threshold)$/.test(b.textContent!.trim())
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

it.each([
  ['en', 'Contract limits history', 'Draft from revision 1', 'Activate recovery draft'],
  [
    'fa',
    'تاریخچه محدودیت‌های قرارداد برق',
    'ایجاد پیش‌نویس از نسخه ۱',
    'فعال‌سازی پیش‌نویس بازیابی',
  ],
] as const)(
  'reviews and activates a contract limit revision in %s',
  async (locale, title, stage, activate) => {
    harness.locale = locale;
    readValue = cases[0].saved;
    const config = cases[0].initial;
    const sourceId = '73c785ad-6059-4055-9a19-5ad1d4b534c3';
    const draftId = '03899b68-02b2-4ff9-a52f-420ae91d5df0';
    const draft = { id: draftId, baseVersion: 2, sourceId, sourceVersion: 1, config };
    let history: object = {
      baseVersion: 2,
      items: [{ id: sourceId, version: 1, config }],
      draft: null,
      nextBeforeVersion: null,
    };
    vi.mocked(fetch).mockImplementation(async (path) =>
      Response.json(String(path).endsWith('/rollback-history') ? history : readValue)
    );
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === name);
    const click = async (name: string) => {
      await vi.waitFor(() => expect(button(name)).toBeDefined());
      await act(async () => button(name)!.click());
    };
    await act(async () =>
      root.render(
        <QueryProvider>
          <History />
        </QueryProvider>
      )
    );
    expect(host.querySelector('section')?.dir).toBe(locale === 'fa' ? 'rtl' : 'ltr');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(host.querySelector('h1')?.textContent).toBe(title);
    await click(stage);
    expect(harness.confirmation?.action.body).toEqual({ sourceId, expectedVersion: 2 });
    expect(harness.confirmation?.action.successStatus).toBe(201);
    history = { ...history, draft };
    await act(async () => {
      await harness.confirmation!.onSuccess(draft);
    });
    expect(host.querySelector(cases[0].selector)).toBeNull();
    await click(activate);
    expect(harness.confirmation?.action.body).toEqual({ draftId, expectedVersion: 2 });
    await expect(
      harness.confirmation!.onSuccess({ config, version: 3, draftId: sourceId })
    ).rejects.toThrow('Invalid recovery activation receipt');
    expect(host.querySelector(cases[0].selector)).toBeNull();
    readValue = config;
    history = { ...history, baseVersion: 3, draft: null };
    await act(async () => {
      await harness.confirmation!.onSuccess({ config, version: 3, draftId });
    });
    await vi.waitFor(() => expect(button(activate)).toBeUndefined());
  }
);

it('rejects malformed wallet limit history and reviews a valid nonzero recovery draft', async () => {
  const sourceId = '73c785ad-6059-4055-9a19-5ad1d4b534c3';
  const draftId = '03899b68-02b2-4ff9-a52f-420ae91d5df0';
  let history: unknown;
  const draft = {
    id: draftId,
    baseVersion: 3,
    sourceId,
    sourceVersion: 2,
    config: { limitIrR: 125_000 },
  };
  const setHistory = (config: unknown) => {
    history = { baseVersion: 3, items: [], draft: { ...draft, config }, nextBeforeVersion: null };
  };
  readValue = { limitIrR: 250_000, version: 3 };
  vi.mocked(fetch).mockImplementation(async (path) =>
    Response.json(String(path).endsWith('/rollback-history') ? history : readValue)
  );
  const click = async (name: string, scope?: string) => {
    const button = await vi.waitFor(() => {
      const container = scope ? host.querySelector(scope) : host;
      const candidate = Array.from(
        container?.querySelectorAll<HTMLButtonElement>('button') ?? []
      ).find((item) => item.textContent?.trim() === name);
      expect(candidate).toBeDefined();
      return candidate!;
    });
    await act(async () => button.click());
  };
  setHistory(null);
  await act(async () =>
    root.render(
      <QueryProvider>
        <Wallet view="history" />
      </QueryProvider>
    )
  );
  await act(async () => vi.dynamicImportSettled());
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Recovery history could not be loaded.')
  );
  for (const invalid of [{ limitIrR: '125000' }, { limitIrR: -1 }]) {
    setHistory(invalid);
    await click('Reload current value', '#wallet-limit-recovery');
    await vi.waitFor(() =>
      expect(host.textContent).toContain('Recovery history could not be loaded.')
    );
  }
  setHistory(draft.config);
  await click('Reload current value', '#wallet-limit-recovery');
  await click('Activate recovery draft');
  expect(harness.confirmation?.action).toMatchObject({
    body: { draftId, expectedVersion: 3 },
    successStatus: 200,
  });
  expect(harness.confirmation?.action.risk).toBeUndefined();
  expect(host.textContent).not.toContain('All online top-ups will be blocked.');
  await act(async () => harness.confirmation!.onClose());
  expect(host.querySelector('[data-testid=wallet-top-up-limit-current]')?.textContent).toContain(
    '250,000'
  );

  setHistory({ limitIrR: 0 });
  await click('Reload history', '#wallet-limit-recovery');
  await vi.waitFor(() => expect(host.textContent).toContain('All online top-ups will be blocked.'));
  await click('Activate recovery draft');
  expect(harness.confirmation?.action.risk).toBe('destructive');
  expect(harness.confirmation?.action.body).toEqual({ draftId, expectedVersion: 3 });
});

for (const item of cases) {
  it.each(['en', 'fa'] as const)(
    `${item.name}: raw validation and owned API errors focus the retained draft (%s)`,
    async (locale) => {
      harness.locale = locale;
      readValue = item.initial;
      await act(async () => root.render(<QueryProvider>{<item.Page />}</QueryProvider>));
      await fill(item.selector, item.invalid);
      await submit();
      expect(harness.confirmation).toBeNull();
      expect(field(item.selector).value).toBe(item.invalid);
      await vi.waitFor(() => expect(document.activeElement).toBe(field(item.selector)));
      expect(field(item.selector).getAttribute('aria-invalid')).toBe('true');
      await fill(item.selector, item.raw);
      await submit();
      const command = harness.confirmation!;
      expect(command.action.body).toEqual(item.body);
      expect(command.action.requiresOtp).toBe(item.name === 'threshold' ? true : undefined);
      expect(field(item.selector).matches(':disabled')).toBe(true);
      await act(async () => {
        expect(command.onValidationError([item.field, 'actorUserId'])).toBe(false);
        expect(command.onValidationError([item.field])).toBe(true);
        command.onClose();
      });
      await vi.waitFor(() => expect(document.activeElement).toBe(field(item.selector)));
      expect(field(item.selector).value).toBe(item.raw);
      expect(field(item.selector).matches(':disabled')).toBe(false);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  );
  it(`${item.name}: preserves raw edits on failed or unchanged reads and handles a newer version`, async () => {
    readValue = item.initial;
    await act(async () => root.render(<QueryProvider>{<item.Page />}</QueryProvider>));
    await fill(item.selector, item.raw);
    failed = true;
    await reload();
    expect(field(item.selector).value).toBe(item.raw);
    expect(field(item.selector).matches(':disabled')).toBe(true);
    failed = false;
    await reload();
    expect(field(item.selector).value).toBe(item.raw);
    expect(field(item.selector).matches(':disabled')).toBe(false);
    readValue = item.saved;
    await reload();
    expect(field(item.selector).value).toBe(item.raw);
    expect(field(item.selector).readOnly).toBe(true);
    const discard = [...host.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Discard changes'
    );
    expect(discard).toBeDefined();
    await act(async () => discard!.click());
    expect(field(item.selector).readOnly).toBe(false);
    expect(field(item.selector).value).toBe(item.normalized);
  });
  it(`${item.name}: uncertain receipts require cancellation and recovery; saved status clears on editing`, async () => {
    readValue = item.initial;
    await act(async () => root.render(<QueryProvider>{<item.Page />}</QueryProvider>));
    await fill(item.selector, item.raw);
    await submit();
    await act(async () =>
      expect(harness.confirmation!.onSuccess(item.initial)).rejects.toThrow('acknowledgement')
    );
    expect(harness.confirmation!.confirmationDisabled).toBe(true);
    await act(async () => harness.confirmation!.onClose());
    expect(field(item.selector).value).toBe(item.raw);
    expect(field(item.selector).matches(':disabled')).toBe(true);
    await reload();
    await submit();
    readValue = item.saved;
    await act(async () => harness.confirmation!.onSuccess(item.saved));
    expect(host.querySelector('[data-testid="confirmation"]')).toBeNull();
    expect(host.querySelector('[role="status"]')).not.toBeNull();
    await fill(item.selector, '2');
    expect(host.querySelector('[role="status"]')).toBeNull();
  });
}
it('wallet: a newer version with the same amount keeps the draft and cannot reuse an old receipt', async () => {
  readValue = cases[1].initial;
  await act(async () => root.render(<QueryProvider>{<Wallet />}</QueryProvider>));
  await fill('#online-top-up-limit', '250000');
  await submit();
  const old = harness.confirmation!;
  await act(async () => old.onClose());
  readValue = { limitIrR: 2_000_000_000, version: 1 };
  await reload();
  expect(field('#online-top-up-limit').value).toBe('250000');
  expect(field('#online-top-up-limit').readOnly).toBe(true);
  const keep = [...host.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Keep my changes'
  );
  expect(keep).toBeDefined();
  await act(async () => keep!.click());
  expect(field('#online-top-up-limit').value).toBe('250000');
  expect(field('#online-top-up-limit').readOnly).toBe(false);
  await fill('#online-top-up-limit', '300000');
  await submit();
  expect(harness.confirmation!.action.body).toEqual({ limit_irr: 300000, expected_version: 1 });
  await act(async () => {
    await old.onSuccess(cases[1].saved);
    old.onClose();
  });
  expect(host.querySelector('[data-testid="confirmation"]')).not.toBeNull();
  expect(field('#online-top-up-limit').value).toBe('300000');
  await act(async () =>
    expect(harness.confirmation!.onSuccess({ limitIrR: 300000, version: 1 })).rejects.toThrow(
      'acknowledgement'
    )
  );
  expect(harness.confirmation!.confirmationDisabled).toBe(true);
});
