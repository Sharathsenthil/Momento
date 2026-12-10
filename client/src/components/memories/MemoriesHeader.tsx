export function MemoriesHeader({
  spaceName,
  totalPhotos,
  yearsCount,
}: {
  spaceName?: string | null;
  totalPhotos?: number;
  yearsCount?: number;
}) {
  const hasStats = Boolean(totalPhotos && yearsCount);
  return (
    <header className="space-y-2">
      {spaceName && (
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-terracotta">
          Shared space · {spaceName}
        </p>
      )}
      <h1 className="font-romantic text-5xl sm:text-6xl font-semibold tracking-tight">Memories</h1>
      <p className="font-romantic italic text-lg sm:text-xl text-muted-foreground max-w-xl">
        {hasStats
          ? `${totalPhotos!.toLocaleString()} cherished moments across ${yearsCount} ${yearsCount === 1 ? 'year' : 'years'}, ready to relive.`
          : 'Moments worth coming back to, again and again.'}
      </p>
    </header>
  );
}
