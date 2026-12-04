import { chooseComboboxOption } from '../test/choose-combobox-option.js';
import { QueryProvider } from '../test/query-provider.js';
import { act, type ComponentType, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { fireEvent, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CustomerTicketsPage, StaffTicketsPage } from './TicketsPage.js';
import { AccountUserProvider } from '../hooks/useAccountUser.js';
import { tTicketForms } from '@barghsa/i18n/ticket-forms';
import { actualClosurePreview } from '../components/profile-lifecycle-test-fixture.js';
import {
  supportTicket,
  supportQueue,
  supportPeople,
  supportTeams as fixtureTeams,
  supportComments,
} from '../test/support-queue-fixtures.js';

const supportTeamId = '33333333-3333-4333-8333-333333333333';
const supportTeams = fixtureTeams.map((team) => ({ ...team, id: supportTeamId }));
const search = vi.hoisted(() => ({ value: {} as { scope?: string; ticketId?: string } }));
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => search.value,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock('../hooks/useAccountTime.js', () => ({
  useAccountTime: () => ({ format: (value: string) => value, notice: null }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  search.value = {};
  document.documentElement.lang = 'fa';
});
function button(host: ParentNode, label: string) {
  const found = Array.from(host.querySelectorAll('button')).find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label
  );
  expect(found, label).toBeDefined();
  return found!;
}
async function mount(Page: ComponentType) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  document.documentElement.lang = 'en';
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <QueryProvider>
        {
          <AccountUserProvider value={Page === StaffTicketsPage ? 'staff' : 'customer'}>
            <Page />
          </AccountUserProvider>
        }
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
function data(url: string) {
  if (url.includes('?')) return supportQueue;
  if (url.endsWith('/comments')) return supportComments;
  if (url.endsWith('/assignees')) return supportPeople;
  if (url.endsWith('/teams')) return supportTeams;
  if (url.endsWith('/options')) return { profiles: [], records: [] };
  return supportTicket;
}
async function change(host: ParentNode, selector: string, value: string) {
  const field = host.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    selector
  )!;
  const prototype =
    field.tagName === 'SELECT'
      ? HTMLSelectElement.prototype
      : field.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(
      new Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })
    );
  });
}
for (const Page of [CustomerTicketsPage, StaffTicketsPage]) {
  it(`${Page.name}: failed page recovery keeps accepted rows, selected conversation and drafts; retry only reads that page`, async () => {
    let status = 503;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options?: RequestInit) => {
        calls.push(url);
        if (options?.method)
          return Response.json(
            { error: { code: 'VALIDATION:INPUT:INVALID', fields: ['body'] } },
            { status: 400 }
          );
        if (url.includes('?') && status !== 200) return new Response('{}', { status });
        return Response.json(data(url));
      })
    );
    const { host, close } = await mount(Page);
    const internalNote = 'input[name="ticket-reply-mode"][value="internal"]';
    try {
      status = 200;
      await act(async () => button(host, 'Retry').click());
      await act(async () => button(host, supportTicket.subject).click());
      await change(host, '#ticket-reply', 'Unsaved response');
      const beforeView = calls.length;
      await act(async () => button(host, 'Table').click());
      await act(async () => button(host, 'Cards').click());
      expect(calls).toHaveLength(beforeView);
      expect(host.querySelector<HTMLTextAreaElement>('#ticket-reply')?.value).toBe(
        'Unsaved response'
      );
      if (Page === StaffTicketsPage) {
        await act(async () => host.querySelector<HTMLInputElement>(internalNote)!.click());
        await change(host, '#ticket-reply', 'Unsaved response');
        await change(host, '#ticket-status-reason', 'Awaiting another document');
        await chooseComboboxOption(
          host.querySelector<HTMLInputElement>('#ticket-team')!,
          'Delivery team'
        );
        await chooseComboboxOption(
          host.querySelector<HTMLInputElement>('#ticket-assignee')!,
          'Other agent'
        );
      }
      await act(async () => {
        button(
          host,
          Page === StaffTicketsPage ? tTicketForms('saveInternalNote', 'en') : 'Send reply'
        ).click();
        await vi.dynamicImportSettled();
      });
      expect(host.textContent).toContain(tTicketForms('replyInvalid', 'en'));
      status = 503;
      await act(async () => button(host, 'Next').click());
      expect(host.querySelector('[data-slot="ticket-queue-records"]')?.textContent).toContain(
        supportTicket.subject
      );
      expect(host.querySelector('[data-slot="ticket-detail"] header h2')?.textContent).toBe(
        supportTicket.subject
      );
      expect(host.querySelector<HTMLTextAreaElement>('#ticket-reply')?.value).toBe(
        'Unsaved response'
      );
      expect(host.querySelector('[aria-current="page"]')?.textContent).toBe('1');
      const failedQuery = calls.at(-1)!;
      expect(new URL(failedQuery, 'https://local').searchParams.get('page')).toBe('2');
      const count = calls.length;
      status = 200;
      await act(async () => button(host, 'Retry').click());
      expect(calls.slice(count)).toEqual([failedQuery]);
      expect(host.textContent).toContain(tTicketForms('replyInvalid', 'en'));
      expect(host.querySelector('[aria-current="page"]')?.textContent).toBe('2');
      expect(host.querySelector<HTMLTextAreaElement>('#ticket-reply')?.value).toBe(
        'Unsaved response'
      );
      if (Page === StaffTicketsPage) {
        expect(host.querySelector<HTMLTextAreaElement>('#ticket-status-reason')?.value).toBe(
          'Awaiting another document'
        );
        expect(host.querySelector<HTMLInputElement>(internalNote)?.checked).toBe(true);
        expect(host.querySelector<HTMLInputElement>('#ticket-assignee')?.value).toBe('Other agent');
        expect(host.querySelector<HTMLInputElement>('#ticket-team')?.value).toBe('Delivery team');
      }
    } finally {
      await close();
    }
  });
}
it('queue permission denial invalidates a racing detail response and clears selected work', async () => {
  let status = 200;
  let finish: ((response: Response) => void) | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith(supportTicket.id))
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      if (url.includes('?') && status !== 200) return new Response('{}', { status });
      return Response.json(data(url));
    })
  );
  const { host, close } = await mount(StaffTicketsPage);
  try {
    await act(async () => button(host, supportTicket.subject).click());
    status = 403;
    await act(async () => button(host, 'Refresh tickets').click());
    await act(async () => finish!(Response.json(supportTicket)));
    expect(host.querySelector('[data-slot="ticket-queue-records"]')).toBeNull();
    expect(host.querySelector('article')).toBeNull();
    expect(host.querySelector('[data-slot="list-content"] button')).toBeNull();
    expect(host.textContent).toContain('no longer have permission');
  } finally {
    await close();
  }
});
it('detail failure retries only the selected ticket and comments, without reloading the queue', async () => {
  let status = 503;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return url.endsWith(supportTicket.id) && status !== 200
        ? new Response('{}', { status })
        : Response.json(data(url));
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    await act(async () => button(host, supportTicket.subject).click());
    expect(host.querySelector('[data-slot="ticket-queue-records"]')).not.toBeNull();
    const count = calls.length;
    status = 200;
    await act(async () => button(host, 'Retry').click());
    expect(calls.slice(count)).toEqual([
      `/api/tickets/${supportTicket.id}`,
      `/api/tickets/${supportTicket.id}/comments`,
    ]);
    expect(host.querySelector('[data-slot="ticket-detail"] header h2')?.textContent).toBe(
      supportTicket.subject
    );
    expect(host.textContent).toContain('Public answer');
    expect(host.textContent).not.toContain('Private staff reasoning');
  } finally {
    await close();
  }
});
it('ticket creation options recover locally while preserving text and file input identity', async () => {
  let status = 503;
  let finish!: (response: Response) => void;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return url.endsWith('/options') && status !== 200
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : Response.json(data(url));
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  const alerts: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement && node.matches('[role="alert"]'))
          alerts.push(node.textContent ?? '');
      }
    }
  });
  observer.observe(host, { childList: true, subtree: true });
  try {
    await act(async () => button(host, 'Create ticket').click());
    expect(host.querySelector('[data-slot="ticket-intake-form"] [role="status"]')).not.toBeNull();
    expect(alerts.join(' ')).not.toContain('Ticket options could not be loaded');
    await act(async () => finish(new Response('{}', { status })));
    await change(host, '#ticket-subject', 'Draft subject');
    await change(host, '#ticket-body', 'Draft body');
    const fileInput = host.querySelector('#ticket-files');
    const count = calls.length;
    status = 200;
    await act(async () => button(host, 'Retry').click());
    expect(calls.slice(count)).toEqual(['/api/tickets/options']);
    expect(host.querySelector<HTMLInputElement>('#ticket-subject')?.value).toBe('Draft subject');
    expect(host.querySelector<HTMLTextAreaElement>('#ticket-body')?.value).toBe('Draft body');
    expect(host.querySelector('#ticket-files')).toBe(fileInput);
  } finally {
    observer.disconnect();
    await close();
  }
});
it('assignment resource failure recovers independently from ticket and reply draft', async () => {
  let status = 503;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return url.endsWith('/teams') && status !== 200
        ? new Response('{}', { status })
        : Response.json(data(url));
    })
  );
  const { host, close } = await mount(StaffTicketsPage);
  try {
    await act(async () => button(host, supportTicket.subject).click());
    await change(host, '#ticket-reply', 'Reply draft');
    expect(host.querySelector<HTMLInputElement>('#ticket-team')?.matches(':disabled')).toBe(true);
    const count = calls.length;
    status = 200;
    await act(async () => button(host, 'Retry').click());
    expect(calls.slice(count)).toEqual([
      '/api/staff/tickets/assignees',
      '/api/staff/tickets/teams',
    ]);
    expect(host.querySelector<HTMLTextAreaElement>('#ticket-reply')?.value).toBe('Reply draft');
    expect(host.querySelector<HTMLInputElement>('#ticket-team')?.matches(':disabled')).toBe(false);
    expect(host.textContent).toContain('Private staff reasoning');
  } finally {
    await close();
  }
});
it('a malformed queue refresh retains accepted rows, while a changed filter cannot show older rows', async () => {
  let malformed = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(url.includes('?') && malformed ? { data: null } : data(url))
    )
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    malformed = true;
    await act(async () => button(host, 'Refresh tickets').click());
    expect(host.querySelector('[data-slot="ticket-queue-records"]')?.textContent).toContain(
      supportTicket.subject
    );
    await change(host, '#ticket-filter', 'resolved');
    expect(host.querySelector('[data-slot="ticket-queue-records"]')).toBeNull();
    expect(host.querySelector('[role="alert"]')).not.toBeNull();
  } finally {
    await close();
  }
});
it('active-profile deep links still load their selected ticket when the queue is empty', async () => {
  search.value = { scope: 'active', ticketId: supportTicket.id };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return Response.json(url.includes('?') ? { data: [], totalPages: 1 } : data(url));
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    expect(host.querySelector('[data-slot="ticket-detail"] header h2')?.textContent).toBe(
      supportTicket.subject
    );
    expect(host.textContent).toContain('No tickets');
    expect(
      new URL(
        calls.find((url) => url.includes('?'))!,
        'https://local'
      ).searchParams.get('scope')
    ).toBe('active');
  } finally {
    await close();
  }
});

