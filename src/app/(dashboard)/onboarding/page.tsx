'use client';

// VIORA — Admin onboarding panel
//   /onboarding  -> review registrants, see their stage, approve (with or
//                   WITHOUT payment), reject, suspend.
//
// Admin-only (gated by RouteGuard + route-permissions). Self-contained: fetches
// /api/companies and acts via PATCH /api/companies/[id].

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  UserPlus,
  Loader2,
  CheckCircle2,
  XCircle,
  CreditCard,
  Building2,
  Sparkles,
  Wrench,
  Mail,
  Phone,
  Trash2,
  PauseCircle,
  Clock3,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import { api } from '@/lib/data/client';
import { formatNumber } from '@/lib/time/datetime';
import type { Company, CompanyType, CompanyStatus, SuspensionReason, TrialExtensionRequest } from '@/types';
import { confirmDialog, type ConfirmRequest } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import {
  cardTitleCls,
  metaCls,
  metricValueCls,
  metricLabelCls,
  badgeCls,
  badgeMicroCls,
  navCls,
  buttonCls,
  emptyStateCls,
} from '@/components/ui/typography';

const ar = (n: number) => formatNumber(n, { language: 'ar', timezone: 'UTC' });

interface CompanyRow extends Company {
  planName?: string | null;
  planPriceMinor?: number | null;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json?.ok) throw new Error(json?.error || 'failed');
  return json.data as T;
}

const TYPE_META: Record<CompanyType, { labelAr: string; icon: React.ElementType }> = {
  operator: { labelAr: 'تشغيل', icon: Building2 },
  cleaning: { labelAr: 'نظافة', icon: Sparkles },
  maintenance: { labelAr: 'صيانة', icon: Wrench },
  // Owner billing shells never appear here — GET /api/companies excludes
  // type 'owner' by default (this onboarding panel is for real tenants).
  owner: { labelAr: 'مالك', icon: Building2 },
};

const STATUS_META: Record<CompanyStatus, { labelAr: string; color: string }> = {
  pending: { labelAr: 'طلب جديد', color: 'bg-blue-100 text-blue-700' },
  awaiting_payment: { labelAr: 'بانتظار الدفع', color: 'bg-amber-100 text-amber-700' },
  active: { labelAr: 'مُفعّلة', color: 'bg-emerald-100 text-emerald-700' },
  suspended: { labelAr: 'موقوفة', color: 'bg-gray-200 text-gray-600' },
  rejected: { labelAr: 'مرفوضة', color: 'bg-red-100 text-red-700' },
};

const SUSPENSION_REASON_META: Record<SuspensionReason, string> = {
  trial_expired: 'انتهت التجربة',
  payment_failed: 'فشل الدفع',
  payment_due: 'بانتظار تجديد الاشتراك',
  canceled: 'ألغى الاشتراك',
  admin_action: 'إداري',
};

function priceText(minor?: number | null): string {
  if (minor == null) return '—';
  if (minor === 0) return 'مجاناً';
  return `${ar(minor / 100)} ر.س`;
}

function paidLabel(c: CompanyRow): boolean {
  // A company that has a recorded paymentId has paid its subscription.
  return !!c.paymentId;
}

