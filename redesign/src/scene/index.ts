import {
  Box3, Color, DirectionalLight, Group, Mesh, NeutralToneMapping, Raycaster, Scene, Texture, Vector2, Vector3, WebGLRenderer, type Material, type Object3D,
} from 'three';
import type { DeviceView, Side, Snapshot } from '../kernel/contract.ts';
import { COLOR } from '../station/colors.ts';
import { component } from '../station/station.ts';
import type { Bench } from './bench.ts';
import { buildCabinet, type Built } from './cabinet.ts';
import { bake, createKit, overcast } from './kit.ts';
import { Lamps } from './lamps.ts';
import { CABINET_H, DEPTH, FLOOR, LENGTH, RECESS, ROWS, scaleOf, TOP, type Slot } from './layout.ts';
import { Mimic } from './mimic.ts';
import { Motion } from './motion.ts';
import { Rig, type Shot } from './rig.ts';
import { buildGround, buildShell } from './shell.ts';

export interface SceneState {
  devices: Snapshot['devices'];
  doors: Record<string, boolean>;
  /** 键是 panels.ts 里 mimic 的 net。null 是没电，undefined 是没测过 */
  feeds: Record<string, Side | null | undefined>;
}
export interface ScenePick { cabinet: string; deviceId: string | null }
export interface StationScene {
  update(s: SceneState): void;
  select(cabinet: string | null, deviceId?: string | null): void;
  overview(face: '正面' | '背面'): void;
  highlight(deviceIds: string[]): void;
  resize(): void;
  dispose(): void;
}
interface Options {
  onPick(p: ScenePick): void;
  onHover?(p: ScenePick | null): void;
  reducedMotion: boolean;
}

const deg = (v: number): number => (v * Math.PI) / 180;
const BODY = new Box3(new Vector3(-LENGTH / 2 - 0.17, 0, -DEPTH / 2 - 0.17), new Vector3(LENGTH / 2 + 0.17, TOP + 0.44, DEPTH / 2 + 0.17));

interface Placed extends Built { shot: Shot }

function shotOf({ x, width }: Slot, back: boolean): Shot {
  const sign = back ? -1 : 1;
  const z = DEPTH / 2 - RECESS;
  const a = new Vector3((x - width / 2) * sign, FLOOR, z * sign);
  // 往上多取一截，把门楣上的舱室名牌也带进来：看得出这面柜属于哪一路
  const b = new Vector3((x + width / 2) * sign, FLOOR + CABINET_H + 0.27, z * sign);
  return { box: new Box3().setFromPoints([a, b]), azimuth: (back ? Math.PI : 0) + deg(11), elevation: deg(4), fill: 0.98 };
}

