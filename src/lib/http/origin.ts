// VIORA — resolve the public-facing origin (scheme + host) for a request.
//
// Payment links must point at the URL the user can actually open (the public
// preview/production host), not the internal localhost the server binds to.
// Priority:
//   1. APP_BASE_URL (explicit production base, e.g. https://app.viora.sa)
//   2. forwarded host/proto headers set by reverse proxies / preview hosts
//   3. the raw request origin as a last resort
//
// Extracted from the booking-payments route so the subscription flow reuses
// the exact same logic.

export function resolvePublicOrigin(req: Request): string {
  const fwdHost =
    req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  const isLocal =
    fwdHost.includes('localhost') ||
    fwdHost.startsWith('127.') ||
    fwdHost.startsWith('0.0.0.0');
  // Public hosts are always served over https here; only local dev uses http.
  const fwdProto = isLocal
    ? req.headers.get('x-forwarded-proto') || 'http'
    : 'https';
  const headerOrigin = fwdHost ? `${fwdProto}://${fwdHost}` : '';
  let origin = '';
  try {
    origin =
      process.env.APP_BASE_URL || headerOrigin || new URL(req.url).origin || '';
  } catch {
    origin = process.env.APP_BASE_URL || headerOrigin || '';
  }
  return origin;
}
