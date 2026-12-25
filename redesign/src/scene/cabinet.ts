import { Box3, BoxGeometry, Group, PlaneGeometry, Vector3, type Object3D } from 'three';
import { panelOf, type PanelLayout } from '../station/panels.ts';
import type { Bench } from './bench.ts';
import { BAY } from './fusebay.ts';
import { live, put, slab } from './kit.ts';
import { CABINET_H, DEPTH, RECESS, TITLE_H, type Slot } from './layout.ts';
import type { Mimic } from './mimic.ts';
import { PARTS } from './parts.ts';

const GAP = 0.009;
const PLATE = 0.03;
const ROOM_DEPTH = DEPTH / 2 - RECESS - 0.06;

export interface Built {
  group: Group;
  /** 选中标识：柜名下面和柜脚各一条墨线 */
  mark: Object3D;
  /** 选中框，键是 deviceId；整面柜的那只用柜号 */
  frames: Map<string, Object3D>;
}

/** 原点在柜面底边正中，柜面朝 +z；scale 是一个面板格的米数 */
export function buildCabinet({ cabinet, width }: Slot, scale: number, bench: Bench, mimic: Mimic): Built {
  const { mat, text } = bench.kit;
  const touchable = (at: Object3D, w: number, h: number, pick: { cabinet: string; deviceId: string | null }) => {
    const plane = put(at, new PlaneGeometry(w, h), mat.hit);
    plane.visible = false;
    plane.userData = pick;
    return plane;
  };
  const layout = panelOf(cabinet.id);
  if (!layout) throw new Error(`${cabinet.id} 没有柜面布局。`);
  const group = new Group();
  const panelH = 900 * scale;
  const footH = CABINET_H - TITLE_H - panelH;
  const plate = (h: number, y: number, holes: [number, number, number, number][] = []) =>
    put(group, slab(width - GAP, h - GAP, PLATE, 0.004, holes), mat.paint, 0, y, -PLATE);

  plate(TITLE_H, CABINET_H - TITLE_H / 2);
  const name = put(group, text.print(cabinet.name, 62), mat.print, 0, CABINET_H - TITLE_H / 2, 0.002);
  name.scale.setScalar(scale);

  if (cabinet.kind === 'tr') {
    transformerRoom(group, layout, width, scale, bench);
  } else {
    const bay = layout.door.find((w) => w.kind === 'fusebay');
    plate(panelH, footH + panelH / 2, bay ? [[(bay.x - 300) * scale, (450 - bay.y) * scale, BAY.w * scale, BAY.h * scale]] : []);
    plate(footH, footH / 2);
    foot(group, cabinet.kind === 'hv', footH / 2, width, scale, bench);
    put(group, slab(width, CABINET_H, 0.02), mat.void, 0, CABINET_H / 2, -0.28);
    put(group, slab(0.016, 0.15, 0.014, 0.003), mat.steel, width / 2 - 0.03, footH + panelH * 0.45);
  }

  const panel = new Group();
  panel.scale.setScalar(scale);
  panel.position.y = CABINET_H - TITLE_H;
  group.add(panel);

  const frames = new Map<string, Object3D>();
  const outline = (id: string, at: Object3D, w: number, h: number, x: number, y: number, line: number) => {
    const frame = live(put(at, slab(w + 2 * line, h + 2 * line, 3, 0, [[0, 0, w, h]]), mat.ink, x, y, 3));
    frame.visible = false;
    frames.set(id, frame);
  };
  // 整面柜的框粗一些，全景里才看得见
  outline(cabinet.id, panel, width / scale - 44, CABINET_H / scale - 44, 0, (TITLE_H - CABINET_H / 2) / scale, 18);
  for (const w of layout.door) {
    const spec = PARTS[w.kind];
    if (!spec) continue;
    const at = new Group();
    spec.make(at, w, bench, cabinet.id);
    // 标牌比选中框高一点：挨得近时让框去躲字
    put(at, text.label(w.label), mat.print, 0, -spec.label, 7);
    // 分合牌和标牌都算这个部件：小画布上它们往往比部件本身好点。趁还没挂上去，量出来的就是面板格
    const reach = new Box3().setFromObject(at);
    const [size, mid] = [reach.getSize(new Vector3()), reach.getCenter(new Vector3())];
    // 点选面和标牌差不多高，侧着看才不会错位；变压器在网罩后面，要让给挂在它前面的温控器
    touchable(at, size.x, size.y, { cabinet: cabinet.id, deviceId: w.id }).position.set(mid.x, mid.y, Math.min(reach.max.z, 9));
    // 变压器离柜面太远，框在柜面上对不准，改用整面柜的框
    if (w.kind !== 'transformer') outline(w.id, at, size.x + 10, size.y + 10, mid.x, mid.y, 8);
    at.position.set(w.x - 300, -w.y, 0);
    panel.add(at);
  }
  drawMimic(panel, layout, bench, mimic);

  touchable(group, width, CABINET_H, { cabinet: cabinet.id, deviceId: null }).position.y = CABINET_H / 2;

  const mark = live(new Group());
  for (const y of [0.014, CABINET_H - TITLE_H]) put(mark, slab(width - GAP, 0.028, 0.008), mat.ink, 0, y);
  mark.visible = false;
  group.add(mark);
  return { group, mark, frames };
}

