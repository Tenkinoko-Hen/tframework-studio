import { CanvasTexture, PlaneGeometry, SRGBColorSpace } from 'three';
import type { DeviceView } from '../kernel/contract.ts';
import { COLOR } from '../station/colors.ts';
import { component, deviceName } from '../station/station.ts';

const HEI = '"Source Han Sans SC","Noto Sans SC","PingFang SC","Microsoft YaHei",SimHei,sans-serif';
const [ATLAS_W, ATLAS_H] = [2048, 3072];
/** 图集里每个面板格占的像素。柜面占满 1080p 屏高时约 0.9，留一倍给高分屏 */
const RES = 2;

type Paint = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** 全场文字共用一张图集：一张贴图、一种材质，换来的是所有标牌可以并成一次绘制 */
export class Lettering {
  readonly texture: CanvasTexture;
  readonly #ctx: CanvasRenderingContext2D;
  readonly #placed = new Map<string, { x: number; y: number }>();
  /** 按高度分行，矮标牌不占高标牌的行，图集才放得下 */
  readonly #rows = new Map<number, { x: number; y: number }>();
  #bottom = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_W;
    canvas.height = ATLAS_H;
    this.#ctx = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** 尺寸用面板格；同一个 key 只画一次 */
  patch(key: string, w: number, h: number, paint: Paint): PlaneGeometry {
    let at = this.#placed.get(key);
    if (!at) {
      at = this.#allot(Math.ceil(w * RES) + 4, Math.ceil(h * RES) + 4);
      this.#placed.set(key, at);
      const ctx = this.#ctx;
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.scale(RES, RES);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      paint(ctx, w, h);
      ctx.restore();
      this.texture.needsUpdate = true;
    }
    const geometry = new PlaneGeometry(w, h);
    const u = [at.x / ATLAS_W, (at.x + w * RES) / ATLAS_W] as const;
    const v = [1 - at.y / ATLAS_H, 1 - (at.y + h * RES) / ATLAS_H] as const;
    geometry.getAttribute('uv').setXY(0, u[0], v[0]).setXY(1, u[1], v[0]).setXY(2, u[0], v[1]).setXY(3, u[1], v[1]);
    return geometry;
  }

  #allot(w: number, h: number): { x: number; y: number } {
    const tall = Math.ceil(h / 16) * 16;
    let row = this.#rows.get(tall);
    if (!row || row.x + w > ATLAS_W) {
      row = { x: 0, y: this.#bottom };
      this.#bottom += tall;
      if (this.#bottom > ATLAS_H) throw new Error('文字图集放不下了，加大 ATLAS_H。');
      this.#rows.set(tall, row);
    }
    const at = { x: row.x + 2, y: row.y + 2 };
    row.x += w;
    return at;
  }

  #measure(text: string, size: number, weight: number): number {
    this.#ctx.font = `${weight} ${size}px ${HEI}`;
    return this.#ctx.measureText(text).width;
  }

  /** 白底黑字的层压标牌。冒号处换行，两只电话的标牌才并得下 */
  label(text: string): PlaneGeometry {
    const size = 34;
    const lines = text.split('：');
    const w = Math.max(...lines.map((l) => this.#measure(l, size, 600))) + size * 0.7;
    const h = lines.length * size * 1.2 + size * 0.2;
    return this.patch(`label:${text}`, w, h, (ctx) => {
      ctx.fillStyle = '#f7f8f5';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#aab1ad';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(1, 1, w - 2, h - 2);
      ctx.fillStyle = COLOR.ink;
      ctx.font = `600 ${size}px ${HEI}`;
      lines.forEach((l, i) => ctx.fillText(l, w / 2, size * (0.75 + i * 1.2)));
    });
  }

  /** 直接丝印在漆面上的字，没有底色 */
  print(text: string, size: number, color: string = COLOR.ink): PlaneGeometry {
    const w = this.#measure(text, size, 700) + 4;
    return this.patch(`print:${text}:${size}:${color}`, w, size * 1.2, (ctx, _, h) => {
      ctx.fillStyle = color;
      ctx.font = `700 ${size}px ${HEI}`;
      ctx.fillText(text, w / 2, h / 2 + size * 0.04);
    });
  }

  tag(text: string, w: number, h: number, size: number, ground: string, color = '#ffffff'): PlaneGeometry {
    return this.patch(`tag:${text}:${w}:${ground}`, w, h, (ctx) => {
      ctx.fillStyle = ground;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.font = `700 ${size}px ${HEI}`;
      ctx.fillText(text, w / 2, h / 2 + size * 0.05);
    });
  }

  /** 门楣上的舱室名牌 */
  sign(text: string): PlaneGeometry {
    const w = this.#measure(text, 48, 700) + 44;
    return this.patch(`sign:${text}`, w, 72, (ctx, _, h) => {
      ctx.fillStyle = '#f3f4f1';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = COLOR.ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(5, 5, w - 10, h - 10);
      ctx.fillStyle = COLOR.ink;
      ctx.font = `700 48px ${HEI}`;
      ctx.fillText(text, w / 2, h / 2 + 2.5);
    });
  }

  /** 单线图里的熔断器：母线穿过一个空心长方框 */
  fuseSymbol(): PlaneGeometry {
    return this.patch('fuse', 44, 104, (ctx, w, h) => {
      ctx.fillStyle = '#f7f8f5';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = COLOR.ink;
      ctx.lineWidth = 5;
      ctx.strokeRect(2.5, 2.5, w - 5, h - 5);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.stroke();
    });
  }

  danger(size: number): PlaneGeometry {
    return this.patch('danger', size, size * 0.9, (ctx, w, h) => {
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(w / 2, 5);
      ctx.lineTo(w - 5, h - 5);
      ctx.lineTo(5, h - 5);
      ctx.closePath();
      ctx.fillStyle = '#e8bf22';
      ctx.strokeStyle = COLOR.ink;
      ctx.lineWidth = w * 0.06;
      ctx.stroke();
      ctx.fill();
      ctx.beginPath();
      for (const [x, y] of [[0.55, 0.28], [0.38, 0.62], [0.5, 0.62], [0.42, 0.86], [0.64, 0.52], [0.52, 0.52]] as const) ctx.lineTo(w * x, h * y);
      ctx.fillStyle = COLOR.ink;
      ctx.fill();
    });
  }

}

/** 会变的显示：每块屏一张小画布 */
class Screen {
  readonly texture: CanvasTexture;
  protected readonly ctx: CanvasRenderingContext2D;

  constructor(w: number, h: number) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
  }
}

/** 七段码点亮的笔画，按 a b c d e f g */
const SEGMENTS: Record<string, string> = {
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg', 5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', ' ': '',
};
const STROKE: Record<string, [x: number, y: number, vertical: boolean]> = {
  a: [0.5, 0, false], b: [1, 0.25, true], c: [1, 0.75, true], d: [0.5, 1, false], e: [0, 0.75, true], f: [0, 0.25, true], g: [0.5, 0.5, false],
};

/** 红色数码管表头，电压表和温控器共用 */
export class LedMeter extends Screen {
  constructor() {
    super(320, 240);
  }