/** WebGL 不可用时抛错，由界面降级到平面图 */
export function createStationScene(host: HTMLElement, options: Options): StationScene {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%';

  const scene = new Scene();
  scene.background = new Color(COLOR.board);
  let sky = overcast(renderer);
  scene.environment = sky.texture;
  scene.environmentIntensity = 0.62;

  let frame = 0;
  let blink = 0;
  let disposed = false;
  // 只是灯在闪的那一帧，影子不用重算
  let relight = true;
  const redraw = () => {
    if (!frame && !disposed && !document.hidden) frame = requestAnimationFrame(render);
  };
  const wake = () => {
    relight = true;
    redraw();
  };

  const motion = new Motion(wake);
  const lamps = new Lamps(options.reducedMotion);
  const kit = createKit();
  const mimic = new Mimic(kit.mat.rim);
  const watchers = new Map<string, { last: string; apply(value: unknown): void }>();
  const watch = <T>(key: string, apply: (value: T) => void) => void watchers.set(key, { last: '', apply: apply as (value: unknown) => void });
  const bench: Bench = {
    kit, motion, lamps,
    watch: (id, apply) => watch<DeviceView>(id, apply),
    watchDoor: (cabinet, apply) => watch<boolean>(`door:${cabinet}`, apply),
  };

  const placed = new Map<string, Placed>();
  const frames = new Map<string, Object3D>();
  for (const [i, row] of ROWS.entries()) {
    const side = new Group();
    side.rotation.y = i * Math.PI;
    scene.add(side);
    for (const slot of row.slots) {
      const built = buildCabinet(slot, scaleOf(row), bench, mimic);
      built.group.position.set(slot.x, FLOOR, DEPTH / 2 - RECESS);
      side.add(built.group);
      bake(built.group);
      placed.set(slot.cabinet.id, { ...built, shot: shotOf(slot, i === 1) });
      for (const [id, f] of built.frames) frames.set(id, f);
    }
  }
  const shell = buildShell(kit);
  bake(shell);
  scene.add(shell, buildGround());

  const sun = new DirectionalLight('#fffdf8', 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.015;
  Object.assign(sun.shadow.camera, { left: -5.6, right: 5.6, top: 4.6, bottom: -4.6, near: 1, far: 24 });
  sun.target.position.set(0, 1.2, 0);
  scene.add(sun, sun.target);

  const rig = new Rig(canvas, BODY, motion, options.reducedMotion, wake);

  function render(): void {
    frame = 0;
    // 界面切到平面图时容器没有尺寸，不必在看不见的地方闪灯
    if (!canvas.clientWidth) return;
    const now = performance.now();
    const moving = motion.tick(now);
    if (!rig.flying) {
      rig.controls.update();
      rig.settle();
    }
    // 光跟着机位走，相当于转动桌上的模型：无论看哪一面，柜面都是亮的
    const azimuth = rig.controls.getAzimuthalAngle() - deg(38);
    sun.position.setFromSphericalCoords(12, deg(46), azimuth).add(sun.target.position);
    lamps.flash(now);
    renderer.shadowMap.needsUpdate = relight;
    relight = false;
    renderer.render(scene, rig.camera);
    if (moving) wake();
    clearTimeout(blink);
    if (lamps.blinking && !document.hidden) blink = window.setTimeout(redraw, 502 - (performance.now() % 500));
  }

  /* ---------- 点选 ---------- */
  const ray = new Raycaster();
  const targets: Object3D[] = [];
  scene.traverse((o) => {
    if (o instanceof Mesh && o.material === kit.mat.hit) targets.push(o);
  });
  // 屋檐和门柱会挡住柜边，点在它们身上不能穿过去
  targets.push(...shell.children.filter((o) => o instanceof Mesh));
  const pickAt = (e: PointerEvent): ScenePick | null => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), rig.camera);
    const hit = ray.intersectObjects(targets, false)[0];
    return hit && 'cabinet' in hit.object.userData ? (hit.object.userData as ScenePick) : null;
  };
  let press: { id: number; x: number; y: number } | null = null;
  let hovered: ScenePick | null = null;
  const hover = (p: ScenePick | null) => {
    if (p === hovered) return;
    hovered = p;
    canvas.style.cursor = p ? 'pointer' : '';
    options.onHover?.(p);
  };
  const quit = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
    canvas.addEventListener(type, fn, { signal: quit.signal });
  // 第二根手指落下就是缩放，不再算点击
  on('pointerdown', (e) => (press = press || !e.isPrimary || e.button ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }));
  on('pointerup', (e) => {
    const slop = e.pointerType === 'touch' ? 10 : 4;
    const tapped = press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= slop;
    press = null;
    const p = tapped ? pickAt(e) : null;
    if (p) options.onPick(p);
  });
  on('pointercancel', () => (press = null));
  on('pointermove', (e) => e.pointerType !== 'touch' && !e.buttons && hover(pickAt(e)));
  on('pointerleave', () => hover(null));
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      // 天光是在显存里现算的，驱动重置后不会自己回来，不重做整个场景就是暗的。旧的那份已随上下文没了，不用释放
      sky = overcast(renderer);
      scene.environment = sky.texture;
      wake();
    },
    { signal: quit.signal },
  );
  document.addEventListener('visibilitychange', () => (document.hidden ? clearTimeout(blink) : wake()), { signal: quit.signal });

  let marked: Object3D[] = [];
  let selected: string | null = null;
  /** 机位正对着的柜 */
  let facing: string | null = null;
  let lit: string[] = [];
  const mark = () => {
    for (const o of marked) o.visible = false;
    // 采样保险、远动终端这类柜面上没有的设备，框住它所在的柜
    const frameOf = (id: string) => frames.get(id) ?? frames.get(component(id)?.cabinet ?? '');
    marked = [selected ?? '', ...lit].map(frameOf).filter((o) => o !== undefined);
    for (const o of marked) o.visible = true;
    wake();
  };

  const api: StationScene = {
    update(s) {
      for (const [key, w] of watchers) {
        const value = key.startsWith('door:') ? (s.doors[key.slice(5)] ?? false) : (s.devices[key] ?? { id: key });
        const now = JSON.stringify(value);
        if (now === w.last) continue;
        w.last = now;
        w.apply(value);
        wake();
      }
      mimic.paint(s.feeds, motion);
      motion.still = options.reducedMotion;
    },
    select(cabinet, deviceId = null) {
      for (const [id, p] of placed) p.mark.visible = id === cabinet;
      selected = deviceId;
      mark();
      // 在同一面柜上换部件时不动机位，否则用户刚转好的角度会被拉回去
      const to = cabinet === facing ? undefined : placed.get(cabinet ?? '');
      facing = cabinet;
      if (to) rig.go(to.shot);
    },
    overview(face) {
      facing = null;
      rig.go({ box: BODY, azimuth: (face === '背面' ? Math.PI : 0) + deg(24), elevation: deg(13), fill: 0.93 });
    },
    highlight(deviceIds) {
      lit = deviceIds;
      mark();
    },
    resize() {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(w, h, false);
      rig.resize(w / h);
      // 改尺寸会清空画布，等下一帧再画就会闪一下
      cancelAnimationFrame(frame);
      relight = true;
      render();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      clearTimeout(blink);
      quit.abort();
      rig.controls.dispose();
      lamps.dispose();
      const materials = new Set<Material>();
      scene.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        o.geometry.dispose();
        materials.add(o.material);
      });
      for (const m of materials) {
        for (const v of Object.values(m)) if (v instanceof Texture) v.dispose();
        m.dispose();
      }
      sun.dispose();
      sky.dispose();
      renderer.dispose();
      // 浏览器只给十几个 WebGL 上下文，等垃圾回收来不及
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
  host.append(canvas);
  api.resize();
  api.overview('正面');
  return api;
}
