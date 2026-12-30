/**
 * Super Speakers layout rules: the colours of the hall board's plinths (D-365), and when the scorer's class buttons
 * wrap instead of scrolling (usability audit 2026-11).
 */
import { describe, expect, it } from "vitest";
import { plinthTint } from "../../src/client/board/BoardApp.tsx";
import { CHIPS_WRAP_MAX } from "../../src/client/scorer/ScorerApp.tsx";
import { THEME_LIST } from "../../src/client/themes/registry.ts";
import { AA, blendHex, pairContrast } from "../../src/shared/themePackage/contrast.ts";

describe("hall board plinths (D-365)", () => {
  const TINT = { 2: "deco-2", 3: "deco-1" } as const;

  it("the points stay readable on every plinth of every theme (AA)", () => {
    for (const theme of THEME_LIST) {
      const c = theme.colors;
      expect(pairContrast(c["accent-text"], c.accent), theme.key).toBeGreaterThanOrEqual(AA);
      for (const slot of [2, 3] as const) {
        const plinth = blendHex(c[TINT[slot]], plinthTint(c, slot), c["accent-strong"]);
        expect(pairContrast(c["accent-text"], plinth), `${theme.key}, place ${slot}`).toBeGreaterThanOrEqual(AA);
      }
    }
  });

  it("a recolour whose decoration colour would hide the points gets the plain plinth", () => {
    const c = { ...THEME_LIST[0]!.colors, "accent-text": "#ffffff", "accent-strong": "#6b6b6b", "deco-1": "#ffffff", "deco-2": "#ffffff" };
    expect(plinthTint(c, 2)).toBe(0);
    expect(plinthTint({ ...c, "accent-strong": "#101010" }, 2)).toBeGreaterThan(0);
  });
});

describe("scorer class buttons", () => {
  it("wrap for a small school and scroll for a big one", () => {
    expect(CHIPS_WRAP_MAX).toBeGreaterThanOrEqual(5);
    expect(CHIPS_WRAP_MAX).toBeLessThan(12);
  });
});
