import { CatmullRomCurve3, Group, MeshBasicMaterial, PlaneGeometry, TubeGeometry, Vector3, type Texture } from 'three';
import type { SwitchPosition } from '../kernel/contract.ts';
import { COLOR } from '../station/colors.ts';
import type { Widget } from '../station/panels.ts';
import { PHASES, turn, type Bench, type Spec } from './bench.ts';
import { makeFuseBay } from './fusebay.ts';
import { disc, live, put, slab } from './kit.ts';
import { EventLcd, LedMeter } from './lettering.ts';
import { makeTransformer } from './transformer.ts';

/** 屏幕自己发光，不吃环境光 */
const screen = (texture: Texture) => new MeshBasicMaterial({ map: texture, toneMapped: false });

/** 红合绿分的位置牌。跳闸也显示“分”：手柄上看不出是人分的还是跳的 */
function positionFlag(at: Group, x: number, y: number, { kit }: Bench): (p: SwitchPosition | undefined) => void {
  put(at, slab(62, 62, 8, 2), kit.mat.black, x, y);
  const closed = live(put(at, kit.text.tag('合', 48, 48, 36, COLOR.lampRed), kit.mat.print, x, y, 9));
  const open = live(put(at, kit.text.tag('分', 48, 48, 36, COLOR.lampGreen), kit.mat.print, x, y, 9));
  return (p) => {
    closed.visible = p === 'closed';
    open.visible = p !== 'closed';
  };
}

/** 高压开关的操作手柄。合位时手柄顺着模拟母线，正好把断口接上 */
const rotary = (r: number, flagAt: number): Spec['make'] => (at, { id }, bench) => {
  const { mat } = bench.kit;
  put(at, disc(r, r - 2, 8, 40), mat.paintDark);
  put(at, disc(r - 9, r - 9, 9, 40), mat.paint);
  for (const a of [0, 90, 180, 270]) {
    const tick = put(at, slab(4, 9, 2), mat.ink, Math.sin((a * Math.PI) / 180) * (r - 16), Math.cos((a * Math.PI) / 180) * (r - 16), 8);
    tick.rotation.z = (-a * Math.PI) / 180;
  }
  const lever = live(new Group());
  at.add(lever);
  put(lever, disc(r * 0.42, r * 0.38, 26), mat.steel, 0, 0, 8);
  put(lever, slab(r * 0.4, r * 2.2, 16, 4), mat.black, 0, 0, 24);
  put(lever, slab(r * 0.12, r * 0.6, 2), mat.paint, 0, r * 0.68, 40);
  const show = positionFlag(at, flagAt, 0, bench);
  bench.watch(id, ({ position }) => {
    show(position);
    turn(bench.motion, lever, 'z', position === 'closed' ? 0 : -Math.PI / 2, 260);
  });
};

const breaker: Spec['make'] = (at, { id }, bench) => {
  const { mat, text } = bench.kit;
  put(at, slab(156, 180, 30, 4), mat.breaker);
  put(at, slab(120, 104, 16, 4, [[0, 0, 40, 72]]), mat.black, 0, 0, 30);
  for (const y of [-68, 68]) for (const x of [-46, 0, 46]) put(at, disc(12, 12, 2, 16), mat.void, x, y, 30);
  put(at, text.print('合', 24, '#f4f5f2'), mat.print, -41, 24, 47);
  put(at, text.print('分', 24, '#f4f5f2'), mat.print, -41, -24, 47);
  const toggle = live(new Group());
  toggle.position.z = 26;
  at.add(toggle);
  put(toggle, slab(34, 24, 48, 4), mat.paint);
  const show = positionFlag(at, 118, 0, bench);
  bench.watch(id, ({ position }) => {
    show(position);
    turn(bench.motion, toggle, 'x', position === 'closed' ? -0.55 : 0.55, 160);
  });
};

const meter: Spec['make'] = (at, { id }, { kit, watch }) => {
  put(at, slab(196, 152, 20, 5), kit.mat.black);
  const led = new LedMeter();
  put(at, new PlaneGeometry(172, 129), screen(led.texture), 0, 0, 21);
  watch(id, (view) => led.show(view));
};

/** 三个档位的次序和平面柜门上一样 */
const KNOB_ANGLE = { 'auto-hold': Math.PI / 4, 'auto-return': 0, manual: -Math.PI / 4 };

const knob: Spec['make'] = (at, { id }, { kit, motion, watch }) => {
  const { mat, text } = kit;
  put(at, disc(34, 33, 7, 36), mat.steel);
  put(at, text.print('不自复', 22), mat.print, -62, 38, 1);
  put(at, text.print('自复', 22), mat.print, 0, 56, 1);
  put(at, text.print('手动', 22), mat.print, 56, 38, 1);
  const grip = live(new Group());
  at.add(grip);
  put(grip, disc(25, 23, 16, 32), mat.black, 0, 0, 7);
  put(grip, slab(13, 58, 20, 4), mat.black, 0, 0, 20);
  put(grip, slab(4, 20, 1), mat.paint, 0, 17, 40);
  watch(id, ({ mode }) => turn(motion, grip, 'z', KNOB_ANGLE[mode ?? 'manual'], 180));
};

