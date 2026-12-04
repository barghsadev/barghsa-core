import { readWithDeadline } from '../../lib/server-query-client.js';
import { parseOnboardingProfile, type OnboardingProfile } from '../../lib/onboarding-profile.js';
import { useLocale } from '../../hooks/useLocale.js';
import { withCsrf } from '../../lib/csrf.js';
import { useEffect, useRef, useState } from 'react';
import {
  parseOnboardingJourney,
  onboardingDestination,
  type OnboardingJourney,
  type OnboardingJourneyProfile,
} from '../../lib/onboarding-journey.js';
import { refreshProfileContext } from '../../lib/profile-context.js';
import { onboardingReturn } from '../../lib/auth-return.js';
import { createFileRoute, useRouter, useSearch } from '@tanstack/react-router';
import { t } from '@barghsa/i18n/app';
import { t as draftText } from '@barghsa/i18n/onboarding-drafts';
import { confirmationText } from '@barghsa/i18n/confirmation';
import { Badge, Button, Skeleton } from '@barghsa/ui';
import { wizardChoiceCard, wizardChoiceRadio } from '../../components/FormWizard.js';
import './complete.css';

export const Route = createFileRoute('/onboarding/complete')({
  component: OnboardingCompletePage,
  validateSearch: (search: Record<string, unknown>) => ({
    profileId: typeof search.profileId === 'string' ? search.profileId : undefined,
    journeyId: typeof search.journeyId === 'string' ? search.journeyId : undefined,
  }),
});

/**
 * Simple confetti-like particle effect using CSS animations.
 * Spawns colourful squares that drift and fade out.
 */
function Confetti() {
  const particles = Array.from({ length: 40 }, (_, i) => {
    const color = ['primary', 'success', 'warning', 'info', 'purple'][i % 5];
    const left = `${(i / 40) * 100}%`;
    const delay = `${(i * 0.08).toFixed(2)}s`;
    const duration = `${(1.5 + Math.random() * 1.5).toFixed(2)}s`;
    const size = `${6 + Math.random() * 6}px`;

    return (
      <span
        key={i}
        className="absolute top-0 animate-confetti-drop"
        style={{
          left,
          width: size,
          height: size,
          backgroundColor: `var(--${color})`,
          animationDelay: delay,
          animationDuration: duration,
          borderRadius: Math.random() > 0.5 ? '50%' : '2px',
          opacity: 0,
        }}
        aria-hidden="true"
      />
    );
  });

  return (
    <div
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden motion-reduce:hidden"
      aria-hidden="true"
    >
      {particles}
    </div>
  );
}

function OnboardingCompletePage() {
  const { profileId, journeyId } = useSearch({ from: Route.id });
  return (
    <Completion
      key={`${profileId ?? ''}:${journeyId ?? ''}`}
      profileId={profileId}
      journeyId={journeyId}
    />
  );
}

