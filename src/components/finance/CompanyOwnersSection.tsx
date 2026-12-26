'use client';

// CompanyOwnersSection — "الملاك الشركاء" (owners partnered with a company),
// as cards with live payment figures and a one-click settlement action.
//
// Backed by GET /api/companies/:id/owners, which allows two callers:
//   - an admin, viewing any company (used inside the /clients directory's
//     per-company detail sheet)
//   - an operator, viewing its OWN company (used inside its own /dashboard —
//     OperatorOverview — since operators can't open /clients at all)
// Reused as-is in both places so the card/settle logic lives in one spot.

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Users, ArrowLeftRight, Loader2, UserPlus, Pencil, LogIn } from 'lucide-react';
import TransferModal from '@/components/finance/TransferModal';
import OwnerDetailModal from '@/components/finance/OwnerDetailModal';
import OwnerEditorModal from '@/components/finance/OwnerEditorModal';
import { useFormat } from '@/lib/time/useFormat';
import { useAppStore } from '@/store';
import { landingRouteForRole } from '@/lib/route-permissions';
import { toast } from '@/lib/ui/toast-events';
import type { User } from '@/types';
import { sectionTitleCls, badgeMicroCls, emptyStateCls, cardTitleCls, metaCls, metricLabelCls } from '@/components/ui/typography';

const GOLD = '#C49A6C';

interface CompanyOwnerCard {
  owner: User;
  propertyCount: number;
  unitCount: number;
  revenue: number;
  commission: number;
  expenses: number;
  netPayable: number;
  paidOut: number;
  balanceDue: number;
  unpaidAccountIds: string[];
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const body = await res.json();
  if (!res.ok || !body.ok) throw new Error(body.error ?? 'request failed');
  return body.data as T;
}