/** 熔断器室的门压在模拟母线上，门上那一截要跟着门走 */
function drawMimic(panel: Group, layout: PanelLayout, { kit }: Bench, mimic: Mimic): void {
  const bay = layout.door.find((w) => w.kind === 'fusebay');
  const door = panel.getObjectByName('door');
  const body = new Group();
  body.position.x = -300;
  panel.add(body);
  const onDoor = new Group();
  if (bay && door) {
    onDoor.position.set(BAY.w / 2 - bay.x, bay.y, 10);
    door.add(onDoor);
    put(door, kit.text.fuseSymbol(), kit.mat.print, BAY.w / 2, 0, 15);
  }
  const [top, bottom] = bay ? [bay.y - BAY.h / 2, bay.y + BAY.h / 2] : [Infinity, Infinity];
  for (const { net, points } of layout.mimic) {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      const lay = (parent: Group, from: number, to: number) => mimic.strip(parent, net, [ax, -from], [bx, -to]);
      const crosses = bay && ax === bx && Math.abs(ax - bay.x) < BAY.w / 2 && by > top && ay < bottom;
      if (!crosses) {
        lay(body, ay, by);
        continue;
      }
      if (ay < top) lay(body, ay, top - 12);
      lay(onDoor, Math.max(ay, top + 12), Math.min(by, bottom - 12));
      if (by > bottom) lay(body, bottom + 12, by);
    }
  }
}

function foot(group: Group, hv: boolean, y: number, width: number, scale: number, { kit: { mat, text } }: Bench): void {
  if (hv) {
    put(group, text.danger(96), mat.print, 0, y, 0.002).scale.setScalar(scale);
    for (const x of [-0.39 * width, 0.39 * width]) for (const dy of [-0.07, 0.07]) put(group, slab(0.018, 0.018, 0.008, 0.003), mat.steel, x, y + dy);
  } else {
    for (let i = -3; i <= 3; i++) put(group, slab(0.54 * width, 0.012, 0.004), mat.void, 0, y + i * 0.026, -0.002);
  }
}

function transformerRoom(group: Group, layout: PanelLayout, width: number, scale: number, { kit: { mat } }: Bench): void {
  const top = CABINET_H - TITLE_H;
  const unit = layout.door.find((w) => w.kind === 'transformer')!;
  const gauge = layout.door.find((w) => w.kind === 'temp')!;
  const sill = top - (unit.y + 354) * scale;
  const h = top - sill;

  put(group, new BoxGeometry(width, h, ROOM_DEPTH), mat.cavity, 0, sill + h / 2, -ROOM_DEPTH / 2);
  put(group, slab(width - GAP, sill - GAP, PLATE, 0.004), mat.paint, 0, sill / 2, -PLATE);
  for (const side of [-1, 1]) {
    for (let i = -3; i <= 3; i++) put(group, slab(width * 0.26, 0.01, 0.004), mat.void, side * width * 0.32, sill / 2 + i * 0.024, -0.002);
  }

  // 整扇可拆的网罩，中间不设立梃，免得正好挡住 B 相线圈
  const bar = 0.045;
  for (const x of [-width / 2 + bar / 2, width / 2 - bar / 2]) {
    put(group, slab(bar, h, PLATE, 0.004), mat.paint, x, sill + h / 2, -PLATE);
  }
  for (const y of [sill + bar / 2, top - gauge.y * scale, top - bar / 2]) put(group, slab(width, bar, PLATE - 0.002, 0.004), mat.paint, 0, y, -PLATE);
  const net = new PlaneGeometry(width, h);
  const uv = net.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / 0.025, (uv.getY(i) * h) / 0.025);
  put(group, net, mat.mesh, 0, sill + h / 2, -PLATE / 2);
}
