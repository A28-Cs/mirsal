// VIORA — backfill approved CompanyPartnership rows from existing task history
//
// The operator<->executor "partnership" gate (see CompanyPartnership in the
// schema, and the gate in POST /api/tasks + PATCH /api/tasks/[id]) is new:
// every operator/executor pair that has already worked together via existing
// Task rows has NO CompanyPartnership row yet, and would otherwise be fully
// blocked from creating any new cleaning/maintenance task the moment the
// gate goes live. This script grandfathers those pairs in as `approved`,
// bypassing the normal 2-per-type cap (writes directly via Prisma, never
// through the capped POST /api/company-partnerships route) — existing
// working relationships must not break.
//
// Derives the executor company from Task.assignedTo -> User.companyId, NOT
// Task.assigneeCompanyId (that column is declared on the schema but was
// never actually set by any client before this feature — see its doc
// comment on the Task model) — and cross-checks the assignee's role against
// the task's type, skipping any mismatch rather than guessing.
//
// Idempotent: skips any (operatorCompanyId, executorCompanyId, executorType)
// triple that already has a CompanyPartnership row. Safe to re-run.
//
// SEQUENCING: run this AFTER the `add_company_partnerships` migration and
// BEFORE the partnership gate is live in production traffic — shipping the
// gate first would fully block every operator with real task history but no
// partnership row yet.
//
// Run with:  npx tsx prisma/backfill-company-partnerships.ts

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const CLEANING_ROLES = new Set(['cleaning_supervisor', 'cleaning_worker']);
const MAINTENANCE_ROLES = new Set(['maintenance_supervisor', 'maintenance_worker']);

async function main() {
  const tasks = await prisma.task.findMany({
    where: {
      type: { in: ['cleaning', 'maintenance'] },
      assignedTo: { not: null },
      companyId: { not: null },
    },
    select: { companyId: true, assignedTo: true, type: true },
  });
  console.log(`Found ${tasks.length} cleaning/maintenance task(s) with both an operator company and an assignee.`);

  const assigneeIds = Array.from(new Set(tasks.map((t) => t.assignedTo!)));
  const assignees = await prisma.user.findMany({
    where: { id: { in: assigneeIds } },
    select: { id: true, companyId: true, role: true },
  });
  const assigneeById = new Map(assignees.map((u) => [u.id, u]));

  type Pair = { operatorCompanyId: string; executorCompanyId: string; executorType: 'cleaning' | 'maintenance' };
  const pairs = new Map<string, Pair>();
  let skippedNoAssigneeCompany = 0;
  let skippedRoleMismatch = 0;

  for (const t of tasks) {
    const assignee = assigneeById.get(t.assignedTo!);
    if (!assignee?.companyId) {
      skippedNoAssigneeCompany++;
      continue;
    }
    const isCleaningRole = CLEANING_ROLES.has(assignee.role);
    const isMaintenanceRole = MAINTENANCE_ROLES.has(assignee.role);
    if (t.type === 'cleaning' && !isCleaningRole) { skippedRoleMismatch++; continue; }
    if (t.type === 'maintenance' && !isMaintenanceRole) { skippedRoleMismatch++; continue; }

    const key = `${t.companyId}:${assignee.companyId}:${t.type}`;
    pairs.set(key, {
      operatorCompanyId: t.companyId!,
      executorCompanyId: assignee.companyId,
      executorType: t.type as 'cleaning' | 'maintenance',
    });
  }
  console.log(`Distinct operator<->executor pairs to consider: ${pairs.size}.`);

  let created = 0;
  let alreadyExisted = 0;
  let skippedNoOperatorUser = 0;
  const unresolvedOperatorCompanies: string[] = [];

  for (const pair of pairs.values()) {
    const existing = await prisma.companyPartnership.findFirst({
      where: {
        operatorCompanyId: pair.operatorCompanyId,
        executorCompanyId: pair.executorCompanyId,
        executorType: pair.executorType,
      },
    });
    if (existing) { alreadyExisted++; continue; }

    // No real historical request to attribute this to — attribute it to the
    // operator company's own manager (role 'operator'), same convention as
    // every other System-authored row in this schema needing a User FK.
    const operatorUser = await prisma.user.findFirst({
      where: { companyId: pair.operatorCompanyId, role: 'operator' },
    });
    if (!operatorUser) {
      skippedNoOperatorUser++;
      unresolvedOperatorCompanies.push(pair.operatorCompanyId);
      continue;
    }

    await prisma.companyPartnership.create({
      data: {
        operatorCompanyId: pair.operatorCompanyId,
        executorCompanyId: pair.executorCompanyId,
        executorType: pair.executorType,
        status: 'approved',
        requestedById: operatorUser.id,
        respondedById: operatorUser.id,
        respondedAt: new Date(),
        note: 'Grandfathered from existing task history (backfill-company-partnerships.ts)',
        backfilled: true,
      },
    });
    console.log(`  ✓ ${pair.operatorCompanyId} <-> ${pair.executorCompanyId} (${pair.executorType})`);
    created++;
  }

  console.log('');
  console.log(
    `Done. Created: ${created}. Already existed: ${alreadyExisted}. ` +
      `Skipped (assignee had no company): ${skippedNoAssigneeCompany}. ` +
      `Skipped (assignee role didn't match task type): ${skippedRoleMismatch}. ` +
      `Skipped (operator company has no 'operator' user): ${skippedNoOperatorUser}.`,
  );
  if (unresolvedOperatorCompanies.length) {
    console.log('');
    console.log('The following operator companies have task history but no role="operator" user to attribute');
    console.log('a grandfathered partnership to — they will hit the full-block wall on their next cleaning/');
    console.log('maintenance task unless fixed by hand (e.g. via a manual CompanyPartnership row, or by');
    console.log('sending/approving a fresh request through /company-partnerships):');
    for (const id of Array.from(new Set(unresolvedOperatorCompanies))) console.log(`  - ${id}`);
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
