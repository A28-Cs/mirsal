'use client';

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import RouteGuard from '@/components/layout/RouteGuard';
import { useAppStore } from '@/store';
import { unitStatusConfig, taskStatusConfig, bookingSourceConfig } from '@/lib/config';
import type { Unit } from '@/types';
import UnitMediaPanel from '@/components/dashboard/UnitMediaPanel';
import UnitModal from '@/components/dashboard/UnitModal';
import PropertyMediaPanel from '@/components/dashboard/PropertyMediaPanel';
import { useFormat } from '@/lib/time/useFormat';
import {
  Building2,
  MapPin,
  BedDouble,
  Bath,
  Lock,
  ChevronDown,
  UserRound,
  CalendarDays,
  ClipboardList,
  Wallet,
  TrendingUp,
  TrendingDown,
  Home,
  Layers,
  BatteryMedium,
  Wifi,
  WifiOff,
  Building,
  Plus,
  Pencil,
  Trash2,
  Wrench,
} from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { pageTitleCls, sectionTitleCls, badgeCls, emptyStateCls, metricLabelCls } from '@/components/ui/typography';
import { confirmDeleteUnit } from '@/components/ui/confirm-prompts';

const propertyTypeAr: Record<string, string> = {
  apartment: 'شقة',
  villa: 'فيلا',
  studio: 'استوديو',
  suite: 'جناح',
};

