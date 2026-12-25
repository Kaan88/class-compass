/**
 * Where Pop Stage's scene may be cut (S57e, D-335; the engine is D-333): the curtains, the spotlights and the big
 * speakers stand at the sides of the picture, and a 16:9 screen would cut them off. Pixels of `scene.back`, top to
 * bottom. The backdrop is the same on both sides, so its halves meet near the middle of the screen, where nothing is
 * drawn. The coloured lights on the floor are not: at 16:9 the halves still meet in one place, so the edge of the
 * stage stays one line; on squarer screens the middle of the picture stays between them, with each change where the
 * colours are closest.
 * Made for this picture: trace it again when the picture changes.
 */
import type { SceneEdgePoint, SceneEdges } from '../types.ts';

type Places = readonly (readonly [cut: number, x: number])[];
/** Places on the screen, for the pixels a screen cuts off at each side. */
const BACKDROP: Places = [[0, 880], [40, 840], [70, 867], [120, 840], [157, 797], [179, 789], [257, 690], [300, 650], [374, 577], [390, 560]];
const FLOOR_LEFT: Places = [[0, 880], [40, 840], [70, 867], [120, 840], [157, 797], [179, 789], [184, 783], [220, 636], [257, 626], [300, 621], [374, 540], [390, 530]];
const FLOOR_RIGHT: Places = [[0, 880], [40, 840], [70, 867], [120, 840], [157, 797], [179, 789], [184, 783], [220, 896], [257, 852], [300, 794], [340, 737], [360, 615], [374, 610], [390, 590]];
/** The same places in the pixels of the right half, which is held at the right side. */
const fromRight = (places: Places): SceneEdgePoint[0] => places.map(([cut, x]) => [cut, x + 2 * cut] as const);
/** The line between the backdrop and the floor. */
const FLOOR = 733;

export const sceneEdges: SceneEdges = {
  left: [[BACKDROP, 0], [BACKDROP, FLOOR], [FLOOR_LEFT, FLOOR], [FLOOR_LEFT, 879]],
  right: [[fromRight(BACKDROP), 0], [fromRight(BACKDROP), FLOOR], [fromRight(FLOOR_RIGHT), FLOOR], [fromRight(FLOOR_RIGHT), 879]],
};
