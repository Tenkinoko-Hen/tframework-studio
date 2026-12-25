import { CABINETS, type Cabinet } from '../station/station.ts';

/** 单位：米。y=0 是地面，正面朝 +z */
export const BASE_H = 0.3;
export const FLOOR = 0.38;
export const CABINET_H = 1.8;
export const TITLE_H = 0.16;
export const LINTEL_H = 0.32;
export const DEPTH = 2.3;
export const POST = 0.14;
/** 柜面比外壳退进去的距离：太深，门楣的影子会盖住柜名 */
export const RECESS = 0.06;
export const TOP = FLOOR + CABINET_H + LINTEL_H;

/** 一排柜的净长。变压器室占柜子排剩下的宽度 */
const INNER = 7.6;
export const LENGTH = INNER + 2 * POST;
const TR_MIN = 1.3;
const LV_MAX = 0.94;

export interface Slot { cabinet: Cabinet; x: number; width: number }
export interface Row { face: Cabinet['face']; slots: Slot[]; posts: number[] }

function arrange(face: Cabinet['face']): Row {
  const cabinets = CABINETS.filter((c) => c.face === face);
  // 高压室、变压器室、低压室之间各有一根门柱
  const breaks = cabinets.filter((c, i) => i > 0 && c.kind !== cabinets[i - 1]!.kind).length;
  const rooms = cabinets.filter((c) => c.kind === 'tr').length;
  const free = INNER - breaks * POST;
  const width = Math.min(LV_MAX, (free - rooms * TR_MIN) / (cabinets.length - rooms));
  const roomWidth = (free - width * (cabinets.length - rooms)) / rooms;

  const posts: number[] = [];
  let x = -INNER / 2;
  const slots = cabinets.map((cabinet, i) => {
    if (i > 0 && cabinet.kind !== cabinets[i - 1]!.kind) {
      posts.push(x + POST / 2);
      x += POST;
    }
    const w = cabinet.kind === 'tr' ? roomWidth : width;
    x += w;
    return { cabinet, x: x - w / 2, width: w };
  });
  return { face, slots, posts };
}

export const ROWS: Row[] = [arrange('正面'), arrange('背面')];
/** 面板格到米。同一面上各柜一致，模拟母线才接得上 */
export const scaleOf = (row: Row): number => Math.min(...row.slots.map((s) => s.width)) / 600;
