// VIORA — WhatsApp gateway status proxy
//   GET  /api/whatsapp/status  -> configured provider + (for wwebjs/WaslaTech)
//                                 its live connection state and pairing QR
//   POST /api/whatsapp/status  -> { action: 'start' } — starts the WaslaTech
//                                 device session (must be called once before
//                                 a QR becomes available), admin-only
//                              -> { action: 'reset' } — unpairs the WaslaTech
//                                 device (clears the WhatsApp session) so a
//                                 fresh QR can be scanned with a different
//                                 phone number, admin-only
//
// Resolved through resolveWhatsAppProvider() (DB override > env) so this
// reflects the SAME provider that would actually be used to send — not the
// stale env-only registry. The browser never talks to the gateway directly;
// this proxy keeps the gateway token server-side.

import { resolveWhatsAppProvider } from '@/lib/messages/provider';
import {
  WwebjsWhatsAppProvider,
  WaslaTechWhatsAppProvider,
} from '@/lib/messages/providers/whatsapp';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getSessionUser } from '@/lib/auth/session';
import { getRequestScope } from '@/lib/auth/scope';

export const dynamic = 'force-dynamic';

async function statusPayload() {
  const provider = await resolveWhatsAppProvider();
  const base = {
    provider: provider.name,
    live: provider.live,
  };

  if (provider instanceof WwebjsWhatsAppProvider || provider instanceof WaslaTechWhatsAppProvider) {
    const g = await provider.getGatewayStatus();
    return {
      ...base,
      reachable: g.reachable,
      status: g.status ?? 'unknown',
      ready: g.ready ?? false,
      info: g.info ?? null,
      qr: g.qr ?? null,
    };
  }

  // Mock/unconfigured provider: nothing to connect to.
  return {
    ...base,
    reachable: provider.live,
    status: provider.name,
    ready: false,
    info: null,
    qr: null,
  };
}

export async function GET() {
  return handle(async () => {
    const user = await getSessionUser();
    // Only authenticated staff can see the gateway/QR.
    if (!user) return ok({ provider: 'mock', live: false, reachable: false });

    return ok(await statusPayload());
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{ action?: string }>(req);
    if (body?.action !== 'start' && body?.action !== 'reset') return fail('unsupported_action');

    const provider = await resolveWhatsAppProvider();
    if (!(provider instanceof WaslaTechWhatsAppProvider)) {
      return fail('not_waslatech', 409);
    }

    if (body.action === 'reset') {
      const reset = await provider.resetDevice();
      if (!reset) return fail('reset_failed', 502);
      return ok(await statusPayload());
    }

    const started = await provider.startDevice();
    if (!started) return fail('start_failed', 502);

    // Starting doesn't instantly return a QR — the gateway needs a moment to
    // spin up the session before it has one to hand back.
    return ok(await statusPayload());
  });
}