it('queue recovery preserves the mounted closure review, confirmation and password; denial removes them', async () => {
  let status = 200;
  let previewReads = 0;
  const closureTicket = { ...supportTicket, privacyRequestType: 'closure' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/closure-preview')) {
        previewReads++;
        return Response.json({
          ...actualClosurePreview(),
          ticketId: supportTicket.id,
          ownerUserId: supportTicket.userId,
        });
      }
      if (url.includes('?'))
        return status === 200
          ? Response.json({
              ...supportQueue,
              data: [closureTicket],
              viewer: { ...supportQueue.viewer, canApproveClosure: true },
            })
          : new Response('{}', { status });
      return Response.json(url.endsWith(supportTicket.id) ? closureTicket : data(url));
    })
  );
  const { host, close } = await mount(StaffTicketsPage);
  try {
    await act(async () => button(host, supportTicket.subject).click());
    await change(host, 'input[name="password"][type="password"]', 'Local draft password');
    const password = host.querySelector<HTMLInputElement>(
      'input[name="password"][type="password"]'
    )!;
    const confirmation = password
      .closest('section')!
      .querySelector<HTMLInputElement>('input[type=checkbox]')!;
    await act(async () => confirmation.click());
    status = 503;
    await act(async () => button(host, 'Refresh tickets').click());
    status = 200;
    await act(async () => button(host, 'Retry').click());
    expect(host.querySelector('input[name="password"][type="password"]')).toBe(password);
    expect(password.value).toBe('Local draft password');
    expect(confirmation.checked).toBe(true);
    expect(previewReads).toBe(1);
    status = 403;
    await act(async () => button(host, 'Refresh tickets').click());
    expect(host.querySelector('input[name="password"][type="password"]')).toBeNull();
    expect(host.querySelector('article')).toBeNull();
  } finally {
    await close();
  }
});

