import { CanvasTexture, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Shape } from 'three';
import { SIDE_NAME } from '../station/station.ts';
import { disc, put, slab, type Kit } from './kit.ts';
import { BASE_H, CABINET_H, DEPTH, FLOOR, LENGTH, LINTEL_H, POST, ROWS, TOP, type Row } from './layout.ts';

const EAVE = 0.17;
const RISE = 0.3;
const FASCIA = 0.075;

/** 沿长度方向拉伸的截面，points 是 [z, y] */
function extrudeAlong(length: number, points: [number, number][]): ExtrudeGeometry {
  const shape = new Shape();
  points.forEach(([z, y], i) => (i ? shape.lineTo(-z, y) : shape.moveTo(-z, y)));
  return new ExtrudeGeometry(shape, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2).rotateY(Math.PI / 2) as ExtrudeGeometry;
}

function roof(at: Group, { mat }: Kit): void {
  const half = DEPTH / 2 + EAVE;
  const length = LENGTH + 2 * EAVE;
  put(at, extrudeAlong(LENGTH - 0.06, [[-DEPTH / 2 + 0.03, TOP], [DEPTH / 2 - 0.03, TOP], [DEPTH / 2 - 0.03, TOP + 0.05], [-DEPTH / 2 + 0.03, TOP + 0.05]]), mat.void);
  const y = TOP + 0.05;
  put(at, extrudeAlong(length, [[-half, y], [half, y], [half, y + FASCIA], [0, y + FASCIA + RISE], [-half, y + FASCIA]]), mat.roof);
  put(at, extrudeAlong(length + 0.02, [[-0.09, y + FASCIA + RISE - 0.022], [0.09, y + FASCIA + RISE - 0.022], [0, y + FASCIA + RISE + 0.022]]), mat.roof);
  // 压型板的立边接缝
  const slope = Math.atan2(RISE, half);
  const run = Math.hypot(RISE, half) - 0.06;
  const seams = Math.round(length / 0.62);
  for (let i = 0; i <= seams; i++) {
    const x = -length / 2 + 0.02 + (i * (length - 0.04)) / seams;
    for (const side of [-1, 1]) {
      const seam = put(at, slab(0.026, run, 0.022, 0.006), mat.roof, x, y + FASCIA + RISE / 2, (side * half) / 2);
      seam.rotation.set(side * (-Math.PI / 2 + slope), side < 0 ? Math.PI : 0, 0);
    }
  }
}

/** 一扇敞开后贴在端墙上的外门 */
function leaf(at: Group, x: number, w: number, hinge: 1 | -1, { mat }: Kit): void {
  const h = CABINET_H - 0.06;
  const door = new Group();
  door.position.set(x, FLOOR + 0.03 + h / 2, 0.03);
  at.add(door);
  const vent = { w: w - 0.3, h: 0.4 };
  const holes: [number, number, number, number][] = [[0, h / 2 - 0.36, vent.w, vent.h], [0, -h / 2 + 0.36, vent.w, vent.h]];
  put(door, slab(w, h, 0.04, 0.006, holes), mat.shell);
  put(door, slab(w - 0.02, h - 0.02, 0.008), mat.shellDark);
  for (const [, y] of holes) {
    for (let i = 0; i < 9; i++) put(door, slab(vent.w, 0.034, 0.008), mat.shell, 0, y - vent.h / 2 + 0.025 + i * 0.0435, 0.014).rotation.x = -0.6;
  }
  put(door, slab(0.03, 0.2, 0.024, 0.005), mat.steel, -hinge * (w / 2 - 0.07), 0, 0.04);
  for (const y of [-0.62, 0, 0.62]) put(door, disc(0.016, 0.016, 0.13, 12), mat.shellDark, hinge * (w / 2 + 0.012), y - 0.065, 0.02).rotation.x = -Math.PI / 2;
}

