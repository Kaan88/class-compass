/**
 * Super Speakers layout rules: the colours of the hall board's plinths (D-365), and when the scorer's class buttons
 * wrap instead of scrolling (usability audit 2026-11).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { paperShare, plinthInk, plinthLook } from "../../src/client/board/BoardApp.tsx";
import { CHIPS_WRAP_MAX } from "../../src/client/scorer/ScorerApp.tsx";
import { THEME_LIST } from "../../src/client/themes/registry.ts";
import { AA, blendHex, pairContrast } from "../../src/shared/themePackage/contrast.ts";

it("uses the checked contrast pairs for pressed segmented buttons and hall score bars (THM-3)", () => {
  const styles = readFileSync("src/client/styles/app.css", "utf8");
  const board = readFileSync("src/client/board/board.css", "utf8");
  expect(styles).toMatch(/\.cc-segmented \.cc-btn\[aria-pressed='true'\]\s*\{\s*background: var\(--cc-accent\);\s*color: var\(--cc-accent-text\);/u);
  expect(board).toMatch(/\.cc-board__bar\s*\{[^}]*background: var\(--cc-segment-on\);/u);
  expect(THEME_LIST).toHaveLength(6);
  for (const { key, colors } of THEME_LIST) expect(colors["segment-on"], key).toBe(colors.accent);
});

describe("hall board plinths (D-365)", () => {
  type Colors = (typeof THEME_LIST)[number]["colors"];
  const BASE = { 1: ["accent", "deco-1"], 2: ["accent-strong", "deco-2"], 3: ["accent-strong", "deco-1"] } as const;
  /** The contrast of the points where the plinth is plain, and where both layers of its shading lie on it. */
  const worst = (c: Colors, slot: 1 | 2 | 3) => {
    const { tint, shade } = plinthLook(c, slot);
    const plain = blendHex(c[BASE[slot][1]], tint, c[BASE[slot][0]]);
    const shadow = c["shadow-color"];
    const alpha = (shadow.length === 9 ? parseInt(shadow.slice(7), 16) / 255 : 1) * shade;
    const dark = blendHex(shadow.slice(0, 7), alpha, blendHex(shadow.slice(0, 7), alpha, plain));
    const ink = plinthInk(c, slot);
    return Math.min(pairContrast(ink, plain), pairContrast(ink, dark));
  };

  it("every built-in theme keeps its tint, its shading and its tinted paper, and the points stay readable (AA)", () => {
    for (const { key, colors } of THEME_LIST) {
      expect(plinthLook(colors, 2), key).toEqual({ tint: 0.28, shade: 1 });
      expect(plinthLook(colors, 3), key).toEqual({ tint: 0.18, shade: 1 });
      for (const slot of [1, 2, 3] as const) {
        expect(plinthInk(colors, slot), `${key}, place ${slot}`).toBe(colors["accent-text"]);
        expect(worst(colors, slot), `${key}, place ${slot}`).toBeGreaterThanOrEqual(AA);
      }
      expect(paperShare(colors), key).toBe(0.24);
    }
  });

  it("a recolour whose accent ink is unreadable on the other plinth gets separate readable ink", () => {
    const c = { ...THEME_LIST[0]!.colors, accent: "#f28a1e", "accent-text": "#3a3a3a", "accent-strong": "#73410b" };
    expect(plinthInk(c, 1)).toBe(c["accent-text"]);
    expect(plinthInk(c, 2)).toBe("#ffffff");
    for (const slot of [1, 2, 3] as const) expect(worst(c, slot)).toBeGreaterThanOrEqual(AA);
  });

  it("a recolour whose decoration colour would hide the points gets the plain plinth", () => {
    const c = { ...THEME_LIST[0]!.colors, "accent-text": "#ffffff", "accent-strong": "#6b6b6b", "deco-1": "#ffffff", "deco-2": "#ffffff" };
    expect(plinthLook(c, 2).tint).toBe(0);
    expect(plinthLook({ ...c, "accent-strong": "#101010" }, 2).tint).toBeGreaterThan(0);
  });

  it("a dark palette whose shadow would hide the points gets no shading, whatever its shadow is", () => {
    const dark = { ...THEME_LIST[0]!.colors, accent: "#8fb8d8", "accent-strong": "#a9cbe6", "accent-text": "#10202c", "deco-1": "#7f9db3", "deco-2": "#c9a86a" };
    for (const shadow of ["#00000080", "#000000cc", "#000000"])
      for (const slot of [1, 2, 3] as const) {
        const c = { ...dark, "shadow-color": shadow };
        expect(plinthLook(c, slot).shade, `${shadow}, place ${slot}`).toBe(0);
        expect(worst(c, slot), `${shadow}, place ${slot}`).toBeGreaterThanOrEqual(AA);
      }
  });

  it("class names never lose their contrast on the tinted paper", () => {
    const c = { ...THEME_LIST[0]!.colors, surface: "#ffffff", "accent-soft": "#8f8f8f", "text-muted": "#757575" };
    expect(pairContrast(c["text-muted"], c.surface)).toBeGreaterThanOrEqual(AA);
    expect(paperShare(c)).toBe(0);
  });
});

describe("scorer class buttons", () => {
  it("wrap for a small school and scroll for a big one", () => {
    expect(CHIPS_WRAP_MAX).toBeGreaterThanOrEqual(5);
    expect(CHIPS_WRAP_MAX).toBeLessThan(12);
  });
});
