/**
 * Strings of the Theming 2 engine (S56a, D-320, D-323): decoration levels, picture slots and the
 * engine's notes for Admin → Themes previews and the review tool. An area dictionary (D-179): registered
 * only where a screen imports it, so the student page never loads it (budget D-151). Classroom and
 * teacher strings (Simple look) go to the staff dictionary (D-182). Later engine stages append here and
 * keep both sides on rebase.
 */
import { registerMessages } from '../index.ts';

export const en = {
  'theming.level': 'Decoration level',
  'theming.level.calm': 'Calm',
  'theming.level.calm.hint': 'Colours and a faint pattern. Plain cards: no scene and no mascot on the board.',
  'theming.level.balanced': 'Balanced',
  'theming.level.balanced.hint': 'Adds the scene at the edges, soft frames with a corner picture, the mascot in celebrations and empty states, and a strip of the scene on the student page.',
  'theming.level.full': 'Full',
  'theming.level.full.hint': 'Adds the top band picture where there is room, the surface texture, themed counter pieces, drifting pictures and the mascot on the student page.',
  'theming.slot.mascot': 'Mascot',
  'theming.slot.illustration': 'Illustration',
  'theming.slot.scene': 'Scene',
  'theming.slot.sceneStrip': 'Student page strip',
  'theming.slot.pattern': 'Background pattern',
  'theming.slot.texture': 'Surface texture',
  'theming.slot.topBand': 'Top band',
  'theming.slot.counter': 'Counter pieces',
  'theming.slot.cornerAccent': 'Corner picture',
  'theming.slot.ambient': 'Drifting pictures',
  'theming.slot.celebration': 'Celebration pictures',
  'theming.slot.empty': 'Empty: drawn plain',
  // S56b (D-324): the frame samples of the component catalogue.
  'theming.outline': 'Frames drawn by the app',
  'theming.outline.dialog': 'Dialog border and shadow',
  'theming.outline.edge.straight': 'Straight edge',
  'theming.outline.edge.softWave': 'Soft wave',
  'theming.outline.edge.deckled': 'Torn paper edge',
  'theming.outline.edge.scallop': 'Icing scallops',
  'theming.outline.trim.none': 'No trim',
  'theming.outline.trim.solid': 'Solid trim',
  'theming.outline.trim.dashed': 'Dashed trim',
  'theming.outline.trim.stitched': 'Stitched trim',
  'theming.outline.trim.dotted': 'Dotted trim',
  'theming.outline.trim.candyStripe': 'Candy stripe trim',
};

export const tr: Record<keyof typeof en, string> = {
  'theming.level': 'Süsleme düzeyi',
  'theming.level.calm': 'Sakin',
  'theming.level.calm.hint': 'Renkler ve hafif bir desen. Düz kartlar: panoda sahne ve maskot yok.',
  'theming.level.balanced': 'Dengeli',
  'theming.level.balanced.hint': 'Kenarlarda sahne, köşe resimli yumuşak çerçeveler, kutlamalarda ve boş ekranlarda maskot ve öğrenci sayfasında sahneden bir şerit eklenir.',
  'theming.level.full': 'Tam',
  'theming.level.full.hint': 'Yer olduğunda üst şerit resmi, yüzey dokusu, temaya özel sayaç parçaları, süzülen resimler ve öğrenci sayfasında maskot eklenir.',
  'theming.slot.mascot': 'Maskot',
  'theming.slot.illustration': 'Çizim',
  'theming.slot.scene': 'Sahne',
  'theming.slot.sceneStrip': 'Öğrenci sayfası şeridi',
  'theming.slot.pattern': 'Arka plan deseni',
  'theming.slot.texture': 'Yüzey dokusu',
  'theming.slot.topBand': 'Üst şerit',
  'theming.slot.counter': 'Sayaç parçaları',
  'theming.slot.cornerAccent': 'Köşe resmi',
  'theming.slot.ambient': 'Süzülen resimler',
  'theming.slot.celebration': 'Kutlama resimleri',
  'theming.slot.empty': 'Boş: resimsiz çizilir',
  'theming.outline': 'Uygulamanın çizdiği çerçeveler',
  'theming.outline.dialog': 'Pencere kenarlığı ve gölgesi',
  'theming.outline.edge.straight': 'Düz kenar',
  'theming.outline.edge.softWave': 'Yumuşak dalga',
  'theming.outline.edge.deckled': 'Yırtık kâğıt kenarı',
  'theming.outline.edge.scallop': 'Krema dalgaları',
  'theming.outline.trim.none': 'Süs çizgisi yok',
  'theming.outline.trim.solid': 'Düz süs çizgisi',
  'theming.outline.trim.dashed': 'Kesik süs çizgisi',
  'theming.outline.trim.stitched': 'Dikişli süs çizgisi',
  'theming.outline.trim.dotted': 'Noktalı süs çizgisi',
  'theming.outline.trim.candyStripe': 'Şeker çizgili süs',
};

export const themingMessages = { en, tr };
registerMessages(themingMessages);
