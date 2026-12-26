'use client';

// OwnerDetailModal — full read-only detail view for one "الملاك الشركاء" card:
// contact info, financial summary, actual properties/units, and the
// commission rule(s) that produced the commission total.
//
// Backed by GET /api/companies/:companyId/owners/:ownerId (company + owner
// ownership double-checked server-side — see that route's comments). Modelled
// on OwnerDetail (src/app/(dashboard)/owners/page.tsx) for the contact/finance
// look, and on PartyLedgerModal for the fetch-on-open modal shell. Read-only:
// no edit/settle actions here — settling stays on the card's own button.

import { useEffect, useState } from 'react';
import { X, Phone, Mail, Building2, Wallet, Percent, Loader2 } from 'lucide-react';
import { useFormat } from '@/lib/time/useFormat';
import type { User, Property, Unit } from '@/types';
import { metricLabelCls, modalTitleCls, emptyStateCls, metaCls, cardTitleCls } from '@/components/ui/typography';

const GOLD = '#C49A6C';

interface OwnerFinance {
  revenue: number;
  commission: number;
  expenses: number;
  netPayable: number;
  paidOut: number;
  balanceDue: number;
  bookings: number;
  unpaidAccountIds: string[];
}
interface OwnerPropertyDetail extends Property {
  units: Unit[];
  unitCount: number;
}
interface RuleBreakdownEntry {
  ruleId?: string;
  ruleName?: string;
  basis?: string;
  rate?: number;
  flatAmount?: number;
  fromRule: boolean;
  bookings: number;
  commissionTotal: number;
}
interface OwnerCommissionRule {
  id: string;
  name: string;
  basis: string;
  rate: number;
  flatAmount: number;
  priority: number;
  isActive: boolean;
}
interface OwnerDetailData {
  owner: User;
  finance: OwnerFinance;
  properties: OwnerPropertyDetail[];
  commissionRules: { ownerRules: OwnerCommissionRule[]; applied: RuleBreakdownEntry[] };
}

function FinBox({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="bg-gray-50 rounded-xl p-3 text-center">
      <p className={`text-sm font-bold ${color}`}>{value}</p>
      <p className={`${metricLabelCls} mt-0.5`}>{label}</p>
    </div>
  );
}

