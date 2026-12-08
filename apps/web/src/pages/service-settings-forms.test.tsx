import { QueryProvider } from '../test/query-provider.js';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ServiceSettingsEditor } from './ServiceSettingsEditor.js';
import Page from './AdminServiceTargetsPage.js';
import AdminOperationalRetentionPage from './AdminOperationalRetentionPage.js';
import { tServiceSettings as text } from '@barghsa/i18n/service-settings';
import { formNavigationText } from '@barghsa/i18n/form-navigation';
import { retentionText } from '@barghsa/i18n/operational-retention';
import { defaultOperationalRetention } from '@barghsa/shared/admin';
import type { TeamAction } from '../components/TeamActionDialog.js';

interface Confirmation {
  action: TeamAction;
  confirmationDisabled: boolean;
  onClose: () => void;
  onSuccess: (result: unknown) => Promise<void>;
  onValidationError: (fields: unknown[]) => boolean;
}
const harness = vi.hoisted(() => ({
  locale: 'en' as 'en' | 'fa',
  command: null as Confirmation | null,
}));
type RouterModule = typeof import('@tanstack/react-router');

vi.mock('@tanstack/react-router', async (load) => ({
  ...(await load<RouterModule>()),
  Link: ({ to, children }: ComponentProps<'a'> & { to: string }) => <a href={to}>{children}</a>,
}));

vi.mock('../hooks/useLocale.js', () => ({ useLocale: () => harness.locale }));
vi.mock('../components/AuditLogViewer.js', () => ({ AuditLogViewer: () => null }));
vi.mock('../components/TeamActionDialog.js', () => ({
  TeamActionDialog: (props: Confirmation) => {
    harness.command = props;
    return <div data-testid="confirmation">{props.action.description}</div>;
  },
}));
const policy = (hours: number) => ({
  ticket: {
    level2: { delayHours: hours, channels: ['in_app', 'email'] },
    level3: { delayHours: null, channels: ['in_app'] },
  },
  verification_case: null,
  consultation: null,
});
const cases = [
  {
    kind: 'targets',
    selector: '#target-ticket',
    field: 'ticketHours',
    initial: { ticket: 24, verification_case: null, consultation: null },
    saved: { ticket: 72, verification_case: null, consultation: null },
    changed: { ticket: 48, verification_case: null, consultation: null },
  },
  {
    kind: 'escalation',
    selector: '#escalation-ticketLevel2',
    field: 'ticketLevel2Hours',
    initial: policy(24),
    saved: policy(72),
    changed: policy(48),
  },
  {
    kind: 'targets',
    selector: '#target-consultation',
    field: 'consultationTargetHours',
    initial: { ticket: 24, verification_case: null, consultation: 24 },
    saved: { ticket: 24, verification_case: null, consultation: 72 },
    changed: { ticket: 24, verification_case: null, consultation: 48 },
  },
  {
    kind: 'escalation',
    selector: '#escalation-consultationLevel2',
    field: 'consultationLevel2Hours',
    initial: { ticket: null, verification_case: null, consultation: policy(24).ticket },
    saved: { ticket: null, verification_case: null, consultation: policy(72).ticket },
    changed: { ticket: null, verification_case: null, consultation: policy(48).ticket },
  },
] as const;
let host: HTMLDivElement, root: Root, read: unknown, status: number;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  harness.locale = 'en';
  harness.command = null;
  status = 200;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(read, { status }))
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const input = (selector: string) => host.querySelector<HTMLInputElement>(selector)!;

