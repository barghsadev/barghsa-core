export function SavingAgreementTerms({
  title,
  body,
  bodyLabel,
  className = '',
}: {
  title?: string;
  body: string;
  bodyLabel: string;
  className?: string;
}) {
  return (
    <div className={`space-y-2 text-sm ${className}`}>
      {title && (
        <p dir="auto" className="font-medium wrap-anywhere">
          {title}
        </p>
      )}
      {body && (
        <section
          aria-label={title || bodyLabel}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll long agreements.
          tabIndex={0}
          className="max-h-72 overflow-y-auto rounded-md bg-muted/30 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <p dir="auto" className="whitespace-break-spaces wrap-anywhere">
            {body}
          </p>
        </section>
      )}
    </div>
  );
}
