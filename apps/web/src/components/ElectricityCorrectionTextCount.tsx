export function ElectricityCorrectionTextCount({
  id,
  limit,
  value,
  number,
}: {
  id: string;
  limit: number;
  value: string;
  number: (value: number) => string;
}) {
  const length = value.trim().length;

  return (
    <bdi
      data-reason-count=""
      id={id}
      dir="ltr"
      className={`shrink-0 text-xs tabular-nums ${length > limit ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      {number(length)}/{number(limit)}
    </bdi>
  );
}
