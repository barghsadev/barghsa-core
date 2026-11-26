import type { ComponentProps } from 'react';
import { Button, Input } from '@barghsa/ui';

export function PolicyPriorityInput({
  value,
  onValueChange,
  negativeLabel,
  className = 'w-full',
  disabled = false,
  ...input
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  negativeLabel: string;
}) {
  const raw = value.trim();
  const negative = raw.startsWith('-');

  return (
    <div className={`flex min-w-0 items-center gap-1 ${className}`}>
      <Input
        {...input}
        type="text"
        inputMode="numeric"
        dir="ltr"
        className="tabular-nums"
        value={value}
        disabled={disabled}
        onChange={(event) => onValueChange(event.target.value)}
      />
      <Button
        type="button"
        size="icon"
        variant={negative ? 'default' : 'outline'}
        disabled={disabled}
        aria-label={negativeLabel}
        aria-pressed={negative}
        aria-controls={input.id}
        title={negativeLabel}
        onClick={() => onValueChange(negative ? raw.slice(1) : `-${raw}`)}
      >
        <span aria-hidden="true" className="text-lg leading-none">
          −
        </span>
      </Button>
    </div>
  );
}
