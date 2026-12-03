import { useEffect, useState } from 'react';
import { Button, LoadingStatus } from '@barghsa/ui';
import { documentText } from '@barghsa/i18n/documents';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useLocale } from '../hooks/useLocale.js';
import { useOwnedDocumentRead } from '../hooks/useOwnedDocumentRead.js';
import { validDocumentDetail } from '../lib/document-records.js';
import { documentBase, documentUrl, isQuarantinedDocument } from '../lib/documents.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { FilePreview } from './FilePreview.js';

import type { SolarPostalReceiptProps } from './SolarPostalReceiptPreview.js';

export default function SolarPostalReceiptImage({
  requestId,
  profileId,
  receiptId,
  staff = false,
  disabled = false,
  scope,
}: SolarPostalReceiptProps & { scope: string }) {
  const locale = useLocale();
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const read = useOwnedDocumentRead(actor, revision, staff, profileId, scope);
  const [attempt, setAttempt] = useState(0);
  const [image, setImage] = useState<{ name: string; url: string } | 'unavailable' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const path = `${documentBase(staff)}/${encodeURIComponent(receiptId)}`;
    void (async () => {
      try {
        const file = await read<unknown>(path, options);
        if (controller.signal.aborted) return;
        if (
          !validDocumentDetail(file, receiptId, profileId) ||
          file.profileId !== profileId ||
          file.businessRecordType !== 'solar_request' ||
          file.businessRecordId !== requestId ||
          file.category !== 'image' ||
          isQuarantinedDocument(file) ||
          file.permissions?.download === false ||
          ['Uploading', 'PendingScan', 'Removed'].includes(file.state) ||
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.detectedMime ?? '')
        ) {
          setImage('unavailable');
          return;
        }
        const preview = await read<{ url?: unknown }>(`${path}/preview`, options);
        if (!controller.signal.aborted)
          setImage({ name: file.originalName, url: documentUrl(preview.url) });
      } catch {
        if (!controller.signal.aborted) setImage('unavailable');
      }
    })();
    return () => controller.abort();
  }, [attempt, profileId, read, receiptId, requestId, staff]);

  if (image === 'unavailable') {
    return (
      <div className="space-y-2">
        <p role="status" className="text-sm text-muted-foreground">
          {documentText('previewUnavailable', locale)}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => {
            setImage(null);
            setAttempt((value) => value + 1);
          }}
        >
          {documentText('retry', locale)}
        </Button>
      </div>
    );
  }
  if (!image) return <LoadingStatus>{documentText('previewLoading', locale)}</LoadingStatus>;
  return (
    <FilePreview
      name={image.name}
      locale={locale}
      imageUrl={image.url}
      onError={() => setImage('unavailable')}
    />
  );
}