const transfer: Spec['make'] = (at, _, { kit: { mat, text } }) => {
  put(at, slab(142, 84, 6, 2), mat.paintDark);
  for (const [x, name] of [[-34, '主用'], [34, '备用']] as const) {
    put(at, text.print(name, 22), mat.print, x, 26, 7);
    put(at, disc(19, 19, 5), mat.steel, x, -12, 6);
    put(at, disc(15, 14, 13), mat.black, x, -12, 6);
  }
};

const vpis: Spec['make'] = (at, { id }, { kit: { mat, text }, lamps, watch }) => {
  put(at, slab(196, 92, 16, 4), mat.black);
  const lenses = PHASES.map((phase, i) => {
    const x = (i - 1) * 58;
    put(at, disc(20, 19, 4), mat.steel, x, 12, 16);
    put(at, text.print(phase, 24, '#f4f5f2'), mat.print, x, -27, 17);
    return lamps.make(at, 'red', 16, x, 12, 19);
  });
  watch(id, (view) => view.lamps?.forEach((state, i) => lamps.set(lenses[i]!, 'red', state)));
};

const flag: Spec['make'] = (at, { id }, { kit: { mat, text }, motion, watch }) => {
  put(at, slab(96, 80, 12, 3, [[0, 0, 76, 60]]), mat.black);
  put(at, slab(76, 60, 1), mat.void);
  const flap = live(new Group());
  flap.position.z = 7;
  at.add(flap);
  put(flap, text.tag('正常', 72, 56, 28, '#eceeec', COLOR.ink), mat.print, 0, 0, 1);
  put(flap, text.tag('熔断', 72, 56, 28, COLOR.lampRed), mat.print, 0, 0, -1).rotation.x = Math.PI;
  watch(id, (view) => turn(motion, flap, 'x', view.flag ? Math.PI : 0, 320));
};

const hvpoint: Spec['make'] = (at, _, { kit }) => {
  put(at, slab(200, 60, 5, 2), kit.mat.paintDark);
  PHASES.forEach((phase, i) => {
    const x = (i - 1) * 62;
    put(at, disc(23, 22, 8), kit.mat.phase[phase], x, 0, 5);
    put(at, disc(16, 15, 16), kit.mat.black, x, 0, 5);
    put(at, disc(6, 5, 2, 16), kit.mat.brass, x, 0, 21);
  });
};

const soe: Spec['make'] = (at, { id }, { kit: { mat }, watch }) => {
  put(at, slab(456, 290, 18, 5), mat.black);
  const lcd = new EventLcd();
  put(at, new PlaneGeometry(384, 240), screen(lcd.texture), 0, 12, 19);
  for (let i = 0; i < 6; i++) put(at, slab(44, 16, 5, 2), mat.breaker, -150 + i * 60, -126, 18);
  watch(id, (view) => lcd.show(view));
};

const phone: Spec['make'] = (at, _, { kit: { mat } }) => {
  put(at, slab(108, 156, 20, 6), mat.paintDark);
  for (const y of [-52, 52]) {
    put(at, disc(26, 24, 16), mat.black, 0, y, 20);
    put(at, disc(30, 27, 14), mat.black, 0, y, 34);
  }
  put(at, slab(34, 128, 18, 6), mat.black, 0, 0, 44);
  const cord = new CatmullRomCurve3([[14, -76, 34], [44, -94, 22], [62, -40, 14], [50, 8, 12]].map((p) => new Vector3(...p)));
  put(at, new TubeGeometry(cord, 20, 4, 6), mat.black);
};

const lamp: Spec['make'] = (at, widget, { kit: { mat }, lamps, watch }) => {
  const color = widget.kind === 'lamp' ? widget.color : 'white';
  put(at, disc(29, 26, 9, 32), mat.steel);
  put(at, disc(23, 23, 10, 32), mat.black);
  const lens = lamps.make(at, color, 21, 0, 0, 9);
  watch(widget.id, (view) => lamps.set(lens, color, view.lamp ?? 'off'));
};

/** 端子和采样保险在柜门里面，三维不开低压柜门，所以这里没有它们 */
export const PARTS: Partial<Record<Widget['kind'], Spec>> = {
  lamp: { label: 56, make: lamp },
  vpis: { label: 74, make: vpis },
  meter: { label: 104, make: meter },
  temp: { label: 104, make: meter },
  rotary: { label: 96, make: rotary(62, 102) },
  earth: { label: 96, make: rotary(50, 88) },
  flag: { label: 68, make: flag },
  breaker: { label: 118, make: breaker },
  knob: { label: 74, make: knob },
  transfer: { label: 70, make: transfer },
  hvpoint: { label: 58, make: hvpoint },
  fusebay: { label: 120, make: makeFuseBay },
  transformer: { label: 398, make: makeTransformer },
  soe: { label: 168, make: soe },
  phone: { label: -128, make: phone },
};
