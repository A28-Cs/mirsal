// VIORA — Operator-created executor company (شركة نظافة / شركة صيانة)
//   POST /api/companies/executor -> an OPERATING company creates a cleaning or
//                                   maintenance company it will work with:
//                                   the Company row, its supervisor manager
//                                   account, and an ALREADY-APPROVED
//                                   CompanyPartnership between the two — all
//                                   in one transaction.
//
// Why a partnership is auto-approved here (and only here): the normal
// CompanyPartnership flow is a request/approve handshake because the executor
// company is an independent tenant that must consent. When the operator
// itself FOUNDS the executor company there is no second party to ask yet —
// the operator is provisioning its own partner — so the handshake would be
// the operator approving its own request through an account it just created.
// The row is stamped `autoCreated: true` so its origin stays traceable and
// distinguishable from a negotiated partnership.
//
// The PARTNERSHIP_CAP still applies: founding a company is also entering a
// partnership, and grandfathered/backfilled rows aside, an operator may not
// hold more than the cap per executor type — creation is refused outright
// (409 partnership_cap_reached) rather than creating a partner it could
// never route tasks to.
//
// Company shape mirrors the admin-created operator company in POST /api/users
// (status 'active' immediately, no plan/trial): this is invited manual
// onboarding, not the self-serve trial signup of POST /api/companies.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { mapCompany, mapUser } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { PARTNERSHIP_CAP } from '@/lib/partnerships';
import { createNotification, safeNotify } from '@/lib/notifications/create';
import type { UserRole } from '@/types';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ExecutorCompanyType = 'cleaning' | 'maintenance';

const SUPERVISOR_ROLE_FOR_TYPE: Record<ExecutorCompanyType, UserRole> = {
  cleaning: 'cleaning_supervisor',
  maintenance: 'maintenance_supervisor',
};

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!(scope.role === 'operator' && scope.companyId)) return fail('forbidden', 403);
    const operatorCompanyId = scope.companyId;

    const body = await parseBody<{
      type?: string;
      name?: string;
      contactName?: string;
      contactEmail?: string;
      contactPhone?: string;
    }>(req);
    const rawType = body?.type as ExecutorCompanyType | undefined;
    if (rawType !== 'cleaning' && rawType !== 'maintenance') return fail('invalid_type');
    // Re-bound after the guard so the hoisted transaction function below sees
    // the narrowed type (narrowing doesn't flow into function declarations).
    const type: ExecutorCompanyType = rawType;
    if (!body?.name?.trim()) return fail('missing_name');
    if (!body?.contactName?.trim()) return fail('missing_contact_name');
    if (!body?.contactEmail?.trim() || !EMAIL_RE.test(body.contactEmail)) {
      return fail('invalid_email');
    }
    if (!body?.contactPhone?.trim()) return fail('missing_phone');

    const name = body.name.trim();
    const contactName = body.contactName.trim();
    const contactPhone = normalizePhoneForStorage(body.contactPhone);
    const emailLower = body.contactEmail.trim().toLowerCase();

    // Same duplicate guards as public registration (POST /api/companies): one
    // company per contact email, and the manager email must not already be a
    // User anywhere — checked up front for a clean 409, and the DB's unique
    // constraints stay the concurrent-request backstop.
    const [existingCompany, existingUser] = await Promise.all([
      prisma.company.findUnique({ where: { contactEmail: emailLower } }),
      prisma.user.findUnique({ where: { email: emailLower } }),
    ]);
    if (existingCompany || existingUser) return fail('email_already_registered', 409);

    const supervisorRole = SUPERVISOR_ROLE_FOR_TYPE[type];
    const requestedById = scope.userId;
    const now = new Date();

    // Company + supervisor + approved partnership atomically, with the same
    // Serializable-isolation cap check (and one conflict retry) as
    // POST /api/company-partnerships — two concurrent creations can't land
    // the operator above the cap.
    let created:
      | Awaited<ReturnType<typeof createExecutorTx>>
      | null = null;
    async function createExecutorTx(tx: Prisma.TransactionClient) {
      const activeCount = await tx.companyPartnership.count({
        where: {
          operatorCompanyId,
          executorType: type,
          status: { in: ['pending', 'approved'] },
        },
      });
      if (activeCount >= PARTNERSHIP_CAP) throw new Error('partnership_cap_reached');

      const company = await tx.company.create({
        data: {
          name,
          type,
          status: 'active',
          contactName,
          contactEmail: emailLower,
          contactPhone,
          activatedAt: now,
        },
      });
      const supervisor = await tx.user.create({
        data: {
          name: contactName,
          email: emailLower,
          phone: contactPhone,
          role: supervisorRole,
          companyId: company.id,
          isActive: true,
        },
      });
      const partnership = await tx.companyPartnership.create({
        data: {
          operatorCompanyId,
          executorCompanyId: company.id,
          executorType: type,
          status: 'approved',
          requestedById,
          respondedById: requestedById,
          respondedAt: now,
          autoCreated: true,
        },
      });
      return { company, supervisor, partnership };
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        created = await prisma.$transaction(createExecutorTx, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
        break;
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (message === 'partnership_cap_reached') return fail('partnership_cap_reached', 409);
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          return fail('email_already_registered', 409);
        }
        const code = (err as { code?: string })?.code;
        if ((code === 'P2034' || message.includes('40001')) && attempt === 0) continue;
        throw err;
      }
    }
    if (!created) return fail('conflict_retry', 409);
    const result = created;

    const operatorCompany = await prisma.company.findUnique({
      where: { id: operatorCompanyId },
      select: { name: true },
    });
    const operatorCompanyName = operatorCompany?.name ?? '';

    // Tell the new supervisor their account + partnership exist (personal —
    // executor sessions only ever read personal notifications, see
    // notificationWhere), and give the platform admin the same "a company
    // appeared" visibility that self-serve registration produces.
    await safeNotify(() =>
      createNotification({
        type: 'company_partnership_approved',
        title: 'Your company account is ready',
        titleAr: 'تم إنشاء حساب شركتكم',
        message: `${operatorCompanyName} created "${result.company.name}" on VIORA with an active partnership. You can receive tasks right away.`,
        messageAr: `أنشأت ${operatorCompanyName} شركة «${result.company.name}» في فيورا مع شراكة فعّالة. يمكنكم استلام المهام مباشرة.`,
        actionUrl: '/company-partnerships',
        audience: 'user',
        userId: result.supervisor.id,
      }),
    );
    await safeNotify(() =>
      createNotification({
        type: 'company_registered',
        title: 'Executor company created by an operator',
        titleAr: 'أنشأت شركة تشغيل شركة منفّذة',
        message: `"${operatorCompanyName}" created the ${type} company "${result.company.name}" with an automatic active partnership.`,
        messageAr: `أنشأت «${operatorCompanyName}» شركة «${result.company.name}» (${type === 'cleaning' ? 'نظافة' : 'صيانة'}) مع شراكة فعّالة تلقائية.`,
        actionUrl: '/clients',
        audience: 'platform',
      }),
    );

    return ok(
      {
        company: mapCompany(result.company),
        supervisor: mapUser(result.supervisor),
        partnership: {
          id: result.partnership.id,
          status: result.partnership.status,
          operatorCompanyId: result.partnership.operatorCompanyId,
          executorCompanyId: result.partnership.executorCompanyId,
          executorType: result.partnership.executorType,
          autoCreated: result.partnership.autoCreated,
          createdAt: result.partnership.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  });
}
