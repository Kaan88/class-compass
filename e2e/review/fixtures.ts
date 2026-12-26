/**
 * Review fixtures (S56a, D-323): definition patches that let the engine stages (S56b–d) gate on the
 * Explorer and Deep Sea values before any art is committed. Pictures point at `/__review-art/<folder>/<file>`,
 * which the review spec serves from the mockup folder (`CC_MOCKUP_DIR`; `_own-explorer/` from
 * Explorer's committed pictures; _strip/<folder>.webp is the folder's scene at the strip's 960×440, as the pipeline makes
 * it, S56d). Values come from the brief's section 4.1 (the art notes), not from the spike.
 *
 * The client honours a patch only on a test server (`testHooks: true`, NODE_ENV=test); the patch is
 * parsed with the same strict schema as everywhere (`client/lib/testHooks.ts`). Fictional demo data only.
 */
import { colors as explorerColors } from '../../src/client/themes/explorer/tokens.ts';

export interface ReviewPatchJson {
  level?: 'calm' | 'balanced' | 'full';
  outline?: Record<string, unknown>;
  pictures?: Record<string, string | string[]>;
  colors?: Record<string, string>;
  shape?: { radius?: string; radiusSm?: string; radiusButton?: string; radiusStudent?: string; shadow?: string; shadowRaised?: string };
  typography?: { body?: string; display?: string; weightHeading?: number; weightDisplay?: number };
  patternOpacity?: number;
  stripStrength?: number;
  stripPosition?: number;
}

const art = (path: string) => `/__review-art/${path}`;
const poses = (folder: string, name: string) => Object.fromEntries(['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'].map((p) => [`mascot.${p}`, art(`${folder}/${name}-${p}.webp`)]));

/** Deep Sea (brief 4.1; accent #14647B, not the coral of its tokens.json). */
const deepsea: ReviewPatchJson = {
  colors: {
    bg: '#eaf6f8',
    surface: '#fafdfd',
    'surface-2': '#d8ecef',
    text: '#123440',
    'text-muted': '#405f6a',
    border: '#b9d8dd',
    'border-strong': '#405f6a',
    accent: '#14647b',
    'accent-strong': '#0e4b5d',
    'accent-soft': '#d3ecf1',
    focus: '#14647b',
    success: '#23664e',
    warning: '#80571b',
    danger: '#a13649',
    'danger-strong': '#7e2a39',
    'segment-on': '#14647b',
    'segment-off': '#d8ecef',
    'counter-accent': '#14647b',
    'counter-accent-edge': '#0e4b5d',
    'icon-accent': '#14647b',
    'level-0': '#d8ecef',
    'level-edge-0': '#7dcbc9',
    'deco-1': '#7dcbc9',
    'deco-2': '#ffa58a',
    'deco-3': '#e9c876',
    pattern: '#7dcbc9',
  },
  shape: { radius: '19px', radiusSm: '12px', radiusButton: '999px', radiusStudent: '19px', shadow: 'cushion', shadowRaised: 'floating' },
  typography: { display: 'rounded', weightHeading: 650, weightDisplay: 650 },
  patternOpacity: 0.12,
  outline: {
    radius: 19,
    edge: 'softWave',
    amp: 5,
    ampSmall: 2,
    border: { weight: 1, token: 'border' },
    shadow: 'cushion',
    shadowDialog: 'floating',
    trim: { preset: 'solid', token: 'level-edge-0', weight: 1.5, opacity: 0.55, offset: 6 },
    // The fourth box of the mockups is the Class Points line the class reads, not the give screen.
    trimOn: ['routine', 'core.timer', 'counters', 'classPointsBoard'],
    cornerAccent: { boxes: ['core.timer'], dialogs: [], side: 'right', size: 44, dx: 0, dy: 0 },
  },
  pictures: {
    ...poses('deepsea', 'deniz'),
    'illustration.emptyState': art('deepsea/nothing-here-yet.webp'),
    'illustration.endLesson': art('deepsea/all-done.webp'),
    'illustration.celebration': art('deepsea/all-done.webp'),
    'scene.back': art('deepsea/scene-wide.webp'),
    'scene.strip': art('_strip/deepsea.webp'),
    pattern: art('deepsea/pattern-tile.png'),
    texture: art('deepsea2/surface-texture.png'),
    topBand: art('deepsea2/top-band.png'),
    'counter.empty': art('deepsea2/counter-empty.png'),
    'counter.filled': art('deepsea2/counter-filled.png'),
    'frame.cornerAccent': art('deepsea2/corner-soft.png'),
    'ambient.sprites': ['bubbles', 'fish', 'jellyfish'].map((n) => art(`deepsea/ambient-${n}.png`)),
    'celebration.sprites': ['starfish', 'shell', 'pearl', 'bubble-burst'].map((n) => art(`deepsea/celebration-${n}.png`)),
  },
};

/**
 * Explorer. Since S57a the review tool shoots the theme as it is committed and never with this fixture; the outline and
 * palette here serve the engine's own specs (`e2e/theme-frames.spec.ts`).
 */
