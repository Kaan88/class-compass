/**
 * Avatar picture fixtures (S53, D-313): the real renderer (canvas, WebP layers, the manifest palette) draws the
 * owner's 54 approved renders (24 children and 30 creatures) and five S55 backpack fittings. The pixels are
 * compared with `e2e/fixtures/avatars/`, rendered by the reference compositor of the elementary art set.
 *
 * Metric (both pictures flattened on white, 320 x 320):
 *   - MAD: the mean absolute difference of the R, G and B bytes over all pixels (0 to 255);
 *   - hard: the share of pixels whose largest channel difference is over 48 (a pixel that is really another
 *     colour, as opposed to an anti-aliased edge that landed half a pixel off).
 *   - face: the same two numbers inside the face box (the window of the creator's face close-up, 77 to 243 px on
 *     both axes of the 320 px picture), with a stricter "hard" threshold (over 24): the iris (0.2 to 0.8 % of the
 *     whole picture), mouth, brows and freckles are too small to move the whole-picture numbers, and an iris colour
 *     off by even 24 steps (the skin-12 brown lift is up to 62 on a channel) shows there (S53 review L1).
 * Our composition draws the 512 px layers straight to 320 px (the reference composes at 1024 and scales once),
 * so edges differ by a little (measured on 2026-12-03 after the review fixes: worst MAD 1.33, worst hard share 0.16 %, typical 1.0 and 0.04 %; in the face box worst MAD 2.52 and worst share over 24 of 1.22 %). A wrong
 * layer, tint, anchor or order moves the numbers by an order of magnitude:
 * the limits sit 1.6 to 3 times the worst fixture measured (printed on every run).
 * Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import { login } from './helpers.ts';

const DIR = join(import.meta.dirname, 'fixtures', 'avatars');
const FIXTURES = JSON.parse(readFileSync(join(DIR, 'specs.json'), 'utf8')) as Array<{ name: string; state: Record<string, unknown> }>;
const SIZE = 320;
const FACE = { x: 77, y: 70, side: 166 } as const; // the person's face window (246, 225, 532 of 1024) at 320 px
export const LIMITS = { mad: 3.0, hard: 0.004, faceMad: 4.0, faceHard: 0.02 } as const;

async function flat(input: Buffer): Promise<{ data: Buffer; ch: number }> {
  const { data, info } = await sharp(input).flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true });
  return { data, ch: info.channels };
}

test(`the picture renderer matches ${FIXTURES.length} reference renders (D-313, D-317)`, async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  await page.goto('/dev/avatar-fixtures');
  await page.waitForSelector('body[data-avatar-fixtures="ready"]', { state: 'attached' });
  const worst = { mad: 0, hard: 0, faceMad: 0, faceHard: 0, mad_name: '', hard_name: '', faceMad_name: '', faceHard_name: '' };
  const rows: string[] = [];
  for (const f of FIXTURES) {
    const url = await page.evaluate(([state, px]) => window.__ccAvatarFixture!(state as never, px as number), [f.state, SIZE] as const);
    expect(url, `${f.name} drew`).not.toBeNull();
    const ours = await flat(Buffer.from(url!.split(',')[1]!, 'base64'));
    const ref = await flat(readFileSync(join(DIR, `${f.name}.webp`)));
    expect(ours.data.length).toBe(ref.data.length);
    let sum = 0;
    let hard = 0;
    const pixels = ref.data.length / ref.ch;
    for (let p = 0; p < pixels; p++) {
      const i = p * ref.ch;
      const d0 = Math.abs(ours.data[i]! - ref.data[i]!);
      const d1 = Math.abs(ours.data[i + 1]! - ref.data[i + 1]!);
      const d2 = Math.abs(ours.data[i + 2]! - ref.data[i + 2]!);
      sum += d0 + d1 + d2;
      if (Math.max(d0, d1, d2) > 48) hard++;
    }
    let fSum = 0;
    let fHard = 0;
    for (let y = FACE.y; y < FACE.y + FACE.side; y++)
      for (let x = FACE.x; x < FACE.x + FACE.side; x++) {
        const i = (y * SIZE + x) * ref.ch;
        const d0 = Math.abs(ours.data[i]! - ref.data[i]!);
        const d1 = Math.abs(ours.data[i + 1]! - ref.data[i + 1]!);
        const d2 = Math.abs(ours.data[i + 2]! - ref.data[i + 2]!);
        fSum += d0 + d1 + d2;
        if (Math.max(d0, d1, d2) > 24) fHard++;
      }
    const faceMad = fSum / (FACE.side * FACE.side * 3);
    const faceHard = fHard / (FACE.side * FACE.side);
    const mad = sum / (pixels * 3);
    const share = hard / pixels;
    rows.push(`${f.name} mad ${mad.toFixed(2)} hard ${(share * 100).toFixed(2)} % face mad ${faceMad.toFixed(2)} face hard24 ${(faceHard * 100).toFixed(2)} %`);
    if (faceMad > worst.faceMad) Object.assign(worst, { faceMad, faceMad_name: f.name });
    if (faceHard > worst.faceHard) Object.assign(worst, { faceHard, faceHard_name: f.name });
    if (mad > worst.mad) Object.assign(worst, { mad, mad_name: f.name });
    if (share > worst.hard) Object.assign(worst, { hard: share, hard_name: f.name });
    expect.soft(mad, `${f.name} mean difference`).toBeLessThanOrEqual(LIMITS.mad);
    expect.soft(share, `${f.name} share of pixels that are another colour`).toBeLessThanOrEqual(LIMITS.hard);
    expect.soft(faceMad, `${f.name} face mean difference`).toBeLessThanOrEqual(LIMITS.faceMad);
    expect.soft(faceHard, `${f.name} face share of pixels off by more than 24`).toBeLessThanOrEqual(LIMITS.faceHard);
  }
  console.log(rows.join('\n'));
  console.log(`worst: mad ${worst.mad.toFixed(2)} (${worst.mad_name}), hard ${(worst.hard * 100).toFixed(2)} % (${worst.hard_name}), face mad ${worst.faceMad.toFixed(2)} (${worst.faceMad_name}), face hard24 ${(worst.faceHard * 100).toFixed(2)} % (${worst.faceHard_name})`);
});
