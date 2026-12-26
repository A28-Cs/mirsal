// VIORA — repair existing companies whose manager account is missing or has
// gone stale (causes 1 & 2 from the missing-companies diagnosis — see
// prisma/diagnose-missing-companies.ts).
//
// Re-runs activateCompany() for every non-owner company. activateCompany is
// idempotent and, as of this fix, also corrects a manager's stale role
// (lib/onboarding/activate.ts) — so this is safe to run repeatedly and picks
// up companies that were silently left without a manager (cause 2, also
// fixed so it can no longer happen for NEW registrations) or whose manager
// kept an old/wrong role (cause 1).
//
// Does NOT fix cause 3 (an admin-created supervisor/worker with no
// companyId at all) — there's no Company row to re-associate that account
// with, so it has to be corrected by hand (edit the user, or re-create them
// with a company selected — the create form/API now requires one).
//
// Run with:  npx tsx prisma/repair-company-managers.ts

import { PrismaClient } from '@prisma/client';
import { activateCompany } from '../src/lib/onboarding/activate';

const prisma = new PrismaClient();

async function main() {
  const companies = await prisma.company.findMany({
    where: { type: { not: 'owner' } },
    orderBy: { createdAt: 'asc' },
  });

  console.log(`Re-activating ${companies.length} compan${companies.length === 1 ? 'y' : 'ies'}...\n`);

  let fixed = 0;
  let unchanged = 0;
  let failed = 0;

  for (const c of companies) {
    const before = await prisma.user.findUnique({ where: { email: c.contactEmail.toLowerCase() } });
    const result = await activateCompany(c.id);
    if (!result.ok) {
      console.warn(`  ✗ "${c.name}" (${c.id}) — activation failed: ${result.error}`);
      failed++;
      continue;
    }
    const after = await prisma.user.findUnique({ where: { id: result.managerUserId } });
    const changed =
      result.managerCreated ||
      !before ||
      before.role !== after?.role ||
      before.companyId !== after?.companyId ||
      before.isActive !== after?.isActive;
    if (changed) {
      console.log(
        `  ✓ "${c.name}" (${c.id}) — ${result.managerCreated ? 'created manager' : 'fixed manager'} ${after?.name} <${after?.email}> role=${after?.role} companyId=${after?.companyId}`,
      );
      fixed++;
    } else {
      unchanged++;
    }
  }

  console.log(`\nDone. Fixed: ${fixed}. Already OK: ${unchanged}. Failed: ${failed}.`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
