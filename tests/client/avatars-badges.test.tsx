// @vitest-environment jsdom
/**
 * Avatars and badge art (S13c items 1, 9–11, D-124; the avatars are pictures since S53, D-309): catalogue-only specs,
 * every random spec is valid and draws a canvas, 80+ badge icons with the tier shown by shape, 120+ ready-made
 * avatars, and the tokens exist (and contrast) in every theme. Fictional data only.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BadgeArt, GLYPHS } from '../../src/client/achievements/icons.tsx';
import { AvatarArt } from '../../src/client/avatars/AvatarArt.tsx';
import { MANIFEST, planOf, stateOf } from '../../src/client/avatars/compose.ts';
import { contrast } from '../../src/client/themes/contrast.ts';
import { themeTokens } from '../../src/client/themes/css.ts';
import { THEME_LIST } from '../../src/client/themes/registry.ts';
import { COLOR_TOKENS } from '../../src/client/themes/types.ts';
import { ACHIEVEMENT_TIERS, BADGE_ICONS, DEFAULT_ACHIEVEMENTS } from '../../src/shared/achievements.ts';
import { ALL_SPECIES, AVATAR_COLOURS, CREATURE_FAMILIES, CREATURE_FAMILY_KEYS, HAIR_COLOURS, OPTION_NAMES, PERSON_PARTS, READY_MADE, SKIN_TONES, describeAvatar, generatedAvatar, randomCreature, randomPerson, seededRandom, type CreatureFamily, type CreatureSpec } from '../../src/shared/avatars.ts';
import { AvatarSpec } from '../../src/shared/contracts/avatars.ts';

const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);

describe('badge icons (item 1)', () => {
  it('has at least 80 original glyphs, one per key, and every default uses a known icon', () => {
    expect(BADGE_ICONS.length).toBeGreaterThanOrEqual(80);
    expect(Object.keys(GLYPHS).sort()).toEqual([...BADGE_ICONS].sort());
    expect(new Set(Object.values(GLYPHS)).size).toBe(BADGE_ICONS.length);
    for (const d of DEFAULT_ACHIEVEMENTS) expect(BADGE_ICONS as readonly string[]).toContain(d.icon);
  });

  it('shows the tier by a different frame shape, uses theme tokens only and hides itself from screen readers', () => {
    const frames = new Set<string>();
    for (const tier of ACHIEVEMENT_TIERS) {
      const out = html(createElement(BadgeArt, { icon: 'star', tier }));
      expect(out).toContain(`data-tier="${tier}"`);
      expect(out).toContain('aria-hidden="true"');
      expect(out).not.toMatch(RAW_COLOUR);
      frames.add(out.replace(/fill="[^"]*"/g, ''));
    }
    expect(frames.size).toBe(ACHIEVEMENT_TIERS.length);
  });
});

describe('avatars (items 9–11)', () => {
  it('has 120+ distinct ready-made avatars, all valid specs', () => {
    expect(READY_MADE.length).toBeGreaterThanOrEqual(120);
    expect(new Set(READY_MADE.map((r) => JSON.stringify(r))).size).toBe(READY_MADE.length);
    for (const r of READY_MADE) expect(AvatarSpec.safeParse(r).success).toBe(true);
  });

  it('offers inclusive choices: 12 skin tones, many hair colours and styles, and no hijab or headscarf any more (D-311)', () => {
    expect(SKIN_TONES).toHaveLength(12);
    expect(PERSON_PARTS.hair).toEqual(expect.arrayContaining(['afro', 'braids']));
    expect(PERSON_PARTS.hair).not.toContain('hijab');
    expect(PERSON_PARTS.hair).not.toContain('headscarf');
    expect(HAIR_COLOURS.length).toBeGreaterThanOrEqual(10);
  });

  it('draws any random spec (property test) as one canvas with no text that could leak', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = seededRandom(seed);
      const spec = seed % 2 ? randomPerson(rnd) : randomCreature(rnd);
      expect(AvatarSpec.safeParse(spec).success, JSON.stringify(spec)).toBe(true);
      const out = html(createElement(AvatarArt, { spec, size: 64 }));
      expect(out.startsWith('<canvas'), JSON.stringify(spec)).toBe(true);
      expect(out).toContain('aria-hidden="true"');
      expect(out).not.toMatch(/<script|<image|href=|<svg/);
      // The plan draws something, in a palette of tokens, for every random spec.
      expect(planOf(stateOf(spec)).ops.length, JSON.stringify(spec)).toBeGreaterThan(3);
    }
    const g = generatedAvatar('00000000-0000-7000-8000-000000000001');
    expect(generatedAvatar('00000000-0000-7000-8000-000000000001')).toEqual(g);
    expect(html(createElement(AvatarArt, { spec: g, title: 'Ada' }))).toContain('role="img" aria-label="Ada"');
  });

  it('every theme defines the avatar and badge tokens; badge ink reads on every tier fill', () => {
    const needed = [
      ...AVATAR_COLOURS.map((c) => `avatar-${c}`),
      ...SKIN_TONES.map((_, i) => `avatar-skin-${i + 1}`),
      ...HAIR_COLOURS.map((h) => `avatar-hair-${h}`),
      'avatar-white',
      'badge-bronze',
      'badge-silver',
      'badge-gold',
      'badge-plain',
      'badge-ink',
    ];
    for (const n of needed) expect(COLOR_TOKENS as readonly string[], n).toContain(n);
    for (const theme of THEME_LIST) {
      const c = theme.colors as Record<string, string>;
      for (const n of needed) expect(c[n], `${theme.key} ${n}`).toMatch(/^#[0-9a-fA-F]{6}$/);
      for (const fill of ['badge-bronze', 'badge-silver', 'badge-gold', 'badge-plain']) expect(contrast(c['badge-ink']!, c[fill]!), `${theme.key} ${fill}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('recognisable creatures (S14a, D-146; pictures S53, D-309)', () => {
  const ALL_SPECIES_SPECS = CREATURE_FAMILY_KEYS.flatMap((family) => (CREATURE_FAMILIES[family] as readonly string[]).map((species) => ({ family, species })));
  const base = (family: CreatureFamily, species: string, over: Partial<CreatureSpec> = {}): CreatureSpec => ({
    v: 1,
    type: 'creature',
    family,
    species,
    color: 'blue',
    eyes: 'dots',
    mouth: 'smile',
    hat: 'none',
    accessory: 'none',
    accentColor: 'red',
    bg: 'circle',
    bgColor: 'yellow',
    ...over,
  });
  const filesOf = (spec: CreatureSpec) => planOf(stateOf(spec)).ops.map((o) => o.f);

  it('every species has its own body pictures, and no two share them', () => {
    const seen = new Map<string, string>();
    for (const { family, species } of ALL_SPECIES_SPECS) {
      const bodies = filesOf(base(family, species)).filter((f) => f.startsWith('creature-'));
      expect(bodies.length, species).toBeGreaterThan(0);
      for (const f of bodies) {
        expect(f, species).toContain(species);
        expect(seen.has(f), `${species} shares ${f} with ${seen.get(f)}`).toBe(false);
        seen.set(f, species);
      }
    }
  });

  it('the unicorn mane and every other layer that belongs in front of a hat is drawn after the hat, whatever the hat', () => {
    for (const hat of PERSON_PARTS.hat.filter((h) => h !== 'none')) {
      const ops = planOf(stateOf(base('mythical', 'unicorn', { hat }))).ops;
      const at = (pred: (f: string) => boolean) => ops.findIndex((o) => pred(o.f));
      const hatAt = at((f) => f.startsWith('hat-'));
      const maneAt = at((f) => f.includes('mane'));
      expect(hatAt, hat).toBeGreaterThan(0);
      expect(maneAt, hat).toBeGreaterThan(hatAt);
    }
  });

  it("a species' mouth comes from its own family (beak, jaw, snout, muzzle) and a person mouth only where the art says so", () => {
    const mouths = (family: CreatureFamily, species: string) => filesOf(base(family, species, { mouth: 'grin' })).filter((f) => f.startsWith('mouth-'));
    expect(mouths('mythical', 'phoenix').join()).toContain('beak-open');
    expect(mouths('dinosaurs', 'rex').join()).toContain('jaw-open');
    expect(mouths('dinosaurs', 'spikes').join()).toContain('snout-small-open');
    expect(mouths('dinosaurs', 'longNeck').join()).toContain('snout-small-open');
    expect(mouths('mythical', 'unicorn').join()).toContain('muzzle-open');
    expect(mouths('mythical', 'dragon').join()).toContain('snout-fangs-open');
    expect(mouths('animals', 'cat').join()).toContain('mouth-grin');
    for (const mouth of PERSON_PARTS.mouth) expect(filesOf(base('mythical', 'phoenix', { mouth })).filter((f) => f.startsWith('mouth-')).every((f) => f.includes('beak')), mouth).toBe(true);
  });

  it('the creature eyes are two placements, left and right half of one picture, spaced by the species (D-309)', () => {
    for (const { family, species } of ALL_SPECIES_SPECS) {
      const eyes = planOf(stateOf(base(family, species))).ops.filter((o) => o.f === 'eyes-dots');
      expect(eyes.map((e) => e.side), species).toEqual(['left', 'right']);
      const fit = MANIFEST.species[species]!;
      expect(eyes[1]!.target[0] - eyes[0]!.target[0], species).toBeCloseTo(fit.eyeSpacing, 6);
      expect(eyes[0]!.sx).toBeCloseTo(fit.eyeScale, 6);
    }
  });

  it('keeps every stored spec valid: the ready-made list and the catalogue did not change shape (D-124)', () => {
    expect(READY_MADE).toHaveLength(120);
    for (const r of READY_MADE) expect(AvatarSpec.safeParse(r).success).toBe(true);
    for (const species of ['rex', 'spikes', 'longNeck', 'unicorn', 'dragon', 'phoenix']) expect(ALL_SPECIES).toContain(species);
  });

  it('uses the Turkish names the owner confirmed; the English names stay', () => {
    const tr = (s: string) => OPTION_NAMES[`species.${s}`]!.tr;
    expect(['rex', 'spikes', 'longNeck', 'unicorn', 'dragon', 'phoenix'].map(tr)).toEqual(['tiranozor', 'stegozor', 'uzun boyunlu dinozor', 'tek boynuzlu at', 'ejderha', 'anka kuşu']);
    expect(OPTION_NAMES['species.phoenix']!.en).toBe('fire bird');
    expect(describeAvatar(base('dinosaurs', 'rex'), 'tr')).toBe('Bal rengi gözlü mavi tiranozor');
  });
});

describe('every badge in every theme (item 10, review fix)', () => {
  const VAR = /var\((--cc-[a-z0-9-]+)\)/g;
  const wellFormed = (svg: string) => {
    const doc = new DOMParser().parseFromString(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), 'image/svg+xml');
    return doc.getElementsByTagName('parsererror').length === 0 && doc.documentElement.nodeName === 'svg';
  };
  const art: string[] = [];
  for (const icon of BADGE_ICONS) for (const tier of ACHIEVEMENT_TIERS) for (const locked of [false, true]) art.push(html(createElement(BadgeArt, { icon, tier, locked })));
  const used = new Set(art.flatMap((svg) => [...svg.matchAll(VAR)].map((m) => m[1]!)));

  it('renders well-formed SVG for all of them', () => {
    expect(art.length).toBeGreaterThanOrEqual(BADGE_ICONS.length * ACHIEVEMENT_TIERS.length * 2);
    for (const svg of art) expect(wellFormed(svg), svg.slice(0, 120)).toBe(true);
    expect(used.size).toBeGreaterThanOrEqual(5);
  });

  it.each(THEME_LIST.map((t) => [t.key, t] as const))('every colour and style variable the badge art uses is defined by the %s theme', (_key, theme) => {
    const defined = new Map(themeTokens(theme));
    for (const v of used) {
      expect(defined.has(v), `${theme.key} ${v}`).toBe(true);
      expect(String(defined.get(v)).trim(), `${theme.key} ${v}`).not.toBe('');
    }
  });
});
