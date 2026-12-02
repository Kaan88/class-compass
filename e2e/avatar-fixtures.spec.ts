/**
 * Avatar picture fixtures (S53, D-313): the real renderer (canvas, WebP layers, default theme colours) draws the
 * owner's 54 approved renders (24 children and 30 creatures, `e2e/fixtures/avatars/`, made by the reference
 * compositor of the elementary art set) and the pixels are compared with the approved pictures.
 *
 * Metric (both pictures flattened on white, 320 x 320):
 *   - MAD: the mean absolute difference of the R, G and B bytes over all pixels (0 to 255);
 *   - hard: the share of pixels whose largest channel difference is over 48 (a pixel that is really another
 *     colour, as opposed to an anti-aliased edge that landed half a pixel off).
 * Our composition draws the 512 px layers straight to 320 px (the reference composes at 1024 and scales once),
 * so edges differ by a little (measured on 2026-12-03: worst MAD 1.48, worst hard share 0.16 %, typical 1.0 and 0.04 %). A wrong
 * layer, tint, anchor or order moves the numbers by an order of magnitude:
 * the limits sit about twice the worst fixture measured (printed on every run).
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
export const LIMITS = { mad: 3.0, hard: 0.004 } as const;

async function flat(input: Buffer): Promise<{ data: Buffer; ch: number }> {
  const { data, info } = await sharp(input).flatten({ background: '#ffffff' }).raw().toBuffer({ resolveWithObject: true });
  return { data, ch: info.channels };
}

test('the picture renderer matches the 54 approved renders (D-313)', async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, 'english');
  await page.goto('/dev/avatar-fixtures');
  await page.waitForSelector('body[data-avatar-fixtures="ready"]');
  const worst = { mad: 0, hard: 0, mad_name: '', hard_name: '' };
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
    const mad = sum / (pixels * 3);
    const share = hard / pixels;
    rows.push(`${f.name} mad ${mad.toFixed(2)} hard ${(share * 100).toFixed(2)} %`);
    if (mad > worst.mad) Object.assign(worst, { mad, mad_name: f.name });
    if (share > worst.hard) Object.assign(worst, { hard: share, hard_name: f.name });
    expect.soft(mad, `${f.name} mean difference`).toBeLessThanOrEqual(LIMITS.mad);
    expect.soft(share, `${f.name} share of pixels that are another colour`).toBeLessThanOrEqual(LIMITS.hard);
  }
  console.log(rows.join('\n'));
  console.log(`worst: mad ${worst.mad.toFixed(2)} (${worst.mad_name}), hard ${(worst.hard * 100).toFixed(2)} % (${worst.hard_name})`);
});
