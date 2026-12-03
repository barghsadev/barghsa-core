import { useOwnedContractRead } from '../hooks/useOwnedContractRead.js';
import {
  useEffect,
  useRef,
  useState,
  useId,
  type ComponentProps,
  type ReactNode,
  type RefCallback,
} from 'react';
import { Button, FieldLabel } from '@barghsa/ui';
import { contractText } from '@barghsa/i18n/contracts';
import { tContractAuthoring } from '@barghsa/i18n/contract-authoring';
import { useLocale } from '../hooks/useLocale.js';
import { useAccountUser } from '../hooks/useAccountUser.js';
import { useAccountTime } from '../hooks/useAccountTime.js';
import { useProfileContextRevision } from '../lib/profile-context.js';
import { DocumentRequestError } from '../lib/documents.js';
import {
  contractAuthoringOptions,
  type ContractAuthoringChoice,
} from '../lib/contract-authoring-form.js';
import type { ContractFormCoordination } from '../lib/contract-review-signature-form.js';
import { recordEditorField } from './RecordEditorLayout.js';
import { CatalogueChoicePicker } from './CatalogueChoicePicker.js';

const noOrder = 'no-order';
type Props = {
  profileId?: string;
  serviceType?: string;
  value: string;
  onChange: (id: string) => void;
  coordination?: ContractFormCoordination | undefined;
  blocked?: (() => boolean) | undefined;
  onDenied?: (() => void) | undefined;
  onOptions?: ((ids: string[]) => void) | undefined;
  label?: ReactNode;
  onBlur?: () => void;
  ref?: RefCallback<HTMLElement>;
  'aria-invalid'?: boolean | undefined;
} & Pick<ComponentProps<'input'>, 'id' | 'disabled' | 'aria-describedby'>;