it.each(cases.slice(0, 2))('$kind reviews and activates an exact recovery draft', async (item) => {
  const sourceId = '0199f2eb-de42-78d9-8ba7-1afedd591be1';
  const draftId = '0199f2eb-de42-78d9-8ba7-1afedd591be2';
  const path = `/api/admin/config/${item.kind === 'targets' ? 'service-response-targets' : 'escalation-policy'}`;
  const draft = { id: draftId, baseVersion: 2, sourceId, sourceVersion: 1, config: item.saved };
  let active: unknown = item.initial;
  let history: unknown = {
    baseVersion: 2,
    items: [{ id: sourceId, version: 1, config: item.saved }],
    draft: null,
    nextBeforeVersion: null,
  };
  vi.mocked(fetch).mockImplementation(async (url) =>
    Response.json(url === `${path}/rollback-history` ? history : active)
  );
  await act(async () =>
    root.render(
      <QueryProvider>
        <ServiceSettingsEditor kind={item.kind} />
      </QueryProvider>
    )
  );
  const button = (name: string) =>
    Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === name);
  expect(fetch).not.toHaveBeenCalledWith(`${path}/rollback-history`, expect.anything());
  await act(async () => button('Restore previous settings')!.click());
  await vi.waitFor(() => expect(button('Review version 1')).toBeDefined());
  await act(async () => button('Review version 1')!.click());
  expect(harness.command?.action).toMatchObject({
    path: `${path}/rollback-draft`,
    body: { sourceId, expectedVersion: 2 },
  });
  await act(async () => {
    await expect(harness.command?.onSuccess({ ...draft, sourceVersion: 2 })).rejects.toThrow();
  });
  history = { baseVersion: 2, items: [], draft, nextBeforeVersion: null };
  await act(async () => {
    await harness.command?.onSuccess(draft);
  });
  expect(input(item.selector).value).toBe('24');
  await act(async () => button('Activate recovery draft')!.click());
  expect(harness.command?.action).toMatchObject({
    path: `${path}/rollback-activate`,
    body: { draftId, expectedVersion: 2 },
  });
  history = { baseVersion: 3, items: [], draft: null, nextBeforeVersion: null };
  active = item.saved;
  await act(async () => {
    await harness.command?.onSuccess({ version: 3, draftId, config: item.saved });
  });
  expect(input(item.selector).value).toBe('72');
  expect(button('Activate recovery draft')).toBeUndefined();
});

it.each(['en', 'fa'] as const)(
  'restores monitoring retention as a new exportable revision (%s)',
  async (locale) => {
    harness.locale = locale;
    const path = '/api/admin/config/operational-retention';
    const sourceId = '0199f2eb-de42-78d9-8ba7-1afedd591be1';
    const config = { ...defaultOperationalRetention, searchableLogsDays: 45 };
    const draft = {
      id: '0199f2eb-de42-78d9-8ba7-1afedd591be2',
      baseVersion: 2,
      sourceId,
      sourceVersion: 1,
      config,
    };
    let active = { version: 2, canEdit: true, policy: defaultOperationalRetention };
    const revision = { id: sourceId, version: 1, config };
    let history = {
      baseVersion: 2,
      items: [revision],
      draft: null as typeof draft | null,
      nextBeforeVersion: null,
    };
    vi.mocked(fetch).mockImplementation(async (url) =>
      Response.json(url === `${path}/rollback-history` ? history : active)
    );
    await act(async () =>
      root.render(
        <QueryProvider>
          <AdminOperationalRetentionPage view="history" />
        </QueryProvider>
      )
    );
    const button = (name: string) =>
      Array.from(host.querySelectorAll('button')).find((node) => node.textContent?.trim() === name);
    const recoveryButton = (id: string) => button(retentionText(id, locale));
    const current = () => host.querySelector('#retention-recovery > dl')?.textContent;
    const period = (days: number) =>
      retentionText('days', locale).replace('{days}', days.toLocaleString(locale));
    expect(host.querySelector('form')).toBeNull();
    await vi.waitFor(() => expect(current()).toContain(period(30)));
    const review = () =>
      button(
        retentionText('recoveryStage', locale).replace('{version}', locale === 'fa' ? '۱' : '1')
      );
    await vi.waitFor(() => expect(review()).toBeDefined());
    await act(async () => review()!.click());
    expect(harness.command?.action).toMatchObject({
      path: `${path}/rollback-draft`,
      body: { sourceId, expectedVersion: 2 },
    });
    history = { ...history, draft };
    await act(async () => {
      await harness.command?.onSuccess(draft);
    });
    expect(current()).toContain(period(30));
    await act(async () => recoveryButton('recoveryActivate')!.click());
    expect(harness.command?.action).toMatchObject({
      path: `${path}/rollback-activate`,
      body: { draftId: draft.id, expectedVersion: 2 },
      description: retentionText('recoveryActivateConfirm', locale),
    });
    await act(async () => {
      await expect(
        harness.command?.onSuccess({
          version: 3,
          draftId: draft.id,
          config: defaultOperationalRetention,
        })
      ).rejects.toThrow();
    });
    expect(current()).toContain(period(30));
    active = { ...active, version: 3, policy: config };
    history = { ...history, baseVersion: 3, draft: null };
    await act(async () => {
      await harness.command?.onSuccess({ version: 3, draftId: draft.id, config });
    });
    await vi.waitFor(() => expect(current()).toContain(period(45)));
    expect(recoveryButton('recoveryActivate')).toBeUndefined();
    expect(host.querySelector(`a[href="${path}/export"]`)).not.toBeNull();
  }
);

