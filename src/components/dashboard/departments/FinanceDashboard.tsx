'use client';

import { DollarSign, CreditCard, TrendingUp, Package, Users, BarChart3 } from 'lucide-react';
import StatCard from '@/components/ui/StatCard';
import AccountRevenueTable from '@/components/dashboard/AccountRevenueTable';
import AdminOverview from '@/components/dashboard/AdminOverview';
import { useFormat } from '@/lib/time/useFormat';
import { PlatformStats } from '@/types';

interface Props {
  stats: PlatformStats;
}

export default function FinanceDashboard({ stats }: Props) {
  const fmt = useFormat();

  const cards = [
    { title: 'الإيراد الشهري المتكرر', value: `${fmt.money(stats.mrr)}`, icon: DollarSign, href: '/financial' },
    { title: 'محصّل هذا الشهر', value: `${fmt.money(stats.subscriptionRevenueThisMonth)}`, icon: CreditCard, href: '/payment-logs' },
    { title: 'إجمالي المحصّل', value: `${fmt.money(stats.subscriptionRevenueTotal)}`, icon: TrendingUp, href: '/financial' },
    { title: 'الحسابات النشطة', value: fmt.number(stats.activeCompanies), icon: Users, href: '/plans' },
    { title: 'الطلبات المعلقة للدفع', value: fmt.number(stats.awaitingPayment), icon: Package, href: '/onboarding' },
    { title: 'الباقات النشطة', value: fmt.number(stats.planDistribution?.length ?? 0), icon: BarChart3, href: '/plans' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold">لوحة تحكم الحسابات والمالية</h1>
        <p className="text-sm text-muted-foreground mt-1">التقارير المالية، المدفوعات، الباقات، مبيعات الموظفين</p>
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

      {/* توزيع الباقات والإيراد — AdminOverview موجود ومش مستخدم في أي مكان تاني */}
      <AdminOverview />

      {/* جدول الإيراد لكل حساب */}
      <AccountRevenueTable />
    </div>
  );
}
