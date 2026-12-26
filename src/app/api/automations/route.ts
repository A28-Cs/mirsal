// VIORA — Automation rules collection API
//   GET  /api/automations  -> list all rules (system + custom)
//   POST /api/automations  -> create a new custom rule

import { prisma } from '@/lib/prisma';
import { mapAutomationRule } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { ACTION_MAP } from '@/lib/automation/actions';
import type { AutomationAction, AutomationRule, AutomationTrigger } from '@/types';

export const dynamic = 'force-dynamic';

const VALID_TRIGGERS: AutomationTrigger[] = [
  'booking_created',
  'booking_checked_in',
  'booking_checked_out',
  'booking_cancelled',
  'payment_completed',
  'task_completed',
  'before_checkin',
  'before_checkout',
];

/**
 * Validate the rule's actions against the real action registry.
 *
 * The rule builder checks this client-side, but the API is reachable directly
 * (and by the mobile app), and an unrecognised action type is only discovered
 * at runtime — as a permanent «إجراء غير معروف» line in the automation log,
 * long after whoever created the rule has moved on. Same for a missing
 * required param: the rule saves, fires, and silently does nothing useful.
 */
function validateActions(actions: unknown[]): string | null {
  for (const raw of actions) {
    if (!raw || typeof raw !== 'object') return 'invalid_action';
    const { type, params } = raw as Partial<AutomationAction>;
    if (typeof type !== 'string' || !ACTION_MAP[type]) return 'unknown_action_type';
    const given = (params ?? {}) as Record<string, unknown>;
    for (const spec of ACTION_MAP[type].params) {
      if (!spec.required) continue;
      const v = given[spec.key];
      const filled = typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null;
      if (!filled && spec.default === undefined) return `missing_param:${spec.key}`;
    }
  }
  return null;
}

export async function GET() {
  return handle(async () => {
    const rows = await prisma.automationRule.findMany({
      // Excludes old rows that `adoptLegacyRows` (see whatsapp-case-templates.ts)
      // disabled and marked as superseded by a case-owned `sys_wa_*` rule — kept
      // in the DB so their AutomationLog history survives, but showing them here
      // as a permanently-off duplicate card is just clutter.
      where: { NOT: { description: { contains: 'استُبدلت بـ' } } },
      // System rules first, then by creation time.
      orderBy: [{ isSystem: 'desc' }, { createdAt: 'asc' }],
    });
    return ok(rows.map(mapAutomationRule));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<Partial<AutomationRule>>(req);
    if (!body?.name || !body?.trigger) return fail('missing_fields');
    if (!VALID_TRIGGERS.includes(body.trigger)) return fail('invalid_trigger');
    if (!Array.isArray(body.actions) || body.actions.length === 0) {
      return fail('no_actions');
    }
    const actionError = validateActions(body.actions);
    if (actionError) return fail(actionError);

    const created = await prisma.automationRule.create({
      data: {
        name: body.name,
        description: body.description ?? null,
        trigger: body.trigger,
        enabled: body.enabled ?? true,
        isSystem: false,
        offsetHours: body.offsetHours ?? null,
        actions: body.actions as unknown as object,
        conditions: (body.conditions ?? {}) as unknown as object,
      },
    });
    return ok(mapAutomationRule(created), { status: 201 });
  });
}