async function fill(selector: string, raw: string) {
  await act(async () => {
    const node = input(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(node, raw);
    node.dispatchEvent(new Event('input', { bubbles: true }));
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
    expect(host.querySelector('form')!.getAttribute('aria-busy')).not.toBe('true');
  });
}
async function refresh() {
  const button = [...host.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    /^Refresh (response targets|escalation policy)$/.test(node.textContent!.trim())
  )!;
  await act(async () => button.click());
}
for (const item of cases) {
  it.each(['en', 'fa'] as const)(
    `${item.kind}: localized raw hours, focus, and owned errors (%s)`,
    async (locale) => {
      harness.locale = locale;
      read = item.initial;
      await act(async () =>
        root.render(<QueryProvider>{<ServiceSettingsEditor kind={item.kind} />}</QueryProvider>)
      );
      await fill(item.selector, '1e3');
      await submit();
      expect(harness.command).toBeNull();
      expect(input(item.selector).value).toBe('1e3');
      await vi.waitFor(() => expect(document.activeElement).toBe(input(item.selector)));
      expect(input(item.selector).getAttribute('aria-invalid')).toBe('true');
      await fill(item.selector, ' ۷۲ ');
      await submit();
      const command = harness.command!;
      expect(command.action.body).toEqual(item.saved);
      expect(input(item.selector).matches(':disabled')).toBe(true);
      await act(async () => {
        expect(command.onValidationError([item.field, 'actorUserId'])).toBe(false);
        expect(command.onValidationError(['verificationCaseLevel3Hours'])).toBe(
          item.kind === 'escalation'
        );
        expect(command.onValidationError([item.field])).toBe(true);
        command.onClose();
      });
      await vi.waitFor(() => expect(document.activeElement).toBe(input(item.selector)));
      expect(input(item.selector).value).toBe(' ۷۲ ');
      expect(input(item.selector).matches(':disabled')).toBe(false);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  );
  it(`${item.kind}: failed or unchanged reads keep a proposal; changed reads prompt for recovery`, async () => {
    read = item.initial;
    await act(async () =>
      root.render(<QueryProvider>{<ServiceSettingsEditor kind={item.kind} />}</QueryProvider>)
    );
    await fill(item.selector, '72');
    await submit();
    const old = harness.command!;
    status = 503;
    await refresh();
    expect(harness.command!.confirmationDisabled).toBe(true);
    expect(input(item.selector).value).toBe('72');
    status = 200;
    await refresh();
    expect(harness.command!.confirmationDisabled).toBe(false);
    expect(harness.command!.action).toBe(old.action);
    read = item.changed;
    await refresh();
    expect(host.querySelector('[data-testid=confirmation]')).toBeNull();
    expect(input(item.selector).value).toBe('72');
    expect(input(item.selector).readOnly).toBe(true);
    await act(async () => old.onSuccess(item.saved));
    expect(input(item.selector).value).toBe('72');
    const reset = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (node) => node.textContent === formNavigationText('discardDraft', 'en')
    )!;
    await act(async () => reset.click());
    expect(input(item.selector).value).toBe('48');
    expect(input(item.selector).readOnly).toBe(false);
    expect(input(item.selector).matches(':disabled')).toBe(false);
  });
  it(`${item.kind}: formatting-only drafts follow refreshed hours`, async () => {
    read = item.initial;
    await act(async () =>
      root.render(<QueryProvider>{<ServiceSettingsEditor kind={item.kind} />}</QueryProvider>)
    );
    await fill(item.selector, ' ۲۴ ');
    expect(host.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    read = item.changed;
    await refresh();
    expect(input(item.selector).value).toBe('48');
    expect(host.textContent).not.toContain(formNavigationText('savedSettingsChanged', 'en'));
  });
  it(`${item.kind}: unverified acknowledgement blocks a retry, and verified save resets cleanly`, async () => {
    read = item.initial;
    await act(async () =>
      root.render(<QueryProvider>{<ServiceSettingsEditor kind={item.kind} />}</QueryProvider>)
    );
    await fill(item.selector, '72');
    await submit();
    await act(async () => {
      await expect(harness.command!.onSuccess(item.changed)).rejects.toThrow('Unverified');
    });
    expect(harness.command!.confirmationDisabled).toBe(true);
    await act(async () => harness.command!.onClose());
    expect(input(item.selector).value).toBe('72');
    await refresh();
    await submit();
    read = item.saved;
    await act(async () => harness.command!.onSuccess(item.saved));
    expect(input(item.selector).value).toBe('72');
    expect(input(item.selector).matches(':disabled')).toBe(false);
    expect(host.textContent).not.toContain('Your draft is retained');
    expect(host.textContent).toContain('Changes saved.');
    await fill(item.selector, '73');
    expect(host.textContent).not.toContain('Changes saved.');
  });
  it(`${item.kind}: malformed reads freeze retained drafts and denied reads clear them`, async () => {
    read = item.initial;
    await act(async () =>
      root.render(<QueryProvider>{<ServiceSettingsEditor kind={item.kind} />}</QueryProvider>)
    );
    await fill(item.selector, '72');
    read = {};
    await refresh();
    expect(input(item.selector).value).toBe('72');
    expect(input(item.selector).matches(':disabled')).toBe(true);
    status = 403;
    await refresh();
    expect(input(item.selector)).toBeNull();
    status = 200;
    read = item.initial;
    await refresh();
    expect(input(item.selector).value).toBe('24');
  });
}
it('a denied target capability does not clear the independently granted escalation editor', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).endsWith('escalation-policy')
      ? Response.json(policy(24))
      : Response.json({}, { status: 403 })
  );
  await act(async () => root.render(<QueryProvider>{<Page />}</QueryProvider>));
  expect(input('#target-ticket')).toBeNull();
  expect(input('#escalation-ticketLevel2').value).toBe('24');
  await fill('#escalation-ticketLevel2', '72');
  await submit();
  expect(harness.command!.action.path).toBe('/api/admin/config/escalation-policy');
});

