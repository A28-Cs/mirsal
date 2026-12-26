'use client';

// OwnerStatementPanel — the per-owner financial statement report (the
// "تقارير الملاك" tab). Logic is moved verbatim from the pre-redesign
// /reports page: owners come from the users store (an OWNER session can't
// list users — GET /api/users is 403 for them — so they are pinned to
// themself), the statement is buildOwnerStatement() over the same slices,
// recompute is still the admin-only POST on /api/owner-accounts (hidden for
// owners so there's no dead 403 button), and the two exports are the same
// branded PDF + CSV helpers. Only the presentation changed: a filter bar,
// four KPI tiles, a secondary stats strip, and a clear empty state.

import { useMemo, useState } from 'react';
import { Coins, Download, FileText, Percent, RefreshCw, TrendingDown, UserCircle, Wallet, type LucideIcon } from 'lucide-react';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { buildOwnerStatement } from '@/lib/finance/owner-payout';
import { printOwnerStatement, downloadOwnerStatementCsv } from '@/lib/finance/statement-print';
import { metricLabelCls } from '../ui/typography';
import ReportSection, { SectionEmpty } from './ReportSection';
import {
  puckCls,
  puckToneCls,
  reportButtonCls,
  reportButtonSecondaryCls,
  reportButtonSmCls,
  reportFieldLabelCls,
  reportInputCls,
  type ReportChipTone,
} from './report-ui';

function Tile({ icon: Icon, label, value, tone }: { icon: LucideIcon; label: string; value: string; tone: ReportChipTone }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-background/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className={metricLabelCls}>{label}</p>
        <span className={`${puckCls} size-8 rounded-lg ${puckToneCls[tone]}`}>
          <Icon strokeWidth={1.8} />
        </span>
      </div>
      <p className="mt-2 text-xl font-bold leading-none tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export default function OwnerStatementPanel() {
  const { users, bookings, commissionRules, transactions, properties, units, ownerAccounts, recomputeOwnerAccounts, currentUser } = useAppStore();
  const fmt = useFormat();
  const sar = (n: number) => fmt.money(Math.round(n));

  const isOwnerSession = currentUser?.role === 'owner';
  const owners = useMemo(
    () => (isOwnerSession && currentUser ? [currentUser] : users.filter((u) => u.role === 'owner')),
    [users, isOwnerSession, currentUser],
  );
  const [pickedOwnerId, setPickedOwnerId] = useState('');
  const reportOwnerId = isOwnerSession ? (currentUser?.id ?? '') : pickedOwnerId;
  const [oFrom, setOFrom] = useState('');
  const [oTo, setOTo] = useState('');
  const [recomputing, setRecomputing] = useState(false);

  const statement = useMemo(() => {
    const owner = owners.find((o) => o.id === reportOwnerId);
    if (!owner) return null;
    return buildOwnerStatement({
      owner,
      bookings,
      rules: commissionRules,
      transactions,
      properties,
      units,
      accounts: ownerAccounts,
      from: oFrom || undefined,
      to: oTo || undefined,
    });
  }, [owners, reportOwnerId, bookings, commissionRules, transactions, properties, units, ownerAccounts, oFrom, oTo]);

  return (
    <ReportSection
      icon={UserCircle}
      title="تقارير الملاك — التحليل المالي"
      description="كشف حساب لكل مالك: إيرادات، عمولات، مصروفات، والمستحق"
      actions={
        !isOwnerSession ? (
          <button
            type="button"
            onClick={async () => {
              setRecomputing(true);
              try {
                await recomputeOwnerAccounts();
              } finally {
                setRecomputing(false);
              }
            }}
            disabled={recomputing}
            className={reportButtonSmCls}
            title="إعادة احتساب دفتر المستحقات من الحجوزات وقواعد العمولة"
          >
            <RefreshCw className={recomputing ? 'animate-spin' : ''} />
            {recomputing ? 'جارٍ الاحتساب…' : 'إعادة احتساب المستحقات'}
          </button>
        ) : undefined
      }
    >
      {/* Filter bar */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-background/40 p-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>المالك</span>
          <select value={reportOwnerId} onChange={(e) => setPickedOwnerId(e.target.value)} disabled={isOwnerSession} className={reportInputCls}>
            {!isOwnerSession && <option value="">اختر مالكاً…</option>}
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>من تاريخ</span>
          <input type="date" value={oFrom} onChange={(e) => setOFrom(e.target.value)} className={reportInputCls} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={reportFieldLabelCls}>إلى تاريخ</span>
          <input type="date" value={oTo} onChange={(e) => setOTo(e.target.value)} className={reportInputCls} />
        </label>
      </div>

      {!statement ? (
        <SectionEmpty icon={UserCircle} text="اختر مالكاً لعرض تحليله المالي" hint="يمكنك بعدها تصدير كشف الحساب PDF أو CSV" />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile icon={Wallet} label="إجمالي الإيرادات" value={sar(statement.totals.gross)} tone="success" />
            <Tile icon={Percent} label="إجمالي العمولات" value={sar(statement.totals.commission)} tone="gold" />
            <Tile icon={TrendingDown} label="المصروفات" value={sar(statement.totals.expenses)} tone="danger" />
            <Tile icon={Coins} label="المبلغ المستحق" value={sar(statement.totals.balanceDue)} tone="neutral" />
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-2xl border border-border/60 px-4 py-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
            <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
              <dt className="text-xs text-muted-foreground">الحجوزات</dt>
              <dd className="font-semibold tabular-nums text-foreground">{fmt.number(statement.totals.bookings)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
              <dt className="text-xs text-muted-foreground">العقارات</dt>
              <dd className="font-semibold tabular-nums text-foreground">{fmt.number(statement.totals.properties)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
              <dt className="text-xs text-muted-foreground">الوحدات</dt>
              <dd className="font-semibold tabular-nums text-foreground">{fmt.number(statement.totals.units)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
              <dt className="text-xs text-muted-foreground">صافي الاستحقاق</dt>
              <dd className="font-semibold tabular-nums text-primary">{sar(statement.totals.netPayable)}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-2 sm:flex-col sm:justify-start sm:gap-0.5">
              <dt className="text-xs text-muted-foreground">مدفوع</dt>
              <dd className="font-semibold tabular-nums text-success-foreground">{sar(statement.totals.paidOut)}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => printOwnerStatement(statement, fmt.ctx)} className={reportButtonCls}>
              <FileText /> تقرير PDF مُوَقّع باسم المالك
            </button>
            <button type="button" onClick={() => downloadOwnerStatementCsv(statement, fmt.ctx)} className={reportButtonSecondaryCls}>
              <Download /> تصدير CSV
            </button>
          </div>
        </div>
      )}
    </ReportSection>
  );
}
