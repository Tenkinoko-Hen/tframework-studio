import type { ComponentRow, OverrideRow, Side, StationModel, Triple } from '../contract.ts';
import { abs, mid, polar, scale, sub, ZERO, type C } from './phasor.ts';

/** 一段导体的三相状态 */
export interface Conductor {
  v: Triple<C>;
  /** 由哪一路电源直接供；null 表示没有电源直接供 */
  feed: Triple<Side | null>;
  /** 断相后从变压器绕组串回来的电压 */
  floating: Triple<boolean>;
}

/** 求解需要的设备状态，全部由会话维护 */
export interface PlantState {
  closed: Record<string, boolean>;
  fuses: Record<string, Triple<boolean>>;
  /** 触头位置：双切主触头 */
  ats: Side | 'O';
  overrides: OverrideRow[];
}

export const PHASES = ['A', 'B', 'C'] as const;
export const phaseIndex = (p: string | number | undefined): 0 | 1 | 2 => (p === 'B' ? 1 : p === 'C' ? 2 : 0);

const dead = (): Conductor => ({ v: [ZERO, ZERO, ZERO], feed: [null, null, null], floating: [false, false, false] });
const copy = (c: Conductor): Conductor => ({ v: [...c.v], feed: [...c.feed], floating: [...c.floating] });
const map3 = <T>(f: (i: 0 | 1 | 2) => T): Triple<T> => [f(0), f(1), f(2)];

export const NOMINAL_LN = 400 / Math.sqrt(3);
/** Dyn11：低压相电压与高压线电压同相，变比取 10 kV : 230.9 V */
const RATIO = NOMINAL_LN / 10_000;

export interface Graph {
  station: StationModel;
  byId: Map<string, ComponentRow>;
  inputs: Map<string, string[]>;
  outputs: Map<string, string[]>;
  order: string[];
}

export function buildGraph(station: StationModel): Graph {
  const byId = new Map(station.components.map((c) => [c.id, c]));
  const inputs = new Map<string, string[]>();
  const outputs = new Map<string, string[]>();
  for (const c of station.components) {
    inputs.set(c.id, []);
    outputs.set(c.id, []);
  }
  for (const e of station.connections) {
    if (!byId.has(e.from) || !byId.has(e.to)) throw new Error(`连接 ${e.id} 指向不存在的设备：${e.from} → ${e.to}`);
    inputs.get(e.to)!.push(e.from);
    outputs.get(e.from)!.push(e.to);
  }
  const degree = new Map(station.components.map((c) => [c.id, inputs.get(c.id)!.length]));
  const order: string[] = [];
  const queue = station.components.filter((c) => degree.get(c.id) === 0).map((c) => c.id);
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of outputs.get(id)!) {
      degree.set(next, degree.get(next)! - 1);
      if (degree.get(next) === 0) queue.push(next);
    }
  }
  if (order.length < station.components.length) throw new Error('连接表里有环路，无法求解。');
  return { station, byId, inputs, outputs, order };
}

/** 这台设备此刻是否导通某一相 */
function conducts(c: ComponentRow, phase: 0 | 1 | 2, state: PlantState): boolean {
  switch (c.category) {
    case 'switch': {
      if (c.params.earth) return false;
      const broken = state.overrides.some(
        (o) => o.targetId === c.id && o.faultCode === 'pole_open' && phaseIndex(o.params.phase) === phase,
      );
      return Boolean(state.closed[c.id]) && !broken;
    }
    case 'protection':
      return state.fuses[c.id]?.[phase] ?? true;
    case 'power':
    case 'bus':
    case 'testpoint':
      return true;
    default:
      return false;
  }
}

export interface Solution {
  /** 每台设备输出侧的导体；表计、灯、负载等末端设备则是输入侧 */
  out: Record<string, Conductor>;
}

/**
 * 先按连接顺序把电源往下游推，再处理一种特殊情况：
 * 高压侧缺一相时，三角形绕组会把另外两相的中点电压串回到断开的那一相，
 * 所以断口下方不是 0，而是约一半的相电压。这正是缺相容易误判的原因。
 */
