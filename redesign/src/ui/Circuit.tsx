import { memo, useLayoutEffect, useRef } from 'react';
import type { Ink, NetInk, Side, Truth, Triple } from '../kernel/index.ts';
import { deviceName } from '../station/station.ts';
import { buttonKeys } from './text.ts';

/**
 * 回路图。同一张图给老师和学员看：
 * 老师看到真相，每段导体按供电来源着色；学员只看到自己测过的部分。
 * 每段导体画三根细线，缺哪一相就少哪一根。
 */

type Stroke = 'live' | 'low' | 'float' | 'dead' | 'lit' | 'unlit' | 'unknown';
interface Paint {
  phases: Triple<Stroke>;
  feed: Side | null;
}
export type Position = 'closed' | 'open' | 'unknown';

const HV = 10_000 / Math.sqrt(3);
const LV = 400 / Math.sqrt(3);
const isHv = (net: string) => /^(HV_IN|QF10|QF20|FU)/.test(net);

export function paintTruth(truth: Truth): Record<string, Paint> {
  return Object.fromEntries(
    Object.entries(truth.nets).map(([net, n]) => {
      const nominal = isHv(net) ? HV : LV;
      const phases = n.volts.map((v, p): Stroke => (n.floating[p] ? 'float' : v < nominal * 0.1 ? 'dead' : v < nominal * 0.9 ? 'low' : 'live')) as Triple<Stroke>;
      return [net, { phases, feed: n.feed.find((f) => f !== null) ?? null }];
    }),
  );
}

export function paintInk(ink: Record<string, NetInk>): Record<string, Paint> {
  const stroke = (i: Ink): Stroke => i ?? 'unknown';
  return Object.fromEntries(Object.entries(ink).map(([net, n]) => [net, { phases: n.phases.map(stroke) as Triple<Stroke>, feed: n.feed }]));
}

/** 坐标。两侧左右对称，电从上往下走，在双切处汇合。 */
type Point = [x: number, y: number];
interface Wire {
  net: string;
  points: Point[];
  /** 从上到下的次序，褪色时按它一段段传下去 */
  depth: number;
  /** 从别的导线上引出时，每一相接在自己那根线上，不接在中线上。值是每错开一格，端点要沿自己的方向再移多少 */
  start?: Point;
  end?: Point;
}
const WIDTH = 580;
const MID = WIDTH / 2;
const X = { I: 146, II: WIDTH - 146 } as const;
const OUT = { I: 40, II: WIDTH - 40 } as const;
const SENSE = { I: 90, II: WIDTH - 90 } as const;
const LOAD = { 1: MID - 160, 2: MID, 3: MID + 160 } as const;
const BUS = 690;

const sideWires = (s: Side): Wire[] => {
  const x = X[s];
  const o = OUT[s];
  const n = s === 'I' ? 1 : 2;
  const into = s === 'I' ? MID - 34 : MID + 34;
  return [
    { net: s === 'I' ? 'HV_IN' : 'HV_IN2', points: [[x, 52], [x, 92]], depth: 0 },
    { net: `QF${n}01`, points: [[x, 124], [x, 204]], depth: 2 },
    { net: `QF${n}01`, points: [[x, 164], [o, 164], [o, 204]], start: [-1, 0], depth: 3 },
    { net: `QF${n}02`, points: [[o, 236], [o, 272]], depth: 4 },
    { net: `QF${n}03`, points: [[x, 236], [x, 286]], depth: 4 },
    { net: `FU${n}03`, points: [[x, 322], [x, 368]], depth: 5 },
    { net: `T${n}`, points: [[x, 424], [x, 478]], depth: 6 },
    { net: `Q40${n}`, points: [[x, 510], [x, 590], [into, 590], [into, 612]], depth: 7 },
  ];
};
const WIRES: Wire[] = [
  ...sideWires('I'),
  ...sideWires('II'),
  { net: 'ATS', points: [[MID, 648], [MID, BUS]], end: [0, 1], depth: 8 },
  { net: 'ATS', points: [[LOAD[1] - 26, BUS], [LOAD[3] + 26, BUS]], depth: 9 },
  ...([1, 2, 3] as const).flatMap((n): Wire[] => [
    { net: 'ATS', points: [[LOAD[n], BUS], [LOAD[n], 726]], start: [0, 1], depth: 10 },
    { net: `QF_NI${n}`, points: [[LOAD[n], 758], [LOAD[n], 800]], depth: 11 },
  ]),
];

