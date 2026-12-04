import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { awaitWithTimeout } from './shared-abortable-cache.js';

export const DNS_LOOKUP_TIMEOUT_MS = 12_000;

export type AddressLookup = (
  hostname: string,
) => Promise<ReadonlyArray<{ address: string; family: number }>>;

function ipv4ToNumber(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;

  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value * 256 + octet) >>> 0;
  }
  return value;
}

function ipv4InRange(address: string, network: string, prefix: number): boolean {
  const value = ipv4ToNumber(address);
  const networkValue = ipv4ToNumber(network);
  if (value === null || networkValue === null) return true;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (networkValue & mask);
}

function parseIpv6(address: string): bigint | null {
  let normalized = address.toLowerCase().split('%')[0] ?? '';
  if (normalized.includes('.')) {
    const separator = normalized.lastIndexOf(':');
    const embedded = normalized.slice(separator + 1);
    const ipv4 = ipv4ToNumber(embedded);
    if (ipv4 === null) return null;
    const upper = ((ipv4 >>> 16) & 0xffff).toString(16);
    const lower = (ipv4 & 0xffff).toString(16);
    normalized = `${normalized.slice(0, separator + 1)}${upper}:${lower}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;

  const groups = [...left, ...Array.from({ length: missing }, () => '0'), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[\da-f]{1,4}$/.test(group))) return null;
  return groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n);
}

function ipv6InRange(addressValue: bigint, network: string, prefix: number): boolean {
  const networkValue = parseIpv6(network);
  if (networkValue === null) return true;
  const shift = BigInt(128 - prefix);
  return addressValue >> shift === networkValue >> shift;
}

/** Return true for addresses that are not globally routable unicast targets. */
export function isBlockedIpAddress(address: string): boolean {
  const ipVersion = isIP(address);
  if (ipVersion === 4) {
    return [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10],
      ['127.0.0.0', 8],
      ['169.254.0.0', 16],
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.88.99.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['198.51.100.0', 24],
      ['203.0.113.0', 24],
      ['224.0.0.0', 4],
      ['240.0.0.0', 4],
    ].some(([network, prefix]) => ipv4InRange(address, network as string, prefix as number));
  }

  if (ipVersion !== 6) return true;
  const value = parseIpv6(address);
  if (value === null) return true;

  if (ipv6InRange(value, '::ffff:0:0', 96)) {
    const embedded = Number(value & 0xffffffffn);
    const mappedIpv4 = [24, 16, 8, 0].map((shift) => (embedded >>> shift) & 255).join('.');
    return isBlockedIpAddress(mappedIpv4);
  }

  // Only global unicast IPv6 is allowed. Exclude special-purpose, transition,
  // and documentation ranges even when they fall inside 2000::/3.
  return (
    !ipv6InRange(value, '2000::', 3) ||
    ipv6InRange(value, '2001::', 23) ||
    ipv6InRange(value, '2001:db8::', 32) ||
    ipv6InRange(value, '2002::', 16) ||
    ipv6InRange(value, '3fff::', 20) ||
    ipv6InRange(value, '64:ff9b::', 96) ||
    ipv6InRange(value, '64:ff9b:1::', 48)
  );
}

const blockedHostSuffixes = ['.localhost', '.local', '.internal', '.lan'];

/** Validate the URL and every DNS answer, failing closed on lookup errors. */
export async function isSafeCrawlUrl(
  rawUrl: string,
  addressLookup: AddressLookup = (hostname) => lookup(hostname, { all: true, verbatim: true }),
  timeoutMs = DNS_LOOKUP_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  const allowedPort =
    !url.port ||
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443');
  if (!allowedPort) return false;
  const hostname = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    (!hostname.includes('.') && isIP(hostname) === 0) ||
    blockedHostSuffixes.some((suffix) => hostname.endsWith(suffix))
  ) {
    return false;
  }

  if (isIP(hostname)) return !isBlockedIpAddress(hostname);

  try {
    if (signal?.aborted)
      throw signal.reason ?? new DOMException('Research cancelled', 'AbortError');
    const addresses = await awaitWithTimeout(addressLookup(hostname), timeoutMs, signal);
    return addresses.length > 0 && addresses.every(({ address }) => !isBlockedIpAddress(address));
  } catch {
    if (signal?.aborted)
      throw signal.reason ?? new DOMException('Research cancelled', 'AbortError');
    return false;
  }
}
