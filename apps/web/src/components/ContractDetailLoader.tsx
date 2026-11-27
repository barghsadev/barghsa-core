import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Button, PageLoading } from '@barghsa/ui';
import { contractText } from '@barghsa/i18n/contracts';
import { useLocale } from '../hooks/useLocale.js';
import { ChunkReloadNotice } from './RouteFallbackLandmark.js';
import type { ContractDetail } from './ContractDetail.js';

type DetailComponent = typeof ContractDetail;
export function ContractDetailLoader({
  recoveryLink,
  ...props
}: ComponentProps<DetailComponent> & { recoveryLink?: ReactNode }) {
  const locale = useLocale();
  const [Detail, setDetail] = useState<DetailComponent | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void import('./ContractDetail.js')
      .then((module) => {
        if (!cancelled) setDetail(() => module.ContractDetail);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (Detail) return <Detail {...props} />;
  if (!failed) return <PageLoading label={contractText('loading', locale)} />;
  return (
    <ChunkReloadNotice heading={props.recordPage ? 'h1' : 'h2'}>
      {recoveryLink ??
        (props.onClose && (
          <Button variant="outline" onClick={props.onClose}>
            {contractText('close', locale)}
          </Button>
        ))}
    </ChunkReloadNotice>
  );
}
