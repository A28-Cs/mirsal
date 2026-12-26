// VIORA — Support tickets collection API
//   GET  /api/support   -> list tickets (own tickets, or ALL for admins/support)
//   POST /api/support   -> create a ticket (+ its first message)
//
// Tickets are per-user: a normal user only ever sees and creates their own
// tickets. An admin acts as the support team and sees every user's tickets.

import { prisma } from '@/lib/prisma';
import { mapSupportTicket } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import type { SupportCategory, SupportPriority } from '@/types';

export const dynamic = 'force-dynamic';

const CATEGORIES: SupportCategory[] = ['technical', 'billing', 'account', 'other'];
const PRIORITIES: SupportPriority[] = ['high', 'medium', 'low'];

/** Generate a human-friendly ticket reference like SUP-2026-417. */
function makeNumber(): string {
  const year = new Date().getFullYear();
  const n = Math.floor(100 + Math.random() * 900);
  return `SUP-${year}-${n}`;
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    // Admins (support team) see every ticket; everyone else sees only their own.
    const where = scope.isAdmin ? {} : { userId: scope.userId };

    const rows = await prisma.supportTicket.findMany({
      where,
      include: { replies: { orderBy: { at: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows.map(mapSupportTicket));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);

    const body = await parseBody<{
      subject?: string;
      message?: string;
      category?: SupportCategory;
      priority?: SupportPriority;
    }>(req);

    const subject = body?.subject?.trim();
    const message = body?.message?.trim();
    if (!subject || !message) return fail('missing_fields');

    const category = CATEGORIES.includes(body?.category as SupportCategory)
      ? (body!.category as SupportCategory)
      : 'technical';
    const priority = PRIORITIES.includes(body?.priority as SupportPriority)
      ? (body!.priority as SupportPriority)
      : 'medium';

    // Cache the requester's display name + tenant for fast, isolated reads.
    const me = await prisma.user.findUnique({
      where: { id: scope.userId },
      select: { name: true, companyId: true },
    });
    const requesterName = me?.name ?? 'مستخدم';

    const created = await prisma.supportTicket.create({
      data: {
        number: makeNumber(),
        subject,
        category,
        priority,
        status: 'open',
        userId: scope.userId,
        requesterName,
        companyId: me?.companyId ?? null,
        replies: {
          create: {
            text: message,
            authorId: scope.userId,
            authorName: requesterName,
            isStaff: false,
          },
        },
      },
      include: { replies: { orderBy: { at: 'asc' } } },
    });

    return ok(mapSupportTicket(created), { status: 201 });
  });
}
