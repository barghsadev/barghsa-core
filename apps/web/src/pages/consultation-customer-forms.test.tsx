import { QueryProvider, QueryComponentProvider } from '../test/query-provider.js';
import { refreshProfileContext } from '../lib/profile-context.js';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { tConsultation } from '@barghsa/i18n/consultation';
import { tConsultationBrief } from '@barghsa/i18n/consultation-intake';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { ErrorCodes } from '@barghsa/shared/errors';
import type * as FormModule from '@barghsa/ui/form';
import { ConsultationIntakePage, ConsultationsPage } from './ConsultationsPage.js';
import { ConsultationDetailPage as ConsultationRequestPage } from './ConsultationDetailPage.js';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import {
  browseConsultation,
  browseProductId,
  browseProfileId,
  browseProfiles,
  browseRequestId,
} from '../test/customer-browse-fixtures.js';
const routing = vi.hoisted(() => ({
  requestId: '86000000-0000-4000-8000-000000000003',
  navigate: vi.fn(),
}));
const resolverGate = vi.hoisted(() => ({ wait: null as Promise<void> | null, started: 0 }));
vi.mock('@barghsa/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  return {
    ...actual,
    useZodForm: (
      schema: Parameters<typeof actual.useZodForm>[0],
      options: Parameters<typeof actual.useZodForm>[1]
    ) =>
      actual.useZodForm(
        typeof schema === 'function'
          ? async () => {
              const wait = resolverGate.wait;
              if (wait) {
                resolverGate.started++;
                await wait;
              }
              return schema();
            }
          : schema,
        options
      ),
  };
});
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useNavigate: () => routing.navigate,
  useRouter: () => undefined,
  useBlocker: () => {},
}));
vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({ format: (value: string) => value, notice: null }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  routing.navigate.mockReset();
  routing.requestId = browseRequestId;
  document.documentElement.lang = 'fa';
  resolverGate.wait = null;
  resolverGate.started = 0;
});
const copy = (key: string, locale: 'en' | 'fa' = 'en') => tConsultation(key, locale);
const validation = (fields: unknown[]) =>
  Response.json(
    {
      error: {
        code: ErrorCodes.VALIDATION_INPUT_INVALID.code,
        fields,
        message: 'Private backend text',
        correlationId: browseRequestId,
      },
    },
    { status: 400 }
  );
const baseline = [
  {
    status: 'awaiting_customer_info',
    actor_type: 'staff',
    reason: 'Private requested detail',
    created_at: '2026-10-01T10:00:00Z',
  },
];
function detail(
  status = 'awaiting_customer_info',
  history = baseline,
  id = routing.requestId,
  profileId = browseProfileId
) {
  return {
    request: {
      id,
      profile_id: profileId,
      status,
      product_snapshot: { title: browseConsultation.title },
      submitted_at: '2026-10-01T09:00:00Z',
      staff_owner_username: null,
      staff_team: null,
      fee: null,
      scope: null,
      deliverables: null,
      expected_next_step: null,
      offer_valid_until: null,
      invoice_id: null,
      invoice_state: null,
      has_paid_invoice: false,
      accepted_at: null,
    },
    history,
    adjustments: [],
    refunds: [],
  };
}
function read(url: string) {
  if (url === '/api/profiles') return browseProfiles;
  if (url.includes('/products?')) return { products: [browseConsultation] };
  if (url.includes('/requests?')) return { requests: [], nextBefore: null };
  return detail();
}
function button(host: ParentNode, text: string) {
  const found = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === text
  );
  expect(found, text).toBeDefined();
  return found!;
}
function ConsultationDetailPage() {
  return <ConsultationRequestPage requestId={routing.requestId} />;
}
function ConsultationReplyPage() {
  return <ConsultationRequestPage requestId={routing.requestId} view="reply" />;
}
function ConsultationOfferPage() {
  return <ConsultationRequestPage requestId={routing.requestId} view="offer" />;
}

