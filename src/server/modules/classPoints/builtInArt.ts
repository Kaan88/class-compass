import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The built-in Class Points characters (S51, D-302): a picture set the owner made with an image generator for
 * Class Compass (docs/ASSETS.md). They ship with the server as 512 × 512 WebP files in `art/` (made by
 * `scripts/character-art.ts` from the owner's 1024 × 1024 PNGs, the upload encoder's settings, no metadata), never in
 * the public assets; only the teacher, classroom and student art routes serve them (D-223). Keys are stable: library
 * rows, children's choices and backups refer to them. `pebble`, `puff`, `fern` and `moon-moth` are the keys of the
 * code-drawn pictures before S51 and kept their keys with the new pictures. Every picture keeps its drawing inside
 * the circle inscribed in its square (D-243, tested). Turkish names: a proposal, a native check is open.
 */
export const STARTING_CHARACTERS = [
  { key: 'pebble', name: { en: 'Pebble Bot', tr: 'Çakıl Robot' } },
  { key: 'puff', name: { en: 'Puff Cloud', tr: 'Pofuduk Bulut' } },
  { key: 'fern', name: { en: 'Fern Snail', tr: 'Eğrelti Salyangozu' } },
  { key: 'moon-moth', name: { en: 'Moon Moth', tr: 'Ay Güvesi' } },
  { key: 'compass-fox', name: { en: 'Compass Fox', tr: 'Kâşif Tilki' } },
  { key: 'tulip-bee', name: { en: 'Tulip Bee', tr: 'Lale Arısı' } },
  { key: 'lantern-owl', name: { en: 'Lantern Owl', tr: 'Fenerli Baykuş' } },
  { key: 'simit-gull', name: { en: 'Simit Gull', tr: 'Simitçi Martı' } },
  { key: 'cactus-pal', name: { en: 'Cactus Pal', tr: 'Kaktüs Dostu' } },
  { key: 'comet-pup', name: { en: 'Comet Pup', tr: 'Yıldızlı Köpek' } },
  { key: 'bookworm', name: { en: 'Bookworm', tr: 'Kitap Kurdu' } },
  { key: 'pencil-penguin', name: { en: 'Pencil Penguin', tr: 'Kalemli Penguen' } },
  { key: 'rainbow-whale', name: { en: 'Rainbow Whale', tr: 'Gökkuşağı Balinası' } },
  { key: 'sun-lion', name: { en: 'Sun Lion', tr: 'Güneş Aslanı' } },
  { key: 'sprout-dino', name: { en: 'Sprout Dino', tr: 'Filiz Dinozor' } },
  { key: 'bubble-jelly', name: { en: 'Bubble Jelly', tr: 'Baloncuk Denizanası' } },
  { key: 'ticktock-octopus', name: { en: 'Tick-Tock Octopus', tr: 'Tik Tak Ahtapot' } },
  { key: 'mint-koala', name: { en: 'Mint Koala', tr: 'Nane Koala' } },
  { key: 'little-yeti', name: { en: 'Little Yeti', tr: 'Minik Yeti' } },
  { key: 'melody-bird', name: { en: 'Melody Bird', tr: 'Melodi Kuşu' } },
  { key: 'puzzle-panda', name: { en: 'Puzzle Panda', tr: 'Yapboz Panda' } },
  { key: 'sleepy-starfish', name: { en: 'Sleepy Starfish', tr: 'Uykucu Denizyıldızı' } },
  { key: 'rain-duck', name: { en: 'Rain Duck', tr: 'Yağmur Ördeği' } },
  { key: 'map-turtle', name: { en: 'Map Turtle', tr: 'Haritalı Kaplumbağa' } },
] as const;

