/**
 * Avatar catalogue (S13c items 9 and 11, D-124, D-125): every part and colour a student can pick in
 * the character creator, the ready-made avatars, the unlocks, the stable generated default and the
 * accessible names. The art is the owner's "elementary" picture set (S53, D-309: raster layers composed
 * by `src/client/avatars/`); nothing imitates an existing show's or game's characters, style or names.
 *
 * A saved avatar is a small JSON spec of catalogue keys only (no free text, no pictures), validated
 * on the server against this catalogue (`AvatarSpec` in contracts/avatars.ts): unknown parts or
 * colours are refused. Colours are KEYS mapped to theme tokens (`--cc-avatar-<colour>`), so every
 * theme restyles every avatar without changing what it means.
 */
import type { LocalizedTextValue } from './contracts/define.ts';

type Named<K extends string> = Readonly<Record<K, LocalizedTextValue>>;

// ---------------------------------------------------------------- colours (theme tokens)
export const AVATAR_COLOURS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'navy', 'purple', 'pink', 'brown', 'grey', 'mint'] as const;
export type AvatarColour = (typeof AVATAR_COLOURS)[number];
export const COLOUR_NAMES: Named<AvatarColour> = {
  red: { en: 'red', tr: 'kırmızı' },
  orange: { en: 'orange', tr: 'turuncu' },
  yellow: { en: 'yellow', tr: 'sarı' },
  green: { en: 'green', tr: 'yeşil' },
  teal: { en: 'teal', tr: 'petrol yeşili' },
  blue: { en: 'blue', tr: 'mavi' },
  navy: { en: 'navy', tr: 'lacivert' },
  purple: { en: 'purple', tr: 'mor' },
  pink: { en: 'pink', tr: 'pembe' },
  brown: { en: 'brown', tr: 'kahverengi' },
  grey: { en: 'grey', tr: 'gri' },
  mint: { en: 'mint', tr: 'nane yeşili' },
};

/**
 * Colour pairs that are hard to tell apart as body and background (S17c, D-169): contrast under
 * about 1.4:1 with a close hue in the default palette. The renderer lightens the background and rims
 * the body for these (and for equal colours); Randomise never picks them.
 */
export const AVATAR_NEAR_COLOURS: ReadonlyArray<readonly [AvatarColour, AvatarColour]> = [
  ['red', 'pink'],
  ['red', 'brown'],
  ['orange', 'pink'],
  ['green', 'teal'],
  ['teal', 'blue'],
  ['teal', 'grey'],
  ['blue', 'purple'],
  ['blue', 'grey'],
];
/** True when a body and its background would blend: the same colour or a near pair. */
export const coloursClash = (a: AvatarColour, b: AvatarColour): boolean => a === b || AVATAR_NEAR_COLOURS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** The background colour to use with a body colour: `bg` itself, or the first colour half the wheel away that does not clash. */
export function apartFrom(body: AvatarColour, bg: AvatarColour): AvatarColour {
  if (!coloursClash(body, bg)) return bg;
  const start = AVATAR_COLOURS.indexOf(bg);
  for (let i = 0; i < AVATAR_COLOURS.length; i++) {
    const c = AVATAR_COLOURS[(start + AVATAR_COLOURS.length / 2 + i) % AVATAR_COLOURS.length]!;
    if (!coloursClash(body, c)) return c;
  }
  return bg;
}

/**
 * The hat and extra colour to use: `accent` itself, or the first colour half the wheel away that is
 * near neither the body nor the background (S17c review), so a random hat never vanishes.
 */
export function accentApart(accent: AvatarColour, body: AvatarColour, bg: AvatarColour): AvatarColour {
  const ok = (c: AvatarColour) => !coloursClash(c, body) && !coloursClash(c, bg);
  if (ok(accent)) return accent;
  const start = AVATAR_COLOURS.indexOf(accent);
  for (let i = 0; i < AVATAR_COLOURS.length; i++) {
    const c = AVATAR_COLOURS[(start + AVATAR_COLOURS.length / 2 + i) % AVATAR_COLOURS.length]!;
    if (ok(c)) return c;
  }
  return accent;
}

/** A wide, inclusive range of skin tones (tokens `--cc-avatar-skin-1` … `-12`). */
export const SKIN_TONES = ['skin1', 'skin2', 'skin3', 'skin4', 'skin5', 'skin6', 'skin7', 'skin8', 'skin9', 'skin10', 'skin11', 'skin12'] as const;
export type SkinTone = (typeof SKIN_TONES)[number];
export const SKIN_NAMES: Named<SkinTone> = {
  skin1: { en: 'very light skin', tr: 'çok açık ten' },
  skin2: { en: 'light skin', tr: 'açık ten' },
  skin3: { en: 'light warm skin', tr: 'açık sıcak ten' },
  skin4: { en: 'light olive skin', tr: 'açık buğday ten' },
  skin5: { en: 'medium light skin', tr: 'orta açık ten' },
  skin6: { en: 'medium skin', tr: 'orta ten' },
  skin7: { en: 'olive skin', tr: 'buğday ten' },
  skin8: { en: 'tan skin', tr: 'esmer ten' },
  skin9: { en: 'medium dark skin', tr: 'orta koyu ten' },
  skin10: { en: 'brown skin', tr: 'kahverengi ten' },
  skin11: { en: 'dark brown skin', tr: 'koyu kahverengi ten' },
  skin12: { en: 'deep brown skin', tr: 'çok koyu ten' },
};