async function mount(
  Page:
    typeof ConsultationIntakePage | typeof ConsultationDetailPage | typeof ConsultationReplyPage,
  handler: (url: string, options?: RequestInit) => Promise<Response>,
  locale: 'en' | 'fa' = 'en',
  Provider = QueryProvider
) {
  document.documentElement.lang = locale;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(handler));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = async (actor = 'customer-one') =>
    act(async () =>
      root.render(
        <Provider>
          <AccountUserProvider value={actor}>
            <Page />
          </AccountUserProvider>
        </Provider>
      )
    );
  await render();
  const click = async (text: string) => {
    await vi.waitFor(() => expect(button(host, text).disabled).toBe(false));
    await act(async () => button(host, text).click());
  };
  const submit = async () =>
    act(async () =>
      host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    );
  const fill = async (value: string, selector = '#consultation-information') =>
    act(async () => {
      const input = host.querySelector<HTMLTextAreaElement>(selector)!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        value
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const select = async () =>
    act(async () => {
      host.querySelector<HTMLInputElement>('input[type=radio]')!.click();
      host.querySelector<HTMLInputElement>('#consultation-confirmation')!.click();
    });
  return {
    host,
    render,
    click,
    submit,
    fill,
    select,
    hide: async () =>
      act(async () =>
        root.render(
          <Provider>
            <AccountUserProvider value="customer-one">{null}</AccountUserProvider>
          </Provider>
        )
      ),
    close: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

it('keeps the same submission key when recovery races the original request', async () => {
  const submissionKey = '4a000000-0000-4000-8000-000000000001';
  const pendingKey = `barghsa.consultation-offering:${JSON.stringify(['customer-one', browseProfileId])}:submission`;
  sessionStorage.setItem(
    pendingKey,
    JSON.stringify({ productId: browseProductId, submissionKey, hasBrief: true })
  );
  let reads = 0;
  const writes: unknown[] = [];
  const view = await mount(ConsultationIntakePage, async (url, options) => {
    if (url.includes(`/requests/submissions/${submissionKey}?`)) {
      return Response.json({
        receipt: ++reads === 1 ? null : { requestId: browseRequestId, status: 'submitted' },
      });
    }
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return new Response(null, { status: 409 });
    }
    return Response.json(read(url));
  });
  try {
    await vi.waitFor(() =>
      expect(view.host.textContent).toContain(tConsultationBrief('checkHelp', 'en'))
    );
    await view.click(tConsultationBrief('check', 'en'));
    await vi.waitFor(() =>
      expect(view.host.textContent).toContain(tConsultationBrief('reenter', 'en'))
    );
    expect(view.host.querySelector('#consultation-brief')?.closest('details')?.open).toBe(true);
    expect(writes).toHaveLength(0);
    const brief = 'Assess the site for a mid-sized generator';
    await view.fill(brief, 'textarea[name=brief]');
    await view.click(copy('request'));
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      profileId: browseProfileId,
      productId: browseProductId,
      submissionKey,
      brief,
    });
    expect(sessionStorage.getItem(pendingKey)).not.toContain(brief);
    await vi.waitFor(() =>
      expect(view.host.textContent).toContain(tConsultationBrief('checkHelp', 'en'))
    );
    await view.click(tConsultationBrief('check', 'en'));
    await vi.waitFor(() => expect(routing.navigate).toHaveBeenCalled());
    expect(reads).toBe(2);
    expect(writes).toHaveLength(1);
    expect(sessionStorage.getItem(pendingKey)).toBeNull();
    expect(routing.navigate).toHaveBeenCalledWith({
      to: '/consultations/$requestId',
      params: { requestId: browseRequestId },
    });
  } finally {
    await view.close();
  }
});

it.each(['en', 'fa'] as const)(
  'intake gives linked product/confirmation feedback and first-field focus (%s)',
  async (locale) => {
    const writes: unknown[] = [];
    const view = await mount(
      ConsultationIntakePage,
      async (url, options) => {
        if (options?.method === 'POST') {
          writes.push(JSON.parse(String(options.body)));
          return Response.json({ requestId: browseRequestId, status: 'submitted' });
        }
        return Response.json(
          url.includes('/products?')
            ? {
                products: [
                  browseConsultation,
                  {
                    ...browseConsultation,
                    id: '86000000-0000-4000-8000-000000000099',
                    title: { en: 'Installation advice', fa: 'مشاوره نصب' },
                  },
                ],
              }
            : read(url)
        );
      },
      locale
    );
    try {
      await view.submit();
      await vi.waitFor(() =>
        expect(view.host.querySelector('#consultation-product-message')?.textContent).toBe(
          copy('productInvalid', locale)
        )
      );
      await vi.waitFor(() =>
        expect(document.activeElement?.id).toBe(`consultation-product-${browseProductId}`)
      );
      expect(view.host.querySelector('[role=radiogroup]')?.getAttribute('aria-invalid')).toBe(
        'true'
      );
      expect(view.host.querySelector('input[type=radio]')?.hasAttribute('aria-invalid')).toBe(
        false
      );
      expect(writes).toEqual([]);
      for (const [id, key] of [
        ['consultation-product', 'productInvalid'],
        ['consultation-confirmation', 'confirmationInvalid'],
      ] as const) {
        const message = view.host.querySelector(`#${id}-message`)!;
        expect(message.textContent).toBe(copy(key, locale));
        expect(message.getAttribute('role')).toBe('alert');
      }
      await act(async () =>
        view.host.querySelector<HTMLInputElement>('input[type=radio]')!.click()
      );
      await view.submit();
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('consultation-confirmation'));
      expect(view.host.querySelector('#consultation-confirmation-message')?.textContent).toBe(
        copy('confirmationInvalid', locale)
      );
      await act(async () =>
        view.host.querySelector<HTMLInputElement>('#consultation-confirmation')!.click()
      );
      await view.submit();
      await vi.waitFor(() =>
        expect(routing.navigate).toHaveBeenCalledWith({
          to: '/consultations/$requestId',
          params: { requestId: browseRequestId },
        })
      );
      expect(writes).toHaveLength(1);
    } finally {
      await view.close();
    }
  }
);

