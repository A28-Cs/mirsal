// VIORA — outbound feed-URL guard (SSRF defence).
//
// The channel-sync endpoints fetch a URL supplied by the caller. Without a
// guard that turns the server into a proxy for anything reachable from inside
// the deployment: cloud metadata (169.254.169.254), container-local admin
// ports, private RFC 1918 services, and `file:`/`gopher:`-style scheme abuse.
//
// `assertSafeFeedUrl` is the single gate every fetch of a caller-supplied feed
// URL must pass. It is deliberately fail-closed: anything it cannot positively
// classify as a public, plain-HTTP(S) destination is rejected.
//
// LIMITATION (documented, accepted): resolving DNS here and fetching a moment
// later leaves a TOCTOU window for a DNS-rebinding attacker. Closing it fully
// requires pinning the resolved address into the connection (a custom
// undici Agent with a `lookup` hook). The literal + resolution checks below
// stop every non-rebinding case, which is the realistic threat for a channel
// feed URL a tenant pastes into the UI.

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export interface FeedUrlCheck {
  ok: boolean;
  /** Arabic, safe to surface to the user. */
  error?: string;
  /** The validated URL, only present when ok. */
  url?: URL;
}

/** Allow the guard to be relaxed for local development against a LAN feed. */
function allowPrivateHosts(): boolean {
  return process.env.CHANNEL_ALLOW_PRIVATE_FEEDS === 'true';
}

/** Expand an IPv4 dotted quad into its 32-bit integer, or null. */
function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out = out * 256 + n;
  }
  return out;
}

/** Is this IPv4 address outside the publicly routable space? */
function isBlockedIPv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true; // unparseable -> fail closed
  const inRange = (cidrStart: string, bits: number) => {
    const start = ipv4ToInt(cidrStart)!;
    const mask = bits === 0 ? 0 : (-1 << (32 - bits)) >>> 0;
    return (n & mask) === (start & mask);
  };
  return (
    inRange('0.0.0.0', 8) || // "this network"
    inRange('10.0.0.0', 8) || // RFC 1918
    inRange('100.64.0.0', 10) || // CGNAT
    inRange('127.0.0.0', 8) || // loopback
    inRange('169.254.0.0', 16) || // link-local — CLOUD METADATA
    inRange('172.16.0.0', 12) || // RFC 1918
    inRange('192.0.0.0', 24) || // IETF protocol assignments
    inRange('192.0.2.0', 24) || // TEST-NET-1
    inRange('192.168.0.0', 16) || // RFC 1918
    inRange('198.18.0.0', 15) || // benchmarking
    inRange('198.51.100.0', 24) || // TEST-NET-2
    inRange('203.0.113.0', 24) || // TEST-NET-3
    inRange('224.0.0.0', 4) || // multicast
    inRange('240.0.0.0', 4) // reserved + broadcast
  );
}

/** Is this IPv6 address outside the publicly routable space? */
function isBlockedIPv6(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];

  // IPv4-mapped (::ffff:10.0.0.1) and IPv4-compatible forms defer to the v4 rules.
  const mapped = ip.match(/^::(?:ffff:(?:0{1,4}:)?)?(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return isBlockedIPv4(mapped[1]);

  if (ip === '::' || ip === '::1') return true; // unspecified / loopback
  if (/^f[cd][0-9a-f]{2}:/.test(ip)) return true; // fc00::/7 unique-local
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true; // fe80::/10 link-local
  if (/^ff[0-9a-f]{2}:/.test(ip)) return true; // ff00::/8 multicast
  if (/^64:ff9b:/.test(ip)) return true; // NAT64 — can reach v4 private space
  return false;
}

/** Reject any address that is not publicly routable. */
export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isBlockedIPv4(ip);
  if (family === 6) return isBlockedIPv6(ip);
  return true; // not an IP at all -> fail closed
}

/**
 * Validate a caller-supplied channel feed URL.
 *
 * Rejects: non-HTTP(S) schemes, embedded credentials, non-standard ports,
 * and any host that is — or resolves to — a non-public address.
 */
export async function assertSafeFeedUrl(raw: string): Promise<FeedUrlCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'رابط iCal غير صالح' };
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    return { ok: false, error: 'يجب أن يبدأ الرابط بـ http أو https' };
  }

  // Credentials in the URL are never legitimate for a public calendar feed and
  // would be forwarded to whatever host we resolve to.
  if (url.username || url.password) {
    return { ok: false, error: 'الرابط لا يجب أن يحتوي على بيانات دخول' };
  }

  // Restrict to the standard web ports so the fetch can't be aimed at an
  // internal admin/database port that happens to be publicly bound.
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  if (!['80', '443', '8080', '8443'].includes(port)) {
    return { ok: false, error: 'منفذ غير مسموح به في رابط التقويم' };
  }

  if (allowPrivateHosts()) return { ok: true, url };

  const host = url.hostname.replace(/^\[|\]$/g, '');

  // Literal IP: check directly, no DNS involved.
  if (isIP(host)) {
    return isBlockedAddress(host)
      ? { ok: false, error: 'الرابط يشير إلى عنوان داخلي غير مسموح به' }
      : { ok: true, url };
  }

  // `localhost` and friends never resolve publicly.
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.home\.arpa)$/i.test(host)) {
    return { ok: false, error: 'الرابط يشير إلى عنوان داخلي غير مسموح به' };
  }

  // Resolve and verify EVERY address the name maps to — a hostname with both a
  // public and a private A record must not slip through.
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return { ok: false, error: 'تعذّر التحقق من عنوان القناة' };
  }
  if (addresses.length === 0) {
    return { ok: false, error: 'تعذّر التحقق من عنوان القناة' };
  }
  if (addresses.some((a) => isBlockedAddress(a.address))) {
    return { ok: false, error: 'الرابط يشير إلى عنوان داخلي غير مسموح به' };
  }

  return { ok: true, url };
}
