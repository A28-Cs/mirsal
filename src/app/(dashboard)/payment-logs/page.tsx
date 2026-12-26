'use client';

// سجلات الدفع — the read-only log of every payment (guest payment links and
// subscription charges) with its status. Not a sidebar module: reached from
// Settings → المدفوعات → سجلات الدفع (client decision 2026-08-21). Links are
// created from the booking card itself (one live link per booking), never
// from here — so there is no "create" action on this page.

import { useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import {
  CreditCard,
  Copy,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  Clock,
  Search,
  Wallet,
  TrendingUp,
  Link2,
} from 'lucide-react';
import { Payment, PaymentStatus, PaymentType } from '@/types';
import { phoneMatches } from '@/lib/phone';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import StatCard from '@/components/ui/StatCard';
import SubscriptionBillingCard from '@/components/payments/SubscriptionBillingCard';
import { useFormat } from '@/lib/time/useFormat';
import {
  tableHeadCls,
  tableCellCls,
  metaCls,
  badgeCls,
  emptyStateCls,
} from '@/components/ui/typography';

const statusConfig: Record<PaymentStatus, { label: string; color: string }> = {
  initiated: { label: 'بانتظار الدفع', color: 'bg-amber-100 text-amber-700' },
  paid: { label: 'مدفوع', color: 'bg-green-100 text-green-700' },
  failed: { label: 'فشل', color: 'bg-red-100 text-red-700' },
  refunded: { label: 'مُسترجع', color: 'bg-gray-100 text-gray-600' },
  canceled: { label: 'ملغي', color: 'bg-gray-100 text-gray-600' },
  expired: { label: 'منتهي', color: 'bg-gray-100 text-gray-600' },
  voided: { label: 'لاغٍ', color: 'bg-gray-100 text-gray-600' },
};

const typeLabels: Record<PaymentType, string> = {
  deposit: 'عربون',
  remaining: 'متبقٍ',
  full: 'كامل',
  custom: 'مخصص',
  subscription: 'اشتراك',
};

const CURRENCY_LABEL: Record<string, string> = { SAR: 'ريال', USD: 'دولار' };
const currencyLabel = (code: string) => CURRENCY_LABEL[code] ?? code;

function PaymentLogsPageContent() {
  const { payments, bookings, paymentProviderLive, refreshPayment, simulatePayment } = useAppStore();
  const fmt = useFormat();
  const money = (minor: number, currency: string) =>
    `${fmt.number(minor / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currencyLabel(currency)}`;
  const [filterStatus, setFilterStatus] = useState<PaymentStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bookingById = useMemo(() => {
    const m = new Map<string, (typeof bookings)[number]>();
    bookings.forEach((b) => m.set(b.id, b));
    return m;
  }, [bookings]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return payments.filter((p) => {
      const matchesStatus = filterStatus === 'all' || p.status === filterStatus;
      if (!matchesStatus) return false;
      if (!q) return true;
      const b = p.bookingId ? bookingById.get(p.bookingId) : undefined;
      return (
        p.description.toLowerCase().includes(q) ||
        (b?.guestName.toLowerCase().includes(q) ?? false) ||
        (b ? phoneMatches(b.guestPhone, q) : false)
      );
    });
  }, [payments, filterStatus, query, bookingById]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 12);

  // Summary (in halalas; SAR assumed for the aggregate display).
  const totalCollected = payments
    .filter((p) => p.status === 'paid')
    .reduce((s, p) => s + p.amount, 0);
  const pendingAmount = payments
    .filter((p) => p.status === 'initiated')
    .reduce((s, p) => s + p.amount, 0);
  const paidCount = payments.filter((p) => p.status === 'paid').length;
  const pendingCount = payments.filter((p) => p.status === 'initiated').length;

  function copyLink(p: Payment) {
    if (!p.url) return;
    navigator.clipboard?.writeText(p.url).then(() => {
      setCopiedId(p.id);
      setTimeout(() => setCopiedId(null), 1500);
    });
  }

  async function doRefresh(id: string) {
    setBusyId(id);
    try {
      await refreshPayment(id);
    } finally {
      setBusyId(null);
    }
  }

  async function doSimulate(id: string) {
    setBusyId(id);
    try {
      await simulatePayment(id);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHero
        badge={paymentProviderLive ? 'Tap (مباشر)' : 'وضع المحاكاة'}
        badgeIcon={CreditCard}
        title="سجلات الدفع"
        description="سجل كل عمليات الدفع وروابط الدفع الخاصة بالحجوزات وحالاتها. يُنشأ رابط الدفع من بطاقة الحجز نفسها."
      />

      {/* Subscription & billing (renders only when the company has one) */}
      <SubscriptionBillingCard />

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="إجمالي المُحصّل" value={money(totalCollected, 'SAR')} icon={Wallet} tone="success" />
        <StatCard label="قيد الانتظار" value={money(pendingAmount, 'SAR')} icon={Clock} tone="warning" />
        <StatCard label="دفعات مكتملة" value={fmt.number(paidCount)} icon={CheckCircle2} tone="success" />
        <StatCard label="روابط بانتظار الدفع" value={fmt.number(pendingCount)} icon={TrendingUp} tone="info" />
      </div>

      {/* Filters */}
      <div className="dashboard-card p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-viora-gold" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث باسم الضيف أو الوصف أو الجوال…"
            className="lux-input w-full ps-10 pe-3"
          />
        </div>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as PaymentStatus | 'all')}
          className="px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50"
        >
          <option value="all">جميع الحالات</option>
          <option value="initiated">بانتظار الدفع</option>
          <option value="paid">مدفوع</option>
          <option value="failed">فشل</option>
          <option value="expired">منتهي</option>
          <option value="canceled">ملغي</option>
          <option value="refunded">مُسترجع</option>
        </select>
      </div>

      {/* Payments list */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-100 p-12 text-center">
          <Link2 className="mx-auto text-gray-300 mb-3" size={40} />
          <p className={emptyStateCls}>لا توجد عمليات دفع مطابقة.</p>
          <p className={`${metaCls} mt-2`}>تُسجَّل هنا كل عملية دفع فور إنشاء رابطها من بطاقة الحجز.</p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs">
                <tr>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>الضيف</th>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>المبلغ</th>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>النوع</th>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>الحالة</th>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>التاريخ</th>
                  <th className={`text-start ${tableHeadCls} px-4 py-3`}>إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pageItems.map((p) => {
                  const b = p.bookingId ? bookingById.get(p.bookingId) : undefined;
                  return (
                    <tr key={p.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className={`${tableCellCls} text-gray-900`}>{b?.guestName ?? '—'}</p>
                        <p className={`${metaCls} max-w-[220px] truncate`}>{p.description}</p>
                      </td>
                      <td className="px-4 py-3 font-semibold text-gray-900 whitespace-nowrap">
                        {money(p.amount, p.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded ${badgeCls} bg-gray-100 text-gray-600`}>
                          {typeLabels[p.type]}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full ${badgeCls} ${statusConfig[p.status].color}`}>
                          {statusConfig[p.status].label}
                        </span>
                        {p.method && (
                          <span className={`block ${metaCls} mt-1`}>{p.method}</span>
                        )}
                      </td>
                      <td className={`px-4 py-3 ${metaCls} whitespace-nowrap`}>
                        {fmt.dateShort(p.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          {p.url && (
                            <>
                              <button
                                onClick={() => copyLink(p)}
                                className="flex items-center gap-1 text-xs text-[#2B2B2B] hover:text-[#C49A6C]"
                                title="نسخ الرابط"
                              >
                                <Copy size={13} /> {copiedId === p.id ? 'تم' : 'نسخ'}
                              </button>
                              <a
                                href={p.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1 text-xs text-[#2B2B2B] hover:text-[#C49A6C]"
                                title="فتح صفحة الدفع"
                              >
                                <ExternalLink size={13} /> فتح
                              </a>
                            </>
                          )}
                          {p.status !== 'paid' && (
                            <button
                              onClick={() => doRefresh(p.id)}
                              disabled={busyId === p.id}
                              className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-700 disabled:opacity-50"
                              title="تحديث الحالة"
                            >
                              <RefreshCw size={13} className={busyId === p.id ? 'animate-spin' : ''} /> تحديث
                            </button>
                          )}
                          {!paymentProviderLive && p.status === 'initiated' && (
                            <button
                              onClick={() => doSimulate(p.id)}
                              disabled={busyId === p.id}
                              className="text-xs text-green-600 hover:text-green-800 disabled:opacity-50"
                            >
                              محاكاة الدفع
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4">
            <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />
          </div>
        </div>
      )}
    </div>
  );
}

export default function PaymentLogsPage() {
  return (
    <RouteGuard>
      <PaymentLogsPageContent />
    </RouteGuard>
  );
}
