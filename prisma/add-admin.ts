/**
 * VIORA — non-destructive admin provisioning.
 *
 * Adds (or promotes) an admin user WITHOUT wiping any existing data. Unlike
 * `prisma/seed.ts` (which does `deleteMany()` on every table and is therefore
 * unsafe for production), this script performs an idempotent upsert keyed on
 * the unique email:
 *
 *   - if the email does not exist  → create the user with role = admin
 *   - if the email already exists  → promote it to role = admin and reactivate
 *
 * Safe to re-run any number of times. Intended for both local dev and
 * production (run after `prisma migrate deploy`).
 *
 * Usage:
 *   npm run db:add-admin                              # uses the default admin below
 *   ADMIN_EMAIL=someone@x.com ADMIN_NAME="فلان" npm run db:add-admin
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// The admins to ensure exist. Extend this list to provision more admins.
const ADMINS: Array<{ id?: string; name: string; email: string; phone: string }> = [
  {
    id: 'u9',
    name: 'أسامة الفقيه',
    email: 'nadoush2005@gmail.com',
    phone: '+966500000000',
  },
];

async function ensureAdmin(input: { id?: string; name: string; email: string; phone: string }) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    const updated = await prisma.user.update({
      where: { email },
      data: { role: 'admin', isActive: true },
    });
    const changed = existing.role !== 'admin' || !existing.isActive;
    console.log(
      `  ${changed ? '↑ promoted' : '= already admin'}: ${updated.email} ` +
        `(id=${updated.id}, role=${updated.role})`,
    );
    return;
  }

  const created = await prisma.user.create({
    data: {
      // Only pin a fixed id when the email is brand-new; otherwise let Prisma
      // generate a cuid. Using the provided id keeps parity with the seed.
      ...(input.id ? { id: input.id } : {}),
      name: input.name,
      email,
      phone: input.phone,
      role: 'admin',
      isActive: true,
    },
  });
  console.log(`  + created admin: ${created.email} (id=${created.id})`);
}

async function main() {
  console.log('🔐 Ensuring VIORA admin users (non-destructive)...');

  // Allow overriding via env for one-off provisioning without editing code.
  const envEmail = process.env.ADMIN_EMAIL?.trim();
  const list = envEmail
    ? [
        {
          name: process.env.ADMIN_NAME?.trim() || envEmail,
          email: envEmail,
          phone: process.env.ADMIN_PHONE?.trim() || '+966500000000',
        },
      ]
    : ADMINS;

  for (const admin of list) {
    await ensureAdmin(admin);
  }

  console.log('✅ Done. No existing data was deleted.');
}

main()
  .catch((err) => {
    console.error('❌ add-admin failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
