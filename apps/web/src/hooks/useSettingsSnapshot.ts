import { useCallback, useEffect, useState } from 'react';
import { useCatalogueResource, useCatalogueScope } from './useCatalogueResource.js';

/** Keep local settings drafts until a verified receipt or a decision about a fresh snapshot. */
export function useSettingsSnapshot<View>(
  path: string,
  validate: (value: unknown) => value is View,
  basis: (value: View) => string,
  reset: (value: View | null) => void,
  withdraw: () => void,
  onReadDenied?: (status?: 401 | 403) => void
) {
  const [{ accepted, changed }, setSnapshot] = useState<{
    accepted: View | null;
    changed: boolean;
  }>({
    accepted: null,
    changed: false,
  });
  const [requiredRead, setRequiredRead] = useState<number | null>(null);
  const clear = useCallback(() => {
    withdraw();
    setSnapshot({ accepted: null, changed: false });
    reset(null);
    setRequiredRead(null);
  }, [reset, withdraw]);
  const scope = useCatalogueScope(clear);
  const { deny } = scope;
  const denyRead = useCallback(
    (status?: 401 | 403) => {
      deny(status);
      onReadDenied?.(status);
    },
    [deny, onReadDenied]
  );
  const resource = useCatalogueResource({ ...scope, deny: denyRead }, path, validate);
  const denyCommand = useCallback(
    (status?: 401 | 403) => {
      if (status === 401) denyRead(status);
      else deny(status);
    },
    [deny, denyRead]
  );
  const { data, loading, error, readAttempt } = resource;
  const uncertain = requiredRead !== null;
  const recovered = requiredRead !== null && readAttempt !== null && readAttempt >= requiredRead;
  const ready =
    !scope.denied &&
    !loading &&
    !error &&
    data !== null &&
    accepted !== null &&
    basis(data) === basis(accepted);
  useEffect(() => {
    if (!data || data === accepted || loading || error) return;
    const revisionChanged = accepted !== null && basis(accepted) !== basis(data);
    if (!accepted) reset(data);
    if (revisionChanged) withdraw();
    setSnapshot({ accepted: data, changed: changed || revisionChanged });
  }, [accepted, changed, data, loading, error, basis, reset, withdraw]);
  function applySaved(apply: (value: View) => void) {
    if (!ready || !data || (uncertain && !recovered)) return;
    withdraw();
    apply(data);
    setSnapshot({ accepted: data, changed: false });
    setRequiredRead(null);
  }
  function unconfirmed() {
    setRequiredRead(resource.retry());
  }
  function accept(value: View) {
    if (!resource.accept(value)) return false;
    setSnapshot({ accepted: value, changed: false });
    reset(value);
    setRequiredRead(null);
    return true;
  }
  function refresh() {
    if (scope.denied) scope.recover();
    else resource.retry();
  }
  return {
    scope,
    denyCommand,
    resource,
    current: data,
    hydrated: accepted !== null,
    ready,
    changed,
    uncertain,
    recovered,
    resetSaved: () => applySaved(reset),
    keepDraft: (apply: (value: View) => void) => {
      if (changed && !uncertain) applySaved(apply);
    },
    unconfirmed,
    accept,
    refresh,
  };
}
