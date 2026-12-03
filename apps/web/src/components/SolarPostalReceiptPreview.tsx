import { lazy, Suspense, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button, LoadingStatus } from '@barghsa/ui';
import { tSolar } from '@barghsa/i18n/solar';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useLocale } from '../hooks/useLocale.js';
import { useProfileContextRevision } from '../lib/profile-context.js';

const SolarPostalReceiptImage = lazy(() => import('./SolarPostalReceiptImage.js'));

export type SolarPostalReceiptProps = {
  requestId: string;
  profileId: string;
  receiptId: string;
  staff?: boolean;
  disabled?: boolean;
};

export function SolarPostalReceiptPreview(props: SolarPostalReceiptProps) {
  const actor = useAccountUser();
  const revision = useProfileContextRevision();
  const scope = JSON.stringify([
    actor,
    revision,
    props.staff,
    props.requestId,
    props.profileId,
    props.receiptId,
  ]);
  return <OwnedReceiptPreview key={scope} {...props} scope={scope} />;
}

function OwnedReceiptPreview({ scope, ...props }: SolarPostalReceiptProps & { scope: string }) {
  const locale = useLocale();
  const panelId = useId();
  const [open, setOpen] = useState(false);

  const PreviewIcon = open ? EyeOff : Eye;
  return (
    <div className="min-w-0 space-y-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="min-h-11 px-2 text-primary"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
      >
        <PreviewIcon aria-hidden="true" />
        {tSolar(open ? 'postalHideReceiptPreview' : 'postalPreviewReceipt', locale)}
      </Button>
      <div
        id={panelId}
        hidden={!open}
        className="rounded-lg border bg-muted/25 p-3 [&_img]:max-h-80"
      >
        {open && (
          <Suspense fallback={<LoadingStatus>{tSolar('loading', locale)}</LoadingStatus>}>
            <SolarPostalReceiptImage {...props} scope={scope} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