/** 三相中的一根。拐弯处两段的法线相加，转过去仍然等距。 */
function phasePath({ points, start = [0, 0], end = [0, 0] }: Wire, d: number): string {
  const normals = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i]!;
    const len = Math.hypot(x - px, y - py);
    return [(py - y) / len, (x - px) / len] as const;
  });
  return points
    .map(([x, y], i) => {
      const extra = i === 0 ? start : i === normals.length ? end : [0, 0];
      const [nx, ny] = [0, 1].map((k) => (normals[i - 1]?.[k as 0 | 1] ?? 0) + (normals[i]?.[k as 0 | 1] ?? 0) + extra[k]!) as Point;
      return `${i ? 'L' : 'M'}${x + nx * d} ${y + ny * d}`;
    })
    .join('');
}

const GAP = 4.5;

const Conductor = memo(function Conductor({ wire, paint }: { wire: Wire; paint: Paint | undefined }) {
  return (
    <g className="wire" data-feed={paint?.feed ?? 'none'} style={{ '--depth': wire.depth } as React.CSSProperties}>
      {[0, 1, 2].map((p) => (
        <path key={p} d={phasePath(wire, (1 - p) * GAP)} data-stroke={paint?.phases[p] ?? 'unknown'} />
      ))}
    </g>
  );
});

/** 设备在图上的位置和画法 */
interface Mark {
  id: string;
  x: number;
  y: number;
  symbol: 'source' | 'switch' | 'fuse' | 'transformer' | 'ats' | 'load' | 'exit' | 'sense';
  label: string;
  /** 文字放在符号哪一侧 */
  side: 'left' | 'right' | 'below';
}
const sideMarks = (s: Side): Mark[] => {
  const x = X[s];
  const o = OUT[s];
  const n = s === 'I' ? 1 : 2;
  const side = s === 'I' ? 'right' : 'left';
  return [
    { id: s === 'I' ? 'HV_IN' : 'HV_IN2', x, y: 36, symbol: 'source', label: s === 'I' ? '一级贯通' : '综合贯通', side },
    { id: `QF${n}01`, x, y: 108, symbol: 'switch', label: '进线负荷开关', side },
    { id: `QF${n}02`, x: o, y: 220, symbol: 'switch', label: '出线', side },
    { id: s === 'I' ? 'HV_OUT' : 'HV_OUT2', x: o, y: 286, symbol: 'exit', label: '去下一站', side: 'below' },
    { id: `QF${n}03`, x, y: 220, symbol: 'switch', label: '变出负荷开关', side },
    { id: `FU${n}03`, x, y: 304, symbol: 'fuse', label: '高压熔断器', side },
    { id: `T${n}`, x, y: 396, symbol: 'transformer', label: '变压器', side },
    { id: `Q40${n}`, x, y: 494, symbol: 'switch', label: '总进线断路器', side },
    { id: `FS${n}`, x: SENSE[s], y: 590, symbol: 'sense', label: '采样保险', side: 'below' },
  ];
};
const MARKS: Mark[] = [
  ...sideMarks('I'),
  ...sideMarks('II'),
  { id: 'ATS', x: MID, y: 628, symbol: 'ats', label: '双切', side: 'right' },
  ...([1, 2, 3] as const).flatMap((n): Mark[] => [
    { id: `QF_NI${n}`, x: LOAD[n], y: 742, symbol: 'switch', label: '', side: 'right' },
    { id: `LD_NI${n}`, x: LOAD[n], y: 818, symbol: 'load', label: `NI-${n} ${['空调', '通信', '直放站'][n - 1]}`, side: 'below' },
  ]),
];

