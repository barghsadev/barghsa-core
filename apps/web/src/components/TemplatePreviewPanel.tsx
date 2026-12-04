import { Badge, Button, Label, LoadingStatus, NativeSelect } from '@barghsa/ui';
import { t } from '@barghsa/i18n/admin-ui';
import { notificationEventTitle, notificationFormText } from '@barghsa/i18n/notification-forms';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { useState, useEffect } from 'react';
import type { ListQueryBinding } from '../hooks/useListQuery.js';
import type { Locale } from '@barghsa/i18n/app';
import { recordEditorField, recordEditorSurface } from './RecordEditorLayout.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';
import BrandedEmailPreview from './BrandedEmailPreview.js';
import {
  renderTemplatePreview,
  buildSampleData,
  type TemplateVariable,
} from '../lib/template-preview.js';

/**
 * Template preview panel (E-05, T-05.04.03).
 *
 * Lets an admin select a notification template by event key, language,
 * channel, and version, then see the rendered subject and body using neutral
 * sample data. It lists the template's allow-listed variables with their
 * descriptions and highlights two kinds of problems:
 *
 *  - Undeclared variables: `{{name}}` placeholders used in the template body
 *    that are NOT in the template's allow-list. Rendered as their literal text
 *    and surfaced as a warning (these are the "missing required variables").
 *  - Missing required variables: allow-listed variables that this preview
 *    could not supply a value for (only occurs when a caller passes explicit
 *    sample data that omits the variable).
 *
 * The panel does not write anything; it only previews stored templates.
 */
export interface TemplateVersionSummary {
  id: string;
  version: number;
  status: 'draft' | 'active' | 'archived';
  isActive: boolean;
  publishedAt: string | null;
  subject: string | null;
  bodyTemplate: string;
  variables: TemplateVariable[];
}

export interface NotificationTemplateForPreview {
  id: string;
  eventKey: string;
  channel: 'email' | 'sms' | 'in_app';
  locale: 'fa' | 'en';
  version: number;
  status: 'draft' | 'active' | 'archived';
  isActive: boolean;
  publishedAt: string | null;
  subject: string | null;
  bodyTemplate: string;
  variables: TemplateVariable[];
}

type TemplateChannel = 'email' | 'sms' | 'in_app';
type TemplateLocale = 'fa' | 'en';

const LOCALE_LABELS: Record<TemplateLocale, string> = {
  fa: 'فارسی',
  en: 'English',
};

interface TemplatePreviewPanelProps {
  uiLocale: Locale;
  templates: NotificationTemplateForPreview[];
  loading?: boolean;
  ready?: boolean;
  queries?: ListQueryBinding | undefined;
  exact?: boolean;
  publication?: boolean;
}