const explorer: ReviewPatchJson = {
  // The patch takes six-digit colours only: the two with an alpha stay the host's.
  colors: Object.fromEntries(Object.entries(explorerColors).filter(([, v]) => v.length === 7)),
  shape: { radius: '11px', radiusSm: '9px', radiusButton: '9px', radiusStudent: '11px', shadow: 'soft', shadowRaised: 'raised' },
  patternOpacity: 0.15,
  typography: { display: 'friendly', weightHeading: 700, weightDisplay: 700 },
  outline: {
    radius: 11,
    edge: 'deckled',
    amp: 5,
    ampSmall: 2,
    border: { weight: 1, token: 'border' },
    shadow: 'soft',
    shadowDialog: 'raised',
    trim: { preset: 'stitched', token: 'border-strong', weight: 1.5, opacity: 0.55, offset: 6 },
    trimOn: ['routine', 'core.timer', 'counters', 'classPointsBoard'],
    cornerAccent: { boxes: ['routine'], dialogs: [], side: 'left', size: 44, dx: 0, dy: 0 },
  },
  pictures: {
    ...Object.fromEntries(['idle', 'cheer', 'thinking', 'celebrate', 'sleepy'].map((p) => [`mascot.${p}`, art(`_own-explorer/mascot.${p}.webp`)])),
    'illustration.emptyState': art('explorer/nothing-here-yet.png'),
    'illustration.endLesson': art('explorer/all-done.png'),
    'illustration.celebration': art('explorer/all-done.png'),
    'scene.back': art('explorer/scene-wide.webp'),
    'scene.strip': art('_strip/explorer.webp'),
    pattern: art('explorer/pattern-tile.png'),
    texture: art('explorer2/surface-texture.png'),
    topBand: art('explorer2/top-band.png'),
    'counter.empty': art('explorer2/counter-empty.png'),
    'counter.filled': art('explorer2/counter-filled.png'),
    'frame.cornerAccent': art('explorer2/corner-soft.png'),
    'ambient.sprites': ['plane', 'leaf', 'bird'].map((n) => art(`explorer/ambient-${n}.png`)),
    'celebration.sprites': ['star', 'map-pin', 'compass', 'confetti'].map((n) => art(`explorer/celebration-${n}.png`)),
  },
};

/** Strawberry Milk (S56b; brief 4.1 and the art notes). Colours, type and shadows are the skeleton's own (S56g, D-322). */
const strawberryMilk: ReviewPatchJson = {
  shape: { radius: '22px', radiusSm: '14px', radiusButton: '14px', radiusStudent: '14px' },
  outline: {
    radius: 22,
    edge: 'scallop',
    amp: 3,
    ampSmall: 2,
    border: { weight: 2, token: 'border', strongWeight: 3, strongToken: 'border-strong' },
    shadow: 'cushion',
    shadowDialog: 'floating',
    trim: { preset: 'candyStripe', token: 'accent', token2: 'surface', weight: 2.5, opacity: 0.58, offset: 6 },
    trimOn: ['routine', 'core.timer'],
    // A small sprite tucked behind the corner: moved outwards so that most of the star shows (about 6 px above the edge).
    cornerAccent: { boxes: ['routine', 'core.timer', 'counters'], dialogs: ['normal', 'wide'], side: 'right', size: 27, dx: -6, dy: -6 },
  },
  // A pale scene, its rainbow and sun at 22 to 42 % of its height: from 50 % on the top edge's fade hides them.
  stripStrength: 1,
  stripPosition: 35,
  pictures: {
    ...poses('strawberry', 'pamuk'),
    'illustration.emptyState': art('strawberry/nothing-here-yet.webp'),
    'illustration.endLesson': art('strawberry/all-done.webp'),
    'illustration.celebration': art('strawberry/all-done.webp'),
    'scene.back': art('strawberry/scene-wide.webp'),
    'scene.strip': art('_strip/strawberry.webp'),
    pattern: art('strawberry/pattern-tile.png'),
    texture: art('strawberry/surface-texture.png'),
    topBand: art('strawberry/top-band.png'),
    'counter.empty': art('strawberry/counter-empty.png'),
    'counter.filled': art('strawberry/counter-filled.png'),
    'frame.cornerAccent': art('strawberry/corner-accent.png'),
    'ambient.sprites': ['daisy', 'heart', 'sparkle'].map((n) => art(`strawberry/ambient-${n}.png`)),
    'celebration.sprites': ['bow', 'ribbon', 'star', 'strawberries'].map((n) => art(`strawberry/celebration-${n}.png`)),
  },
};

/** Fixtures by the theme they stand for. */
export const FIXTURES: Record<string, ReviewPatchJson> = { deepsea, explorer, 'strawberry-milk': strawberryMilk };

/**
 * The phone rows of the themes that have no fixture yet (S56d, D-328): only the student page's pictures, over the
 * skeleton's own palette, with the strip values to start from. Each S57 stage replaces its line with the theme itself.
 */
const phoneOnly = (folder: string, name: string, strip: Pick<ReviewPatchJson, 'stripStrength' | 'stripPosition'> = {}): ReviewPatchJson => ({
  pictures: { ...poses(folder, name), 'scene.strip': art(`_strip/${folder}.webp`), pattern: art(`${folder}/pattern-tile.png`) },
  ...strip,
});
export const PHONE_FIXTURES: Record<string, ReviewPatchJson> = {
  football: phoneOnly('football2', 'bramble'),
  arena: phoneOnly('arena2', 'tavi'),
  popstage: phoneOnly('popstage2', 'luma'),
};
