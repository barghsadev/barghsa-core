import { tSaving } from '@barghsa/i18n/saving';
import { useLocale } from '../hooks/useLocale.js';
import type { SavingOperationSource } from '../lib/saving-staff-operation-form.js';

export function SavingFulfillmentSite({
  site,
}: {
  site: Pick<SavingOperationSource, 'hardwareTitle' | 'addressSnapshot'>;
}) {
  const locale = useLocale();
  const { full_address, postal_code } = site.addressSnapshot ?? {};
  const postalCode = typeof postal_code === 'string' ? postal_code.trim() : '';
  const unavailable = tSaving('unavailable', locale);
  const equipment = site.hardwareTitle?.[locale];
  return (
    <dl
      data-slot="saving-fulfillment-site"
      className="grid min-w-0 gap-x-4 gap-y-2.5 rounded-lg bg-muted/45 px-3 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]"
    >
      <div className="min-w-0 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{tSaving('stepHardware', locale)}</dt>
        <dd className="font-medium wrap-anywhere" dir="auto">
          {(typeof equipment === 'string' && equipment.trim()) || unavailable}
        </dd>
      </div>
      <div className="min-w-0 space-y-0.5">
        <dt className="text-xs text-muted-foreground">{tSaving('staffAddress', locale)}</dt>
        <dd className="space-y-1 wrap-anywhere">
          <p dir="auto">
            {(typeof full_address === 'string' && full_address.trim()) || unavailable}
          </p>
          {postalCode && (
            <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span>{tSaving('postalCode', locale)}</span>
              <bdi dir="ltr" className="tabular-nums">
                {postalCode}
              </bdi>
            </p>
          )}
        </dd>
      </div>
    </dl>
  );
}

export function SavingAddressCard({
  label,
  postalLabel,
  address,
}: {
  label: string;
  postalLabel: string;
  address: { full_address?: unknown; postal_code?: unknown };
}) {
  return (
    <dl className="min-w-0 space-y-1 rounded-lg border p-3 text-sm">
      <div>
        <dt className="font-semibold">{label}</dt>
        <dd className="wrap-anywhere" dir="auto">
          {String(address.full_address ?? '')}
        </dd>
      </div>
      <div className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
        <dt>{postalLabel}</dt>
        <dd>
          <bdi dir="ltr">{String(address.postal_code ?? '')}</bdi>
        </dd>
      </div>
    </dl>
  );
}
