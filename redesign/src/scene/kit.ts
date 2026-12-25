import {
  BackSide, CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Material, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, Path, PMREMGenerator, Quaternion, RepeatWrapping, Scene, Shape,
  SphereGeometry, SRGBColorSpace, Vector3, type BufferGeometry, type MeshStandardMaterialParameters, type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COLOR } from '../station/colors.ts';
import { Lettering } from './lettering.ts';

/**
 * 几何约定：零件都背贴 z=0、正面朝 +z，柜面上的东西直接按坐标摆上去即可。
 */
type Hole = [x: number, y: number, w: number, h: number];

const trace = <P extends Path>(path: P, x: number, y: number, w: number, h: number): P => {
  path.moveTo(x - w / 2, y - h / 2).lineTo(x + w / 2, y - h / 2).lineTo(x + w / 2, y + h / 2).lineTo(x - w / 2, y + h / 2).closePath();
  return path;
};

/** 带倒角的板。棱边不接一点高光，再好的材质看着也像纸盒 */
export function slab(w: number, h: number, d: number, bevel = 0, holes: Hole[] = []): BufferGeometry {
  const b = Math.min(bevel, d * 0.49);
  const shape = trace(new Shape(), 0, 0, w - 2 * b, h - 2 * b);
  shape.holes.push(...holes.map(([x, y, hw, hh]) => trace(new Path(), x, y, hw + 2 * b, hh + 2 * b)));
  return new ExtrudeGeometry(shape, {
    depth: d - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: 1,
  }).translate(0, 0, b);
}

export const disc = (rBack: number, rFront: number, d: number, segments = 28): BufferGeometry =>
  new CylinderGeometry(rFront, rBack, d, segments).rotateX(Math.PI / 2).translate(0, 0, d / 2);

export function rod(from: Vector3, to: Vector3, r: number): BufferGeometry {
  const along = to.clone().sub(from);
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.clone().normalize());
  return new CylinderGeometry(r, r, along.length() + r, 10)
    .applyQuaternion(turn)
    .translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
}

export function put(parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/** 标记会动或会换材质的物体，合并时跳过 */
export const live = <T extends Object3D>(o: T): T => {
  o.userData.live = true;
  return o;
};

/**
 * 把不动的零件按材质并成一块。一座箱变有上千个小零件，逐个提交光绘制调用就能拖垮集成显卡。
 * 会动的分组各自再合并一次。
 */
export function bake(root: Object3D): void {
  root.updateWorldMatrix(true, true);
  const toRoot = new Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map<Material, BufferGeometry[]>();
  const spent: Mesh[] = [];
  const visit = (o: Object3D) => {
    for (const child of o.children) {
      if (child.userData.live) {
        bake(child);
        continue;
      }
      if (child instanceof Mesh && child.visible) {
        const g: BufferGeometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone();
        g.applyMatrix4(new Matrix4().multiplyMatrices(toRoot, child.matrixWorld));
        const parts = buckets.get(child.material);
        if (parts) parts.push(g);
        else buckets.set(child.material, [g]);
        spent.push(child);
      }
      visit(child);
    }
  };
  visit(root);
  for (const mesh of spent) mesh.removeFromParent();
  for (const [material, parts] of buckets) {
    const mesh = new Mesh(mergeGeometries(parts), material);
    mesh.castShadow = !material.transparent && !(material instanceof MeshBasicMaterial);
    mesh.receiveShadow = mesh.castShadow;
    root.add(mesh);
  }
}

function canvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

const concrete = () =>
  canvasTexture(256, (ctx) => {
    ctx.fillStyle = '#f1f1ee';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const shade = Math.random() < 0.5 ? 90 : 255;
      ctx.fillStyle = `rgba(${shade},${shade},${shade - 4},${Math.random() * 0.14})`;
      const r = Math.random() * 2.2 + 0.4;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, r, r);
    }
  });

const wireMesh = () =>
  canvasTexture(64, (ctx) => {
    ctx.fillStyle = 'rgba(150,160,156,0.72)';
    ctx.fillRect(0, 0, 64, 5);
    ctx.fillRect(0, 0, 5, 64);
  });

export const PHASE_COLOR = { A: COLOR.phaseA, B: COLOR.phaseB, C: COLOR.phaseC };

export function createKit() {
  const text = new Lettering();
  const std = (color: string, roughness: number, metalness = 0, more: MeshStandardMaterialParameters = {}) =>
    new MeshStandardMaterial({ color, roughness, metalness, ...more });
  const grain = concrete();
  const mat = {
    paint: std(COLOR.paint, 0.62),
    paintDark: std('#a9b0ac', 0.62),
    shell: std('#23443a', 0.52),
    shellDark: std('#17302a', 0.6),
    roof: std('#b3bab6', 0.7),
    concrete: std('#b9bab4', 0.95, 0, { map: grain, bumpMap: grain, bumpScale: 0.6 }),
    void: std('#1a211e', 0.95),
    /** 空腔从里面看，所以画背面 */
    cavity: std('#7f8884', 0.9, 0, { side: BackSide }),
    black: std('#262c2a', 0.45),
    breaker: std('#3b4340', 0.55),
    steel: std('#aeb5b1', 0.34, 0.75),
    brass: std('#c39a52', 0.35, 0.8),
    core: std('#4d5653', 0.5, 0.45),
    epoxy: std('#bda680', 0.34),
    ceramic: std('#ddd6c8', 0.35),
    scorched: std('#5b4738', 0.85),
    mesh: std('#ffffff', 0.6, 0.2, { map: wireMesh(), transparent: true, depthWrite: false }),
    /** 要写深度：标牌有时挂在网罩前面，两者都透明，先后画错就会被网格盖住 */
    print: std('#ffffff', 0.6, 0, { map: text.texture, transparent: true, alphaTest: 0.02 }),
    /** 模拟母线的描边。没测过的线和漆面颜色接近，靠它看得出走向 */
    rim: new MeshBasicMaterial({ color: '#8d9691', toneMapped: false }),
    ink: new MeshBasicMaterial({ color: COLOR.ink, toneMapped: false }),
    phase: { A: std(PHASE_COLOR.A, 0.5), B: std(PHASE_COLOR.B, 0.5), C: std(PHASE_COLOR.C, 0.5) },
    /** 只参与射线检测，从不显示 */
    hit: new MeshBasicMaterial(),
  };
  return { mat, text };
}
export type Kit = ReturnType<typeof createKit>;

/** 阴天：天顶最亮，地平线略暗，地面是纸面反上来的光 */
export function overcast(renderer: WebGLRenderer) {
  const dome = new SphereGeometry(10, 32, 24);
  const stops: [number, Color][] = [[-1, new Color(0.62, 0.62, 0.6)], [-0.05, new Color(0.7, 0.71, 0.7)], [0.15, new Color(0.95, 0.97, 0.98)], [1, new Color(1.5, 1.52, 1.55)]];
  const position = dome.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i) / 10;
    const k = Math.max(1, stops.findIndex(([at]) => y <= at));
    const [a, from] = stops[k - 1]!;
    const [b, to] = stops[k]!;
    colors.push(...from.clone().lerp(to, (y - a) / (b - a)).toArray());
  }
  dome.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const sky = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
  const scene = new Scene();
  scene.add(new Mesh(dome, sky));
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.03);
  generator.dispose();
  dome.dispose();
  sky.dispose();
  return target;
}
