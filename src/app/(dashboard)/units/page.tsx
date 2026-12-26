'use client';

// Units directory (الوحدات).
//
// A supervisor-only workspace now (client request 2026-08-18): admin/operator/
// owner get full unit CRUD from the Properties page's expandable unit list, so
// a separate portfolio-wide units page for them was a dead end with no unique
// action. Cleaning/maintenance supervisors keep it as-is — it's their ONLY
// unit view, since they have no '/properties' access at all (see
// route-permissions.ts). The API already scopes `units` down to only the ones
// their own visible tasks touched (unitWhere() in lib/auth/scope.ts), so this
// stays their read-only "units I've dealt with" list: no property-management
// links (which would 403 for them), just the contact details they need —
// owner name/phone and operating company — attached server-side on each unit
// (see GET /api/units).

import { useMemo, useState } from 'react';
import RouteGuard from '@/components/layout/RouteGuard';
import { useAppStore } from '@/store';
import { unitStatusConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import type { UnitStatus } from '@/types';
import {
  LayoutGrid,
  Search,
  Lock,
  Phone,
  UserRound,
  Briefcase,
} from 'lucide-react';

const STATUS_OPTIONS: { value: UnitStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'كل الحالات' },
  { value: 'available', label: 'متاحة' },
  { value: 'occupied', label: 'مشغولة' },
  { value: 'reserved', label: 'محجوزة' },
  { value: 'cleaning', label: 'تنظيف' },
  { value: 'maintenance', label: 'صيانة' },
];

function UnitsPageContent() {
  const { units, properties } = useAppStore();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<UnitStatus | 'all'>('all');
  const [propertyFilter, setPropertyFilter] = useState<string>('all');

  const propertyName = (id: string) =>
    properties.find((p) => p.id === id)?.nameAr ?? '—';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return units.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (propertyFilter !== 'all' && u.propertyId !== propertyFilter) return false;
      if (!q) return true;
      return (
        u.unitNumber.toLowerCase().includes(q) ||
        propertyName(u.propertyId).toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units, query, statusFilter, propertyFilter, properties]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } =
    usePagination(filtered, 12);

  // Portfolio-wide counters for the header stats.
  const stats = useMemo(() => {
    return {
      total: units.length,
      available: units.filter((u) => u.status === 'available').length,
      occupied: units.filter((u) => u.status === 'occupied').length,
    };
  }, [units]);

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="الوحدات السكنية"
        badgeIcon={LayoutGrid}
        title="الوحدات"
        description="الوحدات التي تعاملت معها — حالتها وبيانات التواصل الخاصة بها"
      />

      {/* Stats — one unified brand-beige tone across all tiles (same treatment
          as the Users page role cards): tiles are told apart by their label,
          not by a rainbow of tile colors. */}
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="إجمالي الوحدات" value={stats.total} tone="bg-[#f3e7d7] text-[#8a6a3f]" />
        <StatCard label="متاحة" value={stats.available} tone="bg-[#f3e7d7] text-[#8a6a3f]" />
        <StatCard label="مشغولة" value={stats.occupied} tone="bg-[#f3e7d7] text-[#8a6a3f]" />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-gray-100 p-3 flex flex-col md:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={16} className="absolute top-1/2 -translate-y-1/2 start-3 text-gray-400" />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(1); }}
            placeholder="بحث برقم الوحدة أو اسم العقار…"
            className="w-full ps-3 pe-9 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value as UnitStatus | 'all'); setPage(1); }}
          className="px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select
          value={propertyFilter}
          onChange={(e) => { setPropertyFilter(e.target.value); setPage(1); }}
          className="px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 max-w-[220px]"
        >
          <option value="all">كل العقارات</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.nameAr}</option>
          ))}
        </select>
      </div>

      {/* Units table */}
      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-100">
              <tr>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">الوحدة</th>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">العقار</th>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">المالك</th>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">التواصل</th>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">شركة التشغيل</th>
                <th className="text-start px-5 py-3 text-xs font-semibold text-gray-500">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-gray-400">
                    لا توجد وحدات تعاملت معها بعد
                  </td>
                </tr>
              )}
              {pageItems.map((unit) => {
                const conf = unitStatusConfig[unit.status];
                return (
                  <tr key={unit.id} className="hover:bg-gray-50/60 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-lg bg-[#F5EEE4] text-[#C49A6C] flex items-center justify-center shrink-0">
                          <LayoutGrid size={15} />
                        </span>
                        <span className="text-sm font-medium text-gray-900">
                          وحدة {unit.unitNumber}
                          {unit.smartLockId && (
                            <Lock size={12} className="inline-block ms-1 text-[#C49A6C]" />
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-600">{propertyName(unit.propertyId)}</td>
                    <td className="px-5 py-4 text-sm text-gray-700">
                      <span className="flex items-center gap-1.5">
                        <UserRound size={13} className="text-gray-400" />
                        {unit.ownerName ?? '—'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-700">
                      {unit.ownerPhone ? (
                        <a href={`tel:${unit.ownerPhone}`} className="flex items-center gap-1.5 hover:text-[var(--viora-primary)] hover:underline w-fit" dir="ltr">
                          <Phone size={13} className="text-gray-400" />
                          {unit.ownerPhone}
                        </a>
                      ) : '—'}
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-700">
                      <span className="flex items-center gap-1.5">
                        <Briefcase size={13} className="text-gray-400" />
                        {unit.companyName ?? '—'}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className={`text-xs px-2 py-1 rounded-full ${conf.bg} ${conf.color}`}>
                        {conf.labelAr}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-2">
          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={setPage}
            total={total}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
          />
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: string }) {
  const fmt = useFormat();
  return (
    <div className={`rounded-xl p-4 ${tone}`}>
      <p className="text-2xl font-bold">{fmt.number(value)}</p>
      <p className="text-sm font-medium mt-1 opacity-80">{label}</p>
    </div>
  );
}

export default function UnitsPage() {
  return (
    <RouteGuard>
      <UnitsPageContent />
    </RouteGuard>
  );
}
