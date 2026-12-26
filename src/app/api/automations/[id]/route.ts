// VIORA — Single automation rule API
//   PATCH  /api/automations/:id  -> toggle enabled / edit (custom rules only for content)
//   DELETE /api/automations/:id  -> delete (custom rules only; system rules are protected)

import { prisma } from '@/lib/prisma';
import { mapAutomationRule } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import type { AutomationRule } from '@/types';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const body = await parseBody<Partial<AutomationRule>>(req);
    if (!body) return fail('invalid_body');

    const current = await prisma.automationRule.findUnique({ where: { id } });
    if (!current) return fail('not_found', 404);

    // System rules can only be toggled on/off — their definition is protected.
    const isSystem = current.isSystem;

    const updated = await prisma.automationRule.update({
      where: { id },
      data: {
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(!isSystem && body.name !== undefined ? { name: body.name } : {}),
        ...(!isSystem && body.description !== undefined ? { description: body.description } : {}),
        ...(!isSystem && body.trigger !== undefined ? { trigger: body.trigger } : {}),
        ...(!isSystem && body.offsetHours !== undefined ? { offsetHours: body.offsetHours } : {}),
        ...(!isSystem && body.actions !== undefined ? { actions: body.actions as unknown as object } : {}),
        ...(!isSystem && body.conditions !== undefined ? { conditions: body.conditions as unknown as object } : {}),
      },
    });
    return ok(mapAutomationRule(updated));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { id } = await params;
    const current = await prisma.automationRule.findUnique({ where: { id } });
    if (!current) return fail('not_found', 404);
    if (current.isSystem) return fail('cannot_delete_system_rule', 403);

    await prisma.automationRule.delete({ where: { id } });
    return ok({ id });
  });
}
