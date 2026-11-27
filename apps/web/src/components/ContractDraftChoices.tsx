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
import { Button, Field, FieldLabel, Input } from '@barghsa/ui';
import { ChevronDown } from 'lucide-react';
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
import { recordEditorField, recordEditorGrid } from './RecordEditorLayout.js';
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
  const [search, setSearch] = useState(''),
    [query, setQuery] = useState('');
  const [rows, setRows] = useState<ContractAuthoringChoice[]>([]),
    [next, setNext] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null),
    [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true),
    [failed, setFailed] = useState(false);
  const parentBlocked = !!coordination?.blocked(),
    parentRevision = coordination?.revision?.();
  const scope = JSON.stringify([
    actor,
    profileRevision,
    profileId,
    serviceType,
    query,
    cursor,
    revision,
    parentBlocked,
    parentRevision,
  ]);
  const current = useRef(scope);
  current.current = scope;
  const readContract = useOwnedContractRead(actor, profileRevision, profileId, scope);
  const acceptedScope = useRef<string | null>(null),
    rowsRef = useRef(rows);
  rowsRef.current = rows;
  const callbacks = useRef({ onChange, onOptions, onDenied, blocked, coordination });
  callbacks.current = { onChange, onOptions, onDenied, blocked, coordination };
  const available =
    acceptedScope.current ===
    JSON.stringify([actor, profileRevision, profileId, serviceType, query]);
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
    callbacks.current.onOptions?.([]);
    const params = new URLSearchParams(order ? { profileId } : { search: query });
    if (order && serviceType) params.set('serviceType', serviceType);
    if (cursor) params.set('before', cursor);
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
        acceptedScope.current = JSON.stringify([
          actor,
          profileRevision,
          profileId,
          serviceType,
          query,
        ]);
        setRows(nextRows);
        rowsRef.current = nextRows;
        setNext(parsed.nextBefore);
        callbacks.current.onOptions?.(
          nextRows.filter((row) => !order || row.serviceType === serviceType).map((row) => row.id)
        );
      })
      .catch((failure) => {
        if (!fresh()) return;
        acceptedScope.current = null;
        setRows([]);
        setNext(null);
        setFailed(true);
        callbacks.current.onOptions?.([]);
        if (failure instanceof DocumentRequestError && [401, 403, 404].includes(failure.status)) {
          callbacks.current.onChange('');
          callbacks.current.onDenied?.();
        }
      })
      .finally(() => {
        if (fresh()) setBusy(false);
      });
    return () => abort.abort();
  }, [scope, disabled, readContract]);
  function locked() {
    return disabled || callbacks.current.blocked?.() || callbacks.current.coordination?.blocked();
  }
  function submitSearch() {
    if (locked()) return;
    callbacks.current.onChange('');
    callbacks.current.onOptions?.([]);
    acceptedScope.current = null;
    setRows([]);
    setNext(null);
    setCursor(null);
    setQuery(search.trim());
    setRevision((n) => n + 1);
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
  const options = choices.map((row) => {
    const detail = order
      ? orderDetails(row)
      : `${word(row.profileType === 'LEGAL' ? 'draftLegal' : 'draftIndividual')} · \u2066…${row.id.slice(-8)}\u2069`;
    return {
      id: row.id,
      title: order ? orderTitle(row) : row.title || word('draftUnnamedProfile'),
      detail,
      searchText: `${row.id} ${row.createdAt?.slice(0, 10) ?? ''} ${detail}`,
    };
  });
  const selectedDetail = options.find((option) => option.id === value)?.detail;
  const selectedInfoId = fieldId + '-selected-info';
  const copy = (key: string) => tContractAuthoring(key, locale);
  return (
    <div className={order ? 'min-w-0' : recordEditorGrid}>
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
          selected={available ? value || (order ? noOrder : '') : ''}
          disabled={busy || failed || !available || !!disabled || parentBlocked}
          labels={{
            search: copy(order ? 'orderFind' : 'profileFind'),
            noMatches: copy(
              order ? (next ? 'orderFindMore' : 'orderNoMatches') : 'profileFindMore'
            ),
            empty: word('draftNoMatches'),
            unavailable: copy(order ? 'orderInvalid' : 'profileInvalid'),
          }}
          onChange={(id) => {
            const selected = id === noOrder ? '' : id;
            if (
              !locked() &&
              available &&
              selected !== value &&
              (!selected ||
                rowsRef.current.some(
                  (row) => row.id === selected && (!order || row.serviceType === serviceType)
                ))
            )
              callbacks.current.onChange(selected);
          }}
        />
        {selectedDetail && (
          <p id={selectedInfoId} className="text-xs text-muted-foreground">
            {selectedDetail}
          </p>
        )}
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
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
        {!busy && !failed && !choices.length && (!order || !next) && (
          <p className="text-sm text-muted-foreground">
            {order ? tContractAuthoring('noOrdersForService', locale) : word('draftNoMatches')}
          </p>
        )}
        {next && !failed && (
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
            {order ? tContractAuthoring('moreOrders', locale) : word('next')}
          </Button>
        )}
      </div>
      {!order && (
        <details className="group min-w-0 sm:mt-6">
          <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary hover:underline [&::-webkit-details-marker]:hidden">
            {copy('searchAllProfiles')}
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <Field className="min-w-0 gap-1 pb-1">
            <FieldLabel htmlFor={fieldId + '-search'}>{word('draftSearchProfiles')}</FieldLabel>
            <div className="flex min-w-0 items-center gap-2">
              <Input
                id={fieldId + '-search'}
                value={search}
                maxLength={100}
                className="min-w-0"
                disabled={!!disabled || parentBlocked}
                placeholder={copy('profileExample')}
                onChange={(event) => {
                  if (!locked()) setSearch(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  submitSearch();
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!!disabled || parentBlocked}
                onClick={submitSearch}
              >
                {word('draftSearch')}
              </Button>
            </div>
          </Field>
        </details>
      )}
    </div>
  );
}