it.each([403, 404])(
  'detail permission denial %s hides its work and offers no retry while the authorized queue stays visible',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith(supportTicket.id) ? new Response('{}', { status }) : Response.json(data(url))
      )
    );
    const { host, close } = await mount(CustomerTicketsPage);
    try {
      await act(async () => button(host, supportTicket.subject).click());
      expect(host.querySelector('article')).toBeNull();
      expect(host.querySelector('[data-slot="ticket-queue-records"]')?.textContent).toContain(
        supportTicket.subject
      );
      expect(host.querySelector('[role="alert"] button')).toBeNull();
      expect(host.textContent).toContain('no longer have permission');
    } finally {
      await close();
    }
  }
);

it('creation remains unavailable after queue permission denial until a successful authority read', async () => {
  let status = 403;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('?') && status !== 200
        ? new Response('{}', { status })
        : Response.json(data(url))
    )
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    expect(button(host, 'Create ticket').disabled).toBe(true);
    status = 503;
    await act(async () => button(host, 'Refresh tickets').click());
    expect(button(host, 'Create ticket').disabled).toBe(true);
    status = 200;
    await act(async () => button(host, 'Retry').click());
    expect(button(host, 'Create ticket').disabled).toBe(false);
  } finally {
    await close();
  }
});

it('a shrinking queue returns to its last valid page instead of trapping navigation on an empty page', async () => {
  const pages: number[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const page = Number(new URL(url, 'https://local').searchParams.get('page'));
      pages.push(page);
      return Response.json(page === 2 ? { data: [], totalPages: 1 } : supportQueue);
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    await act(async () => button(host, 'Next').click());
    expect(pages).toEqual([1, 2, 1]);
    expect(host.querySelector('[data-slot="ticket-queue-records"]')?.textContent).toContain(
      supportTicket.subject
    );
    expect(host.querySelector('[aria-current="page"]')?.textContent).toBe('1');
  } finally {
    await close();
  }
});