it.each(['denied', 'replaced'] as const)(
  'deferred intake cannot submit an older catalogue after it is %s',
  async (mode) => {
    let refreshing = false,
      release: (() => void) | undefined,
      writes = 0;
    const view = await mount(ConsultationIntakePage, async (url, options) => {
      if (options?.method === 'POST') {
        writes++;
        return Response.json({ requestId: browseRequestId, status: 'submitted' });
      }
      if (url.includes('/products?') && refreshing)
        return mode === 'denied'
          ? new Response('{}', { status: 403 })
          : Response.json({
              products: [{ ...browseConsultation, id: '86000000-0000-4000-8000-000000000005' }],
            });
      return Response.json(read(url));
    });
    try {
      await view.select();
      resolverGate.wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      refreshing = true;
      await act(async () => {
        view.host
          .querySelector('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        button(view.host, copy('refreshProducts')).click();
      });
      await vi.waitFor(() => expect(resolverGate.started).toBeGreaterThan(0));
      if (mode === 'denied') expect(view.host.textContent).toContain(copy('productsDenied'));
      else
        expect(view.host.querySelector<HTMLInputElement>('input[type=radio]')?.checked).toBe(false);
      await act(async () => release!());
      expect(writes).toBe(0);
      expect(routing.navigate).not.toHaveBeenCalled();
    } finally {
      resolverGate.wait = null;
      await view.close();
    }
  }
);

it('information read started before the command cannot prove its later ambiguous settlement', async () => {
  let reads = 0,
    writes = 0,
    releaseValidation: (() => void) | undefined,
    releaseRead: ((response: Response) => void) | undefined;
  const saved = {
    status: 'under_review',
    actor_type: 'customer',
    reason: 'Captured reply',
    created_at: '2026-10-01T11:00:00Z',
  };
  const view = await mount(ConsultationReplyPage, async (url, options) => {
    if (options?.method === 'POST') {
      writes++;
      return new Response('{}', { status: 503 });
    }
    if (++reads === 2)
      return new Promise<Response>((resolve) => {
        releaseRead = resolve;
      });
    return Response.json(reads > 2 ? detail('under_review', [...baseline, saved]) : read(url));
  });
  try {
    await view.fill(' Captured reply ');
    resolverGate.wait = new Promise<void>((resolve) => {
      releaseValidation = resolve;
    });
    await act(async () => {
      button(view.host, copy('informationReload')).click();
      view.host
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(releaseRead).toBeDefined());
    await act(async () => releaseValidation!());
    await vi.waitFor(() => expect(writes).toBe(1));
    resolverGate.wait = null;
    await act(async () =>
      releaseRead!(Response.json(detail('under_review', [...baseline, saved])))
    );
    expect(view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.value).toBe(
      ' Captured reply '
    );
    expect(
      view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.disabled
    ).toBe(true);
    expect(view.host.textContent).not.toContain(copy('infoSent'));
    await view.submit();
    expect(writes).toBe(1);
    await view.click(copy('informationReload'));
    expect(view.host.querySelector('form')).toBeNull();
    expect(view.host.textContent).toContain(copy('infoSent'));
  } finally {
    resolverGate.wait = null;
    await view.close();
  }
});
it('intake projects only public server fields and preserves valid selection/confirmation drafts', async () => {
  let fields: unknown[] = ['productId'];
  const view = await mount(ConsultationIntakePage, async (url, options) =>
    options?.method === 'POST' ? validation(fields) : Response.json(read(url))
  );
  try {
    await view.select();
    await view.submit();
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe(`consultation-product-${browseProductId}`)
    );
    expect(view.host.querySelector<HTMLInputElement>('#consultation-confirmation')?.checked).toBe(
      true
    );
    fields = ['productId', 'submissionKey'];
    await view.submit();
    await vi.waitFor(() => expect(view.host.textContent).toContain(copy('submitError')));
    expect(view.host.querySelector<HTMLInputElement>('input[type=radio]')?.disabled).toBe(false);
    expect(view.host.querySelector('#consultation-product-message')).toBeNull();
    expect(view.host.textContent).not.toContain('submissionKey');
    expect(view.host.textContent).not.toContain('Private backend text');
  } finally {
    await view.close();
  }
});
it('intake blocks simultaneous submits and retries a malformed result using the exact captured actor-bound key', async () => {
  const writes: unknown[] = [];
  let finish: ((response: Response) => void) | undefined;
  const view = await mount(ConsultationIntakePage, async (url, options) => {
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return writes.length === 1
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Response.json({ requestId: browseRequestId, status: 'submitted' });
    }
    return Response.json(read(url));
  });
  try {
    await view.select();
    await act(async () => {
      const form = view.host.querySelector('form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    await act(async () =>
      finish!(Response.json({ requestId: browseRequestId, status: 'under_review' }))
    );
    await vi.waitFor(() => expect(view.host.textContent).toContain(copy('intakeUnconfirmed')));
    expect(routing.navigate).not.toHaveBeenCalled();
    expect(view.host.querySelector<HTMLInputElement>('input[type=radio]')?.disabled).toBe(true);
    await view.submit();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual(writes[0]);
    expect(routing.navigate).toHaveBeenCalledOnce();
  } finally {
    await view.close();
  }
});
it('intake recovers a stalled acknowledgement with the original submission key', async () => {
  const writes: unknown[] = [];
  const stalled = Response.json(null);
  let finish: ((body: unknown) => void) | undefined;
  let signal: AbortSignal | null | undefined;
  vi.spyOn(stalled, 'json').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const receipt = { requestId: browseRequestId, status: 'submitted' };
  const view = await mount(ConsultationIntakePage, async (url, options) => {
    if (options?.method !== 'POST') return Response.json(read(url));
    writes.push(JSON.parse(String(options.body)));
    if (writes.length > 1) return Response.json(receipt);
    signal = options.signal;
    return stalled;
  });
  try {
    await view.select();
    vi.useFakeTimers();
    await view.submit();
    await vi.waitFor(() => expect(finish).toBeDefined());
    const submit = view.host.querySelector<HTMLButtonElement>('form button[type=submit]')!;
    expect(submit.disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(view.host.textContent).toContain(copy('intakeUnconfirmed'));
    expect(submit.disabled).toBe(false);
    expect(view.host.querySelector<HTMLInputElement>('input[type=radio]')?.disabled).toBe(true);
    expect(signal?.aborted).toBe(true);
    await act(async () => finish!(receipt));
    expect(routing.navigate).not.toHaveBeenCalled();
    expect(writes).toHaveLength(1);
    await view.submit();
    await vi.waitFor(() => expect(routing.navigate).toHaveBeenCalledTimes(1));
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
  } finally {
    vi.useRealTimers();
    await view.close();
  }
});

it('intake discards old actor settlement and starts a distinct key for the newly authorized account', async () => {
  const writes: unknown[] = [];
  let finish: ((response: Response) => void) | undefined;
  const view = await mount(ConsultationIntakePage, async (url, options) => {
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return writes.length === 1
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : new Response('{}', { status: 503 });
    }
    return Response.json(read(url));
  });
  try {
    await view.select();
    await view.submit();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    await view.render('customer-two');
    await view.select();
    await act(async () =>
      finish!(Response.json({ requestId: browseRequestId, status: 'submitted' }))
    );
    expect(routing.navigate).not.toHaveBeenCalled();
    await view.submit();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toMatchObject({ profileId: browseProfileId, productId: browseProductId });
    expect((writes[1] as { submissionKey: string }).submissionKey).not.toBe(
      (writes[0] as { submissionKey: string }).submissionKey
    );
  } finally {
    await view.close();
  }
});
it.each(['en', 'fa'] as const)(
  'information validates full 2000-character intent, links feedback and owns safe server focus (%s)',
  async (locale) => {
    const writes: unknown[] = [];
    let fields: unknown[] = ['reason'];
    const view = await mount(
      ConsultationReplyPage,
      async (url, options) => {
        if (options?.method === 'POST') {
          writes.push(JSON.parse(String(options.body)));
          return validation(fields);
        }
        return Response.json(read(url));
      },
      locale
    );
    try {
      await view.fill('x'.repeat(2001));
      await view.submit();
      await vi.waitFor(() =>
        expect(view.host.querySelector('#consultation-information-message')?.textContent).toBe(
          copy('informationInvalid', locale)
        )
      );
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('consultation-information'));
      expect(writes).toEqual([]);
      const field = view.host.querySelector('#consultation-information')!;
      expect(field.getAttribute('aria-describedby')).toContain(
        'consultation-information-description'
      );
      expect(field.getAttribute('aria-describedby')).toContain('consultation-information-message');
      const message = view.host.querySelector('#consultation-information-message')!;
      expect(message.getAttribute('role')).toBe('alert');
      await view.fill(' ' + 'x'.repeat(2000) + ' ');
      await view.submit();
      await vi.waitFor(() => expect(writes).toHaveLength(1));
      await vi.waitFor(() => expect(document.activeElement?.id).toBe('consultation-information'));
      expect(writes[0]).toEqual({ reason: 'x'.repeat(2000) });
      expect(
        view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.value
      ).toHaveLength(2002);
      fields = ['reason', 'expectedReviewHash'];
      await view.submit();
      await vi.waitFor(() => expect(writes).toHaveLength(2));
      expect(view.host.querySelector('#consultation-information-message')).toBeNull();
      expect(view.host.textContent).not.toContain('expectedReviewHash');
      expect(view.host.textContent).not.toContain('Private backend text');
    } finally {
      await view.close();
    }
  }
);
it('information clears only on an exact request/outcome acknowledgement', async () => {
  let saved = false;
  const view = await mount(ConsultationReplyPage, async (url, options) => {
    if (options?.method === 'POST') {
      saved = true;
      return Response.json({ requestId: browseRequestId, status: 'under_review' });
    }
    return Response.json(saved ? detail('under_review') : read(url));
  });
  try {
    await view.fill(' Exact reply ');
    await view.submit();
    await vi.waitFor(() => expect(view.host.querySelector('form')).toBeNull());
    expect(view.host.textContent).toContain(copy('infoSent'));
  } finally {
    await view.close();
  }
});
it('uncertain information remains locked through older editable and unrelated history reads until exact appended proof', async () => {
  let writes = 0,
    mode = 'old';
  const saved = {
    status: 'under_review',
    actor_type: 'customer',
    reason: 'Captured reply',
    created_at: '2026-10-01T11:00:00Z',
  };
  const view = await mount(ConsultationReplyPage, async (url, options) => {
    if (options?.method === 'POST') {
      writes++;
      return new Response('{}', { status: 503 });
    }
    return Response.json(
      mode === 'old'
        ? detail()
        : detail('under_review', [
            ...baseline,
            { ...saved, reason: 'Unrelated reply' },
            ...(mode === 'matching' ? [saved] : []),
          ])
    );
  });
  try {
    await view.fill(' Captured reply ');
    await view.submit();
    await vi.waitFor(() => expect(view.host.textContent).toContain(copy('informationUnconfirmed')));
    await view.submit();
    expect(writes).toBe(1);
    await view.click(copy('informationReload'));
    expect(
      view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.disabled
    ).toBe(true);
    await view.submit();
    expect(writes).toBe(1);
    mode = 'other';
    await view.click(copy('informationReload'));
    expect(view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.value).toBe(
      ' Captured reply '
    );
    await view.submit();
    expect(writes).toBe(1);
    mode = 'matching';
    await view.click(copy('informationReload'));
    expect(view.host.querySelector('form')).toBeNull();
    expect(view.host.textContent).toContain(copy('infoSent'));
    expect(writes).toBe(1);
  } finally {
    await view.close();
  }
});
it('information keeps a stalled reply locked until saved history confirms it', async () => {
  const stalled = Response.json(null);
  let finish: ((body: unknown) => void) | undefined;
  let signal: AbortSignal | null | undefined;
  let saved = false;
  let writes = 0;
  vi.spyOn(stalled, 'json').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const event = {
    status: 'under_review',
    actor_type: 'customer',
    reason: 'Captured reply',
    created_at: '2026-10-01T11:00:00Z',
  };
  const view = await mount(ConsultationReplyPage, async (url, options) => {
    if (options?.method !== 'POST')
      return Response.json(saved ? detail('under_review', [...baseline, event]) : read(url));
    writes++;
    signal = options.signal;
    return stalled;
  });
  try {
    await view.fill(' Captured reply ');
    vi.useFakeTimers();
    await view.submit();
    await vi.waitFor(() => expect(finish).toBeDefined());
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(view.host.textContent).toContain(copy('informationUnconfirmed'));
    const input = view.host.querySelector<HTMLTextAreaElement>('#consultation-information')!;
    expect(input.disabled).toBe(true);
    expect(input.value).toBe(' Captured reply ');
    expect(signal?.aborted).toBe(true);
    await act(async () => finish!({ requestId: routing.requestId, status: 'under_review' }));
    expect(view.host.textContent).not.toContain(copy('infoSent'));
    await view.submit();
    expect(writes).toBe(1);
    saved = true;
    await view.click(copy('informationReload'));
    expect(view.host.textContent).toContain(copy('infoSent'));
    expect(view.host.querySelector('#consultation-information')).toBeNull();
    expect(writes).toBe(1);
  } finally {
    vi.useRealTimers();
    await view.close();
  }
});

it.each(['accept', 'decline'] as const)(
  'offer %s requires a bound acknowledgement or a fresh saved outcome',
  async (decision) => {
    const invoiceId = '77000000-0000-4000-8000-000000000001';
    const validUntil = '2099-01-01T00:00:00.000Z';
    const hash = 'c'.repeat(64);
    const review = {
      schemaVersion: 1,
      scope: {
        action: `consultation.offer-${decision}`,
        profileId: browseProfileId,
        resourceId: routing.requestId,
      },
      hash,
      data: {
        decision,
        serviceTitle: browseConsultation.title,
        scope: 'Offer scope',
        deliverables: 'Report',
        fee: '500000',
        previousFee: '0',
        validUntil,
        acceptedAt: null,
        invoice: {
          id: invoiceId,
          state: 'Unpaid',
          totalAmount: '500000',
          paidAmount: '0',
          adjustmentKind: null,
        },
        outcome: decision === 'decline' ? 'cancel_unpaid_invoice' : 'payment_required',
      },
    };
    let saved = false;
    let finish: ((body: unknown) => void) | undefined;
    let signal: AbortSignal | null | undefined;
    const reads: RequestCache[] = [];
    const writes: unknown[] = [];
    const stalled = Response.json(null);
    vi.spyOn(stalled, 'json').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const view = await mount(ConsultationOfferPage, async (url, options) => {
      if (options?.method === 'POST') {
        if (url.endsWith('/offer-review')) return Response.json(review);
        writes.push(JSON.parse(String(options.body)));
        signal = options.signal;
        return decision === 'decline'
          ? stalled
          : Response.json({
              requestId: routing.requestId,
              status: 'offer_pending',
              invoiceId: browseProductId,
              paymentRequired: true,
              financialReview: review,
            });
      }
      if (url === `/api/consultations/requests/${routing.requestId}` && options?.cache)
        reads.push(options.cache);
      const detailStatus = saved ? 'offer_declined' : 'offer_pending';
      const result = detail(detailStatus);
      return Response.json({
        ...result,
        request: {
          ...result.request,
          fee: review.data.fee,
          scope: review.data.scope,
          deliverables: review.data.deliverables,
          offer_valid_until: validUntil,
          invoice_id: invoiceId,
          invoice_state: saved ? 'Cancelled' : 'Unpaid',
        },
      });
    });
    try {
      const decisionText = copy(decision === 'decline' ? 'declineOffer' : 'acceptOffer');
      await view.click(copy(decision === 'decline' ? 'reviewDecline' : 'reviewAcceptance'));
      const dialog = document.querySelector('[data-slot=dialog-content]')!;
      const confirm = button(dialog, decisionText);
      expect(confirm.disabled).toBe(true);
      const phrase = dialog.querySelector<HTMLInputElement>(
        '[data-slot=destructive-confirmation] input'
      );
      if (decision === 'decline') {
        expect(phrase).not.toBeNull();
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
            phrase,
            confirmationText('phrase', 'en')
          );
          phrase!.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      const ack = dialog.querySelector<HTMLElement>('[role=checkbox]')!;
      await act(async () => ack.click());
      expect(confirm.disabled).toBe(false);
      const readsBefore = reads.length;
      if (decision === 'decline') vi.useFakeTimers();
      await act(async () => confirm.click());
      expect(writes).toEqual([{ expectedReviewHash: hash }]);
      if (decision === 'decline') {
        await vi.waitFor(() => expect(finish).toBeDefined());
        saved = true;
        await act(async () => vi.advanceTimersByTimeAsync(15_000));
        expect(signal?.aborted).toBe(true);
        expect(view.host.textContent).toContain(copy('status_offer_declined'));
        expect(view.host.textContent).not.toContain(copy('decisionUnconfirmed'));
        await act(async () =>
          finish!({
            requestId: routing.requestId,
            status: 'offer_declined',
            financialReview: review,
          })
        );
      } else {
        expect(view.host.textContent).toContain(copy('decisionUnconfirmed'));
        expect(button(view.host, copy('reviewDecline')).disabled).toBe(true);
      }
      expect(reads.slice(readsBefore)).toEqual(['no-store']);
      expect(routing.navigate).not.toHaveBeenCalled();
      expect(writes).toHaveLength(1);
    } finally {
      vi.useRealTimers();
      await view.close();
    }
  }
);

it('offers acceptance without a payment action when the reviewed adjustment is already paid', async () => {
  const result = detail('offer_pending');
  const invoiceId = browseProductId;
  const validUntil = '2099-01-01T00:00:00.000Z';
  const scope = 'Offer scope';
  const deliverables = 'Report';
  const fee = '7500000';
  const request = {
    ...result.request,
    fee,
    scope,
    deliverables,
    offer_valid_until: validUntil,
    invoice_id: invoiceId,
    invoice_state: 'Paid',
    has_paid_invoice: true,
  };
  const view = await mount(ConsultationOfferPage, async (url, options) => {
    if (options?.method === 'POST') {
      expect(url.endsWith('/offer-review')).toBe(true);
      return Response.json({
        schemaVersion: 1,
        scope: {
          action: 'consultation.offer-accept',
          profileId: browseProfileId,
          resourceId: routing.requestId,
        },
        hash: 'a'.repeat(64),
        data: {
          decision: 'accept',
          serviceTitle: browseConsultation.title,
          scope,
          deliverables,
          fee,
          previousFee: '5000000',
          validUntil,
          acceptedAt: null,
          invoice: {
            id: invoiceId,
            state: 'Paid',
            totalAmount: '2500000',
            paidAmount: '2500000',
            adjustmentKind: 'charge',
          },
          outcome: 'accepted_paid',
        },
      });
    }
    if (url.startsWith('/api/wallet/')) return Response.json({ balance: '0', currency: 'IRR' });
    return Response.json({ ...result, request });
  });
  try {
    await view.click(copy('reviewAcceptance'));
    const dialog = document.querySelector('[data-slot=dialog-content]')!;
    expect(dialog.textContent).toContain(copy('decisionReviewPaidOutcome'));
    expect(dialog.textContent).toContain(copy('decisionReviewPreviousFee'));
    const amount = dialog.querySelector('dt')!;
    expect(amount.textContent).toBe(copy('decisionReviewAlreadyPaid'));
    expect(amount.nextElementSibling?.textContent).toContain('2,500,000');
    expect(dialog.textContent).toContain('7,500,000');
    expect(dialog.querySelector('[data-testid="order-wallet-balance"]')).toBeNull();
    expect(button(dialog, copy('confirmAcceptance')).disabled).toBe(true);
    expect([...dialog.querySelectorAll('button')].map((item) => item.textContent)).not.toContain(
      copy('acceptOffer')
    );
  } finally {
    await view.close();
  }
});

it('information ignores late write settlement after request scope changes, preserving the newer draft', async () => {
  let finish: ((value: Response) => void) | undefined;
  const view = await mount(ConsultationReplyPage, async (url, options) =>
    options?.method === 'POST'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Response.json(read(url))
  );
  try {
    await view.fill('Original request reply');
    await view.submit();
    await vi.waitFor(() => expect(finish).toBeDefined());
    routing.requestId = '86000000-0000-4000-8000-000000000004';
    await view.render();
    await view.fill('New request draft');
    await act(async () =>
      finish!(Response.json({ requestId: browseRequestId, status: 'under_review' }))
    );
    expect(view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.value).toBe(
      'New request draft'
    );
    expect(view.host.textContent).not.toContain(copy('infoSent'));
  } finally {
    await view.close();
  }
});
it.each(['denied-write', 'malformed-read'] as const)(
  'information withdraws accepted private details/history on %s',
  async (mode) => {
    let posted = false;
    const view = await mount(ConsultationReplyPage, async (url, options) => {
      if (options?.method === 'POST') {
        posted = true;
        return mode === 'denied-write'
          ? Response.json(
              {
                error: {
                  code: 'NOT_FOUND',
                  message: 'Private backend text',
                  correlationId: browseRequestId,
                },
              },
              { status: 404 }
            )
          : new Response('{}', { status: 503 });
      }
      return posted
        ? mode === 'denied-write'
          ? new Response('{}', { status: 404 })
          : Response.json({ request: { id: browseRequestId } })
        : Response.json(read(url));
    });
    try {
      await view.fill('Retained private reply');
      await view.submit();
      await vi.waitFor(() => expect(posted).toBe(true));
      if (mode === 'malformed-read') await view.click(copy('informationReload'));
      await vi.waitFor(() => expect(view.host.querySelector('form')).toBeNull());
      expect(view.host.querySelector('form')).toBeNull();
      expect(view.host.textContent).not.toContain('Private requested detail');
      expect(view.host.textContent).not.toContain(browseConsultation.title.en);
      expect(view.host.textContent).toContain(
        mode === 'denied-write' ? 'Record unavailable.' : copy('detailLoadError')
      );
    } finally {
      await view.close();
    }
  }
);

function SeparateConsultationSurfaces() {
  return (
    <>
      <ConsultationIntakePage />
      <ConsultationsPage />
    </>
  );
}

it('history denial preserves an unconfirmed intake and its exact original retry body', async () => {
  const writes: unknown[] = [];
  let denied = false;
  const view = await mount(SeparateConsultationSurfaces, async (url, options) => {
    if (options?.method === 'POST') {
      writes.push(JSON.parse(String(options.body)));
      return Response.json(
        writes.length === 1 ? {} : { requestId: browseRequestId, status: 'submitted' }
      );
    }
    if (url.includes('/requests?'))
      return denied
        ? new Response('{}', { status: 403 })
        : Response.json({
            requests: [
              {
                id: browseRequestId,
                status: 'submitted',
                product_snapshot: { title: browseConsultation.title },
                submitted_at: '2026-10-01T09:00:00Z',
                staff_owner_username: null,
                staff_team: null,
                expected_next_step: null,
                invoice_id: null,
                invoice_state: null,
                accepted_at: null,
                offer_valid_until: null,
                refund_pending: false,
              },
            ],
            nextBefore: browseRequestId,
          });
    return Response.json(read(url));
  });
  try {
    await view.select();
    await view.submit();
    await vi.waitFor(() => expect(view.host.textContent).toContain(copy('intakeUnconfirmed')));
    denied = true;
    await act(async () =>
      view.host.querySelector<HTMLButtonElement>('nav[aria-label="History pages"] button')!.click()
    );
    await vi.waitFor(() =>
      expect(view.host.querySelector('[data-slot=list-content] [role=alert]')).not.toBeNull()
    );
    expect(view.host.textContent).toContain(copy('intakeUnconfirmed'));
    expect(view.host.querySelector('input[type=radio]')?.hasAttribute('disabled')).toBe(true);
    expect(writes).toHaveLength(1);
    await view.submit();
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual(writes[0]);
    expect(routing.navigate).toHaveBeenCalledWith({
      to: '/consultations/$requestId',
      params: { requestId: browseRequestId },
    });
  } finally {
    await view.close();
  }
});

it.each(['fee', 'adjustment', 'refund'] as const)(
  'rejects numeric consultation %s money before trusted detail rendering',
  async (field) => {
    const value = {
      ...detail(),
      request: { ...detail().request },
      adjustments: [] as unknown[],
      refunds: [] as unknown[],
    };
    const numeric = JSON.parse('9007199254740993') as number;
    if (field === 'fee') Object.assign(value.request, { fee: numeric });
    if (field === 'adjustment')
      value.adjustments.push({
        id: 'adjustment',
        amount: numeric,
        adjustment_kind: 'charge',
        state: 'Paid',
      });
    if (field === 'refund')
      value.refunds.push({
        id: 'refund',
        amount: numeric,
        state: 'Approved',
        destination: 'wallet',
      });
    const view = await mount(ConsultationDetailPage, async () => Response.json(value));
    try {
      expect(view.host.querySelector('form')).toBeNull();
      expect(view.host.textContent).not.toContain('Private requested detail');
      expect(view.host.textContent).toContain(copy('detailLoadError'));
    } finally {
      await view.close();
    }
  }
);

it('recovers locally from invalid consultation display and authority fields', async () => {
  const original = detail();
  const replies = [
    { ...original, request: { ...original.request, scope: { private: 'Invalid scope' } } },
    { ...original, history: [{ ...baseline[0], actor_name: { private: 'Invalid name' } }] },
    { ...original, request: { ...original.request, has_paid_invoice: 'false' } },
    original,
  ];
  let reads = 0;
  const view = await mount(ConsultationReplyPage, async () => Response.json(replies[reads++]));
  try {
    for (let read = 1; read <= 3; read++) {
      expect(reads).toBe(read);
      expect(view.host.querySelector('h1')).not.toBeNull();
      expect(view.host.querySelector('form')).toBeNull();
      expect(view.host.textContent).toContain(copy('detailLoadError'));
      await view.click(copy('informationReload'));
    }
    expect(reads).toBe(4);
    expect(view.host.querySelector('form')).not.toBeNull();
    expect(view.host.textContent).toContain('Private requested detail');
  } finally {
    await view.close();
  }
});

it('keeps consultation detail reads manual and cancels an explicit reload on unmount', async () => {
  let reads = 0,
    finish!: (response: Response) => void,
    signal!: AbortSignal;
  const writes: unknown[] = [];
  const view = await mount(ConsultationReplyPage, async (url, init) => {
    if (init?.method) {
      writes.push(init.body);
      return validation(['reason']);
    }
    if (++reads === 2) {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    return Response.json(read(url));
  });
  await view.fill('Unsent reply');
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(reads).toBe(1);
  await view.click(copy('informationReload'));
  expect(signal).toBeInstanceOf(AbortSignal);
  expect(signal.aborted).toBe(false);
  await view.close();
  expect(signal.aborted).toBe(true);
  await act(async () => finish(Response.json(detail())));
  expect(view.host.textContent).toBe('');
  expect(writes).toEqual([]);
});

it('cancels an old consultation read after a profile revision without replacing its provider', async () => {
  let phase = 'accepted',
    signal!: AbortSignal,
    finish!: (response: Response) => void;
  const view = await mount(
    ConsultationReplyPage,
    async (url, init) => {
      if (phase === 'denied') return new Response('{}', { status: 403 });
      if (phase === 'pending') {
        signal = init?.signal as AbortSignal;
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return Response.json(read(url));
    },
    'en',
    QueryComponentProvider
  );
  try {
    await view.fill('Old private draft');
    phase = 'pending';
    await view.click(copy('informationReload'));
    phase = 'denied';
    await act(async () => refreshProfileContext());
    expect(signal.aborted).toBe(true);
    await act(async () => finish(Response.json(detail())));
    expect(view.host.querySelector('form')).toBeNull();
    expect(view.host.textContent).not.toContain('Private requested detail');
    expect(view.host.textContent).not.toContain('Old private draft');
    expect(view.host.querySelector('[role=alert]')?.textContent).toBe('Record unavailable.');
    expect(view.host.textContent).not.toContain(copy('informationReload'));
  } finally {
    await view.close();
  }
});

it('keeps a missing consultation on a safe terminal view', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ message: 'Private API data' }, { status: 404 })
  );
  const view = await mount(ConsultationDetailPage, fetcher);
  try {
    expect(view.host.querySelector('[role=alert]')?.textContent).toBe('Record unavailable.');
    expect(view.host.textContent).not.toContain('Private API data');
    expect(view.host.textContent).not.toContain(copy('informationReload'));
    expect(view.host.querySelector('form')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    await view.close();
  }
});

