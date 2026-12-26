'use client';

// VIORA — post-trial / renewal-due upsell screen
//
// Rendered by (dashboard)/layout.tsx in place of the normal dashboard shell
// once the caller's own company comes back `suspended` with
// `suspensionReason: 'trial_expired'` OR `'payment_due'` (see GET
// /api/companies/me). For `trial_expired` it presents two offers to the
// company's manager: subscribe to a plan now, or request a 30-day trial
// extension (admin-reviewed, not instant — see POST
// /api/companies/trial-extension). For `payment_due` (a previously-paying
// company whose period lapsed with no manual renewal — billing is manual
// one-off charges, no card is saved) the extension offer doesn't apply, so
// only the plan-picker is shown, full width. Any other role in the same
// company sees a plain notice with no action buttons.
//
// Picking a PAID plan doesn't jump straight to checkout: if a free plan is
// visible for this company's audience (managed at /(dashboard)/plans, same
// source the public /packages page reads), a confirm step offers it first —
// "no" continues to the normal payment redirect, "yes" subscribes to the
// free plan instead, which POST /api/companies/[id]/subscribe activates
// instantly (no admin wait, no charge).

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock3, Gift, Loader2, LogOut } from 'lucide-react';
import { useAppStore } from '@/store';
import { api, type MyCompany } from '@/lib/data/client';
import { COMPANY_MANAGERS } from '@/lib/api-permissions';
import { VioraLogo } from '@/components/ui/VioraLogo';
import { toast } from '@/lib/ui/toast-events';
import type { Plan } from '@/types';

const TYPE_LABEL: Record<MyCompany['type'], string> = {
  operator: 'شركة تشغيل',
  cleaning: 'شركة نظافة',
  maintenance: 'شركة صيانة',
  owner: 'مالك',
};

function priceText(p: Plan): string {
  if (p.isCustomPrice) return 'حسب الطلب';
  if (p.priceMinor === 0) return 'مجاناً';
  return `${p.priceMinor / 100} ر.س${p.period === 'yearly' ? '/سنوياً' : '/شهرياً'}`;
}