/** Characters in three stages: one group row per teacher (keyed by `key`), its pictures keyed `<key>-<stage>`. */
export const STAGED_CHARACTERS = [
  {
    key: 'ember-dragon', name: { en: 'Ember Dragon', tr: 'Kor Ejderha' },
    stages: [{ en: 'Ember Egg', tr: 'Kor Yumurtası' }, { en: 'Ember Hatchling', tr: 'Kor Yavrusu' }, { en: 'Ember Dragon', tr: 'Kor Ejderha' }],
  },
  {
    key: 'little-oak', name: { en: 'Little Oak', tr: 'Minik Meşe' },
    stages: [{ en: 'Acorn', tr: 'Palamut' }, { en: 'Sapling', tr: 'Fidan' }, { en: 'Great Oak', tr: 'Koca Meşe' }],
  },
  {
    key: 'flutter', name: { en: 'Flutter', tr: 'Pırpır' },
    stages: [{ en: 'Caterpillar', tr: 'Tırtıl' }, { en: 'Cocoon', tr: 'Koza' }, { en: 'Butterfly', tr: 'Kelebek' }],
  },
  {
    key: 'lily-frog', name: { en: 'Lily Frog', tr: 'Nilüfer Kurbağa' },
    stages: [{ en: 'Tadpole', tr: 'İribaş' }, { en: 'Froglet', tr: 'Kurbağa Yavrusu' }, { en: 'Lily Frog', tr: 'Nilüfer Kurbağası' }],
  },
  {
    key: 'star-rocket', name: { en: 'Star Rocket', tr: 'Yıldız Roketi' },
    stages: [{ en: 'Cardboard Rocket', tr: 'Karton Roket' }, { en: 'Little Rocket', tr: 'Minik Roket' }, { en: 'Star Rocket', tr: 'Yıldız Roketi' }],
  },
  {
    key: 'twinkle', name: { en: 'Twinkle', tr: 'Pırıltı' },
    stages: [{ en: 'Spark', tr: 'Kıvılcım' }, { en: 'Little Star', tr: 'Küçük Yıldız' }, { en: 'Shining Star', tr: 'Parlak Yıldız' }],
  },
  {
    key: 'polar-pal', name: { en: 'Polar Pal', tr: 'Kutup Dostu' },
    stages: [{ en: 'Polar Cub', tr: 'Kutup Ayısı Yavrusu' }, { en: 'Young Bear', tr: 'Genç Ayı' }, { en: 'Big Polar Bear', tr: 'Koca Kutup Ayısı' }],
  },
  {
    key: 'sky-eagle', name: { en: 'Sky Eagle', tr: 'Gök Kartalı' },
    stages: [{ en: 'Egg in Nest', tr: 'Yuvadaki Yumurta' }, { en: 'Eaglet', tr: 'Kartal Yavrusu' }, { en: 'Sky Eagle', tr: 'Gök Kartalı' }],
  },
  {
    key: 'bolt-bot', name: { en: 'Bolt Bot', tr: 'Vida Robot' },
    stages: [{ en: 'Bolt', tr: 'Vida' }, { en: 'Mini Bot', tr: 'Mini Robot' }, { en: 'Helper Bot', tr: 'Yardımcı Robot' }],
  },
  {
    key: 'snowy', name: { en: 'Snowy', tr: 'Karcık' },
    stages: [{ en: 'Snowflake', tr: 'Kar Tanesi' }, { en: 'Snowball', tr: 'Kar Topu' }, { en: 'Snowman', tr: 'Kardan Adam' }],
  },
  {
    key: 'story-book', name: { en: 'Story Book', tr: 'Masal Kitabı' },
    stages: [{ en: 'Closed Book', tr: 'Kapalı Kitap' }, { en: 'Open Book', tr: 'Açık Kitap' }, { en: 'Story Book', tr: 'Masal Kitabı' }],
  },
  {
    key: 'gem-buddy', name: { en: 'Gem Buddy', tr: 'Taş Dostu' },
    stages: [{ en: 'Rough Stone', tr: 'Ham Taş' }, { en: 'Crystal', tr: 'Kristal' }, { en: 'Gem Buddy', tr: 'Taş Dostu' }],
  },
] as const;

/** The key of one stage picture of a staged character (stages count from 1). */
export const stageKey = (groupKey: string, stage: number) => `${groupKey}-${stage}`;

/** Every built-in picture: the starting singles, then each staged character's pictures in stage order. */
export const BUILT_IN_PICTURES: ReadonlyArray<{ key: string; name: { en: string; tr: string } }> = [
  ...STARTING_CHARACTERS,
  ...STAGED_CHARACTERS.flatMap((g) => g.stages.map((name, i) => ({ key: stageKey(g.key, i + 1), name }))),
];
const PICTURE_KEYS: ReadonlySet<string> = new Set(BUILT_IN_PICTURES.map((p) => p.key));

/**
 * The demo history's and the showcase's earned pictures: the stages of one staged character, which their character
 * steps open in order (no fourth starting choice; S51 made Moon Moth a starting single).
 */
export const DEMO_REWARD_GROUP = 'ember-dragon';

/** Where the bundled pictures live; the Docker image copies `src` whole (tests/scripts/docker.test.ts). */
export const ART_DIR = path.resolve(import.meta.dirname, 'art');
export const artFile = (key: string) => path.join(ART_DIR, `${key}.webp`);

const loaded = new Map<string, Promise<Buffer>>();
/** The bytes of one built-in picture, read once and kept (60 pictures of about 15 KB); null for a key not in the set. */
export function builtInArt(key: string): Promise<Buffer> | null {
  if (!PICTURE_KEYS.has(key)) return null;
  let bytes = loaded.get(key);
  if (!bytes) {
    bytes = readFile(artFile(key)).catch((err: unknown) => {
      loaded.delete(key);
      throw err;
    });
    loaded.set(key, bytes);
  }
  return bytes;
}
