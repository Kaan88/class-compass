/** The icons of the browser tab and the phone's home screen: every page names one, and each file is a real picture. */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file));

describe('site icons (scripts/site-icons.ts, scripts/speakers-icons.ts)', () => {
  it.each(['index.html', 'student.html', 'board.html', 'scorer.html'])('%s names icons of its own origin that exist', (page) => {
    const links = [...read(page).toString('utf8').matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/gu)].map((m) => m[1]!);
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      expect(href).toMatch(/^\/[^/]/u);
      expect(fs.existsSync(path.join(ROOT, 'public', href)), href).toBe(true);
    }
  });

  it('the hall board and the scorer app use only files the Super Speakers host serves (under /p/, D-157)', () => {
    for (const page of ['board.html', 'scorer.html']) expect(read(page).toString('utf8')).not.toMatch(/href="\/(?:favicon|apple-touch-icon)/u);
  });

  it('favicon.ico holds 16, 32 and 48 px pictures', async () => {
    const ico = read('public/favicon.ico');
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3]);
    for (const [i, size] of [16, 32, 48].entries()) {
      const at = 6 + 16 * i;
      const from = ico.readUInt32LE(at + 12);
      const meta = await sharp(ico.subarray(from, from + ico.readUInt32LE(at + 8))).metadata();
      expect([ico.readUInt8(at), meta.format, meta.width, meta.height]).toEqual([size, 'png', size, size]);
    }
  });

  it('the phone icon is a full 180 px square', async () => {
    const icon = sharp(read('public/apple-touch-icon.png'));
    expect(await icon.metadata()).toMatchObject({ format: 'png', width: 180, height: 180 });
    expect((await icon.stats()).isOpaque).toBe(true);
  });
});
