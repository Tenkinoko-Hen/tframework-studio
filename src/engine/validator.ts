import { solveProject } from './solver';
import type {
  AssessmentItem,
  FaultScenario,
  FourCheckResult,
  ProjectData,
  TrainingModule,
} from '../types/studio';

export interface ScoringEvent {
  action: string;
  targetId: string;
}

/**
 * Pure deterministic scoring engine shared by both Learner Preview and Clean-Session Validator.
 * - Empty events -> 0
 * - Duplicate events -> no double scoring
 */
export function evaluateAssessmentEvidence(
  items: AssessmentItem[],
  events: ScoringEvent[]
): { score: number; earnedIds: Set<string>; missingItems: AssessmentItem[] } {
  const earnedIds = new Set<string>();
  for (const ev of events) {
    for (const item of items) {
      if (earnedIds.has(item.id)) continue;
      const actionMatch =
        item.matchAction === ev.action ||
        (Boolean(item.alternativeAction) && item.alternativeAction === ev.action);
      const targetMatch = !item.targetId || item.targetId === ev.targetId;
      if (actionMatch && targetMatch) {
        earnedIds.add(item.id);
      }
    }
  }
  let score = 0;
  const missingItems: AssessmentItem[] = [];
  for (const item of items) {
    if (earnedIds.has(item.id)) score += item.score;
    else missingItems.push(item);
  }
  return { score, earnedIds, missingItems };
}

