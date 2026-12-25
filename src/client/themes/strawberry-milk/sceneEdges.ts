/**
 * Where Strawberry Milk's scene may be cut (S57f, D-336; the engine is Football's, D-333): the rainbow, the sun and
 * the berry plants stand at the sides of the picture, and a 16:9 screen would cut them off. Pixels of `scene.back`,
 * top to bottom. Each line goes down through the plain pink sky (the same colour at every width), crosses the top of
 * the lilac hill where it is equally high on both sides of the cut, and then follows the buds, the daisy and the
 * leaves, so the two hills meet behind a flower. Made for this picture: trace it again when the picture changes.
 */
import type { SceneEdgePoint, SceneEdges } from '../types.ts';

/** Down to 16:9 and a little further the hill's round top hides the cut; on a narrower screen it hugs the plant (`x`). */
const hillLeft = (x: number): SceneEdgePoint[0] => [[0, 425], [179, 336], [205, 320], [230, x]];
const lilacLeft = (x: number): SceneEdgePoint[0] => [[0, 425], [179, 360], [230, x]];
const hillRight = (x: number): SceneEdgePoint[0] => [[0, 1405], [179, 1494], [205, 1494], [212, x]];
/** The lowest leaf of the left side goes just before 13:10, where the leaves of both sides would touch: the line then stays at the daisy (daisy). */
const lowLeaf = (x: number, daisy: number): SceneEdgePoint[0] => [[0, x], [378, x], [380, daisy]];

export const sceneEdges: SceneEdges = {
  left: [
    // Sky, round the large sparkle
    [330, 0], [330, 636], [364, 640], [364, 676], [346, 692],
    // The top of the lilac hill, beside the bud and its stem
    [hillLeft(320), 706], [hillLeft(316), 709], [hillLeft(306), 712.5], [hillLeft(298), 713.5], [hillLeft(291), 718],
    [hillLeft(285), 726], [hillLeft(304), 727], [hillLeft(304), 731], [hillLeft(300), 734],
    // Over the bent stem, round the small sparkle
    [lilacLeft(316), 735], [lilacLeft(349), 735.5], [lilacLeft(353), 742], [lilacLeft(358), 751],
    [388, 752], [388, 770],
    // The second bud, in front of the top of the green hill
    [408, 770], [413, 774], [416, 781], [416, 791], [412, 798], [406, 801],
    // The daisy
    [414, 804], [427, 803.5], [437, 808], [442, 806], [446, 801.5], [458, 801.5], [465, 807], [466, 818], [480, 818],
    [489, 827], [491, 836], [492, 839],
    // The leaf in front: along its top to the tip, back under it to the stem, and over the leaf below
    [lowLeaf(498, 489), 844], [lowLeaf(507, 489), 839.5], [lowLeaf(521, 489), 838.5], [lowLeaf(533, 489), 843], [lowLeaf(542, 489), 851],
    [lowLeaf(548, 484), 862], [lowLeaf(546.5, 481), 864.5], [lowLeaf(540, 484), 861.5], [lowLeaf(533, 487), 858.5], [lowLeaf(526, 487), 859],
    [lowLeaf(520, 484), 861.5], [lowLeaf(513, 482), 863.5], [lowLeaf(506, 482), 863], [lowLeaf(501, 484), 861.5], [lowLeaf(497, 481), 864],
    [lowLeaf(493, 477.5), 870], [lowLeaf(500, 479), 867.5], [lowLeaf(508, 479), 867], [lowLeaf(515, 478), 869], [lowLeaf(521, 476), 874], [lowLeaf(525, 473), 879],
  ],
  right: [
    // Sky, round the small sparkles
    [1588, 0], [1588, 640], [1560, 656], [1526, 668], [1504, 688], [1504, 712],
    // The top of the lilac hill, beside the bud and its stem
    [hillRight(1539), 713], [hillRight(1544), 716], [hillRight(1550), 720], [hillRight(1561), 723], [hillRight(1564), 730],
    [hillRight(1567), 738], [hillRight(1570), 744.5],
    // The second bud
    [hillRight(1528), 745], [hillRight(1520), 749], [hillRight(1519), 761],
    // The daisy, in front of the top of the green hill
    [1456, 762], [1455, 774], [1446, 776], [1441, 781], [1440, 794], [1432, 798], [1425, 803], [1422, 812.5],
    // The third bud and the leaves in front
    [1390, 813], [1383, 817], [1382, 829], [1376, 833], [1368, 829], [1357, 826.5], [1343, 827.5], [1330, 833], [1321, 843],
    [1314, 857], [1316, 860], [1338, 856.5], [1366, 853.5], [1375, 856], [1367, 862], [1363, 870], [1358, 879],
  ],
};