export const HAIR_COLOURS = ['black', 'darkBrown', 'brown', 'auburn', 'ginger', 'blonde', 'lightBlonde', 'grey', 'white', 'blue', 'pink', 'purple'] as const;
export type HairColour = (typeof HAIR_COLOURS)[number];
export const HAIR_COLOUR_NAMES: Named<HairColour> = {
  black: { en: 'black', tr: 'siyah' },
  darkBrown: { en: 'dark brown', tr: 'koyu kahverengi' },
  brown: { en: 'brown', tr: 'kahverengi' },
  auburn: { en: 'auburn', tr: 'kızıl kahve' },
  ginger: { en: 'ginger', tr: 'kızıl' },
  blonde: { en: 'blonde', tr: 'sarı' },
  lightBlonde: { en: 'light blonde', tr: 'açık sarı' },
  grey: { en: 'grey', tr: 'gri' },
  white: { en: 'white', tr: 'beyaz' },
  blue: { en: 'blue', tr: 'mavi' },
  pink: { en: 'pink', tr: 'pembe' },
  purple: { en: 'purple', tr: 'mor' },
};

/**
 * Eye colours (S53, D-310). Every person and creature has one; a spec saved before S53 has none and
 * shows `DEFAULT_EYE_COLOUR`, the approved look. The iris colours themselves live in the art manifest
 * (`src/client/avatars/layers.json`); they are not theme tokens.
 */
export const EYE_COLOURS = ['brown', 'honey', 'hazel', 'green', 'blue', 'grey'] as const;
export type EyeColour = (typeof EYE_COLOURS)[number];
export const DEFAULT_EYE_COLOUR: EyeColour = 'honey';
/** The iris colours as the creator's swatches show them (the art manifest's values; `tests/client/avatars-pictures.test.ts` compares). */
export const EYE_COLOUR_SWATCH: Readonly<Record<EyeColour, string>> = { brown: '#915823', honey: '#CF8933', hazel: '#908134', green: '#489858', blue: '#377FC4', grey: '#8795A5' };
export const EYE_COLOUR_NAMES: Named<EyeColour> = {
  brown: { en: 'brown', tr: 'kahverengi' },
  honey: { en: 'honey', tr: 'bal rengi' },
  hazel: { en: 'hazel', tr: 'ela' },
  green: { en: 'green', tr: 'yeşil' },
  blue: { en: 'blue', tr: 'mavi' },
  grey: { en: 'grey', tr: 'gri' },
};

// ---------------------------------------------------------------- person parts
/**
 * Hair options the creator offers. `hijab` and `headscarf` were removed on 2026-12-02 (owner decision, S53,
 * D-311): `RETIRED_HAIR` keeps them valid when a stored or frozen avatar is read, and `normaliseAvatar`
 * shows them as `long` hair. They are never offered and never produced by Randomise, the generated avatar
 * or the ready-made set. (The rule "keys are never removed" of D-169 has this one exception.)
 */
export const RETIRED_HAIR = ['hijab', 'headscarf'] as const;
export const PERSON_PARTS = {
  body: ['round', 'square', 'slim', 'broad'],
  face: ['round', 'oval', 'square', 'heart', 'long'],
  hair: ['none', 'short', 'spiky', 'curly', 'afro', 'long', 'ponytail', 'bun', 'braids', 'bob', 'sidePart', 'wavy', 'buzz', 'twoBuns'],
  eyes: ['dots', 'round', 'happy', 'wink', 'sparkle', 'sleepy', 'big', 'lashes'],
  brows: ['none', 'flat', 'raised', 'thick', 'curved'],
  mouth: ['smile', 'grin', 'laugh', 'small', 'tongue', 'calm', 'teeth', 'cat'],
  glasses: ['none', 'round', 'square', 'sunglasses', 'star'],
  cheeks: ['none', 'blush', 'freckles', 'both'],
  top: ['tshirt', 'hoodie', 'collar', 'stripes', 'dungarees', 'jumper', 'jersey', 'tunic'],
  hat: ['none', 'cap', 'beanie', 'crown', 'wizard', 'flowers', 'headband', 'party', 'bucket'],
  accessory: ['none', 'scarf', 'headphones', 'backpack', 'wand', 'ball', 'book', 'medal'],
  pet: ['none', 'cat', 'dog', 'bird', 'bunny', 'fish'],
  bg: ['circle', 'rings', 'stars', 'stripes', 'dots', 'waves', 'hills', 'sunburst'],
} as const;
export type PersonPart = keyof typeof PERSON_PARTS;
/** Every hair key a stored spec may hold: the offered ones and the two retired ones (read as `long`). */
export const ACCEPTED_HAIR = [...PERSON_PARTS.hair, ...RETIRED_HAIR] as const;
export type HairKey = (typeof ACCEPTED_HAIR)[number];

/**
 * Accessories a species cannot wear (the art has no back mount for a backpack on them). Frozen and stored
 * avatars may still hold one: it is not drawn and not named (`effectiveAccessory`), and the creator does
 * not offer it. The same table is in the art manifest (`tests/client/avatars-pictures.test.ts` compares).
 */
