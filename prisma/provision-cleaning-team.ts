/**
 * VIORA — provision a cleaning company team (non-destructive, idempotent).
 *
 * Mirrors prisma/provision-real-accounts.ts. Safe to re-run any number of
 * times (upsert-by-email / find-or-create-by-contactEmail), never deletes
 * data. Run against the target database:
 *
 *   npx tsx --env-file=.env prisma/provision-cleaning-team.ts
 *
 * What it does:
 *   1. Cleaning company "Tree Clinic" (temp name, editable later from the
 *      dashboard), contactEmail=tree.clnic@gmail.com -> activated via the
 *      same activateCompany() the onboarding flow uses, which creates the
 *      manager account with role=cleaning_supervisor.
 *   2. Worker astro.04.boy@gmail.com -> role=cleaning_worker, bound to that
 *      same company (as its supervisor would normally create it).
 */
import { PrismaClient } from '@prisma/client';
import { activateCompany } from '../src/lib/onboarding/activate';

const prisma = new PrismaClient();

const PLACEHOLDER_PHONE = '+966500000000';

async function ensureCleaningSupervisorWithCompany(
  email: string,
  contactName: string,
  companyName: string,
) {
  const e = email.trim().toLowerCase();
  const company = await prisma.company.upsert({
    where: { contactEmail: e },
    create: {
      name: companyName,
      type: 'cleaning',
      contactName,
      contactEmail: e,
      contactPhone: PLACEHOLDER_PHONE,
    },
    update: {}, // don't clobber a name the user may have edited in the dashboard
  });
  const res = await activateCompany(company.id);
  if (!res.ok) {
    throw new Error(`activateCompany failed for ${e}: ${res.error}`);
  }
  console.log(
    `  ${res.managerCreated ? '+ created' : '= ensured'} cleaning_supervisor: ${e} ` +
      `(company="${company.name}", companyId=${company.id}, userId=${res.managerUserId})`,
  );
  return company.id;
}

async function ensureCleaningWorker(email: string, name: string, companyId: string) {
  const e = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: e } });
  if (existing) {
    await prisma.user.update({
      where: { email: e },
      data: { role: 'cleaning_worker', companyId, isActive: true },
    });
    const changed =
      existing.role !== 'cleaning_worker' || existing.companyId !== companyId || !existing.isActive;
    console.log(`  ${changed ? '↑ updated' : '= already'} cleaning_worker: ${e}`);
    return;
  }
  const created = await prisma.user.create({
    data: { name, email: e, phone: PLACEHOLDER_PHONE, role: 'cleaning_worker', companyId, isActive: true },
  });
  console.log(`  + created cleaning_worker: ${created.email} (id=${created.id})`);
}

async function main() {
  console.log('🚀 Provisioning VIORA cleaning team (non-destructive)...');

  console.log('› Cleaning supervisor (+ company)');
  const companyId = await ensureCleaningSupervisorWithCompany(
    'tree.clnic@gmail.com',
    'Tree Clinic',
    'Tree Clinic',
  );

  console.log('› Cleaning worker');
  await ensureCleaningWorker('astro.04.boy@gmail.com', 'Astro', companyId);

  console.log('✅ Done. No existing data was deleted.');
}

main()
  .catch((err) => {
    console.error('❌ provision-cleaning-team failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
