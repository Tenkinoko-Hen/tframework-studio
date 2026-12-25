import type {
  ComponentNode,
  ConnectionEdge,
  FaultOverride,
  ImpactClass,
  LogicGateType,
  LogicRule,
  ProjectData,
  PropagationWave,
  SimulationResult,
  StateEntry,
  ValidationIssue,
} from '../types/studio';
import { ZONE_LABELS } from '../data/defaultProject';

export function evaluateGate(gate: LogicGateType, inputs: number[]): 0 | 1 {
  if (inputs.length === 0) return 0;
  if (gate === 'NOT') return inputs[0] > 0 ? 0 : 1;
  if (gate === 'OR') return inputs.some((v) => v > 0) ? 1 : 0;
  return inputs.every((v) => v > 0) ? 1 : 0;
}

export function getGateExpression(gate: LogicGateType, inputs: string[]): string {
  if (inputs.length === 0) return '0';
  if (gate === 'NOT') return `NOT(${inputs[0]})`;
  return inputs.join(` ${gate} `);
}

function mapActiveValue(node: ComponentNode, activeBool: 0 | 1): number {
  if (!activeBool) return 0;
  if (node.valueType === 'voltage_hv') return 10;
  if (node.valueType === 'voltage_lv') return 400;
  return 1;
}

export function buildAdjacency(
  components: ComponentNode[],
  connections: ConnectionEdge[]
) {
  const incoming = new Map<string, ConnectionEdge[]>();
  const outgoing = new Map<string, ConnectionEdge[]>();
  for (const c of components) {
    incoming.set(c.id, []);
    outgoing.set(c.id, []);
  }
  for (const e of connections) {
    if (incoming.has(e.to) && outgoing.has(e.from)) {
      incoming.get(e.to)!.push(e);
      outgoing.get(e.from)!.push(e);
    }
  }
  return { incoming, outgoing };
}

function topoSort(
  components: ComponentNode[],
  connections: ConnectionEdge[]
): { order: string[]; hasCycle: boolean } {
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const c of components) {
    inDegree.set(c.id, 0);
    outgoing.set(c.id, []);
  }
  for (const e of connections) {
    if (inDegree.has(e.to) && outgoing.has(e.from)) {
      inDegree.set(e.to, inDegree.get(e.to)! + 1);
      outgoing.get(e.from)!.push(e.to);
    }
  }
  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const order: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    for (const nxt of outgoing.get(cur) || []) {
      const d = (inDegree.get(nxt) ?? 0) - 1;
      inDegree.set(nxt, d);
      if (d === 0) queue.push(nxt);
    }
  }
  return { order, hasCycle: order.length < components.length };
}

function computePass(
  components: ComponentNode[],
  connections: ConnectionEdge[],
  rules: LogicRule[],
  topoOrder: string[],
  overridesMap: Map<string, 0 | 1>
) {
  const compMap = new Map(components.map((c) => [c.id, c]));
  const ruleByTarget = new Map(rules.map((r) => [r.targetId, r]));
  const { incoming } = buildAdjacency(components, connections);

  const values: Record<string, number> = {};
  const inputValues: Record<string, Record<string, number>> = {};
  const unknownIds = new Set<string>();

  for (const id of topoOrder) {
    const node = compMap.get(id);
    if (!node) continue;
    if (!node.supported) {
      values[id] = 0;
      unknownIds.add(id);
      inputValues[id] = {};
      continue;
    }

    const inEdges = incoming.get(id) || [];
    const inMap: Record<string, number> = {};
    const inNums: number[] = [];
    for (const edge of inEdges) {
      const boolVal = (values[edge.from] ?? 0) > 0 ? 1 : 0;
      inMap[edge.from] = boolVal;
      inNums.push(boolVal);
    }
    inputValues[id] = inMap;

    // Explicit fault override wins as root injection
    if (overridesMap.has(id)) {
      values[id] = mapActiveValue(node, overridesMap.get(id)!);
      continue;
    }

    // Rule-driven node (e.g., ATS = OR(TP_LV1, SRC_BAK), READY = AND(T1, LV_BUS, TP_SIG, RTU))
    const rule = ruleByTarget.get(id);
    if (rule) {
      const effectiveInputs = rule.inputs.map((inpId) => ((values[inpId] ?? 0) > 0 ? 1 : 0));
      const out = evaluateGate(rule.gateType, effectiveInputs);
      values[id] = mapActiveValue(node, out && node.baseValue === 1 ? 1 : 0);
      continue;
    }

    if (node.category === 'ats') {
      const out = evaluateGate('OR', inNums);
      values[id] = mapActiveValue(node, out && node.baseValue === 1 ? 1 : 0);
      continue;
    }

    if (node.category === 'logic') {
      values[id] = mapActiveValue(node, evaluateGate(node.gateType ?? 'AND', inNums));
      continue;
    }

    if (node.isSource || node.category === 'power' || node.category === 'control') {
      const active: 0 | 1 =
        inEdges.length === 0 ? node.baseValue : inNums.every((v) => v > 0) && node.baseValue === 1 ? 1 : 0;
      values[id] = mapActiveValue(node, active);
      continue;
    }

    if (node.category === 'switch' || node.category === 'protection' || node.category === 'transformer') {
      const upstreamOk = inNums.length === 0 ? true : inNums.every((v) => v > 0);
      values[id] = mapActiveValue(node, upstreamOk && node.baseValue === 1 ? 1 : 0);
      continue;
    }

    // bus, testpoint, meter, lamp, status, junction
    const passBool: 0 | 1 = inNums.length > 0 && inNums.every((v) => v > 0) ? 1 : 0;
    values[id] = mapActiveValue(node, passBool);
  }

  return { values, inputValues, unknownIds };
}

