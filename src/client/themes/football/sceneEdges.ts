/**
 * Where Football's scene may be cut (S57c, D-333): the goals, the trees and the bunting stand at the sides of the
 * picture, and a 16:9 screen would cut them off. Pixels of `scene.back`, top to bottom. Each line goes down through
 * the sky onto a tree top, along the outline of the tree and the bushes, along the edge of a mown stripe, changes its
 * place inside the white line, and ends in plain grass. The last points move with the screen, so that at the usual screen
 * shapes no flower and no clover of the middle part is cut (at a few odd ones, about 1.56, 1.38 and 1.32, one is). Made for this picture: trace it again when the picture changes.
 */
import type { SceneEdgePoint, SceneEdges } from '../types.ts';

/** Below the mown stripes: between the shirt and the plants of the middle part. */
const grassLeft: SceneEdgePoint[0] = [[0, 204], [118, 204], [124, 262], [268, 118], [276, 327], [390, 213]];
/** Before the clover on a wide screen, after it on a 16:9 one, and further out where it would cut a plant of the middle part. */
const grassRight: SceneEdgePoint[0] = [[0, 1480], [104, 1480], [110, 1557], [180, 1557], [206, 1575], [219, 1575], [225, 1700], [250, 1700], [256, 1557], [270, 1557], [300, 1581], [305, 1581], [311, 1700], [350, 1700], [356, 1581], [376, 1581], [382, 1660], [390, 1660]];
/** Just under the line, left of the cones; on 16:9 and 4:3 screens along the edge of the stripe they stand on. */
const conesRight: SceneEdgePoint[0] = [[0, 1480], [104, 1480], [110, 1531], [206, 1531], [219, 1528], [350, 1528], [356, 1552], [376, 1552], [382, 1528], [390, 1528]];
const stripeRight: SceneEdgePoint[0] = [[0, 1480], [104, 1480], [110, 1542], [180, 1542], [206, 1575], [219, 1575], [225, 1700], [250, 1700], [256, 1557], [270, 1557], [300, 1581], [305, 1581], [311, 1700], [350, 1700], [356, 1568], [376, 1568], [382, 1660], [390, 1660]];
export const sceneEdges: SceneEdges = {
  left: [
    // Sky, the tree
    [242, 0], [242, 191], [252, 192], [261, 197], [273, 209], [280, 223], [288, 224], [297, 231], [303, 241], [306, 255],
    [310, 258], [315, 267], [317, 273], [317, 284], [314, 293],
    // The bushes, down to the grass
    [323, 289], [330, 288], [338, 294], [346, 281], [351, 277], [357, 275], [367, 275], [379, 284], [384, 296], [387, 294],
    [396, 295], [405, 305], [408, 316], [417, 313], [427, 318], [434, 334], [443, 345], [450, 357], [452, 368],
    // The edge of a mown stripe
    [525, 368], [506, 395], [467, 450], [433, 500], [389, 560], [346, 620], [306, 680], [269, 740], [266, 747],
    // The grass in front
    [[[0, 256], [118, 256], [124, 296], [268, 152], [276, 327], [340, 263], [346, 256], [390, 256]], 752],
    [[[0, 215], [118, 215], [124, 268], [268, 124], [276, 327], [340, 263], [346, 215], [390, 215]], 814], [grassLeft, 819], [grassLeft, 879],
  ],
  right: [
    [1562, 0], [1562, 190], [1547, 195], [1538, 204], [1535, 210], [1527, 209], [1519, 211], [1514, 214], [1507, 221],
    [1504, 227], [1501, 241], [1494, 243], [1487, 250], [1483, 259], [1481, 278], [1484, 291], [1490, 300], [1500, 305],
    [1503, 314], [1507, 322],
    [1498, 325], [1490, 323], [1481, 329], [1476, 336], [1472, 334], [1465, 334], [1462, 328], [1458, 325], [1451, 325],
    [1448, 327], [1444, 319], [1438, 314], [1428, 315], [1425, 309], [1422, 307], [1415, 307], [1410, 310], [1408, 305],
    [1403, 300], [1399, 298], [1390, 298], [1381, 304], [1374, 317], [1369, 314], [1360, 315], [1354, 322], [1349, 333],
    [1340, 338], [1335, 350], [1332, 368],
    [1392, 368], [1411, 395], [1452, 450], [1491, 500], [1534, 560], [1576, 620], [1619, 680], [1661, 740], [1664, 746],
    [[[0, 1480], [104, 1480], [110, 1515], [206, 1515], [219, 1528], [390, 1528]], 752], [conesRight, 779], [stripeRight, 797],
    [grassRight, 819], [grassRight, 879],
  ],
};