'use client';

import { useEffect, useState } from 'react';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/store';
import { roleConfig, adminRoleConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import { User, UserRole, AdminRole, Company } from '@/types';
import { assignableRoles, roleRequiresCompany, supervisorRoleForWorkerRole } from '@/lib/auth/assignable-roles';
import { api, describeUserDeleteBlockers } from '@/lib/data/client';
import {
  Plus,
  Mail,
  Phone,
  Shield,
  CheckCircle,
  XCircle,
  LogIn,
  X,
  Copy,
  Check,
  Pencil,
  Trash2,
  Power,
  Search,
  ExternalLink,
  Users,
} from 'lucide-react';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import PhoneInput from '@/components/ui/PhoneInput';
import { phoneMatches } from '@/lib/phone';
import { confirmDialog } from '@/components/ui/confirm';
import { confirmForceDeleteUser } from '@/components/ui/confirm-prompts';
import { toast } from '@/lib/ui/toast-events';
import {
  pageTitleSmCls,
  pageSubtitleCls,
  buttonCls,
  metricValueCls,
  metricLabelCls,
  tableHeadCls,
  tableCellCls,
  badgeCls,
  badgeMicroCls,
  emptyStateCls,
  cardTitleCls,
  metaCls,
} from '@/components/ui/typography';

// Roles that are allowed to open the users page at all
const USERS_PAGE_ROLES: UserRole[] = ['admin', 'operator', 'cleaning_supervisor', 'maintenance_supervisor'];

// A throwaway client id for the optimistic add; the server assigns the real id.
// Kept at module scope so it's not treated as an impure call during render.
function makeTempUserId(): string {
  return `tmp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
}

/**
 * Determine which users the current user is allowed to see.
 * - admin: everyone (system owner)
 * - operator (شركة التشغيل): "العمال" — the staff accounts of its OWN
 *   operating company (role operator, same companyId, itself included).
 *   Partners (owners / executor companies) have their own pages
 *   (الملاك الشركاء, شراكات التنفيذ) and never appear here.
 * - supervisor (نظافة/صيانة): only the workers registered under THEM
 *   (supervisorId === them) + themselves — never another supervisor's crew,
 *   even within the same company (see lib/auth/assignable-roles.ts).
 * - everyone else: nothing
 */
function getVisibleUsers(currentUser: User | null, allUsers: User[]): User[] {
  if (!currentUser) return [];
  const role = currentUser.role;

  if (role === 'admin') return allUsers;
  if (role === 'operator') {
    return allUsers.filter(u => u.role === 'operator' && !!u.companyId && u.companyId === currentUser.companyId);
  }

  if (role === 'cleaning_supervisor' || role === 'maintenance_supervisor') {
    return allUsers.filter(u =>
      u.id === currentUser.id ||
      u.supervisorId === currentUser.id
    );
  }

  return [];
}

function UsersPageContent() {
  const { users, currentUser, loginAsUser, addUser, updateUser, deleteUser, toggleUserActive } = useAppStore();
  const router = useRouter();
  const fmt = useFormat();
  const [selectedUser, setSelectedUser] = useState<typeof users[0] | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [copied, setCopied] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  // Unified directory: filter the list by role ('all' shows everyone) and by a
  // free-text query (name / email / phone). This is what lets the Users page
  // absorb the old standalone "Owners" and "Clients (operating companies)"
  // pages — you pick the role here instead of navigating to a separate screen.
  const [roleFilter, setRoleFilter] = useState<UserRole | 'all'>('all');
  const [query, setQuery] = useState('');

  const isAdmin = currentUser?.role === 'admin';
  // Operator: this page is "العمال" — the staff accounts of its own company.
  // Every worker is just another account of the same company (same role,
  // same companyId), so there is no role to pick, filter or display here.
  const isOperator = currentUser?.role === 'operator';
  // Anyone who has at least one role they're allowed to create may add users
  // (admin -> all, operator -> teams/owner, supervisors -> own workers).
  const canManage = assignableRoles(currentUser?.role).length > 0;
  // A supervisor can only ever create ONE role (their own trade's worker) —
  // this page is then really just "add a worker to my crew", so the button/
  // copy reflects that instead of the generic multi-role "add user" wording.
  const isWorkerOnlyCreator = currentUser?.role === 'cleaning_supervisor' || currentUser?.role === 'maintenance_supervisor';
  // Only the admin may impersonate / view login credentials of other accounts
  const canImpersonate = isAdmin;
  const canViewPage = !!currentUser && USERS_PAGE_ROLES.includes(currentUser.role);

  // Users the current account is permitted to see, fed straight from the
  // globally-hydrated store (GET /api/users already tenant-scopes it).
  const visibleUsers = getVisibleUsers(currentUser ?? null, users);

  // Apply the role filter + free-text search on top of the permission scope.
  const q = query.trim().toLowerCase();
  const filteredUsers = visibleUsers.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      // Numbers are stored canonical ('+9665…') but read aloud and typed as
      // '05…', so both sides have to be normalised.
      phoneMatches(u.phone ?? '', q)
    );
  });

  const roleGroups = [
    { role: 'admin', users: visibleUsers.filter(u => u.role === 'admin') },
    { role: 'operator', users: visibleUsers.filter(u => u.role === 'operator') },
    { role: 'cleaning_supervisor', users: visibleUsers.filter(u => u.role === 'cleaning_supervisor') },
    { role: 'cleaning_worker', users: visibleUsers.filter(u => u.role === 'cleaning_worker') },
    { role: 'maintenance_supervisor', users: visibleUsers.filter(u => u.role === 'maintenance_supervisor') },
    { role: 'maintenance_worker', users: visibleUsers.filter(u => u.role === 'maintenance_worker') },
    { role: 'owner', users: visibleUsers.filter(u => u.role === 'owner') },
  ].filter(g => g.users.length > 0);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filteredUsers, 12);

  const handleDeleteUser = async (user: User) => {
    if (user.id === currentUser?.id) { toast.error('لا يمكنك حذف حسابك الحالي.'); return; }
    const ok = await confirmDialog({
      title: 'حذف المستخدم؟',
      subject: user.name,
      message: 'سيفقد المستخدم صلاحية الدخول إلى النظام نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف المستخدم',
      tone: 'destructive',
    });
    if (!ok) return;

    deleteUser(user.id).catch(async (err) => {
      const blockers = describeUserDeleteBlockers(err);
      if (!blockers) return; // some other failure — already reported by the store
      const reasons = blockers.map((b) => `${b.label} (${fmt.number(b.count)})`);
      if (await confirmForceDeleteUser(user.name, reasons)) {
        deleteUser(user.id, { force: true }).catch(() => undefined); // already reported by the store
      }
    });
  };

  // Block roles that should not access this page at all
  if (currentUser && !canViewPage) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center animate-fade-in">
        <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center mb-4">
          <Shield size={28} className="text-red-500" />
        </div>
        <h2 className={`${pageTitleSmCls} text-gray-900`}>غير مصرّح بالوصول</h2>
        <p className={`${pageSubtitleCls} mt-2 max-w-sm`}>
          ليس لديك صلاحية لعرض صفحة إدارة المستخدمين. تواصل مع الإدارة إذا كنت تعتقد أن هذا خطأ.
        </p>
        <button
          onClick={() => router.push('/dashboard')}
          className={`mt-5 px-5 py-2.5 bg-[var(--viora-primary)] text-white rounded-lg ${buttonCls} hover:bg-[var(--viora-primary-dark)] transition-colors`}
        >
          العودة للوحة التحكم
        </button>
      </div>
    );
  }

  function handleLoginAs(user: typeof users[0]) {
    if (!user.isActive) return;
    setLoggingIn(true);
    loginAsUser(user)
      .then(() => router.push('/dashboard'))
      .catch(() => {
        toast.error('تعذّر الدخول بهذا الحساب. حاول مرة أخرى.');
        setLoggingIn(false);
      });
  }

  function handleCopy(text: string, key: string) {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(''), 1500);
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge={isOperator || isWorkerOnlyCreator ? 'فريق العمل' : 'الصلاحيات والأدوار'}
        badgeIcon={Users}
        title={isOperator || isWorkerOnlyCreator ? 'العمال' : 'إدارة المستخدمين'}
        description={
          isAdmin
            ? '٧ أدوار بصلاحيات مختلفة — كمدير يمكنك الدخول بأي حساب'
            : isOperator
              ? 'حسابات فريق شركتك — كل عامل يدخل بنفس صلاحيات الشركة'
              : isWorkerOnlyCreator
                ? 'عمالك المسجَّلون تحت إشرافك مباشرة'
                : 'المستخدمون التابعون لك ضمن صلاحياتك'
        }
        actions={
          canManage ? (
            <button onClick={() => setShowAddUser(true)} className="lux-btn">
              <Plus size={18} />
              <span>{isWorkerOnlyCreator || isOperator ? 'إضافة عامل' : 'إضافة مستخدم'}</span>
            </button>
          ) : undefined
        }
      />

      {/* Role Stats (one role only for an operator's workers — nothing to break down) */}
      {!isOperator && (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {roleGroups.map(({ role, users: roleUsers }) => {
          const config = roleConfig[role as keyof typeof roleConfig];
          const RoleIcon = config.icon;
          return (
            <div key={role} className={`${config.color} rounded-xl p-4 flex items-start justify-between gap-2`}>
              <div>
                <p className={metricValueCls}>{fmt.number(roleUsers.length)}</p>
                <p className={`mt-1 ${metricLabelCls}`}>{config.labelAr}</p>
              </div>
              <RoleIcon size={18} className="opacity-60 mt-0.5 shrink-0" />
            </div>
          );
        })}
      </div>
      )}

      {/* Role filter + search toolbar. This is the unified-directory control:
          choosing a role here replaces the old standalone Owners/Clients pages.
          When the admin narrows to Owners or Operating Companies, a shortcut to
          the richer detail dashboard for that segment appears on the left. */}
      <div className="bg-white rounded-xl border border-gray-100 p-3 space-y-3">
        {!isOperator && (
        <div className="flex items-center gap-2 flex-wrap">
          {(() => {
            const filters: { key: UserRole | 'all'; label: string }[] = [
              { key: 'all', label: 'الكل' },
              ...roleGroups.map((g) => ({
                key: g.role as UserRole,
                label: roleConfig[g.role as keyof typeof roleConfig].labelAr,
              })),
            ];
            return filters.map((f) => {
              const count =
                f.key === 'all'
                  ? visibleUsers.length
                  : visibleUsers.filter((u) => u.role === f.key).length;
              const active = roleFilter === f.key;
              return (
                <button
                  key={f.key}
                  onClick={() => { setRoleFilter(f.key); setPage(1); }}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--viora-primary)] text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f.label}
                  <span className={`ms-1.5 ${active ? 'text-white/80' : 'text-gray-400'}`}>{fmt.number(count)}</span>
                </button>
              );
            });
          })()}
        </div>
        )}

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-gray-400" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
              placeholder="بحث بالاسم أو البريد أو الجوال…"
              className="w-full ps-3 pe-9 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]"
            />
          </div>
          {isAdmin && roleFilter === 'owner' && (
            <button
              onClick={() => router.push('/owners')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[var(--viora-primary)] bg-[#F5EEE4] hover:bg-[#EFE4D5] transition-colors whitespace-nowrap"
            >
              <ExternalLink size={14} />
              لوحة الملّاك التفصيلية
            </button>
          )}
          {isAdmin && roleFilter === 'operator' && (
            <button
              onClick={() => router.push('/clients')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[var(--viora-primary)] bg-[#F5EEE4] hover:bg-[#EFE4D5] transition-colors whitespace-nowrap"
            >
              <ExternalLink size={14} />
              لوحة شركات التشغيل التفصيلية
            </button>
          )}
        </div>
      </div>

      {/* Users List */}
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>{isOperator ? 'العامل' : 'المستخدم'}</th>
                {!isOperator && <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>الدور</th>}
                <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>البريد</th>
                <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>الجوال</th>
                <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>الحالة</th>
                {canImpersonate && <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>تسجيل الدخول</th>}
                {canManage && <th className={`text-start px-5 py-3 ${tableHeadCls} text-gray-500`}>إجراءات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={7} className={`px-5 py-10 text-center ${emptyStateCls}`}>
                    لا توجد نتائج مطابقة للفلتر الحالي
                  </td>
                </tr>
              )}
              {pageItems.map(user => {
                const config = roleConfig[user.role];
                const RoleIcon = config.icon;
                return (
                  <tr
                    key={user.id}
                    className={`transition-colors ${canImpersonate ? 'hover:bg-blue-50/30 cursor-pointer' : ''}`}
                    onClick={() => { if (canImpersonate) setSelectedUser(user); }}
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 bg-[var(--viora-primary)] rounded-full flex items-center justify-center text-white ${badgeMicroCls}`}>
                          {user.name.charAt(0)}
                        </div>
                        <span className={`${tableCellCls} text-gray-900`}>{user.name}</span>
                      </div>
                    </td>
                    {!isOperator && (
                    <td className="px-5 py-4">
                      <span className={`inline-flex items-center gap-1.5 ${badgeCls} px-2.5 py-1 rounded-full ${config.color}`}>
                        <RoleIcon size={12} />
                        {config.labelAr}
                      </span>
                      {/* Admin-team role chip (RBAC matrix 2026-08-24) so the
                          CEO can see each admin's working area at a glance. */}
                      {user.role === 'admin' && user.adminRole && adminRoleConfig[user.adminRole] && (
                        <span className={`inline-flex items-center gap-1 ${badgeCls} px-2 py-0.5 rounded-full mr-1.5 ${adminRoleConfig[user.adminRole].color}`}>
                          {adminRoleConfig[user.adminRole].labelAr}
                        </span>
                      )}
                    </td>
                    )}
                    <td className="px-5 py-4">
                      <span className={`${tableCellCls} text-gray-500 flex items-center gap-1`}>
                        <Mail size={14} />
                        {user.email}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`${tableCellCls} text-gray-500 flex items-center gap-1`}>
                        <Phone size={14} />
                        {user.phone}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex flex-col gap-1 items-start">
                        {user.isActive ? (
                          <span className={`flex items-center gap-1 ${badgeCls} text-emerald-600 bg-emerald-50 px-2 py-1 rounded-full w-fit`}>
                            <CheckCircle size={12} /> نشط
                          </span>
                        ) : (
                          <span className={`flex items-center gap-1 ${badgeCls} text-red-600 bg-red-50 px-2 py-1 rounded-full w-fit`}>
                            <XCircle size={12} /> معطل
                          </span>
                        )}
                      </div>
                    </td>
                    {canImpersonate && (
                      <td className="px-5 py-4">
                        <button
                          onClick={(e) => { e.stopPropagation(); handleLoginAs(user); }}
                          disabled={!user.isActive || loggingIn}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                            user.isActive
                              ? 'bg-[var(--viora-primary)] text-white hover:bg-[var(--viora-primary-dark)] active:scale-95'
                              : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                          }`}
                        >
                          <LogIn size={13} />
                          دخول
                        </button>
                      </td>
                    )}
                    {canManage && (
                      <td className="px-5 py-4">
                        {isOperator && user.id === currentUser?.id ? (
                          // An operator can't edit/deactivate/delete its own
                          // row from here (the server rejects it too).
                          <span className="text-xs text-gray-300">—</span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); setEditingUser(user); }}
                              title="تعديل"
                              className="p-1.5 rounded-lg text-gray-500 hover:text-[var(--viora-primary)] hover:bg-gray-100 transition-colors"
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleUserActive(user.id); }}
                              title={user.isActive ? 'تعطيل' : 'تفعيل'}
                              className={`p-1.5 rounded-lg transition-colors ${user.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`}
                            >
                              <Power size={15} />
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDeleteUser(user); }}
                              title="حذف"
                              className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-2">
          <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />
        </div>
      </div>

      {/* ===== LOGIN INFO MODAL (admin only) ===== */}
      {selectedUser && canImpersonate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}
          onClick={() => setSelectedUser(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-gradient-to-l from-[var(--viora-primary)] to-[var(--viora-primary-dark)] p-5 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-white/20 rounded-full flex items-center justify-center text-white text-lg font-bold">
                  {selectedUser.name.charAt(0)}
                </div>
                <div>
                  <p className={cardTitleCls}>{selectedUser.name}</p>
                  <p className="text-white/70 text-xs mt-0.5 flex items-center gap-1">
                    {(() => { const Icon = roleConfig[selectedUser.role]?.icon; return Icon ? <Icon size={11} /> : null; })()}
                    {roleConfig[selectedUser.role]?.labelAr}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedUser(null)}
                className="p-1.5 hover:bg-white/20 rounded-lg transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* Login Credentials */}
            <div className="p-5 space-y-3">
              <p className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                <Shield size={15} className="text-[#C49A6C]" />
                بيانات تسجيل الدخول
              </p>

              {/* Email */}
              <div className="bg-gray-50 rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className={`${metaCls} mb-0.5`}>البريد الإلكتروني</p>
                  <p className="text-sm font-medium text-gray-800 truncate" dir="ltr">{selectedUser.email}</p>
                </div>
                <button
                  onClick={() => handleCopy(selectedUser.email, 'email')}
                  className="p-1.5 hover:bg-gray-200 rounded-lg transition-colors flex-shrink-0"
                  title="نسخ"
                >
                  {copied === 'email' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} className="text-gray-400" />}
                </button>
              </div>

              {/* Password */}
              <div className="bg-gray-50 rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-400 mb-0.5">كلمة المرور</p>
                  <p className="text-sm font-medium text-gray-800">demo123</p>
                </div>
                <button
                  onClick={() => handleCopy('demo123', 'pass')}
                  className="p-1.5 hover:bg-gray-200 rounded-lg transition-colors flex-shrink-0"
                  title="نسخ"
                >
                  {copied === 'pass' ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} className="text-gray-400" />}
                </button>
              </div>

              {/* Status badge */}
              <div className="flex items-center gap-2 mt-1">
                {selectedUser.isActive ? (
                  <span className="flex items-center gap-1 text-xs text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">
                    <CheckCircle size={12} /> الحساب نشط
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-red-600 bg-red-50 px-2.5 py-1 rounded-full">
                    <XCircle size={12} /> الحساب معطل
                  </span>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="px-5 pb-5 flex gap-2">
              <button
                onClick={() => {
                  setSelectedUser(null);
                  handleLoginAs(selectedUser);
                }}
                disabled={!selectedUser.isActive || loggingIn}
                className={`flex-1 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all ${
                  selectedUser.isActive
                    ? 'bg-[var(--viora-primary)] text-white hover:bg-[var(--viora-primary-dark)] active:scale-95'
                    : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                }`}
              >
                {loggingIn ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    جارٍ الدخول…
                  </>
                ) : (
                  <>
                    <LogIn size={16} />
                    دخول بهذا الحساب
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  const email = selectedUser.email;
                  setSelectedUser(null);
                  router.push(`/login?email=${encodeURIComponent(email)}`);
                }}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
              >
                صفحة الدخول
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddUser && currentUser && (
        <AddUserModal
          currentUser={currentUser}
          users={users}
          onClose={() => setShowAddUser(false)}
          onSave={(u) => addUser(u).then(() => setShowAddUser(false))}
        />
      )}

      {editingUser && currentUser && (
        <AddUserModal
          currentUser={currentUser}
          users={users}
          editUser={editingUser}
          onClose={() => setEditingUser(null)}
          onSave={(u) => addUser(u).then(() => setEditingUser(null))}
          onUpdate={(id, data) => updateUser(id, data).then(() => setEditingUser(null))}
        />
      )}
    </div>
  );
}

/* ===== Add / Edit User Modal ===== */
function AddUserModal({ currentUser, users, editUser, onClose, onSave, onUpdate }: {
  currentUser: User;
  /** Full visible-user list — used to source the "supervisor" picker for
   * admin/operator creating a worker, and to derive that worker's company
   * from the chosen supervisor (admin has no separate company field here). */
  users: User[];
  /** When provided, the modal runs in EDIT mode (prefilled + updates instead of creates). */
  editUser?: User;
  onClose: () => void;
  onSave: (u: User) => Promise<void>;
  onUpdate?: (id: string, data: Partial<User>) => Promise<void>;
}) {
  const isEdit = !!editUser;
  const [name, setName] = useState(editUser?.name ?? '');
  const [email, setEmail] = useState(editUser?.email ?? '');
  const [phone, setPhone] = useState(editUser?.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The creator may only assign roles below their own authority (e.g. an
  // operator can't create another admin/operator). The dropdown is built from
  // the same allow-list the server enforces. When editing, keep the user's
  // current role available even if it's outside the creator's add allow-list.
  // An operator adding a "عامل" never picks a role: every worker is a staff
  // account of its own company (role operator, same companyId) — the
  // dropdown is hidden and the role is fixed.
  const isOperatorStaffForm = currentUser.role === 'operator';
  const roles: UserRole[] = isOperatorStaffForm ? ['operator'] : assignableRoles(currentUser.role);
  const roleOptions: UserRole[] =
    isEdit && editUser && !roles.includes(editUser.role)
      ? [editUser.role, ...roles]
      : roles;
  const [role, setRole] = useState<UserRole>(
    isOperatorStaffForm ? 'operator' : (editUser?.role ?? roles[0] ?? 'cleaning_worker'),
  );
  const [supervisorId, setSupervisorId] = useState(editUser?.supervisorId ?? '');

  // Admin-team role (RBAC matrix 2026-08-24): only the root admin / CEO
  // (adminRole = null on their own account) may pick a team role while
  // creating/editing an admin account. '' = unrestricted root admin — the
  // server treats null the same way. Team members never see this field
  // (they cannot create or edit admins at all — server-enforced).
  const showAdminRolePicker =
    currentUser.role === 'admin' && !currentUser.adminRole && role === 'admin';
  const [adminRole, setAdminRole] = useState<AdminRole | ''>(editUser?.adminRole ?? '');

  // Is the selected role a worker role, and if so who may supervise it?
  const requiredSupervisorRole = supervisorRoleForWorkerRole(role);
  // A supervisor creating their own worker never needs a picker — they ARE
  // the supervisor (the server also force-sets this; sending it too just
  // keeps the optimistic preview accurate before the response lands). Only
  // admin/operator picking on someone else's behalf need to choose one.
  const showSupervisorPicker = !!requiredSupervisorRole && currentUser.role !== requiredSupervisorRole;
  const supervisorOptions = showSupervisorPicker
    ? users.filter(
        (u) =>
          u.role === requiredSupervisorRole &&
          u.isActive &&
          (currentUser.role === 'admin' || u.companyId === currentUser.companyId),
      )
    : [];

  // Admin creating/editing a cleaning/maintenance SUPERVISOR account directly
  // (not a worker, which gets its company from the chosen supervisor above,
  // and not an operator/other role, which never carries a company) has no
  // other way to say which company this manager belongs to — the server
  // rejects a company-scoped role with no companyId (missing_company). Only
  // admin needs this: operators/supervisors creating their own team already
  // get companyId force-set from their own scope server-side.
  const [companies, setCompanies] = useState<Company[]>([]);
  const showCompanyPicker = currentUser.role === 'admin' && roleRequiresCompany(role) && !requiredSupervisorRole;
  const [selectedCompanyId, setSelectedCompanyId] = useState(editUser?.companyId ?? '');
  useEffect(() => {
    if (currentUser.role !== 'admin') return;
    let alive = true;
    api.getCompanies().then((all) => { if (alive) setCompanies(all); }).catch(() => {});
    return () => { alive = false; };
  }, [currentUser.role]);
  const companyTargetType = role === 'cleaning_supervisor' ? 'cleaning' : role === 'maintenance_supervisor' ? 'maintenance' : null;
  const companyOptions = companyTargetType
    ? companies.filter((c) => c.type === companyTargetType && c.status === 'active')
    : [];

  // Admin creating/editing an OPERATOR account directly needs to name the
  // operating company that account manages — unlike cleaning/maintenance
  // supervisors, there's no existing company to pick from a list here (a
  // freshly-converted operator has none yet); the server creates the
  // Company row from this name (see POST/PATCH /api/users). If we're just
  // editing a user who is ALREADY an operator, the field is pre-filled with
  // their current company's name and becomes an optional rename instead of
  // a hard requirement.
  const showOperatorCompanyField = currentUser.role === 'admin' && role === 'operator';
  const operatorAlreadyHasCompany = isEdit && editUser?.role === 'operator' && !!editUser.companyId;
  const [operatorCompanyName, setOperatorCompanyName] = useState(
    operatorAlreadyHasCompany ? (editUser?.companyName ?? '') : '',
  );
  // Required unless we're editing a user who is already an operator with a
  // company — there it's an optional rename, not a first-time creation.
  const operatorCompanyRequired = showOperatorCompanyField && !operatorAlreadyHasCompany;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    // Safety: never submit a role outside the allowed option list.
    if (!roleOptions.includes(role)) return;
    if (showSupervisorPicker && !supervisorId) return; // a worker must have a supervisor picked
    if (showCompanyPicker && !selectedCompanyId) return; // a supervisor account must have a company picked
    if (operatorCompanyRequired && !operatorCompanyName.trim()) return; // a new operating company needs a name

    setError(null);
    setSaving(true);
    try {
      // EDIT mode: update the existing user in place (no id/company churn).
      if (isEdit && editUser && onUpdate) {
        await onUpdate(editUser.id, {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          // role is privilege-bearing: the server only accepts it from an
          // admin, and an operator's worker never changes role anyway.
          ...(isOperatorStaffForm ? {} : { role }),
          ...(requiredSupervisorRole
            ? { supervisorId: currentUser.role === requiredSupervisorRole ? currentUser.id : supervisorId }
            : {}),
          ...(showCompanyPicker ? { companyId: selectedCompanyId } : {}),
          ...(showOperatorCompanyField ? { companyName: operatorCompanyName.trim() } : {}),
          ...(showAdminRolePicker ? { adminRole: adminRole || null } : {}),
        });
        return;
      }

      // CREATE mode ------------------------------------------------------------
      // Team roles (cleaning/maintenance) inherit the creator's company so they
      // surface under the creator's tenant. Admins have no company of their
      // own, so for a worker role their company is derived from the chosen
      // supervisor instead (a worker always lives in its supervisor's company);
      // for a supervisor role itself, the admin picks the company directly.
      const chosenSupervisor = showSupervisorPicker ? users.find((u) => u.id === supervisorId) : undefined;
      const companyId =
        isOperatorStaffForm
          ? currentUser.companyId
          : currentUser.role === 'admin' && chosenSupervisor
          ? chosenSupervisor.companyId
          : currentUser.role === 'admin' && showCompanyPicker
            ? selectedCompanyId
            : currentUser.role !== 'admin' && roleRequiresCompany(role)
              ? currentUser.companyId
              : undefined;
      await onSave({
        id: makeTempUserId(),
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role,
        ...(companyId ? { companyId } : {}),
        ...(requiredSupervisorRole
          ? { supervisorId: currentUser.role === requiredSupervisorRole ? currentUser.id : supervisorId }
          : {}),
        ...(showOperatorCompanyField ? { companyName: operatorCompanyName.trim() } : {}),
        ...(showAdminRolePicker ? { adminRole: adminRole || null } : {}),
        createdAt: new Date().toISOString().slice(0, 10),
        isActive: true,
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError(
        code === 'email_exists'
          ? 'البريد مسجّل مسبقاً'
          : code === 'owner_creation_operator_only'
            ? 'إضافة الملاك متاحة لشركات التشغيل فقط'
            : isOperatorStaffForm
              ? 'تعذّر حفظ العامل'
              : 'تعذّر حفظ المستخدم',
      );
      setSaving(false);
    }
  };

  // A supervisor creating their own worker: title/subtitle read as "add a
  // worker" rather than the generic multi-role wording (matches the page
  // header button — see isWorkerOnlyCreator above).
  const isWorkerOnlyCreator = currentUser.role === 'cleaning_supervisor' || currentUser.role === 'maintenance_supervisor';
  const workerWording = isWorkerOnlyCreator || isOperatorStaffForm;

  return (
    <CreateModalShell
      icon={<Users size={19} />}
      title={
        isEdit
          ? (isOperatorStaffForm ? 'تعديل بيانات العامل' : 'تعديل بيانات المستخدم')
          : workerWording ? 'إضافة عامل جديد' : 'إضافة مستخدم جديد'
      }
      subtitle={
        isEdit
          ? (isOperatorStaffForm ? 'حدّث بيانات العامل' : 'حدّث بيانات العضو وصلاحياته')
          : isOperatorStaffForm
            ? 'سيُضاف العامل إلى فريق شركتك ويدخل بنفس صلاحيات الشركة'
            : isWorkerOnlyCreator
              ? 'سيُسجَّل العامل تحت إشرافك مباشرة'
              : 'أنشئ حساباً جديداً وحدّد دوره'
      }
      onClose={onClose}
      onSubmit={submit}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction disabled={saving}>
          <Check size={18} />
          <span>{isEdit ? 'حفظ التعديلات' : workerWording ? 'حفظ العامل' : 'حفظ المستخدم'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center gap-3">
            <span className="lux-avatar h-12 w-12 text-base">{name.trim() ? name.trim().charAt(0) : '؟'}</span>
            <div className="min-w-0">
              <div className="truncate font-bold text-[#2B2B2B]">{name.trim() || (workerWording ? 'اسم العامل' : 'اسم المستخدم')}</div>
              <div className="truncate text-xs text-[#6E6E6E] flex items-center gap-1">
              {(() => { const Icon = roleConfig[role].icon; return <Icon size={12} />; })()}
              {isOperatorStaffForm ? 'عامل' : roleConfig[role].labelAr}
            </div>
            </div>
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Mail size={14} className="text-[#C49A6C]" /> البريد</span>
              <span className="truncate font-medium text-[#2B2B2B]" dir="ltr">{email.trim() || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Phone size={14} className="text-[#C49A6C]" /> الجوال</span>
              <span className="truncate font-medium text-[#2B2B2B]" dir="ltr">{phone.trim() || '—'}</span>
            </div>
            {!isOperatorStaffForm && (
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><Shield size={14} className="text-[#C49A6C]" /> الدور</span>
              <span className="font-medium text-[#2B2B2B]">
                {roleConfig[role].labelAr}
                {showAdminRolePicker && adminRole ? ` — ${adminRoleConfig[adminRole].labelAr}` : ''}
              </span>
            </div>
            )}
          </div>
        </PreviewCard>
      }
    >
          <FormSection n={1} title={workerWording ? 'بيانات العامل' : 'بيانات المستخدم'}>
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">الاسم <span className="text-red-500">*</span></label>
            <input value={name} onChange={e => setName(e.target.value)} required placeholder="مثال: محمد عبدالله" className="lux-input w-full" />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">البريد الإلكتروني <span className="text-red-500">*</span></label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="user@viora.sa" dir="ltr" className="lux-input w-full" />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">الجوال</label>
            <PhoneInput value={phone} onChange={setPhone} />
          </div>
          {!isOperatorStaffForm && (
          <div>
            <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">الدور</label>
            <select
              value={role}
              onChange={e => {
                const newRole = e.target.value as UserRole;
                setRole(newRole);
                setSupervisorId('');
                setSelectedCompanyId('');
                setOperatorCompanyName(
                  newRole === 'operator' && editUser?.role === 'operator' ? (editUser.companyName ?? '') : '',
                );
              }}
              className="lux-input w-full"
            >
              {roleOptions.map(r => (
                <option key={r} value={r}>{roleConfig[r].labelAr}</option>
              ))}
            </select>
          </div>
          )}
          {showAdminRolePicker && (
            <div>
              <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">الدور الإداري</label>
              <select
                value={adminRole}
                onChange={e => setAdminRole(e.target.value as AdminRole | '')}
                className="lux-input w-full"
              >
                <option value="">صلاحية كاملة (الإدارة العليا)</option>
                {(Object.keys(adminRoleConfig) as AdminRole[]).map(r => (
                  <option key={r} value={r}>{adminRoleConfig[r].labelAr}</option>
                ))}
              </select>
              <p className="text-xs text-gray-400 mt-1">
                {adminRole
                  ? adminRoleConfig[adminRole].descAr
                  : 'وصول غير مقيد لكل الوحدات — خاص بالإدارة العليا فقط.'}
              </p>
            </div>
          )}
          {showSupervisorPicker && (
            <div>
              <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">
                المشرف المسؤول <span className="text-red-500">*</span>
              </label>
              <select
                value={supervisorId}
                onChange={e => setSupervisorId(e.target.value)}
                required
                className="lux-input w-full"
              >
                <option value="">اختر المشرف…</option>
                {supervisorOptions.map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              {supervisorOptions.length === 0 && (
                <p className="text-xs text-red-400 mt-1">
                  لا يوجد مشرف {roleConfig[requiredSupervisorRole!].labelAr} متاح لهذا العامل. أضِف مشرفاً أولاً.
                </p>
              )}
              <p className="text-xs text-gray-400 mt-1">
                هذا العامل يكون تحت إشراف هذا المشرف فقط، ولا يقدر أي مشرف آخر إسناد مهام له.
              </p>
            </div>
          )}
          {showCompanyPicker && (
            <div>
              <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">
                الشركة <span className="text-red-500">*</span>
              </label>
              <select
                value={selectedCompanyId}
                onChange={e => setSelectedCompanyId(e.target.value)}
                required
                className="lux-input w-full"
              >
                <option value="">اختر الشركة…</option>
                {companyOptions.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {companyOptions.length === 0 && (
                <p className="text-xs text-red-400 mt-1">
                  لا توجد شركة {role === 'cleaning_supervisor' ? 'نظافة' : 'صيانة'} نشطة متاحة. أضِف الشركة أولاً من شاشة العملاء.
                </p>
              )}
              <p className="text-xs text-gray-400 mt-1">
                هذا الحساب يُربط بهذه الشركة كأحد مشرفيها.
              </p>
            </div>
          )}
          {showOperatorCompanyField && (
            <div>
              <label className="block text-sm font-medium text-[#6E6E6E] mb-1.5">
                اسم شركة التشغيل {operatorCompanyRequired && <span className="text-red-500">*</span>}
              </label>
              <input
                value={operatorCompanyName}
                onChange={e => setOperatorCompanyName(e.target.value)}
                required={operatorCompanyRequired}
                placeholder="مثال: شركة منازل الراقية للتشغيل"
                className="lux-input w-full"
              />
              <p className="text-xs text-gray-400 mt-1">
                {operatorAlreadyHasCompany
                  ? 'اتركه كما هو للإبقاء على اسم الشركة الحالي، أو عدّله لإعادة تسميتها.'
                  : 'سيتم إنشاء شركة تشغيل جديدة بهذا الاسم وربط هذا الحساب بها كمديرها.'}
              </p>
            </div>
          )}
          {!isEdit && (
            <p className="text-xs text-gray-400">كلمة المرور الافتراضية: <span className="font-mono">demo123</span></p>
          )}
          {error && <p className="text-sm text-red-500">{error}</p>}
          </FormSection>
    </CreateModalShell>
  );
}

// Page-level access gate (blocks direct-URL access by unauthorized roles).
export default function UsersPage() {
  return (
    <RouteGuard>
      <UsersPageContent />
    </RouteGuard>
  );
}
