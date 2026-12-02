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
    // What a copy adds around a name (S46 review): Google Drive's "Copy of", "(copy)" and "(kopya)".
    ['Copy of fox.png', 'Fox'],
    ['copy_of_night_owl.png', 'Night owl'],
    ['fox (Kopya).png', 'Fox'],
    ['fox (copy).png', 'Fox'],
    ['Copycat.png', 'Copycat'],
    // Camera-like words that are names, without a long number after them.
    ['Sam the cat.png', 'Sam the cat'],
    ['Panorama owl.png', 'Panorama owl'],
    ['Owl 2026.png', 'Owl'],
    // Sixth review: picture extensions before the real one (Windows hides extensions), and app words that are names.
    ['tiger.png.png', 'Tiger'],
    ['owl.jpg.webp', 'Owl'],
    ['Pebble Bot.png.png', 'Pebble Bot'],
    ['Win the cup.png', 'Win the cup'],
    ['Signal fox.png', 'Signal fox'],
    ['Received owl.png', 'Received owl'],
    // Seventh review: an inner picture extension with a copy or a counter after it (a re-download, a Windows or macOS copy).
    ['tiger.png (1).png', 'Tiger'],
    ['tiger.png(1).png', 'Tiger'],
    ['tiger.png - Copy.png', 'Tiger'],
    ['tiger.png copy.png', 'Tiger'],
    ['tiger.png.png.png', 'Tiger'],
    ['tiger.PNG.png', 'Tiger'],
    ['Copy of tiger.png.png', 'Tiger'],
    ['tiger.avif.png', 'Tiger'],
    ['my.gifts.png', 'My gifts'],
    // S49 (D-295): version and copy words only at the end; photo and image only with a number; only picture extensions go.
    ['The_New_Moon.png', 'The New Moon'],
    ['Son_Ejderha.png', 'Son Ejderha'],
    ['Final_Boss.png', 'Final Boss'],
    ['Final_Boss_v2_final.png', 'Final Boss'],
    ['Photo booth cat.png', 'Photo booth cat'],
    ['Image of a fox.png', 'Image of a fox'],
    ['St.Bear', 'St Bear'],
    ['St.Bear.png', 'St Bear'],
    ['kopya_fox.png', 'Fox'],
    ['owl.jfif', 'Owl'],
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
    'Photo 12.jpg',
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
    // Other cameras (S46 review): Adobe RGB "_DSC", Fujifilm, Nikon Coolpix, Canon, GoPro, DJI, Samsung, panoramas.
    '_DSC0042.JPG',
    'DSCF1234.JPG',
    'DSCN0042.JPG',
    'CIMG0001.JPG',
    'GOPR0001.MP4.jpg',
    'DJI_0001.JPG',
    'SAM_0001.JPG',
    'MVI_0001.jpg',
    'PANO_20261130_101010.jpg',
    'ABCD0001.jpg',
    // Sixth review: the Windows Camera app, other apps, and pictures made with AI image tools.
    'WIN_20261130_10_10_10_Pro.jpg',
    'FB_IMG_1701234567890.jpg',
    'Snapchat-1234567890.jpg',
    'received_1234567890.jpeg',
    'Signal-2026-11-30-101010.jpg',
    'ChatGPT Image 30 Kas 2026 10_10_10.png',
    'ChatGPT Image Nov 30, 2026, 10_10_10 AM.png',
    'Gemini_Generated_Image_abc123def456.png',
    '2041.png',
    'a.png',
    'v2_final (1).png',
    'IMG_2041.jpg.jpg',
    'IMG_2041.jpg (1).jpg',
  ])('%s gives no usable name', (file) => expect(nameFromFileName(file)).toBe(''));

  it('Turkish casing for Turkish (UX-5): ı becomes I, I becomes ı before the first letter is raised', () => {
    expect(nameFromFileName('ıhlamur_kedi.png', 'tr')).toBe('Ihlamur kedi');
    expect(nameFromFileName('ilkbahar_kuşu.png', 'tr')).toBe('İlkbahar kuşu');
    expect(nameFromFileName('IŞIK_böceği.png', 'tr')).toBe('Işık böceği');
    expect(nameFromFileName('ilkbahar_kuşu.png', 'en')).toBe('Ilkbahar kuşu');
  });

  it('a name with İ or ı gets Turkish casing on an English page too: no combining dot left after an i (S46 review)', () => {
    expect(nameFromFileName('mavi KEDİ.png', 'en')).toBe('Mavi kedi');
    expect(nameFromFileName('KEDİ mavi.png', 'en')).toBe('Kedi mavi');
    expect(nameFromFileName('mavi İnci.png', 'en')).toBe('Mavi inci');
    expect(nameFromFileName('İnci kuş.png', 'en')).toBe('İnci kuş');
    expect(nameFromFileName('ıhlamur_kedi.png', 'en')).toBe('Ihlamur kedi');
    for (const f of ['mavi KEDİ.png', 'KEDİ mavi.png', 'mavi İnci.png', 'İnci kuş.png']) expect(nameFromFileName(f, 'en')).not.toMatch(/̇/u);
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
