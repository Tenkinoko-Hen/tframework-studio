import { Box3, MathUtils, PerspectiveCamera, Ray, Spherical, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Motion } from './motion.ts';

/** 一个机位：从哪个方向看哪只盒子，占画面多少 */
export interface Shot { box: Box3; azimuth: number; elevation: number; fill: number }

const UP = new Vector3(0, 1, 0);

export class Rig {
  readonly camera = new PerspectiveCamera(18, 1, 0.3, 90);
  readonly controls: OrbitControls;
  readonly #motion: Motion;
  /** 视点只在箱体里移动，加上俯仰限制，相机就到不了地下 */
  readonly #body: Box3;
  /** 相机不许进去的范围 */
  readonly #solid: Box3;
  #shot: Shot | null = null;
  /** 用户自己转过之后，改尺寸时就不再替他重新取景 */
  #handled = false;

  constructor(dom: HTMLElement, body: Box3, motion: Motion, still: boolean, wake: () => void) {
    this.#motion = motion;
    this.#body = body;
    this.#solid = body.clone().expandByScalar(0.8);
    const c = new OrbitControls(this.camera, dom);
    c.enableDamping = !still;
    c.dampingFactor = 0.12;
    c.maxPolarAngle = Math.PI / 2 - 0.03;
    c.minPolarAngle = 0.35;
    c.minDistance = 0.5;
    c.maxDistance = 45;
    c.zoomSpeed = 0.8;
    // 手机上竖着划是滚页面，横着划才是转箱体，否则手指落在画面里就滚不动了
    dom.style.touchAction = 'pan-y';
    c.addEventListener('start', () => {
      this.#handled = true;
      motion.cancel(this);
      wake();
    });
    c.addEventListener('change', wake);
    this.controls = c;
  }

  get flying(): boolean {
    return this.#motion.running(this);
  }

  go(shot: Shot): void {
    this.#shot = shot;
    this.#handled = false;
    const { target, distance } = this.#frame(shot);
    const { camera, controls } = this;
    const from = new Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const start = controls.target.clone();
    const turn = MathUtils.euclideanModulo(shot.azimuth - from.theta + Math.PI, Math.PI * 2) - Math.PI;
    const tilt = Math.PI / 2 - shot.elevation - from.phi;
    // 绕到另一面时先退开再靠近，免得贴着墙角扫过去
    const detour = Math.max(0, Math.abs(turn) - 0.8) * 2.4;
    this.#motion.run(this, 650 + Math.abs(turn) * 220, (t) => {
      const r = from.radius + (distance - from.radius) * t + Math.sin(Math.PI * t) * detour;
      controls.target.lerpVectors(start, target, t);
      camera.position.setFromSphericalCoords(r, from.phi + tilt * t, from.theta + turn * t).add(controls.target);
      this.settle();
    });
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (!this.#shot || this.#handled) return;
    this.#motion.cancel(this);
    const { azimuth, elevation } = this.#shot;
    const { target, distance } = this.#frame(this.#shot);
    this.controls.target.copy(target);
    this.camera.position.setFromSphericalCoords(distance, Math.PI / 2 - elevation, azimuth).add(target);
    this.settle();
  }

  /** 相机离目标太近会钻进箱体，沿视线退到壳外 */
  settle(): void {
    const { camera, controls } = this;
    controls.target.clamp(this.#body.min, this.#body.max);
    const out = camera.position.clone().sub(controls.target);
    const reach = out.length();
    out.normalize();
    const surface = new Ray(controls.target.clone().addScaledVector(out, 60), out.clone().negate()).intersectBox(this.#solid, new Vector3());
    if (surface && surface.distanceTo(controls.target) > reach) camera.position.copy(surface);
    camera.lookAt(controls.target);
  }

  /** 让盒子的八个角都落在画面的 fill 范围内，并且左右、上下留白相等 */
  #frame({ box, azimuth, elevation, fill }: Shot): { target: Vector3; distance: number } {
    const back = new Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    const right = new Vector3().crossVectors(UP, back).normalize();
    const up = new Vector3().crossVectors(back, right);
    const ty = Math.tan(MathUtils.degToRad(this.camera.fov / 2)) * fill;
    const tx = ty * this.camera.aspect;
    const target = box.getCenter(new Vector3());
    const reach = { r: -Infinity, l: -Infinity, u: -Infinity, d: -Infinity };
    for (let i = 0; i < 8; i++) {
      const p = new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(target);
      const [x, y, z] = [p.dot(right) / tx, p.dot(up) / ty, p.dot(back)];
      reach.r = Math.max(reach.r, z + x);
      reach.l = Math.max(reach.l, z - x);
      reach.u = Math.max(reach.u, z + y);
      reach.d = Math.max(reach.d, z - y);
    }
    target.addScaledVector(right, ((reach.r - reach.l) / 2) * tx).addScaledVector(up, ((reach.u - reach.d) / 2) * ty);
    return { target, distance: Math.max(reach.r + reach.l, reach.u + reach.d) / 2 };
  }
}
