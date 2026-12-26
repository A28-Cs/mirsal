import { PrismaClient } from '@prisma/client';

/**
 * Prisma client singleton.
 *
 * In development Next.js hot-reloads modules frequently, which would otherwise
 * create a new PrismaClient (and a new DB connection pool) on every reload and
 * eventually exhaust connections. Caching the instance on `globalThis` avoids
 * that. In production a single instance is created per server process.
 *
 * NOTE: a separate, older pg-based pool lives in `src/lib/db.ts` and powers the
 * channel-sync routes. New data access (auth, repositories) should use Prisma
 * via this module; the two will be consolidated as those routes are migrated.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;
