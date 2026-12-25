import { Color, MeshStandardMaterial, SphereGeometry, type BufferGeometry, type Mesh, type Object3D } from 'three';
import type { LampState } from '../kernel/contract.ts';
import { COLOR } from '../station/colors.ts';
import { live, put } from './kit.ts';

type LampColor = 'red' | 'green' | 'yellow' | 'white';
const HUE: Record<LampColor, string> = { red: COLOR.lampRed, green: COLOR.lampGreen, yellow: COLOR.lampYellow, white: COLOR.lampWhite };

/** 每种颜色三档亮度各一份材质，换状态就是换材质 */
/** 与柜面一致：闪 5 秒就停。一直闪又没有地方能关，会干扰阅读 */
const BLINK_MS = 5000;

export class Lamps {
  readonly #levels = new Map<LampColor, { on: MeshStandardMaterial; dim: MeshStandardMaterial; off: MeshStandardMaterial }>();
  readonly #blinking = new Map<Mesh, { color: LampColor; until: number; done: boolean }>();
  readonly #lens: BufferGeometry = new SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
  readonly #steady: boolean;

  constructor(steady: boolean) {
    this.#steady = steady;
  }

  #level(color: LampColor) {
    let set = this.#levels.get(color);
    if (!set) {
      const hue = new Color(HUE[color]);
      const glass = (base: Color, glow: number) =>
        new MeshStandardMaterial({ color: base, emissive: hue, emissiveIntensity: glow, roughness: 0.22 });
      const cold = new Color(COLOR.lampOff);
      set = { on: glass(hue, 0.85), dim: glass(cold.clone().lerp(hue, 0.55), 0.22), off: glass(cold.clone().lerp(hue, 0.16), 0) };
      this.#levels.set(color, set);
    }
    return set;
  }

  make(parent: Object3D, color: LampColor, r: number, x: number, y: number, z: number): Mesh {
    const lens = live(put(parent, this.#lens, this.#level(color).off, x, y, z));
    lens.scale.set(r, r, r * 0.6);
    return lens;
  }

  set(lens: Mesh, color: LampColor, state: LampState): void {
    if (state === 'blink' && !this.#steady) {
      if (this.#blinking.has(lens)) return;
      this.#blinking.set(lens, { color, until: performance.now() + BLINK_MS, done: false });
    } else this.#blinking.delete(lens);
    lens.material = this.#level(color)[state === 'blink' ? 'dim' : state];
  }

  get blinking(): boolean {
    return [...this.#blinking.values()].some((b) => !b.done);
  }

  /** 1 Hz，全站同相。停下后留在半亮 */
  flash(now: number): void {
    for (const [lens, b] of this.#blinking) {
      b.done = now >= b.until;
      lens.material = this.#level(b.color)[b.done ? 'dim' : now % 1000 < 500 ? 'on' : 'off'];
    }
  }

  dispose(): void {
    this.#lens.dispose();
    for (const set of this.#levels.values()) for (const m of Object.values(set)) m.dispose();
  }
}