const PACK_WEARERS = ['rex', 'spikes', 'longNeck', 'dragon', 'unicorn'];
export function disallowedAccessories(species: string): readonly string[] {
  return PACK_WEARERS.includes(species) ? [] : ['backpack'];
}

/** Creature families (item 9) as the other "character type" in the same creator (item 11). */
export const CREATURE_FAMILIES = {
  animals: ['cat', 'bear', 'bunny'],
  monsters: ['blob', 'horns', 'fluffy'],
  robots: ['boxy', 'round', 'antenna'],
  aliens: ['antennae', 'threeEyes', 'bigHead'],
  dinosaurs: ['rex', 'spikes', 'longNeck'],
  fruits: ['apple', 'carrot', 'strawberry'],
  sea: ['fish', 'octopus', 'crab'],
  mythical: ['unicorn', 'dragon', 'phoenix'],
  space: ['astronaut', 'pilot', 'starKid'],
  sports: ['football', 'basketball', 'tennis'],
} as const;
export type CreatureFamily = keyof typeof CREATURE_FAMILIES;
export const CREATURE_FAMILY_KEYS = Object.keys(CREATURE_FAMILIES) as CreatureFamily[];
export const ALL_SPECIES = CREATURE_FAMILY_KEYS.flatMap((f) => CREATURE_FAMILIES[f] as readonly string[]);

export const CREATURE_PARTS = {
  eyes: PERSON_PARTS.eyes,
  mouth: PERSON_PARTS.mouth,
  hat: PERSON_PARTS.hat,
  accessory: PERSON_PARTS.accessory,
  bg: PERSON_PARTS.bg,
} as const;

export interface PersonSpec {
  v: 1;
  type: 'person';
  body: (typeof PERSON_PARTS.body)[number];
  skin: SkinTone;
  face: (typeof PERSON_PARTS.face)[number];
  hair: HairKey;
  hairColor: HairColour;
  eyes: (typeof PERSON_PARTS.eyes)[number];
  /** Absent in specs saved before S53: `honey` (D-310). */
  eyeColor?: EyeColour;
  brows: (typeof PERSON_PARTS.brows)[number];
  mouth: (typeof PERSON_PARTS.mouth)[number];
  glasses: (typeof PERSON_PARTS.glasses)[number];
  cheeks: (typeof PERSON_PARTS.cheeks)[number];
  top: (typeof PERSON_PARTS.top)[number];
  topColor: AvatarColour;
  hat: (typeof PERSON_PARTS.hat)[number];
  accessory: (typeof PERSON_PARTS.accessory)[number];
  accentColor: AvatarColour;
  pet: (typeof PERSON_PARTS.pet)[number];
  bg: (typeof PERSON_PARTS.bg)[number];
  bgColor: AvatarColour;
}

export interface CreatureSpec {
  v: 1;
  type: 'creature';
  family: CreatureFamily;
  species: string;
  color: AvatarColour;
  eyes: (typeof PERSON_PARTS.eyes)[number];
  eyeColor?: EyeColour;
  mouth: (typeof PERSON_PARTS.mouth)[number];
  hat: (typeof PERSON_PARTS.hat)[number];
  accessory: (typeof PERSON_PARTS.accessory)[number];
  accentColor: AvatarColour;
  bg: (typeof PERSON_PARTS.bg)[number];
  bgColor: AvatarColour;
}

export type AvatarSpecValue = PersonSpec | CreatureSpec;

// ---------------------------------------------------------------- names (accessible names, creator labels)
export const PART_LABELS: Named<PersonPart | 'type' | 'family' | 'species' | 'skin' | 'hairColor' | 'eyeColor' | 'topColor' | 'accentColor' | 'bgColor' | 'color'> = {
  type: { en: 'Character type', tr: 'Karakter türü' },
  family: { en: 'Family', tr: 'Aile' },
  species: { en: 'Character', tr: 'Karakter' },
  body: { en: 'Body', tr: 'Gövde' },
  skin: { en: 'Skin tone', tr: 'Ten rengi' },
  face: { en: 'Face shape', tr: 'Yüz şekli' },
  hair: { en: 'Hair', tr: 'Saç' },
  hairColor: { en: 'Hair colour', tr: 'Saç rengi' },
  eyes: { en: 'Eyes', tr: 'Gözler' },
  eyeColor: { en: 'Eye colour', tr: 'Göz rengi' },
  brows: { en: 'Eyebrows', tr: 'Kaşlar' },
  mouth: { en: 'Mouth', tr: 'Ağız' },
  glasses: { en: 'Glasses', tr: 'Gözlük' },
  cheeks: { en: 'Cheeks', tr: 'Yanaklar' },
  top: { en: 'Clothes', tr: 'Kıyafet' },
  topColor: { en: 'Clothes colour', tr: 'Kıyafet rengi' },
  hat: { en: 'Hat', tr: 'Şapka' },
  accessory: { en: 'Extra', tr: 'Aksesuar' },
  accentColor: { en: 'Extra colour', tr: 'Aksesuar rengi' },
  pet: { en: 'Pet', tr: 'Evcil hayvan' },
  bg: { en: 'Background', tr: 'Arka plan' },
  bgColor: { en: 'Background colour', tr: 'Arka plan rengi' },
  color: { en: 'Colour', tr: 'Renk' },
};

