// VIORA — contact-request lead capture (public)
//   POST /api/contact-requests   { companyName, fullName, email, phone }
//     -> public, no auth. Submitted from /request-contact (reached via the
//        "ابدأ الآن" button on /how-it-works). Persisted for admin follow-up
//        (see the "طلبات التواصل" admin page) — unlike /api/contact, this is
//        stored, not just emailed, since admins revisit it days later.
//   GET  /api/contact-requests   -> list all, newest first (admin only)

import { prisma } from '@/lib/prisma';
import { mapContactRequest } from '@/lib/data/mappers';
import { ok, fail, parseBody, handle } from '@/lib/data/api-helpers';
import { getRequestScope } from '@/lib/auth/scope';
import { createNotification, safeNotify } from '@/lib/notifications/create';
import { normalizePhoneForStorage } from '@/lib/phone';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ContactRequestPayload {
  companyName?: string;
  fullName?: string;
  email?: string;
  phone?: string;
}

export async function GET() {
  return handle(async () => {
    const scope = await getRequestScope();
    if (!scope) return fail('unauthorized', 401);
    if (!scope.isAdmin) return fail('forbidden', 403);

    const rows = await prisma.contactRequest.findMany({ orderBy: { createdAt: 'desc' } });
    return ok(rows.map(mapContactRequest));
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await parseBody<ContactRequestPayload>(req);
    const companyName = (body?.companyName ?? '').trim();
    const fullName = (body?.fullName ?? '').trim();
    const email = (body?.email ?? '').trim().toLowerCase();
    const phone = (body?.phone ?? '').trim();

    if (!companyName || !fullName || !phone || !EMAIL_RE.test(email)) {
      return fail('invalid_input');
    }
    if (companyName.length > 120 || fullName.length > 120 || phone.length > 30) {
      return fail('input_too_long');
    }

    const created = await prisma.contactRequest.create({
      data: { companyName, fullName, email, phone: normalizePhoneForStorage(phone) },
    });

    await safeNotify(() =>
      createNotification({
        type: 'contact_request_new',
        title: 'New contact request',
        titleAr: 'طلب تواصل جديد',
        message: `"${companyName}" (${fullName}) asked to be contacted.`,
        messageAr: `طلبت "${companyName}" (${fullName}) التواصل معها.`,
        actionUrl: '/contact-requests',
        // Platform business, not any tenant's: admins only.
        audience: 'platform',
      }),
    );

    return ok(mapContactRequest(created), { status: 201 });
  });
}