export default function CompanyOwnersSection({
  companyId,
  bordered = false,
  canManageOwners = false,
}: {
  companyId: string;
  /**
   * Wrap the section in a bordered `lux-card` (matching the other section
   * cards on OperatorOverview's dashboard). Leave off inside a modal/tab body
   * that already provides its own padding (e.g. the admin /clients detail
   * sheet's "الملاك الشركاء" tab).
   */
  bordered?: boolean;
  /**
   * Show the create/edit owner actions. Pass true ONLY on the operator's own
   * views (/company-owners page + OperatorOverview): owner creation is
   * operator-exclusive, so the admin /clients tab stays read-only. The server
   * (POST /api/users, PATCH /api/users/[id]) enforces this regardless of the
   * flag — this is presentation, not the security boundary.
   */
  canManageOwners?: boolean;
}) {
  const fmt = useFormat();
  const router = useRouter();
  const loginAsUser = useAppStore((s) => s.loginAsUser);
  const sar = (n: number) => `${fmt.money(n)}`;
  const [owners, setOwners] = useState<CompanyOwnerCard[]>([]);
  const [loggingInAs, setLoggingInAs] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [settleFor, setSettleFor] = useState<CompanyOwnerCard | null>(null);
  const [detailFor, setDetailFor] = useState<CompanyOwnerCard | null>(null);
  /** null = closed; 'new' = create; otherwise the owner being edited. */
  const [editorFor, setEditorFor] = useState<'new' | User | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getJson<{ owners: CompanyOwnerCard[] }>(
        `/api/companies/${companyId}/owners`,
      );
      setOwners(data.owners);
    } catch {
      setError('تعذّر تحميل الملاك');
    } finally {
      setLoading(false);
    }
  }, [companyId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // «دخول كحساب المالك» — the operating company steps into one of its own
  // owners' accounts to see what they see when they report a problem. Same
  // store action as the admin's دخول on /users; the server (POST
  // /api/auth/impersonate) is what restricts an operator to its OWN owners,
  // and re-checks that link on every subsequent request (getRequestScope).
  function handleLoginAsOwner(owner: User) {
    if (!owner.isActive) return;
    setLoggingInAs(owner.id);
    loginAsUser(owner)
      .then(() => router.push(landingRouteForRole('owner')))
      .catch(() => {
        toast.error('تعذّر الدخول بهذا الحساب. حاول مرة أخرى.');
        setLoggingInAs(null);
      });
  }

  return (
    <div className={bordered ? 'lux-card p-6' : undefined}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="lux-icon-chip w-9 h-9">
            <Users size={18} />
          </span>
          <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>الملاك الشركاء</h2>
          <span className={`${badgeMicroCls} text-[#9A9A9A] bg-[#F7F4EF] rounded-full px-2 py-0.5`}>
            {fmt.number(owners.length)}
          </span>
        </div>
        {canManageOwners && (
          <button
            onClick={() => setEditorFor('new')}
            className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg text-white"
            style={{ backgroundColor: GOLD }}
          >
            <UserPlus size={14} /> إضافة مالك
          </button>
        )}
      </div>

      {loading ? (
        <div className={`flex items-center justify-center py-12 gap-2 ${emptyStateCls}`}>
          <Loader2 size={18} className="animate-spin" /> جارٍ التحميل…
        </div>
      ) : error ? (
        <p className="text-sm text-red-500 py-4 text-center">{error}</p>
      ) : owners.length === 0 ? (
        <p className={`${emptyStateCls} text-center py-6 border border-dashed border-[#F0EBE3] rounded-xl`}>
          لا يوجد ملاك مرتبطون بهذه الشركة بعد
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {owners.map((o) => (
            <div
              key={o.owner.id}
              onClick={() => setDetailFor(o)}
              className="p-4 border border-[#F0EBE3] rounded-xl bg-[#FAF7F2] cursor-pointer hover:border-[#E5D5C0] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-full bg-white flex items-center justify-center shrink-0 ${badgeMicroCls}`}
                  style={{ color: GOLD }}
                >
                  {o.owner.name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`${cardTitleCls} text-[#2B2B2B] truncate`}>{o.owner.name}</p>
                  <p className={`${metaCls} truncate`} dir="ltr">{o.owner.email}</p>
                </div>
                {canManageOwners && (
                  <>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleLoginAsOwner(o.owner); }}
                      disabled={!o.owner.isActive || loggingInAs !== null}
                      className="p-1.5 rounded-lg text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                      title="دخول كحساب المالك"
                      aria-label="دخول كحساب المالك"
                    >
                      {loggingInAs === o.owner.id
                        ? <Loader2 size={14} className="animate-spin" />
                        : <LogIn size={14} />}
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setEditorFor(o.owner); }}
                      className="p-1.5 rounded-lg text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] shrink-0"
                      title="تعديل بيانات المالك"
                      aria-label="تعديل بيانات المالك"
                    >
                      <Pencil size={14} />
                    </button>
                  </>
                )}
                {o.balanceDue > 0 && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setSettleFor(o); }}
                    className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg text-white shrink-0"
                    style={{ backgroundColor: GOLD }}
                  >
                    <ArrowLeftRight size={13} /> تسوية
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-[#F0EBE3]">
                <FinMini label="الإيرادات" value={sar(o.revenue)} />
                <FinMini label="العمولة" value={sar(o.commission)} />
                <FinMini label="مدفوع" value={sar(o.paidOut)} />
                <FinMini label="المستحق" value={sar(o.balanceDue)} accent />
              </div>
              <p className={`${metaCls} mt-2`}>
                {fmt.number(o.propertyCount)} عقار · {fmt.number(o.unitCount)} وحدة
              </p>
            </div>
          ))}
        </div>
      )}

      {settleFor && (
        <TransferModal
          initialKind="owner_settlement"
          initialOwnerId={settleFor.owner.id}
          initialAmount={settleFor.balanceDue}
          initialSettleAccountIds={settleFor.unpaidAccountIds}
          companyId={companyId}
          onClose={() => setSettleFor(null)}
          onSaved={() => {
            setSettleFor(null);
            void load();
          }}
        />
      )}

      {detailFor && (
        <OwnerDetailModal
          companyId={companyId}
          ownerId={detailFor.owner.id}
          onClose={() => setDetailFor(null)}
        />
      )}

      {editorFor && (
        <OwnerEditorModal
          owner={editorFor === 'new' ? null : editorFor}
          onClose={() => setEditorFor(null)}
          onSaved={() => {
            setEditorFor(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function FinMini({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="text-center">
      <p className="text-xs font-bold" style={accent ? { color: GOLD } : undefined}>{value}</p>
      <p className={`${metricLabelCls} mt-0.5`}>{label}</p>
    </div>
  );
}
