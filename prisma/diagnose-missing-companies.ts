// VIORA — diagnose why a cleaning/maintenance company doesn't show up in
// assignment pickers (read-only, no writes).
//
// Assignment pickers (DistributeTaskModal, tasks/page.tsx "إسناد إلى مشرف",
// maintenance/page.tsx) all filter GET /api/users by
//   role === managerRoleForCompanyType(company.type)  &&  isActive
// and, for a non-admin operator caller, additionally require companyId to be
// set (see api/users/route.ts GET). A company is invisible everywhere the
// moment ANY of those don't hold for its manager account.
//
// Run with:  npx tsx prisma/diagnose-missing-companies.ts

import { PrismaClient } from '@prisma/client';
import { managerRoleForCompanyType } from '../src/lib/onboarding/activate';

const prisma = new PrismaClient();

async function main() {
  const companies = await prisma.company.findMany({
    where: { type: { in: ['cleaning', 'maintenance'] } },
    orderBy: { createdAt: 'asc' },
  });

  console.log(`Found ${companies.length} cleaning/maintenance compan${companies.length === 1 ? 'y' : 'ies'}.\n`);

  let visible = 0;
  let broken = 0;

  for (const c of companies) {
    const expectedRole = managerRoleForCompanyType(c.type);
    const manager = await prisma.user.findUnique({ where: { email: c.contactEmail.toLowerCase() } });

    const problems: string[] = [];
    if (c.status !== 'active') problems.push(`company.status = '${c.status}' (expected 'active')`);
    if (!manager) {
      problems.push('NO manager user found for contactEmail — activation never created one (cause 2: activation failure was swallowed)');
    } else {
      if (manager.role !== expectedRole) {
        problems.push(`manager.role = '${manager.role}' (expected '${expectedRole}') — cause 1: stale role never corrected`);
      }
      if (manager.companyId !== c.id) {
        problems.push(`manager.companyId = ${manager.companyId ?? 'null'} (expected '${c.id}') — cause 3: created without a company`);
      }
      if (!manager.isActive) problems.push('manager.isActive = false');
    }

    const ok = problems.length === 0;
    if (ok) visible++;
    else broken++;

    console.log(`${ok ? '✓' : '✗'} "${c.name}" (${c.type}, ${c.id})`);
    console.log(`    company.status=${c.status}  contactEmail=${c.contactEmail}`);
    if (manager) {
      console.log(`    manager: id=${manager.id} role=${manager.role} companyId=${manager.companyId ?? 'null'} isActive=${manager.isActive}`);
    }
    for (const p of problems) console.log(`    ⚠ ${p}`);
    console.log('');
  }

  console.log(`Summary: ${visible} visible / ${broken} broken (out of ${companies.length}).`);
  if (broken > 0) {
    console.log('Run `npx tsx prisma/repair-company-managers.ts` to fix causes 1 and 2. Cause 3 requires the specific admin-created user to be re-pointed at a company by hand (or re-created) since a stray companyId can\'t be safely guessed for a user unrelated to any Company row.');
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
