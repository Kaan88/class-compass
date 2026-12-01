/**
 * The pure maths of a square picture cut from a larger one and shown in a circle (S24, D-184; shared since S46, D-244):
 * the student's picture editor and the teacher's "Adjust (optional)" of a character picture use it. A picture covers
 * the 512 px square at zoom 1; it may be moved (never showing an empty edge), zoomed, turned and mirrored.
 * Unit-tested in tests/client/picture-editor.test.tsx (through the student editor's re-export).
 */
import { AVATAR_PICTURE_EDGE } from '../../shared/avatarPictures.ts';

export interface EditState {
  /** 1 = the picture just covers the circle; up to 4. */
  zoom: number;
  /** Offset of the picture's centre from the circle's centre, in output pixels (512 per side). */
  x: number;
  y: number;
  /** Quarter turns clockwise (0–3). */
  turns: number;
  mirror: boolean;
  /** Percent, 50–150. */
  brightness: number;
}

export const START: EditState = { zoom: 1, x: 0, y: 0, turns: 0, mirror: false, brightness: 100 };
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const KEY_STEP = 16;

/** The picture's size once turned (a quarter turn swaps width and height). */
export const turnedSize = (w: number, h: number, turns: number) => (turns % 2 === 1 ? { w: h, h: w } : { w, h });

/** Scale from source pixels to output pixels: the turned picture covers the square, times the zoom. */
export const scaleOf = (w: number, h: number, s: EditState, edge = AVATAR_PICTURE_EDGE) => {
  const t = turnedSize(w, h, s.turns);
  return Math.max(edge / t.w, edge / t.h) * s.zoom;
};

/** Keep the picture covering the whole square: the offset may not show an empty edge. */
export function clampState(w: number, h: number, s: EditState, edge = AVATAR_PICTURE_EDGE): EditState {
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s.zoom));
  const next = { ...s, zoom, turns: ((s.turns % 4) + 4) % 4 };
  const k = scaleOf(w, h, next, edge);
  const t = turnedSize(w, h, next.turns);
  const maxX = Math.max(0, (t.w * k - edge) / 2);
  const maxY = Math.max(0, (t.h * k - edge) / 2);
  return { ...next, x: Math.min(maxX, Math.max(-maxX, s.x)), y: Math.min(maxY, Math.max(-maxY, s.y)), brightness: Math.min(150, Math.max(50, s.brightness)) };
}

/** Arrow keys move the picture (Shift: four times as far). Returns null for other keys. */
export function keyMove(key: string, shift: boolean): { dx: number; dy: number } | null {
  const d = shift ? KEY_STEP * 4 : KEY_STEP;
  if (key === 'ArrowLeft') return { dx: -d, dy: 0 };
  if (key === 'ArrowRight') return { dx: d, dy: 0 };
  if (key === 'ArrowUp') return { dx: 0, dy: -d };
  if (key === 'ArrowDown') return { dx: 0, dy: d };
  return null;
}

export type PictureSource = { width: number; height: number; draw: CanvasImageSource };

/** A 2D affine matrix as the canvas takes it: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export interface Matrix {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

/**
 * Where a point of the source picture (relative to its centre, in source pixels) lands on a square
 * canvas of `size` pixels: scale, then turn, then mirror ON THE SCREEN (left-right whatever the turn),
 * then move. Mirroring after the turn keeps Mirror a left-right flip after a quarter turn.
 */
export function pictureMatrix(w: number, h: number, s: EditState, size: number): Matrix {
  const f = size / AVATAR_PICTURE_EDGE;
  const k = scaleOf(w, h, s) * f;
  const q = ((s.turns % 4) + 4) % 4;
  // Exact quarter turns (no rounding noise): cos and sin of q × 90°.
  const cos = [1, 0, -1, 0][q]!;
  const sin = [0, 1, 0, -1][q]!;
  const m = s.mirror ? -1 : 1;
  return { a: m * k * cos, b: k * sin, c: -m * k * sin, d: k * cos, e: size / 2 + s.x * f, f: size / 2 + s.y * f };
}

/** Where a source point (relative to the picture's centre) lands on the canvas. */
export const applyMatrix = (M: Matrix, x: number, y: number) => ({ x: M.a * x + M.c * y + M.e, y: M.b * x + M.d * y + M.f });

/** Turn right (1) or left (-1) as the child sees it: a mirrored picture turns the other way in source terms. */
export const turned = (s: EditState, dir: 1 | -1): EditState => ({ ...s, turns: s.turns + (s.mirror ? -dir : dir) + 4, x: 0, y: 0 });

/** Draws the edited picture into a square canvas of `size` pixels. */
export function drawInto(canvas: HTMLCanvasElement, src: PictureSource, s: EditState, size: number) {
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, size, size);
  g.save();
  g.filter = s.brightness === 100 ? 'none' : `brightness(${s.brightness}%)`;
  const M = pictureMatrix(src.width, src.height, s, size);
  g.setTransform(M.a, M.b, M.c, M.d, M.e, M.f);
  g.drawImage(src.draw, -src.width / 2, -src.height / 2, src.width, src.height);
  g.restore();
}
