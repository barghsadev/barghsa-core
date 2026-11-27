import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { BookOpenText } from 'lucide-react';
import { t, type Locale } from '@barghsa/i18n/app';
import { assistantChatFormText } from '@barghsa/i18n/assistant-chat-forms';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import { Button } from '@barghsa/ui';
import { ChatInput, ChatMessage, ChatPromptSuggestions } from './AssistantChatComponents.js';
import { chatRecord, readKnowledgeAnswer, type KnowledgeAnswer } from '../lib/assistant-chat.js';
import { authErrorCode } from '../lib/auth-errors.js';
import { useChatRetryAfter } from '../hooks/useChatRetryAfter.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { withCsrf } from '../lib/csrf.js';
import { readWithDeadline } from '../lib/server-query-client.js';

const QUESTION_DEADLINE_MS = 300_000;

/** A public, stateless question. No account request, cookie or conversation history is sent. */
export function PublicKnowledgeAssistant({ locale }: { locale: Locale }) {
  return <KnowledgeQuestionAssistant locale={locale} staff={false} />;
}

export function StaffKnowledgeAssistant({ locale }: { locale: Locale }) {
  return <KnowledgeQuestionAssistant locale={locale} staff />;
}

function KnowledgeQuestionAssistant(props: { locale: Locale; staff: boolean }) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  return (
    <OwnedKnowledgeQuestionAssistant
      key={JSON.stringify([props.staff, props.staff ? actor : null, props.staff ? revision : 0])}
      {...props}
    />
  );
}
function OwnedKnowledgeQuestionAssistant({ locale, staff }: { locale: Locale; staff: boolean }) {
  const client = useQueryClient();
  const reader = useId();
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const accountId = staff ? actor : null;
  const contextRevision = staff ? revision : 0;
  const copy = (key: string) => t('assistant.public.' + key, locale);
  const scopeCopy = (key: string) => t('assistant.' + (staff ? 'staff.' : 'public.') + key, locale);
  const endpoint = staff ? '/api/staff/knowledge' : '/api/public/knowledge';
  const credentials = staff ? 'include' : 'omit';
  const [availability, setAvailability] = useState<'loading' | 'ready' | 'unavailable' | 'error'>(
    'loading'
  );
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState<{ text: string; at: number } | null>(null);
  const [answer, setAnswer] = useState<KnowledgeAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState(false);
  const sending = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const cooldown = useChatRetryAfter();
  const example = assistantChatFormText(staff ? 'staffQuestionExample' : 'questionExample', locale);
  function updateDraft(value: string) {
    setDraft(value);
    setFieldError(false);
  }
  const numbers = useNumberFormatting(locale);
  const timestamp = (value: string | number) =>
    formatInTimezone(value, 'Asia/Tehran', locale, { timeStyle: 'short' });
  useEffect(() => {
    const controller = new AbortController();
    const key = queryKeys.catalogue.detail(
      {
        context: staff ? 'staff' : 'account',
        ownerId: staff ? (accountId ?? 'current-account') : reader,
        accountId,
        revision: contextRevision,
      },
      JSON.stringify([reader, endpoint, locale, attempt])
    );
    const cancel = () => void client.cancelQueries({ queryKey: key, exact: true });
    controller.signal.addEventListener('abort', cancel, { once: true });
    setAvailability('loading');
    setAnswer(null);
    setQuestion(null);
    setBusy(false);
    setError(null);
    setFieldError(false);
    sending.current = null;
    void client
      .fetchQuery({
        queryKey: key,
        staleTime: 0,
        gcTime: 0,
        retry: false,
        queryFn: ({ signal: querySignal }) =>
          readWithDeadline(querySignal, async (signal) => {
            const response = await fetch(endpoint + '/availability', { credentials, signal });
            return {
              status: response.status,
              value: response.status === 200 ? ((await response.json()) as unknown) : null,
            };
          }),
      })
      .then((response) => {
        if (controller.signal.aborted) return;
        if (staff && (response.status === 401 || response.status === 403)) {
          setDraft('');
          setAvailability('unavailable');
          return;
        }
        const data: unknown = response.value;
        if (
          response.status !== 200 ||
          !chatRecord(data) ||
          Object.keys(data).length !== 1 ||
          typeof data.available !== 'boolean'
        )
          throw new Error('Invalid availability');
        setAvailability(data.available ? 'ready' : 'unavailable');
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailability('error');
      });
    return () => {
      controller.abort();
      controller.signal.removeEventListener('abort', cancel);
      sending.current?.abort();
    };
  }, [locale, attempt, endpoint, credentials, client, reader, staff, accountId, contextRevision]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (availability !== 'ready' || sending.current || cooldown.blocked()) return;
    const message = draft.trim();
    if (!message || message.length > 1000) {
      setFieldError(true);
      input.current?.focus();
      return;
    }
    const controller = new AbortController();
    sending.current = controller;
    setBusy(true);
    setError(null);
    setFieldError(false);
    setQuestion({ text: message, at: Date.now() });
    setAnswer(null);
    try {
      const headers = { 'Content-Type': 'application/json', 'Accept-Language': locale };
      const { response, body } = await readWithDeadline(
        controller.signal,
        async (signal) => {
          const response = await fetch(endpoint + '/questions', {
            method: 'POST',
            credentials,
            headers: staff ? withCsrf(headers) : headers,
            body: JSON.stringify({ message }),
            signal,
          });
          const body: unknown = await response.json().catch(() => null);
          return { response, body };
        },
        QUESTION_DEADLINE_MS
      );
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (staff && (response.status === 401 || response.status === 403)) {
          setAvailability('unavailable');
          setAnswer(null);
          setQuestion(null);
          setDraft('');
          return;
        }
        if (response.status === 429) cooldown.read(response);
        if (response.status === 409) setAvailability('unavailable');
        const code = authErrorCode(body);
        if (response.status === 400) {
          setFieldError(true);
          input.current?.focus();
        } else
          setError(
            copy(
              code === 'AI_WEBSITE_POLICY_BLOCKED' || code === 'AI_KNOWLEDGE_POLICY_BLOCKED'
                ? 'blocked'
                : code === 'AI_WEBSITE_BUSY'
                  ? 'busy'
                  : response.status === 409
                    ? 'unavailable'
                    : 'failure'
            )
          );
        return;
      }
      const result = readKnowledgeAnswer(body);
      if (!result) throw new Error('Invalid knowledge answer');
      setAnswer(result);
      setDraft('');
    } catch {
      if (!controller.signal.aborted) setError(copy('failure'));
    } finally {
      if (sending.current === controller) {
        sending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  const quotaNotice =
    cooldown.seconds > 0
      ? copy('cooldown').replace('{seconds}', numbers.number(cooldown.seconds))
      : answer
        ? copy('quota').replace('{count}', numbers.number(answer.remainingQuota))
        : null;
  return (
    <section
      data-slot={staff ? 'staff-knowledge' : 'public-knowledge'}
      aria-labelledby={staff ? 'staff-knowledge-title' : 'public-knowledge-title'}
      className="overflow-hidden rounded-xl border bg-card"
    >
      <header className="space-y-1 border-b bg-muted/25 px-4 py-3 sm:px-5">
        <h2
          id={staff ? 'staff-knowledge-title' : 'public-knowledge-title'}
          className="flex items-center gap-2 font-semibold"
        >
          <BookOpenText className="size-4 shrink-0 text-primary" aria-hidden="true" />
          {scopeCopy('title')}
        </h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{scopeCopy('description')}</p>
        <p id="public-knowledge-scope" className="text-xs leading-relaxed text-muted-foreground">
          {scopeCopy('scope')}
        </p>
      </header>
      <div className="space-y-3 px-4 py-3 sm:px-5">
        {availability === 'loading' ? (
          <p role="status" className="text-sm text-muted-foreground">
            {copy('loading')}
          </p>
        ) : availability !== 'ready' ? (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p
              role={availability === 'error' ? 'alert' : 'status'}
              className="text-sm text-muted-foreground"
            >
              {availability === 'error' ? t('assistant.page.error', locale) : copy('unavailable')}
            </p>
            <Button variant="outline" size="sm" onClick={() => setAttempt((value) => value + 1)}>
              {copy('refresh')}
            </Button>
          </div>
        ) : (
          <>
            <div
              role="log"
              aria-live="polite"
              aria-busy={busy || undefined}
              className="space-y-3 empty:hidden"
            >
              {question && (
                <ChatMessage
                  sender="user"
                  message={question.text}
                  locale={locale}
                  timestamp={question.at}
                  timestampLabel={t('assistant.sentAt', locale)}
                  formatTimestamp={timestamp}
                />
              )}
              {answer && (
                <ChatMessage
                  sender="assistant"
                  message={answer.reply}
                  knowledge={answer}
                  locale={locale}
                  timestamp={answer.answeredAt}
                  timestampLabel={t('assistant.answeredAt', locale)}
                  formatTimestamp={timestamp}
                />
              )}
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            )}
            <form onSubmit={(event) => void submit(event)}>
              <ChatInput
                label={copy('question')}
                sendLabel={copy('send')}
                busy={busy}
                disabled={cooldown.seconds > 0}
                textareaProps={{
                  id: 'public-knowledge-question',
                  value: draft,
                  ref: input,
                  required: true,
                  'aria-required': true,
                  maxLength: 1000,
                  placeholder: copy('question'),
                  'aria-invalid': fieldError || undefined,
                  'aria-describedby':
                    'public-knowledge-scope' + (fieldError ? ' public-knowledge-error' : ''),
                  onChange: (event) => updateDraft(event.target.value),
                }}
                feedback={
                  fieldError && (
                    <p
                      id="public-knowledge-error"
                      role="alert"
                      className="text-sm text-destructive"
                    >
                      {copy('invalid')}
                    </p>
                  )
                }
                footer={
                  quotaNotice && (
                    <p role="status" className="text-xs text-muted-foreground">
                      {quotaNotice}
                    </p>
                  )
                }
              >
                {!question && !draft && (
                  <ChatPromptSuggestions
                    label={t('assistant.suggestions', locale)}
                    suggestions={[{ key: example, label: example }]}
                    disabled={busy || cooldown.seconds > 0}
                    onPick={(value) => {
                      updateDraft(value);
                      input.current?.focus();
                    }}
                  />
                )}
              </ChatInput>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