it.each([401, 403, 404])(
  'withdraws consultation details after a denied refresh (%s)',
  async (status) => {
    let denied = false;
    const fetcher = vi.fn(async () =>
      denied ? Response.json({ message: 'Private API data' }, { status }) : Response.json(detail())
    );
    const view = await mount(ConsultationReplyPage, fetcher);
    try {
      await view.fill('Private consultation draft');
      denied = true;
      await view.click(copy('informationReload'));
      expect(view.host.querySelector('[role=alert]')?.textContent).toBe('Record unavailable.');
      expect(view.host.querySelector('form')).toBeNull();
      expect(view.host.textContent).not.toContain('Private API data');
      expect(view.host.textContent).not.toContain('Private requested detail');
      expect(view.host.textContent).not.toContain(copy('informationReload'));
      expect(fetcher).toHaveBeenCalledTimes(2);

      denied = false;
      await act(async () => refreshProfileContext());
      expect(view.host.querySelector<HTMLTextAreaElement>('#consultation-information')?.value).toBe(
        ''
      );
      expect(fetcher).toHaveBeenCalledTimes(3);
    } finally {
      await view.close();
    }
  }
);

it('keeps unsent consultation information through a rejected fresh read and authorized manual recovery', async () => {
  let valid = true,
    reads = 0;
  const view = await mount(ConsultationReplyPage, async () => {
    reads++;
    return Response.json(valid ? detail() : { request: { id: routing.requestId } });
  });
  try {
    await view.fill(' Raw retained reply ');
    valid = false;
    await view.click(copy('informationReload'));
    expect(view.host.querySelector('form')).toBeNull();
    expect(view.host.textContent).not.toContain('Private requested detail');
    valid = true;
    await view.click(copy('informationReload'));
    expect(view.host.querySelector<HTMLTextAreaElement>('#consultation-information')!.value).toBe(
      ' Raw retained reply '
    );
    expect(reads).toBe(3);
  } finally {
    await view.close();
  }
});

