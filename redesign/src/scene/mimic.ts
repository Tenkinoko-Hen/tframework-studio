import { Color, MeshBasicMaterial, type Material, type Object3D } from 'three';
import type { Side } from '../kernel/contract.ts';
import { COLOR, sourceColor } from '../station/colors.ts';
import { put, slab } from './kit.ts';
import type { Motion } from './motion.ts';

type Point = [x: number, y: number];
const WIDTH = 17;

/** 模拟母线。同一段导体在几面柜上出现，共用一份材质，颜色一起变 */
export class Mimic {
  readonly #nets = new Map<string, { material: MeshBasicMaterial; hex: string }>();
  readonly #rim: Material;

  constructor(rim: Material) {
    this.#rim = rim;
  }

  #net(net: string) {
    let entry = this.#nets.get(net);
    if (!entry) {
      // 不受光照影响：颜色在这里是读数，必须和平面图上的完全一样
      entry = { material: new MeshBasicMaterial({ color: COLOR.unknown, toneMapped: false }), hex: COLOR.unknown };
      this.#nets.set(net, entry);
    }
    return entry;
  }

  /** 横平竖直的一段。坐标已换算成 y 向上 */
  strip(parent: Object3D, net: string, [ax, ay]: Point, [bx, by]: Point): void {
    const w = Math.abs(bx - ax) + WIDTH;
    const h = Math.abs(by - ay) + WIDTH;
    put(parent, slab(w + 5, h + 5, 1.5), this.#rim, (ax + bx) / 2, (ay + by) / 2);
    put(parent, slab(w, h, 4), this.#net(net).material, (ax + bx) / 2, (ay + by) / 2);
  }

  /** undefined 是没测过，null 是测过没电 */
  paint(feeds: Record<string, Side | null | undefined>, motion: Motion): void {
    for (const [net, entry] of this.#nets) {
      const feed = feeds[net];
      const hex = feed === undefined ? COLOR.unknown : sourceColor(feed);
      if (hex === entry.hex) continue;
      entry.hex = hex;
      const { color } = entry.material;
      const from = color.clone();
      const to = new Color(hex);
      motion.run(entry, 300, (t) => color.lerpColors(from, to, t));
    }
  }
}