export const OPTION_NAMES: Readonly<Record<string, LocalizedTextValue>> = {
  // body
  'body.round': { en: 'round', tr: 'yuvarlak' },
  'body.square': { en: 'square', tr: 'köşeli' },
  'body.slim': { en: 'slim', tr: 'ince' },
  'body.broad': { en: 'broad', tr: 'geniş' },
  // face
  'face.round': { en: 'round face', tr: 'yuvarlak yüz' },
  'face.oval': { en: 'oval face', tr: 'oval yüz' },
  'face.square': { en: 'square face', tr: 'köşeli yüz' },
  'face.heart': { en: 'heart-shaped face', tr: 'kalp biçimli yüz' },
  'face.long': { en: 'long face', tr: 'uzun yüz' },
  // hair
  'hair.none': { en: 'no hair', tr: 'saçsız' },
  'hair.short': { en: 'short hair', tr: 'kısa saç' },
  'hair.spiky': { en: 'spiky hair', tr: 'dikenli saç' },
  'hair.curly': { en: 'curly hair', tr: 'kıvırcık saç' },
  'hair.afro': { en: 'afro hair', tr: 'afro saç' },
  'hair.long': { en: 'long hair', tr: 'uzun saç' },
  'hair.ponytail': { en: 'a ponytail', tr: 'at kuyruğu' },
  'hair.bun': { en: 'a bun', tr: 'topuz' },
  'hair.braids': { en: 'braids', tr: 'örgüler' },
  'hair.bob': { en: 'a bob', tr: 'küt saç' },
  'hair.sidePart': { en: 'side-parted hair', tr: 'yandan ayrık saç' },
  'hair.wavy': { en: 'wavy hair', tr: 'dalgalı saç' },
  'hair.buzz': { en: 'very short hair', tr: 'çok kısa saç' },
  'hair.twoBuns': { en: 'two buns', tr: 'iki topuz' },
  // eyes
  'eyes.dots': { en: 'dot eyes', tr: 'nokta gözler' },
  'eyes.round': { en: 'round eyes', tr: 'yuvarlak gözler' },
  'eyes.happy': { en: 'happy eyes', tr: 'mutlu gözler' },
  'eyes.wink': { en: 'a wink', tr: 'göz kırpma' },
  'eyes.sparkle': { en: 'sparkly eyes', tr: 'parlak gözler' },
  'eyes.sleepy': { en: 'sleepy eyes', tr: 'uykulu gözler' },
  'eyes.big': { en: 'big eyes', tr: 'iri gözler' },
  'eyes.lashes': { en: 'eyes with lashes', tr: 'kirpikli gözler' },
  // brows
  'brows.none': { en: 'no eyebrows', tr: 'kaşsız' },
  'brows.flat': { en: 'straight eyebrows', tr: 'düz kaşlar' },
  'brows.raised': { en: 'raised eyebrows', tr: 'kalkık kaşlar' },
  'brows.thick': { en: 'thick eyebrows', tr: 'kalın kaşlar' },
  'brows.curved': { en: 'curved eyebrows', tr: 'kavisli kaşlar' },
  // mouth
  'mouth.smile': { en: 'a smile', tr: 'gülümseme' },
  'mouth.grin': { en: 'a big grin', tr: 'kocaman sırıtış' },
  'mouth.laugh': { en: 'a laugh', tr: 'kahkaha' },
  'mouth.small': { en: 'a small mouth', tr: 'küçük ağız' },
  'mouth.tongue': { en: 'a cheeky tongue', tr: 'dil çıkarma' },
  'mouth.calm': { en: 'a calm mouth', tr: 'sakin ağız' },
  'mouth.teeth': { en: 'a toothy smile', tr: 'dişli gülüş' },
  'mouth.cat': { en: 'a cat smile', tr: 'kedi gülüşü' },
  // glasses
  'glasses.none': { en: 'no glasses', tr: 'gözlüksüz' },
  'glasses.round': { en: 'round glasses', tr: 'yuvarlak gözlük' },
  'glasses.square': { en: 'square glasses', tr: 'köşeli gözlük' },
  'glasses.sunglasses': { en: 'sunglasses', tr: 'güneş gözlüğü' },
  'glasses.star': { en: 'star glasses', tr: 'yıldız gözlük' },
  // cheeks
  'cheeks.none': { en: 'plain cheeks', tr: 'sade yanaklar' },
  'cheeks.blush': { en: 'rosy cheeks', tr: 'pembe yanaklar' },
  'cheeks.freckles': { en: 'freckles', tr: 'çiller' },
  'cheeks.both': { en: 'freckles and rosy cheeks', tr: 'çiller ve pembe yanaklar' },
  // top
  'top.tshirt': { en: 'a T-shirt', tr: 'tişört' },
  'top.hoodie': { en: 'a hoodie', tr: 'kapüşonlu' },
  'top.collar': { en: 'a collared shirt', tr: 'yakalı gömlek' },
  'top.stripes': { en: 'a striped top', tr: 'çizgili üst' },
  'top.dungarees': { en: 'dungarees', tr: 'salopet' },
  'top.jumper': { en: 'a jumper with a heart', tr: 'kalpli kazak' },
  'top.jersey': { en: 'a sports shirt', tr: 'forma' },
  'top.tunic': { en: 'a tunic', tr: 'tunik' },
  // hat
  'hat.none': { en: 'no hat', tr: 'şapkasız' },
  'hat.cap': { en: 'a cap', tr: 'şapka' },
  'hat.beanie': { en: 'a beanie', tr: 'bere' },
  'hat.crown': { en: 'a crown', tr: 'taç' },
  'hat.wizard': { en: 'a wizard hat', tr: 'büyücü şapkası' },
  'hat.flowers': { en: 'a flower band', tr: 'çiçek tacı' },
  'hat.headband': { en: 'a headband', tr: 'saç bandı' },
  'hat.party': { en: 'a party hat', tr: 'parti şapkası' },
  'hat.bucket': { en: 'a bucket hat', tr: 'balıkçı şapkası' },
  // accessory
  'accessory.none': { en: 'no extra', tr: 'aksesuarsız' },
  'accessory.scarf': { en: 'a scarf', tr: 'atkı' },
  'accessory.headphones': { en: 'headphones', tr: 'kulaklık' },
  'accessory.backpack': { en: 'a backpack', tr: 'sırt çantası' },
  'accessory.wand': { en: 'a magic wand', tr: 'sihirli değnek' },
  'accessory.ball': { en: 'a ball', tr: 'top' },
  'accessory.book': { en: 'a book', tr: 'kitap' },
  'accessory.medal': { en: 'a medal', tr: 'madalya' },
  // pet
  'pet.none': { en: 'no pet', tr: 'evcil hayvansız' },
  'pet.cat': { en: 'a pet cat', tr: 'kedi' },
  'pet.dog': { en: 'a pet dog', tr: 'köpek' },
  'pet.bird': { en: 'a pet bird', tr: 'kuş' },
  'pet.bunny': { en: 'a pet bunny', tr: 'tavşan' },
  'pet.fish': { en: 'a pet fish', tr: 'balık' },
  // backgrounds
  'bg.circle': { en: 'plain', tr: 'sade' },
  'bg.rings': { en: 'rings', tr: 'halkalar' },
  'bg.stars': { en: 'stars', tr: 'yıldızlar' },
  'bg.stripes': { en: 'stripes', tr: 'çizgiler' },
  'bg.dots': { en: 'dots', tr: 'noktalar' },
  'bg.waves': { en: 'waves', tr: 'dalgalar' },
  'bg.hills': { en: 'hills', tr: 'tepeler' },
  'bg.sunburst': { en: 'sunburst', tr: 'güneş ışınları' },
  // types and families
  'type.person': { en: 'person', tr: 'insan' },
  'type.creature': { en: 'creature', tr: 'yaratık' },
  'family.animals': { en: 'Animals', tr: 'Hayvanlar' },
  'family.monsters': { en: 'Monsters', tr: 'Canavarlar' },
  'family.robots': { en: 'Robots', tr: 'Robotlar' },
  'family.aliens': { en: 'Aliens', tr: 'Uzaylılar' },
  'family.dinosaurs': { en: 'Dinosaurs', tr: 'Dinozorlar' },
  'family.fruits': { en: 'Fruit and vegetables', tr: 'Meyve ve sebzeler' },
  'family.sea': { en: 'Sea creatures', tr: 'Deniz canlıları' },
  'family.mythical': { en: 'Mythical creatures', tr: 'Efsanevi yaratıklar' },
  'family.space': { en: 'Space explorers', tr: 'Uzay kaşifleri' },
  'family.sports': { en: 'Sports characters', tr: 'Spor karakterleri' },
  // species
  'species.cat': { en: 'cat', tr: 'kedi' },
  'species.bear': { en: 'bear', tr: 'ayı' },
  'species.bunny': { en: 'bunny', tr: 'tavşan' },
  'species.blob': { en: 'blob monster', tr: 'pelte canavar' },
  'species.horns': { en: 'horned monster', tr: 'boynuzlu canavar' },
  'species.fluffy': { en: 'fluffy monster', tr: 'pofuduk canavar' },
  'species.boxy': { en: 'boxy robot', tr: 'kutu robot' },
  'species.round': { en: 'round robot', tr: 'yuvarlak robot' },
  'species.antenna': { en: 'antenna robot', tr: 'antenli robot' },
  'species.antennae': { en: 'alien with antennae', tr: 'antenli uzaylı' },
  'species.threeEyes': { en: 'three-eyed alien', tr: 'üç gözlü uzaylı' },
  'species.bigHead': { en: 'big-headed alien', tr: 'koca kafalı uzaylı' },
  // S14a (D-146): Turkish dinosaur and mythical names confirmed by the owner; lower case like every
  // option name, because they are read inside the avatar's name ("Mavi tiranozor").
  'species.rex': { en: 'little rex', tr: 'tiranozor' },
  'species.spikes': { en: 'spiky dinosaur', tr: 'stegozor' },
  'species.longNeck': { en: 'long-necked dinosaur', tr: 'uzun boyunlu dinozor' },
  'species.apple': { en: 'apple friend', tr: 'elma dostu' },
  'species.carrot': { en: 'carrot friend', tr: 'havuç dostu' },
  'species.strawberry': { en: 'strawberry friend', tr: 'çilek dostu' },
  'species.fish': { en: 'fish', tr: 'balık' },
  'species.octopus': { en: 'octopus', tr: 'ahtapot' },
  'species.crab': { en: 'crab', tr: 'yengeç' },
  'species.unicorn': { en: 'unicorn', tr: 'tek boynuzlu at' },
  'species.dragon': { en: 'dragon', tr: 'ejderha' },
  'species.phoenix': { en: 'fire bird', tr: 'anka kuşu' },
  'species.astronaut': { en: 'astronaut', tr: 'astronot' },
  'species.pilot': { en: 'rocket pilot', tr: 'roket pilotu' },
  'species.starKid': { en: 'star kid', tr: 'yıldız çocuk' },
  'species.football': { en: 'football buddy', tr: 'futbol topu dostu' },
  'species.basketball': { en: 'basketball buddy', tr: 'basketbol topu dostu' },
  'species.tennis': { en: 'tennis ball buddy', tr: 'tenis topu dostu' },
};

