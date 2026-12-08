import { useLayoutEffect, useRef, type FormEvent, type RefObject } from 'react';
import { LoadingStatus, Button, NativeSelect, Textarea } from '@barghsa/ui';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '@barghsa/ui/form';
import { t, type Locale } from '@barghsa/i18n/app';
import { tTicketForms } from '@barghsa/i18n/ticket-forms';
import { TicketStatusBadge, type Ticket } from './TicketQueueRecords.js';
import {
  ticketTransitions,
  ticketTextLimits,
  ticketStatusReceipt,
  ticketAssignmentReceipt,
  type TicketAssignee,
  type TicketTeam,
  type TicketAssignmentValues,
  type TicketStatusValues,
  type TicketCommandSender,
  type TicketCoordination,
  type TicketOwner,
} from '../lib/ticket-form.js';
import { useTicketFormFeedback } from '../hooks/useTicketFormFeedback.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import { RecordCharacterCount } from './RecordEditorLayout.js';
import {
  StickyRecordEditorActions,
  keepRecordFieldVisible,
  recordEditorFormSurface,
} from './StickyRecordEditorActions.js';

const statusEffects: Partial<Record<string, string>> = {
  waiting_customer: 'statusWaitingCustomerEffect',
  resolved: 'statusPauseRepliesEffect',
  closed: 'statusPauseRepliesEffect',
};

