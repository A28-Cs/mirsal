'use client';

// OperatorOverview — the focused operational dashboard for an Operating Company.
//
// Unlike the generic dashboard (which mixes revenue/financial widgets), this view
// shows ONLY what an operating company needs to run daily operations for the units
// assigned to it:
//   1) Properties Assigned to Company   (عدد العقارات المسندة)
//   2) Active Bookings                  (الحجوزات النشطة)
//   3) Pending Maintenance Tasks        (مهام الصيانة المعلّقة)
//   4) Unit Status Overview             (نظرة على حالة الوحدات)
// followed by a Task Management board (New / In Progress / Completed).
//
// "الملاك الشركاء" (owners partnered with this company + settlement) lives on
// its own sidebar page instead of being embedded here — see
// src/app/(dashboard)/company-owners/page.tsx — so it gets its own place in
// the sidebar nav (المالية section) rather than being buried at the bottom of a scroll.
//
// SCOPING: every array read from the store (properties/units/bookings/tasks) is
// already tenant-scoped server-side to the logged-in company's companyId (see
// src/lib/auth/scope.ts + /api/*). So counting them here yields company-only data.

import Link from 'next/link';
import { useMemo } from 'react';
import { useAppStore } from '@/store';
import { unitStatusConfig, taskStatusConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import {
  Building2,
  CalendarCheck,
  Wrench,
  Home,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import type { UnitStatus, Task } from '@/types';
import { metricLabelCls, metricValueCls, sectionTitleCls, badgeCls, metaCls, emptyStateCls } from '@/components/ui/typography';

// Active bookings = currently hosting or upcoming (not checked-out / cancelled).
const ACTIVE_BOOKING_STATUSES = ['confirmed', 'checked_in'] as const;

// The three columns the operating company manages day-to-day. "New" folds in the
// freshly-created + assigned states; "In Progress" is work underway; "Completed"
// folds in completed + approved.
const TASK_COLUMNS: { key: 'new' | 'in_progress' | 'completed'; labelAr: string; statuses: Task['status'][] }[] = [
  { key: 'new', labelAr: 'جديدة', statuses: ['new', 'assigned'] },
  { key: 'in_progress', labelAr: 'قيد التنفيذ', statuses: ['in_progress'] },
  { key: 'completed', labelAr: 'مكتملة', statuses: ['completed', 'approved'] },
];

export default function OperatorOverview() {
  const { Forward } = useDirectionalIcons();
  const { properties, units, bookings, tasks } = useAppStore();
  const fmt = useFormat();

  // ---- Operational KPIs (all company-scoped by the API) -------------------
  const propertiesAssigned = properties.length;

  const activeBookings = useMemo(
    () =>
      bookings.filter((b) =>
        (ACTIVE_BOOKING_STATUSES as readonly string[]).includes(b.status),
      ).length,
    [bookings],
  );

  const pendingMaintenance = useMemo(
    () =>
      tasks.filter(
        (t) => t.type === 'maintenance' && t.status !== 'approved' && t.status !== 'completed',
      ).length,
    [tasks],
  );

  // Unit status breakdown for the "Unit Status Overview" widget.
  const unitStatusData = useMemo(() => {
    const counts: Record<UnitStatus, number> = {
      available: 0,
      occupied: 0,
      reserved: 0,
      cleaning: 0,
      maintenance: 0,
    };
    units.forEach((u) => {
      counts[u.status] = (counts[u.status] ?? 0) + 1;
    });
    return (Object.keys(counts) as UnitStatus[]).map((status) => ({
      status,
      count: counts[status],
      config: unitStatusConfig[status],
    }));
  }, [units]);

  // ---- Task Management board (New / In Progress / Completed) ---------------
  const tasksByColumn = useMemo(
    () =>
      TASK_COLUMNS.map((col) => ({
        ...col,
        items: tasks
          .filter((t) => col.statuses.includes(t.status))
          .sort((a, b) => (b.scheduledDate ?? '').localeCompare(a.scheduledDate ?? '')),
      })),
    [tasks],
  );

  const stats = [
    { title: 'العقارات المسندة للشركة', value: fmt.number(propertiesAssigned), icon: Building2 },
    { title: 'الحجوزات النشطة', value: fmt.number(activeBookings), icon: CalendarCheck },
    { title: 'مهام الصيانة المعلّقة', value: fmt.number(pendingMaintenance), icon: Wrench },
    { title: 'إجمالي الوحدات', value: fmt.number(units.length), icon: Home },
  ];

  return (
    <>
      {/* 1) Operational KPI widgets — no revenue / financial widgets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((card, idx) => (
          <div key={idx} className="lux-card lux-card-hover p-5">
            <div className="flex items-start justify-between">
              <div>
                <p className={metricLabelCls}>{card.title}</p>
                <p className={`${metricValueCls} text-[#2B2B2B] mt-1`}>{card.value}</p>
              </div>
              <div className="lux-icon-chip p-3">
                <card.icon size={22} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 4) Unit Status Overview */}
      <div className="lux-card p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>نظرة على حالة الوحدات</h2>
          <Link href="/properties" className="text-sm text-[#C49A6C] hover:underline">
            عرض العقارات
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
          {unitStatusData.map(({ status, count, config }) => (
            <div key={status} className={`${config.bg} rounded-xl p-4 text-center`}>
              <p className={`${metricValueCls} ${config.color}`}>{fmt.number(count)}</p>
              <p className={`text-xs font-normal leading-normal mt-1 ${config.color}`}>{config.labelAr}</p>
            </div>
          ))}
        </div>
      </div>

      {/* 3) Task Management board — replaces the "Latest Activities" section */}
      <div className="lux-card p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="lux-icon-chip w-9 h-9">
              <ClipboardList size={18} />
            </span>
            <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>إدارة المهام</h2>
          </div>
          <Link
            href="/tasks"
            className="text-sm text-[#C49A6C] hover:underline flex items-center gap-1"
          >
            إدارة كل المهام <Forward size={14} />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {tasksByColumn.map((col) => (
            <div key={col.key} className="bg-[#FAF7F2] rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <span
                  className={`${badgeCls} px-2.5 py-1 rounded-full ${taskStatusConfig[col.key].bg} ${taskStatusConfig[col.key].color}`}
                >
                  {col.labelAr}
                </span>
                <span className="text-sm font-bold text-[#2B2B2B]">{fmt.number(col.items.length)}</span>
              </div>

              {col.items.length === 0 ? (
                <p className={`${emptyStateCls} text-center py-6`}>لا توجد مهام</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {col.items.slice(0, 8).map((task) => (
                    <Link
                      key={task.id}
                      href="/tasks"
                      className="flex items-center gap-2.5 p-2.5 bg-white rounded-xl border border-[#F0EBE3] hover:border-[#C49A6C] transition-colors"
                    >
                      <span className="lux-icon-chip w-8 h-8 shrink-0">
                        {task.type === 'cleaning' ? (
                          <Sparkles size={15} />
                        ) : (
                          <Wrench size={15} />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#2B2B2B] truncate">{task.title}</p>
                        <p className={metaCls}>
                          {task.type === 'cleaning' ? 'تنظيف' : 'صيانة'}
                          {task.scheduledDate ? ` · ${fmt.dateShort(task.scheduledDate)}` : ''}
                        </p>
                      </div>
                    </Link>
                  ))}
                  {col.items.length > 8 && (
                    <Link
                      href="/tasks"
                      className="block text-center text-xs text-[#C49A6C] hover:underline pt-1"
                    >
                      +{fmt.number(col.items.length - 8)} أخرى
                    </Link>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
