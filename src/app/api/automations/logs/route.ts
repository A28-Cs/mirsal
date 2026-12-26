// VIORA — Automation execution log API
//   GET /api/automations/logs        -> recent runs (last 100)
//   GET /api/automations/logs?ruleId -> runs for one rule

import { prisma } from '@/lib/prisma';
import { mapAutomationLog } from '@/lib/data/mappers';
import { ok, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  return handle(async () => {
    const url = new URL(req.url);
    const ruleId = url.searchParams.get('ruleId');
    const rows = await prisma.automationLog.findMany({
      where: ruleId ? { ruleId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return ok(rows.map(mapAutomationLog));
  });
}