it('staff status changes require a reason, keep it after failure, and clear it only after confirmed success', async () => {
  let responseStatus = 409;
  const writes: Array<Record<string, unknown>> = [];
  let acceptedTicket = supportTicket;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method) {
        writes.push(JSON.parse(String(init.body)));
        if (responseStatus !== 200) return new Response('{}', { status: responseStatus });
        acceptedTicket = { ...supportTicket, status: 'resolved' };
        return Response.json(acceptedTicket);
      }
      return Response.json(
        url.includes('?')
          ? { ...supportQueue, data: [acceptedTicket] }
          : url.endsWith(supportTicket.id)
            ? acceptedTicket
            : data(url)
      );
    })
  );
  const { host, close } = await mount(StaffTicketsPage);
  try {
    await act(async () => button(host, supportTicket.subject).click());
    expect(host.querySelector('[data-slot="ticket-detail"] header')?.textContent).toContain(
      supportTicket.createdAt
    );
    expect(host.querySelector('[data-slot="ticket-detail"] header')?.textContent).toContain('P2');
    await act(async () => {
      button(host, 'Save status').click();
      await vi.dynamicImportSettled();
    });
    expect(writes).toHaveLength(0);
    expect(document.activeElement).toBe(host.querySelector('#ticket-status-reason'));
    await change(host, '#ticket-status-reason', '   ');
    await act(async () => {
      button(host, 'Save status').click();
      await vi.dynamicImportSettled();
    });
    expect(writes).toHaveLength(0);
    await change(host, '#ticket-status-reason', '  Customer confirmed the solution  ');
    await change(host, '#ticket-next-status', 'resolved');
    await act(async () => {
      button(host, 'Save status').click();
      await vi.dynamicImportSettled();
    });
    expect(writes).toEqual([
      {
        status: 'resolved',
        reason: 'Customer confirmed the solution',
        idempotencyKey: expect.any(String),
      },
    ]);
    expect(host.querySelector<HTMLTextAreaElement>('#ticket-status-reason')?.value).toBe(
      '  Customer confirmed the solution  '
    );
    responseStatus = 200;
    await act(async () => button(host, tTicketForms('retryOriginal', 'en')).click());
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(host.querySelector<HTMLTextAreaElement>('#ticket-status-reason')?.value).toBe('');
    await act(async () => {
      button(host, 'Save status').click();
      await vi.dynamicImportSettled();
    });
    expect(writes).toHaveLength(2);
  } finally {
    await close();
  }
});

