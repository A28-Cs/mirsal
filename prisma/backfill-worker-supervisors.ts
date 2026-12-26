// VIORA — backfill User.supervisorId for pre-existing workers (idempotent)
//
// The `supervisorId` column is new: every cleaning_worker/maintenance_worker
// row created before this migration has `supervisorId = null`. Distribution
// (canDistribute / DistributeTaskModal / PATCH /api/tasks/[id]) is now scoped
// by supervisorId instead of the shared companyId, so an un-backfilled worker
// would become invisible to every supervisor in their company.
//
// For each worker with no supervisor yet, this picks the oldest ACTIVE user
// in the same company whose role is the matching supervisor role
// (cleaning_worker -> cleaning_supervisor, maintenance_worker ->
// maintenance_supervisor) and assigns it. Workers with no company, or whose
// company has no matching supervisor, are left alone and reported so an admin
// can fix them by hand (e.g. via the users page "supervisor" picker).
//
// Safe to re-run: only ever touches rows where supervisorId is still null.
//
// Run with:  npx tsx prisma/backfill-worker-supervisors.ts

import { PrismaClient } from '@prisma/client';
import { supervisorRoleForWorkerRole } from '../src/lib/auth/assignable-roles';

const prisma = new PrismaClient();

async function main() {
  const workers = await prisma.user.findMany({
    where: {
      role: { in: ['cleaning_worker', 'maintenance_worker'] },
      supervisorId: null,
    },
    orderBy: { createdAt: 'asc' },
  });

  console.log(`Found ${workers.length} worker(s) with no supervisor yet.`);

  let linked = 0;
  let skippedNoCompany = 0;
  let skippedNoSupervisor = 0;

  for (const worker of workers) {
    const supervisorRole = supervisorRoleForWorkerRole(worker.role);
    if (!supervisorRole) continue; // unreachable given the where-clause, but keeps TS honest

    if (!worker.companyId) {
      console.warn(`  ⚠ SKIP ${worker.name} (${worker.email}) — no companyId, can't infer a supervisor.`);
      skippedNoCompany++;
      continue;
    }

    const supervisor = await prisma.user.findFirst({
      where: {
        companyId: worker.companyId,
        role: supervisorRole,
        isActive: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!supervisor) {
      console.warn(
        `  ⚠ SKIP ${worker.name} (${worker.email}) — company ${worker.companyId} has no active ${supervisorRole}.`,
      );
      skippedNoSupervisor++;
      continue;
    }

    await prisma.user.update({
      where: { id: worker.id },
      data: { supervisorId: supervisor.id },
    });
    console.log(`  ✓ ${worker.name} (${worker.email}) -> supervisor ${supervisor.name} (${supervisor.email})`);
    linked++;
  }

  console.log('');
  console.log(`Done. Linked: ${linked}. Skipped (no company): ${skippedNoCompany}. Skipped (no supervisor): ${skippedNoSupervisor}.`);
  if (skippedNoCompany + skippedNoSupervisor > 0) {
    console.log('Fix the skipped workers by hand from the /users page (admin can set a supervisor directly).');
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
