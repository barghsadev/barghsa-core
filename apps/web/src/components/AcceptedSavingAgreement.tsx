import { tSaving } from '@barghsa/i18n/saving';
import { SavingAgreementTerms } from './SavingAgreementTerms.js';

export function AcceptedSavingAgreement({
  snapshot,
  updated,
  locale,
}: {
  snapshot: string;
  updated: boolean;
  locale: 'en' | 'fa';
}) {
  const label = tSaving('acceptedAgreement', locale);
  return (
    <section className="space-y-3">
      {updated && (
        <p role="status" className="rounded-md border border-primary/20 bg-primary/5 p-3 text-sm">
          {tSaving('agreementUpdatedNotice', locale)}
        </p>
      )}
      <details className="rounded-md border p-4">
        <summary className="cursor-pointer font-medium pointer-coarse:min-h-11 pointer-coarse:py-2">
          {label}
        </summary>
        <SavingAgreementTerms body={snapshot} bodyLabel={label} className="mt-3" />
      </details>
    </section>
  );
}
