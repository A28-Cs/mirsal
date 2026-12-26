'use client';

// VIORA — "الملاك الشركاء" (Partnered Owners), an operator's own dashboard
// page: the owners partnered with THIS company, as cards with live payment
// figures and a one-click settlement action.
//
// A narrow, company-scoped counterpart to the admin's platform-wide /owners
// page (which lists every owner across every tenant). Content is delegated
// entirely to CompanyOwnersSection — the same component used inside the
// admin's /clients per-company detail sheet — so the card/settle logic lives
// in one place; see src/components/finance/CompanyOwnersSection.tsx.
//
// Operator-only (RouteGuard, see src/lib/route-permissions.ts); the backing
// GET /api/companies/[id]/owners further enforces that an operator may only
// ever read its OWN companyId.

import { Users } from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import CompanyOwnersSection from '@/components/finance/CompanyOwnersSection';
import { useAppStore } from '@/store';

function CompanyOwnersPageContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  const companyId = currentUser?.companyId;

  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="شركاء الإيرادات"
          badgeIcon={Users}
          title="الملاك الشركاء"
          description="إضافة الملاك وإدارة بياناتهم: عقاراتهم، مستحقاتهم، وتسوية حساباتهم"
        />
      </div>

      {companyId ? (
        // canManageOwners: this page is operator-only (RouteGuard), and owner
        // creation is operator-exclusive — this is the one UI door for it.
        <CompanyOwnersSection companyId={companyId} bordered canManageOwners />
      ) : (
        <div className="lux-card !rounded-2xl p-12 text-center">
          <Users className="mx-auto text-[#DBB38A] mb-3" size={40} />
          <p className="text-[#6E6E6E]">حسابك غير مرتبط بشركة تشغيل بعد</p>
        </div>
      )}
    </div>
  );
}

export default function CompanyOwnersPage() {
  return (
    <RouteGuard>
      <CompanyOwnersPageContent />
    </RouteGuard>
  );
}
