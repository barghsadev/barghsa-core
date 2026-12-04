import type { ComponentProps } from 'react';
import { documentTemplateText } from '@barghsa/i18n/document-templates';
import { useLocale } from '../hooks/useLocale.js';
import { RecordChangeReview } from './RecordChangeReview.js';

export function TemplateMetadataUnchanged({ locale }: { locale: 'fa' | 'en' }) {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {documentTemplateText('noChanges', locale)}
    </p>
  );
}

export function TemplateMetadataReview(
  props: Omit<ComponentProps<typeof RecordChangeReview>, 'copy'>
) {
  const locale = useLocale();
  return (
    <div data-testid="template-metadata-review">
      <RecordChangeReview
        {...props}
        copy={{
          saved: documentTemplateText('previousValue', locale),
          proposed: documentTemplateText('proposedValue', locale),
        }}
      />
    </div>
  );
}
