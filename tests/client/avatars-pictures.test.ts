/**
 * Avatar pictures (S53, D-309 to D-314): the spec (eye colour default, retired hair read as long), the manifest-driven
 * composition plan (layer choice, order, placement maths, colour rules) and the art manifest's consistency with the
 * catalogue and the files. The pixels themselves are checked against the owner's approved renders in
 * `e2e/avatar-fixtures.spec.ts`. Fictional data only.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DARK_HAIR_LIFT, MANIFEST, MANIFEST_PALETTE, faceView, featureAndLip, irisColour, liftTowardWhite, planOf, stateOf, type State } from '../../src/client/avatars/compose.ts';
import { baseColors as DEFAULT_THEME_COLOURS } from '../../src/client/themes/base.ts';
import {
  ACCEPTED_HAIR,
  ALL_SPECIES,
  AVATAR_COLOURS,
  CREATURE_FAMILIES,
  CREATURE_FAMILY_KEYS,
  DEFAULT_EYE_COLOUR,
  EYE_COLOURS,
  EYE_COLOUR_NAMES,
  EYE_COLOUR_SWATCH,
  HAIR_COLOURS,
  PERSON_PARTS,
  READY_MADE,
  RETIRED_HAIR,
  SKIN_TONES,
  coloursClash,
  describeAvatar,
  generatedAvatar,
  normaliseAvatar,
  randomCreature,
  randomPerson,
  seededRandom,
  type CreatureSpec,
  type PersonSpec,
} from '../../src/shared/avatars.ts';
import { AvatarSpec } from '../../src/shared/contracts/avatars.ts';

const person = (over: Partial<PersonSpec> = {}): PersonSpec => ({
  v: 1,
  type: 'person',
  body: 'round',
  skin: 'skin5',
  face: 'round',
  hair: 'short',
  hairColor: 'brown',
  eyes: 'round',
  brows: 'curved',
  mouth: 'smile',
  glasses: 'none',
  cheeks: 'none',
  top: 'tshirt',
  topColor: 'teal',
  hat: 'none',
  accessory: 'none',
  accentColor: 'blue',
  pet: 'none',
  bg: 'circle',
  bgColor: 'mint',
  ...over,
});
const creature = (over: Partial<CreatureSpec> = {}): CreatureSpec => ({ v: 1, type: 'creature', family: 'animals', species: 'cat', color: 'orange', eyes: 'round', mouth: 'smile', hat: 'none', accessory: 'none', accentColor: 'blue', bg: 'circle', bgColor: 'mint', ...over });
const ops = (spec: PersonSpec | CreatureSpec) => planOf(stateOf(spec)).ops;
const tintOf = (spec: PersonSpec | CreatureSpec, file: string) => ops(spec).find((o) => o.f === file)?.tint;

describe('the spec: eye colour and the retired hair (D-310, D-311)', () => {
  it('a spec without an eye colour reads as honey; one with an eye colour is the same object', () => {
    const old = person();
    expect(old.eyeColor).toBeUndefined();
    expect(normaliseAvatar(old)).toEqual({ ...old, eyeColor: 'honey' });
    const set = person({ eyeColor: 'blue' });
    expect(normaliseAvatar(set)).toBe(set);
    expect(stateOf(old).eyeColor).toBe(DEFAULT_EYE_COLOUR);
    expect(DEFAULT_EYE_COLOUR).toBe('honey');
  });

  it('hijab and headscarf stay valid on read and show as long hair; they are never offered or produced', () => {
    for (const hair of RETIRED_HAIR) {
      const spec = person({ hair, eyeColor: 'green' });
      expect(AvatarSpec.safeParse(spec).success, hair).toBe(true);
      expect(normaliseAvatar(spec).type === 'person' && (normaliseAvatar(spec) as PersonSpec).hair, hair).toBe('long');
      expect(stateOf(spec).hair, hair).toBe('long');
      expect(ops(spec).map((o) => o.f), hair).toEqual(ops({ ...spec, hair: 'long' }).map((o) => o.f));
      expect(describeAvatar(spec, 'en'), hair).toContain('long hair');
      expect(describeAvatar(spec, 'tr').toLowerCase(), hair).toContain('uzun saçlı');
      expect(PERSON_PARTS.hair as readonly string[], hair).not.toContain(hair);
      expect(ACCEPTED_HAIR as readonly string[], hair).toContain(hair);
    }
    for (let seed = 1; seed <= 500; seed++) expect(RETIRED_HAIR as readonly string[]).not.toContain(randomPerson(seededRandom(seed)).hair);
  });

  it('the schema takes an eye colour of the six, refuses another, and refuses an unknown hair key', () => {
    for (const eyeColor of EYE_COLOURS) expect(AvatarSpec.safeParse(person({ eyeColor })).success, eyeColor).toBe(true);
    expect(AvatarSpec.safeParse({ ...person(), eyeColor: 'violet' }).success).toBe(false);
    expect(AvatarSpec.safeParse({ ...person(), hair: 'mohawk' }).success).toBe(false);
    expect(AvatarSpec.safeParse(creature({ eyeColor: 'grey' })).success).toBe(true);
  });

  it('Randomise draws an eye colour, never a body on its own or a near background colour, never a hat colour near either (1,000 draws each)', () => {
    const seen = new Set<string>();
    const packedSpecies = new Set<string>();
    for (let seed = 1; seed <= 1000; seed++) {
      const p = randomPerson(seededRandom(seed));
      const c = randomCreature(seededRandom(seed + 5000));
      seen.add(p.eyeColor!).add(c.eyeColor!);
      expect(EYE_COLOURS).toContain(p.eyeColor);
      expect(coloursClash(p.topColor, p.bgColor), JSON.stringify(p)).toBe(false);
      expect(coloursClash(c.color, c.bgColor), JSON.stringify(c)).toBe(false);
      expect(coloursClash(p.accentColor, p.topColor) || coloursClash(p.accentColor, p.bgColor)).toBe(false);
      if (c.accessory === 'backpack') packedSpecies.add(c.species);
    }
    expect([...seen].sort()).toEqual([...EYE_COLOURS].sort());
    expect(packedSpecies).toContain('fish');
  });
});

describe('backpack fitting and accessible names (S55, D-317)', () => {
  it('names the backpack exactly when drawn for people, every species, and ready-made and generated avatars', () => {
    const creatures = CREATURE_FAMILY_KEYS.flatMap((family) => CREATURE_FAMILIES[family].flatMap((species) => [
      creature({ family, species, accessory: 'none' }), creature({ family, species, accessory: 'backpack' }),
    ]));
    const all = [person(), person({ accessory: 'backpack' }), ...creatures, ...READY_MADE, ...Array.from({ length: 3000 }, (_, i) => generatedAvatar(`pupil-${i}`))];
    for (const spec of all) {
      const shows = ops(spec).some((o) => o.f === 'accessory-backpack');
      expect(shows, spec.type === 'creature' ? spec.species : spec.type).toBe(spec.accessory === 'backpack');
      expect(describeAvatar(spec, 'en').includes('backpack')).toBe(shows);
      expect(describeAvatar(spec, 'tr').includes('sırt çantalı')).toBe(shows);
    }
  });

  it('draws exactly one mounted pack per species and registers the 24 straps above the body details', () => {
    const rear = ['cat', 'bear', 'bunny', 'horns', 'fluffy', 'round', 'antenna', 'bigHead', 'apple', 'carrot', 'strawberry', 'astronaut', 'pilot', 'starKid'];
    const withoutStrap = ['rex', 'spikes', 'longNeck', 'dragon', 'unicorn', 'phoenix'];
    for (const species of ALL_SPECIES) {
      const back = MANIFEST.species[species]!.anchors.back;
      expect(back, species).toBeTruthy();
      const state = stateOf(creature({ species, accessory: 'backpack', hat: 'cap' }));
      const plan = planOf({ ...state, accessory: ['backpack', 'headphones'] }).ops;
      const packs = plan.filter((o) => o.f === 'accessory-backpack');
      expect(packs, species).toHaveLength(1);
      const pack = packs[0]!;
      expect(pack, species).toMatchObject({ source: MANIFEST.template.accessoryAnchors.back, target: [back.x, back.y], sx: back.scale, sy: back.scaleY ?? back.scale, angle: back.rotate });
      const body = plan.findIndex((o) => o.f === `creature-${species}`);
      expect(plan.indexOf(pack) < body, species).toBe(rear.includes(species));
      const straps = plan.filter((o) => o.f.startsWith('accessory-backpack-'));
      expect(straps, species).toHaveLength(withoutStrap.includes(species) ? 0 : 1);
      for (const strap of straps) {
        expect(strap, species).toMatchObject({ f: `accessory-backpack-${species}-strap`, source: [0, 0], target: [0, 0], sx: 1, sy: 1, angle: 0, tint: pack.tint });
        const at = plan.indexOf(strap);
        const details = plan.findIndex((o) => o.f === `creature-${species}-details`);
        expect(at, species).toBeGreaterThan(Math.max(body, details));
        expect(at, species).toBeLessThan(plan.findIndex((o) => o.f.startsWith('eyes-')));
      }
    }
  });
});

describe('face colours per skin tone and eye colour, at plan level (S53 review L1)', () => {
  // The pixel fixtures cannot see a wrong iris, lip or brow colour on their own: these parts are a fraction of a percent of the picture.
  const SKINS = SKIN_TONES.map((skin, i) => [skin, i + 1] as const);
  const roleOf = (f: string) => MANIFEST.layers.find((l) => l.f === f)!.tint;

  it('every person feature and lip layer (eyes, brows, mouths) is tinted with the colours of the skin tone, on all 12 skins', () => {
    for (const [skin, tone] of SKINS) {
      const want = featureAndLip(tone);
      const plan = planOf(stateOf(person({ skin, eyes: 'happy', brows: 'thick', mouth: 'grin', cheeks: 'freckles' })));
      const roles = plan.ops.map((o) => [o.f, roleOf(o.f), o.tint] as const);
      for (const [f, role, tint] of roles) {
        if (role === 'feature') expect(tint, `${skin} ${f}`).toBe(want.feature);
        if (role === 'lip') expect(tint, `${skin} ${f}`).toBe(want.lip);
      }
      expect(roles.some(([, role]) => role === 'feature'), skin).toBe(true);
      expect(roles.some(([, role]) => role === 'lip'), skin).toBe(true);
    }
    for (const eyes of PERSON_PARTS.eyes) for (const brows of PERSON_PARTS.brows) for (const mouth of PERSON_PARTS.mouth) {
      const plan = planOf(stateOf(person({ skin: 'skin12', eyes, brows, mouth })));
      const want = featureAndLip(12);
      for (const o of plan.ops) {
        if (roleOf(o.f) === 'feature') expect(o.tint, `${eyes} ${brows} ${mouth} ${o.f}`).toBe(want.feature);
        if (roleOf(o.f) === 'lip') expect(o.tint, `${eyes} ${brows} ${mouth} ${o.f}`).toBe(want.lip);
      }
    }
  });

  it('the iris of every eye colour on every skin is irisColour(eye, skin); a creature gets the plain colour', () => {
    for (const eyeColor of EYE_COLOURS) {
      for (const [skin, tone] of SKINS) {
        const irises = planOf(stateOf(person({ skin, eyeColor }))).ops.filter((o) => roleOf(o.f) === 'iris');
        expect(irises.length, `${eyeColor} ${skin}`).toBeGreaterThan(0);
        for (const o of irises) expect(o.tint, `${eyeColor} ${skin} ${o.f}`).toBe(irisColour(eyeColor, tone));
      }
      for (const o of planOf(stateOf(creature({ eyeColor }))).ops.filter((x) => roleOf(x.f) === 'iris')) expect(o.tint, eyeColor).toBe(MANIFEST.palette.iris[eyeColor]);
    }
  });

  it('the iris lift is at most 62 steps a channel, which only the face box of the pixel check can see (the iris is under 1 % of the picture)', () => {
    // Its whole-picture share limit (0.4 %) is above the iris's own area; the face box counts a pixel off by more than 24 (e2e/avatar-fixtures.spec.ts).
    for (const eye of ['brown', 'hazel'] as const)
      for (const tone of [10, 11, 12]) {
        const a = irisColour(eye, null);
        const b = irisColour(eye, tone);
        expect(Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))))).toBeLessThanOrEqual(62);
      }
  });
});

describe('accessible names with the eye colour (D-310)', () => {
  it('names the eye colour in English and Turkish, after the skin or hair and before the clothes', () => {
    const p = person({ eyeColor: 'hazel', hat: 'cap', skin: 'skin12' });
    expect(describeAvatar(p, 'en')).toBe('Person with short hair, deep brown skin, hazel eyes, a T-shirt and a cap');
    expect(describeAvatar(p, 'tr')).toBe('Kısa saçlı, çok koyu tenli, ela gözlü, tişörtlü ve şapkalı kişi');
    const c = creature({ eyeColor: 'green', hat: 'cap', accessory: 'scarf', color: 'blue' });
    expect(describeAvatar(c, 'en')).toBe('Blue cat with green eyes, a cap and a scarf');
    expect(describeAvatar(c, 'tr')).toBe('Yeşil gözlü, şapkalı ve atkılı mavi kedi');
    for (const eye of EYE_COLOURS) {
      expect(describeAvatar(creature({ eyeColor: eye }), 'en')).toContain(`${EYE_COLOUR_NAMES[eye].en} eyes`);
      expect(describeAvatar(creature({ eyeColor: eye }), 'tr')).toMatch(/gözlü/u);
    }
    expect(describeAvatar(creature(), 'en')).toBe('Orange cat with honey eyes'); // an older spec: honey
  });
});

describe('colour rules (the art manifest, D-309)', () => {
  it('feature and lip colours of the 12 skin tones are the interpolation between the stops, rounded half up', () => {
    for (let tone = 1; tone <= 12; tone++) expect(featureAndLip(tone), `skin ${tone}`).toEqual({ feature: MANIFEST.palette.feature[tone - 1], lip: MANIFEST.palette.lip[tone - 1] });
    // The stops themselves, and a tone in between.
    expect(featureAndLip(1)).toEqual({ feature: '#372C28', lip: '#DA8776' });
    expect(featureAndLip(12)).toEqual({ feature: '#B88262', lip: '#D99E88' });
  });

  it('the iris is lightened toward white for brown and hazel on skin 10, 11 and 12 only; creatures never', () => {
    expect(irisColour('brown', 5)).toBe('#915823');
    expect(irisColour('brown', 9)).toBe('#915823');
    expect(irisColour('brown', 10)).toBe(liftTowardWhite('#915823', 0.12));
    expect(irisColour('brown', 11)).toBe(liftTowardWhite('#915823', 0.2));
    expect(irisColour('brown', 12)).toBe(liftTowardWhite('#915823', 0.28));
    expect(irisColour('hazel', 10)).toBe(liftTowardWhite('#908134', 0.06));
    expect(irisColour('hazel', 12)).toBe(liftTowardWhite('#908134', 0.14));
    for (const eye of ['honey', 'green', 'blue', 'grey'] as const) expect(irisColour(eye, 12), eye).toBe(MANIFEST.palette.iris[eye]);
    expect(irisColour('brown', null)).toBe('#915823');
    // As drawn: the iris layer of a person on skin 12.
    expect(tintOf(person({ skin: 'skin12', eyeColor: 'brown' }), 'eyes-round-iris')).toBe('#B08761');
    expect(tintOf(creature({ eyeColor: 'brown' }), 'eyes-round-iris')).toBe('#915823');
  });

  it('very dark hair is lifted about 14 % toward white; other hair colours are the tokens', () => {
    expect(DARK_HAIR_LIFT).toBe(0.14);
    expect(tintOf(person({ hairColor: 'black' }), 'hair-short-front')).toBe(liftTowardWhite(MANIFEST_PALETTE.hair('black'), 0.14));
    expect(tintOf(person({ hairColor: 'darkBrown' }), 'hair-short-front')).toBe(liftTowardWhite(MANIFEST_PALETTE.hair('darkBrown'), 0.14));
    for (const h of HAIR_COLOURS.filter((x) => x !== 'black' && x !== 'darkBrown')) expect(tintOf(person({ hairColor: h }), 'hair-short-front'), h).toBe(MANIFEST_PALETTE.hair(h));
    // Within a few steps of the owner's hand-picked values in the manifest.
    for (const h of ['black', 'darkBrown']) {
      const mine = liftTowardWhite(MANIFEST_PALETTE.hair(h as 'black'), 0.14);
      const theirs = MANIFEST.palette.hairRenderOverrides[h]!;
      for (let i = 1; i < 7; i += 2) expect(Math.abs(parseInt(mine.slice(i, i + 2), 16) - parseInt(theirs.slice(i, i + 2), 16)), h).toBeLessThanOrEqual(5);
    }
  });

  it('the colours are the active theme: another palette tints the same layers differently', () => {
    const purple = { ...MANIFEST_PALETTE, colour: (c: (typeof AVATAR_COLOURS)[number]) => (c === 'teal' ? '#123456' : MANIFEST_PALETTE.colour(c)) };
    const plan = planOf(stateOf(person({ topColor: 'teal' })), purple);
    expect(plan.ops.find((o) => o.f === 'top-tshirt')!.tint).toBe('#123456');
    expect(planOf(stateOf(person({ topColor: 'teal' }))).ops.find((o) => o.f === 'top-tshirt')!.tint).toBe(MANIFEST_PALETTE.colour('teal'));
  });

  it('the veil comes before everything above the pattern exactly when the background and body colours clash (not only when equal)', () => {
    const pairs: Array<[(typeof AVATAR_COLOURS)[number], (typeof AVATAR_COLOURS)[number]]> = [['teal', 'teal'], ['red', 'pink'], ['green', 'teal'], ['blue', 'grey']];
    for (const [top, bg] of pairs) {
      const plan = planOf(stateOf(person({ topColor: top, bgColor: bg })));
      expect(plan.veil, `${top} on ${bg}`).toEqual({ color: '#FFFFFF', opacity: 0.5 });
      const first = plan.ops[plan.veilBefore]!;
      expect(MANIFEST.layers.find((l) => l.f === first.f)!.z).toBeGreaterThan(MANIFEST.palette.veil.zIndex);
      expect(plan.veilBefore === 0 || MANIFEST.layers.find((l) => l.f === plan.ops[plan.veilBefore - 1]!.f)!.z <= MANIFEST.palette.veil.zIndex).toBe(true);
    }
    expect(planOf(stateOf(person({ topColor: 'teal', bgColor: 'orange' }))).veil).toBeNull();
    expect(planOf(stateOf(creature({ color: 'red', bgColor: 'brown' }))).veil).not.toBeNull();
    expect(planOf(stateOf(creature({ color: 'red', bgColor: 'mint' }))).veil).toBeNull();
    // The pattern stays under the veil.
    const dots = planOf(stateOf(person({ topColor: 'teal', bgColor: 'teal', bg: 'dots' })));
    expect(dots.ops[0]!.f).toBe('bg-dots');
    expect(dots.veilBefore).toBeGreaterThan(0);
  });

  it('a hat or neck item is yellow when the extra colour is the body colour, else the extra colour; the crown keeps its own', () => {
    expect(tintOf(person({ hat: 'cap', accentColor: 'teal', topColor: 'teal', bgColor: 'orange' }), 'hat-cap')).toBe(MANIFEST_PALETTE.colour('yellow'));
    expect(tintOf(person({ hat: 'cap', accentColor: 'red', topColor: 'teal' }), 'hat-cap')).toBe(MANIFEST_PALETTE.colour('red'));
    expect(tintOf(creature({ hat: 'cap', accentColor: 'orange', color: 'orange' }), 'hat-cap')).toBe(MANIFEST_PALETTE.colour('yellow'));
    expect(ops(person({ hat: 'crown' })).filter((o) => o.f.startsWith('hat-crown')).every((o) => o.tint === null)).toBe(true);
  });

  it('colours the body by the clothes or creature colour; mane follows the manifest override; mouths take the light or dark creature feature colours by body colour', () => {
    expect(tintOf(person({ topColor: 'purple' }), 'top-tshirt')).toBe(MANIFEST_PALETTE.colour('purple'));
    expect(tintOf(creature({ family: 'mythical', species: 'unicorn', color: 'pink' }), 'creature-unicorn-mane')).toBe(MANIFEST_PALETTE.colour('purple'));
    expect(tintOf(creature({ family: 'mythical', species: 'unicorn', color: 'blue' }), 'creature-unicorn-mane')).toBe(MANIFEST_PALETTE.colour('pink'));
    // Dark bodies get light eyes-ink and lips (navy, brown, purple), light bodies the dark ones.
    expect(tintOf(creature({ color: 'navy', mouth: 'small' }), 'mouth-small')).toBe(MANIFEST.palette.creatureFeatures.dark.lip);
    expect(tintOf(creature({ color: 'yellow', mouth: 'small' }), 'mouth-small')).toBe(MANIFEST.palette.creatureFeatures.light.lip);
  });
});

describe('placement maths (the art manifest, D-309)', () => {
  it('slim and broad stretch the body and clothes horizontally about the centre; round and square do not', () => {
    for (const [body, k] of [['round', 1], ['square', 1], ['slim', 0.8125], ['broad', 1.25]] as const) {
      const top = ops(person({ body })).find((o) => o.f === (body === 'square' ? 'top-tshirt-square' : 'top-tshirt'))!;
      expect(top.sx, body).toBe(k);
      expect(top.sy, body).toBe(1);
      expect(top.source[0], body).toBe(512);
      expect(top.target[0], body).toBe(512);
    }
    // The face and the hair are not stretched.
    expect(ops(person({ body: 'broad' })).find((o) => o.f === 'face-round')!.sx).toBe(1);
    // The square body has its own pictures, drawn as they are.
    expect(ops(person({ body: 'square' })).some((o) => o.f === 'body-shoulders-square')).toBe(true);
  });

  it('a pet is moved by the pet offset; a person has no creature placements', () => {
    const pet = ops(person({ pet: 'cat' })).find((o) => o.f === 'pet-cat')!;
    expect(pet.target).toEqual([-75, -54]);
    expect(pet.source).toEqual([0, 0]);
    for (const o of ops(person({ eyes: 'big', hat: 'cap' }))) expect(o.side, o.f).toBeNull();
  });

  it('creature eyes: two halves at the species eye centre, spaced and scaled per species; a third eye on the forehead where the art has one', () => {
    for (const species of ALL_SPECIES) {
      const fit = MANIFEST.species[species]!;
      const [left, right] = ops(creature({ species, family: 'animals', eyes: 'round' })).filter((o) => o.f === 'eyes-round');
      expect(left!.side, species).toBe('left');
      expect(right!.side, species).toBe('right');
      expect(left!.source, species).toEqual(MANIFEST.template.eyeCenters[0]);
      expect(right!.source, species).toEqual(MANIFEST.template.eyeCenters[1]);
      expect(left!.target[0] + right!.target[0], species).toBeCloseTo(fit.eyeCenter[0] * 2, 6);
      expect(left!.target[1], species).toBe(fit.eyeCenter[1]);
      expect(left!.sx, species).toBe(fit.eyeScale);
    }
    const three = ops(creature({ species: 'threeEyes', family: 'aliens' })).filter((o) => o.f.startsWith('eye-third'));
    expect(three.length).toBeGreaterThan(0);
    expect(three[0]!.target).toEqual(MANIFEST.species['threeEyes']!.thirdEye!.point);
    expect(ops(creature({ species: 'cat' })).some((o) => o.f.startsWith('eye-third'))).toBe(false);
    // Antennae: only when asked (the creator never asks); then the cap moves to the override anchor.
    const base: State = stateOf(creature({ species: 'antennae', family: 'aliens', hat: 'cap' }));
    const hatAt = (s: State) => planOf(s).ops.find((o) => o.f === 'hat-cap')!.target;
    expect(hatAt(base)).toEqual([512, MANIFEST.species['antennae']!.hat.y]);
    expect(hatAt({ ...base, thirdEye: true })).toEqual([512, MANIFEST.species['antennae']!.thirdEye!.hatOverride!.y]);
  });

  it('every species puts its mouth, hat, head, neck and back items at its own anchors', () => {
    for (const species of ALL_SPECIES) {
      const fit = MANIFEST.species[species]!;
      const wearing = (over: Partial<CreatureSpec>) => ops(creature({ species, family: 'animals', ...over }));
      const mouth = wearing({ mouth: 'smile' }).find((o) => o.f.startsWith('mouth-'))!;
      expect(mouth.target, species).toEqual(fit.mouthCenter);
      expect(mouth.sx, species).toBe(fit.mouthScale);
      const hat = wearing({ hat: 'beanie' }).find((o) => o.f === 'hat-beanie')!;
      expect(hat.target, species).toEqual([fit.hat.x, fit.hat.y]);
      expect(hat.source, species).toEqual(MANIFEST.template.hatAnchor);
      expect(hat.sx, species).toBe(fit.hat.scale);
      const phones = wearing({ accessory: 'headphones' }).find((o) => o.f.startsWith('accessory-headphones'))!;
      expect(phones.target, species).toEqual([fit.anchors.head!.x, fit.anchors.head!.y]);
      expect(phones.sy, species).toBe(fit.anchors.head!.scaleY ?? fit.anchors.head!.scale);
      const scarf = wearing({ accessory: 'scarf' }).find((o) => o.f === 'accessory-scarf')!;
      expect(scarf.target, species).toEqual([fit.anchors.neck!.x, fit.anchors.neck!.y]);
      expect(scarf.angle, species).toBe(fit.anchors.neck!.rotate); // a scarf follows the neck
      const medal = wearing({ accessory: 'medal' }).filter((o) => o.f.startsWith('accessory-medal'));
      expect(medal.length, species).toBeGreaterThan(0);
      for (const m of medal) expect(m.angle, `${species} medal stays upright`).toBe(0);
    }
  });

  it('person hats and accessories use the person anchors with no scaling, and free props stay in canvas space', () => {
    for (const o of ops(person({ hat: 'cap', accessory: 'headphones' })).filter((x) => x.f.startsWith('hat-') || x.f.startsWith('accessory-'))) expect([o.sx, o.sy, o.angle], o.f).toEqual([1, 1, 0]);
    for (const accessory of ['wand', 'ball', 'book'] as const) for (const o of ops(creature({ species: 'rex', family: 'dinosaurs', accessory })).filter((x) => x.f.startsWith('accessory-'))) expect(o.source, o.f).toEqual(o.target);
  });

  it('layers follow the manifest order: background pattern, body, face, features, hair front, hat, extra, pet; a hat is under the creature front layers', () => {
    const order = ops(person({ bg: 'dots', hair: 'bun', hat: 'cap', accessory: 'book', pet: 'dog', glasses: 'round', cheeks: 'both', brows: 'thick' })).map((o) => o.f);
    const at = (f: string) => order.indexOf(f);
    expect(at('bg-dots')).toBe(0);
    const chain = ['body-shoulders', 'top-tshirt', 'hair-bun-back', 'face-round', 'cheeks-blush', 'brows-thick', 'mouth-smile', 'hair-bun-front', 'glasses-round', 'hat-cap', 'accessory-book', 'pet-dog'];
    for (let i = 1; i < chain.length; i++) expect(at(chain[i]!), `${chain[i - 1]} before ${chain[i]}`).toBeGreaterThan(at(chain[i - 1]!));
    const z = (f: string) => MANIFEST.layers.find((l) => l.f === f)!;
    const sorted = MANIFEST.layers.every((l, i, all) => i === 0 || all[i - 1]!.z < l.z || (all[i - 1]!.z === l.z && all[i - 1]!.o <= l.o));
    expect(sorted).toBe(true);
    expect(z('creature-cat-front').z).toBeGreaterThan(z('hat-cap').z); // ears stay in front of the hat
  });

  it('the face close-up window lies inside the picture for every species and for people', () => {
    for (const species of ALL_SPECIES) {
      const v = faceView({ type: 'creature', species });
      expect(v.side, species).toBeGreaterThan(200);
      expect(v.x, species).toBeGreaterThanOrEqual(0);
      expect(v.y, species).toBeGreaterThanOrEqual(0);
      expect(v.x + v.side, species).toBeLessThanOrEqual(1024);
      expect(v.y + v.side, species).toBeLessThanOrEqual(1024);
    }
    expect(faceView({ type: 'person' })).toEqual({ x: 246, y: 225, side: 532 });
  });
});

describe('the art manifest agrees with the catalogue and the files (D-309)', () => {
  const layerDir = join(import.meta.dirname, '..', '..', 'src', 'client', 'avatars', 'layers');

  it('every layer has its WebP file and the folder holds exactly the layers (no strays)', () => {
    const files = readdirSync(layerDir).filter((f) => f.endsWith('.webp')).sort();
    expect(files).toEqual([...new Set(MANIFEST.layers.map((l) => `${l.f}.webp`))].sort());
    expect(files).toHaveLength(253);
    expect(MANIFEST.layers.filter((l) => l.f === 'accessory-backpack')).toHaveLength(3);
    for (const l of MANIFEST.layers) expect(existsSync(join(layerDir, `${l.f}.webp`)), l.f).toBe(true);
  });

  it('knows all 30 species of the catalogue, the six eye colours, every option of every part, and nothing the catalogue lacks', () => {
    expect(Object.keys(MANIFEST.species).sort()).toEqual([...ALL_SPECIES].sort());
    expect([...MANIFEST.palette.iris ? Object.keys(MANIFEST.palette.iris) : []].sort()).toEqual([...EYE_COLOURS].sort());
    for (const eye of EYE_COLOURS) expect(EYE_COLOUR_SWATCH[eye], eye).toBe(MANIFEST.palette.iris[eye]);
    const used = (part: string, key: string) => MANIFEST.layers.some((l) => (l.when[part] as readonly unknown[] | undefined)?.includes(key));
    const needed = { hat: PERSON_PARTS.hat, accessory: PERSON_PARTS.accessory, glasses: PERSON_PARTS.glasses, pet: PERSON_PARTS.pet, top: PERSON_PARTS.top, face: PERSON_PARTS.face, brows: PERSON_PARTS.brows, cheeks: PERSON_PARTS.cheeks, eyes: PERSON_PARTS.eyes, background: PERSON_PARTS.bg };
    for (const [part, options] of Object.entries(needed)) for (const o of options) if (o !== 'none' && o !== 'circle') expect(used(part, o), `${part}.${o}`).toBe(true);
    for (const h of PERSON_PARTS.hair) if (h !== 'none') expect(used('hair', h), `hair.${h}`).toBe(true);
    for (const b of PERSON_PARTS.body) expect(MANIFEST.template.bodyScaleX[b], b).toBeGreaterThan(0);
    expect(SKIN_TONES).toHaveLength(MANIFEST.palette.skin.length);
    expect(HAIR_COLOURS).toEqual(Object.keys(MANIFEST.palette.hair));
  });

  it("the default theme's avatar tokens are the colours the art was approved with", () => {
    for (const c of AVATAR_COLOURS) expect(DEFAULT_THEME_COLOURS[`avatar-${c}`]!.toLowerCase(), c).toBe(MANIFEST.palette.app[c]!.toLowerCase());
    SKIN_TONES.forEach((_, i) => expect((DEFAULT_THEME_COLOURS as Record<string, string>)[`avatar-skin-${i + 1}`]!.toLowerCase()).toBe(MANIFEST.palette.skin[i]!.toLowerCase()));
    for (const h of HAIR_COLOURS) expect(DEFAULT_THEME_COLOURS[`avatar-hair-${h}`]!.toLowerCase(), h).toBe(MANIFEST.palette.hair[h]!.toLowerCase());
    expect(DEFAULT_THEME_COLOURS['avatar-white']!.toLowerCase()).toBe(MANIFEST.palette.veil.color.toLowerCase());
  });

  it('the generated avatar of any child draws without a missing layer', () => {
    const files = new Set(MANIFEST.layers.map((l) => l.f));
    for (let i = 0; i < 300; i++) for (const o of ops(generatedAvatar(`child-${i}`))) expect(files.has(o.f), o.f).toBe(true);
  });
});
