'use client';

// Clients / Operating Companies (العملاء — شركات التشغيل).
// A full directory of every company on the platform (all statuses), with
// search, type/status filters, and a detail sheet. Distinct from /onboarding
// which focuses only on the pending approval workflow. Admin-only (RouteGuard).

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Sparkles,
  Wrench,
  Search,
  Phone,
  Mail,
  X,
  Users,
  CheckCircle2,
  Clock,
  FileText,
  Plus,
  Info,
  Home,
  UserCog,
  BarChart3,
  Link2,
  Unlink,
  ArrowLeftRight,
  Trash2,
  Power,
  Percent,
  ClipboardList,
  Loader2,
  Briefcase,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import CompanyOwnersSection from '@/components/finance/CompanyOwnersSection';
import PhoneInput from '@/components/ui/PhoneInput';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import {
  cardTitleCls,
  metaCls,
  badgeCls,
  badgeMicroCls,
  metricValueCls,
  metricLabelCls,
  modalTitleCls,
  navCls,
  labelCls,
  buttonCls,
  emptyStateCls,
} from '@/components/ui/typography';
import { useAppStore } from '@/store';
import { roleConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import type {
  Company,
  CompanyType,
  CompanyStatus,
  Plan,
  Property,
  Unit,
  User,
  UserRole,
  UnitStatus,
} from '@/types';

/** Small POST/DELETE/PATCH helper that unwraps the { ok, data } envelope. */
async function sendJson<T>(
  url: string,
  method: 'POST' | 'DELETE' | 'PATCH',
  body?: unknown,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error ?? 'request failed');
  return json.data as T;
}

const GOLD = '#C49A6C';

const TYPE_META: Record<CompanyType, { labelAr: string; icon: React.ElementType }> = {
  operator: { labelAr: 'تشغيل', icon: Building2 },
  cleaning: { labelAr: 'نظافة', icon: Sparkles },
  maintenance: { labelAr: 'صيانة', icon: Wrench },
  // Legacy billing-only shells for individual owner accounts — excluded from
  // this list server-side (GET /api/companies), never rendered here in
  // practice. No new owner-type Company is created since 2026-08-24.
  owner: { labelAr: 'مالك', icon: Building2 },
};

const STATUS_META: Record<CompanyStatus, { labelAr: string; color: string }> = {
  pending: { labelAr: 'طلب جديد', color: 'bg-blue-100 text-blue-700' },
  awaiting_payment: { labelAr: 'بانتظار الدفع', color: 'bg-amber-100 text-amber-700' },
  active: { labelAr: 'مُفعّلة', color: 'bg-emerald-100 text-emerald-700' },
  suspended: { labelAr: 'موقوفة', color: 'bg-gray-200 text-gray-600' },
  rejected: { labelAr: 'مرفوضة', color: 'bg-red-100 text-red-700' },
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok || !body.ok) throw new Error(body.error ?? 'request failed');
  return body.data as T;
}

function ClientsPageContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  const canManage = currentUser?.role === 'admin';

  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CompanyStatus>('all');
  const [selected, setSelected] = useState<Company | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getJson<Company[]>('/api/companies');
      setCompanies(data);
    } catch {
      setError('تعذّر تحميل العملاء');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer to a macrotask so the initial setState inside load() doesn't run
    // synchronously within the effect (avoids cascading-render lint/warning).
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const counts = useMemo(() => {
    const by = (s: CompanyStatus) => companies.filter((c) => c.status === s).length;
    return {
      total: companies.length,
      active: by('active'),
      pending: by('pending') + by('awaiting_payment'),
    };
  }, [companies]);

  const filtered = companies.filter((c) => {
    const matchesQuery =
      c.name.toLowerCase().includes(query.trim().toLowerCase()) ||
      c.contactName.toLowerCase().includes(query.trim().toLowerCase());
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 8);

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="دليل الشركاء"
          badgeIcon={Briefcase}
          title="العملاء (شركات التشغيل)"
          description="دليل شركات التشغيل والنظافة والصيانة على المنصة"
          actions={
            canManage ? (
              <button onClick={() => setShowAdd(true)} className="lux-btn">
                <Plus size={16} /> إضافة شركة
              </button>
            ) : undefined
          }
        />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-3 mb-6">
        <Summary icon={Users} label="إجمالي العملاء" value={counts.total} />
        <Summary icon={CheckCircle2} label="مُفعّلة" value={counts.active} color="#3BA776" />
        <Summary icon={Clock} label="قيد الإجراء" value={counts.pending} color="#B9802F" />
      </div>

      {/* Search + filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم الشركة أو جهة الاتصال…"
            className="w-full ps-10 pe-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 focus:border-[#C49A6C] bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
        >
          <option value="all">كل الحالات</option>
          {(Object.keys(STATUS_META) as CompanyStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_META[s].labelAr}</option>
          ))}
        </select>
      </div>

      {/* List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center text-gray-400">
          جارٍ التحميل…
        </div>
      ) : error ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <p className="text-red-500 mb-3">{error}</p>
          <button onClick={load} className={buttonCls} style={{ color: GOLD }}>
            إعادة المحاولة
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <Building2 className="mx-auto text-gray-300 mb-3" size={40} />
          <p className="text-gray-500">لا يوجد عملاء مطابقون</p>
        </div>
      ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {pageItems.map((c) => {
            const TypeIcon = TYPE_META[c.type].icon;
            return (
              <button
                key={c.id}
                onClick={() => setSelected(c)}
                className="text-start bg-white rounded-2xl border border-gray-100 p-4 hover:border-[#C49A6C] hover:shadow-sm transition-all"
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: '#F7F4EF' }}
                  >
                    <TypeIcon size={18} style={{ color: GOLD }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`${cardTitleCls} text-gray-900 truncate`}>{c.name}</p>
                    <p className={`${metaCls} truncate`}>{c.contactName}</p>
                  </div>
                  <span className={`px-2 py-1 rounded-full shrink-0 ${badgeCls} ${STATUS_META[c.status].color}`}>
                    {STATUS_META[c.status].labelAr}
                  </span>
                </div>
                <div className={`flex items-center gap-4 mt-3 pt-3 border-t border-gray-50 ${metaCls}`}>
                  <span className="flex items-center gap-1">
                    <TypeIcon size={12} /> {TYPE_META[c.type].labelAr}
                  </span>
                  {c.crNumber && (
                    <span className="flex items-center gap-1">
                      <FileText size={12} /> {c.crNumber}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />
        </>
      )}

      {selected && <ClientDetail company={selected} onClose={() => setSelected(null)} />}

      {showAdd && (
        <AddCompanyModal
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function Summary({
  icon: Icon,
  label,
  value,
  color = GOLD,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  color?: string;
}) {
  const fmt = useFormat();
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="flex items-center justify-between mb-2">
        <p className={metricLabelCls}>{label}</p>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${color}1a` }}>
          <Icon size={16} style={{ color }} />
        </div>
      </div>
      <p className={`${metricValueCls} text-gray-900`}>{fmt.number(value)}</p>
    </div>
  );
}

type DetailTab = 'overview' | 'properties' | 'staff' | 'owners' | 'reports';

interface DetailTabDef {
  id: DetailTab;
  labelAr: string;
  icon: React.ElementType;
  /** When true, only admins see this tab (its backing APIs are admin-only). */
  adminOnly?: boolean;
}

const DETAIL_TABS: DetailTabDef[] = [
  { id: 'overview', labelAr: 'نظرة عامة', icon: Info },
  { id: 'properties', labelAr: 'العقارات والوحدات', icon: Home, adminOnly: true },
  { id: 'staff', labelAr: 'فريق العمل', icon: UserCog, adminOnly: true },
  { id: 'owners', labelAr: 'الملاك الشركاء', icon: Users, adminOnly: true },
  { id: 'reports', labelAr: 'التقرير التشغيلي', icon: BarChart3, adminOnly: true },
];

/**
 * The full Company Detail experience. Replaces the old read-only sheet with a
 * tabbed profile:
 *   - overview   : contact + registration facts (all permitted roles)
 *   - properties : link / unlink properties, and reassign units (admin-only)
 *   - staff      : view / add / manage team members scoped to this company
 *                  (admin-only)
 *   - owners     : the owners partnered with this company (property owners +
 *                  staffed 'owner' users) as cards with live payment figures
 *                  and a one-click settlement action (admin-only)
 *   - reports    : a companyId-aggregated operational report (admin-only)
 *
 * The management tabs are gated to admins because their backing endpoints are
 * admin-only server-side; non-admin viewers (e.g. owner) get the read-only
 * Overview so the sidebar link they were granted never lands them on failing
 * API calls.
 */
function ClientDetail({ company, onClose }: { company: Company; onClose: () => void }) {
  const isAdmin = useAppStore((s) => s.currentUser?.role === 'admin');
  const TypeIcon = TYPE_META[company.type].icon;
  const [tab, setTab] = useState<DetailTab>('overview');
  const visibleTabs = DETAIL_TABS.filter((t) => isAdmin || !t.adminOnly);

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-3xl lg:rounded-2xl rounded-t-2xl max-h-[92vh] flex flex-col animate-slide-in">
        {/* Header */}
        <div className="shrink-0 bg-white border-b border-gray-100 p-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ backgroundColor: '#F7F4EF' }}>
                <TypeIcon size={22} style={{ color: GOLD }} />
              </div>
              <div>
                <p className={`${modalTitleCls} text-gray-900`}>{company.name}</p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className={`px-2 py-0.5 rounded-full ${badgeCls} ${STATUS_META[company.status].color}`}>
                    {STATUS_META[company.status].labelAr}
                  </span>
                  <span className={metaCls}>{TYPE_META[company.type].labelAr}</span>
                </div>
              </div>
            </div>
            <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg">
              <X size={18} />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 mt-4 overflow-x-auto no-scrollbar">
            {visibleTabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-1.5 ${navCls} px-3 py-2 rounded-xl whitespace-nowrap transition-colors ${
                    active ? 'text-white' : 'text-gray-500 hover:bg-gray-100'
                  }`}
                  style={active ? { backgroundColor: GOLD } : undefined}
                >
                  <Icon size={15} /> {t.labelAr}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab body */}
        <div className="p-4 overflow-y-auto flex-1">
          {tab === 'overview' && <OverviewTab company={company} />}
          {isAdmin && tab === 'properties' && <PropertiesTab company={company} />}
          {isAdmin && tab === 'staff' && <StaffTab company={company} />}
          {isAdmin && tab === 'owners' && <OwnersTab company={company} />}
          {isAdmin && tab === 'reports' && <ReportsTab company={company} />}
        </div>
      </div>
    </div>
  );
}

function OverviewTab({ company }: { company: Company }) {
  const fmt = useFormat();
  const isAdmin = useAppStore((s) => s.currentUser?.role === 'admin');
  const [override, setOverride] = useState(company.unitLimitOverride?.toString() ?? '');
  const [savingOverride, setSavingOverride] = useState(false);

  const saveOverride = async () => {
    const trimmed = override.trim();
    const value = trimmed === '' ? null : Number(trimmed);
    if (value !== null && !Number.isInteger(value)) return;
    setSavingOverride(true);
    try {
      await sendJson(`/api/companies/${company.id}`, 'PATCH', { unitLimitOverride: value });
    } finally {
      setSavingOverride(false);
    }
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-2 mb-4">
        <a href={`tel:${company.contactPhone}`} className="flex items-center gap-2 p-3 bg-gray-50 rounded-xl text-sm">
          <Phone size={16} style={{ color: GOLD }} />
          <span dir="ltr" className="text-gray-700">{company.contactPhone}</span>
        </a>
        <a href={`mailto:${company.contactEmail}`} className="flex items-center gap-2 p-3 bg-gray-50 rounded-xl text-sm">
          <Mail size={16} style={{ color: GOLD }} />
          <span dir="ltr" className="text-gray-700 truncate">{company.contactEmail}</span>
        </a>
      </div>
      <div className="space-y-2">
        <DetailRow label="جهة الاتصال" value={company.contactName} />
        <DetailRow label="النوع" value={TYPE_META[company.type].labelAr} />
        {company.crNumber && <DetailRow label="السجل التجاري" value={company.crNumber} />}
        {company.vatNumber && <DetailRow label="الرقم الضريبي" value={company.vatNumber} />}
        <DetailRow label="تاريخ التسجيل" value={fmt.date(company.createdAt)} />
        {company.adminNote && <DetailRow label="ملاحظة" value={company.adminNote} />}
      </div>
      {isAdmin && (
        <div className="mt-4 p-3 bg-gray-50 rounded-xl">
          <label className={`${labelCls} text-gray-500 mb-1.5 block`}>
            حد الوحدات المخصص لهذا الحساب (اتركه فارغاً لاستخدام حد الباقة)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={override}
              onChange={(e) => setOverride(e.target.value)}
              placeholder="حد الباقة الافتراضي"
              className="lux-input flex-1 text-sm"
            />
            <button onClick={saveOverride} disabled={savingOverride} className="lux-btn-outline text-sm px-3 py-2">
              {savingOverride ? '...' : 'حفظ'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Properties & Units tab — link/unlink properties + reassign units.
// ---------------------------------------------------------------------------

interface PropertyWithCount extends Property {
  unitCount: number;
}
interface UnitWithProperty extends Unit {
  propertyName: string;
}

function PropertiesTab({ company }: { company: Company }) {
  const [assigned, setAssigned] = useState<PropertyWithCount[]>([]);
  const [available, setAvailable] = useState<PropertyWithCount[]>([]);
  const [units, setUnits] = useState<UnitWithProperty[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reassignUnit, setReassignUnit] = useState<UnitWithProperty | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [props, us] = await Promise.all([
        getJson<{ assigned: PropertyWithCount[]; available: PropertyWithCount[] }>(
          `/api/companies/${company.id}/properties`,
        ),
        getJson<UnitWithProperty[]>(`/api/companies/${company.id}/units`),
      ]);
      setAssigned(props.assigned);
      setAvailable(props.available);
      setUnits(us);
    } catch {
      setError('تعذّر تحميل العقارات');
    } finally {
      setLoading(false);
    }
  }, [company.id]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function linkProperty(propertyId: string) {
    setBusy(propertyId);
    try {
      await sendJson(`/api/companies/${company.id}/properties`, 'POST', { propertyId });
      await load();
    } catch {
      setError('تعذّر ربط العقار');
    } finally {
      setBusy(null);
    }
  }
  async function unlinkProperty(propertyId: string) {
    setBusy(propertyId);
    try {
      await sendJson(`/api/companies/${company.id}/properties`, 'DELETE', { propertyId });
      await load();
    } catch {
      setError('تعذّر فك الربط');
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="space-y-5">
      {error && <p className="text-sm text-red-500">{error}</p>}

      {/* Assigned properties */}
      <section>
        <SectionTitle icon={Home} title="العقارات المرتبطة" count={assigned.length} />
        {assigned.length === 0 ? (
          <EmptyBox text="لا توجد عقارات مرتبطة بهذه الشركة بعد" />
        ) : (
          <div className="space-y-2">
            {assigned.map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl">
                <div className="w-9 h-9 rounded-lg bg-[#F7F4EF] flex items-center justify-center shrink-0">
                  <Building2 size={16} style={{ color: GOLD }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{p.nameAr || p.name}</p>
                  <p className={metaCls}>{p.city} · {p.unitCount} وحدة</p>
                </div>
                <button
                  onClick={() => unlinkProperty(p.id)}
                  disabled={busy === p.id}
                  className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 disabled:opacity-50"
                >
                  {busy === p.id ? <Loader2 size={13} className="animate-spin" /> : <Unlink size={13} />} فك الربط
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Available to link */}
      <section>
        <SectionTitle icon={Link2} title="عقارات متاحة للربط" count={available.length} />
        {available.length === 0 ? (
          <EmptyBox text="لا توجد عقارات أخرى متاحة" />
        ) : (
          <div className="space-y-2">
            {available.map((p) => (
              <div key={p.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl">
                <div className="w-9 h-9 rounded-lg bg-gray-50 flex items-center justify-center shrink-0">
                  <Building2 size={16} className="text-gray-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{p.nameAr || p.name}</p>
                  <p className={metaCls}>
                    {p.city} · {p.unitCount} وحدة
                    {p.companyId ? ' · مرتبط بشركة أخرى' : ''}
                  </p>
                </div>
                <button
                  onClick={() => linkProperty(p.id)}
                  disabled={busy === p.id}
                  className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg text-white disabled:opacity-50"
                  style={{ backgroundColor: GOLD }}
                >
                  {busy === p.id ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />} ربط
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Units (reassign) */}
      <section>
        <SectionTitle icon={ClipboardList} title="وحدات الشركة" count={units.length} />
        {units.length === 0 ? (
          <EmptyBox text="لا توجد وحدات ضمن عقارات هذه الشركة" />
        ) : (
          <div className="space-y-2">
            {units.map((u) => (
              <div key={u.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">
                    وحدة {u.unitNumber} · {u.propertyName}
                  </p>
                  <p className={metaCls}>{UNIT_STATUS_LABEL[u.status] ?? u.status}</p>
                </div>
                {assigned.length > 1 && (
                  <button
                    onClick={() => setReassignUnit(u)}
                    className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg text-gray-700 bg-gray-100 hover:bg-gray-200"
                  >
                    <ArrowLeftRight size={13} /> نقل
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {reassignUnit && (
        <ReassignUnitModal
          company={company}
          unit={reassignUnit}
          properties={assigned}
          onClose={() => setReassignUnit(null)}
          onDone={() => {
            setReassignUnit(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function ReassignUnitModal({
  company,
  unit,
  properties,
  onClose,
  onDone,
}: {
  company: Company;
  unit: UnitWithProperty;
  properties: PropertyWithCount[];
  onClose: () => void;
  onDone: () => void;
}) {
  // Only offer destination properties that differ from the unit's current one.
  const targets = properties.filter((p) => p.id !== unit.propertyId);
  const [targetPropertyId, setTargetPropertyId] = useState(targets[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!targetPropertyId) return;
    setSaving(true);
    setError(null);
    try {
      await sendJson(`/api/companies/${company.id}/units`, 'POST', {
        unitId: unit.id,
        targetPropertyId,
      });
      onDone();
    } catch {
      setError('تعذّر نقل الوحدة');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#2B2B2B]/50" onClick={onClose} />
      <div className="relative bg-white rounded-2xl w-full max-w-sm p-5 animate-slide-in">
        <h3 className={`${modalTitleCls} text-gray-900 mb-1`}>نقل الوحدة {unit.unitNumber}</h3>
        <p className={`${metaCls} mb-4`}>اختر العقار الوجهة ضمن عقارات نفس الشركة.</p>
        {targets.length === 0 ? (
          <p className="text-sm text-gray-500 mb-4">لا يوجد عقار آخر لنقل الوحدة إليه.</p>
        ) : (
          <select
            value={targetPropertyId}
            onChange={(e) => setTargetPropertyId(e.target.value)}
            className={companyInputCls + ' mb-4'}
          >
            {targets.map((p) => (
              <option key={p.id} value={p.id}>{p.nameAr || p.name}</option>
            ))}
          </select>
        )}
        {error && <p className="text-sm text-red-500 mb-3">{error}</p>}
        <div className="flex gap-2">
          <button onClick={onClose} className={`flex-1 ${buttonCls} py-2.5 rounded-xl border border-gray-200 text-gray-600`}>
            إلغاء
          </button>
          <button
            onClick={submit}
            disabled={saving || !targetPropertyId || targets.length === 0}
            className={`flex-1 flex items-center justify-center gap-1 ${buttonCls} py-2.5 rounded-xl text-white disabled:opacity-50`}
            style={{ backgroundColor: GOLD }}
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <ArrowLeftRight size={15} />} نقل
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Staff tab — company-scoped team management.
// ---------------------------------------------------------------------------

function StaffTab({ company }: { company: Company }) {
  const [staff, setStaff] = useState<User[]>([]);
  const [allowedRoles, setAllowedRoles] = useState<UserRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getJson<{ staff: User[]; allowedRoles: UserRole[] }>(
        `/api/companies/${company.id}/staff`,
      );
      setStaff(data.staff);
      setAllowedRoles(data.allowedRoles);
    } catch {
      setError('تعذّر تحميل فريق العمل');
    } finally {
      setLoading(false);
    }
  }, [company.id]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function toggleActive(u: User) {
    setBusy(u.id);
    try {
      await sendJson(`/api/companies/${company.id}/staff/${u.id}`, 'PATCH', { isActive: !u.isActive });
      await load();
    } catch {
      setError('تعذّر تحديث الحالة');
    } finally {
      setBusy(null);
    }
  }
  async function removeStaff(u: User) {
    setBusy(u.id);
    try {
      await sendJson(`/api/companies/${company.id}/staff/${u.id}`, 'DELETE');
      await load();
    } catch {
      setError('تعذّر إزالة العضو');
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionTitle icon={UserCog} title="أعضاء الفريق" count={staff.length} />
        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg text-white"
          style={{ backgroundColor: GOLD }}
        >
          <Plus size={14} /> إضافة عضو
        </button>
      </div>
      {error && <p className="text-sm text-red-500">{error}</p>}

      {staff.length === 0 ? (
        <EmptyBox text="لا يوجد أعضاء في هذه الشركة بعد" />
      ) : (
        <div className="space-y-2">
          {staff.map((u) => (
            <div key={u.id} className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl">
              <div className={`w-9 h-9 rounded-full bg-[#F7F4EF] flex items-center justify-center shrink-0 ${badgeMicroCls}`} style={{ color: GOLD }}>
                {u.name.charAt(0)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{u.name}</p>
                <p className={`${metaCls} truncate`}>
                  {roleConfig[u.role]?.labelAr ?? u.role}
                  {!u.isActive && ' · موقوف'}
                </p>
              </div>
              <button
                onClick={() => toggleActive(u)}
                disabled={busy === u.id}
                title={u.isActive ? 'إيقاف' : 'تفعيل'}
                className={`p-1.5 rounded-lg disabled:opacity-50 ${u.isActive ? 'text-emerald-600 bg-emerald-50' : 'text-gray-400 bg-gray-100'}`}
              >
                <Power size={15} />
              </button>
              <button
                onClick={() => removeStaff(u)}
                disabled={busy === u.id}
                title="إزالة من الشركة"
                className="p-1.5 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 disabled:opacity-50"
              >
                <Trash2 size={15} />
              </button>
            </div>
          ))}
        </div>
      )}

      {showAdd && (
        <AddStaffModal
          company={company}
          allowedRoles={allowedRoles}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Owners tab — owners partnered with this company. Delegates to the shared
// CompanyOwnersSection (also used on an operator's own /dashboard) so the
// card + settlement logic lives in one place.
// ---------------------------------------------------------------------------

function OwnersTab({ company }: { company: Company }) {
  return <CompanyOwnersSection companyId={company.id} />;
}

function AddStaffModal({
  company,
  allowedRoles,
  onClose,
  onSaved,
}: {
  company: Company;
  allowedRoles: UserRole[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>(allowedRoles[0] ?? 'cleaning_worker');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const canSave = name.trim() && emailValid && role;

  async function submit() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await sendJson(`/api/companies/${company.id}/staff`, 'POST', {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error && e.message === 'email_exists' ? 'البريد مسجّل مسبقاً' : 'تعذّر إضافة العضو');
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#2B2B2B]/50" onClick={onClose} />
      <div className="relative bg-white rounded-2xl w-full max-w-sm p-5 animate-slide-in max-h-[85vh] overflow-y-auto">
        <h3 className={`${modalTitleCls} text-gray-900 mb-4`}>إضافة عضو لفريق {company.name}</h3>
        <div className="space-y-3">
          <CompanyField label="الاسم">
            <input value={name} onChange={(e) => setName(e.target.value)} className={companyInputCls} />
          </CompanyField>
          <CompanyField label="البريد الإلكتروني">
            <input value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" className={companyInputCls} />
          </CompanyField>
          <CompanyField label="الجوال">
            <PhoneInput value={phone} onChange={setPhone} className={companyInputCls} />
          </CompanyField>
          <CompanyField label="الدور">
            <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className={companyInputCls}>
              {allowedRoles.map((r) => (
                <option key={r} value={r}>{roleConfig[r]?.labelAr ?? r}</option>
              ))}
            </select>
          </CompanyField>
        </div>
        {error && <p className="text-sm text-red-500 mt-3">{error}</p>}
        <div className="flex gap-2 mt-4">
          <button onClick={onClose} className={`flex-1 ${buttonCls} py-2.5 rounded-xl border border-gray-200 text-gray-600`}>
            إلغاء
          </button>
          <button
            onClick={submit}
            disabled={!canSave || saving}
            className={`flex-1 flex items-center justify-center gap-1 ${buttonCls} py-2.5 rounded-xl text-white disabled:opacity-50`}
            style={{ backgroundColor: GOLD }}
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} إضافة
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Reports tab — companyId-aggregated operational report.
// ---------------------------------------------------------------------------

interface CompanyReportData {
  companyId: string;
  companyName: string;
  companyType: CompanyType;
  generatedAt: string;
  report: {
    units: { total: number; byStatus: Record<UnitStatus, number>; occupancyRate: number };
    tasks: {
      total: number;
      completed: number;
      open: number;
      completionRate: number;
      byStatus: Record<string, number>;
      byType: Record<string, number>;
    };
    maintenance: { total: number; open: number; completed: number };
    bookings: { total: number; active: number };
  };
}

function ReportsTab({ company }: { company: Company }) {
  const fmt = useFormat();
  const [data, setData] = useState<CompanyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await getJson<CompanyReportData>(`/api/companies/${company.id}/report`);
      setData(d);
    } catch {
      setError('تعذّر تحميل التقرير');
    } finally {
      setLoading(false);
    }
  }, [company.id]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (loading) return <Loading />;
  if (error || !data) return <p className="text-sm text-red-500">{error ?? 'لا توجد بيانات'}</p>;

  const r = data.report;

  function exportCSV() {
    if (!data) return;
    const rows = [
      ['المؤشر', 'القيمة'],
      ['عدد الوحدات', r.units.total],
      ['نسبة الإشغال %', r.units.occupancyRate],
      ['إجمالي المهام', r.tasks.total],
      ['مهام مكتملة', r.tasks.completed],
      ['مهام مفتوحة', r.tasks.open],
      ['نسبة الإنجاز %', r.tasks.completionRate],
      ['مهام صيانة مفتوحة', r.maintenance.open],
      ['مهام صيانة مكتملة', r.maintenance.completed],
      ['حجوزات نشطة', r.bookings.active],
    ];
    const csv = rows.map((row) => row.join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `viora-report-${data.companyName}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className={metaCls}>
          أُنشئ في {fmt.dateTime(data.generatedAt)}
        </p>
        <button onClick={exportCSV} className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg text-white" style={{ backgroundColor: '#2B2B2B' }}>
          <FileText size={13} /> تصدير CSV
        </button>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <ReportKpi icon={Home} label="الوحدات" value={fmt.number(r.units.total)} color="#2B2B2B" />
        <ReportKpi icon={Percent} label="نسبة الإشغال" value={`${fmt.number(r.units.occupancyRate)}%`} color={GOLD} />
        <ReportKpi icon={CheckCircle2} label="نسبة الإنجاز" value={`${fmt.number(r.tasks.completionRate)}%`} color="#3BA776" />
        <ReportKpi icon={Wrench} label="صيانة مفتوحة" value={fmt.number(r.maintenance.open)} color="#CE4B4B" />
      </div>

      {/* Tasks summary */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h3 className={`${cardTitleCls} text-gray-900 mb-3 flex items-center gap-2`}>
          <ClipboardList size={16} style={{ color: GOLD }} /> المهام
        </h3>
        <div className="grid grid-cols-3 gap-3 text-center">
          <MiniStat label="الإجمالي" value={fmt.number(r.tasks.total)} />
          <MiniStat label="مكتملة" value={fmt.number(r.tasks.completed)} color="#3BA776" />
          <MiniStat label="مفتوحة" value={fmt.number(r.tasks.open)} color="#B9802F" />
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden mt-4">
          <div className="h-full rounded-full" style={{ width: `${r.tasks.completionRate}%`, backgroundColor: '#3BA776' }} />
        </div>
        <p className={`${metaCls} mt-1`}>
          نظافة: {fmt.number(r.tasks.byType.cleaning ?? 0)} · صيانة: {fmt.number(r.tasks.byType.maintenance ?? 0)}
        </p>
      </div>

      {/* Units by status */}
      <div className="bg-white rounded-2xl border border-gray-100 p-4">
        <h3 className={`${cardTitleCls} text-gray-900 mb-3 flex items-center gap-2`}>
          <Home size={16} style={{ color: GOLD }} /> الوحدات حسب الحالة
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(UNIT_STATUS_LABEL) as UnitStatus[]).map((st) => (
            <div key={st} className="flex items-center justify-between text-sm">
              <span className="text-gray-600">{UNIT_STATUS_LABEL[st]}</span>
              <span className="font-bold text-gray-900">{fmt.number(r.units.byStatus[st] ?? 0)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ReportKpi({ icon: Icon, label, value, color }: { icon: React.ElementType; label: string; value: string; color: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-3">
      <div className="flex items-center justify-between mb-1.5">
        <p className={metricLabelCls}>{label}</p>
        <div className="w-7 h-7 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${color}1a` }}>
          <Icon size={14} style={{ color }} />
        </div>
      </div>
      <p className={`${metricValueCls} text-gray-900`}>{value}</p>
    </div>
  );
}

function MiniStat({ label, value, color = '#2B2B2B' }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <p className={metricValueCls} style={{ color }}>{value}</p>
      <p className={metricLabelCls}>{label}</p>
    </div>
  );
}

// ---- shared small pieces ----

const UNIT_STATUS_LABEL: Record<UnitStatus, string> = {
  available: 'متاحة',
  occupied: 'مشغولة',
  reserved: 'محجوزة',
  cleaning: 'تنظيف',
  maintenance: 'صيانة',
};

function SectionTitle({ icon: Icon, title, count }: { icon: React.ElementType; title: string; count: number }) {
  const fmt = useFormat();
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon size={16} style={{ color: GOLD }} />
      <h3 className={`${cardTitleCls} text-gray-900`}>{title}</h3>
      <span className={`${badgeMicroCls} text-gray-400 bg-gray-100 rounded-full px-2 py-0.5`}>{fmt.number(count)}</span>
    </div>
  );
}

function EmptyBox({ text }: { text: string }) {
  return <p className={`${emptyStateCls} text-center py-6 border border-dashed border-gray-200 rounded-xl`}>{text}</p>;
}

function Loading() {
  return (
    <div className={`flex items-center justify-center py-12 gap-2 ${emptyStateCls}`}>
      <Loader2 size={18} className="animate-spin" /> جارٍ التحميل…
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between p-3 border border-gray-100 rounded-xl text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="font-medium text-gray-800">{value}</span>
    </div>
  );
}

const companyInputCls =
  'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 focus:border-[#C49A6C] bg-white';

function CompanyField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={`${labelCls} text-gray-600 mb-1 block`}>{label}</span>
      {children}
    </label>
  );
}