// ---------------------------------------------------------------- unlocks (earn a badge to unlock a part)
/** `part.option` → the default achievement key that unlocks it (any class+subject, a live award). */
export const AVATAR_UNLOCKS: Readonly<Record<string, string>> = {
  'hat.crown': 'goals.getter3',
  'hat.wizard': 'reflections.r5',
  'glasses.star': 'goals.firstReached',
  'accessory.medal': 'homework.done5',
  'accessory.wand': 'teacher.wordWizard',
  'bg.sunburst': 'evidence.collector5',
  'bg.stars': 'evidence.first',
};

/** The parts of a spec that need an unlock, as `part.option` keys. */
export function lockedPartsOf(spec: AvatarSpecValue): string[] {
  const keys = [`hat.${spec.hat}`, `accessory.${spec.accessory}`, `bg.${spec.bg}`, ...(spec.type === 'person' ? [`glasses.${spec.glasses}`] : [])];
  return keys.filter((k) => k in AVATAR_UNLOCKS);
}

// ---------------------------------------------------------------- generation
// The stable defaults (the generated avatar of a child who never chose one, the 120 ready-made
// avatars) and their hash and random numbers are FROZEN in `avatarDefaults.ts` (S17c, D-169), so
// this catalogue can grow without changing anybody's avatar. Keys here are only ever added, never
// removed or renamed (CONVENTIONS "Avatars"; `tests/client/avatars-defaults.test.ts`), with the one
// exception of the retired hair keys (D-311).
import { generatedAvatar as frozenGeneratedAvatar, hashOf, READY_MADE as FROZEN_READY_MADE, seededRandom } from './avatarDefaults.ts';
export { hashOf, seededRandom };

