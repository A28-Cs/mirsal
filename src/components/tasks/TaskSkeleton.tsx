'use client';

// TaskSkeleton — loading placeholder for /tasks shown while the store hasn't
// hydrated yet (see useAppStore's `hydrated` flag), replacing the previous
// bare loading screen with a shape that matches the redesigned page:
// summary cards + toolbar + a 3-column board of pulsing cards.

function Pulse({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-muted ${className}`} />;
}

export default function TaskSkeleton() {
  return (
    <div className="space-y-8" aria-hidden="true">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Pulse key={i} className="h-20" />
        ))}
      </div>
      <Pulse className="h-11 rounded-md" />
      <div className="grid gap-6 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, col) => (
          <div key={col} className="space-y-3">
            <Pulse className="h-6 w-32 rounded-md" />
            {Array.from({ length: 3 }).map((_, card) => (
              <Pulse key={card} className="h-40" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
