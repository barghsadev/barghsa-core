import { useState, type ReactNode } from 'react';
import { ChevronDownIcon } from 'lucide-react';
import { receiptEditorMessages } from '@barghsa/i18n/receipt-editor';
import { documentUrl } from '../lib/documents.js';

export function StaffReceiptSubmission({
  attachment,
  customerNote,
  locale,
}: {
  attachment: ReactNode;
  customerNote: string | null;
  locale: keyof typeof receiptEditorMessages;
}) {
  const note = customerNote?.trim();
  if (!attachment && !note) return null;
  const copy = receiptEditorMessages[locale];
  return (
    <details className="group min-w-0 rounded-lg border bg-card">
      <summary className="touch-action flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        {copy.receiptSubmission}
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <div className="space-y-3 border-t px-4 py-3">
        {note && (
          <div className="space-y-1 text-sm">
            <p className="font-medium">{copy.customerReceiptNote}</p>
            <p dir="auto" className="whitespace-pre-wrap wrap-anywhere text-muted-foreground">
              {note}
            </p>
          </div>
        )}
        {attachment}
      </div>
    </details>
  );
}

/** Signed attachment URLs remain usable when an inline preview cannot load. */
export function StaffReceiptAttachmentPreview({
  url,
  previewUrl,
  label,
  openLabel,
}: {
  url: string;
  previewUrl: string;
  label: string;
  openLabel: string;
}) {
  const [failedImage, setFailedImage] = useState<{ previewUrl: string; url: string } | null>(null);
  const previewFailed = failedImage?.previewUrl === previewUrl && failedImage.url === url;
  let original: string | null = null;
  try {
    documentUrl(url);
    original = url;
  } catch {
    // Keep the same-origin raster preview available for a malformed signed response.
  }
  return (
    <div className="min-w-0 space-y-2">
      {!previewFailed ? (
        <img
          src={previewUrl}
          alt={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedImage({ previewUrl, url })}
          className="max-h-80 max-w-full rounded border border-border object-contain"
        />
      ) : null}
      {original && (
        <a
          href={original}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-primary underline underline-offset-4"
        >
          {openLabel}
        </a>
      )}
    </div>
  );
}
