'use client';

// VIORA — subscription & billing card (dashboard Payments page)
//
// Shows the caller's own company subscription: plan, status, and current
// period end. Billing is manual one-off charges (no card is ever saved), so
// there's no auto-renewal date to show — the owner pays again via
// companies/[id]/subscribe once the period lapses. Lets a company manager
// cancel — which schedules cancel-at-period-end (access continues until the
// paid period runs out, and no renewal prompt follows), never an immediate
// cut-off. Renders nothing when there is no subscription (e.g. a company that
// was activated manually by an admin, or a non-tenant user).

import { useEffect, useState } from 'react';
import { CalendarClock, Sparkles, ShieldCheck, XCircle, Loader2 } from 'lucide-react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import type { SubscriptionStatus } from '@/types';

const STATUS: Record<SubscriptionStatus, { label: string; color: string }> = {
  trialing: { label: 'تجريبي', color: 'bg-[#C49A6C]/15 text-[#8a6a44]' },
  active: { label: 'نشط', color: 'bg-green-100 text-green-700' },
  past_due: { label: 'معلّق — تعذّر الدفع', color: 'bg-red-100 text-red-700' },
  canceled: { label: 'ملغي', color: 'bg-gray-100 text-gray-600' },
};

const CURRENCY_LABEL: Record<string, string> = { SAR: 'ريال', USD: 'دولار' };

export default function SubscriptionBillingCard() {
  const { subscription, fetchSubscription, cancelSubscription } = useAppStore();
  const fmt = useFormat();
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchSubscription().finally(() => setLoading(false));
  }, [fetchSubscription]);

  if (loading || !subscription) return null;

  const s = subscription;
  const status = STATUS[s.status];
  const currency = CURRENCY_LABEL[s.planCurrency ?? 'SAR'] ?? s.planCurrency ?? '';
  const price = s.planPriceMinor != null ? fmt.number(s.planPriceMinor / 100) : null;
  const canCancel = (s.status === 'trialing' || s.status === 'active') && !s.cancelAtPeriodEnd;

  const periodLabel = s.status === 'trialing' ? 'تنتهي التجربة المجانية في' : 'تنتهي الفترة الحالية في';

  async function doCancel() {
    setBusy(true);
    try {
      await cancelSubscription();
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-card p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Sparkles className="text-[#C49A6C]" size={18} />
          <h2 className="text-lg font-bold text-gray-900">الاشتراك والفوترة</h2>
        </div>
        <span className={`text-xs px-2.5 py-1 rounded-full ${status.color}`}>{status.label}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Plan */}
        <div>
          <p className="text-xs text-gray-400 mb-1">الباقة</p>
          <p className="font-semibold text-gray-900">{s.planName ?? '—'}</p>
          {price && (
            <p className="text-xs text-gray-500 mt-0.5">
              {price} {currency} / شهرياً
            </p>
          )}
        </div>

        {/* Current period end */}
        <div>
          <p className="text-xs text-gray-400 mb-1 flex items-center gap-1">
            <CalendarClock size={13} /> {periodLabel}
          </p>
          <p className="font-semibold text-gray-900">{fmt.date(s.currentPeriodEnd)}</p>
          {s.cancelAtPeriodEnd && (
            <p className="text-xs text-red-500 mt-0.5">سيُلغى في نهاية الفترة الحالية</p>
          )}
        </div>
      </div>

      {/* Cancel */}
      {canCancel && (
        <div className="mt-5 pt-4 border-t border-gray-100">
          {!confirming ? (
            <button
              onClick={() => setConfirming(true)}
              className="inline-flex items-center gap-2 text-sm text-red-600 hover:bg-red-50 px-3 py-2 rounded-lg transition-colors"
            >
              <XCircle size={16} /> إلغاء الاشتراك
            </button>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <p className="text-sm text-gray-600 flex items-center gap-1.5">
                <ShieldCheck size={15} className="text-gray-400" />
                سيظل حسابك فعّالاً حتى {fmt.date(s.currentPeriodEnd)}، ثم يتوقف التجديد. متأكد؟
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={doCancel}
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-60"
                >
                  {busy && <Loader2 className="animate-spin" size={15} />}
                  تأكيد الإلغاء
                </button>
                <button
                  onClick={() => setConfirming(false)}
                  className="px-4 py-2 rounded-lg text-sm text-gray-500 hover:bg-gray-100"
                >
                  تراجع
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
