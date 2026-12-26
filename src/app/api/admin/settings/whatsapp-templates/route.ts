// VIORA — Per-case WhatsApp message templates (admin only)
//   GET /api/admin/settings/whatsapp-templates       -> all 5 case templates
//   PUT /api/admin/settings/whatsapp-templates        -> update one case { case, enabled, body, offsetHours? }
//
// Each case is backed by a hidden `isSystem` AutomationRule (see
// src/lib/messages/whatsapp-case-templates.ts) — actual sending goes through
// the existing automation engine, this route only manages the message text /
// enabled flag / reminder offset per case.

import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import {
  getWhatsAppCaseTemplates,
  setWhatsAppCaseTemplate,
  InvalidWhatsAppCaseTemplateError,
  type WhatsAppCaseKey,
} from '@/lib/messages/whatsapp-case-templates';

export const dynamic = 'force-dynamic';

const VALID_KEYS: WhatsAppCaseKey[] = [
  'booking_confirmed',
  'booking_cancelled',
  'payment_received',
  'checkin_reminder',
  'checkout_reminder',
];

function isCaseKey(v: unknown): v is WhatsAppCaseKey {
  return typeof v === 'string' && (VALID_KEYS as string[]).includes(v);
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const templates = await getWhatsAppCaseTemplates();
    return ok({ templates });
  });
}

export async function PUT(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const body = await parseBody<{
      case?: string;
      enabled?: boolean;
      body?: string;
      offsetHours?: number;
    }>(req);
    if (!body) return fail('invalid_input');
    if (!isCaseKey(body.case)) return fail('invalid_case');
    if (typeof body.enabled !== 'boolean') return fail('invalid_enabled');
    if (typeof body.body !== 'string') return fail('invalid_body');

    try {
      const template = await setWhatsAppCaseTemplate(body.case, {
        enabled: body.enabled,
        body: body.body,
        offsetHours: typeof body.offsetHours === 'number' ? body.offsetHours : undefined,
      });
      return ok({ template });
    } catch (e) {
      if (e instanceof InvalidWhatsAppCaseTemplateError) {
        return fail('invalid_template', 400, { message: e.message });
      }
      throw e;
    }
  });
}
