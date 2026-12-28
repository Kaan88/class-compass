/**
 * A theme package with an original sound identity (S58a, THM-7) for the authoring tests of both paths, the
 * in-app Assistant and MCP: its own sound parameters and hand-made cues for a short event, two long ones and one
 * with noise. The notes were written for this file (no song, no recording). `OVER_LIMIT` holds one cue per sound
 * limit that must keep a package from being saved. Fictional data only.
 */
import type { ThemePackageSounds } from '../src/shared/themePackage/schema.ts';
import type { SoundProblemKind } from '../src/shared/themePackage/sound.ts';
import type { SoundEvent, ToneNote } from '../src/shared/themePackage/tokens.ts';

const note = (freq: number, at: number, dur: number, gain: number, more: Partial<ToneNote> = {}) => ({ freq, at, dur, type: 'sine' as const, gain, ...more });

export const CUSTOM_CUES = {
  tap: [note(610, 0, 75, 0.07)],
  groupMove: [note(420, 0, 140, 0.08, { to: 560, type: 'triangle' })],
  timeUp: [note(330, 0, 500, 0.13), note(415, 620, 500, 0.12), note(370, 1240, 900, 0.11)],
  clapping: [note(1500, 0, 60, 0.15, { type: 'noise' }), note(1900, 110, 60, 0.14, { type: 'noise' }), note(1700, 240, 60, 0.15, { type: 'noise' })],
} satisfies Partial<Record<SoundEvent, ToneNote[]>>;

export const CUSTOM_SOUNDS: ThemePackageSounds = { root: 349, wave: 'triangle', style: 'chimes', scale: 'pentatonic', gain: 0.11, tempo: 1.15, overrides: CUSTOM_CUES };

/** One broken cue per limit: the event, the problem the validator must name, and the notes. */
export const OVER_LIMIT: ReadonlyArray<{ event: SoundEvent; kind: SoundProblemKind; notes: ToneNote[] }> = [
  { event: 'groupMove', kind: 'tooLong', notes: [note(420, 0, 1300, 0.08)] },
  { event: 'fanfare', kind: 'tooLong', notes: [note(420, 0, 300, 0.1), note(520, 2300, 300, 0.1)] },
  { event: 'tap', kind: 'tapTooLoud', notes: [note(610, 0, 75, 0.3)] },
  { event: 'tap', kind: 'tapTooQuiet', notes: [note(610, 0, 75, 0.01)] },
  { event: 'lessonStart', kind: 'gain', notes: [note(420, 0, 200, 0.5)] },
  { event: 'lessonEnd', kind: 'clips', notes: Array.from({ length: 12 }, (_, i) => note(300 + i * 40, 0, 400, 0.3)) },
  { event: 'undo', kind: 'frequency', notes: [note(90, 0, 200, 0.08)] },
];

/** `pkg` with the custom sounds, and with one cue replaced when `cue` is given. */
export function withCustomSounds<T extends Record<string, unknown>>(pkg: T, cue?: { event: SoundEvent; notes: ToneNote[] }): T & { sounds: ThemePackageSounds } {
  const overrides = { ...CUSTOM_CUES, ...(cue ? { [cue.event]: cue.notes } : {}) };
  return structuredClone({ ...pkg, sounds: { ...CUSTOM_SOUNDS, overrides } });
}
