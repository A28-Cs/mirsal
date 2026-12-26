'use client';

import { Building2, CalendarDays, TrendingUp } from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { PlatformStats } from '@/types';

interface Props {
  stats: PlatformStats;
}

export default function ManagementDashboard({ stats }: Props) {
  const { bookings, units } = useAppStore();
  const fmt = useFormat();

  const activeBookings = bookings.filter(
    (b) => b.status === 'confirmed' || b.status === 'checked_in',
  ).length;

  const occupancyRate =
    units.length > 0
      ? Math.round((units.filter((u) => u.status === 'occupied' || u.status === 'reserved').length / units.length) * 100)
      : 0;

  const cards = [
    { title: 'شركات التشغيل', value: fmt.number(stats.companiesByType?.operator ?? 0), icon: Building2, href: '/clients' },
    { title: 'العقارات', value: fmt.number(stats.totalProperties), icon: Building2, href: '/properties' },
    { title: 'الحجوزات النشطة', value: fmt.number(activeBookings), icon: CalendarDays, href: '/bookings' },
    { title: 'نسبة الإشغال', value: `${fmt.number(occupancyRate)}%`, icon: TrendingUp, href: '/units' },
    { title: 'إجمالي الوحدات', value: fmt.number(stats.totalUnits), icon: Building2, href: '/units' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">لوحة تحكم الإدارة</h1>
        <p className="text-sm text-muted-foreground mt-1">شركات التشغيل، الحجوزات، العقارات، الوحدات</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map((card) => (
          <StatCard
            key={card.title}
            label={card.title}
            value={card.value}
            icon={card.icon}
            tone="gold"
          />
        ))}
      </div>

      <SectionCard title="حالة الشركات">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4">
          {(
            [
              { key: 'active', label: 'نشطة', color: 'bg-emerald-100 text-emerald-700' },
              { key: 'pending', label: 'قيد المراجعة', color: 'bg-yellow-100 text-yellow-700' },
              { key: 'awaiting_payment', label: 'تنتظر الدفع', color: 'bg-blue-100 text-blue-700' },
              { key: 'suspended', label: 'معلقة', color: 'bg-red-100 text-red-700' },
            ] as const
          ).map(({ key, label, color }) => (
            <div key={key} className={`${color} rounded-xl p-4`}>
              <p className="text-2xl font-bold">{fmt.number(stats.companiesByStatus?.[key] ?? 0)}</p>
              <p className="text-sm font-medium mt-1">{label}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
