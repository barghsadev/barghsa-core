export type AddressReturn =
  | '/electricity/orders/new'
  | '/electricity/orders/new/advanced'
  | '/solar/requests/new'
  | '/savings/orders/new';

declare module '@tanstack/react-router' {
  interface HistoryState {
    savedOrderAddress?: { profileId: string; id: string };
    savingAddressResume?: {
      profileId: string;
      planId: string;
      hardwareId: string;
      documentId: string;
    };
    savingRevisionAddress?: { key: string; orderId: string };
  }
}

export function addressReturnSearch(search: Record<string, unknown>): { returnTo?: AddressReturn } {
  const path =
    search.returnTo === '/electricity/advanced'
      ? '/electricity/orders/new/advanced'
      : search.returnTo;
  return path === '/electricity/orders/new' ||
    path === '/electricity/orders/new/advanced' ||
    path === '/solar/requests/new' ||
    path === '/savings/orders/new'
    ? { returnTo: path }
    : {};
}