/** Checks string values against Section 8.2 delivery redlines (no scripts or OS paths). */
export function detectUnsafePayload(obj: unknown): string | null {
  const forbidden = [
    { re: /<script[\s>]/i, label: '禁止包含可执行 script 标签' },
    { re: /\beval\s*\(/i, label: '禁止包含 eval 调用' },
    { re: /new\s+Function\s*\(/i, label: '禁止包含动态函数代码' },
    { re: /^[A-Za-z]:\\/, label: '禁止指定绝对系统路径' },
    { re: /\.\.[/\\]/, label: '禁止包含相对路径穿越 ../' },
  ];
  const walk = (val: unknown, path: string): string | null => {
    if (typeof val === 'string') {
      for (const f of forbidden) {
        if (f.re.test(val)) return `${path}: ${f.label}`;
      }
      return null;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        const hit = walk(val[i], `${path}[${i}]`);
        if (hit) return hit;
      }
      return null;
    }
    if (val && typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) {
        const hit = walk(v, `${path}.${k}`);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(obj, 'root');
}

/**
 * Runs the exact 4 required V2.0 independent clean-session checks for a fault / training module.
 */
export function runFourExportChecks(
  project: ProjectData,
  module?: TrainingModule,
  targetFault?: FaultScenario
): FourCheckResult[] {
  const compIds = new Set(project.components.map((c) => c.id));
  const compMap = new Map(project.components.map((c) => [c.id, c]));
  const fault =
    targetFault ??
    (module?.sourceFaultIds[0]
      ? project.faults.find((f) => f.id === module.sourceFaultIds[0])
      : project.faults[0]);

  /* ===== ① 结构与引用 ===== */
  const structErrors: string[] = [];
  if (!project.rigId || !project.rigRevision) {
    structErrors.push('缺少标准站体标识 rigId 或版本 rigRevision。');
  }
  const dupIds = new Set<string>();
  const seen = new Set<string>();
  for (const c of project.components) {
    if (seen.has(c.id)) dupIds.add(c.id);
    seen.add(c.id);
  }
  if (dupIds.size > 0) structErrors.push(`存在重复组件 ID：${Array.from(dupIds).join(', ')}`);
  for (const e of project.connections) {
    if (!compIds.has(e.from) || !compIds.has(e.to)) {
      structErrors.push(`连线 ${e.id} 引用了不存在的组件。`);
    }
  }
  if (fault) {
    for (const ov of fault.overrides) {
      const node = compMap.get(ov.targetId);
      if (!node) {
        structErrors.push(`故障 ${fault.id} 引用了不存在的组件 ${ov.targetId}。`);
      } else if (node.allowedFaults.length === 0) {
        structErrors.push(`组件 ${ov.targetId} 在标准模板中未开放故障配置权限。`);
      }
    }
  }
  if (module) {
    if (module.modes.length === 0) structErrors.push('未选择任何教学模式。');
    if (module.practiceSteps.length === 0) structErrors.push('练习步骤列表为空。');
    for (const s of module.practiceSteps) {
      if (!s.targetId || !s.action || !s.hint.trim()) {
        structErrors.push(`步骤 #${s.order} 存在空目标、空动作或空提示。`);
      }
    }
    if (module.modes.includes('assessment')) {
      const sum = module.assessment.items.reduce((acc, it) => acc + Number(it.score || 0), 0);
      if (sum !== 100) {
        structErrors.push(`考核总分为 ${sum}，必须严格等于 100。`);
      }
    }
    const unsafeHit = detectUnsafePayload(module);
    if (unsafeHit) structErrors.push(`安全红线拦截：${unsafeHit}`);
  }

  const check1: FourCheckResult = {
    id: 'structure',
    title: '① 结构与引用',
    status: structErrors.length === 0 ? 'pass' : 'fail',
    summary:
      structErrors.length === 0
        ? `通过（${project.components.length} 组件 / ${project.connections.length} 连线${module ? ` / ${module.practiceSteps.length} 步骤` : ''}）`
        : `发现 ${structErrors.length} 项结构或引用错误`,
    details:
      structErrors.length === 0
        ? ['标准站体字段、组件 ID、连线引用、允许故障列表与安全红线均校验通过。']
        : structErrors,
    targetRef: fault?.overrides[0]?.targetId,
  };

  /* ===== ② 故障触发（独立干净会话） ===== */
  let check2: FourCheckResult;
  if (!fault || fault.overrides.length === 0) {
    check2 = {
      id: 'trigger',
      title: '② 故障触发',
      status: 'unverified',
      summary: '尚未验证（当前未绑定有效故障根因）',
      details: ['请先选择或配置至少一个包含根因覆写的故障场景。'],
    };
  } else {
    const cleanFaultSim = solveProject(project, fault.overrides);
    const triggerErrors: string[] = [];
    if (cleanFaultSim.hasCycle) triggerErrors.push('拓扑存在环路，无法完成求解。');
    if (cleanFaultSim.diffs.length === 0) triggerErrors.push('注入故障根因后未产生任何组件变化。');
    const expEntries = Object.entries(fault.expected ?? {});
    if (expEntries.length === 0) {
      check2 = {
        id: 'trigger',
        title: '② 故障触发',
        status: 'unverified',
        summary: '尚未验证（缺少 expected 校验基线）',
        details: [`根因已生效并影响 ${cleanFaultSim.affectedIds.size} 个组件，但尚未记录预期校验值 expected。`],
        targetRef: fault.overrides[0]?.targetId,
      };
    } else {
      for (const [k, v] of expEntries) {
        const actual = cleanFaultSim.values[k];
        if (actual !== v) {
          triggerErrors.push(`校验不匹配：${k} 预期 ${v}，干净会话实算 ${actual}。`);
        }
      }
      check2 = {
        id: 'trigger',
        title: '② 故障触发',
        status: triggerErrors.length === 0 ? 'pass' : 'fail',
        summary:
          triggerErrors.length === 0
            ? `通过（根因 ${fault.overrides.map((o) => `${o.targetId}=${o.value}`).join(', ')}，影响 ${cleanFaultSim.affectedIds.size} 节点）`
            : `触发结果与预期不符（${triggerErrors.length} 项）`,
        details:
          triggerErrors.length === 0
            ? expEntries.map(([k, v]) => `${k} = ${v}（实算与预期基线一致）`)
            : triggerErrors,
        targetRef: fault.overrides[0]?.targetId,
      };
    }
  }

  /* ===== ③ 故障复归（独立干净会话） ===== */
  const resetSim = solveProject(project, []);
  const resetErrors: string[] = [];
  if (resetSim.rootFaultIds.size > 0) resetErrors.push('清除故障根因后仍残留 rootFaultIds。');
  if (resetSim.diffs.length > 0) resetErrors.push(`复归后仍有 ${resetSim.diffs.length} 个组件偏离正常基线。`);
  if (resetSim.hasCycle) resetErrors.push('正常基线存在环路错误。');

  const check3: FourCheckResult = {
    id: 'reset',
    title: '③ 故障复归',
    status: resetErrors.length === 0 ? 'pass' : 'fail',
    summary:
      resetErrors.length === 0
        ? `通过（清除覆写后全部 ${project.components.length} 组件恢复正常基线）`
        : '复归验证未通过',
    details:
      resetErrors.length === 0
        ? [
            `M_TR=${resetSim.values.M_TR ?? 0}V、LV_BUS=${resetSim.values.LV_BUS ?? 0}V、M_SIG=${resetSim.values.M_SIG ?? 0}V、M_AUX=${resetSim.values.M_AUX ?? 0}V、READY=${resetSim.values.READY ?? 0}。`,
          ]
        : resetErrors,
  };

  /* ===== ④ 教学与考核（独立干净会话模拟评分） ===== */
  let check4: FourCheckResult;
  if (!module) {
    check4 = {
      id: 'scoring',
      title: '④ 教学与考核',
      status: 'unverified',
      summary: '尚未验证（未选定待导出的培训模块）',
      details: ['请在生成或选择培训模块后运行独立评分模拟。'],
    };
  } else if (!module.modes.includes('assessment')) {
    check4 = {
      id: 'scoring',
      title: '④ 教学与考核',
      status: 'pass',
      summary: '通过（仅含学习/练习模式，无需考核评分检验）',
      details: [`已配置模式：${module.modes.join(' / ')}，练习步骤 ${module.practiceSteps.length} 条。`],
    };
  } else {
    const items = module.assessment.items;
    const unboundItems = items.filter((it) => !it.matchAction);
    const emptyRes = evaluateAssessmentEvidence(items, []);
    const stdTrace: ScoringEvent[] = items
      .filter((it) => Boolean(it.matchAction))
      .map((it) => ({
        action: it.matchAction!,
        targetId: it.targetId ?? 'TASK',
      }));
    const fullRes = evaluateAssessmentEvidence(items, stdTrace);
    const dupRes = evaluateAssessmentEvidence(items, [...stdTrace, ...stdTrace]);

    const scoreErrors: string[] = [];
    if (emptyRes.score !== 0) scoreErrors.push(`空卷模拟得分异常：${emptyRes.score}（应为 0）。`);
    if (fullRes.score !== 100) scoreErrors.push(`标准操作路径得分：${fullRes.score}（应为 100）。`);
    if (dupRes.score !== 100) scoreErrors.push(`重复操作防刷分异常：${dupRes.score}（应仍为 100）。`);

    if (unboundItems.length > 0) {
      check4 = {
        id: 'scoring',
        title: '④ 教学与考核',
        status: 'unverified',
        summary: `尚未验证（${unboundItems.length} 个评分项未绑定可验证动作）`,
        details: unboundItems.map((u) => `评分项「${u.name}」缺少 matchAction 绑定。`),
      };
    } else {
      check4 = {
        id: 'scoring',
        title: '④ 教学与考核',
        status: scoreErrors.length === 0 ? 'pass' : 'fail',
        summary:
          scoreErrors.length === 0
            ? `通过（空卷 ${emptyRes.score} 分 / 标准路径 ${fullRes.score} 分 / 防重复 ${dupRes.score} 分）`
            : `评分检验失败（${scoreErrors.length} 项）`,
        details:
          scoreErrors.length === 0
            ? [
                `独立干净会话实测空卷得分：${emptyRes.score} / 100。`,
                `标准操作序列（${stdTrace.length} 步）模拟得分：${fullRes.score} / 100。`,
                `双倍重复操作序列得分：${dupRes.score} / 100（确认无重复计分）。`,
              ]
            : scoreErrors,
      };
    }
  }

  return [check1, check2, check3, check4];
}