export default function TemplatePreviewPanel({
  uiLocale,
  templates,
  loading,
  ready = !loading,
  queries,
  exact = false,
  publication = false,
}: TemplatePreviewPanelProps) {
  const numbers = useNumberFormatting(uiLocale);
  const channelLabels: Record<TemplateChannel, string> = {
    email: t('admin.notifications.channelEmail', uiLocale),
    sms: t('admin.notifications.channelSms', uiLocale),
    in_app: t('admin.notifications.channelInApp', uiLocale),
  };
  const statusLabel = (value: string) => t(`admin.notifications.${value}`, uiLocale);
  const versionLabel = (template: NotificationTemplateForPreview) =>
    `v${numbers.number(template.version)} · ${statusLabel(template.status)}`;
  const eventTitle = (key: string) => notificationEventTitle(key, uiLocale);
  // Selection state (filters)
  const [localEvent, setEventKey] = useState<string>('');
  const [localChannel, setChannel] = useState<TemplateChannel | ''>('');
  const [localLocale, setLocale] = useState<TemplateLocale | ''>('');
  const [localVersion, setVersionId] = useState<string>('');
  const eventKey = queries ? queries.query.filters.event || '' : localEvent;
  const channel = queries ? queries.query.filters.channel || '' : localChannel;
  const locale = queries ? queries.query.filters.locale || '' : localLocale;
  const versionId = queries ? queries.query.filters.version || '' : localVersion;
  const update = (filters: Record<string, string>, replace = false) => {
    if (queries) queries.setQuery({ filters }, replace);
    else {
      if ('event' in filters) setEventKey(filters.event);
      if ('channel' in filters) setChannel(filters.channel as TemplateChannel | '');
      if ('locale' in filters) setLocale(filters.locale as TemplateLocale | '');
      if ('version' in filters) setVersionId(filters.version);
    }
  };

  const eventKeys = [...new Set(templates.map((tp) => tp.eventKey))].sort();

  const channels: TemplateChannel[] =
    eventKey === ''
      ? (['email', 'sms', 'in_app'] as TemplateChannel[])
      : ([
          ...new Set(templates.filter((tp) => tp.eventKey === eventKey).map((tp) => tp.channel)),
        ] as TemplateChannel[]);

  const locales: TemplateLocale[] =
    eventKey === '' || channel === ''
      ? (['fa', 'en'] as TemplateLocale[])
      : ([
          ...new Set(
            templates
              .filter((tp) => tp.eventKey === eventKey && tp.channel === channel)
              .map((tp) => tp.locale)
          ),
        ] as TemplateLocale[]);

  // Versions for the current selection.
  const versions = templates.filter(
    (tp) =>
      (eventKey === '' || tp.eventKey === eventKey) &&
      (channel === '' || tp.channel === channel) &&
      (locale === '' || tp.locale === locale)
  );

  useEffect(() => {
    // Pending or failed catalogue reads cannot invalidate a restored selection.
    if (!ready) return;
    const invalid: Record<string, string> = {};
    if (eventKey && !eventKeys.includes(eventKey)) invalid.event = '';
    if (channel && !channels.includes(channel as TemplateChannel)) invalid.channel = '';
    if (locale && !locales.includes(locale as TemplateLocale)) invalid.locale = '';
    if (versionId && !versions.some((v) => v.id === versionId)) invalid.version = '';
    if (Object.keys(invalid).length) update(invalid, true);
  }, [ready, eventKey, channel, locale, versionId, templates]);

  const selected =
    versions.find((v) => v.id === versionId) ?? versions.find((v) => v.isActive) ?? versions[0];

  const reset = () => {
    update({ event: '', channel: '', locale: '', version: '' });
  };

  const subjectPreview =
    selected?.subject != null && selected.subject.trim() !== ''
      ? renderTemplatePreview(selected.subject, selected.variables, undefined, false)
      : null;

  const bodyContext = buildSampleData(selected?.variables);
  const bodyPreview = selected
    ? renderTemplatePreview(
        selected.bodyTemplate,
        selected.variables,
        bodyContext,
        selected.channel === 'email'
      )
    : null;

  const undeclared = new Set<string>([
    ...(subjectPreview?.undeclared ?? []),
    ...(bodyPreview?.undeclared ?? []),
  ]);
  const missingRequired = new Set<string>([
    ...(subjectPreview?.missingRequired ?? []),
    ...(bodyPreview?.missingRequired ?? []),
  ]);
  const problems = new Set([...undeclared, ...missingRequired]);

  const variableList = selected && (
    <ul className="space-y-1.5">
      {selected.variables.map((v) => {
        const problem = problems.has(v.name);
        return (
          <li
            key={v.name}
            className={`text-sm px-3 py-1.5 rounded border ${
              problem
                ? 'bg-warning-soft border-warning/20 text-warning'
                : 'bg-muted/40 border-border text-foreground'
            }`}
          >
            <bdi className="font-mono [overflow-wrap:anywhere]">
              {'{{'}
              {v.name}
              {'}}'}
            </bdi>
            {v.description && <span className="ms-2 text-muted-foreground">{v.description}</span>}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className={publication ? 'min-w-0' : recordEditorSurface}>
      <div className="space-y-1 px-4 pt-4 sm:px-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 text-lg font-semibold">
            {notificationFormText(exact ? 'sampleTitle' : 'selectVersion', uiLocale)}
          </h2>
          {!exact && (eventKey || channel || locale || versionId) && (
            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={reset}>
              {t('admin.notifications.preview.reset', uiLocale)}
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {notificationFormText('sampleHelp', uiLocale)}
        </p>
      </div>

      {loading && templates.length === 0 ? (
        <LoadingStatus className="mx-4 mb-4 text-muted-foreground sm:mx-6">
          {t('admin.notifications.loading', uiLocale)}
        </LoadingStatus>
      ) : (
        <>
          {!exact && (
            <div className="grid min-w-0 grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-3 sm:px-6">
              <div className={`${recordEditorField} col-span-full`}>
                <Label htmlFor="tpl-preview-event">{notificationFormText('event', uiLocale)}</Label>
                <CatalogueChoicePicker
                  id="tpl-preview-event"
                  locale={uiLocale}
                  selected={eventKey}
                  required={false}
                  disabled={!!loading}
                  clearLabel={t('admin.notifications.allEvents', uiLocale)}
                  options={eventKeys
                    .map((key) => {
                      const title = eventTitle(key);
                      return {
                        id: key,
                        title,
                        detail: title === key ? undefined : key,
                        searchText: `${key} ${key.replace(/[._-]/g, ' ')} ${notificationEventTitle(key, uiLocale === 'fa' ? 'en' : 'fa')}`,
                      };
                    })
                    .sort((a, b) => a.title.localeCompare(b.title, uiLocale))}
                  labels={{
                    search: notificationFormText('searchEvents', uiLocale),
                    noMatches: notificationFormText('noMatchingEvents', uiLocale),
                    empty: notificationFormText('noMatchingEvents', uiLocale),
                    unavailable: eventKey,
                  }}
                  onChange={(event) => update({ event, channel: '', locale: '', version: '' })}
                />
              </div>

              <div className={recordEditorField}>
                <Label htmlFor="tpl-preview-channel">
                  {t('admin.notifications.channel', uiLocale)}
                </Label>
                <NativeSelect
                  id="tpl-preview-channel"
                  value={channel}
                  onChange={(e) => {
                    update({ channel: e.target.value, locale: '', version: '' });
                  }}
                  className="w-full"
                >
                  <option value="">{t('admin.notifications.allChannels', uiLocale)}</option>
                  {channels.map((c) => (
                    <option key={c} value={c}>
                      {channelLabels[c]}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className={recordEditorField}>
                <Label htmlFor="tpl-preview-locale">
                  {t('admin.notifications.locale', uiLocale)}
                </Label>
                <NativeSelect
                  id="tpl-preview-locale"
                  value={locale}
                  onChange={(e) => {
                    update({ locale: e.target.value, version: '' });
                  }}
                  className="w-full"
                >
                  <option value="">{t('admin.notifications.allLocales', uiLocale)}</option>
                  {locales.map((l) => (
                    <option key={l} value={l}>
                      {LOCALE_LABELS[l]}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className={`${recordEditorField} col-span-full sm:col-span-1`}>
                <Label htmlFor="tpl-preview-version">
                  {t('admin.notifications.preview.version', uiLocale)}
                </Label>
                <CatalogueChoicePicker
                  id="tpl-preview-version"
                  locale={uiLocale}
                  selected={selected?.id ?? ''}
                  required={false}
                  disabled={!!loading || versions.length === 0}
                  options={versions.map((v) => {
                    const event = eventTitle(v.eventKey);
                    const detail = `${channelLabels[v.channel]} · ${LOCALE_LABELS[v.locale]}`;
                    return {
                      id: v.id,
                      title: versionLabel(v),
                      description: event,
                      detail,
                      searchText: `${event} ${v.eventKey} ${detail} ${notificationEventTitle(v.eventKey, uiLocale === 'fa' ? 'en' : 'fa')}`,
                    };
                  })}
                  labels={{
                    search: notificationFormText('searchVersions', uiLocale),
                    noMatches: notificationFormText('noMatchingVersions', uiLocale),
                    empty: t('admin.notifications.preview.empty', uiLocale),
                    unavailable: t('admin.notifications.preview.empty', uiLocale),
                  }}
                  onChange={(version) => update({ version })}
                />
              </div>
            </div>
          )}

          {/* Preview results */}
          {!selected ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-6">
              {t('admin.notifications.preview.empty', uiLocale)}
            </p>
          ) : (
            <div className={`min-w-0 space-y-3 px-4 py-4 sm:px-6 ${publication ? '' : 'border-t'}`}>
              {/* Emphasize version metadata + selected identity */}
              {!publication && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <p>
                    <bdi className="[overflow-wrap:anywhere]">{eventTitle(selected.eventKey)}</bdi>{' '}
                    · {channelLabels[selected.channel]} · {LOCALE_LABELS[selected.locale]} · v
                    {numbers.number(selected.version)}
                  </p>
                  <Badge variant="outline">{statusLabel(selected.status)}</Badge>
                </div>
              )}

              {/* Rendered subject (email only) */}
              {selected.channel === 'email' && subjectPreview != null && (
                <div className="border border-border rounded-lg p-4 bg-muted/40">
                  <h3 className="text-xs font-semibold text-muted-foreground mb-2 uppercase">
                    {t('admin.notifications.subjectLabel', uiLocale)}
                  </h3>
                  <p
                    dir={selected.locale === 'fa' ? 'rtl' : 'ltr'}
                    className="text-sm text-foreground wrap-anywhere"
                  >
                    {subjectPreview.output}
                  </p>
                </div>
              )}

              {/* Rendered body */}
              <div
                role={publication ? 'region' : undefined}
                aria-label={
                  publication ? t('admin.notifications.bodyTemplate', uiLocale) : undefined
                }
                tabIndex={publication && selected.channel !== 'email' ? 0 : undefined}
                className={`rounded-lg border border-border bg-muted/40 p-4 ${publication && selected.channel !== 'email' ? 'max-h-[min(21rem,40dvh)] overflow-y-auto overscroll-y-contain focus-visible:outline focus-visible:outline-offset-2' : ''}`}
              >
                <h3 className="text-xs font-semibold text-muted-foreground mb-2 uppercase">
                  {selected.channel === 'in_app'
                    ? channelLabels.in_app
                    : t('admin.notifications.bodyTemplate', uiLocale)}
                </h3>
                {selected.channel === 'email' ? (
                  <BrandedEmailPreview
                    body={bodyPreview?.output ?? ''}
                    locale={selected.locale}
                    uiLocale={uiLocale}
                    title={t('admin.notifications.preview', uiLocale)}
                  />
                ) : (
                  <div className="space-y-1.5">
                    {selected.channel === 'in_app' && subjectPreview != null && (
                      <p
                        className="text-sm font-semibold [overflow-wrap:anywhere]"
                        dir={selected.locale === 'fa' ? 'rtl' : 'ltr'}
                      >
                        {subjectPreview.output}
                      </p>
                    )}
                    <pre
                      className="whitespace-pre-wrap font-sans text-sm text-foreground [overflow-wrap:anywhere]"
                      dir={selected.locale === 'fa' ? 'rtl' : 'ltr'}
                    >
                      {bodyPreview?.output}
                    </pre>
                  </div>
                )}
              </div>

              {publication ? (
                selected.variables.length > 0 && (
                  <details className="rounded-lg border border-border px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-medium">
                      {t('admin.notifications.preview.variables', uiLocale)}
                    </summary>
                    <div className="mt-2">{variableList}</div>
                  </details>
                )
              ) : (
                <div className="border border-border rounded-lg p-4">
                  <h3 className="text-xs font-semibold text-muted-foreground mb-2 uppercase">
                    {t('admin.notifications.preview.variables', uiLocale)}
                  </h3>
                  {selected.variables.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t('admin.notifications.preview.noVariables', uiLocale)}
                    </p>
                  ) : (
                    variableList
                  )}
                </div>
              )}

              {/* Missing / undeclared variable warnings */}
              {problems.size > 0 && (
                <div className="bg-warning-soft border border-warning/20 rounded-lg p-4">
                  <h3 className="text-sm font-semibold text-warning">
                    {t('admin.notifications.preview.warnings.title', uiLocale)}
                  </h3>
                  <ul className="mt-2 space-y-1 text-sm text-warning">
                    {[...undeclared].map((name) => (
                      <li key={name}>
                        • {name} — {t('admin.notifications.preview.warnings.undeclared', uiLocale)}
                      </li>
                    ))}
                    {[...missingRequired].map((name) => (
                      <li key={name}>
                        • {name} — {t('admin.notifications.preview.warnings.missing', uiLocale)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