export default function TicketStaffForms({
  ticket,
  scope,
  locale,
  canWrite,
  canAssign,
  people,
  groups,
  optionsLoading,
  optionsError,
  refreshOptions,
  locked,
  coordination,
  send,
  onSaved,
  failed,
  draftPresent,
}: {
  ticket: Ticket;
  scope: string;
  locale: Locale;
  canWrite: boolean;
  canAssign: boolean;
  people: TicketAssignee[];
  groups: TicketTeam[];
  optionsLoading: boolean;
  optionsError: string;
  refreshOptions: () => void;
  locked: boolean;
  coordination: TicketCoordination;
  send: TicketCommandSender;
  onSaved: () => Promise<void>;
  failed: (owner: TicketOwner) => void;
  draftPresent: RefObject<boolean>;
}) {
  const text = (key: string) => t('tickets.' + key, locale),
    copy = (key: string) => tTicketForms(key, locale);
  const current = useRef(scope);
  current.current = scope;
  const options = useRef({ people, groups });
  options.current = { people, groups };
  const transitions = [
      ...ticketTransitions[ticket.status],
      ...(ticket.status !== 'open' ? ['open'] : []),
    ],
    offered = useRef(transitions);
  offered.current = transitions;
  const status = useZodForm<TicketStatusValues>(
    async () => {
      const token = scope;
      const schema = await import('../lib/ticket-form-schemas.js');
      return current.current === token && coordination.isCurrent()
        ? schema.ticketStatusSchema(copy, () => offered.current, ticketTextLimits.statusReason)
        : schema.inactiveTicketSchema;
    },
    {
      defaultValues: { status: transitions[0] ?? 'open', reason: '' },
      validationUnavailableMessage: copy('validationUnavailable'),
    }
  );
  const assignment = useZodForm<TicketAssignmentValues>(
    async () => {
      const token = scope;
      const schema = await import('../lib/ticket-form-schemas.js');
      return current.current === token && coordination.isCurrent()
        ? schema.ticketAssignmentSchema(
            copy,
            (id) => !id || options.current.groups.some((g) => g.id === id),
            (id, team) =>
              options.current.people.some((p) => p.id === id) &&
              (!team || !!options.current.groups.find((g) => g.id === team)?.members.includes(id))
          )
        : schema.inactiveTicketSchema;
    },
    {
      defaultValues: { teamId: ticket.assignedTeamId ?? '', assigneeId: ticket.assignedTo ?? '' },
      validationUnavailableMessage: copy('validationUnavailable'),
    }
  );
  const statusFeedback = useTicketFormFeedback(
    status,
    scope,
    locked,
    coordination,
    { reason: copy('reasonInvalid') },
    text('error'),
    canWrite
  );
  const assignmentUnavailable = locked || optionsLoading || !!optionsError;
  const assignmentDirty = assignment.formState.isDirty;
  const statusDirty = status.formState.isDirty;
  const hasDraft = (canAssign && assignmentDirty) || (canWrite && statusDirty);
  useLayoutEffect(() => {
    draftPresent.current = hasDraft;
    return () => {
      draftPresent.current = false;
    };
  }, [draftPresent, hasDraft]);
  const assignmentFeedback = useTicketFormFeedback(
    assignment,
    scope,
    assignmentUnavailable,
    coordination,
    {},
    text('error'),
    canAssign
  );
  const [teamId, assigneeId] = assignment.watch(['teamId', 'assigneeId']),
    statusTarget = status.watch('status');
  const targetAvailable = transitions.includes(statusTarget);
  const needsAssignment = ticket.status === 'open' && !ticket.assignedTo;
  const reopening =
    statusTarget === 'open' && (ticket.status === 'resolved' || ticket.status === 'closed');
  const statusReason = copy(
    targetAvailable ? `statusReason.${statusTarget}` : 'statusReasonExample'
  );
  const statusEffect = targetAvailable
    ? needsAssignment
      ? 'statusAssignmentEffect'
      : reopening
        ? 'statusResumeRepliesEffect'
        : statusEffects[statusTarget]
    : undefined;
  const team = groups.find((group) => group.id === teamId);
  const teamChoices = [
    { id: '', title: text('directAssignment') },
    ...groups.map((group) => ({ id: group.id, title: group.name })),
  ];
  const staffChoices = people
    .filter((person) => !teamId || team?.members.includes(person.id))
    .map((person) => ({ id: person.id, title: person.name }));
  const savedAssignment = {
    teamId: ticket.assignedTeamId ?? '',
    assigneeId: ticket.assignedTo ?? '',
  };
  const unchangedAssignment = (values: TicketAssignmentValues) =>
    ticket.status !== 'open' &&
    !!ticket.assignedTo &&
    values.teamId === savedAssignment.teamId &&
    values.assigneeId === savedAssignment.assigneeId;
  async function saveStatus(e: FormEvent) {
    e.preventDefault();
    if (!canWrite || !coordination.claim('status')) return;
    const raw = { ...status.getValues() },
      source = ticket,
      token = scope;
    try {
      const submitValidated = async () => {
        if (current.current !== token || !coordination.isCurrent()) return;
        const body = {
          status: raw.status,
          reason: raw.reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        };
        await send({
          owner: 'status',
          path: '/api/staff/tickets/' + source.id + '/status',
          method: 'PATCH',
          status: 200,
          body,
          confirmed: (v) => ticketStatusReceipt(v, source, raw.status),
          fields: statusFeedback.fields,
          accepted: async (value) => {
            if (current.current !== token) return;
            const updated = value as Ticket;
            status.reset({ status: ticketTransitions[updated.status][0] ?? 'open', reason: '' });
            await onSaved();
          },
        });
      };
      await status.handleSubmit(submitValidated, (errors) => {
        statusFeedback.invalid(errors);
        coordination.release('status');
      })(e);
    } catch {
      failed('status');
    } finally {
      coordination.release('status');
    }
  }
  async function assign(e: FormEvent) {
    e.preventDefault();
    const raw = { ...assignment.getValues() };
    if (
      !canAssign ||
      optionsLoading ||
      optionsError ||
      unchangedAssignment(raw) ||
      !coordination.claim('assignment')
    )
      return;
    const source = ticket,
      token = scope;
    try {
      const submitValidated = async () => {
        if (current.current !== token || !coordination.isCurrent()) return;
        const body = {
          assigneeId: raw.assigneeId,
          ...(raw.teamId ? { teamId: raw.teamId } : {}),
          idempotencyKey: crypto.randomUUID(),
        };
        await send({
          owner: 'assignment',
          path: '/api/staff/tickets/' + source.id + '/assign',
          method: 'PUT',
          status: 200,
          body,
          confirmed: (v) => ticketAssignmentReceipt(v, source, raw.assigneeId, raw.teamId),
          accepted: async () => {
            if (current.current !== token) return;
            assignment.reset(raw);
            await onSaved();
          },
        });
      };
      await assignment.handleSubmit(submitValidated, (errors) => {
        assignmentFeedback.invalid(errors);
        coordination.release('assignment');
      })(e);
    } catch {
      failed('assignment');
    } finally {
      coordination.release('assignment');
    }
  }
  return (
    <div className="@container">
      <div
        className={
          canAssign && canWrite
            ? 'grid min-w-0 items-start gap-4 @min-[36rem]:grid-cols-2'
            : 'max-w-xl'
        }
      >
        {canAssign && (
          <div className="flex flex-col gap-3">
            {optionsLoading && <LoadingStatus>{text('loading')}</LoadingStatus>}
            {optionsError && (
              <div role="alert">
                <p>{text(optionsError === 'forbidden' ? 'forbidden' : 'assignmentError')}</p>
                {optionsError !== 'forbidden' && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={locked}
                    onClick={() => {
                      if (!coordination.isLocked()) refreshOptions();
                    }}
                  >
                    {text('retry')}
                  </Button>
                )}
              </div>
            )}
            <Form {...assignment}>
              <form
                ref={assignmentFeedback.element}
                data-slot="ticket-assignment-form"
                aria-label={text('assign')}
                noValidate
                onSubmit={(e) => void assign(e)}
                onFocus={keepRecordFieldVisible}
                className={`${recordEditorFormSurface} @container`}
              >
                <fieldset disabled={assignmentUnavailable} className="min-w-0 border-0 p-0">
                  <div className="space-y-2.5 p-4">
                    <h3 className="text-sm font-semibold">{copy('assignmentTitle')}</h3>
                    {ticket.status === 'open' && (
                      <p className="text-sm text-muted-foreground">
                        {copy('assignmentStartEffect')}
                      </p>
                    )}
                    <div className="grid min-w-0 gap-2.5 @min-[25rem]:grid-cols-2">
                      <FormField
                        control={assignment.control}
                        name="teamId"
                        render={({ field }) => (
                          <FormItem id="ticket-team" className="min-w-0">
                            <FormLabel>{text('team')}</FormLabel>
                            <FormControl>
                              <CatalogueChoicePicker
                                id={field.name}
                                field={field}
                                locale={locale}
                                options={teamChoices}
                                selected={field.value}
                                required={false}
                                disabled={assignmentUnavailable}
                                labels={{
                                  search: copy('teamSearch'),
                                  noMatches: copy('teamNoMatches'),
                                  empty: text('directAssignment'),
                                  unavailable: copy('teamInvalid'),
                                }}
                                onChange={(id) => {
                                  if (coordination.isLocked() || id === field.value) return;
                                  field.onChange(id);
                                  assignment.setValue('assigneeId', '', { shouldDirty: true });
                                }}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={assignment.control}
                        name="assigneeId"
                        render={({ field }) => (
                          <FormItem id="ticket-assignee" className="min-w-0">
                            <FormLabel>{text('assignee')}</FormLabel>
                            <FormControl>
                              <CatalogueChoicePicker
                                id={field.name}
                                field={field}
                                locale={locale}
                                options={staffChoices}
                                selected={field.value}
                                disabled={assignmentUnavailable}
                                labels={{
                                  search: copy(teamId ? 'teamMemberSearch' : 'assigneeSearch'),
                                  noMatches: copy('assigneeNoMatches'),
                                  empty: copy(teamId ? 'teamMemberEmpty' : 'assigneeEmpty'),
                                  unavailable: copy('assigneeInvalid'),
                                }}
                                onChange={(id) => {
                                  if (!coordination.isLocked()) field.onChange(id);
                                }}
                              />
                            </FormControl>
                            {team && staffChoices.length > 0 && (
                              <FormDescription className="text-xs">
                                {copy('teamMemberHelp').replace('{team}', () => team.name)}
                              </FormDescription>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                  <StickyRecordEditorActions>
                    {assignmentDirty && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          assignment.reset(savedAssignment);
                          requestAnimationFrame(() => assignment.setFocus('teamId'));
                        }}
                      >
                        {copy('resetChanges')}
                      </Button>
                    )}
                    <Button
                      type="submit"
                      disabled={
                        assignmentUnavailable || unchangedAssignment({ teamId, assigneeId })
                      }
                    >
                      {assignment.formState.isSubmitting && (
                        <span
                          aria-hidden="true"
                          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                        />
                      )}
                      {text(assignment.formState.isSubmitting ? 'saving' : 'assign')}
                    </Button>
                  </StickyRecordEditorActions>
                </fieldset>
              </form>
            </Form>
          </div>
        )}
        {canWrite && (
          <Form {...status}>
            <form
              ref={statusFeedback.element}
              data-slot="ticket-status-form"
              aria-label={text('saveStatus')}
              noValidate
              onSubmit={(e) => void saveStatus(e)}
              onFocus={keepRecordFieldVisible}
              className={recordEditorFormSurface}
            >
              <fieldset disabled={locked} className="min-w-0 border-0 p-0">
                <div className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                    <h3 className="text-sm font-semibold">{copy('statusTitle')}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">{copy('currentStatus')}</span>
                      <TicketStatusBadge status={ticket.status} locale={locale} />
                    </div>
                  </div>
                  <FormField
                    control={status.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem id="ticket-next-status" className="min-w-0">
                        <FormLabel>{text('changeStatus')}</FormLabel>
                        <FormControl>
                          <NativeSelect
                            {...field}
                            className="w-full min-w-0"
                            aria-required="true"
                            disabled={locked}
                          >
                            {!targetAvailable && (
                              <option value={statusTarget} disabled>
                                {text(statusTarget)}
                              </option>
                            )}
                            {transitions.map((v) => (
                              <option key={v} value={v}>
                                {text(v)}
                              </option>
                            ))}
                          </NativeSelect>
                        </FormControl>
                        {statusEffect && (
                          <FormDescription className="text-xs">
                            {copy(statusEffect)}
                          </FormDescription>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={status.control}
                    name="reason"
                    render={({ field }) => {
                      const length = field.value.trim().length;
                      const tooLong = length > ticketTextLimits.statusReason;
                      return (
                        <FormItem id="ticket-status-reason" className="min-w-0">
                          <FormLabel>{text('statusReason')}</FormLabel>
                          <FormControl>
                            <Textarea
                              {...field}
                              aria-required="true"
                              aria-invalid={tooLong || undefined}
                              rows={2}
                              dir="auto"
                              disabled={locked}
                              className="min-h-14 max-h-36 resize-y"
                            />
                          </FormControl>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <FormDescription className="min-w-0 grow basis-40 space-y-1 text-xs">
                              <span className="block">{copy('statusReasonAudit')}</span>
                              <span className="block">{statusReason}</span>
                            </FormDescription>
                            <RecordCharacterCount
                              length={length}
                              maxLength={ticketTextLimits.statusReason}
                              locale={locale}
                            />
                          </div>
                          <FormMessage>
                            {tooLong ? copy('statusReasonTooLong') : undefined}
                          </FormMessage>
                        </FormItem>
                      );
                    }}
                  />
                </div>
                <StickyRecordEditorActions>
                  {statusDirty && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        status.reset({ status: transitions[0] ?? 'open', reason: '' });
                        requestAnimationFrame(() => status.setFocus('status'));
                      }}
                    >
                      {copy('resetChanges')}
                    </Button>
                  )}
                  <Button type="submit" disabled={locked || needsAssignment}>
                    {status.formState.isSubmitting && (
                      <span
                        aria-hidden="true"
                        className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                      />
                    )}
                    {text(status.formState.isSubmitting ? 'saving' : 'saveStatus')}
                  </Button>
                </StickyRecordEditorActions>
              </fieldset>
            </form>
          </Form>
        )}
      </div>
    </div>
  );
}
