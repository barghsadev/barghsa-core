import { useId, type ComponentPropsWithRef } from 'react';
import { LockKeyhole, MessageSquare } from 'lucide-react';

type Audience = 'public' | 'internal';
type Props = Pick<
  ComponentPropsWithRef<'input'>,
  'id' | 'name' | 'ref' | 'disabled' | 'required' | 'onBlur' | 'aria-describedby' | 'aria-invalid'
> & {
  value: string;
  onChange: (value: Audience) => void;
  legend: string;
  publicLabel: string;
  internalLabel: string;
  showLegend?: boolean;
};

export function MessageAudience({
  id,
  name,
  ref,
  value,
  onChange,
  onBlur,
  disabled,
  required,
  legend,
  publicLabel,
  internalLabel,
  showLegend = false,
  'aria-describedby': description,
  'aria-invalid': invalid,
}: Props) {
  const focusOption = value === 'internal' ? 'internal' : 'public';
  const legendId = useId();
  return (
    <fieldset
      id={id}
      disabled={disabled}
      role="radiogroup"
      aria-labelledby={legendId}
      aria-required={required || undefined}
      aria-invalid={invalid}
      className="min-w-0"
    >
      <legend id={legendId} className={showLegend ? 'mb-1 text-sm font-medium' : 'sr-only'}>
        {legend}
      </legend>
      <div className="grid w-fit max-w-full grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1">
        {(
          [
            ['public', publicLabel, MessageSquare],
            ['internal', internalLabel, LockKeyhole],
          ] as const
        ).map(([option, label, Icon]) => (
          <label key={option} className="relative min-w-0">
            <input
              ref={focusOption === option ? ref : undefined}
              type="radio"
              name={name}
              value={option}
              required={required}
              aria-describedby={description}
              className="peer absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              checked={value === option}
              onBlur={onBlur}
              onChange={() => onChange(option)}
            />
            <span
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-center text-sm text-muted-foreground peer-hover:bg-muted peer-checked:font-semibold peer-checked:text-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ring peer-disabled:opacity-60 sm:px-3 ${
                option === 'internal'
                  ? 'peer-checked:border-warning/40 peer-checked:bg-warning-soft'
                  : 'peer-checked:border-border peer-checked:bg-card'
              }`}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
