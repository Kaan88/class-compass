import { desc } from 'drizzle-orm';
import { readExample } from '../../mcp/resources.ts';
import { customThemes } from '../../../db/schema.ts';
import type { Db } from '../../../db/client.ts';
import { THEME_KEYS } from '../../../../shared/themes.ts';
import { OUTLINE_EDGES, OUTLINE_TRIMS } from '../../../../shared/themePackage/frame.ts';
import { FONT_PRESETS } from '../../../../shared/themePackage/presets.ts';
import { motionPresetNames } from '../../../../shared/themePackage/motion.ts';
import { SOUND_STYLES } from '../../../../shared/themePackage/tokens.ts';
import { makeSoundPack, SOUND_SCALES, soundPackProblems } from '../../../../shared/themePackage/sound.ts';
import { ThemePackage } from '../../../../shared/themePackage/schema.ts';
import type { DesignChoices } from '../../../../shared/themePackage/customLook.ts';
import { checkPalettePins, deriveThemePalette, fitPalettePins } from '../../../../shared/themePackage/customPalette.ts';

function signature(pkg: ThemePackage) {
  return {
    edge: pkg.outline?.edge ?? null, trim: pkg.outline?.trim?.preset ?? null,
    body: pkg.typography.body, display: pkg.typography.display,
    instrument: pkg.sounds ? pkg.sounds.style ?? 'tones' : null,
    scale: pkg.sounds?.scale ?? null, root: pkg.sounds?.root ?? null,
    celebrate: pkg.motion.celebrate.preset, threshold: pkg.motion.threshold.preset,
  };
}
const toSignature = (input: unknown) => {
  const parsed = ThemePackage.safeParse(input);
  return parsed.success ? [signature(parsed.data)] : [];
};
const builtIn = THEME_KEYS.flatMap((key) => toSignature(readExample(key)));
const RECENT = 6;
const ambientSchema = ThemePackage.shape.ambient.unwrap();
const ambientFor = (liveliness: NonNullable<DesignChoices['liveliness']>) =>
  ambientSchema.parse({
    calm: { behaviour: 'drift', density: 'few', moves: ['drift', 'sway', 'twinkle', 'drift'] },
    balanced: { behaviour: 'rise', density: 'normal', moves: ['automatic'] },
    lively: { behaviour: 'fall', density: 'many', moves: ['automatic', 'bob', 'spin', 'pulse'] },
  }[liveliness]);
function celebrateChoices(liveliness?: DesignChoices['liveliness']) {
  const available = motionPresetNames('celebrate');
  if (!liveliness || liveliness === 'balanced') return available;
  const prefer = liveliness === 'calm' ? /sway|grow|breathe/iu : /hop|squash|pop|doubleJump|dance|wiggle/iu;
  const matching = available.filter((name) => prefer.test(name));
  return matching.length ? matching : available;
}

export function designDirection(db: Db, choices: DesignChoices | undefined, random: () => number, recentDesigns: readonly unknown[] = []) {
  const used = [
    ...builtIn,
    ...db.select({ pkg: customThemes.manifestJson, legacy: customThemes.packageJson }).from(customThemes)
      .orderBy(desc(customThemes.updatedAt), customThemes.key).limit(RECENT).all().flatMap(({ pkg, legacy }) => toSignature(pkg ?? legacy)),
    ...recentDesigns.flatMap(toSignature).slice(0, RECENT),
  ];
  function pick<T extends string | number>(key: keyof ReturnType<typeof signature>, values: readonly T[]): T {
    // Seldom-used values have more weight but no value is forbidden. Independent draws avoid canned sets.
    const weights = values.map((value) => 1 / (1 + used.filter((item) => item[key] === value).length));
    let draw = random() * weights.reduce((sum, weight) => sum + weight, 0);
    return values.find((_, i) => (draw -= weights[i]!) < 0) ?? values.at(-1)!;
  }
  const fonts = Object.keys(FONT_PRESETS) as (keyof typeof FONT_PRESETS)[];
  return { used, suggest: {
    edge: choices?.exact?.outline?.edge ?? choices?.edge ?? pick('edge', OUTLINE_EDGES),
    trim: choices?.exact?.outline?.trim?.preset ?? pick('trim', OUTLINE_TRIMS),
    body: choices?.exact?.typography?.body ?? choices?.letters ?? pick('body', fonts),
    display: choices?.exact?.typography?.display ?? choices?.letters ?? pick('display', fonts),
    instrument: choices?.exact?.sounds?.style ?? choices?.instrument ?? pick('instrument', SOUND_STYLES),
    scale: choices?.exact?.sounds?.scale ?? pick('scale', SOUND_SCALES),
    root: choices?.exact?.sounds?.root ?? pick('root', [196, 247, 294, 330, 370, 440, 494, 523, 587, 659]),
    celebrate: choices?.exact?.motion?.celebrate.preset ?? pick('celebrate', celebrateChoices(choices?.liveliness)),
    threshold: choices?.exact?.motion?.threshold.preset ?? pick('threshold', motionPresetNames('threshold')),
    ambient: choices?.exact?.ambient?.behaviour ?? (choices?.liveliness ? ambientFor(choices.liveliness).behaviour : undefined),
    ambientDensity: choices?.exact?.ambient?.density ?? (choices?.liveliness ? ambientFor(choices.liveliness).density : undefined),
    ambientMoves: choices?.exact?.ambient?.moves ?? (choices?.liveliness ? ambientFor(choices.liveliness).moves : undefined),
  } };
}

