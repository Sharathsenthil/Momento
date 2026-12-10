import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

const BURST_PARTICLES = [
  { x: -18, y: -26, scale: 0.7, delay: 0 },
  { x: 16, y: -28, scale: 0.8, delay: 0.04 },
  { x: -26, y: -10, scale: 0.55, delay: 0.06 },
  { x: 24, y: -12, scale: 0.65, delay: 0.03 },
  { x: 0, y: -34, scale: 0.85, delay: 0.02 },
  { x: -8, y: -20, scale: 0.5, delay: 0.08 },
];

export function HeartBurstButton({
  isFavorite,
  onToggle,
  className,
  iconClassName,
  ariaLabel = 'Favorite',
}: {
  isFavorite: boolean;
  onToggle: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  iconClassName?: string;
  ariaLabel?: string;
}) {
  const reducedMotion = useReducedMotion();
  const [burstKey, setBurstKey] = useState(0);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!isFavorite && !reducedMotion) {
      setBurstKey((k) => k + 1);
    }
    onToggle(e);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={ariaLabel}
      aria-pressed={isFavorite}
      className={cn(
        'relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 transition-colors',
        className,
      )}
    >
      {/* Floating mini hearts burst */}
      <AnimatePresence>
        {burstKey > 0 && !reducedMotion && (
          <span key={burstKey} aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            {BURST_PARTICLES.map((p, idx) => (
              <motion.span
                key={idx}
                initial={{ opacity: 1, x: 0, y: 0, scale: 0.2 }}
                animate={{ opacity: 0, x: p.x, y: p.y, scale: p.scale }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.65, delay: p.delay, ease: [0.22, 1, 0.36, 1] }}
                className="absolute text-rose-400"
              >
                <Heart className="h-3 w-3 fill-rose-500 text-rose-500" />
              </motion.span>
            ))}
          </span>
        )}
      </AnimatePresence>

      <motion.span
        animate={
          isFavorite && !reducedMotion
            ? { scale: [1, 1.32, 0.92, 1.08, 1] }
            : { scale: 1 }
        }
        transition={{ duration: 0.42, ease: 'easeOut' }}
        className="flex items-center justify-center"
      >
        <Heart
          aria-hidden="true"
          className={cn(
            'transition-colors duration-200',
            isFavorite ? 'fill-rose-500 text-rose-500 drop-shadow-[0_0_8px_rgba(244,63,94,0.65)]' : 'text-current',
            iconClassName,
          )}
        />
      </motion.span>
    </button>
  );
}
