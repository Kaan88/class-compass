/**
 * The picture slot table (S56a, D-320; THM-7): every slot has a kind, a stored size, a byte limit and a
 * level, and the numbers are the Theming 2 brief's section 4.2 exactly (a change needs a line in D-320).
 * Also the frame vocabulary's limits (`frame.ts`) and the level order. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { BOX_KEYS } from '../../src/shared/classroomLayout.ts';
import { OUTLINE_EDGES, OUTLINE_LIMITS, OUTLINE_TRIMS, outlineProblems, ThemeOutlineSchema, type ThemeOutline } from '../../src/shared/themePackage/frame.ts';
import { MASCOT_POSES } from '../../src/shared/themePackage/tokens.ts';
import {
  DECO_LEVELS,
  drawsAt,
  ILLUSTRATION_POSE_FALLBACK,
  ILLUSTRATION_SLOTS,
  minLevel,
  PICTURE_BUDGETS,
  PICTURE_SLOTS,
  SINGLE_PICTURE_SLOTS,
  SLOTS,
  SPRITE_SLOTS,
  type PictureSlot,
} from '../../src/shared/themePackage/slots.ts';

const KB = 1024;

/** Brief 4.2, written out again by hand: [kind, w, h, max KB, level, count?]. */
const TABLE: Record<PictureSlot, [string, number, number, number, string, number?]> = {
  'mascot.idle': ['cutout', 512, 512, 64, 'balanced'],
  'mascot.cheer': ['cutout', 512, 512, 64, 'balanced'],
  'mascot.thinking': ['cutout', 512, 512, 64, 'balanced'],
  'mascot.celebrate': ['cutout', 512, 512, 64, 'balanced'],
  'mascot.sleepy': ['cutout', 512, 512, 64, 'balanced'],
  'illustration.lockScreen': ['cutout', 560, 560, 96, 'balanced'],
  'illustration.emptyState': ['cutout', 560, 560, 96, 'balanced'],
  'illustration.threshold': ['cutout', 560, 560, 96, 'balanced'],
  'illustration.startLesson': ['cutout', 560, 560, 96, 'balanced'],
  'illustration.endLesson': ['cutout', 560, 560, 96, 'balanced'],
  'illustration.celebration': ['cutout', 560, 560, 96, 'balanced'],
  'scene.back': ['cover', 1920, 879, 400, 'balanced'],
  'scene.strip': ['cover', 960, 440, 60, 'balanced'],
  pattern: ['tile', 512, 512, 64, 'calm'],
  texture: ['tile', 512, 512, 64, 'full'],
  topBand: ['cover', 3072, 180, 64, 'full'],
  'counter.empty': ['cutout', 128, 128, 12, 'full'],
  'counter.filled': ['cutout', 128, 128, 12, 'full'],
  'frame.cornerAccent': ['cutout', 192, 192, 24, 'balanced'],
  'ambient.sprites': ['cutout', 96, 96, 8, 'full', 4],
  'celebration.sprites': ['cutout', 128, 128, 12, 'balanced', 6],
};

