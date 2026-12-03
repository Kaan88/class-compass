/**
 * Frozen avatar defaults (S17c, D-169; S13c item 9, D-124). A child's avatar never changes or
 * disappears: the generated avatar of a child who never chose one and the 120 ready-made avatars are
 * pinned to the v1 copy captured from origin/main before S17c (`avatars-v1.golden.json`), and every
 * v1 catalogue key still exists, so every stored spec stays valid and is drawn as the same character.
 *
 * S53 (D-310, D-311): the frozen draws are unchanged, and each default only gains an eyeColor (a separate stable
 * hash, so nothing else about anybody's generated avatar moves). The one catalogue exception is the retired hair
 * keys hijab and headscarf (owner decision 2026-12-02): they are no longer offered but stay valid and show as long hair.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCEPTED_HAIR, AVATAR_COLOURS, CREATURE_FAMILIES, CREATURE_PARTS, EYE_COLOURS, HAIR_COLOURS, PERSON_PARTS, READY_MADE, RETIRED_HAIR, SKIN_TONES, generatedAvatar, hashOf, seededRandom } from '../../src/shared/avatars.ts';
import { AvatarSpec } from '../../src/shared/contracts/avatars.ts';

interface Golden {
  catalogue: {
    colours: string[];
    skinTones: string[];
    hairColours: string[];
    personParts: Record<string, string[]>;
    creatureFamilies: Record<string, string[]>;
    creatureParts: Record<string, string[]>;
  };
  generated: Array<[string, unknown]>;
  readyMade: unknown[];
}
const golden = JSON.parse(fs.readFileSync(new URL('./avatars-v1.golden.json', import.meta.url), 'utf8')) as Golden;

describe('frozen avatar defaults (D-169)', () => {
  it('the generated avatar of 20 fixed student ids is exactly the v1 one', () => {
    expect(golden.generated).toHaveLength(20);
    for (const [id, spec] of golden.generated) {
      const { eyeColor, ...rest } = generatedAvatar(id);
      expect(rest, id).toEqual(spec); // the frozen draws, draw for draw
      expect(EYE_COLOURS, id).toContain(eyeColor);
      expect(generatedAvatar(id).eyeColor, id).toBe(eyeColor); // stable
    }
  });

  it('all 120 ready-made avatars are exactly the v1 ones, in the same order', () => {
    expect(golden.readyMade).toHaveLength(120);
    expect(READY_MADE.map((s) => ({ ...s, eyeColor: undefined })).map((s) => JSON.parse(JSON.stringify(s)))).toEqual(golden.readyMade);
    for (const s of READY_MADE) expect(EYE_COLOURS).toContain(s.eyeColor);
    expect(new Set(READY_MADE.map((s) => s.eyeColor)).size).toBe(EYE_COLOURS.length); // the six colours all occur
  });

  it('the eye colours of the frozen defaults are pinned (the eyes:<seed> hash, D-310): 20 generated ids and the 120 ready-made avatars', () => {
    const expected = ['green', 'hazel', 'grey', 'hazel', 'blue', 'brown', 'honey', 'hazel', 'blue', 'honey', 'honey', 'hazel', 'grey', 'brown', 'hazel', 'hazel', 'hazel', 'grey', 'blue', 'grey'];
    expect(golden.generated.map(([id]) => generatedAvatar(id).eyeColor)).toEqual(expected);
    const code: Record<string, string> = { brown: 'b', honey: 'h', hazel: 'z', green: 'g', blue: 'u', grey: 'y' };
    expect(READY_MADE.map((x) => code[x.eyeColor!]).join('')).toBe('zhbyugbyzhbyybguzhugugzhzhugbyzhhzguguhzhzguhzybugbybyugzhugbyugguhzybhzzhbyguhzbyugbyughzybguhzbyughzguhzybhzguybguhzyb');
  });

  it('every frozen default is still a valid spec (the catalogue only grows)', () => {
    for (const spec of [...golden.readyMade, ...golden.generated.map(([, s]) => s)]) expect(AvatarSpec.safeParse(spec).success, JSON.stringify(spec)).toBe(true);
  });

  it('the hash and the random numbers are unchanged', () => {
    expect(hashOf('avatar:x')).toBe(45157638);
    expect(hashOf('')).toBe(2166136261);
    const r = seededRandom(1);
    expect([r(), r(), r()].map((x) => Math.round(x * 1e9))).toEqual([627073941, 2735721, 527447040]);
  });
});

describe('catalogue keys are only added, never removed or renamed (D-169)', () => {
  const missing = (v1: readonly string[], now: readonly string[]) => v1.filter((k) => !now.includes(k));
  it('colours, skin tones and hair colours', () => {
    expect(missing(golden.catalogue.colours, AVATAR_COLOURS)).toEqual([]);
    expect(missing(golden.catalogue.skinTones, SKIN_TONES)).toEqual([]);
    expect(missing(golden.catalogue.hairColours, HAIR_COLOURS)).toEqual([]);
  });
  it('person parts and their options', () => {
    for (const [part, options] of Object.entries(golden.catalogue.personParts)) {
      const now = (PERSON_PARTS as unknown as Record<string, readonly string[]>)[part];
      expect(now, part).toBeDefined();
      // Hair: the two retired keys are accepted on read but no longer offered (D-311).
      const accepted = part === 'hair' ? ACCEPTED_HAIR : now!;
      expect(missing(options, accepted), part).toEqual([]);
      if (part === 'hair') expect(RETIRED_HAIR.filter((k) => !(now as readonly string[]).includes(k))).toEqual([...RETIRED_HAIR]); // gone from the offered list
    }
  });
  it('creature families, their species and the creature parts', () => {
    for (const [family, species] of Object.entries(golden.catalogue.creatureFamilies)) {
      const now = (CREATURE_FAMILIES as unknown as Record<string, readonly string[]>)[family];
      expect(now, family).toBeDefined();
      expect(missing(species, now!), family).toEqual([]);
    }
    for (const [part, options] of Object.entries(golden.catalogue.creatureParts)) {
      const now = (CREATURE_PARTS as unknown as Record<string, readonly string[]>)[part];
      expect(now, part).toBeDefined();
      expect(missing(options, now!), part).toEqual([]);
    }
  });
});
