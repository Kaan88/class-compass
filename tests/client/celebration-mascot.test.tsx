// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { PICTURE_BUDGETS, SLOTS, type SinglePictureSlot } from '../../src/shared/themePackage/slots.ts';
import { BEAT_AMPLITUDES, BEAT_ROOMS, findFreeSpot, mascotSideMargin, scaleMascotRoom } from '../../src/domain/themePlacement.ts';
import { celebrationBeatTiming, CELEBRATION_BEATS, isCelebrationBeat, MOTION_PRESETS, scalableCelebrationBeat } from '../../src/shared/themePackage/motion.ts';
import { BeatingMascot, celebrationPoses } from '../../src/client/themes/CelebrationMascot.tsx';
import { definitionFromPackage, packageFromDefinition } from '../../src/client/themes/custom.tsx';
import { THEMES } from '../../src/client/themes/registry.ts';

afterEach(cleanup);
describe('S61 celebration beats (THM-5, THM-8)', () => {
  it('bounds the rendered beat on all four sides and leaves a settled pose before the fade', () => {
    for (const name of Object.keys(CELEBRATION_BEATS) as (keyof typeof CELEBRATION_BEATS)[]) {
      const frames = MOTION_PRESETS.celebrate[name];
      expect(isCelebrationBeat(frames)).toBe(true);
      const rest = 'transform: translate(0%, 0%) skewX(0deg) scale(1, 1);';
      expect(frames.startsWith(`0% { ${rest} }`)).toBe(true);
      expect(frames.endsWith(`100% { ${rest} }`)).toBe(true);
      const transforms = [...frames.matchAll(/translate\(([-.\d]+)%, ([-.\d]+)%\) skewX\(([-.\d]+)deg\) scale\(([.\d]+), ([.\d]+)\)/gu)];
      expect(transforms.length).toBeGreaterThanOrEqual(7);
      let peak = 0, lean = 0, step = 0;
      for (const [, x, y, angle, , height] of transforms) {
        peak = Math.max(peak, -Number(y));
        lean = Math.max(lean, Math.abs(Number(angle)));
        step = Math.max(step, Math.abs(Number(x)));
        // All transforms use the same affine functions throughout the beat. Bound their interpolants
        // as well: test each segment using the largest absolute component of either endpoint below.
        expect(Number(y)).toBeLessThanOrEqual(0);
        expect(Number(height)).toBeLessThanOrEqual(1);
      }
      for (const [i, a] of transforms.slice(0, -1).entries()) {
        const b = transforms[i + 1]!;
        const max = (k: number) => Math.max(Math.abs(Number(a[k])), Math.abs(Number(b[k])));
        const side = max(1) / 100 + Math.tan(max(3) * Math.PI / 180) + Math.max(0, (max(4) - 1) / 2);
        expect(side).toBeLessThan(BEAT_ROOMS[name].side);
        expect(max(2) / 100).toBeLessThan(BEAT_ROOMS[name].top);
      }
      if (name === 'doubleJump') expect([peak, lean, step]).toEqual([20, 0, 0]);
      if (name === 'dance') expect([peak, lean, step]).toEqual([3, 6, 7]);
      if (name === 'wiggle') expect([peak, lean, step]).toEqual([0, 8, 1.5]);
    }
    expect(isCelebrationBeat(MOTION_PRESETS.celebrate.hop)).toBe(false);
    for (const requested of [150, 900, 1500]) for (const moment of [false, true]) {
      const available = (moment ? 1400 : 2500) - 210;
      const beat = celebrationBeatTiming(requested, available, moment);
      expect(beat.times).toBe(moment ? 1 : 2);
      expect(beat.ms * beat.times).toBeLessThanOrEqual(available);
      expect(beat.ms * 0.38).toBeGreaterThan(250); // brief: at most about four swaps per second
    }
  });

  it('S61 fits a scaled jump in a low opening and leaves both sides of a dancer clear of its own banner', () => {
    const opening = { region: { w: 500, h: 184 }, solids: [], banner: { w: 180, h: 50 }, mascot: true };
    expect(findFreeSpot({ ...opening, mascotRoom: BEAT_ROOMS.doubleJump })).toBeNull();
    for (const factor of BEAT_AMPLITUDES.slice(1)) {
      const jump = scaleMascotRoom(BEAT_ROOMS.doubleJump, factor);
      expect(jump.top).toBeCloseTo(0.22 * factor);
      expect(20 * factor / 100).toBeLessThan(jump.top);
      expect(scalableCelebrationBeat(CELEBRATION_BEATS.doubleJump)).toContain('calc(-20% * var(--cc-beat-amplitude, 1))');
    }
    const smallest = scaleMascotRoom(BEAT_ROOMS.doubleJump, 0.4);
    expect(findFreeSpot({ ...opening, mascotRoom: smallest })).toMatchObject({ mascot: 140, side: true });
    for (const factor of BEAT_AMPLITUDES) {
      const sideRoom = scaleMascotRoom(BEAT_ROOMS.dance, factor);
      const margin = mascotSideMargin(140, true, sideRoom);
      const swept = 140 * (0.07 * factor + Math.tan(6 * factor * Math.PI / 180));
      expect(margin).toBeGreaterThan(swept);
      expect(margin).toBeCloseTo(140 * 0.19 * factor);
    }
  });

  it('bounds idle-pose fetches even when charged to the first-view picture allowance for every shipped theme', () => {
    const slots = [...PICTURE_BUDGETS.studentHomeSlots, 'mascot.cheer', 'mascot.celebrate'] as const;
    for (const key of Object.keys(THEMES)) {
      const bytes = (slot: SinglePictureSlot) => statSync(join(import.meta.dirname, '../../src/client/themes', key, 'pictures', `${slot}.webp`)).size;
      for (const slot of slots) expect(bytes(slot), `${key} ${slot}`).toBeLessThanOrEqual(SLOTS[slot].maxBytes);
      expect(slots.reduce((n, slot) => n + bytes(slot), 0), key).toBeLessThanOrEqual(PICTURE_BUDGETS.studentHome);
    }
  });

  it('uses a pair only from one source and keeps a not-yet-decoded pair on one picture', () => {
    const theme = THEMES.explorer;
    const poses = celebrationPoses(theme, 'full')!;
    expect(poses).toHaveLength(2);
    expect(celebrationPoses(theme, 'calm')).toBeNull();
    expect(celebrationPoses({ ...theme, pictures: { ...theme.pictures, 'mascot.cheer': undefined } }, 'full')).toBeNull();
    const pkg = packageFromDefinition(theme, { key: 'pose-pair', copyOf: (_, label) => label });
    expect(celebrationPoses(definitionFromPackage(pkg, 'preview')!, 'balanced')).toEqual(poses);
    const pack = (from: 'explorer' | 'arena') => definitionFromPackage({
      ...pkg, pictures: { 'mascot.cheer': { from }, 'mascot.celebrate': { from: 'explorer' } },
    }, 'preview')!;
    expect(celebrationPoses(pack('arena'), 'full')).toBeNull();
    expect(celebrationPoses(pack('explorer'), 'full')).toEqual(poses);
    expect(celebrationPoses({ ...theme, pictures: { ...theme.pictures, 'mascot.cheer': poses[1] } }, 'full')).toBeNull();

    for (const pair of [null, poses]) {
      const view = render(<BeatingMascot def={theme} size={160} src={poses[1]} poses={pair} available={2290} moment={false} />);
      expect(view.container.querySelectorAll('img')).toHaveLength(1);
      expect(view.container.querySelector('img')?.getAttribute('src')).toBe(poses[1]);
      expect(view.container.querySelector('img')?.style.animation).toContain('1120ms');
      view.unmount();
    }
  });
});
