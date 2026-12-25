import { BoxGeometry, Group } from 'three';
import { disc, live, PHASE_COLOR, put, slab } from './kit.ts';
import { PHASES, turn, type Spec } from './bench.ts';

/** 熔断器室的开口。熔管按 12 kV 限流熔断器的真实比例横放三只 */
export const BAY = { w: 268, h: 172, depth: 130 };
const OPEN = -Math.PI * 0.62;

export const makeFuseBay: Spec['make'] = (at, { id }, { kit, motion, watch, watchDoor }, cabinet) => {
  const { mat, text } = kit;
  put(at, new BoxGeometry(BAY.w, BAY.h, BAY.depth), mat.cavity, 0, 0, -BAY.depth / 2);

  const tubes = PHASES.map((phase, i) => {
    const y = (1 - i) * 52;
    const fuse = new Group();
    fuse.position.set(14, y, -58);
    fuse.rotation.y = Math.PI / 2;
    at.add(fuse);
    for (const side of [-1, 1]) {
      put(fuse, disc(20, 20, 26), mat.steel, 0, 0, side * 86 - 13);
      put(fuse, slab(12, 34, 20, 3), mat.brass, 24, 0, side * 86 - 10);
    }
    put(at, text.tag(phase, 26, 30, 24, PHASE_COLOR[phase]), mat.print, -114, y, -30);
    return live(put(fuse, disc(18, 18, 150), mat.ceramic, 0, 0, -75));
  });

  const door = live(new Group());
  door.name = 'door';
  door.position.set(-BAY.w / 2, 0, 0);
  at.add(door);
  put(door, slab(BAY.w - 4, BAY.h - 4, 10, 2.5), mat.paint, BAY.w / 2, 0, 0);
  put(door, slab(10, 54, 12, 3), mat.steel, BAY.w - 18, 0, 10);
  for (const y of [-56, 56]) put(at, disc(5, 5, 14, 12), mat.steel, -BAY.w / 2, y, 4);

  watch(id, ({ blown }) => {
    // 关门的同时就看不到了，但门板还要半秒才盖住熔管，这时改样子会穿帮
    if (!blown) return;
    tubes.forEach((tube, i) => {
      tube.material = blown[i] ? mat.scorched : mat.ceramic;
    });
  });
  watchDoor(cabinet, (open) => turn(motion, door, 'y', open ? OPEN : 0, 520));
};
