/**
 * Avatar composition plan (S53, D-309): turns an avatar spec into the list of picture layers to draw, with
 * their colours and placements, exactly as the owner's art manifest says (`layers.json`, made by
 * `scripts/avatar-layers.ts` from the elementary set; the reference compositor is `compose.py` of that set).
 * Pure: no DOM, no images, so it is unit-tested; `render.ts` draws a plan on a canvas.
 *
 * Order and rules (manifest "rules"): the layers that match the state, sorted by `z` then `o`, composited
 * source-over on the background disc. Grey layers are tinted by multiplying each channel with the tint
 * colour; "fixed" layers keep their pixels. Creature eyes (two halves of one picture) and mouths are
 * placed at each species' anchors; hats, headphones, scarves, medals and backpacks at the species'
 * hat, head, neck and back points, with the layers above the hat (ears, horns, mane) simply later in `z`.
 */
import { DEFAULT_EYE_COLOUR, RETIRED_HAIR, coloursClash, disallowedAccessories, type AvatarColour, type AvatarSpecValue, type EyeColour, type HairColour } from '../../shared/avatars.ts';
import manifest from './layers.json' with { type: 'json' };

// ---------------------------------------------------------------- the manifest
type Point = readonly [number, number];
interface Anchor {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  scaleY?: number;
}
interface SpeciesFit {
  eyeCenter: Point;
  eyeSpacing: number;
  eyeScale: number;
  thirdEye: { point: Point; scale: number; default: boolean; hatOverride?: Anchor } | null;
  mouthFamily: string;
  mouthCenter: Point;
  mouthScale: number;
  hat: Anchor;
  anchors: { head: Anchor | null; neck: Anchor | null; back: Anchor | null };
  disallowedAccessories: string[];
}
export interface LayerDef {
  f: string;
  part: string;
  key: string;
  z: number;
  o: number;
  tint: string;
  opacity: number;
  when: Record<string, readonly (string | number | boolean)[]>;
  place: string;
  x: number;
  y: number;
}
interface Manifest {
  canvas: number;
  crop: { center: Point; radius: number };
  template: {
    eyeCenters: [Point, Point];
    mouthCenter: Point;
    thirdEyeCenter: Point;
    hatAnchor: Point;
    accessoryAnchors: Record<'head' | 'neck' | 'back', Point>;
    bodyScaleX: Record<string, number> & { pivot_x: number };
    petOffset: Point;
  };
  palette: {
    app: Record<string, string>;
    skin: string[];
    hair: Record<string, string>;
    hairRenderOverrides: Record<string, string>;
    iris: Record<EyeColour, string>;
    irisLift: Record<string, number[]> & { skin_indices: number[] };
    feature: string[];
    lip: string[];
    featureLipStops: Record<string, [string, string]>;
    creatureFeatures: { light: { feature: string; lip: string }; dark: { feature: string; lip: string }; darkBodyColors: string[] };
    mane: { default: string; ifBody: Record<string, string> };
    beak: { default: string; ifBody: Record<string, string> };
    hatFallback: string;
    veil: { color: string; opacity: number; zIndex: number };
  };
  species: Record<string, SpeciesFit>;
  mouthMap: Record<string, Record<string, string>>;
  rotationByAccessory: Record<string, string>;
  layers: LayerDef[];
}
export const MANIFEST = manifest as unknown as Manifest;
const M = MANIFEST;

// ---------------------------------------------------------------- colours
/** The theme colours an avatar is tinted with (the `--cc-avatar-*` tokens of the active theme). */
export interface AvatarPalette {
  colour(c: AvatarColour): string;
  skin(tone: number): string;
  hair(h: HairColour): string;
  /** `avatar-white`: the veil over a background that blends with the body. */
  white: string;
}
/** The default theme's values, as in the art manifest (what the approved renders were made with). */
export const MANIFEST_PALETTE: AvatarPalette = {
  colour: (c) => M.palette.app[c]!,
  skin: (tone) => M.palette.skin[tone - 1]!,
  hair: (h) => M.palette.hair[h]!,
  white: M.palette.veil.color,
};

const hex2 = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
export const rgbOf = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const round = (v: number) => Math.floor(v + 0.5); // round half up
const toHex = (rgb: readonly number[]) => '#' + rgb.map((v) => hex2(Math.max(0, Math.min(255, round(v))))).join('');
/** Mixes a colour toward white by `amount` (0 to 1). */
export const liftTowardWhite = (c: string, amount: number): string => toHex(rgbOf(c).map((v) => v + (255 - v) * amount));
/** Linear mix of two colours in sRGB bytes. */
const mix = (a: string, b: string, t: number): string => toHex(rgbOf(a).map((v, i) => v + (rgbOf(b)[i]! - v) * t));

