import { useEffect, useId, useRef, useState, type AriaAttributes } from 'react';
import { Button, DatePicker, Input, datePickerCalendarDate } from '@barghsa/ui';
import { accountTimeInputText, datetimeLocalToIso } from '@barghsa/i18n/account-time-input';
import { formatInTimezone } from '@barghsa/i18n/date-time';
import { isoToDatetimeLocal } from '../lib/due-at-override.js';
import { RecordTimeInput } from './RecordTimeInput.js';

type FieldFeedback = Pick<AriaAttributes, 'aria-invalid' | 'aria-describedby' | 'aria-required'>;

export function RecordDateTimeField({
  id: suppliedId,
  name,
  label,
  locale,
  timezone,
  value,
  onChange,
  onBlur,
  ref,
  disabled,
  clearable,
  after,
  deliveryEnd,
  ...feedback
}: FieldFeedback & {
  id?: string;
  name: string;
  label: string;
  locale: 'fa' | 'en';
  timezone: string | null;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  ref: (element: HTMLElement | null) => void;
  disabled: boolean;
  clearable?: boolean;
  after?: number;
  deliveryEnd?: string;
}) {
  const generated = useId();
  const id = suppliedId ?? generated;
  const entryId = `date-time-entry-${id}`;
  const [manual, setManual] = useState(false);
  const focusChangedControl = useRef(false);
  const [day = '', clock = ''] = value.split('T', 2);
  const date = timezone ? datePickerCalendarDate(day, timezone) : undefined;
  const end = Date.parse(deliveryEnd ?? '');
  const lastDay =
    timezone && Number.isFinite(end)
      ? isoToDatetimeLocal(new Date(end - 1).toISOString(), timezone).slice(0, 10)
      : '';
  const nextMinute = after === undefined ? undefined : (Math.floor(after / 60_000) + 1) * 60_000;
  const firstDay =
    timezone && nextMinute !== undefined && (!Number.isFinite(end) || nextMinute < end)
      ? isoToDatetimeLocal(new Date(nextMinute).toISOString(), timezone).slice(0, 10)
      : '';
  const hasValidDay = !!date && (!firstDay || day >= firstDay) && (!lastDay || day <= lastDay);
  const selectedInstant =
    timezone && after !== undefined && hasValidDay ? datetimeLocalToIso(value, timezone) : null;
  const tooEarly = after !== undefined && selectedInstant && Date.parse(selectedInstant) <= after;
  const needsTime = hasValidDay && (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock) || tooEarly);
  const dateInvalid = needsTime ? undefined : feedback['aria-invalid'];
  const timeInvalid = hasValidDay ? feedback['aria-invalid'] : undefined;
  const endHintId = lastDay ? `${id}-delivery-end` : undefined;
  const describedBy = [feedback['aria-describedby'], endHintId].filter(Boolean).join(' ');
  const unavailable = disabled || !timezone;
  const word = (key: Parameters<typeof accountTimeInputText>[0]) =>
    accountTimeInputText(key, locale);

  useEffect(() => {
    if (!focusChangedControl.current) return;
    focusChangedControl.current = false;
    document.getElementById(id)?.focus();
  }, [id, manual]);

  function update(nextDay: string, nextClock: string) {
    onChange(nextDay || nextClock ? `${nextDay}T${nextClock}` : '');
  }

  return (
    <div className="min-w-0">
      <div
        id={entryId}
        className="grid max-w-md grid-cols-[minmax(0,1.65fr)_minmax(6rem,1fr)] gap-2"
      >
        {manual ? (
          <Input
            {...feedback}
            id={id}
            name={name}
            ref={needsTime ? undefined : ref}
            type="date"
            dir="ltr"
            lang="en"
            aria-label={label}
            aria-invalid={dateInvalid}
            aria-describedby={describedBy || undefined}
            className="h-full min-h-11 w-full min-w-0"
            value={day}
            min={firstDay || undefined}
            max={lastDay || undefined}
            onBlur={onBlur}
            disabled={unavailable}
            onChange={(event) => update(event.target.value, clock)}
          />
        ) : (
          <>
            <DatePicker
              id={id}
              label={label}
              locale={locale}
              {...(timezone ? { timezone } : {})}
              disabled={unavailable}
              value={date}
              minDate={
                firstDay && timezone ? datePickerCalendarDate(firstDay, timezone) : undefined
              }
              maxDate={lastDay && timezone ? datePickerCalendarDate(lastDay, timezone) : undefined}
              showYearSelect
              compactLabel
              className="min-h-11 border-border"
              triggerProps={{
                ...feedback,
                ref: needsTime ? undefined : ref,
                name,
                'aria-invalid': dateInvalid,
                'aria-describedby':
                  [describedBy, date ? `${id}-selected-date` : null].filter(Boolean).join(' ') ||
                  undefined,
              }}
              onBlur={onBlur}
              onChange={(selection) => {
                if (selection && timezone)
                  update(isoToDatetimeLocal(selection.toISOString(), timezone).slice(0, 10), clock);
              }}
            />
            {date && timezone && (
              <span className="sr-only" id={`${id}-selected-date`}>
                {formatInTimezone(date, timezone, locale, { dateStyle: 'long' })}
              </span>
            )}
          </>
        )}
        <RecordTimeInput
          {...feedback}
          id={`${id}-time`}
          ref={needsTime ? ref : undefined}
          locale={locale}
          aria-label={`${label} · ${word(locale === 'fa' ? 'time24' : 'time')}`}
          aria-invalid={timeInvalid}
          aria-describedby={describedBy || undefined}
          className="h-full min-h-11 w-full min-w-0"
          disabled={unavailable}
          value={clock}
          onBlur={onBlur}
          onChange={(clock) => update(day, clock)}
        />
      </div>
      <div className="flex flex-wrap gap-x-3">
        <Button
          type="button"
          variant="link"
          className="min-h-8 px-0 text-xs"
          aria-controls={entryId}
          aria-label={`${label} · ${word(manual ? 'calendar' : 'manual')}`}
          disabled={unavailable}
          onClick={() => {
            focusChangedControl.current = true;
            setManual(!manual);
          }}
        >
          {word(manual ? 'calendar' : 'manual')}
        </Button>
        {clearable && value && (
          <Button
            type="button"
            variant="ghost"
            className="min-h-8 px-0 text-xs text-muted-foreground"
            aria-label={`${label} · ${word('clear')}`}
            disabled={unavailable}
            onClick={() => {
              onChange('');
              document.getElementById(id)?.focus();
            }}
          >
            {word('clear')}
          </Button>
        )}
      </div>
      {endHintId && timezone && deliveryEnd && (
        <p id={endHintId} className="text-xs text-muted-foreground">
          {word('deliveryCutoff').replace(
            '{time}',
            formatInTimezone(deliveryEnd, timezone, locale, {
              dateStyle: 'medium',
              timeStyle: 'medium',
            })
          )}
        </p>
      )}
    </div>
  );
}
