'use client';

import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import { api } from '@/lib/data/client';
import { toast } from '@/lib/ui/toast-events';
import {
  ADMIN_ROLES,
  MODULE_KEYS,
  MODULE_LABELS,
  ACTION_PRESETS,
  presetKeyFor,
  adminRoleConfig,
  type AdminAction,
} from '@/lib/admin-roles';
import type { AdminRole } from '@/types';
import {
  pageSubtitleCls,
  tableHeadCls,
  tableCellCls,
  emptyStateCls,
} from '@/components/ui/typography';

type Matrix = Record<AdminRole, Record<string, AdminAction[]>>;

/**
 * RBAC matrix editor (Phase 2, 2026-08-24) — root admin / CEO only (see the
 * ROUTE_ACCESS['/admin-roles'] note in lib/route-permissions.ts for why no
 * extra gating code is needed beyond RouteGuard). Edits PUT one (role,
 * module) cell at a time to /api/admin/role-permissions/:role/:module; the
 * server refreshes its live cache immediately, but this page's own view is
 * optimistic so the CEO sees the change land without a full reload.
 */
function AdminRolesPageContent() {
  const [matrix, setMatrix] = useState<Matrix | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCell, setSavingCell] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getRolePermissions()
      .then((res) => {
        if (alive) setMatrix(res.matrix as Matrix);
      })
      .catch(() => {
        if (alive) setError('تعذّر تحميل مصفوفة الصلاحيات');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const cellKey = (role: AdminRole, mod: string) => `${role}:${mod}`;

  async function handleChange(role: AdminRole, mod: string, presetKey: string) {
    if (!matrix) return;
    const preset = ACTION_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;

    const prevActions = matrix[role][mod];
    const key = cellKey(role, mod);
    // Optimistic update.
    setMatrix({ ...matrix, [role]: { ...matrix[role], [mod]: preset.actions } });
    setSavingCell(key);
    try {
      await api.updateRolePermission(role, mod, preset.actions);
      toast.success('تم حفظ التعديل');
    } catch {
      // Roll back on failure.
      setMatrix((m) => (m ? { ...m, [role]: { ...m[role], [mod]: prevActions } } : m));
      toast.error('تعذّر حفظ التعديل');
    } finally {
      setSavingCell(null);
    }
  }

  const roleOrder = useMemo(() => ADMIN_ROLES, []);

  return (
      <div className="space-y-6">
        <PageHero
          icon={ShieldCheck}
          title="صلاحيات الفريق الإداري"
          description="عدّل مصفوفة View / Create / Edit / Delete لكل دور ووحدة — التعديل يسري فوراً دون الحاجة لإعادة نشر النظام."
        />

        {loading && (
          <div className="flex items-center justify-center py-16 text-gray-400">
            <Loader2 size={28} className="animate-spin" />
          </div>
        )}

        {error && <p className={`${emptyStateCls} text-center py-10`}>{error}</p>}

        {matrix && !loading && (
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
            <table className="w-full min-w-[1100px]">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className={`${tableHeadCls} text-gray-500 px-4 py-3 text-right sticky right-0 bg-white`}>
                    القائمة
                  </th>
                  {roleOrder.map((role) => (
                    <th key={role} className={`${tableHeadCls} text-gray-600 px-3 py-3 text-center whitespace-nowrap`}>
                      {adminRoleConfig[role].labelAr}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MODULE_KEYS.map((mod) => (
                  <tr key={mod} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/50">
                    <td className={`${tableCellCls} text-gray-800 font-medium px-4 py-2.5 whitespace-nowrap sticky right-0 bg-white`}>
                      {MODULE_LABELS[mod].ar}
                    </td>
                    {roleOrder.map((role) => {
                      const actions = matrix[role][mod];
                      const key = cellKey(role, mod);
                      const current = presetKeyFor(actions);
                      return (
                        <td key={role} className="px-2 py-2 text-center">
                          <select
                            value={current}
                            disabled={savingCell === key}
                            onChange={(e) => handleChange(role, mod, e.target.value)}
                            className={`lux-input !py-1.5 !px-2 text-xs w-full max-w-[150px] mx-auto ${
                              current === 'N' ? 'text-gray-400' : 'text-gray-800'
                            }`}
                          >
                            {current === 'CUSTOM' && (
                              <option value="CUSTOM" disabled>
                                مخصص
                              </option>
                            )}
                            {ACTION_PRESETS.map((p) => (
                              <option key={p.key} value={p.key}>
                                {p.labelAr}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className={pageSubtitleCls}>
          المؤسس/CEO يملك صلاحية كاملة على جميع الوحدات دائماً ولا يظهر في هذه المصفوفة.
        </p>
      </div>
  );
}

// Page-level access gate (blocks direct-URL access by non-root-admin callers
// — see the ROUTE_ACCESS['/admin-roles'] note in lib/route-permissions.ts).
export default function AdminRolesPage() {
  return (
    <RouteGuard>
      <AdminRolesPageContent />
    </RouteGuard>
  );
}
