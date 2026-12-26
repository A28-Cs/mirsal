'use client';

import { UserCog, ArrowRightLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/store';
import { landingRouteForRole } from '@/lib/route-permissions';

/**
 * Persistent bar shown while a session is "acting as" another account — an
 * admin via «دخول» on /users, or (since 2026-08-20) an operating company via
 * «دخول كحساب المالك» on /company-owners. Lets them jump back to their own
 * session without logging out.
 *
 * `impersonatorAdmin` keeps its historical name but holds whichever REAL
 * account is stashed underneath, admin or operator — hence the role-neutral
 * wording here and the landingRouteForRole() call on return.
 */
export default function ImpersonationBanner() {
  const impersonatorAdmin = useAppStore((s) => s.impersonatorAdmin);
  const currentUser = useAppStore((s) => s.currentUser);
  const returnToAdmin = useAppStore((s) => s.returnToAdmin);
  const router = useRouter();

  if (!impersonatorAdmin) return null;

  function handleReturn() {
    const realRole = impersonatorAdmin!.role;
    returnToAdmin().then(() => router.push(landingRouteForRole(realRole)));
  }

  return (
    <div className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-amber-500 px-4 py-2 text-sm text-white shadow-md">
      <div className="flex items-center gap-2">
        <UserCog size={16} />
        <span>
          مسجّل الدخول حالياً باسم <strong>{currentUser?.name}</strong> — حسابك الحقيقي:{' '}
          <strong>{impersonatorAdmin.name}</strong>
        </span>
      </div>
      <button
        onClick={handleReturn}
        className="flex items-center gap-1.5 rounded-lg bg-white/20 px-3 py-1.5 font-medium hover:bg-white/30 transition-colors"
      >
        <ArrowRightLeft size={14} />
        الرجوع لحسابي
      </button>
    </div>
  );
}
