import { motion, useReducedMotion } from 'motion/react';
import { Heart } from 'lucide-react';
import { cn } from '@/lib/utils';

const COVER_THEMES = [
  {
    bg: 'from-[#3b1520] via-[#280e16] to-[#17080d]',
    accent: 'text-amber-200',
    stroke: '#f3d08a',
    glow: 'bg-rose-500/20',
    seal: 'from-rose-700 to-rose-900',
    subtitle: 'Chapters of Gold & Rose',
  },
  {
    bg: 'from-[#162238] via-[#0f1729] to-[#080d18]',
    accent: 'text-amber-100',
    stroke: '#e8c987',
    glow: 'bg-sky-400/15',
    seal: 'from-amber-700 to-amber-900',
    subtitle: 'Starlit Moments & Memories',
  },
  {
    bg: 'from-[#1b2e24] via-[#122019] to-[#0a130e]',
    accent: 'text-amber-200',
    stroke: '#dfc07c',
    glow: 'bg-emerald-400/15',
    seal: 'from-rose-800 to-rose-950',
    subtitle: 'Pressed Leaves & Sunlight',
  },
  {
    bg: 'from-[#2e1b36] via-[#1f1225] to-[#120a16]',
    accent: 'text-rose-200',
    stroke: '#f0c4b8',
    glow: 'bg-fuchsia-400/15',
    seal: 'from-amber-700 to-rose-900',
    subtitle: 'Twilight Tales & Laughter',
  },
];

const SPARKLES = [
  { cx: 22, cy: 26, r: 1.4, delay: 0 },
  { cx: 78, cy: 20, r: 1.1, delay: 0.8 },
  { cx: 84, cy: 68, r: 1.5, delay: 1.4 },
  { cx: 18, cy: 74, r: 1.2, delay: 0.5 },
  { cx: 50, cy: 14, r: 1.6, delay: 1.1 },
];

export function YearBookAnimatedCover({
  year,
  count,
  title,
  subtitle,
  compact = false,
  className,
}: {
  year: number;
  count: number;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const seed = title
    ? title.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
    : Math.abs(year);
  const theme = COVER_THEMES[seed % COVER_THEMES.length];

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden bg-gradient-to-br select-none',
        theme.bg,
        className,
      )}
    >
      {/* Subtle linen/leather grain overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.22) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.35) 1px, transparent 0)',
          backgroundSize: '12px 12px',
          backgroundPosition: '0 0, 6px 6px',
        }}
      />

      {/* Breathing ambient center glow */}
      {!reducedMotion && (
        <motion.div
          aria-hidden="true"
          animate={{ scale: [1, 1.18, 1], opacity: [0.45, 0.75, 0.45] }}
          transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
          className={cn(
            'pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl',
            compact ? 'h-24 w-24' : 'h-64 w-64',
            theme.glow,
          )}
        />
      )}

      {/* Animated Gold-Foil SVG Filigree & Celestial Frame */}
      <svg
        viewBox="0 0 100 135"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        {/* Outer gold frame */}
        <motion.rect
          x="6"
          y="6"
          width="88"
          height="123"
          rx="3"
          fill="none"
          stroke={theme.stroke}
          strokeOpacity="0.45"
          strokeWidth="0.6"
          initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.4, ease: 'easeInOut' }}
        />
        {/* Inner filigree frame */}
        <motion.rect
          x="9.5"
          y="9.5"
          width="81"
          height="116"
          rx="2"
          fill="none"
          stroke={theme.stroke}
          strokeOpacity="0.25"
          strokeWidth="0.4"
          initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.6, delay: 0.2, ease: 'easeInOut' }}
        />

        {/* Delicate botanical/archival arcs */}
        <motion.path
          d="M 22 48 Q 50 28 78 48"
          fill="none"
          stroke={theme.stroke}
          strokeOpacity="0.4"
          strokeWidth="0.55"
          initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.2, delay: 0.3 }}
        />
        <motion.path
          d="M 22 87 Q 50 107 78 87"
          fill="none"
          stroke={theme.stroke}
          strokeOpacity="0.4"
          strokeWidth="0.55"
          initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.2, delay: 0.3 }}
        />

        {/* Twinkling starlight motes */}
        {SPARKLES.map((s, idx) => (
          <motion.circle
            key={idx}
            cx={s.cx}
            cy={s.cy}
            r={s.r}
            fill={theme.stroke}
            animate={
              reducedMotion
                ? { opacity: 0.55 }
                : { opacity: [0.2, 0.85, 0.2], scale: [0.85, 1.2, 0.85] }
            }
            transition={{
              duration: 3.2,
              delay: s.delay,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          />
        ))}
      </svg>

      {/* Left Spine Binding Shadow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-3.5 sm:w-5 bg-gradient-to-r from-black/75 via-white/15 to-transparent"
      />

      {/* Gold-foil light sweep */}
      {!reducedMotion && (
        <motion.div
          aria-hidden="true"
          animate={{ x: ['-140%', '180%'] }}
          transition={{ duration: 5, repeat: Infinity, repeatDelay: 3, ease: 'easeInOut' }}
          className="pointer-events-none absolute inset-y-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-amber-200/15 to-transparent"
        />
      )}

      {/* Centered Embossed Cover Emblem & Year */}
      <div
        className={cn(
          'relative z-10 flex h-full w-full flex-col items-center justify-center text-center',
          compact ? 'p-3 pl-4' : 'p-8 sm:p-10',
        )}
      >
        {/* Wax-Seal / Crest */}
        <div
          className={cn(
            'flex items-center justify-center rounded-full bg-gradient-to-br shadow-lg border border-amber-200/30',
            theme.seal,
            compact ? 'h-7 w-7 mb-2' : 'h-12 w-12 mb-4',
          )}
        >
          <Heart
            className={cn(
              'fill-amber-200/90 text-amber-200/90',
              compact ? 'h-3.5 w-3.5' : 'h-5 w-5',
            )}
          />
        </div>

        <div
          className={cn(
            'uppercase tracking-[0.25em] font-medium opacity-80',
            theme.accent,
            compact ? 'text-[8px]' : 'text-[11px]',
          )}
        >
          {title ? 'Album Keepsake' : `Volume · ${year}`}
        </div>

        <div
          className={cn(
            'font-romantic font-bold tracking-tight leading-none mt-1 max-w-full truncate px-1',
            theme.accent,
            compact
              ? title
                ? 'text-xl sm:text-2xl'
                : 'text-3xl sm:text-4xl'
              : title
                ? 'text-4xl sm:text-6xl'
                : 'text-6xl sm:text-8xl',
          )}
          style={{ textShadow: '0 2px 14px rgba(0,0,0,0.45)' }}
        >
          {title ?? year}
        </div>

        {!compact && (
          <p className="mt-3 font-romantic italic text-base sm:text-xl text-amber-100/85 max-w-xs">
            {subtitle || theme.subtitle}
          </p>
        )}

        <div
          className={cn(
            'mt-2 rounded-full border border-amber-200/25 bg-black/25 backdrop-blur-sm text-amber-100/90',
            compact ? 'px-2 py-0.5 text-[9px]' : 'mt-5 px-3.5 py-1 text-xs',
          )}
        >
          {count.toLocaleString()} {count === 1 ? 'memory' : 'memories'}
        </div>
      </div>
    </div>
  );
}
