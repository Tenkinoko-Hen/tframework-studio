import type { Group } from 'three';
import type { DeviceView } from '../kernel/contract.ts';
import type { Widget } from '../station/panels.ts';
import type { Kit } from './kit.ts';
import type { Lamps } from './lamps.ts';
import type { Motion } from './motion.ts';

/** 造零件时要用到的公共设施 */
export interface Bench {
  kit: Kit;
  motion: Motion;
  lamps: Lamps;
  /** 这台设备的可见状态变了才回调 */
  watch(deviceId: string, apply: (view: DeviceView) => void): void;
  watchDoor(cabinet: string, apply: (open: boolean) => void): void;
}

export interface Spec {
  /** 标牌离部件中心的距离，正数在下 */
  label: number;
  make(at: Group, widget: Widget, bench: Bench, cabinet: string): void;
}

export const PHASES = ['A', 'B', 'C'] as const;

export function turn(motion: Motion, g: Group, axis: 'x' | 'y' | 'z', to: number, ms: number): void {
  const from = g.rotation[axis];
  motion.run(g, ms, (t) => {
    g.rotation[axis] = from + (to - from) * t;
  });
}