export default function OwnerDetailModal({
  companyId,
  ownerId,
  onClose,
}: {
  companyId: string;
  ownerId: string;
  onClose: () => void;
}) {
  const fmt = useFormat();
  const sar = (n: number) => `${fmt.money(n)}`;

  const [data, setData] = useState<OwnerDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/companies/${companyId}/owners/${ownerId}`)
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok || !body?.ok) throw new Error(body?.error ?? `فشل التحميل (${res.status})`);
        if (!cancelled) setData(body.data as OwnerDetailData);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'تعذّر تحميل بيانات المالك');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, ownerId]);

  return (
    <div className="fixed inset-0 z-[90] flex items-end lg:items-center justify-center">
      <div className="absolute inset-0 bg-[#2B2B2B]/40" onClick={onClose} />
      <div className="relative bg-white w-full lg:max-w-lg lg:rounded-2xl rounded-t-2xl max-h-[85vh] overflow-y-auto animate-slide-in">
        <div className="sticky top-0 bg-white border-b border-[#F0EBE3] p-4 flex items-center justify-between">
          <h2 className={`${modalTitleCls} text-[#2B2B2B]`}>تفاصيل المالك</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-[#F3EADF] rounded-lg">
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className={`flex items-center justify-center gap-2 py-16 ${emptyStateCls}`}>
            <Loader2 size={20} className="animate-spin" /> جارٍ التحميل…
          </div>
        ) : error ? (
          <div className="m-4 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2">
            {error}
          </div>
        ) : !data ? null : (
          <div className="p-4">
            <div className="flex items-center gap-3 mb-4">
              <div className="lux-avatar w-14 h-14 text-xl">{data.owner.name.charAt(0)}</div>
              <div>
                <p className={`${modalTitleCls} text-[#2B2B2B]`}>{data.owner.name}</p>
                <p className={metaCls}>مالك شريك</p>
              </div>
            </div>

            {/* contact */}
            <div className="grid grid-cols-2 gap-2 mb-4">
              <a href={`tel:${data.owner.phone}`} className="flex items-center gap-2 p-3 bg-[#FAF7F2] rounded-xl text-sm">
                <Phone size={16} style={{ color: GOLD }} />
                <span dir="ltr" className="text-[#2B2B2B]">{data.owner.phone}</span>
              </a>
              <a href={`mailto:${data.owner.email}`} className="flex items-center gap-2 p-3 bg-[#FAF7F2] rounded-xl text-sm">
                <Mail size={16} style={{ color: GOLD }} />
                <span dir="ltr" className="text-[#2B2B2B] truncate">{data.owner.email}</span>
              </a>
            </div>

            {/* financials */}
            <div className="grid grid-cols-4 gap-2 mb-5">
              <FinBox label="الإيرادات" value={sar(data.finance.revenue)} color="text-emerald-600" />
              <FinBox label="العمولة" value={sar(data.finance.commission)} color="text-amber-600" />
              <FinBox label="مدفوع" value={sar(data.finance.paidOut)} color="text-[#6E6E6E]" />
              <FinBox label="المستحق" value={sar(data.finance.balanceDue)} color="text-[#C49A6C]" />
            </div>

            {/* properties */}
            <p className={`${cardTitleCls} text-gray-800 mb-2 flex items-center gap-1.5`}>
              <Building2 size={16} style={{ color: GOLD }} />
              العقارات ({fmt.number(data.properties.length)})
            </p>
            <div className="space-y-2 mb-5">
              {data.properties.length === 0 ? (
                <p className={`${emptyStateCls} text-center py-3`}>لا توجد عقارات لهذا المالك في هذه الشركة</p>
              ) : (
                data.properties.map((p) => (
                  <div key={p.id} className="p-3 border border-[#F0EBE3] rounded-xl flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-[#2B2B2B]">{p.nameAr}</p>
                      <p className={metaCls}>{p.city}</p>
                    </div>
                    <span className={`${metaCls} flex items-center gap-1`}>
                      <Wallet size={12} /> {fmt.number(p.unitCount)} وحدة
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* commission rule */}
            <p className={`${cardTitleCls} text-gray-800 mb-2 flex items-center gap-1.5`}>
              <Percent size={16} style={{ color: GOLD }} />
              قاعدة العمولة
            </p>
            {data.commissionRules.ownerRules.length > 0 && (
              <div className="space-y-2 mb-2">
                {data.commissionRules.ownerRules.map((r) => (
                  <div key={r.id} className="p-3 border border-[#F0EBE3] rounded-xl flex items-center justify-between">
                    <span className="text-sm text-[#2B2B2B]">{r.name}</span>
                    <span className="text-xs font-medium text-[#A87F50]">
                      {r.basis === 'flat' ? `${fmt.money(r.flatAmount)} / حجز` : `${r.rate}%`}
                      {!r.isActive && ' (غير مفعّلة)'}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-2">
              {data.commissionRules.applied.length === 0 ? (
                <p className={`${emptyStateCls} text-center py-3`}>لا توجد حجوزات محتسبة بعد</p>
              ) : (
                data.commissionRules.applied.map((a) => (
                  <div key={a.ruleId ?? '__none__'} className="p-3 bg-[#FAF7F2] rounded-xl flex items-center justify-between text-sm">
                    <div>
                      <p className="text-[#2B2B2B]">{a.fromRule ? (a.ruleName ?? 'قاعدة عمولة') : 'بدون قاعدة محددة (قيمة الحجز)'}</p>
                      <p className={metaCls}>
                        {fmt.number(a.bookings)} حجز
                        {a.fromRule && a.basis && (
                          <> · {a.basis === 'flat' ? `${fmt.money(a.flatAmount ?? 0)} / حجز` : `${a.rate}%`}</>
                        )}
                      </p>
                    </div>
                    <span className="font-bold text-amber-600">{sar(a.commissionTotal)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