function facade(at: Group, row: Row, kit: Kit): void {
  const { mat, text } = kit;
  const mid = FLOOR + CABINET_H / 2;
  for (const x of [-LENGTH / 2 + POST / 2, ...row.posts, LENGTH / 2 - POST / 2]) {
    put(at, slab(POST, CABINET_H + 0.02, 0.12, 0.008), mat.shell, x, mid, DEPTH / 2 - 0.12);
    for (const y of [-0.62, 0, 0.62]) put(at, disc(0.013, 0.013, 0.12, 10), mat.shellDark, x, mid + y + 0.06, DEPTH / 2 + 0.006).rotation.x = Math.PI / 2;
  }
  put(at, slab(LENGTH, LINTEL_H, 0.12, 0.008), mat.shell, 0, TOP - LINTEL_H / 2, DEPTH / 2 - 0.12);

  // 每个舱室一块名牌。双切和远动不属于哪一路，跟着所在的低压室
  let start = 0;
  row.slots.forEach(({ cabinet }, i) => {
    if (row.slots[i + 1]?.cabinet.kind === cabinet.kind) return;
    const room = row.slots.slice(start, i + 1);
    start = i + 1;
    const left = room[0]!.x - room[0]!.width / 2;
    const right = room.at(-1)!.x + room.at(-1)!.width / 2;
    const side = room.find((s) => s.cabinet.side)?.cabinet.side;
    const kind = { hv: '高压室', tr: '变压器室', lv: '低压室' }[cabinet.kind];
    const name = side ? `${SIDE_NAME[side]} ${kind}` : kind;
    const plate = put(at, text.sign(name), mat.print, (left + right) / 2, TOP - LINTEL_H / 2, DEPTH / 2 + 0.002);
    plate.scale.setScalar(0.003);
  });
}

/** 箱体外壳。外门不画在柜面前头：敞开后贴住端墙，柜面才看得全 */
export function buildShell(kit: Kit): Group {
  const { mat } = kit;
  const at = new Group();
  const lying = (m: Mesh, y: number) => {
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
  };
  lying(put(at, slab(LENGTH + 0.34, DEPTH + 0.34, BASE_H, 0.02), mat.concrete), 0);
  lying(put(at, slab(LENGTH + 0.02, DEPTH + 0.02, FLOOR - BASE_H, 0.008), mat.shellDark), BASE_H);
  lying(put(at, slab(LENGTH - 0.1, DEPTH - 0.1, 0.04), mat.void), FLOOR + CABINET_H + 0.004);

  for (const [i, row] of ROWS.entries()) {
    const side = new Group();
    side.rotation.y = i * Math.PI;
    at.add(side);
    facade(side, row, kit);
    for (const x of [-2.6, 0, 2.6]) {
      put(side, slab(0.62, 0.13, 0.012, 0.004), mat.void, x, 0.16, DEPTH / 2 + 0.17);
      for (let k = 0; k < 4; k++) put(side, slab(0.62, 0.012, 0.02, 0.003), mat.steel, x, 0.115 + k * 0.03, DEPTH / 2 + 0.17);
    }

    const end = new Group();
    end.position.x = (i ? -1 : 1) * (LENGTH / 2 - 0.05);
    end.rotation.y = ((i ? -1 : 1) * Math.PI) / 2;
    at.add(end);
    put(end, slab(DEPTH - 0.02, CABINET_H + LINTEL_H, 0.05, 0.006), mat.shell, 0, FLOOR + (CABINET_H + LINTEL_H) / 2);
    const w = DEPTH / 2 - 0.09;
    leaf(end, -w / 2 - 0.035, w, -1, kit);
    leaf(end, w / 2 + 0.035, w, 1, kit);
  }
  roof(at, kit);
  return at;
}

/** 地面只有一圈接触阴影，淡到背景色为止。阴天没有投影，也就没有地平线 */
export function buildGround(): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const [w, h] = [((LENGTH + 0.34) / 14) * 1024, ((DEPTH + 0.34) / 7) * 512];
  for (const [blur, alpha] of [[72, 0.3], [30, 0.22], [7, 0.35]] as const) {
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = `rgba(28,36,32,${alpha})`;
    ctx.fillRect((1024 - w) / 2, (512 - h) / 2, w, h);
  }
  const contact = new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false, dithering: true });
  const ground = new Mesh(new PlaneGeometry(14, 7), contact);
  ground.rotation.x = -Math.PI / 2;
  return ground;
}
