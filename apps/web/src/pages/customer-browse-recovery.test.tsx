import { QueryProvider } from '../test/query-provider.js';
import type * as RouterModule from '@tanstack/react-router';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import { act, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { t } from '@barghsa/i18n/workspace';
import ElectricityIndexPage from './ElectricityIndexPage.js';
import { SavingsPage } from './SavingsPage.js';
import { ConsultationIntakePage, ConsultationsPage } from './ConsultationsPage.js';
import {
  browseElectricity,
  browseSavingPlan,
  browseProfiles,
  browseProfileId,
  browseConsultation,
  browseConsultationHistory,
  browseRequestId,
} from '../test/customer-browse-fixtures.js';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof RouterModule>()),
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => navigate,
}));
vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({ format: (value: string) => value, notice: null }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  navigate.mockReset();
  document.documentElement.lang = 'fa';
});
const cases = [
  {
    Page: ElectricityIndexPage,
    api: '/api/products/electricity',
    refresh: t('electricity.catalogue.refresh', 'en'),
    title: 'thermal electricity',
    response: browseElectricity,
  },
  {
    Page: SavingsPage,
    api: '/api/saving/plans',
    refresh: 'Refresh plans',
    title: 'Efficient home',
    response: { plans: [browseSavingPlan] },
  },
];
function button(host: ParentNode, text: string) {
  const found = Array.from(host.querySelectorAll('button')).find(
    (item) => item.textContent === text
  );
  expect(found, text).toBeDefined();
  return found!;
}
async function mount(Page: ComponentType, actor: string | null = null) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.documentElement.lang = 'en';
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryProvider>
        <AccountUserProvider value={actor}>
          <Page />
        </AccountUserProvider>
      </QueryProvider>
    )
  );
  return {
    host,
    close: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}
