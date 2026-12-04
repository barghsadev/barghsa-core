import type { HistoryState } from '@tanstack/react-router';

export function takeSavedOrderAddress(profileId: string, addresses: readonly { id: string }[]) {
  const state = window.history.state as HistoryState | null;
  if (!state?.savedOrderAddress) return undefined;
  const { savedOrderAddress, ...remaining } = state;
  window.history.replaceState(remaining, '');
  return savedOrderAddress.profileId === profileId &&
    addresses.some(({ id }) => id === savedOrderAddress.id)
    ? savedOrderAddress.id
    : undefined;
}

let savingAddressDocumentId: string | undefined;

export function savingAddressResumeState(profileId: string, planId: string, hardwareId: string) {
  savingAddressDocumentId ??= crypto.randomUUID();
  return {
    savingAddressResume: { profileId, planId, hardwareId, documentId: savingAddressDocumentId },
  };
}

export function takeSavingAddressResume() {
  const state = window.history.state as HistoryState | null;
  if (!state?.savingAddressResume) return undefined;
  const { savingAddressResume, ...remaining } = state;
  window.history.replaceState(remaining, '');
  // A reload keeps history state but starts a new checkout session.
  return savingAddressDocumentId && savingAddressResume.documentId === savingAddressDocumentId
    ? savingAddressResume
    : undefined;
}
