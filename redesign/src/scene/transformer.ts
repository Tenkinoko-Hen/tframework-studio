import { Group, LatheGeometry, Vector2, Vector3 } from 'three';
import { disc, put, rod, slab } from './kit.ts';
import { PHASES, type Spec } from './bench.ts';

const COIL_X = [-242, 0, 242] as const;
const HALF = 196;

/** 环氧浇注线圈的外形：上下收圆，中间几道分段的浅槽 */
function coilProfile(): Vector2[] {
  const points = [new Vector2(74, -HALF), new Vector2(100, -HALF), new Vector2(110, -HALF + 10)];
  for (const y of [-98, 0, 98]) points.push(new Vector2(110, y - 5), new Vector2(105, y - 3), new Vector2(105, y + 3), new Vector2(110, y + 5));
  points.push(new Vector2(110, HALF - 10), new Vector2(100, HALF), new Vector2(74, HALF));
  return points;
}

/** SCB 型环氧浇注干式变压器。Dyn11：高压侧三角形连线在正面，低压排镀锡，从上面引出 */
export const makeTransformer: Spec['make'] = (room, _, { kit: { mat, text } }) => {
  const at = new Group();
  at.position.z = -300;
  room.add(at);
  for (const side of [-1, 1]) {
    put(at, slab(640, 84, 120, 4), mat.core, 0, side * 262, -60);
    for (const z of [62, -74]) put(at, slab(676, 56, 12, 3), mat.shellDark, 0, side * 262, z);
    for (const x of [-318, -121, 121, 318]) put(at, disc(9, 9, 12, 6), mat.steel, x, side * 262, 74);
  }
  for (const x of [-230, 230]) {
    put(at, slab(64, 34, 420, 4), mat.shellDark, x, -322, -210);
    for (const z of [-170, 150]) put(at, disc(24, 24, 20, 20), mat.black, x + 40, -330, z).rotation.y = Math.PI / 2;
  }

  const coil = new LatheGeometry(coilProfile(), 56);
  const inner = new LatheGeometry([new Vector2(56, -HALF - 8), new Vector2(70, -HALF - 8), new Vector2(70, HALF + 8), new Vector2(56, HALF + 8)], 40);
  COIL_X.forEach((x, i) => {
    put(at, slab(84, 440, 84), mat.core, x, 0, -42);
    put(at, inner, mat.core, x, 0);
    put(at, coil, mat.epoxy, x, 0);
    // 正面凸台上是高压端子和分接连片
    put(at, slab(62, 330, 16, 5), mat.epoxy, x, 0, 100);
    for (const y of [-142, 142]) put(at, disc(9, 7, 20, 12), mat.brass, x, y, 114);
    for (const y of [-36, -12, 12, 36]) for (const dx of [-14, 14]) put(at, disc(5, 5, 8, 8), mat.brass, x + dx, y, 115);
    put(at, slab(36, 9, 5, 1), mat.brass, x, 12, 121);
    put(at, text.print(PHASES[i]!, 40), mat.print, x, 84, 117.5);
    for (const side of [-1, 1]) {
      for (const [dx, dz] of [[-78, 0], [78, 0], [0, 78]] as const) put(at, slab(30, 26, 26, 3), mat.ceramic, x + dx, side * (HALF + 14), dz - 13);
    }
    // 低压引出排
    put(at, slab(44, 128, 9, 1.5), mat.steel, x + 40, 300, -96);
    put(at, disc(5, 5, 14, 6), mat.steel, x + 40, 346, -90);
  });
  put(at, slab(690, 22, 9, 1.5), mat.steel, 0, 232, -104);

  // 每相尾端接下一相首端，C 相尾端从左侧绕回 A 相
  const link = (...path: [number, number, number][]) =>
    path.slice(1).forEach((p, i) => put(at, rod(new Vector3(...path[i]!), new Vector3(...p), 6.5), mat.steel));
  link([COIL_X[0], -142, 132], [COIL_X[1], 142, 132]);
  link([COIL_X[1], -142, 132], [COIL_X[2], 142, 132]);
  link([COIL_X[2], -142, 132], [COIL_X[2], -212, 132], [-368, -212, 132], [-368, 142, 132], [COIL_X[0], 142, 132]);

  put(at, slab(118, 40, 3, 1), mat.steel, 212, 262, 74);
  put(at, text.print('10/0.4 kV  Dyn11', 13), mat.print, 212, 262, 77.5);
};