/** The eye colour of a frozen default: its own stable hash, so the frozen draws and everything else stay as they were (S53, D-310). */
const eyeColourOf = (seed: string): EyeColour => EYE_COLOURS[hashOf(`eyes:${seed}`) % EYE_COLOURS.length]!;
/** The avatar shown before a student chooses one (frozen draws, D-169; the eye colour is derived separately, D-310). */
export const generatedAvatar = (studentId: string): CreatureSpec => ({ ...frozenGeneratedAvatar(studentId), eyeColor: eyeColourOf(`avatar:${studentId}`) });
/** The 120 ready-made avatars (frozen, D-169); each gains an eye colour from a separate stable hash (D-310). */
export const READY_MADE: readonly CreatureSpec[] = FROZEN_READY_MADE.map((s, i) => ({ ...s, eyeColor: eyeColourOf(`${s.family}.${s.species}.${i % 4}`) }));

/**
 * A spec as it is read (S53, D-310, D-311): the retired hair keys become `long`, and an avatar saved
 * before S53 gets the approved `honey` eyes. Returns the same object when nothing changes. Everything that
 * draws or names an avatar goes through this; stored rows are not rewritten.
 */
export function normaliseAvatar<T extends AvatarSpecValue>(spec: T): T {
  const retired = spec.type === 'person' && (RETIRED_HAIR as readonly string[]).includes(spec.hair);
  if (!retired && spec.eyeColor) return spec;
  return { ...spec, ...(retired ? { hair: 'long' } : {}), eyeColor: spec.eyeColor ?? DEFAULT_EYE_COLOUR };
}

/** The accessory that is really drawn and named: a species that cannot wear it has none. */
export const effectiveAccessory = (spec: AvatarSpecValue): (typeof PERSON_PARTS.accessory)[number] =>
  spec.type === 'creature' && disallowedAccessories(spec.species).includes(spec.accessory) ? 'none' : spec.accessory;

/**
 * A spec as it is written (S53 review): what the creator would offer. A retired hair key becomes `long` and an
 * accessory the species cannot wear becomes `none`; a frozen ready-made avatar with a backpack on a species with
 * no back mount is saved without it. `studentSetAvatar` refuses what this would change, so every sender uses it.
 */
