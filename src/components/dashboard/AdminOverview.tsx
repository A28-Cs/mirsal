'use client';

// VIORA — Platform overview for the system manager (admin).
//
// Replaces the operational dashboard when the signed-in user is the platform
// admin (أحمد الشهري). It surfaces SaaS / platform KPIs rather than a single
// company's operations: how many operating / cleaning / maintenance companies
// are on the platform, subscription revenue (MRR + collected), onboarding
// requests awaiting action, plan distribution, and platform-wide totals.

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import AccountRevenueTable from '@/components/dashboard/AccountRevenueTable';
import type { PlatformStats, CompanyType, CompanyStatus } from '@/types';
import {
  Building2,
  Sparkles,
  Wrench,
  Wallet,
  TrendingUp,
  ClipboardCheck,
  Users,
  Home,
  Layers,
  ArrowUpRight,
  Clock,
  CreditCard,
  CheckCircle2,
} from 'lucide-react';

// Owner billing shells (Company.type 'owner') are intentionally excluded from
// this tenant-type breakdown — they're a legacy internal construct, no longer
// created (owners are never billed — see lib/api-permissions.ts
// COMPANY_MANAGERS), not a real tenant company. They're surfaced instead in
// the per-account revenue table below.
const TENANT_TYPES: CompanyType[] = ['operator', 'cleaning', 'maintenance'];
const TYPE_META: Partial<Record<CompanyType, { label: string; icon: typeof Building2; color: string; bg: string }>> = {
  operator: { label: 'شركات التشغيل', icon: Building2, color: 'text-blue-600', bg: 'bg-blue-50' },
  cleaning: { label: 'شركات النظافة', icon: Sparkles, color: 'text-cyan-600', bg: 'bg-cyan-50' },
  maintenance: { label: 'شركات الصيانة', icon: Wrench, color: 'text-orange-600', bg: 'bg-orange-50' },
};

const STATUS_META: Record<CompanyStatus, { label: string; color: string }> = {
  active: { label: 'نشطة', color: 'text-emerald-600' },
  pending: { label: 'بانتظار المراجعة', color: 'text-amber-600' },
  awaiting_payment: { label: 'بانتظار الدفع', color: 'text-indigo-600' },
  suspended: { label: 'موقوفة', color: 'text-gray-500' },
  rejected: { label: 'مرفوضة', color: 'text-red-500' },
};

