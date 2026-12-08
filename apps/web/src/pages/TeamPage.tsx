import { RecordListSkeleton } from '../components/RecordListSkeleton.js';
import { RecordDetailSkeleton } from '../components/RecordSkeleton.js';
import {
  ArrowLeftRight as TableArrowLeftRightIcon,
  ChevronDown,
  Eye as TableEyeIcon,
  Save as TableSaveIcon,
  Trash2 as TableTrash2Icon,
  Undo2 as TableUndo2Icon,
  UserCog as TableUserCogIcon,
} from 'lucide-react';
import { TableActionIcon } from '../components/TableActionIcon.js';
import { useCommandFeedback } from '../hooks/useCommandFeedback.js';
import { useCompactRecords } from '../hooks/useCompactRecords.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { Link } from '@tanstack/react-router';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from 'react';
import { t } from '@barghsa/i18n/team';
import { confirmationText } from '@barghsa/i18n/confirmation';
import {
  LoadingStatus,
  Alert,
  AlertDescription,
  Badge,
  StatusBadge,
  Textarea,
  ListPage,
  ListRefreshButton,
  cn,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  Input,
  Label,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@barghsa/ui';
import { useLocale } from '../hooks/useLocale.js';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import { normalizeUsername } from '@barghsa/shared/username-normalization';
import { ErrorCodes } from '@barghsa/shared/errors';
import { useWizardForm as useDraftForm } from '../hooks/useWizardForm.js';
import { useActionFieldErrors } from '../hooks/useActionFieldErrors.js';
import { normalizeProfileDigits } from '../lib/profile-digits.js';
import { maskDestination } from '../lib/mask-destination.js';
import { withCsrf } from '../lib/csrf.js';
import { readWithDeadline } from '../lib/server-query-client.js';
import { teamRecordLink, type TeamWorkspace } from '../lib/team-workspace.js';
import { toast } from '../lib/toast-api.js';
import { TeamActionDialog, type TeamAction } from '../components/TeamActionDialog.js';
import { AgentDetailDialog } from '../components/AgentDetailDialog.js';
import { CatalogueChoicePicker } from '../components/CatalogueChoicePicker.js';
import { RecordEditorActions, RecordNoteHelp } from '../components/RecordEditorLayout.js';
import { RecordDraftGuard, RecordDraftPrompt } from '../components/RecordDraftGuard.js';
import {
  keepRecordFieldVisible,
  recordEditorFormSurface,
  StickyRecordEditorActions,
} from '../components/StickyRecordEditorActions.js';
import {
  TeamIdentity,
  TeamRoleFields,
  useTeamRoleDraft,
  teamMemberLabel,
  teamMemberName,
} from '../components/TeamMemberFields.js';

import { useCatalogueScope, useCatalogueResource } from '../hooks/useCatalogueResource.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import {
  TEAM_ROLES as ROLES,
  validTeam,
  validTeamProfiles,
  validTransfers,
  teamBasis,
  transferBasis,
  type TeamRole as Role,
  type TeamEntry as Entry,
  type OwnershipTransfer,
  type Team,
} from '../lib/team-catalogue.js';

const invitationMessageLimit = 1000;

function invitationDestination(value: string): string | null {
  return normalizeUsername(value.includes('@') ? value : normalizeProfileDigits(value));
}

const emptyInvitation = { username: '', role: '' as const, message: '' };

