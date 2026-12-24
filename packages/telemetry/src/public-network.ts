import { isIP } from 'node:net';
import { promises as dns } from 'node:dns';
import type { LookupFunction } from 'node:net';
/** True when `ip` is a private/reserved address that must not be dialed. */
export function isBlockedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) return isBlockedIpv6(ip);
  // Unparseable input is treated as unsafe rather than connected.
  return true;
}

function isBlockedIpv4(ip: string): boolean {
  const oct = ip.split('.').map(Number);
  if (oct.length !== 4 || oct.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
  const a = oct[0]!;
  const b = oct[1]!;
  const c = oct[2]!;
  // 0.0.0.0/8  – "this network"
  if (a === 0) return true;
  // 10.0.0.0/8 – RFC1918
  if (a === 10) return true;
  // 100.64.0.0/10 – CGNAT
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 – loopback
  if (a === 127) return true;
  // 169.254.0.0/16 – link-local
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 – RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF), 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  // 192.168.0.0/16 – RFC1918
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 – benchmarking
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 – multicast, 240.0.0.0/4 – reserved/broadcast
  if (a >= 224) return true;
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  // IPv4-mapped addresses: unwrap and check the embedded IPv4.
  const mapped = lower.match(/^::ffff:([0-9a-f.]+)$/);
  if (mapped && mapped[1]?.includes('.')) {
    return isBlockedIpv4(mapped[1]);
  }
  const value = ipv6ToBigInt(lower);
  if (value === null) return true;
  // URL parsers can normalize the IPv4 tail to hex. Check the embedded address
  // in IPv4-mapped addresses and the well-known NAT64 prefix (RFC 6052).
  if (value >> 32n === 0xffffn || ipv6InRange(value, '64:ff9b::/96')) {
    const embedded = Number(value & 0xffffffffn);
    return isBlockedIpv4([24, 16, 8, 0].map((shift) => (embedded >>> shift) & 255).join('.'));
  }
  return [
    '::/96', // deprecated IPv4-compatible range, including loopback and unspecified
    '64:ff9b:1::/48', // local-use translation prefix (RFC 8215)
    'fc00::/7', // unique-local
    'fe80::/10', // link-local
    'ff00::/8', // multicast
    '2001:db8::/32', // documentation
  ].some((prefix) => ipv6InRange(value, prefix));
}

/** Expand an IPv6 literal to a 128-bit BigInt, or null when invalid. */
function ipv6ToBigInt(ip: string): bigint | null {
  let s = ip.toLowerCase();
  // Optional trailing IPv4 segment (e.g. ::ffff:192.0.2.1, 2001:db8::1.2.3.4).
  const v4Tail = s.match(/^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4Tail) {
    const parts = (v4Tail[2] as string).split('.').map(Number);
    if (parts.some((o) => o < 0 || o > 255)) return null;
    const hi = ((parts[0] as number) << 8) | (parts[1] as number);
    const lo = ((parts[2] as number) << 8) | (parts[3] as number);
    s = `${v4Tail[1]}${hi.toString(16)}:${lo.toString(16)}`;
  }
  const doubleColon = s.indexOf('::');
  if (doubleColon !== -1) {
    const left = s.slice(0, doubleColon);
    const right = s.slice(doubleColon + 2);
    const leftParts = left ? left.split(':').filter(Boolean) : [];
    const rightParts = right ? right.split(':').filter(Boolean) : [];
    const missing = 8 - leftParts.length - rightParts.length;
    if (missing < 1) return null;
    s = [...leftParts, ...Array<string>(missing).fill('0'), ...rightParts].join(':');
  }
  const groups = s.split(':');
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    value = (value << 16n) | BigInt(parseInt(g, 16));
  }
  return value;
}

function ipv6InRange(value: bigint, prefix: string): boolean {
  const [base, bitsStr] = prefix.split('/') as [string, string];
  const bits = Number(bitsStr);
  const baseValue = ipv6ToBigInt(base);
  if (baseValue === null) return false;
  const mask = bits === 0 ? 0n : ((1n << BigInt(bits)) - 1n) << BigInt(128 - bits);
  return (value & mask) === (baseValue & mask);
}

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
