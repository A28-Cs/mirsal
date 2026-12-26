'use client';

/**
 * Consolidated Maintenance Screen (سجل الصيانة الموحّد للوحدة).
 *
 * Displays the COMPLETE maintenance-ticket history for a single unit —
 * aggregating every past and current maintenance Task (type === 'maintenance')
 * in one view, showing statuses, dates and resolutions. Reachable from the
 * property/unit management page (property detail unit rows) and the units
 * directory.
 *
 * All data comes from the in-memory store, so it works for every tenant with no
 * extra endpoint; the maintenance filtering/aggregation reuses the shared
 * reporting engine in `@/lib/reports/maintenance-report`.
 */

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import RouteGuard from '@/components/layout/RouteGuard';
import { useAppStore } from '@/store';
import { taskStatusConfig } from '@/lib/config';
import type { Task, TaskAction } from '@/types';
import { faultLabel } from '@/lib/tasks/fault-types';
import {
  buildMaintenanceSummary,
  filterMaintenanceTasks,
  type MaintenanceStatusFilter,
} from '@/lib/reports/maintenance-report';
import {
  Wrench,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Timer,
  Wallet,
  ChevronDown,
  ClipboardList,
  History,
} from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { useFormat } from '@/lib/time/useFormat';
import {
  pageTitleSmCls,
  pageSubtitleCls,
  sectionTitleCls,
  emptyStateCls,
  badgeCls,
  metaCls,
  metricLabelCls,
  metricValueCls,
  navCls,
} from '@/components/ui/typography';

const GOLD = '#C49A6C';

const ACTION_LABEL: Record<TaskAction, string> = {
  created: 'تم إنشاء التذكرة',
  assign: 'تم الإسناد',
  start: 'بدء التنفيذ',
  complete: 'اكتمال الإصلاح',
  approve: 'تم الاعتماد',
  reject: 'تم الرفض',
  note: 'ملاحظة',
};

const STATUS_FILTERS: { value: MaintenanceStatusFilter; label: string }[] = [
  { value: 'all', label: 'الكل' },
  { value: 'pending', label: 'قيد الانتظار' },
  { value: 'in_progress', label: 'قيد التنفيذ' },
  { value: 'completed', label: 'مكتملة' },
];