describe('picture slot table (S56a, D-320; THM-7)', () => {
  it('lists exactly the slots of brief 4.2, with their final v2 names', () => {
    expect([...PICTURE_SLOTS].sort()).toEqual(Object.keys(TABLE).sort());
    expect(SINGLE_PICTURE_SLOTS.length + SPRITE_SLOTS.length).toBe(PICTURE_SLOTS.length);
    for (const p of MASCOT_POSES) expect(PICTURE_SLOTS).toContain(`mascot.${p}`);
    for (const s of ILLUSTRATION_SLOTS) expect(PICTURE_SLOTS).toContain(s);
  });

  it('every slot has a kind, a stored size, a byte limit and a level matching brief 4.2', () => {
    for (const slot of PICTURE_SLOTS) {
      const spec = SLOTS[slot];
      const [kind, w, h, kb, level, count] = TABLE[slot];
      expect({ slot, kind: spec.kind, w: spec.size.w, h: spec.size.h, maxBytes: spec.maxBytes, level: spec.level, count: 'count' in spec ? spec.count : undefined }).toEqual({ slot, kind, w, h, maxBytes: kb * KB, level, count });
      expect(spec.use.length, slot).toBeGreaterThan(10);
      expect(DECO_LEVELS).toContain(spec.level);
    }
  });

  it('accepts the delivered 96² corner accents and the 800×560 generated illustrations only as extra sizes', () => {
    expect(SLOTS['frame.cornerAccent'].accept).toEqual([{ w: 96, h: 96 }]);
    for (const s of ILLUSTRATION_SLOTS) expect(SLOTS[s].accept).toEqual([{ w: 800, h: 560 }]);
    expect(PICTURE_SLOTS.filter((s) => 'accept' in SLOTS[s] && SLOTS[s].accept).sort()).toEqual(['frame.cornerAccent', ...ILLUSTRATION_SLOTS].sort());
  });

  it('keeps the per-theme budgets: critical set 900 KB, whole theme 4 MB, student home 200 KB', () => {
    expect(PICTURE_BUDGETS.critical).toBe(900 * KB);
    expect(PICTURE_BUDGETS.theme).toBe(4 * 1024 * KB);
    expect(PICTURE_BUDGETS.studentHome).toBe(200 * KB);
    expect([...PICTURE_BUDGETS.criticalSlots].sort()).toEqual(['frame.cornerAccent', 'mascot.idle', 'pattern', 'scene.back']);
    expect([...PICTURE_BUDGETS.studentHomeSlots].sort()).toEqual(['mascot.idle', 'pattern', 'scene.strip']);
    // The student home slots can never exceed their budget by their own limits.
    expect(PICTURE_BUDGETS.studentHomeSlots.reduce((n, s) => n + SLOTS[s].maxBytes, 0)).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
  });

  it('falls back to the theme’s own mascot pose for the three illustrations without art (brief choice 6)', () => {
    expect(ILLUSTRATION_POSE_FALLBACK).toEqual({ 'illustration.lockScreen': 'sleepy', 'illustration.threshold': 'cheer', 'illustration.startLesson': 'idle' });
  });

  it('orders the levels Calm < Balanced < Full (a slot draws at its level and above)', () => {
    expect(DECO_LEVELS).toEqual(['calm', 'balanced', 'full']);
    expect(drawsAt('calm', 'calm')).toBe(true);
    expect(drawsAt('balanced', 'calm')).toBe(false);
    expect(drawsAt('balanced', 'full')).toBe(true);
    expect(drawsAt('full', 'balanced')).toBe(false);
    expect(minLevel('full', 'calm')).toBe('calm');
    expect(minLevel('balanced', 'full')).toBe('balanced');
  });
});

describe('frame vocabulary (S56a, D-320; drawn by S56b)', () => {
  const ok: ThemeOutline = {
    radius: 19,
    edge: 'softWave',
    amp: 5,
    ampSmall: 2,
    border: { weight: 1, token: 'border' },
    shadow: 'cushion',
    shadowDialog: 'floating',
    trim: { preset: 'solid', token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
    trimOn: ['routine', 'core.timer'],
    cornerAccent: { boxes: ['core.timer'], dialogs: ['normal'], side: 'right', size: 44, dx: 0, dy: 0 },
  };

  it('has the four edges and the six trims of the brief (scallop and candyStripe included)', () => {
    expect(OUTLINE_EDGES).toEqual(['straight', 'softWave', 'deckled', 'scallop']);
    expect(OUTLINE_TRIMS).toEqual(['none', 'solid', 'dashed', 'stitched', 'dotted', 'candyStripe']);
  });

  it('accepts an outline inside the limits and refuses one outside', () => {
    expect(outlineProblems(ok)).toEqual([]);
    expect(ThemeOutlineSchema.safeParse(ok).success).toBe(true);
    expect(outlineProblems({ ...ok, amp: 2 })).toEqual(['amp 2 is outside 3..5']);
    expect(outlineProblems({ ...ok, edge: 'straight', amp: 0 })).toEqual([]);
    expect(outlineProblems({ ...ok, trim: { ...ok.trim!, opacity: 0.85 } })).toEqual(['trim opacity 0.85 is outside 0.35..0.6']);
    expect(outlineProblems({ ...ok, trim: { ...ok.trim!, preset: 'candyStripe' } })).toEqual(['candyStripe needs token2']);
    expect(ThemeOutlineSchema.safeParse({ ...ok, trim: { ...ok.trim!, opacity: 0.85 } }).success).toBe(false);
    expect(ThemeOutlineSchema.safeParse({ ...ok, trimOn: ['not-a-box'] }).success).toBe(false);
    expect(ThemeOutlineSchema.safeParse({ ...ok, css: 'x' }).success).toBe(false);
  });

  it('keeps the measured ranges (addendum section 2) and names only real boxes', () => {
    expect(OUTLINE_LIMITS.amp).toEqual({ min: 3, max: 5 });
    expect(OUTLINE_LIMITS.trimWeight.min).toBe(1.5);
    expect(OUTLINE_LIMITS.trimOpacity.min).toBeGreaterThanOrEqual(0.35);
    expect(OUTLINE_LIMITS.trimOpacity.max).toBeLessThanOrEqual(0.6);
    for (const b of ok.trimOn) expect(BOX_KEYS).toContain(b);
  });
});
