/**
 * S46 (D-244, CPT-20): the name a character picture gets from its file name (prefilled on the upload page, used by the
 * server for pictures in a .zip and pictures sent without a name). Fictional file names only.
 */
import { describe, expect, it } from 'vitest';
import { nameFromFileName } from '../../src/shared/characterNames.ts';
import { CHARACTER_NAME_MAX } from '../../src/shared/contracts/classPointCharacters.ts';

describe('nameFromFileName (S46, D-244)', () => {
  it.each([
    ['Pebble_Bot.png', 'Pebble Bot'],
    ['night_owl_v2_final.png', 'Night owl'],
    ['puffy-cloud (1).png', 'Puffy cloud'],
    ['fox-friend.webp', 'Fox friend'],
    ['kite_mouse.png', 'Kite mouse'],
    ['Reading-Owl.JPG', 'Reading Owl'],
    ['moon.moth.copy.jpeg', 'Moon moth'],
    ['owl 2 NEW edited.png', 'Owl'],
    ['Photographer owl.png', 'Photographer owl'],
    ['Imagine.png', 'Imagine'],
    ['folder/sub/Sun_Cat.png', 'Sun Cat'],
    ['C:\\pictures\\sun-cat.png', 'Sun cat'],
    ['Kopya - Leaf Bug.png', 'Leaf Bug'],
  ])('%s → %s', (file, name) => expect(nameFromFileName(file)).toBe(name));

  it.each([
    'IMG_2041.jpg',
    'IMG2041.jpg',
    'DSC01234.JPG',
    'PXL_20261130_101010.jpg',
    'MVIMG_20261130.jpg',
    'VID-2026.png',
    'Screenshot 2026-11-30 at 14.02.png',
    'Screen Shot 2026-11-30 at 14.02.png',
    'WhatsApp Image 2026-11-30.jpeg',
    'photo_2026.png',
    'image (3).png',
    'untitled.png',
    'download.png',
    'scan 4.png',
    // Generated names with the number right after the word (S46 review).
    'image001.png',
    'Scan0001.jpg',
    'Photo1.jpg',
    'untitled1.png',
    'Screenshot2026.png',
    'download1.png',
    'WhatsApp2026.jpeg',
    '2041.png',
    'a.png',
    'v2_final (1).png',
  ])('%s gives no usable name', (file) => expect(nameFromFileName(file)).toBe(''));

  it('Turkish casing for Turkish (UX-5): ı becomes I, I becomes ı before the first letter is raised', () => {
    expect(nameFromFileName('ıhlamur_kedi.png', 'tr')).toBe('Ihlamur kedi');
    expect(nameFromFileName('ilkbahar_kuşu.png', 'tr')).toBe('İlkbahar kuşu');
    expect(nameFromFileName('IŞIK_böceği.png', 'tr')).toBe('Işık böceği');
    expect(nameFromFileName('ilkbahar_kuşu.png', 'en')).toBe('Ilkbahar kuşu');
  });

  it('a name the browser or a zip could not read (control or replacement characters) is no name (S46 review)', () => {
    expect(nameFromFileName('iek_kedi.png', 'tr')).toBe('');
    expect(nameFromFileName('�i�ek_kedi.png', 'tr')).toBe('');
    expect(nameFromFileName('Çiçek_kedi.png', 'tr')).toBe('Çiçek kedi');
  });

  it('at most the name limit, cut between words', () => {
    const long = `${'Very long character name '.repeat(5)}end.png`;
    const name = nameFromFileName(long);
    expect(name.length).toBeLessThanOrEqual(CHARACTER_NAME_MAX);
    expect(`${long.replace('.png', '')} `.toLowerCase().startsWith(`${name} `.toLowerCase())).toBe(true);
    expect(name.endsWith(' ')).toBe(false);
  });
});
