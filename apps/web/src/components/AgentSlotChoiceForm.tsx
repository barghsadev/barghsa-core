import { useEffect, useRef, type FormEvent } from 'react';
import { Button, Label } from '@barghsa/ui';
import type { Locale } from '@barghsa/i18n/app';
import { aiAgentFormText } from '@barghsa/i18n/ai-agent-forms';
import { useWizardForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import {
  CatalogueFieldFeedback,
  CatalogueSaveButton,
  catalogueRootMessage,
} from './CatalogueEditorFeedback.js';
import type { AgentSlot, AssignmentAgent } from '../lib/assignment-settings.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { AgentSlotAssignmentComparison } from './AgentSlotAssignmentComparison.js';
import {
  RecordEditorActions,
  RecordEditorSection,
  recordEditorField,
  recordEditorSurface,
} from './RecordEditorLayout.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from './StickyRecordEditorActions.js';
export function AgentSlotChoiceForm({
  slot,
  agents,
  draft,
  stale,
  ready,
  locked,
  blocked,
  resetBlocked,
  locale,
  label,
  shared,
  savedAt,
  onChange,
  onReset,
  onCancel,
  begin,
  current,
  finish,
  propose,
}: {
  slot: AgentSlot;
  agents: AssignmentAgent[];
  draft?: { id: string; basis: string } | undefined;
  stale: boolean;
  ready: boolean;
  locked: boolean;
  blocked: boolean;
  resetBlocked: boolean;
  locale: Locale;
  label: (key: string) => string;
  shared: string[];
  savedAt?: string | undefined;
  onChange: (id: string) => void;
  onReset: () => void;
  onCancel?: (() => void) | undefined;
  begin: (cancel: () => void) => number | null;
  current: (epoch: number) => boolean;
  finish: (epoch: number) => void;
  propose: (epoch: number, agentId: string | null, errors: (fields: unknown[]) => boolean) => void;
}) {
  const copy = (key: Parameters<typeof aiAgentFormText>[0]) => aiAgentFormText(key, locale);
  const source = useRef(agents);
  source.current = agents;
  const form = useWizardForm<{ agentId: string }>(
    async () => {
      const { contentFormSchema } = await import('../lib/catalogue-form-schemas.js');
      return contentFormSchema({ agentId: copy('agentId') }, (value: { agentId: string }) =>
        value.agentId &&
        (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.agentId) ||
          !source.current.some((agent) => agent.id === value.agentId))
          ? ['agentId']
          : []
      );
    },
    () => ({ agentId: draft?.id ?? slot.agent?.id ?? '' }),
    copy('unavailable')
  );
  const owned = useActionFieldErrors(form.form, { agentId: copy('agentId') }, copy('invalid'));
  const choice = draft?.id ?? slot.agent?.id ?? '',
    selected = agents.find((agent) => agent.id === choice),
    missing = !!choice && !selected,
    changed = choice !== (slot.agent?.id ?? ''),
    dedicatedEditor = savedAt !== undefined;
  const reset = form.form.reset;
  useEffect(() => {
    if (!draft) reset({ agentId: choice });
  }, [draft, choice, reset]);
  function changeChoice(id: string) {
    form.field('agentId')[1](id);
    onChange(id);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || blocked || stale || !changed) return;
    const epoch = begin(() => form.setValidationPending(false));
    if (epoch === null) return;
    form.setValidationPending(true);
    try {
      await form.form.handleSubmit((value) => {
        if (current(epoch)) propose(epoch, value.agentId || null, owned);
      })();
    } finally {
      if (current(epoch)) {
        form.setValidationPending(false);
        finish(epoch);
      }
    }
  }
  const resetButton = draft && (
    <Button
      type="button"
      variant="ghost"
      disabled={!ready || resetBlocked}
      aria-label={`${label('reset')} ${label(slot.slotKey)}`}
      onClick={onReset}
    >
      {label('reset')}
    </Button>
  );
  const Actions = dedicatedEditor ? StickyRecordEditorActions : RecordEditorActions;
  return (
    <form
      noValidate
      aria-busy={form.pending || undefined}
      aria-label={dedicatedEditor ? label(slot.slotKey) : undefined}
      className={dedicatedEditor ? recordEditorFormSurface : recordEditorSurface}
      onFocus={dedicatedEditor ? keepRecordFieldVisible : undefined}
      onSubmit={(event) => void submit(event)}
    >
      <fieldset disabled={locked} className="min-w-0">
        <legend className="sr-only">{label(slot.slotKey)}</legend>
        <RecordEditorSection title={dedicatedEditor ? copy('assignment') : label('edit')}>
          {stale && <p role="alert">{label('stale')}</p>}
          {missing && <p role="alert">{label('unavailable')}</p>}
          {catalogueRootMessage(form.errors) && (
            <p role="alert">{catalogueRootMessage(form.errors)}</p>
          )}
          {dedicatedEditor && (
            <AgentSlotAssignmentComparison
              saved={slot.agent}
              proposed={changed ? (selected ?? null) : undefined}
              proposedLabel={copy('proposedAssignment')}
              savedAt={{ value: slot.updatedAt, text: savedAt }}
              unavailable={missing}
              label={label}
            />
          )}
          <div className={recordEditorField}>
            <Label htmlFor={`slot-${slot.slotKey}`}>
              {dedicatedEditor ? label('agent') : `${label('agent')} · ${label(slot.slotKey)}`}
            </Label>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-52">
                <CatalogueChoicePicker
                  id={`slot-${slot.slotKey}`}
                  locale={locale}
                  options={agents.map((agent) => ({
                    id: agent.id,
                    title: agent.title,
                    detail: agent.enabled ? undefined : label('disabled'),
                  }))}
                  selected={choice}
                  required={false}
                  disabled={locked}
                  field={form.bind('agentId')}
                  labels={{
                    search: copy('slotAgentSearch'),
                    noMatches: copy('slotAgentNoMatches'),
                    empty: copy('slotAgentNone'),
                    unavailable:
                      slot.agent?.id === choice ? slot.agent.title : label('unavailableChoice'),
                  }}
                  onChange={changeChoice}
                />
              </div>
              {choice && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="min-h-11 shrink-0 text-primary"
                  onClick={() => {
                    changeChoice('');
                    form.form.setFocus('agentId');
                  }}
                >
                  {copy('clearAssignment')}
                </Button>
              )}
            </div>
            <CatalogueFieldFeedback
              compact
              id={form.errorId('agentId')}
              error={form.errors.agentId}
              message={copy('agentId')}
            />
          </div>
          {selected && !selected.enabled && (
            <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning" role="status">
              {label('disabledHelp')}
            </p>
          )}
          {dedicatedEditor && changed && !choice && (
            <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning" role="status">
              {label('fallback')}
            </p>
          )}
          {shared.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {label('shared')}: {shared.join(locale === 'fa' ? '، ' : ', ')}
            </p>
          )}
        </RecordEditorSection>
        {dedicatedEditor && resetButton && <div className="px-4 py-2 sm:px-6">{resetButton}</div>}
        <Actions
          secondary={
            onCancel && (
              <Button type="button" variant="ghost" disabled={blocked} onClick={onCancel}>
                {label('cancel')}
              </Button>
            )
          }
        >
          {!dedicatedEditor && resetButton}
          <CatalogueSaveButton
            label={label('save')}
            ariaLabel={`${label('save')} ${label(slot.slotKey)}`}
            pending={form.pending}
            disabled={!ready || blocked || stale || missing || !changed}
          />
        </Actions>
      </fieldset>
    </form>
  );
}
