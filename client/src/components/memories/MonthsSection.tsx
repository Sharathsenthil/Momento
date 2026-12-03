import { MemoryGridSection } from './MemoryGridSection';
import type { MemoryCardData } from './types';

export function MonthsSection({
  memories,
  onOpen,
}: {
  memories: MemoryCardData[];
  onOpen: (memory: MemoryCardData) => void;
}) {
  return (
    <MemoryGridSection
      title="Months to Revisit"
      description="Months with plenty of moments worth another look."
      memories={memories}
      variant="compact"
      gridClassName="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"
      pageSize={8}
      onOpen={onOpen}
    />
  );
}