it('keeps ticket reads manual and cancels pending queue reads on unmount', async () => {
  const signals: AbortSignal[] = [];
  let hold = false,
    finish!: (response: Response) => void;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('?')) {
      signals.push(init?.signal as AbortSignal);
      if (hold)
        return new Promise<Response>((done) => {
          finish = done;
        });
    }
    return Response.json(data(url));
  });
  vi.stubGlobal('fetch', fetcher);
  const { host, close } = await mount(CustomerTicketsPage);
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(signals).toHaveLength(1);
  hold = true;
  await act(async () => button(host, 'Refresh tickets').click());
  expect(signals).toHaveLength(2);
  expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  expect(signals[1]!.aborted).toBe(false);
  await close();
  expect(signals[1]!.aborted).toBe(true);
  await act(async () => finish(Response.json(supportQueue)));
  expect(fetcher.mock.calls.filter((request) => request[1]?.method)).toHaveLength(0);
});

it('cancels both conversation reads when a selected ticket is abandoned', async () => {
  const signals: AbortSignal[] = [];
  const finish: ((response: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.includes('?')) {
        signals.push(init?.signal as AbortSignal);
        return new Promise<Response>((done) => {
          finish.push(done);
        });
      }
      return Response.json(supportQueue);
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  await act(async () => button(host, supportTicket.subject).click());
  expect(signals).toHaveLength(2);
  expect(signals.every((signal) => !signal.aborted)).toBe(true);
  await close();
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  await act(async () => {
    finish[0]!(Response.json(supportTicket));
    finish[1]!(Response.json(supportComments));
  });
});

it('cancels pending staff assignment lookups when their owner unmounts', async () => {
  const signals: AbortSignal[] = [],
    finish: ((response: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/teams') || url.endsWith('/assignees')) {
        signals.push(init?.signal as AbortSignal);
        return new Promise<Response>((done) => {
          finish.push(done);
        });
      }
      return Response.json(data(url));
    })
  );
  const { close } = await mount(StaffTicketsPage);
  expect(signals).toHaveLength(2);
  expect(signals.every((signal) => !signal.aborted)).toBe(true);
  await close();
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  await act(async () => {
    finish[0]!(Response.json(supportPeople));
    finish[1]!(Response.json(supportTeams));
  });
});

it('keeps intake option reads manual and cancels their transport on unmount', async () => {
  const signals: AbortSignal[] = [];
  let finish!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/options')) {
        signals.push(init?.signal as AbortSignal);
        return new Promise<Response>((resolve) => {
          finish = resolve;
        });
      }
      return Response.json(data(url));
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  await act(async () => button(host, 'Create ticket').click());
  expect(signals).toHaveLength(1);
  expect(signals[0]).toBeInstanceOf(AbortSignal);
  expect(signals[0]!.aborted).toBe(false);
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(signals).toHaveLength(1);
  await close();
  expect(signals[0]!.aborted).toBe(true);
  await act(async () => finish(Response.json({ profiles: [], records: [] })));
});

it('rejects malformed fresh profile options and preserves intake drafts through recovery', async () => {
  const profile = '11111111-1111-4111-8111-111111111111';
  let malformed = false;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/tickets/options'))
        return Response.json(
          malformed ? null : { profiles: [{ id: profile, title: 'Profile' }], records: [] }
        );
      return Response.json(data(url));
    })
  );
  const { host, close } = await mount(CustomerTicketsPage);
  try {
    await act(async () => button(host, 'Create ticket').click());
    await change(host, '#ticket-subject', 'Preserved draft');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
    malformed = true;
    const picker = host.querySelector<HTMLInputElement>('#ticket-profile')!;
    await act(async () => picker.focus());
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    const option = await within(document.body).findByRole('option', {
      name: /^Profile$/,
    });
    await act(async () => fireEvent.click(option));
    expect(calls.at(-1)).toBe('/api/tickets/options?profileId=' + profile + '&recordPage=1');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    malformed = false;
    await act(async () => button(host, 'Retry').click());
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
    expect(host.querySelector<HTMLInputElement>('#ticket-subject')!.value).toBe('Preserved draft');
    expect(host.querySelector<HTMLInputElement>('#ticket-profile')!.value).toBe('Profile');
  } finally {
    await close();
  }
});
