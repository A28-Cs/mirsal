import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth/session';
import { mapUser, withModuleAccess } from '@/lib/data/mappers';

export const dynamic = 'force-dynamic';

/** GET /api/auth/me — returns the current session user, or 401 if none. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, user: null }, { status: 401 });
  }
  // mapUser() carries adminRole; withModuleAccess() attaches the live
  // per-role permission snapshot (RBAC Phase 2) so a page reload always picks
  // up the CEO's latest matrix edits for client-side gating, not whatever was
  // true when this session's JS bundle was built.
  return NextResponse.json({ ok: true, user: withModuleAccess(mapUser(user)) });
}
