'use client';

// ProductSkeleton — loading placeholder shown while /api/products is in
// flight (see StorePageContent's `loading` state), shaped like the real
// page: 2 KPI tiles + category pill row + a grid of product cards, at the
// same radii and grid breakpoints, so the layout doesn't jump when data
// lands. Mirrors src/components/locks/LockSkeleton.tsx.

function Pulse({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-[20px] bg-muted ${className}`} />;
}

export default function ProductSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 2 }).map((_, i) => (
          <Pulse key={i} className="h-[88px]" />
        ))}
      </div>
      <Pulse className="h-11 rounded-full" />
      <div className="flex gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Pulse key={i} className="h-9 w-24 shrink-0 rounded-full" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Pulse key={i} className="h-96" />
        ))}
      </div>
    </div>
  );
}
