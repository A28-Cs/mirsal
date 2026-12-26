/**
 * VIORA — provision the real launch accounts (non-destructive, idempotent).
 *
 * Mirrors prisma/add-admin.ts: every action is an upsert keyed on the unique
 * email, so this is safe to re-run any number of times and never deletes data.
 * Run AFTER `prisma migrate deploy`, against the target database:
 *
 *   npm run db:provision-real
 *
 * What it does:
 *   1. Admin     nadoush2005@gmail.com        -> role=admin
 *   2. Operator  ahmed28cs@gmail.com          -> role=operator, bound to a real
 *      Company "VIORA Operations" (created here, editable later from the
 *      dashboard) via the same activateCompany() the onboarding flow uses.
 *   3. Owner     ahmed.28.cs.0x6@gmail.com    -> role=owner (no company)
 *   4. Deactivates every seeded demo account (*@viora.sa) — kept in the DB but
 *      isActive=false so it can neither log in nor appear as a real user.
 */
import { PrismaClient } from '@prisma/client';
import { activateCompany } from '../src/lib/onboarding/activate';

const prisma = new PrismaClient();

const PLACEHOLDER_PHONE = '+966500000000';

async function ensureAdmin(email: string, name: string) {
  const e = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: e } });
  if (existing) {
    await prisma.user.update({ where: { email: e }, data: { role: 'admin', isActive: true } });
    const changed = existing.role !== 'admin' || !existing.isActive;
    console.log(`  ${changed ? '↑ promoted' : '= already admin'}: ${e}`);
    return;
  }
  const created = await prisma.user.create({
    data: { name, email: e, phone: PLACEHOLDER_PHONE, role: 'admin', isActive: true },
  });
  console.log(`  + created admin: ${created.email} (id=${created.id})`);
}

async function ensureOperatorWithCompany(email: string, contactName: string, companyName: string) {
  const e = email.trim().toLowerCase();
  // Find-or-create the company by its unique contact email, then activate it —
  // activateCompany() creates/binds the operator user idempotently.
  const company = await prisma.company.upsert({
    where: { contactEmail: e },
    create: {
      name: companyName,
      type: 'operator',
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
    `  ${res.managerCreated ? '+ created' : '= ensured'} operator: ${e} ` +
      `(company="${company.name}", companyId=${company.id}, userId=${res.managerUserId})`,
  );
}

async function ensureOwner(email: string, name: string) {
  const e = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: e } });
  if (existing) {
    await prisma.user.update({ where: { email: e }, data: { role: 'owner', isActive: true } });
    const changed = existing.role !== 'owner' || !existing.isActive;
    console.log(`  ${changed ? '↑ set owner' : '= already owner'}: ${e}`);
    return;
  }
  const created = await prisma.user.create({
    data: { name, email: e, phone: PLACEHOLDER_PHONE, role: 'owner', isActive: true },
  });
  console.log(`  + created owner: ${created.email} (id=${created.id})`);
}

async function deactivateDemoUsers() {
  const res = await prisma.user.updateMany({
    where: { email: { endsWith: '@viora.sa' }, isActive: true },
    data: { isActive: false },
  });
  console.log(`  disabled ${res.count} demo account(s) (*@viora.sa) — kept, not deleted`);
}

async function main() {
  console.log('🚀 Provisioning VIORA real launch accounts (non-destructive)...');

  console.log('› Admin');
  await ensureAdmin('nadoush2005@gmail.com', 'Nadoush');

  console.log('› Operator (+ company)');
  await ensureOperatorWithCompany('ahmed28cs@gmail.com', 'Ahmed', 'VIORA Operations');

  console.log('› Owner');
  await ensureOwner('ahmed.28.cs.0x6@gmail.com', 'Ahmed');

  console.log('› Deactivate demo accounts');
  await deactivateDemoUsers();

  console.log('✅ Done. No existing data was deleted.');
}

main()
  .catch((err) => {
    console.error('❌ provision-real-accounts failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
