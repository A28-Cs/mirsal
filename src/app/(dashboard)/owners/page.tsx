'use client';

import { useMemo, useState } from 'react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { describeUserDeleteBlockers } from '@/lib/data/client';
import {
  Users,
  Building2,
  Home,
  TrendingUp,
  Search,
  Phone,
  Mail,
  X,
  Wallet,
  Plus,
  Pencil,
  Trash2,
  FileText,
  FileDown,
  Link2,
  Unlink,
  RefreshCw,
  Coins,
} from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import PageHero from '@/components/ui/PageHero';
import PhoneInput from '@/components/ui/PhoneInput';
import type { User, Property, Unit } from '@/types';
import { confirmDialog } from '@/components/ui/confirm';
import { confirmForceDeleteUser } from '@/components/ui/confirm-prompts';
import { toast } from '@/lib/ui/toast-events';
import {
  computeBookingPayouts,
  ownerBalances,
  buildOwnerStatement,
  type BookingPayout,
} from '@/lib/finance/owner-payout';
import {
  printOwnerStatement,
  downloadOwnerStatementCsv,
} from '@/lib/finance/statement-print';
import {
  cardTitleCls,
  sectionTitleCls,
  modalTitleCls,
  metaCls,
  metricValueCls,
  metricLabelCls,
  buttonCls,
  labelCls,
  emptyStateCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

/**
 * Owners & Investors (الملاك والمستثمرون).
 *
 * Derives each owner's portfolio entirely from existing store data:
 *   - the owner = a User whose role is 'owner'
 *   - their properties  = properties where property.ownerId === owner.id
 *   - their units       = units belonging to those properties
 *   - their revenue     = revenue transactions where transaction.ownerId === owner.id
 *
 * This mirrors the VIORA Field/Manager mobile "owners" screen so the web and
 * mobile present the same portfolio view.
 */
type OwnerPortfolio = {
  owner: User;
  propertyCount: number;
  unitCount: number;
  revenue: number;
  expenses: number;
  net: number;
  propertyIds: string[];
  /** Engine-computed owner payable still outstanding (unpaid net). */
  balanceDue: number;
  /** Portion already settled. */
  paidOut: number;
  /** Total commission the operator earned from this owner's bookings. */
  commission: number;
};

function OwnersPageContent() {
  const {
    users, properties, units, transactions, bookings, commissionRules, ownerAccounts,
    currentUser, addUser, updateUser, deleteUser, updateProperty, updateUnit,
    recomputeOwnerAccounts,
  } = useAppStore();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<OwnerPortfolio | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editOwner, setEditOwner] = useState<User | null>(null);
  const [recomputing, setRecomputing] = useState(false);

  const canManage = currentUser?.role === 'admin' || currentUser?.role === 'operator';

  // The automated commission/payout engine runs entirely from store data, so
  // the "balance due / owner payable" figures reflect bookings + rules live.
  const payouts = useMemo<BookingPayout[]>(
    () => computeBookingPayouts({ bookings, rules: commissionRules, transactions, accounts: ownerAccounts }),
    [bookings, commissionRules, transactions, ownerAccounts],
  );
  const balances = useMemo(() => ownerBalances(payouts), [payouts]);

  const portfolios = useMemo<OwnerPortfolio[]>(() => {
    const owners = users.filter((u) => u.role === 'owner');
    return owners
      .map((owner) => {
        const ownerProps = properties.filter((p) => p.ownerId === owner.id);
        const propIds = ownerProps.map((p) => p.id);
        const ownerUnits = units.filter((u) => propIds.includes(u.propertyId));
        const bal = balances.get(owner.id);
        const revenue = bal?.gross ?? 0;
        const commission = bal?.commission ?? 0;
        const expenses = bal?.expenses ?? 0;
        return {
          owner,
          propertyCount: ownerProps.length,
          unitCount: ownerUnits.length,
          revenue,
          expenses,
          net: bal?.netPayable ?? 0,
          propertyIds: propIds,
          balanceDue: bal?.balanceDue ?? 0,
          paidOut: bal?.paidOut ?? 0,
          commission,
        };
      })
      .sort((a, b) => b.balanceDue - a.balanceDue || b.revenue - a.revenue);
  }, [users, properties, units, balances]);

  const filtered = portfolios.filter((p) =>
    p.owner.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 8);

  const totalRevenue = portfolios.reduce((s, p) => s + p.revenue, 0);
  const totalProps = portfolios.reduce((s, p) => s + p.propertyCount, 0);
  const totalDue = portfolios.reduce((s, p) => s + p.balanceDue, 0);

  const fmt = useFormat();
  const sar = (n: number) => `${fmt.money(n)}`;

  const handleRecompute = async () => {
    setRecomputing(true);
    try {
      await recomputeOwnerAccounts();
    } finally {
      setRecomputing(false);
    }
  };

  const handleDeleteOwner = async (owner: User) => {
    if (owner.id === currentUser?.id) { toast.error('لا يمكنك حذف حسابك الحالي.'); return; }
    const ok = await confirmDialog({
      title: 'حذف المالك؟',
      subject: owner.name,
      message: 'سيفقد المالك صلاحية الدخول إلى النظام نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف المالك',
      tone: 'destructive',
    });
    if (!ok) return;

    deleteUser(owner.id).catch(async (err) => {
      const blockers = describeUserDeleteBlockers(err);
      if (!blockers) return; // some other failure — already reported by the store
      const reasons = blockers.map((b) => `${b.label} (${fmt.number(b.count)})`);
      if (await confirmForceDeleteUser(owner.name, reasons)) {
        deleteUser(owner.id, { force: true }).catch(() => undefined); // already reported by the store
      }
    });
  };

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="محافظ الملاك"
          badgeIcon={Users}
          title="الملاك والمستثمرون"
          description="محفظة كل مالك: العقارات والوحدات وصافي الإيرادات"
          actions={
            canManage ? (
              <>
                <button
                  onClick={handleRecompute}
                  disabled={recomputing}
                  className="lux-btn-outline disabled:opacity-60"
                  title="إعادة احتساب دفتر مستحقات الملاك من الحجوزات وقواعد العمولة"
                >
                  <RefreshCw size={15} className={recomputing ? 'animate-spin' : ''} />
                  {recomputing ? 'جارٍ الاحتساب…' : 'إعادة احتساب المستحقات'}
                </button>
                <button onClick={() => setShowAdd(true)} className="lux-btn">
                  <Plus size={16} /> إضافة مالك
                </button>
              </>
            ) : undefined
          }
        />
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <SummaryCard icon={Users} label="عدد الملاك" value={fmt.number(portfolios.length)} />
        <SummaryCard icon={Building2} label="إجمالي العقارات" value={fmt.number(totalProps)} />
        <SummaryCard icon={TrendingUp} label="إجمالي الإيرادات" value={sar(totalRevenue)} />
        <SummaryCard icon={Coins} label="إجمالي المستحق للملاك" value={sar(totalDue)} accent />
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-[#C49A6C]" size={18} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث عن مالك…"
          className="lux-input w-full ps-10 pe-4"
        />
      </div>

      {/* Owner cards */}
      {filtered.length === 0 ? (
        <div className="lux-card !rounded-2xl p-12 text-center">
          <Users className="mx-auto text-[#DBB38A] mb-3" size={40} />
          <p className={emptyStateCls}>لا يوجد ملاك مطابقون</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {pageItems.map((p) => (
              <div
                key={p.owner.id}
                className="lux-card lux-card-hover !rounded-2xl relative p-4"
              >
                {canManage && (
                  <div className="absolute top-3 end-3 z-10 flex items-center gap-1">
                    <button
                      onClick={() => setEditOwner(p.owner)}
                      className="p-1.5 rounded-lg text-[#6E6E6E] hover:text-[#C49A6C] hover:bg-[#F7F4EF]"
                      title="تعديل المالك"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      onClick={() => handleDeleteOwner(p.owner)}
                      className="p-1.5 rounded-lg text-[#6E6E6E] hover:text-red-500 hover:bg-red-50"
                      title="حذف المالك"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
                <button
                  onClick={() => setSelected(p)}
                  className="w-full text-start"
                >
                  <div className="flex items-center gap-3">
                    <div className="lux-avatar w-12 h-12 text-lg shrink-0">
                      {p.owner.name.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`${cardTitleCls} text-[#2B2B2B] truncate`}>{p.owner.name}</p>
                      <p className={`${metaCls} truncate`} dir="ltr">
                        {p.owner.email}
                      </p>
                    </div>
                    <div className="text-end shrink-0 pe-16">
                      <p className="text-sm font-bold" style={{ color: GOLD }}>
                        {sar(p.revenue)}
                      </p>
                      <p className={metaCls}>الإيرادات</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-[#F0EBE3]">
                    <MiniStat label="عقارات" value={p.propertyCount} />
                    <MiniStat label="وحدات" value={p.unitCount} />
                    <MiniStat label="عمولة" value={p.commission} money />
                    <MiniStat label="مستحق" value={p.balanceDue} money />
                  </div>
                </button>
              </div>
            ))}
          </div>
          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={setPage}
            total={total}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
          />
        </>
      )}

      {/* Detail sheet */}
      {selected && (
        <OwnerDetail
          portfolio={selected}
          ownerProperties={properties.filter((pr) => selected.propertyIds.includes(pr.id))}
          allProperties={properties}
          units={units}
          canManage={canManage}
          onLinkProperty={(propertyId) => updateProperty(propertyId, { ownerId: selected.owner.id })}
          onUnlinkProperty={(propertyId) => updateProperty(propertyId, { ownerId: '' })}
          onMoveUnit={(unitId, propertyId) => updateUnit(unitId, { propertyId })}
          onStatementPdf={() =>
            printOwnerStatement(
              buildOwnerStatement({
                owner: selected.owner, bookings, rules: commissionRules, transactions,
                properties, units, accounts: ownerAccounts,
              }),
              fmt.ctx,
            )
          }
          onStatementCsv={() =>
            downloadOwnerStatementCsv(
              buildOwnerStatement({
                owner: selected.owner, bookings, rules: commissionRules, transactions,
                properties, units, accounts: ownerAccounts,
              }),
              fmt.ctx,
            )
          }
          onClose={() => setSelected(null)}
        />
      )}

      {/* Add / Edit owner modal */}
      {showAdd && (
        <OwnerModal
          mode="add"
          companyId={currentUser?.companyId}
          onClose={() => setShowAdd(false)}
          onSave={(u) => addUser(u).then(() => setShowAdd(false))}
        />
      )}
      {editOwner && (
        <OwnerModal
          mode="edit"
          owner={editOwner}
          companyId={currentUser?.companyId}
          onClose={() => setEditOwner(null)}
          onSave={(u) =>
            updateUser(editOwner.id, {
              name: u.name,
              email: u.email,
              phone: u.phone,
              isActive: u.isActive,
            }).then(() => setEditOwner(null))
          }
        />
      )}
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  accent,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="lux-card !rounded-2xl p-4">
      <div className="flex items-center justify-between mb-2">
        <p className={metricLabelCls}>{label}</p>
        <div
          className="w-8 h-8 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: accent ? GOLD : '#F7F4EF' }}
        >
          <Icon size={16} style={{ color: accent ? '#fff' : GOLD }} />
        </div>
      </div>
      <p className={`${metricValueCls} text-[#2B2B2B]`}>{value}</p>
    </div>
  );
}

function MiniStat({ label, value, money }: { label: string; value: number; money?: boolean }) {
  const fmt = useFormat();
  return (
    <div className="text-center">
      <p className="text-sm font-bold text-[#2B2B2B]">
        {fmt.number(value)}
      </p>
      <p className={metricLabelCls}>{label}</p>
    </div>
  );
}

function OwnerDetail({
  portfolio,
  ownerProperties,
  allProperties,
  units,
  canManage,
  onLinkProperty,
  onUnlinkProperty,
  onMoveUnit,
  onStatementPdf,
  onStatementCsv,
  onClose,
}: {
  portfolio: OwnerPortfolio;
  ownerProperties: Property[];
  allProperties: Property[];
  units: Unit[];
  canManage: boolean;
  onLinkProperty: (propertyId: string) => void;
  onUnlinkProperty: (propertyId: string) => void;
  onMoveUnit: (unitId: string, propertyId: string) => void;
  onStatementPdf: () => void;
  onStatementCsv: () => void;
  onClose: () => void;
}) {
  const fmt = useFormat();
  const sar = (n: number) => `${fmt.money(n)}`;
  const [linkPropId, setLinkPropId] = useState('');
  // Properties currently owned by someone else (or unassigned) — candidates to link.
  const linkable = allProperties.filter((p) => p.ownerId !== portfolio.owner.id);
  const ownerUnits = units.filter((u) => portfolio.propertyIds.includes(u.propertyId));

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-lg lg:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-[#F0EBE3] p-4 flex items-center justify-between">
          <h2 className={`${modalTitleCls} text-[#2B2B2B]`}>محفظة المالك</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-[#F3EADF] rounded-lg">
            <X size={18} />
          </button>
        </div>
        <div className="p-4">
          <div className="flex items-center gap-3 mb-4">
            <div className="lux-avatar w-14 h-14 text-xl">
              {portfolio.owner.name.charAt(0)}
            </div>
            <div>
              <p className={`${sectionTitleCls} text-[#2B2B2B]`}>{portfolio.owner.name}</p>
              <p className={metaCls}>مالك / مستثمر</p>
            </div>
          </div>

          {/* contact */}
          <div className="grid grid-cols-2 gap-2 mb-4">
            <a
              href={`tel:${portfolio.owner.phone}`}
              className="flex items-center gap-2 p-3 bg-[#FAF7F2] rounded-xl text-sm"
            >
              <Phone size={16} style={{ color: GOLD }} />
              <span dir="ltr" className="text-[#2B2B2B]">{portfolio.owner.phone}</span>
            </a>
            <a
              href={`mailto:${portfolio.owner.email}`}
              className="flex items-center gap-2 p-3 bg-[#FAF7F2] rounded-xl text-sm"
            >
              <Mail size={16} style={{ color: GOLD }} />
              <span dir="ltr" className="text-[#2B2B2B] truncate">{portfolio.owner.email}</span>
            </a>
          </div>

          {/* financials — engine-computed owner payable */}
          <div className="grid grid-cols-4 gap-2 mb-4">
            <FinBox label="الإيرادات" value={sar(portfolio.revenue)} color="text-emerald-600" />
            <FinBox label="العمولة" value={sar(portfolio.commission)} color="text-amber-600" />
            <FinBox label="مدفوع" value={sar(portfolio.paidOut)} color="text-[#6E6E6E]" />
            <FinBox label="المستحق" value={sar(portfolio.balanceDue)} color="text-[#C49A6C]" />
          </div>

          {/* Account statement export (owner-scoped, replaces generic CSV) */}
          <div className="flex gap-2 mb-4">
            <button
              onClick={onStatementPdf}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-white ${buttonCls}`}
              style={{ backgroundColor: GOLD }}
            >
              <FileText size={15} /> كشف حساب PDF
            </button>
            <button
              onClick={onStatementCsv}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-[#E7DFD3] text-[#6E6E6E] hover:bg-[#F7F4EF] ${buttonCls}`}
            >
              <FileDown size={15} /> تصدير CSV
            </button>
          </div>

          {/* properties + link/unlink (Enhanced ownership from the Owner dashboard) */}
          <p className={`${cardTitleCls} text-gray-800 mb-2 flex items-center gap-1.5`}>
            <Building2 size={16} style={{ color: GOLD }} />
            العقارات ({fmt.number(ownerProperties.length)})
          </p>
          {canManage && (
            <div className="flex gap-2 mb-3">
              <select
                value={linkPropId}
                onChange={(e) => setLinkPropId(e.target.value)}
                className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white"
              >
                <option value="">اختر عقاراً لربطه بالمالك…</option>
                {linkable.map((p) => (
                  <option key={p.id} value={p.id}>{p.nameAr} — {p.city}</option>
                ))}
              </select>
              <button
                disabled={!linkPropId}
                onClick={() => { onLinkProperty(linkPropId); setLinkPropId(''); }}
                className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-white disabled:opacity-50 ${buttonCls}`}
                style={{ backgroundColor: GOLD }}
              >
                <Link2 size={14} /> ربط
              </button>
            </div>
          )}
          <div className="space-y-2">
            {ownerProperties.length === 0 ? (
              <p className={`${emptyStateCls} text-center py-4`}>لا توجد عقارات</p>
            ) : (
              ownerProperties.map((pr) => {
                const propUnits = ownerUnits.filter((u) => u.propertyId === pr.id);
                return (
                  <div key={pr.id} className="p-3 border border-[#F0EBE3] rounded-xl">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Home size={16} className="text-[#C49A6C]" />
                        <div>
                          <p className="text-sm font-medium text-[#2B2B2B]">{pr.nameAr}</p>
                          <p className={metaCls}>{pr.city}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`${metaCls} flex items-center gap-1`}>
                          <Wallet size={12} /> {fmt.number(propUnits.length)} وحدة
                        </span>
                        {canManage && (
                          <button
                            onClick={async () => {
                              const ok = await confirmDialog({
                                title: 'فك ربط العقار عن المالك؟',
                                subject: pr.nameAr,
                                message: 'سيبقى العقار في النظام، لكنه لن يعود منسوباً إلى هذا المالك.',
                                confirmLabel: 'فك الربط',
                              });
                              if (ok) onUnlinkProperty(pr.id);
                            }}
                            className="p-1 rounded-lg text-[#6E6E6E] hover:text-red-500 hover:bg-red-50"
                            title="فك الربط"
                          >
                            <Unlink size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                    {/* Per-unit move: relink a unit to another of the owner's properties */}
                    {canManage && propUnits.length > 0 && ownerProperties.length > 1 && (
                      <div className="mt-2 space-y-1.5 pt-2 border-t border-[#F5F0E8]">
                        {propUnits.map((u) => (
                          <div key={u.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#6E6E6E]">وحدة {u.unitNumber}</span>
                            <select
                              value={u.propertyId}
                              onChange={(e) => onMoveUnit(u.id, e.target.value)}
                              className="px-2 py-1 border border-gray-200 rounded-lg bg-white text-xs"
                              title="نقل الوحدة إلى عقار آخر لنفس المالك"
                            >
                              {ownerProperties.map((op) => (
                                <option key={op.id} value={op.id}>{op.nameAr}</option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FinBox({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="bg-gray-50 rounded-xl p-3 text-center">
      <p className={`text-sm font-bold ${color}`}>{value}</p>
      <p className={`${metricLabelCls} mt-0.5`}>{label}</p>
    </div>
  );
}

const ownerInputCls =
  'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 focus:border-[#C49A6C] bg-white';

function OwnerField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className={`${labelCls} text-gray-600 mb-1 block`}>{label}</span>
      {children}
    </label>
  );
}

function OwnerModal({
  mode,
  owner,
  companyId,
  onClose,
  onSave,
}: {
  mode: 'add' | 'edit';
  owner?: User;
  companyId?: string;
  onClose: () => void;
  onSave: (u: User) => Promise<void>;
}) {
  const [name, setName] = useState(owner?.name ?? '');
  const [email, setEmail] = useState(owner?.email ?? '');
  const [phone, setPhone] = useState(owner?.phone ?? '');
  const [isActive, setIsActive] = useState(owner?.isActive ?? true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      setError('أدخل اسم المالك');
      return;
    }
    if (!email.trim()) {
      setError('أدخل البريد الإلكتروني');
      return;
    }
    const u: User = {
      id: owner?.id ?? `u${Date.now()}`,
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      role: 'owner',
      avatar: owner?.avatar,
      companyId: owner?.companyId ?? companyId,
      createdAt: owner?.createdAt ?? new Date().toISOString(),
      isActive,
    };
    setError('');
    setSaving(true);
    try {
      await onSave(u);
    } catch (e) {
      setError(e instanceof Error && e.message === 'email_exists' ? 'البريد مسجّل مسبقاً' : 'تعذّر حفظ البيانات');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-md lg:rounded-2xl rounded-t-2xl max-h-[90vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-gray-100 p-4 flex items-center justify-between">
          <h2 className={`${modalTitleCls} text-gray-900`}>
            {mode === 'add' ? 'إضافة مالك جديد' : 'تعديل بيانات المالك'}
          </h2>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <OwnerField label="الاسم">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم المالك"
              className={ownerInputCls}
            />
          </OwnerField>
          <OwnerField label="البريد الإلكتروني">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@example.com"
              dir="ltr"
              className={ownerInputCls}
            />
          </OwnerField>
          <OwnerField label="رقم الجوال">
            <PhoneInput value={phone} onChange={setPhone} className={ownerInputCls} />
          </OwnerField>
          <label className="flex items-center gap-2 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 rounded accent-[#C49A6C]"
            />
            <span className="text-sm text-gray-700">حساب نشط</span>
          </label>

          {error && <p className="text-sm text-red-500">{error}</p>}

          <div className="flex gap-2 pt-2">
            <button
              onClick={submit}
              disabled={saving}
              className={`flex-1 py-2.5 rounded-xl text-white disabled:opacity-60 disabled:cursor-not-allowed ${buttonCls}`}
              style={{ backgroundColor: GOLD }}
            >
              {mode === 'add' ? 'إضافة' : 'حفظ التعديلات'}
            </button>
            <button
              onClick={onClose}
              className={`px-4 py-2.5 rounded-xl border border-gray-200 text-gray-600 hover:bg-gray-50 ${buttonCls}`}
            >
              إلغاء
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OwnersPage() {
  return (
    <RouteGuard>
      <OwnersPageContent />
    </RouteGuard>
  );
}
