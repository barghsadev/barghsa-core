import { QueryProvider } from '../test/query-provider.js';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SolarRequestPage } from './SolarRequestPage.js';
import { tSolar } from '@barghsa/i18n/solar';
import { solarIntakeText } from '@barghsa/i18n/solar-intake';

const router = vi.hoisted(() => ({
  step: undefined as unknown,
  listeners: new Set<() => void>(),
  navigate: vi.fn(async ({ search }: { search?: { step?: unknown } }) => {
    if (!search) return;
    router.step = search.step;
    for (const listener of router.listeners) listener();
  }),
}));
vi.mock('@tanstack/react-router', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useNavigate: () => router.navigate,
    useSearch: () =>
      useSyncExternalStore(
        (listener) => {
          router.listeners.add(listener);
          return () => {
            router.listeners.delete(listener);
          };
        },
        () => router.step
      ),
    useBlocker: () => ({ status: 'idle' }),
    Link: ({
      children,
      to,
      onClick,
    }: {
      children: React.ReactNode;
      to: string;
      onClick?: React.MouseEventHandler<HTMLAnchorElement>;
    }) => (
      <a href={to} onClick={onClick}>
        {children}
      </a>
    ),
  };
});

const savedAddress = {
  id: 'address-1',
  profileId: 'profile-1',
  provinceId: 'province-1',
  cityId: 'city-1',
  fullAddress: 'Test site',
  postalCode: '1234567890',
  mainAddress: true,
};
const secondaryAddress = {
  ...savedAddress,
  id: 'address-2',
  postalCode: '2345678901',
  mainAddress: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  router.step = undefined;
  router.listeners.clear();
});

