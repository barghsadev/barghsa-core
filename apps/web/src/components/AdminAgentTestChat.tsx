import { useEffect, useRef, useState, type FormEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button, Label, NativeSelect } from '@barghsa/ui';
import { t as appText } from '@barghsa/i18n/app';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { assistantChatFormText } from '@barghsa/i18n/assistant-chat-forms';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { authErrorCode } from '../lib/auth-errors.js';
import { withCsrf } from '../lib/csrf.js';
import { inputErrorFields } from '../lib/input-error-fields.js';
import { chatSlots, readTestChatResult, type TestChatResult } from '../lib/assistant-chat.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useChatRetryAfter } from '../hooks/useChatRetryAfter.js';
import { ResponseMetadataPanel } from './ResponseMetadataPanel.js';
import { ChatInput, ChatMessage, ChatPromptSuggestions } from './AssistantChatComponents.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { CatalogueFieldFeedback, catalogueRootMessage } from './CatalogueEditorFeedback.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

interface AgentOption {
  id: string;
  title: string;
  enabled: boolean;
}
type Draft = { agentId: string; slotKey: string; message: string };
type Request = {
  agentId: string;
  message: string;
  slotKey?: string;
  conversationId?: string;
  requestId: string;
};
const blank = () => ({ agentId: '', slotKey: '', message: '' });
const TEST_CHAT_DEADLINE_MS = 300_000;
const testMessageLimit = 4_000;
const testChatSelect =
  'w-full pointer-coarse:[&>select]:appearance-auto pointer-coarse:[&>select]:pe-2.5 pointer-coarse:[&>[data-slot=native-select-icon]]:hidden';
interface Turn {
  id: string;
  sentAt: number;
  receivedAt: number;
  message: string;
  result: TestChatResult;
}

