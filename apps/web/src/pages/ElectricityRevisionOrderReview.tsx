import { t } from '@barghsa/i18n/app';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import { electricityRevisionGift } from '@barghsa/i18n/electricity-correction-fields';
import type { ReactNode } from 'react';
import { useLocale } from '../hooks/useLocale.js';
import type { GeographyOption } from '../hooks/useGeographyOptions.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import type { ElectricityRevisionQuote } from '../lib/electricity-correction-form.js';

type Address = Record<'provinceId' | 'cityId' | 'fullAddress' | 'postalCode', string>;
type Delivery = Pick<ElectricityRevisionQuote, 'periodStart' | 'periodEnd' | 'totalKwh'>;
type Locale = ReturnType<typeof useLocale>;
const labels = {
  en: { heading: 'Order and delivery details', current: 'Current', revised: 'Updated' },
  fa: { heading: 'مشخصات سفارش و تحویل', current: 'فعلی', revised: 'جدید' },
};

export function ElectricityRevisionOrderReview({
  order,
  quote,
  giftCode,
  address,
  responseNote,
  provinces,
  cities,
}: {
  order: Address & Delivery & { giftCode?: string | null };
  quote: Delivery;
  giftCode: string;
  address: Address;
  responseNote: string;
  provinces: GeographyOption[];
  cities: GeographyOption[];
}) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const previousGiftCode = order.giftCode?.trim() ?? '';
  const reviewedGiftCode = (code: string) =>
    code ? <bdi>{code}</bdi> : electricityRevisionGift[locale].none;
  const periodChanged =
    Date.parse(order.periodStart) !== Date.parse(quote.periodStart) ||
    Date.parse(order.periodEnd) !== Date.parse(quote.periodEnd);
  const addressChanged =
    order.provinceId !== address.provinceId ||
    order.cityId !== address.cityId ||
    order.fullAddress.trim() !== address.fullAddress ||
    order.postalCode.trim() !== address.postalCode;
  const quantity = (value: string) => <bdi>{numbers.irrDigits(value)} kWh</bdi>;
  const reviewedAddress = (value: Address) => {
    const city = cities.find(
      (option) => option.id === value.cityId && option.provinceId === value.provinceId
    );
    const province = provinces.find((option) => option.id === value.provinceId);
    const key = locale === 'fa' ? 'nameFa' : 'nameEn';
    const locality =
      city?.[key] === province?.[key] ? [city?.[key]] : [city?.[key], province?.[key]];
    return (
      <>
        <bdi className="block whitespace-pre-wrap">{value.fullAddress.trim()}</bdi>
        <span className="mt-0.5 block">
          {locality.filter(Boolean).join(locale === 'fa' ? '، ' : ', ')}
          {locality.some(Boolean) && ' · '}
          <bdi dir="ltr" className="tabular-nums">
            {value.postalCode.trim()}
          </bdi>
        </span>
      </>
    );
  };
  return (
    <section
      aria-label={labels[locale].heading}
      data-testid="electricity-revision-order-details"
      className="@container min-w-0 rounded-xl border bg-card text-sm"
    >
      <h3 className="border-b px-4 py-2.5 font-semibold">{labels[locale].heading}</h3>
      <dl className="divide-y px-4">
        <ReviewedValue
          locale={locale}
          label={t('electricity.order.revision.deliveryWindow', locale)}
          current={periodChanged && <DeliveryWindow delivery={order} locale={locale} />}
          revised={<DeliveryWindow delivery={quote} locale={locale} />}
        />
        <ReviewedValue
          locale={locale}
          label={t('electricity.order.quantity', locale)}
          current={order.totalKwh !== quote.totalKwh && quantity(order.totalKwh)}
          revised={quantity(quote.totalKwh)}
        />
        <ReviewedValue
          locale={locale}
          label={t('electricity.order.deliveryAddress', locale)}
          current={addressChanged && reviewedAddress(order)}
          revised={reviewedAddress(address)}
        />
        {(previousGiftCode || giftCode) && (
          <ReviewedValue
            locale={locale}
            label={electricityRevisionGift[locale].label}
            current={previousGiftCode !== giftCode && reviewedGiftCode(previousGiftCode)}
            revised={reviewedGiftCode(giftCode)}
          />
        )}
        <div className="space-y-1 py-2.5">
          <dt className="text-xs font-medium text-muted-foreground">
            {t('electricity.order.correction.responseNote', locale)}
          </dt>
          <dd dir="auto" className="text-start whitespace-pre-wrap wrap-anywhere">
            {responseNote}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function DeliveryWindow({ delivery, locale }: { delivery: Delivery; locale: Locale }) {
  return (
    <>
      <time className="block" dateTime={delivery.periodStart}>
        {formatInTimezone(delivery.periodStart, 'Asia/Tehran', locale)}
      </time>
      <time className="block" dateTime={delivery.periodEnd}>
        {formatInTimezone(delivery.periodEnd, 'Asia/Tehran', locale)}
      </time>
    </>
  );
}

function ReviewedValue({
  label,
  current,
  revised,
  locale,
}: {
  label: string;
  current: ReactNode;
  revised: ReactNode;
  locale: Locale;
}) {
  return (
    <div className="grid gap-x-3 gap-y-1 py-2.5 @min-[21rem]:grid-cols-2">
      <dt className="col-span-full text-xs font-medium text-muted-foreground">{label}</dt>
      {current && (
        <dd className="min-w-0 wrap-anywhere text-muted-foreground">
          <span className="block text-xs">{labels[locale].current}</span>
          {current}
        </dd>
      )}
      <dd
        className={
          current ? 'min-w-0 wrap-anywhere font-medium' : 'col-span-full wrap-anywhere font-medium'
        }
      >
        {current && <span className="block text-xs text-primary">{labels[locale].revised}</span>}
        {revised}
      </dd>
    </div>
  );
}
