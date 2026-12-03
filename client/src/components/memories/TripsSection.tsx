import { MemoryGridSection } from './MemoryGridSection';
import type { MemoryCardData } from './types';

// Only places other than your most-photographed ("home") city, taken from real photo GPS data.
export function TripsSection({
  memories,
  onOpen,
}: {
  memories: MemoryCardData[];
  onOpen: (memory: MemoryCardData) => void;
}) {
  return (
    <MemoryGridSection
      title="Places You Explored"
      description="Trips and getaways, from where your photos were taken."
      memories={memories}
      variant="landscape"
      gridClassName="grid-cols-2 lg:grid-cols-3"
      pageSize={6}
      onOpen={onOpen}
      featureFirstOnMobile
    />
  );
}