function OnboardingContent() {
  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | CompanyStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [extRequests, setExtRequests] = useState<TrialExtensionRequest[]>([]);
  const [extBusyId, setExtBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await getJson<CompanyRow[]>('/api/companies');
      setRows(data);
    } catch (e) {
      console.error('onboarding load failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadExtRequests = useCallback(async () => {
    try {
      setExtRequests(await api.getTrialExtensionRequests());
    } catch (e) {
      console.error('trial extension requests load failed', e);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
      void loadExtRequests();
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadExtRequests]);

  const pendingExtRequests = extRequests.filter((r) => r.status === 'pending');

  async function reviewExtRequest(request: TrialExtensionRequest, action: 'approve' | 'reject') {
    const ok = await confirmDialog(
      action === 'approve'
        ? {
            title: 'قبول تمديد التجربة؟',
            subject: request.companyName,
            message: `ستمتد التجربة ${ar(request.daysRequested)} يوماً إضافياً.`,
            confirmLabel: 'قبول التمديد',
          }
        : {
            title: 'رفض طلب التمديد؟',
            subject: request.companyName,
            message: 'ستنتهي التجربة في موعدها الحالي.',
            confirmLabel: 'رفض الطلب',
            tone: 'destructive',
          },
    );
    if (!ok) return;
    setExtBusyId(request.id);
    try {
      await api.reviewTrialExtensionRequest(request.id, action);
      await Promise.all([loadExtRequests(), load()]);
    } catch {
      toast.error('تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
    } finally {
      setExtBusyId(null);
    }
  }

  const stats = useMemo(() => {
    const by = (s: CompanyStatus) => rows.filter((r) => r.status === s).length;
    return {
      total: rows.length,
      pending: by('pending'),
      awaiting: by('awaiting_payment'),
      active: by('active'),
    };
  }, [rows]);

  const filtered = filter === 'all' ? rows : rows.filter((r) => r.status === filter);

  async function act(
    company: CompanyRow,
    action: 'approve' | 'reject' | 'suspend' | 'reactivate',
    prompt?: ConfirmRequest,
  ) {
    if (prompt && !(await confirmDialog(prompt))) return;
    setBusyId(company.id);
    try {
      const res = await fetch(`/api/companies/${company.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        toast.error('تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
        return;
      }
      if (action === 'approve' && json.data?.managerCreated) {
        toast.success('فُتح النظام وأُنشئ حساب المدير على البريد:', {
          value: company.contactEmail,
        });
      }
      await load();
    } catch {
      toast.error('تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  }

  async function remove(company: CompanyRow) {
    const ok = await confirmDialog({
      title: 'حذف طلب الاشتراك؟',
      subject: company.name,
      message: 'سيُحذف الطلب نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف الطلب',
      tone: 'destructive',
    });
    if (!ok) return;
    setBusyId(company.id);
    try {
      const res = await fetch(`/api/companies/${company.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        toast.error('تعذّر حذف الطلب. حاول مرة أخرى.');
        return;
      }
      setRows((prev) => prev.filter((r) => r.id !== company.id));
    } catch {
      toast.error('تعذّر حذف الطلب. تحقّق من الاتصال وحاول مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="mb-6">
        <PageHero
          badge="تفعيل الحسابات"
          badgeIcon={UserPlus}
          title="طلبات الاشتراك"
          description="راجع الشركات المسجّلة وفعّل حساباتها"
        />
      </div>

      {/* stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat label="إجمالي الطلبات" value={stats.total} />
        <Stat label="طلبات جديدة" value={stats.pending} accent="text-blue-600" />
        <Stat label="بانتظار الدفع" value={stats.awaiting} accent="text-amber-600" />
        <Stat label="مُفعّلة" value={stats.active} accent="text-emerald-600" />
      </div>

      {/* trial extension requests */}
      {pendingExtRequests.length > 0 && (
        <div className="mb-6">
          <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
            <Clock3 size={16} className="text-amber-500" /> طلبات تجديد التجربة
            <span className={`px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 ${badgeMicroCls}`}>{ar(pendingExtRequests.length)}</span>
          </h2>
          <div className="space-y-2">
            {pendingExtRequests.map((r) => {
              const busy = extBusyId === r.id;
              return (
                <div key={r.id} className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className={`${cardTitleCls} text-[#2B2B2B]`}>{r.companyName ?? '—'}</p>
                    <p className={`${metaCls} mt-0.5`}>
                      طلب {r.requesterName ?? 'مستخدم'} تمديد {ar(r.daysRequested)} يوماً
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {busy && <Loader2 className="animate-spin text-gray-400" size={18} />}
                    <button
                      onClick={() => reviewExtRequest(r, 'approve')}
                      disabled={busy}
                      className={`flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 ${buttonCls}`}
                    >
                      <CheckCircle2 size={16} /> قبول
                    </button>
                    <button
                      onClick={() => reviewExtRequest(r, 'reject')}
                      disabled={busy}
                      className={`flex items-center gap-1.5 px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-50 ${buttonCls}`}
                    >
                      <XCircle size={16} /> رفض
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* filters */}
      <div className="flex flex-wrap gap-2 mb-5">
        {(['all', 'pending', 'awaiting_payment', 'active', 'suspended', 'rejected'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-lg ${navCls} ${filter === f ? 'bg-[var(--viora-primary)] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            {f === 'all' ? 'الكل' : STATUS_META[f].labelAr}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-20 text-gray-400"><Loader2 className="animate-spin" size={28} /></div>
      ) : filtered.length === 0 ? (
        <div className={`text-center py-20 ${emptyStateCls}`}>لا توجد طلبات.</div>
      ) : (
        <div className="space-y-3">
          {filtered.map((c) => {
            const TypeIcon = TYPE_META[c.type].icon;
            const busy = busyId === c.id;
            return (
              <div key={c.id} className="bg-white rounded-2xl border border-gray-100 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center">
                      <TypeIcon className="text-gray-500" size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className={`${cardTitleCls} text-[#2B2B2B]`}>{c.name}</h3>
                        <span className={`px-2 py-0.5 rounded-full ${STATUS_META[c.status].color} ${badgeCls}`}>
                          {STATUS_META[c.status].labelAr}
                          {c.status === 'suspended' && c.suspensionReason ? ` — ${SUSPENSION_REASON_META[c.suspensionReason]}` : ''}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 ${badgeCls}`}>
                          {TYPE_META[c.type].labelAr}
                        </span>
                        {paidLabel(c) && (
                          <span className={`px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 flex items-center gap-1 ${badgeCls}`}>
                            <CreditCard size={11} /> مدفوع
                          </span>
                        )}
                      </div>
                      <div className="text-sm text-gray-500 mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                        <span>{c.contactName}</span>
                        <span className="flex items-center gap-1" dir="ltr"><Mail size={13} /> {c.contactEmail}</span>
                        <span className="flex items-center gap-1" dir="ltr"><Phone size={13} /> {c.contactPhone}</span>
                      </div>
                      <div className={`${metaCls} mt-1`}>
                        الباقة: <span className="text-gray-600 font-medium">{c.planName ?? '—'}</span> · {priceText(c.planPriceMinor)}
                        {c.crNumber && <> · سجل تجاري: {c.crNumber}</>}
                      </div>
                    </div>
                  </div>

                  {/* actions */}
                  <div className="flex items-center gap-2">
                    {busy && <Loader2 className="animate-spin text-gray-400" size={18} />}
                    {(c.status === 'pending' || c.status === 'awaiting_payment') && (
                      <>
                        <button
                          onClick={() =>
                            act(c, 'approve', {
                              title: paidLabel(c) ? 'تفعيل الشركة؟' : 'تفعيل الشركة بدون دفع؟',
                              subject: c.name,
                              message: paidLabel(c)
                                ? 'سيُفتح النظام أمام الشركة فوراً.'
                                : 'لم تسدّد الشركة بعد. سيُفتح النظام أمامها فوراً رغم ذلك.',
                              confirmLabel: paidLabel(c) ? 'تفعيل' : 'تفعيل بدون دفع',
                            })
                          }
                          disabled={busy}
                          className={`flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 ${buttonCls}`}
                        >
                          <CheckCircle2 size={16} /> {paidLabel(c) ? 'تفعيل' : 'قبول بدون دفع'}
                        </button>
                        <button
                          onClick={() => act(c, 'reject', {
                            title: 'رفض طلب الاشتراك؟',
                            subject: c.name,
                            message: 'لن يُفتح النظام أمام الشركة.',
                            confirmLabel: 'رفض الطلب',
                            tone: 'destructive',
                          })}
                          disabled={busy}
                          className={`flex items-center gap-1.5 px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-50 ${buttonCls}`}
                        >
                          <XCircle size={16} /> رفض
                        </button>
                      </>
                    )}
                    {c.status === 'active' && (
                      <button
                        onClick={() => act(c, 'suspend', {
                          title: 'إيقاف الشركة؟',
                          subject: c.name,
                          message: 'سيفقد فريق الشركة صلاحية الدخول حتى إعادة التفعيل.',
                          confirmLabel: 'إيقاف الشركة',
                          tone: 'destructive',
                        })}
                        disabled={busy}
                        className={`flex items-center gap-1.5 px-3 py-2 text-gray-600 hover:bg-gray-100 rounded-lg disabled:opacity-50 ${buttonCls}`}
                      >
                        <PauseCircle size={16} /> إيقاف
                      </button>
                    )}
                    {(c.status === 'suspended' || c.status === 'rejected') && (
                      <button
                        onClick={() => act(c, 'reactivate', {
                          title: 'إعادة تفعيل الشركة؟',
                          subject: c.name,
                          message: 'سيستعيد فريق الشركة صلاحية الدخول فوراً.',
                          confirmLabel: 'إعادة التفعيل',
                        })}
                        disabled={busy}
                        className={`flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 ${buttonCls}`}
                      >
                        <CheckCircle2 size={16} /> إعادة تفعيل
                      </button>
                    )}
                    <button
                      onClick={() => remove(c)}
                      disabled={busy}
                      title="حذف الطلب"
                      className="p-2 text-gray-400 hover:bg-red-50 hover:text-red-500 rounded-lg disabled:opacity-50"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4">
      <p className={`${metricLabelCls} mb-1`}>{label}</p>
      <p className={`${metricValueCls} ${accent ?? 'text-[#2B2B2B]'}`}>{ar(value)}</p>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <RouteGuard>
      <OnboardingContent />
    </RouteGuard>
  );
}
