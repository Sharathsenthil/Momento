import { motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

const FLOATING_HEARTS = [
  { left: '6%', size: 14, color: 'text-rose-500/35 fill-rose-500/25', duration: 15, delay: 0, drift: 18 },
  { left: '14%', size: 11, color: 'text-amber-500/40 fill-amber-400/30', duration: 18, delay: 2.5, drift: -14 },
  { left: '24%', size: 16, color: 'text-red-500/30 fill-red-500/20', duration: 16, delay: 5, drift: 22 },
  { left: '36%', size: 12, color: 'text-rose-400/35 fill-rose-400/25', duration: 20, delay: 1.2, drift: -16 },
  { left: '48%', size: 13, color: 'text-amber-600/35 fill-amber-500/25', duration: 17, delay: 4.2, drift: 15 },
  { left: '61%', size: 15, color: 'text-rose-600/30 fill-rose-600/20', duration: 19, delay: 0.8, drift: -20 },
  { left: '72%', size: 11, color: 'text-orange-400/40 fill-orange-400/25', duration: 16, delay: 3.6, drift: 16 },
  { left: '83%', size: 14, color: 'text-red-400/35 fill-red-400/25', duration: 21, delay: 6.1, drift: -18 },
  { left: '92%', size: 12, color: 'text-amber-500/35 fill-amber-500/25', duration: 17, delay: 2.0, drift: 12 },
];

export function LoveThemeAtmosphere({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();

  if (!active || reducedMotion) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Subtle warm candlelight drifting orbs */}
      <motion.div
        animate={{ scale: [1, 1.12, 1], opacity: [0.35, 0.55, 0.35] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -top-24 -left-24 h-80 w-80 rounded-full bg-rose-300/25 blur-3xl"
      />
      <motion.div
        animate={{ scale: [1.08, 0.96, 1.08], opacity: [0.3, 0.5, 0.3] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-amber-300/25 blur-3xl"
      />

      {/* Multi-colored floating hearts (rose, crimson, gold, coral) */}
      {FLOATING_HEARTS.map((h, idx) => (
        <motion.div
          key={idx}
          initial={{ y: '105vh', x: 0, opacity: 0, rotate: -10 }}
          animate={{
            y: '-10vh',
            x: [0, h.drift, -h.drift * 0.5, h.drift * 0.4, 0],
            opacity: [0, 0.85, 0.85, 0.6, 0],
            rotate: [-10, 12, -8, 10, -6],
          }}
          transition={{
            duration: h.duration,
            delay: h.delay,
            repeat: Infinity,
            ease: 'linear',
          }}
          style={{ left: h.left }}
          className="absolute top-0"
        >
          <Heart className={cn(h.color)} style={{ width: h.size, height: h.size }} />
        </motion.div>
      ))}
    </div>
  );
}
