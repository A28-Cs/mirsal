'use client';

import { Users, UserPlus, Mail, LifeBuoy, Clock, CheckCircle2 } from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import SectionCard from '@/components/ui/SectionCard';
import { useAppStore } from '@/store';
import { useFormat } from '@/lib/time/useFormat';
import { PlatformStats } from '@/types';

interface Props {
  stats: PlatformStats;
}

export default function SupervisionDashboard({ stats }: Props) {
  const { users, notifications } = useAppStore();
  const fmt = useFormat();

  const activeUsers = users.filter((u) => u.isActive).length;
  const unreadNotifications = notifications.filter((n) => !n.isRead).length;

  const cards = [
    { title: 'المستخدمون النشطون', value: fmt.number(activeUsers), icon: Users, href: '/users' },
    { title: 'طلبات الاشتراك المعلقة', value: fmt.number(stats.pendingRequests), icon: UserPlus, href: '/onboarding' },
    { title: 'طلبات التواصل الجديدة', value: fmt.number(stats.newContactRequests ?? 0), icon: Mail, href: '/contact-requests' },
    { title: 'تذاكر الدعم المفتوحة', value: fmt.number(stats.openSupportTickets ?? 0), icon: LifeBuoy, href: '/support' },
    { title: 'طلبات تمديد التجربة', value: fmt.number(stats.pendingTrialExtensions ?? 0), icon: Clock, href: '/onboarding' },
    { title: 'الإشعارات غير المقروءة', value: fmt.number(unreadNotifications), icon: CheckCircle2, href: '/support' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">لوحة تحكم الإشراف</h1>
        <p className="text-sm text-muted-foreground mt-1">المستخدمون، طلبات الاشتراك والتواصل، الدعم الفني، الإعدادات</p>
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

      <SectionCard title="حالة المستخدمين بالأدوار">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4">
          {(
            [
              { role: 'admin', label: 'الإدارة', color: 'bg-red-100 text-red-700' },
              { role: 'operator', label: 'شركات التشغيل', color: 'bg-blue-100 text-blue-700' },
              { role: 'owner', label: 'الملاك', color: 'bg-purple-100 text-purple-700' },
            ] as const
          ).map(({ role, label, color }) => (
            <div key={role} className={`${color} rounded-xl p-4`}>
              <p className="text-2xl font-bold">
                {fmt.number(users.filter((u) => u.role === role && u.isActive).length)}
              </p>
              <p className="text-sm font-medium mt-1">{label}</p>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}
