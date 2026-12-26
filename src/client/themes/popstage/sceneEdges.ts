/**
 * Where Pop Stage's scene is cut (S57e, D-335; the engine is D-333): the curtains, the spotlights and the big
 * speakers stand at the sides of the picture, and a 16:9 screen would cut them off. Pixels of `scene.back`, top to
 * bottom. The backdrop is the same on both sides, so its halves meet near the middle of the screen, where nothing is
 * drawn. The floor is never joined: its lights differ from place to place, so all of it is the middle picture, and
 * the side parts end at what stands in front of it (the platforms, the glow sticks and the heads of the front row).
 * A screen that cuts off fewer than `WHOLE` pixels a side shows the one picture: only the outer curtain is lost.
 * Made for this picture: trace it again when the picture changes.
 */
import type { SceneEdgePoint, SceneEdges } from '../types.ts';

type Places = readonly (readonly [cut: number, x: number])[];
type Outline = readonly (readonly [x: number, y: number])[];
const WIDTH = 1920;
const WHOLE = 60;
/** Places on the screen where the halves of the backdrop meet, for the pixels a screen cuts off at each side. */
const BACKDROP: Places = [[WHOLE, 857], [70, 867], [100, 850.8], [120, 840], [157, 797], [179, 789], [257, 690], [300, 650], [374, 577], [390, 560]];
/** The line between the backdrop and the floor. */
const FLOOR = 733;
/** The left platform's foot, then down along the glow sticks and heads in front of it. */
const LEFT: Outline = [
  [305, 733], [288, 738], [262, 741], [218, 745], [150, 747], [85, 746], [63, 746], [65, 752], [64, 758], [47, 793], [60, 788], [71, 793], [77, 802],
  [93, 772], [96, 768], [102, 766], [108, 767], [113, 771], [115, 776], [114, 781], [95, 811], [103, 802], [115, 805], [126, 815], [131, 822], [144, 793], [148, 789], [154, 788], [160, 790],
  [164, 794], [165, 799], [162, 806], [148, 837], [160, 829], [175, 826], [191, 830], [205, 843], [214, 856], [219, 850], [228, 812], [231, 808], [237, 807], [243, 808], [247, 812], [248, 818], [246, 826],
  [238, 856], [232, 879],
];
/** The right platform's foot, and what stands in front of it. */
const RIGHT: Outline = [
  [1614, 733], [1632, 738], [1660, 742], [1700, 745], [1760, 747], [1810, 747], [1856, 746], [1857, 752], [1859, 758], [1874, 791], [1866, 786], [1853, 790], [1844, 801],
  [1826, 772], [1822, 768], [1816, 766], [1810, 768], [1807, 773], [1807, 779], [1827, 811], [1819, 803], [1807, 804], [1797, 812], [1791, 824], [1773, 791], [1770, 787], [1764, 785], [1757, 787],
  [1753, 791], [1752, 798], [1755, 805], [1771, 836], [1762, 831], [1748, 829], [1732, 835], [1718, 848], [1711, 860], [1706, 855], [1696, 813], [1693, 808], [1687, 806], [1681, 808], [1677, 813], [1677, 820], [1679, 829],
  [1688, 856], [1695, 879],
];
/** Nothing of a side part until the screen cuts off `WHOLE` pixels (`outer`: the picture's own edge). */
const from = (outer: number, places: Places): SceneEdgePoint[0] => [[0, outer], [WHOLE - 1, outer], ...places];
const left = from(0, BACKDROP);
/** The same places in the pixels of the right part, which is held at the right side. */
const right = from(WIDTH, BACKDROP.map(([cut, x]) => [cut, x + 2 * cut] as const));

export const sceneEdges: SceneEdges = {
  left: [[left, 0], [left, FLOOR], ...LEFT.map(([x, y]): SceneEdgePoint => [from(0, [[WHOLE, x]]), y])],
  right: [[right, 0], [right, FLOOR], ...RIGHT.map(([x, y]): SceneEdgePoint => [from(WIDTH, [[WHOLE, x]]), y])],
};