export default function TrialExpiredScreen({ company }: { company: MyCompany }) {
  const currentUser = useAppStore((s) => s.currentUser);
  const logout = useAppStore((s) => s.logout);
  const isManager = !!currentUser && COMPANY_MANAGERS.includes(currentUser.role);
  const isRenewal = company.suspensionReason === 'payment_due';

  const [plans, setPlans] = useState<Plan[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [subscribingId, setSubscribingId] = useState<string | null>(null);
  const [extState, setExtState] = useState<'idle' | 'submitting' | 'pending' | 'error'>('idle');
  // Paid plan awaiting the "take the free plan instead?" confirmation.
  const [confirmPlan, setConfirmPlan] = useState<Plan | null>(null);

  const freePlan = plans.find((p) => p.priceMinor === 0) ?? null;

  useEffect(() => {
    if (!isManager) return;
    let cancelled = false;
    api
      .getPlans()
      .then((all) => {
        if (cancelled) return;
        setPlans(all.filter((p) => p.visible && (p.audience === 'all' || p.audience === company.type)));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingPlans(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isManager, company.type]);

  async function subscribe(planId: string) {
    setSubscribingId(planId);
    try {
      const res = await fetch(`/api/companies/${company.id}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        toast.error('تعذّر بدء الاشتراك. حاول مرة أخرى.');
        setSubscribingId(null);
        return;
      }
      const url = json.data?.url as string | undefined;
      if (url) {
        window.location.assign(url); // hosted checkout (mock or Tap)
        return;
      }
      // Free plan, or otherwise already resolved — reload to pick up the
      // company's latest status from the server.
      window.location.reload();
    } catch {
      toast.error('حدث خطأ غير متوقع. حاول مرة أخرى.');
      setSubscribingId(null);
    }
  }

  /** Plan button handler: a paid plan with a free alternative available stops
   * for confirmation first instead of jumping straight to checkout. Renewal
   * (`isRenewal`) is excluded — a company that already has a stored plan
   * always resumes THAT plan through this endpoint (resolveCompanyPlan in
   * the subscribe route ignores planId once company.planId is set), so
   * offering a plan switch there wouldn't actually take effect. */
  function choosePlan(plan: Plan) {
    if (!isRenewal && plan.priceMinor > 0 && freePlan && freePlan.id !== plan.id) {
      setConfirmPlan(plan);
      return;
    }
    subscribe(plan.id);
  }

  async function requestExtension() {
    setExtState('submitting');
    try {
      await api.requestTrialExtension();
      setExtState('pending');
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      // Idempotent from the caller's point of view: a prior submission that
      // is still pending review looks the same as a fresh one just now.
      setExtState(message === 'request_already_pending' ? 'pending' : 'error');
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F4EF] flex items-center justify-center px-6 py-12">
      <div className="max-w-3xl w-full">
        <div className="text-center mb-8">
          <div className="w-14 h-14 flex items-center justify-center mx-auto mb-3">
            <VioraLogo size={48} />
          </div>
          <h1 className="text-2xl font-bold text-[#2B2B2B] mb-2">
            {isRenewal ? 'انتهت فترة اشتراكك' : 'انتهت فترتك التجريبية'}
          </h1>
          <p className="text-gray-500">
            {isManager
              ? isRenewal
                ? 'جدّد اشتراكك للاستمرار في استخدام النظام.'
                : 'اختر إحدى الباقات للمتابعة، أو اطلب تمديد الفترة التجريبية 30 يوماً إضافياً.'
              : isRenewal
                ? 'انتهت فترة اشتراك حسابك. تواصل مع مدير حسابك لتجديد الاشتراك.'
                : 'انتهت الفترة التجريبية لحسابك. تواصل مع مدير حسابك لتفعيل الاشتراك.'}
          </p>
        </div>

        {isManager && (
          <div className={isRenewal ? 'grid gap-5' : 'grid md:grid-cols-2 gap-5'}>
            <div className="bg-white rounded-2xl border border-gray-100 p-6">
              <h2 className="text-lg font-bold text-[#2B2B2B] mb-1">{isRenewal ? 'جدّد اشتراكك' : 'اشترك الآن'}</h2>
              <p className="text-sm text-gray-500 mb-4">باقات {TYPE_LABEL[company.type] ?? ''}</p>
              {loadingPlans ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="animate-spin text-gray-400" />
                </div>
              ) : plans.length === 0 ? (
                <p className="text-sm text-gray-400">لا توجد باقات متاحة حالياً.</p>
              ) : (
                <div className="space-y-2">
                  {plans.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => choosePlan(p)}
                      disabled={subscribingId !== null}
                      className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-gray-200 hover:border-[#C49A6C] text-start disabled:opacity-60"
                    >
                      <span className="font-medium text-[#2B2B2B]">{p.name}</span>
                      <span className="flex items-center gap-2 text-sm text-gray-500">
                        {subscribingId === p.id && <Loader2 className="animate-spin" size={14} />}
                        {priceText(p)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {!isRenewal && (
              <div className="bg-white rounded-2xl border border-gray-100 p-6 flex flex-col">
                <h2 className="text-lg font-bold text-[#2B2B2B] mb-1">اطلب تجديد مدة التجريب</h2>
                <p className="text-sm text-gray-500 mb-4 flex-1">
                  يمكنك طلب تمديد الفترة التجريبية 30 يوماً إضافياً؛ سيراجع فريقنا طلبك.
                </p>
                {extState === 'pending' ? (
                  <p className="flex items-center gap-2 text-sm text-emerald-600 font-medium">
                    <CheckCircle2 size={16} /> تم إرسال طلبك، سيراجعه الفريق قريباً.
                  </p>
                ) : (
                  <button
                    onClick={requestExtension}
                    disabled={extState === 'submitting'}
                    className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#C49A6C] text-[#8a6a3f] hover:bg-[#C49A6C]/10 font-medium disabled:opacity-60"
                  >
                    {extState === 'submitting' ? <Loader2 className="animate-spin" size={16} /> : <Clock3 size={16} />}
                    اطلب تجديد مدة التجريب لفترة 30 يوم
                  </button>
                )}
                {extState === 'error' && <p className="text-xs text-red-500 mt-2">تعذّر إرسال الطلب. حاول مرة أخرى.</p>}
              </div>
            )}
          </div>
        )}

        <div className="text-center mt-8">
          <button
            onClick={() => {
              logout();
              window.location.href = '/login';
            }}
            className="inline-flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-600"
          >
            <LogOut size={14} /> تسجيل الخروج
          </button>
        </div>
      </div>

      {confirmPlan && freePlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-6">
          <div className="max-w-sm w-full bg-white rounded-2xl border border-gray-100 p-6 text-center">
            <Gift className="mx-auto text-[#C49A6C]" size={32} />
            <h3 className="text-base font-bold text-[#2B2B2B] mt-3">جرّب الباقة المجانية بدلاً من الدفع؟</h3>
            <p className="text-sm text-gray-500 mt-2">
              قبل الانتقال إلى الدفع لباقة &quot;{confirmPlan.name}&quot;، يمكنك تفعيل باقة &quot;{freePlan.name}&quot;
              المجانية فوراً بدون أي رسوم.
            </p>
            <div className="flex flex-col gap-2 mt-6">
              <button
                onClick={() => {
                  const plan = freePlan;
                  setConfirmPlan(null);
                  subscribe(plan.id);
                }}
                disabled={subscribingId !== null}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#C49A6C] text-white font-medium hover:bg-[#b38a5c] disabled:opacity-60"
              >
                نعم، فعّل الباقة المجانية الآن
              </button>
              <button
                onClick={() => {
                  const plan = confirmPlan;
                  setConfirmPlan(null);
                  subscribe(plan.id);
                }}
                disabled={subscribingId !== null}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-gray-200 text-[#2B2B2B] hover:bg-gray-50 disabled:opacity-60"
              >
                لا، تابع إلى الدفع المعتاد
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