it.each([
  { locale: 'fa', hasMainAddress: true },
  { locale: 'en', hasMainAddress: true },
  { locale: 'fa', hasMainAddress: false },
] as const)(
  'shows conditional solar intake fields in $locale with main address=$hasMainAddress',
  async ({ locale, hasMainAddress }) => {
    document.documentElement.lang = locale;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options?: RequestInit) => {
        if (url === '/api/solar/requests/draft?profileId=profile-1')
          return new Response(
            JSON.stringify(
              options?.method === 'PUT'
                ? { ...JSON.parse(options.body as string), updatedAt: null }
                : { currentStep: 1, data: null, updatedAt: null }
            )
          );
        if (url === '/api/profiles')
          return new Response(
            JSON.stringify({ activeProfileId: 'profile-1', profiles: [{ id: 'profile-1' }] })
          );
        if (url === '/api/profiles/profile-1/addresses')
          return new Response(
            JSON.stringify({
              addresses: [secondaryAddress, { ...savedAddress, mainAddress: hasMainAddress }],
            })
          );
        throw new Error(`Unexpected ${url}`);
      })
    );
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          <QueryProvider>
            <SolarRequestPage />
          </QueryProvider>
        )
      );
      expect(container.textContent).toContain(
        locale === 'fa'
          ? 'نوع نیروگاه خورشیدی مورد نظر خودتان را انتخاب کنید.'
          : 'Choose the type of solar power station you want.'
      );
      expect(container.querySelector('#solar-bill')).toBeNull();
      expect(container.querySelector('#solar-units')).toBeNull();
      const property = container.querySelector('#solar-property-form')!;
      expect(property.querySelector('input:checked')).toBeNull();
      expect(container.querySelector('#solar-structural-frame input:checked')).toBeNull();
      await act(async () =>
        property.querySelector<HTMLInputElement>('input[value="apartment"]')!.click()
      );
      expect(container.querySelector('#solar-units')).not.toBeNull();
      const address = container.querySelector<HTMLSelectElement>('select[name=siteAddressId]')!;
      expect(address.value).toBe(hasMainAddress ? savedAddress.id : '');
      if (!hasMainAddress) {
        await act(async () => {
          address.value = savedAddress.id;
          address.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
      const selection = document.getElementById(address.getAttribute('aria-describedby')!);
      expect(selection?.textContent).toContain(savedAddress.fullAddress);
      expect(selection?.querySelector('bdi[dir="ltr"]')?.textContent).toBe(savedAddress.postalCode);
      expect(Array.from(address.options, (option) => option.textContent)).toEqual(
        expect.arrayContaining([expect.stringContaining(secondaryAddress.postalCode)])
      );
      expect(container.querySelector('a[href^="/settings/addresses/new"]')).not.toBeNull();
      expect(container.querySelector('ol')?.children).toHaveLength(3);
      expect(container.textContent).toContain(tSolar('uploadAfterRequest', locale));
      const submit = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === (locale === 'fa' ? 'ادامه' : 'Continue')
      )!;
      expect(submit.disabled).toBe(false);
      await act(async () => submit.click());
      expect(container.querySelector('#solar-structural-frame')?.getAttribute('aria-invalid')).toBe(
        'true'
      );
      const completion = container.querySelector<HTMLButtonElement>('#solar-completion')!;
      await act(async () => {
        completion.focus();
        completion.blur();
      });
      expect(completion.getAttribute('aria-invalid')).toBe('true');
      const completionDescriptions = completion.getAttribute('aria-describedby')!.split(' ');
      expect(completionDescriptions).toHaveLength(2);
      expect(completionDescriptions).toContain('solar-completion-hint');
      expect(completionDescriptions.every((id) => document.getElementById(id))).toBe(true);
      const manualEntry = Array.from(container.querySelectorAll('button')).find(
        (button) => button.textContent === solarIntakeText('completionDateManual', locale)
      )!;
      vi.setSystemTime(new Date('2026-11-26T12:00:00Z'));
      try {
        await act(async () => manualEntry.click());
        const date = container.querySelector<HTMLInputElement>('#solar-completion')!;
        for (const [day, age] of [
          ['2025-12-01', solarIntakeText('buildingAgeUnderOne', locale)],
          [
            '2025-11-26',
            tSolar('buildingAge', locale).replace('{years}', locale === 'fa' ? '۱' : '1'),
          ],
        ]) {
          await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
              date,
              day
            );
            date.dispatchEvent(new Event('input', { bubbles: true }));
          });
          expect(container.querySelector('#solar-completion-hint')?.textContent).toContain(age);
        }
      } finally {
        vi.useRealTimers();
      }
      await act(async () =>
        (container.querySelector('input[value="non_household"]') as HTMLInputElement).click()
      );
      expect(container.querySelector('#solar-units')).toBeNull();
      expect(completionDescriptions.every((id) => !document.getElementById(id))).toBe(true);
      expect(container.querySelector('#solar-area')).not.toBeNull();
      const addAddress = container.querySelector<HTMLAnchorElement>(
        'a[href^="/settings/addresses/new"]'
      );
      expect(addAddress).not.toBeNull();
      await act(async () => {
        const input = container.querySelector('#solar-area') as HTMLInputElement;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          '250'
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      for (const [id, value] of [
        ['solar-site-category', 'industrial'],
        ['solar-installation-surface', 'rooftop'],
        ['solar-site-relationship', 'tenant'],
      ] as const) {
        const group = container.querySelector(`#${id}`)!;
        expect(group.querySelector('input:checked')).toBeNull();
        await act(async () => submit.click());
        expect(group.getAttribute('aria-invalid')).toBe('true');
        expect(group.querySelector('[role="alert"]')?.id).toBe(
          group.getAttribute('aria-describedby')
        );
        await act(async () =>
          group.querySelector<HTMLInputElement>(`input[value="${value}"]`)!.click()
        );
      }
      await act(async () => submit.click());
      expect(container.querySelector('#solar-area')).toBeNull();
      expect(container.querySelector('#solar-bill')).toBeNull();
      const onGrid = container.querySelector<HTMLInputElement>('input[value="on_grid"]')!;
      expect(onGrid.checked).toBe(false);
      await act(async () => onGrid.click());
      expect(container.querySelector('#solar-bill')).not.toBeNull();
      const bill = container.querySelector<HTMLInputElement>('#solar-bill')!;
      await act(async () => {
        bill.focus();
        bill.blur();
      });
      expect(bill.getAttribute('aria-invalid')).toBe('true');
      const billError = bill.getAttribute('aria-describedby')!;
      expect(document.getElementById(billError)).not.toBeNull();
      await act(async () =>
        (container.querySelector('input[value="off_grid"]') as HTMLInputElement).click()
      );
      expect(container.querySelector('#solar-bill')).toBeNull();
      expect(document.getElementById(billError)).toBeNull();
      expect(container.textContent).toContain(
        locale === 'fa' ? 'تجهیزات ذخیره‌سازی' : 'storage equipment'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  }
);

it('restores a solar draft before showing the form', async () => {
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const data = {
    buildingType: 'non_household',
    propertyForm: 'apartment',
    structuralFrame: 'steel',
    buildingCompletionDate: '',
    totalUnits: '',
    siteCategory: 'industrial',
    installationSurface: 'rooftop',
    usableAreaSqm: '250',
    siteAddressId: secondaryAddress.id,
    siteRelationship: 'tenant',
    siteDescription: 'Roof survey pending',
    gridType: 'off_grid',
    billIdentifier: '',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/profiles')
        return new Response(
          JSON.stringify({ activeProfileId: 'profile-1', profiles: [{ id: 'profile-1' }] })
        );
      if (url === '/api/profiles/profile-1/addresses')
        return new Response(
          JSON.stringify({
            addresses: [savedAddress, secondaryAddress],
          })
        );
      if (url === '/api/solar/requests/draft?profileId=profile-1')
        return new Response(
          JSON.stringify({ currentStep: 1, data, updatedAt: new Date().toISOString() })
        );
      throw new Error(`Unexpected ${url}`);
    })
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          <SolarRequestPage />
        </QueryProvider>
      )
    );
    expect(container.querySelector('#solar-area')).not.toBeNull();
    expect((container.querySelector('#solar-area') as HTMLInputElement).value).toBe('250');
    expect(
      container.querySelector<HTMLInputElement>('#solar-site-category input:checked')?.value
    ).toBe(data.siteCategory);
    expect(
      container.querySelector<HTMLInputElement>('#solar-installation-surface input:checked')?.value
    ).toBe(data.installationSurface);
    expect(
      container.querySelector<HTMLInputElement>('#solar-site-relationship input:checked')?.value
    ).toBe(data.siteRelationship);
    expect(container.textContent).toContain('Roof survey pending');
    expect(container.querySelector<HTMLSelectElement>('#solar-site-address-id')?.value).toBe(
      secondaryAddress.id
    );
    expect(container.querySelector('#solar-bill')).toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('keeps entered solar details when draft saving fails', async () => {
  document.documentElement.lang = 'en';
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/profiles')
        return new Response(
          JSON.stringify({ activeProfileId: 'profile-1', profiles: [{ id: 'profile-1' }] })
        );
      if (url === '/api/profiles/profile-1/addresses')
        return new Response(
          JSON.stringify({
            addresses: [savedAddress],
          })
        );
      if (url === '/api/solar/requests/draft?profileId=profile-1')
        return options?.method === 'PUT'
          ? new Response(null, { status: 503 })
          : new Response(JSON.stringify({ currentStep: 1, data: null, updatedAt: null }));
      throw new Error(`Unexpected ${url}`);
    })
  );
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          <SolarRequestPage />
        </QueryProvider>
      )
    );
    await act(async () =>
      (container.querySelector('input[value="non_household"]') as HTMLInputElement).click()
    );
    await vi.waitFor(
      () => expect(container.textContent).toContain('Your progress could not be saved'),
      { timeout: 2500 }
    );
    expect(
      (container.querySelector('input[value="non_household"]') as HTMLInputElement).checked
    ).toBe(true);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

it('retries an inconsistent active profile and distinguishes a valid no-profile response', async () => {
  const locale = 'en';
  document.documentElement.lang = locale;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const read = vi.fn(async (url: string) => {
    expect(url).toBe('/api/profiles');
    return Response.json({
      activeProfileId: read.mock.calls.length === 1 ? 'missing-profile' : null,
      profiles: [{ id: 'profile-1' }],
    });
  });
  vi.stubGlobal('fetch', read);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <QueryProvider>
          <SolarRequestPage />
        </QueryProvider>
      )
    );
    expect(container.querySelector('[role=alert]')?.textContent).toContain(
      tSolar('loadError', locale)
    );
    expect(container.textContent).not.toContain(tSolar('profileRequired', locale));
    const retry = container.querySelector<HTMLButtonElement>('[role=alert] button');
    expect(retry?.textContent).toBe(tSolar('retry', locale));
    await act(async () => retry!.click());
    expect(container.querySelector('[role=alert]')?.textContent).toBe(
      tSolar('profileRequired', locale)
    );
    expect(read.mock.calls).toEqual([
      ['/api/profiles', expect.anything()],
      ['/api/profiles', expect.anything()],
    ]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
