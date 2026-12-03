import { MemoryGridSection } from './MemoryGridSection';
import type { MemoryCardData } from './types';

export function YearsSection({
  memories,
  onOpen,
}: {
  memories: MemoryCardData[];
  onOpen: (memory: MemoryCardData) => void;
}) {
  return (
    <MemoryGridSection
      title="Years"
      description="Each year, gathered into a story."
      memories={memories}
      variant="portrait"
      gridClassName="grid-cols-2 lg:grid-cols-4"
      pageSize={8}
      onOpen={onOpen}
    />
  );
}