it('a captured action locks the other editor, which cannot replace the active confirmation', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).endsWith('escalation-policy')
      ? Response.json(policy(24))
      : Response.json(cases[0].initial)
  );
  await act(async () => root.render(<QueryProvider>{<Page />}</QueryProvider>));
  await fill('#target-ticket', '72');
  await submit();
  const command = harness.command!;
  expect(input('#escalation-ticketLevel2').matches(':disabled')).toBe(true);
  await act(async () =>
    input('#escalation-ticketLevel2')
      .closest('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  );
  expect(harness.command!.action).toBe(command.action);
  await act(async () => command.onClose());
  expect(input('#escalation-ticketLevel2').matches(':disabled')).toBe(false);
});

it.each(['en', 'fa'] as const)(
  'denied service editor groups remain distinct inside the settings route landmark (%s)',
  async (locale) => {
    harness.locale = locale;
    status = 403;
    read = {};
    await act(async () =>
      root.render(
        <QueryProvider>
          {
            <div role="region" aria-label={text('admin.targets.title', locale)}>
              <Page />
            </div>
          }
        </QueryProvider>
      )
    );
    const target = host.querySelector<HTMLElement>(
      `section[role="group"][aria-label="${text('admin.targets.formTitle', locale)}"]`
    )!;
    const escalation = host.querySelector<HTMLElement>(
      `section[role="group"][aria-label="${text('admin.escalation.formTitle', locale)}"]`
    )!;
    expect(target.getAttribute('role')).toBe('group');
    expect(escalation.getAttribute('role')).toBe('group');
    expect(host.querySelectorAll('[role=region]')).toHaveLength(1);
    expect(target.getAttribute('aria-label')).not.toBe(escalation.getAttribute('aria-label'));
    expect(target.getAttribute('aria-label')).not.toBe(
      host.querySelector('[role=region]')!.getAttribute('aria-label')
    );
    expect(target.querySelectorAll('[role=alert]')).toHaveLength(1);
    expect(escalation.querySelectorAll('[role=alert]')).toHaveLength(1);
    expect(host.querySelectorAll('form')).toHaveLength(0);
  }
);