function PropertyDetailContent() {
  const { Back } = useDirectionalIcons();
  const fmt = useFormat();
  /** Format a number as SAR with locale-correct thousands separators. */
  const money = (n: number) => `${fmt.money(Math.round(n))}`;
  /** Short date. */
  const shortDate = (iso?: string) => (iso ? fmt.dateShort(iso) : '—');
  const params = useParams();
  const router = useRouter();
  const propertyId = String(params?.id ?? '');

  const { properties, units, users, bookings, tasks, transactions, smartLocks, currentUser, addUnit, updateUnit, deleteUnit } = useAppStore();

  const property = useMemo(
    () => properties.find((p) => p.id === propertyId),
    [properties, propertyId],
  );

  // Adding/editing units (and the media/document panel) is available to
  // admin, the property's own owner, and — UNLESS the owner self-registered
  // this property and picked the operating company themselves — the
  // assigned operator too. A self-registered property stays owner+admin-
  // exclusive: the operator can still see it (it's in their portfolio) but
  // not mutate it (mirrors assertCanManage() in api/properties/[id]/route.ts
  // and api/units/[id]/route.ts). Owners reach this page only for properties
  // they personally own — the store's `properties` list is already scoped
  // server-side by ownerId (see propertyWhere() in lib/auth/scope.ts), so no
  // extra ownerId check is needed here. Deleting stays admin-only.
  const canManage =
    currentUser?.role === 'admin' ||
    currentUser?.role === 'owner' ||
    (!!property &&
      !property.ownerSelfRegistered &&
      !!currentUser?.companyId &&
      currentUser.companyId === property.companyId);
  const canDelete = currentUser?.role === 'admin';

  const propertyUnits = useMemo(
    () => units.filter((u) => u.propertyId === propertyId),
    [units, propertyId],
  );
  const unitIds = useMemo(() => new Set(propertyUnits.map((u) => u.id)), [propertyUnits]);

  const propertyBookings = useMemo(
    () =>
      bookings
        .filter((b) => b.propertyId === propertyId || unitIds.has(b.unitId))
        .sort((a, b) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime()),
    [bookings, propertyId, unitIds],
  );

  const propertyTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.propertyId === propertyId || unitIds.has(t.unitId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [tasks, propertyId, unitIds],
  );

  const propertyTx = useMemo(
    () => transactions.filter((t) => t.propertyId === propertyId || (t.unitId && unitIds.has(t.unitId))),
    [transactions, propertyId, unitIds],
  );

  const propertyLocks = useMemo(
    () => smartLocks.filter((l) => unitIds.has(l.unitId)),
    [smartLocks, unitIds],
  );

  const [expandedUnit, setExpandedUnit] = useState<string | null>(null);
  const [showAddUnit, setShowAddUnit] = useState(false);
  const [editUnit, setEditUnit] = useState<Unit | null>(null);

  async function handleDeleteUnit(unit: Unit) {
    if (!(await confirmDeleteUnit(unit.unitNumber))) return;
    deleteUnit(unit.id);
    if (expandedUnit === unit.id) setExpandedUnit(null);
  }

  if (!property) {
    return (
      <div className="lux-card p-12 text-center">
        <Building2 className="mx-auto text-[#DBB38A] mb-3" size={40} />
        <p className={`mb-4 ${emptyStateCls}`}>لم يتم العثور على هذا العقار</p>
        <button onClick={() => router.push('/properties')} className="lux-btn mx-auto">
          <Back size={16} /> العودة إلى العقارات
        </button>
      </div>
    );
  }

  const ownerName = users.find((u) => u.id === property.ownerId)?.name ?? '—';
  const operatorName = users.find((u) => u.id === property.operatorId)?.name ?? '—';
  const unitName = (unitId: string) => propertyUnits.find((u) => u.id === unitId)?.unitNumber ?? '—';

  // Unit status breakdown.
  const statusCounts = propertyUnits.reduce(
    (acc, u) => { acc[u.status] = (acc[u.status] ?? 0) + 1; return acc; },
    {} as Record<string, number>,
  );

  // Financial roll-up for this property.
  const revenue = propertyTx.filter((t) => t.type === 'revenue').reduce((s, t) => s + t.amount, 0);
  const expenses = propertyTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const commissions = propertyTx.filter((t) => t.type === 'commission').reduce((s, t) => s + t.amount, 0);
  const net = revenue - expenses - commissions;

  const activeBookings = propertyBookings.filter((b) => b.status === 'confirmed' || b.status === 'checked_in').length;
  const openTasks = propertyTasks.filter((t) => t.status !== 'completed' && t.status !== 'approved').length;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Back link */}
      <button
        onClick={() => router.push('/properties')}
        className="inline-flex items-center gap-1.5 text-sm text-[#6E6E6E] hover:text-[#C49A6C] transition-colors"
      >
        <Back size={16} /> العودة إلى العقارات
      </button>

      {/* Hero header */}
      <div className="lux-card overflow-hidden">
        <div className="bg-gradient-to-l from-[#C49A6C] to-[#DBB38A] p-6 text-white">
          <div className="flex items-start gap-4 flex-wrap">
            <div className="w-16 h-16 bg-white/20 rounded-2xl flex items-center justify-center shrink-0">
              <Building2 size={32} />
            </div>
            <div className="flex-1 min-w-[200px]">
              <h1 className={pageTitleCls}>{property.nameAr}</h1>
              <p className="text-white/80">{property.name}</p>
              <div className="flex items-center gap-4 mt-2 text-sm text-white/90 flex-wrap">
                <span className="flex items-center gap-1"><MapPin size={14} /> {property.address}، {property.city}</span>
                <span className="flex items-center gap-1"><Home size={14} /> {propertyTypeAr[property.type] ?? property.type}</span>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <span className="flex items-center gap-1.5 bg-white/15 rounded-lg px-3 py-1.5">
                <UserRound size={14} /> المالك: <span className="font-semibold">{ownerName}</span>
              </span>
              <span className="flex items-center gap-1.5 bg-white/15 rounded-lg px-3 py-1.5">
                <Building size={14} /> المشغّل: <span className="font-semibold">{property.companyId ? operatorName : 'غير مسند'}</span>
              </span>
            </div>
          </div>

        </div>

        {/* KPI strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-px bg-[#F0EBE3]">
          <Kpi icon={<Layers size={18} />} value={propertyUnits.length} label="الوحدات" />
          <Kpi icon={<CalendarDays size={18} />} value={activeBookings} label="حجوزات نشطة" />
          <Kpi icon={<ClipboardList size={18} />} value={openTasks} label="مهام مفتوحة" />
          <Kpi icon={<Lock size={18} />} value={propertyLocks.length} label="أقفال ذكية" />
          <Kpi icon={<TrendingUp size={18} className="text-emerald-600" />} value={money(revenue)} label="الإيرادات" small />
          <Kpi icon={<Wallet size={18} className={net >= 0 ? 'text-emerald-600' : 'text-red-500'} />} value={money(net)} label="صافي الربح" small />
        </div>
      </div>

      {/* Unit status breakdown chips */}
      {propertyUnits.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          {Object.entries(statusCounts).map(([status, count]) => {
            const conf = unitStatusConfig[status as Unit['status']];
            if (!conf) return null;
            return (
              <span key={status} className={`text-xs px-3 py-1.5 rounded-full font-medium ${conf.bg} ${conf.color}`}>
                {conf.labelAr}: {count}
              </span>
            );
          })}
        </div>
      )}

      {/* ===== IMAGES & DOCUMENTS ===== */}
      <PropertyMediaPanel property={property} canManage={canManage} />

      {/* ===== UNITS ===== */}
      <section className="lux-card p-5">
        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Layers size={18} className="text-[#C49A6C]" />
            <h2 className="text-lg font-bold text-[#2B2B2B]">الوحدات ({propertyUnits.length})</h2>
          </div>
          {canManage && (
            <button
              onClick={() => setShowAddUnit(true)}
              className="flex items-center gap-1.5 text-sm font-medium text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-xl px-3 py-2 transition-colors"
            >
              <Plus size={16} /> إضافة وحدة
            </button>
          )}
        </div>

        {propertyUnits.length === 0 ? (
          <div className="text-center py-8">
            <p className="text-sm text-gray-400 mb-3">لا توجد وحدات مسجّلة لهذا العقار بعد</p>
            {canManage && (
              <button onClick={() => setShowAddUnit(true)} className="lux-btn mx-auto">
                <Plus size={16} /> إضافة أول وحدة
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {propertyUnits.map((unit) => {
              const conf = unitStatusConfig[unit.status];
              const lock = smartLocks.find((l) => l.unitId === unit.id);
              const unitBookings = propertyBookings.filter((b) => b.unitId === unit.id).length;
              const unitTasks = propertyTasks.filter((t) => t.unitId === unit.id).length;
              const isExpanded = expandedUnit === unit.id;
              return (
                <div key={unit.id} className="bg-[#FAF7F2] rounded-xl overflow-hidden border border-[#F0EBE3]">
                  <div className="flex items-center justify-between p-3 gap-3 flex-wrap">
                    <div className="flex items-center gap-2 text-sm flex-wrap">
                      <span className="font-semibold text-[#2B2B2B]">وحدة {unit.unitNumber}</span>
                      <span className="text-[#DBB38A]">|</span>
                      <span className="flex items-center gap-1 text-[#6E6E6E]"><Layers size={12} /> الطابق {unit.floor}</span>
                      <span className="flex items-center gap-1 text-[#6E6E6E]"><BedDouble size={12} /> {unit.bedrooms}</span>
                      <span className="flex items-center gap-1 text-[#6E6E6E]"><Bath size={12} /> {unit.bathrooms}</span>
                      <span className="text-gray-400">|</span>
                      <span className="text-gray-600 font-medium">{money(unit.pricePerNight)}/ليلة</span>
                      {unitBookings > 0 && (
                        <span className="text-xs px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600">{unitBookings} حجز</span>
                      )}
                      {unitTasks > 0 && (
                        <span className="text-xs px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-600">{unitTasks} مهمة</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {lock && (
                        <span className="flex items-center gap-1 text-xs text-[#6E6E6E]" title={`قفل: ${lock.name}`}>
                          {lock.status === 'online' ? <Wifi size={12} className="text-emerald-500" /> : <WifiOff size={12} className="text-gray-400" />}
                          <BatteryMedium size={12} className="text-[#C49A6C]" /> {lock.battery}%
                        </span>
                      )}
                      <span className={`text-xs px-2 py-1 rounded-full ${conf.bg} ${conf.color}`}>{conf.labelAr}</span>
                      <button
                        onClick={() => setExpandedUnit(isExpanded ? null : unit.id)}
                        className={`flex items-center gap-0.5 text-xs px-2 py-1 rounded-lg transition-colors ${
                          isExpanded ? 'bg-[#C49A6C] text-white' : 'text-[#6E6E6E] hover:bg-[#F0EBE3]'
                        }`}
                      >
                        التفاصيل
                        <ChevronDown size={13} className={`transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>
                      <button
                        onClick={() => router.push(`/units/${unit.id}/maintenance`)}
                        className="flex items-center gap-0.5 text-xs px-2 py-1 rounded-lg text-[#6E6E6E] hover:bg-[#F0EBE3] transition-colors"
                        title="سجل الصيانة الموحّد لهذه الوحدة"
                      >
                        <Wrench size={13} />
                        سجل الصيانة
                      </button>
                      {canManage && (
                        <button
                          onClick={() => setEditUnit(unit)}
                          className="p-1 text-gray-400 hover:text-[#C49A6C] transition-colors"
                          title="تعديل الوحدة"
                        >
                          <Pencil size={14} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => handleDeleteUnit(unit)}
                          className="p-1 text-gray-400 hover:text-red-500 transition-colors"
                          title="حذف الوحدة"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="px-3 pb-3 animate-slide-in space-y-4">
                      <UnitMediaPanel unit={unit} canManage={canManage} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ===== BOOKINGS + TASKS side by side ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bookings */}
        <section className="lux-card p-5">
          <div className="flex items-center gap-2 mb-4">
            <CalendarDays size={18} className="text-[#C49A6C]" />
            <h2 className="text-lg font-bold text-[#2B2B2B]">الحجوزات ({propertyBookings.length})</h2>
          </div>
          {propertyBookings.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">لا توجد حجوزات</p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto ps-1">
              {propertyBookings.slice(0, 20).map((b) => {
                const src = bookingSourceConfig[b.source];
                return (
                  <div key={b.id} className="bg-[#FAF7F2] rounded-xl p-3 border border-[#F0EBE3]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-medium text-sm text-[#2B2B2B]">{b.guestName}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${src?.color ?? 'bg-gray-100 text-gray-600'}`}>{src?.label ?? b.source}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-[#6E6E6E] mt-1 flex-wrap">
                      <span>وحدة {unitName(b.unitId)}</span>
                      <span>{shortDate(b.checkIn)} ← {shortDate(b.checkOut)}</span>
                      <span className="font-medium text-[#2B2B2B]">{money(b.totalAmount)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Tasks */}
        <section className="lux-card p-5">
          <div className="flex items-center gap-2 mb-4">
            <ClipboardList size={18} className="text-[#C49A6C]" />
            <h2 className="text-lg font-bold text-[#2B2B2B]">المهام ({propertyTasks.length})</h2>
          </div>
          {propertyTasks.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-6">لا توجد مهام</p>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto ps-1">
              {propertyTasks.slice(0, 20).map((t) => {
                const conf = taskStatusConfig[t.status];
                return (
                  <div key={t.id} className="bg-[#FAF7F2] rounded-xl p-3 border border-[#F0EBE3]">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-medium text-sm text-[#2B2B2B]">{t.title}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${conf.bg} ${conf.color}`}>{conf.labelAr}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-[#6E6E6E] mt-1 flex-wrap">
                      <span>{t.type === 'cleaning' ? 'تنظيف' : 'صيانة'}</span>
                      <span>وحدة {unitName(t.unitId)}</span>
                      <span>{shortDate(t.scheduledDate)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ===== FINANCIAL SUMMARY ===== */}
      <section className="lux-card p-5">
        <div className="flex items-center gap-2 mb-4">
          <Wallet size={18} className="text-[#C49A6C]" />
          <h2 className="text-lg font-bold text-[#2B2B2B]">الملخص المالي</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <FinCard icon={<TrendingUp size={16} className="text-emerald-600" />} value={money(revenue)} label="إجمالي الإيرادات" tone="emerald" />
          <FinCard icon={<TrendingDown size={16} className="text-red-500" />} value={money(expenses)} label="المصروفات" tone="red" />
          <FinCard icon={<Wallet size={16} className="text-amber-600" />} value={money(commissions)} label="العمولات" tone="amber" />
          <FinCard icon={<Wallet size={16} className={net >= 0 ? 'text-emerald-600' : 'text-red-500'} />} value={money(net)} label="صافي الربح" tone={net >= 0 ? 'emerald' : 'red'} />
        </div>
      </section>

      {/* Add unit */}
      {showAddUnit && (
        <UnitModal
          mode="add"
          propertyId={property.id}
          onClose={() => setShowAddUnit(false)}
          onSave={(u) => { addUnit(u as Unit); setShowAddUnit(false); }}
        />
      )}

      {/* Edit unit */}
      {editUnit && (
        <UnitModal
          mode="edit"
          propertyId={editUnit.propertyId}
          unit={editUnit}
          onClose={() => setEditUnit(null)}
          onSave={(u) => { updateUnit(editUnit.id, u); setEditUnit(null); }}
        />
      )}
    </div>
  );
}

function Kpi({ icon, value, label, small }: { icon: React.ReactNode; value: React.ReactNode; label: string; small?: boolean }) {
  return (
    <div className="bg-white p-4 text-center">
      <div className="flex items-center justify-center mb-1 text-[#C49A6C]">{icon}</div>
      <p className={`font-bold text-[#2B2B2B] ${small ? 'text-sm' : 'text-xl'}`}>{value}</p>
      <p className="text-xs text-[#6E6E6E] mt-0.5">{label}</p>
    </div>
  );
}

const finTone: Record<string, string> = {
  emerald: 'bg-[#E7F3EC]',
  red: 'bg-red-50',
  amber: 'bg-[#F3EADF]',
};

function FinCard({ icon, value, label, tone }: { icon: React.ReactNode; value: string; label: string; tone: string }) {
  return (
    <div className={`rounded-xl p-4 text-center ${finTone[tone] ?? 'bg-[#FAF7F2]'}`}>
      <div className="flex items-center justify-center mb-1">{icon}</div>
      <p className="text-lg font-bold text-[#2B2B2B]">{value}</p>
      <p className="text-xs text-[#6E6E6E] mt-0.5">{label}</p>
    </div>
  );
}

// Gate direct-URL access. The dynamic path /properties/<id> won't match the
// '/properties' entry in ROUTE_ACCESS, so pass it explicitly to enforce the
// same role gating as the properties list page.
export default function PropertyDetailPage() {
  return (
    <RouteGuard path="/properties">
      <PropertyDetailContent />
    </RouteGuard>
  );
}