export function getUpstreamChain(
  nodeId: string,
  components: ComponentNode[],
  connections: ConnectionEdge[]
) {
  const { incoming } = buildAdjacency(components, connections);
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const edge of incoming.get(cur) || []) {
      edgeIds.add(edge.id);
      if (!nodeIds.has(edge.from)) {
        nodeIds.add(edge.from);
        stack.push(edge.from);
      }
    }
  }
  return { nodeIds, edgeIds };
}

export function getDownstreamChain(
  nodeId: string,
  components: ComponentNode[],
  connections: ConnectionEdge[]
) {
  const { outgoing } = buildAdjacency(components, connections);
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const edge of outgoing.get(cur) || []) {
      edgeIds.add(edge.id);
      if (!nodeIds.has(edge.to)) {
        nodeIds.add(edge.to);
        stack.push(edge.to);
      }
    }
  }
  return { nodeIds, edgeIds };
}

export function solveProject(
  project: ProjectData,
  activeOverrides: FaultOverride[]
): SimulationResult {
  const { components, connections, rules } = project;
  const compMap = new Map(components.map((c) => [c.id, c]));
  const ruleByTarget = new Map(rules.map((r) => [r.targetId, r]));
  const { incoming, outgoing } = buildAdjacency(components, connections);

  const { order, hasCycle } = topoSort(components, connections);
  const overridesMap = new Map<string, 0 | 1>();
  for (const ov of activeOverrides) {
    if (compMap.has(ov.targetId)) overridesMap.set(ov.targetId, ov.value);
  }

  const basePass = computePass(components, connections, rules, order, new Map());
  const activePass = computePass(components, connections, rules, order, overridesMap);

  const rootFaultIds = new Set<string>(overridesMap.keys());
  const directAffectedIds = new Set<string>();
  const indirectAffectedIds = new Set<string>();
  const affectedIds = new Set<string>();
  const affectedEdgeIds = new Set<string>();
  const activeEdgeIds = new Set<string>();
  const errorIds = new Set<string>();
  const issues: ValidationIssue[] = [];

  if (hasCycle) {
    issues.push({
      id: 'err-cycle',
      level: 'error',
      owner: '业务规则冲突',
      code: 'TOPOLOGY_CYCLE',
      message: '拓扑中检测到循环连接，无法执行确定性拓扑求解。',
    });
    for (const c of components) {
      if (!order.includes(c.id)) {
        errorIds.add(c.id);
        activePass.unknownIds.add(c.id);
      }
    }
  }

  const changedSet = new Set<string>();
  for (const id of order) {
    if (basePass.values[id] !== activePass.values[id]) {
      changedSet.add(id);
    }
  }

  const depthMap = new Map<string, number>();
  const queue: string[] = [];
  for (const rId of rootFaultIds) {
    depthMap.set(rId, 0);
    queue.push(rId);
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const d = depthMap.get(cur) ?? 0;
    for (const edge of outgoing.get(cur) || []) {
      const nxt = edge.to;
      if (changedSet.has(nxt)) {
        if (!rootFaultIds.has(nxt)) {
          affectedIds.add(nxt);
          const nd = depthMap.has(nxt) ? Math.min(depthMap.get(nxt)!, d + 1) : d + 1;
          depthMap.set(nxt, nd);
        }
        affectedEdgeIds.add(edge.id);
        if (!queue.includes(nxt)) queue.push(nxt);
      } else if (rootFaultIds.has(cur) && activePass.values[cur] !== basePass.values[cur]) {
        affectedEdgeIds.add(edge.id);
      }
    }
  }

  for (const id of affectedIds) {
    const d = depthMap.get(id) ?? 1;
    if (d === 1) directAffectedIds.add(id);
    else indirectAffectedIds.add(id);
  }

  for (const edge of connections) {
    if ((activePass.values[edge.from] ?? 0) > 0) {
      activeEdgeIds.add(edge.id);
    }
  }

  const entries: StateEntry[] = [];
  const diffs: StateEntry[] = [];
  const waveBuckets = new Map<number, PropagationWave['nodes']>();

  for (const id of order) {
    const node = compMap.get(id);
    if (!node) continue;
    const oldVal = basePass.values[id] ?? 0;
    const newVal = activePass.values[id] ?? 0;
    const isRoot = rootFaultIds.has(id);
    const isAff = affectedIds.has(id);
    const depth = isRoot ? 0 : isAff ? (depthMap.get(id) ?? 1) : -1;

    const impactClass: ImpactClass = isRoot
      ? 'root'
      : isAff
      ? depth === 1
        ? 'direct'
        : 'indirect'
      : 'unaffected';

    let reason = id === 'ATS' && changedSet.has('TP_LV1') && newVal > 0
      ? 'ATS 自动投切至 Ⅱ 路备用保电'
      : '独立或备投保电回路，保持正常';
    const rule = ruleByTarget.get(id);
    if (isRoot) {
      reason = oldVal === newVal ? '故障根因配置（与正常值相同）' : '用户故障根因配置';
    } else if (isAff) {
      if (rule) {
        reason = `${rule.gateType} 条件不满足（远动告警）`;
      } else if (node.category === 'transformer') {
        reason = '10kV 高压进线侧失电';
      } else if (node.category === 'meter') {
        reason = '遥测电压读数变化';
      } else if (node.category === 'lamp' || node.category === 'status') {
        reason = '状态指示信号改变';
      } else {
        reason = depth === 1 ? '直接上游失电变化' : '间接下游级联失电';
      }
    }

    const entry: StateEntry = {
      componentId: id,
      componentName: node.name,
      zone: node.zone,
      oldValue: oldVal,
      newValue: newVal,
      unit: node.unit,
      reason,
      impactClass,
      depth,
    };
    entries.push(entry);

    if (impactClass !== 'unaffected') {
      diffs.push(entry);
      const parents = (incoming.get(id) || [])
        .filter((e) => changedSet.has(e.from) || rootFaultIds.has(e.from))
        .map((e) => e.from);
      if (!waveBuckets.has(depth)) waveBuckets.set(depth, []);
      waveBuckets.get(depth)!.push({
        id,
        name: node.name,
        impactClass,
        oldValue: oldVal,
        newValue: newVal,
        reason,
        parents,
      });
    }
  }

  diffs.sort((a, b) => a.depth - b.depth);
  const waves: PropagationWave[] = Array.from(waveBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([step, nodes]) => ({ step, nodes }));

  const changedZones = new Set(diffs.map((d) => d.zone));
  const unaffectedZones: string[] = [];
  for (const z of ['hv', 'tr', 'ats', 'lv', 'rtu'] as const) {
    if (components.some((c) => c.zone === z) && !changedZones.has(z) && diffs.length > 0) {
      unaffectedZones.push(ZONE_LABELS[z]);
    }
  }

  for (const c of components) {
    if (!c.modelBinding?.bound) {
      issues.push({
        id: `asset-3d-${c.id}`,
        level: 'warning',
        owner: '资产缺失',
        code: 'NO_3D_BINDING',
        message: `${c.id}（${c.name}）缺少独立三维模型绑定。`,
        targetId: c.id,
      });
    }
  }

  for (const e of connections) {
    if (!compMap.has(e.from) || !compMap.has(e.to)) {
      issues.push({
        id: `err-edge-${e.id}`,
        level: 'error',
        owner: '配置错误',
        code: 'INVALID_CONNECTION',
        message: `标准连线 ${e.id} 引用了不存在的组件。`,
      });
    }
  }

  for (const m of project.trainingModules) {
    if (m.modes.includes('assessment')) {
      const sum = m.assessment.items.reduce((acc, it) => acc + it.score, 0);
      if (sum !== 100) {
        issues.push({
          id: `err-score-${m.id}`,
          level: 'error',
          owner: '配置错误',
          code: 'SCORE_INVALID',
          message: `培训模块「${m.name}」考核总分为 ${sum}，必须严格等于 100。`,
        });
      }
    }
    if (m.practiceSteps.some((s) => !s.targetId || !s.action)) {
      issues.push({
        id: `err-step-${m.id}`,
        level: 'error',
        owner: '配置错误',
        code: 'EMPTY_STEP',
        message: `培训模块「${m.name}」存在空白练习步骤。`,
      });
    }
  }

  return {
    baselineValues: basePass.values,
    values: activePass.values,
    inputValues: activePass.inputValues,
    rootFaultIds,
    directAffectedIds,
    indirectAffectedIds,
    affectedIds,
    activeEdgeIds,
    affectedEdgeIds,
    unknownIds: activePass.unknownIds,
    errorIds,
    entries,
    diffs,
    waves,
    unaffectedZones,
    issues,
    hasCycle,
    topoOrder: order,
  };
}