/**
 * Manual company entry (admin). Creates a Company via POST /api/companies, then
 * — when "تفعيل فوري" is checked — immediately runs the approve action so the
 * company becomes active and a manager login is provisioned (the same path the
 * onboarding panel uses). A plan must be selected because the API requires one.
 */
function AddCompanyModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const fmt = useFormat();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);

  const [name, setName] = useState('');
  const [type, setType] = useState<CompanyType>('operator');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [crNumber, setCrNumber] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [planId, setPlanId] = useState('');
  const [activateNow, setActivateNow] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await getJson<Plan[]>('/api/plans');
        if (!alive) return;
        setPlans(data);
        // Pre-select a plan matching the chosen type, else the first one.
        const match = data.find((p) => p.audience === 'operator') ?? data[0];
        if (match) setPlanId(match.id);
      } catch {
        if (alive) setError('تعذّر تحميل الباقات');
      } finally {
        if (alive) setPlansLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const errorMessages: Record<string, string> = {
    missing_name: 'أدخل اسم الشركة',
    missing_contact_name: 'أدخل اسم جهة الاتصال',
    invalid_email: 'البريد الإلكتروني غير صالح',
    missing_phone: 'أدخل رقم الجوال',
    invalid_type: 'نوع الشركة غير صالح',
    missing_plan: 'اختر باقة',
    invalid_plan: 'الباقة المختارة غير متاحة',
    email_already_registered: 'هذا البريد مسجّل مسبقاً لشركة أخرى',
  };

  async function submit() {
    setError('');
    if (!name.trim()) return setError(errorMessages.missing_name);
    if (!contactName.trim()) return setError(errorMessages.missing_contact_name);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      return setError(errorMessages.invalid_email);
    }
    if (!contactPhone.trim()) return setError(errorMessages.missing_phone);
    if (!planId) return setError(errorMessages.missing_plan);

    setSubmitting(true);
    try {
      // 1) create the company (lands in `pending`)
      const createRes = await fetch('/api/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          type,
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim(),
          crNumber: crNumber.trim() || undefined,
          vatNumber: vatNumber.trim() || undefined,
          planId,
        }),
      });
      const createBody = await createRes.json();
      if (!createRes.ok || !createBody.ok) {
        setError(errorMessages[createBody.error] ?? 'تعذّر إنشاء الشركة');
        setSubmitting(false);
        return;
      }

      // 2) optionally activate immediately (admin manual onboarding)
      if (activateNow) {
        const id = createBody.data.id as string;
        const approveRes = await fetch(`/api/companies/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve', adminNote: 'إضافة يدوية من قِبل الإدارة' }),
        });
        const approveBody = await approveRes.json();
        if (!approveRes.ok || !approveBody.ok) {
          // The company was created but activation failed — surface a soft note
          // and still refresh so the admin sees the pending record.
          setError('تم إنشاء الشركة لكن تعذّر تفعيلها تلقائياً — يمكنك تفعيلها من شاشة الطلبات');
          setSubmitting(false);
          onSaved();
          return;
        }
      }

      onSaved();
    } catch {
      setError('حدث خطأ غير متوقع، حاول مجدداً');
      setSubmitting(false);
    }
  }

  const selectedPlan = plans.find((p) => p.id === planId);

  return (
    <CreateModalShell
      icon={<Briefcase size={19} />}
      title="إضافة شركة تشغيل"
      subtitle="سجّل شركة جديدة واربطها بباقة اشتراك"
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      actions={
        <PrimaryAction disabled={submitting}>
          {submitting ? <Loader2 size={17} className="animate-spin" /> : <Briefcase size={17} />}
          <span>{submitting ? 'جارٍ الحفظ…' : 'إضافة الشركة'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className={`rounded-full bg-[#F3E9DC] px-2.5 py-0.5 ${badgeCls} text-[#A87F50]`}>{TYPE_META[type].labelAr}</span>
            <span className={`${badgeCls} text-[#9A9A9A]`}>{activateNow ? 'تفعيل فوري' : 'طلب جديد'}</span>
          </div>
          <div className={`mt-3 truncate ${cardTitleCls} text-[#2B2B2B]`}>
            {name.trim() || 'اسم الشركة سيظهر هنا'}
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><UserCog size={14} className="text-[#C49A6C]" /> جهة الاتصال</span>
              <span className="truncate font-medium text-[#2B2B2B]">{contactName.trim() || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><ClipboardList size={14} className="text-[#C49A6C]" /> الباقة</span>
              <span className="truncate font-medium text-[#2B2B2B]">{selectedPlan?.name || '—'}</span>
            </div>
          </div>
        </PreviewCard>
      }
    >
          <FormSection n={1} title="بيانات الشركة">
          <CompanyField label="اسم الشركة">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: شركة منازل الراقية للتشغيل" className={companyInputCls} />
          </CompanyField>

          <CompanyField label="نوع الشركة">
            <select value={type} onChange={(e) => setType(e.target.value as CompanyType)} className={companyInputCls}>
              {/* `owner` excluded: owner accounts are created exclusively by
                  their operating company (POST /api/users) — the server
                  (REGISTRABLE_TYPES in api/companies) refuses it here too. */}
              {(Object.keys(TYPE_META) as CompanyType[])
                .filter((t) => t !== 'owner')
                .map((t) => (
                  <option key={t} value={t}>{TYPE_META[t].labelAr}</option>
                ))}
            </select>
          </CompanyField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CompanyField label="السجل التجاري (اختياري)">
              <input value={crNumber} onChange={(e) => setCrNumber(e.target.value)} placeholder="10xxxxxxxx" dir="ltr" className={companyInputCls} />
            </CompanyField>
            <CompanyField label="الرقم الضريبي (اختياري)">
              <input value={vatNumber} onChange={(e) => setVatNumber(e.target.value)} placeholder="3xxxxxxxxxxxxxx" dir="ltr" className={companyInputCls} />
            </CompanyField>
          </div>
          </FormSection>

          <FormSection n={2} title="جهة الاتصال والاشتراك">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <CompanyField label="اسم جهة الاتصال">
              <input value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="الاسم الكامل" className={companyInputCls} />
            </CompanyField>
            <CompanyField label="رقم الجوال">
              <PhoneInput value={contactPhone} onChange={setContactPhone} className={companyInputCls} />
            </CompanyField>
          </div>

          <CompanyField label="البريد الإلكتروني">
            <input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="company@example.com" dir="ltr" className={companyInputCls} />
          </CompanyField>

          <CompanyField label="الباقة">
            {plansLoading ? (
              <div className={`${companyInputCls} text-gray-400`}>جارٍ تحميل الباقات…</div>
            ) : (
              <select value={planId} onChange={(e) => setPlanId(e.target.value)} className={companyInputCls}>
                <option value="">— اختر باقة —</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.priceMinor > 0 ? `(${fmt.number(p.priceMinor / 100)} ${p.currency}/${p.period === 'yearly' ? 'سنوياً' : 'شهرياً'})` : '(مجاني)'}
                  </option>
                ))}
              </select>
            )}
          </CompanyField>

          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input type="checkbox" checked={activateNow} onChange={(e) => setActivateNow(e.target.checked)} className="w-4 h-4 rounded accent-[#C49A6C]" />
            <span className="text-sm text-gray-700">تفعيل الشركة فوراً وإنشاء حساب مدير</span>
          </label>
          <p className="text-xs text-gray-400 -mt-1">
            عند إلغاء التفعيل، تُحفظ الشركة كـ «طلب جديد» يمكن تفعيله لاحقاً من شاشة الطلبات.
          </p>

          {error && <p className="text-sm text-red-500">{error}</p>}
          </FormSection>
    </CreateModalShell>
  );
}

export default function ClientsPage() {
  return (
    <RouteGuard>
      <ClientsPageContent />
    </RouteGuard>
  );
}
