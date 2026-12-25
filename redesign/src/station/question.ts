import type { Assist, CreateSessionRequest, OverrideRow, Params, ScoreItem, SessionRole, StationModel } from '../kernel/contract.ts';
import { ATS_CONDITIONS, CAUSES, makeCondition, makeOverride } from './faults.ts';
import { STATION } from './station.ts';

/** 一道题。老师编辑的就是它；试运行状态从不写回这里。 */
export interface Question {
  id: string;
  title: string;
  /** 工单：老师写的现象。已知条件另由 knownConditions 列在后面 */
  ticket: string;
  /** 老师设的故障，最多一处 */
  fault: OverrideRow | null;
  /** 双切设置。不是故障，学员到场前就知道 */
  conditions: Params;
  backupDead: boolean;
  modes: Assist[];
  minutes: number;
  passScore: number;
  scoring: ScoreItem[];
  /** 练习中点“提示”时逐条给出 */
  hints: string[];
  /** 交卷后给学员看的讲解 */
  explanation: string;
}

export const DEFAULT_SCORING: ScoreItem[] = [
  { id: 'conclusion', name: '结论', description: '找到真正的原因', score: 40, required: true, kind: 'conclusion', wrongFeedback: '结论不对。' },
  { id: 'evidence', name: '证据', description: '用观察和测量把其他原因逐个排除', score: 30, required: true, kind: 'evidence', wrongFeedback: '证据不足以排除其他原因。' },
  { id: 'safety', name: '安全', description: '没有违反验电和闭锁规定', score: 15, required: true, kind: 'safety', wrongFeedback: '有违规操作。' },
  { id: 'restore', name: '处置', description: '恢复主用供电，或按规定上报调度', score: 15, required: false, kind: 'restore', wrongFeedback: '没有恢复到正常供电方式。' },
];

export function overridesOf(q: Question): OverrideRow[] {
  const rows: OverrideRow[] = [];
  if (q.fault) rows.push({ ...q.fault, faultId: q.id });
  if (Object.keys(q.conditions).length) rows.push(makeCondition(q.conditions, q.id));
  if (q.backupDead) rows.push(makeOverride('HV_IN2', 'line_dead', { given: 1 }, q.id));
  return rows;
}

/** 与常规设置不同的地方。它们会改变同一个故障的结果，学员要先知道才推得出来 */
export function knownConditions(q: Question): string[] {
  const changed = ATS_CONDITIONS.flatMap((c) => {
    const value = String(q.conditions[c.key] ?? c.options[0]!.value);
    if (value === c.options[0]!.value) return [];
    // 导入的包可能带着选项之外的取值，同样影响结果，也要说
    const label = c.options.find((o) => o.value === value)?.label ?? (c.key === 'uvPct' ? `${value}%` : value === 'manual' ? '手动' : value);
    return [`双切${c.label}：${label}`];
  });
  return q.backupDead ? ['综合贯通线路停电', ...changed] : changed;
}

export function sessionRequest(q: Question, role: SessionRole, assist: Assist, station: StationModel = STATION): CreateSessionRequest {
  return {
    station,
    overrides: overridesOf(q),
    role,
    assist,
    causes: CAUSES,
    scoring: q.scoring,
    passScore: q.passScore,
    arrivalClock: '06:42',
  };
}

export function newQuestion(id: string, patch: Partial<Question> = {}): Question {
  return {
    id,
    title: '新题目',
    ticket: '',
    fault: null,
    conditions: { mode: 'auto-return', sense: '3ph', uvPct: '85' },
    backupDead: false,
    modes: ['learn', 'practice', 'exam'],
    minutes: 15,
    passScore: 70,
    scoring: structuredClone(DEFAULT_SCORING),
    hints: [],
    explanation: '',
    ...patch,
  };
}