const template = ThemePackage.parse(readExample('harbour'));
const darkColors = deriveThemePalette(template, {}, {}, 'dark').colors;
const colorPins = (choices?: DesignChoices) => ({ ...choices?.mainColors, ...choices?.exact?.colors });
export function initialPalette(choices: DesignChoices | undefined, scheme: 'light' | 'dark') {
  const pins = colorPins(choices);
  if (!Object.keys(pins).length && !choices?.exact?.avatar) return undefined;
  const dark = scheme === 'dark';
  return checkPalettePins({ ...template, colors: dark ? darkColors : template.colors, scheme, avatar: choices?.exact?.avatar ?? template.avatar },
    pins, choices?.exact?.avatar !== undefined, dark ? template.colors : darkColors);
}

/** Apply only choices made by a person. A model's incompatible choice is not a reason to ignore them. */
export function applyDesignChoices(raw: Record<string, unknown>, choices: DesignChoices | undefined,
  scheme: 'light' | 'dark', direction?: ReturnType<typeof designDirection>, witness?: NonNullable<ReturnType<typeof initialPalette>>['witness']) {
  if (!choices) return { ...raw, scheme };
  const { colors: _colors, ...exact } = choices.exact ?? {};
  const input: Record<string, unknown> = { ...raw, scheme, ...exact };
  // Let structural feedback handle a malformed open group rather than swallowing its bad values.
  const outline = input.outline === undefined ? template.outline : ThemePackage.shape.outline.safeParse(input.outline).data;
  if (choices.edge && !exact.outline && outline) input.outline = { ...outline, edge: choices.edge,
    amp: choices.edge === 'straight' ? 0 : outline.amp || 4 };
  const typography = ThemePackage.shape.typography.safeParse(input.typography).data;
  if (choices.letters && !exact.typography && typography) input.typography = {
    ...typography, body: choices.letters, display: choices.letters,
  };
  if (choices.corners && !exact.shape) {
    const shape = ThemePackage.shape.shape.safeParse(input.shape).data;
    const radius = { square: 0, soft: 0.65, round: 1.5 }[choices.corners];
    if (shape) input.shape = { ...shape, radiusRem: radius, radiusSmRem: radius };
    if (!exact.outline) {
      const frame = ThemePackage.shape.outline.safeParse(input.outline).data ?? outline;
      if (frame) input.outline = { ...frame, radius: { square: 0, soft: 12, round: 24 }[choices.corners] };
    }
  }
  const motion = ThemePackage.shape.motion.safeParse(input.motion).data;
  if (choices.liveliness && !exact.motion && motion) {
    const durationMs = { calm: 1000, balanced: 650, lively: 400 }[choices.liveliness];
    const preferred = celebrateChoices(choices.liveliness);
    const preset = preferred.includes(motion.celebrate.preset) ? motion.celebrate.preset :
      direction?.suggest.celebrate ?? preferred[0] ?? motion.celebrate.preset;
    input.motion = { celebrate: { ...motion.celebrate, preset, durationMs }, threshold: { ...motion.threshold, durationMs } };
  }
  if (choices.liveliness && !exact.ambient) {
    const ambient = ambientFor(choices.liveliness);
    const before = ThemePackage.shape.ambient.safeParse(raw.ambient);
    if (ambient && before.success) input.ambient = { ...before.data, ...ambient };
  }
  if (choices.instrument && exact.sounds === undefined) {
    const before = ThemePackage.shape.sounds.safeParse(input.sounds);
    const base = before.success ? before.data ?? template.sounds : undefined;
    if (base) {
      const sounds = { ...base, style: choices.instrument };
      const fits = (gain: number) => {
        const { overrides, ...settings } = sounds;
        return !soundPackProblems(makeSoundPack({ ...settings, gain }, overrides)).length;
      };
      if (!fits(sounds.gain)) {
        const gains = Array.from({ length: 31 }, (_, i) => (i + 10) / 200)
          .sort((a, b) => Math.abs(a - base.gain) - Math.abs(b - base.gain));
        sounds.gain = gains.find(fits) ?? sounds.gain;
      }
      input.sounds = sounds;
    }
  }
  const pins = colorPins(choices);
  if (Object.keys(pins).length || exact.avatar) {
    const colors = ThemePackage.shape.colors.safeParse(raw.colors);
    const replyAvatar = ThemePackage.shape.avatar.safeParse(raw.avatar);
    // Let the correction round see malformed groups, even if a pin would mask the error.
    if (!replyAvatar.success) input.avatar = raw.avatar;
    if (colors.success) {
      input.colors = { ...colors.data, ...pins };
      if (replyAvatar.success) {
        const fallback = witness ?? initialPalette(choices, scheme)?.witness;
        const fitted = fitPalettePins({ colors: colors.data, avatar: exact.avatar ?? replyAvatar.data, scheme }, pins, fallback);
        if (fitted) { input.colors = fitted.colors; input.avatar = fitted.avatar; }
      }
    }
  }
  return input;
}
