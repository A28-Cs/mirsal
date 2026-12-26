'use client';

import { ClipboardList, Wrench, RefreshCw, Lock, Zap, AlertTriangle } from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { PlatformStats } from '@/types';

interface Props {
  stats: PlatformStats;
}

export default function OperationsDashboard({ stats }: Props) {
  const { tasks } = useAppStore();
  const fmt = useFormat();

  // TaskStatus has no "cancelled"/"pending" state (see src/types/index.ts) —
  // 'new' is the "not yet assigned" status ("بانتظار التعيين").
  const openTasks = tasks.filter((t) => !['completed', 'approved'].includes(t.status));
  const pendingTasks = openTasks.filter((t) => t.status === 'new').length;
  const inProgressTasks = openTasks.filter((t) => t.status === 'in_progress').length;
  const urgentTasks = openTasks.filter((t) => t.priority === 'urgent').length;

  const maintenanceTasks = tasks.filter(
    (t) => t.type === 'maintenance' && !['completed', 'approved'].includes(t.status),
  );

  const cards = [
    { title: 'المهام المفتوحة', value: fmt.number(stats.openTasks ?? openTasks.length), icon: ClipboardList, href: '/tasks' },
    { title: 'طلبات الصيانة العاجلة', value: fmt.number(stats.urgentMaintenance ?? urgentTasks), icon: AlertTriangle, href: '/tasks?type=maintenance', hint: 'عاجلة' },
    { title: 'قيد التنفيذ', value: fmt.number(inProgressTasks), icon: Wrench, href: '/tasks' },
    { title: 'بانتظار التعيين', value: fmt.number(pendingTasks), icon: ClipboardList, href: '/tasks' },
    { title: 'تزامن القنوات', value: '—', icon: RefreshCw, href: '/channels' },
    { title: 'الأقفال الذكية', value: '—', icon: Lock, href: '/locks' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">لوحة تحكم التشغيل</h1>
        <p className="text-sm text-muted-foreground mt-1">المهام، الصيانة، القنوات، الأقفال الذكية، الأتمتة</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => (
          <StatCard
            key={card.title}
            label={card.title}
            value={card.value}
            icon={card.icon}
            tone="gold"
            hint={card.hint}
          />
        ))}
      </div>

      {maintenanceTasks.length > 0 && (
        <SectionCard title="طلبات الصيانة المفتوحة">
          <div className="divide-y divide-border">
            {maintenanceTasks.slice(0, 8).map((t) => (
              <div key={t.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium">{t.title}</p>
                  <p className="text-xs text-muted-foreground">{t.scheduledDate}</p>
                </div>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    t.priority === 'urgent'
                      ? 'bg-red-100 text-red-700'
                      : t.priority === 'high'
                      ? 'bg-orange-100 text-orange-700'
                      : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {t.priority === 'urgent' ? 'عاجل' : t.priority === 'high' ? 'مرتفع' : 'عادي'}
                </span>
              </div>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