export function TeamPage({ workspace }: { workspace?: TeamWorkspace } = {}) {
  const revision = useProfileContextRevision();
  return <TeamCatalogue key={revision} workspace={workspace} />;
}
const transferDecisions = {
  accept: { status: 'Completed', warning: 'acceptWarning' },
  decline: { status: 'Declined', warning: 'declineWarning' },
  cancelTransfer: { status: 'Cancelled', warning: 'cancelTransferWarning' },
} as const;
type TransferDecision = keyof typeof transferDecisions;
function TeamCatalogue({ workspace }: { workspace?: TeamWorkspace | undefined }) {
  const locale = useLocale();
  const time = useAccountTime();
  const word = (key: string) => t(`team.${key}`, locale);
  const [review, setReview] = useState<{
    action: TeamAction;
    decision: TransferDecision;
    transfer: OwnershipTransfer;
    basis: string;
  } | null>(null);
  const [decisionPending, setDecisionPending] = useState(false);
  const [decisionRecovery, setDecisionRecovery] = useState<{
    after: number;
    decision: TransferDecision;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useCommandFeedback({ success: notice });
  const clearPrivate = useCallback(() => {
    setReview(null);
    setDecisionPending(false);
    setDecisionRecovery(null);
    setNotice(null);
  }, []);
  const scope = useCatalogueScope(clearPrivate);
  const profiles = useCatalogueResource(scope, '/api/profiles', validTeamProfiles);
  const showTransfers = !workspace || workspace.section === 'transfers';
  const invitePage = workspace?.section === 'invite';
  const transferPage = workspace?.section === 'transfer';
  const editing = invitePage || transferPage || workspace?.edit;
  const tabClass = editing ? 'min-h-11 px-2.5 sm:px-3' : 'min-h-11';
  const needTransfers =
    showTransfers || transferPage || (workspace?.section === 'members' && !workspace.recordId);
  const checkSessionAfterAcceptance = useCallback(() => {
    if (decisionRecovery?.decision === 'accept') window.location.assign('/login');
  }, [decisionRecovery]);
  const transfers = useCatalogueResource(
    scope,
    needTransfers ? '/api/profiles/ownership-transfers' : null,
    validTransfers,
    { onUnauthorized: checkSessionAfterAcceptance }
  );
  const [requestedTransferRead, setRequestedTransferRead] = useState<number | null>(null);
  const reloadTransfers = () => setRequestedTransferRead(transfers.retry());
  const active = profiles.data?.profiles.find((p) => p.id === profiles.data?.activeProfileId);
  const profileReady = !profiles.loading && !profiles.error && !!profiles.data;
  const transferLoading =
    transfers.loading ||
    (!scope.denied &&
      !transfers.error &&
      requestedTransferRead !== null &&
      transfers.readAttempt !== requestedTransferRead);
  const transferReady = !transferLoading && !transfers.error && !!transfers.data;
  const transferAllowed =
    transferReady &&
    !decisionRecovery &&
    !transfers.data?.transfers.some(
      (transfer) => transfer.profileId === active?.id && transfer.direction === 'outgoing'
    );
  const refreshTransfers = useRef<HTMLButtonElement>(null);
  const selected = transfers.data?.transfers.find((row) => row.id === review?.transfer.id);
  const stale = !!review && (!selected || transferBasis(selected) !== review.basis);
  useEffect(() => {
    if (!transferReady || decisionPending) return;
    if (decisionRecovery) {
      if ((transfers.readAttempt ?? -1) < decisionRecovery.after) return;
      setDecisionRecovery(null);
      setReview(null);
      refreshTransfers.current?.focus();
    } else if (review && stale) {
      setReview(null);
      refreshTransfers.current?.focus();
    }
  }, [review, transferReady, stale, decisionPending, decisionRecovery, transfers.readAttempt]);
  const profileRefresh = (
    <ListRefreshButton
      label={word('refreshProfiles')}
      onClick={() => (scope.denied ? scope.recover() : profiles.retry())}
    />
  );
  return (
    <div
      className={cn(
        'mx-auto min-w-0 rounded-lg bg-background p-4 text-foreground',
        invitePage || transferPage ? 'max-w-2xl' : 'max-w-4xl',
        editing ? 'space-y-3' : 'space-y-6'
      )}
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {time.notice}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {invitePage && (
            <Link
              to="/settings/team/$section"
              params={{ section: 'invitations' }}
              className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {word('backToInvitations')}
            </Link>
          )}
          {transferPage && (
            <Link
              to="/settings/team/$section"
              params={{ section: 'transfers' }}
              className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              {word('backToTransfers')}
            </Link>
          )}
          <h1 className="text-3xl leading-snug font-semibold">
            {word(invitePage ? 'invite' : transferPage ? 'transfer' : 'title')}
          </h1>
          {workspace && active?.profileType === 'LEGAL' && active.title && (
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              <bdi>{active.title}</bdi>
            </p>
          )}
        </div>
        {workspace?.section !== 'transfers' && (!transferPage || !profileReady) && profileRefresh}
      </header>
      {workspace && !invitePage && !transferPage && (
        <nav
          aria-label={word('title')}
          className={cn(
            'flex flex-wrap border-b',
            editing ? 'gap-x-1.5 gap-y-1 pb-1.5' : 'gap-2 pb-3'
          )}
        >
          <Link
            to="/settings/team"
            className={buttonVariants({
              variant: workspace.section === 'members' ? 'secondary' : 'ghost',
              className: tabClass,
            })}
            aria-current={workspace.section === 'members' ? 'page' : undefined}
          >
            {word('membersOnly')}
          </Link>
          {(['invitations', 'roles', 'transfers'] as const).map((section) => {
            const current =
              workspace.section === section ||
              (section === 'invitations' && workspace.section === 'invite');
            return (
              <Link
                key={section}
                to="/settings/team/$section"
                params={{ section }}
                aria-current={current ? 'page' : undefined}
                className={buttonVariants({
                  variant: current ? 'secondary' : 'ghost',
                  className: tabClass,
                })}
              >
                {word(section)}
              </Link>
            );
          })}
        </nav>
      )}
      {!showTransfers &&
        !transferPage &&
        transfers.data?.transfers.some((item) => item.direction === 'incoming') && (
          <Alert>
            <AlertDescription>
              <Link
                to="/settings/team/$section"
                params={{ section: 'transfers' }}
                className="text-primary underline"
              >
                {word('banner')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
      {notice && (
        <p role="status" className="text-success">
          {notice}
        </p>
      )}
      {showTransfers && (
        <section aria-labelledby="ownership-title">
          <ListPage>
            <ListPage.Toolbar>
              <h2 id="ownership-title" className="text-lg font-semibold">
                {word('transfers')}
              </h2>
              <ListRefreshButton
                label={word('refreshTransfers')}
                ref={refreshTransfers}
                disabled={decisionPending || transferLoading}
                onClick={() => (scope.denied ? scope.recover() : reloadTransfers())}
              />
            </ListPage.Toolbar>
            {decisionRecovery && !review && (
              <p role="alert">{confirmationText('unconfirmed', locale)}</p>
            )}
            <ListPage.Content
              loading={transferLoading}
              error={transfers.error || scope.denied}
              retainContent={!!transfers.data?.transfers.length}
              empty={!!transfers.data && !transfers.data.transfers.length}
              loadingView={<RecordListSkeleton label={word('loading')} view="card" headings={[]} />}
              errorView={
                <p role="alert">{word(scope.denied ? 'forbidden' : 'loadTransfersError')}</p>
              }
              emptyView={<p>{word('noTransfers')}</p>}
            >
              <div className="space-y-3">
                {transfers.data?.transfers.map((transfer) => (
                  <article
                    key={transfer.id}
                    aria-labelledby={`transfer-${transfer.id}-organization`}
                    className="space-y-3 rounded-lg border bg-card p-3 sm:p-4"
                  >
                    <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      <h3
                        id={`transfer-${transfer.id}-organization`}
                        className="min-w-0 font-semibold wrap-anywhere"
                      >
                        <bdi>{transfer.profileName}</bdi>
                      </h3>
                      <Badge variant={transfer.direction === 'incoming' ? 'info' : 'secondary'}>
                        {word(transfer.direction === 'incoming' ? 'incoming' : 'outgoing')}
                      </Badge>
                    </header>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                      <dl className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                        <dt className="text-muted-foreground">{word('expires')}</dt>
                        <dd>
                          <time dateTime={transfer.expiresAt}>
                            {time.format(transfer.expiresAt)}
                          </time>
                        </dd>
                      </dl>
                      <div className="ms-auto flex flex-wrap gap-2">
                        {(transfer.direction === 'incoming'
                          ? (['accept', 'decline'] as const)
                          : (['cancelTransfer'] as const)
                        ).map((decision) => (
                          <Button
                            key={decision}
                            variant={decision === 'accept' ? 'default' : 'outline'}
                            className="min-h-11"
                            disabled={!transferReady || !!review || !!decisionRecovery}
                            onClick={() => {
                              setNotice(null);
                              setReview({
                                transfer,
                                decision,
                                basis: transferBasis(transfer),
                                action: {
                                  risk: 'destructive',
                                  title: word(decision),
                                  description: word(transferDecisions[decision].warning),
                                  path: `/api/profiles/${encodeURIComponent(transfer.profileId)}/ownership-${decision === 'cancelTransfer' ? 'cancel' : decision}`,
                                  method: 'POST',
                                  body: { transferId: transfer.id },
                                },
                              });
                            }}
                          >
                            {word(decision)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </ListPage.Content>
          </ListPage>
        </section>
      )}
      {workspace?.section !== 'transfers' && (
        <ListPage>
          <ListPage.Content
            loading={profiles.loading}
            error={profiles.error || scope.denied}
            retainContent={!!profiles.data}
            empty={false}
            emptyView={null}
            loadingView={<LoadingStatus>{word('loading')}</LoadingStatus>}
            errorView={<p role="alert">{word(scope.denied ? 'forbidden' : 'loadError')}</p>}
          >
            {!scope.denied &&
              profiles.data &&
              (active?.profileType === 'LEGAL' ? (
                <TeamMembers
                  key={`${scope.version}:${active.id}`}
                  profile={active}
                  profileReady={profileReady}
                  transferAllowed={transferAllowed}
                  transferLoading={transferLoading}
                  refreshTransfers={reloadTransfers}
                  onSessionDenied={scope.deny}
                  workspace={workspace}
                />
              ) : (
                <p role="status">{word('selectLegal')}</p>
              ))}
          </ListPage.Content>
        </ListPage>
      )}
      {review && (
        <TeamActionDialog
          action={review.action}
          onClose={() => {
            setDecisionPending(false);
            setReview(null);
          }}
          onDenied={scope.deny}
          onPendingChange={setDecisionPending}
          onUnconfirmed={() =>
            setDecisionRecovery({ after: transfers.nextReadAttempt(), decision: review.decision })
          }
          confirmationDisabled={!transferReady || stale || !!decisionRecovery}
          finalFocus={refreshTransfers}
          summary={
            <div
              data-testid="ownership-decision-review"
              className="flex items-start justify-between gap-2 rounded-lg border bg-muted/25 p-3"
            >
              <dl className="min-w-0 space-y-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">{word('transferOrganization')}</dt>
                  <dd className="font-medium wrap-anywhere">
                    <bdi>{review.transfer.profileName}</bdi>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{word('expires')}</dt>
                  <dd>
                    <time dateTime={review.transfer.expiresAt}>
                      {time.format(review.transfer.expiresAt)}
                    </time>
                  </dd>
                </div>
              </dl>
              <ListRefreshButton
                label={word('refreshTransfers')}
                refreshing={transferLoading}
                disabled={decisionPending}
                onClick={reloadTransfers}
              />
            </div>
          }
          onSuccess={async (result) => {
            if (
              !transferReady ||
              stale ||
              !result ||
              typeof result !== 'object' ||
              !('profileId' in result) ||
              result.profileId !== review.transfer.profileId ||
              !('transferId' in result) ||
              result.transferId !== review.transfer.id ||
              !('status' in result) ||
              result.status !== transferDecisions[review.decision].status
            )
              throw new Error('Unconfirmed ownership decision');
            if (review.decision === 'accept') {
              window.location.assign('/login');
              return;
            }
            reloadTransfers();
            setNotice(word('saved'));
          }}
        />
      )}
    </div>
  );
}
type MemberAction = TeamAction & {
  memberUserId?: string;
  roleReview?: { member: Entry; added: Role[]; removed: string[]; retained: Role[] };
  transferReview?: { organization: string; recipient: Entry };
  successMessage?: string;
  onConfirmed?: () => void;
  onValidationError?: (fields: unknown[]) => boolean;
};
function TeamMembers({
  profile,
  profileReady,
  transferAllowed,
  transferLoading,
  refreshTransfers,
  onSessionDenied,
  workspace,
}: {
  profile: { id: string; title?: string | null };
  profileReady: boolean;
  transferAllowed: boolean;
  transferLoading: boolean;
  refreshTransfers: () => void;
  onSessionDenied: () => void;
  workspace?: TeamWorkspace | undefined;
}) {
  const time = useAccountTime();
  const actor = useAccountUser();
  const locale = useLocale();
  const compact = useCompactRecords();
  const [localDetail, setDetail] = useState<{ type: 'agent' | 'invitation'; id: string } | null>(
    null
  );
  const section = workspace?.section;
  const routedId = workspace?.recordId;
  const detail = routedId
    ? {
        type: section === 'invitations' ? ('invitation' as const) : ('agent' as const),
        id: routedId,
      }
    : localDetail;
  const routedInvite = section === 'invite';
  const routedTransfer = section === 'transfer';
  const showMembers = !workspace || (section === 'members' && !routedId);
  const showInvitations = !workspace || (section === 'invitations' && !routedId);
  const rosterLabel = !workspace ? 'members' : showInvitations ? 'invitations' : 'membersOnly';
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const [activityRevision, setActivityRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<MemberAction | null>(null);
  const [memberPending, setMemberPending] = useState(false);
  const [memberRecovery, setMemberRecovery] = useState<{
    after: number;
    mayRevokeSession: boolean;
  } | null>(null);
  const [ownershipStep, setOwnershipStep] = useState<'verify' | 'select' | 'confirm' | null>(null);
  const [transferUnconfirmed, setTransferUnconfirmed] = useState(false);
  const [transferDispatched, setTransferDispatched] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [discardOwnership, setDiscardOwnership] = useState(false);
  const transferTrigger = useRef<HTMLButtonElement>(null);
  const focusRecipient = useCallback((input: HTMLElement | null) => input?.focus(), []);
  const restoreTransferFocus = useRef(false);
  const teamHeading = useRef<HTMLHeadingElement>(null);
  const invitation = useDraftForm(
    z.object({
      username: z
        .string()
        .trim()
        .max(254, t('team.invalidInvitation', locale))
        .refine(
          (value) => invitationDestination(value) !== null,
          t('team.invalidInvitation', locale)
        ),
      role: z
        .enum(['', ...ROLES], { error: t('team.invalidRole', locale) })
        .refine((value) => value.length > 0, t('team.invalidRole', locale)),
      message: z
        .string()
        .max(invitationMessageLimit, t('team.invalidMessage', locale))
        .refine((value) => !value.includes('\0'), t('team.invalidMessage', locale)),
    }),
    emptyInvitation
  );
  const [username, setUsername] = invitation.field('username');
  const inviteDestination = invitationDestination(username);
  const [role, setRole] = invitation.field('role');
  const [message, setMessage] = invitation.field('message');
  const messageError =
    message.length > invitationMessageLimit
      ? t('team.messageTooLong', locale)
      : invitation.errors.message?.message;
  const messageDisclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (messageError && messageDisclosure.current) messageDisclosure.current.open = true;
  }, [messageError]);
  const resetInvitation = invitation.form.reset;
  const invitationFieldErrors = useActionFieldErrors(
    invitation.form,
    {
      username: t('team.invalidInvitation', locale),
      role: t('team.invalidRole', locale),
      message: t('team.invalidMessage', locale),
    },
    t('team.error', locale)
  );
  const [inviting, setInviting] = useState(false);
  const [localInvite, setInvitationOpen] = useState(false);
  const invitationOpen = routedInvite || localInvite;
  const [inviteRecovery, setInviteRecovery] = useState<{
    username: string;
    role: Role;
    message: string | null;
    readAttempt: number;
  } | null>(null);
  const inviteTrigger = useRef<HTMLButtonElement>(null);
  const restoreInviteFocus = useRef(false);
  const focusRefreshPending = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const transferNotice = useRef<HTMLParagraphElement>(null);
  useCommandFeedback({ success: notice });
  const generation = useRef(0);
  const mounted = useRef(false);
  const reviewBasis = useRef<string | null>(null);
  const refreshMembers = useRef<HTMLButtonElement>(null);
  const invitationPending = useRef(false);
  const inviteRequest = useRef<AbortController | null>(null);
  const word = (key: string) => t(`team.${key}`, locale);

  const clearPrivate = useCallback(() => {
    generation.current++;
    restoreInviteFocus.current = false;
    restoreTransferFocus.current = false;
    focusRefreshPending.current = false;
    invitationPending.current = false;
    inviteRequest.current?.abort();
    setInviteRecovery(null);
    setInviting(false);
    setInvitationOpen(false);
    setDetail(null);
    setOwnershipStep(null);
    setTransferUnconfirmed(false);
    setTransferDispatched(false);
    setDiscardOwnership(false);
    setAction(null);
    setMemberPending(false);
    setMemberRecovery(null);
    resetInvitation(emptyInvitation);
    setRecipientId('');
    setError(null);
    setNotice(null);
  }, [resetInvitation]);
  const scope = useCatalogueScope(clearPrivate);
  const validate = useCallback(
    (value: unknown): value is Team => validTeam(value) && value.profileId === profile.id,
    [profile.id]
  );
  const memberReadUnauthorized = useCallback(() => {
    if (memberRecovery?.mayRevokeSession) window.location.assign('/login');
    onSessionDenied();
  }, [memberRecovery, onSessionDenied]);
  const resource = useCatalogueResource(
    scope,
    `/api/profiles/${encodeURIComponent(profile.id)}/agents`,
    validate,
    { onUnauthorized: memberReadUnauthorized }
  );
  const team = resource.data
    ? {
        ...resource.data,
        profileName: resource.data.profileName || profile.title || word('legalEntity'),
      }
    : null;
  const denyTeam = useCallback(
    (status?: 401 | 403) => {
      if (status === 401) onSessionDenied();
      scope.deny();
    },
    [onSessionDenied, scope.deny]
  );
  const loading = resource.loading;
  const membershipReady = profileReady && !!team && !loading && !resource.error && !scope.denied;
  const ready = membershipReady && memberRecovery === null;
  const basis = team ? teamBasis(team) : null;
  const liveBasis = useRef(basis);
  liveBasis.current = basis;
  const staleReview = !!(action || ownershipStep) && reviewBasis.current !== basis;
  const ownershipLocked = !ready || staleReview || !transferAllowed || transferUnconfirmed;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      inviteRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!membershipReady || memberPending) return;
    if (memberRecovery) {
      if ((resource.readAttempt ?? -1) < memberRecovery.after) return;
      setMemberRecovery(null);
      setAction(null);
      setActivityRevision((value) => value + 1);
      if (!detail) refreshMembers.current?.focus();
    } else if (staleReview) {
      setAction(null);
      setOwnershipStep(null);
      setRecipientId('');
      setDiscardOwnership(false);
      if (routedTransfer) restoreTransferFocus.current = true;
      else refreshMembers.current?.focus();
    }
  }, [
    membershipReady,
    memberPending,
    memberRecovery,
    resource.readAttempt,
    staleReview,
    detail,
    routedTransfer,
  ]);
  const load = async () => {
    focusRefreshPending.current = true;
    resource.retry();
  };
  function reloadMembers() {
    if (memberPending) return;
    if (scope.denied) {
      scope.recover();
      return;
    }
    const readAttempt = resource.retry();
    setInviteRecovery((pending) => (pending ? { ...pending, readAttempt } : null));
  }
  useEffect(() => {
    if (!ready || !inviteRecovery || resource.readAttempt !== inviteRecovery.readAttempt) return;
    const matched = resource.data?.agents.find(
      (entry) =>
        entry.type === 'invitation' &&
        entry.username === inviteRecovery.username &&
        entry.role === inviteRecovery.role &&
        (entry.message ?? null) === inviteRecovery.message
    );
    setInviteRecovery(null);
    if (matched) {
      resetInvitation(emptyInvitation);
      if (routedInvite && workspace) {
        toast.success(t('team.invitePendingFound', locale));
        workspace.navigate('invitations', matched.id, false, true);
        return;
      }
      restoreInviteFocus.current = invitationOpen;
      setInvitationOpen(false);
      setError(null);
      setNotice(t('team.invitePendingFound', locale));
    } else {
      setError(t('team.inviteNotConfirmed', locale));
    }
  }, [
    ready,
    inviteRecovery,
    resource.readAttempt,
    resource.data,
    invitationOpen,
    resetInvitation,
    locale,
    routedInvite,
    workspace,
  ]);
  useEffect(() => {
    if (loading) focusRefreshPending.current = false;
    if (
      !ownershipStep &&
      !loading &&
      !transferLoading &&
      !focusRefreshPending.current &&
      restoreTransferFocus.current
    ) {
      restoreTransferFocus.current = false;
      (
        transferNotice.current ??
        (ready && transferAllowed ? transferTrigger.current : null) ??
        refreshMembers.current ??
        teamHeading.current
      )?.focus();
    }
  }, [ownershipStep, loading, ready, transferAllowed, transferLoading]);
  useEffect(() => {
    if (!invitationOpen && !loading && !focusRefreshPending.current && restoreInviteFocus.current) {
      restoreInviteFocus.current = false;
      (
        (ready ? inviteTrigger.current : null) ??
        refreshMembers.current ??
        teamHeading.current
      )?.focus();
    }
  }, [invitationOpen, loading, ready]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    if (!ready || !team || invitationPending.current || inviteRecovery) return;
    if (messageError && messageDisclosure.current) messageDisclosure.current.open = true;
    const version = generation.current,
      epoch = scope.version;
    const current = () =>
      mounted.current && generation.current === version && scope.live.current === epoch;
    invitationPending.current = true;
    try {
      await invitation.form.handleSubmit(async (values) => {
        if (!current()) return;
        const normalized = invitationDestination(values.username);
        const { role } = values;
        if (!normalized || !role) return;
        const message = values.message.trim() || null;
        const controller = new AbortController();
        inviteRequest.current = controller;
        const recover = () => {
          setError(confirmationText('unconfirmed', locale));
          setInviteRecovery({
            username: normalized,
            role,
            message,
            readAttempt: resource.retry(),
          });
        };
        setInviting(true);
        setError(null);
        setNotice(null);
        const packet = await readWithDeadline(controller.signal, async (signal) => {
          const response = await fetch(
            `/api/profiles/${encodeURIComponent(team.profileId)}/invitations`,
            {
              method: 'POST',
              credentials: 'include',
              signal,
              headers: withCsrf({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({
                username: values.username.includes('@') ? values.username : normalized,
                role,
                ...(message ? { message } : {}),
              }),
            }
          );
          const body: unknown =
            response.ok || response.status === 400 ? await response.json().catch(() => null) : null;
          return { response, body };
        }).catch(() => null);
        if (!current()) return;
        if (!packet || packet.response.status >= 500) {
          recover();
          return;
        }
        const { response, body } = packet;
        if (response.status === 401 || response.status === 403) {
          denyTeam(response.status);
          return;
        }
        if (!response.ok) {
          if (response.status === 400) {
            const failure = body;
            if (
              failure &&
              typeof failure === 'object' &&
              'error' in failure &&
              failure.error &&
              typeof failure.error === 'object' &&
              'code' in failure.error &&
              failure.error.code === ErrorCodes.VALIDATION_INPUT_INVALID.code &&
              'fields' in failure.error &&
              Array.isArray(failure.error.fields) &&
              invitationFieldErrors(failure.error.fields)
            )
              return;
          }
          setError(
            word(
              response.status === 409
                ? 'conflict'
                : response.status === 429
                  ? 'rateLimit'
                  : response.status === 400
                    ? 'invalidInvitation'
                    : 'error'
            )
          );
          return;
        }
        const result = body;
        if (
          response.status !== 201 ||
          !result ||
          typeof result !== 'object' ||
          !('id' in result) ||
          typeof result.id !== 'string' ||
          !/^[a-zA-Z0-9_-]{1,100}$/.test(result.id)
        ) {
          recover();
          return;
        }
        resetInvitation(emptyInvitation);
        if (routedInvite && workspace) {
          invitationPending.current = false;
          toast.success(word('invited'));
          workspace.navigate('invitations', result.id, false, true);
          return;
        }
        restoreInviteFocus.current = true;
        setInvitationOpen(false);
        await load();
        setNotice(word('invited'));
      })(event);
    } catch {
      if (current()) setError(word('error'));
    } finally {
      if (current()) {
        inviteRequest.current = null;
        invitationPending.current = false;
        setInviting(false);
      }
    }
  }

  const members = new Map<string, { entry: Entry; roles: string[] }>();
  for (const entry of team?.agents ?? []) {
    if (entry.type !== 'agent' || !entry.userId) continue;
    const member = members.get(entry.userId) ?? { entry, roles: [] };
    member.roles.push(entry.role);
    members.set(entry.userId, member);
  }
  const invitations = team?.agents.filter((entry) => entry.type === 'invitation') ?? [];
  const eligibleOwners = Array.from(members).filter(
    ([, member]) =>
      !member.roles.includes('Owner') &&
      member.roles.some((role) => ROLES.some((eligible) => eligible === role))
  );
  const selectedOwner = eligibleOwners.find(([id]) => id === recipientId)?.[1].entry;
  const selectedOwnerContact =
    selectedOwner?.name?.trim() && selectedOwner.username
      ? maskDestination(selectedOwner.username)
      : null;
  const detailedMember = detail?.type === 'agent' ? members.get(detail.id) : undefined;
  const detailedEntry =
    detailedMember?.entry ??
    (detail?.type === 'invitation'
      ? invitations.find((entry) => entry.id === detail.id)
      : undefined);
  const refreshInEditor = !!(workspace?.edit && detailedEntry);
  const memberRefresh = (
    <ListRefreshButton
      label={word('refreshMembers')}
      ref={refreshMembers}
      disabled={memberPending}
      onClick={reloadMembers}
    />
  );
  const closeDetail = () => {
    if (routedId && workspace) {
      workspace.navigate(
        section === 'invitations' ? 'invitations' : 'members',
        workspace.edit ? routedId : undefined
      );
      return;
    }
    setDetail(null);
    (detailTrigger.current?.isConnected ? detailTrigger.current : refreshMembers.current)?.focus();
  };
  useEffect(() => {
    if (ready && localDetail && !detailedEntry) {
      setDetail(null);
      refreshMembers.current?.focus();
    }
  }, [ready, localDetail, detailedEntry]);
  const base = `/api/profiles/${encodeURIComponent(team?.profileId ?? '')}`;
  const openAction = (next: MemberAction) => {
    if (!ready) return;
    reviewBasis.current = basis;
    setNotice(null);
    setAction(next);
  };
  const finished = async (result: unknown) => {
    if (!mounted.current) return;
    if (reviewBasis.current !== liveBasis.current) throw new Error('Membership changed');
    const receipt = result && typeof result === 'object' ? result : null;
    const sessionRevoked =
      receipt && 'sessionRevoked' in receipt && receipt.sessionRevoked === true;
    if (action?.method === 'PUT' && action.path.endsWith('/roles')) {
      const expected = (action.body as { roles: Role[] }).roles;
      const actual =
        result && typeof result === 'object' && 'roles' in result ? result.roles : null;
      if (
        !Array.isArray(actual) ||
        actual.length !== expected.length ||
        new Set(actual).size !== actual.length ||
        !actual.every((role) => expected.includes(role))
      )
        throw new Error();
    }
    if (action?.method === 'DELETE') {
      const accepted = action.path.includes('/invitations/')
        ? receipt &&
          'id' in receipt &&
          'status' in receipt &&
          action.path.endsWith(`/invitations/${encodeURIComponent(String(receipt.id))}`) &&
          receipt.status === 'Withdrawn'
        : receipt && 'removed' in receipt && receipt.removed === true;
      if (!accepted) throw new Error();
      setDetail(null);
    }
    if (action?.path === `${base}/transfer-ownership`) {
      if (!z.object({ id: z.uuid() }).safeParse(result).success) throw new Error();
      refreshTransfers();
    }
    if (sessionRevoked && actor && action?.memberUserId === actor) {
      window.location.assign('/login');
      return;
    }
    action?.onConfirmed?.();
    if (routedId && workspace) {
      if (action?.method === 'DELETE') {
        toast.success(action.successMessage ?? word('saved'));
        workspace.navigate(
          section === 'invitations' ? 'invitations' : 'members',
          undefined,
          false,
          true
        );
        return;
      }
      if (workspace.edit && action?.method === 'PUT') {
        toast.success(action.successMessage ?? word('saved'));
        workspace.navigate('members', routedId, false, true);
        return;
      }
    }
    setActivityRevision((value) => value + 1);
    await load();
    setNotice(action?.successMessage ?? word('saved'));
  };
  const saveMember = (
    userId: string,
    roles: Role[],
    onConfirmed: () => void,
    onValidationError: (fields: unknown[]) => boolean
  ) => {
    const member = members.get(userId);
    if (!member) return;
    openAction({
      risk: 'destructive',
      title: word('saveRoles'),
      description: word('rolesTargetWarning'),
      path: `${base}/agents/${encodeURIComponent(userId)}/roles`,
      method: 'PUT',
      memberUserId: userId,
      roleReview: {
        member: member.entry,
        added: roles.filter((role) => !member.roles.includes(role)),
        removed: member.roles.filter((role) => !roles.some((selected) => selected === role)),
        retained: roles.filter((role) => member.roles.includes(role)),
      },
      body: { roles },
      onConfirmed,
      onValidationError,
    });
  };
  const removeMember = (userId: string, entry: Entry) =>
    openAction({
      title: word('remove'),
      description: word('removeTargetWarning').replace(
        '{name}',
        teamMemberLabel(entry, word('unnamed'))
      ),
      path: `${base}/agents/${encodeURIComponent(userId)}`,
      method: 'DELETE',
      memberUserId: userId,
    });
  const withdraw = (entry: Entry) =>
    openAction({
      title: word('withdraw'),
      description: word('withdrawTargetWarning').replace(
        '{name}',
        teamMemberLabel(entry, word('unnamed'))
      ),
      path: `${base}/invitations/${encodeURIComponent(entry.id)}`,
      method: 'DELETE',
    });
  const canStartOwnership =
    ready &&
    !!team?.canTransferOwnership &&
    transferAllowed &&
    eligibleOwners.length > 0 &&
    !action &&
    !ownershipStep &&
    (!routedTransfer || !notice);
  const startOwnership = () => {
    if (!canStartOwnership) return;
    reviewBasis.current = basis;
    setNotice(null);
    setRecipientId('');
    setOwnershipStep('verify');
  };
  const closeOwnership = () => {
    restoreTransferFocus.current = true;
    setOwnershipStep(null);
    setRecipientId('');
    setDiscardOwnership(false);
    setTransferUnconfirmed(false);
    setTransferDispatched(false);
    setMemberPending(false);
    setAction(null);
  };
  const editOwnershipRecipient = () => {
    setAction(null);
    setOwnershipStep('select');
  };

  const invitePreviewFields: Record<string, string | null> = {
    '{username}': inviteDestination,
    '{role}': word(role),
    '{entity}': team?.profileName ?? word('legalEntity'),
  };
  const inviteRoleBinding = invitation.bind('role');
  const InviteActions = routedInvite ? StickyRecordEditorActions : RecordEditorActions;
  const inviteForm = invitationOpen ? (
    <form
      noValidate
      onSubmit={invite}
      onFocus={routedInvite ? keepRecordFieldVisible : undefined}
      aria-label={word('invite')}
      className={routedInvite ? recordEditorFormSurface : 'min-w-0'}
    >
      {routedInvite && (
        <p className="px-4 pt-4 text-sm text-muted-foreground sm:px-6">{word('consent')}</p>
      )}
      <div className={cn('space-y-3', routedInvite && 'px-4 py-4 sm:px-6')}>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="min-w-0 max-w-md space-y-1">
          <Label htmlFor="team-username">{word('username')}</Label>
          <Input
            {...invitation.bind('username')}
            autoFocus
            id="team-username"
            dir="ltr"
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-required="true"
            aria-describedby={
              invitation.errors.username
                ? `team-username-help ${invitation.errorId('username')}`
                : 'team-username-help'
            }
            maxLength={254}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            disabled={inviting || !!inviteRecovery}
          />
          <p id="team-username-help" className="text-sm text-muted-foreground">
            {word('inviteDestination')} <bdi dir="ltr">09… / +98…</bdi>
          </p>
          {invitation.errors.username && (
            <p
              id={invitation.errorId('username')}
              role="alert"
              className="text-sm text-destructive"
            >
              {invitation.errors.username.message}
            </p>
          )}
        </div>
        <fieldset
          disabled={inviting || !!inviteRecovery}
          className="min-w-0"
          aria-describedby={inviteRoleBinding['aria-describedby']}
        >
          <legend className="mb-1.5 text-sm font-medium">{word('role')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {ROLES.map((item) => (
              <label
                key={item}
                className="flex min-w-0 cursor-pointer items-start gap-3 rounded-lg border bg-background px-3 py-2 has-checked:border-primary/40 has-checked:bg-primary/5 has-disabled:cursor-default"
              >
                <input
                  {...inviteRoleBinding}
                  type="radio"
                  required
                  value={item}
                  checked={role === item}
                  onChange={() => setRole(item)}
                  aria-labelledby={`invite-role-${item}`}
                  aria-describedby={[
                    `invite-role-${item}-effect`,
                    inviteRoleBinding['aria-describedby'],
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <span className="grid min-w-0 gap-0.5 text-sm">
                  <span id={`invite-role-${item}`} className="font-medium">
                    {word(item)}
                  </span>
                  <span id={`invite-role-${item}-effect`} className="text-muted-foreground">
                    {word(`roleEffect.${item}`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {invitation.errors.role && (
            <p
              id={invitation.errorId('role')}
              role="alert"
              className="mt-1 text-sm text-destructive"
            >
              {invitation.errors.role.message}
            </p>
          )}
        </fieldset>
        {inviteDestination && role && (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-sm [overflow-wrap:anywhere]">
            {word('invitePreview')
              .split(/(\{\w+\})/)
              .map((part) => {
                const value = invitePreviewFields[part];
                return value ? <bdi key={part}>{value}</bdi> : part;
              })}
          </p>
        )}
        <details ref={messageDisclosure} className="group min-w-0 rounded-lg border">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
            {word('message')}
            {message.trim() && (
              <span className="ms-auto text-xs text-muted-foreground">{word('messageAdded')}</span>
            )}
          </summary>
          <div className="space-y-1.5 border-t px-3 py-3">
            <Label htmlFor="invite-message" className="sr-only">
              {word('message')}
            </Label>
            <Textarea
              {...invitation.bind('message')}
              id="invite-message"
              rows={2}
              dir="auto"
              className="min-h-14 max-h-56 resize-y"
              value={message}
              aria-invalid={Boolean(messageError) || undefined}
              aria-describedby={[
                'invite-message-hint',
                messageError ? invitation.errorId('message') : null,
              ]
                .filter(Boolean)
                .join(' ')}
              disabled={inviting || !!inviteRecovery}
              onChange={(event) => setMessage(event.target.value)}
            />
            <RecordNoteHelp
              id="invite-message-hint"
              locale={locale}
              length={message.length}
              maxLength={invitationMessageLimit}
            >
              {word('messageHint')} {word('messageExample')}
            </RecordNoteHelp>
            {messageError && (
              <p
                id={invitation.errorId('message')}
                role="alert"
                className="text-sm text-destructive"
              >
                {messageError}
              </p>
            )}
          </div>
        </details>
      </div>
      <InviteActions
        secondary={
          <ListRefreshButton
            ref={routedInvite ? refreshMembers : undefined}
            label={word('refreshMembers')}
            disabled={loading || inviting}
            onClick={reloadMembers}
          />
        }
      >
        <Button
          type="button"
          variant="ghost"
          disabled={inviting || invitation.form.formState.isSubmitting}
          onClick={() => {
            if (invitationPending.current) return;
            if (routedInvite && workspace) workspace.navigate('invitations');
            else {
              if (!inviteRecovery) resetInvitation(emptyInvitation);
              restoreInviteFocus.current = true;
              setInvitationOpen(false);
            }
          }}
        >
          {word('cancel')}
        </Button>
        <Button
          type="submit"
          // Keep blur validation from moving the sticky action before the click finishes.
          onMouseDown={routedInvite ? (event) => event.preventDefault() : undefined}
          aria-busy={inviting || invitation.form.formState.isSubmitting || undefined}
          disabled={
            !ready || inviting || !!inviteRecovery || invitation.form.formState.isSubmitting
          }
        >
          {inviting && (
            <Loader2
              aria-hidden="true"
              className="size-4 animate-spin motion-reduce:animate-none"
            />
          )}
          {word(inviting ? 'working' : 'sendInvite')}
        </Button>
      </InviteActions>
    </form>
  ) : null;

  const OwnershipActions = routedTransfer ? StickyRecordEditorActions : DialogFooter;
  const ownershipSelection =
    ownershipStep === 'select' ? (
      <form
        className={routedTransfer ? recordEditorFormSurface : 'space-y-4'}
        aria-labelledby={routedTransfer ? 'ownership-selection-title' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (ownershipLocked || !team?.canTransferOwnership || !selectedOwner) return;
          setOwnershipStep('confirm');
          openAction({
            risk: 'destructive',
            title: word('reviewTransfer'),
            description: word('transferWarning'),
            path: `${base}/transfer-ownership`,
            method: 'POST',
            successStatus: 201,
            transferReview: {
              organization: team.profileName,
              recipient: selectedOwner,
            },
            body: { newOwnerUserId: recipientId },
            successMessage: word('transferSent').replace('{name}', () =>
              teamMemberName(selectedOwner, word('unnamed'))
            ),
          });
        }}
      >
        {routedTransfer ? (
          <header className="space-y-1 px-4 pt-4 sm:px-6">
            <h2 id="ownership-selection-title" className="text-lg font-semibold">
              {word('selectOwner')}
            </h2>
            <p id="ownership-selection-help" className="text-sm text-muted-foreground">
              {word('selectOwnerHint')}
            </p>
          </header>
        ) : (
          <DialogHeader>
            <DialogTitle>{word('selectOwner')}</DialogTitle>
            <DialogDescription>{word('selectOwnerHint')}</DialogDescription>
          </DialogHeader>
        )}
        <div className={cn('min-w-0 space-y-3', routedTransfer && 'px-4 py-4 sm:px-6')}>
          <div className="space-y-2">
            <Label htmlFor="ownership-recipient">{word('newOwner')}</Label>
            <CatalogueChoicePicker
              id="ownership-recipient"
              locale={locale}
              options={eligibleOwners.map(([id, { entry }]) => {
                const contact =
                  entry.name?.trim() && entry.username
                    ? maskDestination(entry.username)
                    : undefined;
                return {
                  id,
                  title: teamMemberName(entry, word('unnamed')),
                  ...(contact ? { detail: contact, searchText: contact } : {}),
                };
              })}
              selected={recipientId}
              disabled={ownershipLocked}
              field={{ ref: focusRecipient }}
              {...(routedTransfer && {
                clearLabel: word('clearTransferRecipient'),
                'aria-describedby': selectedOwnerContact
                  ? 'ownership-selection-help ownership-recipient-contact'
                  : 'ownership-selection-help',
              })}
              labels={{
                search: word('searchOwners'),
                noMatches: word('noMatchingOwners'),
                empty: word('noEligibleOwners'),
                unavailable: word('ownerUnavailable'),
              }}
              onChange={setRecipientId}
            />
          </div>
          {routedTransfer && selectedOwnerContact && (
            <p id="ownership-recipient-contact" className="text-sm text-muted-foreground">
              <bdi className="wrap-anywhere" dir="ltr">
                {selectedOwnerContact}
              </bdi>
            </p>
          )}
          {!routedTransfer && selectedOwner && (
            <div className="rounded-lg border bg-muted/35 px-3 py-2.5">
              <TeamIdentity entry={selectedOwner} />
            </div>
          )}
        </div>
        <OwnershipActions>
          <Button
            type="button"
            variant={routedTransfer ? 'ghost' : 'outline'}
            onClick={() => {
              if (routedTransfer && recipientId) setDiscardOwnership(true);
              else closeOwnership();
            }}
          >
            {word('cancel')}
          </Button>
          <Button type="submit" disabled={ownershipLocked || !selectedOwner}>
            {word('reviewTransfer')}
          </Button>
        </OwnershipActions>
      </form>
    ) : null;

  return (
    <section className="min-w-0 space-y-4">
      {routedTransfer && (
        <RecordDraftGuard
          locale={locale}
          dirty={() =>
            !!recipientId &&
            (ownershipStep === 'select' || (ownershipStep === 'confirm' && !transferDispatched))
          }
          saving={() => memberPending || discardOwnership}
          onLeaveAttempt={editOwnershipRecipient}
        />
      )}
      {discardOwnership && ownershipStep === 'select' && (
        <RecordDraftPrompt
          locale={locale}
          onKeep={() => setDiscardOwnership(false)}
          onDiscard={closeOwnership}
        />
      )}
      {routedInvite && team && !scope.denied && (
        <RecordDraftGuard
          locale={locale}
          dirty={() => {
            const values = invitation.form.getValues();
            return !!(values.username || values.role || values.message);
          }}
          saving={() => invitationPending.current}
          warnOnUnloadWhileSaving={false}
        />
      )}
      <h2 ref={teamHeading} tabIndex={-1} className="sr-only">
        {word('members')}
      </h2>
      {notice && (
        <p
          role="status"
          ref={routedTransfer ? transferNotice : undefined}
          tabIndex={routedTransfer ? -1 : undefined}
          className="text-success"
        >
          {notice}
        </p>
      )}
      {error && !invitationOpen && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {memberRecovery && !action && !detailedEntry && (
        <p role="alert" className="text-destructive">
          {confirmationText('unconfirmed', locale)}
        </p>
      )}
      <ListPage>
        {((!routedInvite && !routedTransfer && !refreshInEditor) || !team) && (
          <ListPage.Toolbar>
            {memberRefresh}
            {team && workspace && (showMembers || showInvitations) && (
              <Link
                to="/settings/team/$section"
                params={{ section: 'invite' }}
                className={buttonVariants({ className: 'min-h-11' })}
                disabled={!ready || !!action || !!ownershipStep}
              >
                {word('invite')}
              </Link>
            )}

            {showMembers &&
              team?.canTransferOwnership &&
              !Array.from(members.values()).some((member) => member.roles.includes('Owner')) && (
                <OwnershipTransferTrigger
                  routed={!!workspace}
                  disabled={!canStartOwnership}
                  onStart={startOwnership}
                  triggerRef={transferTrigger}
                >
                  {word('transfer')}
                </OwnershipTransferTrigger>
              )}
          </ListPage.Toolbar>
        )}
        <ListPage.Content
          loading={loading}
          error={resource.error || scope.denied}
          retainContent={!!team}
          empty={false}
          emptyView={null}
          loadingView={
            routedId && !workspace?.edit ? (
              <RecordDetailSkeleton label={word('loading')} />
            ) : routedInvite || workspace?.edit ? (
              <LoadingStatus>{word('loading')}</LoadingStatus>
            ) : (
              <RecordListSkeleton
                label={word('loading')}
                view={compact || section === 'roles' ? 'card' : 'table'}
                headings={[
                  word('agent'),
                  word('roles'),
                  word('status'),
                  word('activity'),
                  word('actions'),
                ]}
              />
            )
          }
          errorView={<p role="alert">{word(scope.denied ? 'forbidden' : 'loadError')}</p>}
        >
          {team && (
            <>
              {!workspace && (
                <Button
                  ref={inviteTrigger}
                  disabled={!ready || !!action || !!ownershipStep}
                  onClick={() => {
                    if (!inviteRecovery) setError(null);
                    setInvitationOpen(true);
                  }}
                >
                  {word('invite')}
                </Button>
              )}
              {section === 'roles' && (
                <section className="space-y-4">
                  <h2 className="text-lg font-semibold">{word('roles')}</h2>
                  <p className="text-sm text-muted-foreground">{word('rolesCombine')}</p>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {(['Owner', ...ROLES] as const).map((role) => (
                      <li key={role} className="space-y-2 rounded-lg border bg-card p-4">
                        <h3 className="font-semibold">{word(role === 'Owner' ? 'owner' : role)}</h3>
                        <p className="text-sm text-muted-foreground">
                          {word(`roleEffect.${role}`)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {routedId && ready && !detailedEntry && <p role="alert">{word('recordMissing')}</p>}
              {(showMembers || showInvitations) && (
                <div className="space-y-3">
                  <h2 id="members-title" className="text-lg font-semibold">
                    {word(rosterLabel)}
                  </h2>
                  {showMembers && (
                    <p className="text-sm text-muted-foreground">{word('lastActiveHint')}</p>
                  )}
                  <div
                    role="region"
                    aria-label={word(rosterLabel)}
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard scrolling for the overflowing table.
                    tabIndex={0}
                    className="min-w-0 md:overflow-x-auto md:rounded-lg md:border md:bg-card md:text-card-foreground"
                  >
                    <table
                      role={compact ? 'presentation' : undefined}
                      className="block w-full text-start text-sm md:table"
                    >
                      <caption className="sr-only">{word(rosterLabel)}</caption>
                      <thead className="hidden md:table-header-group">
                        <tr className="border-b">
                          {[
                            word('agent'),
                            word('roles'),
                            word('status'),
                            word('activity'),
                            word('actions'),
                          ].map((label) => (
                            <th
                              key={label}
                              scope="col"
                              data-table-actions={label === word('actions') ? '' : undefined}
                              className="p-3 text-start font-medium"
                            >
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody
                        role={compact ? 'list' : undefined}
                        aria-label={compact ? word(rosterLabel) : undefined}
                        className="block space-y-3 md:table-row-group md:space-y-0"
                      >
                        {(!showMembers || members.size === 0) &&
                          (!showInvitations || invitations.length === 0) && (
                            <tr
                              role={compact ? 'listitem' : undefined}
                              className="block md:table-row"
                            >
                              <TeamRecordCell compact={compact} colSpan={5}>
                                {word('empty')}
                              </TeamRecordCell>
                            </tr>
                          )}
                        {showMembers &&
                          Array.from(members, ([userId, member]) => (
                            <Member
                              formatJoinedAt={(value) =>
                                time.format(value, { dateStyle: 'medium' })
                              }
                              key={userId}
                              compact={compact}
                              entry={member.entry}
                              onTransfer={
                                team.canTransferOwnership && member.roles.includes('Owner')
                                  ? startOwnership
                                  : undefined
                              }
                              transferRef={transferTrigger}
                              canTransfer={transferAllowed && !!eligibleOwners.length}
                              canCommand={ready}
                              locked={!!action || !!ownershipStep}
                              roles={member.roles}
                              recordId={workspace ? userId : undefined}
                              onDetails={(button) => {
                                detailTrigger.current = button;
                                setDetail({ type: 'agent', id: userId });
                              }}
                              onSave={(roles, onConfirmed, onValidationError) =>
                                saveMember(userId, roles, onConfirmed, onValidationError)
                              }
                              onRemove={() => removeMember(userId, member.entry)}
                            />
                          ))}
                        {showInvitations &&
                          invitations.map((entry) => (
                            <tr
                              key={entry.id}
                              role={compact ? 'listitem' : undefined}
                              className={teamRecordClass}
                            >
                              <TeamRecordCell compact={compact}>
                                <TeamIdentity entry={entry} />
                              </TeamRecordCell>
                              <TeamRecordCell compact={compact} label={word('roles')}>
                                <Badge variant="secondary">{word(entry.role)}</Badge>
                              </TeamRecordCell>
                              <TeamRecordCell compact={compact} label={word('status')}>
                                <StatusBadge state="pending" label={word('pending')} />
                              </TeamRecordCell>
                              <TeamRecordCell compact={compact} label={word('activity')}>
                                <span className="block text-xs text-muted-foreground">
                                  {word('invitedOn')}
                                </span>
                                <time dateTime={entry.createdAt}>
                                  {time.format(entry.createdAt, { dateStyle: 'medium' })}
                                </time>
                              </TeamRecordCell>
                              <TeamRecordCell
                                compact={compact}
                                data-table-actions={compact ? undefined : ''}
                                className="flex flex-wrap gap-2 md:table-cell"
                              >
                                {workspace ? (
                                  <Link
                                    {...teamRecordLink('invitations', entry.id)}
                                    className={buttonVariants({
                                      variant: 'outline',
                                      className: 'min-h-11',
                                    })}
                                    disabled={!ready || !!action || !!ownershipStep}
                                    data-table-action-tooltip={word('details')}
                                  >
                                    <TableActionIcon icon={TableEyeIcon}>
                                      {word('details')}
                                    </TableActionIcon>
                                  </Link>
                                ) : (
                                  <Button
                                    variant="outline"
                                    disabled={!ready || !!action || !!ownershipStep}
                                    onClick={(event) => {
                                      detailTrigger.current = event.currentTarget;
                                      setDetail({ type: 'invitation', id: entry.id });
                                    }}
                                    data-table-action-tooltip={word('details')}
                                  >
                                    <TableActionIcon icon={TableEyeIcon}>
                                      {word('details')}
                                    </TableActionIcon>
                                  </Button>
                                )}
                                <Button
                                  variant="outline"
                                  disabled={!ready || !!action || !!ownershipStep}
                                  onClick={() => withdraw(entry)}
                                  data-table-action-tooltip={word('withdraw')}
                                >
                                  <TableActionIcon icon={TableUndo2Icon}>
                                    {word('withdraw')}
                                  </TableActionIcon>
                                </Button>
                              </TeamRecordCell>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </ListPage.Content>
      </ListPage>
      {detail && detailedEntry && (
        <AgentDetailDialog
          key={`${detail.type}:${detail.id}`}
          entry={detailedEntry}
          roles={detailedMember?.roles ?? [detailedEntry.role]}
          profileId={profile.id}
          scope={scope}
          onUnauthorized={memberReadUnauthorized}
          visible={!action && !ownershipStep}
          canCommand={ready}
          onClose={closeDetail}
          onSave={(roles, onConfirmed, onValidationError) =>
            saveMember(detail.id, roles, onConfirmed, onValidationError)
          }
          onRemove={() => removeMember(detail.id, detailedEntry)}
          onWithdraw={() => withdraw(detailedEntry)}
          revision={activityRevision}
          refreshMembers={reloadMembers}
          editorRefresh={refreshInEditor ? memberRefresh : undefined}
          recoveryNotice={memberRecovery ? confirmationText('unconfirmed', locale) : undefined}
          refreshError={memberRecovery !== null && resource.error}
          page={routedId ? (workspace?.edit ? 'edit' : 'detail') : undefined}
        />
      )}
      {routedInvite && team && !scope.denied && inviteForm}
      {localInvite && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !invitationPending.current) {
              restoreInviteFocus.current = true;
              setInvitationOpen(false);
            }
          }}
        >
          <DialogContent
            dir={locale === 'fa' ? 'rtl' : 'ltr'}
            showCloseButton={!inviting && !invitation.form.formState.isSubmitting}
            className="max-h-[90dvh] overflow-y-auto"
            finalFocus={false}
          >
            <DialogHeader>
              <DialogTitle>{word('invite')}</DialogTitle>
              <DialogDescription>{word('consent')}</DialogDescription>
            </DialogHeader>
            {inviteForm}
          </DialogContent>
        </Dialog>
      )}
      {action && !ownershipStep && (
        <TeamActionDialog
          key={`${action.method}:${action.path}`}
          action={action}
          onClose={() => {
            setMemberPending(false);
            setAction(null);
          }}
          onSuccess={finished}
          {...(action.onValidationError ? { onValidationError: action.onValidationError } : {})}
          onDenied={denyTeam}
          onPendingChange={setMemberPending}
          onUnconfirmed={() =>
            setMemberRecovery({
              after: resource.nextReadAttempt(),
              mayRevokeSession: actor !== null && action.memberUserId === actor,
            })
          }
          confirmationDisabled={!ready || staleReview}
          summary={
            <div className="space-y-2">
              {action.roleReview ? (
                <div
                  data-testid="member-role-review"
                  className="space-y-3 rounded-lg border bg-muted/25 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <TeamIdentity entry={action.roleReview.member} />
                    <ListRefreshButton
                      label={word('refreshMembers')}
                      refreshing={loading}
                      disabled={memberPending}
                      onClick={reloadMembers}
                    />
                  </div>
                  <dl className="divide-y border-t">
                    {(
                      [
                        ['rolesAdded', action.roleReview.added, 'success'],
                        ['rolesRemoved', action.roleReview.removed, 'destructive'],
                        ['rolesRetained', action.roleReview.retained, 'secondary'],
                      ] as const
                    )
                      .filter(([, roles]) => roles.length)
                      .map(([label, roles, variant]) => (
                        <div
                          key={label}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0"
                        >
                          <dt className="text-sm">{word(label)}</dt>
                          <dd className="flex flex-wrap gap-1">
                            {roles.map((role) => (
                              <Badge key={role} variant={variant}>
                                {word(role)}
                              </Badge>
                            ))}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </div>
              ) : (
                <Button
                  variant="outline"
                  disabled={loading || memberPending}
                  onClick={reloadMembers}
                >
                  {word('refreshMembers')}
                </Button>
              )}
              {memberRecovery && resource.error && <p role="alert">{word('loadError')}</p>}
            </div>
          }
          finalFocus={
            detail
              ? false
              : action.path === `${base}/transfer-ownership`
                ? transferTrigger
                : refreshMembers
          }
        />
      )}
      {routedTransfer && ownershipSelection}
      {routedTransfer && team && !notice && (!ownershipStep || ownershipStep === 'verify') && (
        <div className={cn(recordEditorFormSurface, 'space-y-3 p-4 sm:p-6')}>
          <p className="text-sm text-muted-foreground">{word('transferVerify')}</p>
          {transferLoading || loading || !profileReady ? (
            <LoadingStatus>{word('loading')}</LoadingStatus>
          ) : (
            !canStartOwnership &&
            !ownershipStep && (
              <p className="text-sm text-muted-foreground">
                {word(
                  !team.canTransferOwnership
                    ? 'forbidden'
                    : !transferAllowed
                      ? 'transferUnavailable'
                      : !eligibleOwners.length
                        ? 'noEligibleOwners'
                        : 'loadError'
                )}
              </p>
            )
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button ref={transferTrigger} disabled={!canStartOwnership} onClick={startOwnership}>
              {word('beginTransferVerification')}
            </Button>
            {(!transferAllowed || !ready) && (
              <ListRefreshButton
                label={word('refreshTransfers')}
                disabled={memberPending || transferLoading || loading}
                onClick={() => {
                  reloadMembers();
                  refreshTransfers();
                }}
              />
            )}
          </div>
        </div>
      )}
      {ownershipStep && (!routedTransfer || ownershipStep !== 'select') && (
        <TeamActionDialog
          focusConfirmation
          onDenied={denyTeam}
          confirmationDisabled={ownershipLocked}
          onPendingChange={setMemberPending}
          onCommandDispatch={(dispatched) => {
            if (dispatched) setTransferDispatched(true);
          }}
          onUnconfirmed={() => {
            if (ownershipStep !== 'confirm') return;
            setTransferUnconfirmed(true);
            refreshTransfers();
          }}
          summary={
            action?.transferReview ? (
              <div
                data-testid="ownership-transfer-review"
                className="space-y-3 rounded-lg border bg-muted/25 p-3 text-sm"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <dl className="min-w-0">
                    <dt className="text-xs text-muted-foreground">
                      {word('transferOrganization')}
                    </dt>
                    <dd className="font-medium wrap-anywhere">
                      <bdi>{action.transferReview.organization}</bdi>
                    </dd>
                  </dl>
                  <ListRefreshButton
                    label={word('refreshMembers')}
                    refreshing={loading}
                    disabled={memberPending}
                    onClick={reloadMembers}
                  />
                </div>
                <dl className="space-y-1.5 border-t pt-3">
                  <dt className="text-xs text-muted-foreground">{word('transferRecipient')}</dt>
                  <dd className="flex flex-wrap items-center justify-between gap-2">
                    <TeamIdentity entry={action.transferReview.recipient} />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11 text-primary"
                      disabled={ownershipLocked || memberPending || transferDispatched}
                      onClick={editOwnershipRecipient}
                    >
                      {word('changeTransferRecipient')}
                    </Button>
                  </dd>
                </dl>
              </div>
            ) : (
              <Button variant="outline" disabled={loading || memberPending} onClick={reloadMembers}>
                {word('refreshMembers')}
              </Button>
            )
          }
          {...(ownershipStep === 'confirm' && action
            ? { action }
            : {
                verification: { title: word('transfer'), description: word('transferVerify') },
                selection: routedTransfer ? undefined : ownershipSelection,
              })}
          onSuccess={
            ownershipStep === 'confirm'
              ? finished
              : async () => {
                  if (routedTransfer) setMemberPending(false);
                  setOwnershipStep('select');
                }
          }
          onClose={closeOwnership}
          finalFocus={false}
        />
      )}
    </section>
  );
}
const teamRecordClass =
  'block min-w-0 rounded-lg border bg-card text-card-foreground [overflow-wrap:anywhere] md:table-row md:rounded-none md:border-x-0 md:border-b-0 md:align-top';

function TeamRecordCell({
  compact,
  label,
  className,
  children,
  ...props
}: ComponentProps<'td'> & { compact: boolean; label?: string }) {
  return (
    <td
      role={compact ? 'presentation' : undefined}
      className={cn('block min-w-0 p-3 md:table-cell', className)}
      {...props}
    >
      {label && <p className="font-medium text-muted-foreground md:hidden">{label}</p>}
      {children}
    </td>
  );
}

function OwnershipTransferTrigger({
  routed,
  disabled,
  onStart,
  triggerRef,
  tooltip,
  children,
}: {
  routed: boolean;
  disabled: boolean;
  onStart: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  tooltip?: string;
  children: React.ReactNode;
}) {
  return routed ? (
    <Link
      to="/settings/team/$section/$recordId/{-$action}"
      params={{ section: 'transfers', recordId: 'new', action: undefined }}
      className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
      disabled={disabled}
      data-table-action-tooltip={tooltip}
    >
      {children}
    </Link>
  ) : (
    <Button
      ref={triggerRef}
      variant="outline"
      disabled={disabled}
      onClick={onStart}
      data-table-action-tooltip={tooltip}
    >
      {children}
    </Button>
  );
}

function Member({
  entry,
  recordId,
  roles,
  compact,
  onSave,
  onRemove,
  formatJoinedAt,
  canCommand,
  locked,
  onTransfer,
  transferRef,
  canTransfer,
  onDetails,
}: {
  entry: Entry;
  recordId?: string | undefined;
  compact: boolean;
  onDetails: (button: HTMLButtonElement) => void;
  onTransfer: (() => void) | undefined;
  transferRef: React.RefObject<HTMLButtonElement | null>;
  canTransfer: boolean;
  canCommand: boolean;
  locked: boolean;
  formatJoinedAt: (value: string) => string;
  roles: string[];
  onSave: (
    roles: Role[],
    onConfirmed: () => void,
    onValidationError: (fields: unknown[]) => boolean
  ) => void;
  onRemove: () => void;
}) {
  const locale = useLocale();
  const draft = useTeamRoleDraft(roles);
  const stale = draft.stale;
  const owner = roles.includes('Owner');
  const liveCanSave = useRef(false);
  liveCanSave.current = canCommand && !locked && !stale && !owner;
  const word = (key: string) => t(`team.${key}`, locale);
  return (
    <tr role={compact ? 'listitem' : undefined} className={teamRecordClass}>
      <TeamRecordCell compact={compact}>
        <TeamIdentity entry={entry} owner={owner} />
      </TeamRecordCell>
      <TeamRecordCell compact={compact} label={word('roles')} className="md:min-w-44">
        <div className="mb-2 flex flex-wrap gap-1">
          {roles.map((role) => (
            <Badge key={role} variant="secondary">
              {word(role === 'Owner' ? 'owner' : role)}
            </Badge>
          ))}
        </div>
        {!owner && !recordId && (
          <TeamRoleFields draft={draft} locked={locked} canCommand={canCommand} />
        )}
      </TeamRecordCell>
      <TeamRecordCell compact={compact} label={word('status')}>
        <StatusBadge state="active" label={word('active')} />
      </TeamRecordCell>
      <TeamRecordCell compact={compact} label={word('activity')} title={word('lastActiveHint')}>
        <dl className="min-w-0 space-y-1">
          {(
            [
              ['invitedOn', entry.invitedAt],
              ['joined', entry.joinedAt],
              ['lastActive', entry.lastActiveAt],
            ] as const
          ).map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{word(label)}</dt>
                  <dd>
                    <time dateTime={value}>{formatJoinedAt(value)}</time>
                  </dd>
                </div>
              )
          )}
        </dl>
      </TeamRecordCell>
      <TeamRecordCell compact={compact} data-table-actions={compact ? undefined : ''}>
        <div className="flex flex-wrap gap-2">
          {recordId ? (
            <Link
              {...teamRecordLink('members', recordId)}
              className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
              disabled={!canCommand || locked}
              data-table-action-tooltip={word('details')}
            >
              <TableActionIcon icon={TableEyeIcon}>{word('details')}</TableActionIcon>
            </Link>
          ) : (
            <Button
              variant="outline"
              disabled={!canCommand || locked}
              onClick={(event) => onDetails(event.currentTarget)}
              data-table-action-tooltip={word('details')}
            >
              <TableActionIcon icon={TableEyeIcon}>{word('details')}</TableActionIcon>
            </Button>
          )}
          {onTransfer && (
            <OwnershipTransferTrigger
              routed={!!recordId}
              triggerRef={transferRef}
              disabled={!canCommand || locked || !canTransfer}
              onStart={onTransfer}
              tooltip={word('transfer')}
            >
              <TableActionIcon icon={TableArrowLeftRightIcon}>{word('transfer')}</TableActionIcon>
            </OwnershipTransferTrigger>
          )}
          {recordId ? (
            !owner && (
              <Link
                {...teamRecordLink('members', recordId, true)}
                className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
                disabled={!canCommand || locked}
                data-table-action-tooltip={word('editRoles')}
              >
                <TableActionIcon icon={TableUserCogIcon}>{word('editRoles')}</TableActionIcon>
              </Link>
            )
          ) : (
            <Button
              variant="outline"
              disabled={
                !canCommand ||
                locked ||
                stale ||
                owner ||
                draft.form.formState.isSubmitting ||
                draft.unchanged
              }
              onClick={draft.form.handleSubmit(
                ({ roles }) =>
                  liveCanSave.current && onSave(roles, draft.confirm, draft.onValidationError)
              )}
              data-table-action-tooltip={word('saveRoles')}
            >
              <TableActionIcon icon={TableSaveIcon}>{word('saveRoles')}</TableActionIcon>
            </Button>
          )}
          {!recordId && (
            <Button
              variant="outline"
              disabled={!canCommand || locked || owner}
              onClick={onRemove}
              data-table-action-tooltip={word('remove')}
            >
              <TableActionIcon icon={TableTrash2Icon}>{word('remove')}</TableActionIcon>
            </Button>
          )}
        </div>
        {owner && <p className="mt-2 text-sm text-muted-foreground">{word('lastOwner')}</p>}
      </TeamRecordCell>
    </tr>
  );
}
