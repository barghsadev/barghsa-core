import { useId, useRef, useState, type ReactNode } from 'react';
import { t } from '@barghsa/i18n/workspace';
import { useLocale } from '../hooks/useLocale.js';
import { useNumberFormatting } from '../hooks/useNumberFormatting.js';
import { WalletFundingPrompt } from './WalletFundingPrompt.js';
import { Button } from '@barghsa/ui';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { queryKeys } from '../lib/query-keys.js';
import { useServerDetailQuery } from '../hooks/useServerQuery.js';
import { useProfileContextRevision } from '../lib/profile-context.js';

export function OrderWalletBalance({
  profileId,
  total,
  paid = '0',
  invoiceId,
  scopeKey = '',
  staff = false,
  checkout,
  compactRefreshIcon,
}: {
  profileId: string;
  total?: string;
  paid?: string;
  invoiceId?: string | null;
  scopeKey?: string;
  staff?: boolean;
  compactRefreshIcon?: ReactNode;
  checkout?: {
    label: string;
    balanceField: 'balance' | 'availableBalance';
    unavailable?: string;
  };
}) {
  const locale = useLocale(),
    numbers = useNumberFormatting(locale);
  const actor = useAccountUser(),
    profileRevision = useProfileContextRevision();
  const [revision, setRevision] = useState(0);
  const checkoutField = checkout?.balanceField;
  const key = JSON.stringify([
    actor,
    profileRevision,
    profileId,
    scopeKey,
    staff,
    checkoutField,
    revision,
  ]);
  const reader = useId();
  const readOwner = useRef({ key, revision: 0 });
  if (readOwner.current.key !== key)
    readOwner.current = { key, revision: readOwner.current.revision + 1 };
  const query = useServerDetailQuery<{ balance: string | null; denied: boolean }>({
    queryKey:
      typeof profileId === 'string' && profileId.trim()
        ? queryKeys.wallet.balance(
            {
              context: staff ? 'staff' : 'customer',
              ownerId: profileId,
              accountId: actor,
              revision: profileRevision,
            },
            JSON.stringify([reader, scopeKey, readOwner.current.revision])
          )
        : null,
    read: async (signal) => {
      const response = await fetch(
        staff
          ? `/api/staff/profiles/${encodeURIComponent(profileId)}/wallet-balance`
          : `/api/wallet/${encodeURIComponent(profileId)}`,
        { credentials: 'include', signal, cache: 'no-store' }
      );
      if (response.status === 401 || response.status === 403 || response.status === 404)
        return { balance: null, denied: true };
      if (!response.ok) throw new Error('Wallet unavailable');
      const value = (await response.json()) as {
        balance?: unknown;
        availableBalance?: unknown;
        profileId?: unknown;
        currency?: unknown;
      } | null;
      const balance =
        checkoutField === 'availableBalance'
          ? (value?.availableBalance ?? value?.balance)
          : value?.balance;
      const amountPattern = checkoutField ? /^\d+$/ : /^-?\d{1,20}$/;
      // Checkout has accepted decimal strings without a currency field. A supplied currency must be IRR.
      const currency = checkoutField && value?.currency === undefined ? 'IRR' : value?.currency;
      if (
        currency !== 'IRR' ||
        typeof balance !== 'string' ||
        !amountPattern.test(balance) ||
        (staff && value?.profileId !== profileId)
      )
        throw new Error('Invalid wallet balance');
      return { balance, denied: false };
    },
  });
  const current =
    query.isPending || query.isFetching
      ? null
      : query.isSuccess
        ? query.data
        : { balance: null, denied: false };
  const balanceLabel = checkout?.label ?? t('wallet.funding.balance', locale);
  const refreshLabel = t('wallet.funding.refresh', locale);
  const summary = Boolean(compactRefreshIcon) && total === undefined;
  const balance = current?.balance == null ? null : numbers.money(current.balance);
  const notice = !current
    ? 'wallet.funding.loading'
    : current.denied
      ? 'wallet.funding.denied'
      : summary
        ? 'wallet.funding.unavailable'
        : 'wallet.funding.unknown';
  let remaining = '0';
  try {
    const amount =
      /^(0|[1-9]\d*)$/.test(total ?? '0') && /^(0|[1-9]\d*)$/.test(paid)
        ? BigInt(total ?? '0') - BigInt(paid)
        : 0n;
    if (amount > 0n) remaining = amount.toString();
  } catch {
    /* Invalid monetary facts never create a funding amount. */
  }
  return (
    <div
      data-testid="order-wallet-balance"
      className={
        summary
          ? 'flex items-center justify-between gap-2 rounded-lg border bg-muted/25 py-1 ps-3 pe-1 text-sm wrap-anywhere'
          : 'flex flex-col gap-2 text-sm'
      }
    >
      <p role="status">
        {summary && balance === null ? (
          t(notice, locale)
        ) : (
          <>
            {balanceLabel}: {balance ?? checkout?.unavailable ?? '—'}
          </>
        )}
      </p>
      {!summary &&
        (current ? (
          current.balance === null &&
          (current.denied || remaining === '0') && <p>{t(notice, locale)}</p>
        ) : (
          <p aria-live="polite">{t(notice, locale)}</p>
        ))}
      {remaining !== '0' && current && !current.denied ? (
        <WalletFundingPrompt
          balance={current.balance}
          total={remaining}
          {...(invoiceId ? { returnInvoiceId: invoiceId } : {})}
          staff={staff}
        />
      ) : null}
      <Button
        type="button"
        variant={summary ? 'ghost' : 'outline'}
        size={summary ? 'icon' : 'sm'}
        className={summary ? 'size-11 shrink-0 text-muted-foreground' : undefined}
        aria-label={summary ? refreshLabel : undefined}
        title={summary ? refreshLabel : undefined}
        disabled={!current}
        onClick={() => setRevision((value) => value + 1)}
      >
        {summary ? compactRefreshIcon : refreshLabel}
      </Button>
    </div>
  );
}
