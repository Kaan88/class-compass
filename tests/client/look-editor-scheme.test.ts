/** THM-15: a mode change never offers a colour release that needs a second try. */
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { deriveThemePalette, MAIN_COLORS } from '../../src/shared/themePackage/customPalette.ts';
import { lookSettings, validateLook } from '../../src/shared/themePackage/customLook.ts';
import { ThemePackage } from '../../src/shared/themePackage/schema.ts';
import { keptColors } from '../../src/client/modules/themeDesign/editor/editColor.ts';
import { findSchemeRelease, schemePageFits } from '../../src/client/modules/themeDesign/editor/schemeRelease.ts';

const examples = readdirSync('docs/examples').filter((file) => file.endsWith('.theme.json'));
it.each(examples)('finds a smallest one-press release for every kept main-colour combination in %s', (file) => {
  const look = lookSettings(ThemePackage.parse(JSON.parse(readFileSync('docs/examples/' + file, 'utf8'))));
  const scheme = look.scheme === 'dark' ? 'light' : 'dark';
  const masks = Array.from({ length: 2 ** MAIN_COLORS.length }, (_, mask) => mask);
  const sets = masks.map((mask) => MAIN_COLORS.filter((_, i) => mask & (1 << i)));
  const trials = sets.map((tokens) => deriveThemePalette(look, {}, keptColors(look, tokens.map((token) => 'colors.' + token)), scheme));
  const exact = trials.map((result) => !result.issues.length && !result.adjustments.length &&
    schemePageFits(result.colors, scheme) && Boolean(validateLook({ ...look, scheme, colors: result.colors }).pkg));
  let offered = 0;
  for (const mask of masks) {
    if (schemePageFits(trials[mask]!.colors, scheme)) continue;
    const kept = sets[mask]!;
    const next = findSchemeRelease(look, [...kept.map((token) => 'colors.' + token), 'typography.body'], scheme);
    const possible = masks.filter((keep) => (mask & keep) === keep && exact[keep]);
    if (!possible.length) { expect(next).toBeNull(); continue; }
    expect(next).not.toBeNull();
    if (!next) continue;
    offered++;
    expect(next.release.length).toBe(kept.length - Math.max(...possible.map((keep) => sets[keep]!.length)));
    expect(schemePageFits(next.colors, scheme)).toBe(true);
    expect(validateLook({ ...look, scheme, colors: next.colors }).report.ok).toBe(true);
    expect(next.nextPins).toEqual([...kept.filter((token) => !next.release.includes(token)).map((token) => 'colors.' + token), 'typography.body']);
    for (const token of kept) if (!next.release.includes(token)) expect(next.colors[token]).toBe(look.colors[token]);
  }
  expect(offered).toBeGreaterThan(0);
});
