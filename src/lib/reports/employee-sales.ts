// VIORA — Employee sales report engine.
//
// Aggregates subscription / company attribution data per staff member (admin
// users who have `soldById` companies attributed to them). Shared between
// the /api/admin/sales API route and the department dashboard widgets, so the
// numbers always agree regardless of where they are rendered.

import { prisma } from '@/lib/prisma';

export interface EmployeeSalesRow {
  userId: string;
  name: string;
  email: string;
  adminRole: string | null;
  /** Companies (accounts) attributed to this employee. */
  accounts: number;
  /** Accounts whose status is currently 'active'. */
  activeAccounts: number;
  /** Approximate Monthly Recurring Revenue from their active accounts (SAR). */
  mrr: number;
  /** Total subscription payments collected across their accounts (SAR). */
  collectedTotal: number;
  /** Subscription payments collected in the current calendar month (SAR). */
  collectedThisMonth: number;
  /** Contact-request leads currently assigned to this employee. */
  leadsAssigned: number;
  /** Leads that were assigned to this employee AND later converted (company activated). */
  leadsConverted: number;
}

export async function getEmployeeSalesReport(
  /** When set, only return the row for this user (self-view for dept admins). */
  filterUserId?: string,
): Promise<EmployeeSalesRow[]> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // All admin users (or just the one requested).
  const admins = await prisma.user.findMany({
    where: {
      role: 'admin',
      ...(filterUserId ? { id: filterUserId } : {}),
    },
    select: { id: true, name: true, email: true, adminRole: true },
    orderBy: { name: 'asc' },
  });

  if (admins.length === 0) return [];

  const adminIds = admins.map((a) => a.id);

  // Companies attributed to these admins.
  const companies = await prisma.company.findMany({
    where: { soldById: { in: adminIds } },
    select: {
      id: true,
      soldById: true,
      status: true,
      plan: { select: { priceMinor: true, period: true } },
    },
  });

  // All subscription payments for those companies.
  const companyIds = companies.map((c) => c.id);
  const payments = await prisma.payment.findMany({
    where: {
      type: 'subscription',
      status: 'paid',
      companyId: { in: companyIds },
    },
    select: { amount: true, companyId: true, paidAt: true, createdAt: true },
  });

  // Leads assigned to these admins.
  const leads = await prisma.contactRequest.findMany({
    where: { assignedToId: { in: adminIds } },
    select: { assignedToId: true, contactedAt: true },
  });

  // Build one row per admin.
  return admins.map((admin) => {
    const myCompanies = companies.filter((c) => c.soldById === admin.id);
    const myCompanyIds = new Set(myCompanies.map((c) => c.id));

    const activeAccounts = myCompanies.filter((c) => c.status === 'active').length;

    // MRR: normalise yearly plans to monthly.
    let mrrMinor = 0;
    for (const c of myCompanies.filter((c) => c.status === 'active' && c.plan)) {
      const p = c.plan!;
      mrrMinor += p.period === 'yearly' ? Math.round(p.priceMinor / 12) : p.priceMinor;
    }

    const myPayments = payments.filter((p) => p.companyId && myCompanyIds.has(p.companyId));
    const collectedTotal = myPayments.reduce((s, p) => s + p.amount, 0);
    const collectedThisMonth = myPayments
      .filter((p) => {
        const d = p.paidAt ?? p.createdAt;
        return d >= monthStart && d < monthEnd;
      })
      .reduce((s, p) => s + p.amount, 0);

    const myLeads = leads.filter((l) => l.assignedToId === admin.id);
    const leadsConverted = myLeads.filter((l) => l.contactedAt !== null).length;

    return {
      userId: admin.id,
      name: admin.name,
      email: admin.email,
      adminRole: admin.adminRole ?? null,
      accounts: myCompanies.length,
      activeAccounts,
      mrr: Math.round(mrrMinor / 100),
      collectedTotal: Math.round(collectedTotal / 100),
      collectedThisMonth: Math.round(collectedThisMonth / 100),
      leadsAssigned: myLeads.length,
      leadsConverted,
    };
  });
}
