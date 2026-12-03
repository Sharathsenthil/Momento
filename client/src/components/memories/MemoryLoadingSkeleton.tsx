// Mirrors the real layout (same aspect ratios and grid) so nothing jumps when data arrives.
export function MemoryLoadingSkeleton() {
  return (
    <div className="space-y-12 sm:space-y-16" aria-busy="true" aria-label="Loading memories">
      <div className="space-y-3">
        <div className="h-10 w-56 animate-pulse rounded-lg bg-muted sm:h-12" />
        <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted" />
      </div>
      <div className="grid overflow-hidden rounded-3xl border lg:grid-cols-5">
        <div className="aspect-[4/3] animate-pulse bg-muted lg:col-span-3 lg:aspect-auto lg:min-h-[440px]" />
        <div className="space-y-4 p-6 sm:p-8 lg:col-span-2 lg:p-10">
          <div className="h-3 w-40 animate-pulse rounded bg-muted" />
          <div className="h-9 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-60 max-w-full animate-pulse rounded bg-muted" />
        </div>
      </div>
      <div className="space-y-5">
        <div className="h-8 w-32 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-muted sm:rounded-3xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
