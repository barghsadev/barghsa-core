import { useEffect, useRef, useState } from 'react';
import { documentText } from '@barghsa/i18n/documents';
import { staffRecoveryText } from '@barghsa/i18n/staff-recovery';
import { useLocale } from '../hooks/useLocale.js';
import type { BusinessDocument } from '../lib/documents.js';
import { isInvoiceUuid } from '../lib/invoice-uuid.js';
import { DocumentUpload } from './DocumentUpload.js';
import { RecoveryProfileField } from './RecoveryProfileField.js';
import { recordEditorSurface } from './RecordEditorLayout.js';

export default function StaffDocumentUpload({
  onUploaded,
}: {
  onUploaded: (document: BusinessDocument) => void;
}) {
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  const [entry, setEntry] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [selected, setSelected] = useState<{ id: string; label?: string } | null>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [selected]);

  if (selected)
    return (
      <DocumentUpload
        staff
        profileId={selected.id}
        {...(selected.label ? { profileLabel: selected.label } : {})}
        replacement={null}
        recordPage
        draftNavigation
        changeProfileOnClose
        recordHeadingRef={heading}
        onClose={() => {
          setEntry('');
          setSelected(null);
        }}
        onUploaded={onUploaded}
      />
    );

  return (
    <form
      className={recordEditorSurface}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const id = entry.trim().toLowerCase();
        if (!isInvoiceUuid(id)) {
          setInvalid(true);
          event.currentTarget.querySelector<HTMLInputElement>('input[aria-required]')?.focus();
          return;
        }
        setSelected({ id });
      }}
    >
      <header className="space-y-1 border-b px-4 py-4 sm:px-6">
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none">
          {documentText('upload', locale)}
        </h1>
        <p className="text-sm text-muted-foreground">
          {documentText('chooseUploadProfile', locale)}
        </p>
      </header>
      <div className="px-4 py-4 sm:px-6">
        <RecoveryProfileField
          idPrefix="document-upload-profile"
          manualSubmitLabel={documentText('useUploadProfile', locale)}
          label={(key) => staffRecoveryText(`auth.recovery.${key}`, locale)}
          profileId={entry}
          invalid={invalid}
          disabled={false}
          onChange={(id, label) => {
            setInvalid(false);
            setEntry(id);
            if (label) setSelected({ id, label });
          }}
        />
      </div>
    </form>
  );
}
