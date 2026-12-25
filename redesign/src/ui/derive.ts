import type { Side, Snapshot } from '../kernel/index.ts';
import { component } from '../station/station.ts';
import { paintInk, paintTruth, type CircuitProps, type Position } from './Circuit.tsx';

type Drawing = Pick<CircuitProps, 'paint' | 'positions' | 'ats' | 'readings'> & {
  /** 给柜面和三维用的模拟母线颜色：某一侧、没电（null）、没测过（undefined） */
  feeds: Record<string, Side | null | undefined>;
};

const switches = (s: Snapshot) => Object.values(s.devices).filter((d) => d.position);
const known = (closed: boolean): Position => (closed ? 'closed' : 'open');

/** 每个测点量的是哪一段导体 */
const POINT_NET: Record<string, string> = {
  TP_HV: 'QF103', TP_HV2: 'QF203', TP_T1: 'T1', TP_T2: 'T2', TP_Q401: 'Q401', TP_Q402: 'Q402',
  TP_BUS: 'ATS', TP_NI1: 'QF_NI1', TP_NI2: 'QF_NI2', TP_NI3: 'QF_NI3',
};

/** 真相：老师随时看得到，学员交卷后或学习模式里看得到 */
export function fromTruth(s: Snapshot): Drawing {
  const truth = s.truth!;
  const paint = paintTruth(truth);
  const volts = (net: string) => {
    const v = truth.nets[net]?.volts;
    if (!v) return '';
    return component(net)?.zone === 'hv' ? `${v.map((x) => (x / 1000).toFixed(1)).join('/')} kV` : v.join('/');
  };
  return {
    paint,
    feeds: Object.fromEntries(Object.entries(paint).map(([net, p]) => [net, p.phases.every((x) => x === 'dead') ? null : p.feed])),
    positions: Object.fromEntries(switches(s).map((d) => [d.id, known(d.position === 'closed')])),
    ats: truth.atsPosition,
    readings: Object.fromEntries(Object.entries(POINT_NET).map(([point, net]) => [point, volts(net)])),
  };
}

/** 学员自己的图：看过的开关才知道位置，量过的地方才有读数和颜色 */
export function fromEvidence(s: Snapshot, operated: ReadonlySet<string>): Drawing {
  const paint = paintInk(s.ink);
  const looked = new Set(s.evidence.map((e) => e.testId.split(':')[1]!));
  const readings: Record<string, string> = {};
  const triples: Record<string, { atMs: number; v: [string, string, string] }> = {};
  for (const e of s.evidence) {
    const [kind, id = '', detail = ''] = e.testId.split(':');
    if (kind === 'look' && s.devices[id]?.lamps) readings[id] = e.value.split(' ').join('/');
    const phase = kind === 'hv' ? detail : detail.includes('N') ? detail.replace(/[N-]/g, '') : '';
    if ((kind !== 'probe' && kind !== 'hv') || !'ABC'.includes(phase) || !phase) continue;
    // 两次测量之间动过开关或双切，前面几相就作废，不能和新读数拼成一组
    const last = triples[id];
    const stale = !last || s.soe.some((x) => x.atMs > last.atMs && x.atMs <= e.atMs);
    const v = stale ? (['?', '?', '?'] as [string, string, string]) : last.v;
    v['ABC'.indexOf(phase)] = e.value.replace(kind === 'hv' ? '电' : ' V', '');
    triples[id] = { atMs: e.atMs, v };
  }
  for (const [id, t] of Object.entries(triples)) readings[id] = t.v.join('/');
  const seenAts = looked.has('L_I_ON') || looked.has('L_II_ON');
  return {
    paint,
    feeds: Object.fromEntries(Object.entries(paint).map(([net, p]) => [net, p.phases.every((x) => x === 'dead') ? null : (p.feed ?? undefined)])),
    positions: Object.fromEntries(switches(s).map((d) => [d.id, looked.has(d.id) || operated.has(d.id) ? known(d.position === 'closed') : 'unknown'])),
    ats: !seenAts ? 'unknown' : s.devices.L_II_ON?.lamp === 'on' ? 'II' : s.devices.L_I_ON?.lamp === 'on' ? 'I' : 'O',
    readings,
  };
}
