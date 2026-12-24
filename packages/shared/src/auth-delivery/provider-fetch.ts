import { isIP } from 'node:net';
import { Agent } from 'undici';
import { publicLookup } from '@barghsa/telemetry/public-network';

const providerAgent = new Agent({ connect: { lookup: publicLookup } });

/** Callers select the configured provider. Keep the hostname for TLS and check DNS on each new socket. */
export const fetchPublicProvider: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) ||
    /(^|\.)localhost\.?$/.test(url.hostname)
  ) {
    throw new Error('Destination URL is not allowed');
  }
  // Node 24's fetch speaks the Undici 7 dispatcher protocol. Keep streaming,
  // cancellation and the existing response limits in the native fetch callers.
  const options: RequestInit = { ...init, redirect: 'error' };
  Object.assign(options, { dispatcher: providerAgent });
  return fetch(input, options);
};