/** 测点落在哪里。学员量过之后，读数写在旁边。 */
const POINTS: Record<string, [x: number, y: number, side: 'left' | 'right']> = {
  VP101: [X.I, 72, 'left'], VP201: [X.II, 72, 'right'],
  HV_OUT: [OUT.I, 254, 'right'], HV_OUT2: [OUT.II, 254, 'left'],
  TP_HV: [X.I, 261, 'right'], TP_HV2: [X.II, 261, 'left'],
  VP103: [X.I, 345, 'left'], VP203: [X.II, 345, 'right'],
  TP_T1: [X.I, 451, 'left'], TP_T2: [X.II, 451, 'right'],
  TP_Q401: [X.I, 530, 'left'], TP_Q402: [X.II, 530, 'right'],
  TP_LV1: [X.I, 566, 'right'], TP_LV2: [X.II, 566, 'left'],
  TP_BUS: [MID, 672, 'left'],
  TP_NI1: [LOAD[1], 779, 'left'], TP_NI2: [LOAD[2], 779, 'left'], TP_NI3: [LOAD[3], 779, 'left'],
};

export interface CircuitProps {
  paint: Record<string, Paint>;
  /** 开关位置；学员没看过的是 unknown */
  positions: Record<string, Position>;
  ats: Side | 'O' | 'unknown';
  readings: Record<string, string>;
  selected: string | null;
  faults: string[];
  onSelect(id: string): void;
  description: string;
}

export function Circuit({ paint, positions, ats, readings, selected, faults, onSelect, description }: CircuitProps) {
  const svg = useRef<SVGSVGElement>(null);
  // 只有换视角时颜色才顺着电流方向依次变；平时量一处就立刻显色，不能让学员等
  useLayoutEffect(() => {
    const el = svg.current!;
    el.toggleAttribute('data-sweep', true);
    const t = setTimeout(() => el.removeAttribute('data-sweep'), 100);
    return () => clearTimeout(t);
  }, [description]);
  return (
    <svg ref={svg} className="circuit-svg" viewBox={`0 12 ${WIDTH} 848`} role="group" aria-label={description}>
      {WIRES.map((w, i) => (
        <Conductor key={i} wire={w} paint={paint[w.net]} />
      ))}
      <path className="tap" d={`M${X.I - GAP} 566H${SENSE.I}V576M${X.II + GAP} 566H${SENSE.II}V576`} />
      {Object.entries(POINTS).map(([id, at]) => readings[id] && <Reading key={id} at={at} text={readings[id]} />)}
      {MARKS.map((m) => {
        const fault = faults.includes(m.id);
        return (
          <g
            key={m.id}
            className="mark"
            data-selected={selected === m.id || undefined}
            data-fault={fault || undefined}
            transform={`translate(${m.x} ${m.y})`}
            aria-label={`${deviceName(m.id)}${fault ? '，已设故障' : ''}`}
            aria-pressed={selected === m.id}
            {...buttonKeys(() => onSelect(m.id))}
          >
            <Hit mark={m} fault={fault} />
            <SymbolShape mark={m} position={positions[m.id] ?? 'unknown'} ats={ats} />
            {fault && <path className="bolt" transform={`translate(${m.side === 'left' ? REACH[m.symbol] : -REACH[m.symbol]} 0)`} d="M3 -12L-6 2H-1L-3 12L6 -3H1Z" />}
            <Label mark={m} />
          </g>
        );
      })}
    </svg>
  );
}

/** 单位另起一行：两侧的 10 kV 读数面对面，写在一行会挤到一起 */
function Reading({ at: [x, y, side], text }: { at: (typeof POINTS)[string]; text: string }) {
  const [value, unit] = text.split(' ');
  const tx = side === 'left' ? x - 12 : x + 12;
  return (
    <g className="reading" textAnchor={side === 'left' ? 'end' : 'start'}>
      <circle cx={x} cy={y} r="3.5" />
      <text x={tx} y={unit ? y - 1 : y + 6}>{value}</text>
      {unit && <text className="sub" x={tx} y={y + 16}>{unit}</text>}
    </g>
  );
}

/** 故障符号离设备中心多远，要让开符号本身 */
const REACH: Record<Mark['symbol'], number> = { source: 28, switch: 22, fuse: 22, transformer: 30, ats: 62, load: 26, exit: 20, sense: 20 };

