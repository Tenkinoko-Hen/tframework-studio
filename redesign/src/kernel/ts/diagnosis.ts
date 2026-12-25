import type { Analysis, Cause, OverrideRow } from '../contract.ts';
import type { Graph } from './network.ts';
import { headline, type TestDef } from './observe.ts';
import { Plant } from './plant.ts';

export interface World {
  causeId: string;
  plant: Plant;
}

export const isGiven = (o: OverrideRow): boolean => o.faultCode === 'set' || Boolean(o.params.given);

const sameOverride = (a: OverrideRow, b: OverrideRow): boolean =>
  a.targetId === b.targetId &&
  a.faultCode === b.faultCode &&
  Object.entries(b.params).every(([k, v]) => String(a.params[k] ?? v) === String(v));

/** 老师设的故障对应哪个原因；组合故障没有单一答案，返回空串 */
export function causeOf(overrides: OverrideRow[], causes: Cause[]): string {
  const faults = overrides.filter((o) => !isGiven(o));
  if (faults.length !== 1) return '';
  return causes.find((c) => c.variants.some((v) => v.length === 1 && sameOverride(faults[0]!, v[0]!)))?.id ?? '';
}

/** 与当前题目第一眼现象相同的所有可能，每种各跑一座站 */
export function sameSymptomWorlds(graph: Graph, overrides: OverrideRow[], causes: Cause[]): World[] {
  const given = overrides.filter(isGiven);
  const seen = JSON.stringify(headline(new Plant(graph, overrides), graph));
  const worlds: World[] = [];
  for (const cause of causes) {
    for (const variant of cause.variants) {
      const plant = new Plant(graph, [...given, ...variant]);
      if (JSON.stringify(headline(plant, graph)) === seen) worlds.push({ causeId: cause.id, plant });
    }
  }
  return worlds;
}

/** 覆盖全部目标所需的最少观察项；目标数有限，逐层加深直接求精确解 */
function smallestCover(targets: number[], tests: { def: TestDef; kills: Set<number> }[]): number[] {
  let best: number[] = [];
  let bestCost = Infinity;
  const search = (left: number[], chosen: number[], cost: number, depth: number) => {
    if (!left.length) {
      if (cost < bestCost) {
        best = chosen;
        bestCost = cost;
      }
      return;
    }
    if (!depth) return;
    // 挑最难排除的那个目标分支，搜索树最窄

    let options: number[] = [];
    for (const t of left) {
      const able = tests.flatMap((x, i) => (x.kills.has(t) ? [i] : []));
      if (!options.length || able.length < options.length) options = able;
    }
    for (const i of options) {
      const x = tests[i]!;
      if (cost + x.def.cost >= bestCost) continue;
      search(left.filter((t) => !x.kills.has(t)), [...chosen, i], cost + x.def.cost, depth - 1);
    }
  };
  for (let depth = 1; depth <= 6 && !best.length; depth++) search(targets, [], 0, depth);
  return best;
}

export function analyze(graph: Graph, overrides: OverrideRow[], causes: Cause[], tests: TestDef[]): Analysis {
  const actual = new Plant(graph, overrides);
  const normal = new Plant(graph, overrides.filter(isGiven));
  const first = headline(actual, graph);
  const causeId = causeOf(overrides, causes);

  const observations = tests.map((t) => {
    const now = t.read(actual);
    const before = t.read(normal);
    return {
      testId: t.id,
      deviceId: t.deviceId,
      cabinet: graph.byId.get(t.deviceId)!.cabinet,
      label: t.label,
      normal: before,
      now,
      changed: now !== before,
    };
  });

  const nowOf = new Map(observations.map((o) => [o.testId, o.now]));
  const others = causeId ? sameSymptomWorlds(graph, overrides, causes).filter((w) => w.causeId !== causeId) : [];
  const table = tests.map((def) => ({
    def,
    kills: new Set(others.flatMap((w, i) => (def.read(w.plant) !== nowOf.get(def.id) ? [i] : []))),
  }));

  const separable = others.flatMap((_, i) => (table.some((t) => t.kills.has(i)) ? [i] : []));
  const cover = smallestCover(separable, table.filter((t) => t.kills.size > 0));
  const useful = table.filter((t) => t.kills.size > 0);

  const ids = [...new Set(others.map((w) => w.causeId))];
  const worldsOf = (id: string) => others.flatMap((w, i) => (w.causeId === id ? [i] : []));
  const labelOf = new Map(causes.map((c) => [c.id, c]));

  const remaining = new Set(ids);
  const killed = new Set<number>();
  const keyTests: Analysis['keyTests'] = [];
  const chosen = cover.map((i) => useful[i]!);
  while (chosen.length) {
    chosen.sort((a, b) => fresh(b.kills, killed) - fresh(a.kills, killed) || a.def.cost - b.def.cost);
    const t = chosen.shift()!;
    for (const k of t.kills) killed.add(k);
    const rulesOut = [...remaining].filter((id) => worldsOf(id).every((i) => killed.has(i)));
    for (const id of rulesOut) remaining.delete(id);
    keyTests.push({ testId: t.def.id, label: t.def.label, now: nowOf.get(t.def.id)!, rulesOut });
  }

  return {
    headline: { loads: first.loads, ats: first.ats, rtuOnline: first.rtuOnline },
    observations,
    causeId,
    confusable: ids.map((id) => ({
      causeId: id,
      label: labelOf.get(id)!.label,
      deviceId: labelOf.get(id)!.deviceId,
      separatedBy: table.filter((t) => worldsOf(id).every((i) => t.kills.has(i))).map((t) => t.def.id),
    })),
    keyTests,
    indistinct: [...remaining],
  };
}

const fresh = (kills: Set<number>, killed: Set<number>): number => [...kills].filter((k) => !killed.has(k)).length;
