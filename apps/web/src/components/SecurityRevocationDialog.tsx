import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ChevronDown, ShieldMinus } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmationFields,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@barghsa/ui';
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from '@barghsa/ui/form';
import { t, type Locale } from '@barghsa/i18n/app';
import { trustedDeviceText } from '@barghsa/i18n/trusted-devices';
import { securitySettingsText } from '@barghsa/i18n/security-settings-forms';
import type { SecurityOwner, SecurityLists } from '../hooks/useSecuritySettings.js';
import { useSecurityRevocationForm } from '../hooks/useSecurityRevocationForm.js';
import type { SecurityOperation } from '../lib/security-settings-form.js';
import { useRiskConfirmation } from '../hooks/useRiskConfirmation.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
export function SecurityRevocationDialog({
  scope,
  lists,
  operation,
  locale,
  finalFocus,
  close,
  done,
  deviceName,
  formatTimestamp,
}: {
  scope: SecurityOwner;
  lists: SecurityLists;
  operation: SecurityOperation;
  locale: Locale;
  finalFocus: RefObject<HTMLElement | null>;
  close: () => void;
  done: () => void;
  deviceName: (value: string | undefined, locale: Locale) => string;
  formatTimestamp: (value: string) => string;
}) {
  const gate = useRiskConfirmation(operation, locale, 'destructive');
  const authorized = useRef(gate.allowed);
  authorized.current = gate.allowed;
  const model = useSecurityRevocationForm(
    scope,
    lists,
    operation,
    locale,
    done,
    () => authorized.current
  );
  const text = (key: string) => securitySettingsText(key, locale);
  const numbers = useNumberFormatting(locale);
  const check = useRef<HTMLButtonElement>(null);
  const restart = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const restoreFocus = useRef(false);
  const { busy, checked, needsPassword, uncertain } = model;
  const { locked } = scope;
  useLayoutEffect(() => {
    if (uncertain) {
      restoreFocus.current = true;
      if (!busy) (checked ? restart : check).current?.focus();
      return;
    }
    if (!restoreFocus.current || locked) return;
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false;
      (needsPassword ? password : cancel).current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [busy, checked, locked, needsPassword, uncertain]);
  const changesTrust = operation.kind === 'trust' || operation.kind === 'allTrust';
  const title = changesTrust
    ? trustedDeviceText(operation.kind === 'allTrust' ? 'removeAll' : 'remove', locale)
    : t(
        operation.kind === 'others' ? 'settings.security.revokeAll' : 'settings.security.revoke',
        locale
      );
  const target =
    operation.kind === 'trust'
      ? {
          agent: operation.target.userAgent ?? undefined,
          ip: operation.target.ip,
          date: operation.target.trustedAt,
          dateLabel: trustedDeviceText('trustedAt', locale),
          latest: null,
          current: operation.target.isCurrentDevice,
        }
      : operation.kind === 'session'
        ? {
            agent: operation.target.deviceInfo?.userAgent,
            ip: operation.target.deviceInfo?.ip,
            date: operation.target.createdAt,
            dateLabel: text('signedInAt'),
            latest: operation.target.updatedAt,
            current: false,
          }
        : null;
  const bulk =
    operation.kind === 'others'
      ? {
          label: text('otherSessionsPreview'),
          dateLabel: t('settings.security.updatedAt', locale),
          rows: lists.data.sessions
            .filter((session) => !session.isCurrentSession)
            .map((session) => ({
              id: session.sessionId,
              agent: session.deviceInfo?.userAgent,
              ip: session.deviceInfo?.ip,
              date: session.updatedAt,
              current: false,
            })),
        }
      : operation.kind === 'allTrust'
        ? {
            label: text('trustedDevicesPreview'),
            dateLabel: trustedDeviceText('trustedAt', locale),
            rows: lists.data.devices.map((device) => ({
              id: device.id,
              agent: device.userAgent ?? undefined,
              ip: device.ip,
              date: device.trustedAt,
              current: device.isCurrentDevice,
            })),
          }
        : null;
  const passwordId =
    operation.kind === 'others'
      ? 'revoke-password'
      : changesTrust
        ? 'trusted-device-password'
        : 'revoke-single-password';
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && scope.isCurrent() && !scope.isLocked()) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={bulk ? heading : undefined}
        finalFocus={finalFocus}
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-md"
        dir={locale === 'fa' ? 'rtl' : 'ltr'}
      >
        <DialogHeader className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 border-b p-4 sm:px-5">
          <span className="grid size-9 place-items-center rounded-lg bg-danger-soft text-destructive">
            <ShieldMinus aria-hidden="true" className="size-4" />
          </span>
          <div className="space-y-1">
            <DialogTitle
              ref={heading}
              tabIndex={-1}
              className="text-base leading-snug font-semibold"
            >
              {title}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {changesTrust
                ? trustedDeviceText(
                    operation.kind === 'allTrust' ? 'confirmAll' : 'confirm',
                    locale
                  )
                : t(
                    operation.kind === 'others'
                      ? 'settings.security.revokeAllConfirm'
                      : 'settings.security.revokeConfirm',
                    locale
                  )}
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form {...model.form}>
          <form
            noValidate
            ref={model.feedback.element}
            onSubmit={model.submit}
            aria-busy={model.busy}
          >
            <div className="space-y-3 px-4 py-4 sm:px-5">
              {target && (
                <div className="rounded-lg bg-muted/55 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="min-w-0 font-medium wrap-anywhere">
                      {deviceName(target.agent, locale)}
                    </p>
                    {target.current && (
                      <Badge variant="secondary">{trustedDeviceText('current', locale)}</Badge>
                    )}
                  </div>
                  <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {target.ip && (
                      <>
                        <dt>{text('ipAddress')}</dt>
                        <dd className="break-all">
                          <bdi dir="ltr">{target.ip}</bdi>
                        </dd>
                      </>
                    )}
                    <dt>{target.dateLabel}</dt>
                    <dd>
                      <time dateTime={target.date}>{formatTimestamp(target.date)}</time>
                    </dd>
                    {target.latest && (
                      <>
                        <dt>{t('settings.security.updatedAt', locale)}</dt>
                        <dd>
                          <time dateTime={target.latest}>{formatTimestamp(target.latest)}</time>
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
              )}
              {bulk && (
                <details className="group rounded-lg border bg-muted/25">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1">{bulk.label}</span>
                    <Badge variant="secondary" className="tabular-nums">
                      {numbers.number(bulk.rows.length)}
                    </Badge>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  {bulk.rows.length > 0 && (
                    <ul
                      aria-label={bulk.label}
                      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keep long lists keyboard-scrollable.
                      tabIndex={0}
                      className="max-h-44 divide-y overflow-y-auto overscroll-contain border-t px-3"
                    >
                      {bulk.rows.map((row) => (
                        <li key={row.id} className="space-y-1 py-2 text-sm">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="min-w-0 font-medium wrap-anywhere">
                              {deviceName(row.agent, locale)}
                            </p>
                            {row.current && (
                              <Badge variant="secondary">
                                {trustedDeviceText('current', locale)}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {row.ip && (
                              <span className="min-w-0 wrap-anywhere">
                                {text('ipAddress')} <bdi dir="ltr">{row.ip}</bdi>
                              </span>
                            )}
                            <span className="min-w-0 wrap-anywhere">
                              {bulk.dateLabel}{' '}
                              <time dateTime={row.date}>{formatTimestamp(row.date)}</time>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              )}
              <div hidden={uncertain} className="space-y-3">
                {needsPassword && (
                  <FormField
                    control={model.form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem id={passwordId}>
                        <FormLabel>{t('settings.security.passwordLabel', locale)}</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            ref={(node) => {
                              field.ref(node);
                              password.current = node;
                            }}
                            type="password"
                            aria-required="true"
                            autoComplete="current-password"
                            autoFocus={operation.kind !== 'others'}
                            disabled={scope.locked}
                            onChange={(event) => {
                              if (scope.isCurrent() && !scope.isLocked()) field.onChange(event);
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <ConfirmationFields gate={gate} disabled={scope.locked} />
              </div>
              {busy && !uncertain && (
                <p role="status" className="text-sm text-muted-foreground">
                  {changesTrust
                    ? text('updatingTrust')
                    : t(
                        operation.kind === 'others'
                          ? 'settings.security.revokingAll'
                          : 'settings.security.revoking',
                        locale
                      )}
                </p>
              )}
              {model.error && (
                <p
                  role="alert"
                  className="rounded-md bg-danger-soft px-3 py-2 text-sm text-destructive"
                >
                  {model.error}
                </p>
              )}
            </div>
            <DialogFooter className="m-0 flex-row flex-wrap justify-end gap-2 bg-muted/35 px-4 py-3 sm:px-5">
              {uncertain ? (
                <>
                  <Button
                    key="check"
                    ref={check}
                    type="button"
                    variant={checked ? 'ghost' : 'default'}
                    className="h-auto min-h-11 min-w-0 whitespace-normal"
                    loading={busy}
                    onClick={() => void model.confirm()}
                  >
                    {text(busy ? 'checking' : 'check')}
                  </Button>
                  {checked && (
                    <Button
                      key="restart"
                      ref={restart}
                      type="button"
                      className="h-auto min-h-11 min-w-0 whitespace-normal"
                      disabled={busy}
                      onClick={(event) => {
                        // Returning to confirmation can mount the submit button during this click.
                        event.preventDefault();
                        // Keep focus inside the dialog while the recovery controls unmount.
                        heading.current?.focus({ preventScroll: true });
                        model.restart();
                      }}
                    >
                      {text('restart')}
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    key="cancel"
                    ref={cancel}
                    type="button"
                    variant="ghost"
                    autoFocus={!needsPassword && !bulk}
                    disabled={scope.locked}
                    onClick={() => {
                      if (scope.isCurrent() && !scope.isLocked()) close();
                    }}
                  >
                    {t('settings.security.cancel', locale)}
                  </Button>
                  <Button
                    key="submit"
                    type="submit"
                    variant="destructive"
                    className="h-auto min-h-11 min-w-0 whitespace-normal"
                    loading={busy}
                    disabled={scope.locked || !gate.allowed}
                  >
                    {title}
                  </Button>
                </>
              )}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