export function AdminAgentTestChat({
  agents,
  locale,
  disabled = false,
  onDenied,
}: {
  agents: AgentOption[];
  locale: 'fa' | 'en';
  disabled?: boolean;
  onDenied?: () => void;
}) {
  const label = (key: string) => t(`admin.agents.testChat.${key}`, locale);
  const copy = (key: Parameters<typeof assistantChatFormText>[0]) =>
    assistantChatFormText(key, locale);
  const numbers = useNumberFormatting(locale);
  const accountTime = useAccountTime(locale);
  const timestamp = (value: string | number) =>
    accountTime.format(value, { dateStyle: 'short', timeStyle: 'short' });
  const live = useRef({ agents, disabled, onDenied });
  live.current = { agents, disabled, onDenied };
  const messages = { agentId: copy('agentId'), slotKey: copy('slotKey'), message: copy('message') };
  const form = useWizardForm<Draft>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema<Draft>(messages, (value) => {
        const invalid: (keyof Draft)[] = [];
        if (!live.current.agents.some((a) => a.enabled && a.id === value.agentId))
          invalid.push('agentId');
        if (value.slotKey && !chatSlots.some((key) => key === value.slotKey))
          invalid.push('slotKey');
        if (!value.message.trim() || value.message.trim().length > testMessageLimit)
          invalid.push('message');
        return invalid;
      });
    },
    blank,
    copy('unavailable')
  );
  const ownedFields = useActionFieldErrors(form.form, messages, copy('invalid'));
  const { agentId, slotKey, message } = form.values;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [quota, setQuota] = useState<number | null>(null);
  const [pending, setPending] = useState<Request | null>(null);
  const captured = useRef<Request | null>(null);
  const sentTime = useRef<{ requestId: string; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [serverFields, setServerFields] = useState<(keyof Draft)[]>([]);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const generation = useRef(0);
  const cooldown = useChatRetryAfter();
  function bind(field: keyof Draft) {
    const binding = form.bind(field);
    return {
      ...binding,
      'aria-invalid': serverFields.includes(field) || binding['aria-invalid'],
      'aria-describedby': serverFields.includes(field)
        ? form.errorId(field)
        : binding['aria-describedby'],
    };
  }
  const feedback = (field: keyof Draft) =>
    serverFields.includes(field) ? { message: messages[field] } : form.errors[field];
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      controller.current?.abort();
    };
  }, []);

  function clear(resetAgent = false) {
    setServerFields([]);
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    captured.current = null;
    sentTime.current = null;
    setTurns([]);
    setConversationId(undefined);
    setPending(null);
    setError('');
    setQuota(null);
    setBusy(false);
    form.form.reset(resetAgent ? blank() : { ...form.form.getValues(), message: '' });
  }
  const selectedRemoved = !!agentId && !agents.some((a) => a.enabled && a.id === agentId);
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => {
    if (selectedRemoved) clearRef.current(true);
  }, [selectedRemoved]);

  async function send(payload: Request) {
    if (
      !mounted.current ||
      live.current.disabled ||
      denied ||
      controller.current ||
      cooldown.blocked() ||
      !live.current.agents.some((a) => a.enabled && a.id === payload.agentId)
    )
      return;
    if (sentTime.current?.requestId !== payload.requestId)
      sentTime.current = { requestId: payload.requestId, at: Date.now() };
    const sentAt = sentTime.current.at;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    try {
      const { response, data, accessDenied } = await readWithDeadline(
        request.signal,
        async (signal) => {
          const response = await fetch('/api/admin/ai/test-chat', {
            method: 'POST',
            credentials: 'include',
            signal,
            headers: withCsrf({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload),
          });
          const accessDenied = response.status === 401 || response.status === 403;
          const data: unknown = accessDenied ? null : await response.json().catch(() => null);
          return { response, data, accessDenied };
        },
        TEST_CHAT_DEADLINE_MS
      );
      if (request.signal.aborted || !mounted.current) return;
      const { status } = response;
      if (!response.ok) {
        if (accessDenied) {
          clear(true);
          setDenied(true);
          setError(copy('denied'));
          live.current.onDenied?.();
          return;
        }
        const fields = inputErrorFields(data, status).fields;
        const unconfirmed =
          status === 408 || (status === 409 && authErrorCode(data) === 'AI_TEST_CHAT_IN_PROGRESS');
        if (status === 429) {
          setQuota(0);
          cooldown.read(response);
          setError(label('rateLimited'));
        } else if (fields && ownedFields(fields)) {
          setServerFields(fields as (keyof Draft)[]);
          setError(copy('invalid'));
        } else if (status === 422) {
          setError(label('policyBlocked'));
        } else if (unconfirmed) {
          setError(confirmationText('unconfirmed', locale));
        } else if (status === 409) {
          setError(label('unavailable'));
        } else {
          setError(label('error'));
        }
        if (status < 500 && status !== 429 && !unconfirmed) {
          setPending(null);
          captured.current = null;
        }
        return;
      }
      const result = readTestChatResult(data, payload.conversationId);
      if (status !== 200 || !result) throw new Error('Invalid answer');
      setTurns((current) => [
        ...current,
        { id: payload.requestId, sentAt, receivedAt: Date.now(), message: payload.message, result },
      ]);
      setConversationId(result.conversationId);
      setQuota(result.remainingQuota);
      form.form.reset({ agentId: payload.agentId, slotKey: payload.slotKey ?? '', message: '' });
      setPending(null);
      captured.current = null;
    } catch {
      if (!request.signal.aborted && mounted.current)
        setError(confirmationText('unconfirmed', locale));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        if (mounted.current) setBusy(false);
      }
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      disabled ||
      denied ||
      captured.current ||
      controller.current ||
      form.isPending() ||
      cooldown.blocked()
    )
      return;
    const epoch = generation.current;
    setServerFields([]);
    form.setValidationPending(true);
    try {
      await form.form.handleSubmit(
        async (value) => {
          if (
            !mounted.current ||
            epoch !== generation.current ||
            live.current.disabled ||
            denied ||
            !live.current.agents.some((a) => a.enabled && a.id === value.agentId)
          )
            return;
          const payload: Request = {
            agentId: value.agentId,
            message: value.message.trim(),
            ...(value.slotKey ? { slotKey: value.slotKey } : {}),
            ...(conversationId ? { conversationId } : {}),
            requestId: crypto.randomUUID(),
          };
          captured.current = payload;
          setPending(payload);
          await send(payload);
        },
        (errors) => {
          const field = (['agentId', 'slotKey', 'message'] as const).find((name) => errors[name]);
          requestAnimationFrame(() => {
            if (field && mounted.current && generation.current === epoch && !live.current.disabled)
              form.form.setFocus(field as keyof Draft);
          });
        }
      )();
    } finally {
      if (mounted.current) form.setValidationPending(false);
    }
  }
  const locked = disabled || denied || busy || form.pending;
  const canRetry = pending !== null && !busy;
  const messageError = feedback('message');
  const example = copy('messageExample');
  const agentBinding = bind('agentId');
  const agentNameCounts = new Map<string, number>();
  for (const agent of agents)
    agentNameCounts.set(agent.title, (agentNameCounts.get(agent.title) ?? 0) + 1);
  function updateMessage(value: string) {
    setServerFields((fields) => fields.filter((field) => field !== 'message'));
    form.field('message')[1](value);
  }

  return (
    <section aria-label={label('title')} className="overflow-hidden rounded-xl border bg-card">
      <header className="border-b bg-muted/25 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="font-semibold">{label('title')}</h2>
          {!!(turns.length || pending) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                clear();
                requestAnimationFrame(() => form.form.setFocus('message'));
              }}
              disabled={locked}
            >
              <RotateCcw aria-hidden="true" />
              {label('newConversation')}
            </Button>
          )}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{label('isolated')}</p>
      </header>
      <form
        noValidate
        aria-busy={busy || form.pending}
        onSubmit={(event) => void submit(event)}
        className="space-y-3 px-4 py-3 sm:px-5"
      >
        {catalogueRootMessage(form.errors) && (
          <p role="alert">{catalogueRootMessage(form.errors)}</p>
        )}
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="test-chat-agent">{label('agent')}</Label>
            <CatalogueChoicePicker
              id="test-chat-agent"
              locale={locale}
              field={{
                ...agentBinding,
                onBlur: () => {
                  if (!form.isPending() && !controller.current) agentBinding.onBlur();
                },
              }}
              options={agents.map((agent) => ({
                id: agent.id,
                title: agent.title,
                searchText: agent.id,
                disabled: !agent.enabled,
                ...((agentNameCounts.get(agent.title) ?? 0) > 1 && { description: agent.id }),
                detail: agent.enabled ? undefined : label('inactiveAgent'),
              }))}
              selected={agentId}
              clearLabel={label('clearAgent')}
              labels={{
                search: label('searchAgents'),
                noMatches: label('noMatchingAgents'),
                empty: label('noAgents'),
                unavailable: label('chooseAgent'),
              }}
              disabled={locked}
              onChange={(id) => {
                if (id === agentId) return;
                const unsent =
                  !turns.length && captured.current === null ? form.form.getValues('message') : '';
                clear();
                form.field('agentId')[1](id);
                if (unsent) form.field('message')[1](unsent);
              }}
            />
            <CatalogueFieldFeedback
              compact
              id={form.errorId('agentId')}
              error={feedback('agentId')}
              message={messages.agentId}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="test-chat-slot">{label('slot')}</Label>
            <NativeSelect
              id="test-chat-slot"
              {...bind('slotKey')}
              aria-describedby={`${bind('slotKey')['aria-describedby'] ?? ''} test-chat-scope-help`.trim()}
              onBlur={() => {
                if (!form.isPending() && !controller.current) form.bind('slotKey').onBlur();
              }}
              className={testChatSelect}
              value={slotKey}
              disabled={locked}
              onChange={(event) => {
                clear();
                form.field('slotKey')[1](event.target.value);
              }}
            >
              <option value="">{label('adminScope')}</option>
              {(
                [
                  'individual_chatbot',
                  'legal_entity_chatbot',
                  'staff_chatbot',
                  'website_chatbot',
                  'telegram_chatbot',
                ] as const
              ).map((key) => (
                <option key={key} value={key}>
                  {label(key)}
                </option>
              ))}
            </NativeSelect>
            <CatalogueFieldFeedback
              compact
              id={form.errorId('slotKey')}
              error={feedback('slotKey')}
              message={messages.slotKey}
            />
          </div>
          <p
            id="test-chat-scope-help"
            className="text-xs leading-relaxed text-muted-foreground sm:col-span-2"
          >
            {label('scopeHelp')}
          </p>
        </div>
        <div
          role="log"
          aria-live="polite"
          className="max-h-96 space-y-4 overflow-y-auto rounded-lg border border-border/60 bg-muted/25 p-3"
        >
          {!turns.length && <p className="text-sm text-muted-foreground">{label('empty')}</p>}
          {turns.map((turn) => (
            <div key={turn.id} className="space-y-2">
              <ChatMessage
                sender="user"
                message={turn.message}
                locale={locale}
                timestamp={turn.sentAt}
                timestampLabel={copy('sentAt')}
                formatTimestamp={timestamp}
              />
              <ChatMessage
                sender="assistant"
                message={turn.result.reply}
                locale={locale}
                timestamp={turn.receivedAt}
                timestampLabel={copy('receivedAt')}
                formatTimestamp={timestamp}
              />
              <p className="text-xs text-muted-foreground">
                {label(
                  turn.result.attribution === 'retrieved_context'
                    ? 'retrievedContext'
                    : 'generalGuidance'
                )}
              </p>
              <ResponseMetadataPanel result={turn.result} locale={locale} />
            </div>
          ))}
        </div>
        {(error || canRetry) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-destructive/30 px-3 py-2">
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {canRetry && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={locked || cooldown.seconds > 0}
                onClick={() => void send(pending)}
              >
                {label('retry')}
              </Button>
            )}
          </div>
        )}
        {cooldown.seconds > 0 && (
          <p role="status">{copy('wait').replace('{seconds}', numbers.number(cooldown.seconds))}</p>
        )}
        {accountTime.notice}
        <ChatInput
          label={label('message')}
          sendLabel={busy ? label('sending') : label('send')}
          busy={busy || form.pending}
          disabled={locked || !!pending || cooldown.seconds > 0}
          guidance={{ locale, text: copy('testMessageGuidance'), limit: testMessageLimit }}
          textareaProps={{
            ...bind('message'),
            id: 'test-chat-message',
            'aria-required': true,
            'aria-describedby': messageError
              ? `test-chat-scope-help ${form.errorId('message')}`
              : 'test-chat-scope-help',
            value: message,
            disabled: locked || !!pending,
            placeholder: label('message'),
            onBlur: () => {
              if (!form.isPending() && !controller.current) form.bind('message').onBlur();
            },
            onChange: (event) => updateMessage(event.target.value),
          }}
          feedback={
            messageError && (
              <CatalogueFieldFeedback
                compact
                id={form.errorId('message')}
                error={messageError}
                message={messages.message}
              />
            )
          }
          footer={
            quota !== null && (
              <p role="status" className="text-xs text-muted-foreground">
                {label('remaining')}: {numbers.number(quota)}/{numbers.number(10)}
              </p>
            )
          }
        >
          {!turns.length && !message && (
            <ChatPromptSuggestions
              label={appText('assistant.suggestions', locale)}
              suggestions={[{ key: example, label: example }]}
              disabled={locked || !!pending || cooldown.seconds > 0}
              onPick={(value) => {
                updateMessage(value);
                form.form.setFocus('message');
              }}
            />
          )}
        </ChatInput>
      </form>
    </section>
  );
}