function consultationData(url: string) {
  if (url === '/api/profiles') return browseProfiles;
  if (url.includes('/products?')) return { products: [browseConsultation] };
  return browseConsultationHistory;
}
for (const { Page, api, refresh, title, response } of cases) {
  it(`${api}: local retry and refresh retain accepted cards until explicit permission denial`, async () => {
    let status = 503;
    let finish: ((response: Response) => void) | undefined;
    let hold = false;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        if (hold)
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        return status === 200 ? Response.json(response) : new Response('{}', { status });
      })
    );
    const { host, close } = await mount(Page);
    try {
      expect(host.querySelector('h1')).not.toBeNull();
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
      status = 200;
      await act(async () => button(host, 'Try again').click());
      expect(host.textContent).toContain(title);
      const details = host.querySelector('details');
      if (details) details.open = true;
      hold = true;
      await act(async () => button(host, refresh).click());
      expect(button(host, refresh).disabled).toBe(true);
      expect(host.querySelector('[data-slot="list-content"]')?.getAttribute('aria-busy')).toBe(
        'true'
      );
      expect(host.textContent).toContain(title);
      await act(async () => finish!(new Response('{}', { status: 503 })));
      expect(host.textContent).toContain(title);
      hold = false;
      await act(async () => button(host, 'Try again').click());
      if (details) expect(details.open && details.isConnected).toBe(true);
      status = 403;
      await act(async () => button(host, refresh).click());
      expect(host.textContent).not.toContain(title);
      expect(host.querySelector('[data-slot="list-content"] button')).toBeNull();
      expect(calls.every((url) => url === api)).toBe(true);
    } finally {
      await close();
    }
  });
}
it('saving catalogue keeps its empty state and history navigation', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ plans: [] }))
  );
  const { host, close } = await mount(SavingsPage);
  try {
    expect(host.textContent).toContain('No saving plans are available yet.');
    expect(host.querySelector('a[href="/savings/orders"]')).not.toBeNull();
  } finally {
    await close();
  }
});
it('saving catalogue reports malformed prices locally and removes purchase links on stale or denied data', async () => {
  let response = () => Response.json({ plans: [browseSavingPlan] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response())
  );
  const { host, close } = await mount(SavingsPage);
  const orderLink = () => host.querySelector('a[href="/savings/orders/new"]');
  try {
    expect(orderLink()).not.toBeNull();
    for (const plan of [
      { ...browseSavingPlan, hardware: null },
      { ...browseSavingPlan, price: '1e3' },
      { ...browseSavingPlan, hardware: [{ ...browseSavingPlan.hardware[0], price: '150.5' }] },
      { ...browseSavingPlan, agreement: { ...browseSavingPlan.agreement, body: {} } },
    ]) {
      response = () => Response.json({ plans: [plan] });
      await act(async () => button(host, 'Refresh plans').click());
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
      expect(host.textContent).toContain(browseSavingPlan.title.en);
      expect(orderLink()).toBeNull();
    }
    response = () => Response.json({ plans: [browseSavingPlan] });
    await act(async () => button(host, 'Try again').click());
    expect(orderLink()).not.toBeNull();
    response = () => new Response('{}', { status: 401 });
    await act(async () => button(host, 'Refresh plans').click());
    expect(host.textContent).not.toContain(browseSavingPlan.title.en);
    expect(orderLink()).toBeNull();
    expect(host.querySelector('[data-slot="list-content"] button')).toBeNull();
  } finally {
    await close();
  }
});
it('malformed electricity refresh retains validated cards and reports the failure', async () => {
  let malformed = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(malformed ? [] : browseElectricity))
  );
  const { host, close } = await mount(ElectricityIndexPage);
  try {
    malformed = true;
    await act(async () => button(host, t('electricity.catalogue.refresh', 'en')).click());
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
    expect(host.textContent).toContain('thermal electricity');
  } finally {
    await close();
  }
});
it('consultation history and intake retry without loading the other screen', async () => {
  let profileFail = true,
    productFail = true;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return (url === '/api/profiles' && profileFail) || (url.includes('/products?') && productFail)
        ? new Response('{}', { status: 503 })
        : Response.json(consultationData(url));
    })
  );
  const { host, close } = await mount(ConsultationsPage);
  try {
    expect(host.textContent).toContain('Could not load your active profile.');
    profileFail = false;
    await act(async () => button(host, 'Try again').click());
    expect(host.textContent).toContain('Previous consultation');
    expect(calls.every((path) => !path.includes('/products?'))).toBe(true);
  } finally {
    await close();
  }
  const { host: intake, close: closeIntake } = await mount(ConsultationIntakePage);
  try {
    expect(intake.textContent).toContain('Available consultations could not be loaded.');
    const reads = calls.length;
    productFail = false;
    await act(async () => button(intake, 'Try again').click());
    expect(calls.slice(reads)).toEqual([
      `/api/consultations/products?profileId=${browseProfileId}`,
    ]);
    expect(intake.textContent).toContain('Generation consultation');
    expect(intake.textContent).not.toContain('Previous consultation');
  } finally {
    await closeIntake();
  }
});
it('product recovery preserves selected/confirmed consultation and its failed submission key; denied products clear it', async () => {
  let status = 200,
    hold = false,
    finish: ((response: Response) => void) | undefined;
  const writes: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        writes.push(JSON.parse(options.body as string));
        return writes.length === 1
          ? new Response('{}', { status: 503 })
          : Response.json({ requestId: browseRequestId, status: 'submitted' });
      }
      if (url.includes('/products?')) {
        if (hold)
          return new Promise<Response>((resolve) => {
            finish = resolve;
          });
        if (status !== 200) return new Response('{}', { status });
      }
      return Response.json(consultationData(url));
    })
  );
  const { host, close } = await mount(ConsultationIntakePage);
  try {
    const radio = host.querySelector<HTMLInputElement>('input[type="radio"]')!;
    const confirmation = host.querySelector<HTMLInputElement>('form input[type="checkbox"]')!;
    await act(async () => {
      radio.click();
      confirmation.click();
    });
    const form = host.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(writes).toHaveLength(1));
    });
    expect(writes).toHaveLength(1);
    hold = true;
    await act(async () => button(host, 'Refresh consultations').click());
    expect(host.querySelector<HTMLButtonElement>('form button[type="submit"]')?.disabled).toBe(
      true
    );
    await act(async () =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    expect(writes).toHaveLength(1);
    await act(async () => finish!(new Response('{}', { status: 503 })));
    hold = false;
    await act(async () =>
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    expect(writes).toHaveLength(1);
    await act(async () => button(host, 'Try again').click());
    expect(radio.checked && confirmation.checked).toBe(true);
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    });
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(navigate).toHaveBeenCalledOnce();
    status = 403;
    await act(async () => button(host, 'Refresh consultations').click());
    expect(host.querySelector('input[type="radio"]')).toBeNull();
    expect(host.querySelector('form input[type="checkbox"]')).toBeNull();
    expect(host.querySelector('a[href="/consultations"]')).not.toBeNull();
  } finally {
    await close();
  }
});
it('a refreshed catalogue without the selected product clears confirmation before another request', async () => {
  const replacement = '86000000-0000-4000-8000-000000000099';
  let replaced = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(
        url.includes('/products?')
          ? {
              products: replaced
                ? [{ ...browseConsultation, id: replacement }]
                : [browseConsultation, { ...browseConsultation, id: replacement }],
            }
          : consultationData(url)
      )
    )
  );
  const { host, close } = await mount(ConsultationIntakePage, 'catalogue-refresh-customer');
  try {
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[type="radio"]')!.click();
      host.querySelector<HTMLInputElement>('form input[type="checkbox"]')!.click();
    });
    expect(host.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value).toBe(
      browseConsultation.id
    );
    expect(host.querySelector<HTMLInputElement>('form input[type="checkbox"]')?.checked).toBe(true);
    replaced = true;
    await act(async () => button(host, 'Refresh consultations').click());
    await vi.waitFor(() =>
      expect(host.querySelector<HTMLInputElement>('input[type="radio"]')?.value).toBe(replacement)
    );
    expect(host.querySelector('input[type="radio"]:checked')).toBeNull();
    await vi.waitFor(() => {
      expect(host.querySelector<HTMLInputElement>('form input[type="checkbox"]')?.checked).toBe(
        false
      );
    });
    expect(host.querySelector<HTMLButtonElement>('form button[type="submit"]')?.disabled).toBe(
      false
    );
    await act(async () =>
      host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
    await vi.waitFor(() =>
      expect(host.textContent).toContain('Choose an available consultation for this profile.')
    );
    expect(host.textContent).toContain('Confirm that this request is for the displayed profile.');
    expect(vi.mocked(fetch).mock.calls.some(([, options]) => options?.method === 'POST')).toBe(
      false
    );
  } finally {
    await close();
  }
});