export function storableAvatar<T extends AvatarSpecValue>(spec: T): T {
  const hair = spec.type === 'person' && (RETIRED_HAIR as readonly string[]).includes(spec.hair) ? { hair: 'long' } : {};
  const accessory = effectiveAccessory(spec) === spec.accessory ? {} : { accessory: 'none' };
  return Object.keys(hair).length || Object.keys(accessory).length ? ({ ...spec, ...hair, ...accessory } as T) : spec;
}

const pick = <T,>(xs: readonly T[], rnd: () => number): T => xs[Math.floor(rnd() * xs.length)]!;
const withoutLocked = <T extends string>(part: string, xs: readonly T[]) => xs.filter((x) => !(`${part}.${x}` in AVATAR_UNLOCKS));

/**
 * A random person (only parts that need no unlock). The background never has the clothes' colour or
 * a near one (S17c, D-169), and the hat and extra colour is near neither (S17c review); the fix-ups
 * draw no extra numbers, so seeded results stay the same otherwise.
 */
export function randomPerson(rnd: () => number): PersonSpec {
  const s = drawPerson(rnd);
  const bgColor = apartFrom(s.topColor, s.bgColor);
  return { ...s, bgColor, accentColor: accentApart(s.accentColor, s.topColor, bgColor) };
}

function drawPerson(rnd: () => number): PersonSpec {
  const p = PERSON_PARTS;
  return {
    v: 1,
    type: 'person',
    body: pick(p.body, rnd),
    skin: pick(SKIN_TONES, rnd),
    face: pick(p.face, rnd),
    hair: pick(p.hair, rnd),
    hairColor: pick(HAIR_COLOURS, rnd),
    eyes: pick(p.eyes, rnd),
    brows: pick(p.brows, rnd),
    mouth: pick(p.mouth, rnd),
    glasses: rnd() < 0.6 ? 'none' : pick(withoutLocked('glasses', p.glasses), rnd),
    cheeks: pick(p.cheeks, rnd),
    top: pick(p.top, rnd),
    topColor: pick(AVATAR_COLOURS, rnd),
    hat: rnd() < 0.55 ? 'none' : pick(withoutLocked('hat', p.hat), rnd),
    accessory: rnd() < 0.5 ? 'none' : pick(withoutLocked('accessory', p.accessory), rnd),
    accentColor: pick(AVATAR_COLOURS, rnd),
    pet: rnd() < 0.6 ? 'none' : pick(p.pet, rnd),
    bg: pick(withoutLocked('bg', p.bg), rnd),
    bgColor: pick(AVATAR_COLOURS, rnd),
    eyeColor: pick(EYE_COLOURS, rnd),
  };
}

/** A random creature of a family (any family when omitted); never on a background of its own colour or a near one (D-169), hat and extra apart from both (S17c review). */
export function randomCreature(rnd: () => number, family?: CreatureFamily): CreatureSpec {
  const s = drawCreature(rnd, family);
  const bgColor = apartFrom(s.color, s.bgColor);
  return { ...s, bgColor, accentColor: accentApart(s.accentColor, s.color, bgColor) };
}

function drawCreature(rnd: () => number, family?: CreatureFamily): CreatureSpec {
  const f = family ?? pick(CREATURE_FAMILY_KEYS, rnd);
  const c = CREATURE_PARTS;
  const species = pick(CREATURE_FAMILIES[f], rnd);
  return {
    v: 1,
    type: 'creature',
    family: f,
    species,
    color: pick(AVATAR_COLOURS, rnd),
    eyes: pick(c.eyes, rnd),
    mouth: pick(c.mouth, rnd),
    hat: rnd() < 0.6 ? 'none' : pick(withoutLocked('hat', c.hat), rnd),
    accessory: rnd() < 0.6 ? 'none' : pick(withoutLocked('accessory', c.accessory).filter((a) => !disallowedAccessories(species).includes(a)), rnd),
    accentColor: pick(AVATAR_COLOURS, rnd),
    bg: pick(withoutLocked('bg', c.bg), rnd),
    bgColor: pick(AVATAR_COLOURS, rnd),
    eyeColor: pick(EYE_COLOURS, rnd),
  };
}

// ---------------------------------------------------------------- accessible name
const nameOf = (key: string, locale: 'en' | 'tr') => OPTION_NAMES[key]?.[locale] ?? '';

/**
 * Turkish "with …" forms (S17c, D-169): Turkish names an avatar by what it has before the noun
 * ("Şapkalı ve atkılı mavi kedi"), not "…, şapka ve atkı ile". Every hat, accessory, glasses, pet,
 * hair and clothes option has one (test-enforced); skin tones add "-li" to their "… ten" name.
 */
