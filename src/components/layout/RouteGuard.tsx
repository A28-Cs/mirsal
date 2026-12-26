'use client';

import { usePathname } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { useAppStore } from '@/store';
import { canAccessRoute, landingRouteForRole } from '@/lib/route-permissions';

/**
 * Page-level authorization gate. Wrap a page's content with this; if the
 * current user's role is not permitted to view the current path, a clean
 * "access denied" screen is shown instead of the real content.
 *
 * This complements the Sidebar (which only HIDES links): RouteGuard actually
 * blocks the content even if the user reaches the page by typing the URL.
 *
 * The dashboard layout already ensures a user is logged in, so here we only
 * check role authorization. `path` can be passed explicitly; otherwise the
 * current pathname is used.
 */
export default function RouteGuard({
  children,
  path,
}: {
  children: React.ReactNode;
  path?: string;
}) {
  const pathname = usePathname();
  const currentUser = useAppStore((s) => s.currentUser);
  const targetPath = path ?? pathname;

  // While the layout is still resolving the user, render nothing to avoid a
  // flash of the denied screen for a legitimately-allowed user.
  if (!currentUser) return null;

  // adminRole + moduleAccess are passed so an admin-team member's page access
  // matches the API matrix — before the RBAC redesign this argument was
  // missing and a scoped admin could OPEN every admin page while its APIs
  // 403'd. moduleAccess (Phase 2) is the session's live snapshot, so a CEO
  // edit to the matrix takes effect here too, not just server-side.
  if (!canAccessRoute(currentUser.role, targetPath, currentUser.adminRole ?? null, currentUser.moduleAccess)) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="bg-white rounded-2xl border border-gray-100 p-10 max-w-md text-center shadow-sm">
          <div className="w-16 h-16 bg-red-50 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ShieldAlert size={32} className="text-red-500" />
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">لا تملك صلاحية الوصول</h2>
          <p className="text-sm text-gray-500 leading-relaxed">
            هذه الصفحة غير متاحة لدورك الحالي. إذا كنت تعتقد أن هذا خطأ، تواصل مع
            مدير النظام لمنحك الصلاحية المناسبة.
          </p>
          <a
            href={landingRouteForRole(currentUser.role, currentUser.adminRole ?? null, currentUser.moduleAccess)}
            className="inline-block mt-5 px-4 py-2.5 bg-[var(--viora-primary)] text-white rounded-lg hover:bg-[var(--viora-primary-dark)] transition-colors text-sm font-medium"
          >
            العودة إلى الصفحة الرئيسية
          </a>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
