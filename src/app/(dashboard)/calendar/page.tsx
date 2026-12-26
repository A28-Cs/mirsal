'use client';

import { CalendarCheck } from 'lucide-react';
import OperationalCalendar from '@/components/dashboard/OperationalCalendar';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';

// Operational Calendar page — aggregates cleaning + maintenance tasks into a
// visual Day/Week/Month calendar with category filtering and click-to-detail.
export default function CalendarPage() {
  return (
    <RouteGuard>
      <div className="space-y-6 animate-fade-in">
        <PageHero
          badge="جدول التشغيل"
          badgeIcon={CalendarCheck}
          title="التقويم التشغيلي"
          description="عرض مرئي لجميع مهام التشغيل (التنظيف والصيانة) على تقويم يومي/أسبوعي/شهري — انقر على أي مهمة لعرض تفاصيلها."
        />
        <OperationalCalendar />
      </div>
    </RouteGuard>
  );
}
