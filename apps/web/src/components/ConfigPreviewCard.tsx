import { useId, type ReactNode } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@barghsa/ui';
import { tWorkspace as t } from '@barghsa/i18n/workspace-admin';
import { useLocale } from '../hooks/useLocale.js';

/** Previews are provided by the domain; arbitrary template HTML is never executed here. */
export function ConfigPreviewCard({
  title,
  description,
  current,
  currentLabel,
  draft,
  draftLabel,
  controls,
  stacked = false,
  hideTitle = false,
}: {
  title: string;
  description?: ReactNode;
  current: ReactNode;
  currentLabel?: string;
  draft?: ReactNode;
  draftLabel?: string;
  controls?: ReactNode;
  stacked?: boolean;
  hideTitle?: boolean;
}) {
  const locale = useLocale(),
    id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0" data-testid="config-preview">
      <Card>
        {hideTitle && (
          <h2 id={id} className="sr-only">
            {title}
          </h2>
        )}
        {(!hideTitle || description || controls) && (
          <CardHeader>
            {!hideTitle && (
              <CardTitle>
                <h2 id={id}>{title}</h2>
              </CardTitle>
            )}
            {description && <CardDescription>{description}</CardDescription>}
            {controls}
          </CardHeader>
        )}
        <CardContent
          className={`grid min-w-0 gap-6 ${stacked || draft === undefined ? '' : 'xl:grid-cols-2'}`}
        >
          {(
            [
              ['current', current],
              ...(draft === undefined ? [] : ([['draft', draft]] as const)),
            ] as const
          ).map(([key, content]) => (
            <div
              key={key}
              role="group"
              aria-labelledby={`${id}-${key}`}
              className="flex min-w-0 flex-col gap-3 break-words"
            >
              <h3 id={`${id}-${key}`} className="text-sm font-medium">
                {(key === 'current' ? currentLabel : draftLabel) ??
                  t(`admin.settings.${key}`, locale)}
              </h3>
              {content}
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