/** How much the darkest hair colours are lifted so strands stay visible on the dark outlines (owner decision 4). */
export const DARK_HAIR_LIFT = 0.14;
const LIFTED_HAIR: readonly string[] = ['black', 'darkBrown'];

/**
 * Feature (eyes' ink, brows' lines, closed eyes) and lip colours of a skin tone: linear interpolation of the
 * sRGB bytes between the nearest numbered stops of the manifest (1, 5, 9, 12), rounded half up.
 */
export function featureAndLip(skinTone: number): { feature: string; lip: string } {
  const stops = Object.keys(M.palette.featureLipStops).map(Number).sort((a, b) => a - b);
  let lo = stops[0]!;
  let hi = stops[stops.length - 1]!;
  for (const s of stops) {
    if (s <= skinTone) lo = s;
    if (s >= skinTone) {
      hi = s;
      break;
    }
  }
  const [f0, l0] = M.palette.featureLipStops[String(lo)]!;
  const [f1, l1] = M.palette.featureLipStops[String(hi)]!;
  const t = hi === lo ? 0 : (skinTone - lo) / (hi - lo);
  return { feature: mix(f0, f1, t), lip: mix(l0, l1, t) };
}

/**
 * The iris colour: the chosen one, lightened toward white on the three darkest skin tones for brown and hazel
 * (owner decision 2), so the iris does not vanish into the face. Creatures are not lifted.
 */
export function irisColour(eye: EyeColour, skinTone: number | null): string {
  const base = M.palette.iris[eye];
  const rule = M.palette.irisLift;
  const at = skinTone === null ? -1 : rule.skin_indices.indexOf(skinTone);
  const amounts = rule[eye];
  return at >= 0 && amounts ? liftTowardWhite(base, amounts[at]!) : base;
}

// ---------------------------------------------------------------- state
/** The manifest's own option names (`skinTone`, `background`, `creatureColor`, …). */
export interface State {
  type: 'person' | 'creature';
  species?: string;
  skinTone?: number;
  body?: string;
  top?: string;
  face?: string;
  hair?: string;
  hairColor?: HairColour;
  brows?: string;
  eyes: string;
  eyeColor: EyeColour;
  mouth: string;
  cheeks?: string;
  glasses?: string;
  hat: string;
  accessory: string | string[];
  pet?: string;
  topColor?: AvatarColour;
  creatureColor?: AvatarColour;
  accentColor: AvatarColour;
  bgColor: AvatarColour;
  background: string;
  thirdEye?: boolean;
}

/** An app spec as the manifest's options: retired hair is long, a missing eye colour is honey, and a species gets its default third eye. */
export function stateOf(spec: AvatarSpecValue): State {
  const eyeColor = spec.eyeColor ?? DEFAULT_EYE_COLOUR;
  if (spec.type === 'person') {
    return {
      type: 'person',
      skinTone: Number(spec.skin.replace('skin', '')),
      body: spec.body,
      top: spec.top,
      face: spec.face,
      hair: (RETIRED_HAIR as readonly string[]).includes(spec.hair) ? 'long' : spec.hair,
      hairColor: spec.hairColor,
      brows: spec.brows,
      eyes: spec.eyes,
      eyeColor,
      mouth: spec.mouth,
      cheeks: spec.cheeks,
      glasses: spec.glasses,
      hat: spec.hat,
      accessory: spec.accessory,
      pet: spec.pet,
      topColor: spec.topColor,
      accentColor: spec.accentColor,
      bgColor: spec.bgColor,
      background: spec.bg,
      thirdEye: false,
    };
  }
  const third = M.species[spec.species]?.thirdEye;
  return {
    type: 'creature',
    species: M.species[spec.species] ? spec.species : 'cat',
    eyes: spec.eyes,
    eyeColor,
    mouth: spec.mouth,
    hat: spec.hat,
    accessory: spec.accessory,
    creatureColor: spec.color,
    accentColor: spec.accentColor,
    bgColor: spec.bgColor,
    background: spec.bg,
    thirdEye: Boolean(third && third.default),
  };
}

