'use client';

// VIORA — Admin "طلبات التواصل" (Contact Requests) panel
//
// Leads submitted via the public /request-contact page (reached from the
// "ابدأ الآن" button on /how-it-works). Card list -> click for full detail ->
// "تم التواصل" archives the request (contactedAt set), never deleted, so
// admins can look back at who was already contacted.

import { useEffect, useMemo, useState } from 'react';
import {
  Mail,
  Phone,
  Building2,
  User,
  X,
  CheckCircle2,
  Clock3,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import type { ContactRequest } from '@/types';
import {
  cardTitleCls,
  modalTitleCls,
  metaCls,
  metricValueCls,
  metricLabelCls,
  badgeCls,
  navCls,
  buttonCls,
  emptyStateCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

function ContactRequestsContent() {
  const fmt = useFormat();
  const [rows, setRows] = useState<ContactRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'new' | 'contacted'>('all');
  const [selected, setSelected] = useState<ContactRequest | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getContactRequests();
        if (!cancelled) setRows(data);
      } catch {
        if (!cancelled) setError('تعذّر تحميل الطلبات. حاول مرة أخرى.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const counts = useMemo(() => {
    const contacted = rows.filter((r) => !!r.contactedAt).length;
    return { total: rows.length, contacted, new: rows.length - contacted };
  }, [rows]);

  const filtered = rows.filter((r) => {
    if (filter === 'new') return !r.contactedAt;
    if (filter === 'contacted') return !!r.contactedAt;
    return true;
  });

  async function markContacted(id: string) {
    setBusy(true);
    try {
      const updated = await api.markContactRequestContacted(id);
      setRows((prev) => prev.map((r) => (r.id === id ? updated : r)));
      setSelected(updated);
    } catch {
      setError('تعذّر تنفيذ الإجراء. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="التواصل مع العملاء المحتملين"
          badgeIcon={Mail}
          title="طلبات التواصل"
          description="طلبات تواصل من زوّار الموقع عبر صفحة كيف يعمل النظام"
        />
      </div>

      <div className="grid grid-cols-3 gap-3 mb-6">
        <Summary icon={Mail} label="إجمالي الطلبات" value={counts.total} />
        <Summary icon={AlertCircle} label="جديدة" value={counts.new} color="#2563EB" />
        <Summary icon={CheckCircle2} label="تم التواصل" value={counts.contacted} color="#3BA776" />
      </div>

      <div className="flex flex-wrap gap-2 mb-5">
        {([
          { id: 'all', labelAr: 'الكل' },
          { id: 'new', labelAr: 'جديدة' },
          { id: 'contacted', labelAr: 'تم التواصل' },
        ] as const).map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-3 py-1.5 rounded-lg ${navCls} ${filter === f.id ? 'bg-[var(--viora-primary)] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
          >
            {f.labelAr}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <Loader2 className="mx-auto mb-3 animate-spin" size={32} style={{ color: GOLD }} />
          <p className={emptyStateCls}>جارٍ تحميل الطلبات…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <Mail className="mx-auto text-gray-300 mb-3" size={40} />
          <p className={emptyStateCls}>لا توجد طلبات مطابقة</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => (
            <button
              key={r.id}
              onClick={() => setSelected(r)}
              className="w-full text-start bg-white rounded-2xl border border-gray-100 p-4 hover:border-[#C49A6C] hover:shadow-sm transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: '#F7F4EF' }}>
                  <Building2 size={18} style={{ color: GOLD }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`${cardTitleCls} text-gray-900 truncate`}>{r.companyName}</p>
                  <p className={`${metaCls} mt-0.5`}>
                    {firstName(r.fullName)} · {fmt.dateTime(r.createdAt)}
                  </p>
                </div>
                {r.contactedAt ? (
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full shrink-0 bg-emerald-100 text-emerald-700 ${badgeCls}`}>
                    <CheckCircle2 size={11} /> تم التواصل
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full shrink-0 bg-blue-100 text-blue-700 ${badgeCls}`}>
                    <Clock3 size={11} /> جديدة
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <DetailModal
          request={selected}
          busy={busy}
          onClose={() => setSelected(null)}
          onMarkContacted={() => markContacted(selected.id)}
        />
      )}
    </div>
  );
}

function Summary({
  icon: Icon,
  label,
  value,
  color = GOLD,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  color?: string;
}) {
  const fmt = useFormat();
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="flex items-center justify-between mb-2">
        <p className={metricLabelCls}>{label}</p>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${color}1a` }}>
          <Icon size={16} style={{ color }} />
        </div>
      </div>
      <p className={`${metricValueCls} text-gray-900`}>{fmt.number(value)}</p>
    </div>
  );
}

function DetailModal({
  request,
  busy,
  onClose,
  onMarkContacted,
}: {
  request: ContactRequest;
  busy: boolean;
  onClose: () => void;
  onMarkContacted: () => void;
}) {
  const fmt = useFormat();
  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-md lg:rounded-2xl rounded-t-2xl max-h-[88vh] flex flex-col animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-gray-100 p-4 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className={`${modalTitleCls} text-gray-900 truncate`}>{request.companyName}</h2>
            <p className={metaCls}>{fmt.dateTime(request.createdAt)}</p>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg ms-1">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <DetailRow icon={User} label="الاسم الكامل" value={request.fullName} />
          <DetailRow icon={Building2} label="اسم الشركة" value={request.companyName} />
          <DetailRow icon={Phone} label="رقم الهاتف" value={request.phone} dir="ltr" />
          <DetailRow icon={Mail} label="البريد الإلكتروني" value={request.email} dir="ltr" href={`mailto:${request.email}`} />
        </div>

        <div className="border-t border-gray-100 p-3">
          {request.contactedAt ? (
            <p className="text-center text-sm text-emerald-600 py-2 flex items-center justify-center gap-1">
              <CheckCircle2 size={15} /> تم التواصل بتاريخ {fmt.dateTime(request.contactedAt)}
            </p>
          ) : (
            <button
              onClick={onMarkContacted}
              disabled={busy}
              className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-white disabled:opacity-60 ${buttonCls}`}
              style={{ backgroundColor: GOLD }}
            >
              {busy ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
              تم التواصل
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
  dir,
  href,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  dir?: 'ltr' | 'rtl';
  href?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: '#F7F4EF' }}>
        <Icon size={15} style={{ color: GOLD }} />
      </div>
      <div className="min-w-0">
        <p className={metaCls}>{label}</p>
        {href ? (
          <a href={href} dir={dir} className="text-sm font-medium text-gray-900 hover:underline break-all">
            {value}
          </a>
        ) : (
          <p dir={dir} className="text-sm font-medium text-gray-900 break-all">{value}</p>
        )}
      </div>
    </div>
  );
}

export default function ContactRequestsPage() {
  return (
    <RouteGuard>
      <ContactRequestsContent />
    </RouteGuard>
  );
}
