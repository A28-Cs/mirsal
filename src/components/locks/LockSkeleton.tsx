'use client';

// LockSkeleton — loading placeholder shown while the store hasn't hydrated
// (see useAppStore's `hydrated` flag), shaped like the real page: 6 KPI
// cards + toolbar + a grid of lock cards, at the same radii and grid
// breakpoints, so the layout doesn't jump when data lands.

function Pulse({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-[20px] bg-muted ${className}`} />;
}

export default function LockSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-6" aria-hidden="true">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Pulse key={i} className="h-[88px]" />
        ))}
      </div>
      <Pulse className="h-[104px]" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Pulse key={i} className="h-52" />
        ))}
      </div>
    </div>
  );
}
