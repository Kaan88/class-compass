/**
 * Shared drawing helpers for theme art (mascot poses, scenes). Original simple SVG, coloured only with
 * semantic tokens, so every theme's art follows its palette and passes the raw-colour lint.
 * Nothing here is interactive or carries meaning on its own: all art is decorative (aria-hidden by
 * its wrapper) and never contains text.
 */
import { createContext, useContext, type ComponentType, type ReactNode } from 'react';
import type { ColorToken, MascotProps } from './types.ts';

export const tok = (t: ColorToken) => `var(--cc-${t})`;

/**
 * One mascot everywhere (S17a, D-166): the mascot of the theme that is drawing an illustration.
 * `ThemeIllustration` provides the active theme's mascot, so an imported package that keeps a built-in
 * theme's illustrations shows its own mascot in them instead of the built-in one.
 */
export const MascotContext = createContext<ComponentType<MascotProps> | null>(null);

/**
 * The mascot a built-in illustration draws: the one from `MascotContext`, else `fallback` (the theme's
 * own mascot, e.g. in the catalogue where nothing provides one).
 */
export function mascotSlot(fallback: ComponentType<MascotProps>): ComponentType<MascotProps> {
  return function ThemeMascotSlot({ pose }: MascotProps) {
    const Active = useContext(MascotContext) ?? fallback;
    return <Active pose={pose} />;
  };
}

type Pt = readonly [number, number];

export function Sparkles({ points, size = 4 }: { points: readonly Pt[]; size?: number }) {
  return (
    <g fill={tok('mascot-accent')}>
      {points.map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y - size} L${x + size * 0.35} ${y - size * 0.35} L${x + size} ${y} L${x + size * 0.35} ${y + size * 0.35} L${x} ${y + size} L${x - size * 0.35} ${y + size * 0.35} L${x - size} ${y} L${x - size * 0.35} ${y - size * 0.35} Z`} />
      ))}
    </g>
  );
}

/** A handful of static confetti pieces (they never blink; motion comes only from the theme's one-shot animation). */
export function Confetti({ x, y, w }: { x: number; y: number; w: number }) {
  const colours: ColorToken[] = ['deco-1', 'deco-2', 'deco-3', 'mascot-accent'];
  const pieces = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ cx: x + ((i * 37) % 100) * (w / 100), cy: y + ((i * 53) % 23), r: (i * 29) % 60, c: colours[i % colours.length]! }));
  return (
    <g>
      {pieces.map((p, i) => (
        <rect key={i} x={p.cx} y={p.cy} width="5" height="3" rx="1" fill={tok(p.c)} transform={`rotate(${p.r} ${p.cx} ${p.cy})`} />
      ))}
    </g>
  );
}

/** Rounded sky + ground backdrop for a 200×140 illustration. */
export function Scene({ children, ground = 104 }: { children: ReactNode; ground?: number }) {
  return (
    <g>
      <rect x="4" y="4" width="192" height="132" rx="18" fill={tok('art-sky')} />
      <path d={`M4 ${ground} Q60 ${ground - 12} 110 ${ground - 2} T196 ${ground - 6} V118 a18 18 0 0 1 -18 18 H22 a18 18 0 0 1 -18 -18 Z`} fill={tok('art-ground')} />
      {children}
    </g>
  );
}

/** Place 100×100 mascot content at (x, y) with a scale. */
export const Place = ({ x, y, s, children }: { x: number; y: number; s: number; children: ReactNode }) => <g transform={`translate(${x} ${y}) scale(${s})`}>{children}</g>;

export function Moon({ x, y, r = 12 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={tok('art-light')} />
      <circle cx={x + r * 0.45} cy={y - r * 0.3} r={r * 0.85} fill={tok('art-sky')} />
    </g>
  );
}

export function Sun({ x, y, r = 14 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r + 6} fill={tok('art-light')} />
      <circle cx={x} cy={y} r={r} fill={tok('deco-2')} />
    </g>
  );
}

export function Stars({ points }: { points: readonly Pt[] }) {
  return (
    <g fill={tok('art-light')}>
      {points.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.8" />
      ))}
    </g>
  );
}
