// VIORA — Automation metadata API
//   GET /api/automations/meta -> trigger + action definitions for the builder UI
//
// Exposes the Arabic labels, descriptions, and per-action configurable params so
// the rule builder can render dynamically without hard-coding them client-side.

import { ok, handle } from '@/lib/data/api-helpers';
import { TRIGGER_DEFINITIONS } from '@/lib/automation/triggers';
import { ACTION_DEFINITIONS } from '@/lib/automation/actions';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    return ok({
      triggers: TRIGGER_DEFINITIONS.map((t) => ({
        trigger: t.trigger,
        labelAr: t.labelAr,
        descriptionAr: t.descriptionAr,
        scheduled: t.scheduled,
      })),
      actions: ACTION_DEFINITIONS.map((a) => ({
        type: a.type,
        labelAr: a.labelAr,
        descriptionAr: a.descriptionAr,
        params: a.params,
      })),
    });
  });
}
