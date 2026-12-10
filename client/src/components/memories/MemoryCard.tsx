import { memo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ThumbImage } from '@/components/media/ThumbImage';
import { cn } from '@/lib/utils';
import type { MemoryCardData } from './types';

export type MemoryCardVariant = 'portrait' | 'landscape' | 'compact';

// Fixed aspect ratios reserve layout space so the page never shifts as covers load.
const ASPECT: Record<MemoryCardVariant, string> = {
  portrait: 'aspect-[4/5]',
  landscape: 'aspect-[4/3]',
  compact: 'aspect-[5/4]',
};

export const MemoryCard = memo(function MemoryCard({
  memory,
  variant = 'portrait',
  onOpen,
  className,
}: {
  memory: MemoryCardData;
  variant?: MemoryCardVariant;
  onOpen: (memory: MemoryCardData) => void;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.button
      type="button"
      onClick={() => onOpen(memory)}
      aria-label={`Play memory: ${memory.title}, ${memory.subtitle}`}
      whileHover={reducedMotion ? undefined : { y: -4, scale: 1.015 }}
      whileTap={reducedMotion ? undefined : { scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      className={cn(
        'group relative block w-full overflow-hidden rounded-2xl sm:rounded-3xl bg-muted text-left shadow-sm hover:romantic-glow transition-shadow',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        ASPECT[variant],
        className,
      )}
    >
      {/* Existing 480 px WebP grid thumbnail, never the full-resolution file */}
      <ThumbImage
        mediaId={memory.coverId}
        alt=""
        className="absolute inset-0 h-full w-full object-cover md:transition-transform md:duration-700 md:group-hover:scale-[1.06]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 p-3.5 sm:p-5 text-white">
        <div
          className={cn(
            'font-romantic font-semibold tracking-tight leading-tight',
            variant === 'compact' ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl',
          )}
        >
          {memory.title}
        </div>
        <div className="mt-0.5 text-xs sm:text-sm text-white/80">{memory.subtitle}</div>
      </div>
    </motion.button>
  );
});
