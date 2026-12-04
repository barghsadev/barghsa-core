import { QueryProvider } from '../test/query-provider.js';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SavingsPage } from './SavingsPage.js';
import { SavingAgreementEditor } from './SavingAgreementEditor.js';

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => () => ({}),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('../hooks/useNumberFormatting.js', () => ({
  useNumberFormatting: (locale: 'en' | 'fa' = 'en') => ({
    money: (value: string) => `${value} IRR`,
    number: (value: number) => new Intl.NumberFormat(locale).format(value),
  }),
}));
vi.mock('../components/TeamActionDialog.js', () => ({
  TeamActionDialog: ({ action }: { action: { path: string } }) => <p>{action.path}</p>,
}));

afterEach(() => vi.unstubAllGlobals());

it.each(['en', 'fa'] as const)(
  'shows saving plans and only the published agreement in %s',
  async (locale) => {
    document.documentElement.lang = locale;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              plans: [
                {
                  id: 'plan-1',
                  title: { en: 'Efficient home', fa: 'خانه کم‌مصرف' },
                  description: { en: 'Reduce usage', fa: 'کاهش مصرف' },
                  price: '100000',
                  status: 'active',
                  available: true,
                  hardware: [
                    {
                      id: 'hardware-1',
                      title: { en: 'Controller', fa: 'کنترلگر' },
                      description: null,
                      price: '200000',
                      status: 'active',
                    },
                  ],
                  agreement: {
                    versionId: 'agreement-1',
                    title: 'Published terms',
                    body: 'Accepted text',
                    effectiveFrom: '2026-09-23T00:00:00Z',
                  },
                },
                {
                  id: 'plan-2',
                  title: { en: 'Later plan', fa: 'طرح آینده' },
                  description: null,
                  price: null,
                  status: 'inactive',
                  available: false,
                  hardware: [],
                  agreement: null,
                },
              ],
            })
          )
      )
    );
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<QueryProvider>{<SavingsPage />}</QueryProvider>));
      expect(container.textContent).toContain(locale === 'fa' ? 'خانه کم‌مصرف' : 'Efficient home');
      expect(container.textContent).toContain(locale === 'fa' ? 'کنترلگر' : 'Controller');
      expect(container.textContent).toContain(
        locale === 'fa'
          ? 'موجودی پس از تأیید کارشناس مشخص می‌شود.'
          : 'Availability is subject to staff confirmation.'
      );
      expect(container.textContent).toContain('Accepted text');
      expect(container.textContent).toContain(locale === 'fa' ? 'طرح آینده' : 'Later plan');
      expect(container.textContent).toContain(locale === 'fa' ? 'در دسترس نیست' : 'Unavailable');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  }
);

it('offers an explicit publish action for a staff agreement draft', async () => {
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            planId: '11111111-1111-4111-8111-111111111111',
            agreements: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                plan_id: '11111111-1111-4111-8111-111111111111',
                title: 'New terms',
                body: 'Draft text',
                status: 'draft',
                effective_from: null,
              },
              {
                id: '33333333-3333-4333-8333-333333333333',
                plan_id: '11111111-1111-4111-8111-111111111111',
                title: 'Current terms',
                body: 'Current text',
                status: 'active',
                effective_from: '2026-09-01T00:00:00Z',
              },
            ],
          })
        )
    )
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          {
            <SavingAgreementEditor
              planId="11111111-1111-4111-8111-111111111111"
              onChanged={() => {}}
            />
          }
        </QueryProvider>
      )
    );
    expect(container.textContent).toContain('Current terms');
    expect(container.textContent).toContain('New terms');
    const activate = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'Activate agreement'
    );
    expect(activate).toBeDefined();
    expect(activate!.disabled).toBe(false);
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/catalogue/saving-plans/11111111-1111-4111-8111-111111111111/configuration',
      expect.objectContaining({ credentials: 'include' })
    );
    await act(async () => activate!.click());
    expect(container.textContent).toContain(
      '/api/admin/catalogue/saving-plans/11111111-1111-4111-8111-111111111111/agreements/22222222-2222-4222-8222-222222222222/activate'
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