export function solve(graph: Graph, state: PlantState): Solution {
  const out: Record<string, Conductor> = {};
  const input = (id: string): Conductor => {
    const from = graph.inputs.get(id)![0];
    return from ? out[from]! : dead();
  };

  const pushDown = (ids: string[]) => {
    for (const id of ids) {
      const c = graph.byId.get(id)!;
      if (c.category === 'power') out[id] = source(c, state);
      else if (c.category === 'transformer') out[id] = transform(input(id));
      else if (c.category === 'ats') {
        const from = graph.inputs.get(id)!.find((f) => graph.byId.get(f)!.side === state.ats);
        out[id] = from ? copy(out[from]!) : dead();
      } else if (c.category === 'switch' || c.category === 'protection') {
        const i = input(id);
        const r = dead();
        for (const p of [0, 1, 2] as const) {
          if (!conducts(c, p, state)) continue;
          r.v[p] = i.v[p];
          r.feed[p] = i.feed[p];
          r.floating[p] = i.floating[p];
        }
        out[id] = r;
      } else out[id] = copy(input(id));
    }
  };

  pushDown(graph.order);

  const isHv = (id: string) => graph.byId.get(id)!.zone === 'hv';
  for (const t of graph.order.filter((id) => graph.byId.get(id)!.category === 'transformer')) {
    const hv = input(t);
    const lost = ([0, 1, 2] as const).filter((p) => hv.feed[p] === null);
    if (lost.length !== 1) continue;
    const p = lost[0]!;
    const [a, b] = ([0, 1, 2] as const).filter((x) => x !== p) as [0 | 1 | 2, 0 | 1 | 2];
    const v = mid(hv.v[a], hv.v[b]);

    // 从变压器高压端子出发，沿同一相还连着的导体铺开
    const seen = new Set<string>();
    const stack = [graph.inputs.get(t)![0]!];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || !isHv(id)) continue;
      const cond = out[id]!;
      if (cond.feed[p] !== null) continue;
      seen.add(id);
      cond.v[p] = v;
      cond.floating[p] = true;
      const c = graph.byId.get(id)!;
      if (conducts(c, p, state) && c.category !== 'power') stack.push(...graph.inputs.get(id)!);
      for (const next of graph.outputs.get(id)!) {
        const n = graph.byId.get(next)!;
        // 末端指示直接接在这段导体上；开关和熔断器要导通才铺得过去
        if (n.category === 'lamp' || conducts(n, p, state)) stack.push(next);
      }
    }
    const downstream = graph.order.slice(graph.order.indexOf(t));
    pushDown(downstream.filter((id) => !isHv(id)));
  }
  return { out };
}

function source(c: ComponentRow, state: PlantState): Conductor {
  const kv = Number(c.params.kv ?? 10);
  const deg = Number(c.params.deg ?? 0);
  const faults = state.overrides.filter((o) => o.targetId === c.id);
  const allDead = faults.some((o) => o.faultCode === 'line_dead');
  const lostPhase = faults.find((o) => o.faultCode === 'line_phase_loss');
  const r = dead();
  if (allDead) return r;
  for (const p of [0, 1, 2] as const) {
    if (lostPhase && phaseIndex(lostPhase.params.phase) === p) continue;
    r.v[p] = polar((kv * 1000) / Math.sqrt(3), deg - 120 * p);
    r.feed[p] = c.side || null;
  }
  return r;
}

/** Dyn11，三角形绕组依次跨接 AB、BC、CA */
function transform(hv: Conductor): Conductor {
  const live = map3((p) => hv.feed[p] !== null || hv.floating[p]);
  const r = dead();
  if (live.filter(Boolean).length < 3) return r;
  const side = hv.feed.find((f) => f !== null) ?? null;
  for (const p of [0, 1, 2] as const) {
    const q = ((p + 1) % 3) as 0 | 1 | 2;
    r.v[p] = scale(sub(hv.v[p], hv.v[q]), RATIO);
    r.feed[p] = side;
  }
  return r;
}

/** 两个端子之间的电压有效值；N 视为零电位 */
export const voltage = (a: C, b: C): number => abs(sub(a, b));
export const phaseVoltage = (c: Conductor, p: 0 | 1 | 2): number => abs(c.v[p]);
export const lineVoltage = (c: Conductor, p: 0 | 1 | 2): number => abs(sub(c.v[p], c.v[(p + 1) % 3 as 0 | 1 | 2]));
