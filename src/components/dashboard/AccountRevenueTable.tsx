'use client';

// VIORA — per-account revenue breakdown (admin only).
//
// Drill-down companion to the platform-wide KPIs in AdminOverview: one row
// per billable Company (operator/cleaning/maintenance tenants AND individual
// owners' billing shells — Company.type 'owner') with its subscription
// window and lifetime revenue collected.

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import type { AdminAccountRevenue, CompanyType, CompanyStatus } from '@/types';
import { Wallet, Users, TrendingUp, FileText, Search, X, Phone, Mail, User } from 'lucide-react';
import {
  tableHeadCls,
  tableCellCls,
  badgeCls,
  emptyStateCls,
  modalTitleCls,
  cardTitleCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

const TYPE_LABEL: Record<CompanyType, string> = {
  operator: 'تشغيل',
  cleaning: 'نظافة',
  maintenance: 'صيانة',
  owner: 'مالك',
};

const STATUS_META: Record<CompanyStatus, { label: string; color: string }> = {
  active: { label: 'نشطة', color: 'bg-emerald-50 text-emerald-700' },
  pending: { label: 'بانتظار المراجعة', color: 'bg-amber-50 text-amber-700' },
  awaiting_payment: { label: 'بانتظار الدفع', color: 'bg-indigo-50 text-indigo-700' },
  suspended: { label: 'موقوفة', color: 'bg-gray-100 text-gray-600' },
  rejected: { label: 'مرفوضة', color: 'bg-red-50 text-red-700' },
};

function ContactRow({ icon: Icon, value, href }: { icon: typeof Phone; value?: string; href?: string }) {
  if (!value) return null;
  return (
    <a
      href={href}
      className="flex items-center gap-2 p-2.5 bg-[#FAF7F2] rounded-xl text-sm hover:bg-[#F3EADF] transition-colors"
    >
      <Icon size={14} style={{ color: GOLD }} className="shrink-0" />
      <span dir="ltr" className="text-[#2B2B2B] truncate">{value}</span>
    </a>
  );
}

// Contact details (email/phone) are hidden from the table by default — this
// modal is the only place they surface, opened by clicking the account name.
function AccountDetailModal({ account, onClose }: { account: AdminAccountRevenue; onClose: () => void }) {
  const meta = STATUS_META[account.status];
  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center p-0 lg:p-4">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-md lg:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-[#F0EBE3] p-4 flex items-center justify-between">
          <div>
            <h2 className={`${modalTitleCls} text-[#2B2B2B]`}>{account.name}</h2>
            <span className={`inline-block mt-1 px-2 py-0.5 rounded-full ${badgeCls} ${meta.color}`}>{meta.label}</span>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-[#F3EADF] rounded-lg">
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div>
            <p className={`${cardTitleCls} text-gray-800 mb-2 flex items-center gap-1.5`}>
              <User size={15} style={{ color: GOLD }} />
              بيانات التواصل
            </p>
            <p className="text-sm text-[#2B2B2B] mb-1.5">{account.contactName || '—'}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <ContactRow icon={Phone} value={account.contactPhone} href={account.contactPhone ? `tel:${account.contactPhone}` : undefined} />
              <ContactRow icon={Mail} value={account.contactEmail} href={account.contactEmail ? `mailto:${account.contactEmail}` : undefined} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AccountRevenueTable() {
  const fmt = useFormat();
  const sar = (minor: number) => `${fmt.money(Math.round(minor / 100))}`;
  const [accounts, setAccounts] = useState<AdminAccountRevenue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<AdminAccountRevenue | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .getAdminOverviewAccounts()
      .then((rows) => {
        if (alive) setAccounts(rows);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!accounts) return [];
    const q = query.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.contactName.toLowerCase().includes(q) ||
        a.contactEmail.toLowerCase().includes(q),
    );
  }, [accounts, query]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 10);

  if (error) {
    return (
      <div className="bg-red-50 border border-red-100 text-red-700 rounded-xl p-6 text-sm">
        تعذّر تحميل الإيراد لكل حساب: {error}
      </div>
    );
  }

  if (!accounts) {
    return <div className="dashboard-card h-64 animate-pulse" />;
  }

  const totalRevenue = accounts.reduce((s, a) => s + a.totalRevenueMinor, 0);
  const top = accounts.reduce<AdminAccountRevenue | null>(
    (best, a) => (!best || a.totalRevenueMinor > best.totalRevenueMinor ? a : best),
    null,
  );
  const avgRevenue = accounts.length ? Math.round(totalRevenue / accounts.length) : 0;

  function exportCSV() {
    const rows = [
      ['الحساب', 'النوع', 'الحالة', 'الباقة', 'تاريخ التسجيل', 'بداية الاشتراك', 'نهاية الاشتراك', 'إجمالي الإيراد (ر.س)'],
      ...filtered.map((a) => [
        a.name,
        TYPE_LABEL[a.type],
        STATUS_META[a.status].label,
        a.planName ?? '—',
        fmt.date(a.signupDate),
        a.subscriptionStart ? fmt.date(a.subscriptionStart) : '—',
        a.subscriptionEnd ? fmt.date(a.subscriptionEnd) : '—',
        String(Math.round(a.totalRevenueMinor / 100)),
      ]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'viora-accounts-revenue.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="إجمالي الحسابات" value={fmt.number(accounts.length)} icon={Users} />
        <StatCard
          label="أعلى حساب إيراداً"
          value={top ? sar(top.totalRevenueMinor) : '—'}
          icon={TrendingUp}
          tone="success"
          hint={top?.name}
        />
        <StatCard label="متوسط الإيراد لكل حساب" value={sar(avgRevenue)} icon={Wallet} tone="info" />
      </div>

      <SectionCard
        title="الإيراد لكل حساب"
        description="اشتراك، تواريخه، وإجمالي ما تم تحصيله من كل حساب"
        actions={
          <>
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" size={15} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ابحث بالاسم أو البريد…"
                className="lux-input text-sm ps-9 pe-3 py-1.5 w-56"
              />
            </div>
            <button
              onClick={exportCSV}
              className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg text-white"
              style={{ backgroundColor: '#2B2B2B' }}
            >
              <FileText size={13} /> تصدير CSV
            </button>
          </>
        }
      >
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm table-fixed">
            <colgroup>
              <col className="w-[34%]" />
              <col className="w-[16%]" />
              <col className="w-[32%]" />
              <col className="w-[18%]" />
            </colgroup>
            <thead>
              <tr className={`text-start text-gray-500 border-b border-gray-100 bg-[#FAF7F2] ${tableHeadCls}`}>
                <th className="py-2.5 ps-4 pe-2 rounded-tr-xl">الحساب</th>
                <th className="py-2.5 px-2 text-center">الحالة</th>
                <th className="py-2.5 px-2">الاشتراك</th>
                <th className="py-2.5 pe-4 ps-2 rounded-tl-xl text-end">إجمالي الإيراد</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((a) => {
                const hasSubscription = Boolean(a.planName || (a.subscriptionStart && a.subscriptionEnd));
                return (
                  <tr key={a.id} onClick={() => setSelected(a)} className="group border-b border-gray-50 last:border-0 cursor-pointer">
                    <td
                      className={`relative py-3 ps-4 pe-2 rounded-r-xl ${tableCellCls} text-gray-900 transition-colors duration-200 group-hover:bg-[#F9F1E4] group-hover:shadow-[0_1px_4px_rgba(43,43,43,0.06)]`}
                    >
                      <span className="absolute inset-y-1.5 start-0 w-[3px] rounded-full bg-[#C49A6C] opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
                      <div className="flex items-center gap-2">
                        <span className="truncate">{a.name}</span>
                        <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[11px] leading-none">
                          {TYPE_LABEL[a.type]}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-center transition-colors duration-200 group-hover:bg-[#F9F1E4] group-hover:shadow-[0_1px_4px_rgba(43,43,43,0.06)]">
                      <span className={`inline-block px-2 py-0.5 rounded-full ${badgeCls} ${STATUS_META[a.status].color}`}>
                        {STATUS_META[a.status].label}
                      </span>
                    </td>
                    <td
                      className={`py-3 px-2 ${tableCellCls} transition-colors duration-200 group-hover:bg-[#F9F1E4] group-hover:shadow-[0_1px_4px_rgba(43,43,43,0.06)]`}
                    >
                      {hasSubscription ? (
                        <div className="leading-tight">
                          <div className="text-gray-700">{a.planName ?? '—'}</div>
                          {a.subscriptionStart && a.subscriptionEnd && (
                            <div className="text-xs text-gray-400 mt-0.5">
                              {fmt.date(a.subscriptionStart)} – {fmt.date(a.subscriptionEnd)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="py-3 pe-4 ps-2 rounded-l-xl text-end font-semibold text-gray-900 transition-colors duration-200 group-hover:bg-[#F9F1E4] group-hover:shadow-[0_1px_4px_rgba(43,43,43,0.06)]">
                      {sar(a.totalRevenueMinor)}
                    </td>
                  </tr>
                );
              })}
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={4} className={`py-8 text-center ${emptyStateCls}`}>
                    لا توجد حسابات مطابقة
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />
      </SectionCard>

      {selected && <AccountDetailModal account={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
