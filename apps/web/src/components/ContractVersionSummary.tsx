import { Badge } from '@barghsa/ui';
import { tContractReviewSignature } from '@barghsa/i18n/contract-review-signature';
import { contractText } from '@barghsa/i18n/contracts';
import { documentText } from '@barghsa/i18n/documents';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import type { contractVersionPosition } from '../lib/contract-attachments.js';

export function ContractVersionSummary({
  contractNumber,
  versionNumber,
  position,
}: {
  contractNumber: string;
  versionNumber: number;
  position: ReturnType<typeof contractVersionPosition>;
}) {
  const locale = useLocale();
  const numbers = useNumberFormatting(locale);
  const status = position.isPendingAmendment
    ? contractText('amendmentPending', locale)
    : position.isCurrent
      ? contractText('current', locale)
      : tContractReviewSignature('earlierContractVersion', locale);
  return (
    <section
      aria-label={documentText('contract', locale)}
      className="min-w-0 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm"
    >
      <dl className="flex flex-wrap gap-x-5 gap-y-2">
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">
            {contractText('contractNumber', locale)}
          </dt>
          <dd className="wrap-anywhere font-medium">
            <bdi>{contractNumber}</bdi>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted-foreground">{contractText('version', locale)}</dt>
          <dd className="flex flex-wrap items-center gap-2 font-medium">
            <span>{numbers.number(versionNumber)}</span>
            <Badge variant="secondary">{status}</Badge>
          </dd>
        </div>
      </dl>
    </section>
  );
}