it('renders consultation fee and ledger amounts exactly from decimal strings', async () => {
  const value = {
    ...detail(),
    request: { ...detail().request, fee: '9007199254740993' },
    adjustments: [
      { id: 'adjustment', amount: '9007199254740993', adjustment_kind: 'charge', state: 'Paid' },
    ],
    refunds: [
      { id: 'refund', amount: '9007199254740993', state: 'Completed', destination: 'wallet' },
    ],
  };
  const view = await mount(ConsultationDetailPage, async () => Response.json(value));
  try {
    expect(view.host.textContent).toContain(new Intl.NumberFormat('en').format(9007199254740993n));
    expect(view.host.querySelector('form')).toBeNull();
    expect(
      view.host.querySelector(`a[href="/consultations/${routing.requestId}/reply"]`)
    ).not.toBeNull();
  } finally {
    await view.close();
  }
});

it.each([ConsultationIntakePage, ConsultationsPage])(
  'keeps %p reads manual and cancels them on unmount',
  async (Page) => {
    const signals: AbortSignal[] = [],
      finish: ((response: Response) => void)[] = [],
      paths: string[] = [];
    const view = await mount(
      Page,
      async (url, init) => {
        paths.push(url);
        if (url.includes('/products?') || url.includes('/requests?')) {
          signals.push(init?.signal as AbortSignal);
          return new Promise<Response>((resolve) => {
            finish.push(resolve);
          });
        }
        return Response.json(read(url));
      },
      'en',
      QueryComponentProvider
    );
    try {
      expect(signals).toHaveLength(1);
      expect(signals.every((signal) => !signal.aborted)).toBe(true);
      const before = paths.length;
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('online'));
      });
      expect(paths).toHaveLength(before);
      await view.hide();
      expect(signals.every((signal) => signal.aborted)).toBe(true);
      await act(async () => {
        for (let i = 0; i < finish.length; i++)
          finish[i]!(
            Response.json(
              read(paths.filter((p) => p.includes('/products?') || p.includes('/requests?'))[i]!)
            )
          );
      });
      expect(view.host.textContent).toBe('');
    } finally {
      await view.close();
    }
  }
);

