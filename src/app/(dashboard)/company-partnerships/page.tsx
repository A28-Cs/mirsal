'use client';

// VIORA — Company partnership requests (operator <-> executor handshake)
//   /company-partnerships
//
// Required before an operating company can create a cleaning/maintenance
// Task with a given executor company (see CompanyPartnership in the schema).
// An inbox/outbox of partnership requests, plus a "directory" section
// (operators only) to browse active cleaning/maintenance companies and send
// a request — there is no other page in the app that lists executor
// companies for an operator to pick from.
//
// Self-contained: fetches via GET /api/company-partnerships (+ the
// directory via GET /api/companies/directory) and acts via
// PATCH /api/company-partnerships/[id].

import { useCallback, useEffect, useState } from 'react';
import {
  Handshake,
  Loader2,
  CheckCircle2,
  XCircle,
  Undo2,
  Unlink,
  Building2,
  Inbox,
  Send,
  Sparkles,
  Wrench,
  UserPlus2,
  Plus,
  X,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import PhoneInput from '@/components/ui/PhoneInput';
import { useAppStore } from '@/store';
import { api } from '@/lib/data/client';
import type { CompanyPartnership, CompanyPartnershipStatus } from '@/types';
import { confirmDialog, type ConfirmRequest } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import {
  cardTitleCls,
  metaCls,
  badgeCls,
  badgeMicroCls,
  buttonCls,
  emptyStateCls,
} from '@/components/ui/typography';

const STATUS_META: Record<CompanyPartnershipStatus, { labelAr: string; cls: string }> = {
  pending: { labelAr: 'بانتظار الرد', cls: 'bg-amber-100 text-amber-700' },
  approved: { labelAr: 'شراكة نشطة', cls: 'bg-emerald-100 text-emerald-700' },
  rejected: { labelAr: 'مرفوض', cls: 'bg-red-100 text-red-700' },
  withdrawn: { labelAr: 'مسحوب', cls: 'bg-gray-200 text-gray-600' },
  ended: { labelAr: 'منتهٍ', cls: 'bg-gray-200 text-gray-600' },
};

const EXECUTOR_TYPE_META: Record<'cleaning' | 'maintenance', { labelAr: string; icon: React.ElementType }> = {
  cleaning: { labelAr: 'نظافة', icon: Sparkles },
  maintenance: { labelAr: 'صيانة', icon: Wrench },
};

const PARTNERSHIP_CAP = 2;

interface DirectoryCompany {
  id: string;
  name: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  serviceAreas: { city: string; neighborhoods: string[] }[];
  partnershipStatus: 'none' | CompanyPartnershipStatus;
}

function PartnershipCard({
  request,
  busy,
  children,
}: {
  request: CompanyPartnership;
  busy: boolean;
  children?: React.ReactNode;
}) {
  const meta = STATUS_META[request.status];
  const typeMeta = EXECUTOR_TYPE_META[request.executorType as 'cleaning' | 'maintenance'];
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className={`${cardTitleCls} text-[#2B2B2B]`}>{request.executorCompanyName ?? '—'}</p>
          <span className={`px-2 py-0.5 rounded-full ${meta.cls} ${badgeCls}`}>{meta.labelAr}</span>
          {request.autoCreated && (
            <span
              className={`px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 ${badgeCls}`}
              title="أُنشئت الشركة والشراكة معاً من قِبل شركة التشغيل"
            >
              إنشاء تلقائي
            </span>
          )}
        </div>
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 ${metaCls}`}>
          {typeMeta && (
            <span className="inline-flex items-center gap-1">
              <typeMeta.icon size={11} /> {typeMeta.labelAr}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Building2 size={11} /> شركة التشغيل: {request.operatorCompanyName ?? '—'}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {busy && <Loader2 className="animate-spin text-gray-400" size={18} />}
        {children}
      </div>
    </div>
  );
}

function CompanyPartnershipsContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  const isOperator = currentUser?.role === 'operator';
  const isSupervisor = currentUser?.role === 'cleaning_supervisor' || currentUser?.role === 'maintenance_supervisor';
  // Admin is party to no partnership, so none of the operator/supervisor
  // sections below apply — instead show a flat, read-only "who partnered
  // with whom" list. GET /api/company-partnerships already returns EVERY row
  // for an admin caller regardless of `box` (see the route's `scope.isAdmin`
  // branch), so `incoming`/`outgoing` are both already the full network list.
  const isAdmin = currentUser?.role === 'admin';

  const [incoming, setIncoming] = useState<CompanyPartnership[]>([]);
  const [outgoing, setOutgoing] = useState<CompanyPartnership[]>([]);
  const [directory, setDirectory] = useState<Record<'cleaning' | 'maintenance', DirectoryCompany[]>>({
    cleaning: [],
    maintenance: [],
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Which executor type the "found a new company" modal is open for.
  const [createFor, setCreateFor] = useState<'cleaning' | 'maintenance' | null>(null);
  // Directory filter — narrows both grids to companies serving this city
  // (and, if given, this specific neighborhood within it).
  const [cityFilter, setCityFilter] = useState('');
  const [neighborhoodFilter, setNeighborhoodFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const [inc, out] = await Promise.all([
        api.getCompanyPartnerships({ box: 'incoming' }),
        api.getCompanyPartnerships({ box: 'outgoing' }),
      ]);
      setIncoming(inc);
      setOutgoing(out);
      if (isOperator) {
        const filterOpts = { city: cityFilter.trim() || undefined, neighborhood: neighborhoodFilter.trim() || undefined };
        const [cleaning, maintenance] = await Promise.all([
          api.getCompanyDirectory('cleaning', filterOpts),
          api.getCompanyDirectory('maintenance', filterOpts),
        ]);
        setDirectory({ cleaning, maintenance });
      }
    } catch (e) {
      console.error('company partnerships load failed', e);
    } finally {
      setLoading(false);
    }
  }, [isOperator, cityFilter, neighborhoodFilter]);

  useEffect(() => {
    // Debounced so typing in the city/neighborhood filter doesn't fire a
    // request per keystroke; the very first mount also just waits the same
    // 350ms rather than needing a separate immediate-fetch branch.
    const t = setTimeout(() => void load(), 350);
    return () => clearTimeout(t);
  }, [load]);

  async function act(
    request: CompanyPartnership,
    action: 'approve' | 'reject' | 'withdraw' | 'end',
    prompt: ConfirmRequest,
  ) {
    if (!(await confirmDialog(prompt))) return;
    setBusyId(request.id);
    try {
      await api.respondToCompanyPartnership(request.id, action);
      await load();
    } catch {
      toast.error('تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  }

  async function sendRequest(company: DirectoryCompany) {
    const ok = await confirmDialog({
      title: 'إرسال طلب شراكة؟',
      subject: company.name,
      message: 'لن تبدأ الشراكة إلا بعد موافقة الشركة على الطلب.',
      confirmLabel: 'إرسال الطلب',
    });
    if (!ok) return;
    setBusyId(company.id);
    try {
      await api.createCompanyPartnership(company.id);
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.includes('partnership_cap_reached')) {
        // Phrased around the count so it reads correctly whatever the cap is.
        toast.error(`بلغت الحد الأقصى لعدد شركات هذا النوع (${PARTNERSHIP_CAP}).`);
      } else if (msg.includes('request_already_pending')) {
        toast.error('لديك طلب سابق لهذه الشركة بانتظار الرد.');
      } else {
        toast.error('تعذّر إرسال الطلب. حاول مرة أخرى.');
      }
    } finally {
      setBusyId(null);
    }
  }

  const pendingIncoming = incoming.filter((r) => r.status === 'pending');
  const approvedIncoming = incoming.filter((r) => r.status === 'approved');
  const pendingOutgoing = outgoing.filter((r) => r.status === 'pending');
  const approvedOutgoingOnly = outgoing.filter(
    (r) => r.status === 'approved' && !approvedIncoming.some((i) => i.id === r.id),
  );
  const history = [...incoming, ...outgoing]
    .filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i)
    .filter((r) => r.status === 'rejected' || r.status === 'withdrawn' || r.status === 'ended')
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  const allPartnerships = [...incoming, ...outgoing]
    .filter((r, i, arr) => arr.findIndex((x) => x.id === r.id) === i)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Active-or-pending count per type, for the directory's "X/2" cap display.
  const activeCountByType = (type: 'cleaning' | 'maintenance') =>
    outgoing.filter((r) => r.executorType === type && (r.status === 'pending' || r.status === 'approved')).length;

  if (!currentUser) return null;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="التعاقد قبل الإسناد"
        badgeIcon={Handshake}
        title="شراكات التنفيذ"
        description="تعاقد مع شركات النظافة والصيانة قبل إسناد المهام إليها — بحد أقصى شركتين لكل نوع"
      />

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      ) : (
        <>
          {/* Admin — read-only "who partnered with whom" across the whole
              platform; admin is never a party to a partnership, so no
              approve/reject/withdraw actions are offered here. */}
          {isAdmin && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
                <Handshake size={16} className="text-[#C49A6C]" /> كل الشراكات
                {allPartnerships.length > 0 && (
                  <span className={`px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 ${badgeMicroCls}`}>{allPartnerships.length}</span>
                )}
              </h2>
              {allPartnerships.length === 0 ? (
                <p className={`${emptyStateCls} py-4 text-center bg-white rounded-2xl border border-gray-100`}>لا توجد أي شراكات على المنصة بعد</p>
              ) : (
                <div className="space-y-2">
                  {allPartnerships.map((r) => (
                    <PartnershipCard key={r.id} request={r} busy={false} />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Directory — operators browse partner companies and send requests */}
          {isOperator && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
                <UserPlus2 size={16} className="text-[#C49A6C]" /> الشركات المتاحة
              </h2>
              <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                <input
                  value={cityFilter}
                  onChange={(e) => setCityFilter(e.target.value)}
                  placeholder="فلترة حسب المدينة، مثل: الرياض"
                  className="lux-input flex-1"
                />
                <input
                  value={neighborhoodFilter}
                  onChange={(e) => setNeighborhoodFilter(e.target.value)}
                  placeholder="فلترة حسب الحي (اختياري)"
                  className="lux-input flex-1"
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {(['cleaning', 'maintenance'] as const).map((type) => {
                  const typeMeta = EXECUTOR_TYPE_META[type];
                  const count = activeCountByType(type);
                  const capped = count >= PARTNERSHIP_CAP;
                  return (
                    <div key={type} className="bg-white rounded-2xl border border-gray-100 p-4">
                      <div className="flex items-center justify-between mb-2 gap-2">
                        <h3 className={`flex items-center gap-1.5 ${cardTitleCls} text-gray-700`}>
                          <typeMeta.icon size={15} className="text-[#C49A6C]" /> شركات {typeMeta.labelAr}
                        </h3>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setCreateFor(type)}
                            disabled={capped}
                            className={`flex items-center gap-1 px-2.5 py-1.5 border border-[#C49A6C] text-[#C49A6C] rounded-lg hover:bg-[#C49A6C]/10 disabled:opacity-40 whitespace-nowrap ${buttonCls}`}
                            title={capped ? `تم الوصول للحد الأقصى (${PARTNERSHIP_CAP})` : 'إنشاء شركة جديدة بشراكة فعّالة فوراً'}
                          >
                            <Plus size={13} /> إضافة شركة {typeMeta.labelAr}
                          </button>
                          <span className={`px-2 py-0.5 rounded-full ${capped ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'} ${badgeCls}`}>
                            {count}/{PARTNERSHIP_CAP}
                          </span>
                        </div>
                      </div>
                      {directory[type].length === 0 ? (
                        <p className={`${emptyStateCls} py-3 text-center`}>
                          {cityFilter.trim() ? (
                            <>لا توجد شركات {typeMeta.labelAr} تخدم هذه المنطقة</>
                          ) : (
                            <>لا توجد شركات {typeMeta.labelAr} نشطة حالياً</>
                          )}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {directory[type].map((c) => (
                            <div key={c.id} className="flex items-center justify-between gap-2 py-2 border-b border-gray-50 last:border-0">
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#2B2B2B] truncate">{c.name}</p>
                                <p className={`${metaCls} truncate`}>{c.contactName}</p>
                                {c.serviceAreas.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {c.serviceAreas.map((a) => (
                                      <span
                                        key={a.city}
                                        title={a.neighborhoods.length ? a.neighborhoods.join('، ') : undefined}
                                        className={`px-1.5 py-0.5 rounded-full bg-[#C49A6C]/10 text-[#8A6335] ${badgeMicroCls}`}
                                      >
                                        {a.city}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                              {c.partnershipStatus === 'approved' ? (
                                <span className={`px-2 py-1 rounded-full bg-emerald-100 text-emerald-700 whitespace-nowrap ${badgeCls}`}>شريك حالي ✓</span>
                              ) : c.partnershipStatus === 'pending' ? (
                                <span className={`px-2 py-1 rounded-full bg-amber-100 text-amber-700 whitespace-nowrap ${badgeCls}`}>بانتظار الرد</span>
                              ) : (
                                <button
                                  onClick={() => void sendRequest(c)}
                                  disabled={busyId === c.id || capped}
                                  className={`flex items-center gap-1 px-2.5 py-1.5 bg-[#C49A6C] text-white rounded-lg hover:bg-[#B08A5C] disabled:opacity-40 whitespace-nowrap ${buttonCls}`}
                                  title={capped ? `تم الوصول للحد الأقصى (${PARTNERSHIP_CAP})` : undefined}
                                >
                                  {busyId === c.id ? <Loader2 className="animate-spin" size={13} /> : <Send size={13} />} طلب شراكة
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Incoming — pending my response (executor supervisors) */}
          {isSupervisor && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
                <Inbox size={16} className="text-[#C49A6C]" /> الطلبات الواردة
                {pendingIncoming.length > 0 && (
                  <span className={`px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 ${badgeMicroCls}`}>{pendingIncoming.length}</span>
                )}
              </h2>
              {pendingIncoming.length === 0 ? (
                <p className={`${emptyStateCls} py-4 text-center bg-white rounded-2xl border border-gray-100`}>لا توجد طلبات بانتظار ردك</p>
              ) : (
                <div className="space-y-2">
                  {pendingIncoming.map((r) => (
                    <PartnershipCard key={r.id} request={r} busy={busyId === r.id}>
                      <button
                        onClick={() => act(r, 'approve', {
                          title: 'قبول طلب الشراكة؟',
                          subject: r.operatorCompanyName ?? '',
                          message: 'ستتمكن الشركة من إسناد المهام إليك فور القبول.',
                          confirmLabel: 'قبول الطلب',
                        })}
                        disabled={busyId === r.id}
                        className={`flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 ${buttonCls}`}
                      >
                        <CheckCircle2 size={16} /> قبول
                      </button>
                      <button
                        onClick={() => act(r, 'reject', {
                          title: 'رفض طلب الشراكة؟',
                          subject: r.operatorCompanyName ?? '',
                          message: 'يمكن للشركة إرسال طلب جديد لاحقاً.',
                          confirmLabel: 'رفض الطلب',
                          tone: 'destructive',
                        })}
                        disabled={busyId === r.id}
                        className={`flex items-center gap-1.5 px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-50 ${buttonCls}`}
                      >
                        <XCircle size={16} /> رفض
                      </button>
                    </PartnershipCard>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Outgoing — sent by me, still pending (operators) */}
          {isOperator && pendingOutgoing.length > 0 && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
                <Send size={16} className="text-[#C49A6C]" /> الطلبات الصادرة
                <span className={`px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 ${badgeMicroCls}`}>{pendingOutgoing.length}</span>
              </h2>
              <div className="space-y-2">
                {pendingOutgoing.map((r) => (
                  <PartnershipCard key={r.id} request={r} busy={busyId === r.id}>
                    <button
                      onClick={() => act(r, 'withdraw', {
                        title: 'سحب طلب الشراكة؟',
                        subject: r.executorCompanyName ?? '',
                        message: 'يمكنك إرسال الطلب مرة أخرى في أي وقت.',
                        confirmLabel: 'سحب الطلب',
                        tone: 'destructive',
                      })}
                      disabled={busyId === r.id}
                      className={`flex items-center gap-1.5 px-3 py-2 text-gray-600 hover:bg-gray-50 rounded-lg disabled:opacity-50 border border-gray-200 ${buttonCls}`}
                    >
                      <Undo2 size={16} /> سحب الطلب
                    </button>
                  </PartnershipCard>
                ))}
              </div>
            </section>
          )}

          {/* Active partnerships — approved, can be ended */}
          {(approvedIncoming.length > 0 || approvedOutgoingOnly.length > 0) && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>
                <Handshake size={16} className="text-emerald-600" /> شراكات نشطة
              </h2>
              <div className="space-y-2">
                {[...approvedIncoming, ...approvedOutgoingOnly].map((r) => (
                  <PartnershipCard key={r.id} request={r} busy={busyId === r.id}>
                    <button
                      onClick={() =>
                        act(r, 'end', {
                          title: 'إنهاء الشراكة؟',
                          subject: (isOperator ? r.executorCompanyName : r.operatorCompanyName) ?? '',
                          message: 'سيتوقف إسناد المهام بينكما حتى تبدأ شراكة جديدة.',
                          confirmLabel: 'إنهاء الشراكة',
                          tone: 'destructive',
                        })
                      }
                      disabled={busyId === r.id}
                      className={`flex items-center gap-1.5 px-3 py-2 text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-50 border border-red-100 ${buttonCls}`}
                    >
                      <Unlink size={16} /> إنهاء الشراكة
                    </button>
                  </PartnershipCard>
                ))}
              </div>
            </section>
          )}

          {/* History — rejected/withdrawn/ended */}
          {history.length > 0 && (
            <section>
              <h2 className={`flex items-center gap-2 ${cardTitleCls} text-gray-700 mb-2`}>السجل</h2>
              <div className="space-y-2">
                {history.map((r) => (
                  <PartnershipCard key={r.id} request={r} busy={false}>
                    <span />
                  </PartnershipCard>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {createFor && (
        <ExecutorCompanyModal
          type={createFor}
          onClose={() => setCreateFor(null)}
          onSaved={() => {
            setCreateFor(null);
            toast.success('تم إنشاء الشركة وتفعيل الشراكة تلقائياً');
            void load();
          }}
        />
      )}
    </div>
  );
}

// Found a brand-new executor company (شركة نظافة / شركة صيانة): the company,
// its supervisor account, and an ALREADY-ACTIVE partnership are created in
// one server-side transaction (POST /api/companies/executor) — no handshake,
// because the operator itself is provisioning the partner.
function ExecutorCompanyModal({
  type,
  onClose,
  onSaved,
}: {
  type: 'cleaning' | 'maintenance';
  onClose: () => void;
  onSaved: () => void;
}) {
  const typeMeta = EXECUTOR_TYPE_META[type];
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fieldCls =
    'w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-sm text-[#2B2B2B] focus:outline-none focus:ring-2 focus:ring-[#E5D5C0]';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !contactName.trim() || !contactEmail.trim() || !contactPhone.trim()) {
      setError('أكمل الحقول المطلوبة');
      return;
    }
    setSaving(true);
    try {
      await api.createExecutorCompany({
        type,
        name: name.trim(),
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
      });
      onSaved();
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.includes('partnership_cap_reached')) {
        setError(`بلغت الحد الأقصى لعدد شركات هذا النوع (${PARTNERSHIP_CAP}).`);
      } else if (msg.includes('email_already_registered')) {
        setError('هذا البريد مسجّل مسبقاً لشركة أو مستخدم آخر.');
      } else if (msg.includes('invalid_email')) {
        setError('البريد الإلكتروني غير صالح.');
      } else {
        setError('تعذّر إنشاء الشركة. حاول مرة أخرى.');
      }
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-md lg:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-gray-100 p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <typeMeta.icon size={16} className="text-[#C49A6C]" />
            <h2 className={`${cardTitleCls} text-[#2B2B2B]`}>إضافة شركة {typeMeta.labelAr}</h2>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-50 rounded-lg">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="p-4 space-y-3">
          <p className={metaCls}>
            يُنشأ حساب الشركة ومشرفها فوراً مع شراكة فعّالة تلقائياً — دون انتظار موافقة.
          </p>
          <label className="block">
            <span className={`${metaCls} block mb-1`}>اسم الشركة</span>
            <input className={fieldCls} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="block">
            <span className={`${metaCls} block mb-1`}>اسم المشرف المسؤول</span>
            <input className={fieldCls} value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </label>
          <label className="block">
            <span className={`${metaCls} block mb-1`}>البريد الإلكتروني للمشرف</span>
            <input
              className={fieldCls}
              type="email"
              dir="ltr"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="name@company.com"
            />
          </label>
          <div>
            {/* Not a <label> wrapper: PhoneInput's first child is the country
                picker button, so an implicit-control label would target that
                instead of the number field. htmlFor names it explicitly. */}
            <label htmlFor="executor-phone" className={`${metaCls} block mb-1`}>رقم الجوال</label>
            <PhoneInput id="executor-phone" className={fieldCls} value={contactPhone} onChange={setContactPhone} />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className={`px-4 py-2 text-gray-500 hover:bg-gray-50 rounded-xl ${buttonCls}`}
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`flex items-center gap-2 px-5 py-2 bg-[#C49A6C] text-white rounded-xl hover:bg-[#B08A5C] disabled:opacity-60 ${buttonCls}`}
            >
              {saving && <Loader2 size={15} className="animate-spin" />}
              إنشاء الشركة والشراكة
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function CompanyPartnershipsPage() {
  return (
    <RouteGuard>
      <CompanyPartnershipsContent />
    </RouteGuard>
  );
}