function UnitMaintenanceContent() {
  const fmt = useFormat();
  const ar = (n: number) => fmt.number(n);
  const money = (n: number) => fmt.money(Math.round(n));
  const hours = (h: number | null) => (h === null ? '—' : `${fmt.number(h)} ساعة`);
  const { Back } = useDirectionalIcons();
  const params = useParams();
  const router = useRouter();
  const unitId = String(params?.id ?? '');

  const { units, properties, tasks, currentUser } = useAppStore();
  const [statusFilter, setStatusFilter] = useState<MaintenanceStatusFilter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  const unit = units.find((u) => u.id === unitId);
  const property = properties.find((p) => p.id === unit?.propertyId);
  // Supervisors land on the units directory (their only unit view);
  // admin/operator/owner no longer have '/units' — they manage units from
  // Properties, so that's where a dead link should send them back to.
  const isSupervisor =
    currentUser?.role === 'cleaning_supervisor' || currentUser?.role === 'maintenance_supervisor';
  const backRoute = isSupervisor ? '/units' : '/properties';

  // Full (unfiltered) maintenance history for this unit — for the summary KPIs.
  const allTickets = useMemo(
    () => filterMaintenanceTasks(tasks, { unitId }),
    [tasks, unitId],
  );
  const summary = useMemo(() => buildMaintenanceSummary(allTickets), [allTickets]);

  // Status-filtered list for the table, newest first.
  const visibleTickets = useMemo(
    () =>
      filterMaintenanceTasks(tasks, { unitId, status: statusFilter }).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [tasks, unitId, statusFilter],
  );

  if (!unit) {
    return (
      <div className="p-6 text-center">
        <p className="text-gray-500 mb-4">لم يتم العثور على الوحدة</p>
        <button onClick={() => router.push(backRoute)} className="lux-btn mx-auto">
          العودة للوحدات
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto animate-fade-in">
      {/* Header */}
      <button
        onClick={() => router.push(`/properties/${unit.propertyId}`)}
        className={`flex items-center gap-1 ${navCls} text-[#6E6E6E] hover:text-[#C49A6C] mb-3`}
      >
        <Back size={15} /> العودة إلى العقار
      </button>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className={`${pageTitleSmCls} text-gray-900 flex items-center gap-2`}>
            <History size={22} style={{ color: GOLD }} /> سجل الصيانة الموحّد
          </h1>
          <p className={`${pageSubtitleCls} mt-1`}>
            وحدة {unit.unitNumber}
            {property ? ` · ${property.nameAr}` : ''} — كامل بلاغات الصيانة (السابقة والحالية)
          </p>
        </div>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi icon={ClipboardList} label="إجمالي التذاكر" value={ar(summary.total)} color="#2B2B2B" />
        <Kpi icon={AlertTriangle} label="بلاغات مفتوحة" value={ar(summary.open)} color="#CE4B4B" />
        <Kpi icon={CheckCircle2} label="إصلاحات مكتملة" value={ar(summary.completed)} color="#3BA776" />
        <Kpi icon={Timer} label="متوسط زمن الاستجابة" value={hours(summary.avgResponseHours)} color={GOLD} />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Kpi icon={Clock} label="قيد التنفيذ" value={ar(summary.inProgress)} color="#B9802F" />
        <Kpi icon={Clock} label="قيد الانتظار" value={ar(summary.pending)} color="#2563EB" />
        <Kpi icon={Timer} label="متوسط زمن الإصلاح" value={hours(summary.avgResolutionHours)} color="#7C3AED" />
        <Kpi icon={Wallet} label="إجمالي تكلفة الإصلاح" value={money(summary.totalCost)} color="#3BA776" />
      </div>

      {/* Status filter */}
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => setStatusFilter(f.value)}
            className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
              statusFilter === f.value
                ? 'text-white border-transparent'
                : 'text-[#6E6E6E] border-gray-200 hover:bg-gray-50'
            }`}
            style={statusFilter === f.value ? { backgroundColor: GOLD } : undefined}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Tickets list */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        <div className="flex items-center gap-2 p-4 border-b border-gray-50">
          <Wrench size={18} style={{ color: GOLD }} />
          <h2 className={`${sectionTitleCls} text-gray-900`}>بلاغات الصيانة ({ar(visibleTickets.length)})</h2>
        </div>
        {visibleTickets.length === 0 ? (
          <p className={`${emptyStateCls} text-center py-10`}>لا توجد تذاكر صيانة مطابقة</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {visibleTickets.map((t) => (
              <TicketRow
                key={t.id}
                task={t}
                expanded={expanded === t.id}
                onToggle={() => setExpanded(expanded === t.id ? null : t.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TicketRow({
  task,
  expanded,
  onToggle,
}: {
  task: Task;
  expanded: boolean;
  onToggle: () => void;
}) {
  const fmt = useFormat();
  const dateTime = (iso?: string) => (iso ? fmt.dateTime(iso) : '—');
  const shortDate = (iso?: string) => (iso ? fmt.dateShort(iso) : '—');
  const money = (n: number) => fmt.money(Math.round(n));
  const conf = taskStatusConfig[task.status];
  const audit = (task.auditLog ?? [])
    .slice()
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const resolved =
    task.status === 'completed' || task.status === 'approved';

  return (
    <div>
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-3 p-4 text-start hover:bg-gray-50/60 transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className={`${badgeCls} px-2 py-0.5 rounded-full ${conf.bg} ${conf.color}`}>{conf.labelAr}</span>
          <span className="font-semibold text-sm text-gray-900 truncate">{task.title}</span>
          {task.faultType && (
            <span className={`${badgeCls} px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600`}>
              {faultLabel(task.faultType)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className={metaCls}>{shortDate(task.createdAt)}</span>
          <ChevronDown size={16} className={`text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 animate-slide-in">
          {task.description && (
            <p className="text-sm text-gray-600 mb-3 bg-[#FAF7F2] rounded-lg p-3">{task.description}</p>
          )}

          {/* Key dates */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
            <DateChip label="أُنشئت" value={dateTime(task.createdAt)} />
            <DateChip label="مجدولة" value={shortDate(task.scheduledDate)} />
            <DateChip label="اكتملت" value={dateTime(task.completedAt)} />
            <DateChip label="اعتُمدت" value={dateTime(task.approvedAt)} />
          </div>

          {/* Resolution */}
          {resolved && (task.technicianNotes || (task.spareParts?.length ?? 0) > 0 || typeof task.cost === 'number') && (
            <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 mb-3">
              <p className="text-xs font-bold text-emerald-700 mb-1 flex items-center gap-1">
                <CheckCircle2 size={13} /> الحل / نتيجة الإصلاح
              </p>
              {task.technicianNotes && <p className="text-sm text-gray-700">{task.technicianNotes}</p>}
              {(task.spareParts?.length ?? 0) > 0 && (
                <p className={`${metaCls} mt-1`}>قطع الغيار: {task.spareParts!.join('، ')}</p>
              )}
              {typeof task.cost === 'number' && (
                <p className={`${metaCls} mt-1`}>التكلفة: {money(task.cost)}</p>
              )}
            </div>
          )}

          {/* Timeline */}
          <div>
            <p className="text-xs font-bold text-gray-500 mb-2">مسار الحالة</p>
            {audit.length === 0 ? (
              <p className={emptyStateCls}>لا يوجد سجل حركات</p>
            ) : (
              <ol className="relative border-s-2 border-gray-100 ps-4 space-y-3">
                {audit.map((e) => (
                  <li key={e.id} className="relative">
                    <span
                      className="absolute -start-[21px] top-1 w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: GOLD }}
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-gray-800">{ACTION_LABEL[e.action] ?? e.action}</span>
                      <span className={metaCls}>{dateTime(e.at)}</span>
                    </div>
                    <p className={metaCls}>
                      {e.actorName}
                      {e.note ? ` — ${e.note}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DateChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[#FAF7F2] rounded-lg px-2.5 py-1.5">
      <p className={metaCls}>{label}</p>
      <p className="text-xs font-medium text-gray-700">{value}</p>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-4">
      <div className="flex items-center justify-between mb-2">
        <p className={metricLabelCls}>{label}</p>
        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${color}1a` }}>
          <Icon size={16} style={{ color }} />
        </div>
      </div>
      <p className={`${metricValueCls} text-gray-900`}>{value}</p>
    </div>
  );
}

export default function UnitMaintenancePage() {
  return (
    <RouteGuard path="/units/maintenance">
      <UnitMaintenanceContent />
    </RouteGuard>
  );
}