it.each([ConsultationIntakePage, ConsultationsPage])(
  'cancels %p reads on account replacement and ignores old private replies',
  async (Page) => {
    let next = false;
    const signals: AbortSignal[] = [],
      finish: ((response: Response) => void)[] = [],
      paths: string[] = [];
    const view = await mount(
      Page,
      async (url, init) => {
        if (next) return new Response('{}', { status: 403 });
        if (url.includes('/products?') || url.includes('/requests?')) {
          signals.push(init?.signal as AbortSignal);
          paths.push(url);
          return new Promise<Response>((resolve) => {
            finish.push(resolve);
          });
        }
        return Response.json(read(url));
      },
      'en',
      QueryComponentProvider
    );
    try {
      expect(signals).toHaveLength(1);
      next = true;
      await view.render('customer-two');
      expect(signals.every((signal) => signal.aborted)).toBe(true);
      await act(async () => {
        for (let i = 0; i < finish.length; i++) finish[i]!(Response.json(read(paths[i]!)));
      });
      expect(view.host.querySelector('input[type=radio]')).toBeNull();
      expect(view.host.textContent).not.toContain(browseConsultation.title.en);
      expect(view.host.textContent).toContain(
        'This history is no longer available. Retry to check your current access.'
      );
      expect(routing.navigate).not.toHaveBeenCalled();
    } finally {
      await view.close();
    }
  }
);

it('refuses a blank consultation profile owner before starting catalogue or history reads', async () => {
  const paths: string[] = [];
  const view = await mount(ConsultationIntakePage, async (url) => {
    paths.push(url);
    return Response.json({
      activeProfileId: ' ',
      profiles: [{ id: ' ', profileType: 'INDIVIDUAL' }],
    });
  });
  try {
    expect(paths).toEqual(['/api/profiles']);
    expect(view.host.querySelector('input[type=radio]')).toBeNull();
    expect(view.host.textContent).toContain(copy('profileLoadError'));
  } finally {
    await view.close();
  }
});