  show({ reading, lamp }: DeviceView): void {
    const { ctx } = this;
    ctx.fillStyle = '#140d0c';
    ctx.fillRect(0, 0, 320, 240);
    const digits = (reading?.value ?? null) === null ? '---' : String(reading!.value).padStart(3);
    [...digits].forEach((d, i) => this.#digit(d, 34 + i * 72, 34));
    ctx.fillStyle = '#e8cfc8';
    ctx.font = `600 38px ${HEI}`;
    ctx.textAlign = 'right';
    ctx.fillText(reading?.unit ?? '', 306, 146);
    ctx.textAlign = 'left';
    ctx.font = `600 34px ${HEI}`;
    ctx.fillText(reading?.channel ?? '', 32, 212);
    if (reading?.unit === '℃') {
      ctx.fillStyle = lamp === 'on' ? '#ff4630' : '#5b4541';
      ctx.fillText('超温', 32, 212);
    }
    this.texture.needsUpdate = true;
  }

  #digit(d: string, x: number, y: number): void {
    const [w, h, t] = [42, 108, 6.5];
    const { ctx } = this;
    ctx.save();
    ctx.transform(1, 0, -0.08, 1, x + 8, y);
    for (const [name, [sx, sy, vertical]] of Object.entries(STROKE)) {
      ctx.fillStyle = SEGMENTS[d]?.includes(name) ? '#ff3b26' : '#2e1512';
      ctx.save();
      ctx.translate(sx * w, sy * h);
      if (vertical) ctx.rotate(Math.PI / 2);
      const half = vertical ? h / 4 : w / 2;
      ctx.beginPath();
      ctx.moveTo(-half + 1.5, 0);
      ctx.lineTo(-half + t + 1.5, -t);
      ctx.lineTo(half - t - 1.5, -t);
      ctx.lineTo(half - 1.5, 0);
      ctx.lineTo(half - t - 1.5, t);
      ctx.lineTo(-half + t + 1.5, t);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}

/** 记录里的“QF103 分闸”换成设备名才看得懂；双切那几条自己就说清楚了，去掉编号即可 */
const readable = (line: string): string =>
  line.replace(/^(\w+) /, (_, id: string) => (component(id)?.category === 'switch' ? deviceName(id) : ''));

/** 远动终端的液晶屏，内容就是事件顺序记录 */
export class EventLcd extends Screen {
  constructor() {
    super(640, 400);
    this.ctx.textBaseline = 'middle';
  }

  show({ inspect }: DeviceView): void {
    const { ctx } = this;
    ctx.fillStyle = '#c4cfbd';
    ctx.fillRect(0, 0, 640, 400);
    ctx.fillStyle = '#25332b';
    ctx.fillRect(0, 0, 640, 62);
    ctx.fillStyle = '#c4cfbd';
    ctx.font = `600 36px ${HEI}`;
    ctx.fillText('事件顺序记录', 24, 33);
    ctx.fillStyle = '#25332b';
    ctx.font = `500 46px ${HEI}`;
    // 屏上只放得下五行，留最近的
    (inspect ?? '').split('；').map(readable).slice(-5).forEach((l, i) => ctx.fillText(l, 24, 102 + i * 62, 592));
    this.texture.needsUpdate = true;
  }
}
