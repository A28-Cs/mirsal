'use client';

// Technical Support (الدعم الفني).
//
// DB-backed ticketing screen. Tickets are stored in PostgreSQL via /api/support
// and are PER-USER: a normal user only sees and acts on their own tickets, while
// an admin acts as the support team and sees every user's tickets. Data is
// loaded on mount and every mutation (create/reply/resolve) is persisted to the
// API, with the returned ticket merged back into local state.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import type { SupportTicket } from '@/types';
import {
  LifeBuoy,
  Search,
  Plus,
  X,
  Send,
  CheckCircle2,
  Clock,
  MessageSquare,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import {
  cardTitleCls,
  modalTitleCls,
  metaCls,
  metricValueCls,
  metricLabelCls,
  badgeCls,
  buttonCls,
  labelCls,
  emptyStateCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

type TicketStatus = 'open' | 'pending' | 'resolved';
type TicketPriority = 'high' | 'medium' | 'low';
type TicketCategory = 'technical' | 'billing' | 'account' | 'other';

// The screen renders the domain `SupportTicket` shape returned by the API.
type Ticket = SupportTicket;

const STATUS_META: Record<TicketStatus, { labelAr: string; color: string; icon: React.ElementType }> = {
  open: { labelAr: 'مفتوحة', color: 'bg-blue-100 text-blue-700', icon: AlertCircle },
  pending: { labelAr: 'قيد المعالجة', color: 'bg-amber-100 text-amber-700', icon: Clock },
  resolved: { labelAr: 'تم الحل', color: 'bg-emerald-100 text-emerald-700', icon: CheckCircle2 },
};

const PRIORITY_META: Record<TicketPriority, { labelAr: string; color: string }> = {
  high: { labelAr: 'عالية', color: 'text-red-600' },
  medium: { labelAr: 'متوسطة', color: 'text-amber-600' },
  low: { labelAr: 'منخفضة', color: 'text-gray-500' },
};

const CATEGORY_META: Record<TicketCategory, string> = {
  technical: 'مشكلة تقنية',
  billing: 'الفوترة والاشتراك',
  account: 'الحساب',
  other: 'أخرى',
};

function SupportPageContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  const fmt = useFormat();

  // Admins act as the support team: they see EVERY user's tickets and their
  // replies are recorded as staff. Everyone else sees only their own tickets.
  // (The server enforces this; the flag here only adjusts UI affordances.)
  const isSupportStaff = currentUser?.role === 'admin';

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [showNew, setShowNew] = useState(false);

  // Load the (already-scoped) tickets from the API on mount. The fetch runs
  // inside the effect (no synchronous setState in the effect body) and a
  // cancellation guard prevents updating state after unmount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.getSupportTickets();
        if (!cancelled) setTickets(rows);
      } catch {
        if (!cancelled) setError('تعذّر تحميل التذاكر. حاول مرة أخرى.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Merge an updated ticket returned by the API back into the list + selection.
  const upsert = useCallback((t: Ticket) => {
    setTickets((prev) => {
      const exists = prev.some((x) => x.id === t.id);
      return exists ? prev.map((x) => (x.id === t.id ? t : x)) : [t, ...prev];
    });
    setSelected((s) => (s && s.id === t.id ? t : s));
  }, []);

  const counts = useMemo(() => {
    const by = (s: TicketStatus) => tickets.filter((t) => t.status === s).length;
    return { total: tickets.length, open: by('open'), pending: by('pending'), resolved: by('resolved') };
  }, [tickets]);

  const filtered = tickets.filter((t) => {
    const q = query.trim().toLowerCase();
    const matchesQuery =
      t.subject.toLowerCase().includes(q) ||
      t.number.toLowerCase().includes(q) ||
      // staff can also search by requester name
      (isSupportStaff && t.requesterName.toLowerCase().includes(q));
    const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 8);

  async function createTicket(subject: string, category: TicketCategory, priority: TicketPriority, message: string) {
    try {
      const created = await api.createSupportTicket({ subject, message, category, priority });
      upsert(created);
      setShowNew(false);
    } catch {
      setError('تعذّر إنشاء التذكرة. حاول مرة أخرى.');
    }
  }

  async function addReply(ticketId: string, text: string) {
    try {
      const updated = await api.replySupportTicket(ticketId, text);
      upsert(updated);
    } catch {
      setError('تعذّر إرسال الرد. حاول مرة أخرى.');
    }
  }

  async function closeTicket(ticketId: string) {
    try {
      const updated = await api.resolveSupportTicket(ticketId);
      upsert(updated);
    } catch {
      setError('تعذّر إغلاق التذكرة. حاول مرة أخرى.');
    }
  }

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="مركز المساعدة"
          badgeIcon={LifeBuoy}
          title="الدعم الفني"
          description={isSupportStaff ? 'كل تذاكر الدعم من جميع المستخدمين' : 'تذاكر الدعم الخاصة بك'}
          actions={
            <button onClick={() => setShowNew(true)} className="lux-btn">
              <Plus size={16} /> تذكرة جديدة
            </button>
          }
        />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Summary icon={LifeBuoy} label="إجمالي التذاكر" value={counts.total} />
        <Summary icon={AlertCircle} label="مفتوحة" value={counts.open} color="#2563EB" />
        <Summary icon={Clock} label="قيد المعالجة" value={counts.pending} color="#B9802F" />
        <Summary icon={CheckCircle2} label="تم حلها" value={counts.resolved} color="#3BA776" />
      </div>

      {/* Search + filter */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث برقم التذكرة أو الموضوع…"
            className="w-full ps-10 pe-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 focus:border-[#C49A6C] bg-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="text-sm border border-gray-200 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
        >
          <option value="all">كل الحالات</option>
          {(Object.keys(STATUS_META) as TicketStatus[]).map((s) => (
            <option key={s} value={s}>{STATUS_META[s].labelAr}</option>
          ))}
        </select>
      </div>

      {/* Error banner */}
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle size={16} /> {error}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <Loader2 className="mx-auto mb-3 animate-spin" size={32} style={{ color: GOLD }} />
          <p className={emptyStateCls}>جارٍ تحميل التذاكر…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-12 text-center">
          <LifeBuoy className="mx-auto text-gray-300 mb-3" size={40} />
          <p className={emptyStateCls}>
            {isSupportStaff ? 'لا توجد تذاكر مطابقة' : 'ليس لديك تذاكر دعم بعد'}
          </p>
        </div>
      ) : (
        <>
        <div className="space-y-2">
          {pageItems.map((t) => {
            const meta = STATUS_META[t.status];
            const Icon = meta.icon;
            return (
              <button
                key={t.id}
                onClick={() => setSelected(t)}
                className="w-full text-start bg-white rounded-2xl border border-gray-100 p-4 hover:border-[#C49A6C] hover:shadow-sm transition-all"
              >
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: '#F7F4EF' }}>
                    <LifeBuoy size={18} style={{ color: GOLD }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className={`${cardTitleCls} text-gray-900 truncate`}>{t.subject}</p>
                      <span className={metaCls} dir="ltr">{t.number}</span>
                    </div>
                    <p className={`${metaCls} mt-0.5`}>
                      {isSupportStaff && (
                        <>
                          <span className="text-gray-700 font-medium">{t.requesterName}</span>
                          {' · '}
                        </>
                      )}
                      {CATEGORY_META[t.category]} ·{' '}
                      <span className={PRIORITY_META[t.priority].color}>أولوية {PRIORITY_META[t.priority].labelAr}</span>
                      {' '}· <MessageSquare size={11} className="inline" /> {fmt.number(t.replies.length)}
                    </p>
                  </div>
                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full shrink-0 ${meta.color} ${badgeCls}`}>
                    <Icon size={11} /> {meta.labelAr}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
        <Pagination page={page} totalPages={totalPages} onChange={setPage} total={total} rangeStart={rangeStart} rangeEnd={rangeEnd} />
        </>
      )}

      {selected && (
        <TicketDetail
          ticket={selected}
          onClose={() => setSelected(null)}
          onReply={(text) => addReply(selected.id, text)}
          onResolve={() => closeTicket(selected.id)}
        />
      )}
      {showNew && <NewTicket onClose={() => setShowNew(false)} onCreate={createTicket} />}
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

function TicketDetail({
  ticket,
  onClose,
  onReply,
  onResolve,
}: {
  ticket: Ticket;
  onClose: () => void;
  onReply: (text: string) => void;
  onResolve: () => void;
}) {
  const [text, setText] = useState('');
  const meta = STATUS_META[ticket.status];
  const fmt = useFormat();
  const time = (iso: string) => fmt.dateTime(iso);

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-lg lg:rounded-2xl rounded-t-2xl max-h-[88vh] flex flex-col animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-gray-100 p-4 flex items-center justify-between">
          <div className="min-w-0">
            <h2 className={`${modalTitleCls} text-gray-900 truncate`}>{ticket.subject}</h2>
            <p className={metaCls} dir="ltr">{ticket.number}</p>
          </div>
          <span className={`px-2 py-1 rounded-full shrink-0 ${meta.color} ${badgeCls}`}>{meta.labelAr}</span>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg ms-1">
            <X size={18} />
          </button>
        </div>

        {/* thread */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {ticket.replies.map((r) => (
            <div key={r.id} className={`flex ${r.isStaff ? 'justify-start' : 'justify-end'}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                  r.isStaff ? 'bg-gray-100 text-gray-800' : 'text-white'
                }`}
                style={!r.isStaff ? { backgroundColor: GOLD } : undefined}
              >
                <p className="text-xs opacity-70 mb-0.5">{r.authorName} · {time(r.at)}</p>
                {r.text}
              </div>
            </div>
          ))}
        </div>

        {/* actions */}
        <div className="border-t border-gray-100 p-3">
          {ticket.status !== 'resolved' ? (
            <>
              <div className="flex items-center gap-2">
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && text.trim()) {
                      onReply(text.trim());
                      setText('');
                    }
                  }}
                  placeholder="اكتب ردك…"
                  className="flex-1 px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40"
                />
                <button
                  onClick={() => {
                    if (text.trim()) {
                      onReply(text.trim());
                      setText('');
                    }
                  }}
                  className="p-2.5 rounded-xl text-white"
                  style={{ backgroundColor: GOLD }}
                >
                  <Send size={16} />
                </button>
              </div>
              <button
                onClick={onResolve}
                className={`w-full mt-2 flex items-center justify-center gap-2 py-2 rounded-xl border border-emerald-200 text-emerald-700 hover:bg-emerald-50 ${buttonCls}`}
              >
                <CheckCircle2 size={15} /> وضع علامة كمحلولة
              </button>
            </>
          ) : (
            <p className="text-center text-sm text-emerald-600 py-2 flex items-center justify-center gap-1">
              <CheckCircle2 size={15} /> تم حل هذه التذكرة
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function NewTicket({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (subject: string, category: TicketCategory, priority: TicketPriority, message: string) => void;
}) {
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('technical');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [message, setMessage] = useState('');
  const valid = subject.trim() && message.trim();

  return (
    <CreateModalShell
      icon={<LifeBuoy size={19} />}
      title="تذكرة دعم جديدة"
      subtitle="اشرح مشكلتك وسيتواصل معك فريق الدعم"
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); if (valid) onCreate(subject.trim(), category, priority, message.trim()); }}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction disabled={!valid}>
          <Send size={17} />
          <span>إرسال التذكرة</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className={`rounded-full bg-[#F3E9DC] px-2.5 py-0.5 text-[#A87F50] ${badgeCls}`}>{CATEGORY_META[category]}</span>
            <span className={`text-[#9A9A9A] ${badgeCls}`}>تذكرة جديدة</span>
          </div>
          <div className="mt-3 truncate text-base font-bold text-[#2B2B2B]">
            {subject.trim() || 'موضوع التذكرة سيظهر هنا'}
          </div>
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><AlertCircle size={14} className="text-[#C49A6C]" /> الأولوية</span>
              <span className="font-medium text-[#2B2B2B]">{PRIORITY_META[priority].labelAr}</span>
            </div>
            <div className="flex items-start justify-between gap-2">
              <span className="flex items-center gap-1.5 shrink-0 text-[#6E6E6E]"><MessageSquare size={14} className="text-[#C49A6C]" /> التفاصيل</span>
              <span className="text-end font-medium text-[#2B2B2B] line-clamp-2">{message.trim() || '—'}</span>
            </div>
          </div>
        </PreviewCard>
      }
    >
          <FormSection n={1} title="تفاصيل التذكرة">
          <Field label="الموضوع">
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="عنوان مختصر للمشكلة"
              className="lux-input w-full"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="التصنيف">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
                className="lux-input w-full"
              >
                {(Object.keys(CATEGORY_META) as TicketCategory[]).map((c) => (
                  <option key={c} value={c}>{CATEGORY_META[c]}</option>
                ))}
              </select>
            </Field>
            <Field label="الأولوية">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority)}
                className="lux-input w-full"
              >
                {(Object.keys(PRIORITY_META) as TicketPriority[]).map((p) => (
                  <option key={p} value={p}>{PRIORITY_META[p].labelAr}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="التفاصيل">
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              placeholder="اشرح المشكلة بالتفصيل…"
              className="lux-input w-full resize-none"
            />
          </Field>
          </FormSection>
    </CreateModalShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className={`block ${labelCls} text-gray-700 mb-1.5`}>{label}</label>
      {children}
    </div>
  );
}

export default function SupportPage() {
  return (
    <RouteGuard>
      <SupportPageContent />
    </RouteGuard>
  );
}