/** 两层框：看得见的贴着符号和文字；点得到的至少 72 格，手机上缩小之后仍有 44px */
function Hit({ mark: { side, label, symbol }, fault }: { mark: Mark; fault: boolean }) {
  const below = side === 'below';
  const text = label.length * 18;
  const near = Math.max(symbol === 'ats' ? 54 : 22, below ? text / 2 + 4 : 0) + (fault && !below ? REACH[symbol] - 12 : 0);
  const far = below ? near : (symbol === 'ats' ? 58 : symbol === 'transformer' ? 34 : 24) + (text && text + 6);
  const [top, bottom] = symbol === 'transformer' ? [-34, 34] : symbol === 'ats' ? [-36, 36] : below ? [-22, 42] : [-22, 22];
  const box = (w: number, h: number) => {
    const [l, r, t, b] = [Math.max(near, w), Math.max(far, w), Math.min(top, -h), Math.max(bottom, h)];
    return { x: side === 'left' ? -r : -l, y: t, width: l + r, height: b - t };
  };
  return (
    <>
      <rect className="touch" {...box(36, below ? 30 : 36)} />
      <rect className="hit" {...box(0, 0)} rx="3" />
    </>
  );
}

function Label({ mark: { side, label, symbol } }: { mark: Mark }) {
  if (!label) return null;
  if (side === 'below') return <text y={symbol === 'sense' ? 28 : 32} textAnchor="middle">{label}</text>;
  const d = symbol === 'transformer' ? 30 : symbol === 'ats' ? 56 : 24;
  const at = { x: side === 'left' ? -d : d, textAnchor: side === 'left' ? 'end' : 'start' } as const;
  if (symbol !== 'source') return <text y="6" {...at}>{label}</text>;
  return (
    <>
      <text y="-2" {...at}>{label}</text>
      <text className="sub" y="17" {...at}>{side === 'right' ? '主用' : '备用'}</text>
    </>
  );
}

function SymbolShape({ mark, position, ats }: { mark: Mark; position: Position; ats: CircuitProps['ats'] }) {
  switch (mark.symbol) {
    case 'source':
      return (
        <g className="sym" data-side={mark.id === 'HV_IN' ? 'I' : 'II'}>
          <circle r="15" className="fill" />
          <path d="M-8 0q4-8 8 0t8 0" />
        </g>
      );
    case 'switch':
      return (
        <g className="sym">
          <circle cy="-13" r="3" className="dot" />
          <circle cy="13" r="3" className="dot" />
          {position === 'unknown' ? <path d="M0 -8V8" className="maybe" /> : <path className="blade" d="M0 13V-12" data-open={position === 'open' || undefined} />}
        </g>
      );
    case 'fuse':
      return (
        <g className="sym">
          <rect x="-9" y="-18" width="18" height="36" rx="2" className="fill" />
          <path d="M0 -18V18" />
        </g>
      );
    case 'transformer':
      return (
        <g className="sym">
          <circle cy="-11" r="17" className="fill" />
          <circle cy="11" r="17" />
          <path d="M-6 -7L0 -17L6 -7Z M0 17V10M0 10L-6 5M0 10L6 5" />
        </g>
      );
    case 'ats':
      return (
        <g className="sym">
          <path className="frame" d="M-48 -31H48V32H-48Z" />
          <circle cx="-34" cy="-14" r="3" className="dot" />
          <circle cx="34" cy="-14" r="3" className="dot" />
          <circle cy="20" r="3" className="dot" />
          {ats === 'unknown' ? <path className="maybe" d="M-28 -8L0 20L28 -8" /> : <path className="blade-ats" d="M0 20V-25" data-to={ats} />}
        </g>
      );
    case 'load':
      return <path className="sym fill" d="M-13 -14H13V10H-13Z M0 -18V-14" />;
    case 'exit':
      return <path className="sym" d="M-6 -12L0 -2L6 -12" />;
    case 'sense':
      return (
        <g className="sym">
          <rect x="-6" y="-14" width="12" height="24" rx="2" className="fill" />
          <path d="M0 -14V10" />
        </g>
      );
  }
}