// ---------------------------------------------------------------- the plan
/** One picture to draw: the file, the multiply tint (null: as it is), opacity and the placement. */
export interface Op {
  f: string;
  /** Top left of the tile on the 1024 canvas. */
  x: number;
  y: number;
  tint: string | null;
  opacity: number;
  /** `target + rotate(angle, scale * (point - source))`, clockwise degrees. */
  source: Point;
  target: Point;
  sx: number;
  sy: number;
  angle: number;
  /** Creature eyes: the half of the picture left or right of the middle of the canvas. */
  side: 'left' | 'right' | null;
}
export interface Plan {
  bg: string;
  /** The veil (white at the manifest's opacity) is drawn before the op with this index. */
  veilBefore: number;
  veil: { color: string; opacity: number } | null;
  ops: Op[];
}

/** True when a layer's `when` conditions all hold for the state (list values: any element). */
function matches(layer: LayerDef, state: State): boolean {
  const s = state as unknown as Record<string, unknown>;
  for (const [k, accepted] of Object.entries(layer.when)) {
    const have = k === 'resolvedMouth' ? [resolvedMouth(state)] : Array.isArray(s[k]) ? (s[k] as unknown[]) : [s[k]];
    if (!have.some((v) => (accepted as readonly unknown[]).includes(v))) return false;
  }
  return true;
}

function resolvedMouth(state: State): string {
  const family = state.type === 'creature' ? M.species[state.species!]!.mouthFamily : 'person';
  return M.mouthMap[family]![state.mouth] ?? M.mouthMap[family]!['smile']!;
}

const ZERO: Pick<Op, 'source' | 'target' | 'sx' | 'sy' | 'angle' | 'side'> = { source: [0, 0], target: [0, 0], sx: 1, sy: 1, angle: 0, side: null };

/** The placements of a layer (one, or two for the creature's paired eyes), as `compose.py`'s `placements`. */
function placements(layer: LayerDef, state: State, fit: SpeciesFit | null): Array<Pick<Op, 'source' | 'target' | 'sx' | 'sy' | 'angle' | 'side'>> {
  const t = M.template;
  const place = layer.place;
  if (!fit) {
    if (place === 'pet') return [{ ...ZERO, target: t.petOffset }];
    if (place === 'body') {
      const pivot: Point = [t.bodyScaleX.pivot_x, 0];
      return [{ ...ZERO, source: pivot, target: pivot, sx: t.bodyScaleX[state.body!]! }];
    }
    return [ZERO];
  }
  if (place === 'eyePair') {
    const [x, y] = fit.eyeCenter;
    return [0, 1].map((i) => ({ source: t.eyeCenters[i]!, target: [x + (i - 0.5) * fit.eyeSpacing, y] as Point, sx: fit.eyeScale, sy: fit.eyeScale, angle: 0, side: i === 0 ? 'left' : 'right' }));
  }
  if (place === 'mouth') return [{ source: t.mouthCenter, target: fit.mouthCenter, sx: fit.mouthScale, sy: fit.mouthScale, angle: 0, side: null }];
  if (place === 'forehead') {
    const third = fit.thirdEye!;
    return [{ source: t.thirdEyeCenter, target: third.point, sx: third.scale, sy: third.scale, angle: 0, side: null }];
  }
  if (place === 'hat' || place === 'head' || place === 'neck' || place === 'back') {
    let anchor = place === 'hat' ? fit.hat : fit.anchors[place];
    if (place === 'hat' && state.thirdEye && fit.thirdEye?.hatOverride) anchor = fit.thirdEye.hatOverride;
    if (!anchor) return [];
    const source = place === 'hat' ? t.hatAnchor : t.accessoryAnchors[place];
    const rule = M.rotationByAccessory[layer.key] ?? 'anchor';
    return [{ source, target: [anchor.x, anchor.y], sx: anchor.scale, sy: anchor.scaleY ?? anchor.scale, angle: rule === 'zero' ? 0 : anchor.rotate, side: null }];
  }
  return [ZERO];
}

/**
 * The plan of an avatar in a palette. A layer that cannot be placed (a backpack on a species with no back mount) is left out.
 * An accessory a species may not wear is dropped before matching, so a frozen avatar with one shows none.
 */