export default function AdminOverview() {
  const router = useRouter();
  const fmt = useFormat();
  const sar = (n: number) => `${fmt.money(n)}`;
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getAdminOverview()
      .then((s) => {
        if (alive) setStats(s);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <div className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-6 text-sm">
        تعذّر تحميل بيانات المنصة: {error}
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="bg-white rounded-xl border border-gray-100 p-5 h-28 animate-pulse" />
        ))}
      </div>
    );
  }

  // Headline KPI cards for the platform.
  const cards = [
    {
      title: 'الشركات المشغّلة',
      value: fmt.number(stats.companiesByType.operator),
      icon: Building2,
      color: 'bg-blue-500',
      sub: `${fmt.number(stats.activeCompanies)} نشطة من ${fmt.number(stats.totalCompanies)}`,
    },
    {
      title: 'شركات النظافة',
      value: fmt.number(stats.companiesByType.cleaning),
      icon: Sparkles,
      color: 'bg-cyan-500',
      sub: 'مزوّدو خدمات التنظيف',
    },
    {
      title: 'شركات الصيانة',
      value: fmt.number(stats.companiesByType.maintenance),
      icon: Wrench,
      color: 'bg-orange-500',
      sub: 'مزوّدو خدمات الصيانة',
    },
    {
      title: 'الإيراد الشهري المتكرر (MRR)',
      value: sar(stats.mrr),
      icon: TrendingUp,
      color: 'bg-emerald-500',
      sub: 'من الاشتراكات النشطة',
    },
    {
      title: 'إيراد الاشتراكات (هذا الشهر)',
      value: sar(stats.subscriptionRevenueThisMonth),
      icon: Wallet,
      color: 'bg-green-600',
      sub: `الإجمالي المُحصّل: ${sar(stats.subscriptionRevenueTotal)}`,
    },
    {
      title: 'طلبات بانتظار الإجراء',
      value: fmt.number(stats.pendingRequests),
      icon: ClipboardCheck,
      color: 'bg-amber-500',
      sub: `${fmt.number(stats.pendingReview)} مراجعة · ${fmt.number(stats.awaitingPayment)} دفع`,
    },
  ];

  const platformTotals = [
    { title: 'إجمالي المستخدمين', value: fmt.number(stats.totalUsers), icon: Users, sub: `${fmt.number(stats.activeUsers)} نشط` },
    { title: 'العقارات المُدارة', value: fmt.number(stats.totalProperties), icon: Home, sub: 'عبر كل الشركات' },
    { title: 'إجمالي الوحدات', value: fmt.number(stats.totalUnits), icon: Layers, sub: 'تحت الإدارة' },
  ];

  const maxPlan = Math.max(1, ...stats.planDistribution.map((p) => p.activeCompanies));

  return (
    <div className="space-y-6">
      {/* Headline KPI grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card, idx) => (
          <div key={idx} className="bg-white rounded-xl border border-gray-100 p-5 hover:shadow-md transition-shadow">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm text-gray-500">{card.title}</p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{card.value}</p>
                <div className="flex items-center gap-1 mt-2">
                  <ArrowUpRight size={14} className="text-gray-400" />
                  <span className="text-xs text-gray-500">{card.sub}</span>
                </div>
              </div>
              <div className={`${card.color} p-3 rounded-lg`}>
                <card.icon size={22} className="text-white" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Companies by type + status breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-gray-100 p-6">
          <h2 className="text-lg font-bold text-gray-900 mb-4">الشركات حسب النوع</h2>
          <div className="space-y-3">
            {TENANT_TYPES.map((t) => {
              const meta = TYPE_META[t]!;
              const count = stats.companiesByType[t];
              return (
                <div key={t} className="flex items-center justify-between p-3 rounded-lg bg-gray-50">
                  <div className="flex items-center gap-3">
                    <div className={`${meta.bg} p-2 rounded-lg`}>
                      <meta.icon size={18} className={meta.color} />
                    </div>
                    <span className="text-sm font-medium text-gray-800">{meta.label}</span>
                  </div>
                  <span className="text-lg font-bold text-gray-900">{fmt.number(count)}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-100 p-6">
          <h2 className="text-lg font-bold text-gray-900 mb-4">الشركات حسب الحالة</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {(Object.keys(STATUS_META) as CompanyStatus[]).map((s) => {
              const meta = STATUS_META[s];
              return (
                <div key={s} className="rounded-xl p-4 text-center bg-gray-50">
                  <p className={`text-2xl font-bold ${meta.color}`}>{fmt.number(stats.companiesByStatus[s])}</p>
                  <p className="text-xs mt-1 text-gray-600 font-medium">{meta.label}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Plan distribution */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-gray-900">توزيع الباقات</h2>
          <a href="/plans" className="text-sm text-[#C49A6C] hover:underline">إدارة الباقات</a>
        </div>
        <div className="space-y-4">
          {stats.planDistribution.map((p) => (
            <div key={p.id}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="font-medium text-gray-800">
                  {p.name}
                  <span className="text-gray-400 font-normal ms-2">
                    {p.priceMinor > 0
                      ? `${fmt.money(p.priceMinor / 100)} / ${p.period === 'yearly' ? 'سنة' : 'شهر'}`
                      : 'مجانية'}
                  </span>
                </span>
                <span className="font-bold text-gray-900">{fmt.number(p.activeCompanies)} شركة</span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className="h-full bg-[#C49A6C] rounded-full transition-all"
                  style={{ width: `${(p.activeCompanies / maxPlan) * 100}%` }}
                />
              </div>
            </div>
          ))}
          {stats.planDistribution.length === 0 && (
            <p className="text-sm text-gray-400">لا توجد باقات بعد.</p>
          )}
        </div>
      </div>

      {/* Per-account revenue breakdown */}
      <AccountRevenueTable />

      {/* Platform totals + quick actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {platformTotals.map((t, i) => (
          <div key={i} className="bg-white rounded-xl border border-gray-100 p-5">
            <div className="flex items-center gap-3">
              <div className="bg-[var(--viora-primary)] p-3 rounded-lg">
                <t.icon size={20} className="text-white" />
              </div>
              <div>
                <p className="text-sm text-gray-500">{t.title}</p>
                <p className="text-xl font-bold text-gray-900">{t.value}</p>
                <p className="text-xs text-gray-400">{t.sub}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Quick actions for the platform manager */}
      <div className="bg-white rounded-xl border border-gray-100 p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-4">إجراءات إدارة المنصة</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => router.push('/onboarding')}
            className="flex flex-col items-center gap-2 p-4 bg-amber-50 rounded-xl hover:bg-amber-100 transition-colors cursor-pointer"
          >
            <Clock size={24} className="text-amber-600" />
            <span className="text-sm font-medium text-amber-700">طلبات الاشتراك</span>
          </button>
          <button
            type="button"
            onClick={() => router.push('/plans')}
            className="flex flex-col items-center gap-2 p-4 bg-blue-50 rounded-xl hover:bg-blue-100 transition-colors cursor-pointer"
          >
            <CreditCard size={24} className="text-blue-600" />
            <span className="text-sm font-medium text-blue-700">الباقات والأسعار</span>
          </button>
          <button
            type="button"
            onClick={() => router.push('/users')}
            className="flex flex-col items-center gap-2 p-4 bg-emerald-50 rounded-xl hover:bg-emerald-100 transition-colors cursor-pointer"
          >
            <Users size={24} className="text-emerald-600" />
            <span className="text-sm font-medium text-emerald-700">المستخدمين</span>
          </button>
          <button
            type="button"
            onClick={() => router.push('/payment-logs')}
            className="flex flex-col items-center gap-2 p-4 bg-green-50 rounded-xl hover:bg-green-100 transition-colors cursor-pointer"
          >
            <CheckCircle2 size={24} className="text-green-600" />
            <span className="text-sm font-medium text-green-700">المدفوعات</span>
          </button>
        </div>
      </div>
    </div>
  );
}