function Completion({ profileId, journeyId }: { profileId?: string; journeyId?: string }) {
  const locale = useLocale();
  const router = useRouter();
  const { onboardingUserId } = Route.useRouteContext();
  const task = onboardingReturn(onboardingUserId);
  const continueToWorkspace = () =>
    router.navigate({ to: onboardingReturn(onboardingUserId, true) ?? '/app', replace: true });
  const missingTarget = Boolean(profileId) === Boolean(journeyId);
  const [status, setStatus] = useState<'loading' | 'complete' | 'error'>('loading');
  const [profile, setProfile] = useState<OnboardingProfile | null>(null);
  const [journey, setJourney] = useState<OnboardingJourney | null>(null);
  const [selected, setSelected] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [finishError, setFinishError] = useState<'rejected' | 'unconfirmed' | null>(null);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const finishRequest = useRef<AbortController | null>(null);
  useEffect(() => () => finishRequest.current?.abort(), []);
  useEffect(() => {
    if (missingTarget) {
      setStatus('error');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    setProfile(null);
    setJourney(null);
    const request = async (signal: AbortSignal) => {
      const response = await fetch(
        journeyId
          ? `/api/onboarding/journeys/${encodeURIComponent(journeyId)}`
          : `/api/onboarding/complete/${encodeURIComponent(profileId!)}`,
        {
          method: journeyId ? 'GET' : 'POST',
          credentials: 'include',
          ...(journeyId ? {} : { headers: withCsrf() }),
          signal,
        }
      );
      if (!response.ok) throw new Error('Completion failed');
      return response.json();
    };
    const load = async () => {
      const body = await readWithDeadline(controller.signal, request);
      const completed = profileId ? parseOnboardingProfile(body, profileId) : null;
      const current = journeyId
        ? parseOnboardingJourney(body, journeyId)
        : body.journey !== undefined && body.journey !== null
          ? parseOnboardingJourney(body.journey)
          : null;
      if (
        completed &&
        current &&
        !current.profiles.some(
          (p) =>
            p.id === completed.id && p.profileType === completed.profileType && p.status !== 'DRAFT'
        )
      )
        throw new Error('Unexpected setup receipt');
      if (controller.signal.aborted) return;
      if (current?.profiles.some((p) => p.status === 'DRAFT')) {
        await router.navigate(onboardingDestination(current));
        return;
      }
      setProfile(completed);
      setJourney(current);
      setSelected(current?.selectedProfileId ?? current?.profiles[0]?.id ?? '');
      setStatus('complete');
    };
    void load().catch(() => {
      if (!controller.signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [profileId, journeyId, retry, router, missingTarget]);

  async function finish() {
    if (!journey || !selected || busy.current) return;
    if (journey.completed) {
      refreshProfileContext();
      await continueToWorkspace();
      return;
    }
    busy.current = true;
    const controller = new AbortController();
    finishRequest.current = controller;
    setSubmitting(true);
    setFinishError(null);
    try {
      const receipt = await readWithDeadline(controller.signal, async (signal) => {
        const response = await fetch(`/api/onboarding/journeys/${journey.id}/finish`, {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: withCsrf({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ selectedProfileId: selected }),
        });
        if (response.status >= 500) throw new Error('Unable to confirm profile choice');
        return response.ok ? parseOnboardingJourney(await response.json(), journey.id) : null;
      });
      if (!receipt) {
        setFinishError(finishError === 'unconfirmed' ? finishError : 'rejected');
        return;
      }
      if (
        !receipt.completed ||
        receipt.selectedProfileId !== selected ||
        receipt.activeProfileId !== selected ||
        receipt.profiles.length !== journey.profiles.length ||
        receipt.profiles.some(
          (p) =>
            !journey.profiles.some(
              (previous) => previous.id === p.id && previous.profileType === p.profileType
            )
        )
      )
        throw new Error('Unexpected selection receipt');
      if (controller.signal.aborted) return;
      refreshProfileContext();
      await continueToWorkspace();
    } catch {
      if (!controller.signal.aborted) setFinishError('unconfirmed');
    } finally {
      if (!controller.signal.aborted) {
        busy.current = false;
        setSubmitting(false);
      }
    }
  }
  const profiles: OnboardingJourneyProfile[] = journey?.profiles ?? (profile ? [profile] : []);
  const choosing = !!journey && !journey.completed && profiles.length > 1;
  const summary = !journey
    ? t('onboarding.complete.subtitle', locale)
    : draftText(
        journey.completed
          ? 'savedChoiceHelp'
          : choosing
            ? 'profileChoiceHelp'
            : 'singleProfileHelp',
        locale
      );
  const reviewedProfiles = (
    <ul className="space-y-2">
      {profiles.map((p) => {
        const type = t(`settings.profile.profileType.${p.profileType}`, locale);
        const status = t(`onboarding.wizard.${p.status}`, locale);
        const savedChoice = journey?.completed && journey.selectedProfileId === p.id;
        const nameId = `completion-name-${p.id}`;
        const typeId = `completion-type-${p.id}`;
        const statusId = `completion-status-${p.id}`;
        return (
          <li key={p.id}>
            {choosing ? (
              <label className={`${wizardChoiceCard} focus-within:ring-2 focus-within:ring-ring`}>
                <input
                  type="radio"
                  name="dashboard-profile"
                  aria-labelledby={nameId}
                  aria-describedby={`${typeId} ${statusId}`}
                  checked={selected === p.id}
                  onChange={() => {
                    setSelected(p.id);
                    setFinishError(null);
                  }}
                  className={wizardChoiceRadio}
                />
                <span className="min-w-0 space-y-1.5">
                  <bdi id={nameId} className="block wrap-anywhere font-semibold">
                    {p.name}
                  </bdi>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span id={typeId} className="text-muted-foreground">
                      {type}
                    </span>
                    <Badge id={statusId} variant="secondary">
                      {status}
                    </Badge>
                  </span>
                </span>
              </label>
            ) : (
              <dl
                className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2.5 text-start ${savedChoice ? 'border-primary bg-primary/5' : 'bg-card'}`}
                aria-label={t('onboarding.wizard.review', locale)}
              >
                <div className="col-span-full">
                  <dt className="sr-only">{t('onboarding.wizard.profileName', locale)}</dt>
                  <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                    <bdi className="wrap-anywhere">{p.name}</bdi>
                    {savedChoice && <Badge>{draftText('savedChoice', locale)}</Badge>}
                    {!journey && p.isDefault && (
                      <Badge>{t('onboarding.wizard.default', locale)}</Badge>
                    )}
                  </dd>
                </div>
                <div className="text-sm text-muted-foreground">
                  <dt className="sr-only">{t('onboarding.wizard.profileType', locale)}</dt>
                  <dd>{type}</dd>
                </div>
                <div>
                  <dt className="sr-only">{t('onboarding.wizard.status', locale)}</dt>
                  <dd>
                    <Badge variant="secondary">{status}</Badge>
                  </dd>
                </div>
              </dl>
            )}
          </li>
        );
      })}
    </ul>
  );
  return (
    <div
      className="container relative isolate mx-auto flex min-h-screen items-center justify-center p-4"
      dir={locale === 'fa' ? 'rtl' : 'ltr'}
    >
      {status === 'complete' && <Confetti />}
      <div className="relative z-10 w-full min-w-0 max-w-lg space-y-4 rounded-2xl border bg-background p-4 sm:p-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl" data-toast-anchor>
          {t(
            status === 'complete'
              ? 'onboarding.complete.title'
              : status === 'loading'
                ? 'onboarding.complete.finalizing'
                : 'onboarding.complete.failedTitle',
            locale
          )}
        </h1>
        {status === 'complete' ? (
          <>
            <p className="text-sm text-muted-foreground">{summary}</p>
            {journey ? (
              <>
                {choosing ? (
                  <fieldset
                    disabled={submitting || finishError === 'unconfirmed'}
                    className="min-w-0 text-start"
                  >
                    <legend className="mb-2 text-sm font-semibold">
                      {draftText('chooseProfile', locale)}
                    </legend>
                    {reviewedProfiles}
                  </fieldset>
                ) : (
                  reviewedProfiles
                )}
                {finishError && (
                  <p role="alert" className="text-sm text-destructive">
                    {finishError === 'unconfirmed'
                      ? confirmationText('unconfirmed', locale)
                      : t('onboarding.journey.finishError', locale)}
                  </p>
                )}
                <Button
                  type="button"
                  className="w-full"
                  disabled={submitting || !selected}
                  onClick={finish}
                >
                  {t(
                    submitting
                      ? 'onboarding.journey.finishing'
                      : task
                        ? 'onboarding.complete.continueTask'
                        : 'onboarding.journey.done',
                    locale
                  )}
                </Button>
                {finishError && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setFinishError(null);
                      if (journeyId) {
                        setStatus('loading');
                        setRetry((value) => value + 1);
                      } else void router.navigate(onboardingDestination(journey));
                    }}
                  >
                    {confirmationText('checkStatus', locale)}
                  </Button>
                )}
                {finishError && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => router.navigate({ to: '/onboarding', replace: true })}
                  >
                    {t('onboarding.complete.backToSetup', locale)}
                  </Button>
                )}
              </>
            ) : (
              <>
                {reviewedProfiles}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => router.navigate({ to: '/onboarding', replace: true })}
                  >
                    {t('onboarding.complete.addAnother', locale)}
                  </Button>
                  <Button type="button" onClick={() => void continueToWorkspace()}>
                    {t(
                      task
                        ? 'onboarding.complete.continueTask'
                        : 'onboarding.complete.goToDashboard',
                      locale
                    )}
                  </Button>
                </div>
              </>
            )}
          </>
        ) : status === 'loading' ? (
          <div role="status" aria-label={t('onboarding.complete.finalizing', locale)}>
            <span className="sr-only">{t('onboarding.complete.finalizing', locale)}</span>
            <div aria-hidden="true" className="space-y-3 rounded-xl border bg-card p-4">
              <Skeleton className="h-5 w-40 max-w-full" />
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-3 w-24 max-w-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </div>
        ) : (
          <>
            <p role="alert">
              {t(
                missingTarget ? 'onboarding.complete.missingProfile' : 'onboarding.complete.error',
                locale
              )}
            </p>
            {!missingTarget && (
              <Button type="button" onClick={() => setRetry((value) => value + 1)}>
                {t('onboarding.draft.retry', locale)}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => router.navigate({ to: '/onboarding', replace: true })}
            >
              {t('onboarding.complete.backToSetup', locale)}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