export function planOf(input: State, palette: AvatarPalette = MANIFEST_PALETTE): Plan {
  const state: State = { ...input };
  const creature = state.type === 'creature';
  const fit = creature ? M.species[state.species!]! : null;
  const accessories = (Array.isArray(state.accessory) ? state.accessory : [state.accessory]).filter((a) => !(creature && disallowedAccessories(state.species!).includes(a)));
  state.accessory = accessories.length ? accessories : 'none';
  if (fit && state.thirdEye && !fit.thirdEye) state.thirdEye = false;

  const body = (creature ? state.creatureColor : state.topColor)!;
  const skin = state.skinTone ?? 1;
  const colours = {
    ...(creature ? M.palette.creatureFeatures[M.palette.creatureFeatures.darkBodyColors.includes(body) ? 'dark' : 'light'] : featureAndLip(skin)),
  };
  const hairKey = state.hairColor ?? 'brown';
  const hairHex = palette.hair(hairKey);
  const roles: Record<string, string | null> = {
    feature: colours.feature,
    lip: colours.lip,
    skin: palette.skin(skin),
    hair: LIFTED_HAIR.includes(hairKey) ? liftTowardWhite(hairHex, DARK_HAIR_LIFT) : hairHex,
    iris: irisColour(state.eyeColor, creature ? null : skin),
    fixed: null,
    bg: null,
    top: palette.colour(body),
    creature: palette.colour(body),
    accent: palette.colour(state.accentColor),
    hatAccent: palette.colour(state.accentColor === body ? (M.palette.hatFallback as AvatarColour) : state.accentColor),
    mane: palette.colour((M.palette.mane.ifBody[body] ?? M.palette.mane.default) as AvatarColour),
    beak: palette.colour((M.palette.beak.ifBody[body] ?? M.palette.beak.default) as AvatarColour),
  };

  const ops: Op[] = [];
  let veilBefore = -1;
  const veilOn = coloursClash(state.bgColor, body);
  const veil = veilOn ? { color: palette.white, opacity: M.palette.veil.opacity } : null;
  for (const layer of M.layers) {
    if (veilOn && veilBefore < 0 && layer.z > M.palette.veil.zIndex) veilBefore = ops.length;
    if (!matches(layer, state)) continue;
    const role = layer.tint === 'accent' && layer.part === 'hat' ? 'hatAccent' : layer.tint;
    for (const p of placements(layer, state, fit)) ops.push({ f: layer.f, x: layer.x, y: layer.y, tint: roles[role] ?? null, opacity: layer.opacity, ...p });
  }
  return { bg: palette.colour(state.bgColor), veilBefore: veil ? (veilBefore < 0 ? ops.length : veilBefore) : -1, veil, ops };
}

/** The distinct picture files a plan draws. */
export const filesOf = (plan: Plan): string[] => [...new Set(plan.ops.map((o) => o.f))];

// ---------------------------------------------------------------- the face view
/** A square window on the 1024 canvas: the whole avatar, or a close-up of the face for the picker. */
export interface View {
  x: number;
  y: number;
  side: number;
}
export const FULL_VIEW: View = { x: 0, y: 0, side: M.canvas };

/** The close-up of the face (picker buttons for eyes, mouth, brows, glasses and cheeks). */
export function faceView(state: Pick<State, 'type' | 'species'>): View {
  if (state.type === 'person') return { x: 246, y: 225, side: 532 };
  const fit = M.species[state.species ?? 'cat']!;
  const cx = (fit.eyeCenter[0] + fit.mouthCenter[0]) / 2;
  const cy = (fit.eyeCenter[1] + fit.mouthCenter[1]) / 2;
  const side = Math.round(Math.max(fit.eyeSpacing * 2.2, (fit.mouthCenter[1] - fit.eyeCenter[1]) * 3.2));
  return { x: Math.round(cx - side / 2), y: Math.round(cy - side / 2), side };
}

/** Every colour key of the catalogue the plan may read from the palette (for the cache key). */
export const paletteSignature = (state: State, palette: AvatarPalette): string => {
  const body = (state.type === 'creature' ? state.creatureColor : state.topColor)!;
  const keys = [palette.colour(state.bgColor), palette.colour(body), palette.colour(state.accentColor), palette.colour(M.palette.hatFallback as AvatarColour), palette.white];
  if (state.type === 'creature') keys.push(palette.colour((M.palette.mane.ifBody[body] ?? M.palette.mane.default) as AvatarColour), palette.colour((M.palette.beak.ifBody[body] ?? M.palette.beak.default) as AvatarColour));
  else keys.push(palette.skin(state.skinTone ?? 1), palette.hair(state.hairColor ?? 'brown'));
  return keys.join('');
};
