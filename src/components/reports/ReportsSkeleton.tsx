'use client';

// ReportsSkeleton — shown until the store has hydrated. Mirrors the overview
// layout (header, period bar, 5 KPIs, 2:1 chart row, table) so nothing
// jumps when real content lands.

export default function ReportsSkeleton() {
  const block = 'animate-pulse rounded-2xl bg-muted/70';
  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 lg:px-6" aria-busy="true" aria-label="جارٍ تحميل التقارير">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className={`${block} h-7 w-48`} />
          <div className={`${block} h-4 w-72`} />
        </div>
        <div className={`${block} h-10 w-36 rounded-full`} />
      </div>
      <div className={`${block} h-12 w-full`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className={`${block} h-28`} />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className={`${block} h-[340px] lg:col-span-2`} />
        <div className={`${block} h-[340px]`} />
      </div>
      <div className={`${block} h-64`} />
    </div>
  );
}