export const TR_WITH: Readonly<Record<string, string>> = {
  'hat.cap': 'şapkalı',
  'hat.beanie': 'bereli',
  'hat.crown': 'taçlı',
  'hat.wizard': 'büyücü şapkalı',
  'hat.flowers': 'çiçek taçlı',
  'hat.headband': 'saç bantlı',
  'hat.party': 'parti şapkalı',
  'hat.bucket': 'balıkçı şapkalı',
  'accessory.scarf': 'atkılı',
  'accessory.headphones': 'kulaklıklı',
  'accessory.backpack': 'sırt çantalı',
  'accessory.wand': 'sihirli değnekli',
  'accessory.ball': 'top tutan', // not "toplu", which reads as "plump" or "collective" before a noun
  'accessory.book': 'kitaplı',
  'accessory.medal': 'madalyalı',
  'glasses.round': 'yuvarlak gözlüklü',
  'glasses.square': 'köşeli gözlüklü',
  'glasses.sunglasses': 'güneş gözlüklü',
  'glasses.star': 'yıldız gözlüklü',
  'pet.cat': 'kedili',
  'pet.dog': 'köpekli',
  'pet.bird': 'kuşlu',
  'pet.bunny': 'tavşanlı',
  'pet.fish': 'balıklı',
  'hair.none': 'saçsız',
  'hair.short': 'kısa saçlı',
  'hair.spiky': 'dikenli saçlı',
  'hair.curly': 'kıvırcık saçlı',
  'hair.afro': 'afro saçlı',
  'hair.long': 'uzun saçlı',
  'hair.ponytail': 'at kuyruklu',
  'hair.bun': 'topuzlu',
  'hair.braids': 'örgülü',
  'hair.bob': 'küt saçlı',
  'hair.sidePart': 'yandan ayrık saçlı',
  'hair.wavy': 'dalgalı saçlı',
  'hair.buzz': 'çok kısa saçlı',
  'hair.twoBuns': 'iki topuzlu',
  'top.tshirt': 'tişörtlü',
  'top.hoodie': 'kapüşonlu üstlü',
  'top.collar': 'yakalı gömlekli',
  'top.stripes': 'çizgili üstlü',
  'top.dungarees': 'salopetli',
  'top.jumper': 'kalpli kazaklı',
  'top.jersey': 'formalı',
  'top.tunic': 'tunikli',
};

/** Turkish "with …" forms of the eye colours ("Yeşil gözlü mavi kedi"). */
const TR_EYES: Readonly<Record<EyeColour, string>> = { brown: 'kahverengi gözlü', honey: 'bal rengi gözlü', hazel: 'ela gözlü', green: 'yeşil gözlü', blue: 'mavi gözlü', grey: 'gri gözlü' };

const capital = (s: string, locale: 'en' | 'tr') => (locale === 'en' ? s.charAt(0).toUpperCase() : s.charAt(0).toLocaleUpperCase('tr-TR')) + s.slice(1);
/** "a, b ve c" */
const listTr = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ve ${xs[xs.length - 1]}` : (xs[0] ?? ''));

/** Turkish: "Yeşil gözlü ve şapkalı mavi kedi", "Kısa saçlı, çok koyu tenli, ela gözlü, tişörtlü ve atkılı kişi". */
function describeTr(spec: AvatarSpecValue): string {
  const withs = (keys: string[]) => keys.map((k) => TR_WITH[k] ?? '').filter(Boolean);
  const eyes = TR_EYES[spec.eyeColor ?? DEFAULT_EYE_COLOUR];
  const extras = [`hat.${spec.hat}`, `accessory.${effectiveAccessory(spec)}`, ...(spec.type === 'person' ? [`glasses.${spec.glasses}`, `pet.${spec.pet}`] : [])];
  if (spec.type === 'creature') {
    const tail = `${COLOUR_NAMES[spec.color].tr} ${nameOf(`species.${spec.species}`, 'tr')}`;
    return capital(`${listTr([eyes, ...withs(extras)])} ${tail}`, 'tr');
  }
  const adjectives = [...withs([`hair.${spec.hair}`]), `${SKIN_NAMES[spec.skin].tr}li`, eyes, ...withs([`top.${spec.top}`, ...extras])];
  return capital(`${listTr(adjectives)} kişi`, 'tr');
}

/** "Blue robot with a cap" style accessible name, in the page language (natural Turkish, S17c; eye colour S53). */
export function describeAvatar(value: AvatarSpecValue, locale: 'en' | 'tr'): string {
  const spec = normaliseAvatar(value);
  if (locale === 'tr') return describeTr(spec);
  const eyes = `${EYE_COLOUR_NAMES[spec.eyeColor ?? DEFAULT_EYE_COLOUR].en} eyes`;
  const extras: string[] = [];
  if (spec.hat !== 'none') extras.push(nameOf(`hat.${spec.hat}`, locale));
  const accessory = effectiveAccessory(spec);
  if (accessory !== 'none') extras.push(nameOf(`accessory.${accessory}`, locale));
  if (spec.type === 'person') {
    if (spec.glasses !== 'none') extras.push(nameOf(`glasses.${spec.glasses}`, locale));
    if (spec.pet !== 'none') extras.push(nameOf(`pet.${spec.pet}`, locale));
  }
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : (xs[0] ?? ''));
  if (spec.type === 'creature') {
    const head = capital(`${COLOUR_NAMES[spec.color].en} ${nameOf(`species.${spec.species}`, 'en')}`, 'en');
    return `${head} with ${list([eyes, ...extras])}`;
  }
  const parts = [nameOf(`hair.${spec.hair}`, 'en'), SKIN_NAMES[spec.skin].en ?? '', eyes, nameOf(`top.${spec.top}`, 'en'), ...extras].filter((x): x is string => Boolean(x));
  return `Person with ${list(parts)}`;
}
