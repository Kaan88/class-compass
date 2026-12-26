/**
 * How clearly a counter piece stands on its card (S56d, D-328; THM-3, THM-7), measured as a person sees it: at
 * the size it is drawn, on the textured card, with the engine's thin line round it (`PIECE_OUTLINE`).
 *
 * **The outline** is where the piece ends. Going round the piece on the pixels that touch the card outside it (a
 * hole in a ring is not outside), each of them counts as seen when it, or a pixel of the piece at most 2 px
 * further in, has 3:1 against the card: a line at the edge, or the fill right behind a soft edge. The result is
 * the share of the way round that is seen, and the middle value of the contrasts. A picture's colour in its
 * middle does not count: it does not show where the piece is.
 *
 * Used by tests/scripts/theme-counter.test.ts on every committed theme, one picture pixel per CSS pixel (the
 * hardest case; a sharper screen shows more).
 */
import sharp from 'sharp';
import { AA_LARGE, contrast, luminance, parseHex, PIECE_OUTLINE, TEXTURE_SURFACE_SHARE } from '../src/shared/themePackage/contrast.ts';
import type { ThemeColors } from '../src/shared/themePackage/tokens.ts';

type Rgb = [number, number, number];
/** Room round the piece for its line. */
const PAD = 4;
/** How far from an edge pixel a colour still draws the edge, along it too: gaps of up to about 4 px count as seen (D-328). */
const REACH = 2;

export interface PieceOutline {
  /** Share of the outline with at least 3:1, 0 to 1. */
  share: number;
  /** The middle contrast along the outline. */
  median: number;
}

/** The darkest pixel of a picture. */
export async function darkestPixel(input: string | Buffer): Promise<Rgb> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let best: Rgb = [255, 255, 255];
  for (let i = 0; i < data.length; i += info.channels) {
    const px: Rgb = [data[i]!, data[i + 1]!, data[i + 2]!];
    if (luminance(px) < luminance(best)) best = px;
  }
  return best;
}

/** `alpha` softened like a CSS drop shadow of `radius` px (its standard deviation is half the radius). */
function soften(alpha: Float64Array, n: number, radius: number): Float64Array {
  const kernel = [-2, -1, 0, 1, 2].map((d) => Math.exp((-d * d) / (2 * (radius / 2) ** 2)));
  const sum = kernel.reduce((a, b) => a + b, 0);
  const pass = (from: Float64Array, step: number) =>
    from.map((_, i) => {
      let v = 0;
      kernel.forEach((k, j) => {
        const at = i + (j - 2) * step;
        // The pad keeps the piece away from the edges, so a wrapped neighbour is always empty.
        v += (from[at] ?? 0) * (k / sum);
      });
      return v;
    });
  return pass(pass(alpha, 1), n);
}

/** Measures one piece drawn at `size` CSS px. `texture`: the tile's darkest pixel; `line: false` measures the bare picture. */
export async function pieceOutline(input: string | Buffer, colors: Pick<ThemeColors, 'surface' | 'border-strong'>, texture: Rgb, size: number, line = true): Promise<PieceOutline> {
  const n = size + 2 * PAD;
  const clear = { r: 0, g: 0, b: 0, alpha: 0 };
  const data = await sharp(input).ensureAlpha().resize(size, size, { fit: 'contain', background: clear }).extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, background: clear }).raw().toBuffer();
  const alpha = Float64Array.from({ length: n * n }, (_, i) => data[i * 4 + 3]! / 255);
  // Colours are kept multiplied by alpha, so layers simply add up.
  const colour = [0, 1, 2].map((c) => Float64Array.from({ length: n * n }, (_, i) => data[i * 4 + c]! * alpha[i]!));
  const ink = parseHex(colors[PIECE_OUTLINE.token]);
  for (let layer = 0; line && layer < PIECE_OUTLINE.layers; layer++) {
    const under = soften(alpha, n, PIECE_OUTLINE.radius).map((a, i) => a * (1 - alpha[i]!));
    under.forEach((a, i) => {
      colour.forEach((c, k) => (c[i]! += ink[k]! * a));
      alpha[i]! += a;
    });
  }
  const card = parseHex(colors.surface).map((v, k) => v * TEXTURE_SURFACE_SHARE + texture[k]! * (1 - TEXTURE_SURFACE_SHARE)) as Rgb;
  const ratio = (i: number) => contrast(colour.map((c, k) => c[i]! + card[k]! * (1 - alpha[i]!)) as Rgb, card);

  // The card outside the piece: every pixel that is mostly card and can be reached from the corner.
  const outside = new Uint8Array(n * n);
  const near = (i: number) => [i % n > 0 ? i - 1 : -1, i % n < n - 1 ? i + 1 : -1, i - n, i + n].filter((j) => j >= 0 && j < n * n);
  const todo = [0];
  outside[0] = 1;
  for (let i = todo.pop(); i !== undefined; i = todo.pop())
    for (const j of near(i))
      if (!outside[j] && alpha[j]! < 0.5) {
        outside[j] = 1;
        todo.push(j);
      }

  const seen: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (outside[i] || !near(i).some((j) => outside[j])) continue;
    let best = 1;
    for (let dy = -REACH; dy <= REACH; dy++)
      for (let dx = -REACH; dx <= REACH; dx++) {
        const j = i + dy * n + dx;
        if (dx * dx + dy * dy <= REACH * REACH && j >= 0 && j < n * n && !outside[j]) best = Math.max(best, ratio(j));
      }
    seen.push(best);
  }
  // Nothing is mostly opaque: there is no outline to see.
  if (seen.length === 0) return { share: 0, median: 1 };
  seen.sort((a, b) => a - b);
  return { share: seen.filter((r) => r >= AA_LARGE).length / seen.length, median: seen[seen.length >> 1]! };
}
