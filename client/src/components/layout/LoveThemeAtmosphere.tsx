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

// ---- Sakura tree (static SVG, generated once with a seeded RNG so it never changes between renders) ----
let seed = 7;
const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

// [centreX, centreY, spread, count] following the branch tips
const CLUMPS: Array<[number, number, number, number]> = [
  [780, 240, 120, 14], [520, 80, 110, 12], [700, 205, 100, 12], [400, 200, 90, 9], [240, 165, 80, 8],
  [940, 340, 110, 12], [730, 405, 90, 9], [10, 285, 70, 7], [90, 395, 80, 8], [560, 150, 90, 9],
  [330, 330, 70, 6], [640, 290, 80, 8], [160, 445, 60, 5],
];
// three tones = anime-style cel shading: deep, mid, highlight
const TONES = [
  { id: 'sk-deep', scale: 1, dy: 0, spread: 1 },
  { id: 'sk-mid', scale: 0.82, dy: -6, spread: 0.85 },
  { id: 'sk-hi', scale: 0.6, dy: -12, spread: 0.85 },
];
const BLOSSOMS = TONES.flatMap((tone, li) =>
  CLUMPS.flatMap(([cx, cy, sp, n]) =>
    Array.from({ length: n }, () => {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * sp * tone.spread;
      const x = cx + Math.cos(a) * r * 1.25;
      const y = cy + Math.sin(a) * r * 0.8 + tone.dy * li;
      const size = (16 + rnd() * 22) * tone.scale;
      return { tone: tone.id, x, y, size, rot: Math.floor(rnd() * 360) };
    }),
  ),
);
const GROUND_PETALS = Array.from({ length: 40 }, () => ({
  x: rnd() * 1000 - 20,
  y: 868 + rnd() * 28,
  rx: 4 + rnd() * 3,
  ry: 2 + rnd() * 1.5,
  rot: Math.floor(rnd() * 180),
  light: rnd() > 0.5,
}));
const FALLING_PETALS = Array.from({ length: 10 }, (_, i) => ({
  left: `${(i * 5.7 + rnd() * 4).toFixed(1)}%`,
  duration: 11 + rnd() * 9,
  delay: -rnd() * 20,
  scale: 0.7 + rnd() * 0.8,
  // Mobile gets only every other petal
  mobileHidden: i % 2 === 1,
}));

function SakuraTree() {
  return (
    <div
      aria-hidden="true"
      className="love-sakura-tree pointer-events-none absolute bottom-0 left-0 hidden h-[min(62vh,560px)] md:block opacity-85"
    >
      <div className="absolute inset-0 -z-10 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(251,207,232,0.4), transparent)' }} />
      <svg viewBox="-80 -60 1180 960" className="h-full w-auto overflow-visible" role="presentation">
        <defs>
          <linearGradient id="sk-trunk" x1="0" x2="1">
            <stop offset="0" stopColor="#2b1a22" />
            <stop offset=".55" stopColor="#5b3a45" />
            <stop offset="1" stopColor="#8a5e66" />
          </linearGradient>
          <radialGradient id="sk-hi-g" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#fff2f6" /><stop offset=".45" stopColor="#ffc2d4" /><stop offset="1" stopColor="#f58fb0" />
          </radialGradient>
          <radialGradient id="sk-mid-g" cx="40%" cy="35%" r="75%">
            <stop offset="0" stopColor="#ffd2e0" /><stop offset=".6" stopColor="#f79dbb" /><stop offset="1" stopColor="#e0709b" />
          </radialGradient>
          <radialGradient id="sk-deep-g" cx="40%" cy="35%" r="80%">
            <stop offset="0" stopColor="#f48db0" /><stop offset="1" stopColor="#c85585" />
          </radialGradient>
          {/* One five-petal blossom per tone, reused with <use> to keep the DOM small */}
          {(['hi', 'mid', 'deep'] as const).map((t) => (
            <g key={t} id={`sk-${t}`}>
              {[0, 72, 144, 216, 288].map((a) => (
                <ellipse key={a} cx="0" cy="-0.45" rx="0.42" ry="0.55" fill={`url(#sk-${t}-g)`} transform={`rotate(${a})`} />
              ))}
              {t === 'hi' && <circle r="0.14" fill="#ffe9a8" />}
            </g>
          ))}
        </defs>

        <path
          d="M150 900 C170 850 205 835 215 780 C225 710 195 650 215 585 C232 530 275 505 300 455 C318 420 322 385 340 350 L362 358 C350 395 352 430 335 470 C312 530 268 548 252 600 C238 655 268 715 262 778 C258 835 300 858 330 900Z"
          fill="url(#sk-trunk)"
        />
        <path d="M236 800 C240 740 218 690 232 630 C244 585 282 560 300 505" stroke="#b98a8f" strokeWidth="3" fill="none" opacity=".5" strokeLinecap="round" />
        <g stroke="url(#sk-trunk)" fill="none" strokeLinecap="round">
          <path d="M300 470 C380 440 470 420 570 360 C640 318 700 300 780 240" strokeWidth="20" />
          <path d="M330 400 C300 330 330 260 400 205 C450 168 470 120 520 80" strokeWidth="16" />
          <path d="M290 500 C230 470 160 450 90 395 C50 365 30 320 10 280" strokeWidth="16" />
          <path d="M470 415 C540 430 640 450 730 410 C800 378 860 380 940 340" strokeWidth="12" />
          <path d="M560 365 C590 300 640 250 700 205" strokeWidth="9" />
          <path d="M400 205 C350 190 290 200 240 160" strokeWidth="8" />
          <path d="M640 320 C680 360 720 370 770 360" strokeWidth="7" />
        </g>

        {BLOSSOMS.map((b, i) => (
          <use
            key={i}
            href={`#${b.tone}`}
            transform={`translate(${b.x.toFixed(1)} ${b.y.toFixed(1)}) rotate(${b.rot}) scale(${b.size.toFixed(1)})`}
          />
        ))}

        {GROUND_PETALS.map((p, i) => (
          <ellipse
            key={i}
            cx={p.x}
            cy={p.y}
            rx={p.rx}
            ry={p.ry}
            fill={p.light ? '#ffd1de' : '#ffb3ca'}
            opacity=".85"
            transform={`rotate(${p.rot} ${p.x} ${p.y})`}
          />
        ))}
      </svg>
    </div>
  );
}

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

      {/* Sakura tree (bottom-left, desktop only) with falling petals */}
      <SakuraTree />
      {FALLING_PETALS.map((p, idx) => (
        <span
          key={`petal-${idx}`}
          className={cn('love-petal absolute top-0', p.mobileHidden && 'hidden sm:block')}
          style={{
            left: p.left,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            scale: String(p.scale),
          }}
        />
      ))}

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
