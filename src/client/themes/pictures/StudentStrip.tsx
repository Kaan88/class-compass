/**
 * SPIKE round 4: theme presence on the student home page. A scene strip above the greeting (in the flow, never behind
 * the name or any text, faded on all edges); at Full the mascot's idle pose stands in a small corner slot of the strip,
 * outside the scene, so it never overlaps text. Calm: nothing.
 */
import { Mascot, useTheme } from '../index.tsx';
import { decoLevel } from './level.ts';

export function StudentStrip() {
  const pics = useTheme().pictures;
  if (!pics) return null;
  const lv = decoLevel(pics);
  if (lv === 'calm') return null;
  const full = lv === 'full';
  return (
    <div className="cc-student-strip" data-level={lv} aria-hidden="true">
      <span className="cc-student-strip__scene" style={{ backgroundImage: `url(${pics.scene})` }} />
      {full ? (
        <span className="cc-student-strip__mascot">
          <Mascot pose="idle" size={84} />
        </span>
      ) : null}
    </div>
  );
}
