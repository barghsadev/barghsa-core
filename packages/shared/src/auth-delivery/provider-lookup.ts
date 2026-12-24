import { promises as dns } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { isBlockedIp } from './smtp-network-guard.js';

/** Hand the socket only the answers checked here. Reject mixed public/private sets. */
export const publicLookup: LookupFunction = (hostname, lookupOptions, callback) => {
  void dns.lookup(hostname, { all: true, verbatim: true }).then(
    (addresses) => {
      if (!addresses.length || addresses.some(({ address }) => isBlockedIp(address))) {
        callback(new Error('Destination host is not allowed'), '', 4);
        return;
      }
      if (lookupOptions.all) callback(null, addresses);
      else callback(null, addresses[0]!.address, addresses[0]!.family);
    },
    () => callback(new Error('Destination host could not be resolved'), '', 4)
  );
};
