/**
 * The student page's five faces for "How is it going?" (S47, D-268): five clearly different faces
 * (brows, eyes and mouth all change, not only the mouth), drawn with the theme's own tokens, so they
 * follow every theme. Decorative: the face's word is always written beside or under it. Three faces
 * (Simple) are values 1, 3 and 5 of the same set, so reports keep one scale (D-263).
 * `IconFace` (ui/icons.tsx) stays for the lesson screens; this one is for children.
 */
import type { MessageKey } from '../../shared/i18n/index.ts';

export type FaceValue = 1 | 2 | 3 | 4 | 5;

/** The word of a face value ("Not yet" … "Great!"), in the main dictionary. */
export const faceWord = (n: number) => `student.how.face.${Math.min(5, Math.max(1, Math.round(n)))}` as MessageKey;

const DOT_EYES = (
  <>
    <circle className="cc-face__eye" cx="17" cy="20" r="2.6" />
    <circle className="cc-face__eye" cx="31" cy="20" r="2.6" />
  </>
);

/** Brows, eyes and mouth of each face (viewBox 0 0 48 48). */
const PARTS: Record<FaceValue, React.JSX.Element> = {
  // Not yet: worried brows and a frown.
  1: (
    <>
      <path className="cc-face__line" d="M12.5 16l7-3M35.5 16l-7-3" />
      {DOT_EYES}
      <path className="cc-face__line" d="M16 35.5q8-7 16 0" />
    </>
  ),
  // A little: a wavy mouth.
  2: (
    <>
      {DOT_EYES}
      <path className="cc-face__line" d="M15.5 32q4.25-3 8.5 0t8.5 0" />
    </>
  ),
  // OK: a small smile.
  3: (
    <>
      {DOT_EYES}
      <path className="cc-face__line" d="M17 30.5q7 4.5 14 0" />
    </>
  ),
  // Good: a wide smile and raised brows.
  4: (
    <>
      <path className="cc-face__line" d="M13 14.5q4-2.5 8 0M27 14.5q4-2.5 8 0" />
      {DOT_EYES}
      <path className="cc-face__line" d="M14 28q10 11 20 0" />
    </>
  ),
  // Great!: happy closed eyes, cheeks and an open laugh.
  5: (
    <>
      <path className="cc-face__line" d="M12.5 21q4.5-5 9 0M26.5 21q4.5-5 9 0" />
      <circle className="cc-face__cheek" cx="11.5" cy="28" r="3" />
      <circle className="cc-face__cheek" cx="36.5" cy="28" r="3" />
      <path className="cc-face__line cc-face__mouth" d="M14 27.5h20q-1.5 11.5-10 11.5t-10-11.5z" />
    </>
  ),
};

export function StudentFace({ value, className = '' }: { value: number; className?: string }) {
  const v = Math.min(5, Math.max(1, Math.round(value))) as FaceValue;
  return (
    <svg className={`cc-face ${className}`.trim()} viewBox="0 0 48 48" aria-hidden="true" focusable="false" data-face={v}>
      <circle className="cc-face__bg" cx="24" cy="24" r="21" />
      {PARTS[v]}
    </svg>
  );
}
