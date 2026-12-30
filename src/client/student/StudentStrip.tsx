/**
 * The theme on the student's home screen (S56d, D-328; THM-7): from Balanced a low strip of the theme's scene
 * in the flow above the greeting, faded at its edges; at Full it is narrower and the mascot's idle pose stands
 * beside it in a place of its own. Never behind text, decoration only (`aria-hidden`), hidden in print and
 * forced colours. A lazy chunk: a page without a picture theme never loads it. The strip picture is the slot's
 * own small crop, never the classroom's scene; how strong it is and which part shows are the theme's
 * (`stripStrength`, `stripPosition`).
 */
import type { ReactNode } from 'react';
import { Mascot, usePictureError } from '../themes/index.tsx';

export default function StudentStrip({ scene, mascot }: { scene: string | null; mascot: boolean }): ReactNode {
  const [failed, onError] = usePictureError(scene);
  const src = failed ? null : scene;
  if (!src && !mascot) return null;
  return (
    <div className="cc-student-strip" data-mascot={mascot ? '' : undefined} aria-hidden="true" data-testid="student-strip">
      {src ? <img className="cc-student-strip__scene" src={src} onError={onError} width={960} height={440} alt="" decoding="async" draggable={false} /> : null}
      {mascot ? (
        <span className="cc-student-strip__mascot">
          <Mascot pose="idle" size={84} />
        </span>
      ) : null}
    </div>
  );
}