export function ContractDraftChoices({
  profileId,
  serviceType,
  value,
  onChange,
  coordination,
  blocked,
  onDenied,
  onOptions,
  label,
  id,
  disabled,
  onBlur,
  ref,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
}: Props) {
  const locale = useLocale(),
    word = (key: string) => contractText(key, locale);
  const actor = useAccountUser(),
    profileRevision = useProfileContextRevision();
  const order = profileId !== undefined,
    fieldId = useId(),
    choiceId = id ?? fieldId + '-choice';
  const time = useAccountTime(locale, order);
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ContractAuthoringChoice[]>([]),
    [next, setNext] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null),
    [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true),
    [failed, setFailed] = useState(false);
  const parentBlocked = !!coordination?.blocked(),
    parentRevision = coordination?.revision?.();
  const owner = JSON.stringify([actor, profileRevision, profileId, serviceType]);
  const scope = JSON.stringify([owner, query, cursor, revision, parentBlocked, parentRevision]);
  const current = useRef(scope);
  current.current = scope;
  const readContract = useOwnedContractRead(actor, profileRevision, profileId, scope);
  const acceptedScope = useRef<string | null>(null),
    rowsRef = useRef(rows),
    selectedProfile = useRef<{ owner: string; row: ContractAuthoringChoice } | null>(null);
  rowsRef.current = rows;
  const callbacks = useRef({ onChange, onOptions, onDenied, blocked, coordination, value });
  callbacks.current = { onChange, onOptions, onDenied, blocked, coordination, value };
  const resultScope = JSON.stringify([owner, query]);
  const available = acceptedScope.current === resultScope;
  useEffect(() => {
    const abort = new AbortController(),
      parentRevision = coordination?.revision?.();
    const fresh = () =>
      !abort.signal.aborted &&
      current.current === scope &&
      parentRevision === callbacks.current.coordination?.revision?.() &&
      !callbacks.current.coordination?.blocked() &&
      !callbacks.current.blocked?.();
    if (parentBlocked || disabled) {
      setBusy(false);
      return () => abort.abort();
    }
    setBusy(true);
    setFailed(false);
    const retainedProfile = () => {
      const cached = selectedProfile.current;
      return !order && cached?.owner === owner && cached.row.id === callbacks.current.value
        ? cached.row.id
        : null;
    };
    const retained = retainedProfile();
    callbacks.current.onOptions?.(retained ? [retained] : []);
    const params = new URLSearchParams(order ? { profileId } : { search: query });
    if (order && serviceType) params.set('serviceType', serviceType);
    if (cursor) params.set('before', cursor);
    const load = () =>
      void readContract<unknown>(`/api/admin/contracts/authoring-options?${params}`, {
        signal: abort.signal,
      })
        .then((result) => {
          if (!fresh()) return;
          const parsed = contractAuthoringOptions(result, order);
          if (!parsed || (parsed.nextBefore === cursor && cursor !== null))
            throw new Error('Invalid authoring options');
          // The list can refresh from the same cursor after the review closes.
          const previous =
            cursor && available
              ? rowsRef.current.slice(0, rowsRef.current.findIndex((row) => row.id === cursor) + 1)
              : [];
          if (parsed.rows.some((row) => previous.some((item) => item.id === row.id)))
            throw new Error('Repeated authoring option');
          const nextRows = [...previous, ...parsed.rows];
          acceptedScope.current = resultScope;
          setRows(nextRows);
          rowsRef.current = nextRows;
          setNext(parsed.nextBefore);
          const ids = nextRows
            .filter((row) => !order || row.serviceType === serviceType)
            .map((row) => row.id);
          const retained = retainedProfile();
          if (retained && !ids.includes(retained)) ids.push(retained);
          callbacks.current.onOptions?.(ids);
        })
        .catch((failure) => {
          if (!fresh()) return;
          acceptedScope.current = null;
          setRows([]);
          setNext(null);
          setFailed(true);
          callbacks.current.onOptions?.([]);
          if (failure instanceof DocumentRequestError && [401, 403, 404].includes(failure.status)) {
            selectedProfile.current = null;
            callbacks.current.onChange('');
            callbacks.current.onDenied?.();
          }
        })
        .finally(() => {
          if (fresh()) setBusy(false);
        });
    const timer = !order && query && !cursor ? window.setTimeout(load, 250) : undefined;
    if (timer === undefined) load();
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [scope, disabled, readContract]);
  function locked() {
    return disabled || callbacks.current.blocked?.() || callbacks.current.coordination?.blocked();
  }
  function searchProfiles(input: string) {
    if (locked()) return;
    const nextQuery = input.trim().slice(0, 100);
    if (nextQuery === query) return;
    setCursor(null);
    setQuery(nextQuery);
  }
  const choices = (available ? rows : []).filter(
    (row) => !order || row.serviceType === serviceType
  );
  const orderDetails = (row: ContractAuthoringChoice) => {
    const reference = `\u2066…${row.id.slice(-8)}\u2069`;
    return row.createdAt && time.status === 'ready'
      ? `${time.format(row.createdAt, { dateStyle: 'short' })} · ${reference}`
      : reference;
  };
  const orderTitle = (row: ContractAuthoringChoice) =>
    row.productTitle?.[locale]?.trim() ||
    row.productTitle?.[locale === 'fa' ? 'en' : 'fa']?.trim() ||
    word(row.serviceType!);
  const toOption = (row: ContractAuthoringChoice) => {
    const detail = order
      ? orderDetails(row)
      : `${word(row.profileType === 'LEGAL' ? 'draftLegal' : 'draftIndividual')} · \u2066…${row.id.slice(-8)}\u2069`;
    return {
      id: row.id,
      title: order ? orderTitle(row) : row.title || word('draftUnnamedProfile'),
      detail,
      searchText: `${row.id} ${row.createdAt?.slice(0, 10) ?? ''} ${detail}`,
    };
  };
  const options = choices.map(toOption);
  const cached = selectedProfile.current;
  const selectedOption =
    !order && cached?.owner === owner && cached.row.id === value ? toOption(cached.row) : undefined;
  const selectedDetail = (options.find((option) => option.id === value) ?? selectedOption)?.detail;
  const selectedInfoId = fieldId + '-selected-info';
  const copy = (key: string) => tContractAuthoring(key, locale);
  return (
    <div className={order ? 'min-w-0' : 'min-w-0 max-w-lg'}>
      <div className={recordEditorField}>
        {label ?? (
          <FieldLabel htmlFor={choiceId}>{word(order ? 'draftOrder' : 'draftProfile')}</FieldLabel>
        )}
        <CatalogueChoicePicker
          id={choiceId}
          field={{ ...(ref && { ref }), ...(onBlur && { onBlur }) }}
          locale={locale}
          required={!order}
          aria-invalid={invalid}
          aria-describedby={
            [describedBy, selectedDetail && selectedInfoId].filter(Boolean).join(' ') || undefined
          }
          options={order ? [{ id: noOrder, title: word('draftNoOrder') }, ...options] : options}
          selected={order ? (available ? value || noOrder : '') : value}
          disabled={!!disabled || parentBlocked || (order && (busy || failed || !available))}
          remoteSearch={
            order
              ? undefined
              : {
                  query,
                  onQueryChange: searchProfiles,
                  selectedOption,
                  status: failed
                    ? word('draftOptionsError')
                    : busy || !available
                      ? word('loading')
                      : undefined,
                  maxLength: 100,
                }
          }
          labels={{
            search: copy(order ? 'orderFind' : 'profileFind'),
            noMatches: copy(
              order ? (next ? 'orderFindMore' : 'orderNoMatches') : 'profileNoMatches'
            ),
            empty: order ? word('draftNoMatches') : copy('profileNoMatches'),
            unavailable: copy(order ? 'orderInvalid' : 'profileInvalid'),
          }}
          onChange={(id) => {
            const selected = id === noOrder ? '' : id;
            if (locked() || !available || busy || selected === value) return;
            const row = rowsRef.current.find(
              (row) => row.id === selected && (!order || row.serviceType === serviceType)
            );
            if (selected && !row) return;
            if (!order && row) selectedProfile.current = { owner, row };
            callbacks.current.onChange(selected);
          }}
        />
        {selectedDetail && (
          <p id={selectedInfoId} className="text-xs text-muted-foreground">
            {selectedDetail}
          </p>
        )}
        {busy && (
          <p role="status" className={order ? 'text-sm text-muted-foreground' : 'sr-only'}>
            {word('loading')}
          </p>
        )}
        {failed && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert">{word('draftOptionsError')}</p>
            <Button
              type="button"
              variant="outline"
              disabled={!!disabled || !!coordination?.blocked()}
              onClick={() => {
                if (!locked()) setRevision((n) => n + 1);
              }}
            >
              {word('refresh')}
            </Button>
          </div>
        )}
        {order && !busy && !failed && !choices.length && !next && (
          <p className="text-sm text-muted-foreground">
            {tContractAuthoring('noOrdersForService', locale)}
          </p>
        )}
        {next && available && !failed && (
          <Button
            className="self-start"
            type="button"
            variant="outline"
            disabled={busy || !!disabled || !!coordination?.blocked()}
            onClick={() => {
              if (locked()) return;
              if (cursor === next) setRevision((n) => n + 1);
              else setCursor(next);
            }}
          >
            {copy(order ? 'moreOrders' : 'moreProfiles')}
          </Button>
        )}
      </div>
    </div>
  );
}
