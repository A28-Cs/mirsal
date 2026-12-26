'use client';

// VIORA — the owner's home page (2026-08-20 «تبسيط كامل»).
//
// An owner is a passive beneficiary of an operating company, not an operator of
// anything. Their whole workspace is: who manages them, what they are owed and
// what they owe, and the two report pages that explain those numbers. No unit
// tiles, no task counters, no bookings list, no calendars — all of that belongs
// to the operating company (see the OWNER note in lib/route-permissions.ts).

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  ArrowDownRight,
  ArrowUpRight,
  Scale,
  DollarSign,
  Wallet,
  BarChart3,
  Loader2,
} from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { emptyStateCls } from '@/components/ui/typography';
import type { PartyAccountsResult } from '@/types';

/** The three destinations the owner's workspace actually has. */
const DESTINATIONS = [
  { href: '/financial', icon: DollarSign, label: 'التقارير المالية' },
  { href: '/party-accounts', icon: Wallet, label: 'الحسابات الجارية' },
  { href: '/reports', icon: BarChart3, label: 'التقارير والتحليلات' },
];

export default function OwnerHome() {
  const fmt = useFormat();
  const dashboardStats = useAppStore((s) => s.dashboardStats);
  const companies = dashboardStats.operatorCompanies ?? [];

  // «اللي له واللي عليه» — read from the SAME endpoint the /party-accounts page
  // uses, not a second calculation. Its owner branch already returns only the
  // caller's own row plus totals (credit = له, debit = عليه, net = الصافي).
  const [accounts, setAccounts] = useState<PartyAccountsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/finance/party-accounts');
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(body?.error ?? `فشل التحميل (${res.status})`);
      setAccounts(body.data as PartyAccountsResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل ملخصك المالي');
      setAccounts(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = accounts?.totals;
  const hasActivity = (totals?.entryCount ?? 0) > 0;

  return (
    <div className="space-y-6">
      {/* Affiliation — the centrepiece of the owner's home. */}
      <div className="dashboard-card relative overflow-hidden p-6">
        <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-l from-transparent via-viora-gold to-transparent opacity-60" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-viora-line bg-viora-gold-soft/50 shadow-sm">
            <Building2 className="h-6 w-6 text-viora-gold" strokeWidth={1.6} />
          </span>
          <div className="min-w-0">
            {companies.length === 0 ? (
              <>
                <p className="text-sm text-muted-foreground">شركة التشغيل</p>
                <p className="mt-1 text-lg font-semibold text-foreground">غير مرتبط بشركة تشغيل حالياً</p>
                <p className={emptyStateCls}>سيظهر اسم الشركة هنا بمجرد ربط عقاراتك بشركة تشغيل.</p>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">أنت تابع لشركة التشغيل:</p>
                <p className="mt-1 truncate text-2xl font-semibold text-foreground">
                  {companies.map((c) => c.name).join('، ')}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  تدير الشركة عقاراتك وعملياتها اليومية، وتظهر لك هنا تقاريرك ومالياتك فقط.
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Simplified financial summary. */}
      <SectionCard
        title="ملخصك المالي"
        description="ما لك وما عليك حتى تاريخه"
        actions={
          <Link href="/party-accounts" className="text-sm text-viora-gold hover:underline">
            عرض التفاصيل
          </Link>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            جارٍ تحميل ملخصك المالي…
          </div>
        ) : error ? (
          <div className="py-6 text-center">
            <p className="text-sm text-red-600">{error}</p>
            <button type="button" onClick={() => void load()} className="mt-2 text-sm text-viora-gold hover:underline">
              إعادة المحاولة
            </button>
          </div>
        ) : !hasActivity ? (
          <p className={emptyStateCls}>لا توجد حركات مالية بعد</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              label="المستحق لك"
              value={fmt.money(totals!.totalCredit)}
              icon={ArrowUpRight}
              tone="success"
              solidRule
            />
            <StatCard
              label="المستحق عليك"
              value={fmt.money(totals!.totalDebit)}
              icon={ArrowDownRight}
              tone="danger"
              solidRule
            />
            <StatCard
              label="الرصيد الصافي"
              value={fmt.money(Math.abs(totals!.net))}
              icon={Scale}
              tone={totals!.net < 0 ? 'danger' : 'gold'}
              hint={totals!.net === 0 ? 'مسوّى بالكامل' : totals!.net > 0 ? 'الرصيد لصالحك' : 'الرصيد عليك'}
              solidRule
            />
          </div>
        )}
      </SectionCard>

      {/* The only three places an owner can go. */}
      <SectionCard title="تقاريرك ومالياتك" description="وصول سريع لتفاصيل حسابك">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {DESTINATIONS.map((d) => (
            <Link
              key={d.href}
              href={d.href}
              className="group rounded-2xl border border-viora-line bg-viora-ivory/40 p-4 text-center transition-all hover:border-viora-gold/40 hover:shadow-md"
            >
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-viora-line bg-card shadow-sm">
                <d.icon size={20} className="text-viora-gold" strokeWidth={1.6} />
              </span>
              <span className="mt-2 block text-sm font-medium text-foreground">{d.label}</span>
            </Link>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
